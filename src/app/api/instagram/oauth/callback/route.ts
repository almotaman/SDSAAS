import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  getInstagramSigningSecret,
  INSTAGRAM_OAUTH_STATE_COOKIE,
  timingSafeEqualStrings,
  verifyInstagramOAuthStateToken,
} from '@/lib/instagram';
import {
  exchangeInstagramLongLivedToken,
  exchangeInstagramShortLivedToken,
  exchangeUnifiedLoginToken,
  fetchInstagramProfile,
  fetchUnifiedInstagramProfile,
  getInstagramAppCredentials,
  resolveInstagramRedirectUri,
  subscribeInstagramAccountWebhooks,
} from '@/lib/instagramServer';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';

function redirectToAdmin(request: Request, params: Record<string, string>) {
  const url = new URL('/admin', request.url);
  url.searchParams.set('tab', 'settings');
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const response = NextResponse.redirect(url);
  response.cookies.set(INSTAGRAM_OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}

export async function GET(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'instagram-oauth-callback',
    limit: 25,
    windowMs: 5 * 60 * 1000,
  });
  if (limited) return limited;

  const reqUrl = new URL(request.url);
  const oauthError = reqUrl.searchParams.get('error');
  if (oauthError) {
    return redirectToAdmin(request, { ig_error: 'denied' });
  }

  const code = (reqUrl.searchParams.get('code') ?? '').trim();
  const stateParam = (reqUrl.searchParams.get('state') ?? '').trim();
  const jar = await cookies();
  const cookieState = jar.get(INSTAGRAM_OAUTH_STATE_COOKIE)?.value?.trim() ?? '';
  const signingSecret = getInstagramSigningSecret();

  if (
    !code ||
    !stateParam ||
    !cookieState ||
    !signingSecret ||
    !timingSafeEqualStrings(stateParam, cookieState)
  ) {
    return redirectToAdmin(request, { ig_error: 'invalid_state' });
  }

  const payload = verifyInstagramOAuthStateToken(stateParam, signingSecret);
  if (!payload || !isValidAppwriteId(payload.providerId)) {
    return redirectToAdmin(request, { ig_error: 'expired_state' });
  }

  try {
    const app = getAppwriteServerServices();
    const provider = await app.tablesDB.getRow<Provider & Models.Row>(
      app.databaseId,
      'providers',
      payload.providerId,
    );

    if (provider.ownerUserId && provider.ownerUserId !== payload.userId) {
      return redirectToAdmin(request, { ig_error: 'unauthorized' });
    }

    const { configId } = getInstagramAppCredentials();
    const redirectUri = resolveInstagramRedirectUri(request);
    let accessToken = '';
    let expiresAt = '';
    let profile: { accountId: string; username: string };
    const useUnified = Boolean(configId);

    if (useUnified) {
      const exchanged = await exchangeUnifiedLoginToken({ code, redirectUri });
      accessToken = exchanged.accessToken;
      expiresAt = exchanged.expiresAt;
      profile = await fetchUnifiedInstagramProfile(accessToken);
    } else {
      const shortLived = await exchangeInstagramShortLivedToken({ code, redirectUri });
      const longLived = await exchangeInstagramLongLivedToken(shortLived.accessToken);
      accessToken = longLived.accessToken;
      expiresAt = longLived.expiresAt;
      profile = await fetchInstagramProfile(accessToken);
    }

    const existingHolders = await app.tablesDB.listRows<Provider & Models.Row>(
      app.databaseId,
      'providers',
      [Query.equal('instagramAccountId', profile.accountId), Query.limit(5)],
    );

    for (const holder of existingHolders.rows) {
      if (holder.$id === provider.$id) continue;
      if (holder.ownerUserId && holder.ownerUserId !== payload.userId) {
        return redirectToAdmin(request, { ig_error: 'account_in_use' });
      }
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'providers',
        rowId: holder.$id,
        data: {
          instagramAccountId: '',
          instagramUsername: '',
          instagramAccessToken: '',
          instagramTokenExpiresAt: '',
        },
      });
    }

    await subscribeInstagramAccountWebhooks(profile.accountId, accessToken, useUnified).catch(() => false);

    const data: Partial<Provider> = {
      instagramAccountId: profile.accountId,
      instagramUsername: profile.username,
      instagramAccessToken: accessToken,
      instagramTokenExpiresAt: expiresAt,
      ...(!provider.instagramHandle && profile.username ? { instagramHandle: profile.username } : {}),
    };

    await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data,
    });
    revalidateProviderPublicCache(provider.slug);

    return redirectToAdmin(request, {
      ig_connected: '1',
      ...(profile.username ? { ig_user: profile.username } : {}),
    });
  } catch (error) {
    console.error('[instagram-oauth-callback] Could not finish Instagram connection.', {
      providerId: payload.providerId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return redirectToAdmin(request, { ig_error: 'exchange_failed' });
  }
}
