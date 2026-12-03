import Link from 'next/link';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { BRANDS } from '@/config';

export default function HomePage() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <span className="font-display text-xl">Saha Studio</span>
        <span className="rounded-full border border-stone-200 px-3 py-1.5 text-[10px] uppercase tracking-[.16em] text-stone-500">Digital storefronts</span>
      </header>
      <section className="mx-auto max-w-6xl px-5 pb-12 pt-12 sm:px-8 sm:pb-20 sm:pt-20">
        <div className="max-w-3xl">
          <p className="eyebrow flex items-center gap-2"><Sparkles size={13} /> Independent brands, made vivid</p>
          <h1 className="mt-5 font-display text-5xl leading-[.98] tracking-[-.04em] sm:text-7xl">
            A good shop should feel like <em>its own place.</em>
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-7 text-stone-600 sm:text-base">
            A small collection of storefronts built for makers, artists, and the people who shop with them.
          </p>
        </div>
        <div className="mt-14 grid gap-5 sm:mt-20 sm:grid-cols-2">
          {Object.values(BRANDS).map((brand, index) => (
            <Link
              key={brand.slug}
              href={`/${brand.slug}/`}
              className="group grid overflow-hidden rounded-[1.7rem] bg-white sm:grid-cols-[.9fr_1.1fr]"
            >
              <div className="relative min-h-64 overflow-hidden bg-stone-200 sm:min-h-80">
                <img
                  src={brand.portfolioGallery[0]?.imageUrl ?? brand.items[0]?.imageUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105"
                />
                <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-[9px] uppercase tracking-[.15em]">
                  0{index + 1} / Demo store
                </span>
              </div>
              <div className="flex flex-col justify-between p-5 sm:p-7">
                <div>
                  <p className="text-[10px] uppercase tracking-[.16em] text-stone-500">{brand.storeMode} storefront</p>
                  <h2 className="mt-3 font-display text-3xl">{brand.brandName}</h2>
                  <p className="mt-2 text-sm leading-6 text-stone-600">{brand.tagline}</p>
                </div>
                <span className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent)]" style={{ '--accent': brand.accentColor } as React.CSSProperties}>
                  Visit store <ArrowUpRight size={16} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
      <footer className="mx-auto max-w-6xl border-t border-stone-200 px-5 py-7 text-xs text-stone-500 sm:px-8">
        Designed for good work and the people behind it.
      </footer>
    </main>
  );
}
