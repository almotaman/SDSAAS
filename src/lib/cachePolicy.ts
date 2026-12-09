export const PUBLIC_PROVIDERS_TAG = 'providers';
export const PLATFORM_SETTINGS_TAG = 'platform-settings';

export function providerSlugTag(slug: string): string {
  return `provider:${slug}`;
}

export function buildPublicCacheControl(sMaxAge = 60, staleWhileRevalidate = 300): string {
  const safeAge = Math.max(0, Math.trunc(sMaxAge));
  const safeSwr = Math.max(0, Math.trunc(staleWhileRevalidate));
  return `public, s-maxage=${safeAge}, stale-while-revalidate=${safeSwr}`;
}

export function shouldRunWithCooldown(
  lastRunMs: number,
  nowMs: number,
  cooldownMs: number,
): boolean {
  return lastRunMs <= 0 || nowMs - lastRunMs >= cooldownMs;
}
