import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import { listAllRows } from '@/lib/appwriteServer';
import { sanitizeSuperadminProvider } from '@/lib/providerPublic';
import type { Provider } from '@/types/booking';

export async function GET(request: Request) {
  try {
    const { services } = await requireSuperadmin(request);
    const providers = await listAllRows<Provider & Models.Row>(
      services.tablesDB,
      services.databaseId,
      'providers',
      [],
    );
    return NextResponse.json(
      { providers: providers.map(sanitizeSuperadminProvider) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden'
        : error instanceof Error
          ? error.message
          : 'Could not load providers.';
    return NextResponse.json({ error: message }, { status });
  }
}
