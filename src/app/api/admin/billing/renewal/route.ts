import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { requireAdminProvider } from '@/lib/adminAuth';
import { createBookingProgressResponse, type ReportBookingProgress } from '@/lib/bookingProgress';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';
import { verifyDepositReceiptWithAI, type VerifiedDepositReceipt } from '@/lib/aiReceiptVerifier';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import { getPlatformSettings } from '@/lib/platformSettings';
import { enforceRateLimit } from '@/lib/rateLimit';
import { formatAiVerificationNote } from '@/lib/receiptDecision';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import {
  ALLOWED_SUBSCRIPTION_PLANS,
  buildSubscriptionApprovalProviderPatch,
  getSubscriptionPlanPrice,
  includesWeddingAddon,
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
        aiNote: payment.aiNote,
        userMessage: payment.userMessage,
        rejectionReason: payment.rejectionReason,
        reviewedAt: payment.reviewedAt,
        reviewedBy: payment.reviewedBy,
        activatedPeriodEnd: payment.activatedPeriodEnd,
      })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Billing history is temporarily unavailable. Please try again later.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'billing-renewal', limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  if (new URL(request.url).searchParams.get('progress') === '1') {
    return createBookingProgressResponse(
      (report) => processRenewalReceipt(request, report),
      {
        uncertainMessage: 'The connection ended before Billing could confirm the result. Check Billing before uploading again, or contact Zahya support if the receipt is missing.',
        useResponseErrorForServerFailures: true,
      },
    );
  }
  return processRenewalReceipt(request);
}

