'use client';

import { AlertCircle, CalendarDays, Check, Clock3, Hourglass, LoaderCircle, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import { categoryLabel } from '@/lib/categories';
import {
  calculateDepositAmount,
  type Provider,
  type Service,
  type TimeSlotOption,
} from '@/types/booking';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import StudioLocationButtons from '@/components/StudioLocationButtons';
import {servicePriceLines,formatCurrency} from '@/lib/currencyPricing';

interface BookingDrawerProps {
  provider: Provider;
  service: Service;
  open: boolean;
  onClose: () => void;
}

interface BookingConfirmation {
  bookingId: string;
  date: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  depositRequired: number;
  locationMode: 'studio' | 'home';
  clientAddress?: string;
  clientName: string;
  depositStatus: 'unpaid' | 'pending_review' | 'verified';
  bookingStatus: 'pending' | 'confirmed';
  verificationMessage?: string;
  receiptOutcome: 'verified' | 'rejected' | 'manual_review' | 'none';
  receiptAccessToken: string;
  qrPassUrl?: string;
}

interface BookingResponse extends Omit<BookingConfirmation, 'date'> {
  bookingDate: string;
}

const MAX_RECEIPT_SIZE = 20 * 1024 * 1024;
const RECEIPT_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'avif',
  'heic',
  'bmp',
  'tif',
  'tiff',
  'pdf',
]);

function getLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat('en').format(value)} SDG`;
}

function formatClockTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export default function BookingDrawer({
  provider,
  service,
  open,
  onClose,
}: BookingDrawerProps) {
  const [date, setDate] = useState(() => getLocalDateString(new Date()));
  const [slots, setSlots] = useState<TimeSlotOption[]>([]);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [locationMode, setLocationMode] = useState<'studio' | 'home'>('studio');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(null);
  const [replacingReceipt, setReplacingReceipt] = useState(false);
  const [replacementError, setReplacementError] = useState('');
  const replacementInput = useRef<HTMLInputElement>(null);

  const depositRequired = Math.min(
    service.fullPrice,
    service.depositAmount > 0
      ? service.depositAmount
      : calculateDepositAmount(service.fullPrice, provider.depositPercent),
  );
  const remainingBalance = Math.max(0, service.fullPrice - depositRequired);
  const availableSlots = slots.filter((slot) => slot.available);
  const priceLines=servicePriceLines(provider,service);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    async function loadBookings() {
      setAvailabilityLoading(true);
      setAvailabilityError('');
      setSelectedTime('');
      setSlots([]);

      try {
        const query = new URLSearchParams({ providerId: provider.$id, date, serviceId: service.$id });
        const response = await fetch(
          `/api/slots?${query}`,
          { cache: 'no-store' },
        );
        const result = (await response.json()) as {
          slots?: TimeSlotOption[];
          error?: string;
        };
        if (!response.ok) throw new Error(result.error ?? 'Could not check availability.');
        if (!cancelled) setSlots(result.slots ?? []);
      } catch (loadError) {
        if (!cancelled) setAvailabilityError(getErrorMessage(loadError));
      } finally {
        if (!cancelled) setAvailabilityLoading(false);
      }
    }

    void loadBookings();
    return () => {
      cancelled = true;
    };
  }, [date, open, provider.$id, service.$id]);

  if (!open) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');

    if (!selectedTime) {
      setError('Choose an available time before continuing.');
      return;
    }

    const formData = new FormData(event.currentTarget);
    const clientName = String(formData.get('clientName') ?? '').trim();
    const clientWhatsapp = String(formData.get('clientWhatsapp') ?? '').trim();
    const clientAddress = String(formData.get('clientAddress') ?? '').trim();
    const notes = String(formData.get('notes') ?? '').trim();
    const receipt = formData.get('receipt');
    const receiptFile = receipt instanceof File && receipt.size > 0 ? receipt : undefined;
    const receiptExtension = receiptFile?.name.split('.').pop()?.toLowerCase();

    if (locationMode === 'home' && !clientAddress) {
      setError('Add the address for your home appointment.');
      return;
    }
    if (
      receiptFile &&
      (!receiptExtension ||
        !RECEIPT_EXTENSIONS.has(receiptExtension) ||
        (receiptFile.type !== 'application/pdf' && !receiptFile.type.startsWith('image/')))
    ) {
      setError('Upload a supported image format or PDF receipt.');
      return;
    }
    if (receiptFile && receiptFile.size > MAX_RECEIPT_SIZE) {
      setError('The receipt must be 20 MB or smaller.');
      return;
    }

    setSubmitting(true);
    try {
      const requestData = new FormData();
      requestData.set('providerId', provider.$id);
      requestData.set('serviceId', service.$id);
      requestData.set('bookingDate', date);
      requestData.set('startTime', selectedTime);
      requestData.set('clientName', clientName);
      requestData.set('clientWhatsapp', clientWhatsapp);
      requestData.set('locationMode', locationMode);
      if (locationMode === 'home') requestData.set('clientAddress', clientAddress);
      if (notes) requestData.set('notes', notes);
      if (receiptFile) requestData.set('receipt', receiptFile);

      const response = await fetch('/api/bookings/', { method: 'POST', body: requestData });
      const result = (await response.json()) as BookingResponse & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not create the booking.');
      setConfirmation({
        bookingId: result.bookingId,
        date: result.bookingDate,
        startTime: result.startTime,
        endTime: result.endTime,
        totalPrice: result.totalPrice,
        depositRequired: result.depositRequired,
        locationMode: result.locationMode,
        clientAddress: locationMode === 'home' ? clientAddress : undefined,
        clientName,
        depositStatus: result.depositStatus,
        bookingStatus: result.bookingStatus,
        verificationMessage: result.verificationMessage,
        receiptOutcome: result.receiptOutcome,
        receiptAccessToken: result.receiptAccessToken,
        qrPassUrl: result.qrPassUrl,
      });
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  async function replaceReceipt(file: File) {
    if (!confirmation) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!extension || !RECEIPT_EXTENSIONS.has(extension) ||
      (file.type !== 'application/pdf' && !file.type.startsWith('image/'))) {
      setReplacementError('Upload a supported image or PDF receipt.');
      return;
    }
    if (file.size > MAX_RECEIPT_SIZE) {
      setReplacementError('The receipt must be 20 MB or smaller.');
      return;
    }

    setReplacementError('');
    setReplacingReceipt(true);
    try {
      const requestData = new FormData();
      requestData.set('receipt', file);
      requestData.set('receiptAccessToken', confirmation.receiptAccessToken);
      const response = await fetch(`/api/bookings/${encodeURIComponent(confirmation.bookingId)}/receipt`, {
        method: 'POST',
        body: requestData,
      });
      const result = await response.json() as Partial<BookingResponse> & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not verify the replacement receipt.');
      setConfirmation((current) => current ? {
        ...current,
        bookingStatus: result.bookingStatus ?? current.bookingStatus,
        depositStatus: result.depositStatus ?? current.depositStatus,
        receiptOutcome: result.receiptOutcome ?? current.receiptOutcome,
        receiptAccessToken: result.receiptAccessToken ?? current.receiptAccessToken,
        verificationMessage: result.verificationMessage ?? current.verificationMessage,
        qrPassUrl: result.qrPassUrl ?? current.qrPassUrl,
      } : current);
    } catch (uploadError) {
      setReplacementError(getErrorMessage(uploadError));
    } finally {
      setReplacingReceipt(false);
      if (replacementInput.current) replacementInput.current.value = '';
    }
  }

  const whatsappUrl = confirmation
    ? bookingWhatsAppUrl(
        provider.whatsappNumber,
        buildBookingWhatsAppMessage({
          clientName: confirmation.clientName,
          bookingDate: confirmation.date,
          startTime: confirmation.startTime,
          endTime: confirmation.endTime,
          totalPrice: confirmation.totalPrice,
          depositRequired: confirmation.depositRequired,
          bookingStatus: confirmation.bookingStatus,
          depositStatus: confirmation.depositStatus,
          locationMode: confirmation.locationMode,
          clientAddress: confirmation.clientAddress,
        }, service.title, provider, 'clientToProvider'),
      )
    : '';
  const isConfirmed = confirmation?.bookingStatus === 'confirmed' && confirmation.depositStatus === 'verified';
  const isReceiptRejected = confirmation?.receiptOutcome === 'rejected';
  const isReceiptPending = Boolean(confirmation && !isConfirmed && confirmation.receiptOutcome !== 'none');

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close booking"
        onClick={onClose}
        className="absolute inset-0 bg-ink/50 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-title"
        className="absolute bottom-0 right-0 flex h-[96dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-paper shadow-2xl sm:top-0 sm:h-full sm:max-w-xl sm:rounded-none"
        style={{ '--accent': provider.accentColor } as React.CSSProperties}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4 sm:px-7">
          <div>
            <p className="eyebrow">{provider.name}</p>
            <h2 id="booking-title" className="font-display text-2xl">
              {confirmation ? (isConfirmed ? 'Booking Confirmed!' : 'Request received') : 'Book an appointment or rental slot'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="icon-button" aria-label="Close">
            <X size={19} />
          </button>
        </div>

        {confirmation ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            <div className={`grid h-16 w-16 place-items-center rounded-full ${isConfirmed ? 'bg-emerald-100 text-emerald-700' : isReceiptRejected ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>
              {isConfirmed ? <Check size={27} /> : isReceiptRejected ? <AlertCircle size={27} /> : <Hourglass size={25} />}
            </div>
            <p className="eyebrow mt-6">{isConfirmed ? 'Booking confirmed' : isReceiptRejected ? 'Receipt not verified' : 'Pending owner confirmation'}</p>
            <h3 className="mt-2 font-display text-3xl font-bold">
              {isConfirmed ? 'Booking Confirmed!' : isReceiptRejected ? 'Receipt Not Verified' : 'Pending Owner Confirmation'}
            </h3>
            <p className="mt-2 text-sm font-medium text-stone-600">{service.title}</p>
            {isConfirmed ? (
              <div role="status" className="mt-4 w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left text-sm leading-6 text-emerald-950">
                <p className="font-semibold">Your deposit was verified automatically, and your booking is confirmed.</p>
                {confirmation.qrPassUrl && (
                  <a className="mt-3 inline-flex font-semibold underline underline-offset-4" href={confirmation.qrPassUrl} target="_blank" rel="noreferrer">
                    Open your QR check-in pass
                  </a>
                )}
              </div>
            ) : isReceiptRejected ? (
              <div role="alert" className="mt-4 w-full rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 text-left text-sm leading-6 text-rose-950">
                <p className="font-bold">{confirmation.verificationMessage ?? 'This receipt could not be verified.'}</p>
                {confirmation.bookingStatus === 'pending' && (
                  <>
                    <input
                      ref={replacementInput}
                      type="file"
                      accept="image/*,application/pdf"
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void replaceReceipt(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={replacingReceipt}
                      onClick={() => replacementInput.current?.click()}
                      className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-rose-700 px-5 font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                    >
                      {replacingReceipt ? 'Checking replacement…' : 'Re-upload Clearer Receipt'}
                    </button>
                    {replacementError && <p role="alert" className="mt-2 text-sm font-medium">{replacementError}</p>}
                  </>
                )}
              </div>
            ) : isReceiptPending ? (
              <div role="status" className="mt-4 w-full rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-left text-sm leading-6 text-amber-950">
                <p className="font-semibold">
                  {confirmation.verificationMessage ?? "We received your transfer notification. Because it doesn't include a full transaction ID or timestamp, the studio owner will confirm the transfer arrived and send your confirmation shortly."}
                </p>
                {confirmation.bookingStatus === 'pending' && (
                  <>
                    <input
                      ref={replacementInput}
                      type="file"
                      accept="image/*,application/pdf"
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void replaceReceipt(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={replacingReceipt}
                      onClick={() => replacementInput.current?.click()}
                      className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-amber-800 px-5 font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                    >
                      {replacingReceipt ? 'Checking replacement…' : 'Upload a Clearer Receipt (Optional)'}
                    </button>
                    {replacementError && <p role="alert" className="mt-2 text-sm font-medium">{replacementError}</p>}
                  </>
                )}
              </div>
            ) : (
              <p className="mt-3 max-w-md text-sm leading-6 text-stone-600">
                {confirmation.verificationMessage ?? 'Your booking request has been sent to the studio for confirmation.'}
              </p>
            )}
            <div className="my-7 w-full rounded-2xl bg-white p-5 text-left text-sm">
              <p className="flex justify-between gap-4"><span className="text-stone-500">Date</span><span>{confirmation.date}</span></p>
              <p className="mt-3 flex justify-between gap-4"><span className="text-stone-500">Time</span><span>{confirmation.startTime}–{confirmation.endTime}</span></p>
              <p className="mt-3 flex justify-between gap-4"><span className="text-stone-500">Location</span><span>{confirmation.locationMode === 'home' ? 'Home service' : 'Studio'}</span></p>
              <p className="mt-3 flex justify-between gap-4"><span className="text-stone-500">Total</span><span>{formatPrice(confirmation.totalPrice)}</span></p>
              <p className="mt-2 flex justify-between gap-4"><span className="text-stone-500">Deposit</span><span>{formatPrice(confirmation.depositRequired)}</span></p>
              <p className="mt-2 flex justify-between gap-4 font-semibold"><span>Remaining balance</span><span>{formatPrice(Math.max(0, confirmation.totalPrice - confirmation.depositRequired))}</span></p>
            </div>
            {confirmation.locationMode === 'studio' && (
              <StudioLocationButtons
                className="mb-5 justify-center"
                location={{
                  name: provider.name,
                  address: provider.studioAddress,
                  mapsUrl: provider.studioMapsUrl,
                  lat: provider.studioLat,
                  lng: provider.studioLng,
                }}
              />
            )}
            <a
              className="primary-button w-full"
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
            >
              Message {provider.name} on WhatsApp
            </a>
            <button type="button" onClick={onClose} className="mt-4 text-sm text-stone-500 underline underline-offset-4">
              Continue browsing
            </button>
          </div>
        ) : (
          <form id="booking-form" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-7">
              <section className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="field-label flex items-center gap-2"><CalendarDays size={14} /> Select Date & Time Slot</p>
                <label htmlFor="booking-date" className="sr-only">Appointment or pickup date</label>
                <input
                  id="booking-date"
                  name="bookingDate"
                  type="date"
                  min={getLocalDateString(new Date())}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  required
                  className="field-input"
                />

                <fieldset className="mt-4">
                  <legend className="field-label flex items-center gap-2">
                    <Clock3 size={14} /> Available appointment / pickup slots
                  </legend>
                  {availabilityLoading ? (
                    <p className="flex items-center gap-2 py-3 text-sm text-stone-500"><LoaderCircle className="animate-spin" size={16} /> Checking availability…</p>
                  ) : availabilityError ? (
                    <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{availabilityError}</p>
                  ) : slots.length === 0 ? (
                    <p className="rounded-xl bg-stone-100 p-3 text-sm leading-6 text-stone-600">
                      No available slots for this date. Please choose another day or contact the provider.
                    </p>
                  ) : (
                    <>
                      {availableSlots.length === 0 && (
                        <p className="mb-3 rounded-xl bg-stone-100 p-3 text-sm leading-6 text-stone-600">
                          This date is full. Please choose another day or contact the provider.
                        </p>
                      )}
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {slots.map((slot) => (
                          <button
                            key={slot.startTime}
                            type="button"
                            disabled={!slot.available}
                            aria-pressed={selectedTime === slot.startTime}
                            onClick={() => setSelectedTime(slot.startTime)}
                            className={`rounded-xl border px-2 py-3 text-xs transition disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-400 disabled:line-through ${
                              selectedTime === slot.startTime
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                : 'border-stone-200 bg-white hover:border-stone-400'
                            }`}
                          >
                            {slot.startTime}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[10px] text-stone-500">
                        {provider.is24Hours
                          ? 'Open 24/7 on your selected days.'
                          : `Open ${formatClockTime(provider.openTime ?? WORKING_HOURS.startTime)} to ${formatClockTime(provider.closeTime ?? WORKING_HOURS.endTime)} on selected days.`}
                      </p>
                    </>
                  )}
                </fieldset>
              </section>

              <div className="rounded-2xl bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-display text-xl">{service.title}</p>
                    <p className="mt-1 text-xs capitalize text-stone-500">
                      {categoryLabel(service.category)} · {service.durationMinutes} min slot
                      {service.bufferMinutes > 0 ? ` · ${service.bufferMinutes} min prep time` : ''}
                    </p>
                  </div>
                  <p className="shrink-0 text-right text-sm font-semibold">{priceLines.map(x=>formatCurrency(x.amount,x.currency)).join(' / ')}</p>
                </div>
                <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-xs">
                  <p className="flex justify-between gap-2"><span className="text-stone-500">Service / rental total</span><span className="text-right">{priceLines.map(x=>formatCurrency(x.amount,x.currency)).join(' / ')}</span></p>
                  <p className="flex justify-between gap-2"><span className="text-stone-500">Deposit to hold slot</span><span className="text-right">{priceLines.map(x=>formatCurrency(Math.round(x.amount*provider.depositPercent)/100,x.currency)).join(' / ')}</span></p>
                  <p className="flex justify-between gap-2 font-semibold"><span>Remaining balance</span><span className="text-right">{priceLines.map(x=>formatCurrency(x.amount-Math.round(x.amount*provider.depositPercent)/100,x.currency)).join(' / ')}</span></p>
                </div>
                {(provider.instapayHandle || provider.vodafoneCashNumber || provider.bankakAccount) && (
                  <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                    <p className="font-semibold">Deposit payment details</p>
                    {provider.instapayHandle && <p className="mt-1">InstaPay: {provider.instapayHandle}</p>}
                    {provider.vodafoneCashNumber && <p className="mt-1">Vodafone Cash: {provider.vodafoneCashNumber}</p>}
                    {provider.bankakAccount && <p className="mt-1">Bankak: {provider.bankakAccount}</p>}
                    <p className="mt-2 text-[10px] leading-4">Send the deposit and upload the receipt to request confirmation of your slot.</p>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="booking-client-name" className="field-label">Full name</label>
                  <input id="booking-client-name" name="clientName" required autoComplete="name" className="field-input" placeholder="Your name" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="booking-client-whatsapp" className="field-label">WhatsApp number</label>
                  <input id="booking-client-whatsapp" name="clientWhatsapp" type="tel" required autoComplete="tel" className="field-input" placeholder="+249…" />
                </div>
              </div>

              <fieldset>
                <legend className="field-label">Appointment or rental location</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={locationMode === 'studio'} onClick={() => setLocationMode('studio')} className={`rounded-xl border px-3 py-3 text-sm ${locationMode === 'studio' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-stone-200 bg-white'}`}>
                    Studio
                  </button>
                  {provider.offersHomeService && (
                    <button type="button" aria-pressed={locationMode === 'home'} onClick={() => setLocationMode('home')} className={`rounded-xl border px-3 py-3 text-sm ${locationMode === 'home' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-stone-200 bg-white'}`}>
                      Home service
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs leading-5 text-stone-500">
                  {locationMode === 'studio' ? provider.studioAddress : 'The provider will travel to your address.'}
                </p>
                {locationMode === 'studio' && (
                  <StudioLocationButtons
                    className="mt-3"
                    location={{
                      name: provider.name,
                      address: provider.studioAddress,
                      mapsUrl: provider.studioMapsUrl,
                      lat: provider.studioLat,
                      lng: provider.studioLng,
                    }}
                  />
                )}
                {locationMode === 'home' && (
                  <div className="mt-3">
                    <label htmlFor="booking-address" className="field-label">Home address</label>
                    <textarea id="booking-address" name="clientAddress" required rows={2} className="field-input" placeholder="Street, area, and any directions" />
                  </div>
                )}
              </fieldset>

              <div>
                <label htmlFor="booking-receipt" className="field-label flex items-center gap-2"><Upload size={14} /> Deposit receipt (optional)</label>
                <input id="booking-receipt" name="receipt" type="file" accept="image/*,application/pdf" className="field-input file:mr-3 file:rounded-full file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs" />
                <p className="mt-1.5 text-[10px] text-stone-500">Common image formats or PDF, up to 20 MB.</p>
              </div>

              <div>
                <label htmlFor="booking-notes" className="field-label">Notes (optional)</label>
                <textarea id="booking-notes" name="notes" rows={2} className="field-input" placeholder="Anything you would like the provider to know?" />
              </div>
            </div>

            <div className="border-t border-stone-200 bg-paper px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-7">
              {error && <p role="alert" className="mb-3 text-xs text-rose-700">{error}</p>}
              <button
                type="submit"
                disabled={submitting || availabilityLoading || Boolean(availabilityError) || !availableSlots.length}
                className="primary-button w-full disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Sending booking request…' : 'Send booking request'}
              </button>
              <p className="mt-2 text-center text-[10px] text-stone-500">Your appointment or rental request stays pending until the provider confirms it.</p>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
