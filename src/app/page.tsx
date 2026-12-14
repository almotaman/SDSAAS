import { ArrowDown, CalendarDays, Heart, QrCode } from 'lucide-react';
import { ThemeToggle } from '@/components/MotionPrimitives';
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
        <a href="/" className="font-display text-xl font-medium">
          Zahya
        </a>
        <nav className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <a
            href="#providers"
            className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 transition-colors duration-150 hover:border-stone-300 hover:text-ink"
          >
            Browse businesses
          </a>
          <a
            href="/signup"
            className="rounded-lg bg-ink px-3.5 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-stone-800"
          >
            Start 14-day free trial
          </a>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-14 pt-12 sm:px-8 sm:pb-20 sm:pt-16">
        <div className="max-w-3xl">
          <p className="eyebrow">Appointments, services &amp; rentals</p>
          <h1 className="mt-4 font-display text-5xl font-medium leading-[1.02] tracking-[-0.03em] sm:text-7xl">
            Every appointment, <em>booked smoothly.</em>
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-7 text-stone-600 sm:text-base">
            Discover local clinics, barbershops, beauty studios, photography studios, consultants, and rental stores — compare services and reserve a real time slot.
          </p>
          <a className="primary-button mt-8 bg-ink" href="#providers">
            Find a business <ArrowDown size={15} strokeWidth={1.5} />
          </a>
        </div>

        <div className="mt-14 grid gap-4 sm:mt-20 sm:grid-cols-3">
          <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
            <Heart className="text-stone-500" size={18} strokeWidth={1.5} />
            <h2 className="mt-4 font-display text-xl font-medium">Built for any store</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">
              Fixed pricing, starting-from estimates, per-unit options, add-ons, and rental rules in one flow.
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
            <CalendarDays className="text-stone-500" size={18} strokeWidth={1.5} />
            <h2 className="mt-4 font-display text-xl font-medium">Pick a real slot</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">
              Check live availability, choose staff preferences, and answer pre-visit questions upfront.
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
            <QrCode className="text-stone-500" size={18} strokeWidth={1.5} />
            <h2 className="mt-4 font-display text-xl font-medium">Deposit &amp; QR pass</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">
              See total price, deposit to hold your slot, travel fees, and receive a scannable check-in QR pass.
            </p>
          </div>
        </div>
      </section>

      <div id="providers">
        <ProviderDirectory initialProviders={initialProviders} />
      </div>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-5 py-7 text-xs text-stone-500 sm:px-8">
        <span>Zahya · Appointments &amp; rentals for service businesses</span>
        <nav className="flex flex-wrap items-center gap-4 font-medium">
          <a href="/privacy" className="hover:text-ink hover:underline">
            Privacy policy
          </a>
          <a href="/terms" className="hover:text-ink hover:underline">
            Terms of service
          </a>
          <a href="/admin/login" className="hover:text-ink hover:underline">
            Business login
          </a>
        </nav>
      </footer>
    </main>
  );
}
