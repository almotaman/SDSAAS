import type { AppwriteRecord, Provider } from '@/types/booking';

export type WeddingStageKey =
  | 'venue'
  | 'beauty'
  | 'henna'
  | 'photo'
  | 'attire'
  | 'decor'
  | 'catering'
  | 'invites'
  | 'honeymoon'
  | 'general';

export type WeddingInviteTemplate =
  | 'royal-gold'
  | 'velvet-rose'
  | 'pearl-modern'
  | 'sudan-heritage';

export interface WeddingTask {
  id: string;
  stage: WeddingStageKey;
  titleAr: string;
  titleEn: string;
  dueDate: string;
  done: boolean;
  estimatedCost: number;
  paidAmount: number;
  payerLabel?: string;
  linkedBookingId?: string;
  paymentShareToken?: string;
  providerSlug?: string;
  providerName?: string;
  notes?: string;
}

export interface WeddingCalendarEvent {
  id: string;
  stage: WeddingStageKey;
  titleAr: string;
  titleEn: string;
  date: string;
  time: string;
  location?: string;
  notes?: string;
  completed?: boolean;
}

export interface WeddingInviteConfig {
  enabled: boolean;
  template: WeddingInviteTemplate;
  headlineAr: string;
  headlineEn: string;
  welcomeNote: string;
  ceremonyTime: string;
  venueName: string;
  venueAddress: string;
  venueMapsUrl: string;
  dressCode: string;
  giftNote: string;
  showCountdown: boolean;
  showRsvp: boolean;
  showMap: boolean;
}

export interface WeddingWorkspace extends AppwriteRecord {
  workspaceSlug: string;
  accessToken: string;
  ownerUserId?: string;
  ownerEmail?: string;
  brideName: string;
  groomName: string;
  weddingDate: string;
  city: string;
  currency: 'EGP' | 'SDG';
  budgetTotal: number;
  guestCountEstimate: number;
  eventsJson: string;
  tasksJson: string;
  inviteConfigJson: string;
  inviteExpiresAt: string;
  invitePlanStatus: 'free_preview' | 'active' | 'expired';
  telegramUserId?: string;
  updatedAt: string;
}

export interface WeddingRsvp extends AppwriteRecord {
  workspaceId: string;
  guestName: string;
  guestPhone: string;
  attendance: 'yes' | 'no' | 'maybe';
  guestsCount: number;
  wishes: string;
  createdAt: string;
}

export interface WeddingRecommendation extends AppwriteRecord {
  stageKey: WeddingStageKey;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  providerId: string;
  serviceId: string;
  badge: string;
  sortOrder: number;
  isActive: boolean;
}

export interface WeddingStageMeta {
  key: WeddingStageKey;
  emoji: string;
  labelAr: string;
  labelEn: string;
  tipAr: string;
  tipEn: string;
  matchingVerticals: string[];
}

