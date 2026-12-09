import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { SAFE_IMAGE_MIME_SET, normalizeClaimedMime } from '@/lib/fileSecurity';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import { isValidAppwriteId } from '@/lib/providerSlug';
import type { Booking } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function extractReceiptFileId(reference: string, bucketId: string, projectId: string): string | null {
  const value = reference.trim();
  if (!value) return null;

  if (!/^https?:\/\//i.test(value)) {
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(value) ? value : null;
  }

  try {
    const url = new URL(value);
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

export async function GET(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string; bookingId: string }> },
) {
  try {
    const { providerSlug, bookingId } = await params;
    if (!isValidAppwriteId(bookingId)) {
      return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
    }
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: true,
      requireOwner: true,
    });

    const { tablesDB, storage, databaseId, receiptsBucketId, projectId } = getAppwriteServerServices();
    let booking: Booking & Models.Row;
    try {
      booking = await tablesDB.getRow<Booking & Models.Row>(databaseId, 'bookings', bookingId);
    } catch {
      return NextResponse.json({ error: 'Booking not found.' }, { status: 404 });
    }
    if (booking.providerId !== actor.provider.$id) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 403 });
    }
    if (!booking.depositReceiptUrl) {
      return NextResponse.json({ error: 'No receipt attached.' }, { status: 404 });
    }

    const fileId = extractReceiptFileId(booking.depositReceiptUrl, receiptsBucketId, projectId);
    if (!fileId) {
      return NextResponse.json({ error: 'Invalid receipt file reference.' }, { status: 400 });
    }
    const file = await storage.getFile(receiptsBucketId, fileId);
    const mimeType = normalizeClaimedMime(file.mimeType);
    if (!(SAFE_IMAGE_MIME_SET.has(mimeType) || mimeType === 'application/pdf')) {
      return NextResponse.json({ error: 'Unsupported receipt file type.' }, { status: 415 });
    }

    const contents = mimeType === 'application/pdf'
      ? await storage.getFileDownload(receiptsBucketId, fileId)
      : await storage.getFileView(receiptsBucketId, fileId);

    return new Response(contents, {
      headers: {
        'Content-Type': mimeType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
