import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { listSubscriptionPayments } from '@/lib/subscriptionPaymentStore';

export async function GET(request: Request) {
  try {
    await requireSuperadmin(request);
    const payments = await listSubscriptionPayments();
    return NextResponse.json({
      payments: payments.sort((left, right) => right.submittedAt.localeCompare(left.submittedAt)),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const status = (error as { status?: number })?.status || 500;
    return NextResponse.json({ error: status === 401 || status === 403 ? 'Forbidden.' : 'Subscription review is temporarily unavailable.' }, { status });
  }
}