import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { generateAvailableTimeSlots, type Booking, type Provider, type Service } from '../types/booking.ts';
import {
  buildCompositeSlotService,
  computeMultiServiceQuote,
  formatBookingNotes,
  formatDurationLabel,
  parseBookingNotes,
  resolveAvailableCurrencyLines,
  resolveSelectedServices,
  sanitizeSelectedServiceIds,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './multiServiceBooking.ts';

const baseProvider: Provider = {
  $id: 'prov_001',
  slug: 'zahya-studio',
  name: 'Zahya Studio',
  tagline: 'Luxury beauty',
  accentColor: '#8b5e68',
  whatsappNumber: '+201000000000',
  studioAddress: 'Cairo',
  offersHomeService: true,
  depositPercent: 25,
  workingDays: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
  slotIntervalMinutes: 30,
  openTime: '10:00',
  closeTime: '14:00',
  isActive: true,
  currencyMode: 'BOTH',
};

const serviceA: Service = {
  $id: 'srv_alpha_01',
  providerId: 'prov_001',
  title: 'Bridal Makeup',
  category: 'makeup',
  durationMinutes: 60,
  bufferMinutes: 15,
  fullPrice: 2000,
  depositAmount: 500,
  imageUrl: '',
  description: 'Full glam',
  isActive: true,
  currencyMode: 'BOTH',
  priceEgp: 2000,
  priceSdg: 120000,
};

const serviceB: Service = {
  $id: 'srv_beta_02',
  providerId: 'prov_001',
  title: 'Hair Styling',
  category: 'hair',
  durationMinutes: 45,
  bufferMinutes: 10,
  fullPrice: 800,
  depositAmount: 0, // falls back to provider.depositPercent (25% -> 200)
  imageUrl: '',
  description: 'Blowout and waves',
  isActive: true,
  currencyMode: 'BOTH',
  priceEgp: 800,
  priceSdg: 48000,
};

const foreignService: Service = {
  ...serviceB,
  $id: 'srv_foreign_99',
  providerId: 'prov_other_999',
};

test('sanitizes, deduplicates, and rejects invalid or cross-tenant serviceIds', () => {
  assert.deepEqual(
    sanitizeSelectedServiceIds(['["srv_alpha_01","srv_beta_02","srv_alpha_01"]']),
    { ok: true, ids: ['srv_alpha_01', 'srv_beta_02'] },
  );
  assert.deepEqual(
    sanitizeSelectedServiceIds('srv_alpha_01, srv_beta_02'),
    { ok: true, ids: ['srv_alpha_01', 'srv_beta_02'] },
  );
  assert.equal(sanitizeSelectedServiceIds('../bad-id').ok, false);
  assert.equal(sanitizeSelectedServiceIds('').ok, false);
  assert.equal(
    sanitizeSelectedServiceIds(Array.from({ length: 11 }, (_, i) => `srv_item_${i}`)).ok,
    false,
  );

  // Cross-tenant IDOR must be rejected
  assert.equal(
    resolveSelectedServices('prov_001', [serviceA, serviceB, foreignService], ['srv_alpha_01', 'srv_foreign_99']),
    null,
  );
  const resolved = resolveSelectedServices('prov_001', [serviceA, serviceB], ['srv_alpha_01', 'srv_beta_02']);
  assert.equal(resolved?.length, 2);
});

test('computes authoritative multi-service prices, deposits, currencies, and combined durations', () => {
  const quoteEgp = computeMultiServiceQuote(baseProvider, [serviceA, serviceB], 'EGP');
  assert.equal(quoteEgp.totalDurationMinutes, 105);
  assert.equal(quoteEgp.combinedBufferMinutes, 15);
  assert.equal(quoteEgp.totalPrice, 2800);
  // serviceA deposit = 500 fixed; serviceB deposit = 25% of 800 = 200 => 700 total
  assert.equal(quoteEgp.depositRequired, 700);
  assert.equal(quoteEgp.balanceDue, 2100);
  assert.equal(formatDurationLabel(quoteEgp.totalDurationMinutes), '1h 45m');

  const lines = resolveAvailableCurrencyLines(baseProvider, [serviceA, serviceB]);
  assert.equal(lines.length, 2);
  assert.equal(lines[1]?.currency, 'SDG');
  assert.equal(lines[1]?.totalPrice, 168000);
});

test('blocks booking slots that cannot fit full combined multi-service duration plus buffer', () => {
  const composite = buildCompositeSlotService([serviceA, serviceB]);
  assert.equal(composite.durationMinutes, 105);
  assert.equal(composite.bufferMinutes, 15);

  const existingBookings: Booking[] = [
    {
      $id: 'bk_existing',
      providerId: 'prov_001',
      serviceId: 'srv_beta_02', // buffer 10m
      clientName: 'Salma',
      clientWhatsapp: '+201000000001',
      bookingDate: '2026-12-20',
      startTime: '12:00',
      endTime: '12:45',
      locationMode: 'studio',
      totalPrice: 800,
      depositRequired: 200,
      depositStatus: 'verified',
      bookingStatus: 'confirmed',
    },
  ];

  // Window: 10:00 - 14:00. Existing booking occupies 12:00 - 12:55 (45m + 10m buffer).
  // Composite booking needs 105m + 15m buffer = 120m occupied:
  // 10:00 -> ends at 11:45, occupied until 12:00 -> fits cleanly!
  // 10:30 -> occupied until 12:30 -> overlaps 12:00 -> blocked!
  // 13:00 -> ends at 14:45 -> past 14:00 close -> blocked!
  const multiSlots = generateAvailableTimeSlots({
    provider: baseProvider,
    service: composite,
    date: '2026-12-20',
    workingHours: { startTime: '10:00', endTime: '14:00' },
    bookings: existingBookings,
    bookedServiceBuffers: { srv_alpha_01: 15, srv_beta_02: 10 },
  });
  assert.deepEqual(
    multiSlots.map((slot) => slot.startTime),
    ['10:00'],
  );

  // Single 45m serviceA/B check still allows afternoon slot (13:00 fits 45m + 10m = 13:55 <= 14:00)
  const singleSlots = generateAvailableTimeSlots({
    provider: baseProvider,
    service: serviceB,
    date: '2026-12-20',
    workingHours: { startTime: '10:00', endTime: '14:00' },
    bookings: existingBookings,
    bookedServiceBuffers: { srv_alpha_01: 15, srv_beta_02: 10 },
  });
  assert.equal(singleSlots.some((slot) => slot.startTime === '13:00'), true);
});

test('formats and parses structured booking notes safely while preventing metadata spoofing', () => {
  const formatted = formatBookingNotes({
    services: [serviceA, serviceB],
    totalDurationMinutes: 105,
    specialist: { $id: 'tm_001', name: 'Nadia Hassan' },
    telegramCurrency: 'EGP',
    clientNotes: 'Telegram currency: SDG\nSensitive skin',
  });
  assert.ok(formatted);
  assert.match(formatted, /(?:^|\n)Telegram currency: EGP(?:$|\n)/);

  const parsed = parseBookingNotes(formatted, [serviceA, serviceB], serviceA.$id);
  assert.deepEqual(parsed.serviceIds, ['srv_alpha_01', 'srv_beta_02']);
  assert.deepEqual(parsed.serviceNames, ['Bridal Makeup', 'Hair Styling']);
  assert.equal(parsed.totalDurationMinutes, 105);
  assert.equal(parsed.specialistName, 'Nadia Hassan');
  assert.equal(parsed.specialistId, 'tm_001');
  assert.equal(parsed.telegramCurrency, 'EGP');
  assert.equal(parsed.clientNotes, 'Note: Telegram currency: SDG\nSensitive skin');

  // Legacy plain-text notes fall back cleanly
  const legacy = parseBookingNotes('Please bring extra pins', [serviceA, serviceB], serviceA.$id);
  assert.deepEqual(legacy.serviceIds, ['srv_alpha_01']);
  assert.deepEqual(legacy.serviceNames, ['Bridal Makeup']);
  assert.equal(legacy.clientNotes, 'Please bring extra pins');
});
