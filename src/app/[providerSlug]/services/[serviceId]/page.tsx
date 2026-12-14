import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Check, CheckCircle2, HelpCircle } from 'lucide-react';
import StudioLocationButtons from '@/components/StudioLocationButtons';
import ServiceDetailBooking from '@/components/ServiceDetailBooking';
import { isValidProviderSlug } from '@/lib/providerSlug';
import { getCachedProviderCatalog } from '@/lib/publicCache';
import { categoryLabel } from '@/lib/categories';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { getProviderAccessState } from '@/lib/subscription';
import {
  formatConfiguredServiceAllPrices,
  formatCurrency,
  serviceDepositLines,
  servicePriceLines,
} from '@/lib/currencyPricing';
import {
  extractServiceCheckboxes,
  parseServiceConfig,
} from '@/lib/storefrontConfig';
import { getStorefrontCopy } from '@/lib/storefrontI18n';
import {
  ServiceAddonsOverview,
  ServiceNoticesPanel,
} from '@/components/ServiceOptionsPanel';

function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours && remainder) return `${hours} hr ${remainder} min`;
  if (hours) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return `${minutes} mins`;
}

function formatTime(value: string): string {
  const [hour, minute] = value.split(':').map(Number);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function workingDaysLabel(days: string[]): string {
  const labels: Record<string, string> = {
    sunday: 'Sun', monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed',
    thursday: 'Thu', friday: 'Fri', saturday: 'Sat',
  };
  return days.map((day) => labels[day.toLowerCase()] ?? labels[day.slice(0, 3).toLowerCase()] ?? day).join(', ');
}

export const revalidate = 60;

export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ providerSlug: string; serviceId: string }>;
}) {
  const { providerSlug, serviceId } = await params;
  if (!isValidProviderSlug(providerSlug)) notFound();
  const catalog = await getCachedProviderCatalog(providerSlug);
  if (!catalog) notFound();
  const { provider } = catalog;
  const service = catalog.services.find((item) =>
    item.$id === serviceId || slugify(item.title) === serviceId,
  );
  if (!service) notFound();

  const depositLines = serviceDepositLines(provider, service);
  const relatedPortfolio = catalog.portfolio.filter((item) =>
    item.serviceId === service.$id || (!item.serviceId && item.category === service.category),
  );
  const otherServices = catalog.services.filter((item) => item.$id !== service.$id).slice(0, 3);
  const workingDays = workingDaysLabel(provider.workingDays ?? []);
  const expired = getProviderAccessState(provider).isExpired;
  const prices = servicePriceLines(provider, service);
  const serviceCfg = parseServiceConfig(service.serviceConfig);
  const tAr = getStorefrontCopy('ar', provider.storeConfig);
  const detailCurrency = prices[0]?.currency ?? 'SDG';
  const detailCheckboxes = extractServiceCheckboxes([service], {
    returnPrefix: tAr.rentalReturnLabel,
    collateralLabel: tAr.collateralRequiredLabel,
  });

  return (
    <main className="min-h-screen bg-paper text-ink" style={{ '--accent': provider.accentColor || '#8b5e68' } as React.CSSProperties}>
      <header className="sticky top-0 z-40 border-b border-stone-200 bg-paper/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-3 py-2 sm:min-h-[76px] sm:gap-4 sm:px-8 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <Link href={`/${encodeURIComponent(provider.slug)}/`} className="inline-flex min-h-[44px] min-w-0 items-center gap-2 rounded-lg px-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-white/70 sm:gap-3 sm:px-3">
              <ArrowLeft size={18} strokeWidth={1.5} className="shrink-0" />
              <span className="truncate">Back to <span className="hidden sm:inline">{provider.name}</span><span className="sm:hidden">shop</span></span>
            </Link>
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg font-display text-sm font-medium text-white sm:h-10 sm:w-10 sm:text-base" style={{ backgroundColor: provider.accentColor || '#8b5e68' }}>
              {provider.logoUrl ? <img src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 128 })} alt="" width={44} height={44} decoding="async" className="h-full w-full object-cover" /> : provider.name.trim().charAt(0).toUpperCase()}
            </span>
          </div>
          <ServiceDetailBooking provider={provider} service={service} specialists={catalog.specialists} compact />
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-8">
        {expired && <p role="status" className="mb-4 rounded-xl bg-amber-100 p-3 text-center text-sm font-semibold text-amber-950">This studio is temporarily not accepting online bookings</p>}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
          <Link href={`/${encodeURIComponent(provider.slug)}/`} className="hover:text-ink">{provider.name}</Link>
          <span aria-hidden="true">/</span>
          <Link href={`/${encodeURIComponent(provider.slug)}/#services`} className="hover:text-ink">Services & Rentals</Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-ink">{service.title}</span>
        </nav>
      </div>

      <section className="mx-auto grid max-w-7xl gap-8 px-4 pb-14 sm:px-8 lg:grid-cols-[1.05fr_.95fr] lg:items-start">
        <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-stone-100">
          {service.imageUrl ? (
            <img src={getOptimizedStorageImageUrl(service.imageUrl, { width: 1400 })} alt={service.title} width={1400} height={900} fetchPriority="high" loading="eager" decoding="async" className="max-h-[42rem] min-h-72 w-full object-cover" />
          ) : (
            <div className="grid min-h-72 place-items-center text-stone-400">{categoryLabel(service.category)}</div>
          )}
        </div>
        <div className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-8">
          <span className="inline-flex rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700">{categoryLabel(service.category)}</span>
          <h1 className="mt-4 font-display text-4xl font-medium leading-tight sm:text-5xl">{service.title}</h1>
          <p className="mt-4 whitespace-pre-line text-sm leading-7 text-stone-600">
            {service.description || 'Contact the studio for more details about this service or rental.'}
          </p>

          <section aria-labelledby="service-pricing" className="mt-7 rounded-xl border border-stone-200/70 bg-stone-50 p-4 sm:p-5">
            <h2 id="service-pricing" className="font-display text-2xl font-medium">Price & deposit</h2>
            <div className="mt-4 space-y-3 text-sm tabular-nums">
              <p className="flex justify-between gap-4"><span className="text-stone-500">Full price</span><strong className="font-semibold">{formatConfiguredServiceAllPrices(provider, service)}</strong></p>
              <p className="flex justify-between gap-4"><span className="text-stone-500">Deposit required</span><strong className="font-semibold">{depositLines.map((x) => formatCurrency(x.amount, x.currency)).join(' / ')}</strong></p>
              <p className="flex justify-between gap-4 border-t border-stone-200 pt-3 font-semibold"><span>Remaining balance due at your visit</span><span>{prices.map((x, idx) => formatCurrency(Math.max(0, x.amount - (depositLines[idx]?.amount ?? 0)), x.currency)).join(' / ')}</span></p>
            </div>
          </section>

          <section aria-labelledby="service-timing" className="mt-6">
            <h2 id="service-timing" className="font-display text-2xl font-medium">Timing & location</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-stone-200/70 bg-stone-50 p-4">
                <p className="text-xs font-medium text-stone-500">Time needed</p>
                <p className="mt-1 font-medium tabular-nums">{durationLabel(service.durationMinutes)}</p>
                {service.bufferMinutes > 0 && <p className="mt-1 text-xs tabular-nums text-stone-500">Plus {durationLabel(service.bufferMinutes)} cleanup / prep time</p>}
              </div>
              <div className="rounded-xl border border-stone-200/70 bg-stone-50 p-4">
                <p className="text-xs font-medium text-stone-500">Open days & hours</p>
                <p className="mt-1 font-medium">{workingDays || 'Ask the studio'}</p>
                <p className="mt-1 text-xs tabular-nums text-stone-500">{provider.is24Hours ? 'Open 24/7' : `${formatTime(provider.openTime ?? '09:00')} – ${formatTime(provider.closeTime ?? '21:00')}`}</p>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-stone-200/70 bg-stone-50 p-4">
              <p className="font-medium">Studio {provider.studioAddress ? `· ${provider.studioAddress}` : ''}</p>
              <p className="mt-1 text-xs text-stone-500">{provider.offersHomeService ? 'Studio or home service available.' : 'Studio visit available.'}</p>
              <StudioLocationButtons
                className="mt-3"
                location={{
                  name: provider.name,
                  address: provider.studioAddress,
                  mapsUrl: provider.studioMapsUrl,
                  lat: provider.studioLat,
                  lng: provider.studioLng,
                }}
              />
            </div>
          </section>

          <div className="mt-6 space-y-4">
            <ServiceAddonsOverview
              service={service}
              currency={detailCurrency}
              lang="ar"
              storeConfigRaw={provider.storeConfig}
            />
            <ServiceNoticesPanel
              services={[service]}
              storeConfigRaw={provider.storeConfig}
              currency={detailCurrency}
              lang="ar"
              showDescriptions={false}
              includePaymentNote
            />
            {(detailCheckboxes.length > 0 || serviceCfg.intakeQuestions.length > 0) && (
              <section className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-stone-900">
                  <CheckCircle2 size={14} strokeWidth={1.5} className="text-emerald-700" />
                  <span>{tAr.requiredChecklistTitle}</span>
                </p>
                {detailCheckboxes.map((chk) => (
                  <p key={chk.id} className="flex items-start gap-1.5 text-stone-700">
                    <Check size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-stone-500" />
                    <span>{chk.text}</span>
                  </p>
                ))}
                {serviceCfg.intakeQuestions.map((q) => (
                  <p key={q} className="flex items-start gap-1.5 text-stone-600">
                    <HelpCircle size={13} strokeWidth={1.5} className="mt-0.5 shrink-0 text-stone-400" />
                    <span>{q}</span>
                  </p>
                ))}
              </section>
            )}
          </div>

          <div className="mt-7">
            <ServiceDetailBooking provider={provider} service={service} specialists={catalog.specialists} />
          </div>
          <p className="mt-3 text-xs leading-5 text-stone-500">Choose a date and time in the booking window. Your slot is held once the studio confirms your request.</p>
        </div>
      </section>

      {relatedPortfolio.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-8">
          <p className="eyebrow">Lookbook</p>
          <h2 className="section-title">Related photos</h2>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {relatedPortfolio.slice(0, 4).map((item) => (
              <figure key={item.$id} className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
                <img src={getOptimizedStorageImageUrl(item.imageUrl, { width: 700 })} alt={item.title} width={700} height={700} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
                <figcaption className="p-3 text-sm font-medium">{item.title}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {otherServices.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="eyebrow">Explore the studio</p><h2 className="section-title">More from {provider.name}</h2></div>
            <Link href={`/${encodeURIComponent(provider.slug)}/#services`} className="text-sm font-semibold underline underline-offset-4">See all services</Link>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {otherServices.map((item) => (
              <Link key={item.$id} href={`/${encodeURIComponent(provider.slug)}/services/${encodeURIComponent(item.$id)}/`} className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white transition-colors duration-150 hover:border-stone-300">
                {item.imageUrl ? <img src={getOptimizedStorageImageUrl(item.imageUrl, { width: 700 })} alt="" width={700} height={500} loading="lazy" decoding="async" className="aspect-[1.4/1] w-full object-cover" /> : <div className="grid aspect-[1.4/1] place-items-center bg-stone-100 text-sm text-stone-500">{categoryLabel(item.category)}</div>}
                <div className="p-4">
                  <p className="text-xs font-medium text-stone-500">{categoryLabel(item.category)}</p>
                  <h3 className="mt-1 font-display text-xl font-medium">{item.title}</h3>
                  <p className="mt-2 text-sm font-semibold tabular-nums">{formatConfiguredServiceAllPrices(provider, item)}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
