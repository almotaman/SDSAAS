import { createHmac, timingSafeEqual } from 'node:crypto';

export const SUPERADMIN_JWT_COOKIE = 'zahya_superadmin_jwt';
export const SUPERADMIN_SESSION_COOKIE = 'zahya_superadmin_session';
export const SUPERADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export interface SuperadminSessionPayload {
  email: string;
  userId: string;
  exp: number;
}

export type SuperadminRole = 'owner' | 'staff';

export interface SuperadminIdentity {
  $id: string;
  email: string;
  name?: string;
  role?: SuperadminRole;
}

export interface SuperadminAuthCandidate {
  kind: 'cookie_jwt' | 'cookie_session' | 'bearer_jwt' | 'appwrite_session';
  token: string;
}

export function parseAllowedSuperadminEmails(raw = ''): string[] {
  return raw
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .split(/[,;\r\n]+/)
    .map((entry) => entry.trim().replace(/^['"]|['"]$/g, '').toLowerCase())
    .filter(Boolean);
}

export function isAllowedSuperadminEmail(email: string, raw = ''): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const allowed = parseAllowedSuperadminEmails(raw);
  return allowed.length > 0 && allowed.includes(normalized);
}

export function extractBearerToken(authorizationHeader: string | null): string | undefined {
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorizationHeader ?? '');
  return match?.[1];
}

function signingKey(secret: string): Buffer {
  return createHmac('sha256', secret).update('zahya-superadmin-session-v1').digest();
}

export function createSuperadminSessionToken(
  payload: { email: string; userId: string },
  secret: string,
  nowMs = Date.now(),
  ttlSeconds = SUPERADMIN_SESSION_MAX_AGE_SECONDS,
): string {
  if (!secret) throw new Error('Superadmin session signing secret is required.');
  const body: SuperadminSessionPayload = {
    email: payload.email.trim().toLowerCase(),
    userId: payload.userId,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const signature = createHmac('sha256', signingKey(secret)).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySuperadminSessionToken(
  token: string | undefined,
  secret: string | undefined,
  nowMs = Date.now(),
): SuperadminSessionPayload | null {
  if (!token || !secret) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot >= token.length - 1) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = createHmac('sha256', signingKey(secret)).update(encoded).digest('base64url');
  const actualBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SuperadminSessionPayload>;
    if (
      typeof parsed.email !== 'string' ||
      !parsed.email.trim() ||
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(nowMs / 1000)) return null;
    return {
      email: parsed.email.trim().toLowerCase(),
      userId: parsed.userId,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function errorStatusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: unknown; status?: unknown };
  if (typeof value.code === 'number') return value.code;
  return typeof value.status === 'number' ? value.status : undefined;
}

export type SuperadminEmailAuthorizer =
  | string
  | ((email: string) => SuperadminRole | null | Promise<SuperadminRole | null>);

export async function resolveSuperadminAuth(
  candidates: SuperadminAuthCandidate[],
  resolveCandidate: (candidate: SuperadminAuthCandidate) => Promise<SuperadminIdentity | null>,
  allowedOrAuthorize: SuperadminEmailAuthorizer,
): Promise<SuperadminIdentity> {
  let sawForbidden = false;
  let sawUnavailable = false;

  for (const candidate of candidates) {
    if (!candidate.token) continue;
    try {
      const identity = await resolveCandidate(candidate);
      if (!identity) continue;
      const role: SuperadminRole | null =
        typeof allowedOrAuthorize === 'string'
          ? isAllowedSuperadminEmail(identity.email, allowedOrAuthorize)
            ? 'owner'
            : null
          : await allowedOrAuthorize(identity.email);
      if (role) {
        return { ...identity, role };
      }
      sawForbidden = true;
    } catch (error) {
      const status = errorStatusOf(error);
      if (status === 403) {
        sawForbidden = true;
      } else if (status !== 401) {
        sawUnavailable = true;
      }
    }
  }

  if (sawForbidden) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }
  if (sawUnavailable) {
    throw Object.assign(new Error('The sign-in service is temporarily unavailable.'), { status: 503 });
  }
  throw Object.assign(new Error('Unauthorized'), { status: 401 });
}
