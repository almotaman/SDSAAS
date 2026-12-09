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
import type { BookingProgressEvent, BookingProgressStep } from '@/lib/bookingProgress';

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
  receiptOutcome: 'verified' | 'rejected' | 'manual_review' | 'unverified' | 'none';
  receiptAccessToken: string;
  qrPassUrl?: string;
}

interface BookingResponse extends Omit<BookingConfirmation, 'date'> {
  bookingDate: string;
}

class BookingRequestError extends Error {
  constructor(message: string, readonly uncertain: boolean) {
    super(message);
  }
}

async function postWithProgress<T>(
  url: string,
  body: FormData,
  onProgress: (step: BookingProgressStep) => void,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method: 'POST', body });
  } catch {
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }

  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) {
    const result = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new BookingRequestError(result.error ?? 'We could not complete this request.', false);
    return result;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }

  const decoder = new TextDecoder();
  let buffered = '';
  let result: T | undefined;
  let failure: Extract<BookingProgressEvent, { type: 'error' }> | undefined;
  const processLine = (line: string) => {
    if (!line.trim()) return;
    let event: BookingProgressEvent;
    try {
      event = JSON.parse(line) as BookingProgressEvent;
    } catch {
      throw new BookingRequestError(
        'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
        true,
      );
    }
    if (event.type === 'progress') onProgress(event.step);
    else if (event.type === 'result') result = event.data as T;
    else failure = event;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffered += decoder.decode(value, { stream: !done });
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      lines.forEach(processLine);
      if (done) break;
    }
    processLine(buffered);
  } catch (streamError) {
    if (streamError instanceof BookingRequestError) throw streamError;
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }

  if (failure) throw new BookingRequestError(failure.message, failure.uncertain);
  if (result === undefined) {
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }
  return result;
}

