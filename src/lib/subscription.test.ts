import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { getProviderAccessState } from './subscription.ts';
import type { Provider } from '@/types/booking';

const now = new Date('2026-12-09T12:00:00.000Z');

test('a pending renewal keeps access until the existing paid period ends', () => {
  const provider = {
    subscriptionStatus: 'pending_renewal',
    currentPeriodEnd: '2026-12-20T12:00:00.000Z',
  } as Provider;

  assert.deepEqual(getProviderAccessState(provider, now), {
    isActive: true,
    daysRemaining: 11,
    isExpiringSoon: false,
    isExpired: false,
    isPendingReview: true,
  });
});

test('a newly submitted receipt marks an active provider for review without changing access', () => {
  const provider = {
    subscriptionStatus: 'active',
    currentPeriodEnd: '2026-12-20T12:00:00.000Z',
    renewalSubmittedAt: '2026-12-09T12:00:00.000Z',
  } as Provider;
  const state = getProviderAccessState(provider, now);

  assert.equal(state.isActive, true);
  assert.equal(state.isExpired, false);
  assert.equal(state.isPendingReview, true);
});

test('pending renewal with no known expiry is not mislabeled expired', () => {
  const provider = { subscriptionStatus: 'pending_renewal' } as Provider;
  const state = getProviderAccessState(provider, now);

  assert.equal(state.isExpired, false);
  assert.equal(state.isPendingReview, true);
});

test('a pending renewal after the period end remains review-pending but access is expired', () => {
  const provider = {
    subscriptionStatus: 'pending_renewal',
    currentPeriodEnd: '2026-12-01T12:00:00.000Z',
  } as Provider;
  const state = getProviderAccessState(provider, now);

  assert.equal(state.isActive, false);
  assert.equal(state.isExpired, true);
  assert.equal(state.isPendingReview, true);
});

test('trial renewal review uses the existing trial end date', () => {
  const provider = {
    subscriptionStatus: 'pending_renewal',
    trialEndsAt: '2026-12-10T12:00:00.000Z',
  } as Provider;
  const state = getProviderAccessState(provider, now);

  assert.equal(state.isActive, true);
  assert.equal(state.isPendingReview, true);
});