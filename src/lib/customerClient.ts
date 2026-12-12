'use client';

export interface CustomerAccountProfile {
  $id: string;
  email: string;
  name: string;
}

export type PortalConflictRole =
  | 'business_owner'
  | 'business_team'
  | 'superadmin'
  | 'customer';

export class CustomerAuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly conflictRole?: PortalConflictRole,
    readonly redirectTo?: string,
    readonly providerName?: string,
  ) {
    super(message);
    this.name = 'CustomerAuthError';
  }
}

export async function getCurrentCustomerSession(): Promise<CustomerAccountProfile | null> {
  try {
    const response = await fetch('/api/account/session', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { user?: CustomerAccountProfile | null };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function signInCustomer(input: {
  email: string;
  password: string;
}): Promise<CustomerAccountProfile> {
  const response = await fetch('/api/account/session', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'signin',
      email: input.email.trim().toLowerCase(),
      password: input.password,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    user?: CustomerAccountProfile;
    error?: string;
    conflictRole?: PortalConflictRole;
    redirectTo?: string;
    providerName?: string;
  };
  if (!response.ok || !payload.user) {
    throw new CustomerAuthError(
      payload.error || 'Check your email and password and try again.',
      response.status,
      payload.conflictRole,
      payload.redirectTo,
      payload.providerName,
    );
  }
  return payload.user;
}

export async function signUpCustomer(input: {
  name: string;
  email: string;
  password: string;
}): Promise<CustomerAccountProfile> {
  const response = await fetch('/api/account/session', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'signup',
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    user?: CustomerAccountProfile;
    error?: string;
    conflictRole?: PortalConflictRole;
    redirectTo?: string;
    providerName?: string;
  };
  if (!response.ok || !payload.user) {
    throw new CustomerAuthError(
      payload.error || 'Could not create your consumer account.',
      response.status,
      payload.conflictRole,
      payload.redirectTo,
      payload.providerName,
    );
  }
  return payload.user;
}

export async function signOutCustomer(): Promise<void> {
  await fetch('/api/account/session', {
    method: 'DELETE',
    credentials: 'same-origin',
    cache: 'no-store',
  }).catch(() => undefined);
}

export async function claimBookingToCustomerAccount(input: {
  bookingId: string;
  receiptAccessToken: string;
  weddingWorkspaceId?: string;
}): Promise<boolean> {
  try {
    const response = await fetch('/api/account/bookings', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return response.ok;
  } catch {
    return false;
  }
}
