import { NextResponse } from 'next/server';
import { buildPublicCacheControl, getCachedActiveProviders } from '@/lib/publicCache';

export async function GET() {
  try {
    const providers = await getCachedActiveProviders();
    return NextResponse.json(
      { providers },
      { headers: { 'Cache-Control': buildPublicCacheControl(60, 300) } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load providers.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
