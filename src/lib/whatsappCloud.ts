import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Provider, Service } from '../types/booking';
import type {
  InstagramDmSessionState,
  InstagramDmStep,
  InstagramGlobalAction,
} from './instagram';

export const WHATSAPP_GRAPH_VERSION = 'v27.0';

export type WhatsAppDmStep = InstagramDmStep;

export type WhatsAppDmSessionState = InstagramDmSessionState & {
  servicePage?: number;
  slotPage?: number;
};

export interface WhatsAppWebhookEvent {
  phoneNumberId: string;
  displayPhoneNumber?: string;
  senderId: string;
  contactName?: string;
  mid: string;
  text: string;
  interactiveId: string;
  interactiveTitle: string;
  imageMediaId?: string;
  imageMimeType?: string;
}

export interface WhatsAppInteractiveListRow {
  id: string;
  title: string;
  description?: string;
}

export interface WhatsAppInteractiveListPayload {
  type: 'list';
  header?: { type: 'text'; text: string };
  body: { text: string };
  footer?: { text: string };
  action: {
    button: string;
    sections: Array<{
      title: string;
      rows: WhatsAppInteractiveListRow[];
    }>;
  };
}

export interface WhatsAppInteractiveButtonsPayload {
  type: 'button';
  body: { text: string };
  footer?: { text: string };
  action: {
    buttons: Array<{
      type: 'reply';
      reply: { id: string; title: string };
    }>;
  };
}

export type WhatsAppInteractivePayload =
  | WhatsAppInteractiveListPayload
  | WhatsAppInteractiveButtonsPayload;

export function clampWaText(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length <= max ? clean : `${chars.slice(0, Math.max(1, max - 1)).join('')}…`;
}

export function getWhatsAppVerifyToken(): string | undefined {
  return (
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() ||
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim() ||
    undefined
  );
}

export function getWhatsAppAppSecret(): string | undefined {
  return (
    process.env.WHATSAPP_APP_SECRET?.trim() ||
    process.env.INSTAGRAM_APP_SECRET?.trim() ||
    undefined
  );
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function verifyWhatsAppWebhookChallenge(
  params: URLSearchParams,
  expectedVerifyToken: string | undefined = getWhatsAppVerifyToken(),
): { ok: true; challenge: string } | { ok: false } {
  const mode = params.get('hub.mode') ?? '';
  const token = params.get('hub.verify_token') ?? '';
  const challenge = params.get('hub.challenge') ?? '';
  if (!expectedVerifyToken || !token || mode !== 'subscribe') {
    return { ok: false };
  }
  if (!timingSafeEqualStrings(token, expectedVerifyToken)) {
    return { ok: false };
  }
  return { ok: true, challenge };
}

export function verifyWhatsAppWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | null,
  appSecret: string | undefined = getWhatsAppAppSecret(),
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const trimmed = signatureHeader.trim();
  if (!/^sha256=[0-9a-f]{64}$/i.test(trimmed)) return false;

  const expectedHex = createHmac('sha256', appSecret)
    .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
    .digest('hex');

  return timingSafeEqualStrings(trimmed.toLowerCase(), `sha256=${expectedHex}`);
}

export function makeWhatsAppMidHash(mid: string): string {
  return createHash('sha256').update(mid).digest('hex');
}

export function makeWhatsAppDedupRowId(mid: string): string {
  return `wam_${makeWhatsAppMidHash(mid).slice(0, 28)}`;
}

export function makeWhatsAppSessionRowId(providerId: string, senderId: string): string {
  const hash = createHash('sha256')
    .update(`wa:${providerId}:${senderId}`)
    .digest('hex')
    .slice(0, 28);
  return `was_${hash}`;
}

export function isAllowedWhatsAppMediaUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net') ||
      host === 'fbsbx.com' ||
      host.endsWith('.fbsbx.com') ||
      host === 'whatsapp.net' ||
      host.endsWith('.whatsapp.net') ||
      host === 'graph.facebook.com' ||
      host === 'facebook.com' ||
      host.endsWith('.facebook.com')
    );
  } catch {
    return false;
  }
}

