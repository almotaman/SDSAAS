import 'server-only';
import type { Models, TablesDB } from 'node-appwrite';
import {
  INSTAGRAM_GRAPH_VERSION,
  isAllowedMetaMediaUrl,
  META_GRAPH_VERSION,
  type InstagramGenericElement,
  type InstagramQuickReply,
} from '@/lib/instagram';
import type { Provider } from '@/types/booking';

const META_TIMEOUT_MS = 12_000;
const MAX_META_MEDIA_BYTES = 20 * 1024 * 1024;

export type InstagramSendTarget =
  | string
  | {
      accessToken: string;
      accountId?: string;
      useFacebookGraph?: boolean;
    };

export function buildInstagramSendTarget(
  provider: Pick<Provider, 'instagramAccessToken' | 'instagramAccountId' | 'instagramTokenExpiresAt'>,
): InstagramSendTarget {
  const accessToken = provider.instagramAccessToken?.trim() ?? '';
  const useFacebookGraph =
    provider.instagramTokenExpiresAt?.trim() === 'never' ||
    Boolean((process.env.INSTAGRAM_CONFIG_ID ?? '').trim());
  return {
    accessToken,
    accountId: provider.instagramAccountId?.trim() || undefined,
    useFacebookGraph,
  };
}

export function getInstagramAppCredentials(): {
  clientId: string;
  clientSecret: string;
  configId?: string;
} {
  const clientId = (process.env.INSTAGRAM_APP_ID ?? '').trim();
  const clientSecret = (process.env.INSTAGRAM_APP_SECRET ?? '').trim();
  const configId = (process.env.INSTAGRAM_CONFIG_ID ?? '').trim() || undefined;
  if (!clientId || !clientSecret) {
    throw new Error('Instagram OAuth is not configured on the server (missing INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET).');
  }
  return { clientId, clientSecret, configId };
}

export function resolveInstagramRedirectUri(request: Request): string {
  const explicit = (process.env.INSTAGRAM_REDIRECT_URI ?? '').trim();
  if (explicit) return explicit;
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  if (siteUrl) return `${siteUrl}/api/instagram/oauth/callback`;
  const origin = new URL(request.url).origin;
  const host = new URL(origin).hostname;
  if (host !== 'localhost' && host !== '127.0.0.1' && origin.startsWith('http://')) {
    return `${origin.replace(/^http:\/\//, 'https://')}/api/instagram/oauth/callback`;
  }
  return `${origin}/api/instagram/oauth/callback`;
}

export async function exchangeInstagramShortLivedToken(input: {
  code: string;
  redirectUri: string;
}): Promise<{ accessToken: string; userId?: string }> {
  const { clientId, clientSecret } = getInstagramAppCredentials();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'authorization_code',
    redirect_uri: input.redirectUri,
    code: input.code.replace(/#_$/, ''),
  });

  const res = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    user_id?: string | number;
    data?: Array<{ access_token?: string; user_id?: string | number }>;
    error_message?: string;
    error?: { message?: string };
  };

  const entry = json.data?.[0] ?? json;
  if (!res.ok || !entry.access_token) {
    throw new Error(json.error_message || json.error?.message || `Instagram token exchange failed (${res.status}).`);
  }

  return {
    accessToken: entry.access_token,
    ...(entry.user_id !== undefined ? { userId: String(entry.user_id) } : {}),
  };
}

export async function exchangeInstagramLongLivedToken(shortLivedToken: string): Promise<{
  accessToken: string;
  expiresAt: string;
}> {
  const { clientSecret } = getInstagramAppCredentials();
  const url = new URL('https://graph.instagram.com/access_token');
  url.searchParams.set('grant_type', 'ig_exchange_token');
  url.searchParams.set('client_secret', clientSecret);
  url.searchParams.set('access_token', shortLivedToken);

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error?.message || `Long-lived token exchange failed (${res.status}).`);
  }

  const expiresInSec = typeof json.expires_in === 'number' && json.expires_in > 0 ? json.expires_in : 5_184_000;
  return {
    accessToken: json.access_token,
    expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
  };
}

export async function refreshInstagramLongLivedToken(longLivedToken: string): Promise<{
  accessToken: string;
  expiresAt: string;
}> {
  const url = new URL('https://graph.instagram.com/refresh_access_token');
  url.searchParams.set('grant_type', 'ig_refresh_token');
  url.searchParams.set('access_token', longLivedToken);

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error?.message || `Instagram token refresh failed (${res.status}).`);
  }
  const expiresInSec = typeof json.expires_in === 'number' && json.expires_in > 0 ? json.expires_in : 5_184_000;
  return {
    accessToken: json.access_token,
    expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
  };
}

