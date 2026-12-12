import type { Provider, Service } from '@/types/booking';

export type BusinessVertical =
  | 'general'
  | 'clinic'
  | 'barber'
  | 'beauty'
  | 'photo'
  | 'consulting'
  | 'rental'
  | 'repair'
  | 'venue'
  | 'decor'
  | 'catering';

export type OnSiteFeeMode = 'none' | 'flat' | 'distance_tbd';
export type ServicePricingMode = 'fixed' | 'starting_from' | 'range';

export interface StoreConfig {
  businessType: BusinessVertical;
  customCategory?: string;
  onSiteFeeMode: OnSiteFeeMode;
  onSiteFeeAmount: number;
  paymentNote: string;
}

export interface ServiceVariantOption {
  id: string;
  label: string;
  priceDelta: number;
}

export interface ServiceAddonOption {
  id: string;
  label: string;
  price: number;
}

export interface ServiceConfig {
  pricingMode: ServicePricingMode;
  maxPrice: number;
  unitLabel: string;
  minQty: number;
  maxQty: number;
  variants: ServiceVariantOption[];
  addons: ServiceAddonOption[];
  prepChecklist: string;
  intakeQuestions: string[];
  rentalReturnNote: string;
  collateralRequired: boolean;
}

export interface VerticalPreset {
  id: BusinessVertical;
  emoji: string;
  labelAr: string;
  labelEn: string;
  verifiedBadgeAr: string;
  verifiedBadgeEn: string;
  placeAtAr: string;
  placeAtEn: string;
  specialistAr: string;
  specialistEn: string;
  categories: string[];
  starterServiceTitle: string;
  starterServiceDesc: string;
}

