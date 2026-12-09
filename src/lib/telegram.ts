import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

export type TelegramReplyMarkup = Record<string, unknown>;

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

export function verifyTelegramInitData(initData: string, botToken: string): TelegramWebAppUser | null {
  try {
    if (!initData || !botToken) return null;
    const params = new URLSearchParams(initData);
    const receivedHash = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    if (!receivedHash || !/^[a-f\d]{64}$/i.test(receivedHash) || !Number.isFinite(authDate)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (authDate > now + 30 || now - authDate > 24 * 60 * 60) return null;

    const dataCheckString = [...params.entries()]
      .filter(([key]) => key !== 'hash')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');
    const secretKey = hmac('WebAppData', botToken);
    const expectedHash = hmac(secretKey, dataCheckString);
    const hashBuffer = Buffer.from(receivedHash, 'hex');
    if (hashBuffer.length !== expectedHash.length || !timingSafeEqual(hashBuffer, expectedHash)) return null;

    const rawUser = params.get('user');
    if (!rawUser) return null;
    const user = JSON.parse(rawUser) as Partial<TelegramWebAppUser>;
    if (typeof user.id !== 'number' || typeof user.first_name !== 'string') return null;
    return {
      id: user.id,
      first_name: user.first_name,
      ...(typeof user.last_name === 'string' ? { last_name: user.last_name } : {}),
      ...(typeof user.username === 'string' ? { username: user.username } : {}),
    };
  } catch {
    return null;
  }
}

async function callTelegram<T>(botToken: string, method: string, payload: Record<string, unknown>): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  const data = await response.json() as TelegramApiResponse<T>;
  if (!response.ok || !data.ok || data.result === undefined) {
    throw new Error(data.description || `Telegram ${method} request failed (${response.status}).`);
  }
  return data.result;
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string | number,
  text: string,
  replyMarkup?: TelegramReplyMarkup,
) {
  return callTelegram(botToken, 'sendMessage', {
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function sendTelegramPhoto(
  botToken: string,
  chatId: string | number,
  photoUrlOrBuffer: string | Buffer,
  caption: string,
  replyMarkup?: TelegramReplyMarkup,
) {
  if (typeof photoUrlOrBuffer === 'string') {
    return callTelegram(botToken, 'sendPhoto', {
      chat_id: chatId,
      photo: photoUrlOrBuffer,
      caption,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('caption', caption);
  form.set('photo', new Blob([Uint8Array.from(photoUrlOrBuffer)], { type: 'image/jpeg' }), 'receipt.jpg');
  if (replyMarkup) form.set('reply_markup', JSON.stringify(replyMarkup));
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, { method: 'POST', body: form, cache: 'no-store' });
  const data = await response.json() as TelegramApiResponse<unknown>;
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram sendPhoto request failed (${response.status}).`);
  return data.result;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heic',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

function normalizeImageMimeType(rawMime: string | null | undefined): string | null {
  const cleaned = rawMime?.split(';')[0]?.trim().toLowerCase();
  if (!cleaned || !cleaned.startsWith('image/')) return null;
  if (cleaned === 'image/jpg') return 'image/jpeg';
  if (cleaned === 'image/tif') return 'image/tiff';
  if (cleaned === 'image/heif') return 'image/heic';
  return cleaned;
}

function detectImageMimeTypeFromBuffer(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buffer.length >= 6) {
    const header6 = buffer.subarray(0, 6).toString('ascii');
    if (header6 === 'GIF87a' || header6 === 'GIF89a') return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp';
  }
  if (
    buffer.length >= 4 &&
    ((buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
      (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a))
  ) {
    return 'image/tiff';
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1'].includes(brand)) return 'image/heic';
  }
  return null;
}

function detectImageMimeTypeFromPath(filePath: string): string | null {
  const extension = filePath.split('.').pop()?.toLowerCase();
  return extension ? (MIME_BY_EXTENSION[extension] ?? null) : null;
}

export async function downloadTelegramFile(botToken: string, fileId: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const file = await callTelegram<{ file_path?: string }>(botToken, 'getFile', { file_id: fileId });
  if (!file.file_path) throw new Error('Telegram did not return a path for this file.');
  const response = await fetch(`https://api.telegram.org/file/bot${botToken}/${file.file_path}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Telegram file download failed (${response.status}).`);
  const buffer = Buffer.from(await response.arrayBuffer());
  // Telegram's file download endpoint frequently returns application/octet-stream,
  // so inspect magic bytes and file_path before falling back to Content-Type.
  const mimeType =
    detectImageMimeTypeFromBuffer(buffer) ??
    normalizeImageMimeType(response.headers.get('content-type')) ??
    detectImageMimeTypeFromPath(file.file_path) ??
    (response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || 'application/octet-stream');
  return { buffer, mimeType };
}

export async function setTelegramWebhook(botToken: string, webhookUrl: string, secretToken?: string) {
  return callTelegram<boolean>(botToken, 'setWebhook', {
    url: webhookUrl,
    drop_pending_updates: true,
    ...(secretToken ? { secret_token: secretToken } : {}),
  });
}
