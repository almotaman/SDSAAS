import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ bookingId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { bookingId } = await params;
    const booking = await requireOwnedProviderRow<Booking & Models.Row>(context, 'bookings', bookingId);
    if (!booking.depositReceiptUrl) {
      return NextResponse.json({ error: 'No deposit receipt is attached.' }, { status: 404 });
    }

    const fileId = /\/files\/([^/]+)\/view(?:\?|$)/.exec(booking.depositReceiptUrl)?.[1];
    if (!fileId) {
      return NextResponse.json({ error: 'The saved receipt reference is invalid.' }, { status: 500 });
    }
    const { storage, receiptsBucketId } = getAppwriteServerServices();
    const [file, contents] = await Promise.all([
      storage.getFile(receiptsBucketId, decodeURIComponent(fileId)),
      storage.getFileView(receiptsBucketId, decodeURIComponent(fileId)),
    ]);
    return new Response(contents, {
      headers: {
        'Content-Type': file.mimeType || 'application/octet-stream',
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
