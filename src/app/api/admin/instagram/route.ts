import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { refreshInstagramLongLivedToken } from '@/lib/instagramServer';
import { sanitizeAdminProvider } from '@/lib/providerPublic';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'admin-instagram-refresh',
    limit: 15,
    windowMs: 5 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { provider } = await requireAdminProvider(request);
    if (!provider.instagramAccessToken?.trim() || !provider.instagramAccountId?.trim()) {
      return NextResponse.json(
        { error: 'Connect an Instagram Professional account first.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    if (provider.instagramTokenExpiresAt?.trim() === 'never') {
      return NextResponse.json(
        { provider: sanitizeAdminProvider(provider), permanent: true },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const refreshed = await refreshInstagramLongLivedToken(provider.instagramAccessToken.trim());
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const updated = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data: {
        instagramAccessToken: refreshed.accessToken,
        instagramTokenExpiresAt: refreshed.expiresAt,
      },
    });
    revalidateProviderPublicCache(provider.slug);

    return NextResponse.json(
      { provider: sanitizeAdminProvider(updated) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'admin-instagram-disconnect',
    limit: 15,
    windowMs: 5 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { provider } = await requireAdminProvider(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const updated = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data: {
        instagramAccountId: '',
        instagramUsername: '',
        instagramAccessToken: '',
        instagramTokenExpiresAt: '',
      },
    });
    revalidateProviderPublicCache(provider.slug);

    return NextResponse.json(
      { provider: sanitizeAdminProvider(updated) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}
