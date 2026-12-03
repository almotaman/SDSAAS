import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const bookings = await listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
      Query.equal('providerId', provider.$id),
      Query.orderDesc('bookingDate'),
    ]);
    return NextResponse.json({ bookings });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
