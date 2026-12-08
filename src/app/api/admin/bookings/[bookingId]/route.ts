import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Booking, BookingStatus, DepositStatus } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { deleteBookingReceipt } from '@/lib/cleanupExpiredBookings';
import { sendTelegramBookingConfirmation } from '@/lib/telegramBookingConfirmation';

const DEPOSIT_STATUSES: DepositStatus[] = ['unpaid', 'pending_review', 'verified'];
const BOOKING_STATUSES: BookingStatus[] = ['pending', 'confirmed', 'checked_in', 'completed', 'cancelled', 'expired'];

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ bookingId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { bookingId } = await params;
    const existing = await requireOwnedProviderRow<Booking & Models.Row>(context, 'bookings', bookingId);
    const body = (await request.json()) as Record<string, unknown>;
    const data: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>> = {};

    if (body.depositStatus !== undefined) {
      if (!DEPOSIT_STATUSES.includes(body.depositStatus as DepositStatus)) {
        return NextResponse.json({ error: 'Choose a valid deposit status.' }, { status: 400 });
      }
      data.depositStatus = body.depositStatus as DepositStatus;
      if (data.depositStatus === 'verified' && (!existing.qrToken || Boolean(existing.telegramChatId))) {
        (data as Partial<Booking>).qrToken = crypto.randomUUID();
        (data as Partial<Booking>).qrStatus = 'active';
      }
    }
    if (body.bookingStatus !== undefined) {
      if (!BOOKING_STATUSES.includes(body.bookingStatus as BookingStatus)) {
        return NextResponse.json({ error: 'Choose a valid booking status.' }, { status: 400 });
      }
      data.bookingStatus = body.bookingStatus as BookingStatus;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Choose a status to update.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    if (data.bookingStatus === 'completed' || data.bookingStatus === 'cancelled') {
      await deleteBookingReceipt(existing);
      await tablesDB.deleteRow(databaseId, 'bookings', bookingId);
      return NextResponse.json({ deleted: true, bookingId });
    }
    const booking = await tablesDB.updateRow<Booking & Models.Row>({
      databaseId,
      tableId: 'bookings',
      rowId: bookingId,
      data,
    });
    let telegramWarning: string | undefined;
    if (data.depositStatus === 'verified' && existing.telegramChatId && context.provider.telegramBotToken) {
      try {
        const service = await tablesDB.getRow<import('@/types/booking').Service & Models.Row>(databaseId, 'services', booking.serviceId);
        await sendTelegramBookingConfirmation(context.provider, booking, service);
      } catch {
        telegramWarning = 'Booking approved, but Telegram could not send the pass message.';
      }
    }
    return NextResponse.json({ booking, ...(telegramWarning ? { telegramWarning } : {}) });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
