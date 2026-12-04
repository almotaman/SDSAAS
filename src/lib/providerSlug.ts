const RESERVED_PROVIDER_SLUGS = new Set([
  'admin',
  'api',
  'login',
]);

export function normalizeProviderSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function isReservedProviderSlug(value: string): boolean {
  return RESERVED_PROVIDER_SLUGS.has(value);
}
