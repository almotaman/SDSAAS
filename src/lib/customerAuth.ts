import 'server-only';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { Account, Client, Users, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_MAX_AGE_SECONDS,
  createCustomerSessionToken,
  resolveCustomerCookieDomain,
  verifyCustomerSessionToken,
} from '@/lib/customerSession';
import { evaluateCustomerPortalAccess, type PortalAccessDecision } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals } from '@/lib/portalRoles';

export interface CustomerIdentity {
  $id: string;
  email: string;
  name: string;
}

export interface CustomerAuthResolution {
  user: CustomerIdentity | null;
  conflictDecision?: PortalAccessDecision;
}

function customerSessionSecret(): string {
  return (
    process.env.CUSTOMER_SESSION_SECRET ||
    process.env.SUPERADMIN_SESSION_SECRET ||
    process.env.APPWRITE_API_KEY ||
    ''
  );
}

function customerCookieOptions(request: Request, maxAge: number) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const domain = resolveCustomerCookieDomain(host);
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
    ...(domain ? { domain } : {}),
  };
}

export function setCustomerSessionCookie(
  request: Request,
  response: NextResponse,
  identity: CustomerIdentity,
): void {
  const secret = customerSessionSecret();
  if (!secret) throw new Error('Customer session signing secret is unavailable.');
  const token = createCustomerSessionToken(
    { userId: identity.$id, email: identity.email, name: identity.name },
    secret,
  );
  response.cookies.set(
    CUSTOMER_SESSION_COOKIE,
    token,
    customerCookieOptions(request, CUSTOMER_SESSION_MAX_AGE_SECONDS),
  );
}

export function clearCustomerSessionCookie(request: Request, response: NextResponse): void {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const domain = resolveCustomerCookieDomain(host);
  response.cookies.set(CUSTOMER_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  if (domain) {
    response.cookies.set(CUSTOMER_SESSION_COOKIE, '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      domain,
      maxAge: 0,
    });
  }
}

export async function resolveCustomerAuthResult(request: Request): Promise<CustomerAuthResolution> {
  const app = getAppwriteServerServices();
  const jar = await cookies();
  const cookieToken = jar.get(CUSTOMER_SESSION_COOKIE)?.value;

  if (cookieToken) {
    const payload = verifyCustomerSessionToken(cookieToken, customerSessionSecret());
    if (!payload) {
      return { user: null };
    }
    try {
      const liveUser = await new Users(app.client).get({ userId: payload.userId });
      if (!liveUser.status) {
        return { user: null };
      }
      const signals = await inspectUserPortalSignals(app, {
        user: liveUser,
        email: liveUser.email || payload.email,
      });
      const decision = evaluateCustomerPortalAccess(signals, 'session');
      if (!decision.allowed) {
        return { user: null, conflictDecision: decision };
      }
      return {
        user: {
          $id: liveUser.$id,
          email: (liveUser.email || payload.email).trim().toLowerCase(),
          name: (liveUser.name || payload.name).trim() || 'Guest',
        },
      };
    } catch {
      return { user: null };
    }
  }

  const authHeader = request.headers.get('authorization')?.trim() || '';
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader);
  const jwt = match?.[1];
  if (!jwt) return { user: null };

  try {
    const jwtClient = new Client().setEndpoint(app.endpoint).setProject(app.projectId).setJWT(jwt);
    const user: Models.User<Models.Preferences> = await new Account(jwtClient).get();
    const signals = await inspectUserPortalSignals(app, {
      user,
      email: user.email || '',
    });
    const decision = evaluateCustomerPortalAccess(signals, 'session');
    if (!decision.allowed) {
      return { user: null, conflictDecision: decision };
    }
    return {
      user: {
        $id: user.$id,
        email: (user.email || '').trim().toLowerCase(),
        name: (user.name || '').trim() || 'Guest',
      },
    };
  } catch {
    return { user: null };
  }
}

export async function getOptionalCustomerUser(request: Request): Promise<CustomerIdentity | null> {
  const result = await resolveCustomerAuthResult(request);
  return result.user;
}

export async function requireCustomerUser(request: Request): Promise<CustomerIdentity> {
  const result = await resolveCustomerAuthResult(request);
  if (result.user) return result.user;
  if (result.conflictDecision) {
    throw Object.assign(
      new Error(
        result.conflictDecision.error ||
          'This account cannot access consumer or wedding features.',
      ),
      { status: 403 },
    );
  }
  throw Object.assign(new Error('Please sign in to your Zahya consumer account.'), {
    status: 401,
  });
}
