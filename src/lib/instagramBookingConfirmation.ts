import 'server-only';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  extractInstagramSenderIdFromBookingNotes,
  hashInstagramText,
  makeInstagramBotMidRowId,
  makeInstagramMidHash,
  makeInstagramOutboxRowId,
  makeInstagramSessionRowId,
} from '@/lib/instagram';
import {
  buildInstagramSendTarget,
  sendInstagramImageMessage,
  sendInstagramTextMessage,
} from '@/lib/instagramServer';
import { getStudioLocationLinks } from '@/lib/studioLocationLinks';
import type { Booking, Provider, Service } from '@/types/booking';

function resolvePublicOrigin(publicOrigin?: string): string {
  const candidate = (publicOrigin || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.zahya.tech').trim();
  return candidate.replace(/\/+$/, '');
}

export async function recordInstagramBotOutbox(
  providerId: string,
  customerId: string,
  texts: string[],
  hasMedia = false,
): Promise<void> {
  try {
    const app = getAppwriteServerServices();
    const rowId = makeInstagramOutboxRowId(providerId, customerId);
    const now = Date.now();
    let existingHashes: string[] = [];
    let existingMediaUntil = 0;

    try {
      const existing = await app.tablesDB.getRow<{ stateJson?: string } & import('node-appwrite').Models.Row>(
        app.databaseId,
        'channel_sessions',
        rowId,
      );
      if (existing.stateJson) {
        const parsed = JSON.parse(existing.stateJson) as { hashes?: string[]; mediaUntil?: number };
        if (Array.isArray(parsed.hashes)) existingHashes = parsed.hashes;
        if (typeof parsed.mediaUntil === 'number') existingMediaUntil = parsed.mediaUntil;
      }
    } catch {
      // No existing outbox row yet.
    }

    const addedHashes = texts.filter((t) => t.trim().length > 0).map((t) => hashInstagramText(t));
    const mergedHashes = [...new Set([...addedHashes, ...existingHashes])].slice(0, 20);
    const nextMediaUntil = hasMedia ? now + 90_000 : existingMediaUntil;

    await app.tablesDB.upsertRow({
      databaseId: app.databaseId,
      tableId: 'channel_sessions',
      rowId,
      data: {
        channel: 'ig_outbox',
        providerId,
        senderId: customerId.slice(0, 64),
        step: 'outbox',
        stateJson: JSON.stringify({ hashes: mergedHashes, mediaUntil: nextMediaUntil }),
        expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date(now).toISOString(),
      },
      permissions: [],
    });
  } catch {
    // Best-effort suppressor record.
  }
}

async function recordBotMid(providerId: string, sendPromise: Promise<string | undefined>): Promise<void> {
  const messageId = await sendPromise;
  if (!messageId) return;
  try {
    const app = getAppwriteServerServices();
    await app.tablesDB.upsertRow({
      databaseId: app.databaseId,
      tableId: 'channel_sessions',
      rowId: makeInstagramBotMidRowId(messageId),
      data: {
        channel: 'ig_bot_mid',
        providerId,
        senderId: makeInstagramMidHash(messageId),
        step: 'bot_mid',
        stateJson: '{}',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
      permissions: [],
    });
  } catch {
    // Non-fatal: app_id echo check still guards against self-trigger.
  }
}

async function clearInstagramBookingSession(providerId: string, senderId: string): Promise<void> {
  try {
    const app = getAppwriteServerServices();
    const nowIso = new Date().toISOString();
    await app.tablesDB.upsertRow({
      databaseId: app.databaseId,
      tableId: 'channel_sessions',
      rowId: makeInstagramSessionRowId(providerId, senderId),
      data: {
        channel: 'instagram',
        providerId,
        senderId: senderId.slice(0, 64),
        step: 'idle',
        stateJson: '{}',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: nowIso,
      },
      permissions: [],
    });
  } catch {
    // Non-fatal: session cleanup shouldn't block sending confirmation DM.
  }
}

export async function sendInstagramBookingConfirmation(
  provider: Provider,
  booking: Booking,
  service: Pick<Service, 'title'>,
  publicOrigin?: string,
): Promise<boolean> {
  const senderId = extractInstagramSenderIdFromBookingNotes(booking.notes);
  if (!provider.instagramAccessToken?.trim() || !senderId || !booking.qrToken) return false;

  const target = buildInstagramSendTarget(provider);
  const origin = resolvePublicOrigin(publicOrigin);
  const passUrl = `${origin}/check-in/${encodeURIComponent(booking.qrToken)}`;
  const qrImageUrl = `${origin}/api/check-in/${encodeURIComponent(booking.qrToken)}/qr`;

  const location = booking.locationMode === 'studio'
    ? getStudioLocationLinks({
        name: provider.name,
        address: provider.studioAddress,
        mapsUrl: provider.studioMapsUrl,
        lat: provider.studioLat,
        lng: provider.studioLng,
      })
    : null;

  const arStatus = booking.depositStatus === 'verified'
    ? 'تم تأكيد العربون ✅'
    : 'الدفع عند الحضور';
  const enStatus = booking.depositStatus === 'verified'
    ? 'Deposit Confirmed ✅'
    : 'Pay at Arrival';

  const text = [
    `🎉 تم تأكيد حجزك في ${provider.name}!`,
    `📌 الخدمة: ${service.title}`,
    `📅 الموعد: ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `💳 الحالة: ${arStatus}`,
    'ورّي صورة كود الدخول (QR) دي عند الوصول 👇',
    '',
    `🎉 Your booking at ${provider.name} is confirmed!`,
    `${service.title} · ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `Payment: ${enStatus}`,
    ...(location?.mapsUrl ? [`🗺️ Google Maps: ${location.mapsUrl}`] : []),
    `🎟️ رابط التذكرة / Pass: ${passUrl}`,
  ].join('\n');

  await recordInstagramBotOutbox(provider.$id, senderId, [text], true);
  await recordBotMid(provider.$id, sendInstagramTextMessage(target, senderId, text));
  await recordBotMid(provider.$id, sendInstagramImageMessage(target, senderId, qrImageUrl)).catch(() => {});
  await clearInstagramBookingSession(provider.$id, senderId);
  return true;
}

export async function sendInstagramReceiptRejectedNotice(
  provider: Provider,
  booking: Booking,
  serviceTitle: string,
): Promise<boolean> {
  const senderId = extractInstagramSenderIdFromBookingNotes(booking.notes);
  if (!provider.instagramAccessToken?.trim() || !senderId) return false;

  const target = buildInstagramSendTarget(provider);
  const msgText = [
    `⚠️ أهلاً ${booking.clientName}، ${provider.name} راجع الإيصال ومحتاج صورة أوضح أو تحويل صحيح لتأكيد حجز ${serviceTitle}. ابعت صورة الإيصال هنا تاني!`,
    '',
    `⚠️ Hi ${booking.clientName}, ${provider.name} reviewed your receipt and needs a clearer transfer screenshot to confirm ${serviceTitle}. Please reply with it here!`,
  ].join('\n');
  await recordInstagramBotOutbox(provider.$id, senderId, [msgText], false);
  await recordBotMid(provider.$id, sendInstagramTextMessage(target, senderId, msgText));
  return true;
}

export async function notifyInstagramBookingStatusChange(
  provider: Provider,
  before: Booking,
  after: Booking,
  service: Pick<Service, 'title'>,
  publicOrigin?: string,
): Promise<boolean> {
  const senderId = extractInstagramSenderIdFromBookingNotes(after.notes || before.notes);
  if (!provider.instagramAccessToken?.trim() || !senderId) return false;

  const target = buildInstagramSendTarget(provider);
  const previousStatus = before.bookingStatus;
  const nextStatus = after.bookingStatus;
  const scheduleChanged =
    before.bookingDate !== after.bookingDate ||
    before.startTime !== after.startTime ||
    before.endTime !== after.endTime;

  if (nextStatus === 'confirmed') {
    if (previousStatus === 'confirmed' && !scheduleChanged) return false;
    return sendInstagramBookingConfirmation(provider, after, service, publicOrigin);
  }

  if (nextStatus === 'checked_in') {
    if (previousStatus === 'checked_in') return false;
    const msgText = [
      `أهلاً بك يا ${after.clientName}! تم تسجيل دخولك في ${provider.name} لـ ${service.title} اليوم الساعة ${after.startTime} ✅`,
      '',
      `Welcome ${after.clientName}! You are checked in at ${provider.name} for ${service.title} today at ${after.startTime} ✅`,
    ].join('\n');
    await recordInstagramBotOutbox(provider.$id, senderId, [msgText], false);
    await recordBotMid(provider.$id, sendInstagramTextMessage(target, senderId, msgText));
    return true;
  }

  if (nextStatus === 'cancelled') {
    if (previousStatus === 'cancelled') return false;
    const msgText = [
      `تم إلغاء حجز ${service.title} في ${provider.name} يوم ${after.bookingDate} الساعة ${after.startTime}. تقدر تحجز وقت تاني في أي وقت!`,
      '',
      `Your ${service.title} booking at ${provider.name} on ${after.bookingDate} at ${after.startTime} was cancelled. You can book a new time anytime!`,
    ].join('\n');
    await recordInstagramBotOutbox(provider.$id, senderId, [msgText], false);
    await recordBotMid(provider.$id, sendInstagramTextMessage(target, senderId, msgText));
    await clearInstagramBookingSession(provider.$id, senderId);
    return true;
  }

  const noteText = (after.aiVerificationNote ?? '').trim();
  const rejectedDeposit =
    nextStatus === 'pending' &&
    after.depositStatus === 'unpaid' &&
    before.depositStatus !== 'unpaid' &&
    (noteText.startsWith('MANUAL_REJECTED:') || noteText.startsWith('AI_REJECTED:'));
  if (rejectedDeposit) {
    return sendInstagramReceiptRejectedNotice(provider, after, service.title);
  }

  if (nextStatus === 'pending' && (previousStatus !== 'pending' || scheduleChanged)) {
    const arHeader = scheduleChanged ? 'تم تغيير موعد حجزك 🕒' : 'حجزك قيد الانتظار ⏳';
    const enHeader = scheduleChanged ? 'Your booking time changed 🕒' : 'Your booking is pending ⏳';
    await sendInstagramTextMessage(
      target,
      senderId,
      [
        `${arHeader} — ${enHeader}`,
        `${service.title} · ${provider.name}: ${after.bookingDate} · ${after.startTime}–${after.endTime}`,
      ].join('\n'),
    );
    return true;
  }

  return false;
}
