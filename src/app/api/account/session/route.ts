import { NextResponse } from 'next/server';
import { Account, Client, ID, Users, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  clearCustomerSessionCookie,
  resolveCustomerAuthResult,
  setCustomerSessionCookie,
  type CustomerIdentity,
} from '@/lib/customerAuth';
import { evaluateCustomerPortalAccess } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals, tagUserPortalRole } from '@/lib/portalRoles';
import { enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

function errorCodeOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: unknown; status?: unknown };
  if (typeof value.code === 'number') return value.code;
  return typeof value.status === 'number' ? value.status : undefined;
}

function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') ?? '';
  const first = forwarded.split(',')[0]?.trim();
  return first || request.headers.get('x-real-ip')?.trim() || '';
}

export async function GET(request: Request) {
  const resolution = await resolveCustomerAuthResult(request);
  if (resolution.user) {
    return NextResponse.json({ user: resolution.user }, { headers: NO_STORE_HEADERS });
  }
  const response = NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
  if (resolution.conflictDecision) {
    clearCustomerSessionCookie(request, response);
  }
  return response;
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'customer-auth',
    limit: 25,
    windowMs: 10 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: unknown;
      name?: unknown;
      email?: unknown;
      password?: unknown;
    };

    const action = body.action === 'signup' ? 'signup' : 'signin';
    const cleanEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const cleanName =
      typeof body.name === 'string'
        ? body.name.replace(/\s+/g, ' ').trim().slice(0, 128)
        : '';

    if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    if (action === 'signup') {
      if (password.length < 8 || password.length > 128) {
        return NextResponse.json(
          { error: 'Password must be at least 8 characters long.' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      if (cleanName.length < 2) {
        return NextResponse.json(
          { error: 'Please enter your name (at least 2 characters).' },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
    } else if (!password || password.length > 128) {
      return NextResponse.json(
        { error: 'Please enter your password.' },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const app = getAppwriteServerServices();
    const users = new Users(app.client);

    if (action === 'signup') {
      const signals = await inspectUserPortalSignals(app, {
        email: cleanEmail,
        lookupUserByEmail: true,
      });
      const decision = evaluateCustomerPortalAccess(signals, 'signup');
      if (!decision.allowed) {
        return NextResponse.json(
          {
            error: decision.error,
            conflictRole: decision.conflictRole,
            providerName: decision.providerName,
            redirectTo: decision.redirectTo,
          },
          { status: 409, headers: NO_STORE_HEADERS },
        );
      }
      if (signals.userExists) {
        return NextResponse.json(
          { error: 'An account with this email already exists. Please sign in instead.' },
          { status: 409, headers: NO_STORE_HEADERS },
        );
      }

      let created: Models.User<Models.Preferences>;
      try {
        created = await users.create({
          userId: ID.unique(),
          email: cleanEmail,
          password,
          name: cleanName,
        });
      } catch (createErr) {
        if (errorCodeOf(createErr) === 409) {
          return NextResponse.json(
            { error: 'An account with this email already exists. Please sign in instead.' },
            { status: 409, headers: NO_STORE_HEADERS },
          );
        }
        throw createErr;
      }

      await tagUserPortalRole(created, 'customer', app);

      const identity: CustomerIdentity = {
        $id: created.$id,
        email: (created.email || cleanEmail).trim().toLowerCase(),
        name: (created.name || cleanName).trim() || 'Zahya Guest',
      };
      const response = NextResponse.json(
        { user: identity },
        { status: 201, headers: NO_STORE_HEADERS },
      );
      setCustomerSessionCookie(request, response, identity);
      return response;
    }

    // action === 'signin'
    const authClient = new Client()
      .setEndpoint(app.endpoint)
      .setProject(app.projectId)
      .setKey(process.env.APPWRITE_API_KEY || '');
    const clientIp = clientIpFromRequest(request);
    if (clientIp) authClient.setForwardedIP(clientIp);
    const ua = request.headers.get('user-agent')?.trim();
    if (ua) authClient.setForwardedUserAgent(ua);

    let session: Models.Session;
    try {
      session = await new Account(authClient).createEmailPasswordSession({
        email: cleanEmail,
        password,
      });
    } catch (loginErr) {
      const code = errorCodeOf(loginErr);
      if (code === 401 || code === 400 || code === 404) {
        return NextResponse.json(
          { error: 'Invalid email or password.' },
          { status: 401, headers: NO_STORE_HEADERS },
        );
      }
      if (code === 429) {
        return NextResponse.json(
          { error: 'Too many sign-in attempts. Please wait a minute and try again.' },
          { status: 429, headers: NO_STORE_HEADERS },
        );
      }
      throw loginErr;
    }

    const user = await users.get({ userId: session.userId });
    // Remove ephemeral Appwrite session so consumer sign-in never touches /admin browser cookies
    await users.deleteSession({ userId: session.userId, sessionId: session.$id }).catch(() => undefined);

    if (!user.status) {
      return NextResponse.json(
        { error: 'This account is disabled.' },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const signals = await inspectUserPortalSignals(app, {
      user,
      email: user.email || cleanEmail,
    });
    const decision = evaluateCustomerPortalAccess(signals, 'signin');
    if (!decision.allowed) {
      const blockedResponse = NextResponse.json(
        {
          error: decision.error,
          conflictRole: decision.conflictRole,
          providerName: decision.providerName,
          redirectTo: decision.redirectTo,
        },
        { status: 403, headers: NO_STORE_HEADERS },
      );
      clearCustomerSessionCookie(request, blockedResponse);
      return blockedResponse;
    }

    await tagUserPortalRole(user, 'customer', app);

    const identity: CustomerIdentity = {
      $id: user.$id,
      email: (user.email || cleanEmail).trim().toLowerCase(),
      name: (user.name || cleanEmail.split('@')[0] || 'Zahya Guest').trim(),
    };
    const response = NextResponse.json({ user: identity }, { headers: NO_STORE_HEADERS });
    setCustomerSessionCookie(request, response, identity);
    return response;
  } catch (error) {
    console.error('[api/account/session] POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Authentication failed. Please try again.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function DELETE(request: Request) {
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  clearCustomerSessionCookie(request, response);
  return response;
}
