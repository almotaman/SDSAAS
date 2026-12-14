import type { PortfolioItem, Provider, Service } from '../types/booking';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { sanitizeSelectedServiceIds } from './multiServiceBooking.ts';

export const MAX_PORTFOLIO_SERVICE_IDS_LENGTH = 2048;

function hasNonEmptyInput(values: unknown): boolean {
  if (Array.isArray(values)) {
    return values.some((entry) => typeof entry === 'string' && hasNonEmptyInput(entry));
  }
  if (typeof values !== 'string') return false;
  const trimmed = values.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.some((entry) => typeof entry === 'string' && entry.trim().length > 0);
      }
    } catch {
      return true;
    }
  }
  if (trimmed.includes(',')) {
    return trimmed.split(',').some((part) => part.trim().length > 0);
  }
  return true;
}

/**
 * Normalizes optional service ID lists received from FormData or JSON payloads,
 * returning `{ ok: true, ids: [] }` when the field is intentionally blank/cleared.
 */
export function sanitizeOptionalPortfolioServiceIds(
  rawServiceIds: unknown,
  fallbackSingleId?: unknown,
): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (!hasNonEmptyInput(rawServiceIds) && !hasNonEmptyInput(fallbackSingleId)) {
    return { ok: true, ids: [] };
  }
  return sanitizeSelectedServiceIds(rawServiceIds, fallbackSingleId);
}

/**
 * Extracts ordered unique service IDs stored on a portfolio item (`serviceIds` + legacy `serviceId`).
 */
export function parsePortfolioServiceIds(
  item: Pick<PortfolioItem, 'serviceId' | 'serviceIds'>,
): string[] {
  const candidates: string[] = [];

  const pushRaw = (raw: string | undefined) => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return;
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (typeof entry === 'string' && entry.trim()) {
              candidates.push(entry.trim());
            }
          }
          return;
        }
      } catch {
        // Ignore malformed JSON and fall back to delimiter split.
      }
    }
    for (const part of trimmed.split(',')) {
      const clean = part.trim();
      if (clean) candidates.push(clean);
    }
  };

  pushRaw(item.serviceIds);
  pushRaw(item.serviceId);

  return [...new Set(candidates)];
}

/**
 * Serializes linked service IDs into both legacy `serviceId` (primary) and `serviceIds` columns.
 */
export function serializePortfolioServiceIds(ids: string[]): {
  serviceId: string;
  serviceIds: string;
} {
  const clean = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (clean.length === 0) {
    return { serviceId: '', serviceIds: '' };
  }
  const joined: string[] = [];
  let length = 0;
  for (const id of clean) {
    const extra = joined.length > 0 ? id.length + 1 : id.length;
    if (length + extra > MAX_PORTFOLIO_SERVICE_IDS_LENGTH) break;
    joined.push(id);
    length += extra;
  }
  return {
    serviceId: joined[0].slice(0, 36),
    serviceIds: joined.join(','),
  };
}

/**
 * Resolves linked `Service` records for a portfolio photo in display order.
 */
export function resolvePortfolioLinkedServices(
  item: Pick<PortfolioItem, 'serviceId' | 'serviceIds'>,
  services: Service[],
  includeInactive = false,
): Service[] {
  const byId = new Map<string, Service>();
  for (const service of services) {
    if (includeInactive || service.isActive !== false) {
      byId.set(service.$id, service);
    }
  }
  return parsePortfolioServiceIds(item)
    .map((id) => byId.get(id))
    .filter((entry): entry is Service => Boolean(entry));
}

function effectiveServiceCurrencies(
  provider: Pick<Provider, 'currencyMode'>,
  service: Pick<Service, 'currencyMode'>,
): Array<'EGP' | 'SDG'> {
  const mode = service.currencyMode || provider.currencyMode || 'SDG';
  if (mode === 'BOTH') {
    if (provider.currencyMode === 'EGP') return ['EGP'];
    if (provider.currencyMode === 'SDG') return ['SDG'];
    return ['EGP', 'SDG'];
  }
  return [mode === 'EGP' ? 'EGP' : 'SDG'];
}

/**
 * Returns true when selected services do not share any common booking currency (`EGP` or `SDG`).
 */
export function hasDisjointPortfolioCurrencies(
  provider: Pick<Provider, 'currencyMode'>,
  services: Service[],
): boolean {
  if (services.length <= 1) return false;
  const egpSupported = services.every((s) => effectiveServiceCurrencies(provider, s).includes('EGP'));
  const sdgSupported = services.every((s) => effectiveServiceCurrencies(provider, s).includes('SDG'));
  return !egpSupported && !sdgSupported;
}

/**
 * Resolves active linked services that can be booked together cleanly in one checkout sheet.
 * If an older link combines disjoint exclusive currencies, restricts to services compatible with the first service.
 */
export function resolveBookablePortfolioServices(
  item: Pick<PortfolioItem, 'serviceId' | 'serviceIds'>,
  services: Service[],
  provider: Pick<Provider, 'currencyMode'>,
): Service[] {
  const linked = resolvePortfolioLinkedServices(item, services, false);
  if (linked.length <= 1 || !hasDisjointPortfolioCurrencies(provider, linked)) {
    return linked;
  }
  const anchorCurrencies = new Set(effectiveServiceCurrencies(provider, linked[0]));
  return linked.filter((svc) =>
    effectiveServiceCurrencies(provider, svc).some((ccy) => anchorCurrencies.has(ccy)),
  );
}
