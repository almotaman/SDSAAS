'use client';

import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  LoaderCircle,
  MapPin,
  MessageCircle,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import BookingProgressPanel from '@/components/BookingProgressPanel';
import type { BookingProgressStep } from '@/lib/bookingProgress';
import {
  postBookingWithProgress,
  validateClientReceiptFile,
  type BookingApiResponse,
} from '@/lib/bookingStreamClient';
import { claimBookingToCustomerAccount } from '@/lib/customerClient';
import { formatCurrency, serviceDepositLines, servicePriceLines } from '@/lib/currencyPricing';
import { optimizeUploadImage } from '@/lib/optimizeUploadImage';
import { buildPaymentShareWhatsappUrl, buildPublicPaymentShareUrl } from '@/lib/paymentShare';
import { parseServiceConfig } from '@/lib/storefrontConfig';
import type { UiLang } from '@/lib/storefrontI18n';
import type { Provider, Service } from '@/types/booking';

interface SlotOption {
  startTime: string;
  endTime: string;
  available?: boolean;
}

export interface WeddingQuickBookResult {
  booking: BookingApiResponse;
  provider: Provider;
  service: Service;
  paymentShareUrl: string;
}

export default function WeddingQuickBookModal({
  provider,
  service,
  workspaceId,
  workspaceSlug,
  workspaceAccessToken,
  defaultClientName,
  preferredCurrency,
  lang = 'ar',
  onClose,
  onBooked,
}: {
  provider: Provider;
  service: Service;
  workspaceId?: string;
  workspaceSlug?: string;
  workspaceAccessToken?: string;
  defaultClientName?: string;
  preferredCurrency?: 'EGP' | 'SDG';
  lang?: UiLang;
  onClose: () => void;
  onBooked: (result: WeddingQuickBookResult) => void;
}) {
  const isAr = lang === 'ar';
  const priceLines = servicePriceLines(provider, service);
  const depositLines = serviceDepositLines(provider, service);
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>(() => {
    if (preferredCurrency && priceLines.some((l) => l.currency === preferredCurrency)) {
      return preferredCurrency;
    }
    return priceLines[0]?.currency ?? 'EGP';
  });

  const activePrice = priceLines.find((l) => l.currency === currency) ?? priceLines[0];
  const activeDeposit = depositLines.find((l) => l.currency === currency) ?? depositLines[0];
  const cfg = parseServiceConfig(service.serviceConfig);

  const [bookingDate, setBookingDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [startTime, setStartTime] = useState('');
  const [locationMode, setLocationMode] = useState<'studio' | 'home'>('studio');
  const [clientName, setClientName] = useState(defaultClientName || '');
  const [clientWhatsapp, setClientWhatsapp] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(true);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<BookingProgressStep>('uploading');
  const [error, setError] = useState('');
  const [doneResult, setDoneResult] = useState<WeddingQuickBookResult | null>(null);
  const [copiedPayLink, setCopiedPayLink] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingSlots(true);
    setStartTime('');
    void fetch(
      `/api/providers/${encodeURIComponent(provider.slug)}/availability?date=${encodeURIComponent(bookingDate)}&serviceId=${encodeURIComponent(service.$id)}`,
      { cache: 'no-store' },
    )
      .then((res) => res.json())
      .then((data: { slots?: SlotOption[] }) => {
        if (!active) return;
        const available = (data.slots ?? []).filter((slot) => slot.available !== false);
        setSlots(available);
        if (available[0]) setStartTime(available[0].startTime);
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [bookingDate, provider.slug, service.$id]);

  async function onPickReceipt(event: ChangeEvent<HTMLInputElement>) {
    setError('');
    const picked = event.target.files?.[0];
    if (!picked) {
      setReceiptFile(null);
      return;
    }
    const validationError = validateClientReceiptFile(picked);
    if (validationError) {
      setError(validationError);
      setReceiptFile(null);
      return;
    }
    const optimized = await optimizeUploadImage(picked, 1600);
    setReceiptFile(optimized);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!startTime) {
      setError(isAr ? 'اختر الوقت المتاح أولاً.' : 'Please select an available time slot.');
      return;
    }
    setError('');
    setSubmitting(true);
    setStep('uploading');

    try {
      const formData = new FormData();
      formData.set('providerId', provider.$id);
      formData.set('serviceId', service.$id);
      formData.set('serviceIds', JSON.stringify([service.$id]));
      formData.set('bookingDate', bookingDate);
      formData.set('startTime', startTime);
      formData.set('clientName', clientName.trim());
      formData.set('clientWhatsapp', clientWhatsapp.trim());
      formData.set('locationMode', locationMode);
      formData.set('currency', currency);
      if (locationMode === 'home') formData.set('clientAddress', clientAddress.trim());
      if (policyAccepted) formData.set('policyAccepted', 'true');
      if (receiptFile) formData.set('receipt', receiptFile);

      const res = await postBookingWithProgress<BookingApiResponse>(
        '/api/bookings?progress=1',
        formData,
        (next) => setStep(next),
      );

      // Attach booking to Wedding Workspace & Optional Customer Account
      if (workspaceSlug && workspaceAccessToken && res.bookingId && res.receiptAccessToken) {
        await fetch(`/api/wedding/workspaces/${encodeURIComponent(workspaceSlug)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-wedding-token': workspaceAccessToken,
          },
          body: JSON.stringify({
            attachBooking: {
              bookingId: res.bookingId,
              receiptAccessToken: res.receiptAccessToken,
            },
          }),
        }).catch(() => {});
      }

      if (res.bookingId && res.receiptAccessToken) {
        void claimBookingToCustomerAccount({
          bookingId: res.bookingId,
          receiptAccessToken: res.receiptAccessToken,
          ...(workspaceId ? { weddingWorkspaceId: workspaceId } : {}),
        });
      }

      const shareUrl =
        res.paymentShareUrl?.startsWith('http')
          ? res.paymentShareUrl
          : res.paymentShareToken
            ? buildPublicPaymentShareUrl(
                res.paymentShareToken,
                typeof window !== 'undefined' ? window.location.origin : 'https://www.zahya.tech',
              )
            : '';

      const bookingResult: WeddingQuickBookResult = {
        booking: res,
        provider,
        service,
        paymentShareUrl: shareUrl,
      };
      setDoneResult(bookingResult);
      onBooked(bookingResult);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر إتمام الحجز. حاول مرة أخرى.'
            : 'Could not complete booking. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function copyGroomLink(url: string) {
    if (!url) return;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedPayLink(true);
      window.setTimeout(() => setCopiedPayLink(false), 1800);
    });
  }

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-[2rem] border border-stone-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-rose-700">
              {provider.name}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-stone-900">
              {service.title}
            </h2>
            {activePrice && (
              <p className="mt-1 text-xs font-bold text-stone-600">
                {isAr ? 'السعر:' : 'Total:'} {formatCurrency(activePrice.amount, activePrice.currency)}
                {activeDeposit && activeDeposit.amount > 0
                  ? ` · ${isAr ? 'العربون:' : 'Deposit:'} ${formatCurrency(activeDeposit.amount, activeDeposit.currency)}`
                  : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-full bg-stone-100 text-stone-700 hover:bg-stone-200"
          >
            <X size={16} />
          </button>
        </div>

        {doneResult ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-center">
              <CheckCircle2 size={34} className="mx-auto text-emerald-600" />
              <h3 className="mt-2 font-display text-2xl font-bold text-emerald-950">
                {doneResult.booking.depositStatus === 'verified'
                  ? isAr ? 'تم تأكيد الحجز بنجاح! 🎉' : 'Booking Confirmed! 🎉'
                  : isAr ? 'تم حجز الموعد مبدئياً ✨' : 'Slot Reserved! ✨'}
              </h3>
              <p className="mt-1 text-xs text-emerald-900">
                {doneResult.booking.verificationMessage ||
                  (isAr
                    ? 'يمكنك دفع العربون الآن أو نسخ رابط الدفع وإرساله للعريس ليدفع ويرفع الإيصال!'
                    : 'Copy the unique Groom Payment Link below so your partner can transfer and upload the receipt.')}
              </p>
            </div>

            {doneResult.paymentShareUrl && doneResult.booking.depositStatus !== 'verified' && (
              <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4 space-y-3">
                <p className="text-sm font-extrabold text-amber-950">
                  💳 {isAr ? 'رابط دفع مباشر للعريس (أو أي شخص يدفع):' : 'Groom / Payer Share Link:'}
                </p>
                <p className="break-all rounded-xl bg-white p-2.5 font-mono text-xs text-stone-800" dir="ltr">
                  {doneResult.paymentShareUrl}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyGroomLink(doneResult.paymentShareUrl)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#271d1a] px-4 py-2 text-xs font-bold text-white"
                  >
                    {copiedPayLink ? <Check size={13} /> : <Copy size={13} />}
                    {copiedPayLink
                      ? isAr ? 'تم النسخ!' : 'Copied!'
                      : isAr ? 'نسخ رابط الدفع للعريس' : 'Copy Groom Pay Link'}
                  </button>
                  <a
                    href={buildPaymentShareWhatsappUrl({
                      shareUrl: doneResult.paymentShareUrl,
                      amountText: activeDeposit
                        ? formatCurrency(activeDeposit.amount, activeDeposit.currency)
                        : '',
                      studioName: provider.name,
                      serviceTitle: service.title,
                      lang,
                    })}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-bold text-white"
                  >
                    <MessageCircle size={13} />
                    {isAr ? 'إرسال للعريس واتساب' : 'Send on WhatsApp'}
                  </a>
                  <a
                    href={doneResult.paymentShareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-bold text-stone-800"
                  >
                    {isAr ? 'فتح الصفحة' : 'Open'} <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            )}

            {doneResult.booking.qrPassUrl && (
              <a
                href={doneResult.booking.qrPassUrl}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-stone-900 py-3 text-xs font-bold text-white"
              >
                {isAr ? 'فتح تذكرة الدخول (QR)' : 'View Entry Pass QR'}
                <ExternalLink size={13} />
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-full border border-stone-200 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
            >
              {isAr ? 'إغلاق والعودة لمنصة الزفاف' : 'Done — Back to Wedding Planner'}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            {priceLines.length > 1 && (
              <div className="grid grid-cols-2 gap-2">
                {priceLines.map((line) => (
                  <button
                    key={line.currency}
                    type="button"
                    onClick={() => setCurrency(line.currency)}
                    className={`rounded-2xl border px-3 py-2 text-xs font-bold ${
                      currency === line.currency
                        ? 'border-stone-900 bg-stone-900 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-700'
                    }`}
                  >
                    {formatCurrency(line.amount, line.currency)}
                  </button>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-stone-700">
                  <Calendar size={12} className="mx-1 inline" />
                  {isAr ? 'تاريخ الموعد' : 'Date'}
                </label>
                <input
                  required
                  type="date"
                  value={bookingDate}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setBookingDate(e.target.value)}
                  className="mt-1 w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700">
                  <Clock size={12} className="mx-1 inline" />
                  {isAr ? 'الساعة المتاحة' : 'Time Slot'}
                </label>
                {loadingSlots ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-stone-500">
                    <LoaderCircle size={13} className="animate-spin" />
                    {isAr ? 'جاري فحص المواعيد...' : 'Checking slots...'}
                  </p>
                ) : slots.length === 0 ? (
                  <p className="mt-2 text-xs font-semibold text-rose-700">
                    {isAr ? 'لا توجد مواعيد متاحة هذا اليوم.' : 'No open slots on this date.'}
                  </p>
                ) : (
                  <select
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="mt-1 w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm"
                  >
                    {slots.map((slot) => (
                      <option key={slot.startTime} value={slot.startTime}>
                        {slot.startTime} – {slot.endTime}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {provider.offersHomeService && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLocationMode('studio')}
                  className={`rounded-2xl border py-2 text-xs font-bold ${
                    locationMode === 'studio' ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-200 bg-stone-50'
                  }`}
                >
                  {isAr ? 'في الاستوديو / القاعة' : 'At Studio'}
                </button>
                <button
                  type="button"
                  onClick={() => setLocationMode('home')}
                  className={`rounded-2xl border py-2 text-xs font-bold ${
                    locationMode === 'home' ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-200 bg-stone-50'
                  }`}
                >
                  <MapPin size={12} className="mx-1 inline" />
                  {isAr ? 'خدمة منزلية / فندق' : 'Home / Hotel'}
                </button>
              </div>
            )}

            {locationMode === 'home' && (
              <input
                required
                type="text"
                value={clientAddress}
                onChange={(e) => setClientAddress(e.target.value)}
                placeholder={isAr ? 'العنوان بالتفصيل (فندق / منزل)' : 'Detailed address / hotel'}
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm"
              />
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder={isAr ? 'اسم العروس / العميل *' : 'Your Name *'}
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm"
              />
              <input
                required
                type="tel"
                value={clientWhatsapp}
                onChange={(e) => setClientWhatsapp(e.target.value)}
                placeholder={isAr ? 'رقم الواتساب *' : 'WhatsApp Number *'}
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm"
              />
            </div>

            {cfg.prepChecklist && (
              <label className="flex items-start gap-2 rounded-2xl bg-stone-50 p-3 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={policyAccepted}
                  onChange={(e) => setPolicyAccepted(e.target.checked)}
                  className="mt-0.5"
                />
                <span>{cfg.prepChecklist}</span>
              </label>
            )}

            {activeDeposit && activeDeposit.amount > 0 && (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-3.5 text-xs">
                <p className="font-bold text-stone-800">
                  <CreditCard size={13} className="mx-1 inline" />
                  {isAr
                    ? 'اختياري الآن: ارفعي الإيصال أو اضغطي "احجز" وانسخي رابط الدفع للعريس!'
                    : 'Optional now: upload receipt OR skip & send Groom Pay Link after reserving!'}
                </p>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 py-1.5 font-bold text-stone-700 ring-1 ring-stone-200">
                  <Upload size={12} />
                  {receiptFile ? receiptFile.name : isAr ? 'اختيار صورة الإيصال (اختياري)' : 'Upload Receipt (Optional)'}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => void onPickReceipt(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            )}

            {submitting && <BookingProgressPanel step={step} slow={false} hasReceipt={Boolean(receiptFile)} lang={lang} />}

            {error && <p className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-900">{error}</p>}

            <button
              type="submit"
              disabled={submitting || !startTime}
              className="primary-button w-full bg-[#271d1a] py-3.5 text-sm font-bold text-white disabled:opacity-40"
            >
              {submitting
                ? isAr ? 'جاري حجز الموعد…' : 'Reserving…'
                : receiptFile
                  ? isAr ? 'تأكيد وإرسال الإيصال' : 'Confirm & Upload Receipt'
                  : isAr ? 'احجز الآن واطلع رابط دفع للعريس ✨' : 'Reserve Slot & Get Groom Pay Link ✨'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
