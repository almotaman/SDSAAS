import type { Provider } from '@/types/booking';

export function getProviderAccessState(provider: Provider, now = new Date()) {
  const status = provider.subscriptionStatus;
  // Legacy shops predate billing and remain available until explicitly migrated.
  if (!status) return { isActive: true, daysRemaining: Infinity, isExpiringSoon: false, isExpired: false };
  const end = status === 'active' ? provider.currentPeriodEnd : (provider.currentPeriodEnd || provider.trialEndsAt);
  const endTime = end ? Date.parse(end) : NaN;
  const grace = status === 'trialing' || status === 'pending_renewal' ? 24 * 60 * 60 * 1000 : 0;
  const remaining = Number.isFinite(endTime) ? Math.ceil((endTime + grace - now.getTime()) / 86400000) : 0;
  const isActive = (status === 'active' || status === 'trialing' || status === 'pending_renewal') && remaining > 0;
  return { isActive, daysRemaining: Math.max(0, remaining), isExpiringSoon: isActive && remaining <= 3, isExpired: !isActive };
}
