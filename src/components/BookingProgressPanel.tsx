'use client';

import { Check, LoaderCircle } from 'lucide-react';
import type { BookingProgressStep } from '@/lib/bookingProgress';
import { getStorefrontCopy, type UiLang } from '@/lib/storefrontI18n';

export default function BookingProgressPanel({
  step,
  slow,
  replacement = false,
  hasReceipt = true,
  lang = 'ar',
}: {
  step: BookingProgressStep;
  slow: boolean;
  replacement?: boolean;
  hasReceipt?: boolean;
  lang?: UiLang;
}) {
  const t = getStorefrontCopy(lang);
  const steps: { id: BookingProgressStep; label: string }[] =
    hasReceipt || replacement
      ? [
          { id: 'uploading', label: t.progressUploading },
          { id: 'verifying', label: t.progressVerifying },
          { id: 'finalizing', label: replacement ? t.progressUpdating : t.progressFinalizing },
        ]
      : [
          { id: 'uploading', label: t.progressSubmitting },
          { id: 'finalizing', label: t.progressFinalizing },
        ];
  const activeIndex = steps.findIndex((item) => item.id === step);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="rounded-2xl border border-[var(--accent)]/30 bg-white p-4 text-start"
    >
      <p className="mb-3 text-sm font-bold text-stone-900">
        {replacement ? t.progressReplaceTitle : t.progressTitle}
      </p>
      <ol className="space-y-2">
        {steps.map((item, index) => (
          <li
            key={item.id}
            aria-current={index === activeIndex ? 'step' : undefined}
            className={`flex items-center gap-2 text-sm ${index <= activeIndex ? 'font-semibold text-stone-900' : 'text-stone-400'}`}
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-stone-100 text-xs">
              {index < activeIndex ? (
                <Check size={13} />
              ) : index === activeIndex ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                index + 1
              )}
            </span>
            {item.label}
          </li>
        ))}
      </ol>
      {slow && <p className="mt-3 text-xs leading-5 text-amber-900">{t.progressSlowHint}</p>}
    </div>
  );
}
