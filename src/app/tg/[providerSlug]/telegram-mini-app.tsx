'use client';

import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Info,
  MapPin,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import BookingProgressPanel from '@/components/BookingProgressPanel';
import StudioLocationButtons from '@/components/StudioLocationButtons';
import { categoryLabel, resolveProviderCategories } from '@/lib/categories';
import type { BookingProgressStep } from '@/lib/bookingProgress';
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
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { getProviderAccessState } from '@/lib/subscription';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import {
  calculateDepositAmount,
  type Provider,
  type Service,
  type TimeSlotOption,
} from '@/types/booking';

interface TelegramWebAppApi {
  initData: string;
  initDataUnsafe?: { user?: { first_name?: string; last_name?: string } };
  ready: () => void;
  expand: () => void;
  close: () => void;
  HapticFeedback?: {
    impactOccurred?: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged?: () => void;
  };
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  MainButton?: {
    text: string;
    color?: string;
    textColor?: string;
    isVisible?: boolean;
    setText: (text: string) => void;
    show: () => void;
    hide: () => void;
    enable: () => void;
    disable: () => void;
    showProgress?: (leaveActive?: boolean) => void;
    hideProgress?: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebAppApi };
  }
}

interface Props {
  provider: Provider;
  services: Service[];
  specialists: PublicSpecialist[];
  coverImageUrl?: string;
  mode: 'book' | 'edit' | 'cancel';
}

interface MiniBooking {
  $id: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  bookingStatus: string;
  serviceId: string;
  serviceIds?: string[];
  serviceTitle?: string;
}

type CheckoutStep = 'catalog' | 'step1' | 'step2';

function triggerHaptic(type: 'light' | 'medium' | 'select' | 'success' | 'error') {
  const haptic = typeof window !== 'undefined' ? window.Telegram?.WebApp?.HapticFeedback : undefined;
  if (!haptic) return;
  try {
    if (type === 'select') haptic.selectionChanged?.();
    else if (type === 'success' || type === 'error') haptic.notificationOccurred?.(type);
    else haptic.impactOccurred?.(type);
  } catch {
    // Ignore haptic errors on older Telegram clients.
  }
}

