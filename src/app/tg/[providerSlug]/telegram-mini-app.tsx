'use client';

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  CreditCard,
  Globe,
  Heart,
  HelpCircle,
  Info,
  MapPin,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import BookingProgressPanel from '@/components/BookingProgressPanel';
import {
  ServiceAddonsOverview,
  ServiceCustomizers,
  ServiceNoticesPanel,
  ServiceRequirementsPanel,
} from '@/components/ServiceOptionsPanel';
import StudioLocationButtons from '@/components/StudioLocationButtons';
import type { BookingProgressStep } from '@/lib/bookingProgress';
import {
  BookingRequestError,
  getLocalDateString,
  postBookingWithProgress,
  validateClientReceiptFile,
  type BookingApiResponse,
} from '@/lib/bookingStreamClient';
import { categoryLabel, resolveProviderCategories } from '@/lib/categories';
import {
  formatConfiguredServicePrice,
  formatCurrency,
  serviceDepositLines,
  servicePriceLines,
} from '@/lib/currencyPricing';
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
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import {
  getStorefrontCopy,
  localizedCategory,
  readSavedUiLang,
  saveUiLang,
  type UiLang,
} from '@/lib/storefrontI18n';
import { getProviderAccessState } from '@/lib/subscription';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import type {
  Provider,
  Service,
  TimeSlotOption,
} from '@/types/booking';

interface TelegramWebAppApi {
  initData: string;
  initDataUnsafe?: { user?: { first_name?: string; last_name?: string; language_code?: string } };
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
  const [lang, setLang] = useState<UiLang>('ar');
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
  const [itemSelections, setItemSelections] = useState<Record<string, ServiceItemSelectionInput>>({});
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [policyAccepted, setPolicyAccepted] = useState(false);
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

  const t = useMemo(() => getStorefrontCopy(lang, provider.storeConfig), [lang, provider.storeConfig]);
  const storeCfg = useMemo(() => parseStoreConfig(provider.storeConfig), [provider.storeConfig]);
  const access = useMemo(() => getProviderAccessState(provider), [provider]);

  useEffect(() => {
    setLang(readSavedUiLang());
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

  function toggleLang() {
    triggerHaptic('select');
    const next: UiLang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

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
      const haystack = `${entry.title} ${categoryLabel(entry.category)} ${localizedCategory(entry.category, 'ar')} ${entry.description ?? ''}`.toLowerCase();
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

  const activeQuote = baseQuote && configuredQuote
    ? {
        ...baseQuote,
        totalPrice: configuredQuote.totalPrice,
        maxTotalPrice: configuredQuote.maxTotalPrice,
        depositRequired: configuredQuote.depositRequired,
        balanceDue: configuredQuote.balanceDue,
        onSiteFee: configuredQuote.onSiteFee,
        distanceFeeTbd: configuredQuote.distanceFeeTbd,
        hasEstimatedRange: configuredQuote.hasEstimatedRange,
        configuredTitlesSummary: configuredQuote.lines.map((l) => l.summaryText).join(' + ') || baseQuote.titlesSummary,
      }
    : null;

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
      setStep('catalog');
      return;
    }
    if (!date || !selectedTime) {
      setError(t.errMissingSlot);
      return;
    }
    if (!clientName.trim() || !clientWhatsapp.trim()) {
      setError(t.errMissingNamePhone);
      return;
    }
    if (locationMode === 'home' && !clientAddress.trim()) {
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
    triggerHaptic('select');
    setStep('step2');
  }, [selectedIds.length, selectedServices, date, selectedTime, clientName, clientWhatsapp, locationMode, clientAddress, policyAccepted, intakeAnswers, t]);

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
      formData.set(
        'itemConfigs',
        JSON.stringify(selectedServices.map((svc) => itemSelections[svc.$id] ?? { serviceId: svc.$id })),
      );
      if (Object.keys(intakeAnswers).length > 0) {
        formData.set('intakeAnswers', JSON.stringify(intakeAnswers));
      }
      if (policyAccepted) formData.set('policyAccepted', 'true');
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
    itemSelections,
    intakeAnswers,
    policyAccepted,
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
      label = `${t.continueBtn} · ${t.serviceWord(selectedServices.length)} · ${formatDurationLabel(activeQuote.totalDurationMinutes)}`;
      handler = () => {
        triggerHaptic('select');
        setStep('step1');
      };
    } else if (step === 'step1') {
      label = t.continueToPayBtn;
      handler = validateStep1AndAdvance;
    } else if (step === 'step2') {
      label =
        activeQuote.depositRequired === 0
          ? t.confirmAppointment
          : receiptFile
            ? t.submitVerifyReceipt
            : t.holdSlotUploadLater;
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
    t,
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
  const isRtl = lang === 'ar';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  if (mode !== 'book' && !initData) {
    return (
      <main style={themeStyle} dir={isRtl ? 'rtl' : 'ltr'} className="grid min-h-screen place-items-center bg-paper p-6 text-center text-stone-900">
        <section className="max-w-sm rounded-2xl border border-stone-200 bg-white p-6">
          <h1 className="font-display text-2xl">{t.openInsideTelegramTitle}</h1>
          <p className="mt-2 text-sm text-stone-600">{t.openInsideTelegramBody}</p>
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
            currency: confirmation.currency || activeCurrency,
          },
          confirmation.serviceTitles?.join(' + ') || selectedServices.map((s) => s.title).join(' + ') || 'Service',
          provider,
          'clientToProvider',
          confirmation.currency || activeCurrency,
        ),
      )
    : '';

