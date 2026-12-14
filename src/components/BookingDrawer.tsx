'use client';

import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Check,
  Clock3,
  CreditCard,
  Hourglass,
  MapPin,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import BookingProgressPanel from '@/components/BookingProgressPanel';
import BookingPayShareBox from '@/components/BookingPayShareBox';
import { claimBookingToCustomerAccount } from '@/lib/customerClient';
import {
  CrossfadeContent,
  ElasticScrollContainer,
  EmptyStateTransition,
  LivePhoneFeedback,
  ParticleBurstLayer,
  SelectedItemsStack,
  SkeletonBlock,
  useParticleBurst,
} from '@/components/MotionPrimitives';
import {
  ServiceCustomizers,
  ServiceNoticesPanel,
  ServiceRequirementsPanel,
} from '@/components/ServiceOptionsPanel';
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
import { formatCurrency, servicePriceLines } from '@/lib/currencyPricing';
import {
  computeMultiServiceQuote,
  formatDurationLabel,
  resolveAvailableCurrencyLines,
  type PublicSpecialist,
} from '@/lib/multiServiceBooking';
import {
  computeConfiguredBookingQuote,
  extractServiceCheckboxes,
  parseServiceConfig,
  parseStoreConfig,
  type ServiceItemSelectionInput,
} from '@/lib/storefrontConfig';
import { getStorefrontCopy, localizedCategory, type UiLang } from '@/lib/storefrontI18n';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import type { Provider, Service, TimeSlotOption } from '@/types/booking';

