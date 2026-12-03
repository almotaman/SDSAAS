import { NextResponse } from 'next/server';
import { getAppwriteServerServices } from '@/lib/appwriteServer';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ fileId: string }> },
) {
  try {
    const { fileId } = await params;
    const { storage, portfolioBucketId } = getAppwriteServerServices();
    const [file, contents] = await Promise.all([
      storage.getFile(portfolioBucketId, fileId),
      storage.getFileView(portfolioBucketId, fileId),
    ]);
    if (!file.mimeType.startsWith('image/')) {
      return NextResponse.json({ error: 'This file is not a portfolio image.' }, { status: 415 });
    }
    return new Response(contents, {
      headers: {
        'Content-Type': file.mimeType,
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load this portfolio image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
