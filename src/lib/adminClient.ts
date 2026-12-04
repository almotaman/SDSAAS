'use client';

import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';

function account(): Account {
  return new Account(getAppwriteServices().client);
}

export async function createAdminJwt(): Promise<string> {
  return (await account().createJWT({ duration: 900 })).jwt;
}

export async function signOutAdmin(): Promise<void> {
  await account().deleteSession('current');
}

export async function adminFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const jwt = await createAdminJwt();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${jwt}`);
  headers.set('Accept', 'application/json');
  if (init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...init, cache: 'no-store', headers });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error ?? 'The admin request failed.');
  }
  return payload;
}
