import { NextResponse } from 'next/server';
import { isValidProviderSlug } from '@/lib/providerSlug';
import { buildPublicCacheControl, getCachedProviderCatalog } from '@/lib/publicCache';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    if (!isValidProviderSlug(slug)) {
      return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    }
    const catalog = await getCachedProviderCatalog(slug);
    if (!catalog) {
      return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    }

    return NextResponse.json(catalog, {
      headers: { 'Cache-Control': buildPublicCacheControl(60, 300) },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load this provider.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
