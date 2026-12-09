export type SafeImageMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/gif'
  | 'image/webp'
  | 'image/bmp'
  | 'image/tiff'
  | 'image/avif'
  | 'image/heic';

export type SafeMediaMime = SafeImageMime | 'application/pdf';

const EXTENSION_BY_MIME: Record<SafeMediaMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

export const SAFE_IMAGE_MIME_SET = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'image/avif',
  'image/heic',
]);

export function normalizeClaimedMime(rawMime: string | null | undefined): string {
  const cleaned = rawMime?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned === 'image/jpg') return 'image/jpeg';
  if (cleaned === 'image/tif') return 'image/tiff';
  if (cleaned === 'image/heif') return 'image/heic';
  return cleaned;
}

export function detectImageMimeFromMagicBytes(buffer: Buffer): SafeImageMime | null {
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

export function isPdfMagicBytes(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function hasActiveMarkupPrefix(buffer: Buffer): boolean {
  const head = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<script');
}

export interface ValidateUploadedMediaResult {
  ok: true;
  mimeType: SafeMediaMime;
  extension: string;
}

export interface ValidateUploadedMediaError {
  ok: false;
  error: string;
}

export function validateUploadedMedia(
  buffer: Buffer,
  claimedMimeRaw: string | null | undefined,
  options: {
    allowPdf?: boolean;
    allowGenericBinaryClaim?: boolean;
    maxBytes: number;
  },
): ValidateUploadedMediaResult | ValidateUploadedMediaError {
  if (buffer.byteLength === 0 || buffer.byteLength > options.maxBytes) {
    return { ok: false, error: 'File is empty or exceeds the allowed size limit.' };
  }

  const claimed = normalizeClaimedMime(claimedMimeRaw);
  if (claimed === 'image/svg+xml' || claimed === 'text/html' || hasActiveMarkupPrefix(buffer)) {
    return { ok: false, error: 'Active markup or SVG files are not allowed.' };
  }

  if (options.allowPdf && isPdfMagicBytes(buffer)) {
    if (claimed && claimed !== 'application/pdf' && !(options.allowGenericBinaryClaim && claimed === 'application/octet-stream')) {
      return { ok: false, error: 'The uploaded file header does not match its declared type.' };
    }
    return { ok: true, mimeType: 'application/pdf', extension: 'pdf' };
  }

  const detectedImage = detectImageMimeFromMagicBytes(buffer);
  if (!detectedImage) {
    return { ok: false, error: 'The uploaded file is not a valid image or supported receipt.' };
  }

  if (claimed && claimed !== 'application/octet-stream' && !claimed.startsWith('image/')) {
    return { ok: false, error: 'The uploaded file content does not match its declared media type.' };
  }
  if (!claimed && !options.allowGenericBinaryClaim) {
    return { ok: false, error: 'Missing media type on uploaded file.' };
  }

  return {
    ok: true,
    mimeType: detectedImage,
    extension: EXTENSION_BY_MIME[detectedImage],
  };
}
