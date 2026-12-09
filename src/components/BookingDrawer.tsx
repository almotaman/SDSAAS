'use client';

import {
  AlertCircle,
  CalendarDays,
  Check,
  Clock3,
  Hourglass,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import BookingProgressPanel from '@/components/BookingProgressPanel';
import StudioLocationButtons from '@/components/StudioLocationButtons';
import type { BookingProgressStep } from '@/lib/bookingProgress';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import {
  BookingRequestError,
  getLocalDateString,
  postBookingWithProgress,
  validateClientReceiptFile,
  type BookingApiResponse,
} from '@/lib/bookingStreamClient';
import { categoryLabel } from '@/lib/categories';
import { formatCurrency, servicePriceLines } from '@/lib/currencyPricing';
import {
  computeMultiServiceQuote,
  formatDurationLabel,
  resolveAvailableCurrencyLines,
  type PublicSpecialist,
} from '@/lib/multiServiceBooking';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import type { Provider, Service, TimeSlotOption } from '@/types/booking';

interface BookingDrawerProps {
  provider: Provider;
  service?: Service;
  services?: Service[];
  specialists?: PublicSpecialist[];
  open: boolean;
  onClose: () => void;
  onRemoveService?: (serviceId: string) => void;
}

interface BookingConfirmation extends Omit<BookingApiResponse, 'bookingDate'> {
  date: string;
  clientAddress?: string;
  clientName: string;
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
  services,
  specialists = [],
  open,
  onClose,
  onRemoveService,
}: BookingDrawerProps) {
  const initialServices = useMemo(
    () => (services && services.length > 0 ? services : service ? [service] : []),
    [services, service],
  );
  const [selectedServices, setSelectedServices] = useState<Service[]>(initialServices);
  useEffect(() => {
    setSelectedServices(initialServices);
  }, [initialServices]);

  const [date, setDate] = useState(() => getLocalDateString(new Date()));
  const [slots, setSlots] = useState<TimeSlotOption[]>([]);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [specialistId, setSpecialistId] = useState('any');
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

  const currencyLines = useMemo(
    () => resolveAvailableCurrencyLines(provider, selectedServices),
    [provider, selectedServices],
  );
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>(() => currencyLines[0]?.currency ?? 'SDG');
  useEffect(() => {
    if (currencyLines.length > 0 && !currencyLines.some((line) => line.currency === currency)) {
      setCurrency(currencyLines[0].currency);
    }
  }, [currencyLines, currency]);

  const quote = useMemo(() => {
    if (selectedServices.length === 0) return null;
    const preferred = currencyLines.some((line) => line.currency === currency) ? currency : undefined;
    try {
      return computeMultiServiceQuote(provider, selectedServices, preferred);
    } catch {
      return computeMultiServiceQuote(provider, selectedServices);
    }
  }, [provider, selectedServices, currencyLines, currency]);

  const serviceIdsKey = selectedServices.map((item) => item.$id).join(',');
  const availableSlots = slots.filter((slot) => slot.available);

  useEffect(() => {
    if (!open || !serviceIdsKey) return;

    let cancelled = false;
    async function loadSlots() {
      setAvailabilityLoading(true);
      setAvailabilityError('');
      setSelectedTime('');
      setSlots([]);

      try {
        const query = new URLSearchParams({
          providerId: provider.$id,
          date,
          serviceIds: serviceIdsKey,
        });
        const response = await fetch(`/api/slots?${query.toString()}`, { cache: 'no-store' });
        const result = (await response.json()) as { slots?: TimeSlotOption[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Could not check availability.');
        if (!cancelled) setSlots(result.slots ?? []);
      } catch (loadError) {
        if (!cancelled) setAvailabilityError(getErrorMessage(loadError));
      } finally {
        if (!cancelled) setAvailabilityLoading(false);
      }
    }

    void loadSlots();
    return () => {
      cancelled = true;
    };
  }, [date, open, provider.$id, serviceIdsKey]);

  if (!open || selectedServices.length === 0 || !quote) return null;

  const activeCurrency = quote.currency ?? 'SDG';

  function handleRemove(id: string) {
    if (selectedServices.length <= 1) return;
    setSelectedServices((current) => current.filter((item) => item.$id !== id));
    onRemoveService?.(id);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInFlight.current || submissionUncertain || !quote) return;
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

    if (locationMode === 'home' && !clientAddress) {
      setError('Add the address for your home appointment.');
      return;
    }
    const fileError = validateClientReceiptFile(receiptFile);
    if (fileError) {
      setError(fileError);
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
      requestData.set('serviceId', quote.primaryServiceId);
      requestData.set('serviceIds', JSON.stringify(quote.serviceIds));
      requestData.set('bookingDate', date);
      requestData.set('startTime', selectedTime);
      requestData.set('clientName', clientName);
      requestData.set('clientWhatsapp', clientWhatsapp);
      requestData.set('locationMode', locationMode);
      if (specialistId !== 'any') requestData.set('specialistId', specialistId);
      if (quote.currency) requestData.set('currency', quote.currency);
      if (locationMode === 'home') requestData.set('clientAddress', clientAddress);
      if (notes) requestData.set('notes', notes);
      if (receiptFile) requestData.set('receipt', receiptFile);

      const result = await postBookingWithProgress<BookingApiResponse>(
        '/api/bookings/?progress=1',
        requestData,
        setProgressStep,
      );
      setConfirmation({
        ...result,
        date: result.bookingDate,
        clientAddress: locationMode === 'home' ? clientAddress : undefined,
        clientName,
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
    const fileError = validateClientReceiptFile(file);
    if (fileError) {
      setReplacementError(fileError);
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
      const result = await postBookingWithProgress<Partial<BookingApiResponse>>(
        `/api/bookings/${encodeURIComponent(confirmation.bookingId)}/receipt?progress=1`,
        requestData,
        setProgressStep,
      );
      setConfirmation((current) =>
        current
          ? {
              ...current,
              bookingStatus: result.bookingStatus ?? current.bookingStatus,
              depositStatus: result.depositStatus ?? current.depositStatus,
              receiptOutcome: result.receiptOutcome ?? current.receiptOutcome,
              receiptAccessToken: result.receiptAccessToken ?? current.receiptAccessToken,
              verificationMessage: result.verificationMessage ?? current.verificationMessage,
              qrPassUrl: result.qrPassUrl ?? current.qrPassUrl,
              qrDataUrl: result.qrDataUrl ?? current.qrDataUrl,
            }
          : current,
      );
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

  const confirmedSummaryTitle = confirmation?.serviceTitles?.join(' + ') || quote.titlesSummary;
  const whatsappUrl = confirmation
    ? bookingWhatsAppUrl(
        provider.whatsappNumber,
        buildBookingWhatsAppMessage(
          {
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
          },
          confirmedSummaryTitle,
          provider,
          'clientToProvider',
        ),
      )
    : '';
  const isConfirmed = confirmation?.bookingStatus === 'confirmed' && confirmation.depositStatus === 'verified';
  const isReceiptRejected = confirmation?.receiptOutcome === 'rejected';
  const isReceiptUnverified = confirmation?.receiptOutcome === 'unverified';
  const isReceiptPending = Boolean(
    confirmation && !isConfirmed && ['verified', 'manual_review'].includes(confirmation.receiptOutcome),
  );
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
              {confirmation
                ? isConfirmed
                  ? 'Booking Confirmed!'
                  : 'Request received'
                : selectedServices.length > 1
                  ? `Book ${selectedServices.length} services`
                  : 'Book an appointment or rental slot'}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeIfIdle}
            disabled={requestBusy}
            className="icon-button disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </div>

        {confirmation ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            <div
              className={`grid h-16 w-16 place-items-center rounded-full ${
                isConfirmed
                  ? 'bg-emerald-100 text-emerald-700'
                  : isReceiptRejected || isReceiptUnverified
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-amber-100 text-amber-800'
              }`}
            >
              {isConfirmed ? (
                <Check size={27} />
              ) : isReceiptRejected || isReceiptUnverified ? (
                <AlertCircle size={27} />
              ) : (
                <Hourglass size={25} />
              )}
            </div>
            <p className="eyebrow mt-6">
              {isConfirmed
                ? 'Booking confirmed'
                : isReceiptRejected
                  ? 'Receipt not verified'
                  : isReceiptUnverified
                    ? 'Receipt needs a clearer image'
                    : 'Pending owner confirmation'}
            </p>
            <h3 className="mt-2 font-display text-3xl font-bold">
              {isConfirmed
                ? 'Booking Confirmed!'
                : isReceiptRejected
                  ? 'Receipt Not Verified'
                  : isReceiptUnverified
                    ? 'Could Not Verify Receipt'
                    : 'Pending Owner Confirmation'}
            </h3>
            <p className="mt-2 text-sm font-medium text-stone-600">{confirmedSummaryTitle}</p>
            {replacingReceipt && progressStep && (
              <div className="mt-4 w-full">
                <BookingProgressPanel step={progressStep} slow={slowRequest} replacement />
              </div>
            )}
            {isConfirmed ? (
              <div role="status" className="mt-4 w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left text-sm leading-6 text-emerald-950">
                <p className="font-semibold">
                  {confirmation.verificationMessage ?? 'Your booking is confirmed.'}
                </p>
                {confirmation.qrDataUrl && (
                  <div className="mt-3 rounded-xl bg-white p-3 text-center">
                    <img
                      src={confirmation.qrDataUrl}
                      alt="Single-use QR check-in pass"
                      width={180}
                      height={180}
                      className="mx-auto"
                    />
                  </div>
                )}
                {confirmation.qrPassUrl && (
                  <a
                    className="mt-3 inline-flex font-semibold underline underline-offset-4"
                    href={confirmation.qrPassUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open your QR check-in pass
                  </a>
                )}
              </div>
            ) : isReceiptRejected || isReceiptUnverified ? (
              <div
                role="alert"
                className={`mt-4 w-full rounded-2xl border-2 p-4 text-left text-sm leading-6 ${
                  isReceiptRejected ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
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
                      className={`mt-3 inline-flex min-h-11 items-center justify-center rounded-full px-5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 ${
                        isReceiptRejected ? 'bg-rose-700 hover:bg-rose-800' : 'bg-amber-800 hover:bg-amber-900'
                      }`}
                    >
                      {replacingReceipt
                        ? 'Checking replacement…'
                        : replacementUncertain
                          ? 'Contact studio before retrying'
                          : 'Re-upload Clearer Receipt'}
                    </button>
                    {replacementError && <p role="alert" className="mt-2 text-sm font-medium">{replacementError}</p>}
                  </>
                )}
              </div>
            ) : isReceiptPending ? (
              <div role="status" className="mt-4 w-full rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-left text-sm leading-6 text-amber-950">
                <p className="font-semibold">
                  {confirmation.verificationMessage ?? 'Your receipt is queued for studio review.'}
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
                      {replacingReceipt
                        ? 'Checking replacement…'
                        : replacementUncertain
                          ? 'Contact studio before retrying'
                          : 'Upload a Clearer Receipt (Optional)'}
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
              <p className="flex justify-between gap-4">
                <span className="text-stone-500">Date</span>
                <span>{confirmation.date}</span>
              </p>
              <p className="mt-3 flex justify-between gap-4">
                <span className="text-stone-500">Time</span>
                <span>{confirmation.startTime}–{confirmation.endTime}</span>
              </p>
              {confirmation.specialistName && (
                <p className="mt-3 flex justify-between gap-4">
                  <span className="text-stone-500">Specialist</span>
                  <span>{confirmation.specialistName}</span>
                </p>
              )}
              <p className="mt-3 flex justify-between gap-4">
                <span className="text-stone-500">Location</span>
                <span>{confirmation.locationMode === 'home' ? 'Home service' : 'Studio'}</span>
              </p>
              <p className="mt-3 flex justify-between gap-4">
                <span className="text-stone-500">Total</span>
                <span>{formatCurrency(confirmation.totalPrice, confirmation.currency || activeCurrency)}</span>
              </p>
              <p className="mt-2 flex justify-between gap-4">
                <span className="text-stone-500">Deposit</span>
                <span>{formatCurrency(confirmation.depositRequired, confirmation.currency || activeCurrency)}</span>
              </p>
              <p className="mt-2 flex justify-between gap-4 font-semibold">
                <span>Remaining balance</span>
                <span>
                  {formatCurrency(
                    Math.max(0, confirmation.totalPrice - confirmation.depositRequired),
                    confirmation.currency || activeCurrency,
                  )}
                </span>
              </p>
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
            <a className="primary-button w-full" href={whatsappUrl} target="_blank" rel="noreferrer">
              Message {provider.name} on WhatsApp
            </a>
            <button
              type="button"
              onClick={closeIfIdle}
              disabled={requestBusy}
              className="mt-4 text-sm text-stone-500 underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Continue browsing
            </button>
          </div>
        ) : (
          <form id="booking-form" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-7">
              {/* Selected Services Summary & Remove */}
              <div className="rounded-2xl bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-display text-xl">
                      {selectedServices.length === 1
                        ? selectedServices[0].title
                        : `${selectedServices.length} Services Selected`}
                    </p>
                    <p className="mt-1 text-xs capitalize text-stone-500">
                      {selectedServices.length === 1 ? `${categoryLabel(selectedServices[0].category)} · ` : ''}
                      {formatDurationLabel(quote.totalDurationMinutes)} total duration
                      {quote.combinedBufferMinutes > 0 ? ` · ${quote.combinedBufferMinutes}m prep` : ''}
                    </p>
                  </div>
                  <p className="shrink-0 text-right text-sm font-semibold">
                    {formatCurrency(quote.totalPrice, activeCurrency)}
                  </p>
                </div>

                {selectedServices.length > 1 && (
                  <ul className="mt-3 divide-y divide-stone-100 border-t border-stone-100 pt-2">
                    {selectedServices.map((entry) => {
                      const line = servicePriceLines(provider, entry).find((item) => item.currency === activeCurrency)
                        ?? servicePriceLines(provider, entry)[0];
                      return (
                        <li key={entry.$id} className="flex items-center justify-between gap-2 py-2 text-xs">
                          <span className="truncate font-medium text-stone-800">
                            {entry.title} ({formatDurationLabel(entry.durationMinutes)})
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="text-stone-600">{line ? formatCurrency(line.amount, line.currency) : ''}</span>
                            <button
                              type="button"
                              onClick={() => handleRemove(entry.$id)}
                              aria-label={`Remove ${entry.title}`}
                              className="rounded-full p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 size={13} />
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {currencyLines.length > 1 && (
                  <div className="mt-3 flex items-center gap-2 border-t border-stone-100 pt-3">
                    <span className="text-xs font-semibold text-stone-600">Currency:</span>
                    {currencyLines.map((line) => (
                      <button
                        key={line.currency}
                        type="button"
                        aria-pressed={activeCurrency === line.currency}
                        onClick={() => setCurrency(line.currency)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          activeCurrency === line.currency
                            ? 'bg-[#271d1a] text-white'
                            : 'border border-stone-200 bg-stone-50 text-stone-700'
                        }`}
                      >
                        {line.currency}
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-xs">
                  <p className="flex justify-between gap-2">
                    <span className="text-stone-500">Service / rental total</span>
                    <span className="text-right font-medium">{formatCurrency(quote.totalPrice, activeCurrency)}</span>
                  </p>
                  <p className="flex justify-between gap-2">
                    <span className="text-stone-500">Deposit to hold slot</span>
                    <span className="text-right font-semibold">{formatCurrency(quote.depositRequired, activeCurrency)}</span>
                  </p>
                  <p className="flex justify-between gap-2 font-semibold">
                    <span>Remaining balance</span>
                    <span className="text-right">{formatCurrency(quote.balanceDue, activeCurrency)}</span>
                  </p>
                </div>

                {quote.depositRequired > 0 && (provider.instapayHandle || provider.vodafoneCashNumber || provider.bankakAccount) && (
                  <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                    <p className="font-semibold">Deposit payment details</p>
                    {provider.instapayHandle && <p className="mt-1">InstaPay: {provider.instapayHandle}</p>}
                    {provider.vodafoneCashNumber && <p className="mt-1">Vodafone Cash: {provider.vodafoneCashNumber}</p>}
                    {provider.bankakAccount && <p className="mt-1">Bankak: {provider.bankakAccount}</p>}
                    <p className="mt-2 text-[10px] leading-4">Send the deposit and upload the receipt to request confirmation of your slot.</p>
                  </div>
                )}
              </div>

              {specialists.length > 0 && (
                <section className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="field-label flex items-center gap-2"><UserCheck size={14} /> Preferred specialist</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-pressed={specialistId === 'any'}
                      onClick={() => setSpecialistId('any')}
                      className={`rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                        specialistId === 'any'
                          ? 'bg-[var(--accent)] text-white'
                          : 'border border-stone-200 bg-stone-50 text-stone-700'
                      }`}
                    >
                      Any available
                    </button>
                    {specialists.map((member) => (
                      <button
                        key={member.$id}
                        type="button"
                        aria-pressed={specialistId === member.$id}
                        onClick={() => setSpecialistId(member.$id)}
                        className={`rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                          specialistId === member.$id
                            ? 'bg-[var(--accent)] text-white'
                            : 'border border-stone-200 bg-stone-50 text-stone-700'
                        }`}
                      >
                        {member.name}
                      </button>
                    ))}
                  </div>
                </section>
              )}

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
                    <Clock3 size={14} /> Available slots ({formatDurationLabel(quote.totalDurationMinutes)})
                  </legend>
                  {availabilityLoading ? (
                    <p className="py-3 text-sm text-stone-500">Checking availability…</p>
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
                          No continuous {formatDurationLabel(quote.totalDurationMinutes)} slots are free on this date. Please choose another day.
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
                  <button
                    type="button"
                    aria-pressed={locationMode === 'studio'}
                    onClick={() => setLocationMode('studio')}
                    className={`rounded-xl border px-3 py-3 text-sm ${
                      locationMode === 'studio' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-stone-200 bg-white'
                    }`}
                  >
                    Studio
                  </button>
                  {provider.offersHomeService && (
                    <button
                      type="button"
                      aria-pressed={locationMode === 'home'}
                      onClick={() => setLocationMode('home')}
                      className={`rounded-xl border px-3 py-3 text-sm ${
                        locationMode === 'home' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-stone-200 bg-white'
                      }`}
                    >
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

              {quote.depositRequired > 0 && (
                <div>
                  <label htmlFor="booking-receipt" className="field-label flex items-center gap-2"><Upload size={14} /> Deposit receipt (optional)</label>
                  <input id="booking-receipt" name="receipt" type="file" accept="image/*,application/pdf" className="field-input file:mr-3 file:rounded-full file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs" />
                  <p className="mt-1.5 text-[10px] text-stone-500">Common image formats or PDF, up to 20 MB.</p>
                </div>
              )}

              <div>
                <label htmlFor="booking-notes" className="field-label">Prep notes (optional)</label>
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
                {submissionUncertain
                  ? 'Contact studio before retrying'
                  : submitting
                    ? 'Processing booking…'
                    : quote.depositRequired === 0
                      ? 'Confirm appointment'
                      : 'Send booking request'}
              </button>
              <p className="mt-2 text-center text-[10px] text-stone-500">
                {quote.depositRequired === 0
                  ? 'No deposit needed today — your appointment confirms right away.'
                  : 'Your appointment or rental request stays pending until the provider confirms it.'}
              </p>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
