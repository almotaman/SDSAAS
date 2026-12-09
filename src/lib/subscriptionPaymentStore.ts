import 'server-only';
import type { Models } from 'node-appwrite';
import { getAppwriteServerServices, ID, listAllRows, Query } from '@/lib/appwriteServer';
import type { SubscriptionPaymentStatus, SubscriptionPlan } from '@/lib/subscriptionPayments';

export const SUBSCRIPTION_PAYMENTS_TABLE = 'subscription_payments';

export interface SubscriptionPayment extends Models.Row {
  providerId: string;
  providerName: string;
  plan: SubscriptionPlan;
  priceAmount: number;
  currency: 'EGP' | 'SDG' | 'UNKNOWN';
  receiptFileId: string;
  submittedAt: string;
  status: SubscriptionPaymentStatus | 'processing';
  aiDecision: 'verified' | 'rejected' | 'manual_review' | 'unverified';
  aiNote: string;
  userMessage: string;
  extractedAmount: number | null;
  extractedCurrency: 'EGP' | 'SDG' | 'UNKNOWN';
  transactionRef: string | null;
  duplicateReference: boolean;
  recipientStatus: 'match' | 'mismatch' | 'unknown';
  evidenceType: 'payment_receipt' | 'wallet_notification' | 'not_payment' | 'unclear';
  rejectionReason: string;
  reviewedAt: string;
  reviewedBy: string;
  activatedPeriodEnd: string;
}

export async function listSubscriptionPayments(providerId?: string): Promise<SubscriptionPayment[]> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  return listAllRows<SubscriptionPayment & Models.Row>(
    tablesDB,
    databaseId,
    SUBSCRIPTION_PAYMENTS_TABLE,
    providerId ? [Query.equal('providerId', providerId)] : [],
  );
}

export async function getSubscriptionPayment(paymentId: string): Promise<SubscriptionPayment> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  return tablesDB.getRow<SubscriptionPayment & Models.Row>(databaseId, SUBSCRIPTION_PAYMENTS_TABLE, paymentId);
}

export async function createSubscriptionPayment(data: Omit<SubscriptionPayment, keyof Models.Row>): Promise<SubscriptionPayment> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  return tablesDB.createRow<SubscriptionPayment & Models.Row>({
    databaseId,
    tableId: SUBSCRIPTION_PAYMENTS_TABLE,
    rowId: ID.unique(),
    data,
    permissions: [],
  });
}

export async function updateSubscriptionPayment(
  paymentId: string,
  data: Partial<SubscriptionPayment>,
): Promise<SubscriptionPayment> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  return tablesDB.updateRow<SubscriptionPayment & Models.Row>({
    databaseId,
    tableId: SUBSCRIPTION_PAYMENTS_TABLE,
    rowId: paymentId,
    data,
  });
}

export async function commitSubscriptionPaymentReview(
  paymentId: string,
  paymentData: Partial<SubscriptionPayment>,
  providerId?: string,
  providerData?: Record<string, unknown>,
  expectedPayment?: Pick<SubscriptionPayment, 'status' | 'reviewedAt'>,
): Promise<void> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const currentPayment = await tablesDB.getRow<SubscriptionPayment & Models.Row>(
    databaseId,
    SUBSCRIPTION_PAYMENTS_TABLE,
    paymentId,
  );
  if (expectedPayment) {
    if (currentPayment.status !== expectedPayment.status || currentPayment.reviewedAt !== expectedPayment.reviewedAt) {
      throw Object.assign(new Error('This payment was updated by another reviewer. Refresh the queue before trying again.'), { status: 409 });
    }
  }
  if (paymentData.status === 'approved' && currentPayment.transactionRef?.trim()) {
    const trimmedRef = currentPayment.transactionRef.trim();
    const normalizedRef = trimmedRef.toLowerCase();
    const matchingPayments = await tablesDB.listRows<SubscriptionPayment & Models.Row>(
      databaseId,
      SUBSCRIPTION_PAYMENTS_TABLE,
      [
        Query.equal('transactionRef', trimmedRef),
        Query.select(['$id', 'transactionRef', 'status']),
        Query.limit(10),
      ],
    );
    const conflict = matchingPayments.rows.some((other) =>
      other.$id !== paymentId &&
      other.transactionRef?.trim().toLowerCase() === normalizedRef &&
      (other.status === 'approved' || other.status === 'processing'),
    );
    if (conflict) {
      throw Object.assign(
        new Error('This transaction reference has already been approved on another subscription payment.'),
        { status: 409 },
      );
    }
  }
  const transaction = await tablesDB.createTransaction();
  try {
    await tablesDB.updateRow({
      databaseId,
      tableId: SUBSCRIPTION_PAYMENTS_TABLE,
      rowId: paymentId,
      data: paymentData,
      transactionId: transaction.$id,
    });
    if (providerId && providerData) {
      await tablesDB.updateRow({
        databaseId,
        tableId: 'providers',
        rowId: providerId,
        data: providerData,
        transactionId: transaction.$id,
      });
    }
    await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
  } catch (error) {
    try {
      await tablesDB.updateTransaction({ transactionId: transaction.$id, rollback: true });
    } catch {
      // The transaction may already have been rolled back by Appwrite after a conflict.
    }
    throw error;
  }
}