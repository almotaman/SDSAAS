import 'server-only';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { getStudioLocationLinks } from '@/lib/studioLocationLinks';
import {
  extractWhatsAppSenderIdFromBookingNotes,
  makeWhatsAppSessionRowId,
} from '@/lib/whatsappCloud';
import {
  sendWhatsAppImageMessage,
  sendWhatsAppTextMessage,
  type WhatsAppSendTarget,
} from '@/lib/whatsappCloudServer';
import type { Booking, Provider, Service } from '@/types/booking';

function resolvePublicOrigin(publicOrigin?: string): string {
  const candidate = (publicOrigin || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.zahya.tech').trim();
  return candidate.replace(/\/+$/, '');
}

function getWhatsAppTarget(provider: Provider): WhatsAppSendTarget | null {
  const phoneNumberId = provider.whatsappPhoneNumberId?.trim();
  const accessToken = provider.whatsappAccessToken?.trim();
  if (!phoneNumberId || !accessToken) return null;
  return { phoneNumberId, accessToken };
}

async function clearWhatsAppBookingSession(providerId: string, senderId: string): Promise<void> {
  try {
    const app = getAppwriteServerServices();
    await app.tablesDB.upsertRow({
      databaseId: app.databaseId,
      tableId: 'channel_sessions',
      rowId: makeWhatsAppSessionRowId(providerId, senderId),
      data: {
        channel: 'whatsapp',
        providerId,
        senderId: senderId.slice(0, 64),
        step: 'idle',
        stateJson: '{}',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
      permissions: [],
    });
  } catch {
    // Non-fatal: session reset should not block sending booking updates.
  }
}

export async function sendWhatsAppBookingConfirmation(
  provider: Provider,
  booking: Booking,
  service: Pick<Service, 'title'>,
  publicOrigin?: string,
): Promise<boolean> {
  const target = getWhatsAppTarget(provider);
  const senderId = extractWhatsAppSenderIdFromBookingNotes(booking.notes);
  if (!target || !senderId || !booking.qrToken) return false;

  const origin = resolvePublicOrigin(publicOrigin);
  const passUrl = `${origin}/check-in/${encodeURIComponent(booking.qrToken)}`;
  const qrImageUrl = `${origin}/api/check-in/${encodeURIComponent(booking.qrToken)}/qr`;

  const location =
    booking.locationMode === 'studio'
      ? getStudioLocationLinks({
          name: provider.name,
          address: provider.studioAddress,
          mapsUrl: provider.studioMapsUrl,
          lat: provider.studioLat,
          lng: provider.studioLng,
        })
      : null;

  const arStatus = booking.depositStatus === 'verified' ? 'تم تأكيد العربون ✅' : 'الدفع عند الحضور';
  const enStatus = booking.depositStatus === 'verified' ? 'Deposit Confirmed ✅' : 'Pay at Arrival';

  const caption = [
    `🎉 تم تأكيد حجزك في ${provider.name}!`,
    `📌 الخدمة: ${service.title}`,
    `📅 الموعد: ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `💳 الحالة: ${arStatus}`,
    'ورّي كود الدخول (QR) ده عند الوصول 👇',
    '',
    `🎉 Your booking at ${provider.name} is confirmed!`,
    `${service.title} · ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `Payment: ${enStatus}`,
    ...(location?.mapsUrl ? [`🗺️ Google Maps: ${location.mapsUrl}`] : []),
    `🎟️ Pass link: ${passUrl}`,
  ].join('\n');

  try {
    await sendWhatsAppImageMessage(target, senderId, qrImageUrl, caption);
  } catch {
    await sendWhatsAppTextMessage(target, senderId, caption);
  }
  await clearWhatsAppBookingSession(provider.$id, senderId);
  return true;
}

export async function sendWhatsAppReceiptRejectedNotice(
  provider: Provider,
  booking: Booking,
  serviceTitle: string,
): Promise<boolean> {
  const target = getWhatsAppTarget(provider);
  const senderId = extractWhatsAppSenderIdFromBookingNotes(booking.notes);
  if (!target || !senderId) return false;

  const msgText = [
    `⚠️ أهلاً ${booking.clientName}، ${provider.name} راجع الإيصال ومحتاج صورة أوضح أو تحويل صحيح لتأكيد حجز ${serviceTitle}. ابعت صورة الإيصال هنا تاني!`,
    '',
    `⚠️ Hi ${booking.clientName}, ${provider.name} reviewed your receipt and needs a clearer transfer screenshot to confirm ${serviceTitle}. Please reply with it here!`,
  ].join('\n');
  await sendWhatsAppTextMessage(target, senderId, msgText);
  return true;
}

export async function notifyWhatsAppBookingStatusChange(
  provider: Provider,
  before: Booking,
  after: Booking,
  service: Pick<Service, 'title'>,
  publicOrigin?: string,
): Promise<boolean> {
  const target = getWhatsAppTarget(provider);
  const senderId = extractWhatsAppSenderIdFromBookingNotes(after.notes || before.notes);
  if (!target || !senderId) return false;

  const previousStatus = before.bookingStatus;
  const nextStatus = after.bookingStatus;
  const scheduleChanged =
    before.bookingDate !== after.bookingDate ||
    before.startTime !== after.startTime ||
    before.endTime !== after.endTime;

  if (nextStatus === 'confirmed') {
    if (previousStatus === 'confirmed' && !scheduleChanged) return false;
    return sendWhatsAppBookingConfirmation(provider, after, service, publicOrigin);
  }

  if (nextStatus === 'checked_in') {
    if (previousStatus === 'checked_in') return false;
    await sendWhatsAppTextMessage(
      target,
      senderId,
      [
        `أهلاً بك يا ${after.clientName}! تم تسجيل دخولك في ${provider.name} لـ ${service.title} اليوم الساعة ${after.startTime} ✅`,
        '',
        `Welcome ${after.clientName}! You are checked in at ${provider.name} for ${service.title} today at ${after.startTime} ✅`,
      ].join('\n'),
    );
    return true;
  }

  if (nextStatus === 'cancelled') {
    if (previousStatus === 'cancelled') return false;
    await sendWhatsAppTextMessage(
      target,
      senderId,
      [
        `تم إلغاء حجز ${service.title} في ${provider.name} يوم ${after.bookingDate} الساعة ${after.startTime}. تقدر تحجز وقت تاني في أي وقت!`,
        '',
        `Your ${service.title} booking at ${provider.name} on ${after.bookingDate} at ${after.startTime} was cancelled. You can book a new time anytime!`,
      ].join('\n'),
    );
    await clearWhatsAppBookingSession(provider.$id, senderId);
    return true;
  }

  const noteText = (after.aiVerificationNote ?? '').trim();
  const rejectedDeposit =
    nextStatus === 'pending' &&
    after.depositStatus === 'unpaid' &&
    before.depositStatus !== 'unpaid' &&
    (noteText.startsWith('MANUAL_REJECTED:') || noteText.startsWith('AI_REJECTED:'));
  if (rejectedDeposit) {
    return sendWhatsAppReceiptRejectedNotice(provider, after, service.title);
  }

  if (nextStatus === 'pending' && (previousStatus !== 'pending' || scheduleChanged)) {
    const arHeader = scheduleChanged ? 'تم تغيير موعد حجزك 🕒' : 'حجزك قيد الانتظار ⏳';
    const enHeader = scheduleChanged ? 'Your booking time changed 🕒' : 'Your booking is pending ⏳';
    await sendWhatsAppTextMessage(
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
