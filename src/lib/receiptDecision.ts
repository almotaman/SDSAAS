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

export function sanitizePromptText(value: string, maxCodePoints = 500): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(cleaned);
  return chars.length <= maxCodePoints ? cleaned : chars.slice(0, maxCodePoints).join('');
}

const PROMPT_INJECTION_PATTERN = /(ignore\s+(?:all\s+|any\s+|the\s+)?previous\s+instructions|disregard\s+(?:all\s+)?instructions|system\s*prompt|developer\s*message|override\s+(?:decision|verification)|auto[\s-]?approve|mark\s+as\s+verified|\{\s*"(?:evidenceType|transferStatus|confidence|recipientStatus)")/i;

export function looksLikePromptInjection(value: string | null | undefined): boolean {
  return typeof value === 'string' && PROMPT_INJECTION_PATTERN.test(value);
}

export function sanitizeTransactionRef(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || looksLikePromptInjection(cleaned) || /[{}<>]/.test(cleaned)) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}$/.test(cleaned)) return null;
  return Array.from(cleaned).slice(0, 128).join('');
}

export function sanitizeReceiptAnalysis(analysis: ReceiptAnalysis): ReceiptAnalysis {
  const reason = sanitizePromptText(analysis.reason || '', 500);
  const transactionRef = sanitizeTransactionRef(analysis.transactionRef);
  const extractedAmount =
    typeof analysis.extractedAmount === 'number' &&
    Number.isFinite(analysis.extractedAmount) &&
    analysis.extractedAmount >= 0 &&
    analysis.extractedAmount <= 1_000_000_000
      ? analysis.extractedAmount
      : null;

  return {
    ...analysis,
    extractedAmount,
    transactionRef,
    reason,
  };
}

export function formatAiVerificationNote(decision: ReceiptDecision, note: string): string {
  const prefix = decision === 'verified'
    ? 'AI_APPROVED'
    : decision === 'rejected'
      ? 'AI_REJECTED'
      : decision === 'manual_review'
        ? 'AI_REVIEW'
        : 'AI_UNVERIFIED';
  return Array.from(`${prefix}: ${sanitizePromptText(note, 980)}`).slice(0, 1000).join('');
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
  const sanitized = sanitizeReceiptAnalysis(analysis);
  const transactionRef = sanitized.transactionRef;
  const injectionSuspected = looksLikePromptInjection(analysis.transactionRef) || looksLikePromptInjection(analysis.reason);
  const amountIsComparable = expectedAmount !== null && sanitized.extractedCurrency === currency &&
    sanitized.extractedAmount !== null;
  const isPaymentEvidence = sanitized.evidenceType === 'payment_receipt' || sanitized.evidenceType === 'wallet_notification';

  if (sanitized.evidenceType === 'not_payment') {
    return {
      decision: 'rejected',
      transactionRef,
      note: sanitized.reason || 'The image is not a payment receipt or transfer notification.',
      userMessage: 'هذه الصورة ليست إيصال دفع. من فضلك ابعت صورة واضحة لإيصال التحويل. / This image does not appear to be a payment receipt.',
    };
  }
  if (injectionSuspected) {
    return {
      decision: 'unverified',
      transactionRef: null,
      note: 'Verification output contained untrusted instruction-like content and requires manual review.',
      userMessage: 'مقدرناش نقرأ الصورة تلقائياً. جرب تبعت صورة أوضح أو كلم الصالون. / We could not read this image automatically. Please upload a clearer photo or contact the studio.',
    };
  }
  if (isPaymentEvidence && options.hasConfiguredPaymentHandles && sanitized.recipientStatus === 'mismatch') {
    return {
      decision: 'rejected',
      transactionRef,
      note: sanitized.reason || 'The transfer recipient does not match the studio payment details.',
      userMessage: 'بيانات المستلم في الإيصال لا تطابق حساب الصالون. تأكد من الحساب وحاول تاني. / The recipient does not match the studio account.',
    };
  }
  if (isPaymentEvidence && expectedAmount !== null && amountIsComparable && sanitized.extractedAmount! < expectedAmount) {
    return {
      decision: 'rejected',
      transactionRef,
      note: sanitized.reason || 'The transferred amount is less than the required deposit.',
      userMessage: 'المبلغ المحوّل أقل من العربون المطلوب. / The amount sent is less than the required deposit.',
    };
  }
  if (options.duplicateReference) {
    return {
      decision: 'unverified',
      transactionRef,
      note: 'This transaction reference has already appeared on another payment.',
      userMessage: 'رقم العملية ده اتبعت قبل كده. كلم الصالون قبل ما تحول تاني. / This receipt reference was already used. Please check with the studio first.',
    };
  }

  if (
    isPaymentEvidence &&
    expectedAmount !== null &&
    options.hasConfiguredPaymentHandles &&
    sanitized.transferStatus === 'successful' &&
    amountIsComparable &&
    sanitized.extractedAmount! >= expectedAmount &&
    sanitized.recipientStatus === 'match'
  ) {
    const transactionTime = parseTransferTimestamp(sanitized.transactionTimestamp);
    const bookingTime = Date.parse(bookingCreatedAt);
    const timestampIsAllowed = Number.isFinite(transactionTime) && (
      options.requireTimestampAfterCreatedAt === false ||
      (Number.isFinite(bookingTime) && transactionTime > bookingTime)
    );
    if (transactionRef && timestampIsAllowed && sanitized.confidence === 'high') {
      return {
        decision: 'verified',
        transactionRef,
        note: sanitized.reason || 'The transfer details were verified.',
        userMessage: 'تم التحقق من التحويل بنجاح! ✅ / Payment verified!',
      };
    }
  }

  const missingTransactionDetails = isPaymentEvidence &&
    sanitized.transferStatus !== 'failed' &&
    (!transactionRef || !Number.isFinite(parseTransferTimestamp(sanitized.transactionTimestamp)));
  if (missingTransactionDetails) {
    const note = 'A payment receipt or transfer notification was detected without a verifiable transaction ID or timestamp, so the studio owner will confirm receipt of the funds.';
    return {
      decision: 'manual_review',
      transactionRef,
      note,
      userMessage: sanitized.evidenceType === 'wallet_notification'
        ? 'وصلتنا رسالة التحويل! لأنها بدون رقم عملية أو وقت كامل، الصالون هيراجع الحساب ويأكدلك قريب. / We got your transfer message! The studio will check and confirm soon.'
        : 'وصلنا الإيصال! لأن رقم العملية أو الوقت مش واضح كامل، الصالون هيراجع الحساب ويأكدلك قريب. / We got your receipt! The studio will check and confirm soon.',
    };
  }

  return {
    decision: 'unverified',
    transactionRef,
    note: sanitized.reason || 'The payment details could not be verified from this image.',
    userMessage: sanitized.evidenceType === 'unclear'
      ? 'الصورة مش واضحة كفاية. من فضلك ابعت صورة أوضح للإيصال أو كلم الصالون. / Photo is not clear enough. Please send a clearer receipt or message the studio.'
      : 'مقدرناش نتأكد من التحويل في الصورة دي. ابعت صورة أوضح أو كلم الصالون. / Could not confirm transfer from this photo. Send a clearer photo or contact the studio.',
  };
}