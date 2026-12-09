'use client';

import { AdminRequestError, createAdminJwt } from '@/lib/adminClient';

function buildHeaders(initHeaders?: HeadersInit, body?: BodyInit | null, bearer?: string): Headers {
  const headers = new Headers(initHeaders);
  headers.set('Accept', 'application/json');
  if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

async function refreshSuperadminSessionCookie(): Promise<string | null> {
  try {
    const jwt = await createAdminJwt();
    const sessionResponse = await fetch('/api/superadmin/session', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}` },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!sessionResponse.ok) return null;
    return jwt;
  } catch {
    return null;
  }
}

/**
 * Fetches a `/api/superadmin/*` endpoint using the HttpOnly superadmin cookies first
 * so another `/admin` session in browser storage never overrides superadmin auth.
 * Falls back to refreshing via `createAdminJwt()` if the cookie is missing or expired.
 */
export async function superadminFetchResponse(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildHeaders(init.headers, init.body),
  });
  if (response.status !== 401) return response;

  const refreshedJwt = await refreshSuperadminSessionCookie();
  if (!refreshedJwt) return response;

  return fetch(path, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildHeaders(init.headers, init.body, refreshedJwt),
  });
}

export async function superadminFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await superadminFetchResponse(path, init);
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) {
    throw new AdminRequestError(
      payload.error ?? (response.status === 401 ? 'Unauthorized' : 'The superadmin request failed.'),
      response.status,
    );
  }
  return payload;
}
