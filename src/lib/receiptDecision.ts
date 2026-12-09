export type ReceiptEvidenceType = 'payment_receipt' | 'wallet_notification' | 'not_payment' | 'unclear';
export type ReceiptDecision = 'verified' | 'rejected' | 'manual_review' | 'unverified';

export interface ReceiptAnalysis {
  evidenceType: ReceiptEvidenceType;
  transferStatus: 'successful' | 'failed' | 'unclear';
  extractedAmount: number | null;
  extractedCurrency: 'EGP' | 'SDG' | 'UNKNOWN';
  recipientStatus: 'match' | 'mismatch' | 'unknown';
  transactionTimestamp: string | null;
  transactionRef: string | null;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

export interface ReceiptDecisionResult {
  decision: ReceiptDecision;
  transactionRef: string | null;
  note: string;
  userMessage: string;
}

export function formatAiVerificationNote(decision: ReceiptDecision, note: string): string {
  const prefix = decision === 'verified'
    ? 'AI_APPROVED'
    : decision === 'rejected'
      ? 'AI_REJECTED'
      : decision === 'manual_review'
        ? 'AI_REVIEW'
        : 'AI_UNVERIFIED';
  return Array.from(`${prefix}: ${note}`).slice(0, 1000).join('');
}

function parseTransferTimestamp(value: string | null): number {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    return Number.NaN;
  }
  return Date.parse(value);
}

export function decideReceipt(
  analysis: ReceiptAnalysis,
  expectedAmount: number | null,
  currency: 'EGP' | 'SDG',
  bookingCreatedAt: string,
  options: {
    hasConfiguredPaymentHandles: boolean;
    duplicateReference?: boolean;
    requireTimestampAfterCreatedAt?: boolean;
  } = { hasConfiguredPaymentHandles: true },
): ReceiptDecisionResult {
  const transactionRef = analysis.transactionRef?.trim()
    ? Array.from(analysis.transactionRef.trim()).slice(0, 128).join('')
    : null;
  const amountIsComparable = expectedAmount !== null && analysis.extractedCurrency === currency &&
    typeof analysis.extractedAmount === 'number' &&
    Number.isFinite(analysis.extractedAmount) &&
    analysis.extractedAmount >= 0;
  const isPaymentEvidence = analysis.evidenceType === 'payment_receipt' || analysis.evidenceType === 'wallet_notification';

  if (analysis.evidenceType === 'not_payment') {
    return {
      decision: 'rejected',
      transactionRef,
      note: analysis.reason || 'The image is not a payment receipt or transfer notification.',
      userMessage: 'This image does not appear to be a payment receipt or transfer notification.',
    };
  }
  if (isPaymentEvidence && options.hasConfiguredPaymentHandles && analysis.recipientStatus === 'mismatch') {
    return {
      decision: 'rejected',
      transactionRef,
      note: analysis.reason || 'The transfer recipient does not match the studio payment details.',
      userMessage: 'The recipient details do not match the studio payment details.',
    };
  }
  if (isPaymentEvidence && expectedAmount !== null && amountIsComparable && analysis.extractedAmount! < expectedAmount) {
    return {
      decision: 'rejected',
      transactionRef,
      note: analysis.reason || 'The transferred amount is less than the required deposit.',
      userMessage: 'The transferred amount is below the required deposit.',
    };
  }
  if (options.duplicateReference) {
    return {
      decision: 'unverified',
      transactionRef,
      note: 'This transaction reference has already appeared on another payment.',
      userMessage: 'We could not verify this transaction reference. Please contact the studio before sending another payment.',
    };
  }

  if (
    isPaymentEvidence &&
    expectedAmount !== null &&
    options.hasConfiguredPaymentHandles &&
    analysis.transferStatus === 'successful' &&
    amountIsComparable &&
    analysis.extractedAmount! >= expectedAmount &&
    analysis.recipientStatus === 'match'
  ) {
    const transactionTime = parseTransferTimestamp(analysis.transactionTimestamp);
    const bookingTime = Date.parse(bookingCreatedAt);
    const timestampIsAllowed = Number.isFinite(transactionTime) && (
      options.requireTimestampAfterCreatedAt === false ||
      (Number.isFinite(bookingTime) && transactionTime > bookingTime)
    );
    if (transactionRef && timestampIsAllowed && analysis.confidence === 'high') {
      return {
        decision: 'verified',
        transactionRef,
        note: analysis.reason || 'The transfer details were verified.',
        userMessage: 'Your transfer details were verified.',
      };
    }
  }

  const missingTransactionDetails = isPaymentEvidence &&
    analysis.transferStatus !== 'failed' &&
    (!transactionRef || !Number.isFinite(parseTransferTimestamp(analysis.transactionTimestamp)));
  if (missingTransactionDetails) {
    const note = 'A payment receipt or transfer notification was detected without a verifiable transaction ID or timestamp, so the studio owner will confirm receipt of the funds.';
    return {
      decision: 'manual_review',
      transactionRef,
      note,
      userMessage: analysis.evidenceType === 'wallet_notification'
        ? "We received your transfer notification. Because it doesn't include a full transaction ID or timestamp, the studio owner will confirm the transfer arrived and send your confirmation shortly."
        : 'We received your payment receipt. It is missing a clear transaction ID or timestamp, so the studio owner will confirm the transfer arrived and send your confirmation shortly.',
    };
  }

  return {
    decision: 'unverified',
    transactionRef,
    note: analysis.reason || 'The payment details could not be verified from this image.',
    userMessage: analysis.evidenceType === 'unclear'
      ? 'We could not identify a clear payment receipt or transfer notification in this image. Please upload a clearer image or contact the studio for help.'
      : 'We could not verify a completed transfer from this image. Please upload a clearer receipt or contact the studio for help.',
  };
}