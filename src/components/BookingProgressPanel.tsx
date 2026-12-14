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
      className="rounded-xl border border-stone-200 bg-white p-4 text-start"
    >
      <p className="mb-3 text-sm font-medium text-stone-900">
        {replacement ? t.progressReplaceTitle : t.progressTitle}
      </p>
      <ol className="space-y-0">
        {steps.map((item, index) => {
          const isCompleted = index < activeIndex;
          const isActive = index === activeIndex;
          const hasNext = index < steps.length - 1;
          return (
            <li
              key={item.id}
              aria-current={isActive ? 'step' : undefined}
              className="relative flex items-start gap-2.5 pb-3 last:pb-0"
            >
              <div className="relative flex flex-col items-center">
                <span
                  className={`relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs tabular-nums transition-colors duration-200 ${
                    isCompleted
                      ? 'bg-[var(--accent)] text-white shadow-sm'
                      : isActive
                        ? 'border-2 border-[var(--accent)] bg-white text-[var(--accent)]'
                        : 'bg-stone-100 text-stone-400'
                  }`}
                >
                  {isCompleted ? (
                    <Check size={13} strokeWidth={2.8} />
                  ) : isActive ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    index + 1
                  )}
                </span>
                {hasNext && (
                  <span
                    aria-hidden="true"
                    className="relative mt-0.5 h-4 w-0.5 overflow-hidden rounded-full bg-stone-200"
                  >
                    <span
                      style={{
                        transform: `scaleY(${isCompleted ? 1 : 0})`,
                        transformOrigin: 'top',
                        transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                      className="absolute inset-0 bg-[var(--accent)]"
                    />
                  </span>
                )}
              </div>
              <span
                className={`pt-0.5 text-sm transition-colors duration-200 ${
                  isCompleted || isActive ? 'font-medium text-stone-900' : 'text-stone-400'
                }`}
              >
                {item.label}
              </span>
            </li>
          );
        })}
      </ol>
      {slow && <p className="mt-3 text-xs leading-5 text-amber-900">{t.progressSlowHint}</p>}
    </div>
  );
}
