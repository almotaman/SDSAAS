import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Provider, Service } from '../types/booking';

export const INSTAGRAM_OAUTH_STATE_COOKIE = 'zahya_ig_oauth_state';
export const INSTAGRAM_OAUTH_SCOPES = 'instagram_business_basic,instagram_business_manage_messages';
export const INSTAGRAM_GRAPH_VERSION = 'v21.0';
export const META_GRAPH_VERSION = 'v27.0';

export interface InstagramOAuthStatePayload {
  providerId: string;
  userId: string;
  nonce: string;
  exp: number;
}

export interface InstagramWebhookMessagingEvent {
  accountId: string;
  senderId: string;
  mid: string;
  isEcho: boolean;
  text: string;
  quickReplyPayload: string;
  postbackPayload: string;
  postbackTitle: string;
  imageUrls: string[];
}

export interface InstagramGenericElement {
  title: string;
  subtitle?: string;
  image_url?: string;
  buttons: Array<{
    type: 'postback' | 'web_url';
    title: string;
    payload?: string;
    url?: string;
  }>;
}

export interface InstagramQuickReply {
  content_type: 'text';
  title: string;
  payload: string;
}

export interface InstagramEchoEvent {
  accountId: string;
  customerId: string;
  mid: string;
  appId?: string;
  text: string;
}

export type InstagramDmStep =
  | 'idle'
  | 'service'
  | 'date'
  | 'slot'
  | 'location'
  | 'address'
  | 'name'
  | 'phone'
  | 'awaiting_receipt'
  | 'human_handoff';

export interface InstagramDmSessionState {
  selectedServiceId?: string;
  bookingDate?: string;
  startTime?: string;
  locationMode?: 'studio' | 'home';
  clientAddress?: string;
  clientName?: string;
  bookingId?: string;
  handoffUntil?: number;
  handoffBy?: 'human_echo' | 'client_request' | 'unrecognized_limit';
  unrecognizedCount?: number;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function verifyInstagramWebhookChallenge(
  params: URLSearchParams,
  expectedVerifyToken: string | undefined,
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

export function verifyInstagramWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | null,
  appSecret: string | undefined,
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const trimmed = signatureHeader.trim();
  if (!/^sha256=[0-9a-f]{64}$/i.test(trimmed)) return false;

  const expectedHex = createHmac('sha256', appSecret)
    .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
    .digest('hex');

  return timingSafeEqualStrings(trimmed.toLowerCase(), `sha256=${expectedHex}`);
}

export function createInstagramOAuthStateToken(
  payload: Omit<InstagramOAuthStatePayload, 'exp'>,
  secret: string,
  nowMs = Date.now(),
  ttlSeconds = 600,
): string {
  const body: InstagramOAuthStatePayload = {
    ...payload,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = createHmac('sha256', createHash('sha256').update(secret).digest())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyInstagramOAuthStateToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): InstagramOAuthStatePayload | null {
  if (!token || !secret) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = createHmac('sha256', createHash('sha256').update(secret).digest())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeEqualStrings(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<InstagramOAuthStatePayload>;
    if (
      typeof parsed.providerId !== 'string' ||
      !parsed.providerId ||
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.nonce !== 'string' ||
      !parsed.nonce ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(nowMs / 1000)) return null;
    return parsed as InstagramOAuthStatePayload;
  } catch {
    return null;
  }
}

export function buildInstagramAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  configId?: string;
}): string {
  const configId = input.configId?.trim();
  if (configId) {
    const url = new URL('https://www.facebook.com/dialog/oauth');
    url.searchParams.set('client_id', input.clientId);
    url.searchParams.set('config_id', configId);
    url.searchParams.set('override_default_response_type', 'true');
    url.searchParams.set('redirect_uri', input.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', input.state);
    url.searchParams.set('prompt', 'login');
    return url.toString();
  }

  const url = new URL('https://www.instagram.com/oauth/authorize');
  url.searchParams.set('enable_fb_login', '0');
  url.searchParams.set('force_authentication', '1');
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', INSTAGRAM_OAUTH_SCOPES);
  url.searchParams.set('state', input.state);
  return url.toString();
}

export function makeInstagramMidHash(mid: string): string {
  return createHash('sha256').update(mid).digest('hex');
}

export function makeInstagramDedupRowId(mid: string): string {
  const hash = makeInstagramMidHash(mid).slice(0, 28);
  return `igmid_${hash}`;
}

export function makeInstagramBotMidRowId(mid: string): string {
  const hash = makeInstagramMidHash(mid).slice(0, 28);
  return `igbot_${hash}`;
}

export function makeInstagramOutboxRowId(providerId: string, customerId: string): string {
  const hash = createHash('sha256').update(`outbox:${providerId}:${customerId}`).digest('hex').slice(0, 29);
  return `igout_${hash}`;
}

export function hashInstagramText(text: string): string {
  return createHash('sha256')
    .update(text.replace(/\s+/g, ' ').trim())
    .digest('hex')
    .slice(0, 24);
}

export function shouldIgnoreInstagramEcho(input: {
  echo: InstagramEchoEvent;
  ownAppId?: string;
  hasBotMid?: boolean;
  recentTextHashes?: string[];
  mediaUntil?: number;
  nowMs?: number;
}): boolean {
  const { echo, ownAppId, hasBotMid, recentTextHashes, mediaUntil, nowMs = Date.now() } = input;
  if (echo.appId && ownAppId && echo.appId === ownAppId.trim()) return true;
  if (hasBotMid) return true;
  if (echo.text && Array.isArray(recentTextHashes) && recentTextHashes.includes(hashInstagramText(echo.text))) {
    return true;
  }
  if (!echo.text && typeof mediaUntil === 'number' && nowMs <= mediaUntil) {
    return true;
  }
  return false;
}

export function makeInstagramSessionRowId(providerId: string, senderId: string): string {
  const hash = createHash('sha256').update(`${providerId}:${senderId}`).digest('hex').slice(0, 30);
  return `igs_${hash}`;
}

export function isAllowedMetaMediaUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net') ||
      host === 'cdninstagram.com' ||
      host.endsWith('.cdninstagram.com') ||
      host === 'fbsbx.com' ||
      host.endsWith('.fbsbx.com') ||
      host === 'graph.instagram.com' ||
      host === 'facebook.com' ||
      host.endsWith('.facebook.com')
    );
  } catch {
    return false;
  }
}