export const BUSINESS_VERTICALS: Record<BusinessVertical, VerticalPreset> = {
  general: {
    id: 'general',
    emoji: '📅',
    labelAr: 'متجر / خدمات عامة',
    labelEn: 'General Services & Store',
    verifiedBadgeAr: 'نشاط موثّق',
    verifiedBadgeEn: 'Verified Business',
    placeAtAr: 'في الفرع',
    placeAtEn: 'At Location',
    specialistAr: 'المختص',
    specialistEn: 'Specialist',
    categories: ['Appointments', 'Packages', 'Rentals'],
    starterServiceTitle: 'Standard Appointment',
    starterServiceDesc: 'Customize this service with your price, duration, and instructions.',
  },
  clinic: {
    id: 'clinic',
    emoji: '🩺',
    labelAr: 'عيادة / مركز طبي',
    labelEn: 'Clinic & Healthcare',
    verifiedBadgeAr: 'عيادة موثّقة',
    verifiedBadgeEn: 'Verified Clinic',
    placeAtAr: 'في العيادة',
    placeAtEn: 'At Clinic',
    specialistAr: 'الطبيب / المختص',
    specialistEn: 'Doctor / Specialist',
    categories: ['Consultation', 'Follow-up', 'Procedures'],
    starterServiceTitle: 'Initial Consultation',
    starterServiceDesc: 'Add your consultation duration, fee, and any medical prep notes.',
  },
  barber: {
    id: 'barber',
    emoji: '💈',
    labelAr: 'حلاقة وعناية رجالية',
    labelEn: 'Barbershop & Grooming',
    verifiedBadgeAr: 'صالون حلاقة موثّق',
    verifiedBadgeEn: 'Verified Barbershop',
    placeAtAr: 'في المحل',
    placeAtEn: 'At Shop',
    specialistAr: 'الحلاق',
    specialistEn: 'Barber',
    categories: ['Haircut', 'Beard & Shave', 'Packages'],
    starterServiceTitle: 'Haircut & Styling',
    starterServiceDesc: 'Add haircut duration, pricing, and barber options.',
  },
  beauty: {
    id: 'beauty',
    emoji: '✨',
    labelAr: 'تجميل وعناية وشعر',
    labelEn: 'Beauty, Hair & Bridal',
    verifiedBadgeAr: 'استوديو موثّق',
    verifiedBadgeEn: 'Verified Studio',
    placeAtAr: 'في الصالون',
    placeAtEn: 'At Studio',
    specialistAr: 'الأخصائية',
    specialistEn: 'Stylist',
    categories: ['Hair', 'Makeup', 'Bridal', 'Rentals'],
    starterServiceTitle: 'Styling Session',
    starterServiceDesc: 'Customize hair/makeup options, prep rules, and deposit.',
  },
  photo: {
    id: 'photo',
    emoji: '📸',
    labelAr: 'تصوير واستوديو',
    labelEn: 'Photography & Studio',
    verifiedBadgeAr: 'استوديو تصوير موثّق',
    verifiedBadgeEn: 'Verified Studio',
    placeAtAr: 'في الاستوديو',
    placeAtEn: 'At Studio',
    specialistAr: 'المصور',
    specialistEn: 'Photographer',
    categories: ['Sessions', 'Events', 'Studio Rental'],
    starterServiceTitle: 'Portrait Session',
    starterServiceDesc: 'Set session duration, included looks/edits, and deposit.',
  },
  consulting: {
    id: 'consulting',
    emoji: '💼',
    labelAr: 'استشارات وتدريب',
    labelEn: 'Consulting & Tutoring',
    verifiedBadgeAr: 'مستشار موثّق',
    verifiedBadgeEn: 'Verified Advisor',
    placeAtAr: 'في المكتب',
    placeAtEn: 'At Office',
    specialistAr: 'المستشار / المدرب',
    specialistEn: 'Advisor',
    categories: ['1-on-1 Session', 'Coaching', 'Workshops'],
    starterServiceTitle: '1-on-1 Consultation',
    starterServiceDesc: 'Define session focus, duration, and pre-session questions.',
  },
  rental: {
    id: 'rental',
    emoji: '🏷️',
    labelAr: 'تأجير معدات أو ملابس',
    labelEn: 'Rentals & Equipment',
    verifiedBadgeAr: 'متجر تأجير موثّق',
    verifiedBadgeEn: 'Verified Rental Store',
    placeAtAr: 'استلام من الفرع',
    placeAtEn: 'Store Pickup',
    specialistAr: 'المسؤول',
    specialistEn: 'Coordinator',
    categories: ['Standard Rental', 'Premium', 'Accessories'],
    starterServiceTitle: 'Daily Rental Item',
    starterServiceDesc: 'Set rental price, return deadline, and ID/collateral terms.',
  },
  repair: {
    id: 'repair',
    emoji: '🔧',
    labelAr: 'صيانة وتجهيز سيارات / أجهزة',
    labelEn: 'Detailing, Repair & Auto',
    verifiedBadgeAr: 'مركز خدمة موثّق',
    verifiedBadgeEn: 'Verified Service Center',
    placeAtAr: 'في المركز',
    placeAtEn: 'At Workshop',
    specialistAr: 'الفني',
    specialistEn: 'Technician',
    categories: ['Inspection', 'Full Service', 'Add-ons'],
    starterServiceTitle: 'Standard Service Slot',
    starterServiceDesc: 'Add duration, starting price or range, and vehicle/item questions.',
  },
  venue: {
    id: 'venue',
    emoji: '🏛️',
    labelAr: 'قاعات ومناسبات',
    labelEn: 'Venues & Event Spaces',
    verifiedBadgeAr: 'قاعة موثّقة',
    verifiedBadgeEn: 'Verified Venue',
    placeAtAr: 'في القاعة',
    placeAtEn: 'At Venue',
    specialistAr: 'منسق القاعة',
    specialistEn: 'Event Coordinator',
    categories: ['Full Hall Booking', 'Katb El-Kitab', 'Packages'],
    starterServiceTitle: 'Full Event Hall Booking',
    starterServiceDesc: 'Add hall capacity, included tables/lighting, and deposit details.',
  },
  decor: {
    id: 'decor',
    emoji: '💐',
    labelAr: 'كوشة وديكور وورد',
    labelEn: 'Decor, Flowers & Events',
    verifiedBadgeAr: 'استوديو ديكور موثّق',
    verifiedBadgeEn: 'Verified Decor Studio',
    placeAtAr: 'في المعرض',
    placeAtEn: 'At Showroom',
    specialistAr: 'مصمم الديكور',
    specialistEn: 'Event Designer',
    categories: ['Stage & Kosha', 'Bouquets & Floral', 'Zaffa & Lighting'],
    starterServiceTitle: 'Bridal Stage & Floral Package',
    starterServiceDesc: 'Set stage/flower package options, setup hours, and deposit.',
  },
  catering: {
    id: 'catering',
    emoji: '🎂',
    labelAr: 'ضيافة وحلويات وتورتة',
    labelEn: 'Catering & Wedding Cakes',
    verifiedBadgeAr: 'ضيافة موثّقة',
    verifiedBadgeEn: 'Verified Caterer',
    placeAtAr: 'في الفرع',
    placeAtEn: 'At Location',
    specialistAr: 'منسق الضيافة',
    specialistEn: 'Catering Lead',
    categories: ['Wedding Cakes', 'Buffet Packages', 'Hospitality'],
    starterServiceTitle: 'Custom Wedding Cake / Buffet',
    starterServiceDesc: 'Set per-guest or per-tier options, flavors, and delivery note.',
  },
};

