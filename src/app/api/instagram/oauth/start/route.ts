import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import {
  buildInstagramAuthorizeUrl,
  createInstagramOAuthStateToken,
  getInstagramSigningSecret,
  INSTAGRAM_OAUTH_STATE_COOKIE,
} from '@/lib/instagram';
import {
  getInstagramAppCredentials,
  resolveInstagramRedirectUri,
} from '@/lib/instagramServer';
import { enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'instagram-oauth-start',
    limit: 20,
    windowMs: 5 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { user, provider } = await requireAdminProvider(request);
    const { clientId, configId } = getInstagramAppCredentials();
    const signingSecret = getInstagramSigningSecret();
    if (!signingSecret) {
      return NextResponse.json(
        { error: 'Server signing secret is not configured.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const nonce = randomUUID();
    const stateToken = createInstagramOAuthStateToken(
      {
        providerId: provider.$id,
        userId: user.$id,
        nonce,
      },
      signingSecret,
    );

    const redirectUri = resolveInstagramRedirectUri(request);
    const authorizeUrl = buildInstagramAuthorizeUrl({
      clientId,
      redirectUri,
      state: stateToken,
      configId,
    });

    const response = NextResponse.json(
      { authorizeUrl },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
    response.cookies.set(INSTAGRAM_OAUTH_STATE_COOKIE, stateToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return response;
  } catch (error) {
    return adminErrorResponse(error);
  }
}
