import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Booking, BookingStatus, DepositStatus, Service } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { extractInstagramSenderIdFromBookingNotes } from '@/lib/instagram';
import { notifyInstagramBookingStatusChange } from '@/lib/instagramBookingConfirmation';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { notifyTelegramBookingStatusChange } from '@/lib/telegramBookingConfirmation';
import { extractWhatsAppSenderIdFromBookingNotes } from '@/lib/whatsappCloud';
import { notifyWhatsAppBookingStatusChange } from '@/lib/whatsappBookingConfirmation';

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
    const data: Partial<Booking> = {};

    if (body.depositStatus !== undefined) {
      if (!DEPOSIT_STATUSES.includes(body.depositStatus as DepositStatus)) {
        return NextResponse.json({ error: 'Choose a valid deposit status.' }, { status: 400 });
      }
      data.depositStatus = body.depositStatus as DepositStatus;
      if (data.depositStatus === 'verified') {
        if (!existing.qrToken || existing.qrStatus !== 'active') {
          data.qrToken = crypto.randomUUID();
          data.qrStatus = 'active';
        }
        if (!(existing.aiVerificationNote ?? '').trim().startsWith('AI_APPROVED:')) {
          data.aiVerificationNote = 'MANUAL_APPROVED: Approved manually by business owner.';
        }
      } else if (data.depositStatus === 'unpaid' && existing.depositReceiptUrl) {
        data.aiVerificationNote = 'MANUAL_REJECTED: Rejected manually by business owner.';
      }
    }
    if (body.bookingStatus !== undefined) {
      if (!BOOKING_STATUSES.includes(body.bookingStatus as BookingStatus)) {
        return NextResponse.json({ error: 'Choose a valid booking status.' }, { status: 400 });
      }
      data.bookingStatus = body.bookingStatus as BookingStatus;
      if (data.bookingStatus === 'confirmed' && (existing.bookingStatus !== 'confirmed' || !existing.qrToken || existing.qrStatus !== 'active')) {
        data.qrToken = crypto.randomUUID();
        data.qrStatus = 'active';
      } else if (data.bookingStatus === 'checked_in') {
        data.qrStatus = 'used';
        data.qrUsedAt = new Date().toISOString();
        data.qrUsedBy = context.user.$id;
      }
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Choose a status to update.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const booking = await tablesDB.updateRow<Booking & Models.Row>({
      databaseId,
      tableId: 'bookings',
      rowId: bookingId,
      data,
    });
    let telegramWarning: string | undefined;
    const statusOrScheduleChanged = existing.bookingStatus !== booking.bookingStatus ||
      existing.bookingDate !== booking.bookingDate || existing.startTime !== booking.startTime || existing.endTime !== booking.endTime;
    const depositChanged = existing.depositStatus !== booking.depositStatus;
    const notifyTelegram = statusOrScheduleChanged && Boolean(existing.telegramChatId && context.provider.telegramBotToken);
    const notifyInstagram = (statusOrScheduleChanged || depositChanged) && Boolean(
      context.provider.instagramAccessToken?.trim() &&
      extractInstagramSenderIdFromBookingNotes(booking.notes || existing.notes),
    );
    const notifyWhatsApp = (statusOrScheduleChanged || depositChanged) && Boolean(
      context.provider.whatsappPhoneNumberId?.trim() &&
      context.provider.whatsappAccessToken?.trim() &&
      extractWhatsAppSenderIdFromBookingNotes(booking.notes || existing.notes),
    );

    if (notifyTelegram || notifyInstagram || notifyWhatsApp) {
      const publicOrigin =
        process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
        new URL(request.url).origin;
      try {
        const service = await tablesDB.getRow<Service & Models.Row>(databaseId, 'services', booking.serviceId);
        const parsed = parseBookingNotes(booking.notes, [service], booking.serviceId);
        const summaryService: Service = {
          ...service,
          title: parsed.serviceNames.join(' + ') || service.title,
        };
        if (notifyTelegram) {
          await notifyTelegramBookingStatusChange(context.provider, existing, booking, summaryService);
        }
        if (notifyInstagram) {
          await notifyInstagramBookingStatusChange(
            context.provider,
            existing,
            booking,
            summaryService,
            publicOrigin,
          );
        }
        if (notifyWhatsApp) {
          await notifyWhatsAppBookingStatusChange(
            context.provider,
            existing,
            booking,
            summaryService,
            publicOrigin,
          );
        }
      } catch (notificationError) {
        console.error('[admin-booking] Status changed but client notification failed.', {
          providerId: context.provider.$id,
          bookingId,
          previousStatus: existing.bookingStatus,
          nextStatus: booking.bookingStatus,
          error: notificationError,
        });
        telegramWarning = notifyTelegram
          ? 'Booking status saved, but client chat notification could not be sent.'
          : 'Booking status saved, but social DM/WhatsApp could not send the client notification.';
      }
    }
    return NextResponse.json({ booking, ...(telegramWarning ? { telegramWarning } : {}) });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
