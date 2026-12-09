import Script from 'next/script';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows, sanitizePublicProvider } from '@/lib/appwriteServer';
import { isValidProviderSlug } from '@/lib/providerSlug';
import type { Provider, Service } from '@/types/booking';
import TelegramMiniApp from './telegram-mini-app';

export const dynamic = 'force-dynamic';

export default async function TelegramMiniAppPage({
  params,
  searchParams,
}: {
  params: Promise<{ providerSlug: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const [{ providerSlug }, query] = await Promise.all([params, searchParams]);
  if (!isValidProviderSlug(providerSlug)) {
    return <main className="grid min-h-screen place-items-center bg-[#fbf8f4] p-6 text-center"><section><h1 className="font-display text-3xl">This booking app is unavailable</h1><p className="mt-2 text-stone-600">Please return to Telegram and contact the studio.</p></section></main>;
  }
  const app = getAppwriteServerServices();
  const matches = await app.tablesDB.listRows<Provider & Models.Row>(app.databaseId, 'providers', [
    Query.equal('slug', providerSlug),
    Query.equal('isActive', true),
    Query.limit(1),
  ]);
  const provider = matches.rows.find((row) => row.isActive && row.telegramBotToken);
  if (!provider) return <main className="grid min-h-screen place-items-center bg-[#fbf8f4] p-6 text-center"><section><h1 className="font-display text-3xl">This booking app is unavailable</h1><p className="mt-2 text-stone-600">Please return to Telegram and contact the studio.</p></section></main>;
  const services = await listAllRows<Service & Models.Row>(app.tablesDB, app.databaseId, 'services', [
    Query.equal('providerId', provider.$id),
    Query.equal('isActive', true),
    Query.select([
      '$id',
      'providerId',
      'title',
      'category',
      'durationMinutes',
      'bufferMinutes',
      'fullPrice',
      'depositAmount',
      'imageUrl',
      'description',
      'isActive',
      'currencyMode',
      'priceEgp',
      'priceSdg',
    ]),
  ]);
  const publicProvider = sanitizePublicProvider(provider);
  const mode = query.mode === 'edit' || query.mode === 'cancel' ? query.mode : 'book';
  return <><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" /><TelegramMiniApp provider={publicProvider} services={services} mode={mode} /></>;
}
