import 'server-only';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';

const CAIRO_TIME_ZONE = 'Africa/Cairo';
const CAIRO_BOOKING_OFFSET = '+02:00';
const EXPIRY_GRACE_MS = 2 * 60 * 60 * 1000;

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 404;
}

function cairoDateString(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function getReceiptFileId(reference: string, bucketId: string, projectId: string, endpoint: string): string | null {
  const value = reference.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(value) ? value : null;
  }
  try {
    const url = new URL(value);
    if (url.origin !== new URL(endpoint).origin) return null;
    const match = /\/storage\/buckets\/([^/]+)\/files\/([^/]+)(?:\/(?:view|download|preview))?\/?$/.exec(url.pathname);
    if (!match || decodeURIComponent(match[1]) !== bucketId) return null;
    const linkedProject = url.searchParams.get('project');
    if (linkedProject && linkedProject !== projectId) return null;
    const fileId = decodeURIComponent(match[2]);
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(fileId) ? fileId : null;
  } catch {
    return null;
  }
}

export async function deleteBookingReceipt(booking: Pick<Booking, 'depositReceiptUrl'>): Promise<void> {
  if (!booking.depositReceiptUrl) return;
  const { storage, receiptsBucketId, projectId, endpoint } = getAppwriteServerServices();
  const fileId = getReceiptFileId(booking.depositReceiptUrl, receiptsBucketId, projectId, endpoint);
  if (!fileId) throw new Error('A booking has an invalid deposit receipt reference; it was not removed.');
  try {
    await storage.deleteFile(receiptsBucketId, fileId);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

export async function cleanupExpiredBookings(now = new Date()): Promise<number> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const bookings = await listAllRows<Booking & Models.Row>(
    tablesDB,
    databaseId,
    'bookings',
    [Query.lessThanEqual('bookingDate', cairoDateString(now))],
  );
  const expiryLimit = now.getTime() - EXPIRY_GRACE_MS;
  let deletedCount = 0;

  for (const booking of bookings) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(booking.bookingDate) || !/^\d{2}:\d{2}$/.test(booking.endTime)) continue;
    const scheduledEnd = Date.parse(`${booking.bookingDate}T${booking.endTime}:00${CAIRO_BOOKING_OFFSET}`);
    if (!Number.isFinite(scheduledEnd) || scheduledEnd > expiryLimit) continue;

    await deleteBookingReceipt(booking);
    try {
      await tablesDB.deleteRow(databaseId, 'bookings', booking.$id);
      deletedCount += 1;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  return deletedCount;
}
