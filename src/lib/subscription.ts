import type { Provider } from '@/types/booking';

export function getProviderAccessState(provider: Provider, now = new Date()) {
  const status = provider.subscriptionStatus;
  const isPendingReview = status === 'pending_renewal' || Boolean(provider.renewalSubmittedAt);
  if (status === 'expired') return { isActive: false, daysRemaining: 0, isExpiringSoon: false, isExpired: true, isPendingReview };
  // Legacy shops predate billing and remain available until explicitly migrated.
  if (!status) return { isActive: true, daysRemaining: Infinity, isExpiringSoon: false, isExpired: false, isPendingReview };
  const periodStatus = status === 'pending_renewal'
    ? provider.currentPeriodEnd ? 'active' : provider.trialEndsAt ? 'trialing' : 'active'
    : status;
  const end = periodStatus === 'active' ? provider.currentPeriodEnd : provider.trialEndsAt;
  const endTime = end ? Date.parse(end) : NaN;
  const grace = periodStatus === 'trialing' ? 24 * 60 * 60 * 1000 : 0;
  if (status === 'pending_renewal' && !Number.isFinite(endTime)) {
    return { isActive: true, daysRemaining: Infinity, isExpiringSoon: false, isExpired: false, isPendingReview };
  }
  const remaining = Number.isFinite(endTime) ? Math.ceil((endTime + grace - now.getTime()) / 86400000) : 0;
  const isActive = (periodStatus === 'active' || periodStatus === 'trialing') && remaining > 0;
  return { isActive, daysRemaining: Math.max(0, remaining), isExpiringSoon: isActive && remaining <= 3, isExpired: !isActive, isPendingReview };
}