function pushNormalizedMetaEvent(
  events: InstagramWebhookMessagingEvent[],
  accountId: string,
  rawMsg: unknown,
): void {
  if (!rawMsg || typeof rawMsg !== 'object') return;
  const msg = rawMsg as {
    sender?: { id?: string | number };
    message?: {
      mid?: string;
      is_echo?: boolean;
      text?: string;
      quick_reply?: { payload?: string };
      attachments?: Array<{ type?: string; payload?: { url?: string } }>;
    };
    postback?: { mid?: string; title?: string; payload?: string };
  };

  const senderId = msg.sender?.id ? String(msg.sender.id).trim() : '';
  if (!senderId || senderId === accountId) return;

  const isEcho = Boolean(msg.message?.is_echo);
  if (isEcho) return;

  const mid =
    (typeof msg.message?.mid === 'string' && msg.message.mid.trim()) ||
    (typeof msg.postback?.mid === 'string' && msg.postback.mid.trim()) ||
    createHash('sha256')
      .update(JSON.stringify({ accountId, senderId, postback: msg.postback, text: msg.message?.text }))
      .digest('hex');

  const imageUrls: string[] = [];
  if (Array.isArray(msg.message?.attachments)) {
    for (const att of msg.message.attachments) {
      if (att?.type === 'image' && typeof att.payload?.url === 'string' && isAllowedMetaMediaUrl(att.payload.url)) {
        imageUrls.push(att.payload.url);
      }
    }
  }

  events.push({
    accountId,
    senderId,
    mid,
    isEcho,
    text: typeof msg.message?.text === 'string' ? msg.message.text.trim() : '',
    quickReplyPayload:
      typeof msg.message?.quick_reply?.payload === 'string'
        ? msg.message.quick_reply.payload.trim()
        : '',
    postbackPayload:
      typeof msg.postback?.payload === 'string' ? msg.postback.payload.trim() : '',
    postbackTitle:
      typeof msg.postback?.title === 'string' ? msg.postback.title.trim() : '',
    imageUrls,
  });
}