export default function TelegramMiniApp({ provider, services, specialists, coverImageUrl, mode }: Props) {
  const [initData, setInitData] = useState('');
  const [hasTelegramSdk, setHasTelegramSdk] = useState(false);
  const [step, setStep] = useState<CheckoutStep>('catalog');

  // Catalog browsing & selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [detailService, setDetailService] = useState<Service | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showComparison, setShowComparison] = useState(false);

  // Checkout Step 1 & Step 2 state
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>(() => {
    const firstLine = services[0] ? servicePriceLines(provider, services[0])[0] : undefined;
    return firstLine?.currency === 'EGP' ? 'EGP' : 'SDG';
  });
  const [specialistId, setSpecialistId] = useState('any');
  const [locationMode, setLocationMode] = useState<'studio' | 'home'>('studio');
  const [clientAddress, setClientAddress] = useState('');
  const [date, setDate] = useState(() => getLocalDateString(new Date()));
  const [slots, setSlots] = useState<TimeSlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientWhatsapp, setClientWhatsapp] = useState('');
  const [clientNote, setClientNote] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [copiedHandle, setCopiedHandle] = useState('');

  // Submission & confirmation state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progressStep, setProgressStep] = useState<BookingProgressStep | null>(null);
  const [slowRequest, setSlowRequest] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const [confirmation, setConfirmation] = useState<BookingApiResponse | null>(null);
  const [replacingReceipt, setReplacingReceipt] = useState(false);
  const [replacementError, setReplacementError] = useState('');
  const [replacementUncertain, setReplacementUncertain] = useState(false);
  const requestInFlight = useRef(false);
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const replacementInputRef = useRef<HTMLInputElement>(null);

  // Edit / cancel mode state (inside Telegram)
  const [bookings, setBookings] = useState<MiniBooking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState('');
  const [manageDate, setManageDate] = useState('');
  const [manageTime, setManageTime] = useState('');
  const [manageSlots, setManageSlots] = useState<string[]>([]);

  const access = useMemo(() => getProviderAccessState(provider), [provider]);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    webApp.ready();
    webApp.expand();
    const tgInit = webApp.initData || '';
    setInitData(tgInit);
    setHasTelegramSdk(Boolean(tgInit));
    const tgName = `${webApp.initDataUnsafe?.user?.first_name ?? ''} ${webApp.initDataUnsafe?.user?.last_name ?? ''}`.trim();
    if (tgName) setClientName((current) => current || tgName);
  }, []);

  const orderedCategories = useMemo(
    () => resolveProviderCategories(provider, services, []),
    [provider, services],
  );
  const categories = useMemo(
    () => ['All', ...orderedCategories.filter((entry) => services.some((service) => service.category === entry))],
    [orderedCategories, services],
  );
  const filteredServices = useMemo(() => {
    const query = search.trim().toLowerCase();
    return services.filter((entry) => {
      if (category !== 'All' && entry.category !== category) return false;
      if (!query) return true;
      const haystack = `${entry.title} ${categoryLabel(entry.category)} ${entry.description ?? ''}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [services, category, search]);

  const selectedServices = useMemo(
    () =>
      selectedIds
        .map((id) => services.find((entry) => entry.$id === id))
        .filter((entry): entry is Service => Boolean(entry)),
    [selectedIds, services],
  );

  const currencyLines = useMemo(
    () => resolveAvailableCurrencyLines(provider, selectedServices),
    [provider, selectedServices],
  );

  useEffect(() => {
    if (currencyLines.length === 0) return;
    if (!currencyLines.some((line) => line.currency === currency)) {
      setCurrency(currencyLines[0].currency);
    }
  }, [currencyLines, currency]);

  const activeQuote = useMemo(() => {
    if (selectedServices.length === 0) return null;
    const preferred = currencyLines.some((line) => line.currency === currency) ? currency : undefined;
    try {
      return computeMultiServiceQuote(provider, selectedServices, preferred);
    } catch {
      return computeMultiServiceQuote(provider, selectedServices);
    }
  }, [provider, selectedServices, currencyLines, currency]);

  const comparedServices = useMemo(
    () =>
      compareIds
        .map((id) => services.find((entry) => entry.$id === id))
        .filter((entry): entry is Service => Boolean(entry)),
    [compareIds, services],
  );

  const chosenSpecialist = useMemo(
    () => specialists.find((entry) => entry.$id === specialistId),
    [specialists, specialistId],
  );

  const availableSlots = useMemo(() => slots.filter((slot) => slot.available), [slots]);
  const selectedSlot = useMemo(
    () => availableSlots.find((slot) => slot.startTime === selectedTime),
    [availableSlots, selectedTime],
  );

  const toggleService = useCallback((entry: Service) => {
    if (access.isExpired) return;
    triggerHaptic('light');
    setSelectedTime('');
    setError('');
    setSelectedIds((current) =>
      current.includes(entry.$id) ? current.filter((id) => id !== entry.$id) : [...current, entry.$id],
    );
  }, [access.isExpired]);

  const removeSelectedService = useCallback((serviceId: string) => {
    triggerHaptic('select');
    setSelectedTime('');
    setSelectedIds((current) => {
      const next = current.filter((id) => id !== serviceId);
      if (next.length === 0) setStep('catalog');
      return next;
    });
  }, []);

  const toggleComparison = useCallback((entry: Service) => {
    triggerHaptic('select');
    setCompareIds((current) => {
      if (current.includes(entry.$id)) return current.filter((id) => id !== entry.$id);
      if (current.length >= 3) return [...current.slice(1), entry.$id];
      return [...current, entry.$id];
    });
  }, []);

  const handleCardKeyDown = (event: KeyboardEvent<HTMLElement>, entry: Service) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggleService(entry);
    }
  };

  // Load slots for selected services on Step 1
  useEffect(() => {
    if (mode !== 'book' || step !== 'step1' || selectedIds.length === 0 || !date) {
      return;
    }
    let active = true;
    setSlotsLoading(true);
    setSlotsError('');
    setSelectedTime('');
    setSlots([]);

    const query = new URLSearchParams({
      providerId: provider.$id,
      date,
      serviceIds: selectedIds.join(','),
    });

    void fetch(`/api/slots?${query.toString()}`, { cache: 'no-store' })
      .then(async (response) => {
        const data = (await response.json()) as { slots?: TimeSlotOption[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? 'Could not load available slots.');
        if (active) setSlots(data.slots ?? []);
      })
      .catch((loadError) => {
        if (active) setSlotsError(loadError instanceof Error ? loadError.message : 'Could not check slots.');
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, step, selectedIds, date, provider.$id]);

  // Edit / Cancel mode API request helper
  const tgRequest = useCallback(
    async (body: Record<string, unknown>) => {
      const response = await fetch(`/api/tg/${encodeURIComponent(provider.slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, initData }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not complete the request.');
      return data;
    },
    [provider.slug, initData],
  );

  useEffect(() => {
    if (mode === 'book' || !initData) return;
    void tgRequest({ action: 'list' })
      .then((data) => setBookings(data.bookings ?? []))
      .catch((loadErr) => setError(loadErr instanceof Error ? loadErr.message : 'Could not load bookings.'));
  }, [mode, initData, tgRequest]);

  useEffect(() => {
    if (mode !== 'edit' || !selectedBooking || !manageDate) {
      setManageSlots([]);
      return;
    }
    const targetBooking = bookings.find((entry) => entry.$id === selectedBooking);
    const targetIds = targetBooking?.serviceIds?.length
      ? targetBooking.serviceIds
      : targetBooking?.serviceId
        ? [targetBooking.serviceId]
        : [];
    if (targetIds.length === 0) return;

    let active = true;
    setManageSlots([]);
    const query = new URLSearchParams({
      providerId: provider.$id,
      date: manageDate,
      serviceIds: targetIds.join(','),
    });
    void fetch(`/api/slots?${query.toString()}`, { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { slots?: TimeSlotOption[] }) => {
        if (active) {
          setManageSlots((data.slots ?? []).filter((slot) => slot.available).map((slot) => slot.startTime));
        }
      })
      .catch(() => {
        if (active) setManageSlots([]);
      });
    return () => {
      active = false;
    };
  }, [mode, selectedBooking, manageDate, bookings, provider.$id]);

  const validateStep1AndAdvance = useCallback(() => {
    setError('');
    if (selectedIds.length === 0) {
      setError('Select at least one service first.');
      setStep('catalog');
      return;
    }
    if (!date || !selectedTime) {
      setError('Choose a date and an available time slot.');
      return;
    }
    if (!clientName.trim() || !clientWhatsapp.trim()) {
      setError('Enter your full name and WhatsApp / phone number.');
      return;
    }
    if (locationMode === 'home' && !clientAddress.trim()) {
      setError('Enter your address for the home appointment.');
      return;
    }
    triggerHaptic('select');
    setStep('step2');
  }, [selectedIds.length, date, selectedTime, clientName, clientWhatsapp, locationMode, clientAddress]);

  const submitBooking = useCallback(async () => {
    if (requestInFlight.current || submissionUncertain || !activeQuote || !selectedTime) return;
    setError('');

    const fileError = validateClientReceiptFile(receiptFile ?? undefined);
    if (fileError) {
      setError(fileError);
      triggerHaptic('error');
      return;
    }

    requestInFlight.current = true;
    setBusy(true);
    setProgressStep('uploading');
    setSlowRequest(false);
    const slowTimer = window.setTimeout(() => setSlowRequest(true), 12000);

    try {
      const formData = new FormData();
      formData.set('providerId', provider.$id);
      formData.set('serviceId', selectedIds[0]);
      formData.set('serviceIds', JSON.stringify(selectedIds));
      formData.set('bookingDate', date);
      formData.set('startTime', selectedTime);
      formData.set('clientName', clientName.trim());
      formData.set('clientWhatsapp', clientWhatsapp.trim());
      formData.set('locationMode', locationMode);
      if (locationMode === 'home' && clientAddress.trim()) formData.set('clientAddress', clientAddress.trim());
      if (specialistId !== 'any') formData.set('specialistId', specialistId);
      if (clientNote.trim()) formData.set('notes', clientNote.trim());
      if (activeQuote.currency) formData.set('currency', activeQuote.currency);
      if (initData) formData.set('telegramInitData', initData);
      if (receiptFile) formData.set('receipt', receiptFile);

      const result = await postBookingWithProgress<BookingApiResponse>(
        '/api/bookings/?progress=1',
        formData,
        setProgressStep,
      );
      setConfirmation(result);
      triggerHaptic(result.bookingStatus === 'confirmed' ? 'success' : 'medium');
    } catch (submitError) {
      if (submitError instanceof BookingRequestError && submitError.uncertain) {
        setSubmissionUncertain(true);
      }
      setError(submitError instanceof Error ? submitError.message : 'Could not complete your booking.');
      triggerHaptic('error');
    } finally {
      window.clearTimeout(slowTimer);
      requestInFlight.current = false;
      setBusy(false);
      setProgressStep(null);
      setSlowRequest(false);
    }
  }, [
    submissionUncertain,
    activeQuote,
    selectedTime,
    receiptFile,
    provider.$id,
    selectedIds,
    date,
    clientName,
    clientWhatsapp,
    locationMode,
    clientAddress,
    specialistId,
    clientNote,
    initData,
  ]);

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
      const formData = new FormData();
      formData.set('receipt', file);
      formData.set('receiptAccessToken', confirmation.receiptAccessToken);
      const result = await postBookingWithProgress<Partial<BookingApiResponse>>(
        `/api/bookings/${encodeURIComponent(confirmation.bookingId)}/receipt?progress=1`,
        formData,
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
      triggerHaptic(result.bookingStatus === 'confirmed' ? 'success' : 'medium');
    } catch (uploadError) {
      if (uploadError instanceof BookingRequestError && uploadError.uncertain) {
        setReplacementUncertain(true);
      }
      setReplacementError(uploadError instanceof Error ? uploadError.message : 'Receipt upload failed.');
      triggerHaptic('error');
    } finally {
      window.clearTimeout(slowTimer);
      requestInFlight.current = false;
      setReplacingReceipt(false);
      setProgressStep(null);
      setSlowRequest(false);
      if (replacementInputRef.current) replacementInputRef.current.value = '';
    }
  }

  // Telegram BackButton integration across sheets & steps
  useEffect(() => {
    const backButton = window.Telegram?.WebApp?.BackButton;
    if (!backButton || mode !== 'book') return;

    const shouldShow = Boolean(detailService || showComparison || step !== 'catalog') && !confirmation && !busy;
    if (!shouldShow) {
      backButton.hide();
      return;
    }

    const handleBack = () => {
      triggerHaptic('select');
      if (detailService) setDetailService(null);
      else if (showComparison) setShowComparison(false);
      else if (step === 'step2') setStep('step1');
      else if (step === 'step1') setStep('catalog');
    };

    backButton.show();
    backButton.onClick(handleBack);
    return () => {
      backButton.offClick(handleBack);
      backButton.hide();
    };
  }, [mode, detailService, showComparison, step, confirmation, busy]);

  // Telegram MainButton synchronization (with fallback sticky bar in browser)
  useEffect(() => {
    const mainButton = window.Telegram?.WebApp?.MainButton;
    if (!mainButton || !hasTelegramSdk || mode !== 'book') return;

    const showMain =
      !detailService &&
      !showComparison &&
      !confirmation &&
      !access.isExpired &&
      selectedServices.length > 0 &&
      Boolean(activeQuote);

    if (!showMain || !activeQuote) {
      mainButton.hide();
      return;
    }

    let label = '';
    let handler = () => {};

    if (step === 'catalog') {
      const countText = `${selectedServices.length} service${selectedServices.length > 1 ? 's' : ''}`;
      label = `Continue · ${countText} · ${formatDurationLabel(activeQuote.totalDurationMinutes)}`;
      handler = () => {
        triggerHaptic('select');
        setStep('step1');
      };
    } else if (step === 'step1') {
      label = 'Review & Payment ->';
      handler = validateStep1AndAdvance;
    } else if (step === 'step2') {
      label =
        activeQuote.depositRequired === 0
          ? 'Confirm Appointment'
          : receiptFile
            ? 'Submit & Verify Receipt'
            : 'Hold Slot & Continue';
      handler = () => void submitBooking();
    }

    mainButton.setText(label);
    if (provider.accentColor) mainButton.color = provider.accentColor;
    mainButton.show();
    if (busy || submissionUncertain || (step === 'step1' && (!selectedTime || slotsLoading))) {
      mainButton.disable();
      if (busy) mainButton.showProgress?.(false);
    } else {
      mainButton.hideProgress?.();
      mainButton.enable();
    }

    mainButton.onClick(handler);
    return () => {
      mainButton.offClick(handler);
      mainButton.hideProgress?.();
      mainButton.hide();
    };
  }, [
    hasTelegramSdk,
    mode,
    detailService,
    showComparison,
    confirmation,
    access.isExpired,
    selectedServices.length,
    activeQuote,
    step,
    busy,
    submissionUncertain,
    selectedTime,
    slotsLoading,
    receiptFile,
    provider.accentColor,
    validateStep1AndAdvance,
    submitBooking,
  ]);

  function copyPaymentValue(label: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      triggerHaptic('select');
      setCopiedHandle(label);
      window.setTimeout(() => setCopiedHandle((current) => (current === label ? '' : current)), 1600);
    });
  }

  function resetBookingFlow() {
    setConfirmation(null);
    setReceiptFile(null);
    setSelectedIds([]);
    setSelectedTime('');
    setError('');
    setStep('catalog');
  }

  async function submitManage(body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const result = await tgRequest(body);
      triggerHaptic('success');
      if (result.close) window.Telegram?.WebApp?.close();
    } catch (manageErr) {
      triggerHaptic('error');
      setError(manageErr instanceof Error ? manageErr.message : 'Could not update your booking.');
    } finally {
      setBusy(false);
    }
  }

  const themeStyle = { '--accent': provider.accentColor || '#8b5e68' } as CSSProperties;
  const activeCurrency = activeQuote?.currency ?? currency;

  if (mode !== 'book' && !initData) {
    return (
      <main style={themeStyle} className="grid min-h-screen place-items-center bg-[#fbf8f4] p-6 text-center text-stone-900">
        <section className="max-w-sm rounded-3xl bg-white p-6 shadow-sm">
          <h1 className="font-display text-2xl">Open inside Telegram</h1>
          <p className="mt-2 text-sm text-stone-600">
            To reschedule or cancel an existing booking, please launch this mini app from the studio&apos;s Telegram bot.
          </p>
        </section>
      </main>
    );
  }

  const confirmedSummaryUrl = confirmation
    ? bookingWhatsAppUrl(
        provider.whatsappNumber,
        buildBookingWhatsAppMessage(
          {
            clientName: clientName.trim() || 'Client',
            bookingDate: confirmation.bookingDate,
            startTime: confirmation.startTime,
            endTime: confirmation.endTime,
            totalPrice: confirmation.totalPrice,
            depositRequired: confirmation.depositRequired,
            bookingStatus: confirmation.bookingStatus,
            depositStatus: confirmation.depositStatus,
            locationMode: confirmation.locationMode,
            clientAddress: locationMode === 'home' ? clientAddress : undefined,
          },
          confirmation.serviceTitles?.join(' + ') || selectedServices.map((s) => s.title).join(' + ') || 'Service',
          provider,
          'clientToProvider',
        ),
      )
    : '';

  return (
    <main style={themeStyle} className="mx-auto min-h-screen max-w-lg bg-[#fbf8f4] pb-32 text-stone-900">
      {/* Compact Studio Header */}
      <header className="relative overflow-hidden bg-[#271d1a] px-4 pb-5 pt-4 text-white">
        {coverImageUrl && (
          <>
            <img
              src={getOptimizedStorageImageUrl(coverImageUrl, { width: 900 })}
              alt=""
              width={900}
              height={320}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover opacity-30"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#271d1a] via-[#271d1a]/80 to-[#271d1a]/60" />
          </>
        )}
        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.16em] text-amber-200 backdrop-blur">
              <Sparkles size={11} /> Verified Studio
            </span>
            {mode === 'book' && step !== 'catalog' && !confirmation && (
              <button
                type="button"
                onClick={() => setStep(step === 'step2' ? 'step1' : 'catalog')}
                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white hover:bg-white/25"
              >
                <ArrowLeft size={13} /> Back
              </button>
            )}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border border-white/25 font-display text-lg font-semibold text-white"
              style={{ backgroundColor: provider.accentColor || '#8b5e68' }}
            >
              {provider.logoUrl ? (
                <img
                  src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 128 })}
                  alt={`${provider.name} logo`}
                  width={48}
                  height={48}
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              ) : (
                provider.name.trim().charAt(0).toUpperCase()
              )}
            </span>
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl leading-tight">{provider.name}</h1>
              <p className="mt-0.5 truncate text-xs text-white/80">
                {provider.tagline || provider.studioAddress || 'Select services to reserve your slot'}
              </p>
            </div>
          </div>
          {provider.studioAddress && (
            <p className="mt-3 flex items-center gap-1.5 truncate text-[11px] text-white/75">
              <MapPin size={12} className="shrink-0 text-amber-200" />
              <span className="truncate">{provider.studioAddress}</span>
            </p>
          )}
        </div>
      </header>

      {access.isExpired && (
        <div role="status" className="bg-amber-100 px-4 py-3 text-center text-xs font-semibold text-amber-950">
          This studio is temporarily not accepting online bookings.
        </div>
      )}

      {error && (
        <div role="alert" className="mx-4 mt-3 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-900">
          {error}
        </div>
      )}

      {mode === 'book' ? (
        <>
          {/* Step Progress Strip */}
          {!confirmation && selectedServices.length > 0 && (
            <nav aria-label="Booking steps" className="mx-4 mt-3 grid grid-cols-3 gap-1.5 rounded-2xl bg-white p-1.5 text-center text-[11px] font-semibold shadow-sm">
              <button
                type="button"
                onClick={() => setStep('catalog')}
                className={`rounded-xl py-2 transition ${step === 'catalog' ? 'bg-[var(--accent)] text-white' : 'text-stone-600'}`}
              >
                1. Services ({selectedServices.length})
              </button>
              <button
                type="button"
                disabled={selectedServices.length === 0}
                onClick={() => setStep('step1')}
                className={`rounded-xl py-2 transition disabled:opacity-40 ${step === 'step1' ? 'bg-[var(--accent)] text-white' : 'text-stone-600'}`}
              >
                2. Time & Info
              </button>
              <button
                type="button"
                disabled={!selectedTime || !clientName.trim() || !clientWhatsapp.trim()}
                onClick={validateStep1AndAdvance}
                className={`rounded-xl py-2 transition disabled:opacity-40 ${step === 'step2' ? 'bg-[var(--accent)] text-white' : 'text-stone-600'}`}
              >
                3. Confirm
              </button>
            </nav>
          )}

          {/* Catalog View */}
          {step === 'catalog' && (
            <section className="px-4 pt-4">
              {/* Search & Compare Row */}
              <div className="flex items-center gap-2">
                <label className="relative min-w-0 flex-1">
                  <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search services, treatments..."
                    aria-label="Search services"
                    className="w-full rounded-2xl border border-stone-200 bg-white py-2.5 pl-9 pr-8 text-sm outline-none transition focus:border-[var(--accent)]"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-stone-400 hover:bg-stone-100"
                    >
                      <X size={13} />
                    </button>
                  )}
                </label>
                {compareIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('select');
                      setShowComparison(true);
                    }}
                    className="shrink-0 rounded-2xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-semibold text-stone-800 shadow-sm"
                  >
                    Compare ({compareIds.length})
                  </button>
                )}
              </div>

              {/* Category Filter Pills */}
              {categories.length > 2 && (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Filter services by category">
                  {categories.map((entry) => (
                    <button
                      type="button"
                      key={entry}
                      onClick={() => {
                        triggerHaptic('select');
                        setCategory(entry);
                      }}
                      aria-pressed={category === entry}
                      className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                        category === entry
                          ? 'bg-[#271d1a] text-white'
                          : 'border border-stone-200 bg-white text-stone-700'
                      }`}
                    >
                      {entry === 'All' ? 'All services' : categoryLabel(entry)}
                    </button>
                  ))}
                </div>
              )}

              <p className="mt-3 text-xs text-stone-500">
                Tap any card to add or remove services from your visit.
              </p>

              {/* Clickable Multi-Select Cards */}
              <div className="mt-3 space-y-2.5">
                {filteredServices.map((entry) => {
                  const isSelected = selectedIds.includes(entry.$id);
                  const isCompared = compareIds.includes(entry.$id);
                  const prices = servicePriceLines(provider, entry);
                  const preferredLine = prices.find((line) => line.currency === currency) ?? prices[0];
                  const deposit = preferredLine
                    ? Math.min(
                        preferredLine.amount,
                        entry.depositAmount > 0
                          ? entry.depositAmount
                          : calculateDepositAmount(preferredLine.amount, provider.depositPercent),
                      )
                    : 0;

                  return (
                    <article
                      key={entry.$id}
                      role="button"
                      tabIndex={access.isExpired ? -1 : 0}
                      aria-pressed={isSelected}
                      aria-disabled={access.isExpired}
                      onClick={() => toggleService(entry)}
                      onKeyDown={(event) => handleCardKeyDown(event, entry)}
                      className={`group relative cursor-pointer rounded-2xl border p-3.5 transition select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                        isSelected
                          ? 'border-[var(--accent)] bg-amber-50/50 ring-1 ring-[var(--accent)] shadow-sm'
                          : 'border-stone-200/90 bg-white hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {entry.imageUrl && (
                          <img
                            src={getOptimizedStorageImageUrl(entry.imageUrl, { width: 160 })}
                            alt={entry.title}
                            width={56}
                            height={56}
                            loading="lazy"
                            decoding="async"
                            className="h-14 w-14 shrink-0 rounded-xl bg-stone-100 object-cover"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase tracking-[.14em] text-stone-500">
                                {categoryLabel(entry.category)}
                              </span>
                              <h2 className="mt-0.5 font-display text-lg leading-snug text-stone-900">
                                {entry.title}
                              </h2>
                            </div>
                            <span
                              className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs transition ${
                                isSelected
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : 'border-stone-300 bg-white text-transparent'
                              }`}
                              aria-hidden="true"
                            >
                              <Check size={13} />
                            </span>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 font-medium text-stone-700">
                                <Clock3 size={11} /> {formatDurationLabel(entry.durationMinutes)}
                              </span>
                              {preferredLine && (
                                <span className="font-bold text-stone-900">
                                  {formatCurrency(preferredLine.amount, preferredLine.currency)}
                                </span>
                              )}
                              {preferredLine && deposit > 0 && (
                                <span className="text-[11px] text-stone-500">
                                  · Deposit {formatCurrency(deposit, preferredLine.currency)}
                                </span>
                              )}
                            </div>

                            {/* Isolated secondary controls */}
                            <div
                              className="flex items-center gap-1.5"
                              onClick={(event) => event.stopPropagation()}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('select');
                                  setDetailService(entry);
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                              >
                                <Info size={11} /> Details
                              </button>
                              <button
                                type="button"
                                aria-pressed={isCompared}
                                onClick={() => toggleComparison(entry)}
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                                  isCompared
                                    ? 'border-[#271d1a] bg-[#271d1a] text-white'
                                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                                }`}
                              >
                                {isCompared ? 'Comparing' : 'Compare'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
                {filteredServices.length === 0 && (
                  <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-600">
                    No services match that search.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Step 1: Selected Review + Specialist + Date & Slot + Client Details */}
          {step === 'step1' && activeQuote && (
            <section className="space-y-4 px-4 pt-4">
              {/* Selected Services Summary Card */}
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-xl">Your Services</h2>
                  <button
                    type="button"
                    onClick={() => setStep('catalog')}
                    className="text-xs font-semibold text-[var(--accent)] underline underline-offset-4"
                  >
                    + Add more
                  </button>
                </div>
                <ul className="mt-3 divide-y divide-stone-100">
                  {selectedServices.map((entry) => {
                    const line = servicePriceLines(provider, entry).find((item) => item.currency === activeCurrency)
                      ?? servicePriceLines(provider, entry)[0];
                    return (
                      <li key={entry.$id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-stone-900">{entry.title}</p>
                          <p className="text-xs text-stone-500">
                            {formatDurationLabel(entry.durationMinutes)}
                            {line ? ` · ${formatCurrency(line.amount, line.currency)}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeSelectedService(entry.$id)}
                          aria-label={`Remove ${entry.title}`}
                          className="rounded-full p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-2 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs font-semibold text-stone-700">
                  <span>Combined duration: {formatDurationLabel(activeQuote.totalDurationMinutes)}</span>
                  <span>Subtotal: {formatCurrency(activeQuote.totalPrice, activeCurrency)}</span>
                </div>

                {currencyLines.length > 1 && (
                  <div className="mt-3 flex items-center gap-2">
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
              </div>

              {/* Specialist Preference */}
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-stone-500">
                  <UserCheck size={14} /> Preferred specialist
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={specialistId === 'any'}
                    onClick={() => {
                      triggerHaptic('select');
                      setSpecialistId('any');
                    }}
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
                      onClick={() => {
                        triggerHaptic('select');
                        setSpecialistId(member.$id);
                      }}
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
              </div>

              {/* Date & Time Slots */}
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <label className="block text-xs font-bold uppercase tracking-wide text-stone-500">
                  <span className="flex items-center gap-1.5"><CalendarDays size={14} /> Date</span>
                  <input
                    type="date"
                    min={getLocalDateString(new Date())}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="mt-2 w-full rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm font-medium text-stone-900"
                  />
                </label>

                <div className="mt-4">
                  <p className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-stone-500">
                    <span>Available slots ({formatDurationLabel(activeQuote.totalDurationMinutes)})</span>
                    {selectedSlot && (
                      <span className="font-semibold text-[var(--accent)]">
                        {selectedSlot.startTime}–{selectedSlot.endTime}
                      </span>
                    )}
                  </p>
                  {slotsLoading ? (
                    <p className="mt-3 text-xs text-stone-500">Checking open windows…</p>
                  ) : slotsError ? (
                    <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{slotsError}</p>
                  ) : availableSlots.length === 0 ? (
                    <p className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                      No continuous {formatDurationLabel(activeQuote.totalDurationMinutes)} slots are open on this date. Try another day.
                    </p>
                  ) : (
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                      {slots.map((slot) => (
                        <button
                          key={slot.startTime}
                          type="button"
                          disabled={!slot.available}
                          aria-pressed={selectedTime === slot.startTime}
                          onClick={() => {
                            triggerHaptic('select');
                            setSelectedTime(slot.startTime);
                          }}
                          className={`rounded-xl border px-2 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-400 disabled:line-through ${
                            selectedTime === slot.startTime
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-stone-200 bg-white text-stone-800'
                          }`}
                        >
                          {slot.startTime}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Client Details & Notes */}
              <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
                <h2 className="font-display text-xl">Your Details</h2>
                {provider.offersHomeService && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={locationMode === 'studio'}
                      onClick={() => setLocationMode('studio')}
                      className={`rounded-xl border py-2.5 text-xs font-semibold ${
                        locationMode === 'studio'
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700'
                      }`}
                    >
                      At Studio
                    </button>
                    <button
                      type="button"
                      aria-pressed={locationMode === 'home'}
                      onClick={() => setLocationMode('home')}
                      className={`rounded-xl border py-2.5 text-xs font-semibold ${
                        locationMode === 'home'
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700'
                      }`}
                    >
                      Home Service
                    </button>
                  </div>
                )}
                {locationMode === 'home' && (
                  <label className="block text-xs font-semibold text-stone-700">
                    Home address
                    <input
                      value={clientAddress}
                      onChange={(event) => setClientAddress(event.target.value)}
                      placeholder="Street, area, landmarks"
                      className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                    />
                  </label>
                )}
                <label className="block text-xs font-semibold text-stone-700">
                  Full name
                  <input
                    value={clientName}
                    onChange={(event) => setClientName(event.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-stone-700">
                  WhatsApp / Phone number
                  <input
                    type="tel"
                    value={clientWhatsapp}
                    onChange={(event) => setClientWhatsapp(event.target.value)}
                    placeholder="+249… or +20…"
                    autoComplete="tel"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-stone-700">
                  Prep notes (optional)
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={clientNote}
                    onChange={(event) => setClientNote(event.target.value)}
                    placeholder="Skin sensitivities, style preferences, or arrival notes..."
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                  />
                </label>

                <button
                  type="button"
                  onClick={validateStep1AndAdvance}
                  disabled={!selectedTime || slotsLoading}
                  className="w-full rounded-full bg-[var(--accent)] py-3.5 text-sm font-bold text-white transition hover:brightness-95 disabled:opacity-50"
                >
                  Continue to Payment & Confirmation
                </button>
              </div>
            </section>
          )}

          {/* Step 2: Authoritative Totals, Receipt Upload / Pay-at-Venue, & QR Pass Confirmation */}
          {step === 'step2' && activeQuote && (
            <section className="space-y-4 px-4 pt-4">
              {confirmation ? (
                <div className="space-y-4 rounded-3xl bg-white p-5 text-center shadow-sm">
                  <div
                    className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${
                      confirmation.bookingStatus === 'confirmed'
                        ? 'bg-emerald-100 text-emerald-700'
                        : confirmation.receiptOutcome === 'rejected' || confirmation.receiptOutcome === 'unverified'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    <Check size={24} />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[.16em] text-stone-500">
                      {confirmation.bookingStatus === 'confirmed'
                        ? 'Confirmed Appointment'
                        : 'Booking Request Submitted'}
                    </p>
                    <h2 className="mt-1 font-display text-2xl">
                      {confirmation.bookingStatus === 'confirmed'
                        ? 'You are booked!'
                        : 'Pending Studio Confirmation'}
                    </h2>
                    <p className="mt-1 text-xs text-stone-600">
                      {confirmation.serviceTitles?.join(' + ') || activeQuote.titlesSummary}
                    </p>
                  </div>

                  {replacingReceipt && progressStep && (
                    <BookingProgressPanel step={progressStep} slow={slowRequest} replacement />
                  )}

                  {confirmation.verificationMessage && (
                    <div
                      role={confirmation.receiptOutcome === 'rejected' ? 'alert' : 'status'}
                      className={`rounded-2xl border p-3.5 text-left text-xs leading-5 ${
                        confirmation.bookingStatus === 'confirmed'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                          : confirmation.receiptOutcome === 'rejected'
                            ? 'border-rose-200 bg-rose-50 text-rose-950'
                            : 'border-amber-200 bg-amber-50 text-amber-950'
                      }`}
                    >
                      <p className="font-semibold">{confirmation.verificationMessage}</p>
                    </div>
                  )}

                  {/* Scannable Single-Use QR Pass */}
                  {confirmation.bookingStatus === 'confirmed' && confirmation.qrDataUrl && (
                    <div className="rounded-2xl border border-stone-200 bg-[#fbf8f4] p-4">
                      <p className="text-[11px] font-bold uppercase tracking-[.16em] text-stone-500">
                        Single-Use Check-In QR Pass
                      </p>
                      <img
                        src={confirmation.qrDataUrl}
                        alt="Single-use booking check-in QR pass"
                        width={200}
                        height={200}
                        className="mx-auto mt-3 rounded-xl bg-white p-2 shadow-sm"
                      />
                      {confirmation.qrPassUrl && (
                        <a
                          href={confirmation.qrPassUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-3 inline-flex text-xs font-bold text-[var(--accent)] underline underline-offset-4"
                        >
                          Open full-screen pass
                        </a>
                      )}
                    </div>
                  )}

                  {/* Receipt Replacement Control when Pending */}
                  {confirmation.bookingStatus === 'pending' && (
                    <div>
                      <input
                        ref={replacementInputRef}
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
                        onClick={() => replacementInputRef.current?.click()}
                        className="w-full rounded-full border border-stone-300 bg-white py-3 text-xs font-bold text-stone-900 hover:bg-stone-50 disabled:opacity-50"
                      >
                        {replacingReceipt
                          ? 'Checking replacement receipt…'
                          : confirmation.receiptOutcome === 'rejected' || confirmation.receiptOutcome === 'unverified'
                            ? 'Re-upload Clearer Receipt'
                            : 'Upload Receipt Image / PDF'}
                      </button>
                      {replacementError && (
                        <p role="alert" className="mt-2 text-xs text-rose-700">{replacementError}</p>
                      )}
                    </div>
                  )}

                  <div className="space-y-2 rounded-2xl bg-stone-50 p-4 text-left text-xs">
                    <p className="flex justify-between">
                      <span className="text-stone-500">Date & Time</span>
                      <span className="font-semibold">
                        {confirmation.bookingDate} · {confirmation.startTime}–{confirmation.endTime}
                      </span>
                    </p>
                    {confirmation.specialistName && (
                      <p className="flex justify-between">
                        <span className="text-stone-500">Specialist</span>
                        <span className="font-semibold">{confirmation.specialistName}</span>
                      </p>
                    )}
                    <p className="flex justify-between">
                      <span className="text-stone-500">Total Price</span>
                      <span className="font-semibold">{formatCurrency(confirmation.totalPrice, confirmation.currency || activeCurrency)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-stone-500">Deposit Required</span>
                      <span className="font-semibold">{formatCurrency(confirmation.depositRequired, confirmation.currency || activeCurrency)}</span>
                    </p>
                    <p className="flex justify-between border-t border-stone-200 pt-2 font-bold">
                      <span>Balance at Studio</span>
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
                      className="justify-center"
                      location={{
                        name: provider.name,
                        address: provider.studioAddress,
                        mapsUrl: provider.studioMapsUrl,
                        lat: provider.studioLat,
                        lng: provider.studioLng,
                      }}
                    />
                  )}

                  <div className="flex flex-col gap-2">
                    {confirmedSummaryUrl && (
                      <a
                        href={confirmedSummaryUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full rounded-full bg-[#271d1a] py-3 text-xs font-bold text-white"
                      >
                        Message {provider.name} on WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={resetBookingFlow}
                      className="text-xs font-semibold text-stone-500 underline underline-offset-4"
                    >
                      Book another appointment
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Pre-submit Authoritative Breakdown */}
                  <div className="rounded-2xl bg-white p-4 shadow-sm">
                    <h2 className="font-display text-xl">Summary & Payment</h2>
                    <div className="mt-3 space-y-2 text-xs">
                      <p className="flex justify-between gap-3">
                        <span className="text-stone-500">Services</span>
                        <span className="text-right font-semibold">{activeQuote.titlesSummary}</span>
                      </p>
                      <p className="flex justify-between gap-3">
                        <span className="text-stone-500">When</span>
                        <span className="font-semibold">
                          {date} · {selectedSlot ? `${selectedSlot.startTime}–${selectedSlot.endTime}` : selectedTime} ({formatDurationLabel(activeQuote.totalDurationMinutes)})
                        </span>
                      </p>
                      <p className="flex justify-between gap-3">
                        <span className="text-stone-500">Specialist</span>
                        <span className="font-semibold">{chosenSpecialist?.name ?? 'Any available'}</span>
                      </p>
                      <p className="flex justify-between gap-3 border-t border-stone-100 pt-2">
                        <span className="text-stone-500">Subtotal</span>
                        <span className="font-semibold">{formatCurrency(activeQuote.totalPrice, activeCurrency)}</span>
                      </p>
                      <p className="flex justify-between gap-3 text-[var(--accent)]">
                        <span className="font-semibold">Deposit due now</span>
                        <span className="font-bold">{formatCurrency(activeQuote.depositRequired, activeCurrency)}</span>
                      </p>
                      <p className="flex justify-between gap-3 font-bold text-stone-900">
                        <span>Balance at studio</span>
                        <span>{formatCurrency(activeQuote.balanceDue, activeCurrency)}</span>
                      </p>
                    </div>
                  </div>

                  {activeQuote.depositRequired > 0 ? (
                    <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
                      {(provider.instapayHandle || provider.vodafoneCashNumber || provider.bankakAccount) && (
                        <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                          <p className="font-bold">Transfer {formatCurrency(activeQuote.depositRequired, activeCurrency)} to:</p>
                          {provider.instapayHandle && (
                            <div className="flex items-center justify-between gap-2">
                              <span>InstaPay: <b>{provider.instapayHandle}</b></span>
                              <button
                                type="button"
                                onClick={() => copyPaymentValue('instapay', provider.instapayHandle!)}
                                className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold"
                              >
                                <Copy size={11} /> {copiedHandle === 'instapay' ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          )}
                          {provider.vodafoneCashNumber && (
                            <div className="flex items-center justify-between gap-2">
                              <span>Vodafone Cash: <b>{provider.vodafoneCashNumber}</b></span>
                              <button
                                type="button"
                                onClick={() => copyPaymentValue('vfcash', provider.vodafoneCashNumber!)}
                                className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold"
                              >
                                <Copy size={11} /> {copiedHandle === 'vfcash' ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          )}
                          {provider.bankakAccount && (
                            <div className="flex items-center justify-between gap-2">
                              <span>Bankak: <b>{provider.bankakAccount}</b></span>
                              <button
                                type="button"
                                onClick={() => copyPaymentValue('bankak', provider.bankakAccount!)}
                                className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold"
                              >
                                <Copy size={11} /> {copiedHandle === 'bankak' ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <input
                          ref={receiptInputRef}
                          type="file"
                          accept="image/*,application/pdf"
                          className="sr-only"
                          onChange={(event) => {
                            const file = event.target.files?.[0] ?? null;
                            setReceiptFile(file);
                            setError('');
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => receiptInputRef.current?.click()}
                          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50 py-4 text-xs font-bold text-stone-700 hover:border-[var(--accent)]"
                        >
                          <Upload size={16} />
                          {receiptFile ? `Selected: ${receiptFile.name}` : 'Upload Deposit Receipt (Image or PDF)'}
                        </button>
                        {receiptFile && (
                          <button
                            type="button"
                            onClick={() => {
                              setReceiptFile(null);
                              if (receiptInputRef.current) receiptInputRef.current.value = '';
                            }}
                            className="mt-1.5 text-[11px] font-semibold text-stone-500 underline"
                          >
                            Remove selected file
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs leading-5 text-emerald-950">
                      <p className="font-bold">Pay at Venue — No Deposit Required</p>
                      <p className="mt-1">
                        Confirm now to reserve your time slot and receive your single-use QR pass immediately.
                      </p>
                    </div>
                  )}

                  {busy && progressStep && (
                    <BookingProgressPanel step={progressStep} slow={slowRequest} hasReceipt={Boolean(receiptFile)} />
                  )}

                  <button
                    type="button"
                    disabled={busy || submissionUncertain}
                    onClick={() => void submitBooking()}
                    className="w-full rounded-full bg-[var(--accent)] py-3.5 text-sm font-bold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
                  >
                    {submissionUncertain
                      ? 'Contact studio before retrying'
                      : busy
                        ? 'Processing booking…'
                        : activeQuote.depositRequired === 0
                          ? 'Confirm Appointment'
                          : receiptFile
                            ? 'Submit & Verify Receipt'
                            : 'Hold Slot & Upload Later'}
                  </button>
                </>
              )}
            </section>
          )}
        </>
      ) : (
        /* Existing Telegram Manage / Reschedule / Cancel View */
        <section className="mx-4 mt-4 space-y-3 rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="font-display text-2xl">
            {mode === 'edit' ? 'Reschedule Appointment' : 'Cancel Appointment'}
          </h2>
          {bookings.length === 0 && (
            <p className="text-sm text-stone-600">No upcoming bookings were found.</p>
          )}
          {bookings.map((booking) => (
            <article key={booking.$id} className="rounded-2xl border border-stone-200 p-4">
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="radio"
                  checked={selectedBooking === booking.$id}
                  onChange={() => {
                    setSelectedBooking(booking.$id);
                    setManageDate('');
                    setManageTime('');
                  }}
                />
                <span>
                  <b>{booking.serviceTitle || services.find((entry) => entry.$id === booking.serviceId)?.title || 'Appointment'}</b>
                  <span className="mt-1 block text-xs text-stone-600">
                    {booking.bookingDate} · {booking.startTime}–{booking.endTime} · {booking.bookingStatus}
                  </span>
                </span>
              </label>
            </article>
          ))}
          {mode === 'edit' && selectedBooking && (
            <>
              <label className="block text-sm font-semibold">
                New date
                <input
                  type="date"
                  min={getLocalDateString(new Date())}
                  value={manageDate}
                  onChange={(event) => {
                    setManageDate(event.target.value);
                    setManageTime('');
                  }}
                  className="mt-2 w-full rounded-xl border p-3"
                />
              </label>
              <label className="block text-sm font-semibold">
                Available time
                <select
                  value={manageTime}
                  onChange={(event) => setManageTime(event.target.value)}
                  className="mt-2 w-full rounded-xl border p-3"
                >
                  <option value="">Choose a slot</option>
                  {manageSlots.map((slot) => (
                    <option key={slot}>{slot}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy || !manageTime || !manageDate}
                onClick={() =>
                  void submitManage({
                    action: 'edit',
                    bookingId: selectedBooking,
                    serviceId: bookings.find((entry) => entry.$id === selectedBooking)?.serviceId,
                    bookingDate: manageDate,
                    startTime: manageTime,
                  })
                }
                className="w-full rounded-full bg-[#1c1917] p-3 font-bold text-white disabled:opacity-50"
              >
                Save new time
              </button>
            </>
          )}
          {mode === 'cancel' && selectedBooking && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void submitManage({ action: 'cancel', bookingId: selectedBooking })}
              className="w-full rounded-full bg-rose-800 p-3 font-bold text-white disabled:opacity-50"
            >
              Cancel booking
            </button>
          )}
        </section>
      )}

      {/* Persistent Bottom Sticky Summary Bar on Catalog Step */}
      {mode === 'book' && step === 'catalog' && selectedServices.length >= 1 && activeQuote && !detailService && !showComparison && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur-md">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-stone-900">
                {selectedServices.length} service{selectedServices.length > 1 ? 's' : ''} · {formatDurationLabel(activeQuote.totalDurationMinutes)}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-stone-600">
                Subtotal <b>{formatCurrency(activeQuote.totalPrice, activeCurrency)}</b> · Deposit{' '}
                <b>{formatCurrency(activeQuote.depositRequired, activeCurrency)}</b>
                {activeQuote.balanceDue > 0 ? ` · Studio ${formatCurrency(activeQuote.balanceDue, activeCurrency)}` : ''}
              </p>
            </div>
            {!hasTelegramSdk && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('select');
                  setStep('step1');
                }}
                className="shrink-0 rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:brightness-95"
              >
                Continue
              </button>
            )}
          </div>
        </div>
      )}

      {/* Lightweight Details Sheet */}
      {detailService && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Close service details"
            onClick={() => setDetailService(null)}
            className="absolute inset-0"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={detailService.title}
            className="relative z-10 w-full max-w-lg rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[.15em] text-stone-500">
                  {categoryLabel(detailService.category)}
                </p>
                <h2 className="mt-1 font-display text-2xl">{detailService.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailService(null)}
                aria-label="Close"
                className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
              >
                <X size={18} />
              </button>
            </div>
            {detailService.imageUrl && (
              <img
                src={getOptimizedStorageImageUrl(detailService.imageUrl, { width: 700 })}
                alt={detailService.title}
                width={700}
                height={380}
                className="mt-3 max-h-48 w-full rounded-2xl object-cover"
              />
            )}
            <p className="mt-3 text-sm leading-6 text-stone-600">
              {detailService.description || 'Personalized studio appointment.'}
            </p>
            <div className="mt-4 space-y-1.5 rounded-2xl bg-stone-50 p-3.5 text-xs">
              <p className="flex justify-between">
                <span className="text-stone-500">Duration</span>
                <b>
                  {formatDurationLabel(detailService.durationMinutes)}
                  {detailService.bufferMinutes > 0 ? ` (+${detailService.bufferMinutes}m prep)` : ''}
                </b>
              </p>
              {servicePriceLines(provider, detailService).map((line) => {
                const dep = Math.min(
                  line.amount,
                  detailService.depositAmount > 0
                    ? detailService.depositAmount
                    : calculateDepositAmount(line.amount, provider.depositPercent),
                );
                return (
                  <p key={line.currency} className="flex justify-between">
                    <span className="text-stone-500">Price ({line.currency})</span>
                    <b>
                      {formatCurrency(line.amount, line.currency)} (Deposit {formatCurrency(dep, line.currency)})
                    </b>
                  </p>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                toggleService(detailService);
                setDetailService(null);
              }}
              className="mt-4 w-full rounded-full bg-[var(--accent)] py-3 text-sm font-bold text-white"
            >
              {selectedIds.includes(detailService.$id) ? 'Remove from selection' : 'Select this service'}
            </button>
          </section>
        </div>
      )}

      {/* Side-by-Side Comparison Sheet */}
      {showComparison && comparedServices.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Close comparison"
            onClick={() => setShowComparison(false)}
            className="absolute inset-0"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Service comparison"
            className="relative z-10 w-full max-w-lg rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl">Compare Services</h2>
              <button
                type="button"
                onClick={() => setShowComparison(false)}
                aria-label="Close"
                className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
              >
                <X size={18} />
              </button>
            </div>
            {comparedServices.length < 2 ? (
              <p className="mt-3 text-sm text-stone-600">Select up to 3 services with Compare to compare them side by side.</p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-2xl border border-stone-200">
                <table className="min-w-full text-left text-xs">
                  <thead>
                    <tr className="bg-stone-50">
                      <th className="p-2.5 text-stone-500">Feature</th>
                      {comparedServices.map((entry) => (
                        <th key={entry.$id} className="min-w-28 p-2.5 font-bold text-stone-900">
                          {entry.title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">Duration</th>
                      {comparedServices.map((entry) => (
                        <td key={entry.$id} className="p-2.5">{formatDurationLabel(entry.durationMinutes)}</td>
                      ))}
                    </tr>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">Full price</th>
                      {comparedServices.map((entry) => (
                        <td key={entry.$id} className="p-2.5">
                          {servicePriceLines(provider, entry).map((line) => (
                            <span key={line.currency} className="block font-semibold">
                              {formatCurrency(line.amount, line.currency)}
                            </span>
                          ))}
                        </td>
                      ))}
                    </tr>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">Deposit</th>
                      {comparedServices.map((entry) => (
                        <td key={entry.$id} className="p-2.5">
                          {servicePriceLines(provider, entry).map((line) => (
                            <span key={line.currency} className="block">
                              {formatCurrency(
                                Math.min(
                                  line.amount,
                                  entry.depositAmount > 0
                                    ? entry.depositAmount
                                    : calculateDepositAmount(line.amount, provider.depositPercent),
                                ),
                                line.currency,
                              )}
                            </span>
                          ))}
                        </td>
                      ))}
                    </tr>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">Select</th>
                      {comparedServices.map((entry) => {
                        const isPicked = selectedIds.includes(entry.$id);
                        return (
                          <td key={entry.$id} className="p-2.5">
                            <button
                              type="button"
                              onClick={() => toggleService(entry)}
                              className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                                isPicked ? 'bg-[var(--accent)] text-white' : 'bg-stone-900 text-white'
                              }`}
                            >
                              {isPicked ? 'Selected' : 'Add'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