export const WEDDING_STAGES: WeddingStageMeta[] = [
  {
    key: 'venue',
    emoji: '🏛️',
    labelAr: 'القاعة وعقد القران',
    labelEn: 'Venue & Contract',
    tipAr: 'احجز قاعة الفرح وموعد عقد القران بدري لتضمن اليوم المناسب',
    tipEn: 'Reserve your hall and Nikah date early to lock your preferred day',
    matchingVerticals: ['venue'],
  },
  {
    key: 'beauty',
    emoji: '💄',
    labelAr: 'الميكب والشعر',
    labelEn: 'Bridal Glam & Hair',
    tipAr: 'احجزي بروفة الميكب وتسريحة العروس ومصفف شعر العريس',
    tipEn: 'Book bridal makeup trial, hair styling, and groom grooming',
    matchingVerticals: ['beauty', 'barber'],
  },
  {
    key: 'henna',
    emoji: '🌺',
    labelAr: 'الحنة والجرتق والدخان',
    labelEn: 'Henna, Jirtig & Dukhhan',
    tipAr: 'رتّبي جلسات الدخان ورسم الحنة وتجهيزات يوم الجرتق',
    tipEn: 'Schedule henna artist, traditional Jirtig setup & bridal prep',
    matchingVerticals: ['beauty', 'rental'],
  },
  {
    key: 'photo',
    emoji: '📸',
    labelAr: 'التصوير والفيديو',
    labelEn: 'Photo & Video',
    tipAr: 'اختار مصور الفوتوسيشن وتغطية يوم الزفاف والحنة',
    tipEn: 'Book photography & highlight film for ceremony and henna night',
    matchingVerticals: ['photo'],
  },
  {
    key: 'attire',
    emoji: '👰',
    labelAr: 'الفستان والبدلة',
    labelEn: 'Dress & Groom Suit',
    tipAr: 'اختيار وتجهيز فستان الزفاف والطرحة وبدلة العريس والبروفة',
    tipEn: 'Choose bridal gown, veil, groom suit & final alterations',
    matchingVerticals: ['rental', 'beauty'],
  },
  {
    key: 'decor',
    emoji: '💐',
    labelAr: 'الكوشة والورد والزفة',
    labelEn: 'Decor, Flowers & Zaffa',
    tipAr: 'تنسيق الكوشة، بوكيه العروس، الإضاءة، وفرقة الزفة',
    tipEn: 'Coordinate stage floral styling, bouquet, lighting & Zaffa band',
    matchingVerticals: ['decor', 'rental'],
  },
  {
    key: 'catering',
    emoji: '🎂',
    labelAr: 'الضيافة وتورتة الفرح',
    labelEn: 'Cake & Catering',
    tipAr: 'تأكيد تورتة الزفاف وبوفيه الضيافة والمشروبات',
    tipEn: 'Confirm tiered wedding cake, buffet catering & refreshments',
    matchingVerticals: ['catering'],
  },
  {
    key: 'invites',
    emoji: '💌',
    labelAr: 'الدعوة الإلكترونية',
    labelEn: 'Animated E-Invite',
    tipAr: 'صمّم دعوة زفافك المتحركة برابط خاص وشاركها مع الضيوف مع RSVP مباشر',
    tipEn: 'Customize your animated digital invite link with live guest RSVP',
    matchingVerticals: [],
  },
  {
    key: 'honeymoon',
    emoji: '✈️',
    labelAr: 'تجهيزات السفر وشهر العسل',
    labelEn: 'Honeymoon & Final Check',
    tipAr: 'ترتيب الحجوزات والشنط وتأكيد كل دفعات العربون قبل الفرح',
    tipEn: 'Confirm bookings, packing, and remaining deposit payments',
    matchingVerticals: ['clinic', 'consulting'],
  },
];

export const WEDDING_TEMPLATE_META: Record<
  WeddingInviteTemplate,
  { nameAr: string; nameEn: string; descAr: string; descEn: string; swatch: string }
> = {
  'royal-gold': {
    nameAr: 'ذهبي ملكي',
    nameEn: 'Royal Gold',
    descAr: 'خلفية كريمية مع لمسات ذهبية وظرف تفاعلي أنيق',
    descEn: 'Warm ivory & gilded gold foil with animated wax-seal envelope',
    swatch: '#b8860b',
  },
  'velvet-rose': {
    nameAr: 'وردي مخملي',
    nameEn: 'Velvet Rose',
    descAr: 'تدرجات الورد الرومانسية مع بتلات متحركة',
    descEn: 'Soft rose-blush blooms with floating petal confetti',
    swatch: '#9d4d63',
  },
  'pearl-modern': {
    nameAr: 'لؤلؤي عصري',
    nameEn: 'Modern Pearl',
    descAr: 'تصميم بسيط وهادئ بخطوط راقية واضحة',
    descEn: 'Clean editorial minimalism with smooth shimmer reveal',
    swatch: '#2c3e50',
  },
  'sudan-heritage': {
    nameAr: 'تراث الجرتق الأصيل',
    nameEn: 'Sudan Heritage',
    descAr: 'قرمزي وذهبي دافئ مستوحى من الجرتق والحرير الأحمر',
    descEn: 'Crimson & warm gold inspired by Sudanese Jirtig silk heritage',
    swatch: '#8b1e2b',
  },
};