export function parseInstagramWebhookEvents(body: unknown): InstagramWebhookMessagingEvent[] {
  if (!body || typeof body !== 'object') return [];
  const root = body as { object?: unknown; entry?: unknown };
  if (root.object !== 'instagram' || !Array.isArray(root.entry)) return [];

  const events: InstagramWebhookMessagingEvent[] = [];

  for (const rawEntry of root.entry) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as { id?: unknown; messaging?: unknown; changes?: unknown };
    const accountId =
      typeof entry.id === 'string' || typeof entry.id === 'number' ? String(entry.id).trim() : '';
    if (!accountId) continue;

    if (Array.isArray(entry.messaging)) {
      for (const rawMsg of entry.messaging) {
        pushNormalizedMetaEvent(events, accountId, rawMsg);
      }
    }

    if (Array.isArray(entry.changes)) {
      for (const rawChange of entry.changes) {
        if (!rawChange || typeof rawChange !== 'object') continue;
        const change = rawChange as { field?: unknown; value?: unknown };
        if (change.field !== 'messages' && change.field !== 'messaging_postbacks') continue;
        pushNormalizedMetaEvent(events, accountId, change.value);
      }
    }
  }

  return events;
}

function pushNormalizedEchoEvent(
  events: InstagramEchoEvent[],
  accountId: string,
  rawMsg: unknown,
): void {
  if (!rawMsg || typeof rawMsg !== 'object') return;
  const msg = rawMsg as {
    sender?: { id?: string | number };
    recipient?: { id?: string | number };
    message?: {
      mid?: string;
      is_echo?: boolean;
      app_id?: string | number;
      text?: string;
    };
  };
  if (!msg.message?.is_echo) return;

  const customerId = msg.recipient?.id ? String(msg.recipient.id).trim() : '';
  if (!customerId || customerId === accountId) return;

  const mid =
    (typeof msg.message.mid === 'string' && msg.message.mid.trim()) ||
    createHash('sha256')
      .update(JSON.stringify({ accountId, customerId, text: msg.message.text, app_id: msg.message.app_id }))
      .digest('hex');

  events.push({
    accountId,
    customerId,
    mid,
    ...(msg.message.app_id !== undefined && msg.message.app_id !== null
      ? { appId: String(msg.message.app_id).trim() }
      : {}),
    text: typeof msg.message.text === 'string' ? msg.message.text.trim() : '',
  });
}

export function parseInstagramEchoEvents(body: unknown): InstagramEchoEvent[] {
  if (!body || typeof body !== 'object') return [];
  const root = body as { object?: unknown; entry?: unknown };
  if (root.object !== 'instagram' || !Array.isArray(root.entry)) return [];

  const events: InstagramEchoEvent[] = [];
  for (const rawEntry of root.entry) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as { id?: unknown; messaging?: unknown; changes?: unknown };
    const accountId =
      typeof entry.id === 'string' || typeof entry.id === 'number' ? String(entry.id).trim() : '';
    if (!accountId) continue;

    if (Array.isArray(entry.messaging)) {
      for (const rawMsg of entry.messaging) {
        pushNormalizedEchoEvent(events, accountId, rawMsg);
      }
    }
    if (Array.isArray(entry.changes)) {
      for (const rawChange of entry.changes) {
        if (!rawChange || typeof rawChange !== 'object') continue;
        const change = rawChange as { field?: unknown; value?: unknown };
        if (change.field !== 'messages') continue;
        pushNormalizedEchoEvent(events, accountId, change.value);
      }
    }
  }
  return events;
}

