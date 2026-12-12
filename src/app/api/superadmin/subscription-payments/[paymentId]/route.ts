import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  buildSubscriptionApprovalProviderPatch,
  canOverrideSubscriptionPayment,
  isSubscriptionPaymentReviewable,
} from '@/lib/subscriptionPayments';
import {
  commitSubscriptionPaymentReview,
  getSubscriptionPayment,
} from '@/lib/subscriptionPaymentStore';
import type { Provider } from '@/types/booking';

export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  try {
    await requireSuperadmin(request);
    const { paymentId } = await params;
    const body = await request.json() as { action?: string; reason?: string };
    if (body.action !== 'approve' && body.action !== 'reject' && body.action !== 'override') {
      return NextResponse.json({ error: 'Choose approve, reject, or override.' }, { status: 400 });
    }
    const payment = await getSubscriptionPayment(paymentId);
    if (body.action === 'override' && !canOverrideSubscriptionPayment(payment.status, payment.reviewedAt, payment.duplicateReference)) {
      return NextResponse.json({ error: 'This payment cannot be overridden because it is already approved, processing, or has a duplicate reference.' }, { status: 409 });
    }
    if (body.action !== 'override' && !isSubscriptionPaymentReviewable(payment.status, payment.reviewedAt)) {
      return NextResponse.json({ error: 'This payment has already been processed.' }, { status: 409 });
    }
    const app = getAppwriteServerServices();
    const provider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', payment.providerId);
    const reviewedAt = new Date().toISOString();

    if (body.action === 'approve' && payment.aiDecision === 'rejected') {
      return NextResponse.json({ error: 'Use Override / Mark Verified and provide a reason to approve an AI-rejected receipt.' }, { status: 409 });
    }

    if (body.action === 'approve' || body.action === 'override') {
      if (payment.duplicateReference) {
        return NextResponse.json({ error: 'This receipt uses a transaction reference already seen on another subscription payment.' }, { status: 409 });
      }
      const overrideReason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
      if (body.action === 'override' && overrideReason.length < 4) {
        return NextResponse.json({ error: 'Enter a clear reason of at least four characters for this override.' }, { status: 400 });
      }
      const approval = buildSubscriptionApprovalProviderPatch(provider, payment.plan, new Date());
      const currentPeriodEnd = approval.activatedPeriodEnd;
      await commitSubscriptionPaymentReview(payment.$id, {
        status: 'approved',
        userMessage: body.action === 'override'
          ? 'Your receipt was reviewed and approved. Your plan is active now.'
          : 'Your receipt was approved. Your plan is active now.',
        rejectionReason: '',
        ...(body.action === 'override' ? {
          aiNote: `${payment.aiNote}\nManual override by superadmin: ${overrideReason}`.slice(-1000),
        } : {}),
        reviewedAt,
        reviewedBy: body.action === 'override' ? 'superadmin-override' : 'superadmin',
        activatedPeriodEnd: currentPeriodEnd,
      }, provider.$id, approval.providerPatch, { status: payment.status, reviewedAt: payment.reviewedAt });
      revalidateProviderPublicCache(provider.slug);
      return NextResponse.json({
        ok: true,
        status: 'approved',
        currentPeriodEnd,
        reviewedAt,
        reviewedBy: body.action === 'override' ? 'superadmin-override' : 'superadmin',
        rejectionReason: '',
      });
    }

    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (reason.length < 4) {
      return NextResponse.json({ error: 'Enter a clear rejection reason of at least four characters.' }, { status: 400 });
    }
    const restoredStatus = provider.subscriptionStatus === 'pending_renewal'
      ? (() => {
        const now = Date.now();
        const paidEnd = provider.currentPeriodEnd ? Date.parse(provider.currentPeriodEnd) : Number.NaN;
        const trialEnd = provider.trialEndsAt ? Date.parse(provider.trialEndsAt) : Number.NaN;
        if (Number.isFinite(paidEnd)) return paidEnd > now ? 'active' : 'expired';
        if (Number.isFinite(trialEnd)) return trialEnd + 86400000 > now ? 'trialing' : 'expired';
        return 'expired';
      })()
      : provider.subscriptionStatus;
    const userMessage = `Your subscription receipt was not approved: ${reason}. Please upload a clearer receipt or contact Zahya support.`;
    await commitSubscriptionPaymentReview(payment.$id, {
      status: 'rejected',
      rejectionReason: reason,
      userMessage,
      reviewedAt,
      reviewedBy: 'superadmin-rejection',
    }, provider.$id, payment.plan === 'wedding'
      ? {
          weddingPlanStatus: provider.weddingListed ? 'active' : 'expired',
          renewalReceiptUrl: '',
          renewalSubmittedAt: '',
          renewalPlan: '',
        }
      : {
          subscriptionStatus: restoredStatus,
          renewalReceiptUrl: '',
          renewalSubmittedAt: '',
          renewalPlan: '',
        }, { status: payment.status, reviewedAt: payment.reviewedAt });
    revalidateProviderPublicCache(provider.slug);
    return NextResponse.json({
      ok: true,
      status: 'rejected',
      userMessage,
      reviewedAt,
      reviewedBy: 'superadmin-rejection',
      rejectionReason: reason,
    });
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden.'
        : 'The subscription review could not be saved.';
    return NextResponse.json({ error: message }, { status });
  }
}