export function isWeddingSubdomainHost(rawHost: string | null | undefined): boolean {
  if (!rawHost) return false;
  const host = rawHost.trim().toLowerCase().split(':')[0];
  return (
    host === 'wedding.zahya.tech' ||
    host === 'wedding.localhost' ||
    host.startsWith('wedding.')
  );
}

export function isProviderActiveOnWedding(
  provider: Pick<Provider, 'isActive' | 'weddingListed' | 'weddingPlanExpiresAt' | 'weddingPlanStatus'>,
  now = new Date(),
): boolean {
  if (!provider.isActive || !provider.weddingListed) return false;
  if (provider.weddingPlanStatus === 'expired') return false;
  const expiresAt = provider.weddingPlanExpiresAt?.trim();
  if (!expiresAt) return provider.weddingPlanStatus === 'active';
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) && parsed > now.getTime();
}

export function parseWeddingCategories(raw?: string): WeddingStageKey[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .map((v) => String(v).trim() as WeddingStageKey)
        .filter((v) => WEDDING_STAGES.some((stage) => stage.key === v));
    }
  } catch {
    // Fallback comma-separated parsing
  }
  return raw
    .split(',')
    .map((v) => v.trim() as WeddingStageKey)
    .filter((v) => WEDDING_STAGES.some((stage) => stage.key === v));
}

function extractBusinessTypeFromStoreConfig(raw?: string | null): string {
  if (!raw?.trim()) return 'general';
  try {
    const parsed = JSON.parse(raw) as { businessType?: unknown };
    return typeof parsed.businessType === 'string' && parsed.businessType.trim()
      ? parsed.businessType.trim()
      : 'general';
  } catch {
    return 'general';
  }
}

export function resolveProviderWeddingStages(
  provider: Pick<Provider, 'weddingCategories' | 'storeConfig'> & {
    weddingStageTags?: WeddingStageKey[];
  },
): WeddingStageKey[] {
  const explicit =
    provider.weddingStageTags && provider.weddingStageTags.length > 0
      ? provider.weddingStageTags
      : parseWeddingCategories(provider.weddingCategories);
  if (explicit.length > 0) return explicit;

  const businessType = extractBusinessTypeFromStoreConfig(provider.storeConfig);
  const matched = WEDDING_STAGES.filter((stage) =>
    stage.matchingVerticals.includes(businessType),
  ).map((stage) => stage.key);
  return matched.length > 0 ? matched : ['general'];
}

export function providerMatchesWeddingStage(
  provider: Pick<Provider, 'weddingCategories' | 'storeConfig'> & {
    weddingStageTags?: WeddingStageKey[];
  },
  stageFilter: WeddingStageKey | 'all',
): boolean {
  if (stageFilter === 'all') return true;
  return resolveProviderWeddingStages(provider).includes(stageFilter);
}

