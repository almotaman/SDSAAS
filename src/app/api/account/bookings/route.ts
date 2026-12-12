import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { isValidBookingReceiptAccessToken } from '@/lib/bookingReceiptAccess';
import { requireCustomerUser } from '@/lib/customerAuth';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { buildPublicPaymentShareUrl, sanitizePaymentShareToken } from '@/lib/paymentShare';
import { buildWeddingInviteUrl } from '@/lib/wedding';
import type { Booking, Provider, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface WeddingWorkspaceRow extends Models.Row {
  workspaceSlug?: string;
  brideName?: string;
  groomName?: string;
  weddingDate?: string;
  ownerUserId?: string;
  accessToken?: string;
  inviteExpiresAt?: string;
}

export async function GET(request: Request) {
  try {
    const user = await requireCustomerUser(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();

    const [bookings, workspaces] = await Promise.all([
      listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
        Query.equal('clientUserId', user.$id),
        Query.orderDesc('$createdAt'),
      ]),
      listAllRows<WeddingWorkspaceRow>(tablesDB, databaseId, 'wedding_workspaces', [
        Query.equal('ownerUserId', user.$id),
        Query.orderDesc('$createdAt'),
      ]).catch(() => [] as WeddingWorkspaceRow[]),
    ]);

    const providerIds = [...new Set(bookings.map((b) => b.providerId))];
    const providersList = providerIds.length > 0
      ? await listAllRows<Provider & Models.Row>(tablesDB, databaseId, 'providers', [])
      : [];
    const servicesList = providerIds.length > 0
      ? await listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [])
      : [];

    const providerById = new Map(providersList.map((p) => [p.$id, p]));
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
      new URL(request.url).origin;

    const enrichedBookings = bookings.map((booking) => {
      const provider = providerById.get(booking.providerId);
      const ownedServices = servicesList.filter((s) => s.providerId === booking.providerId);
      const parsed = parseBookingNotes(booking.notes, ownedServices, booking.serviceId);
      const currency = resolveReceiptCurrency(booking, ownedServices, provider ?? { currencyMode: 'SDG' });
      const shareToken = sanitizePaymentShareToken(booking.paymentShareToken);

      return {
        $id: booking.$id,
        providerId: booking.providerId,
        providerName: provider?.name ?? 'Studio',
        providerSlug: provider?.slug ?? '',
        serviceTitle: parsed.serviceNames.join(' + ') || 'Booking',
        bookingDate: booking.bookingDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        totalPrice: booking.totalPrice,
        depositRequired: booking.depositRequired,
        currency,
        depositStatus: booking.depositStatus,
        bookingStatus: booking.bookingStatus,
        qrPassUrl: booking.qrToken ? `${origin}/check-in/${encodeURIComponent(booking.qrToken)}` : '',
        paymentShareToken: shareToken ?? '',
        paymentShareUrl: shareToken ? buildPublicPaymentShareUrl(shareToken, origin) : '',
        weddingWorkspaceId: booking.weddingWorkspaceId ?? '',
      };
    });

    const enrichedWorkspaces = workspaces.map((ws) => ({
      $id: ws.$id,
      workspaceSlug: ws.workspaceSlug ?? '',
      accessToken: ws.accessToken ?? '',
      brideName: ws.brideName ?? '',
      groomName: ws.groomName ?? '',
      weddingDate: ws.weddingDate ?? '',
      inviteExpiresAt: ws.inviteExpiresAt ?? '',
      inviteUrl: ws.workspaceSlug ? buildWeddingInviteUrl(ws.workspaceSlug) : '',
    }));

    return NextResponse.json(
      { user, bookings: enrichedBookings, workspaces: enrichedWorkspaces },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not load your account.' },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomerUser(request);
    const body = (await request.json().catch(() => ({}))) as {
      bookingId?: string;
      receiptAccessToken?: string;
      weddingWorkspaceId?: string;
    };

    const bookingId = (body.bookingId ?? '').trim();
    const receiptAccessToken = (body.receiptAccessToken ?? '').trim();
    if (!bookingId || !receiptAccessToken || !isValidBookingReceiptAccessToken(bookingId, receiptAccessToken)) {
      return NextResponse.json({ error: 'Invalid booking verification token.' }, { status: 403 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const booking = await tablesDB.getRow<Booking & Models.Row>(databaseId, 'bookings', bookingId);
    const patch: Partial<Booking> = {};

    if (!booking.clientUserId) {
      patch.clientUserId = user.$id;
    } else if (booking.clientUserId !== user.$id) {
      return NextResponse.json({ error: 'This booking belongs to a different account.' }, { status: 403 });
    }

    const workspaceId = (body.weddingWorkspaceId ?? '').trim();
    if (workspaceId && workspaceId.length <= 64) {
      const ws = await tablesDB
        .getRow<WeddingWorkspaceRow>(databaseId, 'wedding_workspaces', workspaceId)
        .catch(() => null);
      if (ws && (!ws.ownerUserId || ws.ownerUserId === user.$id)) {
        patch.weddingWorkspaceId = workspaceId;
      }
    }

    if (Object.keys(patch).length > 0) {
      await tablesDB.updateRow({
        databaseId,
        tableId: 'bookings',
        rowId: bookingId,
        data: patch,
      });
    }

    return NextResponse.json({ ok: true, bookingId });
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not link booking to account.' },
      { status },
    );
  }
}
