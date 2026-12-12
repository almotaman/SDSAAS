import { NextResponse } from 'next/server';
import { getCachedPlatformSettings } from '@/lib/publicCache';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await getCachedPlatformSettings(), {
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}