export function shiftIsoDate(baseDate: string, deltaDays: number): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(baseDate)
    ? new Date(`${baseDate}T00:00:00.000Z`)
    : new Date();
  const next = new Date(parsed.getTime() + deltaDays * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export function buildDefaultWeddingJourney(input: {
  brideName: string;
  groomName?: string;
  weddingDate?: string;
  city?: string;
  currency?: 'EGP' | 'SDG';
}): {
  weddingDate: string;
  tasks: WeddingTask[];
  events: WeddingCalendarEvent[];
  inviteConfig: WeddingInviteConfig;
  inviteExpiresAt: string;
} {
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(input.weddingDate ?? '')
    ? String(input.weddingDate)
    : shiftIsoDate(new Date().toISOString().slice(0, 10), 90);
  const bride = input.brideName.trim() || 'العروس';
  const groom = input.groomName?.trim() || 'العريس';

  const tasks: WeddingTask[] = [
    {
      id: 't_venue',
      stage: 'venue',
      titleAr: 'حجز قاعة الزفاف وموعد عقد القران',
      titleEn: 'Book wedding hall & contract date',
      dueDate: shiftIsoDate(baseDate, -75),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
    {
      id: 't_attire',
      stage: 'attire',
      titleAr: 'اختيار فستان الزفاف وبدلة العريس',
      titleEn: 'Choose bridal gown & groom suit',
      dueDate: shiftIsoDate(baseDate, -55),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
    {
      id: 't_photo',
      stage: 'photo',
      titleAr: 'حجز المصور وتغطية الفيديو',
      titleEn: 'Book wedding photographer & videographer',
      dueDate: shiftIsoDate(baseDate, -45),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
    {
      id: 't_beauty',
      stage: 'beauty',
      titleAr: 'حجز الميكب أرتيست والشعر وبروفة العروس',
      titleEn: 'Book bridal makeup artist, hair & trial',
      dueDate: shiftIsoDate(baseDate, -35),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
    {
      id: 't_invites',
      stage: 'invites',
      titleAr: 'تجهيز وإرسال رابط الدعوة الإلكترونية للضيوف',
      titleEn: 'Customize & send animated E-Wedding Invite link',
      dueDate: shiftIsoDate(baseDate, -21),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
    {
      id: 't_henna',
      stage: 'henna',
      titleAr: 'تجهيز الحنة والدخان وطقوس الجرتق',
      titleEn: 'Prepare Henna night, Dukhhan & Jirtig setup',
      dueDate: shiftIsoDate(baseDate, -7),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
    {
      id: 't_final_pay',
      stage: 'honeymoon',
      titleAr: 'مراجعة كل الدفعات وإرسال روابط العربون للعريس',
      titleEn: 'Confirm deposits & send payment links to groom',
      dueDate: shiftIsoDate(baseDate, -3),
      done: false,
      estimatedCost: 0,
      paidAmount: 0,
    },
  ];

  const events: WeddingCalendarEvent[] = [
    {
      id: 'e_nikah',
      stage: 'venue',
      titleAr: 'عقد القران',
      titleEn: 'Marriage Contract (Katb El-Kitab)',
      date: shiftIsoDate(baseDate, -2),
      time: '16:00',
      location: input.city?.trim() || '',
      completed: false,
    },
    {
      id: 'e_henna',
      stage: 'henna',
      titleAr: 'ليلة الحنة',
      titleEn: 'Henna Night Celebration',
      date: shiftIsoDate(baseDate, -1),
      time: '19:00',
      location: input.city?.trim() || '',
      completed: false,
    },
    {
      id: 'e_wedding',
      stage: 'venue',
      titleAr: `ليلة الزفاف — ${bride} & ${groom}`,
      titleEn: `Wedding Day — ${bride} & ${groom}`,
      date: baseDate,
      time: '20:00',
      location: input.city?.trim() || '',
      completed: false,
    },
  ];

  const inviteConfig: WeddingInviteConfig = {
    enabled: true,
    template: 'royal-gold',
    headlineAr: 'بارك الله لكما وبارك عليكما وجمع بينكما في خير',
    headlineEn: 'Together with our families, we invite you to celebrate our love',
    welcomeNote:
      'يسعدنا ويشرفنا حضوركم لمشاركتنا فرحة زفافنا، فحضوركم يزيد يومنا بهجة وبركة. / Your presence means the world to us on our special day.',
    ceremonyTime: '20:00',
    venueName: input.city?.trim() || 'قاعة الاحتفالات',
    venueAddress: input.city?.trim() || '',
    venueMapsUrl: '',
    dressCode: 'أنيق / Formal & Festive',
    giftNote: '',
    showCountdown: true,
    showRsvp: true,
    showMap: true,
  };

  // Invite link stays active through 30 days after weddingDate by default (no payment gate right now).
  const inviteExpiresAt = `${shiftIsoDate(baseDate, 30)}T23:59:59.000Z`;

  return {
    weddingDate: baseDate,
    tasks,
    events,
    inviteConfig,
    inviteExpiresAt,
  };
}

export function safeParseJsonArray<T>(raw: string | undefined, fallback: T[]): T[] {
  if (!raw?.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeInviteConfig(
  raw: string | undefined,
  defaults?: Partial<WeddingInviteConfig>,
): WeddingInviteConfig {
  const base: WeddingInviteConfig = {
    enabled: true,
    template: 'royal-gold',
    headlineAr: 'بارك الله لكما وبارك عليكما وجمع بينكما في خير',
    headlineEn: 'Together with our families, we invite you to celebrate our love',
    welcomeNote: 'يسعدنا حضوركم ومشاركتنا فرحتنا.',
    ceremonyTime: '20:00',
    venueName: '',
    venueAddress: '',
    venueMapsUrl: '',
    dressCode: '',
    giftNote: '',
    showCountdown: true,
    showRsvp: true,
    showMap: true,
    ...defaults,
  };
  if (!raw?.trim()) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<WeddingInviteConfig>;
    const template: WeddingInviteTemplate =
      parsed.template && parsed.template in WEDDING_TEMPLATE_META
        ? parsed.template
        : base.template;
    return {
      ...base,
      ...parsed,
      template,
      enabled: parsed.enabled !== false,
      showCountdown: parsed.showCountdown !== false,
      showRsvp: parsed.showRsvp !== false,
      showMap: parsed.showMap !== false,
    };
  } catch {
    return base;
  }
}

export function isInviteActive(
  workspace: Pick<WeddingWorkspace, 'inviteExpiresAt' | 'invitePlanStatus'>,
  now = new Date(),
): boolean {
  if (workspace.invitePlanStatus === 'expired') return false;
  if (!workspace.inviteExpiresAt?.trim()) return true;
  const parsed = Date.parse(workspace.inviteExpiresAt);
  return Number.isFinite(parsed) && parsed > now.getTime();
}

export function daysUntilDate(dateStr: string, now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const target = Date.parse(`${dateStr}T23:59:59.000Z`);
  if (!Number.isFinite(target)) return null;
  return Math.max(0, Math.ceil((target - now.getTime()) / 86_400_000));
}

export function summarizeWeddingProgress(
  tasks: WeddingTask[],
  budgetTotal: number,
  weddingDate: string,
  now = new Date(),
): {
  totalTasks: number;
  doneTasks: number;
  progressPercent: number;
  totalEstimated: number;
  totalPaid: number;
  remainingBudget: number;
  daysRemaining: number | null;
} {
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((item) => item.done).length;
  const progressPercent = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const totalEstimated = tasks.reduce((sum, item) => sum + Math.max(0, Number(item.estimatedCost) || 0), 0);
  const totalPaid = tasks.reduce((sum, item) => sum + Math.max(0, Number(item.paidAmount) || 0), 0);
  const effectiveBudget = Math.max(0, Number(budgetTotal) || 0);
  return {
    totalTasks,
    doneTasks,
    progressPercent,
    totalEstimated,
    totalPaid,
    remainingBudget: Math.max(0, effectiveBudget - totalPaid),
    daysRemaining: daysUntilDate(weddingDate, now),
  };
}

export function sanitizeWorkspaceSlug(input: string): string {
  const ascii = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return ascii || 'our-wedding';
}

export function buildPaymentSharePath(shareToken: string): string {
  return `/pay/${encodeURIComponent(shareToken)}`;
}

export function buildPaymentShareUrl(shareToken: string, origin = 'https://www.zahya.tech'): string {
  return `${origin.replace(/\/+$/, '')}${buildPaymentSharePath(shareToken)}`;
}

export function buildWeddingInviteUrl(slug: string, origin = 'https://wedding.zahya.tech'): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  if (normalizedOrigin.includes('wedding.')) {
    return `${normalizedOrigin}/i/${encodeURIComponent(slug)}`;
  }
  return `${normalizedOrigin}/wedding/i/${encodeURIComponent(slug)}`;
}
