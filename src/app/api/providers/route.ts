import { NextResponse } from 'next/server';
import { listActiveProviders } from '@/lib/appwriteServer';

export async function GET() {
  try {
    return NextResponse.json({ providers: await listActiveProviders() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load providers.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
