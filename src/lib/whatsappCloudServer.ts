import 'server-only';
import {
  isAllowedWhatsAppMediaUrl,
  WHATSAPP_GRAPH_VERSION,
  type WhatsAppInteractivePayload,
} from '@/lib/whatsappCloud';

const WA_TIMEOUT_MS = 12_000;
const MAX_WA_MEDIA_BYTES = 20 * 1024 * 1024;
const USER_AGENT = 'ZahyaApp/1.0';

export interface WhatsAppSendTarget {
  phoneNumberId: string;
  accessToken: string;
}

export async function verifyWhatsAppCloudCredentials(input: {
  phoneNumberId: string;
  accessToken: string;
}): Promise<{ phoneNumberId: string; displayPhoneNumber: string; verifiedName: string }> {
  const phoneNumberId = input.phoneNumberId.trim();
  const accessToken = input.accessToken.trim();
  if (!/^\d{6,32}$/.test(phoneNumberId)) {
    throw new Error('Enter a valid Meta WhatsApp Phone Number ID (digits only).');
  }
  if (!accessToken || accessToken.length < 20) {
    throw new Error('Enter a valid Meta WhatsApp Cloud API Access Token.');
  }

  const url = new URL(`https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}`);
  url.searchParams.set('fields', 'id,display_phone_number,verified_name,quality_rating');

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(WA_TIMEOUT_MS),
  });

  const json = (await res.json().catch(() => ({}))) as {
    id?: string;
    display_phone_number?: string;
    verified_name?: string;
    error?: { message?: string };
  };

  if (!res.ok || !json.id) {
    throw new Error(
      json.error?.message ||
        `Meta rejected this WhatsApp Phone Number ID or token (${res.status}).`,
    );
  }

  return {
    phoneNumberId: String(json.id).trim(),
    displayPhoneNumber: typeof json.display_phone_number === 'string' ? json.display_phone_number.trim() : '',
    verifiedName: typeof json.verified_name === 'string' ? json.verified_name.trim() : '',
  };
}

export async function subscribeWhatsAppWabaWebhooks(
  wabaId: string,
  accessToken: string,
): Promise<boolean> {
  const cleanWaba = wabaId.trim();
  if (!/^\d{6,32}$/.test(cleanWaba)) return false;
  const url = `https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}/${encodeURIComponent(cleanWaba)}/subscribed_apps`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(WA_TIMEOUT_MS),
  });
  return res.ok;
}

async function postWhatsAppMessage(
  target: WhatsAppSendTarget,
  recipientWaId: string,
  payload: Record<string, unknown>,
): Promise<string | undefined> {
  const url = `https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}/${encodeURIComponent(target.phoneNumberId)}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${target.accessToken}`,
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: recipientWaId,
      ...payload,
    }),
    signal: AbortSignal.timeout(WA_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`WhatsApp Graph API send failed (${res.status}): ${errText.slice(0, 220)}`);
  }

  const json = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
  };
  const msgId = json.messages?.[0]?.id;
  return typeof msgId === 'string' && msgId.trim() ? msgId.trim() : undefined;
}

export async function sendWhatsAppTextMessage(
  target: WhatsAppSendTarget,
  recipientWaId: string,
  body: string,
): Promise<string | undefined> {
  return postWhatsAppMessage(target, recipientWaId, {
    type: 'text',
    text: {
      preview_url: false,
      body: body.slice(0, 4096),
    },
  });
}

export async function sendWhatsAppInteractiveMessage(
  target: WhatsAppSendTarget,
  recipientWaId: string,
  interactive: WhatsAppInteractivePayload,
): Promise<string | undefined> {
  return postWhatsAppMessage(target, recipientWaId, {
    type: 'interactive',
    interactive,
  });
}

export async function sendWhatsAppImageMessage(
  target: WhatsAppSendTarget,
  recipientWaId: string,
  imageUrl: string,
  caption?: string,
): Promise<string | undefined> {
  return postWhatsAppMessage(target, recipientWaId, {
    type: 'image',
    image: {
      link: imageUrl,
      ...(caption ? { caption: caption.slice(0, 1024) } : {}),
    },
  });
}

export async function downloadWhatsAppMedia(
  mediaId: string,
  accessToken: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const cleanId = mediaId.trim();
  if (!/^[A-Za-z0-9._-]{4,128}$/.test(cleanId)) {
    throw new Error('Invalid WhatsApp media identifier.');
  }

  const metaUrl = `https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}/${encodeURIComponent(cleanId)}`;
  const metaRes = await fetch(metaUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const metaJson = (await metaRes.json().catch(() => ({}))) as {
    url?: string;
    mime_type?: string;
    file_size?: number;
    error?: { message?: string };
  };
  if (!metaRes.ok || !metaJson.url) {
    throw new Error(metaJson.error?.message || `Could not look up WhatsApp media (${metaRes.status}).`);
  }
  if (!isAllowedWhatsAppMediaUrl(metaJson.url)) {
    throw new Error('Blocked untrusted WhatsApp media download host.');
  }
  if (typeof metaJson.file_size === 'number' && metaJson.file_size > MAX_WA_MEDIA_BYTES) {
    throw new Error('WhatsApp image exceeds 20 MB limit.');
  }

  const binRes = await fetch(metaJson.url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': USER_AGENT,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });

  let finalRes = binRes;
  if (binRes.status >= 300 && binRes.status < 400) {
    const location = binRes.headers.get('location') ?? '';
    if (!isAllowedWhatsAppMediaUrl(location)) {
      throw new Error('Blocked untrusted redirect from WhatsApp media host.');
    }
    finalRes = await fetch(location, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': USER_AGENT,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  }

  if (!finalRes.ok) {
    throw new Error(`Could not download WhatsApp media bytes (${finalRes.status}).`);
  }

  const contentLength = Number(finalRes.headers.get('content-length') ?? 0);
  if (contentLength > MAX_WA_MEDIA_BYTES) {
    throw new Error('WhatsApp image exceeds 20 MB limit.');
  }

  const buffer = Buffer.from(await finalRes.arrayBuffer());
  if (buffer.length > MAX_WA_MEDIA_BYTES) {
    throw new Error('WhatsApp image exceeds 20 MB limit.');
  }

  const mimeType =
    finalRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ||
    metaJson.mime_type?.split(';')[0]?.trim().toLowerCase() ||
    'application/octet-stream';

  return { buffer, mimeType };
}
