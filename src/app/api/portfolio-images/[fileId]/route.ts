import { NextResponse } from 'next/server';
import { ImageFormat } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { SAFE_IMAGE_MIME_SET, normalizeClaimedMime } from '@/lib/fileSecurity';
import { isValidAppwriteId } from '@/lib/providerSlug';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ fileId: string }> },
) {
  try {
    const { fileId } = await params;
    if (!isValidAppwriteId(fileId)) {
      return NextResponse.json({ error: 'Invalid portfolio image identifier.' }, { status: 400 });
    }
    const { storage, portfolioBucketId } = getAppwriteServerServices();
    const file = await storage.getFile(portfolioBucketId, fileId);
    const safeMime = normalizeClaimedMime(file.mimeType);
    if (!SAFE_IMAGE_MIME_SET.has(safeMime)) {
      return NextResponse.json({ error: 'This file is not a supported portfolio image.' }, { status: 415 });
    }
    const url = new URL(request.url);
    const widthValue = url.searchParams.get('width');
    let contents: ArrayBuffer;
    let contentType = safeMime;
    if (widthValue !== null) {
      const requestedWidth = Number(widthValue);
      if (!Number.isInteger(requestedWidth) || requestedWidth < 1) {
        return NextResponse.json({ error: 'Image width must be a positive whole number.' }, { status: 400 });
      }
      const qualityValue = url.searchParams.get('quality') ?? '80';
      const requestedQuality = Number(qualityValue);
      if (!Number.isInteger(requestedQuality) || requestedQuality < 1 || requestedQuality > 100) {
        return NextResponse.json({ error: 'Image quality must be between 1 and 100.' }, { status: 400 });
      }
      contents = await storage.getFilePreview({
        bucketId: portfolioBucketId,
        fileId,
        width: Math.min(4000, requestedWidth),
        quality: requestedQuality,
        output: ImageFormat.Webp,
      });
      contentType = 'image/webp';
    } else {
      contents = await storage.getFileView(portfolioBucketId, fileId);
    }
    return new Response(contents, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load this portfolio image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
