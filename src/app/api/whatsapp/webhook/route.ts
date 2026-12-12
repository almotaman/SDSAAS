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
  computeMultiServiceQuote,
  formatBookingNotes,
  parseBookingNotes,
} from '@/lib/multiServiceBooking';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { enforceRateLimit } from '@/lib/rateLimit';
import { formatAiVerificationNote, type ReceiptDecision } from '@/lib/receiptDecision';
import { computeConfiguredBookingQuote } from '@/lib/storefrontConfig';
import { getProviderAccessState } from '@/lib/subscription';
import { sendTelegramMessage } from '@/lib/telegram';
import { notifyWhatsAppBookingStatusChange, sendWhatsAppBookingConfirmation } from '@/lib/whatsappBookingConfirmation';
import {
  buildWhatsAppDateListPayload,
  buildWhatsAppHumanHandoffButtons,
  buildWhatsAppLocationButtons,
  buildWhatsAppNavButtons,
  buildWhatsAppPhoneButtons,
  buildWhatsAppServiceListPayload,
  buildWhatsAppSlotListPayload,
  clampWaText,
  classifyWhatsAppGlobalAction,
  extractWhatsAppSenderIdFromBookingNotes,
  isLikelyWhatsAppQuestion,
  makeWhatsAppDedupRowId,
  makeWhatsAppMidHash,
  makeWhatsAppSessionRowId,
  matchWhatsAppServiceSelection,
  parseWhatsAppWebhookEvents,
  stepBackWhatsAppSession,
  verifyWhatsAppWebhookChallenge,
  verifyWhatsAppWebhookSignature,
  type WhatsAppDmSessionState,
  type WhatsAppDmStep,
  type WhatsAppWebhookEvent,
} from '@/lib/whatsappCloud';
import {
  downloadWhatsAppMedia,
  sendWhatsAppInteractiveMessage,
  sendWhatsAppTextMessage,
  type WhatsAppSendTarget,
} from '@/lib/whatsappCloudServer';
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
const HUMAN_HANDOFF_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const AR_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;

