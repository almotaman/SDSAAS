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
  appendInstagramNavQuickReplies,
  buildInstagramActionQuickReplies,
  buildInstagramDateCards,
  buildInstagramDateQuickReplies,
  buildInstagramLocationCards,
  buildInstagramServiceCarousel,
  buildInstagramServiceQuickReplies,
  buildInstagramSlotCards,
  buildInstagramSlotQuickReplies,
  classifyInstagramGlobalAction,
  isInstagramHumanOwnerResumeText,
  isLikelyInstagramQuestion,
  makeInstagramBotMidRowId,
  makeInstagramDedupRowId,
  makeInstagramMidHash,
  makeInstagramOutboxRowId,
  makeInstagramSessionRowId,
  matchInstagramServiceSelection,
  parseInstagramEchoEvents,
  parseInstagramWebhookEvents,
  shouldIgnoreInstagramEcho,
  stepBackInstagramSession,
  verifyInstagramWebhookChallenge,
  verifyInstagramWebhookSignature,
  type InstagramDmSessionState,
  type InstagramDmStep,
  type InstagramEchoEvent,
  type InstagramGenericElement,
  type InstagramQuickReply,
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
import { recordInstagramBotOutbox } from '@/lib/instagramBookingConfirmation';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { formatAiVerificationNote, type ReceiptDecision } from '@/lib/receiptDecision';
import { enforceRateLimit } from '@/lib/rateLimit';
import { computeConfiguredBookingQuote } from '@/lib/storefrontConfig';
import { getProviderAccessState } from '@/lib/subscription';
import { sendTelegramMessage } from '@/lib/telegram';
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