export function findProviderByWhatsAppPhoneNumberId(
  providers: Provider[],
  phoneNumberId: string,
): Provider | null {
  const target = phoneNumberId.trim();
  if (!target) return null;
  return (
    providers.find((p) => p.isActive && p.whatsappPhoneNumberId?.trim() === target) ?? null
  );
}

export function extractWhatsAppSenderIdFromBookingNotes(notes?: string): string | null {
  if (!notes) return null;
  const match = /WhatsApp:\s*([0-9A-Za-z._-]{5,32})/i.exec(notes);
  return match?.[1]?.trim() || null;
}

export function parseWhatsAppWebhookEvents(body: unknown): WhatsAppWebhookEvent[] {
  if (!body || typeof body !== 'object') return [];
  const root = body as { object?: unknown; entry?: unknown[] };
  if (root.object !== 'whatsapp_business_account' || !Array.isArray(root.entry)) {
    return [];
  }

  const events: WhatsAppWebhookEvent[] = [];

  for (const rawEntry of root.entry) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const changes = (rawEntry as { changes?: unknown[] }).changes;
    if (!Array.isArray(changes)) continue;

    for (const rawChange of changes) {
      if (!rawChange || typeof rawChange !== 'object') continue;
      const change = rawChange as { field?: unknown; value?: unknown };
      if (change.field !== 'messages' || !change.value || typeof change.value !== 'object') {
        continue;
      }

      const value = change.value as {
        metadata?: { phone_number_id?: string | number; display_phone_number?: string };
        contacts?: Array<{ wa_id?: string | number; profile?: { name?: string } }>;
        messages?: Array<{
          from?: string | number;
          id?: string;
          type?: string;
          text?: { body?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
          button?: { payload?: string; text?: string };
          image?: { id?: string; mime_type?: string; caption?: string };
        }>;
      };

      const phoneNumberId = value.metadata?.phone_number_id
        ? String(value.metadata.phone_number_id).trim()
        : '';
      if (!phoneNumberId || !Array.isArray(value.messages)) continue;

      const displayPhoneNumber =
        typeof value.metadata?.display_phone_number === 'string'
          ? value.metadata.display_phone_number.trim()
          : undefined;

      const contactNameByWaId = new Map<string, string>();
      if (Array.isArray(value.contacts)) {
        for (const c of value.contacts) {
          const waId = c?.wa_id !== undefined ? String(c.wa_id).trim() : '';
          const name = typeof c?.profile?.name === 'string' ? c.profile.name.trim() : '';
          if (waId && name) contactNameByWaId.set(waId, name);
        }
      }

      for (const msg of value.messages) {
        if (!msg || typeof msg !== 'object') continue;
        const senderId = msg.from !== undefined ? String(msg.from).trim() : '';
        const mid = typeof msg.id === 'string' ? msg.id.trim() : '';
        if (!senderId || !mid || senderId === phoneNumberId) continue;

        let text = '';
        let interactiveId = '';
        let interactiveTitle = '';
        let imageMediaId: string | undefined;
        let imageMimeType: string | undefined;

        if (msg.type === 'text') {
          text = typeof msg.text?.body === 'string' ? msg.text.body : '';
        } else if (msg.type === 'interactive') {
          const br = msg.interactive?.button_reply;
          const lr = msg.interactive?.list_reply;
          if (br) {
            interactiveId = typeof br.id === 'string' ? br.id.trim() : '';
            interactiveTitle = typeof br.title === 'string' ? br.title.trim() : '';
          } else if (lr) {
            interactiveId = typeof lr.id === 'string' ? lr.id.trim() : '';
            interactiveTitle = typeof lr.title === 'string' ? lr.title.trim() : '';
          }
          text = interactiveTitle;
        } else if (msg.type === 'button') {
          interactiveId = typeof msg.button?.payload === 'string' ? msg.button.payload.trim() : '';
          interactiveTitle = typeof msg.button?.text === 'string' ? msg.button.text.trim() : '';
          text = interactiveTitle;
        } else if (msg.type === 'image' && typeof msg.image?.id === 'string' && msg.image.id.trim()) {
          imageMediaId = msg.image.id.trim();
          imageMimeType = typeof msg.image?.mime_type === 'string' ? msg.image.mime_type.trim() : undefined;
          text = typeof msg.image?.caption === 'string' ? msg.image.caption : '';
        } else {
          continue;
        }

        events.push({
          phoneNumberId,
          displayPhoneNumber,
          senderId,
          contactName: contactNameByWaId.get(senderId),
          mid,
          text: text.trim(),
          interactiveId,
          interactiveTitle,
          imageMediaId,
          imageMimeType,
        });
      }
    }
  }

  return events;
}

