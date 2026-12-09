import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { decideReceipt, type ReceiptAnalysis } from './receiptDecision.ts';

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

test('rejects only explicit non-payment evidence, recipient mismatch, or an underpayment', () => {
  assert.equal(decideReceipt({ ...completeReceipt, evidenceType: 'not_payment' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'rejected');
  assert.equal(decideReceipt({ ...completeReceipt, recipientStatus: 'mismatch' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'rejected');
  assert.equal(decideReceipt({ ...completeReceipt, extractedAmount: 399 }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'rejected');
  assert.equal(decideReceipt({ ...completeReceipt, evidenceType: 'unclear', extractedAmount: 399 }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'manual_review');
});

test('keeps duplicates, missing fields, and uncertain status in manual review', () => {
  assert.equal(decideReceipt(completeReceipt, 400, 'EGP', '2026-12-09T11:00:00.000Z', { hasConfiguredPaymentHandles: true, duplicateReference: true }).decision, 'manual_review');
  assert.equal(decideReceipt({ ...completeReceipt, recipientStatus: 'unknown' }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'manual_review');
  assert.equal(decideReceipt({ ...completeReceipt, transactionTimestamp: null }, 400, 'EGP', '2026-12-09T11:00:00.000Z').decision, 'manual_review');
});