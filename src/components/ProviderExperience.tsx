'use client';

import { ArrowDown, ArrowUpRight, Bell, CalendarDays, Check, Clock3, Globe, Instagram, Maximize2, MessageCircle, SlidersHorizontal, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useZahyaLiveSync } from '@/lib/liveSync';
import {
  EmptyStateTransition,
  ParticleBurstLayer,
  SelectedItemsStack,
  SkeletonBlock,
  ThemeToggle,
  useParticleBurst,
} from '@/components/MotionPrimitives';
import type { ProviderCatalog } from '@/lib/appwriteServer';
import StudioLocationButtons from '@/components/StudioLocationButtons';

const BookingDrawer = dynamic(() => import('@/components/BookingDrawer'), { ssr: false });
import { resolveProviderCategories } from '@/lib/categories';
import {
  computeMultiServiceQuote,
  formatDurationLabel,
  resolveAvailableCurrencyLines,
  type PublicSpecialist,
} from '@/lib/multiServiceBooking';
import {
  getStorefrontCopy,
  localizedCategory,
  readSavedUiLang,
  saveUiLang,
  type UiLang,
} from '@/lib/storefrontI18n';
import { normalizeInstagramHandle, normalizeWhatsappDigits } from '@/lib/socialLinks';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { bookingWhatsAppUrl } from '@/lib/whatsapp';
import { getProviderAccessState } from '@/lib/subscription';
import {servicePriceLines,formatCurrency,formatConfiguredServicePrice,formatConfiguredDepositPrice} from '@/lib/currencyPricing';
import { resolveBookablePortfolioServices } from '@/lib/portfolioLinks';
import { parseServiceConfig } from '@/lib/storefrontConfig';
import type {
  PortfolioItem,
  Provider,
  Service,
} from '@/types/booking';

interface ProviderExperienceProps {
  providerSlug: string;
  initialCatalog?: ProviderCatalog;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load this provider right now.';
}

function responsiveStorageSrcSet(imageUrl: string, widths: number[]): string | undefined {
  const candidates = widths.map((width) => ({ width, src: getOptimizedStorageImageUrl(imageUrl, { width }) }));
  if (new Set(candidates.map((candidate) => candidate.src)).size === 1) return undefined;
  return candidates.map(({ width, src }) => `${src} ${width}w`).join(', ');
}

