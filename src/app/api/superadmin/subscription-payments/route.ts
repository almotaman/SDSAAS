import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import { listSubscriptionPayments } from '@/lib/subscriptionPaymentStore';

export async function GET(request: Request) {
  try {
    await requireSuperadmin(request);
    const payments = await listSubscriptionPayments();
    return NextResponse.json({
      payments: payments.sort((left, right) => right.submittedAt.localeCompare(left.submittedAt)),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden.'
        : 'Subscription review is temporarily unavailable.';
    return NextResponse.json({ error: message }, { status });
  }
}