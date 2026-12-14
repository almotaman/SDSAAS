import assert from 'node:assert/strict';
import test from 'node:test';
import type { Provider, Service } from '../types/booking.ts';
import {
  hasDisjointPortfolioCurrencies,
  parsePortfolioServiceIds,
  resolveBookablePortfolioServices,
  resolvePortfolioLinkedServices,
  sanitizeOptionalPortfolioServiceIds,
  serializePortfolioServiceIds,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './portfolioLinks.ts';

const providerBoth = {
  $id: 'prov_1',
  currencyMode: 'BOTH',
} as Provider;

const svcBridal = {
  $id: 'svc_bridal',
  providerId: 'prov_1',
  title: 'Bridal Package',
  isActive: true,
  currencyMode: 'EGP',
  fullPrice: 2500,
  priceEgp: 2500,
} as Service;

const svcMakeup = {
  $id: 'svc_makeup',
  providerId: 'prov_1',
  title: 'Soft Glam',
  isActive: true,
  currencyMode: 'BOTH',
  fullPrice: 30000,
  priceEgp: 1500,
  priceSdg: 30000,
} as Service;

const svcPaused = {
  $id: 'svc_paused',
  providerId: 'prov_1',
  title: 'Old Treatment',
  isActive: false,
  currencyMode: 'EGP',
  fullPrice: 800,
  priceEgp: 800,
} as Service;

const svcSdgOnly = {
  $id: 'svc_sdg',
  providerId: 'prov_1',
  title: 'Henna SDG',
  isActive: true,
  currencyMode: 'SDG',
  fullPrice: 40000,
  priceSdg: 40000,
} as Service;

test('allows empty optional service selection when adding or clearing photo links', () => {
  assert.deepEqual(sanitizeOptionalPortfolioServiceIds(''), { ok: true, ids: [] });
  assert.deepEqual(sanitizeOptionalPortfolioServiceIds(['']), { ok: true, ids: [] });
  assert.deepEqual(sanitizeOptionalPortfolioServiceIds('[]'), { ok: true, ids: [] });
  assert.deepEqual(sanitizeOptionalPortfolioServiceIds('svc_1, svc_2, svc_1'), {
    ok: true,
    ids: ['svc_1', 'svc_2'],
  });
  assert.deepEqual(sanitizeOptionalPortfolioServiceIds(['svc_1', 'svc_2']), {
    ok: true,
    ids: ['svc_1', 'svc_2'],
  });
});

test('parses legacy single serviceId and multi-service serviceIds in order without duplicates', () => {
  assert.deepEqual(parsePortfolioServiceIds({ serviceId: 'svc_bridal', serviceIds: '' }), [
    'svc_bridal',
  ]);
  assert.deepEqual(
    parsePortfolioServiceIds({
      serviceId: 'svc_bridal',
      serviceIds: 'svc_bridal, svc_makeup',
    }),
    ['svc_bridal', 'svc_makeup'],
  );
  assert.deepEqual(serializePortfolioServiceIds(['svc_bridal', 'svc_makeup', 'svc_bridal']), {
    serviceId: 'svc_bridal',
    serviceIds: 'svc_bridal,svc_makeup',
  });
  assert.deepEqual(serializePortfolioServiceIds([]), {
    serviceId: '',
    serviceIds: '',
  });
});

test('resolves active linked services for storefront click-to-book and filters incompatible currencies safely', () => {
  const catalog = [svcBridal, svcMakeup, svcPaused, svcSdgOnly];

  // Storefront omits inactive services by default while admin can inspect all
  const storefrontLinked = resolvePortfolioLinkedServices(
    { serviceIds: 'svc_bridal, svc_paused, svc_makeup' },
    catalog,
  );
  assert.deepEqual(
    storefrontLinked.map((s) => s.$id),
    ['svc_bridal', 'svc_makeup'],
  );

  const adminLinked = resolvePortfolioLinkedServices(
    { serviceIds: 'svc_bridal, svc_paused' },
    catalog,
    true,
  );
  assert.deepEqual(
    adminLinked.map((s) => s.$id),
    ['svc_bridal', 'svc_paused'],
  );

  assert.equal(hasDisjointPortfolioCurrencies(providerBoth, [svcBridal, svcMakeup]), false);
  assert.equal(hasDisjointPortfolioCurrencies(providerBoth, [svcBridal, svcSdgOnly]), true);

  // If a photo linked disjoint EGP-only + SDG-only services, click-to-book resolves a currency-compatible subset
  const bookable = resolveBookablePortfolioServices(
    { serviceIds: 'svc_bridal, svc_sdg, svc_makeup' },
    catalog,
    providerBoth,
  );
  assert.deepEqual(
    bookable.map((s) => s.$id),
    ['svc_bridal', 'svc_makeup'],
  );
});