  return (
    <main style={themeStyle} dir={isRtl ? 'rtl' : 'ltr'} className="mx-auto min-h-screen max-w-lg bg-paper pb-32 text-stone-900">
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
            <div className="absolute inset-0 bg-[#271d1a]/75" />
          </>
        )}
        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-medium text-amber-100">
              <BadgeCheck size={12} strokeWidth={1.75} /> {t.verifiedStudio}
            </span>
            <div className="flex items-center gap-1.5">
              {mode === 'book' && step !== 'catalog' && !confirmation && (
                <button
                  type="button"
                  onClick={() => setStep(step === 'step2' ? 'step1' : 'catalog')}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-white/25"
                >
                  <BackIcon size={13} /> {t.back}
                </button>
              )}
              <button
                type="button"
                onClick={toggleLang}
                aria-label="Switch language"
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-white/25"
              >
                <Globe size={12} /> {t.langToggleLabel}
              </button>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/25 font-display text-lg font-semibold text-white"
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
                {provider.tagline || provider.studioAddress || t.tapCardHint}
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
          {t.closedBanner}
        </div>
      )}

      {error && (
        <div role="alert" className="mx-4 mt-3 whitespace-pre-line rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-900">
          {error}
        </div>
      )}

      {mode === 'book' ? (
        <>
          {/* Step Progress Strip */}
          {!confirmation && selectedServices.length > 0 && (
            <nav aria-label="Booking steps" className="mx-4 mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-stone-200 bg-white p-1.5 text-center text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setStep('catalog')}
                className={`rounded-lg py-2 tabular-nums transition-colors ${step === 'catalog' ? 'bg-[var(--accent)] text-white' : 'text-stone-600'}`}
              >
                {t.stepServices} ({selectedServices.length})
              </button>
              <button
                type="button"
                disabled={selectedServices.length === 0}
                onClick={() => setStep('step1')}
                className={`rounded-lg py-2 transition-colors disabled:opacity-40 ${step === 'step1' ? 'bg-[var(--accent)] text-white' : 'text-stone-600'}`}
              >
                {t.stepTimeInfo}
              </button>
              <button
                type="button"
                disabled={!selectedTime || !clientName.trim() || !clientWhatsapp.trim()}
                onClick={validateStep1AndAdvance}
                className={`rounded-lg py-2 transition-colors disabled:opacity-40 ${step === 'step2' ? 'bg-[var(--accent)] text-white' : 'text-stone-600'}`}
              >
                {t.stepConfirm}
              </button>
            </nav>
          )}

          {/* Catalog View */}
          {step === 'catalog' && (
            <section className="px-4 pt-4">
              <div className="flex items-center gap-2">
                <label className="relative min-w-0 flex-1">
                  <Search size={15} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t.searchPlaceholder}
                    aria-label={t.searchPlaceholder}
                    className="w-full rounded-[10px] border border-stone-200 bg-white py-2.5 pe-8 ps-9 text-sm outline-none transition-colors focus:border-[var(--accent)]"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label={t.clear}
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-400 hover:bg-stone-100"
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
                    className="shrink-0 rounded-[10px] border border-stone-300 bg-white px-3 py-2.5 text-xs font-medium text-stone-800 tabular-nums"
                  >
                    {t.compare} ({compareIds.length})
                  </button>
                )}
              </div>

              {categories.length > 2 && (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  {categories.map((entry) => (
                    <button
                      type="button"
                      key={entry}
                      onClick={() => {
                        triggerHaptic('select');
                        setCategory(entry);
                      }}
                      aria-pressed={category === entry}
                      className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                        category === entry
                          ? 'bg-[#271d1a] text-white'
                          : 'border border-stone-200 bg-white text-stone-700'
                      }`}
                    >
                      {entry === 'All' ? t.allServices : localizedCategory(entry, lang)}
                    </button>
                  ))}
                </div>
              )}

              <p className="mt-3 text-xs text-stone-500">{t.tapCardHint}</p>

              <div className="mt-3 space-y-2.5">
                {filteredServices.map((entry) => {
                  const isSelected = selectedIds.includes(entry.$id);
                  const isCompared = compareIds.includes(entry.$id);
                  const svcCfg = parseServiceConfig(entry.serviceConfig);
                  const optionsCount = svcCfg.variants.length + svcCfg.addons.length;
                  const hasNotices = Boolean(
                    svcCfg.prepChecklist ||
                      svcCfg.rentalReturnNote ||
                      svcCfg.collateralRequired ||
                      svcCfg.intakeQuestions.length > 0,
                  );
                  const prices = servicePriceLines(provider, entry);
                  const preferredLine = prices.find((line) => line.currency === currency) ?? prices[0];
                  const depositLines = serviceDepositLines(provider, entry);
                  const preferredDeposit =
                    depositLines.find((line) => line.currency === preferredLine?.currency) ?? depositLines[0];
                  const deposit = preferredDeposit?.amount ?? 0;

                  return (
                    <article
                      key={entry.$id}
                      role="button"
                      tabIndex={access.isExpired ? -1 : 0}
                      aria-pressed={isSelected}
                      aria-disabled={access.isExpired}
                      onClick={() => toggleService(entry)}
                      onKeyDown={(event) => handleCardKeyDown(event, entry)}
                      className={`group relative cursor-pointer rounded-2xl border p-3.5 transition-colors select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                        isSelected
                          ? 'border-[var(--accent)] bg-amber-50/50 ring-1 ring-[var(--accent)]'
                          : 'border-stone-200 bg-white hover:border-stone-300'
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
                              <span className="text-[11px] font-medium text-stone-500">
                                {localizedCategory(entry.category, lang)}
                              </span>
                              <h2 className="mt-0.5 font-display text-lg leading-snug text-stone-900">
                                {entry.title}
                              </h2>
                            </div>
                            <span
                              className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border text-xs transition-colors ${
                                isSelected
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : 'border-stone-300 bg-white text-transparent'
                              }`}
                              aria-hidden="true"
                            >
                              <Check size={13} />
                            </span>
                          </div>

                          {entry.description && (
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-stone-600">
                              {entry.description}
                            </p>
                          )}

                          {(optionsCount > 0 || hasNotices || svcCfg.unitLabel) && (
                            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium tabular-nums">
                              {optionsCount > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 text-stone-700">
                                  <SlidersHorizontal size={11} /> {optionsCount} {t.optionsAvailableBadge}
                                </span>
                              )}
                              {svcCfg.unitLabel && (
                                <span className="rounded-md bg-stone-100 px-2 py-0.5 text-stone-700">
                                  / {svcCfg.unitLabel}
                                </span>
                              )}
                              {hasNotices && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-amber-900">
                                  <AlertCircle size={11} /> {t.hasNoticesBadge}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                              <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
                                <Clock3 size={11} /> {formatDurationLabel(entry.durationMinutes)}
                              </span>
                              {preferredLine && (
                                <span className="font-semibold text-stone-900">
                                  {formatConfiguredServicePrice(provider, entry, preferredLine.currency, t.startingFromWord)}
                                </span>
                              )}
                              {preferredLine && deposit > 0 && (
                                <span className="text-[11px] text-stone-500">
                                  · {t.depositLabel} {formatCurrency(deposit, preferredLine.currency)}
                                </span>
                              )}
                            </div>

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
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                              >
                                <Info size={11} /> {t.details}
                              </button>
                              <button
                                type="button"
                                aria-pressed={isCompared}
                                onClick={() => toggleComparison(entry)}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  isCompared
                                    ? 'border-[#271d1a] bg-[#271d1a] text-white'
                                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                                }`}
                              >
                                {isCompared ? t.comparing : t.compare}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
                {filteredServices.length === 0 && (
                  <p className="rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
                    {t.noSearchResults}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Step 1: Selected Review + Specialist + Date & Slot + Client Details */}
          {step === 'step1' && activeQuote && (
            <section className="space-y-4 px-4 pt-4">
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-xl">{t.yourServices}</h2>
                  <button
                    type="button"
                    onClick={() => setStep('catalog')}
                    className="text-xs font-medium text-[var(--accent)] underline underline-offset-4"
                  >
                    {t.addMore}
                  </button>
                </div>
                <ul className="mt-3 divide-y divide-stone-100">
                  {selectedServices.map((entry) => {
                    const line = servicePriceLines(provider, entry).find((item) => item.currency === activeCurrency)
                      ?? servicePriceLines(provider, entry)[0];
                    return (
                      <li key={entry.$id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-stone-900">{entry.title}</p>
                          <p className="text-xs text-stone-500 tabular-nums">
                            {formatDurationLabel(entry.durationMinutes)}
                            {line ? ` · ${formatCurrency(line.amount, line.currency)}` : ''}
                          </p>
                          {entry.description && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-stone-500">
                              {entry.description}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeSelectedService(entry.$id)}
                          aria-label={`${t.remove} ${entry.title}`}
                          className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-2 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs font-medium text-stone-700 tabular-nums">
                  <span>{t.combinedDuration}: {formatDurationLabel(activeQuote.totalDurationMinutes)}</span>
                  <span>{t.subtotal}: {formatCurrency(activeQuote.totalPrice, activeCurrency)}</span>
                </div>

                {currencyLines.length > 1 && (
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-xs font-medium text-stone-600">{t.currency}:</span>
                    {currencyLines.map((line) => (
                      <button
                        key={line.currency}
                        type="button"
                        aria-pressed={activeCurrency === line.currency}
                        onClick={() => setCurrency(line.currency)}
                        className={`rounded-lg px-3 py-1 text-xs font-medium ${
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
              </div>

              <ServiceNoticesPanel
                services={selectedServices}
                storeConfigRaw={provider.storeConfig}
                currency={activeCurrency}
                t={t}
                showDescriptions={false}
                includePaymentNote
              />

              {/* Specialist Preference */}
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-700">
                  <UserCheck size={14} /> {t.preferredSpecialist}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={specialistId === 'any'}
                    onClick={() => {
                      triggerHaptic('select');
                      setSpecialistId('any');
                    }}
                    className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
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
                      onClick={() => {
                        triggerHaptic('select');
                        setSpecialistId(member.$id);
                      }}
                      className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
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
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <label className="block text-xs font-semibold text-stone-700">
                  <span className="flex items-center gap-1.5"><CalendarDays size={14} /> {t.pickDate}</span>
                  <input
                    type="date"
                    min={getLocalDateString(new Date())}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="mt-2 w-full rounded-[10px] border border-stone-200 bg-stone-50 p-3 text-sm font-medium text-stone-900 tabular-nums"
                  />
                </label>

                <div className="mt-4">
                  <p className="flex items-center justify-between text-xs font-semibold text-stone-700 tabular-nums">
                    <span>{t.availableTimes} ({formatDurationLabel(activeQuote.totalDurationMinutes)})</span>
                    {selectedSlot && (
                      <bdi dir="ltr" className="font-medium text-[var(--accent)]">
                        {selectedSlot.startTime}–{selectedSlot.endTime}
                      </bdi>
                    )}
                  </p>
                  {slotsLoading ? (
                    <p className="mt-3 text-xs text-stone-500">{t.checkingTimes}</p>
                  ) : slotsError ? (
                    <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{slotsError}</p>
                  ) : availableSlots.length === 0 ? (
                    <p className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                      {t.noSlotsForDuration}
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
                          className={`rounded-[10px] border px-2 py-2.5 text-xs font-medium tabular-nums transition-colors disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-400 disabled:line-through ${
                            selectedTime === slot.startTime
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-stone-200 bg-white text-stone-800'
                          }`}
                        >
                          <bdi dir="ltr">{slot.startTime}</bdi>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Client Details & Notes */}
              <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
                <h2 className="font-display text-xl">{t.yourDetails}</h2>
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
                      {t.atStudio}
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
                      {t.homeService}
                    </button>
                  </div>
                )}
                {locationMode === 'home' && (
                  <label className="block text-xs font-semibold text-stone-700">
                    {t.homeAddress}
                    <input
                      value={clientAddress}
                      onChange={(event) => setClientAddress(event.target.value)}
                      placeholder={t.homeAddressPlaceholder}
                      className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                    />
                  </label>
                )}
                <label className="block text-xs font-semibold text-stone-700">
                  {t.fullName}
                  <input
                    value={clientName}
                    onChange={(event) => setClientName(event.target.value)}
                    placeholder={t.namePlaceholder}
                    autoComplete="name"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-stone-700">
                  {t.whatsappPhone}
                  <input
                    type="tel"
                    dir="ltr"
                    value={clientWhatsapp}
                    onChange={(event) => setClientWhatsapp(event.target.value)}
                    placeholder="+249… / +20…"
                    autoComplete="tel"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                  />
                </label>
                <ServiceRequirementsPanel
                  services={selectedServices}
                  intakeAnswers={intakeAnswers}
                  policyAccepted={policyAccepted}
                  t={t}
                  onChangeIntake={(q, a) => setIntakeAnswers((prev) => ({ ...prev, [q]: a }))}
                  onTogglePolicy={setPolicyAccepted}
                />

                <label className="block text-xs font-semibold text-stone-700">
                  {t.prepNotesOptional}
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={clientNote}
                    onChange={(event) => setClientNote(event.target.value)}
                    placeholder={t.prepNotesPlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-sm"
                  />
                </label>

                <button
                  type="button"
                  onClick={validateStep1AndAdvance}
                  disabled={!selectedTime || slotsLoading}
                  className="w-full rounded-[10px] bg-[var(--accent)] py-3.5 text-sm font-medium text-white transition-colors hover:brightness-95 disabled:opacity-50"
                >
                  {t.continueToPayBtn}
                </button>
              </div>
            </section>
          )}

          {/* Step 2: Authoritative Totals, Receipt Upload / Pay-at-Venue, & ALWAYS-SHOWN QR Pass */}
          {step === 'step2' && activeQuote && (
            <section className="space-y-4 px-4 pt-4">
              {confirmation ? (
                <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 text-center">
                  <div
                    className={`mx-auto grid h-12 w-12 place-items-center rounded-xl ${
                      confirmation.bookingStatus === 'confirmed'
                        ? 'bg-emerald-100 text-emerald-700'
                        : confirmation.receiptOutcome === 'rejected' || confirmation.receiptOutcome === 'unverified'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    <Check size={22} strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-stone-500">
                      {confirmation.bookingStatus === 'confirmed'
                        ? t.confirmedBadge
                        : confirmation.receiptOutcome === 'rejected'
                          ? t.rejectedBadge
                          : confirmation.receiptOutcome === 'unverified'
                            ? t.unclearBadge
                            : t.pendingBadge}
                    </p>
                    <h2 className="mt-1 font-display text-2xl">
                      {confirmation.bookingStatus === 'confirmed'
                        ? t.confirmedTitle
                        : confirmation.receiptOutcome === 'rejected'
                          ? t.rejectedTitle
                          : confirmation.receiptOutcome === 'unverified'
                            ? t.unclearTitle
                            : t.pendingTitle}
                    </h2>
                    <p className="mt-1 text-xs text-stone-600">
                      {confirmation.serviceTitles?.join(' + ') || activeQuote.titlesSummary}
                    </p>
                  </div>

                  {replacingReceipt && progressStep && (
                    <BookingProgressPanel step={progressStep} slow={slowRequest} replacement lang={lang} />
                  )}

                  {confirmation.verificationMessage && (
                    <div
                      role={confirmation.receiptOutcome === 'rejected' ? 'alert' : 'status'}
                      className={`whitespace-pre-line rounded-xl border p-3.5 text-start text-xs leading-5 ${
                        confirmation.bookingStatus === 'confirmed'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                          : confirmation.receiptOutcome === 'rejected'
                            ? 'border-rose-200 bg-rose-50 text-rose-950'
                            : 'border-amber-200 bg-amber-50 text-amber-950'
                      }`}
                    >
                      <p className="font-medium">{confirmation.verificationMessage}</p>
                    </div>
                  )}

                  {(confirmation.paymentShareUrl || confirmation.paymentShareToken) &&
                    confirmation.depositStatus !== 'verified' && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-start text-xs">
                        <p className="flex items-center gap-1.5 font-semibold text-amber-950">
                          <CreditCard size={14} className="shrink-0" />
                          <span>{lang === 'ar' ? 'رابط دفع مباشر ومشاركة (مثلاً للعريس):' : 'Shareable payer link (e.g. Groom):'}</span>
                        </p>
                        <p className="mt-1.5 break-all rounded-lg bg-white p-2 font-mono text-[11px] text-stone-800" dir="ltr">
                          {confirmation.paymentShareUrl?.startsWith('http')
                            ? confirmation.paymentShareUrl
                            : `${typeof window !== 'undefined' ? window.location.origin : 'https://www.zahya.tech'}/pay/${confirmation.paymentShareToken}`}
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const link = confirmation.paymentShareUrl?.startsWith('http')
                                ? confirmation.paymentShareUrl
                                : `${typeof window !== 'undefined' ? window.location.origin : 'https://www.zahya.tech'}/pay/${confirmation.paymentShareToken}`;
                              copyPaymentValue('paylink', link);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#271d1a] px-3 py-1.5 font-medium text-white"
                          >
                            <Copy size={11} />
                            {copiedHandle === 'paylink'
                              ? lang === 'ar' ? 'تم النسخ' : 'Copied'
                              : lang === 'ar' ? 'نسخ رابط الدفع' : 'Copy pay link'}
                          </button>
                          <a
                            href="/tg/wedding"
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 font-medium text-[#8b1e2b]"
                          >
                            <Heart size={12} strokeWidth={1.75} /> {lang === 'ar' ? 'منصة الزفاف' : 'Wedding planner'}
                          </a>
                        </div>
                      </div>
                    )}

                  {/* ALWAYS Show QR Code right in Checkout Confirmation */}
                  {confirmation.qrDataUrl && (
                    <div className={`rounded-xl border p-4 ${
                      confirmation.bookingStatus === 'confirmed'
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-amber-200 bg-paper'
                    }`}>
                      <p className="text-xs font-semibold text-stone-900">
                        {confirmation.bookingStatus === 'confirmed' ? t.qrReadyHeading : t.qrPendingHeading}
                      </p>
                      <p className="mt-1 text-[11px] text-stone-600">
                        {confirmation.bookingStatus === 'confirmed' ? t.qrReadyHint : t.qrPendingHint}
                      </p>
                      <img
                        src={confirmation.qrDataUrl}
                        alt="Booking QR pass"
                        width={200}
                        height={200}
                        className="mx-auto mt-3 rounded-xl border border-stone-200 bg-white p-2"
                      />
                      {confirmation.qrPassUrl && (
                        <a
                          href={confirmation.qrPassUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-3 inline-flex text-xs font-medium text-[var(--accent)] underline underline-offset-4"
                        >
                          {t.openFullPass}
                        </a>
                      )}
                    </div>
                  )}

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
                        className="w-full rounded-[10px] border border-stone-300 bg-white py-3 text-xs font-medium text-stone-900 transition-colors hover:bg-stone-50 disabled:opacity-50"
                      >
                        {replacingReceipt
                          ? t.checkingReplacement
                          : confirmation.receiptOutcome === 'rejected' || confirmation.receiptOutcome === 'unverified'
                            ? t.reuploadClearer
                            : t.uploadReceiptOptional}
                      </button>
                      {replacementError && (
                        <p role="alert" className="mt-2 text-xs text-rose-700">{replacementError}</p>
                      )}
                    </div>
                  )}

                  <div className="space-y-2 rounded-xl bg-stone-50 p-4 text-start text-xs tabular-nums">
                    <p className="flex justify-between">
                      <span className="text-stone-500">{t.whenLabel}</span>
                      <bdi dir="ltr" className="font-semibold">
                        {confirmation.bookingDate} · {confirmation.startTime}–{confirmation.endTime}
                      </bdi>
                    </p>
                    {confirmation.specialistName && (
                      <p className="flex justify-between">
                        <span className="text-stone-500">{t.specialistLabel}</span>
                        <span className="font-semibold">{confirmation.specialistName}</span>
                      </p>
                    )}
                    <p className="flex justify-between">
                      <span className="text-stone-500">{t.total}</span>
                      <span className="font-semibold">{formatCurrency(confirmation.totalPrice, confirmation.currency || activeCurrency)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-stone-500">{t.depositLabel}</span>
                      <span className="font-semibold">{formatCurrency(confirmation.depositRequired, confirmation.currency || activeCurrency)}</span>
                    </p>
                    <p className="flex justify-between border-t border-stone-200 pt-2 font-semibold">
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
                        className="w-full rounded-[10px] bg-[#271d1a] py-3 text-xs font-medium text-white"
                      >
                        {t.messageOnWhatsApp}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={resetBookingFlow}
                      className="text-xs font-medium text-stone-500 underline underline-offset-4"
                    >
                      {t.bookAnother}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-stone-200 bg-white p-4">
                    <h2 className="font-display text-xl">{t.summaryPayment}</h2>
                    <div className="mt-3 space-y-2 text-xs tabular-nums">
                      <p className="flex justify-between gap-3">
                        <span className="text-stone-500">{t.servicesLabel}</span>
                        <span className="text-end font-semibold">{activeQuote.configuredTitlesSummary}</span>
                      </p>
                      <p className="flex justify-between gap-3">
                        <span className="text-stone-500">{t.whenLabel}</span>
                        <bdi dir="ltr" className="font-semibold">
                          {date} · {selectedSlot ? `${selectedSlot.startTime}–${selectedSlot.endTime}` : selectedTime} ({formatDurationLabel(activeQuote.totalDurationMinutes)})
                        </bdi>
                      </p>
                      <p className="flex justify-between gap-3">
                        <span className="text-stone-500">{t.specialistLabel}</span>
                        <span className="font-semibold">{chosenSpecialist?.name ?? t.anyAvailable}</span>
                      </p>
                      {activeQuote.onSiteFee > 0 && (
                        <p className="flex justify-between gap-3 text-stone-600">
                          <span>{t.onSiteFeeLabel}</span>
                          <span className="font-semibold">{formatCurrency(activeQuote.onSiteFee, activeCurrency)}</span>
                        </p>
                      )}
                      {activeQuote.distanceFeeTbd && (
                        <p className="flex items-start gap-1.5 rounded-xl bg-amber-50 p-2 text-[11px] font-medium text-amber-900">
                          <AlertCircle size={12} className="mt-0.5 shrink-0" /> <span>{t.onSiteFeeTbdNote}</span>
                        </p>
                      )}
                      <p className="flex justify-between gap-3 border-t border-stone-100 pt-2">
                        <span className="text-stone-500">{t.subtotal}</span>
                        <span className="font-semibold">
                          {activeQuote.hasEstimatedRange && activeQuote.maxTotalPrice > activeQuote.totalPrice
                            ? `${formatCurrency(activeQuote.totalPrice, activeCurrency)} – ${formatCurrency(activeQuote.maxTotalPrice, activeCurrency)}`
                            : `${activeQuote.hasEstimatedRange ? `${t.startingFromWord} ` : ''}${formatCurrency(activeQuote.totalPrice, activeCurrency)}`}
                        </span>
                      </p>
                      {activeQuote.hasEstimatedRange && (
                        <p className="text-[11px] text-stone-500">* {t.estimatedPriceNote}</p>
                      )}
                      <p className="flex justify-between gap-3 text-[var(--accent)]">
                        <span className="font-medium">{t.depositDueNow}</span>
                        <span className="font-semibold">{formatCurrency(activeQuote.depositRequired, activeCurrency)}</span>
                      </p>
                      <p className="flex justify-between gap-3 font-semibold text-stone-900">
                        <span>{t.dueAtStudio}</span>
                        <span>{formatCurrency(activeQuote.balanceDue, activeCurrency)}</span>
                      </p>
                    </div>
                  </div>

                  {activeQuote.depositRequired > 0 ? (
                    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
                      {(provider.instapayHandle || provider.vodafoneCashNumber || provider.bankakAccount) && (
                        <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                          <p className="font-semibold tabular-nums">{t.payUsingHeader} ({formatCurrency(activeQuote.depositRequired, activeCurrency)})</p>
                          {provider.instapayHandle && (
                            <div className="flex items-center justify-between gap-2">
                              <span>InstaPay: <b dir="ltr">{provider.instapayHandle}</b></span>
                              <button
                                type="button"
                                onClick={() => copyPaymentValue('instapay', provider.instapayHandle!)}
                                className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium"
                              >
                                <Copy size={11} /> {copiedHandle === 'instapay' ? t.copied : t.copy}
                              </button>
                            </div>
                          )}
                          {provider.vodafoneCashNumber && (
                            <div className="flex items-center justify-between gap-2">
                              <span>Vodafone Cash: <b dir="ltr">{provider.vodafoneCashNumber}</b></span>
                              <button
                                type="button"
                                onClick={() => copyPaymentValue('vfcash', provider.vodafoneCashNumber!)}
                                className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium"
                              >
                                <Copy size={11} /> {copiedHandle === 'vfcash' ? t.copied : t.copy}
                              </button>
                            </div>
                          )}
                          {provider.bankakAccount && (
                            <div className="flex items-center justify-between gap-2">
                              <span>Bankak: <b dir="ltr">{provider.bankakAccount}</b></span>
                              <button
                                type="button"
                                onClick={() => copyPaymentValue('bankak', provider.bankakAccount!)}
                                className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium"
                              >
                                <Copy size={11} /> {copiedHandle === 'bankak' ? t.copied : t.copy}
                              </button>
                            </div>
                          )}
                          {storeCfg.paymentNote && (
                            <p className="mt-2 flex items-start gap-1.5 whitespace-pre-line rounded-lg bg-white/80 p-2 text-[11px] font-medium text-amber-900">
                              <AlertCircle size={12} className="mt-0.5 shrink-0" /> <span>{storeCfg.paymentNote}</span>
                            </p>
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
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 bg-stone-50 py-4 text-xs font-medium text-stone-700 transition-colors hover:border-[var(--accent)]"
                        >
                          <Upload size={16} />
                          {receiptFile ? `${t.selectedFilePrefix} ${receiptFile.name}` : t.uploadReceiptBtn}
                        </button>
                        {receiptFile && (
                          <button
                            type="button"
                            onClick={() => {
                              setReceiptFile(null);
                              if (receiptInputRef.current) receiptInputRef.current.value = '';
                            }}
                            className="mt-1.5 text-[11px] font-medium text-stone-500 underline"
                          >
                            {t.removeFile}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs leading-5 text-emerald-950">
                      <p className="font-semibold">{t.freeBookingBannerTitle}</p>
                      <p className="mt-1">{t.freeBookingBannerText}</p>
                    </div>
                  )}

                  {busy && progressStep && (
                    <BookingProgressPanel step={progressStep} slow={slowRequest} hasReceipt={Boolean(receiptFile)} lang={lang} />
                  )}

                  <button
                    type="button"
                    disabled={busy || submissionUncertain}
                    onClick={() => void submitBooking()}
                    className="w-full rounded-[10px] bg-[var(--accent)] py-3.5 text-sm font-medium text-white transition-colors hover:brightness-95 disabled:opacity-50"
                  >
                    {submissionUncertain
                      ? t.contactStudioBeforeRetry
                      : busy
                        ? t.processingBooking
                        : activeQuote.depositRequired === 0
                          ? t.confirmAppointment
                          : receiptFile
                            ? t.submitVerifyReceipt
                            : t.holdSlotUploadLater}
                  </button>
                </>
              )}
            </section>
          )}
        </>
      ) : (
        <section className="mx-4 mt-4 space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="font-display text-2xl">
            {mode === 'edit' ? t.rescheduleTitle : t.cancelTitle}
          </h2>
          {bookings.length === 0 && (
            <p className="text-sm text-stone-600">{t.noUpcomingBookings}</p>
          )}
          {bookings.map((booking) => (
            <article key={booking.$id} className="rounded-xl border border-stone-200 p-4">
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
                  <span className="font-semibold">{booking.serviceTitle || services.find((entry) => entry.$id === booking.serviceId)?.title || t.servicesLabel}</span>
                  <span className="mt-1 block text-xs text-stone-600 tabular-nums">
                    <bdi dir="ltr">{booking.bookingDate} · {booking.startTime}–{booking.endTime}</bdi> · {booking.bookingStatus}
                  </span>
                </span>
              </label>
            </article>
          ))}
          {mode === 'edit' && selectedBooking && (
            <>
              <label className="block text-sm font-medium">
                {t.newDate}
                <input
                  type="date"
                  min={getLocalDateString(new Date())}
                  value={manageDate}
                  onChange={(event) => {
                    setManageDate(event.target.value);
                    setManageTime('');
                  }}
                  className="mt-2 w-full rounded-[10px] border p-3 tabular-nums"
                />
              </label>
              <label className="block text-sm font-medium">
                {t.availableTimes}
                <select
                  value={manageTime}
                  onChange={(event) => setManageTime(event.target.value)}
                  className="mt-2 w-full rounded-[10px] border p-3 tabular-nums"
                >
                  <option value="">{t.chooseSlot}</option>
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
                className="w-full rounded-[10px] bg-ink p-3 font-medium text-white disabled:opacity-50"
              >
                {t.saveNewTime}
              </button>
            </>
          )}
          {mode === 'cancel' && selectedBooking && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void submitManage({ action: 'cancel', bookingId: selectedBooking })}
              className="w-full rounded-[10px] bg-rose-800 p-3 font-medium text-white disabled:opacity-50"
            >
              {t.cancelBookingBtn}
            </button>
          )}
        </section>
      )}

      {/* Sticky Summary Bar on Catalog Step */}
      {mode === 'book' && step === 'catalog' && selectedServices.length >= 1 && activeQuote && !detailService && !showComparison && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-paper/95 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
            <div className="min-w-0 tabular-nums">
              <p className="text-xs font-semibold text-stone-900">
                {t.serviceWord(selectedServices.length)} · {formatDurationLabel(activeQuote.totalDurationMinutes)}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-stone-600">
                {t.subtotal} <b>{formatCurrency(activeQuote.totalPrice, activeCurrency)}</b> · {t.depositLabel}{' '}
                <b>{formatCurrency(activeQuote.depositRequired, activeCurrency)}</b>
                {activeQuote.balanceDue > 0 ? ` · ${t.dueAtStudio} ${formatCurrency(activeQuote.balanceDue, activeCurrency)}` : ''}
              </p>
            </div>
            {!hasTelegramSdk && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('select');
                  setStep('step1');
                }}
                className="shrink-0 rounded-[10px] bg-[var(--accent)] px-5 py-2.5 text-xs font-medium text-white transition-colors hover:brightness-95"
              >
                {t.continueBtn}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Details Sheet */}
      {detailService && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label={t.close}
            onClick={() => setDetailService(null)}
            className="absolute inset-0"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={detailService.title}
            className="relative z-10 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-stone-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_20px_50px_rgba(33,28,26,0.16)] sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-stone-500">
                  {localizedCategory(detailService.category, lang)}
                </p>
                <h2 className="mt-1 font-display text-2xl">{detailService.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailService(null)}
                aria-label={t.close}
                className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"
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
                className="mt-3 max-h-48 w-full rounded-xl object-cover"
              />
            )}
            <p className="mt-3 whitespace-pre-line text-sm leading-6 text-stone-600">
              {detailService.description || t.personalizedFallback}
            </p>
            <div className="mt-4 space-y-1.5 rounded-xl bg-stone-50 p-3.5 text-xs tabular-nums">
              <p className="flex justify-between">
                <span className="text-stone-500">{t.durationWord}</span>
                <b>
                  {formatDurationLabel(detailService.durationMinutes)}
                  {detailService.bufferMinutes > 0 ? ` (+${detailService.bufferMinutes}m ${t.prepWord})` : ''}
                </b>
              </p>
              {(() => {
                const depositLines = serviceDepositLines(provider, detailService);
                return servicePriceLines(provider, detailService).map((line, idx) => {
                  const dep = depositLines[idx]?.amount ?? depositLines[0]?.amount ?? 0;
                  return (
                    <p key={line.currency} className="flex justify-between">
                      <span className="text-stone-500">{line.currency}</span>
                      <b>
                        {formatCurrency(line.amount, line.currency)} ({t.depositLabel} {formatCurrency(dep, line.currency)})
                      </b>
                    </p>
                  );
                });
              })()}
            </div>

            <div className="mt-3 space-y-3">
              <ServiceAddonsOverview
                service={detailService}
                currency={currency}
                t={t}
              />
              <ServiceNoticesPanel
                services={[detailService]}
                storeConfigRaw={provider.storeConfig}
                currency={currency}
                t={t}
                showDescriptions={false}
                includePaymentNote
              />
              {(() => {
                const previewChecks = extractServiceCheckboxes([detailService], {
                  returnPrefix: t.rentalReturnLabel,
                  collateralLabel: t.collateralRequiredLabel,
                });
                const previewQuestions = parseServiceConfig(detailService.serviceConfig).intakeQuestions;
                if (previewChecks.length === 0 && previewQuestions.length === 0) return null;
                return (
                  <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 text-xs">
                    <p className="font-semibold text-stone-900">{t.requiredChecklistTitle}</p>
                    {previewChecks.map((chk) => (
                      <p key={chk.id} className="flex items-start gap-1.5 text-stone-700"><Check size={12} className="mt-0.5 shrink-0 text-emerald-700" /> <span>{chk.text}</span></p>
                    ))}
                    {previewQuestions.map((q) => (
                      <p key={q} className="flex items-start gap-1.5 text-stone-600"><HelpCircle size={12} className="mt-0.5 shrink-0 text-stone-500" /> <span>{q}</span></p>
                    ))}
                  </div>
                );
              })()}
            </div>
            <button
              type="button"
              onClick={() => {
                toggleService(detailService);
                setDetailService(null);
              }}
              className="mt-4 w-full rounded-[10px] bg-[var(--accent)] py-3 text-sm font-medium text-white"
            >
              {selectedIds.includes(detailService.$id) ? t.removeFromSelection : t.selectThisService}
            </button>
          </section>
        </div>
      )}

      {/* Comparison Sheet */}
      {showComparison && comparedServices.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label={t.close}
            onClick={() => setShowComparison(false)}
            className="absolute inset-0"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={t.compareTitle}
            className="relative z-10 w-full max-w-lg rounded-t-2xl border border-stone-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_20px_50px_rgba(33,28,26,0.16)] sm:rounded-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl">{t.compareTitle}</h2>
              <button
                type="button"
                onClick={() => setShowComparison(false)}
                aria-label={t.close}
                className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"
              >
                <X size={18} />
              </button>
            </div>
            {comparedServices.length < 2 ? (
              <p className="mt-3 text-sm text-stone-600">{t.compareNeedTwo}</p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200">
                <table className="min-w-full text-start text-xs tabular-nums">
                  <thead>
                    <tr className="bg-stone-50">
                      <th className="p-2.5 text-stone-500">{t.compareFeature}</th>
                      {comparedServices.map((entry) => (
                        <th key={entry.$id} className="min-w-28 p-2.5 font-semibold text-stone-900">
                          {entry.title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">{t.compareDuration}</th>
                      {comparedServices.map((entry) => (
                        <td key={entry.$id} className="p-2.5">{formatDurationLabel(entry.durationMinutes)}</td>
                      ))}
                    </tr>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">{t.compareFullPrice}</th>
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
                      <th className="p-2.5 font-medium text-stone-500">{t.compareDeposit}</th>
                      {comparedServices.map((entry) => (
                        <td key={entry.$id} className="p-2.5">
                          {serviceDepositLines(provider, entry).map((line) => (
                            <span key={line.currency} className="block">
                              {formatCurrency(line.amount, line.currency)}
                            </span>
                          ))}
                        </td>
                      ))}
                    </tr>
                    <tr className="border-t">
                      <th className="p-2.5 font-medium text-stone-500">{t.compareSelect}</th>
                      {comparedServices.map((entry) => {
                        const isPicked = selectedIds.includes(entry.$id);
                        return (
                          <td key={entry.$id} className="p-2.5">
                            <button
                              type="button"
                              onClick={() => toggleService(entry)}
                              className={`rounded-lg px-3 py-1 text-xs font-medium ${
                                isPicked ? 'bg-[var(--accent)] text-white' : 'bg-stone-900 text-white'
                              }`}
                            >
                              {isPicked ? t.selected : t.addWord}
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
