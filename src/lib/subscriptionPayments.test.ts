import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { buildProviderPlanUpdate, canOverrideSubscriptionPayment, countPendingRenewalApprovals, extendSubscriptionPeriod, getSubscriptionPlanPrice, isSubscriptionPaymentReviewable, subscriptionPaymentStatusFor } from './subscriptionPayments.ts';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { buildSubscriptionWhatsAppMessage, subscriptionWhatsAppUrl } from './subscriptionWhatsapp.ts';

const now = new Date('2026-12-09T12:00:00.000Z');

test('reads the selected plan amount and currency from platform settings', () => {
  const settings = {
    monthlyPriceAmount: '450',
    annualPriceAmount: '4500',
    monthlyPriceText: '450 EGP per month',
    annualPriceText: '4,500 EGP per year',
  };

  assert.deepEqual(getSubscriptionPlanPrice(settings, 'monthly'), { amount: 450, currency: 'EGP' });
  assert.deepEqual(getSubscriptionPlanPrice(settings, 'yearly'), { amount: 4500, currency: 'EGP' });
  assert.equal(getSubscriptionPlanPrice({ ...settings, annualPriceText: '4,500' }, 'yearly'), null);
});

test('auto-approval requires a verified, non-duplicate receipt', () => {
  assert.equal(subscriptionPaymentStatusFor({ decision: 'verified', duplicateReference: false }, true), 'approved');
  assert.equal(subscriptionPaymentStatusFor({ decision: 'verified', duplicateReference: true }, true), 'pending_review');
  assert.equal(subscriptionPaymentStatusFor({ decision: 'manual_review', duplicateReference: false }, true), 'pending_review');
  assert.equal(subscriptionPaymentStatusFor({ decision: 'unverified', duplicateReference: false }, true), 'pending_review');
  assert.equal(subscriptionPaymentStatusFor({ decision: 'rejected', duplicateReference: false }, true), 'rejected');
});

test('extends from the later of now or the existing paid period end', () => {
  assert.equal(
    extendSubscriptionPeriod('2026-12-20T12:00:00.000Z', 'monthly', now),
    '2027-01-19T12:00:00.000Z',
  );
  assert.equal(
    extendSubscriptionPeriod('2026-12-01T12:00:00.000Z', 'yearly', now),
    '2027-12-09T12:00:00.000Z',
  );
  assert.equal(
    extendSubscriptionPeriod(undefined, 'monthly', now, '2026-12-20T12:00:00.000Z'),
    '2027-01-19T12:00:00.000Z',
  );
});

test('pending and AI-rejected payments can be reviewed, but approved payments cannot be activated twice', () => {
  assert.equal(isSubscriptionPaymentReviewable('pending_review'), true);
  assert.equal(isSubscriptionPaymentReviewable('rejected'), true);
  assert.equal(isSubscriptionPaymentReviewable('rejected', '2026-12-09T12:00:00.000Z'), false);
  assert.equal(isSubscriptionPaymentReviewable('approved'), false);
});

test('counts pending approvals from reviewable payment rows rather than provider status', () => {
  assert.equal(countPendingRenewalApprovals([
    { status: 'pending_review' },
    { status: 'rejected', reviewedAt: '' },
    { status: 'rejected', reviewedAt: '2026-12-09T12:00:00.000Z' },
    { status: 'approved' },
    { status: 'processing' },
  ]), 2);
});

test('allows reasoned overrides of rejected payments but keeps duplicates and processed approvals blocked', () => {
  assert.equal(canOverrideSubscriptionPayment('pending_review', '', false), true);
  assert.equal(canOverrideSubscriptionPayment('pending_review', '', true), false);
  assert.equal(canOverrideSubscriptionPayment('rejected', '', false), true);
  assert.equal(canOverrideSubscriptionPayment('rejected', '2026-12-09T12:00:00.000Z', false), true);
  assert.equal(canOverrideSubscriptionPayment('rejected', '', true), false);
  assert.equal(canOverrideSubscriptionPayment('processing', '', false), false);
  assert.equal(canOverrideSubscriptionPayment('approved', '', false), false);
});

