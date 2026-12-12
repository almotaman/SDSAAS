import { createHmac, timingSafeEqual } from 'node:crypto';

export const CUSTOMER_SESSION_COOKIE = 'zahya_customer_session';
export const CUSTOMER_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface CustomerSessionPayload {
  userId: string;
  email: string;
  name: string;
  exp: number;
}

function signingKey(secret: string): Buffer {
  return createHmac('sha256', secret).update('zahya-customer-session-v1').digest();
}

export function createCustomerSessionToken(
  payload: { userId: string; email: string; name: string },
  secret: string,
  nowMs = Date.now(),
  ttlSeconds = CUSTOMER_SESSION_MAX_AGE_SECONDS,
): string {
  if (!secret) throw new Error('Customer session signing secret is required.');
  const body: CustomerSessionPayload = {
    userId: payload.userId,
    email: payload.email.trim().toLowerCase(),
    name: payload.name.trim() || payload.email.trim().split('@')[0] || 'Zahya Guest',
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const signature = createHmac('sha256', signingKey(secret)).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyCustomerSessionToken(
  token: string | undefined,
  secret: string | undefined,
  nowMs = Date.now(),
): CustomerSessionPayload | null {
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
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<CustomerSessionPayload>;
    if (
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.email !== 'string' ||
      !parsed.email.trim() ||
      typeof parsed.name !== 'string' ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(nowMs / 1000)) return null;
    return {
      userId: parsed.userId,
      email: parsed.email.trim().toLowerCase(),
      name: parsed.name.trim() || parsed.email.trim().split('@')[0] || 'Zahya Guest',
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function resolveCustomerCookieDomain(hostHeader?: string | null): string | undefined {
  const host = (hostHeader ?? '').split(',')[0].trim().split(':')[0].toLowerCase();
  if (host === 'zahya.tech' || host.endsWith('.zahya.tech')) {
    return '.zahya.tech';
  }
  return undefined;
}
