import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { requireAdminProvider } from '@/lib/adminAuth';
import { createBookingProgressResponse, type ReportBookingProgress } from '@/lib/bookingProgress';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';
import { verifyDepositReceiptWithAI, type VerifiedDepositReceipt } from '@/lib/aiReceiptVerifier';
import { getPlatformSettings } from '@/lib/platformSettings';
import {
  extendSubscriptionPeriod,
  getSubscriptionPlanPrice,
  subscriptionPaymentStatusFor,
  type SubscriptionPlan,
} from '@/lib/subscriptionPayments';
import {
  commitSubscriptionPaymentReview,
  createSubscriptionPayment,
  getSubscriptionPayment,
  listSubscriptionPayments,
  updateSubscriptionPayment,
} from '@/lib/subscriptionPaymentStore';
import type { Provider } from '@/types/booking';

const MAX_RECEIPT_SIZE = 8 * 1024 * 1024;

function safeReceiptResult(note: string, userMessage: string): VerifiedDepositReceipt {
  return {
    decision: 'unverified',
    transactionRef: null,
    note,
    userMessage,
    extractedAmount: null,
    extractedCurrency: 'UNKNOWN',
    transactionTimestamp: null,
    recipientStatus: 'unknown',
    evidenceType: 'unclear',
    duplicateReference: false,
  };
}