function BookingProgressPanel({
  step,
  slow,
  replacement = false,
  hasReceipt = true,
}: {
  step: BookingProgressStep;
  slow: boolean;
  replacement?: boolean;
  hasReceipt?: boolean;
}) {
  const steps: { id: BookingProgressStep; label: string }[] = hasReceipt || replacement
    ? [
        { id: 'uploading', label: 'Uploading receipt...' },
        { id: 'verifying', label: 'Verifying receipt with AI...' },
        { id: 'finalizing', label: replacement ? 'Updating booking...' : 'Finalizing booking...' },
      ]
    : [
        { id: 'uploading', label: 'Submitting booking details...' },
        { id: 'finalizing', label: 'Finalizing booking...' },
      ];
  const activeIndex = steps.findIndex((item) => item.id === step);

  return (
    <div role="status" aria-live="polite" aria-busy="true" className="rounded-2xl border border-[var(--accent)]/30 bg-white p-4 text-left">
      <p className="mb-3 text-sm font-bold text-stone-900">{replacement ? 'Receipt replacement progress' : 'Booking progress'}</p>
      <ol className="space-y-2">
        {steps.map((item, index) => (
          <li key={item.id} aria-current={index === activeIndex ? 'step' : undefined} className={`flex items-center gap-2 text-sm ${index <= activeIndex ? 'font-semibold text-stone-900' : 'text-stone-400'}`}>
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-stone-100 text-xs">
              {index < activeIndex ? <Check size={13} /> : index === activeIndex ? <LoaderCircle size={14} className="animate-spin" /> : index + 1}
            </span>
            {item.label}
          </li>
        ))}
      </ol>
      {slow && <p className="mt-3 text-xs leading-5 text-amber-900">This is taking longer than usual. Please keep this window open; do not submit again while we finish checking.</p>}
    </div>
  );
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
  const [progressStep, setProgressStep] = useState<BookingProgressStep | null>(null);
  const [slowRequest, setSlowRequest] = useState(false);
  const [bookingHasReceipt, setBookingHasReceipt] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const [replacementUncertain, setReplacementUncertain] = useState(false);
  const requestInFlight = useRef(false);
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
    if (requestInFlight.current || submissionUncertain) return;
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

    requestInFlight.current = true;
    setSubmitting(true);
    setBookingHasReceipt(Boolean(receiptFile));
    setProgressStep('uploading');
    setSlowRequest(false);
    const slowTimer = window.setTimeout(() => setSlowRequest(true), 12000);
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

      const result = await postWithProgress<BookingResponse>(
        '/api/bookings/?progress=1',
        requestData,
        setProgressStep,
      );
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
      if (submitError instanceof BookingRequestError && submitError.uncertain) setSubmissionUncertain(true);
      setError(getErrorMessage(submitError));
    } finally {
      window.clearTimeout(slowTimer);
      requestInFlight.current = false;
      setSubmitting(false);
      setProgressStep(null);
      setSlowRequest(false);
    }
  }

  async function replaceReceipt(file: File) {
    if (!confirmation || requestInFlight.current || replacementUncertain) return;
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
    requestInFlight.current = true;
    setReplacingReceipt(true);
    setProgressStep('uploading');
    setSlowRequest(false);
    const slowTimer = window.setTimeout(() => setSlowRequest(true), 12000);
    try {
      const requestData = new FormData();
      requestData.set('receipt', file);
      requestData.set('receiptAccessToken', confirmation.receiptAccessToken);
      const result = await postWithProgress<Partial<BookingResponse>>(
        `/api/bookings/${encodeURIComponent(confirmation.bookingId)}/receipt?progress=1`,
        requestData,
        setProgressStep,
      );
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
      if (uploadError instanceof BookingRequestError && uploadError.uncertain) setReplacementUncertain(true);
      setReplacementError(getErrorMessage(uploadError));
    } finally {
      window.clearTimeout(slowTimer);
      requestInFlight.current = false;
      setReplacingReceipt(false);
      setProgressStep(null);
      setSlowRequest(false);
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
  const isReceiptUnverified = confirmation?.receiptOutcome === 'unverified';
  const isReceiptPending = Boolean(confirmation && !isConfirmed && ['verified', 'manual_review'].includes(confirmation.receiptOutcome));
  const requestBusy = submitting || replacingReceipt;
  const closeIfIdle = () => {
    if (!requestInFlight.current) onClose();
  };

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close booking"
        onClick={closeIfIdle}
        disabled={requestBusy}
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
          <button type="button" onClick={closeIfIdle} disabled={requestBusy} className="icon-button disabled:cursor-not-allowed disabled:opacity-50" aria-label="Close">
            <X size={19} />
          </button>
        </div>

        {confirmation ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            <div className={`grid h-16 w-16 place-items-center rounded-full ${isConfirmed ? 'bg-emerald-100 text-emerald-700' : isReceiptRejected || isReceiptUnverified ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>
              {isConfirmed ? <Check size={27} /> : isReceiptRejected || isReceiptUnverified ? <AlertCircle size={27} /> : <Hourglass size={25} />}
            </div>
            <p className="eyebrow mt-6">{isConfirmed ? 'Booking confirmed' : isReceiptRejected ? 'Receipt not verified' : isReceiptUnverified ? 'Receipt needs a clearer image' : 'Pending owner confirmation'}</p>
            <h3 className="mt-2 font-display text-3xl font-bold">
              {isConfirmed ? 'Booking Confirmed!' : isReceiptRejected ? 'Receipt Not Verified' : isReceiptUnverified ? 'Could Not Verify Receipt' : 'Pending Owner Confirmation'}
            </h3>
            <p className="mt-2 text-sm font-medium text-stone-600">{service.title}</p>
            {replacingReceipt && progressStep && (
              <div className="mt-4 w-full">
                <BookingProgressPanel step={progressStep} slow={slowRequest} replacement />
              </div>
            )}
            {isConfirmed ? (
              <div role="status" className="mt-4 w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left text-sm leading-6 text-emerald-950">
                <p className="font-semibold">Your deposit was verified automatically, and your booking is confirmed.</p>
                {confirmation.qrPassUrl && (
                  <a className="mt-3 inline-flex font-semibold underline underline-offset-4" href={confirmation.qrPassUrl} target="_blank" rel="noreferrer">
                    Open your QR check-in pass
                  </a>
                )}
              </div>
            ) : isReceiptRejected || isReceiptUnverified ? (
              <div role="alert" className={`mt-4 w-full rounded-2xl border-2 p-4 text-left text-sm leading-6 ${isReceiptRejected ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-amber-300 bg-amber-50 text-amber-950'}`}>
                <p className="font-bold">{confirmation.verificationMessage ?? 'This receipt could not be verified.'}</p>
                {confirmation.bookingStatus === 'pending' && (
                  <>
                    <input
                      ref={replacementInput}
                      type="file"
                      accept="image/*,application/pdf"
                      className="sr-only"
                      disabled={replacingReceipt || replacementUncertain}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void replaceReceipt(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={replacingReceipt || replacementUncertain}
                      onClick={() => replacementInput.current?.click()}
                      className={`mt-3 inline-flex min-h-11 items-center justify-center rounded-full px-5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 ${isReceiptRejected ? 'bg-rose-700 hover:bg-rose-800' : 'bg-amber-800 hover:bg-amber-900'}`}
                    >
                      {replacingReceipt ? 'Checking replacement…' : replacementUncertain ? 'Contact studio before retrying' : 'Re-upload Clearer Receipt'}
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
                      disabled={replacingReceipt || replacementUncertain}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void replaceReceipt(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={replacingReceipt || replacementUncertain}
                      onClick={() => replacementInput.current?.click()}
                      className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-amber-800 px-5 font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                    >
                      {replacingReceipt ? 'Checking replacement…' : replacementUncertain ? 'Contact studio before retrying' : 'Upload a Clearer Receipt (Optional)'}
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
            <button type="button" onClick={closeIfIdle} disabled={requestBusy} className="mt-4 text-sm text-stone-500 underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50">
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
              {submitting && progressStep && (
                <div className="mb-3">
                  <BookingProgressPanel step={progressStep} slow={slowRequest} hasReceipt={bookingHasReceipt} />
                </div>
              )}
              {error && <p role="alert" className="mb-3 text-xs text-rose-700">{error}</p>}
              <button
                type="submit"
                disabled={submitting || submissionUncertain || availabilityLoading || Boolean(availabilityError) || !availableSlots.length}
                className="primary-button w-full disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submissionUncertain ? 'Contact studio before retrying' : submitting ? 'Processing booking…' : 'Send booking request'}
              </button>
              <p className="mt-2 text-center text-[10px] text-stone-500">Your appointment or rental request stays pending until the provider confirms it.</p>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