export async function exchangeUnifiedLoginToken(input: {
  code: string;
  redirectUri: string;
}): Promise<{ accessToken: string; expiresAt: string }> {
  const { clientId, clientSecret } = getInstagramAppCredentials();
  const url = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('client_secret', clientSecret);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('code', input.code.replace(/#_$/, ''));

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error?.message || `Unified Login token exchange failed (${res.status}).`);
  }

  return {
    accessToken: json.access_token,
    expiresAt:
      typeof json.expires_in === 'number' && json.expires_in > 0
        ? new Date(Date.now() + json.expires_in * 1000).toISOString()
        : 'never',
  };
}

export async function fetchUnifiedInstagramProfile(accessToken: string): Promise<{
  accountId: string;
  username: string;
}> {
  const assignedUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/me/assigned_instagram_accounts`);
  assignedUrl.searchParams.set('fields', 'id,username');
  const assignedRes = await fetch(assignedUrl.toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const assignedJson = (await assignedRes.json().catch(() => ({}))) as {
    data?: Array<{ id?: string | number; username?: string }>;
    error?: { message?: string };
  };
  const assignedFirst = assignedJson.data?.find((item) => item.id !== undefined);
  if (assignedRes.ok && assignedFirst?.id !== undefined) {
    return {
      accountId: String(assignedFirst.id).trim(),
      username: typeof assignedFirst.username === 'string' ? assignedFirst.username.replace(/^@+/, '').trim() : '',
    };
  }

  // Fallback: check Pages connected to this System User token for an instagram_business_account.
  const accountsUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/me/accounts`);
  accountsUrl.searchParams.set('fields', 'instagram_business_account{id,username}');
  const accountsRes = await fetch(accountsUrl.toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const accountsJson = (await accountsRes.json().catch(() => ({}))) as {
    data?: Array<{ instagram_business_account?: { id?: string | number; username?: string } }>;
    error?: { message?: string };
  };
  const pageIg = accountsJson.data?.find((page) => page.instagram_business_account?.id)?.instagram_business_account;
  if (accountsRes.ok && pageIg?.id !== undefined) {
    return {
      accountId: String(pageIg.id).trim(),
      username: typeof pageIg.username === 'string' ? pageIg.username.replace(/^@+/, '').trim() : '',
    };
  }

  throw new Error(
    assignedJson.error?.message ||
      accountsJson.error?.message ||
      'No Instagram account was shared during login. Please select your Instagram Professional account and try again.',
  );
}

export async function fetchInstagramProfile(accessToken: string): Promise<{
  accountId: string;
  username: string;
}> {
  const url = new URL(`https://graph.instagram.com/${INSTAGRAM_GRAPH_VERSION}/me`);
  url.searchParams.set('fields', 'user_id,username');

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    id?: string | number;
    user_id?: string | number;
    username?: string;
    data?: Array<{ id?: string | number; user_id?: string | number; username?: string }>;
    error?: { message?: string };
  };
  const profile = json.data?.[0] ?? json;
  const rawId = profile.user_id ?? profile.id;
  if (!res.ok || !rawId) {
    throw new Error(json.error?.message || `Could not fetch Instagram profile (${res.status}).`);
  }
  return {
    accountId: String(rawId).trim(),
    username: typeof profile.username === 'string' ? profile.username.replace(/^@+/, '').trim() : '',
  };
}

export async function subscribeInstagramAccountWebhooks(
  accountId: string,
  accessToken: string,
  useFacebookGraph = false,
): Promise<boolean> {
  const baseHost = useFacebookGraph
    ? `https://graph.facebook.com/${META_GRAPH_VERSION}`
    : `https://graph.instagram.com/${INSTAGRAM_GRAPH_VERSION}`;
  const url = new URL(`${baseHost}/${encodeURIComponent(accountId)}/subscribed_apps`);
  url.searchParams.set('subscribed_fields', 'messages,messaging_postbacks');

  const res = await fetch(url.toString(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });
  return res.ok;
}

