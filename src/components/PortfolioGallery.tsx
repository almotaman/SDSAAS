'use client';

import { ArrowUpRight, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BrandConfig } from '@/config/types';

interface PortfolioGalleryProps {
  brand: BrandConfig;
}

export default function PortfolioGallery({ brand }: PortfolioGalleryProps) {
  const [category, setCategory] = useState('All work');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const categories = ['All work', ...new Set(brand.portfolioGallery.map((entry) => entry.category))];
  const visible = useMemo(
    () =>
      category === 'All work'
        ? brand.portfolioGallery
        : brand.portfolioGallery.filter((entry) => entry.category === category),
    [brand.portfolioGallery, category],
  );
  const selected = brand.portfolioGallery.find((entry) => entry.id === selectedId);

  return (
    <section className="mx-auto max-w-7xl px-4 pb-14 pt-12 sm:px-8 sm:pb-20">
      <div className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">A closer look</p>
          <h2 className="section-title">Made to be remembered.</h2>
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Filter portfolio">
          {categories.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => setCategory(entry)}
              className={`filter-pill ${category === entry ? 'filter-pill-active' : ''}`}
            >
              {entry}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {visible.map((entry, index) => (
          <button
            type="button"
            key={entry.id}
            onClick={() => setSelectedId(entry.id)}
            className={`group relative overflow-hidden rounded-2xl bg-stone-200 text-left ${
              index === 0 ? 'col-span-2 row-span-2 aspect-[1/1.05] sm:aspect-auto' : 'aspect-[.8/1]'
            }`}
          >
            <img
              src={entry.imageUrl}
              alt={entry.title}
              className="h-full w-full object-cover"
            />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-black/60" style={{ maskImage: 'linear-gradient(to top, black, transparent)' }} />
            <span className="absolute bottom-4 end-4 start-4 flex items-end justify-between text-start text-white">
              <span>
                <span className="block text-xs font-medium text-white/80">{entry.category}</span>
                <span className="mt-0.5 block font-display text-lg font-medium">{entry.title}</span>
              </span>
              <ArrowUpRight size={17} strokeWidth={1.5} className="mb-1 shrink-0" />
            </span>
          </button>
        ))}
      </div>
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selected.title}
          onClick={() => setSelectedId(null)}
        >
          <button
            type="button"
            aria-label="Close preview"
            className="absolute end-5 top-5 rounded-lg bg-white/15 p-2.5 text-white hover:bg-white/25"
            onClick={() => setSelectedId(null)}
          >
            <X size={20} />
          </button>
          <img
            src={selected.imageUrl}
            alt={selected.title}
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}
