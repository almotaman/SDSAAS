export type ServiceCategory = string;

export type LocationMode = 'studio' | 'home';
export type DepositStatus = 'unpaid' | 'pending_review' | 'verified';
export type BookingStatus = 'pending' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'expired';

export interface AppwriteRecord {
  $id: string;
  $createdAt?: string;
  $updatedAt?: string;
  $permissions?: string[];
}

export interface Provider extends AppwriteRecord {
  currencyMode?: 'EGP' | 'SDG' | 'BOTH';
  slug: string;
  ownerUserId?: string;
  ownerEmail?: string;
  instapayHandle?: string;
  vodafoneCashNumber?: string;
  bankakAccount?: string;
  name: string;
  tagline: string;
  logoUrl?: string;
  accentColor: string;
  whatsappNumber: string;
  instagramHandle?: string;
  studioAddress: string;
  studioMapsUrl?: string;
  studioLat?: number | null;
  studioLng?: number | null;
  offersHomeService: boolean;
  depositPercent: number;
  workingDays: string[];
  slotIntervalMinutes: number;
  openTime?: string;
  closeTime?: string;
  is24Hours?: boolean;
  serviceCategories?: string | string[];
  isActive: boolean;
  subscriptionStatus?: 'trialing' | 'active' | 'pending_renewal' | 'expired';
  trialEndsAt?: string;
  currentPeriodEnd?: string;
  renewalReceiptUrl?: string;
  renewalSubmittedAt?: string;
  renewalPlan?: string;
  telegramBotToken?: string;
  telegramBotUsername?: string;
  autoApproveDeposits?: boolean;
  opsTelegramBotToken?: string;
  opsTelegramBotUsername?: string;
  opsWebhookSecret?: string;
  opsOwnerTelegramUserId?: string;
  opsOwnerTelegramChatId?: string;
  opsOwnerLinkToken?: string;
  opsOwnerPasscodeHash?: string;
  opsOwnerUnlockedUntil?: string;
  opsOwnerLockState?: string;
  storeConfig?: string;
  instagramAccountId?: string;
  instagramUsername?: string;
  instagramAccessToken?: string;
  instagramTokenExpiresAt?: string;
  whatsappPhoneNumberId?: string;
  whatsappBusinessAccountId?: string;
  whatsappDisplayNumber?: string;
  whatsappAccessToken?: string;
  weddingListed?: boolean;
  weddingPlanExpiresAt?: string;
  weddingPlanStatus?: 'active' | 'pending_review' | 'expired' | '';
  weddingCategories?: string;
}

export interface Service extends AppwriteRecord {
  currencyMode?: 'EGP' | 'SDG' | 'BOTH';
  priceEgp?: number | string;
  priceSdg?: number | string;
  providerId: string;
  title: string;
  category: ServiceCategory;
  durationMinutes: number;
  bufferMinutes: number;
  fullPrice: number;
  depositAmount: number;
  imageUrl: string;
  description: string;
  isActive: boolean;
  serviceConfig?: string;
}

export interface PortfolioItem extends AppwriteRecord {
  providerId: string;
  serviceId?: string;
  serviceIds?: string;
  title: string;
  category: ServiceCategory;
  imageUrl: string;
  featured: boolean;
  sortOrder: number;
}

export interface Booking extends AppwriteRecord {
  qrToken?: string;
  qrStatus?: 'active' | 'used';
  qrUsedAt?: string;
  qrUsedBy?: string;
  providerId: string;
  serviceId: string;
  clientName: string;
  clientWhatsapp: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  locationMode: LocationMode;
  clientAddress?: string;
  totalPrice: number;
  depositRequired: number;
  depositReceiptUrl?: string;
  depositStatus: DepositStatus;
  bookingStatus: BookingStatus;
  notes?: string;
  telegramChatId?: string;
  telegramUserId?: string;
  depositTransactionRef?: string;
  aiVerificationNote?: string;
  clientUserId?: string;
  paymentShareToken?: string;
  weddingWorkspaceId?: string;
}

export interface WorkingHours {
  startTime: string;
  endTime: string;
}

export interface AvailableTimeSlot {
  startTime: string;
  endTime: string;
}

export interface TimeSlotOption extends AvailableTimeSlot {
  available: boolean;
}

