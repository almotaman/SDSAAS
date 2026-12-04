export interface StorageImageOptions {
  width: number;
  quality?: number;
}

const APPWRITE_FILE_URL = /\/storage\/buckets\/([^/]+)\/files\/([^/]+)\/view\/?$/;
const APPWRITE_PROXY_URL = /^\/api\/portfolio-images\/([^/]+)\/?$/;

export function getOptimizedStorageImageUrl(
  imageUrl: string,
  { width, quality = 80 }: StorageImageOptions,
): string {
  if (!Number.isFinite(width) || !Number.isFinite(quality)) return imageUrl;
  const safeWidth = Math.max(1, Math.min(4000, Math.round(width)));
  const safeQuality = Math.max(1, Math.min(100, Math.round(quality)));

  const localProxyMatch = APPWRITE_PROXY_URL.exec(imageUrl);
  if (localProxyMatch) {
    const params = new URLSearchParams({ width: String(safeWidth), quality: String(safeQuality) });
    return `/api/portfolio-images/${localProxyMatch[1]}/?${params.toString()}`;
  }

  try {
    const wasRelative = imageUrl.startsWith('/');
    const parsedUrl = new URL(imageUrl, 'https://saha.invalid');
    const match = APPWRITE_FILE_URL.exec(parsedUrl.pathname);
    if (!match) return imageUrl;
    parsedUrl.pathname = parsedUrl.pathname.replace(/\/view\/?$/, '/preview');
    parsedUrl.searchParams.set('width', String(safeWidth));
    parsedUrl.searchParams.set('quality', String(safeQuality));
    parsedUrl.searchParams.set('output', 'webp');
    return wasRelative
      ? `${parsedUrl.pathname}${parsedUrl.search}`
      : parsedUrl.toString();
  } catch {
    return imageUrl;
  }
}
