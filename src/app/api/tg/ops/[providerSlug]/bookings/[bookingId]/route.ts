import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { extractInstagramSenderIdFromBookingNotes } from '@/lib/instagram';
import {
  notifyInstagramBookingStatusChange,
  sendInstagramReceiptRejectedNotice,
} from '@/lib/instagramBookingConfirmation';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import { sendTelegramMessage } from '@/lib/telegram';
import { notifyTelegramBookingStatusChange } from '@/lib/telegramBookingConfirmation';
import { extractWhatsAppSenderIdFromBookingNotes } from '@/lib/whatsappCloud';
import {
  notifyWhatsAppBookingStatusChange,
  sendWhatsAppReceiptRejectedNotice,
} from '@/lib/whatsappBookingConfirmation';
import type { Booking, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string; bookingId: string }> },
) {
  const { providerSlug, bookingId } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-booking-mutation',
    subject: providerSlug,
    limit: 40,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    if (!isValidAppwriteId(bookingId)) {
      return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
    }
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: true,
      requireOwner: true,
    });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');
    if (!['approve', 'reject', 'complete', 'cancel'].includes(action)) {
      return NextResponse.json({ error: 'Invalid booking action.' }, { status: 400 });
    }

    const app = getAppwriteServerServices();
    let existing: Booking & Models.Row;
    try {
      existing = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
    } catch {
      return NextResponse.json({ error: 'Booking not found.' }, { status: 404 });
    }
    if (existing.providerId !== actor.provider.$id) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 403 });
    }

    const patch: Partial<Booking> = {};
    if (action === 'approve') {
      patch.bookingStatus = 'confirmed';
      patch.depositStatus = 'verified';
      patch.qrToken = existing.qrToken || crypto.randomUUID();
      patch.qrStatus = 'active';
      if (!(existing.aiVerificationNote ?? '').trim().startsWith('AI_APPROVED:')) {
        patch.aiVerificationNote = 'MANUAL_APPROVED: Approved manually by owner via Ops Mini App.';
      }
    } else if (action === 'reject') {
      patch.bookingStatus = 'pending';
      patch.depositStatus = 'unpaid';
      patch.aiVerificationNote = 'AI_REJECTED: Rejected by studio owner via Ops Mini App.';
    } else if (action === 'complete') {
      patch.bookingStatus = 'completed';
    } else if (action === 'cancel') {
      patch.bookingStatus = 'cancelled';
    }

    const updated = await app.tablesDB.updateRow<Booking & Models.Row>({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: bookingId,
      data: patch,
    });

    const hasTelegramClient = Boolean(existing.telegramChatId && actor.provider.telegramBotToken);
    const hasInstagramClient = Boolean(
      actor.provider.instagramAccessToken?.trim() &&
      extractInstagramSenderIdFromBookingNotes(existing.notes),
    );
    const hasWhatsAppClient = Boolean(
      actor.provider.whatsappPhoneNumberId?.trim() &&
      actor.provider.whatsappAccessToken?.trim() &&
      extractWhatsAppSenderIdFromBookingNotes(existing.notes),
    );

    if (hasTelegramClient || hasInstagramClient || hasWhatsAppClient) {
      const service = await app.tablesDB
        .getRow<Service & Models.Row>(app.databaseId, 'services', existing.serviceId)
        .catch(() => null);
      const parsed = parseBookingNotes(existing.notes, service ? [service] : [], existing.serviceId);
      const summaryTitle = parsed.serviceNames.join(' + ') || service?.title || 'Appointment';

      if (action === 'reject') {
        if (hasTelegramClient) {
          await sendTelegramMessage(
            actor.provider.telegramBotToken!,
            existing.telegramChatId!,
            `أهلاً ${existing.clientName}، الصالون راجع الإيصال ومحتاج صورة أوضح لتأكيد حجز ${summaryTitle}.\nHi ${existing.clientName}, please send a clearer receipt photo to confirm ${summaryTitle}.`,
          ).catch(() => {});
        }
        if (hasInstagramClient) {
          await sendInstagramReceiptRejectedNotice(actor.provider, updated, summaryTitle).catch(() => {});
        }
        if (hasWhatsAppClient) {
          await sendWhatsAppReceiptRejectedNotice(actor.provider, updated, summaryTitle).catch(() => {});
        }
      } else {
        if (hasTelegramClient && service) {
          await notifyTelegramBookingStatusChange(actor.provider, existing, updated, {
            ...service,
            title: summaryTitle,
          }).catch(() => {});
        }
        const publicOrigin =
          process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
          new URL(request.url).origin;
        if (hasInstagramClient) {
          await notifyInstagramBookingStatusChange(
            actor.provider,
            existing,
            updated,
            { title: summaryTitle },
            publicOrigin,
          ).catch(() => {});
        }
        if (hasWhatsAppClient) {
          await notifyWhatsAppBookingStatusChange(
            actor.provider,
            existing,
            updated,
            { title: summaryTitle },
            publicOrigin,
          ).catch(() => {});
        }
      }
    }

    return NextResponse.json(
      { ok: true, bookingStatus: updated.bookingStatus, depositStatus: updated.depositStatus },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
