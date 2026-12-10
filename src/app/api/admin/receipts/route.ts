import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import {
  classifyReceiptOutcome,
  resolveReceiptCurrency,
  summarizeReceipts,
  type AdminReceiptListItem,
} from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Booking, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function noStore(response: Response): Response {
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  return response;
}

export async function GET(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'admin-receipts-list',
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { provider } = await requireAdminProvider(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();

    const url = new URL(request.url);
    const requestedDays = Number(url.searchParams.get('days') || '60');
    const days = Number.isFinite(requestedDays)
      ? Math.max(7, Math.min(90, Math.trunc(requestedDays)))
      : 60;
    const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const [services, bookingRows] = await Promise.all([
      listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
        Query.equal('providerId', provider.$id),
        Query.select(['$id', 'title', 'currencyMode']),
      ]),
      listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
        Query.equal('providerId', provider.$id),
        Query.greaterThanEqual('$createdAt', cutoffIso),
        Query.orderDesc('$createdAt'),
        Query.select([
          '$id',
          '$createdAt',
          'serviceId',
          'clientName',
          'clientWhatsapp',
          'bookingDate',
          'startTime',
          'totalPrice',
          'depositRequired',
          'depositReceiptUrl',
          'depositStatus',
          'bookingStatus',
          'notes',
          'depositTransactionRef',
          'aiVerificationNote',
        ]),
      ]),
    ]);

    const receipts: AdminReceiptListItem[] = [];
    for (const booking of bookingRows) {
      if (!(booking.depositReceiptUrl ?? '').trim()) continue;
      const parsed = parseBookingNotes(booking.notes, services, booking.serviceId);
      const serviceSummary =
        parsed.serviceNames.join(' + ') ||
        services.find((s) => s.$id === booking.serviceId)?.title ||
        'Booking';

      receipts.push({
        bookingId: booking.$id,
        clientName: booking.clientName,
        clientWhatsapp: booking.clientWhatsapp,
        bookingDate: booking.bookingDate,
        startTime: booking.startTime,
        uploadedAt: booking.$createdAt ?? '',
        serviceSummary,
        depositRequired: Number(booking.depositRequired) || 0,
        totalPrice: Number(booking.totalPrice) || 0,
        currency: resolveReceiptCurrency(booking, services, provider),
        depositStatus: booking.depositStatus,
        bookingStatus: booking.bookingStatus,
        transactionRef: booking.depositTransactionRef ?? '',
        aiVerificationNote: booking.aiVerificationNote ?? '',
        outcome: classifyReceiptOutcome(booking),
      });
    }

    const stats = summarizeReceipts(receipts);
    return noStore(NextResponse.json({ days, stats, receipts }));
  } catch (error) {
    return noStore(adminErrorResponse(error));
  }
}