function formatProviderHoursAndAddress(provider: Provider): string {
  const lines: string[] = [];
  if (provider.studioAddress) {
    lines.push(`📍 العنوان: ${provider.studioAddress}`);
  }
  if (provider.studioMapsUrl) {
    lines.push(`🗺️ اللوكيشن على الخريطة: ${provider.studioMapsUrl}`);
  }
  const hoursStr = provider.is24Hours
    ? 'مفتوح 24 ساعة / Open 24 hours'
    : `${provider.openTime || WORKING_HOURS.startTime} – ${provider.closeTime || WORKING_HOURS.endTime}`;
  lines.push(`🕒 مواعيد العمل: ${hoursStr}`);
  if (Array.isArray(provider.workingDays) && provider.workingDays.length > 0 && provider.workingDays.length < 7) {
    const mappedDays = provider.workingDays.map((raw) => {
      const clean = raw.trim().toLowerCase();
      const idx = WEEKDAY_NAMES.findIndex(
        (d, i) => d === clean || d.slice(0, 3) === clean || String(i) === clean,
      );
      return idx >= 0 ? AR_DAYS[idx] : raw;
    });
    lines.push(`📅 أيام العمل: ${mappedDays.join('، ')}`);
  } else if (Array.isArray(provider.workingDays) && provider.workingDays.length === 7) {
    lines.push('📅 أيام العمل: طوال أيام الأسبوع / Daily');
  }
  if (provider.offersHomeService) {
    lines.push('🏠 تتوفر خدمة منزلية لموقعك · Home visits available');
  }
  if (provider.whatsappNumber) {
    lines.push(`📞 واتساب: ${provider.whatsappNumber}`);
  }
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

async function trackBotSend(
  providerId: string,
  sendPromise: Promise<string | undefined>,
): Promise<void> {
  const messageId = await sendPromise;
  if (!messageId) return;
  const app = getAppwriteServerServices();
  const nowIso = new Date().toISOString();
  await app.tablesDB.upsertRow({
    databaseId: app.databaseId,
    tableId: CHANNEL_SESSIONS_TABLE,
    rowId: makeInstagramBotMidRowId(messageId),
    data: {
      channel: 'ig_bot_mid',
      providerId,
      senderId: makeInstagramMidHash(messageId),
      step: 'bot_mid',
      stateJson: '{}',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      updatedAt: nowIso,
    },
    permissions: [],
  }).catch(() => {});
}

async function isRecordedBotMid(mid: string): Promise<boolean> {
  if (!mid) return false;
  const app = getAppwriteServerServices();
  try {
    await app.tablesDB.getRow(app.databaseId, CHANNEL_SESSIONS_TABLE, makeInstagramBotMidRowId(mid));
    return true;
  } catch {
    return false;
  }
}

async function sendTrackedText(
  providerId: string,
  target: InstagramSendTarget,
  senderId: string,
  text: string,
): Promise<void> {
  await recordInstagramBotOutbox(providerId, senderId, [text], false);
  await trackBotSend(providerId, sendInstagramTextMessage(target, senderId, text));
}

async function sendTrackedQuickReply(
  providerId: string,
  target: InstagramSendTarget,
  senderId: string,
  text: string,
  quickReplies: InstagramQuickReply[],
): Promise<void> {
  await recordInstagramBotOutbox(providerId, senderId, [text], false);
  await trackBotSend(providerId, sendInstagramQuickReplies(target, senderId, text, quickReplies));
}

async function sendCardsWithActionReplies(input: {
  providerId: string;
  target: InstagramSendTarget;
  senderId: string;
  cards: InstagramGenericElement[];
  actionPrompt: string;
  actionReplies: InstagramQuickReply[];
  fallbackText: string;
  fallbackReplies: InstagramQuickReply[];
}): Promise<void> {
  await recordInstagramBotOutbox(
    input.providerId,
    input.senderId,
    [input.actionPrompt, input.fallbackText],
    true,
  );
  let cardsSent = false;
  if (input.cards.length > 0) {
    try {
      await trackBotSend(
        input.providerId,
        sendInstagramGenericCarousel(input.target, input.senderId, input.cards),
      );
      cardsSent = true;
    } catch {
      // Fallback below sends text quick replies if Generic Template fails.
    }
  }
  if (cardsSent) {
    await trackBotSend(
      input.providerId,
      sendInstagramQuickReplies(input.target, input.senderId, input.actionPrompt, input.actionReplies),
    ).catch(() => {});
  } else {
    await trackBotSend(
      input.providerId,
      sendInstagramQuickReplies(input.target, input.senderId, input.fallbackText, input.fallbackReplies),
    );
  }
}

async function sendSlotRetryCards(input: {
  provider: Provider & Models.Row;
  target: InstagramSendTarget;
  senderId: string;
  serviceTitle: string;
  bookingDate: string;
  openTimes: string[];
  prefix: string;
}): Promise<void> {
  if (input.openTimes.length === 0) {
    await sendTrackedQuickReply(
      input.provider.$id,
      input.target,
      input.senderId,
      input.prefix,
      buildInstagramActionQuickReplies({ back: true, human: true, reset: true }),
    );
    return;
  }
  const cards = buildInstagramSlotCards(input.openTimes, input.bookingDate, input.serviceTitle);
  await sendCardsWithActionReplies({
    providerId: input.provider.$id,
    target: input.target,
    senderId: input.senderId,
    cards,
    actionPrompt: `${input.prefix}\nاسحب الكروت واختار ميعاد متاح 🟢 أو اضغط تحت:\nSwipe to pick another green time slot 🟢:`,
    actionReplies: buildInstagramActionQuickReplies({ back: true, human: true, reset: true }),
    fallbackText: input.prefix,
    fallbackReplies: appendInstagramNavQuickReplies(buildInstagramSlotQuickReplies(input.openTimes), {
      back: true,
      human: true,
      reset: true,
    }),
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
  const confirmText =
    `✅ تم تأكيد حجزك في ${input.provider.name}!\n` +
    `📌 الخدمة: ${input.serviceTitle}\n` +
    `📅 الموعد: ${input.bookingDate} الساعة ${input.startTime}\n` +
    `🎟️ كود الدخول (QR): ${checkInUrl}\n\n` +
    `Booking confirmed for ${input.serviceTitle} on ${input.bookingDate} at ${input.startTime}. Show this QR pass upon arrival:`;
  await recordInstagramBotOutbox(input.provider.$id, input.senderId, [confirmText], true);
  await trackBotSend(
    input.provider.$id,
    sendInstagramTextMessage(input.target, input.senderId, confirmText),
  );
  await trackBotSend(
    input.provider.$id,
    sendInstagramImageMessage(input.target, input.senderId, qrImageUrl),
  ).catch(() => {});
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
    const emptyText = `أهلاً بك في ${provider.name}! لا توجد خدمات متاحة للحجز حالياً.\nWelcome to ${provider.name}! No services are open right now.`;
    await recordInstagramBotOutbox(provider.$id, senderId, [emptyText], false);
    await trackBotSend(
      provider.$id,
      sendInstagramTextMessage(target, senderId, emptyText),
    );
    return;
  }

  const welcomeText = `أهلاً بك في ${provider.name}! 👋\nاسحب الكروت واختر الخدمة المناسبة 👇\nWelcome to ${provider.name}! Pick a service card below:`;
  const faqPrompt = '💡 أسئلة شائعة أو مساعدة فورية:\n💡 Quick info or live staff help:';
  const listText = activeServices
    .slice(0, 10)
    .map((svc, idx) => `${idx + 1}. ${svc.title} (${formatDurationLabel(svc.durationMinutes)})`)
    .join('\n');

  await recordInstagramBotOutbox(provider.$id, senderId, [welcomeText, faqPrompt, listText], true);

  await trackBotSend(
    provider.$id,
    sendInstagramTextMessage(target, senderId, welcomeText),
  );

  const carousel = buildInstagramServiceCarousel(provider, activeServices, publicOrigin);
  const faqQuickReplies = buildInstagramActionQuickReplies({
    faqPayment: true,
    faqLocation: true,
    human: true,
  });
  const fallbackQuickReplies = appendInstagramNavQuickReplies(
    buildInstagramServiceQuickReplies(activeServices),
    { human: true },
  );
  let carouselSent = false;
  try {
    await trackBotSend(provider.$id, sendInstagramGenericCarousel(target, senderId, carousel));
    carouselSent = true;
  } catch {
    // Fallback below handles sending quick replies without card images.
  }

  if (carouselSent) {
    await trackBotSend(
      provider.$id,
      sendInstagramQuickReplies(target, senderId, faqPrompt, faqQuickReplies),
    ).catch(() => {});
  } else {
    await trackBotSend(
      provider.$id,
      sendInstagramQuickReplies(target, senderId, listText, fallbackQuickReplies),
    );
  }
}

async function enterHumanHandoff(input: {
  provider: Provider & Models.Row;
  senderId: string;
  state: InstagramDmSessionState;
  services: Service[];
  reason: 'human_echo' | 'client_request' | 'unrecognized_limit';
  customerMessageText?: string;
  silent?: boolean;
}): Promise<void> {
  const { provider, senderId, state, services, reason, customerMessageText, silent } = input;
  await saveSession(provider.$id, senderId, 'human_handoff', {
    ...state,
    unrecognizedCount: 0,
    handoffBy: reason,
    handoffUntil: Date.now() + HUMAN_HANDOFF_TTL_MS,
  });

  if (!silent) {
    const target = buildInstagramSendTarget(provider);
    const handoffText =
      `تم تحويل المحادثة لفريق العمل في ${provider.name} ✅ هيردوا عليك هنا قريباً.\nالبوت التلقائي متوقف مؤقتاً — لو حابب ترجع للحجز الآلي اضغط تحت في أي وقت.\n\nConnected you with our team ✅ Auto-booking is paused while we reply. Tap below anytime to return to auto-booking:`;
    await recordInstagramBotOutbox(provider.$id, senderId, [handoffText], false);
    await trackBotSend(
      provider.$id,
      sendInstagramQuickReplies(
        target,
        senderId,
        handoffText,
        [{ content_type: 'text', title: '🤖 الحجز الآلي · Bot', payload: 'IG_RESUME_BOT' }],
      ),
    ).catch(() => {});
  }

  if (reason !== 'human_echo' && provider.opsTelegramBotToken && provider.opsOwnerTelegramChatId) {
    const svcTitle = state.selectedServiceId
      ? services.find((s) => s.$id === state.selectedServiceId)?.title
      : undefined;
    const contextParts = [
      ...(svcTitle ? [`الخدمة: ${svcTitle}`] : []),
      ...(state.bookingDate ? [`التاريخ: ${state.bookingDate}`] : []),
      ...(state.startTime ? [`الوقت: ${state.startTime}`] : []),
    ];
    const rowId = makeInstagramSessionRowId(provider.$id, senderId);
    const alertText = [
      '💬 عميل على إنستجرام محتاج رد بشري · Instagram Human Handoff',
      ...(customerMessageText ? [`📩 "${customerMessageText.slice(0, 140)}"`] : []),
      ...(contextParts.length > 0 ? [contextParts.join(' · ')] : []),
      'رد مباشرة على العميل من تطبيق إنستجرام (البوت متوقف تلقائياً ساعتين).',
    ].join('\n');
    await sendTelegramMessage(
      provider.opsTelegramBotToken,
      provider.opsOwnerTelegramChatId,
      alertText,
      {
        inline_keyboard: [
          [{ text: '🤖 تشغيل البوت تاني للعميل · Resume Bot', callback_data: `ig_resume:${rowId}` }],
        ],
      },
    ).catch(() => {});
  }
}

async function promptCurrentStep(input: {
  provider: Provider & Models.Row;
  senderId: string;
  services: (Service & Models.Row)[];
  step: InstagramDmStep;
  state: InstagramDmSessionState;
  publicOrigin: string;
  prefix?: string;
}): Promise<void> {
  const { provider, senderId, services, step, state, publicOrigin, prefix } = input;
  const target = buildInstagramSendTarget(provider);
  const service = state.selectedServiceId ? services.find((s) => s.$id === state.selectedServiceId) : undefined;

  if (step === 'service' || step === 'idle') {
    await sendServicesCarouselOrMenu(provider, senderId, services, publicOrigin);
    await saveSession(provider.$id, senderId, 'service', {});
    return;
  }

  if (step === 'date') {
    if (!service) {
      await sendServicesCarouselOrMenu(provider, senderId, services, publicOrigin);
      await saveSession(provider.$id, senderId, 'service', {});
      return;
    }
    const openDates = openUpcomingDates(provider);
    if (openDates.length === 0) {
      await sendTrackedText(
        provider.$id,
        target,
        senderId,
        'عذراً، لا توجد أيام عمل متاحة حالياً.\nSorry, no open working days right now.',
      );
      await saveSession(provider.$id, senderId, 'idle', {});
      return;
    }
    const cards = buildInstagramDateCards(openDates, service.title);
    const actionPrompt = `${prefix ? `${prefix}\n` : ''}📌 ${service.title}\nاسحب الكروت واختر اليوم 📅 أو اضغط زر مساعدة:\nSwipe & pick a date card 📅 or tap a quick button:`;
    const fallbackText = `${prefix ? `${prefix}\n` : ''}📌 ${service.title}\nاختار اليوم المناسب لك 📅 / Choose a day:`;
    await sendCardsWithActionReplies({
      providerId: provider.$id,
      target,
      senderId,
      cards,
      actionPrompt,
      actionReplies: buildInstagramActionQuickReplies({
        back: true,
        faqLocation: true,
        human: true,
        reset: true,
      }),
      fallbackText,
      fallbackReplies: appendInstagramNavQuickReplies(buildInstagramDateQuickReplies(openDates), {
        back: true,
        human: true,
        reset: true,
      }),
    });
    return;
  }

  if (step === 'slot') {
    if (!service || !state.bookingDate) {
      await sendServicesCarouselOrMenu(provider, senderId, services, publicOrigin);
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
      await saveSession(provider.$id, senderId, 'date', { ...state, bookingDate: undefined });
      const cards = buildInstagramDateCards(openDates, service.title);
      await sendCardsWithActionReplies({
        providerId: provider.$id,
        target,
        senderId,
        cards,
        actionPrompt: `مفيش أوقات فاضية يوم ${state.bookingDate}. اسحب الكروت واختر يوم تاني 📅:\nNo open times on ${state.bookingDate}. Pick another day card:`,
        actionReplies: buildInstagramActionQuickReplies({
          back: true,
          faqLocation: true,
          human: true,
          reset: true,
        }),
        fallbackText: `مفيش أوقات فاضية يوم ${state.bookingDate}. اختار يوم تاني 👇\nNo open times on ${state.bookingDate}. Pick another day:`,
        fallbackReplies: appendInstagramNavQuickReplies(buildInstagramDateQuickReplies(openDates), {
          back: true,
          human: true,
          reset: true,
        }),
      });
      return;
    }
    const cards = buildInstagramSlotCards(openTimes, state.bookingDate, service.title);
    const actionPrompt = `${prefix ? `${prefix}\n` : ''}🕒 مواعيد ${state.bookingDate} — اسحب الكروت واختر 🟢:\nPick a green time slot card above 🕒:`;
    const fallbackText = `${prefix ? `${prefix}\n` : ''}الأوقات المتاحة ليوم ${state.bookingDate} 🕒 / Pick a time:`;
    await sendCardsWithActionReplies({
      providerId: provider.$id,
      target,
      senderId,
      cards,
      actionPrompt,
      actionReplies: buildInstagramActionQuickReplies({
        back: true,
        faqPayment: true,
        human: true,
        reset: true,
      }),
      fallbackText,
      fallbackReplies: appendInstagramNavQuickReplies(buildInstagramSlotQuickReplies(openTimes), {
        back: true,
        human: true,
        reset: true,
      }),
    });
    return;
  }

  if (step === 'location') {
    const cards = buildInstagramLocationCards(provider.name);
    const actionPrompt = `${prefix ? `${prefix}\n` : ''}📍 تحب الموعد فين؟ اختار كارت 🏢 الفرع أو 🏠 لموقعك:\nChoose Studio 🏢 or Home 🏠 from the cards above:`;
    const fallbackText = `${prefix ? `${prefix}\n` : ''}تحب الموعد فين؟ 📍\nWhere would you like the appointment?`;
    await sendCardsWithActionReplies({
      providerId: provider.$id,
      target,
      senderId,
      cards,
      actionPrompt,
      actionReplies: buildInstagramActionQuickReplies({
        back: true,
        faqLocation: true,
        human: true,
        reset: true,
      }),
      fallbackText,
      fallbackReplies: appendInstagramNavQuickReplies(
        [
          { content_type: 'text', title: '🏢 في الفرع · Studio', payload: 'IG_LOC:studio' },
          { content_type: 'text', title: '🏠 لموقعي · Home', payload: 'IG_LOC:home' },
        ],
        { back: true, human: true, reset: true },
      ),
    });
    return;
  }

  if (step === 'address') {
    const msg = `${prefix ? `${prefix}\n` : ''}اكتب عنوان الزيارة بالتفصيل 📍\nPlease reply with your full address:`;
    await sendTrackedQuickReply(
      provider.$id,
      target,
      senderId,
      msg,
      buildInstagramActionQuickReplies({ back: true, human: true, reset: true }),
    );
    return;
  }

  if (step === 'name') {
    const msg = `${prefix ? `${prefix}\n` : ''}اكتب اسمك الكامل لتسجيل الحجز 👤\nPlease reply with your full name:`;
    await sendTrackedQuickReply(
      provider.$id,
      target,
      senderId,
      msg,
      buildInstagramActionQuickReplies({ back: true, human: true, reset: true }),
    );
    return;
  }

  if (step === 'phone') {
    const msg = `${prefix ? `${prefix}\n` : ''}اكتب رقم الواتساب / الموبايل للتواصل 📱\nReply with your WhatsApp / phone number:`;
    await sendTrackedQuickReply(
      provider.$id,
      target,
      senderId,
      msg,
      buildInstagramActionQuickReplies({ back: true, human: true, reset: true }),
    );
    return;
  }

  if (step === 'awaiting_receipt') {
    const msg = `${prefix ? `${prefix}\n` : ''}📸 ابعت صورة إيصال التحويل هنا لتأكيد الحجز.\nPlease send your deposit receipt screenshot here.`;
    await sendTrackedQuickReply(
      provider.$id,
      target,
      senderId,
      msg,
      buildInstagramActionQuickReplies({ faqPayment: true, human: true, reset: true }),
    );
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
      await sendTrackedQuickReply(
        provider.$id,
        target,
        event.senderId,
        'من فضلك ابعت صورة واضحة للإيصال (JPG أو PNG أو WEBP).\nPlease send a clear receipt image (JPG, PNG, or WEBP).',
        appendInstagramNavQuickReplies([], { human: true, reset: true }),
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
      await sendTrackedQuickReply(
        provider.$id,
        target,
        event.senderId,
        `⚠️ الإيصال غير واضح أو غير مطابق لمبلغ العربون (${formatCurrency(pendingBooking.depositRequired, currency)}).\nابعت صورة أوضح هنا لتأكيد الحجز.\n\n⚠️ Receipt could not be verified. Please send a clearer transfer screenshot here.`,
        appendInstagramNavQuickReplies([], { human: true, reset: true }),
      );
      await saveSession(provider.$id, event.senderId, 'awaiting_receipt', {
        ...session.state,
        bookingId: pendingBooking.$id,
      });
    } else {
      await sendTrackedText(
        provider.$id,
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
    await sendTrackedQuickReply(
      provider.$id,
      target,
      event.senderId,
      'تعذر معالجة الصورة الآن، جرب تبعت صورة الإيصال تاني.\nCould not process the image right now. Please resend the receipt.',
      appendInstagramNavQuickReplies([], { human: true, reset: true }),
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
    await sendTrackedText(
      provider.$id,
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
  const action = classifyInstagramGlobalAction(payload, text, session.step);

  // If conversation is currently handed over to a human owner/staff member, stay silent unless user taps an active bot control/button, explicitly resumes, or handoff expired.
  if (session.step === 'human_handoff') {
    const expired = Boolean(session.state.handoffUntil && Date.now() > session.state.handoffUntil);
    if (action === 'resume_bot' || action === 'reset') {
      await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }
    if (!expired && !payload.startsWith('IG_')) {
      return;
    }
    // Either handoff expired or customer explicitly tapped a bot quick-reply/card button -> resume cleanly.
    const nextResumedState = payload.startsWith('IG_')
      ? { ...session.state, handoffUntil: undefined, handoffBy: undefined }
      : {};
    session.step = payload.startsWith('IG_SVC:') ? 'service' : payload.startsWith('IG_') ? session.step : 'idle';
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
      silent: false,
    });
    return;
  }

  if (action === 'faq_payment' || action === 'faq_location') {
    const isPaymentFaq = action === 'faq_payment';
    const faqText = isPaymentFaq
      ? (() => {
          const handles = formatPaymentHandles(provider);
          const depositLine =
            provider.depositPercent > 0
              ? `💰 نسبة العربون لتأكيد الحجز: ${provider.depositPercent}% (باقي المبلغ عند الموعد)\nDeposit to confirm: ${provider.depositPercent}% (balance at appointment)`
              : '💰 بدون عربون مسبق — الدفع عند الموعد\nNo upfront deposit required — pay at appointment';
          return (
            `💳 طرق الدفع في ${provider.name}:\n` +
            (handles ? `${handles}\n\n` : '• الدفع عند الموعد أو التحويل المباشر\n\n') +
            `${depositLine}\n\n` +
            'اختر من الكروت بالأعلى أو اضغط تحت للمتابعة 👇\nPick a card above or tap below to continue:'
          );
        })()
      : `📍 العنوان ومواعيد العمل — ${provider.name}:\n` +
        `${formatProviderHoursAndAddress(provider)}\n\n` +
        'اختر من الكروت بالأعلى أو اضغط تحت للمتابعة 👇\nPick a card above or tap below to continue:';
    const nextStep: InstagramDmStep =
      session.step === 'idle' || session.step === 'human_handoff' ? 'service' : session.step;
    const nextState: InstagramDmSessionState = {
      ...session.state,
      handoffUntil: undefined,
      handoffBy: undefined,
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, nextStep, nextState);
    const canGoBack = nextStep !== 'service' && nextStep !== 'awaiting_receipt';
    await sendTrackedQuickReply(
      provider.$id,
      token,
      event.senderId,
      faqText,
      buildInstagramActionQuickReplies({
        back: canGoBack,
        faqPayment: !isPaymentFaq,
        faqLocation: isPaymentFaq,
        human: true,
        reset: true,
      }),
    );
    return;
  }

  if (action === 'reset') {
    await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
    await saveSession(provider.$id, event.senderId, 'service', {});
    return;
  }

  if (action === 'back') {
    if (session.step === 'awaiting_receipt' || session.step === 'idle' || session.step === 'service') {
      await sendServicesCarouselOrMenu(provider, event.senderId, services, publicOrigin);
      await saveSession(provider.$id, event.senderId, 'service', {});
      return;
    }
    const prev = stepBackInstagramSession(session.step, session.state, provider.offersHomeService);
    await saveSession(provider.$id, event.senderId, prev.step, prev.state);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: prev.step,
      state: prev.state,
      publicOrigin,
    });
    return;
  }

  if (session.step === 'idle') {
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
      await sendTrackedText(
        provider.$id,
        token,
        event.senderId,
        'عذراً، لا توجد أيام عمل متاحة حالياً. تواصل معنا لاحقاً!\nSorry, no open working days right now.',
      );
      await saveSession(provider.$id, event.senderId, 'idle', {});
      return;
    }

    const nextState: InstagramDmSessionState = {
      selectedServiceId: matchedService.$id,
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'date', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: 'date',
      state: nextState,
      publicOrigin,
      prefix: `ممتاز! اخترت: ${matchedService.title} ✅`,
    });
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

    const nextState: InstagramDmSessionState = {
      ...session.state,
      bookingDate: pickedDate,
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'slot', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: 'slot',
      state: nextState,
      publicOrigin,
    });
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
      await sendSlotRetryCards({
        provider,
        target: token,
        senderId: event.senderId,
        serviceTitle: service.title,
        bookingDate,
        openTimes: openSlots.map((s) => s.startTime),
        prefix: `الوقت ${pickedTime} لم يعد متاحاً. اختار وقت تاني 👇\nSlot ${pickedTime} was taken. Pick another:`,
      });
      return;
    }

    if (provider.offersHomeService) {
      const nextState: InstagramDmSessionState = {
        ...session.state,
        startTime: pickedTime,
        unrecognizedCount: 0,
      };
      await saveSession(provider.$id, event.senderId, 'location', nextState);
      await promptCurrentStep({
        provider,
        senderId: event.senderId,
        services,
        step: 'location',
        state: nextState,
        publicOrigin,
      });
      return;
    }

    const nextState: InstagramDmSessionState = {
      ...session.state,
      startTime: pickedTime,
      locationMode: 'studio',
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: 'name',
      state: nextState,
      publicOrigin,
      prefix: `رائع! تم اختيار الساعة ${pickedTime} 🕒`,
    });
    return;
  }

  // Optional Location step (strictly validate Studio/Home choice instead of defaulting random text!)
  if (
    payload === 'IG_LOC:studio' ||
    payload === 'IG_LOC:home' ||
    (session.step === 'location' && /(?:studio|salon|branch|home|فرع|صالون|استوديو|منزل|بيت|موقعي|زيار|خارج)/i.test(text))
  ) {
    const isHome = payload === 'IG_LOC:home' || /(?:home|منزل|بيت|موقعي|زيار|خارج)/i.test(text);
    const locationMode = isHome ? 'home' : 'studio';
    if (isHome) {
      const nextState: InstagramDmSessionState = {
        ...session.state,
        locationMode,
        unrecognizedCount: 0,
      };
      await saveSession(provider.$id, event.senderId, 'address', nextState);
      await promptCurrentStep({
        provider,
        senderId: event.senderId,
        services,
        step: 'address',
        state: nextState,
        publicOrigin,
      });
      return;
    }
    const nextState: InstagramDmSessionState = {
      ...session.state,
      locationMode: 'studio',
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: 'name',
      state: nextState,
      publicOrigin,
    });
    return;
  }

  // Optional Home Address step (don't treat ? / questions as an address!)
  if (session.step === 'address' && !isLikelyInstagramQuestion(text)) {
    if (text.length < 4) {
      await sendTrackedQuickReply(
        provider.$id,
        token,
        event.senderId,
        'اكتب عنوان أوضح لو سمحت.\nPlease enter a clearer address:',
        appendInstagramNavQuickReplies([], { back: true, human: true, reset: true }),
      );
      return;
    }
    const nextState: InstagramDmSessionState = {
      ...session.state,
      clientAddress: text.slice(0, 256),
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'name', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: 'name',
      state: nextState,
      publicOrigin,
      prefix: 'شكراً! ✅',
    });
    return;
  }

  // Step 4 -> Full Name entered (don't treat ? / questions as a name!)
  if (session.step === 'name' && !isLikelyInstagramQuestion(text)) {
    if (text.length < 2) {
      await sendTrackedQuickReply(
        provider.$id,
        token,
        event.senderId,
        'اكتب اسمك الكامل لو سمحت (حرفين على الأقل).\nPlease send your full name:',
        appendInstagramNavQuickReplies([], { back: true, human: true, reset: true }),
      );
      return;
    }
    const nextState: InstagramDmSessionState = {
      ...session.state,
      clientName: text.slice(0, 100),
      unrecognizedCount: 0,
    };
    await saveSession(provider.$id, event.senderId, 'phone', nextState);
    await promptCurrentStep({
      provider,
      senderId: event.senderId,
      services,
      step: 'phone',
      state: nextState,
      publicOrigin,
      prefix: 'ممتاز! ✅',
    });
    return;
  }

  // Step 5 -> Phone entered -> Create authoritative Booking
  if (session.step === 'phone' && !isLikelyInstagramQuestion(text)) {
    const cleanPhone = text.replace(/[^\d+\s()-]/g, '').trim();
    const digitsCount = cleanPhone.replace(/\D/g, '').length;
    if (digitsCount >= 7 && digitsCount <= 18) {
      // Proceed to booking creation below!
    } else {
      const misses = (session.state.unrecognizedCount ?? 0) + 1;
      if (misses >= 3) {
        await enterHumanHandoff({
          provider,
          senderId: event.senderId,
          state: session.state,
          services,
          reason: 'unrecognized_limit',
          customerMessageText: text,
          silent: false,
        });
        return;
      }
      await saveSession(provider.$id, event.senderId, 'phone', {
        ...session.state,
        unrecognizedCount: misses,
      });
      await sendTrackedQuickReply(
        provider.$id,
        token,
        event.senderId,
        'من فضلك اكتب رقم موبايل أو واتساب صحيح (مثال: 01012345678).\nPlease reply with a valid phone / WhatsApp number:',
        appendInstagramNavQuickReplies([], { back: true, human: true, reset: true }),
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
      await sendSlotRetryCards({
        provider,
        target: token,
        senderId: event.senderId,
        serviceTitle: service.title,
        bookingDate,
        openTimes: openSlots.map((s) => s.startTime),
        prefix: `الموعد ${startTime} اتاخد لحظياً. اختار وقت تاني متاح 👇\nThat time was just booked. Pick another slot:`,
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
      unrecognizedCount: 0,
    });
    const handles = formatPaymentHandles(provider);
    await sendTrackedQuickReply(
      provider.$id,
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
      buildInstagramActionQuickReplies({ faqPayment: true, human: true, reset: true }),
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
    await sendTrackedQuickReply(
      provider.$id,
      token,
      event.senderId,
      '📸 بانتظار صورة إيصال التحويل لتأكيد الموعد (أو اضغط تحت للتحدث مع الإدارة أو بدء حجز جديد).\nPlease send your receipt screenshot photo here:',
      buildInstagramActionQuickReplies({ faqPayment: true, human: true, reset: true }),
    );
    return;
  }

  // Unrecognized input during ANY active booking step -> KEEP state and calmly re-prompt current step (or hand off to human after 2 consecutive unrecognized messages / questions)!
  const misses = (session.state.unrecognizedCount ?? 0) + 1;
  if (misses >= 2) {
    await enterHumanHandoff({
      provider,
      senderId: event.senderId,
      state: session.state,
      services,
      reason: 'unrecognized_limit',
      customerMessageText: text,
      silent: false,
    });
    return;
  }

  const nextState: InstagramDmSessionState = {
    ...session.state,
    unrecognizedCount: misses,
  };
  await saveSession(provider.$id, event.senderId, session.step, nextState);
  const hint = isLikelyInstagramQuestion(text)
    ? 'لو عندك استفسار للإدارة اضغط 💬 موظف، أو كمل الحجز من الخيارات:'
    : 'لم أفهم الرسالة — اختار من الأزرار أو اضغط ⬅️ رجوع / 💬 موظف:';
  await promptCurrentStep({
    provider,
    senderId: event.senderId,
    services,
    step: session.step,
    state: nextState,
    publicOrigin,
    prefix: hint,
  });
}

async function handleInstagramEchoEvent(echo: InstagramEchoEvent): Promise<void> {
  const ownAppId = (process.env.INSTAGRAM_APP_ID ?? '').trim();
  if (echo.appId && ownAppId && echo.appId === ownAppId) return;
  if (await isRecordedBotMid(echo.mid)) return;

  const app = getAppwriteServerServices();
  const providerRes = await app.tablesDB.listRows<Provider & Models.Row>(
    app.databaseId,
    'providers',
    [Query.equal('instagramAccountId', echo.accountId), Query.limit(2)],
  );
  const provider = providerRes.rows.find((row) => row.isActive && Boolean(row.instagramAccessToken?.trim()));
  if (!provider) return;

  let recentTextHashes: string[] = [];
  let mediaUntil = 0;
  try {
    const outboxRow = await app.tablesDB.getRow<{ stateJson?: string } & Models.Row>(
      app.databaseId,
      CHANNEL_SESSIONS_TABLE,
      makeInstagramOutboxRowId(provider.$id, echo.customerId),
    );
    if (outboxRow.stateJson) {
      const parsed = JSON.parse(outboxRow.stateJson) as { hashes?: string[]; mediaUntil?: number };
      if (Array.isArray(parsed.hashes)) recentTextHashes = parsed.hashes;
      if (typeof parsed.mediaUntil === 'number') mediaUntil = parsed.mediaUntil;
    }
  } catch {
    // No outbox row yet.
  }

  const ignored = shouldIgnoreInstagramEcho({
    echo,
    ownAppId,
    hasBotMid: false,
    recentTextHashes,
    mediaUntil,
  });
  console.info('[instagram-webhook] echo evaluated', {
    ignored,
    hasAppId: Boolean(echo.appId),
    outboxHashCount: recentTextHashes.length,
    textLen: echo.text.length,
  });
  if (ignored) return;

  const isFresh = await claimMidDeduplication(provider.$id, echo.mid);
  if (!isFresh) return;

  if (isInstagramHumanOwnerResumeText(echo.text)) {
    await saveSession(provider.$id, echo.customerId, 'idle', {});
    return;
  }

  const existing = await loadSession(provider.$id, echo.customerId);
  await saveSession(provider.$id, echo.customerId, 'human_handoff', {
    ...existing.state,
    handoffBy: 'human_echo',
    handoffUntil: Date.now() + HUMAN_HANDOFF_TTL_MS,
    unrecognizedCount: 0,
  });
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
  const echoEvents = parseInstagramEchoEvents(parsedBody);
  const rootObj = parsedBody && typeof parsedBody === 'object' ? (parsedBody as { object?: unknown; entry?: unknown[] }) : null;

  console.info('[instagram-webhook] received', {
    object: rootObj?.object ?? null,
    entryCount: Array.isArray(rootObj?.entry) ? rootObj.entry.length : 0,
    parsedCount: events.length,
    echoCount: echoEvents.length,
    kinds: events.map((ev) => ({
      hasPostback: Boolean(ev.postbackPayload),
      hasQuickReply: Boolean(ev.quickReplyPayload),
      hasText: Boolean(ev.text),
      imageCount: ev.imageUrls.length,
    })),
  });

  for (const echo of echoEvents) {
    await handleInstagramEchoEvent(echo).catch((error) => {
      console.error('[instagram-webhook] Failed to handle human echo.', {
        accountId: echo.accountId,
        customerId: echo.customerId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    });
  }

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
