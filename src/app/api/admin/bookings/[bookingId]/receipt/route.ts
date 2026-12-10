import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { buildReceiptDownloadFilename } from '@/lib/adminReceipts';
import { SAFE_IMAGE_MIME_SET, normalizeClaimedMime } from '@/lib/fileSecurity';
import type { Booking } from '@/types/booking';
import type { Models } from 'node-appwrite';

function getReceiptFileId(reference: string, bucketId: string, projectId: string): string | null {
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
  { params }: { params: Promise<{ bookingId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { bookingId } = await params;
    const booking = await requireOwnedProviderRow<Booking & Models.Row>(context, 'bookings', bookingId);
    if (!booking.depositReceiptUrl) {
      return NextResponse.json({ error: 'No deposit receipt is attached.' }, { status: 404 });
    }

    const { storage, receiptsBucketId, projectId } = getAppwriteServerServices();
    const fileId = getReceiptFileId(booking.depositReceiptUrl, receiptsBucketId, projectId);
    if (!fileId) {
      return NextResponse.json({ error: 'The saved receipt reference is invalid or does not belong to this project and bucket.' }, { status: 400 });
    }
    const file = await storage.getFile(receiptsBucketId, fileId);
    const mimeType = normalizeClaimedMime(file.mimeType);
    if (!(SAFE_IMAGE_MIME_SET.has(mimeType) || mimeType === 'application/pdf')) {
      return NextResponse.json({ error: 'The attached file is not a supported image or PDF receipt.' }, { status: 415 });
    }
    const downloadMode = new URL(request.url).searchParams.get('download') === '1';
    const contents = downloadMode || mimeType === 'application/pdf'
      ? await storage.getFileDownload(receiptsBucketId, fileId)
      : await storage.getFileView(receiptsBucketId, fileId);
    const filename = buildReceiptDownloadFilename(booking, mimeType);
    return new Response(contents, {
      headers: {
        'Content-Type': mimeType,
        'Content-Disposition': downloadMode ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
