import 'server-only';
import { Account, Client, Query, type Models } from 'node-appwrite';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  createSuperadminSessionToken,
  errorStatusOf,
  extractBearerToken,
  isAllowedSuperadminEmail,
  resolveSuperadminAuth,
  SUPERADMIN_JWT_COOKIE,
  SUPERADMIN_SESSION_COOKIE,
  SUPERADMIN_SESSION_MAX_AGE_SECONDS,
  verifySuperadminSessionToken,
  type SuperadminAuthCandidate,
  type SuperadminIdentity,
  type SuperadminRole,
} from '@/lib/superadminSession';

export const SUPERADMIN_STAFF_TABLE_ID = 'superadmin_staff';

type SuperadminStaffRow = Models.Row & {
  email: string;
  name: string;
  role?: string;
  status?: string;
};

function sessionSecret(): string {
  return process.env.SUPERADMIN_SESSION_SECRET || process.env.APPWRITE_API_KEY || '';
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export function setSuperadminCookies(
  response: NextResponse,
  { jwt, email, userId }: { jwt: string; email: string; userId: string },
): void {
  response.cookies.set(SUPERADMIN_JWT_COOKIE, jwt, cookieOptions(15 * 60));
  const secret = sessionSecret();
  if (secret) {
    const signedSession = createSuperadminSessionToken({ email, userId }, secret);
    response.cookies.set(
      SUPERADMIN_SESSION_COOKIE,
      signedSession,
      cookieOptions(SUPERADMIN_SESSION_MAX_AGE_SECONDS),
    );
  }
}

export function clearSuperadminCookies(response: NextResponse): void {
  response.cookies.set(SUPERADMIN_JWT_COOKIE, '', cookieOptions(0));
  response.cookies.set(SUPERADMIN_SESSION_COOKIE, '', cookieOptions(0));
}

async function getAppwriteUser(token: string, useSession = false): Promise<SuperadminIdentity> {
  const services = getAppwriteServerServices();
  const client = new Client().setEndpoint(services.endpoint).setProject(services.projectId);
  if (useSession) client.setSession(token);
  else client.setJWT(token);
  try {
    const user = await new Account(client).get();
    return { $id: user.$id, email: user.email, name: user.name };
  } catch (error) {
    const status = errorStatusOf(error);
    if (status === 401 || status === 403) {
      throw Object.assign(new Error(status === 401 ? 'Unauthorized' : 'Forbidden'), { status });
    }
    throw Object.assign(new Error('The sign-in service is temporarily unavailable.'), { status: 503 });
  }
}

async function resolveCandidate(candidate: SuperadminAuthCandidate): Promise<SuperadminIdentity | null> {
  if (candidate.kind === 'cookie_session') {
    const payload = verifySuperadminSessionToken(candidate.token, sessionSecret());
    if (!payload) return null;
    return { $id: payload.userId, email: payload.email };
  }
  return getAppwriteUser(candidate.token, candidate.kind === 'appwrite_session');
}

export async function authorizeSuperadminEmail(
  email: string,
  options?: { requireOwner?: boolean },
): Promise<SuperadminRole | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  if (isAllowedSuperadminEmail(normalized, process.env.SUPERADMIN_EMAILS || '')) {
    return 'owner';
  }
  if (options?.requireOwner) {
    return null;
  }

  const services = getAppwriteServerServices();
  try {
    const res = await services.tablesDB.listRows<SuperadminStaffRow>(
      services.databaseId,
      SUPERADMIN_STAFF_TABLE_ID,
      [
        Query.equal('email', normalized),
        Query.equal('status', 'active'),
        Query.limit(1),
      ],
    );
    const active = res.rows[0];
    if (active && active.status === 'active') {
      return 'staff';
    }
    return null;
  } catch (error) {
    if (errorStatusOf(error) === 404) return null;
    throw error;
  }
}

export async function requireSuperadmin(
  request: Request,
  options?: { requireOwner?: boolean },
) {
  const jar = await cookies();
  const services = getAppwriteServerServices();
  const cookieJwt = jar.get(SUPERADMIN_JWT_COOKIE)?.value;
  const cookieSession = jar.get(SUPERADMIN_SESSION_COOKIE)?.value;
  const bearerJwt = extractBearerToken(request.headers.get('authorization'));
  const appwriteSession = jar.get(`a_session_${services.projectId}`)?.value;

  const candidates: SuperadminAuthCandidate[] = [];
  if (cookieJwt) candidates.push({ kind: 'cookie_jwt', token: cookieJwt });
  if (cookieSession) candidates.push({ kind: 'cookie_session', token: cookieSession });
  if (bearerJwt) candidates.push({ kind: 'bearer_jwt', token: bearerJwt });
  if (appwriteSession) candidates.push({ kind: 'appwrite_session', token: appwriteSession });

  const user = await resolveSuperadminAuth(
    candidates,
    resolveCandidate,
    (email) => authorizeSuperadminEmail(email, options),
  );
  return { user, role: (user.role ?? 'owner') as SuperadminRole, services };
}

export async function requireSuperadminPage(): Promise<boolean> {
  const services = getAppwriteServerServices();
  const jar = await cookies();
  const cookieJwt = jar.get(SUPERADMIN_JWT_COOKIE)?.value;
  const cookieSession = jar.get(SUPERADMIN_SESSION_COOKIE)?.value;
  const appwriteSession = jar.get(`a_session_${services.projectId}`)?.value;

  const candidates: SuperadminAuthCandidate[] = [];
  if (cookieJwt) candidates.push({ kind: 'cookie_jwt', token: cookieJwt });
  if (cookieSession) candidates.push({ kind: 'cookie_session', token: cookieSession });
  if (appwriteSession) candidates.push({ kind: 'appwrite_session', token: appwriteSession });
  if (!candidates.length) return false;

  try {
    await resolveSuperadminAuth(
      candidates,
      resolveCandidate,
      (email) => authorizeSuperadminEmail(email),
    );
    return true;
  } catch (error) {
    const status = errorStatusOf(error);
    return status !== 401 && status !== 403;
  }
}

export async function verifySuperadminJwt(jwt: string): Promise<SuperadminIdentity> {
  const user = await getAppwriteUser(jwt);
  const role = await authorizeSuperadminEmail(user.email);
  if (!role) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }
  return { ...user, role };
}
