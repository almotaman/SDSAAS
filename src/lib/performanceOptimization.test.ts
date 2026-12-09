import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLATFORM_SETTINGS_TAG,
  PUBLIC_PROVIDERS_TAG,
  buildPublicCacheControl,
  providerSlugTag,
  shouldRunWithCooldown,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './cachePolicy.ts';

test('builds deterministic public cache tags and Cache-Control headers', () => {
  assert.equal(PUBLIC_PROVIDERS_TAG, 'providers');
  assert.equal(PLATFORM_SETTINGS_TAG, 'platform-settings');
  assert.equal(providerSlugTag('noor-atelier'), 'provider:noor-atelier');
  assert.equal(
    buildPublicCacheControl(60, 300),
    'public, s-maxage=60, stale-while-revalidate=300',
  );
  assert.equal(
    buildPublicCacheControl(-5, 10),
    'public, s-maxage=0, stale-while-revalidate=10',
  );
});

test('enforces cleanup cooldown gating so consecutive slot queries avoid redundant Appwrite scans', () => {
  assert.equal(shouldRunWithCooldown(0, 10_000, 60_000), true);
  assert.equal(shouldRunWithCooldown(10_000, 30_000, 60_000), false);
  assert.equal(shouldRunWithCooldown(10_000, 69_999, 60_000), false);
  assert.equal(shouldRunWithCooldown(10_000, 70_000, 60_000), true);
});
