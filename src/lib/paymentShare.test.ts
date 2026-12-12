import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PAYMENT_SHARE_TOKEN_PREFIX,
  buildPaymentShareWhatsappUrl,
  buildPublicPaymentShareUrl,
  sanitizePaymentShareToken,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './paymentShare.ts';

test('sanitizes valid and invalid payment share tokens cleanly', () => {
  const valid = `${PAYMENT_SHARE_TOKEN_PREFIX}a1b2c3d4e5f6g7h8`;
  assert.equal(sanitizePaymentShareToken(`  ${valid}  `), valid);
  assert.equal(sanitizePaymentShareToken('short'), null);
  assert.equal(sanitizePaymentShareToken('../bad/path'), null);
  assert.equal(sanitizePaymentShareToken('bad token with spaces!'), null);
  assert.equal(sanitizePaymentShareToken(undefined), null);
});

test('builds public payment share URLs and WhatsApp invite text', () => {
  const url = buildPublicPaymentShareUrl('pay_1234567890abcdef', 'https://wedding.zahya.tech/');
  assert.equal(url, 'https://wedding.zahya.tech/pay/pay_1234567890abcdef');

  const waAr = buildPaymentShareWhatsappUrl({
    shareUrl: url,
    amountText: '500 EGP',
    studioName: 'Saha Studio',
    serviceTitle: 'Bridal Makeup',
    lang: 'ar',
  });
  assert.match(waAr, /^https:\/\/wa\.me\/\?text=/);
  assert.match(decodeURIComponent(waAr), /Saha Studio/);
  assert.match(decodeURIComponent(waAr), /500 EGP/);

  const waEn = buildPaymentShareWhatsappUrl({
    shareUrl: url,
    amountText: '500 EGP',
    studioName: 'Saha Studio',
    lang: 'en',
  });
  assert.match(decodeURIComponent(waEn), /Deposit Due: 500 EGP/);
});