async function processRenewalReceipt(request: Request, report?: ReportBookingProgress): Promise<Response> {
  let receiptFileId: string | undefined;
  let paymentId: string | undefined;
  let phase: 'upload' | 'settings' | 'verification' | 'saving' | 'finalizing' = 'upload';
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
    if (!(file instanceof File) || !file.size || file.size > MAX_RECEIPT_SIZE) {
      return NextResponse.json({ error: 'Upload an image receipt up to 8 MB.' }, { status: 400 });
    }
    const imageBuffer = Buffer.from(await file.arrayBuffer());
    const mediaCheck = validateUploadedMedia(imageBuffer, file.type, {
      allowPdf: false,
      maxBytes: MAX_RECEIPT_SIZE,
    });
    if (!mediaCheck.ok) {
      return NextResponse.json({ error: 'Upload an image receipt up to 8 MB.' }, { status: 400 });
    }
    if (!ALLOWED_SUBSCRIPTION_PLANS.has(planValue)) {
      return NextResponse.json({ error: 'Choose a monthly, yearly, or wedding add-on plan.' }, { status: 400 });
    }
    const plan = planValue as SubscriptionPlan;
    const submittedAt = new Date().toISOString();
    const app = getAppwriteServerServices();
    const upload = await app.storage.createFile(
      app.receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(imageBuffer, `subscription-receipt.${mediaCheck.extension}`),
    );
    receiptFileId = upload.$id;

    report?.('verifying');
    phase = 'settings';
    const settings = await getPlatformSettings();
    const price = getSubscriptionPlanPrice(settings, plan, process.env.PLATFORM_CURRENCY);
    const handles = {
      instapay: settings.platformInstapay,
      vodafoneCash: settings.platformVodafoneCash,
      bankak: settings.platformBankak,
    };
    const analysisCurrency = price?.currency ?? (process.env.PLATFORM_CURRENCY === 'SDG' ? 'SDG' : 'EGP');
    phase = 'verification';
    const result = await verifyDepositReceiptWithAI({
      imageBuffer,
      mimeType: mediaCheck.mimeType,
      expectedAmount: price?.amount ?? null,
      currency: analysisCurrency,
      bookingCreatedAt: submittedAt,
      studioPaymentHandles: handles,
      referenceScope: 'subscription_payments',
      requireTimestampAfterCreatedAt: false,
    });

    const autoApprove = settings.autoApproveSubscriptions !== false && process.env.PLATFORM_AUTO_APPROVE_SUBSCRIPTIONS !== 'false';
    const finalStatus = subscriptionPaymentStatusFor(result, autoApprove);
    const storedStatus = autoApprove && finalStatus === 'approved' ? 'processing' : finalStatus;
    phase = 'saving';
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
      aiNote: formatAiVerificationNote(result.decision, result.note),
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
    phase = 'finalizing';
    let updatedProvider: Provider & Models.Row;
    let status = finalStatus;
    let periodEnd = '';
    if (finalStatus === 'approved') {
      const approval = buildSubscriptionApprovalProviderPatch(provider, plan, new Date());
      periodEnd = approval.activatedPeriodEnd;
      try {
        await commitSubscriptionPaymentReview(payment.$id, {
          status: 'approved',
          userMessage: publicStatusMessage(result, 'approved', periodEnd),
          reviewedAt: new Date().toISOString(),
          reviewedBy: 'platform-auto-approval',
          activatedPeriodEnd: periodEnd,
        }, provider.$id, approval.providerPatch, { status: payment.status, reviewedAt: payment.reviewedAt });
        updatedProvider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', provider.$id);
      } catch {
        const latestPayment = await getSubscriptionPayment(payment.$id).catch(() => null);
        if (latestPayment?.status === 'approved') {
          status = 'approved';
          periodEnd = latestPayment.activatedPeriodEnd;
          updatedProvider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', provider.$id);
        } else if (latestPayment && latestPayment.status !== 'processing') {
          throw new Error('The subscription payment changed during activation and needs a fresh review.');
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
        data: needsReview
          ? {
              renewalReceiptUrl: '',
              renewalSubmittedAt: submittedAt,
              renewalPlan: plan,
              ...(includesWeddingAddon(plan) ? { weddingPlanStatus: 'pending_review' } : {}),
            }
          : {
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
    if (status === 'approved') {
      revalidateProviderPublicCache(provider.slug);
    }
    return NextResponse.json({
      provider: updatedProvider,
      payment: {
        $id: finalPayment.$id,
        plan: finalPayment.plan,
        priceAmount: finalPayment.priceAmount,
        currency: finalPayment.currency,
        submittedAt: finalPayment.submittedAt,
        status: finalPayment.status,
        aiDecision: finalPayment.aiDecision,
        userMessage: finalPayment.userMessage,
        rejectionReason: finalPayment.rejectionReason,
        reviewedAt: finalPayment.reviewedAt,
        reviewedBy: finalPayment.reviewedBy,
        activatedPeriodEnd: finalPayment.activatedPeriodEnd,
      },
    });
  } catch (error) {
    if (paymentId) {
      const savedPayment = await getSubscriptionPayment(paymentId).catch(() => null);
      if (savedPayment) {
        let currentPayment = savedPayment;
        if (savedPayment.status === 'processing') {
          currentPayment = await updateSubscriptionPayment(paymentId, {
            status: 'pending_review',
            userMessage: 'Your receipt was saved, but plan activation could not be finalized. The Zahya team will review it; please do not upload it again.',
          }).catch(() => savedPayment);
        }
        console.error('[subscriptionRenewal] Receipt was saved but final synchronization failed.', {
          paymentId,
          error: error instanceof Error ? error.message : 'unknown error',
        });
        return NextResponse.json({
          payment: {
            $id: currentPayment.$id,
            status: currentPayment.status,
            aiDecision: currentPayment.aiDecision,
            userMessage: currentPayment.userMessage,
            rejectionReason: currentPayment.rejectionReason,
            activatedPeriodEnd: currentPayment.activatedPeriodEnd,
          },
          warning: 'The receipt is saved in Billing history, but the subscription status could not be fully synchronized. Please check again shortly or contact Zahya support; do not upload it again.',
        });
      }
    }

    if (receiptFileId && !paymentId && phase !== 'saving') {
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
    const message = phase === 'upload'
      ? 'The receipt image could not be saved to secure storage. Nothing was submitted; please try again.'
      : phase === 'settings'
        ? 'Zahya payment settings could not be loaded, so no receipt record was created. Please try again shortly.'
        : phase === 'verification'
          ? 'The receipt image could not be checked, and no review record was created. Please try again or contact Zahya support.'
          : phase === 'saving'
            ? 'The receipt could not be confirmed in the Billing review queue. Check Billing before uploading again; if it is missing, contact Zahya support.'
            : 'Your receipt may be saved, but its subscription status could not be checked. Do not upload it again; check Billing or contact Zahya support.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
