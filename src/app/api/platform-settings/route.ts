import { NextResponse } from 'next/server';
import { buildPublicCacheControl, getCachedPlatformSettings } from '@/lib/publicCache';

export async function GET() {
  return NextResponse.json(await getCachedPlatformSettings(), {
    headers: { 'Cache-Control': buildPublicCacheControl(60, 300) },
  });
}
