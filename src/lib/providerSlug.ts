const RESERVED_PROVIDER_SLUGS = new Set([
  '_next',
  'account',
  'admin',
  'api',
  'assets',
  'auth',
  'billing',
  'bookings',
  'check-in',
  'dashboard',
  'favicon.ico',
  'health',
  'login',
  'next',
  'platform-settings',
  'portfolio-images',
  'profile',
  'providers',
  'public',
  'robots.txt',
  'settings',
  'signup',
  'sitemap.xml',
  'slots',
  'static',
  'status',
  'superadmin',
  'team',
  'tg',
  'webhook',
  'zahya',
]);

export const PROVIDER_SLUG_MIN_LENGTH = 2;
export const PROVIDER_SLUG_MAX_LENGTH = 64;
const PROVIDER_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const APPWRITE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;

export function normalizeProviderSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, PROVIDER_SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
}

export function isReservedProviderSlug(value: string): boolean {
  return RESERVED_PROVIDER_SLUGS.has(value.trim().toLowerCase());
}

export function isValidProviderSlug(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (value.length < PROVIDER_SLUG_MIN_LENGTH || value.length > PROVIDER_SLUG_MAX_LENGTH) {
    return false;
  }
  return PROVIDER_SLUG_PATTERN.test(value) && !isReservedProviderSlug(value);
}

export function resolveBaseProviderSlug(name: string, fallbackId: string): string {
  const normalized = normalizeProviderSlug(name);
  if (isValidProviderSlug(normalized)) return normalized;
  const cleanId = fallbackId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'shop';
  return `studio-${cleanId}`;
}

export function isValidAppwriteId(value: string): boolean {
  return typeof value === 'string' && APPWRITE_ID_PATTERN.test(value);
}
