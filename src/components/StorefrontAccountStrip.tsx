'use client';

import { Heart, Sparkles } from 'lucide-react';
import { useState } from 'react';
import CustomerAuthBar from '@/components/CustomerAuthBar';
import { readSavedUiLang, type UiLang } from '@/lib/storefrontI18n';

export default function StorefrontAccountStrip() {
  const [lang] = useState<UiLang>(() => (typeof window !== 'undefined' ? readSavedUiLang() : 'ar'));
  const isAr = lang === 'ar';

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="border-b border-stone-200/70 bg-stone-50/90 px-4 py-1.5 text-stone-700 backdrop-blur"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <a href="/" className="inline-flex items-center gap-1 font-bold text-stone-800 hover:underline">
            <Sparkles size={11} className="text-amber-600" />
            {isAr ? 'دليل زاهية' : 'Zahya'}
          </a>
          <a
            href="/wedding"
            className="inline-flex items-center gap-1 font-bold text-rose-700 hover:underline"
          >
            <Heart size={11} className="fill-rose-500 text-rose-500" />
            {isAr ? 'منصة الزفاف' : 'Wedding Planner'}
          </a>
        </div>
        <CustomerAuthBar lang={lang} compact />
      </div>
    </div>
  );
}
