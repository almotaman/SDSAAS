'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent, KeyboardEvent } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Channel } from 'appwrite';
import { AlertCircle, ArrowDown, ArrowUp, Banknote, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Copy, Download, Eye, EyeOff, Globe, Heart, HelpCircle, Home, Images, Link2, LoaderCircle, MessageCircle, Pencil, Phone, Pin, Plus, QrCode, ReceiptText, Scissors, Star, Store, Trash2, Upload, X } from 'lucide-react';
import {
  ElasticScrollContainer,
  EmptyStateTransition,
  HoldToConfirmButton,
  ParticleBurstLayer,
  SelectionFloatingToolbar,
  SkeletonBlock,
  SwipeActionRow,
  ThemeToggle,
  useParticleBurst,
  type SwipeActionItem,
} from '@/components/MotionPrimitives';
import { getAppwriteServices } from '@/lib/appwrite';
import { AdminRequestError, adminFetch, createAdminJwt, isAdminSessionExpired, signOutAdmin } from '@/lib/adminClient';
import { classifyReceiptOutcome, resolveReceiptCurrency } from '@/lib/adminReceipts';
import { optimizeUploadImage } from '@/lib/optimizeUploadImage';
import {
  hasDisjointPortfolioCurrencies,
  parsePortfolioServiceIds,
  resolvePortfolioLinkedServices,
} from '@/lib/portfolioLinks';
import { categoryLabel, resolveProviderCategories } from '@/lib/categories';
import { formatConfiguredDepositPrice, formatConfiguredServiceAllPrices, formatCurrency } from '@/lib/currencyPricing';
import { notifyZahyaLiveSync } from '@/lib/liveSync';
import { formatDurationLabel, parseBookingNotes } from '@/lib/multiServiceBooking';
import {
  BUSINESS_VERTICALS,
  parseServiceConfig,
  parseStoreConfig,
  serializeStoreConfig,
  type BusinessVertical,
  type OnSiteFeeMode,
} from '@/lib/storefrontConfig';
import { readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import {
  WEDDING_STAGES,
  isProviderActiveOnWedding,
  parseWeddingCategories,
  type WeddingStageKey,
} from '@/lib/wedding';
import type { Booking, BookingStatus, PortfolioItem, Provider, Service } from '@/types/booking';
import { getProviderAccessState } from '@/lib/subscription';

const AdminBilling = dynamic(() => import('@/components/AdminBillingV2'), { ssr: false });
const AdminBookingShareLinkButton = dynamic(() => import('@/components/AdminBookingShareLinkButton'), { ssr: false });
const AdminServiceEditor = dynamic(() => import('@/components/AdminServiceEditor'), { ssr: false });
const BookingQrScanner = dynamic(() => import('@/components/BookingQrScanner'), { ssr: false });
const AdminTeam = dynamic(() => import('@/components/AdminTeam'), { ssr: false });
const AdminReceipts = dynamic(() => import('@/components/AdminReceipts'), { ssr: false });
const AdminTelegramBotSettings = dynamic(() => import('@/components/AdminTelegramBotSettings'), { ssr: false });
const AdminInstagramConnect = dynamic(() => import('@/components/AdminInstagramConnect'), { ssr: false });

type AdminTab = 'bookings' | 'receipts' | 'services' | 'portfolio' | 'settings' | 'billing' | 'team';
interface AdminUser { $id: string; email: string; name: string }
interface DashboardState {
  user: AdminUser;
  provider: Provider;
  bookings: Booking[];
  services: Service[];
  portfolio: PortfolioItem[];
}

const DAYS = [
  ['sunday', 'Sun'],
  ['monday', 'Mon'],
  ['tuesday', 'Tue'],
  ['wednesday', 'Wed'],
  ['thursday', 'Thu'],
  ['friday', 'Fri'],
  ['saturday', 'Sat'],
] as const;
function isDaySelected(workingDays: string[], day: string, index: number): boolean {
  return workingDays.some((value) => {
    const normalized = value.trim().toLowerCase();
    return normalized === day || normalized === day.slice(0, 3) || normalized === String(index);
  });
}
function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return 'We could not save that. Please try again.';
  const message = error.message;
  if (message.startsWith('Unauthorized:')) return 'This account is not linked to a business. Please use the right account or ask for help.';
  if (message.includes('More than one business')) return 'This account has more than one business linked. Please ask for help.';
  if (message.includes('does not belong') || message.includes('Choose one of your')) return 'Please choose one of your own items.';
  if (message.includes('Choose') || message.includes('Enter') || message.includes('must be')) return message;
  return 'We could not save that. Please try again.';
}

function dateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function cairoTodayString(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: 'year' | 'month' | 'day') => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function localDate(date: string): Date {
  return new Date(`${date}T12:00:00`);
}

function shiftDate(date: string, days: number): string {
  const shifted = localDate(date);
  shifted.setDate(shifted.getDate() + days);
  return dateString(shifted);
}

function weekStart(date: string): string {
  const start = localDate(date);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return dateString(start);
}

function dateLabel(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en', options).format(localDate(date));
}

function isTerminalBooking(booking: Booking): boolean {
  return booking.bookingStatus === 'completed' || booking.bookingStatus === 'cancelled' || booking.bookingStatus === 'expired';
}

function bookingColors(booking: Booking): string {
  if (booking.bookingStatus === 'checked_in' || booking.qrStatus === 'used') return 'border-teal-300 bg-teal-50 text-teal-950 hover:bg-teal-100';
  if (booking.bookingStatus === 'confirmed') return 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100';
  if (booking.depositStatus === 'pending_review') return 'border-blue-300 bg-blue-50 text-blue-950 hover:bg-blue-100';
  return 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100';
}

function bookingStatusLabel(booking: Booking): string {
  if (booking.bookingStatus === 'checked_in' || booking.qrStatus === 'used') return 'Checked In';
  if (booking.bookingStatus === 'confirmed') return 'Confirmed';
  if (booking.depositStatus === 'pending_review') return 'Check Receipt';
  return 'Waiting for Deposit';
}

function durationLabel(minutes: number): string {
  if (minutes >= 480) return 'Full Day (8 hours)';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours && remainder) return `${hours} hr ${remainder} min`;
  if (hours) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return `${minutes} mins`;
}

function formatClockTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

function timeOptions(): string[] {
  return Array.from({ length: 96 }, (_, index) => {
    const minutes = index * 15;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  });
}
const CLOCK_TIMES = timeOptions();

