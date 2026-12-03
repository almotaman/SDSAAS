'use client';

import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import type { BrandConfig, CartLine } from '@/config/types';
import CatalogGrid from './CatalogGrid';
import CartCheckoutDrawer from './CartCheckoutDrawer';
import Header from './Header';
import PortfolioGallery from './PortfolioGallery';

interface StorefrontProps {
  brand: BrandConfig;
}

export default function Storefront({ brand }: StorefrontProps) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const count = cart.reduce((total, line) => total + line.quantity, 0);
  const categories = useMemo(
    () => [...new Set(brand.items.map((item) => item.category))],
    [brand.items],
  );

  function add(itemId: string, variant?: string) {
    setCart((current) => {
      const match = current.find((line) => line.itemId === itemId && line.variant === variant);
      return match
        ? current.map((line) =>
            line === match ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [...current, { itemId, variant, quantity: 1 }];
    });
  }

  function updateQuantity(itemId: string, variant: string | undefined, quantity: number) {
    setCart((current) =>
      quantity < 1
        ? current.filter((line) => !(line.itemId === itemId && line.variant === variant))
        : current.map((line) =>
            line.itemId === itemId && line.variant === variant ? { ...line, quantity } : line,
          ),
    );
  }

  function remove(itemId: string, variant?: string) {
    setCart((current) => current.filter((line) => !(line.itemId === itemId && line.variant === variant)));
  }

  const style = { '--accent': brand.accentColor } as CSSProperties;

  return (
    <main style={style} className="min-h-screen bg-paper text-ink">
      <Header brand={brand} itemCount={count} onCartClick={() => setCartOpen(true)} />
      <section className="relative isolate overflow-hidden">
        <div className="absolute -right-36 -top-32 -z-10 h-[28rem] w-[28rem] rounded-full bg-[var(--accent)]/10 blur-3xl" />
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 pb-12 pt-9 sm:px-8 sm:pb-16 sm:pt-14 lg:grid-cols-[.9fr_1.1fr] lg:gap-14 lg:py-16">
          <div className="order-2 max-w-xl lg:order-1">
            <p className="eyebrow">Khartoum · Sudan</p>
            <h1 className="mt-4 font-display text-[2.9rem] leading-[.99] tracking-[-.045em] sm:text-6xl lg:text-7xl">
              {brand.storeMode === 'booking' ? 'A little time, just for you.' : 'Good things, made with meaning.'}
            </h1>
            <p className="mt-5 max-w-md text-sm leading-6 text-stone-600 sm:text-base sm:leading-7">{brand.tagline}</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a href="#shop" className="primary-button">
                {brand.storeMode === 'booking' ? 'Explore services' : 'Explore the collection'}
              </a>
              <span className="text-xs text-stone-500">{categories.slice(0, 3).join(' · ')}</span>
            </div>
            <div className="mt-10 flex items-center gap-3 border-t border-stone-200 pt-5">
              <div className="flex -space-x-2">
                {brand.portfolioGallery.slice(0, 3).map((entry) => (
                  <img key={entry.id} src={entry.imageUrl} alt="" className="h-8 w-8 rounded-full border-2 border-paper object-cover" />
                ))}
              </div>
              <p className="text-xs text-stone-500">Thoughtful details. Personal service.</p>
            </div>
          </div>
          <div className="order-1 relative h-[20rem] overflow-hidden rounded-[1.7rem] bg-stone-200 sm:h-[29rem] lg:order-2 lg:h-[34rem]">
            <img
              src={brand.portfolioGallery[0]?.imageUrl ?? brand.items[0]?.imageUrl}
              alt={`${brand.brandName} collection`}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
            <p className="absolute bottom-5 left-5 font-display text-xl text-white sm:bottom-7 sm:left-7 sm:text-2xl">
              {brand.portfolioGallery[0]?.title ?? brand.brandName}
            </p>
          </div>
        </div>
      </section>
      {brand.storeMode !== 'catalog' && brand.portfolioGallery.length > 0 && <PortfolioGallery brand={brand} />}
      <CatalogGrid brand={brand} onAdd={add} />
      <footer className="border-t border-stone-200 px-4 py-8 text-center text-xs text-stone-500">
        <p className="font-display text-lg text-ink">{brand.brandName}</p>
        <p className="mt-1">{brand.tagline}</p>
        <p className="mt-4">Made for you, in Sudan.</p>
      </footer>
      <CartCheckoutDrawer
        brand={brand}
        cart={cart}
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onQuantityChange={updateQuantity}
        onRemove={remove}
        onClear={() => setCart([])}
      />
    </main>
  );
}
