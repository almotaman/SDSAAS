import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface MetaSignedRequestPayload {
  user_id?: string;
  algorithm?: string;
  issued_at?: number;
  [key: string]: unknown;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(`${normalized}${'='.repeat(padLen)}`, 'base64');
}

export function parseMetaSignedRequest(
  signedRequest: string,
  appSecret: string | undefined,
): MetaSignedRequestPayload | null {
  if (!signedRequest || !appSecret) return null;
  const dotIdx = signedRequest.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedSig = signedRequest.slice(0, dotIdx).trim();
  const payload = signedRequest.slice(dotIdx + 1).trim();
  if (!encodedSig || !payload) return null;

  const sig = decodeBase64Url(encodedSig);
  const expectedSig = createHmac('sha256', appSecret).update(payload, 'utf8').digest();
  if (sig.length !== expectedSig.length || !timingSafeEqual(sig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(decodeBase64Url(payload).toString('utf8')) as MetaSignedRequestPayload;
    if (!parsed || typeof parsed !== 'object') return null;
    if (String(parsed.algorithm ?? '').toUpperCase() !== 'HMAC-SHA256') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function makeDeletionConfirmationCode(userId: string): string {
  const digest = createHash('sha256')
    .update(`zahya-del:${userId}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `ZHYDEL${digest}`;
}
