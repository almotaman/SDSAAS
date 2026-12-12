import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultWeddingJourney,
  buildPaymentShareUrl,
  buildWeddingInviteUrl,
  isInviteActive,
  isProviderActiveOnWedding,
  isWeddingSubdomainHost,
  normalizeInviteConfig,
  parseWeddingCategories,
  providerMatchesWeddingStage,
  resolveProviderWeddingStages,
  sanitizeWorkspaceSlug,
  summarizeWeddingProgress,
// @ts-expect-error Node strip-types runs TS test imports directly.
} from './wedding.ts';

test('recognizes wedding subdomain hosts reliably across prod and local', () => {
  assert.equal(isWeddingSubdomainHost('wedding.zahya.tech'), true);
  assert.equal(isWeddingSubdomainHost('wedding.localhost:3000'), true);
  assert.equal(isWeddingSubdomainHost('www.zahya.tech'), false);
  assert.equal(isWeddingSubdomainHost('zahya.tech'), false);
});

test('gates providers on wedding.zahya.tech by active status, opt-in flag, and plan expiry', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  assert.equal(
    isProviderActiveOnWedding(
      {
        isActive: true,
        weddingListed: true,
        weddingPlanStatus: 'active',
        weddingPlanExpiresAt: '2027-01-12T00:00:00Z',
      },
      now,
    ),
    true,
  );
  assert.equal(
    isProviderActiveOnWedding(
      {
        isActive: true,
        weddingListed: false,
        weddingPlanStatus: 'active',
        weddingPlanExpiresAt: '2027-01-12T00:00:00Z',
      },
      now,
    ),
    false,
  );
  assert.equal(
    isProviderActiveOnWedding(
      {
        isActive: true,
        weddingListed: true,
        weddingPlanStatus: 'active',
        weddingPlanExpiresAt: '2026-12-01T00:00:00Z',
      },
      now,
    ),
    false,
  );
});

test('builds default wedding journey milestones, calendar events, and E-Invite expiry', () => {
  const journey = buildDefaultWeddingJourney({
    brideName: 'سارة',
    groomName: 'أحمد',
    weddingDate: '2027-03-20',
    city: 'Cairo',
  });
  assert.equal(journey.weddingDate, '2027-03-20');
  assert.ok(journey.tasks.length >= 6);
  assert.ok(journey.events.some((e) => e.date === '2027-03-20'));
  assert.equal(journey.inviteConfig.enabled, true);
  assert.ok(journey.inviteExpiresAt.startsWith('2027-04-19'));
});

test('checks E-Invite expiry cleanly and normalizes template fallback', () => {
  const now = new Date('2026-12-12T00:00:00Z');
  assert.equal(isInviteActive({ invitePlanStatus: 'free_preview', inviteExpiresAt: '2027-01-01T00:00:00Z' }, now), true);
  assert.equal(isInviteActive({ invitePlanStatus: 'expired', inviteExpiresAt: '2027-01-01T00:00:00Z' }, now), false);
  assert.equal(isInviteActive({ invitePlanStatus: 'active', inviteExpiresAt: '2026-12-10T00:00:00Z' }, now), false);

  const cfg = normalizeInviteConfig(JSON.stringify({ template: 'sudan-heritage', venueName: 'Nile Hall' }));
  assert.equal(cfg.template, 'sudan-heritage');
  assert.equal(cfg.venueName, 'Nile Hall');

  const broken = normalizeInviteConfig('{bad-json');
  assert.equal(broken.template, 'royal-gold');
});

test('summarizes wedding progress, budget paid, and parses categories cleanly', () => {
  const journey = buildDefaultWeddingJourney({ brideName: 'Nada', weddingDate: '2027-02-01' });
  journey.tasks[0].done = true;
  journey.tasks[0].estimatedCost = 10000;
  journey.tasks[0].paidAmount = 2500;
  const summary = summarizeWeddingProgress(journey.tasks, 50000, '2027-02-01', new Date('2027-01-01T00:00:00Z'));
  assert.equal(summary.doneTasks, 1);
  assert.equal(summary.totalPaid, 2500);
  assert.equal(summary.remainingBudget, 47500);
  assert.equal(summary.daysRemaining, 32);

  assert.deepEqual(parseWeddingCategories('["venue","beauty","invalid"]'), ['venue', 'beauty']);
  assert.deepEqual(parseWeddingCategories('photo, henna'), ['photo', 'henna']);
  assert.equal(sanitizeWorkspaceSlug('Sara & Ahmed 2027!'), 'sara-ahmed-2027');
  assert.equal(buildPaymentShareUrl('pay_abc123', 'https://wedding.zahya.tech'), 'https://wedding.zahya.tech/pay/pay_abc123');
  assert.equal(buildWeddingInviteUrl('sara-ahmed', 'https://wedding.zahya.tech'), 'https://wedding.zahya.tech/i/sara-ahmed');
  assert.equal(buildWeddingInviteUrl('sara-ahmed', 'https://www.zahya.tech'), 'https://www.zahya.tech/wedding/i/sara-ahmed');
});

test('resolves and filters provider wedding stages strictly without leaking unrelated categories', () => {
  const explicitSalon = {
    weddingCategories: 'beauty,henna',
    storeConfig: JSON.stringify({ businessType: 'beauty' }),
  };
  assert.deepEqual(resolveProviderWeddingStages(explicitSalon), ['beauty', 'henna']);
  assert.equal(providerMatchesWeddingStage(explicitSalon, 'beauty'), true);
  assert.equal(providerMatchesWeddingStage(explicitSalon, 'catering'), false);
  assert.equal(providerMatchesWeddingStage(explicitSalon, 'venue'), false);

  const untaggedBeauty = {
    weddingCategories: '',
    storeConfig: JSON.stringify({ businessType: 'beauty' }),
  };
  assert.deepEqual(resolveProviderWeddingStages(untaggedBeauty), ['beauty', 'henna', 'attire']);
  assert.equal(providerMatchesWeddingStage(untaggedBeauty, 'photo'), false);
  assert.equal(providerMatchesWeddingStage(untaggedBeauty, 'catering'), false);
  assert.equal(providerMatchesWeddingStage(untaggedBeauty, 'all'), true);

  const untaggedPhoto = {
    weddingCategories: '',
    storeConfig: JSON.stringify({ businessType: 'photo' }),
  };
  assert.deepEqual(resolveProviderWeddingStages(untaggedPhoto), ['photo']);
  assert.equal(providerMatchesWeddingStage(untaggedPhoto, 'photo'), true);
  assert.equal(providerMatchesWeddingStage(untaggedPhoto, 'beauty'), false);
});
