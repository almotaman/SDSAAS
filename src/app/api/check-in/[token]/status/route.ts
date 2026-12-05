import { NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const app = getAppwriteServerServices();
  const result = await app.tablesDB.listRows<Booking & Models.Row>(app.databaseId, 'bookings', [Query.equal('qrToken', token), Query.limit(1)]);
  const booking = result.rows[0];
  if (!booking) return NextResponse.json({ error: 'Booking pass not found.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const checkedIn = booking.qrStatus === 'used' || booking.bookingStatus === 'checked_in';
  return NextResponse.json({ status: checkedIn ? 'used' : booking.qrStatus, bookingStatus: booking.bookingStatus, qrUsedAt: booking.qrUsedAt ?? null }, { headers: { 'Cache-Control': 'no-store' } });
}