const DEFAULT_STORE_CONFIG: StoreConfig = {
  businessType: 'general',
  customCategory: '',
  onSiteFeeMode: 'none',
  onSiteFeeAmount: 0,
  paymentNote: '',
};

const DEFAULT_SERVICE_CONFIG: ServiceConfig = {
  pricingMode: 'fixed',
  maxPrice: 0,
  unitLabel: '',
  minQty: 1,
  maxQty: 1,
  variants: [],
  addons: [],
  prepChecklist: '',
  intakeQuestions: [],
  rentalReturnNote: '',
  collateralRequired: false,
};

function sanitizeShortText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function sanitizeMultilineText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
}

function safeNonNegNumber(value: unknown, max = 100_000_000): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round((Math.min(num, max) + Number.EPSILON) * 100) / 100;
}

export function isBusinessVertical(value: unknown): value is BusinessVertical {
  return typeof value === 'string' && value in BUSINESS_VERTICALS;
}

export function parseStoreConfig(raw: string | undefined | null): StoreConfig {
  if (!raw || typeof raw !== 'string') return { ...DEFAULT_STORE_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<StoreConfig>;
    const businessType: BusinessVertical = isBusinessVertical(parsed.businessType)
      ? parsed.businessType
      : 'general';
    const onSiteFeeMode: OnSiteFeeMode =
      parsed.onSiteFeeMode === 'flat' || parsed.onSiteFeeMode === 'distance_tbd'
        ? parsed.onSiteFeeMode
        : 'none';
    const onSiteFeeAmount =
      onSiteFeeMode === 'flat' ? safeNonNegNumber(parsed.onSiteFeeAmount) : 0;
    const paymentNote = sanitizeMultilineText(parsed.paymentNote, 400);
    const customCategory = sanitizeShortText(parsed.customCategory, 48);
    return {
      businessType,
      customCategory,
      onSiteFeeMode,
      onSiteFeeAmount,
      paymentNote,
    };
  } catch {
    return { ...DEFAULT_STORE_CONFIG };
  }
}

export function serializeStoreConfig(input: Partial<StoreConfig>): string {
  const businessType: BusinessVertical = isBusinessVertical(input.businessType)
    ? input.businessType
    : 'general';
  const onSiteFeeMode: OnSiteFeeMode =
    input.onSiteFeeMode === 'flat' || input.onSiteFeeMode === 'distance_tbd'
      ? input.onSiteFeeMode
      : 'none';
  const customCategory = sanitizeShortText(input.customCategory, 48);
  const normalized: StoreConfig = {
    businessType,
    ...(customCategory ? { customCategory } : {}),
    onSiteFeeMode,
    onSiteFeeAmount: onSiteFeeMode === 'flat' ? safeNonNegNumber(input.onSiteFeeAmount) : 0,
    paymentNote: sanitizeMultilineText(input.paymentNote, 400),
  };
  return JSON.stringify(normalized);
}

