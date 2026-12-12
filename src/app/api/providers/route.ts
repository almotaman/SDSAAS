import { NextResponse } from 'next/server';
import { getCachedActiveProviders } from '@/lib/publicCache';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const providers = await getCachedActiveProviders();
    return NextResponse.json(
      { providers },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load providers.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
