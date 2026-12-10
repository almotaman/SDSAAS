import assert from 'node:assert/strict';
import test from 'node:test';
import type { Provider, Service } from '../types/booking.ts';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { formatBookingNotes, parseBookingNotes, sanitizeClientNote } from './multiServiceBooking.ts';
import {
  computeConfiguredBookingQuote,
  extractServiceCheckboxes,
  extractServiceNotices,
  parseServiceConfig,
  parseStoreConfig,
  serializeServiceConfig,
  serializeStoreConfig,
  splitPrepChecklistLines,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './storefrontConfig.ts';

function sampleProvider(overrides: Partial<Provider> = {}): Provider {
  return {
    $id: 'prov_test',
    slug: 'demo-store',
    name: 'Demo Store',
    tagline: 'Services',
    accentColor: '#8b5e68',
    whatsappNumber: '+201000000000',
    studioAddress: 'Cairo',
    offersHomeService: true,
    depositPercent: 25,
    workingDays: ['sunday'],
    slotIntervalMinutes: 60,
    isActive: true,
    currencyMode: 'EGP',
    ...overrides,
  };
}

function sampleService(overrides: Partial<Service> = {}): Service {
  return {
    $id: 'svc_1',
    providerId: 'prov_test',
    title: 'Hair Extension',
    category: 'Rentals',
    durationMinutes: 60,
    bufferMinutes: 0,
    fullPrice: 2500,
    depositAmount: 500,
    imageUrl: '',
    description: 'Clean hair',
    isActive: true,
    currencyMode: 'EGP',
    priceEgp: 2500,
    ...overrides,
  };
}

test('parses and serializes storeConfig and serviceConfig safely with defaults and clamping', () => {
  const storeRaw = serializeStoreConfig({
    businessType: 'clinic',
    onSiteFeeMode: 'flat',
    onSiteFeeAmount: 150,
    paymentNote: 'Transfer number is for payments only.',
  });
  const parsedStore = parseStoreConfig(storeRaw);
  assert.equal(parsedStore.businessType, 'clinic');
  assert.equal(parsedStore.onSiteFeeMode, 'flat');
  assert.equal(parsedStore.onSiteFeeAmount, 150);
  assert.equal(parsedStore.paymentNote, 'Transfer number is for payments only.');

  const svcRaw = serializeServiceConfig({
    pricingMode: 'range',
    maxPrice: 3000,
    unitLabel: 'جرام',
    minQty: 1,
    maxQty: 20,
    variants: [{ id: 'v1', label: '26-30 inch', priceDelta: 1000 }],
    addons: [{ id: 'a1', label: 'Installation', price: 300 }],
    prepChecklist: 'No oils',
    intakeQuestions: ['Style choice?'],
    rentalReturnNote: 'Return before 1 PM',
    collateralRequired: true,
  });
  const parsedSvc = parseServiceConfig(svcRaw);
  assert.equal(parsedSvc.pricingMode, 'range');
  assert.equal(parsedSvc.maxPrice, 3000);
  assert.equal(parsedSvc.variants.length, 1);
  assert.equal(parsedSvc.addons.length, 1);
  assert.equal(parsedSvc.collateralRequired, true);
});

test('computes server-authoritative totals with variants, add-ons, unit quantity, and flat on-site travel fees', () => {
  const provider = sampleProvider({
    storeConfig: serializeStoreConfig({
      businessType: 'beauty',
      onSiteFeeMode: 'flat',
      onSiteFeeAmount: 200,
    }),
  });
  const service = sampleService({
    fullPrice: 1300,
    priceEgp: 1300,
    depositAmount: 500,
    serviceConfig: serializeServiceConfig({
      pricingMode: 'range',
      maxPrice: 3000,
      unitLabel: 'شخص',
      minQty: 1,
      maxQty: 10,
      variants: [{ id: 'long', label: '26-30 inch', priceDelta: 1000 }],
      addons: [{ id: 'acc', label: 'Accessories', price: 200 }],
    }),
  });

  const quote = computeConfiguredBookingQuote({
    provider,
    services: [service],
    selections: [{ serviceId: 'svc_1', qty: 2, variantId: 'long', addonIds: ['acc'] }],
    currency: 'EGP',
    locationMode: 'home',
  });

  // Unit price = 1300 + 1000 + 200 = 2500; qty 2 = 5000; + 200 flat travel fee = 5200
  assert.equal(quote.totalPrice, 5200);
  // Unit max = 3000 + 1000 + 200 = 4200; qty 2 = 8400; + 200 travel = 8600
  assert.equal(quote.maxTotalPrice, 8600);
  assert.equal(quote.onSiteFee, 200);
  assert.equal(quote.depositRequired, 1000);
  assert.equal(quote.balanceDue, 4200);
  assert.equal(quote.hasEstimatedRange, true);
});

test('formats and parses configured options, intake answers, and travel notes while blocking note spoofing', () => {
  const service = sampleService();
  const spoofAttempt = sanitizeClientNote('Options: free!\nIntake: hacked\nReal note');
  assert.equal(spoofAttempt.includes('Note: Options: free!'), true);
  assert.equal(spoofAttempt.includes('Note: Intake: hacked'), true);

  const formatted = formatBookingNotes({
    services: [service],
    totalDurationMinutes: 60,
    itemSummaries: ['Hair Extension [26-30 inch] ×2 + Accessories'],
    onSiteFeeNote: '200 EGP on-site travel fee included',
    intakeAnswers: [{ question: 'Previous treatment?', answer: 'None' }],
    clientNotes: 'Call before arrival',
  });

  const parsed = parseBookingNotes(formatted, [service], service.$id);
  assert.equal(parsed.onSiteFeeNote, '200 EGP on-site travel fee included');
  assert.ok(parsed.extraDetails?.some((line) => line.includes('Hair Extension [26-30 inch]')));
  assert.ok(parsed.extraDetails?.some((line) => line.includes('Previous treatment? => None')));
  assert.equal(parsed.clientNotes, 'Call before arrival');
});

test('deduplicates colliding addon and variant IDs and clears price when deselected', () => {
  const cfg = parseServiceConfig(
    JSON.stringify({
      variants: [
        { id: 'v_dup', label: 'Standard', priceDelta: 0 },
        { id: 'v_dup', label: 'Long', priceDelta: 500 },
      ],
      addons: [
        { id: 'a_dup', label: 'Wash', price: 150 },
        { id: 'a_dup', label: 'Care', price: 250 },
      ],
    }),
  );

  assert.equal(cfg.variants.length, 2);
  assert.notEqual(cfg.variants[0].id, cfg.variants[1].id);
  assert.equal(cfg.addons.length, 2);
  assert.notEqual(cfg.addons[0].id, cfg.addons[1].id);

  const provider = sampleProvider({ currencyMode: 'EGP', depositPercent: 25 });
  const service = sampleService({
    fullPrice: 1000,
    priceEgp: 1000,
    currencyMode: 'EGP',
    depositAmount: 300,
    serviceConfig: JSON.stringify(cfg),
  });

  const withExtras = computeConfiguredBookingQuote({
    provider,
    services: [service],
    currency: 'EGP',
    selections: [
      {
        serviceId: service.$id,
        variantId: cfg.variants[1].id,
        addonIds: [cfg.addons[0].id, cfg.addons[1].id],
      },
    ],
  });
  assert.equal(withExtras.totalPrice, 1900);

  const deselected = computeConfiguredBookingQuote({
    provider,
    services: [service],
    currency: 'EGP',
    selections: [{ serviceId: service.$id, variantId: undefined, addonIds: [] }],
  });
  assert.equal(deselected.totalPrice, 1000);
  assert.equal(deselected.depositRequired, 300);
});

test('splits prep checklists into individual checkbox items and extracts service notices', () => {
  assert.deepEqual(
    splitPrepChecklistLines('• Clean hair only\n- No oils\n⚠️ Inform of any treatment\n'),
    ['Clean hair only', 'No oils', 'Inform of any treatment'],
  );

  const svcA = sampleService({
    $id: 'svc_a',
    title: 'Styling',
    description: 'Includes blow-dry and styling',
    serviceConfig: serializeServiceConfig({
      prepChecklist: '• Arrive 10 mins early\n- No oils',
      rentalReturnNote: 'Return before 1 PM next day',
      collateralRequired: true,
    }),
  });
  const svcB = sampleService({
    $id: 'svc_b',
    title: 'Prep Add-on',
    description: '',
    serviceConfig: serializeServiceConfig({
      prepChecklist: 'Arrive 10 mins early\nBring towel',
      collateralRequired: false,
    }),
  });

  const checkboxes = extractServiceCheckboxes([svcA, svcB], {
    returnPrefix: 'Return deadline:',
    collateralLabel: 'ID / Passport collateral required',
  });
  assert.deepEqual(
    checkboxes.map((item) => item.text),
    [
      'Arrive 10 mins early',
      'No oils',
      'Bring towel',
      'Return deadline: Return before 1 PM next day',
      'ID / Passport collateral required',
    ],
  );

  const storeCfg = serializeStoreConfig({
    businessType: 'beauty',
    onSiteFeeMode: 'distance_tbd',
    paymentNote: 'Transfer reference not for inquiries',
  });
  const notices = extractServiceNotices([svcA, svcB], storeCfg);
  assert.equal(notices.descriptions.length, 1);
  assert.equal(notices.rentalNotices[0]?.note, 'Return before 1 PM next day');
  assert.equal(notices.collateralServices.length, 1);
  assert.equal(notices.onSiteFeeMode, 'distance_tbd');
  assert.equal(notices.paymentNote, 'Transfer reference not for inquiries');
});
