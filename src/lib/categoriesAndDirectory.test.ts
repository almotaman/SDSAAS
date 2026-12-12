import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectProviderSearchCategories,
  matchesDirectoryQuery,
  parseStoreConfig,
  serializeStoreConfig,
// @ts-expect-error Node strip-types runs TS test imports directly.
} from './storefrontConfig.ts';

test('parses and serializes customCategory and new business verticals inside storeConfig', () => {
  const serialized = serializeStoreConfig({
    businessType: 'venue',
    customCategory: 'Royal Wedding Halls',
    onSiteFeeMode: 'none',
    onSiteFeeAmount: 0,
    paymentNote: '',
  });
  const parsed = parseStoreConfig(serialized);
  assert.equal(parsed.businessType, 'venue');
  assert.equal(parsed.customCategory, 'Royal Wedding Halls');
});

test('matches Marketplace directory providers by vertical, custom category tag, service category, and search query', () => {
  const melanin = {
    name: 'Melanin',
    tagline: 'Bridal beauty & hair studio',
    studioAddress: 'Cairo - Heliopolis',
    storeConfig: JSON.stringify({
      businessType: 'beauty',
      customCategory: 'Bridal Hair & Henna',
    }),
    serviceCategories: JSON.stringify(['Hair', 'Makeup', 'Jirtig']),
    weddingCategories: 'beauty,henna',
  };

  const photoStudio = {
    name: 'Nile Frames',
    tagline: 'Wedding photography',
    studioAddress: 'Alexandria',
    storeConfig: JSON.stringify({ businessType: 'photo' }),
    serviceCategories: JSON.stringify(['Sessions', 'Events']),
    weddingCategories: 'photo',
  };

  const extracted = collectProviderSearchCategories(melanin);
  assert.equal(extracted.vertical.id, 'beauty');
  assert.equal(extracted.customCategory, 'Bridal Hair & Henna');
  assert.deepEqual(extracted.serviceCategoryTags, ['Hair', 'Makeup', 'Jirtig']);

  assert.equal(matchesDirectoryQuery(melanin, { verticalFilter: 'beauty' }), true);
  assert.equal(matchesDirectoryQuery(photoStudio, { verticalFilter: 'beauty' }), false);

  assert.equal(matchesDirectoryQuery(melanin, { customCategoryFilter: 'Bridal Hair & Henna' }), true);
  assert.equal(matchesDirectoryQuery(melanin, { customCategoryFilter: 'Jirtig' }), true);
  assert.equal(matchesDirectoryQuery(photoStudio, { customCategoryFilter: 'Jirtig' }), false);

  assert.equal(matchesDirectoryQuery(melanin, { query: 'heliopolis' }), true);
  assert.equal(matchesDirectoryQuery(melanin, { query: 'henna' }), true);
  assert.equal(matchesDirectoryQuery(photoStudio, { query: 'henna' }), false);
});