async function loadAdminData(): Promise<DashboardState> {
  const [session, bookingResult, serviceResult, portfolioResult] = await Promise.all([
    adminFetch<{ user: AdminUser; provider: Provider }>('/api/admin/session/', { cache: 'no-store' }),
    adminFetch<{ bookings: Booking[] }>('/api/admin/bookings/', { cache: 'no-store' }),
    adminFetch<{ services: Service[] }>('/api/admin/services/', { cache: 'no-store' }),
    adminFetch<{ portfolio: PortfolioItem[] }>('/api/admin/portfolio/', { cache: 'no-store' }),
  ]);
  return {
    user: session.user,
    provider: session.provider,
    bookings: bookingResult.bookings,
    services: serviceResult.services,
    portfolio: portfolioResult.portfolio,
  };
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [lang, setLang] = useState<UiLang>('ar');
  const [data, setData] = useState<DashboardState | null>(null);
  const [tab, setTab] = useState<AdminTab>('bookings');
  const [serviceEditorOpen, setServiceEditorOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [editingPortfolioId, setEditingPortfolioId] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [storeType, setStoreType] = useState<BusinessVertical>('general');
  const [customCategory, setCustomCategory] = useState('');
  const [settingsWeddingTags, setSettingsWeddingTags] = useState<WeddingStageKey[]>([]);
  const [savingSettingsWedding, setSavingSettingsWedding] = useState(false);
  const [quickServiceCategoryInput, setQuickServiceCategoryInput] = useState('');
  const [offersHome, setOffersHome] = useState(false);
  const [onSiteFeeMode, setOnSiteFeeMode] = useState<OnSiteFeeMode>('none');
  const [onSiteFeeAmount, setOnSiteFeeAmount] = useState<number>(0);
  const [paymentNote, setPaymentNote] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [workingDays, setWorkingDays] = useState<string[] | null>(null);
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('21:00');
  const [is24Hours, setIs24Hours] = useState(false);
  const [calendarView, setCalendarView] = useState<'day' | 'week'>('week');
  const [calendarDate, setCalendarDate] = useState(cairoTodayString);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupDismissed, setSetupDismissed] = useState(true);
  const [updatingBookingId, setUpdatingBookingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [settingsSaveState, setSettingsSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [settingsSaveError, setSettingsSaveError] = useState('');
  const settingsSavedTimeout = useRef<number | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ bookingId: string; url: string; label: string; isImage: boolean } | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const receiptObjectUrl = useRef<string | null>(null);
  const logoFileInput = useRef<HTMLInputElement | null>(null);
  const dataRef = useRef<DashboardState | null>(null);
  dataRef.current = data;
  const scheduleRefreshRunning = useRef(false);
  const subscriptionRefreshRunning = useRef(false);

  useEffect(() => {
    setLang(readSavedUiLang());
    setSetupDismissed(localStorage.getItem('zahya-setup-dismissed') === '1');
    const url = new URL(window.location.href);
    const reqTab = url.searchParams.get('tab');
    const igConnected = url.searchParams.get('ig_connected');
    const igUser = url.searchParams.get('ig_user');
    const igError = url.searchParams.get('ig_error');
    if (reqTab === 'settings') setTab('settings');
    if (igConnected === '1') {
      setNotice(igUser ? `Instagram connected: @${igUser}` : 'Instagram connected');
    } else if (igError) {
      setError(
        igError === 'account_in_use'
          ? 'This Instagram account is already connected to another business.'
          : igError === 'denied'
            ? 'Instagram connection was cancelled.'
            : 'Could not complete Instagram connection. Please try again.',
      );
    }
    if (reqTab || igConnected || igError || igUser) {
      window.history.replaceState({}, '', '/admin');
    }
  }, []);

  function toggleLang() {
    const next: UiLang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  useEffect(() => {
    if (!notice && (!error || !data)) return;
    const timeout = window.setTimeout(() => {
      setNotice('');
      setError('');
    }, 5000);
    return () => window.clearTimeout(timeout);
  }, [notice, error, data]);

  useEffect(() => () => {
    if (settingsSavedTimeout.current) window.clearTimeout(settingsSavedTimeout.current);
  }, []);

  const refresh = useCallback(async () => {
    setError('');
    try {
      setData(await loadAdminData());
    } catch (loadError) {
      setError(messageOf(loadError));
      if ((loadError instanceof AdminRequestError && loadError.status === 401) || isAdminSessionExpired(loadError)) {
        router.replace('/admin/login/');
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  const refreshScheduleSilently = useCallback(async () => {
    if (scheduleRefreshRunning.current) return;
    scheduleRefreshRunning.current = true;
    try {
      const result = await adminFetch<{ bookings: Booking[] }>('/api/admin/bookings/', { cache: 'no-store' });
      const latestBookings = result.bookings;
      const previousBookings = dataRef.current?.bookings ?? [];
      const previousActiveCount = previousBookings.filter((booking) => !isTerminalBooking(booking)).length;
      const latestActiveCount = latestBookings.filter((booking) => !isTerminalBooking(booking)).length;
      if (latestActiveCount > previousActiveCount) setNotice('New booking received!');
      setData((current) => current ? { ...current, bookings: latestBookings } : current);
      setSelectedBooking((current) => current
        ? latestBookings.find((booking) => booking.$id === current.$id) ?? null
        : null);
    } catch (requestError) {
      if ((requestError instanceof AdminRequestError && requestError.status === 401) || isAdminSessionExpired(requestError)) {
        router.replace('/admin/login/');
        return;
      }
      setError('The schedule could not refresh. We will try again shortly.');
    } finally {
      scheduleRefreshRunning.current = false;
    }
  }, [router]);

  const refreshSubscriptionSilently = useCallback(async () => {
    if (subscriptionRefreshRunning.current || !dataRef.current) return;
    subscriptionRefreshRunning.current = true;
    try {
      const result = await adminFetch<{ provider: Provider }>('/api/admin/session/', { cache: 'no-store' });
      setData((current) => current && current.provider.$id === result.provider.$id ? {
        ...current,
        provider: {
          ...current.provider,
          subscriptionStatus: result.provider.subscriptionStatus,
          currentPeriodEnd: result.provider.currentPeriodEnd,
          trialEndsAt: result.provider.trialEndsAt,
          renewalSubmittedAt: result.provider.renewalSubmittedAt,
          renewalPlan: result.provider.renewalPlan,
          renewalReceiptUrl: result.provider.renewalReceiptUrl,
          $updatedAt: result.provider.$updatedAt,
        },
      } : current);
    } catch (requestError) {
      if ((requestError instanceof AdminRequestError && requestError.status === 401) || isAdminSessionExpired(requestError)) {
        router.replace('/admin/login/');
      }
    } finally {
      subscriptionRefreshRunning.current = false;
    }
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!data) return;
    let active = true;
    let unsubscribe = () => {};
    let unsubscribeProvider = () => {};
    let unsubscribePayments = () => {};
    let bc: BroadcastChannel | null = null;
    try {
      const { client, databaseId } = getAppwriteServices();
      unsubscribe = client.subscribe(
        Channel.tablesdb(databaseId).table('bookings').row(),
        () => {
          if (active) void refreshScheduleSilently();
        },
      );
    } catch (realtimeError) {
      // The periodic no-store refresh below remains the fallback if Realtime is unavailable.
      console.warn('Bookings Realtime subscription could not be opened; using schedule polling.', realtimeError);
    }
    try {
      const { client, databaseId } = getAppwriteServices();
      unsubscribeProvider = client.subscribe(
        Channel.tablesdb(databaseId).table('providers').row(data.provider.$id),
        () => {
          if (active) void refreshSubscriptionSilently();
        },
      );
      unsubscribePayments = client.subscribe(
        Channel.tablesdb(databaseId).table('subscription_payments').row(),
        () => {
          if (active) void refreshSubscriptionSilently();
        },
      );
    } catch (realtimeError) {
      console.warn('Provider Realtime subscription could not be opened; using subscription polling.', realtimeError);
    }
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('zahya-live-sync');
        bc.onmessage = (event: MessageEvent<{ topics?: unknown }>) => {
          const topics = Array.isArray(event.data?.topics) ? event.data.topics : [];
          if (active && (topics.includes('providers') || topics.includes('subscription_payments') || topics.includes('platform_settings'))) {
            void refreshSubscriptionSilently();
          }
        };
      } catch {
        bc = null;
      }
    }
    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void refreshScheduleSilently();
        void refreshSubscriptionSilently();
      }
    }, 15_000);
    const refreshWhenVisible = () => {
      if (!document.hidden) {
        void refreshScheduleSilently();
        void refreshSubscriptionSilently();
      }
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      unsubscribe();
      unsubscribeProvider();
      unsubscribePayments();
      bc?.close();
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [data?.provider.$id, refreshScheduleSilently, refreshSubscriptionSilently]);

  useEffect(() => {
    if (!data?.provider) return;
    setBusinessName(data.provider.name);
    setWorkingDays(data.provider.workingDays);
    setOpenTime(data.provider.openTime ?? '09:00');
    setCloseTime(data.provider.closeTime ?? '21:00');
    setIs24Hours(data.provider.is24Hours ?? false);
    setOffersHome(Boolean(data.provider.offersHomeService));
    const parsedStore = parseStoreConfig(data.provider.storeConfig);
    setStoreType(parsedStore.businessType);
    setCustomCategory(parsedStore.customCategory ?? '');
    setSettingsWeddingTags(parseWeddingCategories(data.provider.weddingCategories));
    setOnSiteFeeMode(parsedStore.onSiteFeeMode);
    setOnSiteFeeAmount(parsedStore.onSiteFeeAmount);
    setPaymentNote(parsedStore.paymentNote);
  }, [
    data?.provider.name,
    data?.provider.workingDays,
    data?.provider.openTime,
    data?.provider.closeTime,
    data?.provider.is24Hours,
    data?.provider.offersHomeService,
    data?.provider.storeConfig,
    data?.provider.weddingCategories,
  ]);

  useEffect(() => {
    const booking = selectedBooking;
    if (!booking || !booking.depositReceiptUrl) {
      setReceiptPreview(null);
      setReceiptLoading(false);
      setReceiptError('');
      return;
    }
    const bookingId = booking.$id;
    const clientName = booking.clientName;

    let active = true;
    setReceiptPreview(null);
    setReceiptError('');
    setReceiptLoading(true);

    async function loadReceipt() {
      try {
        const jwt = await createAdminJwt();
        const response = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/receipt/`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${jwt}` },
        });
        if (!response.ok) {
          const result = (await response.json()) as { error?: string };
          throw new Error(result.error ?? 'Could not load this deposit receipt.');
        }

        const blob = await response.blob();
        const isImage = blob.type.startsWith('image/');
        if (!isImage && blob.type !== 'application/pdf') {
          throw new Error('This receipt is not a supported image or PDF.');
        }

        const url = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        if (receiptObjectUrl.current) URL.revokeObjectURL(receiptObjectUrl.current);
        receiptObjectUrl.current = url;
        setReceiptPreview({
          bookingId,
          url,
          label: `${clientName} deposit receipt`,
          isImage,
        });
      } catch (loadError) {
        if (active) setReceiptError(messageOf(loadError));
      } finally {
        if (active) setReceiptLoading(false);
      }
    }

    void loadReceipt();
    return () => {
      active = false;
      if (receiptObjectUrl.current) {
        URL.revokeObjectURL(receiptObjectUrl.current);
        receiptObjectUrl.current = null;
      }
    };
  }, [selectedBooking?.$id, selectedBooking?.depositReceiptUrl, selectedBooking?.clientName]);

  async function logout() {
    try {
      await signOutAdmin();
      router.replace('/admin/login/');
    } catch (signOutError) {
      setError(messageOf(signOutError));
    }
  }

  async function updateBooking(bookingId: string, patch: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>>) {
    setError('');
    setUpdatingBookingId(bookingId);
    try {
      const result = await adminFetch<{ booking?: Booking; deleted?: boolean }>(`/api/admin/bookings/${encodeURIComponent(bookingId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (result.deleted) {
        setData((current) => current
          ? { ...current, bookings: current.bookings.filter((item) => item.$id !== bookingId) }
          : current);
        setSelectedBooking(null);
        setNotice('Saved!');
        return;
      }
      const booking = result.booking;
      if (!booking) throw new Error('We could not update that appointment. Please try again.');
      setData((current) => current
        ? { ...current, bookings: current.bookings.map((item) => item.$id === bookingId ? booking : item) }
        : current);
      if (isTerminalBooking(booking)) {
        setSelectedBooking(null);
      } else {
        setSelectedBooking((current) => current?.$id === bookingId ? booking : current);
      }
      setNotice('Saved!');
    } catch (updateError) {
      setError(messageOf(updateError));
    } finally {
      setUpdatingBookingId('');
    }
  }

  async function updateService(serviceId: string, patch: Partial<Service>) {
    setError('');
    try {
      await adminFetch(`/api/admin/services/${encodeURIComponent(serviceId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setNotice('Saved!');
      await refresh();
    } catch (updateError) {
      setError(messageOf(updateError));
    }
  }

  async function saveCategorySequence(
    categories: string[],
    change?: { renameFrom?: string; renameTo?: string; deleteCategory?: string; addedCategory?: string },
  ): Promise<void> {
    const result = await adminFetch<{ provider: Provider }>('/api/admin/provider/categories/', {
      method: 'PATCH',
      body: JSON.stringify({ categories, ...change }),
    });
    setData((current) => current ? { ...current, provider: result.provider } : current);
    notifyZahyaLiveSync('providers');
    setNotice('Saved!');
    await refresh();
  }

  async function toggleSettingsWeddingStage(tag: WeddingStageKey) {
    const next = settingsWeddingTags.includes(tag)
      ? settingsWeddingTags.filter((item) => item !== tag)
      : [...settingsWeddingTags, tag];
    setSettingsWeddingTags(next);
    setSavingSettingsWedding(true);
    try {
      const result = await adminFetch<{ provider: Provider }>('/api/admin/provider/', {
        method: 'PATCH',
        body: JSON.stringify({ weddingCategories: next.join(',') }),
      });
      setData((current) => (current ? { ...current, provider: result.provider } : current));
      notifyZahyaLiveSync('providers');
      setNotice(isAr ? 'تم حفظ أقسام الزفاف' : 'Wedding categories saved');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSavingSettingsWedding(false);
    }
  }

  async function addServiceCategory(name: string): Promise<string> {
    const category = name.trim();
    if (!category || Array.from(category).length > 64) throw new Error('Enter a category name up to 64 characters long.');
    const current = dataRef.current;
    if (!current) throw new Error('Your business details are not loaded yet. Please try again.');
    const categories = resolveProviderCategories(current.provider, current.services, current.portfolio);
    if (categories.some((entry) => entry.toLocaleLowerCase() === category.toLocaleLowerCase())) {
      throw new Error('That category already exists.');
    }
    await saveCategorySequence([...categories, category], { addedCategory: category });
    return category;
  }

  async function uploadServiceImage(file: File, serviceId?: string): Promise<string> {
    const compressed = await optimizeUploadImage(file);
    const formData = new FormData();
    formData.append('image', compressed, compressed.name);
    if (serviceId) formData.append('serviceId', serviceId);
    const result = await adminFetch<{ imageUrl: string }>('/api/admin/services/image/', {
      method: 'POST',
      body: formData,
    });
    if (!result.imageUrl) throw new Error('We could not upload that photo. Please try again.');
    return result.imageUrl;
  }

  async function uploadPortfolioImage(file: File): Promise<string> {
    const compressed = await optimizeUploadImage(file);
    const formData = new FormData();
    formData.set('image', compressed, compressed.name);
    const result = await adminFetch<{ imageUrl: string }>('/api/admin/portfolio/image/', {
      method: 'POST',
      body: formData,
    });
    if (!result.imageUrl) throw new Error('The photo uploaded, but no image link was returned. Please try again.');
    return result.imageUrl;
  }

  async function saveService(serviceId: string | undefined, formData: FormData) {
    const serviceConfigRaw = String(formData.get('serviceConfig') ?? '').trim();
    const body = {
      title: String(formData.get('title') ?? '').trim(),
      category: String(formData.get('category') ?? ''),
      durationMinutes: Number(formData.get('durationMinutes')),
      bufferMinutes: Number(formData.get('bufferMinutes')),
      fullPrice: Number(formData.get('fullPrice')),
      currencyMode: String(formData.get('currencyMode') ?? 'SDG'),
      priceEgp: Number(formData.get('priceEgp') || 0),
      priceSdg: Number(formData.get('priceSdg') || 0),
      depositAmount: Number(formData.get('depositAmount')),
      imageUrl: String(formData.get('imageUrl') ?? '').trim(),
      description: String(formData.get('description') ?? '').trim(),
      ...(serviceConfigRaw ? { serviceConfig: serviceConfigRaw } : {}),
    };
    try {
      const result = await adminFetch<{ warning?: string }>(
        serviceId ? `/api/admin/services/${encodeURIComponent(serviceId)}/` : '/api/admin/services/',
        { method: serviceId ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      );
      setNotice(result.warning ?? 'Saved!');
      setServiceEditorOpen(false);
      setEditingService(null);
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
    }
  }

  async function deleteService(serviceId: string) {
    try {
      const result = await adminFetch<{ warning?: string }>(
        `/api/admin/services/${encodeURIComponent(serviceId)}/`,
        { method: 'DELETE' },
      );
      setNotice(result.warning ?? 'Saved!');
      await refresh();
    } catch (deleteError) {
      setError(messageOf(deleteError));
    }
  }

  async function addPortfolioItem(formData: FormData) {
    setError('');
    try {
      await adminFetch('/api/admin/portfolio/', { method: 'POST', body: formData });
      notifyZahyaLiveSync('providers');
      setNotice('Saved!');
      await refresh();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'The photo could not be added. Please try again.';
      setError(message);
      throw new Error(message);
    }
  }

  async function updatePortfolioItem(itemId: string, formData: FormData) {
    try {
      const image = formData.get('image');
      if (image instanceof File && image.size > 0) {
        const compressed = await optimizeUploadImage(image);
        formData.set('image', compressed, compressed.name);
      }
      const result = await adminFetch<{ warning?: string }>(`/api/admin/portfolio/${encodeURIComponent(itemId)}/`, {
        method: 'PATCH',
        body: formData,
      });
      notifyZahyaLiveSync('providers');
      setNotice(result.warning ? `Saved! ${result.warning}` : 'Saved!');
      setEditingPortfolioId(null);
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
    }
  }

  async function togglePortfolioFeatured(itemId: string, featured: boolean) {
    const formData = new FormData();
    formData.set('featured', String(featured));
    await updatePortfolioItem(itemId, formData);
  }

  async function deletePortfolioItem(itemId: string) {
    try {
      const result = await adminFetch<{ warning?: string }>(`/api/admin/portfolio/${encodeURIComponent(itemId)}/`, { method: 'DELETE' });
      notifyZahyaLiveSync('providers');
      setNotice(result.warning ? `Saved! ${result.warning}` : 'Saved!');
      await refresh();
    } catch (deleteError) {
      setError(messageOf(deleteError));
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSettingsSaveError('');
    const daysToSave = workingDays ?? data?.provider.workingDays ?? [];
    if (daysToSave.length === 0) {
      const message = 'Choose at least one day when your business is open.';
      setError(message);
      setSettingsSaveError(message);
      setSettingsSaveState('error');
      return;
    }
    if (!is24Hours && closeTime <= openTime) {
      const message = 'Choose a closing time later than your opening time.';
      setError(message);
      setSettingsSaveError(message);
      setSettingsSaveState('error');
      return;
    }
    const formData = new FormData(event.currentTarget);
    const body = {
      name: businessName.trim(),
      tagline: String(formData.get('tagline') ?? '').trim(),
      whatsappNumber: String(formData.get('whatsappNumber') ?? '').trim(),
      instagramHandle: String(formData.get('instagramHandle') ?? '').trim(),
      studioAddress: String(formData.get('studioAddress') ?? '').trim(),
      studioMapsUrl: String(formData.get('studioMapsUrl') ?? '').trim(),
      offersHomeService: offersHome,
      workingDays: daysToSave,
      slotIntervalMinutes: Number(formData.get('slotIntervalMinutes')),
      depositPercent: Number(formData.get('depositPercent')),
      openTime,
      closeTime,
      is24Hours,
      instapayHandle: String(formData.get('instapayHandle') ?? '').trim(),
      vodafoneCashNumber: String(formData.get('vodafoneCashNumber') ?? '').trim(),
      bankakAccount: String(formData.get('bankakAccount') ?? '').trim(),
      currencyMode: String(formData.get('currencyMode') ?? 'SDG'),
      storeConfig: serializeStoreConfig({
        businessType: storeType,
        customCategory: customCategory.trim(),
        onSiteFeeMode: offersHome ? onSiteFeeMode : 'none',
        onSiteFeeAmount: offersHome && onSiteFeeMode === 'flat' ? onSiteFeeAmount : 0,
        paymentNote,
      }),
    };
    if (settingsSavedTimeout.current) window.clearTimeout(settingsSavedTimeout.current);
    setSettingsSaveState('saving');
    try {
      const result = await adminFetch<{ provider: Provider }>('/api/admin/provider/', { method: 'PATCH', body: JSON.stringify(body) });
      setData((current) => current ? { ...current, provider: result.provider } : current);
      notifyZahyaLiveSync('providers');
      setNotice('Saved!');
      setSettingsSaveState('saved');
      settingsSavedTimeout.current = window.setTimeout(() => setSettingsSaveState('idle'), 3000);
      await refresh();
    } catch (saveError) {
      const message = messageOf(saveError);
      setError(message);
      setSettingsSaveError(message);
      setSettingsSaveState('error');
    }
  }

  async function saveLogo(file: File | undefined) {
    if (!file) return;
    setError('');
    setNotice('');
    const formData = new FormData();
    try {
      formData.set('logo', await optimizeUploadImage(file, 512));
      const result = await adminFetch<{ provider: Provider; warning?: string }>('/api/admin/provider/logo/', {
        method: 'POST',
        body: formData,
      });
      setData((current) => current ? { ...current, provider: result.provider } : current);
      setNotice(result.warning ? `Saved! ${result.warning}` : 'Saved!');
    } catch (uploadError) {
      setError(messageOf(uploadError));
    } finally {
      if (logoFileInput.current) logoFileInput.current.value = '';
    }
  }

  async function removeLogo() {
    setError('');
    setNotice('');
    try {
      const result = await adminFetch<{ provider: Provider; warning?: string }>('/api/admin/provider/logo/', {
        method: 'DELETE',
      });
      setData((current) => current ? { ...current, provider: result.provider } : current);
      setNotice(result.warning ? `Saved! ${result.warning}` : 'Saved!');
    } catch (removeError) {
      setError(messageOf(removeError));
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-paper px-5 py-7 sm:px-8">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5">
            <div className="flex items-center gap-3">
              <SkeletonBlock className="h-12 w-12 rounded-xl" />
              <div className="space-y-2">
                <SkeletonBlock className="h-3 w-24" />
                <SkeletonBlock className="h-7 w-48" />
              </div>
            </div>
            <SkeletonBlock className="h-10 w-64 rounded-lg" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {[1, 2, 3, 4, 5, 6, 7].map((i) => (
              <SkeletonBlock key={i} className="h-16 rounded-xl sm:h-20" />
            ))}
          </div>
          <SkeletonBlock className="h-72 w-full rounded-2xl" />
        </div>
      </main>
    );
  }

  if (!data) {
    const businessAccessIssue = error.startsWith('Unauthorized:') || error.includes('More than one business');
    return (
      <main className="grid min-h-screen place-items-center bg-paper px-5 text-ink">
        <section className="max-w-lg rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="eyebrow">Business dashboard</p>
          <h1 className="mt-3 font-display text-3xl">{businessAccessIssue ? 'This account is not linked to a business yet' : 'Could not load your dashboard'}</h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">{error || 'Please sign in with the account connected to your business.'}</p>
          {!businessAccessIssue && <button type="button" onClick={() => void refresh()} disabled={loading} className="primary-button mt-6 bg-ink disabled:opacity-60">{loading ? 'Trying again…' : 'Try again'}</button>}
          <button type="button" onClick={logout} className={`primary-button bg-ink ${businessAccessIssue ? 'mt-6' : 'ms-2 mt-6'}`}>Sign out</button>
        </section>
      </main>
    );
  }

  const isAr = lang === 'ar';
  const tabs: { value: AdminTab; label: string; icon: typeof CalendarDays }[] = [
    { value: 'bookings', label: isAr ? 'المواعيد والحجوزات' : 'Schedule', icon: CalendarDays },
    { value: 'receipts', label: isAr ? 'الإيصالات' : 'Receipts', icon: ReceiptText },
    { value: 'services', label: isAr ? 'الخدمات والأسعار' : 'Services & Pricing', icon: Scissors },
    { value: 'portfolio', label: isAr ? 'صور الأعمال' : 'Photos', icon: Images },
    { value: 'settings', label: isAr ? 'المتجر والدفع' : 'Shop & Pay', icon: Store },
    { value: 'team', label: isAr ? 'الفريق' : 'Team', icon: Store },
    { value: 'billing', label: isAr ? 'الباقة' : 'Plan', icon: Banknote },
  ];
  const activeBookings = data.bookings.filter((booking) => !isTerminalBooking(booking));
  const pendingBookings = activeBookings.filter((booking) => booking.bookingStatus === 'pending');
  const todayStr = cairoTodayString();
  const todayBookings = activeBookings.filter((booking) => booking.bookingDate === todayStr);
  const serviceCategories = resolveProviderCategories(data.provider, data.services, data.portfolio);
  const visibleRangeEnd = calendarView === 'day' ? calendarDate : shiftDate(weekStart(calendarDate), 6);
  const nextBooking = activeBookings
    .filter((booking) => booking.bookingDate > visibleRangeEnd)
    .sort((left, right) => left.bookingDate.localeCompare(right.bookingDate) || left.startTime.localeCompare(right.startTime))[0];
  const selectedService = selectedBooking
    ? data.services.find((service) => service.$id === selectedBooking.serviceId)
    : undefined;
  const hasPaymentAccount = Boolean(
    data.provider.instapayHandle || data.provider.vodafoneCashNumber || data.provider.bankakAccount,
  );
  const publicShopUrl = `https://www.zahya.tech/${data.provider.slug}`;

  function copyPublicShopLink() {
    void navigator.clipboard?.writeText(publicShopUrl).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    });
  }

  return (
    <main dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-paper text-ink" style={{ '--accent': data.provider.accentColor } as React.CSSProperties}>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <div className="min-w-0">
            <p className="eyebrow">{isAr ? 'لوحة تحكم متجرك' : 'Your business'}</p>
            <div className="flex items-center gap-3">
              <ProviderAvatar provider={data.provider} className="h-12 w-12 text-lg" />
              <h1 className="truncate font-display text-2xl sm:text-3xl">{data.provider.name}</h1>
            </div>
            <p className="mt-1 truncate text-xs text-stone-500">
              {isAr ? 'كل مواعيدك، خدماتك، ومدفوعاتك في مكان واحد بسيط' : 'Manage appointments, services, pricing & receipts in one easy place'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle lang={lang} />
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100"
            >
              <Globe size={14} /> {isAr ? 'English' : 'عربي'}
            </button>
            <button
              type="button"
              onClick={copyPublicShopLink}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-50"
            >
              {copiedLink ? <Check size={14} className="text-emerald-700" /> : <Copy size={14} />}
              {copiedLink ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ رابط الحجز' : 'Copy link')}
            </button>
            <a href={`/${data.provider.slug}/`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg border border-stone-200 px-3.5 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-50">
              {isAr ? 'شوف صفحتي' : 'View public page'}
            </a>
            <button type="button" onClick={logout} className="inline-flex min-h-10 items-center rounded-[10px] bg-ink px-4 text-xs font-medium text-white transition-colors hover:bg-stone-800">
              {isAr ? 'خروج' : 'Sign out'}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-7 sm:px-8">
        <nav className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" aria-label="Business dashboard sections">
          {tabs.map((entry) => (
            <button key={entry.value} type="button" onClick={() => { setTab(entry.value); setError(''); setNotice(''); }}
              className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-center text-xs font-medium transition-colors sm:min-h-16 sm:text-sm ${tab === entry.value ? 'border-ink bg-ink text-white' : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}`}>
              <entry.icon size={17} />
              <span>{entry.label}</span>
              {entry.value === 'bookings' && activeBookings.length > 0 && <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[11px] tabular-nums">{activeBookings.length}</span>}
            </button>
          ))}
        </nav>

        {/* Simple Action Strip for Any Owner */}
        {tab === 'bookings' && (
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                if (pendingBookings[0]) setSelectedBooking(pendingBookings[0]);
              }}
              className={`flex items-center justify-between rounded-xl border p-4 text-start transition-colors ${
                pendingBookings.length > 0
                  ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                  : 'border-stone-200 bg-white text-stone-700'
              }`}
            >
              <div>
                <p className="text-xs font-medium opacity-75">{isAr ? 'حجوزات محتاجة موافقة' : 'Needs your review'}</p>
                <p className="mt-1 font-display text-2xl tabular-nums">{pendingBookings.length}</p>
              </div>
              <span className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-800">
                {pendingBookings.length > 0 ? (isAr ? 'راجع الآن' : 'Review') : (isAr ? 'مكتمل' : 'All clear')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCalendarDate(todayStr);
                setCalendarView('day');
              }}
              className="flex items-center justify-between rounded-xl border border-stone-200 bg-white p-4 text-start transition-colors hover:bg-stone-50"
            >
              <div>
                <p className="text-xs font-medium text-stone-500">{isAr ? 'مواعيد اليوم' : "Today's visits"}</p>
                <p className="mt-1 font-display text-2xl tabular-nums">{todayBookings.length}</p>
              </div>
              <span className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-800">
                {isAr ? 'عرض اليوم' : 'Show today'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingService(null);
                setServiceEditorOpen(true);
              }}
              className="flex items-center justify-between rounded-xl border border-stone-200 bg-white p-4 text-start transition-colors hover:bg-stone-50"
            >
              <div>
                <p className="text-xs font-medium text-stone-500">{isAr ? 'الخدمات المتاحة' : 'Active services'}</p>
                <p className="mt-1 font-display text-2xl tabular-nums">{data.services.filter((s) => s.isActive).length}</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-white">
                <Plus size={13} /> {isAr ? 'أضف خدمة' : 'Add service'}
              </span>
            </button>
          </div>
        )}

        {(() => { const access=getProviderAccessState(data.provider); return <div className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${access.isPendingReview?'border-amber-200 bg-amber-50 text-amber-950':access.isExpired?'border-rose-200 bg-rose-50 text-rose-950':access.isExpiringSoon?'border-amber-200 bg-amber-50 text-amber-950':'border-emerald-200 bg-emerald-50 text-emerald-950'}`}><p className="text-sm font-medium tabular-nums">{access.isPendingReview?'Subscription payment pending review. The Superadmin team will update your plan after checking the receipt.':access.isExpired?'Your subscription has expired. Public bookings are paused until you renew.':access.isExpiringSoon?`Your plan expires soon (${access.daysRemaining} days). Public bookings pause when expired.`:data.provider.subscriptionStatus==='active'?(isAr?'اشتراكك نشط وشغال':'Subscription active'):`${isAr?'فترة تجريبية مجانية':'Free trial'} — ${access.daysRemaining} ${isAr?'يوم متبقي':'days left'}`}</p><button onClick={()=>setTab('billing')} className="rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-stone-800">{access.isPendingReview?(isAr?'عرض الدفع':'View payment'):access.isExpired||access.isExpiringSoon?(isAr?'جدد الآن':'Renew now'):(isAr?'الباقة والاشتراك':'Renew / Upgrade')}</button></div> })()}

        {tab !== 'billing' && !loading && (!setupDismissed || !hasPaymentAccount || data.services.length === 0) && (
          <aside className="mb-5 rounded-2xl border border-stone-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-semibold">
                {isAr ? '3 خطوات سهلة لتجهيز متجرك:' : '3 easy steps to launch your booking page:'}
              </strong>
              {hasPaymentAccount && data.services.length > 0 && (
                <button onClick={() => { localStorage.setItem('zahya-setup-dismissed', '1'); setSetupDismissed(true); }} className="text-xs text-stone-600 underline underline-offset-2">
                  {isAr ? 'إخفاء' : 'Dismiss'}
                </button>
              )}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`flex items-center justify-between rounded-xl border p-3 text-start text-xs font-medium ${
                  data.provider.logoUrl ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-stone-200 bg-stone-50 text-stone-800'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] tabular-nums ${data.provider.logoUrl ? 'bg-emerald-700 text-white' : 'bg-stone-200 text-stone-800'}`}>
                    {data.provider.logoUrl ? <Check size={12} /> : '1'}
                  </span>
                  {isAr ? 'لوجو ونوع النشاط' : 'Logo & business type'}
                </span>
                <span className="underline underline-offset-2">{isAr ? 'تعديل' : 'Set'}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`flex items-center justify-between rounded-xl border p-3 text-start text-xs font-medium ${
                  hasPaymentAccount ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] tabular-nums ${hasPaymentAccount ? 'bg-emerald-700 text-white' : 'bg-amber-200 text-amber-950'}`}>
                    {hasPaymentAccount ? <Check size={12} /> : '2'}
                  </span>
                  {isAr ? 'حساب استلام العربون' : 'Add payment account'}
                </span>
                <span className="underline underline-offset-2">{hasPaymentAccount ? (isAr ? 'مضاف' : 'Ready') : (isAr ? 'أضف الآن' : 'Add')}</span>
              </button>
              <button
                type="button"
                onClick={() => { setEditingService(null); setServiceEditorOpen(true); }}
                className={`flex items-center justify-between rounded-xl border p-3 text-start text-xs font-medium ${
                  data.services.length > 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] tabular-nums ${data.services.length > 0 ? 'bg-emerald-700 text-white' : 'bg-amber-200 text-amber-950'}`}>
                    {data.services.length > 0 ? <Check size={12} /> : '3'}
                  </span>
                  {isAr ? 'إضافة خدماتك وأسعارك' : 'Add your services'}
                </span>
                <span className="underline underline-offset-2">{isAr ? '+ أضف' : '+ Add'}</span>
              </button>
            </div>
          </aside>
        )}
        {tab === 'billing' && <AdminBilling provider={data.provider} onUpdated={provider=>setData(current=>current?{...current,provider}:current)} />}
        {tab === 'team' && <AdminTeam />}
        {tab === 'receipts' && <AdminReceipts lang={lang} onBookingMutated={refreshScheduleSilently} />}
        {(error || notice) && (
          <div className="fixed bottom-6 end-6 z-50 flex w-[min(28rem,calc(100vw-3rem))] flex-col gap-2">
            {error && (
              <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-950 shadow-[0_12px_32px_rgba(33,28,26,0.12)] animate-toast-enter">
                <AlertCircle className="mt-0.5 shrink-0 text-rose-700" size={20} />
                <p className="text-sm font-medium">{error}</p>
                <button type="button" onClick={() => setError('')} aria-label="Dismiss error" className="ms-auto shrink-0 text-current opacity-60 hover:opacity-100"><X size={17} /></button>
              </div>
            )}
            {notice && (
              <div role="status" className="flex items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 shadow-[0_12px_32px_rgba(33,28,26,0.12)] animate-toast-enter">
                <Check className="mt-0.5 shrink-0 text-emerald-700" size={20} />
                <p className="text-sm font-medium">{notice}</p>
                <button type="button" onClick={() => setNotice('')} aria-label="Dismiss saved message" className="ms-auto shrink-0 text-current opacity-60 hover:opacity-100"><X size={17} /></button>
              </div>
            )}
          </div>
        )}

        {tab === 'bookings' && (
          <section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">{isAr ? 'مواعيدك القادمة' : 'Your upcoming appointments'}</p>
                <h2 className="section-title flex flex-wrap items-center gap-3">
                  {isAr ? 'الجدول' : 'Schedule'}
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                    <i className="h-1.5 w-1.5 rounded-full bg-emerald-600" />Live
                  </span>
                </h2>
                <p className="mt-2 text-sm text-stone-600 tabular-nums">{activeBookings.length} {isAr ? 'حجز قادم' : activeBookings.length === 1 ? 'upcoming appointment' : 'upcoming appointments'}.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQrScanner((v) => !v)}
                  aria-expanded={showQrScanner}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-medium transition-colors ${
                    showQrScanner
                      ? 'border-ink bg-ink text-white'
                      : 'border-stone-200 bg-white text-stone-800 hover:bg-stone-50'
                  }`}
                >
                  <QrCode size={15} /> {isAr ? 'مسح تذكرة QR' : 'Scan QR pass'}
                </button>
                <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1" role="group" aria-label="Calendar view">
                  {(['day', 'week'] as const).map((view) => (
                    <button key={view} type="button" onClick={() => setCalendarView(view)} aria-pressed={calendarView === view}
                      className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${calendarView === view ? 'bg-ink text-white' : 'text-stone-600'}`}>
                      {view === 'day' ? (isAr ? 'يومي' : 'Day') : (isAr ? 'أسبوعي' : 'Week')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {showQrScanner && (
              <div className="mb-5">
                <BookingQrScanner onSuccess={() => refreshScheduleSilently()} />
              </div>
            )}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3">
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Previous date range" onClick={() => setCalendarDate((date) => shiftDate(date, calendarView === 'day' ? -1 : -7))} className="icon-button h-9 w-9"><ChevronLeft size={17} /></button>
                <button type="button" onClick={() => setCalendarDate(cairoTodayString())} className="rounded-lg border border-stone-200 px-3.5 py-1.5 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-50">Today</button>
                <button type="button" aria-label="Next date range" onClick={() => setCalendarDate((date) => shiftDate(date, calendarView === 'day' ? 1 : 7))} className="icon-button h-9 w-9"><ChevronRight size={17} /></button>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <p className="flex items-center gap-2 text-sm font-medium text-stone-700 tabular-nums"><CalendarDays size={16} />{calendarView === 'day'
                  ? dateLabel(calendarDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
                  : `${dateLabel(weekStart(calendarDate), { month: 'short', day: 'numeric' })} – ${dateLabel(shiftDate(weekStart(calendarDate), 6), { month: 'short', day: 'numeric', year: 'numeric' })}`}
                </p>
                <label className="flex items-center gap-2 text-xs font-medium text-stone-600">Jump to date
                  <input aria-label="Jump to date" type="date" value={calendarDate} onChange={(event) => event.target.value && setCalendarDate(event.target.value)} className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-800 tabular-nums" />
                </label>
              </div>
            </div>
            <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs font-medium text-stone-700" aria-label="Booking status legend">
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-amber-400 bg-amber-100" />Waiting for Deposit</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-blue-400 bg-blue-100" />Check Receipt</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-emerald-400 bg-emerald-100" />Confirmed</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-teal-400 bg-teal-100" />Checked In</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-stone-300 bg-stone-100" />Studio</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-violet-300 bg-violet-100" />Home</span>
            </div>
            <BookingCalendar
              bookings={activeBookings}
              services={data.services}
              view={calendarView}
              date={calendarDate}
              dir={isAr ? 'rtl' : 'ltr'}
              onSelect={setSelectedBooking}
              onQuickAction={(bookingId, patch) => void updateBooking(bookingId, patch)}
              nextBooking={nextBooking}
              onJumpToNextBooking={setCalendarDate}
              onSelectDay={(date) => { setCalendarDate(date); setCalendarView('day'); }}
            />
          </section>
        )}

        {tab === 'services' && (
          <section>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="eyebrow">What clients can book</p>
                <h2 className="section-title">Services & Rentals</h2>
              </div>
              <button type="button" onClick={() => { setEditingService(null); setServiceEditorOpen(true); }} className="primary-button flex items-center justify-center gap-2 bg-ink"><Plus size={18} /> Add New</button>
            </div>
            <CategorySequenceManager categories={serviceCategories} onSave={saveCategorySequence} />
            <div className="grid gap-4 lg:grid-cols-2">
              {data.services.map((service) => (
                <article key={service.$id} className={`overflow-hidden rounded-2xl border border-stone-200 bg-white ${!service.isActive ? 'opacity-70' : ''}`}>
                  {service.imageUrl ? <img src={service.imageUrl} alt="" loading="lazy" decoding="async" className="h-40 w-full object-cover" /> : <div className="grid h-32 place-items-center bg-stone-100 text-stone-400"><Scissors size={36} strokeWidth={1.5} /></div>}
                  <div className="p-5">
                    <span className="inline-flex rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700">{categoryLabel(service.category)}</span>
                    <div className="mt-2 flex items-start justify-between gap-3">
                      <div><h3 className="font-display text-2xl">{service.title}</h3><p className="mt-1 text-sm text-stone-500 tabular-nums">{durationLabel(service.durationMinutes)}{service.bufferMinutes ? ` · ${durationLabel(service.bufferMinutes)} break` : ''}</p></div>
                      {!service.isActive && <span className="rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">Paused</span>}
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-stone-50 p-4">
                      <p><span className="block text-xs text-stone-500">{isAr ? 'السعر' : 'Price'}</span><strong className="mt-1 block tabular-nums">{formatConfiguredServiceAllPrices(data.provider, service, isAr ? 'يبدأ من' : 'From')}</strong></p>
                      <p><span className="block text-xs text-stone-500">{isAr ? 'العربون' : 'Deposit'}</span><strong className="mt-1 block tabular-nums">{formatConfiguredDepositPrice(data.provider, service)}</strong></p>
                    </div>
                    {(() => {
                      const cfg = parseServiceConfig(service.serviceConfig);
                      if (!cfg.unitLabel && cfg.variants.length === 0 && cfg.addons.length === 0 && !cfg.prepChecklist && cfg.intakeQuestions.length === 0 && !cfg.rentalReturnNote) return null;
                      return (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-medium tabular-nums">
                          {cfg.variants.length > 0 && <span className="rounded-md bg-stone-100 px-2 py-0.5 text-stone-700">{cfg.variants.length} {isAr ? 'خيارات' : 'options'}</span>}
                          {cfg.addons.length > 0 && <span className="rounded-md bg-stone-100 px-2 py-0.5 text-stone-700">+{cfg.addons.length} {isAr ? 'إضافات' : 'add-ons'}</span>}
                          {cfg.prepChecklist && <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-amber-900"><AlertCircle size={12} /> {isAr ? 'شرط تجهيز' : 'Checklist'}</span>}
                          {cfg.intakeQuestions.length > 0 && <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-blue-900"><HelpCircle size={12} /> {cfg.intakeQuestions.length} {isAr ? 'أسئلة' : 'questions'}</span>}
                          {cfg.rentalReturnNote && <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-rose-900"><Clock3 size={12} /> {cfg.rentalReturnNote}</span>}
                        </div>
                      );
                    })()}
                    <div className="mt-4 flex items-center gap-2">
                      <button type="button" onClick={() => { setEditingService(service); setServiceEditorOpen(true); }} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-stone-900 text-sm font-medium text-white transition-colors hover:bg-stone-800"><Pencil size={15} /> {isAr ? 'تعديل' : 'Edit'}</button>
                      <button type="button" onClick={() => void updateService(service.$id, { isActive: !service.isActive })} className="flex min-h-11 items-center justify-center gap-1 rounded-[10px] border border-stone-200 px-3.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50">{service.isActive ? <EyeOff size={15} /> : <Eye size={15} />}{service.isActive ? (isAr ? 'إخفاء' : 'Pause') : (isAr ? 'إظهار' : 'Show')}</button>
                      <HoldToConfirmButton
                        ariaLabel={isAr ? 'اضغط مطولاً لحذف الخدمة' : 'Hold to delete service'}
                        onConfirm={() => deleteService(service.$id)}
                        holdLabel=""
                        fillClassName="bg-rose-700/20"
                        className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-[10px] border border-rose-200 px-2.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50"
                      >
                        <Trash2 size={15} />
                      </HoldToConfirmButton>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === 'portfolio' && (
          <section>
            <div className="mb-5">
              <p className="eyebrow">Show your beautiful work</p>
              <h2 className="section-title">Photos & Lookbook</h2>
            </div>
            <PortfolioUploadForm
              categories={serviceCategories}
              services={data.services}
              provider={data.provider}
              onUpload={uploadPortfolioImage}
              onAdd={addPortfolioItem}
            />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.portfolio.map((item) => {
                const linkedServices = resolvePortfolioLinkedServices(item, data.services, true);
                return (
                <article key={item.$id} className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
                  <img src={item.imageUrl} alt={item.title} className="aspect-[1/1] w-full object-cover" />
                  <div className="p-4">
                    <span className="inline-flex rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700">{categoryLabel(item.category)}</span>
                    <h3 className="mt-2 font-display text-xl">{item.title}</h3>
                    {linkedServices.length > 0 ? (
                      <p className="mt-2 inline-flex flex-wrap items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-900">
                        <Link2 size={12} className="shrink-0" />
                        <span>Click-to-book: {linkedServices.map((svc) => svc.title).join(' + ')}</span>
                      </p>
                    ) : (
                      <p className="mt-2 text-[11px] text-stone-500">View only (no linked service)</p>
                    )}
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <button type="button" onClick={() => void togglePortfolioFeatured(item.$id, !item.featured)} className={`flex min-h-11 items-center justify-center gap-1 rounded-[10px] border text-xs font-medium transition-colors ${item.featured ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-stone-200 hover:bg-stone-50'}`}><Star size={15} fill={item.featured ? 'currentColor' : 'none'} />{item.featured ? 'Featured' : 'Star'}</button>
                      <button type="button" onClick={() => setEditingPortfolioId(editingPortfolioId === item.$id ? null : item.$id)} className="flex min-h-11 items-center justify-center gap-1 rounded-[10px] border border-stone-200 text-xs font-medium transition-colors hover:bg-stone-50"><Pencil size={14} /> Edit</button>
                      <HoldToConfirmButton
                        onConfirm={() => deletePortfolioItem(item.$id)}
                        holdLabel="Hold"
                        fillClassName="bg-rose-700/20"
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[10px] border border-rose-200 text-xs font-medium text-rose-800 transition-colors hover:bg-rose-50"
                      >
                        <Trash2 size={14} /> Delete
                      </HoldToConfirmButton>
                    </div>
                  </div>
                  {editingPortfolioId === item.$id && <div className="border-t border-stone-100 p-4">
                    <form action={(form) => void updatePortfolioItem(item.$id, form)} className="grid gap-3">
                      <label className="text-sm font-semibold text-stone-700">Photo name<input name="title" required maxLength={128} defaultValue={item.title} className="field-input mt-1" /></label>
                      <label className="text-sm font-semibold text-stone-700">Photo type<select name="category" defaultValue={item.category} className="field-input mt-1">{serviceCategories.map((category) => <option key={category} value={category}>{categoryLabel(category)}</option>)}</select></label>
                      <label className="text-sm font-semibold text-stone-700">Replace photo<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="field-input mt-1" /></label>
                      <label className="text-sm font-semibold text-stone-700">Or paste image link<input name="imageUrl" type="url" maxLength={2048} placeholder="Leave empty to keep this photo" className="field-input mt-1" /></label>
                      <PortfolioServiceLinker
                        services={data.services}
                        provider={data.provider}
                        initialSelectedIds={parsePortfolioServiceIds(item)}
                      />
                      <label className="text-sm font-semibold text-stone-700">Display order<input name="sortOrder" type="number" min="0" defaultValue={item.sortOrder} className="field-input mt-1" /></label>
                      <input type="hidden" name="featured" value="false" />
                      <label className="flex items-center gap-2 text-sm"><input name="featured" type="checkbox" value="true" defaultChecked={item.featured} /> Show this photo first</label>
                      <button type="submit" className="primary-button bg-ink">Save Photo</button>
                    </form>
                  </div>}
                </article>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section>
            <div className="mb-5">
              <p className="eyebrow">A few simple details</p>
              <h2 className="section-title">Shop & Payments</h2>
            </div>
            <form onSubmit={saveSettings} className="space-y-5">
              <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
                <h3 className="font-display text-2xl">Shop info</h3>
                <div className="mt-4 flex flex-col items-center gap-4 rounded-xl bg-stone-50 p-5 text-center sm:flex-row sm:text-start">
                  <ProviderAvatar provider={data.provider} className="h-24 w-24 text-3xl" />
                  <div className="flex-1">
                    <h4 className="font-display text-xl">Shop logo / profile photo</h4>
                    <p className="mt-1 text-sm text-stone-500">Shows on your shop page and in the main directory.</p>
                    <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                      <input
                        ref={logoFileInput}
                        type="file"
                        accept="image/*"
                        onChange={(event) => void saveLogo(event.target.files?.[0])}
                        className="sr-only"
                        aria-label="Choose shop logo photo"
                      />
                      <button type="button" onClick={() => logoFileInput.current?.click()} className="primary-button min-h-11 bg-ink px-5">Upload logo</button>
                      {data.provider.logoUrl && <button type="button" onClick={() => void removeLogo()} className="min-h-11 rounded-[10px] border border-rose-200 px-5 text-sm font-medium text-rose-800 transition-colors hover:bg-rose-50">Remove</button>}
                    </div>
                    <p className="mt-2 text-xs text-stone-500">Photos are resized and compressed before upload.</p>
                  </div>
                </div>
                <div className="mb-5">
                  <p className="text-sm font-semibold text-stone-800">{isAr ? 'نوع نشاطك التجاري (يظبط لغة الموقع تلقائياً)' : 'Business type (tailors your page wording)'}</p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {Object.values(BUSINESS_VERTICALS).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setStoreType(preset.id)}
                        className={`rounded-xl border p-3 text-start text-xs font-medium transition-colors ${
                          storeType === preset.id
                            ? 'border-ink bg-ink text-white'
                            : 'border-stone-200 bg-stone-50 text-stone-800 hover:bg-stone-100'
                        }`}
                      >
                        <span>{isAr ? preset.labelAr : preset.labelEn}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void saveCategorySequence(BUSINESS_VERTICALS[storeType].categories)}
                    className="mt-2.5 text-xs font-medium text-[var(--accent)] underline underline-offset-2"
                  >
                    {isAr
                      ? `تطبيق الأقسام المقترحة لـ "${BUSINESS_VERTICALS[storeType].labelAr}"`
                      : `Apply starter categories for "${BUSINESS_VERTICALS[storeType].labelEn}"`}
                  </button>

                  <div className="mt-4 grid gap-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-stone-800">
                        {isAr ? 'تصنيف مخصص لمتجرك في دليل زاهية (اختياري)' : 'Custom storefront category label (optional)'}
                      </label>
                      <input
                        type="text"
                        maxLength={48}
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder={isAr ? 'مثلاً: رسم حنة، كوشة، عبايات، ميكب عروس…' : 'e.g. Henna artist, bridal boutique, bakery…'}
                        className="field-input mt-1.5 bg-white"
                      />
                      <p className="mt-1 text-xs text-stone-500">
                        {isAr
                          ? 'يظهر كتصنيف إضافي لمتجرك ويقدر العملاء يبحثوا عنه في سوق زاهية.'
                          : 'Appears on your marketplace card and lets customers find you by category search.'}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-stone-800">
                        {isAr ? 'أقسام خدماتك الحالية (+ إضافة قسم سريع)' : 'Service categories (+ Quick add)'}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {serviceCategories.map((cat) => (
                          <span key={cat} className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700">
                            {categoryLabel(cat)}
                          </span>
                        ))}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          maxLength={64}
                          value={quickServiceCategoryInput}
                          onChange={(e) => setQuickServiceCategoryInput(e.target.value)}
                          placeholder={isAr ? 'أضف قسم خدمة جديد…' : 'New service category…'}
                          className="field-input min-w-0 flex-1 bg-white py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = quickServiceCategoryInput.trim();
                            if (!val) return;
                            void addServiceCategory(val)
                              .then(() => setQuickServiceCategoryInput(''))
                              .catch((err) => setError(messageOf(err)));
                          }}
                          className="rounded-lg bg-ink px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-stone-800"
                        >
                          {isAr ? '+ إضافة' : '+ Add'}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                          <Heart size={14} className="text-[#8b1e2b]" strokeWidth={1.5} />
                          {isAr ? 'أقسام منصة الزفاف (Wedding Categories)' : 'Wedding marketplace categories'}
                        </p>
                        <p className="mt-0.5 text-xs text-stone-600">
                          {isProviderActiveOnWedding(data.provider)
                            ? isAr
                              ? 'اختر الأقسام التي يظهر فيها متجرك في منصة الزفاف — الحفظ فوري.'
                              : 'Choose which Wedding sections showcase your business — saves immediately.'
                            : isAr
                              ? 'احفظ أقسامك المفضلة الآن، ثم فعّل إضافة الزفاف من تبويب الباقة للظهور للجمهور.'
                              : 'Pre-select your categories now, then enable the Wedding Add-on in Plan & Billing to go live.'}
                        </p>
                      </div>
                      {!isProviderActiveOnWedding(data.provider) && (
                        <button
                          type="button"
                          onClick={() => setTab('billing')}
                          className="rounded-lg bg-[#8b1e2b] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#701621]"
                        >
                          {isAr ? 'تفعيل باقة الزفاف' : 'Activate Wedding Add-on'}
                        </button>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {WEDDING_STAGES.filter((s) => s.key !== 'invites').map((st) => {
                        const selected = settingsWeddingTags.includes(st.key);
                        return (
                          <button
                            key={st.key}
                            type="button"
                            disabled={savingSettingsWedding}
                            onClick={() => void toggleSettingsWeddingStage(st.key)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'bg-[#271d1a] text-white'
                                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                            }`}
                          >
                            {isAr ? st.labelAr : st.labelEn}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-stone-700">Shop currency<select name="currencyMode" defaultValue={data.provider.currencyMode ?? 'BOTH'} className="field-input mt-2"><option value="SDG">SDG</option><option value="EGP">EGP</option><option value="BOTH">Both EGP and SDG</option></select></label>
                  <label className="text-sm font-bold text-stone-700">Business name<input name="name" required maxLength={128} value={businessName} onChange={(event) => setBusinessName(event.target.value)} className="field-input mt-2" /></label>
                  <p className="text-xs text-stone-500 sm:col-span-2">Your booking link updates automatically when you save a new business name.</p>
                  <label className="text-sm font-bold text-stone-700">Short tagline<input name="tagline" maxLength={256} placeholder="A little line about your business" defaultValue={data.provider.tagline} className="field-input mt-2" /></label>
                  <label className="text-sm font-bold text-stone-700">WhatsApp number<input name="whatsappNumber" required defaultValue={data.provider.whatsappNumber} placeholder="+249…" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">Clients use this to message you.</span></label>
                  <label className="text-sm font-bold text-stone-700">Instagram Handle<input name="instagramHandle" defaultValue={data.provider.instagramHandle ?? ''} placeholder="@yourbusiness" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">Example: @yourbusiness or yourbusiness</span></label>
                  <label className="text-sm font-bold text-stone-700">Location address<textarea name="studioAddress" defaultValue={data.provider.studioAddress} rows={2} placeholder="Where customers visit you" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">Shown when a customer books at your branch/location.</span></label>
                  <label className="text-sm font-bold text-stone-700 sm:col-span-2">Google Maps Link<input name="studioMapsUrl" type="text" inputMode="url" maxLength={2048} defaultValue={data.provider.studioMapsUrl ?? ''} placeholder="Paste your Google Maps link or coordinates (lat,lng)" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">Powers the Google Maps, Uber, and DiDi buttons at checkout.</span></label>
                </div>
                <label className="mt-5 flex min-h-16 cursor-pointer items-center justify-between gap-4 rounded-2xl bg-rose-50 p-4 text-sm font-bold">
                  <span className="flex items-center gap-3"><Home size={21} /> {isAr ? 'نروح لموقع العميل أو البيت (زيارات خارجية / دليفري)' : 'Also travel to customer location (On-site / Home Visit)'}</span>
                  <input type="checkbox" checked={offersHome} onChange={(e) => setOffersHome(e.target.checked)} className="h-6 w-6 accent-emerald-600" />
                </label>
                {offersHome && (
                  <div className="mt-3 space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                    <p className="text-xs font-bold text-stone-700">{isAr ? 'رسوم التوصيل / الانتقال للزيارات الخارجية:' : 'On-site / travel fee policy:'}</p>
                    <div className="grid gap-2 sm:grid-cols-3 text-xs font-bold">
                      {(
                        [
                          ['none', isAr ? 'مجاناً / مشمول' : 'Free / Included'],
                          ['flat', isAr ? 'رسوم ثابتة' : 'Flat travel fee'],
                          ['distance_tbd', isAr ? 'حسب المسافة والعنوان' : 'By distance (note)'],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setOnSiteFeeMode(mode)}
                          className={`rounded-xl border py-2.5 ${onSiteFeeMode === mode ? 'border-ink bg-ink text-white' : 'border-stone-200 bg-white text-stone-700'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {onSiteFeeMode === 'flat' && (
                      <label className="block text-xs font-bold text-stone-700">
                        {isAr ? 'مبلغ التوصيل / الانتقال الثابت' : 'Flat on-site fee amount'}
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={onSiteFeeAmount}
                          onChange={(e) => setOnSiteFeeAmount(Number(e.target.value) || 0)}
                          className="field-input mt-1 bg-white"
                        />
                      </label>
                    )}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
                <h3 className="flex items-center gap-2 font-display text-2xl"><Banknote size={22} strokeWidth={1.5} /> {isAr ? 'حسابات استلام العربون' : 'Where clients send deposits'}</h3>
                <p className="mt-1 text-sm text-stone-500">Leave blank if you don’t use this method.</p>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <label className="text-sm font-medium text-stone-700">InstaPay<input name="instapayHandle" maxLength={128} defaultValue={data.provider.instapayHandle ?? ''} placeholder="Your InstaPay name" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">Example: name@instapay</span></label>
                  <label className="text-sm font-medium text-stone-700">Vodafone Cash<input name="vodafoneCashNumber" maxLength={32} defaultValue={data.provider.vodafoneCashNumber ?? ''} placeholder="Your wallet number" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">The number clients send to.</span></label>
                  <label className="text-sm font-medium text-stone-700">Bankak<input name="bankakAccount" maxLength={128} defaultValue={data.provider.bankakAccount ?? ''} placeholder="Your account details" className="field-input mt-2" /><span className="mt-1 block text-xs font-normal text-stone-500">Your account name or number.</span></label>
                </div>
                <label className="mt-4 block text-sm font-medium text-stone-700">
                  {isAr ? 'ملاحظة تحت أرقام التحويل (اختياري)' : 'Note shown under payment details (optional)'}
                  <input
                    maxLength={400}
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder={isAr ? 'مثال: رقم التحويل للدفع فقط — للاستفسارات راسلنا على واتساب' : 'e.g. Transfer number is for payments only — message us on WhatsApp for inquiries.'}
                    className="field-input mt-2"
                  />
                </label>
              </section>

              <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
                <h3 className="font-display text-2xl">Open days & booking rules</h3>
                <p className="mt-1 text-sm text-stone-500">Tap each day you are open.</p>
                <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {DAYS.map(([day, shortLabel], index) => {
                    const selectedDays = workingDays ?? data.provider.workingDays;
                    const selected = isDaySelected(selectedDays, day, index);
                    return <button key={day} type="button" aria-pressed={selected} onClick={() => {
                      const current = workingDays ?? data.provider.workingDays;
                      setWorkingDays(selected
                        ? current.filter((value) => !isDaySelected([value], day, index))
                        : [...current, day]);
                    }} className={`min-h-12 rounded-xl text-sm font-medium transition-colors ${selected ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}`}>{shortLabel}</button>;
                  })}
                </div>
                <div className="mt-6 border-t border-stone-100 pt-5">
                  <p className="text-sm font-semibold text-stone-800">Open hours</p>
                  <p className="mt-1 text-xs text-stone-500">Pick the times that work for your business.</p>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      { label: '9 AM – 5 PM', onClick: () => { setOpenTime('09:00'); setCloseTime('17:00'); setIs24Hours(false); }, active: !is24Hours && openTime === '09:00' && closeTime === '17:00' },
                      { label: '12 PM – 9 PM', onClick: () => { setOpenTime('12:00'); setCloseTime('21:00'); setIs24Hours(false); }, active: !is24Hours && openTime === '12:00' && closeTime === '21:00' },
                      { label: '24/7 (Open All Day)', onClick: () => setIs24Hours(true), active: is24Hours },
                      { label: 'Custom', onClick: () => setIs24Hours(false), active: !is24Hours && !(openTime === '09:00' && closeTime === '17:00') && !(openTime === '12:00' && closeTime === '21:00') },
                    ].map((preset) => (
                      <button key={preset.label} type="button" aria-pressed={preset.active} onClick={preset.onClick} className={`min-h-12 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm ${preset.active ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'}`}>{preset.label}</button>
                    ))}
                  </div>
                  <label className="mt-4 flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium">
                    <span>We are open 24/7</span>
                    <input type="checkbox" checked={is24Hours} onChange={(event) => setIs24Hours(event.target.checked)} className="h-5 w-5 accent-emerald-700" />
                  </label>
                  {is24Hours ? (
                    <p className="mt-3 rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-950">Open 24/7 — customers can book any time slot on your open days.</p>
                  ) : (
                    <>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <label className="text-sm font-medium text-stone-700">Opens at
                          <select value={openTime} onChange={(event) => setOpenTime(event.target.value)} className="field-input mt-2 tabular-nums">
                            {!CLOCK_TIMES.includes(openTime) && <option value={openTime}>{formatClockTime(openTime)}</option>}
                            {CLOCK_TIMES.map((time) => <option key={time} value={time}>{formatClockTime(time)}</option>)}
                          </select>
                        </label>
                        <label className="text-sm font-medium text-stone-700">Closes at
                          <select value={closeTime} onChange={(event) => setCloseTime(event.target.value)} className="field-input mt-2 tabular-nums">
                            {!CLOCK_TIMES.includes(closeTime) && <option value={closeTime}>{formatClockTime(closeTime)}</option>}
                            {CLOCK_TIMES.map((time) => <option key={time} value={time}>{formatClockTime(time)}</option>)}
                          </select>
                        </label>
                      </div>
                      <p className="mt-3 rounded-xl bg-stone-50 p-4 text-sm text-stone-700 tabular-nums">
                        Open {formatClockTime(openTime)} to {formatClockTime(closeTime)} on selected days.
                      </p>
                    </>
                  )}
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-medium text-stone-700">Time slot spacing<select name="slotIntervalMinutes" defaultValue={[30, 60, 120].includes(data.provider.slotIntervalMinutes) ? data.provider.slotIntervalMinutes : 30} className="field-input mt-2"><option value="30">Every 30 mins</option><option value="60">Every 1 hour</option><option value="120">Every 2 hours</option></select></label>
                  <label className="text-sm font-medium text-stone-700">Usual deposit (%)<input name="depositPercent" type="number" min="0" max="100" step="1" defaultValue={data.provider.depositPercent} className="field-input mt-2 tabular-nums" /><span className="mt-1 block text-xs font-normal text-stone-500">Used when a service has no set deposit.</span></label>
                </div>
              </section>
              {settingsSaveState === 'error' && settingsSaveError && (
                <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-900">
                  {settingsSaveError}
                </p>
              )}
              <button
                type="submit"
                disabled={settingsSaveState === 'saving'}
                className={`primary-button w-full py-4 text-base transition-colors disabled:cursor-wait disabled:opacity-80 ${
                  settingsSaveState === 'saved'
                    ? 'bg-emerald-700 hover:bg-emerald-700'
                    : settingsSaveState === 'error'
                      ? 'bg-rose-700 hover:bg-rose-800'
                      : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {settingsSaveState === 'saving' ? (
                  <><LoaderCircle size={19} className="me-2 animate-spin" /> Saving…</>
                ) : settingsSaveState === 'saved' ? (
                  <><Check size={19} className="me-2" /> Saved</>
                ) : settingsSaveState === 'error' ? (
                  <><AlertCircle size={19} className="me-2" /> Failed to save — retry</>
                ) : 'Save all changes'}
              </button>
            </form>
            <div className="mt-6 space-y-6">
              <AdminInstagramConnect
                provider={data.provider}
                lang={lang}
                onUpdated={(provider) => setData((current) => current ? { ...current, provider } : current)}
              />
              <AdminTelegramBotSettings provider={data.provider} onUpdated={(provider) => setData((current) => current ? { ...current, provider } : current)} />
            </div>
          </section>
        )}
      </div>

      {serviceEditorOpen && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/60 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="service-editor-title" className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-stone-200 bg-paper p-5 shadow-[0_20px_50px_rgba(33,28,26,0.16)] sm:p-7">
            <header className="mb-5 flex items-center justify-between">
              <div><p className="eyebrow">A few simple details</p><h2 id="service-editor-title" className="font-display text-3xl">{editingService ? 'Edit service' : 'Add something new'}</h2></div>
              <button type="button" aria-label="Close" onClick={() => { setServiceEditorOpen(false); setEditingService(null); }} className="icon-button"><X size={18} /></button>
            </header>
            <AdminServiceEditor
              key={editingService?.$id ?? 'new'}
              service={editingService ?? undefined}
              defaultCurrencyMode={data.provider.currencyMode ?? 'SDG'}
              categories={serviceCategories}
              lang={lang}
              onAddCategory={addServiceCategory}
              onUpload={(file, serviceId) => uploadServiceImage(file, serviceId)}
              onSave={(form) => saveService(editingService?.$id, form)}
            />
          </section>
        </div>
      )}

      {selectedBooking && (
        <BookingDetails
          booking={selectedBooking}
          provider={data.provider}
          service={selectedService}
          services={data.services}
          busy={updatingBookingId === selectedBooking.$id}
          receiptPreview={receiptPreview?.bookingId === selectedBooking.$id ? receiptPreview : null}
          receiptLoading={receiptLoading}
          receiptError={receiptError}
          onClose={() => setSelectedBooking(null)}
          onAction={(patch) => void updateBooking(selectedBooking.$id, patch)}
        />
      )}
    </main>
  );
}

function PortfolioServiceLinker({
  services,
  provider,
  initialSelectedIds = [],
  resetKey = 0,
}: {
  services: Service[];
  provider: Provider;
  initialSelectedIds?: string[];
  resetKey?: number;
}) {
  const initialSignature = initialSelectedIds.join(',');
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);

  useEffect(() => {
    setSelectedIds(initialSignature ? initialSignature.split(',') : []);
  }, [initialSignature, resetKey]);

  const selectedServices = selectedIds
    .map((id) => services.find((svc) => svc.$id === id))
    .filter((svc): svc is Service => Boolean(svc));
  const currencyMismatch = hasDisjointPortfolioCurrencies(provider, selectedServices);

  function toggle(id: string) {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 10) return current;
      return [...current, id];
    });
  }

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3.5 sm:col-span-2">
      <input type="hidden" name="serviceIds" value={selectedIds.join(',')} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-800">
            <Link2 size={14} className="text-emerald-700" /> Link services to this photo (optional)
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            Tap 1 or more services so clients can click this photo on your page and book them straight away.
          </p>
        </div>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="text-xs font-medium text-stone-600 underline underline-offset-2 hover:text-ink"
          >
            Clear ({selectedIds.length})
          </button>
        )}
      </div>
      {services.length === 0 ? (
        <p className="mt-2.5 text-xs text-stone-500">Add a service first in the Services tab if you want to link one.</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {services.map((service) => {
            const active = selectedIds.includes(service.$id);
            const priceText = formatConfiguredServiceAllPrices(provider, service);
            return (
              <button
                key={service.$id}
                type="button"
                aria-pressed={active}
                onClick={() => toggle(service.$id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'border-ink bg-ink text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                }`}
              >
                {active && <Check size={12} strokeWidth={2.5} />}
                <span>{service.title}</span>
                {priceText && (
                  <span className={active ? 'text-white/75' : 'text-stone-400'}>· {priceText}</span>
                )}
                {!service.isActive && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                    Paused
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {currencyMismatch && (
        <p className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Selected services use different exclusive currencies (EGP vs SDG). Pick services that share a currency so customers can book them together.
        </p>
      )}
    </div>
  );
}

function PortfolioUploadForm({
  categories,
  services,
  provider,
  onUpload,
  onAdd,
}: {
  categories: string[];
  services: Service[];
  provider: Provider;
  onUpload: (file: File) => Promise<string>;
  onAdd: (formData: FormData) => Promise<void>;
}) {
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploadedImageUrl, setUploadedImageUrl] = useState('');
  const [imageLink, setImageLink] = useState('');
  const [showImageLink, setShowImageLink] = useState(false);
  const [linkerResetKey, setLinkerResetKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function choosePhoto(file: File) {
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file to upload.');
      return;
    }
    setError('');
    setImageLink('');
    setUploadedImageUrl('');
    setPreviewUrl(URL.createObjectURL(file));
    setUploading(true);
    void onUpload(file)
      .then(setUploadedImageUrl)
      .catch((uploadError: unknown) => {
        setError(uploadError instanceof Error ? uploadError.message : 'The photo could not be uploaded. Please try again.');
      })
      .finally(() => setUploading(false));
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) choosePhoto(file);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.current?.click();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading || saving) return;
    const finalImageUrl = imageLink.trim() || uploadedImageUrl;
    if (!finalImageUrl) {
      setError('Upload a photo or paste an image link before adding it.');
      return;
    }
    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set('imageUrl', finalImageUrl);
    setSaving(true);
    setError('');
    try {
      await onAdd(formData);
      form.reset();
      setPreviewUrl('');
      setUploadedImageUrl('');
      setImageLink('');
      setShowImageLink(false);
      setLinkerResetKey((n) => n + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The photo could not be added. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mb-6 grid gap-4 rounded-2xl border border-dashed border-stone-300 bg-white p-5 sm:grid-cols-2">
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Choose a lookbook photo"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) choosePhoto(file);
        }}
      />
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload Photo. Click or drop an image here."
        onClick={() => fileInput.current?.click()}
        onKeyDown={handleKeyDown}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={handleDrop}
        className={`relative grid min-h-44 cursor-pointer place-items-center overflow-hidden rounded-xl border border-stone-200 p-5 text-center transition-colors sm:col-span-2 ${dragging ? 'bg-stone-100 ring-2 ring-stone-400' : 'bg-stone-50 hover:bg-stone-100/70'}`}
      >
        {previewUrl ? (
          <img src={previewUrl} alt="Selected lookbook photo preview" className="absolute inset-0 h-full w-full object-contain" />
        ) : (
          <span><Upload size={26} strokeWidth={1.5} className="mx-auto text-stone-600" /><strong className="mt-2 block text-base font-semibold">Upload photo</strong><span className="mt-1 block text-xs text-stone-500">Click here or drop a photo</span></span>
        )}
        {uploading && (
          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-ink/80 px-4 py-3 text-sm font-medium text-white">
            <LoaderCircle size={18} className="animate-spin" /> Uploading photo…
          </span>
        )}
      </div>
      {previewUrl && <button type="button" onClick={() => { setPreviewUrl(''); setUploadedImageUrl(''); setError(''); }} className="min-h-11 rounded-[10px] border border-rose-200 px-4 text-sm font-medium text-rose-800 sm:col-span-2">Remove photo</button>}
      <button type="button" onClick={() => setShowImageLink((value) => !value)} className="text-sm font-semibold text-rose-800 underline underline-offset-2 sm:col-span-2">
        {showImageLink ? 'Hide image link' : 'Or paste image link'}
      </button>
      {showImageLink && (
        <label className="text-sm font-semibold text-stone-700 sm:col-span-2">Image link
          <input type="url" maxLength={2048} value={imageLink} onChange={(event) => setImageLink(event.target.value)} placeholder="https://…" required={!uploadedImageUrl} className="field-input mt-2" />
        </label>
      )}
      <label className="text-sm font-semibold text-stone-700">Photo name<input name="title" required maxLength={128} placeholder="For example, Soft glam look" className="field-input mt-2" /></label>
      <label className="text-sm font-semibold text-stone-700">Photo type<select name="category" defaultValue={categories[0] ?? ''} required className="field-input mt-2">{categories.map((category) => <option key={category} value={category}>{categoryLabel(category)}</option>)}</select></label>
      <PortfolioServiceLinker services={services} provider={provider} resetKey={linkerResetKey} />
      <label className="flex items-center gap-2 text-sm"><input name="featured" type="checkbox" value="true" /> Show this photo first</label>
      <input type="hidden" name="imageUrl" value={imageLink.trim() || uploadedImageUrl} />
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800 sm:col-span-2">{error}</p>}
      <button type="submit" disabled={uploading || saving} className="primary-button bg-ink disabled:opacity-60 sm:col-span-2">{uploading ? 'Uploading Photo…' : saving ? 'Adding Photo…' : 'Add Photo'}</button>
    </form>
  );
}

function CategorySequenceManager({
  categories,
  onSave,
}: {
  categories: string[];
  onSave: (categories: string[], change?: { renameFrom?: string; renameTo?: string; deleteCategory?: string; addedCategory?: string }) => Promise<void>;
}) {
  const [newCategory, setNewCategory] = useState('');
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(nextCategories: string[], change?: { renameFrom?: string; renameTo?: string; deleteCategory?: string; addedCategory?: string }): Promise<boolean> {
    setError('');
    setBusy(true);
    try {
      await onSave(nextCategories, change);
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Categories could not be saved. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function moveCategory(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= categories.length) return;
    const next = [...categories];
    [next[index], next[target]] = [next[target], next[index]];
    void save(next);
  }

  function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const category = newCategory.trim();
    if (!category || Array.from(category).length > 64) {
      setError('Enter a category name up to 64 characters long.');
      return;
    }
    if (categories.some((existing) => existing.toLocaleLowerCase() === category.toLocaleLowerCase())) {
      setError('That category already exists.');
      return;
    }
    void save([...categories, category], { addedCategory: category }).then((saved) => {
      if (saved) setNewCategory('');
    });
  }

  function renameCategory(category: string) {
    const renamed = renameValue.trim();
    if (!renamed || Array.from(renamed).length > 64) {
      setError('Enter a new category name up to 64 characters long.');
      return;
    }
    if (categories.some((existing) => existing !== category && existing.toLocaleLowerCase() === renamed.toLocaleLowerCase())) {
      setError('That category already exists.');
      return;
    }
    void save(categories.map((existing) => existing === category ? renamed : existing), {
      renameFrom: category,
      renameTo: renamed,
    }).then((saved) => {
      if (saved) setRenamingCategory(null);
    });
  }

  function deleteCategory(category: string) {
    void save(categories.filter((existing) => existing !== category), { deleteCategory: category });
  }

  return (
    <section className="mb-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
      <div>
        <p className="eyebrow">Set up your shop</p>
        <h3 className="font-display text-2xl">Your Categories &amp; Order</h3>
        <p className="mt-1 text-sm text-stone-500">Move categories to arrange them on your shop page. Existing items must be moved before their category can be deleted.</p>
      </div>
      <ol className="mt-4 space-y-2">
        {categories.map((category, index) => (
          <li key={category} className="flex flex-wrap items-center gap-2 rounded-xl bg-stone-50 p-2">
            <span className="grid h-8 min-w-8 place-items-center rounded-lg bg-stone-200/70 px-2 text-xs font-medium text-stone-800 tabular-nums">{index + 1}</span>
            {renamingCategory === category ? (
              <>
                <input aria-label="New category name" value={renameValue} maxLength={64} onChange={(event) => setRenameValue(event.target.value)} className="field-input min-w-0 flex-1 py-2" />
                <button type="button" disabled={busy} onClick={() => renameCategory(category)} className="min-h-10 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white disabled:opacity-50">Save name</button>
                <button type="button" onClick={() => setRenamingCategory(null)} className="min-h-10 rounded-lg border border-stone-200 px-3 text-xs font-medium">Cancel</button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1 font-medium">{categoryLabel(category)}</span>
                <button type="button" title="Move up" aria-label={`Move ${categoryLabel(category)} up`} disabled={busy || index === 0} onClick={() => moveCategory(index, -1)} className="grid h-10 w-10 place-items-center rounded-lg border border-stone-200 disabled:opacity-40"><ArrowUp size={16} /></button>
                <button type="button" title="Move down" aria-label={`Move ${categoryLabel(category)} down`} disabled={busy || index === categories.length - 1} onClick={() => moveCategory(index, 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-stone-200 disabled:opacity-40"><ArrowDown size={16} /></button>
                <button type="button" disabled={busy} onClick={() => { setRenamingCategory(category); setRenameValue(categoryLabel(category)); setError(''); }} className="min-h-10 rounded-lg border border-stone-200 px-3 text-xs font-medium disabled:opacity-50">Rename</button>
                <button type="button" disabled={busy || categories.length <= 1} onClick={() => deleteCategory(category)} className="min-h-10 rounded-lg border border-rose-200 px-3 text-xs font-medium text-rose-800 disabled:opacity-50">Delete</button>
              </>
            )}
          </li>
        ))}
      </ol>
      <form onSubmit={addCategory} className="mt-4 flex flex-wrap gap-2">
        <input aria-label="Add new category" value={newCategory} maxLength={64} onChange={(event) => setNewCategory(event.target.value)} placeholder="Add new category" className="field-input min-w-0 flex-1" />
        <button type="submit" disabled={busy} className="primary-button flex min-h-11 items-center gap-2 bg-ink disabled:opacity-50"><Plus size={16} /> Add</button>
      </form>
      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-800">{error}</p>}
    </section>
  );
}

function ProviderAvatar({ provider, className }: { provider: Provider; className: string }) {
  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-xl font-display font-semibold text-white ${className}`}
      style={{ backgroundColor: provider.accentColor || '#8b5e68' }}
    >
      {provider.logoUrl
        ? <img src={provider.logoUrl} alt={`${provider.name} logo`} decoding="async" className="h-full w-full object-cover" />
        : provider.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function BookingCalendar({
  bookings,
  services,
  view,
  date,
  dir = 'ltr',
  onSelect,
  onQuickAction,
  nextBooking,
  onJumpToNextBooking,
  onSelectDay,
}: {
  bookings: Booking[];
  services: Service[];
  view: 'day' | 'week';
  date: string;
  dir?: 'ltr' | 'rtl';
  onSelect: (booking: Booking) => void;
  onQuickAction?: (bookingId: string, patch: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>>) => void;
  nextBooking?: Booking;
  onJumpToNextBooking: (date: string) => void;
  onSelectDay: (date: string) => void;
}) {
  const firstDate = view === 'day' ? date : weekStart(date);
  const dates = Array.from({ length: view === 'day' ? 1 : 7 }, (_, index) => shiftDate(firstDate, index));
  const visibleBookings = bookings.filter((booking) => booking.bookingDate >= firstDate && booking.bookingDate <= dates[dates.length - 1]);

  function dayContent(day: string) {
    const dayBookings = visibleBookings
      .filter((booking) => booking.bookingDate === day)
      .sort((left, right) => left.startTime.localeCompare(right.startTime));
    return (
      <EmptyStateTransition
        isEmpty={dayBookings.length === 0}
        emptyContent={
          <p className="rounded-xl bg-white/70 px-3 py-5 text-center text-sm text-stone-500">No appointments today.</p>
        }
      >
        <div className="space-y-2">
          {dayBookings.map((booking) => {
            const details = parseBookingNotes(booking.notes, services, booking.serviceId);
            const primaryTitle = details.serviceNames[0] ?? services.find((service) => service.$id === booking.serviceId)?.title ?? 'Service';
            const extraCount = Math.max(0, details.serviceNames.length - 1);
            const quickActions: SwipeActionItem[] = onQuickAction
              ? [
                  ...(booking.bookingStatus === 'pending'
                    ? [
                        {
                          id: 'confirm',
                          label: 'Confirm',
                          tone: 'emerald' as const,
                          icon: <Check size={13} />,
                          onTrigger: () => onQuickAction(booking.$id, { depositStatus: 'verified', bookingStatus: 'confirmed' }),
                        },
                      ]
                    : []),
                  {
                    id: 'open',
                    label: 'Details',
                    tone: 'stone' as const,
                    icon: <Eye size={13} />,
                    onTrigger: () => onSelect(booking),
                  },
                ]
              : [];
            return (
              <SwipeActionRow key={booking.$id} dir={dir} actions={quickActions} className="rounded-xl">
                <button type="button" onClick={() => onSelect(booking)}
                  className={`block w-full rounded-xl border p-3 text-start transition-colors ${bookingColors(booking)}`}>
                  <span className="flex items-center justify-between gap-2 text-[11px] font-medium tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock3 size={12} /><bdi dir="ltr">{booking.startTime}–{booking.endTime}</bdi>
                      {details.totalDurationMinutes ? <span className="font-normal opacity-80">({formatDurationLabel(details.totalDurationMinutes)})</span> : null}
                    </span>
                    <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${booking.locationMode === 'home' ? 'bg-violet-100 text-violet-800' : 'bg-stone-100 text-stone-700'}`}>
                      {booking.locationMode === 'home' ? 'Home' : 'Studio'}
                    </span>
                  </span>
                  <span className="mt-2 block truncate text-sm font-semibold">{booking.clientName}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] opacity-85">
                    <span className="truncate">{primaryTitle}</span>
                    {extraCount > 0 && (
                      <span className="shrink-0 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-stone-800 tabular-nums">
                        +{extraCount} more
                      </span>
                    )}
                  </span>
                  {details.specialistName && (
                    <span className="mt-1 block truncate text-[10px] font-medium opacity-75">
                      Specialist: {details.specialistName}
                    </span>
                  )}
                  <span className="mt-2 inline-flex rounded-md bg-white/75 px-2 py-0.5 text-[10px] font-medium">
                    {bookingStatusLabel(booking)}
                  </span>
                </button>
              </SwipeActionRow>
            );
          })}
        </div>
      </EmptyStateTransition>
    );
  }

  return (
    <div>
      {visibleBookings.length === 0 && view === 'week' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">
          <p>No appointments in this week yet.</p>
          {nextBooking && (
            <button type="button" onClick={() => onJumpToNextBooking(nextBooking.bookingDate)} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 tabular-nums">
              Jump to next booking ({dateLabel(nextBooking.bookingDate, { month: 'short', day: 'numeric' })})
            </button>
          )}
        </div>
      )}
      {view === 'day' ? (
        <section className="rounded-2xl bg-stone-100 p-4 sm:p-5">
          <header className="mb-4 flex items-baseline justify-between gap-3">
            <h3 className="font-display text-xl">{dateLabel(date, { weekday: 'long' })}</h3>
            <time className="text-xs text-stone-500 tabular-nums">{dateLabel(date, { month: 'long', day: 'numeric', year: 'numeric' })}</time>
          </header>
          {dayContent(date)}
          {visibleBookings.length === 0 && nextBooking && (
            <button type="button" onClick={() => onJumpToNextBooking(nextBooking.bookingDate)} className="mt-4 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 tabular-nums">
              Jump to next booking ({dateLabel(nextBooking.bookingDate, { month: 'short', day: 'numeric' })})
            </button>
          )}
        </section>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-2xl bg-stone-100 p-3 md:block">
            <div className="grid min-w-[980px] grid-cols-7 gap-2">
              {dates.map((day) => (
                <section key={day} className="min-h-48 rounded-xl bg-white/75 p-2">
                  <header className="mb-2 border-b border-stone-200 pb-2">
                    <button type="button" onClick={() => onSelectDay(day)} className="w-full rounded-lg px-1 py-1 text-start transition-colors hover:bg-stone-100" aria-label={`Open ${dateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })}`}>
                      <h3 className="text-xs font-semibold">{dateLabel(day, { weekday: 'short' })}</h3>
                      <time className="text-[11px] text-stone-500 tabular-nums">{dateLabel(day, { month: 'short', day: 'numeric' })}</time>
                    </button>
                  </header>
                  {dayContent(day)}
                </section>
              ))}
            </div>
          </div>
          <div className="space-y-3 md:hidden">
            {dates.map((day) => (
              <section key={day} className="rounded-xl bg-stone-100 p-3">
                <header className="mb-2">
                  <button type="button" onClick={() => onSelectDay(day)} className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-start transition-colors hover:bg-white/70" aria-label={`Open ${dateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })}`}>
                    <h3 className="text-sm font-semibold">{dateLabel(day, { weekday: 'long' })}</h3>
                    <time className="text-xs text-stone-500 tabular-nums">{dateLabel(day, { month: 'short', day: 'numeric' })}</time>
                  </button>
                </header>
                {dayContent(day)}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function BookingDetails({
  booking,
  provider,
  service,
  services,
  busy,
  receiptPreview,
  receiptLoading,
  receiptError,
  onClose,
  onAction,
}: {
  booking: Booking;
  provider: Provider;
  service?: Service;
  services: Service[];
  busy: boolean;
  receiptPreview: { url: string; label: string; isImage: boolean } | null;
  receiptLoading: boolean;
  receiptError: string;
  onClose: () => void;
  onAction: (patch: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>>) => void;
}) {
  const parsedDetails = parseBookingNotes(booking.notes, services, booking.serviceId);
  const serviceSummaryTitle = parsedDetails.serviceNames.join(' + ') || service?.title || 'Service or rental';
  const resolvedServices = service && !services.some((s) => s.$id === service.$id) ? [...services, service] : services;
  const bookingCurrency = resolveReceiptCurrency(booking, resolvedServices, provider);
  const [pendingAction, setPendingAction] = useState<'completed' | 'cancelled' | null>(null);
  const [receiptImageLoading, setReceiptImageLoading] = useState(true);
  const [receiptImageError, setReceiptImageError] = useState(false);
  const [messageDraft, setMessageDraft] = useState(() =>
    buildBookingWhatsAppMessage(booking, serviceSummaryTitle, provider, 'providerToClient', bookingCurrency),
  );
  const [isMessageEdited, setIsMessageEdited] = useState(false);
  const [phoneCopied, setPhoneCopied] = useState(false);
  const [phoneCopyError, setPhoneCopyError] = useState('');
  const messageTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { bursts, triggerBurst } = useParticleBurst();
  const remainingBalance = Math.max(0, booking.totalPrice - booking.depositRequired);
  const actionService = serviceSummaryTitle;
  const actionDate = dateLabel(booking.bookingDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const whatsapp = bookingWhatsAppUrl(booking.clientWhatsapp, messageDraft);

  useEffect(() => {
    setReceiptImageLoading(true);
    setReceiptImageError(false);
  }, [booking.$id, receiptPreview?.url]);

  useEffect(() => {
    const baseMessage = buildBookingWhatsAppMessage(
      booking,
      actionService,
      provider,
      'providerToClient',
      bookingCurrency,
    );
    setMessageDraft(
      booking.depositStatus === 'verified' && booking.qrToken
        ? `${baseMessage}\n\nYour single-use check-in QR code: ${window.location.origin}/check-in/${booking.qrToken}`
        : baseMessage,
    );
    setIsMessageEdited(false);
  }, [
    booking.$id,
    booking.bookingStatus,
    booking.depositStatus,
    bookingCurrency,
    actionService,
    provider.name,
    provider.studioAddress,
    provider.instapayHandle,
    provider.vodafoneCashNumber,
    provider.bankakAccount,
  ]);

  useEffect(() => {
    setPhoneCopied(false);
    setPhoneCopyError('');
  }, [booking.$id]);

  async function copyPhoneNumber() {
    try {
      await navigator.clipboard.writeText(booking.clientWhatsapp);
      setPhoneCopied(true);
      setPhoneCopyError('');
      window.setTimeout(() => setPhoneCopied(false), 1800);
    } catch {
      setPhoneCopyError('Could not copy the phone number.');
    }
  }

  function confirmAction() {
    if (!pendingAction) return;
    onAction({ bookingStatus: pendingAction });
  }

  return (
    <div className="fixed inset-0 z-50">
      <ParticleBurstLayer bursts={bursts} />
      <button type="button" onClick={onClose} aria-label="Close booking details" className="absolute inset-0 bg-ink/50 backdrop-blur-[2px]" />
      <aside role="dialog" aria-modal="true" aria-labelledby="booking-detail-title" className="absolute bottom-0 end-0 flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl border-s border-stone-200 bg-paper shadow-[0_20px_50px_rgba(33,28,26,0.16)] sm:top-0 sm:h-full sm:max-h-none sm:max-w-lg sm:rounded-none">
        <ElasticScrollContainer className="flex-1 overflow-y-auto p-5 sm:p-7">
        <header className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{bookingStatusLabel(booking)}</p>
            <h2 id="booking-detail-title" className="mt-1 font-display text-3xl">{booking.clientName}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-stone-600">
              <Phone size={15} aria-hidden="true" />
              <bdi dir="ltr" className="tabular-nums">{booking.clientWhatsapp}</bdi>
              <button
                type="button"
                onClick={() => void copyPhoneNumber()}
                aria-live="polite"
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium text-ink transition-colors hover:bg-stone-50"
              >
                {phoneCopied ? <Check size={13} /> : <Copy size={13} />}
                {phoneCopied ? 'Copied' : 'Copy'}
              </button>
            </div>
            {phoneCopyError && <p role="status" className="mt-1 text-xs text-rose-700">{phoneCopyError}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-button"><X size={18} /></button>
        </header>

        <div className={`rounded-2xl border p-4 ${bookingColors(booking)}`}>
          <p className="eyebrow mb-3">Who & when</p>
          {parsedDetails.serviceNames.length > 1 ? (
            <div className="mb-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-xl tabular-nums">{parsedDetails.serviceNames.length} services</p>
                {parsedDetails.totalDurationMinutes ? (
                  <span className="rounded-md bg-white/80 px-2.5 py-0.5 text-xs font-medium text-stone-800 tabular-nums">
                    {formatDurationLabel(parsedDetails.totalDurationMinutes)} total
                  </span>
                ) : null}
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {parsedDetails.serviceNames.map((title, idx) => (
                  <li key={`${title}-${idx}`} className="rounded-md bg-white/85 px-2.5 py-1 text-xs font-medium text-stone-800">
                    {title}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="font-display text-xl">{serviceSummaryTitle}</p>
          )}
          <p className="flex items-center gap-2 text-sm font-medium tabular-nums"><CalendarDays size={16} />{dateLabel(booking.bookingDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
          <p className="mt-2 flex items-center gap-2 text-sm font-medium tabular-nums">
            <Clock3 size={16} /><bdi dir="ltr">{booking.startTime}–{booking.endTime}</bdi>
            {parsedDetails.totalDurationMinutes ? <span className="text-xs font-normal opacity-80">({formatDurationLabel(parsedDetails.totalDurationMinutes)})</span> : null}
          </p>
          {parsedDetails.specialistName && (
            <p className="mt-2 text-xs font-medium">Preferred specialist: <span className="rounded-md bg-white/85 px-2 py-0.5 text-stone-800">{parsedDetails.specialistName}</span></p>
          )}
          <span className={`mt-3 inline-flex rounded-md px-2.5 py-1 text-xs font-medium ${booking.locationMode === 'home' ? 'bg-violet-100 text-violet-800' : 'bg-stone-100 text-stone-700'}`}>
            {booking.locationMode === 'home' ? 'Home' : 'Studio'}
          </span>
          <p className="mt-3 text-sm">{booking.locationMode === 'home' ? booking.clientAddress || 'Home address not provided' : provider.studioAddress || 'Studio'}</p>
        </div>

        <div className="mt-4 space-y-4 rounded-2xl border border-stone-200 bg-white p-4">
          <h3 className="font-display text-2xl">Money & receipt</h3>
          <div className="tabular-nums">
            <p className="flex justify-between gap-3 text-sm"><span className="text-stone-500">Full price</span><strong>{formatCurrency(booking.totalPrice, bookingCurrency)}</strong></p>
            <p className="mt-2 flex justify-between gap-3 text-sm"><span className="text-stone-500">Deposit</span><strong>{formatCurrency(booking.depositRequired, bookingCurrency)}</strong></p>
            <p className="mt-2 flex justify-between gap-3 text-base font-semibold"><span>Left to pay</span><span>{formatCurrency(remainingBalance, bookingCurrency)}</span></p>
          </div>
          {(parsedDetails.extraDetails?.length || parsedDetails.onSiteFeeNote || parsedDetails.clientNotes) && (
            <div className="space-y-2 rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-700">
              {parsedDetails.extraDetails && parsedDetails.extraDetails.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-stone-500">Selected options & answers</p>
                  <ul className="mt-1 list-disc space-y-1 ps-4 text-xs">
                    {parsedDetails.extraDetails.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              {parsedDetails.onSiteFeeNote && (
                <p className="flex items-start gap-1.5 text-xs font-medium text-amber-900"><Pin size={13} className="mt-0.5 shrink-0" /> {parsedDetails.onSiteFeeNote}</p>
              )}
              {parsedDetails.clientNotes && (
                <div>
                  <p className="text-xs font-medium text-stone-500">Client notes</p>
                  <p className="mt-1 whitespace-pre-wrap">{parsedDetails.clientNotes}</p>
                </div>
              )}
            </div>
          )}
        </div>

        <section className="mt-4 rounded-2xl border border-stone-200 bg-white p-4" aria-labelledby="deposit-receipt-heading">
          {booking.depositRequired > 0 && booking.depositStatus !== 'verified' && (
            <div className="mb-3">
              <AdminBookingShareLinkButton
                bookingId={booking.$id}
                existingToken={booking.paymentShareToken}
                depositRequired={booking.depositRequired}
                currencyLabel={bookingCurrency}
                studioName={provider.name}
                serviceTitle={serviceSummaryTitle}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="deposit-receipt-heading" className="font-display text-xl">Deposit receipt</h3>
            {booking.depositReceiptUrl ? (
              <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">
                {booking.depositStatus === 'verified' ? 'Verified' : 'Review deposit'}
              </span>
            ) : (
              <span className="rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">No receipt uploaded yet</span>
            )}
          </div>
          {(booking.aiVerificationNote || booking.depositStatus === 'verified') && (() => {
            const rawNote = booking.aiVerificationNote?.trim() ?? '';
            const outcome = classifyReceiptOutcome(booking);
            const note = rawNote.replace(/^(?:AI|MANUAL)_(?:APPROVED|REJECTED|REVIEW|UNVERIFIED):\s*/i, '');
            const badgeLabel =
              outcome === 'ai_approved'
                ? 'AI approved'
                : outcome === 'manual_approved'
                  ? 'Manually approved'
                  : outcome === 'rejected'
                    ? rawNote.startsWith('MANUAL_REJECTED:')
                      ? 'Rejected by owner'
                      : 'AI rejected — receipt not accepted'
                    : rawNote.startsWith('AI_UNVERIFIED:')
                      ? 'Not verified — clearer receipt needed'
                      : 'Manual review';
            const isWarning = outcome === 'rejected' || outcome === 'pending_review';
            return (
              <div className={`mt-3 rounded-xl border p-3 ${isWarning ? 'border-amber-200 bg-amber-50 text-amber-950' : 'border-emerald-200 bg-emerald-50 text-emerald-950'}`}>
                <span className={`inline-flex rounded-md px-2.5 py-0.5 text-xs font-medium ${isWarning ? 'bg-amber-200 text-amber-950' : 'bg-emerald-200 text-emerald-950'}`}>
                  {badgeLabel}
                </span>
                {note && <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{note}</p>}
              </div>
            );
          })()}
          {booking.depositReceiptUrl && (
            <div className="mt-3">
              {receiptLoading ? (
                <div className="grid min-h-40 place-items-center rounded-xl bg-stone-50 text-sm text-stone-500">Loading deposit receipt…</div>
              ) : receiptError || !receiptPreview ? (
                <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm leading-6 text-rose-800">
                  {receiptError || 'The deposit receipt could not be displayed.'}
                </div>
              ) : receiptPreview.isImage ? (
                <div className="relative grid min-h-40 place-items-center overflow-hidden rounded-xl bg-stone-100">
                  {receiptImageLoading && !receiptImageError && (
                    <p className="absolute z-10 text-sm text-stone-500">Loading image preview…</p>
                  )}
                  {receiptImageError ? (
                    <p role="alert" className="p-5 text-center text-sm text-rose-800">This image preview could not be displayed. Open it at full size to try again.</p>
                  ) : (
                    <img
                      src={receiptPreview.url}
                      alt={receiptPreview.label}
                      onLoad={() => setReceiptImageLoading(false)}
                      onError={() => { setReceiptImageLoading(false); setReceiptImageError(true); }}
                      className={`max-h-72 w-full object-contain transition-opacity ${receiptImageLoading ? 'opacity-0' : 'opacity-100'}`}
                    />
                  )}
                </div>
              ) : (
                <iframe
                  title={receiptPreview.label}
                  src={receiptPreview.url}
                  className="h-72 w-full rounded-xl border border-stone-200"
                />
              )}
              {receiptPreview && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href={receiptPreview.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 px-4 text-xs font-medium transition-colors hover:bg-stone-50"
                  >
                    View full size
                  </a>
                  <a
                    href={receiptPreview.url}
                    download={`zahya-receipt-${booking.bookingDate}-${booking.depositTransactionRef || booking.$id}.${receiptPreview.isImage ? 'jpg' : 'pdf'}`}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-ink px-4 text-xs font-medium text-white transition-colors hover:bg-stone-800"
                  >
                    <Download size={13} /> Download receipt
                  </a>
                </div>
              )}
            </div>
          )}
        </section>

        <div className="mt-4 grid gap-3 border-t border-stone-200 pt-4">
          <div>
            <div className="mb-1 flex items-center justify-between gap-3">
              <label htmlFor="booking-whatsapp-message" className="text-xs font-medium text-stone-700">
                WhatsApp message (you can edit before sending)
              </label>
              {isMessageEdited && (
                <button
                  type="button"
                  onClick={() => {
                    setMessageDraft(
                      buildBookingWhatsAppMessage(booking, actionService, provider, 'providerToClient', bookingCurrency),
                    );
                    setIsMessageEdited(false);
                  }}
                  className="text-xs font-medium text-stone-600 underline underline-offset-2 hover:text-ink"
                >
                  Reset
                </button>
              )}
            </div>
            <textarea
              ref={messageTextareaRef}
              id="booking-whatsapp-message"
              rows={4}
              value={messageDraft}
              onChange={(event) => {
                setMessageDraft(event.target.value);
                setIsMessageEdited(true);
              }}
              className="field-input min-h-24 resize-y text-sm leading-5"
            />
            <SelectionFloatingToolbar
              targetRef={messageTextareaRef}
              value={messageDraft}
              onChangeValue={(next) => {
                setMessageDraft(next);
                setIsMessageEdited(true);
              }}
            />
          </div>
          <a href={whatsapp} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-center gap-2 rounded-[10px] bg-emerald-700 px-4 text-center text-sm font-medium text-white transition-colors hover:bg-emerald-800">
            <MessageCircle size={18} /> Send WhatsApp reminder
          </a>
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
            <label htmlFor="booking-manual-status" className="block text-sm font-semibold text-stone-900">Appointment status</label>
            <select
              id="booking-manual-status"
              value={booking.bookingStatus}
              disabled={busy}
              onChange={(event) => {
                const nextStatus = event.target.value as BookingStatus;
                if (nextStatus === 'cancelled' || nextStatus === 'completed') setPendingAction(nextStatus);
                else if (nextStatus !== booking.bookingStatus) onAction({ bookingStatus: nextStatus });
              }}
              className="field-input mt-2 min-h-11"
            >
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked In</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
              <option value="expired">Expired</option>
            </select>
            <p className="mt-2 text-xs leading-5 text-stone-600">Cancelled bookings remain in your records and their time slot is released.</p>
          </div>
          {booking.bookingStatus === 'pending' && (
            <button type="button" onClick={(event) => { triggerBurst(event.currentTarget, '#10b981'); onAction({ depositStatus: 'verified', bookingStatus: 'confirmed' }); }}
              disabled={busy}
              className="flex min-h-12 items-center justify-center gap-2 rounded-[10px] bg-emerald-800 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-900 disabled:opacity-50">
              <Check size={17} /> {busy ? 'Saving…' : 'Approve deposit & confirm'}
            </button>
          )}
          <button type="button" onClick={() => setPendingAction('completed')} disabled={busy} className="min-h-12 rounded-[10px] border border-stone-300 bg-white px-5 text-sm font-medium transition-colors hover:bg-stone-50 disabled:opacity-50">
            Finish appointment
          </button>
          <button type="button" onClick={() => setPendingAction('cancelled')} disabled={busy} className="min-h-12 rounded-[10px] border border-rose-200 bg-rose-50 px-5 text-sm font-medium text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50">
            Cancel booking
          </button>
        </div>
        </ElasticScrollContainer>
      </aside>
      {pendingAction && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="booking-action-title" aria-describedby="booking-action-description">
          <section className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-[0_20px_50px_rgba(33,28,26,0.16)] sm:p-7">
            <p className={`eyebrow ${pendingAction === 'cancelled' ? 'text-rose-700' : 'text-emerald-700'}`}>
              {pendingAction === 'completed' ? 'Complete booking' : 'Cancel booking'}
            </p>
            <h3 id="booking-action-title" className="mt-2 font-display text-3xl">
              {pendingAction === 'completed' ? 'Mark this booking completed?' : 'Cancel this booking?'}
            </h3>
            <p id="booking-action-description" className="mt-3 text-sm leading-6 text-stone-600">
              {pendingAction === 'completed'
                ? 'Confirm that this appointment or rental is finished.'
                : 'Please confirm that you want to cancel this booking.'}
            </p>
            <div className="mt-4 rounded-xl bg-stone-50 p-4 text-sm">
              <p className="font-semibold">{booking.clientName}</p>
              <p className="mt-1 text-stone-600">{actionService}</p>
              <p className="mt-2 text-xs text-stone-500 tabular-nums">{actionDate} · <bdi dir="ltr">{booking.startTime}–{booking.endTime}</bdi></p>
            </div>
            <p className={`mt-4 text-xs leading-5 ${pendingAction === 'cancelled' ? 'text-rose-800' : 'text-stone-600'}`}>
              {pendingAction === 'completed'
                ? 'This booking will be marked completed and retained in your records.'
                : 'This booking will be marked cancelled and retained in your records. Its time will be released for someone else to book.'}
            </p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setPendingAction(null)} disabled={busy}
                className="min-h-11 rounded-[10px] border border-stone-300 bg-white px-4 text-xs font-medium transition-colors hover:bg-stone-50 disabled:opacity-50">
                {pendingAction === 'completed' ? 'Keep booking' : 'Go back'}
              </button>
              {pendingAction === 'cancelled' ? (
                <HoldToConfirmButton
                  onConfirm={confirmAction}
                  disabled={busy}
                  holdLabel="Hold"
                  fillClassName="bg-black/25"
                  className="min-h-11 rounded-[10px] bg-rose-700 px-4 text-xs font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-wait disabled:opacity-60"
                >
                  {busy ? 'Please wait…' : 'Hold to cancel booking'}
                </HoldToConfirmButton>
              ) : (
                <button type="button" onClick={confirmAction} disabled={busy}
                  className="min-h-11 rounded-[10px] bg-emerald-700 px-4 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60">
                  {busy ? 'Please wait…' : 'Finish appointment'}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
