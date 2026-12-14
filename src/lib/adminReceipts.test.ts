import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReceiptDownloadFilename,
  classifyReceiptOutcome,
  resolveReceiptCurrency,
  summarizeReceipts,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './adminReceipts.ts';
import type { Provider, Service } from '../types/booking.ts';

test('classifies AI approved, manual approved, rejected, and pending review receipts accurately', () => {
  assert.equal(
    classifyReceiptOutcome({
      depositStatus: 'verified',
      aiVerificationNote: 'AI_APPROVED: Matched 500 EGP.',
      depositReceiptUrl: 'file_1',
    }),
    'ai_approved',
  );

  assert.equal(
    classifyReceiptOutcome({
      depositStatus: 'verified',
      aiVerificationNote: 'MANUAL_APPROVED: Approved manually by owner.',
      depositReceiptUrl: 'file_2',
    }),
    'manual_approved',
  );

  // Legacy manual approval after AI_REVIEW or empty note must count as manual_approved
  assert.equal(
    classifyReceiptOutcome({
      depositStatus: 'verified',
      aiVerificationNote: 'AI_REVIEW: Amount unclear.',
      depositReceiptUrl: 'file_3',
    }),
    'manual_approved',
  );

  assert.equal(
    classifyReceiptOutcome({
      depositStatus: 'unpaid',
      aiVerificationNote: 'AI_REJECTED: Screenshot mismatch.',
      depositReceiptUrl: 'file_4',
    }),
    'rejected',
  );

  assert.equal(
    classifyReceiptOutcome({
      depositStatus: 'unpaid',
      aiVerificationNote: '',
      depositReceiptUrl: 'file_5',
    }),
    'rejected',
  );

  assert.equal(
    classifyReceiptOutcome({
      depositStatus: 'pending_review',
      aiVerificationNote: 'AI_REVIEW: Pending manual check.',
      depositReceiptUrl: 'file_6',
    }),
    'pending_review',
  );
});

test('summarizes receipt outcome counts and verified totals per currency', () => {
  const stats = summarizeReceipts([
    { outcome: 'ai_approved', depositRequired: 500, currency: 'EGP' },
    { outcome: 'manual_approved', depositRequired: 25000, currency: 'SDG' },
    { outcome: 'manual_approved', depositRequired: 300, currency: 'EGP' },
    { outcome: 'rejected', depositRequired: 1000, currency: 'EGP' },
    { outcome: 'pending_review', depositRequired: 15000, currency: 'SDG' },
  ]);

  assert.deepEqual(stats, {
    total: 5,
    aiApproved: 1,
    manualApproved: 2,
    rejected: 1,
    pendingReview: 1,
    verifiedDepositByCurrency: {
      EGP: 800,
      SDG: 25000,
    },
  });
});

test('resolves currency and safe ASCII download filename for lender receipts', () => {
  const services: Service[] = [
    {
      $id: 'svc_egp',
      providerId: 'prov_1',
      title: 'Test',
      category: 'cat',
      durationMinutes: 60,
      bufferMinutes: 0,
      fullPrice: 1000,
      depositAmount: 200,
      currencyMode: 'EGP',
      imageUrl: '',
      description: '',
      isActive: true,
    },
  ];
  assert.equal(
    resolveReceiptCurrency({ serviceId: 'svc_egp', notes: '' }, services, { currencyMode: 'SDG' }),
    'EGP',
  );
  assert.equal(
    resolveReceiptCurrency(
      { serviceId: 'svc_egp', notes: 'Telegram currency: SDG\nClient notes: hello' },
      services,
      { currencyMode: 'BOTH' },
    ),
    'SDG',
  );
  assert.equal(
    buildReceiptDownloadFilename(
      { $id: 'bk1', bookingDate: '2026-12-10', depositTransactionRef: 'TX/99-8877', clientName: 'سارة' },
      'application/pdf',
    ),
    'zahya-receipt-2026-12-10-TX99-8877.pdf',
  );
});


test('resolves currency consistently for BOTH services and multi-service Service IDs notes', () => {
  const bothService = {
    $id: 'svc_both',
    currencyMode: 'BOTH',
  } as Service;
  const egpService = {
    $id: 'svc_egp_2',
    currencyMode: 'EGP',
  } as Service;
  const sdgService = {
    $id: 'svc_sdg_2',
    currencyMode: 'SDG',
  } as Service;

  assert.equal(
    resolveReceiptCurrency(
      { serviceId: 'svc_both', notes: '' },
      [bothService],
      { currencyMode: 'BOTH' } as Provider,
    ),
    'EGP',
  );

  assert.equal(
    resolveReceiptCurrency(
      { serviceId: 'svc_both', notes: '' },
      [bothService],
      { currencyMode: 'SDG' } as Provider,
    ),
    'SDG',
  );

  assert.equal(
    resolveReceiptCurrency(
      {
        serviceId: 'svc_both',
        notes: 'Services: Combo\nService IDs: svc_both, svc_egp_2\nTotal duration: 60 minutes',
      },
      [bothService, egpService],
      { currencyMode: 'BOTH' } as Provider,
    ),
    'EGP',
  );

  assert.equal(
    resolveReceiptCurrency(
      {
        serviceId: 'svc_both',
        notes: 'Services: Combo\nService IDs: svc_both, svc_sdg_2\nTotal duration: 60 minutes',
      },
      [bothService, sdgService],
      { currencyMode: 'BOTH' } as Provider,
    ),
    'SDG',
  );
});