export function classifyWhatsAppGlobalAction(
  interactiveId: string,
  text: string,
  currentStep: WhatsAppDmStep,
): InstagramGlobalAction | null {
  if (interactiveId === 'WA_BACK') return 'back';
  if (interactiveId === 'WA_RESET') return 'reset';
  if (interactiveId === 'WA_HUMAN') return 'human';
  if (interactiveId === 'WA_RESUME_BOT') return 'resume_bot';

  const clean = text.trim();
  if (!clean) return null;

  if (/^(?:رجوع|رجوع خطوة|ارجع|السابق|الخطوة السابقة|back|go back|prev|previous)$/i.test(clean)) {
    return 'back';
  }
  if (/^(?:\/?(?:start|menu|reset|restart|cancel)|ابدأ من جديد|ابدا من جديد|من الأول|من الاول|حجز جديد|إعادة|اعادة|القائمة|الغاء|إلغاء|start over)$/i.test(clean)) {
    return 'reset';
  }
  if (/^(?:موظف|تحدث مع موظف|كلمني|خدمة العملاء|مساعدة|استفسار|ادارة|الإدارة|الدعم|اكلم حد|عايز اكلم حد|human|agent|staff|support|help|representative|person|owner)$/i.test(clean)) {
    return 'human';
  }
  if (
    currentStep === 'human_handoff' &&
    /^(?:#?bot|#?بوت|رجوع للبوت|الحجز التلقائي|الحجز الآلي|احجز|حجز|resume|book)$/i.test(clean)
  ) {
    return 'resume_bot';
  }
  return null;
}

export function isLikelyWhatsAppQuestion(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (clean.includes('?') || clean.includes('؟')) return true;
  return /^(?:بكام|بكم|كم|فين|وين|ازاي|كيف|متى|امتى|هل|ينفع|ممكن|ليه|ايه|عندكم|ما هو|ما هي|price|how much|where|when|can i|do you)(?:$|\s|[؟?!.,])/i.test(
    clean,
  );
}

export function stepBackWhatsAppSession(
  currentStep: WhatsAppDmStep,
  state: WhatsAppDmSessionState,
  offersHomeService: boolean,
): { step: WhatsAppDmStep; state: WhatsAppDmSessionState } {
  const base: WhatsAppDmSessionState = { ...state, unrecognizedCount: 0 };
  if (currentStep === 'phone') {
    return { step: 'name', state: { ...base, clientName: undefined } };
  }
  if (currentStep === 'name') {
    if (offersHomeService && base.locationMode === 'home') {
      return { step: 'address', state: { ...base, clientAddress: undefined } };
    }
    if (offersHomeService) {
      return { step: 'location', state: { ...base, locationMode: undefined, clientAddress: undefined } };
    }
    return { step: 'slot', state: { ...base, startTime: undefined } };
  }
  if (currentStep === 'address') {
    return { step: 'location', state: { ...base, locationMode: undefined, clientAddress: undefined } };
  }
  if (currentStep === 'location') {
    return { step: 'slot', state: { ...base, startTime: undefined, locationMode: undefined } };
  }
  if (currentStep === 'slot') {
    return { step: 'date', state: { ...base, bookingDate: undefined, startTime: undefined, slotPage: undefined } };
  }
  return { step: 'service', state: { unrecognizedCount: 0 } };
}

function formatWaServicePriceSummary(provider: Provider, service: Service): string {
  const mode = service.currencyMode || provider.currencyMode || 'SDG';
  const legacy = Number(service.fullPrice) || 0;
  const egp = Number(service.priceEgp) || (mode === 'EGP' || mode === 'BOTH' ? legacy : 0);
  const sdg = Number(service.priceSdg) || (mode === 'SDG' || mode === 'BOTH' ? legacy : 0);
  if (mode === 'BOTH') return `${new Intl.NumberFormat('en').format(egp)} EGP / ${new Intl.NumberFormat('en').format(sdg)} SDG`;
  return mode === 'EGP'
    ? `${new Intl.NumberFormat('en').format(egp)} EGP`
    : `${new Intl.NumberFormat('en').format(sdg)} SDG`;
}

export function matchWhatsAppServiceSelection(
  services: Service[],
  interactiveId: string,
  text: string,
  allowTextMatch: boolean,
): Service | undefined {
  const active = services.filter((svc) => svc.isActive);
  if (interactiveId.startsWith('WA_SVC:')) {
    const id = interactiveId.slice('WA_SVC:'.length).trim();
    return active.find((svc) => svc.$id === id);
  }
  if (!allowTextMatch) return undefined;

  const trimmed = text.replace(/^[✅🟢📅🕒📍🏢🏠💬🔄⬅️\s]+/, '').trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    return active[Number(trimmed) - 1];
  }

  const normalized = trimmed.replace(/\s+/g, ' ').replace(/…$/, '').toLowerCase();
  if (!normalized) return undefined;

  return (
    active.find((svc) => svc.title.replace(/\s+/g, ' ').trim().toLowerCase() === normalized) ??
    active.find(
      (svc) =>
        clampWaText(`✅ ${svc.title}`, 24)
          .replace(/^[✅\s]+/, '')
          .replace(/…$/, '')
          .toLowerCase() === normalized,
    ) ??
    active.find((svc) => svc.title.replace(/\s+/g, ' ').trim().toLowerCase().startsWith(normalized))
  );
}

