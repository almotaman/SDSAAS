'use client';

import { Instagram, MessageCircle, ShoppingBag } from 'lucide-react';
import type { BrandConfig } from '@/config/types';

interface HeaderProps {
  brand: BrandConfig;
  itemCount: number;
  onCartClick: () => void;
}

export default function Header({ brand, itemCount, onCartClick }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/70 bg-paper/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-8">
        <a href={`/${brand.slug}/`} className="flex min-w-0 items-center gap-3">
          <img
            src={brand.logoUrl}
            alt=""
            className="h-11 w-11 rounded-full object-cover ring-1 ring-black/5"
          />
          <span className="min-w-0">
            <span className="block truncate font-display text-lg leading-tight">{brand.brandName}</span>
            <span className="block max-w-44 truncate text-[10px] text-stone-500 sm:max-w-60 sm:text-[11px]">
              {brand.tagline}
            </span>
          </span>
        </a>
        <div className="flex items-center gap-2">
          <a
            className="icon-button h-9 w-9"
            href={`https://wa.me/${brand.whatsappNumber}`}
            aria-label={`Message ${brand.brandName} on WhatsApp`}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle size={17} />
          </a>
          <a
            className="icon-button h-9 w-9"
            href={`https://instagram.com/${brand.instagramUsername}`}
            aria-label={`${brand.brandName} on Instagram`}
            target="_blank"
            rel="noreferrer"
          >
            <Instagram size={17} />
          </a>
          <button type="button" onClick={onCartClick} className="cart-button">
            <ShoppingBag size={17} />
            <span className="hidden sm:inline">Your bag</span>
            <span className="cart-count" aria-label={`${itemCount} items in bag`}>{itemCount}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