function clampText(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length <= max ? clean : `${chars.slice(0, Math.max(1, max - 1)).join('')}…`;
}

function isValidHttpsImageUrl(raw: string | undefined, publicOrigin?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const resolved =
      trimmed.startsWith('/') && publicOrigin
        ? new URL(trimmed, publicOrigin)
        : new URL(trimmed);
    if (resolved.protocol !== 'https:' || resolved.hostname === 'localhost') return undefined;
    return resolved.toString();
  } catch {
    return undefined;
  }
}

export function formatIgServicePriceSummary(provider: Provider, service: Service): string {
  const mode = service.currencyMode || provider.currencyMode || 'SDG';
  const legacy = Number(service.fullPrice) || 0;
  const egp = Number(service.priceEgp) || (mode === 'EGP' || mode === 'BOTH' ? legacy : 0);
  const sdg = Number(service.priceSdg) || (mode === 'SDG' || mode === 'BOTH' ? legacy : 0);
  if (mode === 'BOTH') return `${new Intl.NumberFormat('en').format(egp)} EGP / ${new Intl.NumberFormat('en').format(sdg)} SDG`;
  return mode === 'EGP'
    ? `${new Intl.NumberFormat('en').format(egp)} EGP`
    : `${new Intl.NumberFormat('en').format(sdg)} SDG`;
}

export function buildInstagramServiceCarousel(
  provider: Provider,
  services: Service[],
  publicOrigin?: string,
): InstagramGenericElement[] {
  return services
    .filter((svc) => svc.isActive)
    .slice(0, 10)
    .map((svc) => {
      const priceStr = formatIgServicePriceSummary(provider, svc);
      const mins = Math.max(1, Math.round(svc.durationMinutes));
      const durStr = mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
      const imgUrl = isValidHttpsImageUrl(svc.imageUrl, publicOrigin);

      return {
        title: clampText(svc.title, 80),
        subtitle: clampText(`${priceStr} · ${durStr}${svc.description ? ` — ${svc.description}` : ''}`, 80),
        ...(imgUrl ? { image_url: imgUrl } : {}),
        buttons: [
          {
            type: 'postback' as const,
            title: clampText(`✅ ${svc.title}`, 20),
            payload: `IG_SVC:${svc.$id}`,
          },
        ],
      };
    });
}

export function buildInstagramServiceQuickReplies(services: Service[]): InstagramQuickReply[] {
  return services
    .filter((svc) => svc.isActive)
    .slice(0, 13)
    .map((svc) => ({
      content_type: 'text' as const,
      title: clampText(svc.title, 20),
      payload: `IG_SVC:${svc.$id}`,
    }));
}

export function matchInstagramServiceSelection(
  services: Service[],
  payload: string,
  text: string,
  allowTextMatch: boolean,
): Service | undefined {
  const active = services.filter((svc) => svc.isActive);
  if (payload.startsWith('IG_SVC:')) {
    const id = payload.slice('IG_SVC:'.length).trim();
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
    active.find((svc) => clampText(`✅ ${svc.title}`, 20).replace(/^[✅\s]+/, '').replace(/…$/, '').toLowerCase() === normalized) ??
    active.find((svc) => clampText(svc.title, 20).replace(/…$/, '').toLowerCase() === normalized) ??
    active.find((svc) => svc.title.replace(/\s+/g, ' ').trim().toLowerCase().startsWith(normalized))
  );
}

export function buildInstagramDateQuickReplies(dates: Array<{ dateStr: string; label: string }>): InstagramQuickReply[] {
  return dates.slice(0, 13).map((item) => ({
    content_type: 'text' as const,
    title: clampText(item.label, 20),
    payload: `IG_DATE:${item.dateStr}`,
  }));
}

export function buildInstagramSlotQuickReplies(slots: string[]): InstagramQuickReply[] {
  return slots.slice(0, 13).map((startTime) => ({
    content_type: 'text' as const,
    title: clampText(startTime, 20),
    payload: `IG_SLOT:${startTime}`,
  }));
}

