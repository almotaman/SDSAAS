import { NextResponse } from 'next/server';
import { SAFE_IMAGE_MIME_SET, normalizeClaimedMime } from '@/lib/fileSecurity';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import { getSubscriptionPayment } from '@/lib/subscriptionPaymentStore';
import type { Provider } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function GET(request: Request) {
  try {
    const { services } = await requireSuperadmin(request);
    const query = new URL(request.url).searchParams;
    const paymentId = query.get('paymentId');
    let fileId: string | undefined;
    if (paymentId) {
      if (!isValidAppwriteId(paymentId)) return NextResponse.json({ error: 'Invalid payment identifier.' }, { status: 400 });
      fileId = (await getSubscriptionPayment(paymentId)).receiptFileId;
    } else {
      const providerId = query.get('providerId');
      if (!providerId || !isValidAppwriteId(providerId)) return NextResponse.json({ error: 'A valid provider is required.' }, { status: 400 });
      const provider = await services.tablesDB.getRow<Provider & Models.Row>(services.databaseId, 'providers', providerId);
      const match = provider.renewalReceiptUrl?.match(/\/files\/([^/]+)\/(?:view|download)/);
      if (!match) return NextResponse.json({ error: 'No renewal receipt is available.' }, { status: 404 });
      fileId = decodeURIComponent(match[1]);
    }
    if (!fileId || !isValidAppwriteId(fileId)) return NextResponse.json({ error: 'No receipt file is available.' }, { status: 404 });
    const [bytes, file] = await Promise.all([
      services.storage.getFileView(services.receiptsBucketId, fileId),
      services.storage.getFile(services.receiptsBucketId, fileId),
    ]);
    const mimeType = normalizeClaimedMime(file.mimeType);
    if (!(SAFE_IMAGE_MIME_SET.has(mimeType) || mimeType === 'application/pdf')) {
      return NextResponse.json({ error: 'Unsupported receipt media type.' }, { status: 415 });
    }
    return new Response(bytes, {
      headers: {
        'Content-Type': mimeType,
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden.'
        : 'Receipt unavailable.';
    return NextResponse.json({ error: message }, { status });
  }
}
