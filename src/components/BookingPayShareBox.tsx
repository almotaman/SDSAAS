'use client';

import { Check, Copy, CreditCard, ExternalLink, MessageCircle } from 'lucide-react';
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
    <div dir={isAr ? 'rtl' : 'ltr'} className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-start text-xs">
      <p className="flex items-center gap-1.5 font-semibold text-stone-900">
        <CreditCard size={14} strokeWidth={1.5} className="text-stone-600" />
        {isAr ? 'تبعتي حد تاني يدفع عنك (مثل العريس)؟' : 'Send this payment link to someone else?'}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-stone-600">
        {isAr
          ? 'انسخي الرابط ده وابعتيهوله ليرفع الإيصال ويتم تأكيد الحجز تلقائياً.'
          : 'Share this link so they can transfer and upload the receipt with automatic verification.'}
      </p>
      <p className="mt-2.5 break-all rounded-lg border border-stone-200/80 bg-white p-2 font-mono text-[11px] text-stone-800" dir="ltr">
        {resolvedUrl}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#271d1a] px-3.5 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-stone-800"
        >
          {copied ? <Check size={13} strokeWidth={1.5} /> : <Copy size={13} strokeWidth={1.5} />}
          {copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ رابط الدفع' : 'Copy pay link'}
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
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-emerald-800"
        >
          <MessageCircle size={13} strokeWidth={1.5} />
          {isAr ? 'واتساب للعريس' : 'Share on WhatsApp'}
        </a>
        <a
          href={resolvedUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={isAr ? 'فتح رابط الدفع' : 'Open pay link'}
          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-100"
        >
          <ExternalLink size={13} strokeWidth={1.5} />
        </a>
      </div>
    </div>
  );
}
