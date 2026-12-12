import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { generatePaymentShareToken } from '@/lib/bookingReceiptAccess';
import { buildPublicPaymentShareUrl, sanitizePaymentShareToken } from '@/lib/paymentShare';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ bookingId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { bookingId } = await params;
    const booking = await requireOwnedProviderRow<Booking & Models.Row>(context, 'bookings', bookingId);
    const existingToken = sanitizePaymentShareToken(booking.paymentShareToken);
    let paymentShareToken = existingToken;

    if (!paymentShareToken) {
      paymentShareToken = generatePaymentShareToken();
      const { tablesDB, databaseId } = getAppwriteServerServices();
      await tablesDB.updateRow({
        databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: { paymentShareToken },
      });
    }

    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
      new URL(request.url).origin;

    return NextResponse.json({
      paymentShareToken,
      paymentShareUrl: buildPublicPaymentShareUrl(paymentShareToken, origin),
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
