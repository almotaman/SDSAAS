'use client';

import { Heart, Store } from 'lucide-react';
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
      className="border-b border-stone-200/80 bg-stone-50/90 px-4 py-2 text-stone-700 backdrop-blur"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <a href="/" className="inline-flex items-center gap-1.5 font-medium text-stone-800 hover:underline">
            <Store size={13} strokeWidth={1.5} className="text-stone-500" />
            {isAr ? 'دليل زاهية' : 'Zahya'}
          </a>
          <a
            href="/wedding"
            className="inline-flex items-center gap-1.5 font-medium text-[#8b1e2b] hover:underline"
          >
            <Heart size={13} strokeWidth={1.5} className="text-[#8b1e2b]" />
            {isAr ? 'منصة الزفاف' : 'Wedding planner'}
          </a>
        </div>
        <CustomerAuthBar lang={lang} compact />
      </div>
    </div>
  );
}