interface BookingDrawerProps {
  provider: Provider;
  service?: Service;
  services?: Service[];
  specialists?: PublicSpecialist[];
  lang?: UiLang;
  open: boolean;
  onClose: () => void;
  onRemoveService?: (serviceId: string) => void;
  inspiredByPhoto?: {
    title: string;
    imageUrl: string;
  } | null;
  weddingWorkspace?: {
    workspaceId: string;
    workspaceSlug: string;
    accessToken: string;
    defaultClientName?: string;
  };
  onBookingSuccess?: (result: BookingApiResponse) => void;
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
  lang = 'ar',
  open,
  onClose,
  onRemoveService,
  inspiredByPhoto,
  weddingWorkspace,
  onBookingSuccess,
}: BookingDrawerProps) {
  const t = getStorefrontCopy(lang, provider.storeConfig);
  const storeCfg = useMemo(() => parseStoreConfig(provider.storeConfig), [provider.storeConfig]);
  const isRtl = lang === 'ar';

  const initialServices = useMemo(
    () => (services && services.length > 0 ? services : service ? [service] : []),
    [services, service],
  );
  const [selectedServices, setSelectedServices] = useState<Service[]>(initialServices);
  useEffect(() => {
    setSelectedServices(initialServices);
  }, [initialServices]);

  const [itemSelections, setItemSelections] = useState<Record<string, ServiceItemSelectionInput>>({});
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [policyAccepted, setPolicyAccepted] = useState(false);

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
  const [preferGroomPayLink, setPreferGroomPayLink] = useState(false);
  const [clientNameInput, setClientNameInput] = useState(() => weddingWorkspace?.defaultClientName ?? '');
  const [clientWhatsappInput, setClientWhatsappInput] = useState('');
  const { bursts, triggerBurst } = useParticleBurst();
  const confirmBadgeRef = useRef<HTMLDivElement | null>(null);
  const celebratedBookingId = useRef('');
  const requestInFlight = useRef(false);
  const replacementInput = useRef<HTMLInputElement>(null);

  const confirmedDone = confirmation?.bookingStatus === 'confirmed' && confirmation.depositStatus === 'verified';
  useEffect(() => {
    if (!confirmation || !confirmedDone) return;
    if (celebratedBookingId.current === confirmation.bookingId) return;
    celebratedBookingId.current = confirmation.bookingId;
    triggerBurst(confirmBadgeRef.current, '#10b981');
  }, [confirmation, confirmedDone, triggerBurst]);

  const currencyLines = useMemo(
    () => resolveAvailableCurrencyLines(provider, selectedServices),
    [provider, selectedServices],
  );
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>(
    () => currencyLines[0]?.currency ?? (provider.currencyMode === 'EGP' ? 'EGP' : 'SDG'),
  );
  useEffect(() => {
    if (currencyLines.length > 0 && !currencyLines.some((line) => line.currency === currency)) {
      setCurrency(currencyLines[0].currency);
    }
  }, [currencyLines, currency]);

  const baseQuote = useMemo(() => {
    if (selectedServices.length === 0) return null;
    const preferred = currencyLines.some((line) => line.currency === currency) ? currency : undefined;
    try {
      return computeMultiServiceQuote(provider, selectedServices, preferred);
    } catch {
      return computeMultiServiceQuote(provider, selectedServices);
    }
  }, [provider, selectedServices, currencyLines, currency]);

  const configuredQuote = useMemo(() => {
    if (!baseQuote) return null;
    return computeConfiguredBookingQuote({
      provider,
      services: selectedServices,
      selections: Object.values(itemSelections),
      currency: baseQuote.currency,
      locationMode,
    });
  }, [baseQuote, provider, selectedServices, itemSelections, locationMode]);

  const quote = baseQuote && configuredQuote
    ? {
        ...baseQuote,
        totalPrice: configuredQuote.totalPrice,
        maxTotalPrice: configuredQuote.maxTotalPrice,
        depositRequired: configuredQuote.depositRequired,
        balanceDue: configuredQuote.balanceDue,
        onSiteFee: configuredQuote.onSiteFee,
        distanceFeeTbd: configuredQuote.distanceFeeTbd,
        hasEstimatedRange: configuredQuote.hasEstimatedRange,
      }
    : null;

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

  const activeCurrency = quote.currency ?? currencyLines[0]?.currency ?? (provider.currencyMode === 'EGP' ? 'EGP' : 'SDG');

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
      setError(t.errMissingSlot);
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
      setError(t.errMissingAddress);
      return;
    }

    const requiredCheckboxes = extractServiceCheckboxes(selectedServices);
    if (requiredCheckboxes.length > 0 && !policyAccepted) {
      setError(t.errMissingChecklist);
      return;
    }

    const requiredQuestions = [
      ...new Set(selectedServices.flatMap((svc) => parseServiceConfig(svc.serviceConfig).intakeQuestions)),
    ];
    for (const question of requiredQuestions) {
      if (!(intakeAnswers[question] ?? '').trim()) {
        setError(t.errMissingIntake);
        return;
      }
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
      requestData.set('itemConfigs', JSON.stringify(selectedServices.map((svc) => itemSelections[svc.$id] ?? { serviceId: svc.$id })));
      if (requiredQuestions.length > 0) requestData.set('intakeAnswers', JSON.stringify(intakeAnswers));
      if (policyAccepted) requestData.set('policyAccepted', 'true');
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
      if (weddingWorkspace && result.bookingId && result.receiptAccessToken) {
        await fetch(`/api/wedding/workspaces/${encodeURIComponent(weddingWorkspace.workspaceSlug)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-wedding-token': weddingWorkspace.accessToken,
          },
          body: JSON.stringify({
            attachBooking: {
              bookingId: result.bookingId,
              receiptAccessToken: result.receiptAccessToken,
            },
          }),
        }).catch(() => {});
      }
      if (result.bookingId && result.receiptAccessToken) {
        void claimBookingToCustomerAccount({
          bookingId: result.bookingId,
          receiptAccessToken: result.receiptAccessToken,
          ...(weddingWorkspace ? { weddingWorkspaceId: weddingWorkspace.workspaceId } : {}),
        });
      }
      onBookingSuccess?.(result);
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
            currency: confirmation.currency || activeCurrency,
          },
          confirmedSummaryTitle,
          provider,
          'clientToProvider',
          confirmation.currency || activeCurrency,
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
    <div className="fixed inset-0 z-50" dir={isRtl ? 'rtl' : 'ltr'}>
      <ParticleBurstLayer bursts={bursts} />
      <button
        type="button"
        aria-label={t.close}
        onClick={closeIfIdle}
        disabled={requestBusy}
        className="absolute inset-0 bg-ink/50 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-title"
        className="absolute bottom-0 end-0 flex h-[96dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-paper sm:top-0 sm:h-full sm:max-w-xl sm:rounded-none sm:border-s sm:border-stone-200"
        style={{ '--accent': provider.accentColor } as React.CSSProperties}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4 sm:px-7">
          <div>
            <p className="eyebrow">{provider.name}</p>
            <h2 id="booking-title" className="font-display text-2xl">
              {confirmation
                ? isConfirmed
                  ? t.confirmedTitle
                  : t.pendingTitle
                : selectedServices.length > 1
                  ? `${t.continueToBook} (${t.serviceWord(selectedServices.length)})`
                  : t.bookAppointmentBtn}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeIfIdle}
            disabled={requestBusy}
            className="icon-button disabled:cursor-not-allowed disabled:opacity-50"
            aria-label={t.close}
          >
            <X size={19} />
          </button>
        </div>

        {confirmation ? (
          <ElasticScrollContainer className="flex-1 overflow-y-auto px-6 py-8">
          <div className="flex flex-col items-center justify-start text-center">
            <div
              ref={confirmBadgeRef}
              className={`grid h-16 w-16 shrink-0 place-items-center rounded-full transition-transform duration-300 ${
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
            <p className="eyebrow mt-5">
              {isConfirmed
                ? t.confirmedBadge
                : isReceiptRejected
                  ? t.rejectedBadge
                  : isReceiptUnverified
                    ? t.unclearBadge
                    : t.pendingBadge}
            </p>
            <h3 className="mt-2 font-display text-3xl font-medium">
              {isConfirmed
                ? t.confirmedTitle
                : isReceiptRejected
                  ? t.rejectedTitle
                  : isReceiptUnverified
                    ? t.unclearTitle
                    : t.pendingTitle}
            </h3>
            <p className="mt-2 text-sm font-medium text-stone-600">{confirmedSummaryTitle}</p>
            {replacingReceipt && progressStep && (
              <div className="mt-4 w-full">
                <BookingProgressPanel step={progressStep} slow={slowRequest} replacement lang={lang} />
              </div>
            )}
            {isConfirmed ? (
              <div role="status" className="mt-4 w-full whitespace-pre-line rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-start text-sm leading-6 text-emerald-950">
                <p className="font-semibold">
                  {confirmation.verificationMessage ?? t.confirmedTitle}
                </p>
              </div>
            ) : isReceiptRejected || isReceiptUnverified ? (
              <div
                role="alert"
                className={`mt-4 w-full whitespace-pre-line rounded-2xl border-2 p-4 text-start text-sm leading-6 ${
                  isReceiptRejected ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <p className="font-bold">{confirmation.verificationMessage ?? t.rejectedTitle}</p>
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
                      className={`mt-3 inline-flex min-h-11 items-center justify-center rounded-[10px] px-5 text-sm font-medium text-white transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                        isReceiptRejected ? 'bg-rose-700 hover:bg-rose-800' : 'bg-amber-800 hover:bg-amber-900'
                      }`}
                    >
                      {replacingReceipt
                        ? t.checkingReplacement
                        : replacementUncertain
                          ? t.contactStudioBeforeRetry
                          : t.reuploadClearer}
                    </button>
                    {replacementError && <p role="alert" className="mt-2 text-sm font-medium">{replacementError}</p>}
                  </>
                )}
              </div>
            ) : isReceiptPending ? (
              <div role="status" className="mt-4 w-full whitespace-pre-line rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-start text-sm leading-6 text-amber-950">
                <p className="font-semibold">
                  {confirmation.verificationMessage ?? t.pendingTitle}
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
                      className="mt-3 inline-flex min-h-11 items-center justify-center rounded-[10px] border border-amber-800 px-5 text-sm font-medium text-amber-950 transition-colors duration-150 hover:bg-amber-100 disabled:opacity-60"
                    >
                      {replacingReceipt
                        ? t.checkingReplacement
                        : replacementUncertain
                          ? t.contactStudioBeforeRetry
                          : t.uploadReceiptOptional}
                    </button>
                    {replacementError && <p role="alert" className="mt-2 text-sm font-medium">{replacementError}</p>}
                  </>
                )}
              </div>
            ) : (
              <p className="mt-3 max-w-md whitespace-pre-line text-sm leading-6 text-stone-600">
                {confirmation.verificationMessage ?? t.pendingTitle}
              </p>
            )}

            {(confirmation.paymentShareUrl || confirmation.paymentShareToken) &&
              confirmation.depositStatus !== 'verified' &&
              confirmation.depositRequired > 0 && (
                <div className="mt-4 w-full">
                  <BookingPayShareBox
                    shareToken={confirmation.paymentShareToken}
                    shareUrl={confirmation.paymentShareUrl}
                    amountText={formatCurrency(
                      confirmation.depositRequired,
                      confirmation.currency || activeCurrency,
                    )}
                    studioName={provider.name}
                    serviceTitle={confirmedSummaryTitle}
                    lang={lang}
                  />
                </div>
              )}

            {/* ALWAYS Display Scannable QR Code in Checkout Confirmation */}
            {confirmation.qrDataUrl && (
              <div className={`mt-4 w-full rounded-2xl border p-4 ${
                isConfirmed ? 'border-emerald-200 bg-emerald-50/40' : 'border-amber-200 bg-white'
              }`}>
                <p className="text-sm font-bold text-stone-900">
                  {isConfirmed ? t.qrReadyHeading : t.qrPendingHeading}
                </p>
                <p className="mt-1 text-xs text-stone-600">
                  {isConfirmed ? t.qrReadyHint : t.qrPendingHint}
                </p>
                <img
                  src={confirmation.qrDataUrl}
                  alt="Booking QR pass"
                  width={185}
                  height={185}
                  className="qr-surface mx-auto mt-3 rounded-xl bg-white p-2 shadow-sm"
                />
                {confirmation.qrPassUrl && (
                  <a
                    className="mt-3 inline-flex text-xs font-bold text-[var(--accent)] underline underline-offset-4"
                    href={confirmation.qrPassUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t.openFullPass}
                  </a>
                )}
              </div>
            )}

            <div className="my-6 w-full rounded-2xl bg-white p-5 text-start text-sm">
              <p className="flex justify-between gap-4">
                <span className="text-stone-500">{t.pickDate}</span>
                <span>{confirmation.date}</span>
              </p>
              <p className="mt-3 flex justify-between gap-4">
                <span className="text-stone-500">{t.whenLabel}</span>
                <span>{confirmation.startTime}–{confirmation.endTime}</span>
              </p>
              {confirmation.specialistName && (
                <p className="mt-3 flex justify-between gap-4">
                  <span className="text-stone-500">{t.specialistLabel}</span>
                  <span>{confirmation.specialistName}</span>
                </p>
              )}
              <p className="mt-3 flex justify-between gap-4">
                <span className="text-stone-500">{t.locationLabel}</span>
                <span>{confirmation.locationMode === 'home' ? t.homeService : t.atStudio}</span>
              </p>
              <p className="mt-3 flex justify-between gap-4">
                <span className="text-stone-500">{t.total}</span>
                <span>{formatCurrency(confirmation.totalPrice, confirmation.currency || activeCurrency)}</span>
              </p>
              <p className="mt-2 flex justify-between gap-4">
                <span className="text-stone-500">{t.depositLabel}</span>
                <span>{formatCurrency(confirmation.depositRequired, confirmation.currency || activeCurrency)}</span>
              </p>
              <p className="mt-2 flex justify-between gap-4 font-semibold">
                <span>{t.dueAtStudio}</span>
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
              {t.messageOnWhatsApp}
            </a>
            <button
              type="button"
              onClick={closeIfIdle}
              disabled={requestBusy}
              className="mt-4 text-sm text-stone-500 underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t.continueBrowsing}
            </button>
          </div>
          </ElasticScrollContainer>
        ) : (
          <form id="booking-form" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <ElasticScrollContainer className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-7">
              {inspiredByPhoto && (
                <div className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white px-3 py-2.5">
                  <img
                    src={getOptimizedStorageImageUrl(inspiredByPhoto.imageUrl, { width: 128 })}
                    alt={inspiredByPhoto.title}
                    width={40}
                    height={40}
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-stone-500">{t.inspiredByPhotoLabel}</p>
                    <p className="truncate text-xs font-semibold text-ink">{inspiredByPhoto.title}</p>
                  </div>
                </div>
              )}
              <div className="rounded-2xl bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    {selectedServices.length > 1 && (
                      <SelectedItemsStack
                        items={selectedServices.map((entry) => ({
                          id: entry.$id,
                          title: entry.title,
                          imageUrl: entry.imageUrl,
                        }))}
                        accentColor={provider.accentColor}
                      />
                    )}
                    <div className="min-w-0">
                    <p className="font-display text-xl">
                      {selectedServices.length === 1
                        ? selectedServices[0].title
                        : t.serviceWord(selectedServices.length)}
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      {selectedServices.length === 1 ? `${localizedCategory(selectedServices[0].category, lang)} · ` : ''}
                      {formatDurationLabel(quote.totalDurationMinutes)}
                      {quote.combinedBufferMinutes > 0 ? ` · +${quote.combinedBufferMinutes}m ${t.prepWord}` : ''}
                    </p>
                    {selectedServices.length === 1 && selectedServices[0].description && (
                      <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-stone-600">
                        {selectedServices[0].description}
                      </p>
                    )}
                    </div>
                  </div>
                  <p className="shrink-0 text-end text-sm font-semibold">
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
                              aria-label={`${t.remove} ${entry.title}`}
                              className="rounded-md p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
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
                    <span className="text-xs font-semibold text-stone-600">{t.currency}:</span>
                    {currencyLines.map((line) => (
                      <button
                        key={line.currency}
                        type="button"
                        aria-pressed={activeCurrency === line.currency}
                        onClick={() => setCurrency(line.currency)}
                        className={`rounded-lg px-3 py-1 text-xs font-medium tabular-nums ${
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

                <div className="mt-3">
                  <ServiceCustomizers
                    services={selectedServices}
                    selections={itemSelections}
                    currency={activeCurrency}
                    t={t}
                    onChangeSelection={(svcId, updater) =>
                      setItemSelections((prev) => {
                        const base = prev[svcId] ?? { serviceId: svcId, addonIds: [] };
                        const next = typeof updater === 'function' ? updater(base) : updater;
                        return { ...prev, [svcId]: next };
                      })
                    }
                  />
                </div>

                <div className="mt-3">
                  <ServiceNoticesPanel
                    services={selectedServices}
                    storeConfigRaw={provider.storeConfig}
                    currency={activeCurrency}
                    t={t}
                    showDescriptions={false}
                    includePaymentNote={false}
                  />
                </div>

                <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-xs">
                  {quote.onSiteFee > 0 && (
                    <p className="flex justify-between gap-2 text-stone-600">
                      <span>{t.onSiteFeeLabel}</span>
                      <span className="text-end font-medium">{formatCurrency(quote.onSiteFee, activeCurrency)}</span>
                    </p>
                  )}
                  {quote.distanceFeeTbd && (
                    <p className="flex items-center gap-1.5 rounded-xl bg-amber-50 p-2.5 text-[11px] font-medium text-amber-900">
                      <MapPin size={13} strokeWidth={1.5} className="shrink-0" />
                      <span>{t.onSiteFeeTbdNote}</span>
                    </p>
                  )}
                  <p className="flex justify-between gap-2">
                    <span className="text-stone-500">{t.subtotal}</span>
                    <span className="text-end font-medium">
                      {quote.hasEstimatedRange && quote.maxTotalPrice > quote.totalPrice
                        ? `${formatCurrency(quote.totalPrice, activeCurrency)} – ${formatCurrency(quote.maxTotalPrice, activeCurrency)}`
                        : `${quote.hasEstimatedRange ? `${t.startingFromWord} ` : ''}${formatCurrency(quote.totalPrice, activeCurrency)}`}
                    </span>
                  </p>
                  {quote.hasEstimatedRange && (
                    <p className="text-[11px] text-stone-500">* {t.estimatedPriceNote}</p>
                  )}
                  <p className="flex justify-between gap-2">
                    <span className="text-stone-500">{t.depositDueNow}</span>
                    <span className="text-end font-semibold">{formatCurrency(quote.depositRequired, activeCurrency)}</span>
                  </p>
                  <p className="flex justify-between gap-2 font-semibold">
                    <span>{t.dueAtStudio}</span>
                    <span className="text-end">{formatCurrency(quote.balanceDue, activeCurrency)}</span>
                  </p>
                </div>

                {quote.depositRequired > 0 && (provider.instapayHandle || provider.vodafoneCashNumber || provider.bankakAccount) && (
                  <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                    <p className="font-semibold">{t.payUsingHeader}</p>
                    {provider.instapayHandle && <p className="mt-1">InstaPay: <b dir="ltr">{provider.instapayHandle}</b></p>}
                    {provider.vodafoneCashNumber && <p className="mt-1">Vodafone Cash: <b dir="ltr">{provider.vodafoneCashNumber}</b></p>}
                    {provider.bankakAccount && <p className="mt-1">Bankak: <b dir="ltr">{provider.bankakAccount}</b></p>}
                    {storeCfg.paymentNote && (
                      <p className="mt-2 flex items-start gap-1.5 whitespace-pre-line rounded-lg bg-white/80 p-2 text-[11px] font-medium text-amber-900">
                        <AlertTriangle size={13} strokeWidth={1.5} className="mt-0.5 shrink-0" />
                        <span>{storeCfg.paymentNote}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {specialists.length > 0 && (
                <section className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="field-label flex items-center gap-2"><UserCheck size={14} /> {t.preferredSpecialist}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-pressed={specialistId === 'any'}
                      onClick={() => setSpecialistId('any')}
                      className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
                        specialistId === 'any'
                          ? 'bg-[var(--accent)] text-white'
                          : 'border border-stone-200 bg-stone-50 text-stone-700'
                      }`}
                    >
                      {t.anyAvailable}
                    </button>
                    {specialists.map((member) => (
                      <button
                        key={member.$id}
                        type="button"
                        aria-pressed={specialistId === member.$id}
                        onClick={() => setSpecialistId(member.$id)}
                        className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 ${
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
                <p className="field-label flex items-center gap-2"><CalendarDays size={14} /> {t.pickDate}</p>
                <label htmlFor="booking-date" className="sr-only">{t.pickDate}</label>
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
                    <Clock3 size={14} /> {t.availableTimes} ({formatDurationLabel(quote.totalDurationMinutes)})
                  </legend>
                  <CrossfadeContent
                    loading={availabilityLoading}
                    skeleton={
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label={t.checkingTimes}>
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => (
                          <SkeletonBlock key={slot} className="h-[42px] w-full rounded-xl" />
                        ))}
                      </div>
                    }
                  >
                    {availabilityError ? (
                      <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{availabilityError}</p>
                    ) : (
                      <EmptyStateTransition
                        isEmpty={slots.length === 0 || availableSlots.length === 0}
                        emptyContent={
                          <p className="rounded-xl bg-stone-100 p-3 text-sm leading-6 text-stone-600">
                            {slots.length === 0 ? t.noSlotsDay : t.noSlotsForDuration}
                          </p>
                        }
                      >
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
                            ? t.open247
                            : `${formatClockTime(provider.openTime ?? WORKING_HOURS.startTime)} – ${formatClockTime(provider.closeTime ?? WORKING_HOURS.endTime)}`}
                        </p>
                      </EmptyStateTransition>
                    )}
                  </CrossfadeContent>
                </fieldset>
              </section>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="booking-client-name" className="field-label flex items-center justify-between">
                    <span>{t.fullName}</span>
                    {clientNameInput.trim().length >= 2 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 animate-fade-content">
                        <Check size={12} />
                      </span>
                    )}
                  </label>
                  <input
                    id="booking-client-name"
                    name="clientName"
                    value={clientNameInput}
                    onChange={(event) => setClientNameInput(event.target.value)}
                    required
                    autoComplete="name"
                    className="field-input"
                    placeholder={t.namePlaceholder}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="booking-client-whatsapp" className="field-label">{t.whatsappPhone}</label>
                  <input
                    id="booking-client-whatsapp"
                    name="clientWhatsapp"
                    value={clientWhatsappInput}
                    onChange={(event) => setClientWhatsappInput(event.target.value)}
                    dir="ltr"
                    type="tel"
                    required
                    autoComplete="tel"
                    className="field-input"
                    placeholder="+249…"
                  />
                  <LivePhoneFeedback phone={clientWhatsappInput} lang={lang} />
                </div>
              </div>

              <fieldset>
                <legend className="field-label">{t.locationLabel}</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={locationMode === 'studio'}
                    onClick={() => setLocationMode('studio')}
                    className={`rounded-xl border px-3 py-3 text-sm ${
                      locationMode === 'studio' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-stone-200 bg-white'
                    }`}
                  >
                    {t.atStudio}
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
                      {t.homeService}
                    </button>
                  )}
                </div>
                {locationMode === 'studio' && provider.studioAddress && (
                  <p className="mt-2 text-xs leading-5 text-stone-500">{provider.studioAddress}</p>
                )}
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
                    <label htmlFor="booking-address" className="field-label">{t.homeAddress}</label>
                    <textarea id="booking-address" name="clientAddress" required rows={2} className="field-input" placeholder={t.homeAddressPlaceholder} />
                  </div>
                )}
              </fieldset>

              {quote.depositRequired > 0 && (
                <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="field-label m-0 flex items-center gap-2"><Upload size={14} /> {t.receiptOptionalLabel}</span>
                    {weddingWorkspace && (
                      <button
                        type="button"
                        onClick={() => setPreferGroomPayLink((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium transition-colors duration-150 ${
                          preferGroomPayLink
                            ? 'bg-[#8b1e2b] text-white'
                            : 'border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                        }`}
                      >
                        {preferGroomPayLink ? (
                          <>
                            <Check size={12} strokeWidth={1.75} />
                            {isRtl ? 'الدفع برابط للعريس' : 'Groom Pay Link selected'}
                          </>
                        ) : (
                          <>
                            <CreditCard size={12} strokeWidth={1.5} />
                            {isRtl ? 'أو إنشاء رابط دفع للعريس' : 'Use Groom Pay Link'}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  {preferGroomPayLink ? (
                    <p className="rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-950">
                      {isRtl
                        ? 'اضغط إرسال الحجز وسنجهز لك رابط دفع مباشر لإرساله إلى العريس لرفع الإيصال.'
                        : 'Submit to reserve your slot and receive a Groom Payment Link to share.'}
                    </p>
                  ) : (
                    <>
                      <input id="booking-receipt" name="receipt" type="file" accept="image/*,application/pdf" className="field-input file:me-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs" />
                      <p className="text-[10px] text-stone-500">{t.receiptHelpText}</p>
                    </>
                  )}
                </div>
              )}

              <ServiceRequirementsPanel
                services={selectedServices}
                intakeAnswers={intakeAnswers}
                policyAccepted={policyAccepted}
                t={t}
                onChangeIntake={(q, a) => setIntakeAnswers((prev) => ({ ...prev, [q]: a }))}
                onTogglePolicy={setPolicyAccepted}
              />

              <div>
                <label htmlFor="booking-notes" className="field-label">{t.prepNotesOptional}</label>
                <textarea id="booking-notes" name="notes" rows={2} className="field-input" placeholder={t.prepNotesPlaceholder} />
              </div>
            </ElasticScrollContainer>

            <div className="border-t border-stone-200 bg-paper px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-7">
              {submitting && progressStep && (
                <div className="mb-3">
                  <BookingProgressPanel step={progressStep} slow={slowRequest} hasReceipt={bookingHasReceipt} lang={lang} />
                </div>
              )}
              {error && <p role="alert" className="mb-3 text-xs text-rose-700">{error}</p>}
              <button
                type="submit"
                disabled={submitting || submissionUncertain || availabilityLoading || Boolean(availabilityError) || !availableSlots.length}
                className="primary-button w-full disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submissionUncertain
                  ? t.contactStudioBeforeRetry
                  : submitting
                    ? t.processingBooking
                    : quote.depositRequired === 0
                      ? t.confirmAppointment
                      : preferGroomPayLink
                        ? (isRtl ? 'حجز وإنشاء رابط الدفع للعريس' : 'Reserve & generate Groom Pay Link')
                        : t.sendBookingRequest}
              </button>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