export function formatWaSlotTitle(startTime: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(startTime.trim());
  if (!match) return clampWaText(`🟢 ${startTime}`, 24);
  const h24 = Number(match[1]);
  const m = match[2];
  const suffix = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return clampWaText(`🟢 ${startTime} · ${h12}:${m}${suffix}`, 24);
}

function paginateItemsForWhatsAppList<T>(
  items: T[],
  requestedPage: number,
  maxItemsWithoutPager: number,
  pageSizeWithPager: number,
): { pageItems: T[]; nextPage: number | null; pageIndex: number; totalPages: number } {
  if (items.length <= maxItemsWithoutPager) {
    return { pageItems: items, nextPage: null, pageIndex: 0, totalPages: 1 };
  }
  const totalPages = Math.max(1, Math.ceil(items.length / pageSizeWithPager));
  const safePage = Number.isFinite(requestedPage) && requestedPage >= 0 ? requestedPage % totalPages : 0;
  const start = safePage * pageSizeWithPager;
  return {
    pageItems: items.slice(start, start + pageSizeWithPager),
    nextPage: (safePage + 1) % totalPages,
    pageIndex: safePage,
    totalPages,
  };
}

function buildNavListRows(options: { back?: boolean; human?: boolean; reset?: boolean }): WhatsAppInteractiveListRow[] {
  const rows: WhatsAppInteractiveListRow[] = [];
  if (options.back) {
    rows.push({
      id: 'WA_BACK',
      title: clampWaText('⬅️ رجوع · Back', 24),
      description: clampWaText('الرجوع للخطوة السابقة', 72),
    });
  }
  if (options.human) {
    rows.push({
      id: 'WA_HUMAN',
      title: clampWaText('💬 موظف · Staff', 24),
      description: clampWaText('التحدث مع فريق العمل مباشرة', 72),
    });
  }
  if (options.reset) {
    rows.push({
      id: 'WA_RESET',
      title: clampWaText('🔄 من الأول · Reset', 24),
      description: clampWaText('بدء حجز جديد من قائمة الخدمات', 72),
    });
  }
  return rows;
}

