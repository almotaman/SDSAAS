import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { ID, Query, type Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import {
  getAppwriteServerServices,
  getProviderAvailability,
  getReceiptViewUrl,
  listAllRows,
} from '@/lib/appwriteServer';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import { deleteBookingReceipt } from '@/lib/cleanupExpiredBookings';
import { formatCurrency } from '@/lib/currencyPricing';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import {
  buildInstagramDateQuickReplies,
  buildInstagramServiceCarousel,
  buildInstagramServiceQuickReplies,
  buildInstagramSlotQuickReplies,
  makeInstagramDedupRowId,
  makeInstagramMidHash,
  makeInstagramSessionRowId,
  matchInstagramServiceSelection,
  parseInstagramWebhookEvents,
  verifyInstagramWebhookChallenge,
  verifyInstagramWebhookSignature,
  type InstagramDmSessionState,
  type InstagramDmStep,
  type InstagramWebhookMessagingEvent,
} from '@/lib/instagram';
import {
  buildInstagramSendTarget,
  downloadMetaMediaAttachment,
  sendInstagramGenericCarousel,
  sendInstagramImageMessage,
  sendInstagramQuickReplies,
  sendInstagramTextMessage,
  type InstagramSendTarget,
} from '@/lib/instagramServer';
import {
  computeMultiServiceQuote,
  formatBookingNotes,
  formatDurationLabel,
  parseBookingNotes,
} from '@/lib/multiServiceBooking';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { formatAiVerificationNote, type ReceiptDecision } from '@/lib/receiptDecision';
import { enforceRateLimit } from '@/lib/rateLimit';
import { computeConfiguredBookingQuote } from '@/lib/storefrontConfig';
import { getProviderAccessState } from '@/lib/subscription';
import {
  generateAvailableTimeSlots,
  generateTimeSlotOptions,
  type Booking,
  type Provider,
  type Service,
} from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CHANNEL_SESSIONS_TABLE = 'channel_sessions';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const AR_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;

type ChannelSessionRow = Models.Row & {
  channel: string;
  providerId: string;
  senderId: string;
  step: string;
  stateJson?: string;
  expiresAt?: string;
  updatedAt?: string;
};

function cairoToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysYmd(ymd: string, offset: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function isWorkingDayOpen(workingDays: string[], ymd: string): boolean {
  if (!Array.isArray(workingDays) || workingDays.length === 0) return true;
  const [y, m, d] = ymd.split('-').map(Number);
  const dayIdx = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const fullName = WEEKDAY_NAMES[dayIdx];
  const shortName = fullName.slice(0, 3);
  return workingDays.some((val) => {
    const clean = val.trim().toLowerCase();
    return clean === fullName || clean === shortName || clean === String(dayIdx);
  });
}

function openUpcomingDates(provider: Provider): Array<{ dateStr: string; label: string }> {
  const today = cairoToday();
  const result: Array<{ dateStr: string; label: string }> = [];
  for (let offset = 0; offset < 14 && result.length < 7; offset += 1) {
    const dateStr = addDaysYmd(today, offset);
    if (!isWorkingDayOpen(provider.workingDays ?? [], dateStr)) continue;
    const [y, m, d] = dateStr.split('-').map(Number);
    const dayIdx = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const label =
      offset === 0
        ? `اليوم ${m}/${d}`
        : offset === 1
          ? `غداً ${m}/${d}`
          : `${AR_DAYS[dayIdx]} ${m}/${d}`;
    result.push({ dateStr, label });
  }
  return result;
}

function resolveServiceCurrency(provider: Provider, service: Service): 'EGP' | 'SDG' {
  if (service.currencyMode === 'EGP') return 'EGP';
  if (service.currencyMode === 'SDG') return 'SDG';
  return provider.currencyMode === 'EGP' ? 'EGP' : 'SDG';
}

function formatPaymentHandles(provider: Provider): string {
  const lines: string[] = [];
  if (provider.instapayHandle) lines.push(`• InstaPay: ${provider.instapayHandle}`);
  if (provider.vodafoneCashNumber) lines.push(`• Vodafone Cash: ${provider.vodafoneCashNumber}`);
  if (provider.bankakAccount) lines.push(`• Bankak: ${provider.bankakAccount}`);
  return lines.join('\n');
}

function appwriteErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const v = error as { code?: unknown; status?: unknown };
  if (typeof v.code === 'number') return v.code;
  return typeof v.status === 'number' ? v.status : undefined;
}

async function claimMidDeduplication(
  providerId: string,
  mid: string,
): Promise<boolean> {
  const app = getAppwriteServerServices();
  const rowId = makeInstagramDedupRowId(mid);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  try {
    await app.tablesDB.createRow({
      databaseId: app.databaseId,
      tableId: CHANNEL_SESSIONS_TABLE,
      rowId,
      data: {
        channel: 'ig_mid',
        providerId,
        senderId: makeInstagramMidHash(mid),
        step: 'dedup',
        stateJson: '{}',
        expiresAt,
        updatedAt: nowIso,
      },
      permissions: [],
    });
    return true;
  } catch (error) {
    if (appwriteErrorStatus(error) === 409) {
      return false;
    }
    throw error;
  }
}

async function loadSession(
  providerId: string,
  senderId: string,
): Promise<{ step: InstagramDmStep; state: InstagramDmSessionState }> {
  const app = getAppwriteServerServices();
  const rowId = makeInstagramSessionRowId(providerId, senderId);
  try {
    const row = await app.tablesDB.getRow<ChannelSessionRow>(app.databaseId, CHANNEL_SESSIONS_TABLE, rowId);
    const expiresMs = row.expiresAt ? Date.parse(row.expiresAt) : 0;
    if (expiresMs && expiresMs < Date.now()) {
      return { step: 'idle', state: {} };
    }
    let state: InstagramDmSessionState = {};
    if (row.stateJson) {
      try {
        state = JSON.parse(row.stateJson) as InstagramDmSessionState;
      } catch {
        state = {};
      }
    }
    return {
      step: (row.step as InstagramDmStep) || 'idle',
      state,
    };
  } catch (error) {
    if (appwriteErrorStatus(error) === 404) {
      return { step: 'idle', state: {} };
    }
    throw error;
  }
}

async function saveSession(
  providerId: string,
  senderId: string,
  step: InstagramDmStep,
  state: InstagramDmSessionState,
): Promise<void> {
  const app = getAppwriteServerServices();
  const rowId = makeInstagramSessionRowId(providerId, senderId);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const data = {
    channel: 'instagram',
    providerId,
    senderId: senderId.slice(0, 64),
    step,
    stateJson: JSON.stringify(state).slice(0, 4000),
    expiresAt,
    updatedAt: nowIso,
  };
  await app.tablesDB.upsertRow({
    databaseId: app.databaseId,
    tableId: CHANNEL_SESSIONS_TABLE,
    rowId,
    data,
    permissions: [],
  });
}

async function sendQrConfirmationMessages(input: {
  target: InstagramSendTarget;
  senderId: string;
  provider: Provider;
  serviceTitle: string;
  bookingDate: string;
  startTime: string;
  qrToken: string;
  publicOrigin: string;
}): Promise<void> {
  const checkInUrl = `${input.publicOrigin}/check-in/${encodeURIComponent(input.qrToken)}`;
  const qrImageUrl = `${input.publicOrigin}/api/check-in/${encodeURIComponent(input.qrToken)}/qr`;
  await sendInstagramTextMessage(
    input.target,
    input.senderId,
    `✅ تم تأكيد حجزك في ${input.provider.name}!\n` +
      `📌 الخدمة: ${input.serviceTitle}\n` +
      `📅 الموعد: ${input.bookingDate} الساعة ${input.startTime}\n` +
      `🎟️ كود الدخول (QR): ${checkInUrl}\n\n` +
      `Booking confirmed for ${input.serviceTitle} on ${input.bookingDate} at ${input.startTime}. Show this QR pass upon arrival:`,
  );
  await sendInstagramImageMessage(input.target, input.senderId, qrImageUrl).catch(() => {});
}

async function sendServicesCarouselOrMenu(
  provider: Provider & Models.Row,
  senderId: string,
  services: Service[],
  publicOrigin?: string,
): Promise<void> {
  const target = buildInstagramSendTarget(provider);
  const activeServices = services.filter((s) => s.isActive);
  if (activeServices.length === 0) {
    await sendInstagramTextMessage(
      target,
      senderId,
      `أهلاً بك في ${provider.name}! لا توجد خدمات متاحة للحجز حالياً.\nWelcome to ${provider.name}! No services are open right now.`,
    );
    return;
  }

  await sendInstagramTextMessage(
    target,
    senderId,
    `أهلاً بك في ${provider.name}! 👋\nاختار الخدمة اللي عايز تحجزها 👇\nWelcome to ${provider.name}! Pick a service below:`,
  );

  const carousel = buildInstagramServiceCarousel(provider, activeServices, publicOrigin);
  const quickReplies = buildInstagramServiceQuickReplies(activeServices);
  let carouselSent = false;
  try {
    await sendInstagramGenericCarousel(target, senderId, carousel);
    carouselSent = true;
  } catch {
    // Fallback below handles sending quick replies without card images.
  }

  if (carouselSent) {
    await sendInstagramQuickReplies(
      target,
      senderId,
      '👇 اضغط على اسم الخدمة للحجز السريع:\n👇 Tap the service name below to book:',
      quickReplies,
    ).catch(() => {});
  } else {
    const listText = activeServices
      .slice(0, 10)
      .map((svc, idx) => `${idx + 1}. ${svc.title} (${formatDurationLabel(svc.durationMinutes)})`)
      .join('\n');
    await sendInstagramQuickReplies(target, senderId, listText, quickReplies);
  }
}

async function handleReceiptImageMessage(input: {
  provider: Provider & Models.Row;
  event: InstagramWebhookMessagingEvent;
  session: { step: InstagramDmStep; state: InstagramDmSessionState };
  services: (Service & Models.Row)[];
  publicOrigin: string;
}): Promise<void> {
  const { provider, event, session, services, publicOrigin } = input;
  const rawToken = provider.instagramAccessToken!;
  const target = buildInstagramSendTarget(provider);
  const app = getAppwriteServerServices();

  const providerBookings = await listAllRows<Booking & Models.Row>(
    app.tablesDB,
    app.databaseId,
    'bookings',
    [Query.equal('providerId', provider.$id)],
  );

  const senderMarker = `Instagram DM: ${event.senderId}`;
  const pendingBooking =
    (session.state.bookingId
      ? providerBookings.find((b) => b.$id === session.state.bookingId && b.bookingStatus === 'pending')
      : undefined) ??
    providerBookings
      .filter((b) => b.bookingStatus === 'pending' && (b.notes ?? '').includes(senderMarker))
      .sort((a, b) => (b.$createdAt ?? '').localeCompare(a.$createdAt ?? ''))[0];

  if (!pendingBooking) {
    const confirmedBooking = providerBookings
      .filter(
        (b) =>
          (b.bookingStatus === 'confirmed' || b.bookingStatus === 'checked_in') &&
          b.bookingDate >= cairoToday() &&
          (b.notes ?? '').includes(senderMarker),
      )
      .sort((a, b) => `${a.bookingDate} ${a.startTime}`.localeCompare(`${b.bookingDate} ${b.startTime}`))[0];
    if (confirmedBooking?.qrToken) {
      const parsed = parseBookingNotes(confirmedBooking.notes, services, confirmedBooking.serviceId);
      await sendQrConfirmationMessages({
        target,
        senderId: event.senderId,
        provider,
        serviceTitle: parsed.serviceNames.join(' + ') || 'Booking',
        bookingDate: confirmedBooking.bookingDate,
        startTime: confirmedBooking.startTime,
        qrToken: confirmedBooking.qrToken,
        publicOrigin,
      });
      return;
    }

    await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
    await saveSession(provider.$id, event.senderId, 'service', {});
    return;
  }

  let uploadedFileId: string | undefined;
  let receiptAttached = false;
  try {
    const { buffer, mimeType } = await downloadMetaMediaAttachment(event.imageUrls[0], rawToken);
    const mediaCheck = validateUploadedMedia(buffer, mimeType, {
      allowPdf: false,
      allowGenericBinaryClaim: true,
      maxBytes: MAX_RECEIPT_BYTES,
    });
    if (!mediaCheck.ok) {
      await sendInstagramTextMessage(
        target,
        event.senderId,
        'من فضلك ابعت صورة واضحة للإيصال (JPG أو PNG أو WEBP).\nPlease send a clear receipt image (JPG, PNG, or WEBP).',
      );
      return;
    }

    const uploaded = await app.storage.createFile(
      app.receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(buffer, `ig-receipt.${mediaCheck.extension}`),
    );
    uploadedFileId = uploaded.$id;
    const receiptUrl = getReceiptViewUrl(uploaded.$id);

    await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: pendingBooking.$id,
      data: { depositReceiptUrl: receiptUrl, depositStatus: 'pending_review' },
    });
    receiptAttached = true;

    if (pendingBooking.depositReceiptUrl && pendingBooking.depositReceiptUrl !== receiptUrl) {
      await deleteBookingReceipt(pendingBooking).catch(() => {});
    }

    const service = services.find((s) => s.$id === pendingBooking.serviceId);
    const parsedNotes = parseBookingNotes(pendingBooking.notes, services, pendingBooking.serviceId);
    const currency = parsedNotes.telegramCurrency ?? (service ? resolveServiceCurrency(provider, service) : 'SDG');
    const summaryTitle = parsedNotes.serviceNames.join(' + ') || service?.title || 'Appointment';

    let decision: ReceiptDecision = 'manual_review';
    let noteText = 'Received receipt via Instagram DM; pending owner review.';
    let txRef: string | null = null;
    let duplicateRef = false;

    try {
      const aiResult = await verifyDepositReceiptWithAI({
        imageBuffer: buffer,
        mimeType: mediaCheck.mimeType,
        expectedAmount: pendingBooking.depositRequired,
        currency,
        bookingCreatedAt: pendingBooking.$createdAt ?? new Date().toISOString(),
        studioPaymentHandles: {
          instapay: provider.instapayHandle,
          vodafoneCash: provider.vodafoneCashNumber,
          bankak: provider.bankakAccount,
        },
        bookingId: pendingBooking.$id,
      });
      decision = aiResult.decision;
      noteText = aiResult.note;
      txRef = aiResult.transactionRef;
      duplicateRef = aiResult.duplicateReference;
    } catch {
      // Fallback safely to manual_review if AI verifier errors.
    }

    const autoApproved =
      provider.autoApproveDeposits === true &&
      decision === 'verified' &&
      !duplicateRef;
    const finalBookingStatus: Booking['bookingStatus'] = autoApproved ? 'confirmed' : 'pending';
    const finalDepositStatus: Booking['depositStatus'] = autoApproved ? 'verified' : 'pending_review';
    const qrToken = pendingBooking.qrToken || randomUUID();

    await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: pendingBooking.$id,
      data: {
        bookingStatus: finalBookingStatus,
        depositStatus: finalDepositStatus,
        qrToken,
        qrStatus: 'active',
        aiVerificationNote: formatAiVerificationNote(autoApproved ? 'verified' : decision, noteText),
        ...(txRef && !duplicateRef ? { depositTransactionRef: txRef } : {}),
      },
    });

    await notifyOpsOnBookingEvent({
      provider,
      booking: {
        ...pendingBooking,
        bookingStatus: finalBookingStatus,
        depositStatus: finalDepositStatus,
        depositReceiptUrl: receiptUrl,
      },
      services,
      eventType: 'receipt_uploaded',
    }).catch(() => {});

    if (autoApproved) {
      await sendQrConfirmationMessages({
        target,
        senderId: event.senderId,
        provider,
        serviceTitle: summaryTitle,
        bookingDate: pendingBooking.bookingDate,
        startTime: pendingBooking.startTime,
        qrToken,
        publicOrigin,
      });
      await saveSession(provider.$id, event.senderId, 'idle', {});
    } else if (decision === 'rejected' || decision === 'unverified') {
      await sendInstagramTextMessage(
        target,
        event.senderId,
        `⚠️ الإيصال غير واضح أو غير مطابق لمبلغ العربون (${formatCurrency(pendingBooking.depositRequired, currency)}).\nابعت صورة أوضح هنا لتأكيد الحجز.\n\n⚠️ Receipt could not be verified. Please send a clearer transfer screenshot here.`,
      );
      await saveSession(provider.$id, event.senderId, 'awaiting_receipt', {
        ...session.state,
        bookingId: pendingBooking.$id,
      });
    } else {
      await sendInstagramTextMessage(
        target,
        event.senderId,
        `📩 استلمنا الإيصال لحجز ${summaryTitle} (${pendingBooking.bookingDate} الساعة ${pendingBooking.startTime})!\nالمتجر هيراجعه ويبعتلك كود الدخول هنا فوراً.\n\n📩 Receipt received! Once reviewed, we will send your QR pass right here.`,
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
    }
  } catch (err) {
    if (uploadedFileId && !receiptAttached) {
      await app.storage.deleteFile(app.receiptsBucketId, uploadedFileId).catch(() => {});
    }
    console.error('[instagram-webhook] Receipt processing failed.', {
      providerId: provider.$id,
      senderId: event.senderId,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    await sendInstagramTextMessage(
      target,
      event.senderId,
      'تعذر معالجة الصورة الآن، جرب تبعت صورة الإيصال تاني.\nCould not process the image right now. Please resend the receipt.',
    ).catch(() => {});
  }
}

async function handleInstagramEvent(
  event: InstagramWebhookMessagingEvent,
  publicOrigin: string,
): Promise<void> {
  const app = getAppwriteServerServices();
  const providerRes = await app.tablesDB.listRows<Provider & Models.Row>(
    app.databaseId,
    'providers',
    [Query.equal('instagramAccountId', event.accountId), Query.limit(2)],
  );
  const provider = providerRes.rows.find((row) => row.isActive && Boolean(row.instagramAccessToken?.trim()));
  if (!provider || !provider.instagramAccessToken?.trim()) {
    console.warn('[instagram-webhook] no matching active provider', { accountId: event.accountId });
    return;
  }

  const isFresh = await claimMidDeduplication(provider.$id, event.mid);
  if (!isFresh) {
    console.info('[instagram-webhook] duplicate mid skipped', { providerId: provider.$id });
    return;
  }

  const token = buildInstagramSendTarget(provider);
  const access = getProviderAccessState(provider);
  if (access.isExpired) {
    await sendInstagramTextMessage(
      token,
      event.senderId,
      `عذراً، الحجز التلقائي متوقف مؤقتاً لدى ${provider.name}.\nOnline booking is temporarily paused for ${provider.name}.`,
    ).catch(() => {});
    return;
  }

  const services = await listAllRows<Service & Models.Row>(app.tablesDB, app.databaseId, 'services', [
    Query.equal('providerId', provider.$id),
    Query.equal('isActive', true),
  ]);
  const session = await loadSession(provider.$id, event.senderId);

  if (event.imageUrls.length > 0) {
    await handleReceiptImageMessage({
      provider,
      event,
      session,
      services,
      publicOrigin,
    });
    return;
  }

  const payload = event.postbackPayload || event.quickReplyPayload;
  const text = event.text.trim();

  const isGreetingOrReset =
    payload === 'IG_RESET' ||
    /^(?:\/?(?:start|menu|book|hi|hello|hey|reset|cancel|services)|احجز|حجز|مرحبا|أهلا|اهلا|سلام|السلام|السلام عليكم|القائمة|الخدمات|بدء|ابدأ|الغاء|إلغاء)$/i.test(
      text,
    );

  if (isGreetingOrReset || (session.step === 'idle' && !payload)) {
    await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
    await saveSession(provider.$id, event.senderId, 'service', {});
    return;
  }

  // Step 1 -> Service selected
  const matchedService = matchInstagramServiceSelection(
    services,
    payload,
    text,
    session.step === 'service',
  );
  if (payload.startsWith('IG_SVC:') || matchedService) {
    if (!matchedService || !matchedService.isActive) {
      await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }

    const openDates = openUpcomingDates(provider);
    if (openDates.length === 0) {
      await sendInstagramTextMessage(
        token,
        event.senderId,
        'عذراً، لا توجد أيام عمل متاحة حالياً. تواصل معنا لاحقاً!\nSorry, no open working days right now.',
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
      return;
    }

    const nextState: InstagramDmSessionState = { selectedServiceId: matchedService.$id };
    await saveSession(provider.$id, event.senderId, 'date', nextState);
    await sendInstagramQuickReplies(
      token,
      event.senderId,
      `ممتاز! اخترت: ${matchedService.title} ✅\nاختار اليوم المناسب لك 📅\nPicked: ${matchedService.title}. Choose a day:`,
      buildInstagramDateQuickReplies(openDates),
    );
    return;
  }

  // Step 2 -> Date selected
  if (payload.startsWith('IG_DATE:') || (session.step === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(text))) {
    const pickedDate = payload.startsWith('IG_DATE:') ? payload.slice('IG_DATE:'.length) : text;
    const service = services.find((s) => s.$id === session.state.selectedServiceId);
    if (!service || !/^\d{4}-\d{2}-\d{2}$/.test(pickedDate) || pickedDate < cairoToday()) {
      await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }

    const bookings = await getProviderAvailability(provider, pickedDate);
    const slotOptions = generateTimeSlotOptions({
      provider,
      service,
      date: pickedDate,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers: Object.fromEntries(services.map((item) => [item.$id, item.bufferMinutes])),
    });
    const openTimes = slotOptions.filter((s) => s.available).map((s) => s.startTime);
    if (openTimes.length === 0) {
      const openDates = openUpcomingDates(provider).filter((d) => d.dateStr !== pickedDate);
      await sendInstagramQuickReplies(
        token,
        event.senderId,
        `مفيش أوقات فاضية يوم ${pickedDate}. جرب يوم تاني 👇\nNo open times on ${pickedDate}. Pick another day:`,
        buildInstagramDateQuickReplies(openDates),
      );
      return;
    }

    const nextState: InstagramDmSessionState = {
      ...session.state,
      bookingDate: pickedDate,
    };
    await saveSession(provider.$id, event.senderId, 'slot', nextState);
    await sendInstagramQuickReplies(
      token,
      event.senderId,
      `الأوقات المتاحة ليوم ${pickedDate} 🕒\nاختار الساعة المناسبة:\nOpen times for ${pickedDate}:`,
      buildInstagramSlotQuickReplies(openTimes),
    );
    return;
  }

  // Step 3 -> Time slot selected
  if (payload.startsWith('IG_SLOT:') || (session.step === 'slot' && /^\d{2}:\d{2}$/.test(text))) {
    const pickedTime = payload.startsWith('IG_SLOT:') ? payload.slice('IG_SLOT:'.length) : text;
    const service = services.find((s) => s.$id === session.state.selectedServiceId);
    const bookingDate = session.state.bookingDate;
    if (!service || !bookingDate) {
      await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }

    const bookings = await getProviderAvailability(provider, bookingDate);
    const openSlots = generateAvailableTimeSlots({
      provider,
      service,
      date: bookingDate,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers: Object.fromEntries(services.map((item) => [item.$id, item.bufferMinutes])),
    });
    if (!openSlots.some((s) => s.startTime === pickedTime)) {
      await sendInstagramQuickReplies(
        token,
        event.senderId,
        `الوقت ${pickedTime} لم يعد متاحاً. اختار وقت تاني 👇\nSlot ${pickedTime} was taken. Pick another:`,
        buildInstagramSlotQuickReplies(openSlots.map((s) => s.startTime)),
      );
      return;
    }

    if (provider.offersHomeService) {
      const nextState: InstagramDmSessionState = {
        ...session.state,
        startTime: pickedTime,
      };
      await saveSession(provider.$id, event.senderId, 'location', nextState);
      await sendInstagramQuickReplies(
        token,
        event.senderId,
        'تحب الموعد فين؟ 📍\nWhere would you like the appointment?',
        [
          { content_type: 'text', title: 'في الفرع · Studio', payload: 'IG_LOC:studio' },
          { content_type: 'text', title: 'زيارة لموقعي · Home', payload: 'IG_LOC:home' },
        ],
      );
      return;
    }

    const nextState: InstagramDmSessionState = {
      ...session.state,
      startTime: pickedTime,
      locationMode: 'studio',
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await sendInstagramTextMessage(
      token,
      event.senderId,
      `رائع! تم اختيار الساعة ${pickedTime} 🕒\nاكتب اسمك الكامل دلوقتي:\nGreat! Please reply with your full name:`,
    );
    return;
  }

  // Optional Location step
  if (payload === 'IG_LOC:studio' || payload === 'IG_LOC:home' || session.step === 'location') {
    const isHome = payload === 'IG_LOC:home' || /home|منزل|بيت|خارج/i.test(text);
    const locationMode = isHome ? 'home' : 'studio';
    if (isHome) {
      await saveSession(provider.$id, event.senderId, 'address', {
        ...session.state,
        locationMode,
      });
      await sendInstagramTextMessage(
        token,
        event.senderId,
        'اكتب عنوان الزيارة بالتفصيل 📍\nPlease reply with your full address for the visit:',
      );
      return;
    }
    await saveSession(provider.$id, event.senderId, 'name', {
      ...session.state,
      locationMode: 'studio',
    });
    await sendInstagramTextMessage(
      token,
      event.senderId,
      'اكتب اسمك الكامل لتسجيل الحجز:\nPlease reply with your full name:',
    );
    return;
  }

  // Optional Home Address step
  if (session.step === 'address') {
    if (text.length < 4) {
      await sendInstagramTextMessage(token, event.senderId, 'اكتب عنوان أوضح لو سمحت.\nPlease enter a clearer address.');
      return;
    }
    await saveSession(provider.$id, event.senderId, 'name', {
      ...session.state,
      clientAddress: text.slice(0, 256),
    });
    await sendInstagramTextMessage(
      token,
      event.senderId,
      'شكراً! دلوقتي اكتب اسمك الكامل:\nThanks! Now please send your full name:',
    );
    return;
  }

  // Step 4 -> Full Name entered
  if (session.step === 'name') {
    if (text.length < 2) {
      await sendInstagramTextMessage(token, event.senderId, 'اكتب اسمك الكامل لو سمحت.\nPlease send your full name.');
      return;
    }
    await saveSession(provider.$id, event.senderId, 'phone', {
      ...session.state,
      clientName: text.slice(0, 100),
    });
    await sendInstagramTextMessage(
      token,
      event.senderId,
      'ممتاز! اكتب رقم الواتساب / الموبايل للتواصل 📱\nAlmost done — reply with your WhatsApp / phone number:',
    );
    return;
  }

  // Step 5 -> Phone entered -> Create authoritative Booking
  if (session.step === 'phone') {
    const cleanPhone = text.replace(/[^\d+\s()-]/g, '').trim();
    const digitsCount = cleanPhone.replace(/\D/g, '').length;
    if (digitsCount < 7 || digitsCount > 18) {
      await sendInstagramTextMessage(
        token,
        event.senderId,
        'من فضلك اكتب رقم موبايل أو واتساب صحيح.\nPlease reply with a valid phone / WhatsApp number.',
      );
      return;
    }

    const service = services.find((s) => s.$id === session.state.selectedServiceId);
    const bookingDate = session.state.bookingDate;
    const startTime = session.state.startTime;
    const clientName = session.state.clientName?.trim();
    if (!service || !bookingDate || !startTime || !clientName) {
      await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }

    const liveBookings = await getProviderAvailability(provider, bookingDate);
    const openSlots = generateAvailableTimeSlots({
      provider,
      service,
      date: bookingDate,
      workingHours: WORKING_HOURS,
      bookings: liveBookings,
      bookedServiceBuffers: Object.fromEntries(services.map((item) => [item.$id, item.bufferMinutes])),
    });
    const matchedSlot = openSlots.find((s) => s.startTime === startTime);
    if (!matchedSlot) {
      await saveSession(provider.$id, event.senderId, 'slot', {
        ...session.state,
        startTime: undefined,
      });
      await sendInstagramQuickReplies(
        token,
        event.senderId,
        `الموعد ${startTime} اتاخد لحظياً. اختار وقت تاني متاح 👇\nThat time was just booked. Pick another slot:`,
        buildInstagramSlotQuickReplies(openSlots.map((s) => s.startTime)),
      );
      return;
    }

    const locationMode: Booking['locationMode'] =
      session.state.locationMode === 'home' && provider.offersHomeService ? 'home' : 'studio';
    const currency = resolveServiceCurrency(provider, service);
    const baseQuote = computeMultiServiceQuote(provider, [service], currency);
    const configuredQuote = computeConfiguredBookingQuote({
      provider,
      services: [service],
      currency: baseQuote.currency,
      locationMode,
    });

    const formattedNotes = formatBookingNotes({
      services: [service],
      totalDurationMinutes: baseQuote.totalDurationMinutes,
      telegramCurrency: currency,
      clientNotes: `Instagram DM: ${event.senderId}`,
    });

    const noDeposit = configuredQuote.depositRequired === 0;
    const qrToken = randomUUID();
    const bookingData = {
      providerId: provider.$id,
      serviceId: service.$id,
      clientName,
      clientWhatsapp: cleanPhone.slice(0, 32),
      bookingDate,
      startTime: matchedSlot.startTime,
      endTime: matchedSlot.endTime,
      locationMode,
      ...(locationMode === 'home' && session.state.clientAddress
        ? { clientAddress: session.state.clientAddress }
        : {}),
      totalPrice: configuredQuote.totalPrice,
      depositRequired: configuredQuote.depositRequired,
      depositStatus: noDeposit ? ('verified' as const) : ('unpaid' as const),
      bookingStatus: noDeposit ? ('confirmed' as const) : ('pending' as const),
      qrToken,
      qrStatus: 'active' as const,
      ...(formattedNotes ? { notes: formattedNotes } : {}),
    };

    const created = await app.tablesDB.createRow<Booking & Models.Row>({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: ID.unique(),
      data: bookingData,
    });

    await notifyOpsOnBookingEvent({
      provider,
      booking: created,
      services,
      eventType: 'new_booking',
    }).catch(() => {});

    if (noDeposit) {
      await sendQrConfirmationMessages({
        target: token,
        senderId: event.senderId,
        provider,
        serviceTitle: service.title,
        bookingDate,
        startTime: matchedSlot.startTime,
        qrToken,
        publicOrigin,
      });
      await saveSession(provider.$id, event.senderId, 'idle', {});
      return;
    }

    await saveSession(provider.$id, event.senderId, 'awaiting_receipt', {
      ...session.state,
      bookingId: created.$id,
    });
    const handles = formatPaymentHandles(provider);
    await sendInstagramTextMessage(
      token,
      event.senderId,
      `📌 تم حجز موعدك مبدئياً في ${provider.name}!\n` +
        `الخدمة: ${service.title}\n` +
        `الموعد: ${bookingDate} الساعة ${matchedSlot.startTime}\n` +
        `💰 الإجمالي: ${formatCurrency(configuredQuote.totalPrice, currency)}\n` +
        `💳 العربون المطلوب: ${formatCurrency(configuredQuote.depositRequired, currency)}\n` +
        (handles ? `\nحوّل العربون على:\n${handles}\n` : '') +
        `\n📸 ابعت صورة الإيصال هنا دلوقتي لتأكيد الموعد واستلام كود QR فوراً!\n` +
        `Slot held! Send ${formatCurrency(configuredQuote.depositRequired, currency)} deposit and reply with your receipt photo here to confirm & receive your QR pass.`,
    );
    return;
  }

  // Fallback for awaiting_receipt without image or unexpected state
  if (session.step === 'awaiting_receipt') {
    if (session.state.bookingId) {
      const latest = await app.tablesDB
        .getRow<Booking & Models.Row>(app.databaseId, 'bookings', session.state.bookingId)
        .catch(() => null);
      if (latest && (latest.bookingStatus === 'confirmed' || latest.bookingStatus === 'checked_in') && latest.qrToken) {
        const parsed = parseBookingNotes(latest.notes, services, latest.serviceId);
        await sendQrConfirmationMessages({
          target: token,
          senderId: event.senderId,
          provider,
          serviceTitle: parsed.serviceNames.join(' + ') || 'Booking',
          bookingDate: latest.bookingDate,
          startTime: latest.startTime,
          qrToken: latest.qrToken,
          publicOrigin,
        });
        await saveSession(provider.$id, event.senderId, 'idle', {});
        return;
      }
      if (!latest || ['cancelled', 'expired', 'completed'].includes(latest.bookingStatus)) {
        await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
        await saveSession(provider.$id, event.senderId, 'service', {});
        return;
      }
    }
    await sendInstagramTextMessage(
      token,
      event.senderId,
      '📸 بانتظار صورة إيصال التحويل لتأكيد الموعد (أو اكتب "الغاء" لبدء حجز جديد).\nPlease send your receipt screenshot photo here (or reply "menu" to start over).',
    );
    return;
  }

  await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
  await saveSession(provider.$id, event.senderId, 'service', {});
}

export async function GET(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'instagram-webhook-verify',
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const result = verifyInstagramWebhookChallenge(
    new URL(request.url).searchParams,
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
  );
  if (!result.ok) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  return new Response(result.challenge, {
    status: 200,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'instagram-webhook',
    limit: 240,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const rawBody = Buffer.from(await request.arrayBuffer());
  const sigHeader = request.headers.get('x-hub-signature-256');
  if (!verifyInstagramWebhookSignature(rawBody, sigHeader, process.env.INSTAGRAM_APP_SECRET)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const publicOrigin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
    new URL(request.url).origin;
  const events = parseInstagramWebhookEvents(parsedBody);
  const rootObj = parsedBody && typeof parsedBody === 'object' ? (parsedBody as { object?: unknown; entry?: unknown[] }) : null;

  console.info('[instagram-webhook] received', {
    object: rootObj?.object ?? null,
    entryCount: Array.isArray(rootObj?.entry) ? rootObj.entry.length : 0,
    parsedCount: events.length,
    kinds: events.map((ev) => ({
      hasPostback: Boolean(ev.postbackPayload),
      hasQuickReply: Boolean(ev.quickReplyPayload),
      hasText: Boolean(ev.text),
      imageCount: ev.imageUrls.length,
    })),
  });

  for (const event of events) {
    await handleInstagramEvent(event, publicOrigin).catch((error) => {
      console.error('[instagram-webhook] Failed to handle DM event.', {
        accountId: event.accountId,
        senderId: event.senderId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    });
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
