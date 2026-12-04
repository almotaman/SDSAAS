import type { PortfolioItem, Provider, Service } from '@/types/booking';

export const DEFAULT_SERVICE_CATEGORIES = [
  'makeup',
  'hair',
  'bridal',
  'dress_rental',
  'thobe_rental',
] as const;

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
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
    const key = category.toLocaleLowerCase();
    if (!category || category.length > 64 || seen.has(key)) continue;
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

export function resolveProviderCategories(
  provider: Pick<Provider, 'serviceCategories'>,
  services: Pick<Service, 'category'>[] = [],
  portfolio: Pick<PortfolioItem, 'category'>[] = [],
): string[] {
  const configured = parseServiceCategories(provider.serviceCategories);
  const storedSequence = hasServiceCategorySequence(provider.serviceCategories)
    ? configured
    : [
        ...new Set([
          ...services.map((service) => service.category),
          ...portfolio.map((item) => item.category),
        ]),
        ...DEFAULT_SERVICE_CATEGORIES,
      ];
  const seen = new Set(storedSequence.map((category) => category.toLocaleLowerCase()));
  const extras = [...services.map((service) => service.category), ...portfolio.map((item) => item.category)]
    .map((category) => category.trim())
    .filter((category) => {
      const key = category.toLocaleLowerCase();
      if (!category || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return [...storedSequence, ...extras];
}

export function validateServiceCategories(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 32) return null;
  const categories: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string') return null;
    const category = entry.trim();
    const key = category.toLocaleLowerCase();
    if (!category || category.length > 64 || seen.has(key)) return null;
    seen.add(key);
    categories.push(category);
  }
  return categories;
}