async function postInstagramMessage(
  target: InstagramSendTarget,
  recipientId: string,
  message: Record<string, unknown>,
): Promise<string | undefined> {
  const resolved = typeof target === 'string' ? { accessToken: target } : target;
  const url =
    resolved.useFacebookGraph && resolved.accountId
      ? `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(resolved.accountId)}/messages`
      : `https://graph.instagram.com/${INSTAGRAM_GRAPH_VERSION}/me/messages`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resolved.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message,
    }),
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Instagram Graph API send failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await res.json().catch(() => ({}))) as { message_id?: string };
  return typeof json.message_id === 'string' && json.message_id.trim()
    ? json.message_id.trim()
    : undefined;
}

export async function sendInstagramTextMessage(
  target: InstagramSendTarget,
  recipientId: string,
  text: string,
): Promise<string | undefined> {
  return postInstagramMessage(target, recipientId, { text: text.slice(0, 1000) });
}

export async function sendInstagramQuickReplies(
  target: InstagramSendTarget,
  recipientId: string,
  text: string,
  quickReplies: InstagramQuickReply[],
): Promise<string | undefined> {
  return postInstagramMessage(target, recipientId, {
    text: text.slice(0, 1000),
    quick_replies: quickReplies.slice(0, 13),
  });
}

export async function sendInstagramGenericCarousel(
  target: InstagramSendTarget,
  recipientId: string,
  elements: InstagramGenericElement[],
): Promise<string | undefined> {
  if (elements.length === 0) return undefined;
  return postInstagramMessage(target, recipientId, {
    attachment: {
      type: 'template',
      payload: {
        template_type: 'generic',
        elements: elements.slice(0, 10),
      },
    },
  });
}

export async function sendInstagramImageMessage(
  target: InstagramSendTarget,
  recipientId: string,
  imageUrl: string,
): Promise<string | undefined> {
  return postInstagramMessage(target, recipientId, {
    attachment: {
      type: 'image',
      payload: { url: imageUrl },
    },
  });
}

export async function downloadMetaMediaAttachment(
  rawUrl: string,
  accessToken: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!isAllowedMetaMediaUrl(rawUrl)) {
    throw new Error('Blocked untrusted attachment URL.');
  }
  const res = await fetch(rawUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });

  let finalRes = res;
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location') ?? '';
    if (!isAllowedMetaMediaUrl(location)) {
      throw new Error('Blocked untrusted redirect from attachment URL.');
    }
    finalRes = await fetch(location, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  }

  if (!finalRes.ok) {
    throw new Error(`Could not download Instagram image attachment (${finalRes.status}).`);
  }

  const contentLength = Number(finalRes.headers.get('content-length') ?? 0);
  if (contentLength > MAX_META_MEDIA_BYTES) {
    throw new Error('Instagram image exceeds 20 MB limit.');
  }

  const arrayBuf = await finalRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (buffer.length > MAX_META_MEDIA_BYTES) {
    throw new Error('Instagram image exceeds 20 MB limit.');
  }
  const mimeType = finalRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? 'application/octet-stream';
  return { buffer, mimeType };
}

export async function refreshProviderInstagramTokenIfNeeded(
  provider: Provider & Models.Row,
  tablesDB: TablesDB,
  databaseId: string,
): Promise<{ refreshed: boolean; provider: Provider & Models.Row }> {
  const token = provider.instagramAccessToken?.trim();
  const expiresAtRaw = provider.instagramTokenExpiresAt?.trim();
  if (!token || !expiresAtRaw || expiresAtRaw === 'never') return { refreshed: false, provider };

  const expiresMs = Date.parse(expiresAtRaw);
  if (!Number.isFinite(expiresMs)) return { refreshed: false, provider };

  // Refresh if <= 14 days remaining (and token was issued at least 24 hours ago so Meta accepts ig_refresh_token)
  const fourteenDaysMs = 14 * 86_400_000;
  const issuedApproxMs = expiresMs - 60 * 86_400_000;
  const ageMs = Date.now() - issuedApproxMs;
  if (expiresMs - Date.now() > fourteenDaysMs || ageMs < 86_400_000) {
    return { refreshed: false, provider };
  }

  const refreshed = await refreshInstagramLongLivedToken(token);
  const updated = await tablesDB.updateRow<Provider & Models.Row>({
    databaseId,
    tableId: 'providers',
    rowId: provider.$id,
    data: {
      instagramAccessToken: refreshed.accessToken,
      instagramTokenExpiresAt: refreshed.expiresAt,
    },
  });
  return { refreshed: true, provider: updated };
}