export function formatIgSlotButtonLabel(startTime: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(startTime.trim());
  if (!match) return clampText(`🟢 ${startTime}`, 20);
  const h24 = Number(match[1]);
  const m = match[2];
  const suffix = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return clampText(`🟢 ${startTime} · ${h12}:${m}${suffix}`, 20);
}

export function buildInstagramDateCards(
  dates: Array<{ dateStr: string; label: string }>,
  serviceTitle: string,
): InstagramGenericElement[] {
  const cards: InstagramGenericElement[] = [];
  for (let i = 0; i < dates.length && cards.length < 10; i += 3) {
    const chunk = dates.slice(i, i + 3);
    const cardIdx = cards.length + 1;
    cards.push({
      title: cardIdx === 1 ? '📅 اختر اليوم المناسب' : `📅 أيام أخرى متاحة (${cardIdx})`,
      subtitle: clampText(`${serviceTitle} — اضغط على اليوم للحجز`, 80),
      buttons: chunk.map((item) => ({
        type: 'postback' as const,
        title: clampText(`🟢 ${item.label}`, 20),
        payload: `IG_DATE:${item.dateStr}`,
      })),
    });
  }
  return cards;
}

export function buildInstagramSlotCards(
  slots: string[],
  bookingDate: string,
  serviceTitle: string,
): InstagramGenericElement[] {
  const cards: InstagramGenericElement[] = [];
  for (let i = 0; i < slots.length && cards.length < 10; i += 3) {
    const chunk = slots.slice(i, i + 3);
    const cardIdx = cards.length + 1;
    cards.push({
      title: clampText(cardIdx === 1 ? `🕒 الأوقات يوم ${bookingDate}` : `🕒 أوقات أخرى (${bookingDate})`, 80),
      subtitle: clampText(`${serviceTitle} — اضغط على الساعة المناسبة`, 80),
      buttons: chunk.map((startTime) => ({
        type: 'postback' as const,
        title: formatIgSlotButtonLabel(startTime),
        payload: `IG_SLOT:${startTime}`,
      })),
    });
  }
  return cards;
}

export function buildInstagramLocationCards(providerName: string): InstagramGenericElement[] {
  return [
    {
      title: '📍 مكان الموعد · Location',
      subtitle: clampText(`${providerName} — اختار فرع أو زيارة لموقعك`, 80),
      buttons: [
        { type: 'postback' as const, title: '🏢 في الفرع · Studio', payload: 'IG_LOC:studio' },
        { type: 'postback' as const, title: '🏠 لموقعي · Home', payload: 'IG_LOC:home' },
      ],
    },
  ];
}

export type InstagramGlobalAction = 'back' | 'reset' | 'human' | 'resume_bot' | 'faq_payment' | 'faq_location';

