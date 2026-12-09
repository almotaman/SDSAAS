import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { redeemBookingQr } from '@/lib/redeemBookingQr';
import type { Booking } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function normalizeQrToken(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split('/').filter(Boolean);
    const idx = segments.lastIndexOf('check-in');
    if (idx >= 0 && segments[idx + 1]) return decodeURIComponent(segments[idx + 1]);
  } catch {
    // Raw token string.
  }
  return trimmed.replace(/\/+$/, '');
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string }> },
) {
  const { providerSlug } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-redeem-qr',
    subject: providerSlug,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const initData = typeof body.initData === 'string' ? body.initData : undefined;
    const rawToken = typeof body.token === 'string' ? body.token : '';
    const token = normalizeQrToken(rawToken);
    if (!token || token.length > 128) {
      return NextResponse.json(
        { error: 'امسح كود QR صالح أو اكتبه يدوياً. / Enter or scan a valid QR pass code.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      initDataOverride: initData,
      requireUnlocked: true,
    });

    // Give a helpful explicit message if the pass belongs to a pending/unconfirmed booking.
    const app = getAppwriteServerServices();
    const matches = await app.tablesDB.listRows<Booking & Models.Row>(app.databaseId, 'bookings', [
      Query.equal('qrToken', token),
      Query.equal('providerId', actor.provider.$id),
      Query.limit(2),
    ]);
    const matched = matches.rows[0];
    if (!matched) {
      return NextResponse.json(
        { error: 'الكود ده مش موجود في الصالون ده. / QR pass not found for this studio.' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }
    if (matched.bookingStatus === 'pending') {
      return NextResponse.json(
        { error: 'الحجز ده لسه مستني التأكيد — مينفعش يتسجل دخول قبل التأكيد. / Booking is still pending confirmation.' },
        { status: 409, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const redeemedBy = actor.role === 'owner' ? `ops-owner:${actor.telegramUserId}` : `ops-staff:${actor.member.$id}`;
    const redeemed = await redeemBookingQr(token, actor.provider.$id, redeemedBy);
    return NextResponse.json(
      {
        ok: true,
        booking: {
          $id: redeemed.$id,
          clientName: redeemed.clientName,
          bookingDate: redeemed.bookingDate,
          startTime: redeemed.startTime,
          endTime: redeemed.endTime,
          bookingStatus: redeemed.bookingStatus,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    if ((error as { status?: number }).status === 409) {
      return NextResponse.json(
        { error: 'الكود ده اتسجل دخول بيه قبل كده أو غير متاح. / QR code already redeemed or inactive.' },
        { status: 409, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }
    return opsNoStoreErrorResponse(error);
  }
}
