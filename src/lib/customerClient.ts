'use client';

import { Account, ID } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';

export interface CustomerAccountProfile {
  $id: string;
  email: string;
  name: string;
}

function getAccountClient(): Account {
  return new Account(getAppwriteServices().client);
}

export async function getCurrentCustomerSession(): Promise<CustomerAccountProfile | null> {
  try {
    const user = await getAccountClient().get();
    return {
      $id: user.$id,
      email: user.email,
      name: user.name || user.email.split('@')[0] || 'Zahya Guest',
    };
  } catch {
    return null;
  }
}

export async function createOptionalCustomerJwt(): Promise<string | null> {
  try {
    const res = await getAccountClient().createJWT({ duration: 900 });
    return res.jwt || null;
  } catch {
    return null;
  }
}

export async function signInCustomer(input: {
  email: string;
  password: string;
}): Promise<CustomerAccountProfile> {
  const account = getAccountClient();
  const cleanEmail = input.email.trim().toLowerCase();
  await account.deleteSession('current').catch(() => undefined);
  await account.createEmailPasswordSession(cleanEmail, input.password);
  const user = await account.get();
  return {
    $id: user.$id,
    email: user.email,
    name: user.name || cleanEmail.split('@')[0] || 'Zahya Guest',
  };
}

export async function signUpCustomer(input: {
  name: string;
  email: string;
  password: string;
}): Promise<CustomerAccountProfile> {
  const account = getAccountClient();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim() || cleanEmail.split('@')[0] || 'Zahya User';
  await account.deleteSession('current').catch(() => undefined);
  await account.create(ID.unique(), cleanEmail, input.password, cleanName);
  await account.createEmailPasswordSession(cleanEmail, input.password);
  const user = await account.get();
  return {
    $id: user.$id,
    email: user.email,
    name: user.name || cleanName,
  };
}

export async function signOutCustomer(): Promise<void> {
  await getAccountClient().deleteSession('current').catch(() => undefined);
}

export async function claimBookingToCustomerAccount(input: {
  bookingId: string;
  receiptAccessToken: string;
  weddingWorkspaceId?: string;
}): Promise<boolean> {
  const jwt = await createOptionalCustomerJwt();
  if (!jwt) return false;
  try {
    const response = await fetch('/api/account/bookings', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    return response.ok;
  } catch {
    return false;
  }
}