function publicStatusMessage(result: VerifiedDepositReceipt, status: string, periodEnd?: string): string {
  if (status === 'rejected') {
    const reason = result.evidenceType === 'not_payment'
      ? 'This image does not appear to show a payment receipt or transfer notification.'
      : result.recipientStatus === 'mismatch'
        ? 'The recipient details do not match Zahya’s configured payment accounts.'
        : result.userMessage.toLowerCase().includes('below the required deposit')
          ? 'The transferred amount is below the required amount for this plan.'
          : 'This receipt could not be accepted for the selected plan.';
    return `${reason} Please upload a clearer receipt to try again.`;
  }
  if (status === 'approved') {
    return `Your payment was verified and your subscription is active through ${periodEnd ? new Date(periodEnd).toLocaleDateString('en') : 'the next plan period'}.`;
  }
  if (status === 'processing') return 'Your payment passed verification. Plan activation is being finalized.';
  if (result.decision === 'verified') return 'Your receipt passed the automatic checks. The Zahya team will activate your plan after its final review.';
  if (result.decision === 'manual_review') return 'Your transfer notification was received. The Zahya team will confirm the funds before activating your plan.';
  return 'Your receipt was received and is queued for the Zahya team to review. Your plan will not activate until approval.';
}

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const payments = await listSubscriptionPayments(provider.$id);
    return NextResponse.json({
      payments: payments.sort((left, right) => right.submittedAt.localeCompare(left.submittedAt)).map((payment) => ({
        $id: payment.$id,
        plan: payment.plan,
        priceAmount: payment.priceAmount,
        currency: payment.currency,
        submittedAt: payment.submittedAt,
        status: payment.status,
        aiDecision: payment.aiDecision,
        userMessage: payment.userMessage,
        rejectionReason: payment.rejectionReason,
      })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Billing history is temporarily unavailable. Please try again later.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (new URL(request.url).searchParams.get('progress') === '1') {
    return createBookingProgressResponse(
      (report) => processRenewalReceipt(request, report),
      { uncertainMessage: 'We could not confirm whether your subscription receipt was received. Check Billing before uploading again.' },
    );
  }
  return processRenewalReceipt(request);
}

async function processRenewalReceipt(request: Request, report?: ReportBookingProgress): Promise<Response> {
  let receiptFileId: string | undefined;
  let paymentId: string | undefined;
  try {
    report?.('uploading');
    const { provider } = await requireAdminProvider(request);
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > MAX_RECEIPT_SIZE + 1024 * 1024) {
      return NextResponse.json({ error: 'The receipt image is too large.' }, { status: 413 });
    }
    const form = await request.formData();
    const file = form.get('receipt');
    const planValue = String(form.get('plan') || '');
    if (!(file instanceof File) || !file.size || file.size > MAX_RECEIPT_SIZE || !file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'Upload an image receipt up to 8 MB.' }, { status: 400 });
    }
    if (planValue !== 'monthly' && planValue !== 'yearly') {
      return NextResponse.json({ error: 'Choose a monthly or yearly plan.' }, { status: 400 });
    }
    const plan = planValue as SubscriptionPlan;
    const submittedAt = new Date().toISOString();
    const app = getAppwriteServerServices();
    const upload = await app.storage.createFile(app.receiptsBucketId, ID.unique(), file);
    receiptFileId = upload.$id;

    report?.('verifying');
    const settings = await getPlatformSettings();
    const price = getSubscriptionPlanPrice(settings, plan, process.env.PLATFORM_CURRENCY);
    const handles = {
      instapay: settings.platformInstapay,
      vodafoneCash: settings.platformVodafoneCash,
      bankak: settings.platformBankak,
    };
    const hasPlatformPaymentDetails = Object.values(handles).some((value) => Boolean(value.trim()));
    const result = price && hasPlatformPaymentDetails
      ? await verifyDepositReceiptWithAI({
        imageBuffer: Buffer.from(await file.arrayBuffer()),
        mimeType: file.type,
        expectedAmount: price.amount,
        currency: price.currency,
        bookingCreatedAt: submittedAt,
        studioPaymentHandles: handles,
        referenceScope: 'subscription_payments',
        requireTimestampAfterCreatedAt: false,
      })
      : safeReceiptResult(
        !price
          ? 'The selected subscription plan amount or EGP/SDG currency is not configured in platform settings.'
          : 'Platform payment recipient details are not configured.',
        'The receipt was received, but the platform payment details need review before it can be verified.',
      );

    const autoApprove = process.env.PLATFORM_AUTO_APPROVE_SUBSCRIPTIONS === 'true';
    const finalStatus = subscriptionPaymentStatusFor(result, autoApprove);
    const storedStatus = autoApprove && finalStatus === 'approved' ? 'processing' : finalStatus;
    const payment = await createSubscriptionPayment({
      providerId: provider.$id,
      providerName: provider.name,
      plan,
      priceAmount: price?.amount ?? 0,
      currency: price?.currency ?? 'UNKNOWN',
      receiptFileId,
      submittedAt,
      status: storedStatus,
      aiDecision: result.decision,
      aiNote: result.note,
      userMessage: publicStatusMessage(result, storedStatus),
      extractedAmount: result.extractedAmount,
      extractedCurrency: result.extractedCurrency,
      transactionRef: result.transactionRef,
      duplicateReference: result.duplicateReference,
      recipientStatus: result.recipientStatus,
      evidenceType: result.evidenceType,
      rejectionReason: result.decision === 'rejected' ? publicStatusMessage(result, 'rejected') : '',
      reviewedAt: '',
      reviewedBy: '',
      activatedPeriodEnd: '',
    });
    paymentId = payment.$id;

    report?.('finalizing');
    let updatedProvider: Provider & Models.Row;
    let status = finalStatus;
    let periodEnd = '';
    if (finalStatus === 'approved') {
      periodEnd = extendSubscriptionPeriod(provider.currentPeriodEnd, plan, new Date(), provider.trialEndsAt);
      try {
        await commitSubscriptionPaymentReview(payment.$id, {
          status: 'approved',
          userMessage: publicStatusMessage(result, 'approved', periodEnd),
          reviewedAt: new Date().toISOString(),
          reviewedBy: 'platform-auto-approval',
          activatedPeriodEnd: periodEnd,
        }, provider.$id, {
            subscriptionStatus: 'active',
            currentPeriodEnd: periodEnd,
            renewalReceiptUrl: '',
            renewalSubmittedAt: '',
            renewalPlan: '',
        });
        updatedProvider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', provider.$id);
      } catch {
        const latestPayment = await getSubscriptionPayment(payment.$id).catch(() => null);
        if (latestPayment?.status === 'approved') {
          status = 'approved';
          periodEnd = latestPayment.activatedPeriodEnd;
          updatedProvider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', provider.$id);
        } else {
          status = 'pending_review';
          periodEnd = '';
          updatedProvider = await app.tablesDB.updateRow<Provider & Models.Row>({
            databaseId: app.databaseId,
            tableId: 'providers',
            rowId: provider.$id,
            data: {
              renewalReceiptUrl: '',
              renewalSubmittedAt: submittedAt,
              renewalPlan: plan,
            },
          });
          await updateSubscriptionPayment(payment.$id, {
            status,
            userMessage: 'Your receipt was verified, but your plan update needs a final review by the Zahya team.',
          });
        }
      }
    } else {
      const needsReview = status === 'pending_review';
      updatedProvider = await app.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: needsReview ? {
          renewalReceiptUrl: '',
          renewalSubmittedAt: submittedAt,
          renewalPlan: plan,
        } : {
          renewalReceiptUrl: '',
          renewalSubmittedAt: '',
          renewalPlan: '',
        },
      });
      await updateSubscriptionPayment(payment.$id, {
        userMessage: publicStatusMessage(result, status),
      });
    }

    const finalPayment = await updateSubscriptionPayment(payment.$id, {
      status,
      ...(periodEnd ? { activatedPeriodEnd: periodEnd } : {}),
    });
    return NextResponse.json({
      provider: updatedProvider,
      payment: {
        $id: finalPayment.$id,
        status: finalPayment.status,
        aiDecision: finalPayment.aiDecision,
        userMessage: finalPayment.userMessage,
        rejectionReason: finalPayment.rejectionReason,
        activatedPeriodEnd: finalPayment.activatedPeriodEnd,
      },
    });
  } catch (error) {
    if (receiptFileId && !paymentId) {
      try {
        const app = getAppwriteServerServices();
        await app.storage.deleteFile(app.receiptsBucketId, receiptFileId);
      } catch {
        // Keep the original API failure response safe and actionable.
      }
    }
    console.error('[subscriptionRenewal] Receipt submission could not be completed.', {
      paymentId,
      error: error instanceof Error ? error.message : 'unknown error',
    });
    return NextResponse.json({ error: 'We could not submit your receipt. Please try again or contact Zahya support.' }, { status: 500 });
  }
}
