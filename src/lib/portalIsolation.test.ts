import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCustomerSessionToken,
  resolveCustomerCookieDomain,
  verifyCustomerSessionToken,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './customerSession.ts';
import {
  evaluateBusinessAdminAccess,
  evaluateBusinessOwnerSignup,
  evaluateCustomerPortalAccess,
  evaluateSuperadminStaffTarget,
  evaluateTeamInviteTarget,
  evaluateTeamMemberPortalAccess,
  mergePortalLabels,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './portalRolePolicy.ts';

test('creates and verifies customer HMAC session tokens and rejects tampered or expired tokens', () => {
  const now = Date.UTC(2026, 11, 13, 1, 0, 0);
  const secret = 'customer-cookie-secret';
  const token = createCustomerSessionToken(
    { userId: 'cust-1', email: 'Sara@Example.COM', name: 'Sara Ahmed' },
    secret,
    now,
    120,
  );

  const verified = verifyCustomerSessionToken(token, secret, now + 30_000);
  assert.deepEqual(verified, {
    userId: 'cust-1',
    email: 'sara@example.com',
    name: 'Sara Ahmed',
    exp: Math.floor(now / 1000) + 120,
  });

  assert.equal(verifyCustomerSessionToken(token, secret, now + 120_000), null);
  assert.equal(verifyCustomerSessionToken(`${token}x`, secret, now + 1000), null);
  assert.equal(verifyCustomerSessionToken(token, 'wrong-secret', now + 1000), null);
});

test('scopes customer cookie domain across zahya.tech subdomains but leaves local/preview host-only', () => {
  assert.equal(resolveCustomerCookieDomain('www.zahya.tech'), '.zahya.tech');
  assert.equal(resolveCustomerCookieDomain('wedding.zahya.tech:443'), '.zahya.tech');
  assert.equal(resolveCustomerCookieDomain('zahya.tech'), '.zahya.tech');
  assert.equal(resolveCustomerCookieDomain('localhost:3000'), undefined);
  assert.equal(resolveCustomerCookieDomain('sdsaas-preview.vercel.app'), undefined);
});

test('blocks business owners (e.g. Melanin), team members, and superadmins from Wedding & Marketplace customer auth', () => {
  const ownerDenied = evaluateCustomerPortalAccess(
    {
      email: 'melanin@studio.com',
      userExists: true,
      ownedProviderName: 'Melanin',
    },
    'signin',
  );
  assert.equal(ownerDenied.allowed, false);
  assert.equal(ownerDenied.conflictRole, 'business_owner');
  assert.equal(ownerDenied.redirectTo, '/admin/login');
  assert.equal(ownerDenied.status, 403);
  assert.match(ownerDenied.error ?? '', /Melanin/);

  const teamDenied = evaluateCustomerPortalAccess(
    {
      email: 'staff@studio.com',
      userExists: true,
      isTeamMember: true,
    },
    'signin',
  );
  assert.equal(teamDenied.allowed, false);
  assert.equal(teamDenied.conflictRole, 'business_team');
  assert.equal(teamDenied.redirectTo, '/team/login');

  const superadminDenied = evaluateCustomerPortalAccess(
    {
      email: 'boss@zahya.tech',
      isSuperadminOwner: true,
    },
    'signup',
  );
  assert.equal(superadminDenied.allowed, false);
  assert.equal(superadminDenied.conflictRole, 'superadmin');
  assert.equal(superadminDenied.redirectTo, '/superadmin/login');
  assert.equal(superadminDenied.status, 409);

  const customerAllowed = evaluateCustomerPortalAccess(
    {
      email: 'bride@gmail.com',
      userExists: true,
      labels: ['customer'],
      prefsPortalRole: 'customer',
    },
    'signin',
  );
  assert.equal(customerAllowed.allowed, true);
  assert.equal(customerAllowed.status, 200);
});

test('blocks consumers from Business Admin login, Business signup, Team invites, and Superadmin staff', () => {
  const adminDenied = evaluateBusinessAdminAccess({
    email: 'bride@gmail.com',
    userExists: true,
    labels: ['customer'],
    prefsPortalRole: 'customer',
  });
  assert.equal(adminDenied.allowed, false);
  assert.equal(adminDenied.conflictRole, 'customer');
  assert.equal(adminDenied.status, 403);

  const bizSignupDenied = evaluateBusinessOwnerSignup({
    email: 'bride@gmail.com',
    userExists: true,
    labels: ['customer'],
  });
  assert.equal(bizSignupDenied.allowed, false);
  assert.equal(bizSignupDenied.conflictRole, 'customer');
  assert.equal(bizSignupDenied.status, 409);

  const inviteDenied = evaluateTeamInviteTarget({
    email: 'bride@gmail.com',
    userExists: true,
    labels: ['customer'],
  });
  assert.equal(inviteDenied.allowed, false);
  assert.equal(inviteDenied.conflictRole, 'customer');
  assert.equal(inviteDenied.status, 409);

  const superStaffDenied = evaluateSuperadminStaffTarget({
    email: 'melanin@studio.com',
    userExists: true,
    ownedProviderName: 'Melanin',
  });
  assert.equal(superStaffDenied.allowed, false);
  assert.equal(superStaffDenied.conflictRole, 'business_owner');
  assert.equal(superStaffDenied.status, 409);
});

test('enforces Business Team portal isolation against owners, consumers, and superadmins', () => {
  const ownerOnTeam = evaluateTeamMemberPortalAccess({
    email: 'melanin@studio.com',
    ownedProviderName: 'Melanin',
    isTeamMember: true,
  });
  assert.equal(ownerOnTeam.allowed, false);
  assert.equal(ownerOnTeam.conflictRole, 'business_owner');

  const teamAllowed = evaluateTeamMemberPortalAccess({
    email: 'artist@melanin.com',
    userExists: true,
    isTeamMember: true,
    labels: ['businessteam'],
  });
  assert.equal(teamAllowed.allowed, true);
});

test('mergePortalLabels replaces conflicting portal labels while preserving unrelated labels', () => {
  assert.deepEqual(
    mergePortalLabels(['beta', 'businessowner', 'customer'], 'customer'),
    ['beta', 'customer'],
  );
  assert.deepEqual(mergePortalLabels([], 'business_owner'), ['businessowner']);
  assert.deepEqual(mergePortalLabels(['superadmin'], 'business_team'), ['businessteam']);
});
