'use client';

import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Heart,
  ImageUp,
  MessageCircle,
  Receipt,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useCallback, useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react';
import BookingProgressPanel from '@/components/BookingProgressPanel';
import type { BookingProgressStep } from '@/lib/bookingProgress';
import { postBookingWithProgress, validateClientReceiptFile } from '@/lib/bookingStreamClient';
import { formatCurrency } from '@/lib/currencyPricing';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { optimizeUploadImage } from '@/lib/optimizeUploadImage';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';

export interface PayLinkSnapshot {
  shareToken: string;
  bookingId: string;
  clientName: string;
  serviceTitle: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  locationMode: 'studio' | 'home';
  totalPrice: number;
  depositRequired: number;
  currency: 'EGP' | 'SDG';
  depositStatus: 'unpaid' | 'pending_review' | 'verified';
  bookingStatus: string;
  aiVerificationNote: string;
  hasReceipt: boolean;
  autoApproveDeposits: boolean;
  canUpload: boolean;
  provider: {
    name: string;
    slug: string;
    logoUrl: string;
    accentColor: string;
    instapayHandle: string;
    vodafoneCashNumber: string;
    bankakAccount: string;
    whatsappNumber: string;
  };
  qrPassUrl?: string;
  qrDataUrl?: string;
}

interface PayUploadResponse {
  depositStatus: 'unpaid' | 'pending_review' | 'verified';
  bookingStatus: string;
  receiptOutcome: string;
  verificationMessage: string;
  aiVerificationNote: string;
  qrPassUrl?: string;
  qrDataUrl?: string;
}

