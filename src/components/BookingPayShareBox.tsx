'use client';

import { Check, Copy, ExternalLink, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { buildPaymentShareWhatsappUrl } from '@/lib/paymentShare';
import type { UiLang } from '@/lib/storefrontI18n';

export default function BookingPayShareBox({
  shareToken,
  shareUrl,
  amountText,
  studioName,
  serviceTitle,
  lang = 'ar',
}: {
  shareToken?: string;
  shareUrl?: string;
  amountText?: string;
  studioName?: string;
  serviceTitle?: string;
  lang?: UiLang;
}) {
  const [copied, setCopied] = useState(false);
  const isAr = lang === 'ar';
  const resolvedUrl =
    shareUrl && shareUrl.startsWith('http')
      ? shareUrl
      : shareToken && typeof window !== 'undefined'
        ? `${window.location.origin}/pay/${encodeURIComponent(shareToken)}`
        : shareUrl || '';

  if (!resolvedUrl) return null;

  function copyLink() {
    void navigator.clipboard?.writeText(resolvedUrl).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  }

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-start text-xs">
      <p className="font-extrabold text-amber-950">
        💳 {isAr ? 'تبعتي حد تاني يدفع عنك (مثل العريس)؟' : 'Want someone else (e.g. groom) to pay?'}
      </p>
      <p className="mt-1 text-[11px] text-amber-900">
        {isAr
          ? 'انسخي الرابط ده وابعتيهوله — هيرفع الإيصال والذكاء الاصطناعي يأكد الحجز فوراً!'
          : 'Send this direct link so they can transfer and upload the receipt with instant verification.'}
      </p>
      <p className="mt-2 break-all rounded-xl bg-white p-2 font-mono text-[11px] text-stone-800" dir="ltr">
        {resolvedUrl}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#271d1a] px-3.5 py-1.5 font-bold text-white"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? (isAr ? 'تم النسخ!' : 'Copied!') : isAr ? 'نسخ رابط الدفع' : 'Copy Pay Link'}
        </button>
        <a
          href={buildPaymentShareWhatsappUrl({
            shareUrl: resolvedUrl,
            amountText,
            studioName,
            serviceTitle,
            lang,
          })}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3.5 py-1.5 font-bold text-white"
        >
          <MessageCircle size={12} />
          {isAr ? 'واتساب للعريس' : 'Share on WhatsApp'}
        </a>
        <a
          href={resolvedUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-3 py-1.5 font-bold text-stone-700"
        >
          <ExternalLink size={11} />
        </a>
      </div>
    </div>
  );
}