function cairoToday(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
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
    const [, m, d] = dateStr.split('-').map(Number);
    const dayIdx = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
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

function getTarget(provider: Provider): WhatsAppSendTarget {
  return {
    phoneNumberId: provider.whatsappPhoneNumberId?.trim() ?? '',
    accessToken: provider.whatsappAccessToken?.trim() ?? '',
  };
}

async function claimWaMidDeduplication(providerId: string, mid: string): Promise<boolean> {
  const app = getAppwriteServerServices();
  const rowId = makeWhatsAppDedupRowId(mid);
  try {
    await app.tablesDB.createRow({
      databaseId: app.databaseId,
      tableId: CHANNEL_SESSIONS_TABLE,
      rowId,
      data: {
        channel: 'wa_dedup',
        providerId,
        senderId: makeWhatsAppMidHash(mid),
        step: 'processed',
        stateJson: '{}',
        expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
        updatedAt: new Date().toISOString(),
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
): Promise<{ step: WhatsAppDmStep; state: WhatsAppDmSessionState }> {
  const app = getAppwriteServerServices();
  const rowId = makeWhatsAppSessionRowId(providerId, senderId);
  try {
    const row = await app.tablesDB.getRow<
      Models.Row & { step?: string; stateJson?: string; expiresAt?: string }
    >(app.databaseId, CHANNEL_SESSIONS_TABLE, rowId);
    if (row.expiresAt && Date.parse(row.expiresAt) < Date.now()) {
      return { step: 'idle', state: {} };
    }
    const validSteps: WhatsAppDmStep[] = [
      'idle',
      'service',
      'date',
      'slot',
      'location',
      'address',
      'name',
      'phone',
      'awaiting_receipt',
      'human_handoff',
    ];
    const step = validSteps.includes(row.step as WhatsAppDmStep)
      ? (row.step as WhatsAppDmStep)
      : 'idle';
    const state = row.stateJson ? (JSON.parse(row.stateJson) as WhatsAppDmSessionState) : {};
    return { step, state };
  } catch {
    return { step: 'idle', state: {} };
  }
}

async function saveSession(
  providerId: string,
  senderId: string,
  step: WhatsAppDmStep,
  state: WhatsAppDmSessionState,
): Promise<void> {
  const app = getAppwriteServerServices();
  const rowId = makeWhatsAppSessionRowId(providerId, senderId);
  const nowIso = new Date().toISOString();
  await app.tablesDB.upsertRow({
    databaseId: app.databaseId,
    tableId: CHANNEL_SESSIONS_TABLE,
    rowId,
    data: {
      channel: 'whatsapp',
      providerId,
      senderId: senderId.slice(0, 64),
      step,
      stateJson: JSON.stringify(state),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      updatedAt: nowIso,
    },
    permissions: [],
  });
}

async function sendServicesMenu(
  provider: Provider & Models.Row,
  senderId: string,
  services: Service[],
  page = 0,
): Promise<void> {
  const target = getTarget(provider);
  const activeServices = services.filter((s) => s.isActive);
  if (activeServices.length === 0) {
    await sendWhatsAppTextMessage(
      target,
      senderId,
      `أهلاً بك في ${provider.name}! لا توجد خدمات متاحة للحجز حالياً.\nWelcome to ${provider.name}! No services are open right now.`,
    );
    return;
  }
  await sendWhatsAppInteractiveMessage(
    target,
    senderId,
    buildWhatsAppServiceListPayload(provider, activeServices, page),
  );
}

async function enterHumanHandoff(input: {
  provider: Provider & Models.Row;
  senderId: string;
  state: WhatsAppDmSessionState;
  services: Service[];
  reason: 'client_request' | 'unrecognized_limit';
  customerMessageText?: string;
}): Promise<void> {
  const { provider, senderId, state, services, customerMessageText } = input;
  await saveSession(provider.$id, senderId, 'human_handoff', {
    ...state,
    unrecognizedCount: 0,
    handoffBy: input.reason,
    handoffUntil: Date.now() + HUMAN_HANDOFF_TTL_MS,
  });

  const target = getTarget(provider);
  await sendWhatsAppInteractiveMessage(
    target,
    senderId,
    buildWhatsAppHumanHandoffButtons(
      `تم تحويل المحادثة لفريق العمل في ${provider.name} ✅ هيردوا عليك هنا قريباً.\nالبوت التلقائي متوقف مؤقتاً — لو حابب ترجع للحجز الآلي اضغط تحت في أي وقت.\n\nConnected you with our team ✅ Auto-booking is paused. Tap below anytime to return to auto-booking:`,
    ),
  ).catch(() => {});

  if (provider.opsTelegramBotToken && provider.opsOwnerTelegramChatId) {
    const svcTitle = state.selectedServiceId
      ? services.find((s) => s.$id === state.selectedServiceId)?.title
      : undefined;
    const contextParts = [
      ...(svcTitle ? [`الخدمة: ${svcTitle}`] : []),
      ...(state.bookingDate ? [`التاريخ: ${state.bookingDate}`] : []),
      ...(state.startTime ? [`الوقت: ${state.startTime}`] : []),
    ];
    const rowId = makeWhatsAppSessionRowId(provider.$id, senderId);
    const alertText = [
      `💬 عميل على واتساب (${senderId}) محتاج رد بشري · WhatsApp Human Handoff`,
      ...(customerMessageText ? [`📩 "${customerMessageText.slice(0, 140)}"`] : []),
      ...(contextParts.length > 0 ? [contextParts.join(' · ')] : []),
      'البوت متوقف تلقائياً لمدة ساعتين لهذا العميل.',
    ].join('\n');
    await sendTelegramMessage(
      provider.opsTelegramBotToken,
      provider.opsOwnerTelegramChatId,
      alertText,
      {
        inline_keyboard: [
          [{ text: '🤖 تشغيل البوت تاني للعميل · Resume Bot', callback_data: `ch_resume:${rowId}` }],
        ],
      },
    ).catch(() => {});
  }
}

async function promptCurrentStep(input: {
  provider: Provider & Models.Row;
  senderId: string;
  contactName?: string;
  services: (Service & Models.Row)[];
  step: WhatsAppDmStep;
  state: WhatsAppDmSessionState;
  prefix?: string;
}): Promise<void> {
  const { provider, senderId, contactName, services, step, state, prefix } = input;
  const target = getTarget(provider);
  const service = state.selectedServiceId
    ? services.find((s) => s.$id === state.selectedServiceId)
    : undefined;

  if (step === 'service' || step === 'idle') {
    await sendServicesMenu(provider, senderId, services, state.servicePage ?? 0);
    await saveSession(provider.$id, senderId, 'service', {
      ...(state.servicePage ? { servicePage: state.servicePage } : {}),
    });
    return;
  }

  if (step === 'date') {
    if (!service) {
      await sendServicesMenu(provider, senderId, services, 0);
      await saveSession(provider.$id, senderId, 'service', {});
      return;
    }
    const openDates = openUpcomingDates(provider);
    if (openDates.length === 0) {
      await sendWhatsAppTextMessage(
        target,
        senderId,
        'عذراً، لا توجد أيام عمل متاحة حالياً.\nSorry, no open working days right now.',
      );
      await saveSession(provider.$id, senderId, 'idle', {});
      return;
    }
    await sendWhatsAppInteractiveMessage(
      target,
      senderId,
      buildWhatsAppDateListPayload(openDates, service.title, prefix),
    );
    return;
  }

  if (step === 'slot') {
    if (!service || !state.bookingDate) {
      await sendServicesMenu(provider, senderId, services, 0);
      await saveSession(provider.$id, senderId, 'service', {});
      return;
    }
    const bookings = await getProviderAvailability(provider, state.bookingDate);
    const slotOptions = generateTimeSlotOptions({
      provider,
      service,
      date: state.bookingDate,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers: Object.fromEntries(services.map((item) => [item.$id, item.bufferMinutes])),
    });
    const openTimes = slotOptions.filter((s) => s.available).map((s) => s.startTime);
    if (openTimes.length === 0) {
      const openDates = openUpcomingDates(provider).filter((d) => d.dateStr !== state.bookingDate);
      await saveSession(provider.$id, senderId, 'date', {
        ...state,
        bookingDate: undefined,
        slotPage: undefined,
      });
      await sendWhatsAppInteractiveMessage(
        target,
        senderId,
        buildWhatsAppDateListPayload(
          openDates,
          service.title,
          `مفيش أوقات فاضية يوم ${state.bookingDate}. اختار يوم تاني 📅:\nNo open times on ${state.bookingDate}:`,
        ),
      );
      return;
    }
    await sendWhatsAppInteractiveMessage(
      target,
      senderId,
      buildWhatsAppSlotListPayload(
        openTimes,
        state.bookingDate,
        service.title,
        state.slotPage ?? 0,
        prefix,
      ),
    );
    return;
  }

  if (step === 'location') {
    const bodyText = `${prefix ? `${prefix}\n` : ''}📍 تحب الموعد فين؟\nWhere would you like the appointment?`;
    await sendWhatsAppInteractiveMessage(
      target,
      senderId,
      buildWhatsAppLocationButtons(bodyText),
    );
    return;
  }

  if (step === 'address') {
    const bodyText = `${prefix ? `${prefix}\n` : ''}اكتب عنوان الزيارة بالتفصيل 📍\nPlease reply with your full address:`;
    await sendWhatsAppInteractiveMessage(
      target,
      senderId,
      buildWhatsAppNavButtons(bodyText, { back: true, human: true, reset: true }),
    );
    return;
  }

  if (step === 'name') {
    const profileHint = contactName?.trim()
      ? `\n(أو اضغط لاستخدام الاسم المسجل: "${clampWaText(contactName, 40)}")`
      : '';
    const bodyText = `${prefix ? `${prefix}\n` : ''}اكتب اسمك الكامل لتسجيل الحجز 👤${profileHint}\nPlease reply with your full name:`;
    if (contactName && contactName.trim().length >= 2) {
      await sendWhatsAppInteractiveMessage(target, senderId, {
        type: 'button',
        body: { text: bodyText },
        action: {
          buttons: [
            {
              type: 'reply',
              reply: { id: 'WA_USE_NAME', title: clampWaText('👤 الاسم من واتساب', 20) },
            },
            {
              type: 'reply',
              reply: { id: 'WA_BACK', title: clampWaText('⬅️ رجوع · Back', 20) },
            },
            {
              type: 'reply',
              reply: { id: 'WA_RESET', title: clampWaText('🔄 من الأول · Reset', 20) },
            },
          ],
        },
      });
      return;
    }
    await sendWhatsAppInteractiveMessage(
      target,
      senderId,
      buildWhatsAppNavButtons(bodyText, { back: true, human: true, reset: true }),
    );
    return;
  }

  if (step === 'phone') {
    const bodyText =
      `${prefix ? `${prefix}\n` : ''}اضغط تحت لتأكيد رقم الواتساب ده (+${senderId}) أو اكتب رقم آخر 📱\nTap below to use this WhatsApp number or reply with another phone:`;
    await sendWhatsAppInteractiveMessage(target, senderId, buildWhatsAppPhoneButtons(bodyText));
    return;
  }

  if (step === 'awaiting_receipt') {
    const bodyText = `${prefix ? `${prefix}\n` : ''}📸 ابعت صورة إيصال التحويل هنا لتأكيد الحجز.\nPlease send your deposit receipt screenshot here.`;
    await sendWhatsAppInteractiveMessage(
      target,
      senderId,
      buildWhatsAppNavButtons(bodyText, { human: true, reset: true }),
    );
  }
}

async function handleReceiptImageMessage(input: {
  provider: Provider & Models.Row;
  event: WhatsAppWebhookEvent;
  session: { step: WhatsAppDmStep; state: WhatsAppDmSessionState };
  services: (Service & Models.Row)[];
  publicOrigin: string;
}): Promise<void> {
  const { provider, event, session, services, publicOrigin } = input;
  const target = getTarget(provider);
  const app = getAppwriteServerServices();

  let pendingBooking: (Booking & Models.Row) | null = null;
  if (session.state.bookingId) {
    try {
      const candidate = await app.tablesDB.getRow<Booking & Models.Row>(
        app.databaseId,
        'bookings',
        session.state.bookingId,
      );
      if (candidate.providerId === provider.$id && candidate.bookingStatus === 'pending') {
        pendingBooking = candidate;
      }
    } catch {
      pendingBooking = null;
    }
  }

  if (!pendingBooking) {
    const recentRows = await listAllRows<Booking & Models.Row>(
      app.tablesDB,
      app.databaseId,
      'bookings',
      [
        Query.equal('providerId', provider.$id),
        Query.equal('bookingStatus', 'pending'),
      ],
    );
    pendingBooking =
      recentRows
        .filter((row) => extractWhatsAppSenderIdFromBookingNotes(row.notes) === event.senderId)
        .sort((a, b) => (b.$createdAt ?? '').localeCompare(a.$createdAt ?? ''))[0] ?? null;
  }

  if (!pendingBooking) {
    const confirmedRows = await listAllRows<Booking & Models.Row>(
      app.tablesDB,
      app.databaseId,
      'bookings',
      [
        Query.equal('providerId', provider.$id),
        Query.equal('bookingStatus', 'confirmed'),
      ],
    );
    const confirmedBooking = confirmedRows
      .filter((row) => extractWhatsAppSenderIdFromBookingNotes(row.notes) === event.senderId)
      .sort((a, b) => `${a.bookingDate} ${a.startTime}`.localeCompare(`${b.bookingDate} ${b.startTime}`))[0];
    if (confirmedBooking?.qrToken) {
      const parsed = parseBookingNotes(confirmedBooking.notes, services, confirmedBooking.serviceId);
      await sendWhatsAppBookingConfirmation(
        provider,
        confirmedBooking,
        { title: parsed.serviceNames.join(' + ') || 'Booking' },
        publicOrigin,
      );
      return;
    }

    await sendServicesMenu(provider, event.senderId, services, 0);
    await saveSession(provider.$id, event.senderId, 'service', {});
    return;
  }

  let uploadedFileId: string | undefined;
  let receiptAttached = false;
  try {
    const { buffer, mimeType } = await downloadWhatsAppMedia(
      event.imageMediaId!,
      target.accessToken,
    );
    const mediaCheck = validateUploadedMedia(buffer, mimeType, {
      allowPdf: false,
      allowGenericBinaryClaim: true,
      maxBytes: MAX_RECEIPT_BYTES,
    });
    if (!mediaCheck.ok) {
      await sendWhatsAppInteractiveMessage(
        target,
        event.senderId,
        buildWhatsAppNavButtons(
          'من فضلك ابعت صورة واضحة للإيصال (JPG أو PNG أو WEBP).\nPlease send a clear receipt image (JPG, PNG, or WEBP).',
          { human: true, reset: true },
        ),
      );
      return;
    }

    const uploaded = await app.storage.createFile(
      app.receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(buffer, `wa-receipt.${mediaCheck.extension}`),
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
    let noteText = 'Received receipt via WhatsApp Cloud; pending owner review.';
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
      // Fallback safely to manual_review if AI verifier fails.
    }

    const autoApproved =
      provider.autoApproveDeposits === true &&
      decision === 'verified' &&
      !duplicateRef;
    const finalBookingStatus: Booking['bookingStatus'] = autoApproved ? 'confirmed' : 'pending';
    const finalDepositStatus: Booking['depositStatus'] = autoApproved ? 'verified' : 'pending_review';
    const qrToken = pendingBooking.qrToken || randomUUID();

    const updatedBooking = await app.tablesDB.updateRow<Booking & Models.Row>({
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
        ...updatedBooking,
        depositReceiptUrl: receiptUrl,
      },
      services,
      eventType: 'receipt_uploaded',
    }).catch(() => {});

    if (autoApproved) {
      await notifyWhatsAppBookingStatusChange(
        provider,
        pendingBooking,
        updatedBooking,
        { title: summaryTitle },
        publicOrigin,
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
    } else if (decision === 'rejected' || decision === 'unverified') {
      await sendWhatsAppInteractiveMessage(
        target,
        event.senderId,
        buildWhatsAppNavButtons(
          `⚠️ الإيصال غير واضح أو غير مطابق لمبلغ العربون (${formatCurrency(pendingBooking.depositRequired, currency)}).\nابعت صورة أوضح هنا لتأكيد الحجز.\n\n⚠️ Receipt could not be verified. Please send a clearer transfer screenshot here.`,
          { human: true, reset: true },
        ),
      );
      await saveSession(provider.$id, event.senderId, 'awaiting_receipt', {
        ...session.state,
        bookingId: pendingBooking.$id,
      });
    } else {
      await sendWhatsAppTextMessage(
        target,
        event.senderId,
        `📩 استلمنا الإيصال لحجز ${summaryTitle} (${pendingBooking.bookingDate} الساعة ${pendingBooking.startTime})!\nالمتجر هيراجعه ويبعتلك كود الدخول (QR) هنا فوراً.\n\n📩 Receipt received! Once reviewed, we will send your QR pass right here.`,
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
    }
  } catch (err) {
    if (uploadedFileId && !receiptAttached) {
      await app.storage.deleteFile(app.receiptsBucketId, uploadedFileId).catch(() => {});
    }
    console.error('[whatsapp-webhook] Receipt processing failed.', {
      providerId: provider.$id,
      senderId: event.senderId,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    await sendWhatsAppInteractiveMessage(
      target,
      event.senderId,
      buildWhatsAppNavButtons(
        'تعذر معالجة الصورة الآن، جرب تبعت صورة الإيصال تاني.\nCould not process the image right now. Please resend the receipt.',
        { human: true, reset: true },
      ),
    ).catch(() => {});
  }
}

async function handleWhatsAppEvent(
  event: WhatsAppWebhookEvent,
  publicOrigin: string,
): Promise<void> {
  const app = getAppwriteServerServices();
  const providerRes = await app.tablesDB.listRows<Provider & Models.Row>(
    app.databaseId,
    'providers',
    [Query.equal('whatsappPhoneNumberId', event.phoneNumberId), Query.limit(2)],
  );
  const provider = providerRes.rows.find(
    (row) => row.isActive && Boolean(row.whatsappAccessToken?.trim()),
  );
  if (!provider || !provider.whatsappAccessToken?.trim()) {
    console.warn('[whatsapp-webhook] no matching active provider', {
      phoneNumberId: event.phoneNumberId,
    });
    return;
  }

  const isFresh = await claimWaMidDeduplication(provider.$id, event.mid);
  if (!isFresh) {
    console.info('[whatsapp-webhook] duplicate mid skipped', { providerId: provider.$id });
    return;
  }

  const target = getTarget(provider);
  const access = getProviderAccessState(provider);
  if (access.isExpired) {
    await sendWhatsAppTextMessage(
      target,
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

  if (event.imageMediaId) {
    await handleReceiptImageMessage({
      provider,
      event,
      session,
      services,
      publicOrigin,
    });
    return;
  }

  const interactiveId = event.interactiveId;
  const text = event.text.trim();
  const action = classifyWhatsAppGlobalAction(interactiveId, text, session.step);

  if (session.step === 'human_handoff') {
    const expired = Boolean(session.state.handoffUntil && Date.now() > session.state.handoffUntil);
    if (action === 'resume_bot' || action === 'reset') {
      await sendServicesMenu(provider, event.senderId, services, 0);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }
    if (!expired && !interactiveId.startsWith('WA_')) {
      return;
    }
    const nextResumedState = interactiveId.startsWith('WA_')
      ? { ...session.state, handoffUntil: undefined, handoffBy: undefined }
      : {};
    session.step = interactiveId.startsWith('WA_SVC:')
      ? 'service'
      : interactiveId.startsWith('WA_')
        ? session.step
        : 'idle';
    session.state = nextResumedState;
  }

  if (action === 'human') {
    await enterHumanHandoff({
      provider,
      senderId: event.senderId,
      state: session.state,
      services,
      reason: 'client_request',
      customerMessageText: text,
    });
    return;
  }

  if (action === 'reset') {
    await sendServicesMenu(provider, event.senderId, services, 0);
    await saveSession(provider.$id, event.senderId, 'service', {});
    return;
  }

  if (action === 'back') {
    if (session.step === 'awaiting_receipt' || session.step === 'idle' || session.step === 'service') {
      await sendServicesMenu(provider, event.senderId, services, 0);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }
    const prev = stepBackWhatsAppSession(session.step, session.state, provider.offersHomeService);
    await saveSession(provider.$id, event.senderId, prev.step, prev.state);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: prev.step,
      state: prev.state,
    });
    return;
  }

  if (interactiveId.startsWith('WA_SVC_PAGE:')) {
    const requestedPage = Number(interactiveId.slice('WA_SVC_PAGE:'.length)) || 0;
    const nextState: WhatsAppDmSessionState = { servicePage: Math.max(0, requestedPage) };
    await saveSession(provider.$id, event.senderId, 'service', nextState);
    await sendServicesMenu(provider, event.senderId, services, nextState.servicePage ?? 0);
    return;
  }

  if (interactiveId.startsWith('WA_SLOT_PAGE:') && session.step === 'slot') {
    const requestedPage = Number(interactiveId.slice('WA_SLOT_PAGE:'.length)) || 0;
    const nextState: WhatsAppDmSessionState = {
      ...session.state,
      slotPage: Math.max(0, requestedPage),
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'slot', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'slot',
      state: nextState,
    });
    return;
  }

  if (session.step === 'idle') {
    await sendServicesMenu(provider, event.senderId, services, 0);
    await saveSession(provider.$id, event.senderId, 'service', {});
    return;
  }

  // Step 1 -> Service selected
  const matchedService = matchWhatsAppServiceSelection(
    services,
    interactiveId,
    text,
    session.step === 'service',
  );
  if (matchedService) {
    const openDates = openUpcomingDates(provider);
    if (openDates.length === 0) {
      await sendWhatsAppTextMessage(
        target,
        event.senderId,
        'عذراً، لا توجد أيام عمل متاحة حالياً. جرب التواصل لاحقاً.\nSorry, no open working days right now.',
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
      return;
    }
    const nextState: WhatsAppDmSessionState = {
      selectedServiceId: matchedService.$id,
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'date', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'date',
      state: nextState,
      prefix: `ممتاز! اخترت: ${matchedService.title} ✅`,
    });
    return;
  }

  // Step 2 -> Date selected
  if (interactiveId.startsWith('WA_DATE:') || (session.step === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(text))) {
    const pickedDate = interactiveId.startsWith('WA_DATE:') ? interactiveId.slice('WA_DATE:'.length) : text;
    const service = services.find((s) => s.$id === session.state.selectedServiceId);
    if (!service || !/^\d{4}-\d{2}-\d{2}$/.test(pickedDate) || pickedDate < cairoToday()) {
      await sendServicesMenu(provider, event.senderId, services, 0);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }

    const nextState: WhatsAppDmSessionState = {
      ...session.state,
      bookingDate: pickedDate,
      slotPage: 0,
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'slot', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'slot',
      state: nextState,
    });
    return;
  }

  // Step 3 -> Time slot selected
  if (interactiveId.startsWith('WA_SLOT:') || (session.step === 'slot' && /^\d{2}:\d{2}$/.test(text))) {
    const pickedTime = interactiveId.startsWith('WA_SLOT:') ? interactiveId.slice('WA_SLOT:'.length) : text;
    const service = services.find((s) => s.$id === session.state.selectedServiceId);
    const bookingDate = session.state.bookingDate;
    if (!service || !bookingDate) {
      await sendServicesMenu(provider, event.senderId, services, 0);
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
      await promptCurrentStep({
        provider,
        senderId: event.senderId,
        contactName: event.contactName,
        services,
        step: 'slot',
        state: session.state,
        prefix: `الوقت ${pickedTime} لم يعد متاحاً. اختار وقت تاني 👇\nSlot ${pickedTime} was taken:`,
      });
      return;
    }

    if (provider.offersHomeService) {
      const nextState: WhatsAppDmSessionState = {
        ...session.state,
        startTime: pickedTime,
        unrecognizedCount: 0,
      };
      await saveSession(provider.$id, event.senderId, 'location', nextState);
      await promptCurrentStep({
        provider,
        senderId: event.senderId,
        contactName: event.contactName,
        services,
        step: 'location',
        state: nextState,
      });
      return;
    }

    const nextState: WhatsAppDmSessionState = {
      ...session.state,
      startTime: pickedTime,
      locationMode: 'studio',
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'name',
      state: nextState,
      prefix: `تمام! الموعد ${bookingDate} الساعة ${pickedTime} 🕒`,
    });
    return;
  }

  // Optional Location Mode step
  if (interactiveId === 'WA_LOC:studio' || interactiveId === 'WA_LOC:home') {
    const loc = interactiveId === 'WA_LOC:home' ? 'home' : 'studio';
    if (loc === 'home') {
      const nextState: WhatsAppDmSessionState = {
        ...session.state,
        locationMode: 'home',
        unrecognizedCount: 0,
      };
      await saveSession(provider.$id, event.senderId, 'address', nextState);
      await promptCurrentStep({
        provider,
        senderId: event.senderId,
        contactName: event.contactName,
        services,
        step: 'address',
        state: nextState,
      });
      return;
    }
    const nextState: WhatsAppDmSessionState = {
      ...session.state,
      locationMode: 'studio',
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'name',
      state: nextState,
    });
    return;
  }

  // Optional Home Address step
  if (session.step === 'address' && !isLikelyWhatsAppQuestion(text)) {
    if (text.length < 4) {
      await sendWhatsAppInteractiveMessage(
        target,
        event.senderId,
        buildWhatsAppNavButtons(
          'اكتب عنوان أوضح لو سمحت.\nPlease enter a clearer address:',
          { back: true, human: true, reset: true },
        ),
      );
      return;
    }
    const nextState: WhatsAppDmSessionState = {
      ...session.state,
      clientAddress: text.slice(0, 256),
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'name',
      state: nextState,
      prefix: 'شكراً! ✅',
    });
    return;
  }

  // Step 4 -> Full Name entered (or 1-tap WhatsApp profile name)
  if (session.step === 'name' && (interactiveId === 'WA_USE_NAME' || !isLikelyWhatsAppQuestion(text))) {
    const resolvedName =
      interactiveId === 'WA_USE_NAME'
        ? (event.contactName?.trim() || '')
        : text;
    if (resolvedName.length < 2) {
      await sendWhatsAppInteractiveMessage(
        target,
        event.senderId,
        buildWhatsAppNavButtons(
          'اكتب اسمك الكامل لو سمحت (حرفين على الأقل).\nPlease send your full name:',
          { back: true, human: true, reset: true },
        ),
      );
      return;
    }
    const nextState: WhatsAppDmSessionState = {
      ...session.state,
      clientName: resolvedName.slice(0, 100),
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'phone', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      contactName: event.contactName,
      services,
      step: 'phone',
      state: nextState,
      prefix: `ممتاز يا ${resolvedName.slice(0, 40)}! ✅`,
    });
    return;
  }

  // Step 5 -> Phone confirmed / entered -> create authoritative booking
  if (session.step === 'phone' && (interactiveId === 'WA_USE_PHONE' || !isLikelyWhatsAppQuestion(text))) {
    const cleanPhone =
      interactiveId === 'WA_USE_PHONE'
        ? `+${event.senderId}`
        : text.replace(/[^\d+]/g, '');
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      const misses = (session.state.unrecognizedCount ?? 0) + 1;
      if (misses >= 2) {
        await enterHumanHandoff({
          provider,
          senderId: event.senderId,
          state: session.state,
          services,
          reason: 'unrecognized_limit',
          customerMessageText: text,
        });
        return;
      }
      await saveSession(provider.$id, event.senderId, 'phone', {
        ...session.state,
        unrecognizedCount: misses,
      });
      await sendWhatsAppInteractiveMessage(
        target,
        event.senderId,
        buildWhatsAppPhoneButtons(
          'من فضلك اضغط "نفس الرقم الحالي" أو اكتب رقم موبايل صحيح.\nTap the button below or reply with a valid phone number:',
        ),
      );
      return;
    }

    const service = services.find((s) => s.$id === session.state.selectedServiceId);
    const bookingDate = session.state.bookingDate;
    const startTime = session.state.startTime;
    const clientName = session.state.clientName?.trim();
    if (!service || !bookingDate || !startTime || !clientName) {
      await sendServicesMenu(provider, event.senderId, services, 0);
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
      const nextState = { ...session.state, startTime: undefined, slotPage: 0 };
      await saveSession(provider.$id, event.senderId, 'slot', nextState);
      await promptCurrentStep({
        provider,
        senderId: event.senderId,
        contactName: event.contactName,
        services,
        step: 'slot',
        state: nextState,
        prefix: `الموعد ${startTime} اتاخد لحظياً. اختار وقت تاني متاح 👇\nThat time was just booked:`,
      });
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
      clientNotes: `WhatsApp: ${event.senderId}`,
    });

    const noDeposit = configuredQuote.depositRequired === 0;
    const qrToken = randomUUID();
    const paymentShareToken = `pay_${randomUUID().replace(/-/g, '')}`;
    const created = await app.tablesDB.createRow<Booking & Models.Row>({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: ID.unique(),
      data: {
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
        paymentShareToken,
        ...(formattedNotes ? { notes: formattedNotes } : {}),
      },
    });

    await notifyOpsOnBookingEvent({
      provider,
      booking: created,
      services,
      eventType: 'new_booking',
    }).catch(() => {});

    if (noDeposit) {
      await sendWhatsAppBookingConfirmation(
        provider,
        created,
        { title: service.title },
        publicOrigin,
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
      return;
    }

    await saveSession(provider.$id, event.senderId, 'awaiting_receipt', {
      ...session.state,
      bookingId: created.$id,
      unrecognizedCount: 0,
    });
    const handles = formatPaymentHandles(provider);
    const sharePayUrl = `${(publicOrigin || 'https://www.zahya.tech').replace(/\/+$/, '')}/pay/${paymentShareToken}`;
    await sendWhatsAppInteractiveMessage(
      target,
      event.senderId,
      buildWhatsAppNavButtons(
        `📌 تم حجز موعدك مبدئياً في ${provider.name}!\n` +
          `الخدمة: ${service.title}\n` +
          `الموعد: ${bookingDate} الساعة ${matchedSlot.startTime}\n` +
          `💰 الإجمالي: ${formatCurrency(configuredQuote.totalPrice, currency)}\n` +
          `💳 العربون المطلوب: ${formatCurrency(configuredQuote.depositRequired, currency)}\n` +
          (handles ? `\nحوّل العربون على:\n${handles}\n` : '') +
          `\n🔗 رابط دفع ومشاركة (تقدري تبعتيه للعريس يدفع ويرفع الإيصال):\n${sharePayUrl}\n` +
          `\n📸 أو ابعتي صورة الإيصال هنا دلوقتي لتأكيد الموعد واستلام كود QR فوراً!\n` +
          `Slot held! Pay or share the link above with someone else to pay & upload receipt, or send the photo right here.`,
        { human: true, reset: true },
      ),
    );
    return;
  }

  // Waiting for receipt photo
  if (session.step === 'awaiting_receipt') {
    if (session.state.bookingId) {
      const latest = await app.tablesDB
        .getRow<Booking & Models.Row>(app.databaseId, 'bookings', session.state.bookingId)
        .catch(() => null);
      if (latest && (latest.bookingStatus === 'confirmed' || latest.bookingStatus === 'checked_in') && latest.qrToken) {
        const parsed = parseBookingNotes(latest.notes, services, latest.serviceId);
        await sendWhatsAppBookingConfirmation(
          provider,
          latest,
          { title: parsed.serviceNames.join(' + ') || 'Booking' },
          publicOrigin,
        );
        await saveSession(provider.$id, event.senderId, 'idle', {});
        return;
      }
      if (!latest || ['cancelled', 'expired', 'completed'].includes(latest.bookingStatus)) {
        await sendServicesMenu(provider, event.senderId, services, 0);
        await saveSession(provider.$id, event.senderId, 'service', {});
        return;
      }
    }
    await sendWhatsAppInteractiveMessage(
      target,
      event.senderId,
      buildWhatsAppNavButtons(
        '📸 بانتظار صورة إيصال التحويل لتأكيد الموعد (أو اضغط تحت للتحدث مع الإدارة أو بدء حجز جديد).\nPlease send your receipt screenshot photo here:',
        { human: true, reset: true },
      ),
    );
    return;
  }

  // Any unrecognized text keeps session intact and prompts calmly, handing off after 2 misses.
  const misses = (session.state.unrecognizedCount ?? 0) + 1;
  if (misses >= 2) {
    await enterHumanHandoff({
      provider,
      senderId: event.senderId,
      state: session.state,
      services,
      reason: 'unrecognized_limit',
      customerMessageText: text,
    });
    return;
  }

  const nextState: WhatsAppDmSessionState = {
    ...session.state,
    unrecognizedCount: misses,
  };
  await saveSession(provider.$id, event.senderId, session.step, nextState);
  const hint = isLikelyWhatsAppQuestion(text)
    ? 'لو عندك استفسار للإدارة اضغط 💬 موظف، أو كمل الحجز من الخيارات:'
    : 'لم أفهم الرسالة — اختار من الأزرار أو اضغط ⬅️ رجوع / 💬 موظف:';
  await promptCurrentStep({
    provider,
    senderId: event.senderId,
    contactName: event.contactName,
    services,
    step: session.step,
    state: nextState,
    prefix: hint,
  });
}

export async function GET(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'whatsapp-webhook-verify',
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const result = verifyWhatsAppWebhookChallenge(new URL(request.url).searchParams);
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
    scope: 'whatsapp-webhook',
    limit: 240,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const rawBody = Buffer.from(await request.arrayBuffer());
  const sigHeader = request.headers.get('x-hub-signature-256');
  if (!verifyWhatsAppWebhookSignature(rawBody, sigHeader)) {
    console.warn('[whatsapp-webhook] invalid signature rejected', {
      hasHeader: Boolean(sigHeader),
    });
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
  const events = parseWhatsAppWebhookEvents(parsedBody);
  console.info('[whatsapp-webhook] received', {
    parsedCount: events.length,
    phoneNumberIds: [...new Set(events.map((e) => e.phoneNumberId))],
  });

  for (const event of events) {
    await handleWhatsAppEvent(event, publicOrigin).catch((error) => {
      console.error('[whatsapp-webhook] Failed to handle message event.', {
        phoneNumberId: event.phoneNumberId,
        senderId: event.senderId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    });
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
