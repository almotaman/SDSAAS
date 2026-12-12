export type PortalAccountRole =
  | 'customer'
  | 'business_owner'
  | 'business_team'
  | 'superadmin';

export const PORTAL_LABELS: Record<PortalAccountRole, string> = {
  customer: 'customer',
  business_owner: 'businessowner',
  business_team: 'businessteam',
  superadmin: 'superadmin',
};

const ALL_PORTAL_LABEL_SET = new Set([
  'customer',
  'businessowner',
  'business_owner',
  'businessteam',
  'business_team',
  'superadmin',
]);

export interface PortalSignals {
  email: string;
  userExists?: boolean;
  isSuperadminOwner?: boolean;
  isSuperadminStaff?: boolean;
  ownedProviderName?: string | null;
  isTeamMember?: boolean;
  labels?: string[];
  prefsPortalRole?: string | null;
}

export interface PortalAccessDecision {
  allowed: boolean;
  conflictRole?: PortalAccountRole;
  providerName?: string;
  redirectTo?: string;
  status: 200 | 403 | 409;
  error?: string;
}

export function detectMetadataPortalRole(
  labels: string[] = [],
  prefsPortalRole?: string | null,
): PortalAccountRole | null {
  const normalizedLabels = labels.map((label) => label.trim().toLowerCase());
  const normalizedPref = (prefsPortalRole ?? '').trim().toLowerCase();

  if (normalizedLabels.includes('superadmin') || normalizedPref === 'superadmin') {
    return 'superadmin';
  }
  if (
    normalizedLabels.includes('businessowner') ||
    normalizedLabels.includes('business_owner') ||
    normalizedPref === 'business_owner' ||
    normalizedPref === 'businessowner'
  ) {
    return 'business_owner';
  }
  if (
    normalizedLabels.includes('businessteam') ||
    normalizedLabels.includes('business_team') ||
    normalizedPref === 'business_team' ||
    normalizedPref === 'businessteam'
  ) {
    return 'business_team';
  }
  if (normalizedLabels.includes('customer') || normalizedPref === 'customer') {
    return 'customer';
  }
  return null;
}

export function mergePortalLabels(
  existingLabels: string[] | undefined,
  targetRole: PortalAccountRole,
): string[] {
  const retained = (existingLabels ?? []).filter(
    (label) => !ALL_PORTAL_LABEL_SET.has(label.trim().toLowerCase()),
  );
  return [...retained, PORTAL_LABELS[targetRole]];
}

export function evaluateCustomerPortalAccess(
  signals: PortalSignals,
  mode: 'signin' | 'signup' | 'session',
): PortalAccessDecision {
  const metaRole = detectMetadataPortalRole(signals.labels, signals.prefsPortalRole);
  const status: 403 | 409 = mode === 'signup' ? 409 : 403;

  if (signals.isSuperadminOwner || signals.isSuperadminStaff || metaRole === 'superadmin') {
    return {
      allowed: false,
      conflictRole: 'superadmin',
      redirectTo: '/superadmin/login',
      status,
      error:
        'This email belongs to a Platform Superadmin account. Zahya Marketplace & Weddings are for consumer accounts only — sign in at /superadmin/login or use a separate personal email.',
    };
  }

  if (Boolean(signals.ownedProviderName) || metaRole === 'business_owner') {
    const storeLabel = signals.ownedProviderName ? ` (${signals.ownedProviderName})` : '';
    return {
      allowed: false,
      conflictRole: 'business_owner',
      ...(signals.ownedProviderName ? { providerName: signals.ownedProviderName } : {}),
      redirectTo: '/admin/login',
      status,
      error: `This email belongs to a Business Owner account${storeLabel}. Zahya Marketplace & Weddings are for consumers only — sign in at /admin/login or use a separate personal email.`,
    };
  }

  if (signals.isTeamMember || metaRole === 'business_team') {
    return {
      allowed: false,
      conflictRole: 'business_team',
      redirectTo: '/team/login',
      status,
      error:
        'This email belongs to a Business Team account. Zahya Marketplace & Weddings are for consumers only — sign in at /team/login or use a separate personal email.',
    };
  }

  return { allowed: true, status: 200 };
}

export function evaluateBusinessOwnerSignup(signals: PortalSignals): PortalAccessDecision {
  const metaRole = detectMetadataPortalRole(signals.labels, signals.prefsPortalRole);

  if (signals.isSuperadminOwner || signals.isSuperadminStaff || metaRole === 'superadmin') {
    return {
      allowed: false,
      conflictRole: 'superadmin',
      redirectTo: '/superadmin/login',
      status: 409,
      error: 'This email is reserved for Superadmin access. Please use a separate business email.',
    };
  }

  if (Boolean(signals.ownedProviderName) || metaRole === 'business_owner') {
    return {
      allowed: false,
      conflictRole: 'business_owner',
      ...(signals.ownedProviderName ? { providerName: signals.ownedProviderName } : {}),
      redirectTo: '/admin/login',
      status: 409,
      error: 'A business account with this email already exists. Please sign in at Business Login.',
    };
  }

  if (signals.isTeamMember || metaRole === 'business_team') {
    return {
      allowed: false,
      conflictRole: 'business_team',
      redirectTo: '/team/login',
      status: 409,
      error: 'This email belongs to a Business Team member. Please use a separate business owner email.',
    };
  }

  if (signals.userExists || metaRole === 'customer') {
    return {
      allowed: false,
      conflictRole: 'customer',
      redirectTo: '/account/login',
      status: 409,
      error:
        'This email is already registered as a Zahya Consumer / Wedding account. Please use a separate business email for your store.',
    };
  }

  return { allowed: true, status: 200 };
}