export function collectProviderSearchCategories(provider: {
  storeConfig?: string;
  serviceCategories?: string | string[];
}): {
  vertical: VerticalPreset;
  customCategory: string;
  serviceCategoryTags: string[];
  allCategoryLabels: string[];
} {
  const cfg = parseStoreConfig(provider.storeConfig);
  const vertical = BUSINESS_VERTICALS[cfg.businessType];
  const customCategory = sanitizeShortText(cfg.customCategory, 48);

  let rawSvcCats: unknown = provider.serviceCategories;
  if (typeof rawSvcCats === 'string') {
    try {
      rawSvcCats = JSON.parse(rawSvcCats);
    } catch {
      rawSvcCats = [];
    }
  }
  const serviceCategoryTags = Array.isArray(rawSvcCats)
    ? rawSvcCats
        .map((c) => sanitizeShortText(c, 48))
        .filter(Boolean)
    : [];

  const allCategoryLabels = Array.from(
    new Set([
      ...(customCategory ? [customCategory] : []),
      ...serviceCategoryTags,
    ]),
  );

  return { vertical, customCategory, serviceCategoryTags, allCategoryLabels };
}

export function matchesDirectoryQuery(
  provider: Pick<
    Provider,
    'name' | 'tagline' | 'studioAddress' | 'storeConfig' | 'serviceCategories' | 'weddingCategories'
  >,
  options: {
    verticalFilter?: BusinessVertical | 'all';
    customCategoryFilter?: string;
    query?: string;
  },
): boolean {
  const { vertical, customCategory, allCategoryLabels } = collectProviderSearchCategories(provider);

  if (options.verticalFilter && options.verticalFilter !== 'all') {
    if (vertical.id !== options.verticalFilter) return false;
  }

  if (options.customCategoryFilter && options.customCategoryFilter !== 'all') {
    const target = options.customCategoryFilter.trim().toLowerCase();
    const matchesTag =
      customCategory.toLowerCase() === target ||
      allCategoryLabels.some((tag) => tag.toLowerCase() === target);
    if (!matchesTag) return false;
  }

  const q = (options.query ?? '').trim().toLowerCase();
  if (!q) return true;

  const haystack = [
    provider.name,
    provider.tagline,
    provider.studioAddress,
    vertical.labelEn,
    vertical.labelAr,
    customCategory,
    ...allCategoryLabels,
    provider.weddingCategories ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return haystack.includes(q);
}

export function parseServiceConfig(raw: string | undefined | null): ServiceConfig {
  if (!raw || typeof raw !== 'string') return { ...DEFAULT_SERVICE_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceConfig>;
    const pricingMode: ServicePricingMode =
      parsed.pricingMode === 'starting_from' || parsed.pricingMode === 'range'
        ? parsed.pricingMode
        : 'fixed';
    const maxPrice = pricingMode === 'range' ? safeNonNegNumber(parsed.maxPrice) : 0;
    const unitLabel = sanitizeShortText(parsed.unitLabel, 24);
    const minQtyRaw = Math.floor(safeNonNegNumber(parsed.minQty, 50));
    const minQty = Math.max(1, minQtyRaw || 1);
    const maxQtyRaw = Math.floor(safeNonNegNumber(parsed.maxQty, 100));
    const maxQty = Math.max(minQty, Math.min(100, maxQtyRaw || minQty));

    const usedVariantIds = new Set<string>();
    const variants: ServiceVariantOption[] = Array.isArray(parsed.variants)
      ? parsed.variants
          .slice(0, 12)
          .map((item, idx) => {
            const label = sanitizeShortText(item?.label, 64);
            if (!label) return null;
            const rawId = sanitizeShortText(item?.id, 32) || `v_${idx + 1}`;
            let uniqueId = rawId;
            let suffix = 2;
            while (usedVariantIds.has(uniqueId)) {
              uniqueId = `${rawId.slice(0, 26)}_${suffix++}`;
            }
            usedVariantIds.add(uniqueId);
            return {
              id: uniqueId,
              label,
              priceDelta: safeNonNegNumber(item?.priceDelta),
            };
          })
          .filter((item): item is ServiceVariantOption => item !== null)
      : [];

    const usedAddonIds = new Set<string>();
    const addons: ServiceAddonOption[] = Array.isArray(parsed.addons)
      ? parsed.addons
          .slice(0, 12)
          .map((item, idx) => {
            const label = sanitizeShortText(item?.label, 64);
            if (!label) return null;
            const rawId = sanitizeShortText(item?.id, 32) || `a_${idx + 1}`;
            let uniqueId = rawId;
            let suffix = 2;
            while (usedAddonIds.has(uniqueId)) {
              uniqueId = `${rawId.slice(0, 26)}_${suffix++}`;
            }
            usedAddonIds.add(uniqueId);
            return {
              id: uniqueId,
              label,
              price: safeNonNegNumber(item?.price),
            };
          })
          .filter((item): item is ServiceAddonOption => item !== null)
      : [];

    const intakeQuestions: string[] = Array.isArray(parsed.intakeQuestions)
      ? parsed.intakeQuestions
          .slice(0, 5)
          .map((q) => sanitizeShortText(q, 120))
          .filter(Boolean)
      : [];

    return {
      pricingMode,
      maxPrice,
      unitLabel,
      minQty,
      maxQty,
      variants,
      addons,
      prepChecklist: sanitizeMultilineText(parsed.prepChecklist, 500),
      intakeQuestions,
      rentalReturnNote: sanitizeShortText(parsed.rentalReturnNote, 180),
      collateralRequired: parsed.collateralRequired === true,
    };
  } catch {
    return { ...DEFAULT_SERVICE_CONFIG };
  }
}

export function serializeServiceConfig(input: Partial<ServiceConfig>): string {
  const normalized = parseServiceConfig(JSON.stringify(input));
  const json = JSON.stringify(normalized);
  if (json.length > 2000) {
    throw new Error('Service configuration exceeds size limit. Shorten options or notes.');
  }
  return json;
}

export interface ServiceItemSelectionInput {
  serviceId: string;
  qty?: number;
  variantId?: string;
  addonIds?: string[];
}

export interface ConfiguredBookingItemLine {
  serviceId: string;
  title: string;
  qty: number;
  unitLabel: string;
  variantLabel?: string;
  addonLabels: string[];
  unitPrice: number;
  lineTotal: number;
  lineMaxTotal: number;
  lineDeposit: number;
  summaryText: string;
}

export interface ConfiguredBookingQuote {
  lines: ConfiguredBookingItemLine[];
  totalPrice: number;
  maxTotalPrice: number;
  depositRequired: number;
  balanceDue: number;
  onSiteFee: number;
  distanceFeeTbd: boolean;
  hasEstimatedRange: boolean;
  totalDurationMinutes: number;
  combinedBufferMinutes: number;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function resolveServiceBaseCurrencyPrice(
  provider: Provider,
  service: Service,
  currency?: 'EGP' | 'SDG',
): number {
  const mode = service.currencyMode || provider.currencyMode || 'SDG';
  const legacy = Number(service.fullPrice) || 0;
  if (currency === 'EGP') {
    return Number(service.priceEgp) || (mode === 'EGP' || mode === 'BOTH' ? legacy : legacy);
  }
  if (currency === 'SDG') {
    return Number(service.priceSdg) || (mode === 'SDG' || mode === 'BOTH' ? legacy : legacy);
  }
  return legacy;
}

export function computeConfiguredBookingQuote(input: {
  provider: Provider;
  services: Service[];
  selections?: ServiceItemSelectionInput[];
  currency?: 'EGP' | 'SDG';
  locationMode?: 'studio' | 'home';
}): ConfiguredBookingQuote {
  const { provider, services, selections = [], currency, locationMode = 'studio' } = input;
  const storeCfg = parseStoreConfig(provider.storeConfig);
  const byId = new Map(selections.map((entry) => [entry.serviceId, entry]));

  let totalPrice = 0;
  let maxTotalPrice = 0;
  let depositRequired = 0;
  let totalDurationMinutes = 0;
  let combinedBufferMinutes = 0;
  let hasEstimatedRange = false;

  const lines: ConfiguredBookingItemLine[] = [];

  for (const service of services) {
    const cfg = parseServiceConfig(service.serviceConfig);
    const chosen = byId.get(service.$id);

    const rawQty = typeof chosen?.qty === 'number' && Number.isFinite(chosen.qty)
      ? Math.floor(chosen.qty)
      : cfg.minQty;
    const qty = Math.min(cfg.maxQty, Math.max(cfg.minQty, rawQty));

    const chosenVariant =
      chosen?.variantId && cfg.variants.length > 0
        ? cfg.variants.find((v) => v.id === chosen.variantId)
        : undefined;
    const addonSet = new Set(Array.isArray(chosen?.addonIds) ? chosen.addonIds : []);
    const chosenAddons = cfg.addons.filter((a) => addonSet.has(a.id));

    const basePrice = Math.max(0, resolveServiceBaseCurrencyPrice(provider, service, currency));
    const extrasPerUnit =
      (chosenVariant?.priceDelta ?? 0) +
      chosenAddons.reduce((sum, addon) => sum + addon.price, 0);

    const unitPrice = roundMoney(basePrice + extrasPerUnit);
    const rawUnitMax =
      cfg.pricingMode === 'range' && cfg.maxPrice > basePrice ? cfg.maxPrice : basePrice;
    const unitMax = roundMoney(rawUnitMax + extrasPerUnit);

    if (cfg.pricingMode === 'starting_from' || cfg.pricingMode === 'range') {
      hasEstimatedRange = true;
    }

    const lineTotal = roundMoney(unitPrice * qty);
    const lineMaxTotal = roundMoney(unitMax * qty);

    const legacyBase = Math.max(0, Number(service.fullPrice) || 0);
    const perUnitBaseDeposit =
      service.depositAmount > 0
        ? legacyBase > 0
          ? roundMoney(Math.min(basePrice, (service.depositAmount / legacyBase) * basePrice))
          : roundMoney(Math.min(basePrice, service.depositAmount))
        : roundMoney((basePrice * Math.min(100, Math.max(0, provider.depositPercent || 0))) / 100);

    // For variants/addons, scale proportional deposit if percentage-based; otherwise keep flat fixed deposit per qty.
    const perUnitDeposit =
      service.depositAmount > 0
        ? roundMoney(Math.min(unitPrice, perUnitBaseDeposit))
        : roundMoney(
            Math.min(
              unitPrice,
              (unitPrice * Math.min(100, Math.max(0, provider.depositPercent || 0))) / 100,
            ),
          );
    const lineDeposit = roundMoney(Math.min(lineTotal, perUnitDeposit * qty));

    totalPrice = roundMoney(totalPrice + lineTotal);
    maxTotalPrice = roundMoney(maxTotalPrice + lineMaxTotal);
    depositRequired = roundMoney(depositRequired + lineDeposit);
    totalDurationMinutes += service.durationMinutes;
    combinedBufferMinutes = Math.max(combinedBufferMinutes, service.bufferMinutes || 0);

    const parts: string[] = [service.title];
    if (chosenVariant) parts.push(`[${chosenVariant.label}]`);
    if (qty > 1 || cfg.unitLabel) parts.push(`×${qty}${cfg.unitLabel ? ` ${cfg.unitLabel}` : ''}`);
    if (chosenAddons.length > 0) parts.push(`+ ${chosenAddons.map((a) => a.label).join(', ')}`);

    lines.push({
      serviceId: service.$id,
      title: service.title,
      qty,
      unitLabel: cfg.unitLabel,
      ...(chosenVariant ? { variantLabel: chosenVariant.label } : {}),
      addonLabels: chosenAddons.map((a) => a.label),
      unitPrice,
      lineTotal,
      lineMaxTotal,
      lineDeposit,
      summaryText: parts.join(' '),
    });
  }

  const onSiteFee =
    locationMode === 'home' && storeCfg.onSiteFeeMode === 'flat'
      ? roundMoney(storeCfg.onSiteFeeAmount)
      : 0;
  const distanceFeeTbd = locationMode === 'home' && storeCfg.onSiteFeeMode === 'distance_tbd';

  if (onSiteFee > 0) {
    totalPrice = roundMoney(totalPrice + onSiteFee);
    maxTotalPrice = roundMoney(maxTotalPrice + onSiteFee);
  }

  const balanceDue = roundMoney(Math.max(0, totalPrice - depositRequired));

  return {
    lines,
    totalPrice,
    maxTotalPrice,
    depositRequired,
    balanceDue,
    onSiteFee,
    distanceFeeTbd,
    hasEstimatedRange,
    totalDurationMinutes,
    combinedBufferMinutes,
  };
}

export interface ServiceCheckboxItem {
  id: string;
  serviceId: string;
  serviceTitle: string;
  text: string;
  kind: 'prep' | 'rental_return' | 'collateral';
}

export function splitPrepChecklistLines(raw: string | undefined | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*✓✔⚠️▪︎●]+/, '').trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function extractServiceCheckboxes(
  services: Service[],
  options?: { returnPrefix?: string; collateralLabel?: string },
): ServiceCheckboxItem[] {
  const items: ServiceCheckboxItem[] = [];
  const seenPrep = new Set<string>();
  let hasReturn = false;
  let hasCollateral = false;
  const returnNotes: string[] = [];
  const rentalTitles: string[] = [];

  for (const service of services) {
    const cfg = parseServiceConfig(service.serviceConfig);
    const prepLines = splitPrepChecklistLines(cfg.prepChecklist);
    prepLines.forEach((line, idx) => {
      const key = line.toLowerCase();
      if (seenPrep.has(key)) return;
      seenPrep.add(key);
      items.push({
        id: `prep:${service.$id}:${idx}`,
        serviceId: service.$id,
        serviceTitle: service.title,
        text: line,
        kind: 'prep',
      });
    });

    if (cfg.rentalReturnNote) {
      hasReturn = true;
      if (!returnNotes.includes(cfg.rentalReturnNote)) {
        returnNotes.push(cfg.rentalReturnNote);
      }
      rentalTitles.push(service.title);
    }
    if (cfg.collateralRequired) {
      hasCollateral = true;
    }
  }

  if (hasReturn && returnNotes.length > 0) {
    items.push({
      id: 'rental_return_confirm',
      serviceId: services[0]?.$id ?? 'rental',
      serviceTitle: rentalTitles.join(', '),
      text: `${options?.returnPrefix ? `${options.returnPrefix} ` : ''}${returnNotes.join(' · ')}`,
      kind: 'rental_return',
    });
  }

  if (hasCollateral) {
    items.push({
      id: 'rental_collateral_confirm',
      serviceId: services[0]?.$id ?? 'collateral',
      serviceTitle: '',
      text: options?.collateralLabel || 'ID / Passport collateral required on pickup',
      kind: 'collateral',
    });
  }

  return items;
}

export interface ExtractedServiceNotices {
  descriptions: Array<{ serviceId: string; serviceTitle: string; description: string }>;
  rentalNotices: Array<{ serviceId: string; serviceTitle: string; note: string }>;
  collateralServices: Array<{ serviceId: string; serviceTitle: string }>;
  paymentNote: string;
  onSiteFeeMode: OnSiteFeeMode;
  onSiteFeeAmount: number;
}

export function extractServiceNotices(
  services: Service[],
  storeConfigRaw?: string | null,
): ExtractedServiceNotices {
  const storeCfg = parseStoreConfig(storeConfigRaw);
  const descriptions: ExtractedServiceNotices['descriptions'] = [];
  const rentalNotices: ExtractedServiceNotices['rentalNotices'] = [];
  const collateralServices: ExtractedServiceNotices['collateralServices'] = [];

  for (const service of services) {
    const cleanDesc = (service.description ?? '').trim();
    if (cleanDesc) {
      descriptions.push({ serviceId: service.$id, serviceTitle: service.title, description: cleanDesc });
    }
    const cfg = parseServiceConfig(service.serviceConfig);
    if (cfg.rentalReturnNote) {
      rentalNotices.push({ serviceId: service.$id, serviceTitle: service.title, note: cfg.rentalReturnNote });
    }
    if (cfg.collateralRequired) {
      collateralServices.push({ serviceId: service.$id, serviceTitle: service.title });
    }
  }

  return {
    descriptions,
    rentalNotices,
    collateralServices,
    paymentNote: storeCfg.paymentNote,
    onSiteFeeMode: storeCfg.onSiteFeeMode,
    onSiteFeeAmount: storeCfg.onSiteFeeAmount,
  };
}
