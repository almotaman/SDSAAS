import 'server-only';
import { Query, type Models } from 'node-appwrite';
import type { Booking, Provider, Service } from '@/types/booking';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { notifyInstagramBookingStatusChange } from '@/lib/instagramBookingConfirmation';
import { notifyTelegramBookingStatusChange } from '@/lib/telegramBookingConfirmation';
import { notifyWhatsAppBookingStatusChange } from '@/lib/whatsappBookingConfirmation';

function isStatusEnumRejection(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return normalized.includes('invalid document structure') ||
    (normalized.includes('checked_in') && (normalized.includes('enum') || normalized.includes('invalid format')));
}

export async function redeemBookingQr(token: string, providerId: string, userId: string) {
  const app = getAppwriteServerServices();
  const rows = (await app.tablesDB.listRows<Booking & Models.Row>(app.databaseId, 'bookings', [
    Query.equal('qrToken', token),
    Query.equal('providerId', providerId),
    Query.limit(5),
  ])).rows;
  const booking = rows.find((row) => row.providerId === providerId);
  if (!booking || booking.qrStatus !== 'active' || booking.bookingStatus !== 'confirmed') {
    throw Object.assign(new Error('QR code already redeemed'), { status: 409 });
  }

  try {
    await app.tablesDB.createRow({
      databaseId: app.databaseId,
      tableId: 'qr_redemptions',
      rowId: token,
      data: { bookingId: booking.$id, providerId, redeemedBy: userId, redeemedAt: new Date().toISOString() },
    });
  } catch {
    throw Object.assign(new Error('QR code already redeemed'), { status: 409 });
  }

  try {
    const latest = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', booking.$id);
    if (latest.qrStatus !== 'active' || latest.bookingStatus !== 'confirmed') throw Object.assign(new Error('QR code already redeemed'), { status: 409 });

    const checkedInAt = new Date().toISOString();
    const commonData = { qrStatus: 'used' as const, qrUsedAt: checkedInAt, qrUsedBy: userId };
    let checkedIn: Booking & Models.Row;
    try {
      checkedIn = await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: { ...commonData, bookingStatus: 'checked_in' },
      });
    } catch (error) {
      if (!isStatusEnumRejection(error)) throw error;
      checkedIn = await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: { ...commonData, bookingStatus: 'completed' },
      });
    }
    if (checkedIn.bookingStatus === 'checked_in') {
      try {
        const [provider, service] = await Promise.all([
          app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', providerId),
          app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', checkedIn.serviceId),
        ]);
        await notifyTelegramBookingStatusChange(provider, latest, checkedIn, service);
        await notifyInstagramBookingStatusChange(provider, latest, checkedIn, service).catch(() => {});
        await notifyWhatsAppBookingStatusChange(provider, latest, checkedIn, service).catch(() => {});
      } catch (notificationError) {
        console.error('[booking-qr] Check-in saved but Telegram notification failed.', {
          providerId,
          bookingId: checkedIn.$id,
          error: notificationError,
        });
      }
    }
    return checkedIn;
  } catch (error) {
    try {
      await app.tablesDB.deleteRow(app.databaseId, 'qr_redemptions', token);
    } catch {
      // Preserve the original booking update error.
    }
    throw error;
  }
}
