import Script from 'next/script';
import { findProviderForOpsBySlug } from '@/lib/opsAuth';
import { isValidProviderSlug } from '@/lib/providerSlug';
import OpsMiniApp from './ops-mini-app';

export const dynamic = 'force-dynamic';

export default async function TelegramOpsMiniAppPage({
  params,
  searchParams,
}: {
  params: Promise<{ providerSlug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ providerSlug }, query] = await Promise.all([params, searchParams]);
  if (!isValidProviderSlug(providerSlug)) {
    return (
      <main className="grid min-h-screen place-items-center bg-paper p-6 text-center text-stone-900">
        <section className="max-w-sm rounded-2xl border border-stone-200 bg-white p-6">
          <h1 className="font-display text-2xl">لوحة الإدارة غير متاحة · Ops app unavailable</h1>
          <p className="mt-2 text-sm text-stone-600">
            تأكد من الرابط أو افتح البوت من تيليجرام. / Open this page from your studio Ops Telegram bot.
          </p>
        </section>
      </main>
    );
  }

  const provider = await findProviderForOpsBySlug(providerSlug);
  if (!provider) {
    return (
      <main className="grid min-h-screen place-items-center bg-paper p-6 text-center text-stone-900">
        <section className="max-w-sm rounded-2xl border border-stone-200 bg-white p-6">
          <h1 className="font-display text-2xl">لوحة الإدارة غير مفعّلة · Ops not configured</h1>
          <p className="mt-2 text-sm text-stone-600">
            فعّل بوت الإدارة الأول من لوحة تحكم الصالون. / Connect the Ops Bot in /admin Settings first.
          </p>
        </section>
      </main>
    );
  }

  const initialTab = query.tab === 'qr' ? 'qr' : query.tab === 'team' ? 'team' : 'schedule';

  return (
    <>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
      <OpsMiniApp
        provider={{
          name: provider.name,
          slug: provider.slug,
          accentColor: provider.accentColor || '#8b5e68',
          logoUrl: provider.logoUrl,
          currencyMode: provider.currencyMode,
        }}
        initialTab={initialTab}
      />
    </>
  );
}
