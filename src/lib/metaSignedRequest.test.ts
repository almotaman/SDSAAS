import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import {
  makeDeletionConfirmationCode,
  parseMetaSignedRequest,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './metaSignedRequest.ts';

function encodeSignedRequest(payloadObj: Record<string, unknown>, secret: string): string {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(payload, 'utf8').digest('base64url');
  return `${sig}.${payload}`;
}

test('verifies valid Meta HMAC-SHA256 signed_request payloads and rejects tampering', () => {
  const secret = 'meta_app_secret_123';
  const signed = encodeSignedRequest(
    { algorithm: 'HMAC-SHA256', user_id: '178414000111222', issued_at: 1796990000 },
    secret,
  );

  const parsed = parseMetaSignedRequest(signed, secret);
  assert.equal(parsed?.user_id, '178414000111222');

  assert.equal(parseMetaSignedRequest(signed, 'wrong_secret'), null);
  assert.equal(parseMetaSignedRequest(`${signed}a`, secret), null);

  const wrongAlg = encodeSignedRequest({ algorithm: 'MD5', user_id: '123' }, secret);
  assert.equal(parseMetaSignedRequest(wrongAlg, secret), null);

  const codeA = makeDeletionConfirmationCode('178414000111222');
  const codeB = makeDeletionConfirmationCode('178414000999888');
  assert.match(codeA, /^ZHYDEL[A-F0-9]{12}$/);
  assert.notEqual(codeA, codeB);
});