export interface GenerateAvailableTimeSlotsOptions {
  provider: Provider;
  service: Service;
  date: string;
  workingHours: WorkingHours;
  bookings: Booking[];
  bookedServiceBuffers?: Record<string, number>;
}

const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

function assertFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite, non-negative number.`);
  }
}

function parseDate(date: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new RangeError('date must use the YYYY-MM-DD format.');
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new RangeError('date must be a valid calendar date.');
  }
  return parsed;
}

function parseTime(time: string, label: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) {
    throw new RangeError(`${label} must use the HH:mm format.`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

export function calculateDepositAmount(
  fullPrice: number,
  depositPercent: number,
): number {
  assertFiniteNonNegative(fullPrice, 'fullPrice');
  assertFiniteNonNegative(depositPercent, 'depositPercent');
  if (depositPercent > 100) {
    throw new RangeError('depositPercent cannot be greater than 100.');
  }

  return Math.round((fullPrice * (depositPercent / 100) + Number.EPSILON) * 100) / 100;
}

export function generateTimeSlotOptions({
  provider,
  service,
  date,
  workingHours,
  bookings,
  bookedServiceBuffers = {},
}: GenerateAvailableTimeSlotsOptions): TimeSlotOption[] {
  const parsedDate = parseDate(date);
  const weekday = parsedDate.getUTCDay();
  const weekdayName = WEEKDAY_NAMES[weekday];
  const weekdayShortName = weekdayName.slice(0, 3);
  const isWorkingDay = provider.workingDays.some((day) => {
    const normalizedDay = day.trim().toLowerCase();
    return (
      normalizedDay === weekdayName ||
      normalizedDay === weekdayShortName ||
      normalizedDay === String(weekday)
    );
  });

  if (!provider.isActive || !service.isActive || !isWorkingDay) {
    return [];
  }

  if (!Number.isInteger(provider.slotIntervalMinutes) || provider.slotIntervalMinutes <= 0) {
    throw new RangeError('provider.slotIntervalMinutes must be a positive integer.');
  }
  if (!Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0) {
    throw new RangeError('service.durationMinutes must be a positive integer.');
  }
  if (!Number.isInteger(service.bufferMinutes) || service.bufferMinutes < 0) {
    throw new RangeError('service.bufferMinutes must be a non-negative integer.');
  }

  const is24Hours = provider.is24Hours ?? false;
  const openingTime = is24Hours
    ? 0
    : parseTime(provider.openTime ?? workingHours.startTime ?? '09:00', 'provider.openTime');
  const closingTime = is24Hours
    ? 24 * 60
    : parseTime(provider.closeTime ?? workingHours.endTime ?? '21:00', 'provider.closeTime');
  if (closingTime <= openingTime) {
    throw new RangeError('provider.closeTime must be later than provider.openTime.');
  }

  const relevantBookings = bookings
    .filter(
      (booking) =>
        booking.providerId === provider.$id &&
        booking.bookingDate === date &&
        booking.bookingStatus !== 'cancelled' && booking.bookingStatus !== 'expired',
    )
    .map((booking) => ({
      start: parseTime(booking.startTime, `booking ${booking.$id} startTime`),
      end:
        parseTime(booking.endTime, `booking ${booking.$id} endTime`) +
        Math.max(0, bookedServiceBuffers[booking.serviceId] ?? 0),
    }));

  const slots: TimeSlotOption[] = [];
  const occupiedDuration = service.durationMinutes + service.bufferMinutes;

  for (
    let start = openingTime;
    start + occupiedDuration <= closingTime &&
    (!is24Hours || start + occupiedDuration < closingTime);
    start += provider.slotIntervalMinutes
  ) {
    const end = start + service.durationMinutes;
    const overlapsBooking = relevantBookings.some(
      (booking) => start < booking.end && start + occupiedDuration > booking.start,
    );

    slots.push({
      startTime: formatTime(start),
      endTime: formatTime(end),
      available: !overlapsBooking,
    });
  }

  return slots;
}

export function generateAvailableTimeSlots(
  options: GenerateAvailableTimeSlotsOptions,
): AvailableTimeSlot[] {
  return generateTimeSlotOptions(options)
    .filter((slot) => slot.available)
    .map(({ startTime, endTime }) => ({ startTime, endTime }));
}