export function classifyInstagramGlobalAction(
  payload: string,
  text: string,
  currentStep: InstagramDmStep,
): InstagramGlobalAction | null {
  if (payload === 'IG_BACK') return 'back';
  if (payload === 'IG_RESET') return 'reset';
  if (payload === 'IG_HUMAN') return 'human';
  if (payload === 'IG_RESUME_BOT') return 'resume_bot';
  if (payload === 'IG_FAQ:payment') return 'faq_payment';
  if (payload === 'IG_FAQ:location') return 'faq_location';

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
  if (currentStep !== 'address' && currentStep !== 'name') {
    if (/^(?:💳\s*)?(?:طرق الدفع|الدفع|التحويل|حسابات التحويل|العربون|انستا باي|فودافون كاش|بنكك|payment|pay)(?:[؟?!.\s]*)$/i.test(clean)) {
      return 'faq_payment';
    }
    if (/^(?:📍\s*)?(?:العنوان|المكان|اللوكيشن|العنوان والمواعيد|ساعات العمل|مواعيد العمل|شغالين امتى|location|address|hours)(?:[؟?!.\s]*)$/i.test(clean)) {
      return 'faq_location';
    }
  }
  if (
    currentStep === 'human_handoff' &&
    /^(?:#?bot|#?بوت|رجوع للبوت|الحجز التلقائي|الحجز الآلي|احجز|حجز|resume|book)$/i.test(clean)
  ) {
    return 'resume_bot';
  }
  return null;
}

export function buildInstagramActionQuickReplies(options: {
  back?: boolean;
  reset?: boolean;
  human?: boolean;
  faqPayment?: boolean;
  faqLocation?: boolean;
} = {}): InstagramQuickReply[] {
  const replies: InstagramQuickReply[] = [];
  if (options.back) {
    replies.push({ content_type: 'text', title: '⬅️ رجوع · Back', payload: 'IG_BACK' });
  }
  if (options.faqPayment) {
    replies.push({ content_type: 'text', title: '💳 طرق الدفع', payload: 'IG_FAQ:payment' });
  }
  if (options.faqLocation) {
    replies.push({ content_type: 'text', title: '📍 العنوان والمواعيد', payload: 'IG_FAQ:location' });
  }
  if (options.human) {
    replies.push({ content_type: 'text', title: '💬 موظف · Staff', payload: 'IG_HUMAN' });
  }
  if (options.reset) {
    replies.push({ content_type: 'text', title: '🔄 من الأول · Reset', payload: 'IG_RESET' });
  }
  return replies.slice(0, 13);
}

export function isInstagramHumanOwnerResumeText(text: string): boolean {
  return /^(?:#bot|#بوت|!bot|#رجوع|رجوع للبوت)$/i.test(text.trim());
}

export function isLikelyInstagramQuestion(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (clean.includes('?') || clean.includes('؟')) return true;
  return /^(?:بكام|بكم|كم|فين|وين|ازاي|كيف|متى|امتى|هل|ينفع|ممكن|ليه|ايه|عندكم|ما هو|ما هي|price|how much|where|when|can i|do you)(?:$|\s|[؟?!.,])/i.test(
    clean,
  );
}

export function appendInstagramNavQuickReplies(
  choices: InstagramQuickReply[],
  options: { back?: boolean; reset?: boolean; human?: boolean } = {},
): InstagramQuickReply[] {
  const nav: InstagramQuickReply[] = [];
  if (options.back) {
    nav.push({ content_type: 'text', title: '⬅️ رجوع · Back', payload: 'IG_BACK' });
  }
  if (options.human) {
    nav.push({ content_type: 'text', title: '💬 موظف · Staff', payload: 'IG_HUMAN' });
  }
  if (options.reset) {
    nav.push({ content_type: 'text', title: '🔄 من الأول · Reset', payload: 'IG_RESET' });
  }
  const maxChoices = Math.max(0, 13 - nav.length);
  return [...choices.slice(0, maxChoices), ...nav].slice(0, 13);
}

export function stepBackInstagramSession(
  currentStep: InstagramDmStep,
  state: InstagramDmSessionState,
  offersHomeService: boolean,
): { step: InstagramDmStep; state: InstagramDmSessionState } {
  const base: InstagramDmSessionState = { ...state, unrecognizedCount: 0 };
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
    return { step: 'date', state: { ...base, bookingDate: undefined, startTime: undefined } };
  }
  return { step: 'service', state: { unrecognizedCount: 0 } };
}

export function getInstagramSigningSecret(): string {
  return process.env.INSTAGRAM_APP_SECRET || process.env.SUPERADMIN_SESSION_SECRET || process.env.APPWRITE_API_KEY || '';
}

export function extractInstagramSenderIdFromBookingNotes(notes?: string): string | null {
  if (!notes) return null;
  const match = /Instagram DM:\s*([A-Za-z0-9._-]{3,64})/i.exec(notes);
  return match?.[1]?.trim() || null;
}

export function findProviderByInstagramAccountId(
  providers: Provider[],
  accountId: string,
): Provider | null {
  const target = accountId.trim();
  if (!target) return null;
  return providers.find((p) => p.isActive && p.instagramAccountId?.trim() === target) ?? null;
}
