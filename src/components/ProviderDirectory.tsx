'use client';

import { ArrowUpRight, Heart, Search, Store, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import CustomerAuthBar from '@/components/CustomerAuthBar';
import { CrossfadeContent, EmptyStateTransition, SkeletonBlock } from '@/components/MotionPrimitives';
import { categoryLabel } from '@/lib/categories';
import { useZahyaLiveSync } from '@/lib/liveSync';
import {
  BUSINESS_VERTICALS,
  collectProviderSearchCategories,
  matchesDirectoryQuery,
  type BusinessVertical,
} from '@/lib/storefrontConfig';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import type { Provider } from '@/types/booking';

export default function ProviderDirectory({
  initialProviders = null,
}: {
  initialProviders?: Provider[] | null;
}) {
  const [providers, setProviders] = useState<Provider[]>(initialProviders ?? []);
  const [loading, setLoading] = useState(initialProviders === null);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [verticalFilter, setVerticalFilter] = useState<BusinessVertical | 'all'>('all');
  const [customCategoryFilter, setCustomCategoryFilter] = useState<string>('all');

  const loadProviders = useCallback(async () => {
    try {
      const response = await fetch('/api/providers/', { cache: 'no-store' });
      const result = (await response.json()) as { providers?: Provider[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not load providers.');
      setProviders(result.providers ?? []);
      setError('');
    } catch (loadError) {
      if (providers.length === 0) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load providers.');
      }
    } finally {
      setLoading(false);
    }
  }, [providers.length]);

  useEffect(() => {
    if (initialProviders !== null) return;
    void loadProviders();
  }, [initialProviders, loadProviders]);

  useZahyaLiveSync({
    tables: ['providers'],
    onSync: () => {
      void loadProviders();
    },
  });

  const { activeVerticals, customTags } = useMemo(() => {
    const verticalCounts = new Map<BusinessVertical, number>();
    const tagMap = new Map<string, string>();
    for (const provider of providers) {
      const { vertical, customCategory, serviceCategoryTags } = collectProviderSearchCategories(provider);
      verticalCounts.set(vertical.id, (verticalCounts.get(vertical.id) ?? 0) + 1);
      if (customCategory) {
        const key = customCategory.toLowerCase();
        if (!tagMap.has(key)) tagMap.set(key, customCategory);
      }
      for (const svcTag of serviceCategoryTags) {
        const label = categoryLabel(svcTag);
        const key = label.toLowerCase();
        if (!tagMap.has(key)) tagMap.set(key, svcTag);
      }
    }
    const verticals = Object.values(BUSINESS_VERTICALS)
      .filter((preset) => (verticalCounts.get(preset.id) ?? 0) > 0)
      .map((preset) => ({ preset, count: verticalCounts.get(preset.id) ?? 0 }));
    return {
      activeVerticals: verticals,
      customTags: Array.from(tagMap.values()).slice(0, 12),
    };
  }, [providers]);

  const filteredProviders = useMemo(
    () =>
      providers.filter((provider) =>
        matchesDirectoryQuery(provider, {
          verticalFilter,
          customCategoryFilter,
          query: searchQuery,
        }),
      ),
    [providers, verticalFilter, customCategoryFilter, searchQuery],
  );

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    verticalFilter !== 'all' ||
    customCategoryFilter !== 'all';

  function resetFilters() {
    setSearchQuery('');
    setVerticalFilter('all');
    setCustomCategoryFilter('all');
  }

  return (
    <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/80 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/wedding"
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200/80 bg-rose-50/70 px-3 py-1.5 text-xs font-medium text-[#8b1e2b] transition-colors duration-150 hover:bg-rose-50"
          >
            <Heart size={13} strokeWidth={1.5} className="text-[#8b1e2b]" />
            <span>
              منصة الزفاف · <bdi dir="ltr">wedding.zahya.tech</bdi>
            </span>
          </a>
          <a
            href="/admin/login"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50"
          >
            <Store size={13} strokeWidth={1.5} />
            دخول أصحاب المتاجر · Business login
          </a>
        </div>
        <CustomerAuthBar lang="ar" />
      </div>

      <div className="mb-5">
        <p className="eyebrow">Find your next appointment</p>
        <h2 className="section-title">Local businesses, clinics, studios &amp; rentals.</h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-stone-600">
          Explore services, prices, and work examples, then pick an open date and time slot.
        </p>
      </div>

      {/* Category Search & Directory Filters */}
      {!loading && providers.length > 0 && (
        <div className="mb-6 space-y-3 rounded-2xl border border-stone-200/80 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search size={15} strokeWidth={1.5} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by business name, category, or city / ابحث بالاسم أو التصنيف أو المدينة"
                aria-label="Search businesses and categories"
                className="w-full rounded-lg border border-stone-200 bg-stone-50/70 py-2.5 pe-9 ps-10 text-sm text-stone-900 outline-none transition-colors duration-150 focus:border-stone-900 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                >
                  <X size={15} strokeWidth={1.5} />
                </button>
              )}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg border border-stone-200 bg-stone-100 px-3 py-2 text-xs font-medium tabular-nums text-stone-700 transition-colors duration-150 hover:bg-stone-200"
              >
                Reset ({filteredProviders.length})
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Business category filters">
            <button
              type="button"
              onClick={() => {
                setVerticalFilter('all');
                setCustomCategoryFilter('all');
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-colors duration-150 ${
                verticalFilter === 'all' && customCategoryFilter === 'all'
                  ? 'bg-ink text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              All categories ({providers.length})
            </button>
            {activeVerticals.map(({ preset, count }) => {
              const active = verticalFilter === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setVerticalFilter(active ? 'all' : preset.id);
                    setCustomCategoryFilter('all');
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-colors duration-150 ${
                    active
                      ? 'bg-ink text-white'
                      : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {preset.labelEn} ({count})
                </button>
              );
            })}
          </div>

          {customTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2.5">
              <span className="text-xs font-medium text-stone-400">Tags</span>
              {customTags.map((tag) => {
                const active = customCategoryFilter.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setCustomCategoryFilter(active ? 'all' : tag)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-ink text-white'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {categoryLabel(tag)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <CrossfadeContent
        loading={loading}
        skeleton={
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((slot) => (
              <div key={slot} className="rounded-2xl border border-stone-200/80 bg-white p-6">
                <div className="flex items-center gap-4">
                  <SkeletonBlock className="h-14 w-14 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <SkeletonBlock className="h-3 w-28" />
                    <SkeletonBlock className="h-6 w-40" />
                    <SkeletonBlock className="h-4 w-full" />
                  </div>
                </div>
                <SkeletonBlock className="mt-6 h-4 w-44" />
              </div>
            ))}
          </div>
        }
      >
        {error ? (
          <p className="rounded-2xl bg-white p-5 text-sm leading-6 text-stone-500">{error}</p>
        ) : (
          <EmptyStateTransition
            isEmpty={filteredProviders.length === 0}
            emptyContent={
              <div className="rounded-2xl border border-stone-200/80 bg-white p-8 text-center">
                <p className="font-display text-xl font-medium text-stone-800">
                  {providers.length === 0
                    ? 'No providers are available right now. Check back soon.'
                    : 'No businesses matched your category or search.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-4 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white"
                  >
                    Show all businesses
                  </button>
                )}
              </div>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProviders.map((provider) => {
                const { vertical, customCategory, serviceCategoryTags } =
                  collectProviderSearchCategories(provider);
                const previewTags = Array.from(
                  new Set([
                    ...(customCategory ? [customCategory] : []),
                    ...serviceCategoryTags.map((t) => categoryLabel(t)),
                  ]),
                ).slice(0, 3);

                return (
                  <a
                    key={provider.$id}
                    href={`/${provider.slug}/`}
                    className="group flex flex-col justify-between rounded-2xl border border-stone-200/80 bg-white p-6 transition-colors duration-200 hover:border-stone-300"
                  >
                    <div>
                      <div className="flex items-center gap-4">
                        <span
                          className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl font-display text-xl font-medium text-white"
                          style={{ backgroundColor: provider.accentColor || '#8b5e68' }}
                        >
                          {provider.logoUrl ? (
                            <img
                              src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 256 })}
                              alt={`${provider.name} logo`}
                              width={56}
                              height={56}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            provider.name.trim().charAt(0).toUpperCase()
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-stone-500">
                            {customCategory || vertical.labelEn} ·{' '}
                            {provider.offersHomeService ? 'Location + On-site' : vertical.placeAtEn}
                          </p>
                          <h3 className="mt-0.5 truncate font-display text-2xl font-medium">{provider.name}</h3>
                          <p className="mt-1 line-clamp-2 text-sm leading-6 text-stone-600">
                            {provider.tagline}
                          </p>
                        </div>
                      </div>

                      {previewTags.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-1.5">
                          {previewTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <span
                      className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]"
                      style={{ '--accent': provider.accentColor } as React.CSSProperties}
                    >
                      View services &amp; available slots <ArrowUpRight size={14} strokeWidth={1.5} />
                    </span>
                  </a>
                );
              })}
            </div>
          </EmptyStateTransition>
        )}
      </CrossfadeContent>
    </section>
  );
}
