'use client';

import { ArrowUpRight, Heart, Store } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import CustomerAuthBar from '@/components/CustomerAuthBar';
import { CrossfadeContent, EmptyStateTransition, SkeletonBlock } from '@/components/MotionPrimitives';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { BUSINESS_VERTICALS, parseStoreConfig } from '@/lib/storefrontConfig';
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

  return (
    <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-stone-200/80 bg-white/85 px-4 py-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/wedding"
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-800 ring-1 ring-rose-200 transition hover:bg-rose-100"
          >
            <Heart size={13} className="fill-rose-500 text-rose-500" />
            منصة الزفاف · wedding.zahya.tech
          </a>
          <a
            href="/admin/login"
            className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-50"
          >
            <Store size={13} />
            دخول أصحاب المتاجر · Business Login
          </a>
        </div>
        <CustomerAuthBar lang="ar" />
      </div>

      <div className="mb-6">
        <p className="eyebrow">Find your next appointment</p>
        <h2 className="section-title">Local businesses, clinics, studios &amp; rentals.</h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-stone-600">
          Explore services, prices, and work examples, then pick an open date and time slot.
        </p>
      </div>
      <CrossfadeContent
        loading={loading}
        skeleton={
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((slot) => (
              <div key={slot} className="rounded-3xl bg-white p-6">
                <div className="flex items-center gap-4">
                  <SkeletonBlock className="h-16 w-16 shrink-0 rounded-full" />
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
            isEmpty={providers.length === 0}
            emptyContent={
              <p className="rounded-2xl bg-white p-5 text-sm leading-6 text-stone-500">
                No providers are available right now. Please check back soon.
              </p>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {providers.map((provider) => {
                const vertical = BUSINESS_VERTICALS[parseStoreConfig(provider.storeConfig).businessType];
                return (
                <a key={provider.$id} href={`/${provider.slug}/`} className="group rounded-3xl bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-lg">
                  <div className="flex items-center gap-4">
                    <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full font-display text-2xl font-semibold text-white" style={{ backgroundColor: provider.accentColor || '#8b5e68' }}>
                      {provider.logoUrl ? (
                        <img
                          src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 256 })}
                          alt={`${provider.name} logo`}
                          width={64}
                          height={64}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        provider.name.trim().charAt(0).toUpperCase()
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-[.16em] text-stone-500">
                        {vertical.emoji} {vertical.labelEn} · {provider.offersHomeService ? 'Location + On-site' : vertical.placeAtEn}
                      </p>
                      <h3 className="mt-1 truncate font-display text-2xl">{provider.name}</h3>
                      <p className="mt-1 line-clamp-2 text-sm leading-6 text-stone-600">{provider.tagline}</p>
                    </div>
                  </div>
                  <span className="mt-6 inline-flex items-center gap-2 text-xs font-semibold text-[var(--accent)]" style={{ '--accent': provider.accentColor } as React.CSSProperties}>
                    View services &amp; available slots <ArrowUpRight size={14} />
                  </span>
                </a>
              );})}
            </div>
          </EmptyStateTransition>
        )}
      </CrossfadeContent>
    </section>
  );
}
