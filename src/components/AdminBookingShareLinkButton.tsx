'use client';

import { Check, Copy, CreditCard, ExternalLink, LoaderCircle, MessageCircle, Share2 } from 'lucide-react';
import { useState } from 'react';
import { adminFetch } from '@/lib/adminClient';
import { buildPaymentShareWhatsappUrl } from '@/lib/paymentShare';

export default function AdminBookingShareLinkButton({
  bookingId,
  existingToken,
  depositRequired,
  currencyLabel,
  studioName,
  serviceTitle,
}: {
  bookingId: string;
  existingToken?: string;
  depositRequired?: number;
  currencyLabel?: string;
  studioName?: string;
  serviceTitle?: string;
}) {
  const [shareUrl, setShareUrl] = useState(() =>
    existingToken && typeof window !== 'undefined'
      ? `${window.location.origin}/pay/${encodeURIComponent(existingToken)}`
      : '',
  );
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  async function ensureAndCopy() {
    setErr('');
    let targetUrl = shareUrl;
    if (!targetUrl) {
      setBusy(true);
      try {
        const res = await adminFetch<{ paymentShareUrl: string }>(
          `/api/admin/bookings/${encodeURIComponent(bookingId)}/share-link`,
          { method: 'POST' },
        );
        targetUrl = res.paymentShareUrl;
        setShareUrl(targetUrl);
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not create share link.');
        setBusy(false);
        return;
      } finally {
        setBusy(false);
      }
    }
    if (targetUrl) {
      await navigator.clipboard?.writeText(targetUrl).catch(() => {});
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
      <p className="flex items-center gap-1.5 font-semibold text-stone-900">
        <CreditCard size={13} strokeWidth={1.5} className="text-stone-600" />
        <span>رابط الدفع المباشر للعميل / العريس (Direct pay link)</span>
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void ensureAndCopy()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1c1917] px-3.5 py-1.5 font-medium text-white disabled:opacity-50"
        >
          {busy ? (
            <LoaderCircle size={12} className="animate-spin" />
          ) : copied ? (
            <Check size={12} className="text-emerald-300" />
          ) : (
            <Copy size={12} strokeWidth={1.5} />
          )}
          {copied ? 'Copied link' : shareUrl ? 'Copy payment link' : 'Generate & copy pay link'}
        </button>

        {shareUrl && (
          <>
            <a
              href={buildPaymentShareWhatsappUrl({
                shareUrl,
                amountText: depositRequired && currencyLabel ? `${depositRequired} ${currencyLabel}` : '',
                studioName,
                serviceTitle,
                lang: 'ar',
              })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-medium text-white"
            >
              <MessageCircle size={12} strokeWidth={1.5} /> WhatsApp
            </a>
            <a
              href={shareUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-3 py-1.5 font-bold text-stone-800"
            >
              <Share2 size={11} /> Preview <ExternalLink size={10} />
            </a>
          </>
        )}
      </div>
      {shareUrl && <p className="mt-1.5 break-all font-mono text-[11px] text-stone-700">{shareUrl}</p>}
      {err && <p className="mt-1 text-rose-800">{err}</p>}
    </div>
  );
}