export function buildWhatsAppServiceListPayload(
  provider: Provider,
  services: Service[],
  page = 0,
): WhatsAppInteractiveListPayload {
  const active = services.filter((svc) => svc.isActive);
  // Reserve 1 row for Staff help (+ 1 optional Next page row if > 9 services) so total <= 10 rows.
  const { pageItems, nextPage, totalPages } = paginateItemsForWhatsAppList(active, page, 9, 8);
  const serviceRows: WhatsAppInteractiveListRow[] = pageItems.map((svc) => {
    const priceStr = formatWaServicePriceSummary(provider, svc);
    const mins = Math.max(1, Math.round(svc.durationMinutes));
    const durStr = mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
    return {
      id: `WA_SVC:${svc.$id}`,
      title: clampWaText(`✅ ${svc.title}`, 24),
      description: clampWaText(
        `${priceStr} · ${durStr}${svc.description ? ` — ${svc.description}` : ''}`,
        72,
      ),
    };
  });

  const optionRows: WhatsAppInteractiveListRow[] = [
    ...(nextPage !== null
      ? [
          {
            id: `WA_SVC_PAGE:${nextPage}`,
            title: clampWaText(`➡️ المزيد (${nextPage + 1}/${totalPages})`, 24),
            description: clampWaText('عرض خدمات إضافية · More services', 72),
          },
        ]
      : []),
    ...buildNavListRows({ human: true }),
  ];

  return {
    type: 'list',
    header: { type: 'text', text: clampWaText(provider.name, 60) },
    body: {
      text: `أهلاً بك في ${provider.name}! 👋\nاضغط على الزر بالأسفل لاختيار الخدمة المناسبة 👇\nWelcome to ${provider.name}! Tap below to choose a service:`,
    },
    action: {
      button: clampWaText('📋 اختر الخدمة', 20),
      sections: [
        {
          title: clampWaText('الخدمات المتاحة · Services', 24),
          rows: serviceRows,
        },
        {
          title: clampWaText('مساعدة · Options', 24),
          rows: optionRows,
        },
      ],
    },
  };
}

export function buildWhatsAppDateListPayload(
  dates: Array<{ dateStr: string; label: string }>,
  serviceTitle: string,
  prefix?: string,
): WhatsAppInteractiveListPayload {
  const visibleDates = dates.slice(0, 7);
  const dateRows: WhatsAppInteractiveListRow[] = visibleDates.map((item) => ({
    id: `WA_DATE:${item.dateStr}`,
    title: clampWaText(`📅 ${item.label}`, 24),
    description: clampWaText(item.dateStr, 72),
  }));

  return {
    type: 'list',
    header: { type: 'text', text: clampWaText(`📌 ${serviceTitle}`, 60) },
    body: {
      text: `${prefix ? `${prefix}\n` : ''}اختار اليوم المناسب لك من القائمة 👇\nTap below to pick an available day:`,
    },
    action: {
      button: clampWaText('📅 اختر اليوم', 20),
      sections: [
        {
          title: clampWaText('الأيام المتاحة · Days', 24),
          rows: dateRows,
        },
        {
          title: clampWaText('خيارات · Options', 24),
          rows: buildNavListRows({ back: true, human: true, reset: true }),
        },
      ],
    },
  };
}