export function evaluateBusinessAdminAccess(signals: PortalSignals): PortalAccessDecision {
  const metaRole = detectMetadataPortalRole(signals.labels, signals.prefsPortalRole);

  if (metaRole === 'customer' && !signals.ownedProviderName) {
    return {
      allowed: false,
      conflictRole: 'customer',
      redirectTo: '/account',
      status: 403,
      error:
        'This is a Consumer / Wedding account. Business Owners must sign in with a store owner account or register a store at /signup.',
    };
  }

  if (!signals.ownedProviderName) {
    if (signals.isSuperadminOwner || signals.isSuperadminStaff || metaRole === 'superadmin') {
      return {
        allowed: false,
        conflictRole: 'superadmin',
        redirectTo: '/superadmin/login',
        status: 403,
        error: 'This is a Platform Superadmin account. Please sign in at /superadmin/login.',
      };
    }
    if (signals.isTeamMember || metaRole === 'business_team') {
      return {
        allowed: false,
        conflictRole: 'business_team',
        redirectTo: '/team/login',
        status: 403,
        error: 'This is a Business Team staff account. Please sign in at /team/login.',
      };
    }
    return {
      allowed: false,
      conflictRole: 'customer',
      redirectTo: '/account',
      status: 403,
      error: 'Unauthorized: no business is linked to this account.',
    };
  }

  return { allowed: true, status: 200 };
}

export function evaluateTeamInviteTarget(signals: PortalSignals): PortalAccessDecision {
  const metaRole = detectMetadataPortalRole(signals.labels, signals.prefsPortalRole);

  if (signals.isSuperadminOwner || signals.isSuperadminStaff || metaRole === 'superadmin') {
    return {
      allowed: false,
      conflictRole: 'superadmin',
      redirectTo: '/superadmin/login',
      status: 409,
      error: 'This email is reserved for Platform Superadmin access and cannot be invited as store staff.',
    };
  }

  if (Boolean(signals.ownedProviderName) || metaRole === 'business_owner') {
    return {
      allowed: false,
      conflictRole: 'business_owner',
      redirectTo: '/admin/login',
      status: 409,
      error: 'This email belongs to a Business Owner account. Team invites must use a separate staff email.',
    };
  }

  if (
    metaRole === 'customer' ||
    (signals.userExists && !signals.isTeamMember && metaRole !== 'business_team')
  ) {
    return {
      allowed: false,
      conflictRole: 'customer',
      redirectTo: '/account',
      status: 409,
      error:
        'This email is already registered as a Zahya Consumer / Wedding account. Ask your staff member for a separate work email.',
    };
  }

  return { allowed: true, status: 200 };
}

export function evaluateTeamMemberPortalAccess(signals: PortalSignals): PortalAccessDecision {
  const metaRole = detectMetadataPortalRole(signals.labels, signals.prefsPortalRole);

  if (signals.isSuperadminOwner || signals.isSuperadminStaff || metaRole === 'superadmin') {
    return {
      allowed: false,
      conflictRole: 'superadmin',
      redirectTo: '/superadmin/login',
      status: 403,
      error: 'This is a Superadmin account. Please sign in at /superadmin/login.',
    };
  }

  if (Boolean(signals.ownedProviderName) || metaRole === 'business_owner') {
    return {
      allowed: false,
      conflictRole: 'business_owner',
      redirectTo: '/admin/login',
      status: 403,
      error: 'This is a Business Owner account. Please sign in at Business Admin (/admin/login).',
    };
  }

  if (metaRole === 'customer' && !signals.isTeamMember) {
    return {
      allowed: false,
      conflictRole: 'customer',
      redirectTo: '/account',
      status: 403,
      error: 'This is a Consumer / Wedding account with no business team invitation.',
    };
  }

  if (!signals.isTeamMember) {
    return {
      allowed: false,
      status: 403,
      error: 'This email has no active team invitation or membership.',
    };
  }

  return { allowed: true, status: 200 };
}

export function evaluateSuperadminStaffTarget(signals: PortalSignals): PortalAccessDecision {
  const metaRole = detectMetadataPortalRole(signals.labels, signals.prefsPortalRole);

  if (Boolean(signals.ownedProviderName) || metaRole === 'business_owner') {
    return {
      allowed: false,
      conflictRole: 'business_owner',
      status: 409,
      error: 'This email belongs to a Business Owner account. Use a dedicated superadmin staff email.',
    };
  }

  if (signals.isTeamMember || metaRole === 'business_team') {
    return {
      allowed: false,
      conflictRole: 'business_team',
      status: 409,
      error: 'This email belongs to a Business Team account. Use a dedicated superadmin staff email.',
    };
  }

  if (
    metaRole === 'customer' ||
    (signals.userExists && !signals.isSuperadminOwner && !signals.isSuperadminStaff && metaRole !== 'superadmin')
  ) {
    return {
      allowed: false,
      conflictRole: 'customer',
      status: 409,
      error: 'This email is already registered as a Zahya Consumer / Wedding account. Use a dedicated superadmin staff email.',
    };
  }

  return { allowed: true, status: 200 };
}
