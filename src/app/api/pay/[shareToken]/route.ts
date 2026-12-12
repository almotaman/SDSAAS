import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { Query, type Models } from 'node-appwrite';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { verifyAndAttachBookingReceipt } from '@/lib/bookingDepositVerification';
import { createBookingProgressResponse } from '@/lib/bookingProgress';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { sanitizePaymentShareToken } from '@/lib/paymentShare';
import { sanitizePublicProvider } from '@/lib/providerPublic';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Booking, Provider, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function noStore(response: Response): Response {
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  return response;
}

async function loadPayLinkContext(shareToken: string, publicOrigin: string) {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const found = await tablesDB.listRows<Booking & Models.Row>(databaseId, 'bookings', [
    Query.equal('paymentShareToken', shareToken),
    Query.limit(1),
  ]);
  const booking = found.rows[0];
  if (!booking) return null;

  const provider = await tablesDB
    .getRow<Provider & Models.Row>(databaseId, 'providers', booking.providerId)
    .catch(() => null);
  if (!provider) return null;

  const services = await listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
    Query.equal('providerId', provider.$id),
  ]);
  const parsed = parseBookingNotes(booking.notes, services, booking.serviceId);
  const currency = resolveReceiptCurrency(booking, services, provider);
  const serviceTitle = parsed.serviceNames.join(' + ') || 'Booking';
  const publicProvider = sanitizePublicProvider(provider);

  const isConfirmed = booking.bookingStatus === 'confirmed' || booking.bookingStatus === 'checked_in';
  const isClosed = booking.bookingStatus === 'cancelled' || booking.bookingStatus === 'expired';
  const isPaid = booking.depositStatus === 'verified' || isConfirmed;

  let qrPassUrl: string | undefined;
  let qrDataUrl: string | undefined;
  if (isConfirmed && booking.qrToken) {
    const cleanOrigin = publicOrigin.trim().replace(/\/+$/, '') || 'https://www.zahya.tech';
    qrPassUrl = `${cleanOrigin}/check-in/${encodeURIComponent(booking.qrToken)}`;
    qrDataUrl = await QRCode.toDataURL(qrPassUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#201916', light: '#ffffff' },
    });
  }

  return {
    booking,
    provider,
    payload: {
      bookingId: booking.$id,
      clientName: booking.clientName,
      serviceTitle,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      locationMode: booking.locationMode,
      totalPrice: booking.totalPrice,
      depositRequired: booking.depositRequired,
      currency,
      depositStatus: booking.depositStatus,
      bookingStatus: booking.bookingStatus,
      aiVerificationNote: booking.aiVerificationNote ?? '',
      hasReceipt: Boolean(booking.depositReceiptUrl),
      autoApproveDeposits: provider.autoApproveDeposits !== false,
      canUpload: !isPaid && !isClosed && booking.depositRequired > 0,
      provider: {
        name: publicProvider.name,
        slug: publicProvider.slug,
        logoUrl: publicProvider.logoUrl ?? '',
        accentColor: publicProvider.accentColor || '#8b5e68',
        instapayHandle: publicProvider.instapayHandle ?? '',
        vodafoneCashNumber: publicProvider.vodafoneCashNumber ?? '',
        bankakAccount: publicProvider.bankakAccount ?? '',
        whatsappNumber: publicProvider.whatsappNumber ?? '',
      },
      ...(qrPassUrl ? { qrPassUrl } : {}),
      ...(qrDataUrl ? { qrDataUrl } : {}),
    },
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ shareToken: string }> },
) {
  const limited = enforceRateLimit(request, {
    scope: 'pay-link-read',
    limit: 90,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const { shareToken: rawToken } = await params;
  const shareToken = sanitizePaymentShareToken(rawToken);
  if (!shareToken) {
    return noStore(NextResponse.json({ error: 'Payment link not found.' }, { status: 404 }));
  }

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
    new URL(request.url).origin;
  const context = await loadPayLinkContext(shareToken, origin);
  if (!context) {
    return noStore(NextResponse.json({ error: 'Payment link not found.' }, { status: 404 }));
  }

  return noStore(NextResponse.json(context.payload));
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ shareToken: string }> },
) {
  const limited = enforceRateLimit(request, {
    scope: 'pay-link-upload',
    limit: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const wantsProgress = url.searchParams.get('progress') === '1';

  const execute = async (report?: (step: 'uploading' | 'verifying' | 'finalizing') => void) => {
    try {
      const { shareToken: rawToken } = await params;
      const shareToken = sanitizePaymentShareToken(rawToken);
      if (!shareToken) {
        return noStore(NextResponse.json({ error: 'Invalid payment link.' }, { status: 404 }));
      }

      const publicOrigin =
        process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') || url.origin;
      const context = await loadPayLinkContext(shareToken, publicOrigin);
      if (!context) {
        return noStore(NextResponse.json({ error: 'Payment link not found.' }, { status: 404 }));
      }
      if (!context.payload.canUpload) {
        return noStore(
          NextResponse.json(
            {
              error:
                context.payload.depositStatus === 'verified'
                  ? 'This deposit has already been verified and confirmed.'
                  : 'This booking is no longer accepting deposit uploads.',
            },
            { status: 409 },
          ),
        );
      }

      report?.('uploading');
      const formData = await request.formData();
      const file = formData.get('receipt');
      const rawPayer = formData.get('payerName');
      const payerLabel = typeof rawPayer === 'string' ? rawPayer.trim().slice(0, 64) : '';
      if (!(file instanceof File)) {
        return noStore(NextResponse.json({ error: 'Please upload the transfer receipt screenshot or PDF.' }, { status: 400 }));
      }

      report?.('verifying');
      const result = await verifyAndAttachBookingReceipt({
        booking: context.booking,
        provider: context.provider,
        file,
        publicOrigin,
        ...(payerLabel ? { payerLabel } : {}),
      });

      report?.('finalizing');
      return noStore(
        NextResponse.json({
          depositStatus: result.booking.depositStatus,
          bookingStatus: result.booking.bookingStatus,
          receiptOutcome: result.receiptOutcome,
          verificationMessage: result.verificationMessage,
          aiVerificationNote: result.booking.aiVerificationNote ?? '',
          ...(result.qrPassUrl ? { qrPassUrl: result.qrPassUrl } : {}),
          ...(result.qrDataUrl ? { qrDataUrl: result.qrDataUrl } : {}),
        }),
      );
    } catch (error) {
      const status =
        typeof (error as { status?: unknown })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      const message = error instanceof Error ? error.message : 'Could not process the payment receipt.';
      return noStore(NextResponse.json({ error: message }, { status }));
    }
  };

  if (wantsProgress) {
    return createBookingProgressResponse((report) => execute(report), {
      useResponseErrorForServerFailures: true,
    });
  }

  return execute();
}
