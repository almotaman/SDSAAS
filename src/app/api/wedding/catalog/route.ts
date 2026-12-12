import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listActiveProviders, listAllRows } from '@/lib/appwriteServer';
import { sanitizePublicProvider } from '@/lib/providerPublic';
import {
  isProviderActiveOnWedding,
  parseWeddingCategories,
  type WeddingRecommendation,
} from '@/lib/wedding';
import type { Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const [allActiveProviders, allServices, recommendations] = await Promise.all([
      listActiveProviders(),
      listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
        Query.equal('isActive', true),
      ]),
      listAllRows<WeddingRecommendation & Models.Row>(tablesDB, databaseId, 'wedding_recommendations', [
        Query.equal('isActive', true),
        Query.orderAsc('sortOrder'),
      ]).catch(() => [] as (WeddingRecommendation & Models.Row)[]),
    ]);

    const weddingProviders = allActiveProviders.filter((p) => isProviderActiveOnWedding(p));
    const weddingProviderIds = new Set(weddingProviders.map((p) => p.$id));
    const activeProviderById = new Map(allActiveProviders.map((p) => [p.$id, sanitizePublicProvider(p)]));

    const servicesByProvider: Record<string, Service[]> = {};
    for (const service of allServices) {
      if (!weddingProviderIds.has(service.providerId)) continue;
      servicesByProvider[service.providerId] ??= [];
      servicesByProvider[service.providerId].push(service);
    }

    const enrichedProviders = weddingProviders.map((provider) => {
      const safe = sanitizePublicProvider(provider);
      return {
        ...safe,
        weddingStageTags: parseWeddingCategories(provider.weddingCategories),
        servicesCount: (servicesByProvider[provider.$id] ?? []).length,
      };
    });

    const serviceById = new Map(allServices.map((s) => [s.$id, s]));
    const enrichedRecommendations = recommendations.map((rec) => {
      const matchedProvider = rec.providerId ? activeProviderById.get(rec.providerId) : undefined;
      const matchedService = rec.serviceId ? serviceById.get(rec.serviceId) : undefined;
      return {
        ...rec,
        providerName: matchedProvider?.name ?? '',
        providerSlug: matchedProvider?.slug ?? '',
        providerLogoUrl: matchedProvider?.logoUrl ?? '',
        serviceTitle: matchedService?.title ?? '',
      };
    });

    return NextResponse.json(
      {
        providers: enrichedProviders,
        servicesByProvider,
        recommendations: enrichedRecommendations,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    console.error('Wedding catalog failed:', error);
    return NextResponse.json(
      { error: 'Could not load wedding services catalog right now.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