export function buildWhatsAppSlotListPayload(
  slots: string[],
  bookingDate: string,
  serviceTitle: string,
  page = 0,
  prefix?: string,
): WhatsAppInteractiveListPayload {
  // Reserve 3 nav rows (Back, Staff, Reset); 7 slots without pager or 6 slots + 1 More row = 10 rows max.
  const { pageItems, nextPage, totalPages } = paginateItemsForWhatsAppList(slots, page, 7, 6);
  const slotRows: WhatsAppInteractiveListRow[] = pageItems.map((startTime) => ({
    id: `WA_SLOT:${startTime}`,
    title: formatWaSlotTitle(startTime),
    description: clampWaText(`${bookingDate} · ${serviceTitle}`, 72),
  }));

  const optionRows: WhatsAppInteractiveListRow[] = [
    ...(nextPage !== null
      ? [
          {
            id: `WA_SLOT_PAGE:${nextPage}`,
            title: clampWaText(`➡️ أوقات أخرى (${nextPage + 1}/${totalPages})`, 24),
            description: clampWaText('عرض مواعيد إضافية لنفس اليوم', 72),
          },
        ]
      : []),
    ...buildNavListRows({ back: true, human: true, reset: true }),
  ];

  return {
    type: 'list',
    header: { type: 'text', text: clampWaText(`🕒 ${bookingDate}`, 60) },
    body: {
      text: `${prefix ? `${prefix}\n` : ''}📌 ${serviceTitle}\nاختار الساعة المناسبة من القائمة 👇\nTap below to pick a time slot:`,
    },
    action: {
      button: clampWaText('🕒 اختر الوقت', 20),
      sections: [
        {
          title: clampWaText('المواعيد المتاحة · Times', 24),
          rows: slotRows,
        },
        {
          title: clampWaText('خيارات · Options', 24),
          rows: optionRows,
        },
      ],
    },
  };
}

export function buildWhatsAppLocationButtons(
  bodyText: string,
): WhatsAppInteractiveButtonsPayload {
  return {
    type: 'button',
    body: { text: bodyText },
    action: {
      buttons: [
        {
          type: 'reply',
          reply: { id: 'WA_LOC:studio', title: clampWaText('🏢 في الفرع · Studio', 20) },
        },
        {
          type: 'reply',
          reply: { id: 'WA_LOC:home', title: clampWaText('🏠 لموقعي · Home', 20) },
        },
        {
          type: 'reply',
          reply: { id: 'WA_BACK', title: clampWaText('⬅️ رجوع · Back', 20) },
        },
      ],
    },
  };
}

export function buildWhatsAppNavButtons(
  bodyText: string,
  options: { back?: boolean; human?: boolean; reset?: boolean } = {},
): WhatsAppInteractiveButtonsPayload {
  const buttons: WhatsAppInteractiveButtonsPayload['action']['buttons'] = [];
  if (options.back) {
    buttons.push({
      type: 'reply',
      reply: { id: 'WA_BACK', title: clampWaText('⬅️ رجوع · Back', 20) },
    });
  }
  if (options.human) {
    buttons.push({
      type: 'reply',
      reply: { id: 'WA_HUMAN', title: clampWaText('💬 موظف · Staff', 20) },
    });
  }
  if (options.reset) {
    buttons.push({
      type: 'reply',
      reply: { id: 'WA_RESET', title: clampWaText('🔄 من الأول · Reset', 20) },
    });
  }
  return {
    type: 'button',
    body: { text: bodyText },
    action: { buttons: buttons.slice(0, 3) },
  };
}

export function buildWhatsAppPhoneButtons(bodyText: string): WhatsAppInteractiveButtonsPayload {
  return {
    type: 'button',
    body: { text: bodyText },
    action: {
      buttons: [
        {
          type: 'reply',
          reply: { id: 'WA_USE_PHONE', title: clampWaText('📱 نفس الرقم الحالي', 20) },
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
  };
}

export function buildWhatsAppHumanHandoffButtons(bodyText: string): WhatsAppInteractiveButtonsPayload {
  return {
    type: 'button',
    body: { text: bodyText },
    action: {
      buttons: [
        {
          type: 'reply',
          reply: { id: 'WA_RESUME_BOT', title: clampWaText('🤖 الحجز الآلي · Bot', 20) },
        },
      ],
    },
  };
}
