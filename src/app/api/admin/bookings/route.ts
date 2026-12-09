import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { cleanupExpiredBookings } from '@/lib/cleanupExpiredBookings';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function noStore(response: Response): Response {
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  return response;
}

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    await cleanupExpiredBookings().catch(() => {
      console.warn('[adminBookings] Expired booking cleanup failed; returning the current schedule.');
    });
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const bookings = await listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
      Query.equal('providerId', provider.$id),
      Query.orderDesc('bookingDate'),
    ]);
    return noStore(NextResponse.json({ bookings }));
  } catch (error) {
    return noStore(adminErrorResponse(error));
  }
}
