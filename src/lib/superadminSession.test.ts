import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSuperadminSessionToken,
  extractBearerToken,
  isAllowedSuperadminEmail,
  parseAllowedSuperadminEmails,
  resolveSuperadminAuth,
  verifySuperadminSessionToken,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './superadminSession.ts';

test('parses SUPERADMIN_EMAILS with quotes, semicolons, newlines, whitespace, and casing', () => {
  const raw = ' "Owner@Zahya.Tech" ; admin@zahya.tech,\nsecond@zahya.tech ';
  assert.deepEqual(parseAllowedSuperadminEmails(raw), [
    'owner@zahya.tech',
    'admin@zahya.tech',
    'second@zahya.tech',
  ]);
  assert.equal(isAllowedSuperadminEmail('OWNER@zahya.tech', raw), true);
  assert.equal(isAllowedSuperadminEmail('shop@zahya.tech', raw), false);
  assert.equal(isAllowedSuperadminEmail('owner@zahya.tech', ''), false);
});

test('creates and verifies HMAC-signed superadmin session tokens and rejects expired or tampered tokens', () => {
  const now = Date.UTC(2026, 11, 9, 20, 0, 0);
  const secret = 'test-secret-key';
  const token = createSuperadminSessionToken(
    { email: 'Owner@Zahya.Tech', userId: 'user-1' },
    secret,
    now,
    60,
  );

  const verified = verifySuperadminSessionToken(token, secret, now + 30_000);
  assert.deepEqual(verified, {
    email: 'owner@zahya.tech',
    userId: 'user-1',
    exp: Math.floor(now / 1000) + 60,
  });

  assert.equal(verifySuperadminSessionToken(token, secret, now + 60_000), null);
  assert.equal(verifySuperadminSessionToken(`${token}x`, secret, now + 1000), null);
  assert.equal(verifySuperadminSessionToken(token, 'wrong-secret', now + 1000), null);
});

test('keeps valid superadmin cookie authenticated even if a provider Bearer token is present', async () => {
  const allowed = 'super@zahya.tech';
  const resolved = await resolveSuperadminAuth(
    [
      { kind: 'cookie_session', token: 'valid-super-cookie' },
      { kind: 'bearer_jwt', token: 'provider-bearer-jwt' },
    ],
    async (candidate) => {
      if (candidate.token === 'valid-super-cookie') return { $id: 'sa-1', email: 'super@zahya.tech' };
      if (candidate.token === 'provider-bearer-jwt') return { $id: 'prov-1', email: 'salon@zahya.tech' };
      return null;
    },
    allowed,
  );

  assert.equal(resolved.$id, 'sa-1');
  assert.equal(resolved.email, 'super@zahya.tech');
});

test('falls back to valid Bearer JWT when cookies are expired or absent', async () => {
  const allowed = 'super@zahya.tech';
  const resolved = await resolveSuperadminAuth(
    [
      { kind: 'cookie_jwt', token: 'expired-cookie-jwt' },
      { kind: 'bearer_jwt', token: 'fresh-super-jwt' },
    ],
    async (candidate) => {
      if (candidate.token === 'expired-cookie-jwt') {
        throw Object.assign(new Error('Unauthorized'), { status: 401 });
      }
      if (candidate.token === 'fresh-super-jwt') return { $id: 'sa-1', email: 'super@zahya.tech' };
      return null;
    },
    allowed,
  );

  assert.equal(resolved.email, 'super@zahya.tech');
});

test('throws 403 Forbidden when only a non-superadmin user is authenticated, and 401 when unauthenticated', async () => {
  const allowed = 'super@zahya.tech';
  await assert.rejects(
    resolveSuperadminAuth(
      [{ kind: 'bearer_jwt', token: 'salon-jwt' }],
      async () => ({ $id: 'prov-1', email: 'salon@zahya.tech' }),
      allowed,
    ),
    (error: unknown) => (error as { status?: number }).status === 403,
  );

  await assert.rejects(
    resolveSuperadminAuth(
      [{ kind: 'cookie_jwt', token: 'expired' }],
      async () => {
        throw Object.assign(new Error('Unauthorized'), { status: 401 });
      },
      allowed,
    ),
    (error: unknown) => (error as { status?: number }).status === 401,
  );
});

test('extracts Bearer tokens case-insensitively', () => {
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('bearer token123'), 'token123');
  assert.equal(extractBearerToken(null), undefined);
});

test('supports owner vs DB onboarding staff roles and rejects immediately upon revocation', async () => {
  let staffStatus: 'active' | 'revoked' = 'active';
  const authorize = async (email: string) => {
    const clean = email.trim().toLowerCase();
    if (clean === 'owner@zahya.tech') return 'owner' as const;
    if (clean === 'staff@zahya.tech' && staffStatus === 'active') return 'staff' as const;
    return null;
  };

  const staffIdentity = await resolveSuperadminAuth(
    [{ kind: 'cookie_session', token: 'staff-cookie' }],
    async () => ({ $id: 'staff-1', email: 'staff@zahya.tech' }),
    authorize,
  );
  assert.equal(staffIdentity.role, 'staff');

  staffStatus = 'revoked';
  await assert.rejects(
    resolveSuperadminAuth(
      [{ kind: 'cookie_session', token: 'staff-cookie' }],
      async () => ({ $id: 'staff-1', email: 'staff@zahya.tech' }),
      authorize,
    ),
    (error: unknown) => (error as { status?: number }).status === 403,
  );

  const ownerIdentity = await resolveSuperadminAuth(
    [{ kind: 'cookie_session', token: 'owner-cookie' }],
    async () => ({ $id: 'owner-1', email: 'owner@zahya.tech' }),
    authorize,
  );
  assert.equal(ownerIdentity.role, 'owner');
});
