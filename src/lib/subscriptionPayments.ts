import type { Provider } from '@/types/booking';

export type SubscriptionPlan = 'monthly' | 'yearly';
export type SubscriptionPaymentStatus = 'pending_review' | 'rejected' | 'approved';
export type ProviderPlanAction = 'monthly' | 'yearly' | 'trial' | 'expire';

export interface SubscriptionPlanSettings {
  monthlyPriceAmount: string;
  annualPriceAmount: string;
  monthlyPriceText: string;
  annualPriceText: string;
}

export interface SubscriptionPlanPrice {
  amount: number;
  currency: 'EGP' | 'SDG';
}

export interface SubscriptionPaymentDecision {
  decision: 'verified' | 'rejected' | 'manual_review' | 'unverified';
  duplicateReference: boolean;
}

function amountFrom(value: string): number | null {
  const parsed = Number(value.replace(/[^\d.,-]/g, '').replace(/,/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function currencyFrom(value: string, fallbackCurrency?: string): 'EGP' | 'SDG' | null {
  if (/\bSDG\b|سوداني|ج\.س/i.test(value)) return 'SDG';
  if (/\bEGP\b|مصري|E£/i.test(value)) return 'EGP';
  return fallbackCurrency === 'EGP' || fallbackCurrency === 'SDG' ? fallbackCurrency : null;
}

export function getSubscriptionPlanPrice(
  settings: SubscriptionPlanSettings,
  plan: SubscriptionPlan,
  fallbackCurrency?: string,
): SubscriptionPlanPrice | null {
  const amountText = plan === 'monthly' ? settings.monthlyPriceAmount : settings.annualPriceAmount;
  const displayText = plan === 'monthly' ? settings.monthlyPriceText : settings.annualPriceText;
  const amount = amountFrom(amountText) ?? amountFrom(displayText);
  const currency = currencyFrom(displayText, fallbackCurrency);
  return amount !== null && currency ? { amount, currency } : null;
}

export function subscriptionPaymentStatusFor(
  result: SubscriptionPaymentDecision,
  autoApprove: boolean,
): SubscriptionPaymentStatus {
  if (result.decision === 'rejected') return 'rejected';
  if (autoApprove && result.decision === 'verified' && !result.duplicateReference) return 'approved';
  return 'pending_review';
}

export function extendSubscriptionPeriod(
  currentPeriodEnd: string | undefined,
  plan: SubscriptionPlan,
  now = new Date(),
  trialEndsAt?: string,
): string {
  const periodEnds = [currentPeriodEnd, trialEndsAt]
    .map((value) => value ? Date.parse(value) : Number.NaN)
    .filter((value) => Number.isFinite(value));
  const start = Math.max(now.getTime(), ...periodEnds);
  const durationDays = plan === 'monthly' ? 30 : 365;
  return new Date(start + durationDays * 24 * 60 * 60 * 1000).toISOString();
}

export function isSubscriptionPaymentReviewable(
  status: SubscriptionPaymentStatus | 'processing',
  reviewedAt = '',
): boolean {
  return status === 'pending_review' || (status === 'rejected' && !reviewedAt);
}

export function countPendingRenewalApprovals(
  payments: Array<{ status: SubscriptionPaymentStatus | 'processing'; reviewedAt?: string }>,
): number {
  return payments.filter((payment) => isSubscriptionPaymentReviewable(payment.status, payment.reviewedAt)).length;
}

export function canOverrideSubscriptionPayment(
  status: SubscriptionPaymentStatus | 'processing',
  reviewedAt: string | undefined,
  duplicateReference: boolean,
): boolean {
  return !duplicateReference && (isSubscriptionPaymentReviewable(status, reviewedAt) || status === 'rejected');
}

export function buildProviderPlanUpdate(
  current: Pick<Provider, 'currentPeriodEnd' | 'trialEndsAt'>,
  action: ProviderPlanAction,
  now = new Date(),
): Partial<Provider> {
  if (action === 'monthly' || action === 'yearly') {
    return {
      subscriptionStatus: 'active',
      currentPeriodEnd: extendSubscriptionPeriod(current.currentPeriodEnd, action, now, current.trialEndsAt),
      renewalReceiptUrl: '',
      renewalSubmittedAt: '',
      renewalPlan: '',
    };
  }
  if (action === 'trial') {
    const parsedTrial = current.trialEndsAt ? Date.parse(current.trialEndsAt) : Number.NaN;
    const trialStart = Number.isFinite(parsedTrial) ? Math.max(now.getTime(), parsedTrial) : now.getTime();
    return {
      subscriptionStatus: 'trialing',
      trialEndsAt: new Date(trialStart + 7 * 24 * 60 * 60 * 1000).toISOString(),
      renewalReceiptUrl: '',
      renewalSubmittedAt: '',
      renewalPlan: '',
    };
  }
  return {
    subscriptionStatus: 'expired',
    renewalReceiptUrl: '',
    renewalSubmittedAt: '',
    renewalPlan: '',
  };
}