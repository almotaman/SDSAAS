import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  makeDeletionConfirmationCode,
  parseMetaSignedRequest,
} from '@/lib/metaSignedRequest';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function resolvePublicOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured?.startsWith('https://')) {
    return configured.replace(/\/+$/, '');
  }
  const origin = new URL(request.url).origin;
  return origin.startsWith('http://') && !origin.includes('localhost')
    ? origin.replace(/^http:\/\//, 'https://')
    : origin;
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'meta-data-deletion',
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const appSecret =
    process.env.INSTAGRAM_APP_SECRET?.trim() ||
    process.env.WHATSAPP_APP_SECRET?.trim() ||
    undefined;

  let rawSignedRequest = '';
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('application/json')) {
    const body = (await request.json().catch(() => ({}))) as { signed_request?: unknown };
    if (typeof body.signed_request === 'string') {
      rawSignedRequest = body.signed_request.trim();
    }
  } else if (contentType.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    const field = form?.get('signed_request');
    if (typeof field === 'string') rawSignedRequest = field.trim();
  } else {
    const text = await request.text().catch(() => '');
    const params = new URLSearchParams(text);
    rawSignedRequest = params.get('signed_request')?.trim() ?? '';
  }

  const parsed = parseMetaSignedRequest(rawSignedRequest, appSecret);
  if (!parsed || typeof parsed.user_id !== 'string' || !parsed.user_id.trim()) {
    return NextResponse.json(
      { error: 'Forbidden' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const userId = parsed.user_id.trim();
  const confirmationCode = makeDeletionConfirmationCode(userId);

  try {
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const matchedProviders = await tablesDB.listRows<Provider & Models.Row>(
      databaseId,
      'providers',
      [Query.equal('instagramAccountId', userId), Query.limit(5)],
    );
    for (const provider of matchedProviders.rows) {
      await tablesDB.updateRow({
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
    }

    const sessions = await tablesDB.listRows<Models.Row>(databaseId, 'channel_sessions', [
      Query.equal('senderId', userId),
      Query.limit(25),
    ]);
    for (const row of sessions.rows) {
      await tablesDB.deleteRow(databaseId, 'channel_sessions', row.$id).catch(() => {});
    }
  } catch (err) {
    console.error('[meta-data-deletion] Cleanup warning:', err);
  }

  const origin = resolvePublicOrigin(request);
  return NextResponse.json(
    {
      url: `${origin}/privacy?deletion_code=${encodeURIComponent(confirmationCode)}#data-deletion`,
      confirmation_code: confirmationCode,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