test('builds ready-to-send subscription WhatsApp templates with encoded links', () => {
  assert.match(buildSubscriptionWhatsAppMessage('approved', {
    businessName: 'Luna Studio',
    plan: 'yearly',
    periodEnd: '2027-12-09T12:00:00.000Z',
  }), /Luna Studio.*yearly.*approved.*2027/);
  assert.match(buildSubscriptionWhatsAppMessage('rejected', {
    businessName: 'Luna Studio',
    plan: 'monthly',
    rejectionReason: 'Recipient did not match',
  }), /Luna Studio.*monthly.*Recipient did not match.*re-upload/);
  assert.match(buildSubscriptionWhatsAppMessage('reminder', {
    businessName: 'Luna Studio',
    plan: 'monthly',
  }), /Luna Studio.*monthly.*renewal is due/);
  assert.match(subscriptionWhatsAppUrl('+249 123-456-789', 'Plan approved'), /^https:\/\/wa\.me\/249123456789\?text=/);
  assert.equal(subscriptionWhatsAppUrl('', 'Plan approved'), '');
});

test('manual plan actions reactivate expired or pending businesses and clear stale renewal markers', () => {
  const expiredProvider = {
    currentPeriodEnd: '2026-12-01T12:00:00.000Z',
    trialEndsAt: undefined,
  };

  assert.deepEqual(buildProviderPlanUpdate(expiredProvider, 'monthly', now), {
    subscriptionStatus: 'active',
    currentPeriodEnd: '2027-01-08T12:00:00.000Z',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  });

  assert.deepEqual(buildProviderPlanUpdate(expiredProvider, 'yearly', now), {
    subscriptionStatus: 'active',
    currentPeriodEnd: '2027-12-09T12:00:00.000Z',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  });

  assert.deepEqual(buildProviderPlanUpdate(expiredProvider, 'trial', now), {
    subscriptionStatus: 'trialing',
    trialEndsAt: '2026-12-16T12:00:00.000Z',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  });

  assert.deepEqual(buildProviderPlanUpdate({ currentPeriodEnd: undefined, trialEndsAt: '2026-12-12T12:00:00.000Z' }, 'trial', now), {
    subscriptionStatus: 'trialing',
    trialEndsAt: '2026-12-19T12:00:00.000Z',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  });

  assert.deepEqual(buildProviderPlanUpdate(expiredProvider, 'expire', now), {
    subscriptionStatus: 'expired',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  });
});

test('wedding provider plan actions activate and expire marketplace listing cleanly', () => {
  const provider = {
    currentPeriodEnd: undefined,
    trialEndsAt: undefined,
    weddingPlanExpiresAt: undefined,
  };

  assert.deepEqual(buildProviderPlanUpdate(provider, 'wedding_activate', now), {
    weddingListed: true,
    weddingPlanStatus: 'active',
    weddingPlanExpiresAt: '2027-01-08T12:00:00.000Z',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  });

  assert.deepEqual(buildProviderPlanUpdate(provider, 'wedding_expire', now), {
    weddingListed: false,
    weddingPlanStatus: 'expired',
  });
});

test('supports monthly+wedding and yearly+wedding add-on pricing and period calculations', () => {
  const combined = getSubscriptionPlanPrice(
    {
      monthlyPriceAmount: '1500',
      annualPriceAmount: '10000',
      monthlyPriceText: '1500 EGP',
      annualPriceText: '',
      weddingPlanPriceAmount: '299',
      weddingPlanPriceText: '299 EGP',
    },
    'yearly+wedding',
    'EGP',
  );
  assert.deepEqual(combined, { amount: 10299, currency: 'EGP' });
});