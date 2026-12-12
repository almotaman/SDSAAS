import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import {
  findProviderBySlug,
  getProviderCatalog,
  listActiveProviders,
  type ProviderCatalog,
} from '@/lib/appwriteServer';
import {
  PLATFORM_SETTINGS_TAG,
  PUBLIC_PROVIDERS_TAG,
  buildPublicCacheControl,
  providerSlugTag,
} from '@/lib/cachePolicy';
import { getPlatformSettings, type PlatformSettings } from '@/lib/platformSettings';
import type { Provider } from '@/types/booking';

export {
  PLATFORM_SETTINGS_TAG,
  PUBLIC_PROVIDERS_TAG,
  buildPublicCacheControl,
  providerSlugTag,
};

export const getCachedActiveProviders = unstable_cache(
  async (): Promise<Provider[]> => listActiveProviders(),
  ['public-active-providers-v1'],
  { revalidate: 60, tags: [PUBLIC_PROVIDERS_TAG] },
);

export const getCachedPlatformSettings = unstable_cache(
  async (): Promise<PlatformSettings> => getPlatformSettings(),
  ['public-platform-settings-v1'],
  { revalidate: 60, tags: [PLATFORM_SETTINGS_TAG] },
);

export async function getCachedProviderCatalog(slug: string): Promise<ProviderCatalog | null> {
  const cachedLookup = unstable_cache(
    async (): Promise<ProviderCatalog | null> => {
      const provider = await findProviderBySlug(slug);
      if (!provider) return null;
      return getProviderCatalog(provider);
    },
    ['public-provider-catalog-v1', slug],
    { revalidate: 60, tags: [PUBLIC_PROVIDERS_TAG, providerSlugTag(slug)] },
  );
  return cachedLookup();
}

export function revalidateProviderPublicCache(slug?: string): void {
  try {
    revalidateTag(PUBLIC_PROVIDERS_TAG);
    if (slug) revalidateTag(providerSlugTag(slug));
    revalidatePath('/');
    revalidatePath('/wedding');
    if (slug) revalidatePath(`/${slug}`);
  } catch {
    // Revalidation is a no-op outside a Next.js request/server runtime (e.g., unit tests).
  }
}

export function revalidatePlatformSettingsCache(): void {
  try {
    revalidateTag(PLATFORM_SETTINGS_TAG);
    revalidatePath('/signup');
    revalidatePath('/admin');
    revalidatePath('/wedding');
  } catch {
    // Revalidation is a no-op outside a Next.js request/server runtime.
  }
}
