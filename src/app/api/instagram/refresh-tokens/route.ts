import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { timingSafeEqualStrings } from '@/lib/instagram';
import { refreshProviderInstagramTokenIfNeeded } from '@/lib/instagramServer';
import { extractBearerToken } from '@/lib/superadminSession';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const expectedSecret = (process.env.CRON_SECRET ?? '').trim();
  const bearer = extractBearerToken(request.headers.get('authorization')) ?? '';
  if (!expectedSecret || !bearer || !timingSafeEqualStrings(bearer, expectedSecret)) {
    return NextResponse.json(
      { error: 'Unauthorized.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const { tablesDB, databaseId } = getAppwriteServerServices();
  const providers = await listAllRows<Provider & Models.Row>(tablesDB, databaseId, 'providers', [
    Query.isNotNull('instagramAccountId'),
  ]);

  let checked = 0;
  let refreshed = 0;
  const failures: string[] = [];

  for (const provider of providers) {
    if (!provider.instagramAccountId?.trim() || !provider.instagramAccessToken?.trim()) continue;
    checked += 1;
    try {
      const res = await refreshProviderInstagramTokenIfNeeded(provider, tablesDB, databaseId);
      if (res.refreshed) refreshed += 1;
    } catch (error) {
      failures.push(`${provider.$id}: ${error instanceof Error ? error.message : 'refresh error'}`);
    }
  }

  return NextResponse.json(
    { ok: true, checked, refreshed, failures },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}

export async function GET(request: Request) {
  return POST(request);
}
