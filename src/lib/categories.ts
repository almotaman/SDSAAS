import type { PortfolioItem, Provider, Service } from '@/types/booking';

export const DEFAULT_SERVICE_CATEGORIES = [
  'appointments',
  'packages',
  'rentals',
] as const;

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  general: 'General',
  appointments: 'Appointments',
  packages: 'Packages',
  rentals: 'Rentals',
  makeup: 'Makeup',
  hair: 'Hair',
  bridal: 'Bridal Package',
  dress_rental: 'Dress Rental',
  thobe_rental: 'Thobe Rental',
};

export function categoryLabel(category: string): string {
  return LEGACY_CATEGORY_LABELS[category] ?? category.replace(/_/g, ' ');
}

export function parseServiceCategories(value: unknown): string[] {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const categories: string[] = [];
  const seen = new Set<string>();
  for (const entry of parsed) {
    if (typeof entry !== 'string') continue;
    const category = entry.trim();
    const key = category.toLowerCase();
    if (!category || Array.from(category).length > 64 || seen.has(key)) continue;
    seen.add(key);
    categories.push(category);
  }
  return categories;
}

export function hasServiceCategorySequence(value: unknown): boolean {
  if (Array.isArray(value)) return true;
  if (typeof value !== 'string') return false;
  try {
    return Array.isArray(JSON.parse(value));
  } catch {
    return false;
  }
}

export function serializeServiceCategories(categories: string[]): string {
  return JSON.stringify(categories);
}

export function resolveProviderCategories(
  provider: Pick<Provider, 'serviceCategories'>,
  services: Pick<Service, 'category'>[] = [],
  portfolio: Pick<PortfolioItem, 'category'>[] = [],
): string[] {
  const configured = parseServiceCategories(provider.serviceCategories);
  const storedSequence = hasServiceCategorySequence(provider.serviceCategories)
    ? configured
    : uniqueCategories([
        ...services.map((service) => service.category),
        ...portfolio.map((item) => item.category),
        ...DEFAULT_SERVICE_CATEGORIES,
      ]);
  const seen = new Set(storedSequence.map((category) => category.toLowerCase()));
  const extras = [...services.map((service) => service.category), ...portfolio.map((item) => item.category)]
    .map((category) => category.trim())
    .filter((category) => {
      const key = category.toLowerCase();
      if (!category || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return [...storedSequence, ...extras];
}

export function validateServiceCategories(value: unknown): string[] | null {
  const parsed = typeof value === 'string'
    ? parseJsonArray(value)
    : value;
  if (!Array.isArray(parsed)) return null;
  if (parsed.some((entry) => typeof entry !== 'string')) return null;

  const categories = uniqueCategories(parsed.map((entry) => String(entry)));
  if (
    categories.some((category) => Array.from(category).length > 64) ||
    categories.length < 1 ||
    categories.length > 32
  ) return null;
  return categories;
}

function parseJsonArray(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function uniqueCategories(values: string[]): string[] {
  const categories: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const category = value.trim();
    if (!category) continue;
    const key = category.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    categories.push(category);
  }
  return categories;
}
