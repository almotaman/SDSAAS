import { NextResponse } from 'next/server';
import { ImageFormat } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ fileId: string }> },
) {
  try {
    const { fileId } = await params;
    const { storage, portfolioBucketId } = getAppwriteServerServices();
    const file = await storage.getFile(portfolioBucketId, fileId);
    if (!file.mimeType.startsWith('image/')) {
      return NextResponse.json({ error: 'This file is not a portfolio image.' }, { status: 415 });
    }
    const url = new URL(request.url);
    const widthValue = url.searchParams.get('width');
    let contents: ArrayBuffer;
    let contentType = file.mimeType;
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
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load this portfolio image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
