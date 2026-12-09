import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { decideReceipt, formatAiVerificationNote, type ReceiptAnalysis } from './receiptDecision.ts';

const completeReceipt: ReceiptAnalysis = {
  evidenceType: 'payment_receipt',
  transferStatus: 'successful',
  extractedAmount: 500,
  extractedCurrency: 'EGP',
  recipientStatus: 'match',
  transactionTimestamp: '2026-12-09T12:00:00.000Z',
  transactionRef: 'TX-123',
  confidence: 'high',
  reason: 'Transfer details are clear.',
};

test('verifies complete successful payment evidence', () => {
  assert.equal(decideReceipt(completeReceipt, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'verified');
});

test('allows complete subscription evidence whose timestamp predates upload', () => {
  const result = decideReceipt(completeReceipt, 400, 'EGP', '2026-12-09T13:00:00.000Z', {
    hasConfiguredPaymentHandles: true,
    requireTimestampAfterCreatedAt: false,
  });
  assert.equal(result.decision, 'verified');
});

test('routes wallet notifications missing an ID or timestamp to manual review', () => {
  const notification = {
    ...completeReceipt,
    evidenceType: 'wallet_notification' as const,
    transactionRef: null,
    transactionTimestamp: null,
  };
  const result = decideReceipt(notification, 400, 'EGP', '2026-12-09T11:00:00.000Z');
  assert.equal(result.decision, 'manual_review');
  assert.match(result.note, /without a verifiable transaction ID or timestamp/);
});

test('routes recognizable receipts missing a timestamp or transaction ID to manual review', () => {
  const missingTimestamp = decideReceipt({ ...completeReceipt, transactionTimestamp: null }, 400, 'EGP', '2026-12-09T11:00:00.000Z');
  const missingReference = decideReceipt({ ...completeReceipt, transactionRef: null }, 400, 'EGP', '2026-12-09T11:00:00.000Z');
  assert.equal(missingTimestamp.decision, 'manual_review');
  assert.equal(missingReference.decision, 'manual_review');
});

test('rejects explicit non-payment evidence, recipient mismatch, or a confirmed underpayment', () => {
  const nonReceipt = decideReceipt({ ...completeReceipt, evidenceType: 'not_payment', transactionRef: null }, null, 'EGP', '2026-12-09T11:00:00.000Z');
  assert.equal(nonReceipt.decision, 'rejected');
  assert.match(nonReceipt.userMessage, /does not appear to be a payment receipt/);
  assert.equal(decideReceipt({ ...completeReceipt, recipientStatus: 'mismatch' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'rejected');
  assert.equal(decideReceipt({ ...completeReceipt, extractedAmount: 399 }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'rejected');
  assert.equal(decideReceipt({ ...completeReceipt, transferStatus: 'unclear', extractedAmount: 399 }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'rejected');
  assert.equal(decideReceipt({ ...completeReceipt, evidenceType: 'unclear', extractedAmount: 399 }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'unverified');
});

test('classifies non-payment evidence even without configured prices or payment handles', () => {
  const rejected = decideReceipt({ ...completeReceipt, evidenceType: 'not_payment' }, null, 'EGP', '2026-12-09T11:00:00.000Z', {
    hasConfiguredPaymentHandles: false,
    duplicateReference: true,
  });
  assert.equal(rejected.decision, 'rejected');

  const plausibleButUnpriced = decideReceipt(completeReceipt, null, 'EGP', '2026-12-09T11:00:00.000Z', {
    hasConfiguredPaymentHandles: false,
  });
  assert.equal(plausibleButUnpriced.decision, 'unverified');
});

test('does not send failed, duplicate, or otherwise uncertain transfers to manual review', () => {
  assert.equal(decideReceipt(completeReceipt, 400, 'EGP', '2026-12-09T11:00:00.000Z', { hasConfiguredPaymentHandles: true, duplicateReference: true }).decision, 'unverified');
  assert.equal(decideReceipt({ ...completeReceipt, recipientStatus: 'unknown' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'unverified');
  assert.equal(decideReceipt({ ...completeReceipt, transferStatus: 'failed' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'unverified');
  assert.equal(decideReceipt({ ...completeReceipt, transactionTimestamp: '2026-12-09T10:00:00.000Z' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'unverified');
});

test('stores an explicit unverified prefix distinct from manual review', () => {
  assert.match(formatAiVerificationNote('unverified', 'Image could not be identified.'), /^AI_UNVERIFIED:/);
  assert.match(formatAiVerificationNote('manual_review', 'Missing transaction ID.'), /^AI_REVIEW:/);
});