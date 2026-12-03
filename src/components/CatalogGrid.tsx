'use client';

import { ArrowUpRight, Check, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BrandConfig, ItemType } from '@/config/types';

interface CatalogGridProps {
  brand: BrandConfig;
  onAdd: (itemId: string, variant?: string) => void;
}

const labels: Record<ItemType, string> = {
  product: 'Product',
  rental: 'Rental',
  service: 'Service',
};

export default function CatalogGrid({ brand, onAdd }: CatalogGridProps) {
  const categories = ['Everything', ...new Set(brand.items.map((item) => item.category))];
  const [category, setCategory] = useState('Everything');
  const [variants, setVariants] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<string | null>(null);
  const visible = useMemo(
    () =>
      category === 'Everything'
        ? brand.items
        : brand.items.filter((item) => item.category === category),
    [brand.items, category],
  );

  function add(itemId: string) {
    onAdd(itemId, variants[itemId]);
    setAdded(itemId);
    window.setTimeout(() => setAdded((current) => (current === itemId ? null : current)), 1200);
  }

  return (
    <section id="shop" className="mx-auto max-w-7xl px-4 pb-20 pt-10 sm:px-8">
      <div className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">{brand.storeMode === 'booking' ? 'Reserve your time' : 'The collection'}</p>
          <h2 className="section-title">{brand.storeMode === 'booking' ? 'Choose your service.' : 'Find your favourite.'}</h2>
        </div>
        {categories.length > 2 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {categories.map((entry) => (
              <button
                type="button"
                key={entry}
                onClick={() => setCategory(entry)}
                className={`filter-pill whitespace-nowrap ${category === entry ? 'filter-pill-active' : ''}`}
              >
                {entry}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
        {visible.map((item) => (
          <article key={item.id} className="group min-w-0">
            <div className="relative aspect-[.82/1] overflow-hidden rounded-2xl bg-stone-200 sm:rounded-3xl">
              <img
                src={item.imageUrl}
                alt={item.title}
                className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
              />
              <span className="absolute left-3 top-3 rounded-full bg-paper/90 px-3 py-1 text-[9px] font-semibold uppercase tracking-[.15em] text-stone-700 backdrop-blur">
                {labels[item.type]}
              </span>
              <button
                type="button"
                aria-label={`Add ${item.title}`}
                onClick={() => add(item.id)}
                className="absolute bottom-3 right-3 grid h-10 w-10 place-items-center rounded-full bg-white shadow-lg transition hover:scale-105"
              >
                {added === item.id ? <Check size={17} /> : <ArrowUpRight size={17} />}
              </button>
            </div>
            <div className="px-1 pt-3">
              <p className="text-[10px] uppercase tracking-[.16em] text-stone-500">{item.category}</p>
              <div className="mt-1 flex items-start justify-between gap-2">
                <h3 className="font-display text-base leading-tight sm:text-xl">{item.title}</h3>
                <span className="shrink-0 text-xs font-medium sm:text-sm">
                  {new Intl.NumberFormat('en').format(item.price)} <span className="text-[10px] text-stone-500">{brand.currency}</span>
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-stone-500">{item.description}</p>
              {item.variants && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {item.variants.map((variant) => (
                    <button
                      type="button"
                      key={variant}
                      aria-pressed={variants[item.id] === variant}
                      onClick={() => setVariants((current) => ({ ...current, [item.id]: variant }))}
                      className={`rounded-full border px-2.5 py-1 text-[10px] transition ${
                        variants[item.id] === variant
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-stone-200 text-stone-600 hover:border-stone-400'
                      }`}
                    >
                      {variant}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => add(item.id)}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]"
              >
                {added === item.id ? <Check size={14} /> : <Plus size={14} />}
                {item.type === 'product' ? 'Add to Cart' : 'Book Service'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