export default function PayLinkClient({ initial }: { initial: PayLinkSnapshot }) {
  const [data, setData] = useState<PayLinkSnapshot>(initial);
  const [lang, setLang] = useState<UiLang>(() => (typeof window !== 'undefined' ? readSavedUiLang() : 'ar'));
  const [payerName, setPayerName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<BookingProgressStep>('uploading');
  const [slow, setSlow] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [celebrate, setCelebrate] = useState(initial.depositStatus === 'verified');

  const isAr = lang === 'ar';
  const accentStyle = { '--accent': data.provider.accentColor || '#8b5e68' } as CSSProperties;

  const refreshPayLinkLive = useCallback(async () => {
    try {
      const response = await fetch(`/api/pay/${encodeURIComponent(data.shareToken)}`, {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const latest = (await response.json()) as Partial<PayLinkSnapshot>;
      setData((prev) => ({
        ...prev,
        ...latest,
        shareToken: prev.shareToken,
      }));
      if (latest.depositStatus === 'verified') {
        setCelebrate(true);
      }
    } catch {
      // Keep current snapshot if offline
    }
  }, [data.shareToken]);

  useZahyaLiveSync({
    tables: ['bookings', 'providers'],
    onSync: () => {
      void refreshPayLinkLive();
    },
    pollMs: data.depositStatus === 'verified' ? 0 : 10_000,
  });

  function toggleLang() {
    const next: UiLang = isAr ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  function copyText(key: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1800);
    });
  }

  async function onPickFile(event: ChangeEvent<HTMLInputElement>) {
    setError('');
    const picked = event.target.files?.[0];
    if (!picked) {
      setFile(null);
      setPreviewUrl('');
      return;
    }
    const validationError = validateClientReceiptFile(picked);
    if (validationError) {
      setError(
        isAr
          ? 'يرجى رفع صورة واضحة أو ملف PDF للإيصال بحد أقصى 20 ميجابايت.'
          : validationError,
      );
      setFile(null);
      setPreviewUrl('');
      return;
    }
    const optimized = await optimizeUploadImage(picked, 1600);
    setFile(optimized);
    if (optimized.type.startsWith('image/')) {
      const nextPreview = URL.createObjectURL(optimized);
      setPreviewUrl(nextPreview);
    } else {
      setPreviewUrl('');
    }
  }

  async function submitReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || submitting) return;
    setError('');
    setFeedback('');
    setSubmitting(true);
    setStep('uploading');
    setSlow(false);

    const slowTimer = window.setTimeout(() => setSlow(true), 6000);
    try {
      const body = new FormData();
      body.set('receipt', file);
      if (payerName.trim()) body.set('payerName', payerName.trim());

      const response = await postBookingWithProgress<PayUploadResponse>(
        `/api/pay/${encodeURIComponent(data.shareToken)}?progress=1`,
        body,
        (nextStep) => setStep(nextStep),
      );

      setFeedback(response.verificationMessage);
      setData((prev) => ({
        ...prev,
        depositStatus: response.depositStatus,
        bookingStatus: response.bookingStatus,
        aiVerificationNote: response.aiVerificationNote,
        hasReceipt: true,
        canUpload: response.depositStatus === 'unpaid',
        ...(response.qrPassUrl ? { qrPassUrl: response.qrPassUrl } : {}),
        ...(response.qrDataUrl ? { qrDataUrl: response.qrDataUrl } : {}),
      }));
      if (response.depositStatus === 'verified') {
        setCelebrate(true);
      }
      setFile(null);
      setPreviewUrl('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر رفع الإيصال الآن. حاول مرة أخرى.'
            : 'Could not upload receipt right now. Please try again.',
      );
    } finally {
      window.clearTimeout(slowTimer);
      setSubmitting(false);
    }
  }

  const handles = [
    {
      id: 'instapay',
      label: isAr ? 'إنستا باي · InstaPay' : 'InstaPay',
      value: data.provider.instapayHandle,
      tone: 'bg-purple-50 border-purple-200 text-purple-950',
    },
    {
      id: 'vf',
      label: isAr ? 'فودافون كاش · Vodafone Cash' : 'Vodafone Cash',
      value: data.provider.vodafoneCashNumber,
      tone: 'bg-rose-50 border-rose-200 text-rose-950',
    },
    {
      id: 'bankak',
      label: isAr ? 'بنكك · Bankak' : 'Bankak',
      value: data.provider.bankakAccount,
      tone: 'bg-amber-50 border-amber-200 text-amber-950',
    },
  ].filter((item) => item.value.trim().length > 0);

  const isConfirmed =
    data.depositStatus === 'verified' ||
    data.bookingStatus === 'confirmed' ||
    data.bookingStatus === 'checked_in';
  const isPendingReview = data.depositStatus === 'pending_review' && !isConfirmed;

  return (
    <main
      dir={isAr ? 'rtl' : 'ltr'}
      style={accentStyle}
      className="min-h-screen bg-[#f7f2ec] px-4 py-6 text-stone-900 sm:py-10"
    >
      <div className="mx-auto max-w-lg space-y-4">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl text-lg font-medium text-white"
              style={{ backgroundColor: data.provider.accentColor || '#8b5e68' }}
            >
              {data.provider.logoUrl ? (
                <img
                  src={getOptimizedStorageImageUrl(data.provider.logoUrl, { width: 160 })}
                  alt={data.provider.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                data.provider.name.slice(0, 1)
              )}
            </span>
            <div>
              <p className="text-xs font-medium text-stone-500">
                {isAr ? 'رابط دفع حجز زاهية' : 'Zahya Direct Pay Link'}
              </p>
              <h1 className="font-display text-xl font-medium text-stone-900">{data.provider.name}</h1>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleLang}
            className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50"
          >
            {isAr ? 'English' : 'العربية'}
          </button>
        </div>

        {/* Main Card */}
        <section className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
          {/* Step 1: Booking & Amount Banner */}
          <div className="border-b border-stone-100 bg-[#271d1a] p-6 text-white">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-[#f3d9b5]">
                  <Receipt size={12} strokeWidth={1.5} />
                  {isAr ? `طلب حجز باسم ${data.clientName}` : `Booking for ${data.clientName}`}
                </p>
                <h2 className="mt-3 font-display text-2xl font-medium leading-snug">{data.serviceTitle}</h2>
                <div className="mt-2 flex flex-wrap gap-3 text-xs tabular-nums text-stone-200">
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={13} strokeWidth={1.5} /> <bdi dir="ltr">{data.bookingDate}</bdi>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock size={13} strokeWidth={1.5} /> <bdi dir="ltr">{data.startTime}–{data.endTime}</bdi>
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-center">
                <p className="text-[11px] font-medium text-stone-300">
                  {isAr ? 'المطلوب دفعه الآن (العربون)' : 'Amount due now'}
                </p>
                <p className="mt-0.5 text-2xl font-semibold tabular-nums text-[#f8dfb9]" dir="ltr">
                  {formatCurrency(data.depositRequired, data.currency)}
                </p>
                <p className="text-[11px] tabular-nums text-stone-300">
                  {isAr
                    ? `من إجمالي ${formatCurrency(data.totalPrice, data.currency)}`
                    : `of ${formatCurrency(data.totalPrice, data.currency)} total`}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-5 sm:p-6">
            {/* Confirmed Status + QR */}
            {isConfirmed && (
              <div
                className={`rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-5 text-center ${
                  celebrate ? 'animate-fade-content' : ''
                }`}
              >
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-emerald-600 text-white">
                  <CheckCircle2 size={24} strokeWidth={1.75} />
                </div>
                <h3 className="mt-3 font-display text-2xl font-medium text-emerald-950">
                  {isAr ? 'تم تأكيد الدفع والحجز بنجاح' : 'Payment verified and confirmed'}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-emerald-900">
                  {feedback ||
                    (isAr
                      ? 'تم اعتماد العربون وإصدار تذكرة الدخول فوراً.'
                      : 'Deposit approved and your studio entry pass is active.')}
                </p>

                {data.qrDataUrl && (
                  <div className="mt-5 inline-block rounded-xl border border-emerald-200/80 bg-white p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={data.qrDataUrl}
                      alt="Booking QR Pass"
                      width={200}
                      height={200}
                      className="mx-auto"
                    />
                    {data.qrPassUrl && (
                      <a
                        href={data.qrPassUrl}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800"
                      >
                        {isAr ? 'فتح تذكرة الدخول (QR)' : 'Open entry pass'}
                        <ExternalLink size={12} strokeWidth={1.5} />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Pending Owner Manual Review */}
            {isPendingReview && (
              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-5 text-center">
                <p className="inline-flex items-center gap-1.5 text-base font-semibold text-amber-950">
                  <Receipt size={16} strokeWidth={1.5} />
                  {isAr ? 'الإيصال قيد المراجعة الآن' : 'Receipt under owner review'}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-amber-900">
                  {feedback ||
                    (isAr
                      ? 'تم استلام الإيصال بنجاح. سيقوم صاحب المتجر بمراجعته وتأكيد الحجز خلال دقائق.'
                      : 'Your receipt was received and sent to the studio owner for manual approval.')}
                </p>
              </div>
            )}

            {/* Rejected Notice Before Re-Upload */}
            {data.canUpload && data.hasReceipt && data.aiVerificationNote && (
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-4 text-sm text-rose-900">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle size={15} strokeWidth={1.5} />
                  {isAr ? 'يرجى رفع صورة أوضح للتحويل' : 'Please upload a clearer transfer screenshot'}
                </p>
                <p className="mt-1 text-xs opacity-90">{data.aiVerificationNote}</p>
              </div>
            )}

            {/* Step 2 & Step 3 when upload is allowed */}
            {data.canUpload && (
              <>
                <div className="rounded-xl border border-stone-200/80 bg-stone-50 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                    <span className="grid h-6 w-6 place-items-center rounded-md bg-stone-900 text-xs font-medium tabular-nums text-white">1</span>
                    {isAr ? 'انسخ حساب التحويل وحوّل المبلغ' : 'Copy account details and send transfer'}
                  </p>

                  {handles.length === 0 ? (
                    <p className="mt-2 text-xs text-stone-600">
                      {isAr
                        ? 'تواصل مع المتجر على واتساب لمعرفة رقم التحويل.'
                        : 'Contact the studio on WhatsApp for payment account details.'}
                    </p>
                  ) : (
                    <div className="mt-3 grid gap-2.5">
                      {handles.map((handle) => (
                        <div
                          key={handle.id}
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${handle.tone}`}
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-medium opacity-75">{handle.label}</p>
                            <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums" dir="ltr">
                              {handle.value}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(handle.id, handle.value)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-900 transition-colors duration-150 hover:bg-stone-50"
                          >
                            {copiedKey === handle.id ? <Check size={13} strokeWidth={1.75} className="text-emerald-600" /> : <Copy size={13} strokeWidth={1.5} />}
                            {copiedKey === handle.id
                              ? isAr ? 'تم النسخ' : 'Copied'
                              : isAr ? 'نسخ' : 'Copy'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <form onSubmit={submitReceipt} className="space-y-4 rounded-xl border border-stone-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-stone-900 text-xs font-medium tabular-nums text-white">2</span>
                      {isAr ? 'ارفع صورة الإيصال للتأكيد' : 'Upload receipt photo for confirmation'}
                    </p>
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200/80 bg-emerald-50/70 px-2 py-1 text-[11px] font-medium text-emerald-800">
                      <ShieldCheck size={12} strokeWidth={1.5} />
                      {data.autoApproveDeposits
                        ? isAr ? 'تحقق آلي فوري' : 'AI auto-verify'
                        : isAr ? 'مراجعة يدوية' : 'Manual review'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'اسم الدافع (اختياري — مثلاً العريس أو أحمد)' : 'Sender name (optional, e.g. Groom)'}
                    </label>
                    <input
                      type="text"
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      maxLength={64}
                      placeholder={isAr ? 'العريس / اسم المحوّل' : 'e.g. Groom / Sender name'}
                      className="mt-1.5 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-900"
                    />
                  </div>

                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-50/70 p-5 text-center transition-colors duration-150 hover:border-stone-400 hover:bg-stone-50">
                    <ImageUp size={24} strokeWidth={1.5} className="text-stone-600" />
                    <span className="mt-2 text-sm font-medium text-stone-900">
                      {file
                        ? file.name
                        : isAr
                          ? 'اضغط هنا لاختيار صورة الإيصال أو PDF'
                          : 'Choose transfer screenshot or PDF'}
                    </span>
                    <span className="mt-1 text-xs tabular-nums text-stone-500">
                      {isAr ? (
                        <>
                          يقبل صور الموبايل وملفات <bdi dir="ltr">PDF</bdi> حتى <bdi dir="ltr">20MB</bdi>
                        </>
                      ) : (
                        'Supports mobile screenshots and PDF up to 20MB'
                      )}
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => void onPickFile(e)}
                      className="sr-only"
                    />
                  </label>

                  {previewUrl && (
                    <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-50 p-2 text-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={previewUrl} alt="Receipt preview" className="mx-auto max-h-56 rounded-lg object-contain" />
                    </div>
                  )}

                  {submitting && (
                    <BookingProgressPanel step={step} slow={slow} hasReceipt lang={lang} />
                  )}

                  {error && (
                    <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-900">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={!file || submitting}
                    className="primary-button flex min-h-11 w-full items-center justify-center gap-2 bg-[#271d1a] text-sm font-medium text-white disabled:opacity-40"
                  >
                    <Upload size={15} strokeWidth={1.5} />
                    {submitting
                      ? isAr ? 'جاري التحقق من الإيصال…' : 'Verifying receipt…'
                      : isAr ? 'إرسال الإيصال وتأكيد الحجز' : 'Submit receipt & confirm'}
                  </button>
                </form>
              </>
            )}

            {/* Studio Quick Contact */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4 text-xs text-stone-500">
              <a
                href={`/${encodeURIComponent(data.provider.slug)}/`}
                className="inline-flex items-center gap-1.5 font-medium text-stone-700 hover:underline"
              >
                <CreditCard size={13} strokeWidth={1.5} />
                {isAr ? `صفحة ${data.provider.name}` : `Visit ${data.provider.name}`}
              </a>
              {data.provider.whatsappNumber && (
                <a
                  href={`https://wa.me/${data.provider.whatsappNumber.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:underline"
                >
                  <MessageCircle size={13} strokeWidth={1.5} />
                  {isAr ? 'واتساب المتجر' : 'Studio WhatsApp'}
                </a>
              )}
            </div>
          </div>
        </section>

        <div className="text-center text-xs text-stone-500">
          <a href="/wedding" className="inline-flex items-center gap-1.5 font-medium text-stone-700 hover:underline">
            <Heart size={12} strokeWidth={1.5} className="text-[#8b1e2b]" />
            {isAr ? 'بتجهزوا لفرح؟ جربوا منصة زفاف زاهية المجانية' : 'Planning a wedding? Try Zahya Wedding Planner'}
          </a>
        </div>
      </div>
    </main>
  );
}
