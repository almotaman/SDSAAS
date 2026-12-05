import 'server-only';
import { Query, type Models } from 'node-appwrite';
import type { Booking } from '@/types/booking';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';

function isStatusEnumRejection(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return normalized.includes('invalid document structure') ||
    (normalized.includes('checked_in') && (normalized.includes('enum') || normalized.includes('invalid format')));
}

export async function redeemBookingQr(token: string, providerId: string, userId: string) {
  const app = getAppwriteServerServices();
  const rows = await listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [Query.equal('qrToken', token)]);
  const booking = rows.find((row) => row.providerId === providerId);
  if (!booking || booking.qrStatus !== 'active') {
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
    if (latest.qrStatus !== 'active') throw Object.assign(new Error('QR code already redeemed'), { status: 409 });

    const checkedInAt = new Date().toISOString();
    const commonData = { qrStatus: 'used' as const, qrUsedAt: checkedInAt, qrUsedBy: userId };
    try {
      return await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: { ...commonData, bookingStatus: 'checked_in' },
      });
    } catch (error) {
      if (!isStatusEnumRejection(error)) throw error;
      return await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: { ...commonData, bookingStatus: 'completed' },
      });
    }
  } catch (error) {
    try {
      await app.tablesDB.deleteRow(app.databaseId, 'qr_redemptions', token);
    } catch {
      // Preserve the original booking update error.
    }
    throw error;
  }
}
