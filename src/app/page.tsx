import { ArrowDown, CalendarDays, Heart, Sparkles } from 'lucide-react';
import ProviderDirectory from '@/components/ProviderDirectory';
import { getCachedActiveProviders } from '@/lib/publicCache';
import type { Provider } from '@/types/booking';

export const revalidate = 60;

export default async function HomePage() {
  let initialProviders: Provider[] | null = null;
  try {
    initialProviders = await getCachedActiveProviders();
  } catch {
    initialProviders = null;
  }

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <a href="/" className="font-display text-xl">Saha Studio</a>
        <nav className="flex items-center gap-3"><a href="#providers" className="rounded-full border border-stone-200 px-4 py-2 text-xs font-semibold transition hover:bg-white">Find a provider</a><a href="/signup" className="rounded-full bg-ink px-4 py-2 text-xs font-semibold text-white">Start Your 14-Day Free Trial</a></nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-14 pt-12 sm:px-8 sm:pb-20 sm:pt-20">
        <div className="max-w-3xl">
          <p className="eyebrow flex items-center gap-2"><Sparkles size={13} /> Beauty, styling &amp; rentals for women</p>
          <h1 className="mt-5 font-display text-5xl leading-[.98] tracking-[-.04em] sm:text-7xl">
            Your next appointment, <em>beautifully booked.</em>
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-7 text-stone-600 sm:text-base">
            Discover local beauty and styling providers, explore their work, and request a service or rental slot that fits your day.
          </p>
          <a className="primary-button mt-8 bg-ink" href="#providers">
            Find your appointment <ArrowDown className="ml-2" size={15} />
          </a>
        </div>

        <div className="mt-14 grid gap-3 sm:mt-20 sm:grid-cols-3">
          <div className="rounded-3xl bg-white p-5">
            <Heart className="text-stone-500" size={18} />
            <h2 className="mt-4 font-display text-xl">Made for your moment</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">Browse makeup, hair, bridal services, and occasionwear rentals.</p>
          </div>
          <div className="rounded-3xl bg-white p-5">
            <CalendarDays className="text-stone-500" size={18} />
            <h2 className="mt-4 font-display text-xl">Choose a real slot</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">Check the date and available appointment or pickup times before sending a request.</p>
          </div>
          <div className="rounded-3xl bg-white p-5">
            <Sparkles className="text-stone-500" size={18} />
            <h2 className="mt-4 font-display text-xl">Know the deposit</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">See the service price, deposit to hold your slot, and remaining balance upfront.</p>
          </div>
        </div>
      </section>

      <div id="providers">
        <ProviderDirectory initialProviders={initialProviders} />
      </div>

      <footer className="mx-auto max-w-6xl border-t border-stone-200 px-5 py-7 text-xs text-stone-500 sm:px-8">
        Saha Studio · Women’s services, appointments &amp; rentals
      </footer>
    </main>
  );
}
