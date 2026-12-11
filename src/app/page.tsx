import { ArrowDown, CalendarDays, Heart, Sparkles } from 'lucide-react';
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
        <a href="/" className="font-display text-xl">Zahya</a>
        <nav className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <a href="#providers" className="rounded-full border border-stone-200 px-4 py-2 text-xs font-semibold transition hover:bg-white">Browse businesses</a>
          <a href="/signup" className="rounded-full bg-ink px-4 py-2 text-xs font-semibold text-white">Start Your 14-Day Free Trial</a>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-14 pt-12 sm:px-8 sm:pb-20 sm:pt-20">
        <div className="max-w-3xl">
          <p className="eyebrow flex items-center gap-2"><Sparkles size={13} /> Appointments, services &amp; rentals</p>
          <h1 className="mt-5 font-display text-5xl leading-[.98] tracking-[-.04em] sm:text-7xl">
            Every appointment, <em>effortlessly booked.</em>
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-7 text-stone-600 sm:text-base">
            Discover local clinics, barbershops, beauty studios, photography studios, consultants, and rental stores — compare services and reserve a real time slot.
          </p>
          <a className="primary-button mt-8 bg-ink" href="#providers">
            Find a business <ArrowDown className="ml-2" size={15} />
          </a>
        </div>

        <div className="mt-14 grid gap-3 sm:mt-20 sm:grid-cols-3">
          <div className="rounded-3xl bg-white p-5">
            <Heart className="text-stone-500" size={18} />
            <h2 className="mt-4 font-display text-xl">Built for any store</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">Fixed pricing, starting-from estimates, per-unit options, add-ons, and rental rules in one flow.</p>
          </div>
          <div className="rounded-3xl bg-white p-5">
            <CalendarDays className="text-stone-500" size={18} />
            <h2 className="mt-4 font-display text-xl">Pick a real slot</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">Check live availability, choose staff preferences, and answer pre-visit questions upfront.</p>
          </div>
          <div className="rounded-3xl bg-white p-5">
            <Sparkles className="text-stone-500" size={18} />
            <h2 className="mt-4 font-display text-xl">Instant deposit &amp; QR</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">See total price, deposit to hold your slot, travel fees, and get a scannable check-in QR pass.</p>
          </div>
        </div>
      </section>

      <div id="providers">
        <ProviderDirectory initialProviders={initialProviders} />
      </div>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-5 py-7 text-xs text-stone-500 sm:px-8">
        <span>Zahya · Smart bookings, appointments &amp; rentals for every service business</span>
        <nav className="flex flex-wrap items-center gap-4 font-semibold">
          <a href="/privacy" className="hover:text-ink hover:underline">Privacy Policy</a>
          <a href="/terms" className="hover:text-ink hover:underline">Terms of Service</a>
          <a href="/admin/login" className="hover:text-ink hover:underline">Business Login</a>
        </nav>
      </footer>
    </main>
  );
}