export default function ProviderExperience({ providerSlug, initialCatalog }: ProviderExperienceProps) {
  const [lang, setLang] = useState<UiLang>('ar');
  const [provider, setProvider] = useState<Provider | null>(initialCatalog?.provider ?? null);
  const [services, setServices] = useState<Service[]>(initialCatalog?.services ?? []);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>(initialCatalog?.portfolio ?? []);
  const [specialists, setSpecialists] = useState<PublicSpecialist[]>(initialCatalog?.specialists ?? []);
  const [category, setCategory] = useState('__all_work__');
  const [serviceCategory, setServiceCategory] = useState('__all_services__');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspiredPhoto, setInspiredPhoto] = useState<{ title: string; imageUrl: string } | null>(null);
  const [lightboxItem, setLightboxItem] = useState<PortfolioItem | null>(null);
  const [loading, setLoading] = useState(!initialCatalog);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const { bursts, triggerBurst } = useParticleBurst();

  const t = useMemo(() => getStorefrontCopy(lang, provider?.storeConfig), [lang, provider?.storeConfig]);
  const isRtl = lang === 'ar';

  useEffect(() => {
    setLang(readSavedUiLang());
  }, []);

  useEffect(() => {
    if (!lightboxItem) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxItem(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxItem]);

  useEffect(() => {
    if (!initialCatalog) return;
    setProvider(initialCatalog.provider);
    setServices(initialCatalog.services ?? []);
    setSpecialists(initialCatalog.specialists ?? []);
    setPortfolio(
      (initialCatalog.portfolio ?? [])
        .filter((item) => item.imageUrl)
        .sort((left, right) => Number(right.featured) - Number(left.featured) || left.sortOrder - right.sortOrder),
    );
  }, [initialCatalog]);

  const refreshStorefrontSilently = useCallback(async () => {
    try {
      const response = await fetch(`/api/providers/${encodeURIComponent(providerSlug)}/`, {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const result = (await response.json()) as {
        provider?: Provider;
        services?: Service[];
        portfolio?: PortfolioItem[];
        specialists?: PublicSpecialist[];
      };
      if (!result.provider) return;
      setProvider(result.provider);
      setServices(result.services ?? []);
      setSpecialists(result.specialists ?? []);
      setPortfolio(
        (result.portfolio ?? [])
          .filter((item) => item.imageUrl)
          .sort((left, right) => Number(right.featured) - Number(left.featured) || left.sortOrder - right.sortOrder),
      );
    } catch {
      // Keep last known storefront catalog if offline
    }
  }, [providerSlug]);

  useZahyaLiveSync({
    tables: ['providers', 'platform_settings'],
    onSync: () => {
      void refreshStorefrontSilently();
    },
  });

  function toggleLang() {
    const next: UiLang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  useEffect(() => {
    if (initialCatalog) return;
    let cancelled = false;

    async function loadProvider() {
      setLoading(true);
      setError('');
      setNotFound(false);
      try {
        const response = await fetch(`/api/providers/${encodeURIComponent(providerSlug)}/`);
        if (response.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const result = (await response.json()) as {
          provider?: Provider;
          services?: Service[];
          portfolio?: PortfolioItem[];
          specialists?: PublicSpecialist[];
          error?: string;
        };
        if (!response.ok) throw new Error(result.error ?? 'Could not load this provider.');
        if (!result.provider) throw new Error('The provider response was incomplete.');

        if (cancelled) return;
        setProvider(result.provider);
        setServices(result.services ?? []);
        setSpecialists(result.specialists ?? []);
        setPortfolio(
          (result.portfolio ?? [])
            .filter((item) => item.imageUrl)
            .sort((left, right) => Number(right.featured) - Number(left.featured) || left.sortOrder - right.sortOrder),
        );
      } catch (loadError) {
        if (!cancelled) setError(getErrorMessage(loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadProvider();
    return () => {
      cancelled = true;
    };
  }, [providerSlug, initialCatalog]);

  const providerCategories = useMemo(
    () => provider ? resolveProviderCategories(provider, services, portfolio) : [],
    [provider, services, portfolio],
  );
  const portfolioCategories = useMemo(
    () => providerCategories.filter((entry) => portfolio.some((item) => item.category === entry)),
    [providerCategories, portfolio],
  );
  const visiblePortfolio = useMemo(
    () =>
      category === '__all_work__'
        ? portfolio
        : portfolio.filter((item) => item.category === category),
    [category, portfolio],
  );
  const orderedServices = useMemo(
    () => [...services].sort((left, right) => providerCategories.indexOf(left.category) - providerCategories.indexOf(right.category)),
    [providerCategories, services],
  );
  const serviceCategories = useMemo(
    () => providerCategories.filter((entry) => services.some((service) => service.category === entry)),
    [providerCategories, services],
  );
  const visibleServices = useMemo(
    () => serviceCategory === '__all_services__'
      ? orderedServices
      : orderedServices.filter((service) => service.category === serviceCategory),
    [orderedServices, serviceCategory],
  );
  const selectedServices = useMemo(
    () => selectedIds.map((id) => services.find((item) => item.$id === id)).filter((item): item is Service => Boolean(item)),
    [selectedIds, services],
  );
  const selectionQuote = useMemo(() => {
    if (!provider || selectedServices.length === 0) return null;
    const lines = resolveAvailableCurrencyLines(provider, selectedServices);
    const preferred = lines[0]?.currency;
    try {
      return computeMultiServiceQuote(provider, selectedServices, preferred);
    } catch {
      return computeMultiServiceQuote(provider, selectedServices);
    }
  }, [provider, selectedServices]);

  if (loading) {
    return (
      <main className="min-h-screen bg-paper px-4 py-8 text-ink sm:px-8">
        <div className="mx-auto max-w-7xl space-y-10">
          <div className="grid gap-8 lg:grid-cols-[.85fr_1.15fr] lg:items-center lg:gap-14">
            <div className="space-y-4">
              <SkeletonBlock className="h-20 w-20 rounded-xl" />
              <SkeletonBlock className="h-12 w-3/4" />
              <SkeletonBlock className="h-5 w-full" />
              <SkeletonBlock className="h-11 w-44 rounded-[10px]" />
            </div>
            <SkeletonBlock className="h-[22rem] w-full rounded-2xl sm:h-[34rem]" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((slot) => (
              <div key={slot} className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
                <SkeletonBlock className="aspect-[1.2/1] w-full rounded-none" />
                <div className="space-y-3 p-5">
                  <SkeletonBlock className="h-4 w-24" />
                  <SkeletonBlock className="h-7 w-2/3" />
                  <SkeletonBlock className="h-4 w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (error || notFound || !provider) {
    return (
      <main className="grid min-h-screen place-items-center bg-paper px-5 text-ink">
        <div className="max-w-lg rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="eyebrow">{error ? 'Connection issue' : 'Studio not found'}</p>
          <h1 className="mt-3 font-display text-3xl">{error ? 'We could not load this page.' : 'This studio is not available.'}</h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            {error || 'Check the link and try again. Only active providers appear here.'}
          </p>
          {error && (
            <p className="mt-4 rounded-xl bg-stone-50 p-3 text-left text-xs leading-5 text-stone-600">
              If this is an Appwrite permission error, allow the required public reads on providers, services, and portfolio_items. Booking submissions also need create access to bookings and upload access to the receipts bucket.
            </p>
          )}
          <a href="/" className="primary-button mt-6">Back to Saha Studio</a>
        </div>
      </main>
    );
  }

  const featuredImage = portfolio[0]?.imageUrl ?? services[0]?.imageUrl;
  const instagramHandle = normalizeInstagramHandle(provider.instagramHandle ?? '');
  const whatsappDigits = normalizeWhatsappDigits(provider.whatsappNumber);
  const whatsappUrl = whatsappDigits
    ? bookingWhatsAppUrl(
        whatsappDigits,
        `Hello ${provider.name}, I found your studio online and would like to ask about your services and bookings.`,
      )
    : '';
  const access = getProviderAccessState(provider);
  const heroImage = featuredImage ? getOptimizedStorageImageUrl(featuredImage, { width: 1400 }) : '';
  const heroImageSrcSet = featuredImage ? responsiveStorageSrcSet(featuredImage, [700, 1400]) : undefined;
  const heroPortfolioItem = portfolio[0];
  const heroLinkedServices = heroPortfolioItem
    ? resolveBookablePortfolioServices(heroPortfolioItem, services, provider)
    : [];
  const heroIsBookable = Boolean(heroPortfolioItem && heroLinkedServices.length > 0 && !access.isExpired);

  function bookPortfolioItem(item: PortfolioItem, anchorEl?: HTMLElement | null) {
    if (!provider) return;
    const linked = resolveBookablePortfolioServices(item, services, provider);
    if (linked.length === 0 || access.isExpired) {
      setLightboxItem(item);
      return;
    }
    triggerBurst(anchorEl, provider.accentColor || '#10b981');
    setSelectedIds(linked.map((svc) => svc.$id));
    setInspiredPhoto({ title: item.title, imageUrl: item.imageUrl });
    setLightboxItem(null);
    setDrawerOpen(true);
  }

  function handlePortfolioKeyDown(event: KeyboardEvent<HTMLElement>, item: PortfolioItem) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      bookPortfolioItem(item, event.currentTarget);
    }
  }

  function toggleService(entry: Service, anchorEl?: HTMLElement | null) {
    if (access.isExpired) return;
    setInspiredPhoto(null);
    const isAdding = !selectedIds.includes(entry.$id);
    if (isAdding) triggerBurst(anchorEl, provider?.accentColor || '#10b981');
    setSelectedIds((current) =>
      current.includes(entry.$id) ? current.filter((id) => id !== entry.$id) : [...current, entry.$id],
    );
  }

  function handleCardKeyDown(event: KeyboardEvent<HTMLElement>, entry: Service) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggleService(entry, event.currentTarget);
    }
  }

  function removeSelectedService(id: string) {
    setSelectedIds((current) => current.filter((item) => item !== id));
  }

  return (
    <main dir={isRtl ? 'rtl' : 'ltr'} className={`min-h-screen bg-paper text-ink ${selectedServices.length > 0 ? 'pb-28' : ''}`} style={{ '--accent': provider.accentColor } as React.CSSProperties}>
      <ParticleBurstLayer bursts={bursts} />
      {access.isExpired && <div role="status" className="bg-amber-100 px-4 py-3 text-center text-sm font-semibold text-amber-950">{t.closedBanner}</div>}
      <header className="sticky top-0 z-30 border-b border-stone-200/70 bg-paper/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-8">
          <a href={`/${provider.slug}/`} className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl font-display text-lg font-medium text-white" style={{ backgroundColor: provider.accentColor || '#8b5e68' }}>
              {provider.logoUrl ? <img src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 128 })} alt={`${provider.name} logo`} width={44} height={44} decoding="async" className="h-full w-full object-cover" /> : provider.name.trim().charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-display text-xl font-medium">{provider.name}</span>
              <span className="block truncate text-[11px] text-stone-600">{provider.tagline}</span>
            </span>
          </a>
          <div className="flex items-center gap-2">
            <ThemeToggle lang={lang} />
            <button
              type="button"
              onClick={toggleLang}
              aria-label="Switch language"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50"
            >
              <Globe size={13} strokeWidth={1.5} /> {t.langToggleLabel}
            </button>
            {instagramHandle && (
              <a className="icon-button h-9 w-9" href={`https://instagram.com/${instagramHandle}`} target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                <Instagram size={16} />
              </a>
            )}
            {whatsappUrl && <a className="icon-button h-9 w-9" href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">
              <MessageCircle size={16} />
            </a>}
            <a className="primary-button min-h-10 px-4" href="#services">{t.bookAppointmentBtn}</a>
          </div>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-8 sm:py-14 lg:grid-cols-[.85fr_1.15fr] lg:items-center lg:gap-14">
        <div className="order-2 max-w-xl lg:order-1">
          <div className="mb-5 flex items-center gap-4">
            <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl font-display text-3xl font-medium text-white sm:h-24 sm:w-24" style={{ backgroundColor: provider.accentColor || '#8b5e68' }}>
              {provider.logoUrl ? <img src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 256 })} alt={`${provider.name} logo`} width={96} height={96} decoding="async" className="h-full w-full object-cover" /> : provider.name.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="eyebrow">{t.welcomeTo}</p>
              <p className="truncate font-display text-2xl font-medium sm:text-3xl">{provider.name}</p>
              <p className="mt-1 line-clamp-2 text-sm text-stone-600">{provider.tagline}</p>
            </div>
          </div>
          <p className="eyebrow flex items-center gap-1.5"><CalendarDays size={13} strokeWidth={1.5} /> {t.eyebrowBeauty}</p>
          <h1 className="mt-4 font-display text-4xl font-medium leading-[1.02] tracking-[-0.03em] sm:text-6xl">{provider.name}</h1>
          <p className="mt-5 text-base leading-7 text-stone-600">{provider.tagline}</p>
          <p className="mt-4 text-sm leading-6 text-stone-600">
            {provider.offersHomeService ? t.studioAndHomeNote : t.studioAppointmentsNote}
            {provider.studioAddress ? ` ${provider.studioAddress}` : ''}
          </p>
          <StudioLocationButtons
            className="mt-4"
            location={{
              name: provider.name,
              address: provider.studioAddress,
              mapsUrl: provider.studioMapsUrl,
              lat: provider.studioLat,
              lng: provider.studioLng,
            }}
          />
          <a className="primary-button mt-7" href="#services">{t.chooseServiceBtn} <ArrowDown className="mx-2" size={15} /></a>
          <p className="mt-5 text-xs text-stone-600">{t.depositShownNote}</p>
        </div>
        {featuredImage ? (
          <div
            role={heroPortfolioItem ? 'button' : undefined}
            tabIndex={heroPortfolioItem ? 0 : undefined}
            aria-label={
              heroPortfolioItem
                ? heroIsBookable
                  ? `${heroPortfolioItem.title} — ${t.bookLookBadge}`
                  : `${heroPortfolioItem.title} — ${t.viewPhotoLabel}`
                : undefined
            }
            onClick={heroPortfolioItem ? (event) => bookPortfolioItem(heroPortfolioItem, event.currentTarget) : undefined}
            onKeyDown={heroPortfolioItem ? (event) => handlePortfolioKeyDown(event, heroPortfolioItem) : undefined}
            className={`group order-1 relative h-[22rem] overflow-hidden rounded-2xl border border-stone-200/80 bg-stone-200 sm:h-[34rem] lg:order-2 ${
              heroPortfolioItem ? 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]' : ''
            }`}
          >
            <img
              src={heroImage}
              srcSet={heroImageSrcSet}
              sizes="(max-width: 768px) 100vw, 700px"
              alt={`${provider.name} portfolio`}
              width={1400}
              height={900}
              fetchPriority="high"
              loading="eager"
              decoding="async"
              className={`h-full w-full object-cover ${heroPortfolioItem ? 'transition-transform duration-300 group-hover:scale-[1.02]' : ''}`}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-black/50" style={{ maskImage: 'linear-gradient(to top, black, transparent)' }} />
            <div className="absolute inset-x-5 bottom-5 flex flex-wrap items-end justify-between gap-2 text-white">
              <div>
                {heroPortfolioItem?.title && (
                  <p className="font-display text-xl font-medium">{heroPortfolioItem.title}</p>
                )}
                {heroIsBookable && (
                  <p className="mt-0.5 text-xs text-white/90">
                    {heroLinkedServices.map((svc) => svc.title).join(' + ')}
                  </p>
                )}
              </div>
              {heroIsBookable && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-ink shadow-sm backdrop-blur-sm">
                  {heroLinkedServices.length > 1
                    ? `${t.bookLookBadge} · ${t.servicesIncludedCount(heroLinkedServices.length)}`
                    : t.bookServiceBadge}{' '}
                  <ArrowUpRight size={13} strokeWidth={2} />
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="order-1 grid h-[22rem] place-items-center rounded-2xl border border-stone-200/80 bg-white text-stone-600 sm:h-[34rem] lg:order-2">
            {t.portfolioTitle}
          </div>
        )}
      </section>

      {portfolio.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pb-14 pt-8 sm:px-8 sm:pb-20">
          <div className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow">{t.portfolioEyebrow}</p>
              <h2 className="section-title">{t.portfolioTitle}</h2>
            </div>
            <div className="flex flex-wrap gap-2" aria-label={t.portfolioEyebrow}>
              <button type="button" onClick={() => setCategory('__all_work__')} className={`filter-pill ${category === '__all_work__' ? 'filter-pill-active' : ''}`}>{t.allWork}</button>
              {portfolioCategories.map((entry) => (
                <button key={entry} type="button" onClick={() => setCategory(entry)} className={`filter-pill ${category === entry ? 'filter-pill-active' : ''}`}>
                  {localizedCategory(entry, lang)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {visiblePortfolio.map((item, index) => {
              const linkedServices = resolveBookablePortfolioServices(item, services, provider);
              const isBookableLook = linkedServices.length > 0 && !access.isExpired;
              const priceLine =
                linkedServices.length > 0
                  ? resolveAvailableCurrencyLines(provider, linkedServices)[0]
                  : undefined;

              return (
              <article
                key={item.$id}
                role="button"
                tabIndex={0}
                aria-label={
                  isBookableLook
                    ? `${item.title} — ${linkedServices.map((s) => s.title).join(' + ')}`
                    : `${item.title} — ${t.viewPhotoLabel}`
                }
                onClick={(event) => bookPortfolioItem(item, event.currentTarget)}
                onKeyDown={(event) => handlePortfolioKeyDown(event, item)}
                className={`group relative cursor-pointer overflow-hidden rounded-2xl border border-stone-200/80 bg-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${index === 0 ? 'col-span-2 row-span-2 aspect-square' : 'aspect-[.8/1]'}`}
              >
                <img
                  src={getOptimizedStorageImageUrl(item.imageUrl, { width: 700 })}
                  srcSet={responsiveStorageSrcSet(item.imageUrl, [400, 700])}
                  sizes="(max-width: 768px) 50vw, 400px"
                  alt={item.title}
                  width={700}
                  height={875}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-black/60" style={{ maskImage: 'linear-gradient(to top, black, transparent)' }} />
                {isBookableLook && (
                  <>
                    <button
                      type="button"
                      aria-label={t.viewPhotoLabel}
                      onClick={(event) => {
                        event.stopPropagation();
                        setLightboxItem(item);
                      }}
                      className="absolute start-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
                    >
                      <Maximize2 size={13} />
                    </button>
                    <span className="pointer-events-none absolute end-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-sm backdrop-blur-sm">
                      {linkedServices.length > 1
                        ? `${t.bookLookBadge} · ${t.servicesIncludedCount(linkedServices.length)}`
                        : t.bookServiceBadge}
                      <ArrowUpRight size={12} strokeWidth={2} />
                    </span>
                  </>
                )}
                <div className="absolute bottom-3.5 end-3.5 start-3.5 text-start text-white sm:bottom-4 sm:end-4 sm:start-4">
                  <p className="text-xs font-medium text-white/85">{localizedCategory(item.category, lang)}</p>
                  <h3 className="mt-0.5 font-display text-lg font-medium">{item.title}</h3>
                  {linkedServices.length > 0 && (
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-white/95">
                      <span className="truncate">{linkedServices.map((s) => s.title).join(' + ')}</span>
                      {priceLine && priceLine.totalPrice > 0 && (
                        <span className="shrink-0 rounded bg-white/20 px-1.5 py-0.5 tabular-nums">
                          {formatCurrency(priceLine.totalPrice, priceLine.currency)}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </article>
              );
            })}
          </div>
        </section>
      )}

      <section id="services" className="mx-auto max-w-7xl px-4 pb-20 pt-10 sm:px-8">
        <div className="mb-8">
          <p className="eyebrow">{t.appointmentsEyebrow}</p>
          <h2 className="section-title">{t.appointmentsTitle}</h2>
          <p className="mt-2 text-sm text-stone-600">{t.tapCardWebHint}</p>
        </div>
        {services.length === 0 ? (
          <div className="rounded-2xl bg-white p-8 text-center text-sm text-stone-600">{t.noActiveServices}</div>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap gap-2" aria-label={t.appointmentsEyebrow}>
              <button type="button" onClick={() => setServiceCategory('__all_services__')} className={`filter-pill ${serviceCategory === '__all_services__' ? 'filter-pill-active' : ''}`}>{t.allServices}</button>
              {serviceCategories.map((entry) => (
                <button key={entry} type="button" onClick={() => setServiceCategory(entry)} className={`filter-pill ${serviceCategory === entry ? 'filter-pill-active' : ''}`}>
                  {localizedCategory(entry, lang)}
                </button>
              ))}
            </div>
            <EmptyStateTransition
              isEmpty={visibleServices.length === 0}
              emptyContent={
                <div className="rounded-2xl bg-white p-8 text-center text-sm text-stone-600">
                  {t.noActiveServices}
                </div>
              }
            >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleServices.map((service) => {
              const isSelected = selectedIds.includes(service.$id);
              const svcCfg = parseServiceConfig(service.serviceConfig);
              const priceLabel = formatConfiguredServicePrice(provider, service, undefined, t.startingFromWord)
                || servicePriceLines(provider,service).map(x=>formatCurrency(x.amount,x.currency)).join(' / ');
              return (
              <article
                key={service.$id}
                role="button"
                tabIndex={access.isExpired ? -1 : 0}
                aria-pressed={isSelected}
                aria-disabled={access.isExpired}
                onClick={(event) => toggleService(service, event.currentTarget)}
                onKeyDown={(event) => handleCardKeyDown(event, service)}
                className={`relative cursor-pointer overflow-hidden rounded-2xl border bg-white transition-colors select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                  isSelected
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] bg-rose-50/15'
                    : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <div className="relative aspect-[1.2/1] bg-stone-100">
                  {service.imageUrl ? <img src={getOptimizedStorageImageUrl(service.imageUrl, { width: 700 })} alt={service.title} width={700} height={583} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-stone-600">{localizedCategory(service.category, lang)}</div>}
                  <span
                    aria-hidden="true"
                    className={`absolute end-3 top-3 grid h-8 w-8 place-items-center rounded-lg border transition-colors duration-150 ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-white/80 bg-white/90 text-transparent'
                    }`}
                  >
                    <Check size={15} strokeWidth={2} />
                  </span>
                </div>
                <div className="px-5 pt-5">
                  <p className="text-xs font-medium text-stone-500">{localizedCategory(service.category, lang)}</p>
                  <h3 className="mt-1.5 font-display text-2xl font-medium">{service.title}</h3>
                  <p className="mt-2 min-h-10 whitespace-pre-line text-sm leading-5 text-stone-600">{service.description}</p>
                  {(svcCfg.variants.length > 0 || svcCfg.addons.length > 0 || svcCfg.rentalReturnNote || svcCfg.collateralRequired || svcCfg.prepChecklist || svcCfg.intakeQuestions.length > 0) && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-medium">
                      {(svcCfg.variants.length + svcCfg.addons.length) > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 tabular-nums text-stone-700">
                          <SlidersHorizontal size={11} strokeWidth={1.5} />
                          {svcCfg.variants.length + svcCfg.addons.length} {t.optionsAvailableBadge}
                        </span>
                      )}
                      {svcCfg.unitLabel && (
                        <span className="rounded-md bg-stone-100 px-2 py-0.5 text-stone-700">
                          / {svcCfg.unitLabel}
                        </span>
                      )}
                      {(svcCfg.prepChecklist || svcCfg.rentalReturnNote || svcCfg.collateralRequired || svcCfg.intakeQuestions.length > 0) && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-200/80 bg-amber-50/70 px-2 py-0.5 text-amber-900">
                          <Bell size={11} strokeWidth={1.5} />
                          {t.hasNoticesBadge}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="px-5 pb-5">
                  <div className="mt-4 space-y-1 text-xs tabular-nums text-stone-600">
                    <p className="flex items-center gap-1.5"><Clock3 size={13} strokeWidth={1.5} /> {formatDurationLabel(service.durationMinutes)} {t.slotDurationSuffix}{service.bufferMinutes > 0 ? ` · ${service.bufferMinutes}m ${t.prepWord}` : ''}</p>
                    <p>{t.depositLabel}: <span className="font-semibold text-ink">{formatConfiguredDepositPrice(provider, service)}</span></p>
                  </div>
                  <div
                    className="mt-5 flex items-center justify-between gap-2 border-t border-stone-100 pt-4"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <span className="text-sm font-semibold tabular-nums">{priceLabel}</span>
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/${encodeURIComponent(provider.slug)}/services/${encodeURIComponent(service.$id)}/`}
                        className="rounded-lg border border-stone-200 px-3 py-2 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50"
                      >
                        {t.details}
                      </Link>
                      <button
                        type="button"
                        disabled={access.isExpired}
                        aria-pressed={isSelected}
                        onClick={(event) => toggleService(service, event.currentTarget)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                          isSelected
                            ? 'bg-stone-900 text-white'
                            : 'bg-[var(--accent)] text-white hover:brightness-90'
                        }`}
                      >
                        {isSelected ? <><Check size={13} strokeWidth={1.75} /> {t.selected}</> : <>{t.select} <ArrowUpRight size={13} strokeWidth={1.5} /></>}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
              );
            })}
            </div>
            </EmptyStateTransition>
          </>
        )}
      </section>

      <footer className="border-t border-stone-200 px-4 py-8 text-center text-xs text-stone-600">
        <p className="font-display text-lg text-ink">{provider.name}</p>
        <p className="mt-1">{provider.studioAddress}</p>
        <p className="mt-3"><a href={`https://wa.me/${provider.whatsappNumber.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">{t.messageOnWhatsApp} <ArrowUpRight size={12} /></a></p>
      </footer>

      {selectedServices.length >= 1 && selectionQuote && !drawerOpen && (
        <div className="animate-fade-content fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-paper/95 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl sm:px-8">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <SelectedItemsStack
                items={selectedServices.map((item) => ({
                  id: item.$id,
                  title: item.title,
                  imageUrl: item.imageUrl ? getOptimizedStorageImageUrl(item.imageUrl, { width: 128 }) : undefined,
                }))}
                accentColor={provider.accentColor}
                onClick={() => {
                  if (!access.isExpired) setDrawerOpen(true);
                }}
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold tabular-nums text-ink">
                  {t.serviceWord(selectedServices.length)} · {formatDurationLabel(selectionQuote.totalDurationMinutes)}
                </p>
                <p className="mt-0.5 truncate text-xs tabular-nums text-stone-600">
                  {t.total} <b>{formatCurrency(selectionQuote.totalPrice, selectionQuote.currency || 'SDG')}</b> · {t.depositLabel}{' '}
                  <b>{formatCurrency(selectionQuote.depositRequired, selectionQuote.currency || 'SDG')}</b>
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                aria-label={t.clear}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <X size={13} strokeWidth={1.5} /> {t.clear}
              </button>
              <button
                type="button"
                disabled={access.isExpired}
                onClick={() => setDrawerOpen(true)}
                className="primary-button min-h-10 px-5 text-xs"
              >
                {t.continueToBook}
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxItem && (() => {
        const lightboxServices = resolveBookablePortfolioServices(lightboxItem, services, provider);
        const lightboxPrice =
          lightboxServices.length > 0
            ? resolveAvailableCurrencyLines(provider, lightboxServices)[0]
            : undefined;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxItem.title}
            onClick={() => setLightboxItem(null)}
          >
            <button
              type="button"
              aria-label={t.close}
              className="absolute end-5 top-5 rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25"
              onClick={() => setLightboxItem(null)}
            >
              <X size={20} />
            </button>
            <div
              className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-paper text-ink shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex max-h-[65vh] items-center justify-center bg-stone-950">
                <img
                  src={getOptimizedStorageImageUrl(lightboxItem.imageUrl, { width: 1200 })}
                  alt={lightboxItem.title}
                  className="max-h-[65vh] w-auto max-w-full object-contain"
                />
              </div>
              <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-stone-500">
                    {localizedCategory(lightboxItem.category, lang)}
                  </p>
                  <h3 className="font-display text-xl font-medium text-ink">{lightboxItem.title}</h3>
                  {lightboxServices.length > 0 && (
                    <p className="mt-1 text-xs text-stone-600">
                      {lightboxServices.map((svc) => svc.title).join(' + ')}
                      {lightboxPrice && lightboxPrice.totalPrice > 0
                        ? ` · ${formatCurrency(lightboxPrice.totalPrice, lightboxPrice.currency)}`
                        : ''}
                    </p>
                  )}
                </div>
                {lightboxServices.length > 0 && !access.isExpired ? (
                  <button
                    type="button"
                    onClick={() => bookPortfolioItem(lightboxItem)}
                    className="primary-button shrink-0"
                  >
                    {lightboxServices.length > 1 ? t.bookLookBadge : t.bookServiceBadge}{' '}
                    <ArrowUpRight size={15} className="ms-1.5" />
                  </button>
                ) : (
                  <a
                    href="#services"
                    onClick={() => setLightboxItem(null)}
                    className="primary-button shrink-0"
                  >
                    {t.chooseServiceBtn}
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {drawerOpen && selectedServices.length > 0 && (
        <BookingDrawer
          key={selectedIds.join(',')}
          provider={provider}
          services={selectedServices}
          specialists={specialists}
          lang={lang}
          open
          inspiredByPhoto={inspiredPhoto}
          onClose={() => {
            setDrawerOpen(false);
            setInspiredPhoto(null);
          }}
          onRemoveService={removeSelectedService}
        />
      )}
    </main>
  );
}
