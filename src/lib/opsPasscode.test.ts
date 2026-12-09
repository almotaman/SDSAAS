import assert from 'node:assert/strict';
import test from 'node:test';
import type { Provider } from '../types/booking.ts';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { sanitizeAdminProvider, sanitizePublicProvider, sanitizeSuperadminProvider } from './providerPublic.ts';
import {
  OPS_LOCKOUT_MS,
  OPS_MAX_FAILED_ATTEMPTS,
  OPS_PASSCODE_STEP_TTL_MS,
  createOpsSessionToken,
  generateHighEntropyToken,
  getActiveLockoutSeconds,
  getActivePasscodeStep,
  hashOpsLinkToken,
  hashOpsPasscode,
  isTimestampInFuture,
  recordOpsFailedAttempt,
  serializePasscodeStepState,
  validateOpsPasscodeFormat,
  verifyConstantTimeSecret,
  verifyOpsLinkToken,
  verifyOpsPasscode,
  verifyOpsSessionToken,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './opsPasscode.ts';

test('validates passcode format, hashes with salted scrypt, and verifies constant-time', () => {
  assert.equal(validateOpsPasscodeFormat('123').ok, false);
  assert.equal(validateOpsPasscodeFormat('12 34').ok, false);
  assert.equal(validateOpsPasscodeFormat('Ops2026').ok, true);

  const hashA = hashOpsPasscode('4829');
  const hashB = hashOpsPasscode('4829');
  assert.notEqual(hashA, hashB, 'distinct random salts must yield distinct hashes');
  assert.match(hashA, /^scrypt1\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.equal(verifyOpsPasscode('4829', hashA), true);
  assert.equal(verifyOpsPasscode('9999', hashA), false);
  assert.equal(verifyOpsPasscode('4829', 'malformed-hash'), false);
  assert.equal(verifyOpsPasscode('', hashA), false);
});

test('enforces failed-attempt lockout after 5 wrong passcodes and resets after expiry', () => {
  const now = Date.UTC(2026, 11, 10, 12, 0, 0);
  let state: string | undefined;

  for (let i = 1; i < OPS_MAX_FAILED_ATTEMPTS; i++) {
    const attempt = recordOpsFailedAttempt(state, now);
    assert.equal(attempt.attempts, i);
    assert.equal(attempt.locked, false);
    state = attempt.serialized;
    assert.equal(getActiveLockoutSeconds(state, now), 0);
  }

  const fifth = recordOpsFailedAttempt(state, now);
  assert.equal(fifth.attempts, OPS_MAX_FAILED_ATTEMPTS);
  assert.equal(fifth.locked, true);
  assert.ok(getActiveLockoutSeconds(fifth.serialized, now + 1000) > 0);
  assert.equal(getActiveLockoutSeconds(fifth.serialized, now + OPS_LOCKOUT_MS + 1000), 0);
});

test('verifies webhook secrets and single-use hashed link tokens using timing-safe checks', () => {
  const rawToken = generateHighEntropyToken(20);
  const storedHash = hashOpsLinkToken(rawToken);
  assert.equal(verifyOpsLinkToken(rawToken, storedHash), true);
  assert.equal(verifyOpsLinkToken(`${rawToken}x`, storedHash), false);
  assert.equal(verifyOpsLinkToken(rawToken, ''), false);

  assert.equal(verifyConstantTimeSecret('secret-abc-123', 'secret-abc-123'), true);
  assert.equal(verifyConstantTimeSecret('secret-abc-124', 'secret-abc-123'), false);
  assert.equal(verifyConstantTimeSecret(null, 'secret-abc-123'), false);

  assert.equal(isTimestampInFuture(new Date(Date.now() + 60_000).toISOString()), true);
  assert.equal(isTimestampInFuture(new Date(Date.now() - 60_000).toISOString()), false);
});

test('creates and validates tenant/user/role-bound Ops session tokens and strips ops secrets from public providers', () => {
  const secret = 'test-ops-signing-secret-xyz';
  const ownerToken = createOpsSessionToken(
    { providerId: 'prov_A', telegramUserId: '111222', role: 'owner', ttlSeconds: 300 },
    secret,
  );
  const verifiedOwner = verifyOpsSessionToken(ownerToken, secret);
  assert.ok(verifiedOwner);
  assert.equal(verifiedOwner.providerId, 'prov_A');
  assert.equal(verifiedOwner.role, 'owner');

  // Tampered or wrong secret must fail
  assert.equal(verifyOpsSessionToken(`${ownerToken}tamper`, secret), null);
  assert.equal(verifyOpsSessionToken(ownerToken, 'wrong-secret'), null);

  // Expired token must fail
  const expiredToken = createOpsSessionToken(
    { providerId: 'prov_A', telegramUserId: '111222', role: 'staff', memberId: 'tm_1', ttlSeconds: -5 },
    secret,
  );
  assert.equal(verifyOpsSessionToken(expiredToken, secret), null);

  const sensitiveProvider: Provider = {
    $id: 'prov_A',
    slug: 'zahya-ops-test',
    name: 'Zahya Ops',
    tagline: 'Test',
    accentColor: '#8b5e68',
    whatsappNumber: '+201000000000',
    studioAddress: 'Cairo',
    offersHomeService: false,
    depositPercent: 25,
    workingDays: ['sunday'],
    slotIntervalMinutes: 60,
    isActive: true,
    opsTelegramBotToken: '999:SECRET-OPS-TOKEN',
    opsTelegramBotUsername: 'ZahyaOpsBot',
    opsWebhookSecret: 'super-secret-webhook-hex',
    opsOwnerTelegramUserId: '111222',
    opsOwnerTelegramChatId: '111222',
    opsOwnerLinkToken: 'hashed-link',
    opsOwnerPasscodeHash: 'scrypt1$salt$hash',
    opsOwnerUnlockedUntil: '2026-12-11T00:00:00.000Z',
    opsOwnerLockState: '{"attempts":1}',
  };

  const publicProj = sanitizePublicProvider(sensitiveProvider);
  for (const forbidden of [
    'opsTelegramBotToken',
    'opsTelegramBotUsername',
    'opsWebhookSecret',
    'opsOwnerTelegramUserId',
    'opsOwnerTelegramChatId',
    'opsOwnerLinkToken',
    'opsOwnerPasscodeHash',
    'opsOwnerUnlockedUntil',
    'opsOwnerLockState',
  ]) {
    assert.equal(forbidden in publicProj, false, `Public payload leaked ${forbidden}`);
  }
});

test('manages /setpasscode interactive step TTL, cancellation, and failure/lockout transitions', () => {
  const now = Date.UTC(2026, 11, 10, 14, 0, 0);
  const stepOne = serializePasscodeStepState(undefined, 'await_current', now);
  assert.equal(getActivePasscodeStep(stepOne, now + 1000), 'await_current');
  assert.equal(getActivePasscodeStep(stepOne, now + OPS_PASSCODE_STEP_TTL_MS + 1), null);

  // Wrong current passcode attempts below lockout preserve await_current
  let state = stepOne;
  for (let i = 1; i < OPS_MAX_FAILED_ATTEMPTS; i++) {
    const failed = recordOpsFailedAttempt(state, now + i * 1000);
    assert.equal(failed.locked, false);
    state = failed.serialized;
    assert.equal(getActivePasscodeStep(state, now + i * 1000 + 500), 'await_current');
  }

  // 5th failure locks out and clears any pending interactive passcode step
  const lockout = recordOpsFailedAttempt(state, now + 6000);
  assert.equal(lockout.locked, true);
  assert.equal(getActivePasscodeStep(lockout.serialized, now + 7000), null);

  // Explicit cancel clears step cleanly without losing other state
  const cancelled = serializePasscodeStepState(stepOne, null, now);
  assert.equal(cancelled, '');
  assert.equal(getActivePasscodeStep(cancelled, now), null);

  // Validates 4-16 alphanumeric bounds
  assert.equal(validateOpsPasscodeFormat('Ab12Cd34Ef56Gh78').ok, true);
  assert.equal(validateOpsPasscodeFormat('Ab12Cd34Ef56Gh789').ok, false);
});

test('sanitizeSuperadminProvider strips all bot tokens, secrets, hashes, and exposes capability flags', () => {
  const fullProvider: Provider = {
    $id: 'prov_B',
    slug: 'zahya-super-test',
    name: 'Zahya Super',
    tagline: 'Test',
    accentColor: '#8b5e68',
    whatsappNumber: '+201000000000',
    studioAddress: 'Cairo',
    offersHomeService: false,
    depositPercent: 25,
    workingDays: ['sunday'],
    slotIntervalMinutes: 60,
    isActive: true,
    telegramBotToken: '123:SECRET-CUSTOMER-TOKEN',
    telegramBotUsername: 'ZahyaCustomerBot',
    opsTelegramBotToken: '999:SECRET-OPS-TOKEN',
    opsTelegramBotUsername: 'ZahyaOpsBot',
    opsWebhookSecret: 'super-secret-webhook-hex',
    opsOwnerTelegramUserId: '111222',
    opsOwnerTelegramChatId: '111222',
    opsOwnerLinkToken: 'hashed-link',
    opsOwnerPasscodeHash: 'scrypt1$salt$hash',
    opsOwnerUnlockedUntil: '2026-12-11T00:00:00.000Z',
    opsOwnerLockState: '{"attempts":1}',
  };

  const superProj = sanitizeSuperadminProvider(fullProvider);
  assert.equal(superProj.telegramBotToken, '');
  assert.equal(superProj.opsTelegramBotToken, '');
  assert.equal(superProj.hasCustomerBotConfigured, true);
  assert.equal(superProj.hasOpsBotConfigured, true);
  assert.equal(superProj.hasOpsPasscode, true);
  assert.equal(superProj.hasOpsOwnerLinked, true);

  for (const forbidden of [
    'opsWebhookSecret',
    'opsOwnerLinkToken',
    'opsOwnerPasscodeHash',
    'opsOwnerUnlockedUntil',
    'opsOwnerLockState',
  ]) {
    assert.equal(forbidden in superProj, false, `Superadmin payload leaked ${forbidden}`);
  }

  const adminProj = sanitizeAdminProvider(fullProvider);
  assert.equal(adminProj.telegramBotToken, '••••••••');
  assert.equal(adminProj.opsTelegramBotToken, '••••••••');
  assert.equal(adminProj.hasCustomerBotConfigured, true);
  assert.equal(adminProj.hasOpsBotConfigured, true);
  assert.equal(adminProj.hasOpsPasscode, true);
  assert.equal(adminProj.hasOpsOwnerLinked, true);
  for (const forbidden of [
    'opsWebhookSecret',
    'opsOwnerLinkToken',
    'opsOwnerPasscodeHash',
    'opsOwnerUnlockedUntil',
    'opsOwnerLockState',
  ]) {
    assert.equal(forbidden in adminProj, false, `Admin payload leaked ${forbidden}`);
  }
});
