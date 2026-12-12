'use client';

import { Heart, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import CustomerAuthBar from '@/components/CustomerAuthBar';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { readSavedUiLang, type UiLang } from '@/lib/storefrontI18n';

export default function StorefrontAccountStrip() {
  const router = useRouter();
  const [lang] = useState<UiLang>(() => (typeof window !== 'undefined' ? readSavedUiLang() : 'ar'));
  const isAr = lang === 'ar';

  const syncPage = useCallback(() => {
    router.refresh();
  }, [router]);

  useZahyaLiveSync({
    tables: ['providers', 'platform_settings'],
    onSync: syncPage,
  });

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
