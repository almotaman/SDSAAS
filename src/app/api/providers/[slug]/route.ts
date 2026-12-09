import { NextResponse } from 'next/server';
import { findProviderBySlug, getProviderCatalog } from '@/lib/appwriteServer';
import { isValidProviderSlug } from '@/lib/providerSlug';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    if (!isValidProviderSlug(slug)) {
      return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    }
    const provider = await findProviderBySlug(slug);
    if (!provider) {
      return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    }

    return NextResponse.json(await getProviderCatalog(provider));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load this provider.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
