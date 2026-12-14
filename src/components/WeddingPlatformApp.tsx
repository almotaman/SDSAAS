'use client';

import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Clock3,
  Copy,
  ExternalLink,
  Heart,
  Link2,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Store,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import CustomerAuthBar from '@/components/CustomerAuthBar';
import type { CustomerAccountProfile } from '@/lib/customerClient';
import { EmptyStateTransition, HoldToConfirmButton } from '@/components/MotionPrimitives';
import type { BookingApiResponse } from '@/lib/bookingStreamClient';
import { resolveProviderCategories } from '@/lib/categories';
import { formatConfiguredDepositPrice, formatConfiguredServicePrice, formatCurrency, servicePriceLines } from '@/lib/currencyPricing';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { formatDurationLabel, type PublicSpecialist } from '@/lib/multiServiceBooking';
import { buildPaymentShareWhatsappUrl } from '@/lib/paymentShare';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { BUSINESS_VERTICALS, parseServiceConfig, parseStoreConfig } from '@/lib/storefrontConfig';
import { getStorefrontCopy, localizedCategory, readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';

const BookingDrawer = dynamic(() => import('@/components/BookingDrawer'), { ssr: false });
import {
  WEDDING_STAGES,
  WEDDING_TEMPLATE_META,
  buildWeddingInviteUrl,
  normalizeInviteConfig,
  providerMatchesWeddingStage,
  resolveProviderWeddingStages,
  summarizeWeddingProgress,
  type WeddingCalendarEvent,
  type WeddingInviteConfig,
  type WeddingInviteTemplate,
  type WeddingRecommendation,
  type WeddingStageKey,
  type WeddingTask,
  type WeddingWorkspace,
} from '@/lib/wedding';
import type { Provider, Service } from '@/types/booking';

const LOCAL_STORAGE_KEY = 'zahya_wedding_workspace_v1';

interface LinkedBookingSummary {
  $id: string;
  providerId: string;
  providerName: string;
  providerSlug: string;
  serviceTitle: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  depositRequired: number;
  currency: 'EGP' | 'SDG';
  depositStatus: 'unpaid' | 'pending_review' | 'verified';
  bookingStatus: string;
  paymentShareToken: string;
  paymentShareUrl: string;
  qrPassUrl: string;
}

interface WorkspaceRsvp {
  $id: string;
  guestName: string;
  guestPhone: string;
  attendance: 'yes' | 'no' | 'maybe';
  guestsCount: number;
  wishes: string;
  createdAt: string;
}

interface CatalogRecommendation extends WeddingRecommendation {
  providerName?: string;
  providerSlug?: string;
  providerLogoUrl?: string;
  serviceTitle?: string;
}

interface CatalogProvider extends Provider {
  weddingStageTags?: WeddingStageKey[];
  servicesCount?: number;
}

type ActiveTab = 'journey' | 'calendar' | 'services' | 'budget' | 'invite';

export default function WeddingPlatformApp({
  telegramMode = false,
  telegramUserId = '',
}: {
  telegramMode?: boolean;
  telegramUserId?: string;
}) {
  const [lang, setLang] = useState<UiLang>(() => (typeof window !== 'undefined' ? readSavedUiLang() : 'ar'));
  const isAr = lang === 'ar';

  const [booting, setBooting] = useState(true);
  const [customerUser, setCustomerUser] = useState<CustomerAccountProfile | null>(null);
  const [workspace, setWorkspace] = useState<WeddingWorkspace | null>(null);
  const [tasks, setTasks] = useState<WeddingTask[]>([]);
  const [events, setEvents] = useState<WeddingCalendarEvent[]>([]);
  const [inviteConfig, setInviteConfig] = useState<WeddingInviteConfig>(() => normalizeInviteConfig(''));
  const [rsvps, setRsvps] = useState<WorkspaceRsvp[]>([]);
  const [linkedBookings, setLinkedBookings] = useState<LinkedBookingSummary[]>([]);

  // Catalog (Providers + Superadmin Recommendations)
  const [providers, setProviders] = useState<CatalogProvider[]>([]);
  const [servicesByProvider, setServicesByProvider] = useState<Record<string, Service[]>>({});
  const [specialistsByProvider, setSpecialistsByProvider] = useState<Record<string, PublicSpecialist[]>>({});
  const [recommendations, setRecommendations] = useState<CatalogRecommendation[]>([]);

  // UI Navigation & Filters
  const [tab, setTab] = useState<ActiveTab>('journey');
  const [stageFilter, setStageFilter] = useState<WeddingStageKey | 'all'>('all');
  const [providerSearchQuery, setProviderSearchQuery] = useState('');
  const [selectedStudioId, setSelectedStudioId] = useState<string | null>(null);
  const [studioCategoryFilter, setStudioCategoryFilter] = useState<string>('__all__');
  const [saving, setSaving] = useState(false);
  const [saveToast, setSaveToast] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [selectedServiceIdsByProvider, setSelectedServiceIdsByProvider] = useState<Record<string, string[]>>({});
  const [bookingDrawerTarget, setBookingDrawerTarget] = useState<{
    provider: Provider;
    services: Service[];
    specialists: PublicSpecialist[];
  } | null>(null);

  // Onboarding Form State
  const [brideName, setBrideName] = useState('');
  const [groomName, setGroomName] = useState('');
  const [weddingDate, setWeddingDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 90);
    return d.toISOString().slice(0, 10);
  });
  const [city, setCity] = useState('');
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>('EGP');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Quick Add Task Form
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskStage, setNewTaskStage] = useState<WeddingStageKey>('venue');
  const [newTaskCost, setNewTaskCost] = useState('');

  // Quick Add Event Form
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventStage, setNewEventStage] = useState<WeddingStageKey>('venue');
  const [newEventDate, setNewEventDate] = useState('');
  const [newEventTime, setNewEventTime] = useState('19:00');
  const [newEventLocation, setNewEventLocation] = useState('');

  const persistLocalRef = useCallback((ws: WeddingWorkspace) => {
    try {
      localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify({ slug: ws.workspaceSlug, token: ws.accessToken }),
      );
    } catch {
      // Non-fatal
    }
  }, []);

  const loadWorkspaceByRef = useCallback(async (slug: string, token: string) => {
    const response = await fetch(
      `/api/wedding/workspaces/${encodeURIComponent(slug)}?t=${encodeURIComponent(token)}`,
      {
        credentials: 'same-origin',
        headers: { 'x-wedding-token': token },
        cache: 'no-store',
      },
    );
    if (!response.ok) return false;
    const payload = (await response.json()) as {
      workspace: WeddingWorkspace;
      tasks: WeddingTask[];
      events: WeddingCalendarEvent[];
      inviteConfig: WeddingInviteConfig;
      rsvps: WorkspaceRsvp[];
      linkedBookings: LinkedBookingSummary[];
    };
    setWorkspace(payload.workspace);
    setTasks(payload.tasks ?? []);
    setEvents(payload.events ?? []);
    setInviteConfig(payload.inviteConfig);
    setRsvps(payload.rsvps ?? []);
    setLinkedBookings(payload.linkedBookings ?? []);
    persistLocalRef(payload.workspace);
    return true;
  }, [persistLocalRef]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const catalogPromise = fetch('/api/wedding/catalog', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : {}))
          .catch(() => ({}));

        let loadedWs = false;
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const wsSlug = params.get('ws') || '';
          const wsToken = params.get('t') || '';
          if (wsSlug && wsToken) {
            loadedWs = await loadWorkspaceByRef(wsSlug, wsToken);
          }
          if (!loadedWs) {
            const rawSaved = localStorage.getItem(LOCAL_STORAGE_KEY);
            if (rawSaved) {
              const saved = JSON.parse(rawSaved) as { slug?: string; token?: string };
              if (saved.slug && saved.token) {
                loadedWs = await loadWorkspaceByRef(saved.slug, saved.token);
              }
            }
          }
          if (!loadedWs) {
            const accountWsRes = await fetch('/api/wedding/workspaces', {
              credentials: 'same-origin',
              cache: 'no-store',
            }).catch(() => null);
            if (accountWsRes?.ok) {
              const data = (await accountWsRes.json()) as { workspaces?: WeddingWorkspace[] };
              const latest = data.workspaces?.[0];
              if (latest?.workspaceSlug && latest?.accessToken) {
                loadedWs = await loadWorkspaceByRef(latest.workspaceSlug, latest.accessToken);
              }
            }
          }
        }

        const cat = (await catalogPromise) as {
          providers?: CatalogProvider[];
          servicesByProvider?: Record<string, Service[]>;
          specialistsByProvider?: Record<string, PublicSpecialist[]>;
          recommendations?: CatalogRecommendation[];
        };
        if (!active) return;
        setProviders(cat.providers ?? []);
        setServicesByProvider(cat.servicesByProvider ?? {});
        setSpecialistsByProvider(cat.specialistsByProvider ?? {});
        setRecommendations(cat.recommendations ?? []);
      } finally {
        if (active) setBooting(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [loadWorkspaceByRef]);

  const refreshWeddingLive = useCallback(async () => {
    try {
      const res = await fetch('/api/wedding/catalog', { cache: 'no-store' });
      if (res.ok) {
        const cat = (await res.json()) as {
          providers?: CatalogProvider[];
          servicesByProvider?: Record<string, Service[]>;
          specialistsByProvider?: Record<string, PublicSpecialist[]>;
          recommendations?: CatalogRecommendation[];
        };
        setProviders(cat.providers ?? []);
        setServicesByProvider(cat.servicesByProvider ?? {});
        setSpecialistsByProvider(cat.specialistsByProvider ?? {});
        setRecommendations(cat.recommendations ?? []);
      }
      if (workspace?.workspaceSlug && workspace?.accessToken) {
        await loadWorkspaceByRef(workspace.workspaceSlug, workspace.accessToken);
      }
    } catch {
      // Keep visible state if offline
    }
  }, [loadWorkspaceByRef, workspace?.accessToken, workspace?.workspaceSlug]);

  useZahyaLiveSync({
    tables: [
      'wedding_recommendations',
      'providers',
      'wedding_workspaces',
      'wedding_rsvps',
      'bookings',
    ],
    onSync: () => {
      void refreshWeddingLive();
    },
  });

  function toggleLang() {
    const next: UiLang = isAr ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  function showToast(text: string) {
    setSaveToast(text);
    window.setTimeout(() => setSaveToast((cur) => (cur === text ? '' : cur)), 2400);
  }

  function copyValue(id: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? '' : cur)), 1800);
    });
  }

  async function saveWorkspacePatch(patch: Record<string, unknown>, toastMsg?: string) {
    if (!workspace) return;
    setSaving(true);
    try {
      const response = await fetch(
        `/api/wedding/workspaces/${encodeURIComponent(workspace.workspaceSlug)}`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'x-wedding-token': workspace.accessToken,
          },
          body: JSON.stringify(patch),
        },
      );
      if (response.ok) {
        const result = (await response.json()) as {
          workspace: WeddingWorkspace;
          tasks: WeddingTask[];
          events: WeddingCalendarEvent[];
          inviteConfig: WeddingInviteConfig;
          rsvps: WorkspaceRsvp[];
          linkedBookings: LinkedBookingSummary[];
        };
        setWorkspace(result.workspace);
        setTasks(result.tasks);
        setEvents(result.events);
        setInviteConfig(result.inviteConfig);
        setRsvps(result.rsvps);
        setLinkedBookings(result.linkedBookings);
        if (toastMsg) showToast(toastMsg);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleStartWedding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreateError('');
    setCreating(true);
    try {
      const response = await fetch('/api/wedding/workspaces', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brideName,
          groomName,
          weddingDate,
          city,
          currency,
          ...(telegramUserId ? { telegramUserId } : {}),
        }),
      });
      const result = (await response.json()) as {
        error?: string;
        workspace?: WeddingWorkspace;
        tasks?: WeddingTask[];
        events?: WeddingCalendarEvent[];
        inviteConfig?: WeddingInviteConfig;
        rsvps?: WorkspaceRsvp[];
        linkedBookings?: LinkedBookingSummary[];
      };
      if (!response.ok || !result.workspace) {
        throw new Error(result.error ?? 'Could not create your wedding plan.');
      }
      setWorkspace(result.workspace);
      setTasks(result.tasks ?? []);
      setEvents(result.events ?? []);
      setInviteConfig(result.inviteConfig ?? normalizeInviteConfig(''));
      setRsvps(result.rsvps ?? []);
      setLinkedBookings(result.linkedBookings ?? []);
      persistLocalRef(result.workspace);
      showToast(isAr ? 'تم تجهيز خطة فرحكم' : 'Your wedding plan is ready');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create plan.');
    } finally {
      setCreating(false);
    }
  }

  function handleToggleTask(taskId: string) {
    const updated = tasks.map((item) =>
      item.id === taskId ? { ...item, done: !item.done } : item,
    );
    setTasks(updated);
    void saveWorkspacePatch({ tasks: updated });
  }

  function handleUpdateTaskMoney(taskId: string, field: 'estimatedCost' | 'paidAmount', value: number) {
    const clean = Math.max(0, Number.isFinite(value) ? value : 0);
    const updated = tasks.map((item) =>
      item.id === taskId ? { ...item, [field]: clean } : item,
    );
    setTasks(updated);
    void saveWorkspacePatch({ tasks: updated });
  }

  function handleDeleteTask(taskId: string) {
    const updated = tasks.filter((item) => item.id !== taskId);
    setTasks(updated);
    void saveWorkspacePatch({ tasks: updated }, isAr ? 'تم حذف المهمة' : 'Task removed');
  }

  function handleAddTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newTaskTitle.trim()) return;
    const nextTask: WeddingTask = {
      id: `task_${Date.now().toString(36)}`,
      stage: newTaskStage,
      titleAr: newTaskTitle.trim(),
      titleEn: newTaskTitle.trim(),
      dueDate: workspace?.weddingDate || weddingDate,
      done: false,
      estimatedCost: Math.max(0, Number(newTaskCost) || 0),
      paidAmount: 0,
      payerLabel: isAr ? 'العروس / العريس' : 'Couple',
    };
    const updated = [nextTask, ...tasks];
    setTasks(updated);
    setNewTaskTitle('');
    setNewTaskCost('');
    void saveWorkspacePatch({ tasks: updated }, isAr ? 'تمت إضافة المهمة' : 'Task added');
  }

  function handleAddEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newEventTitle.trim() || !newEventDate) return;
    const nextEv: WeddingCalendarEvent = {
      id: `ev_${Date.now().toString(36)}`,
      stage: newEventStage,
      titleAr: newEventTitle.trim(),
      titleEn: newEventTitle.trim(),
      date: newEventDate,
      time: newEventTime || '19:00',
      location: newEventLocation.trim(),
    };
    const updated = [...events, nextEv].sort((a, b) => a.date.localeCompare(b.date));
    setEvents(updated);
    setNewEventTitle('');
    setNewEventLocation('');
    void saveWorkspacePatch({ events: updated }, isAr ? 'تمت إضافة الموعد للتقويم' : 'Added to wedding calendar');
  }

  function handleDeleteEvent(eventId: string) {
    const updated = events.filter((ev) => ev.id !== eventId);
    setEvents(updated);
    void saveWorkspacePatch({ events: updated });
  }

  function toggleWeddingServiceSelection(providerId: string, serviceId: string) {
    setSelectedServiceIdsByProvider((prev) => {
      const current = prev[providerId] ?? [];
      const next = current.includes(serviceId)
        ? current.filter((id) => id !== serviceId)
        : [...current, serviceId];
      return { ...prev, [providerId]: next };
    });
  }

  function openZahyaBookingDrawer(prov: CatalogProvider, servicesToBook: Service[]) {
    if (servicesToBook.length === 0) return;
    setBookingDrawerTarget({
      provider: prov,
      services: servicesToBook,
      specialists: specialistsByProvider[prov.$id] ?? [],
    });
  }

  function handleBookedFromDrawer(result: BookingApiResponse) {
    if (workspace) {
      void loadWorkspaceByRef(workspace.workspaceSlug, workspace.accessToken);
    }
    showToast(
      isAr
        ? `تم تسجيل طلب الحجز${result.paymentShareToken ? ' مع رابط الدفع للعريس' : ''}`
        : `Booking saved${result.paymentShareToken ? ' with Groom Payment Link' : ''}`,
    );
  }

  const handleCustomerAuthChange = useCallback(
    async (nextUser: CustomerAccountProfile | null) => {
      setCustomerUser(nextUser);
      if (nextUser) {
        if (workspace && !workspace.ownerUserId) {
          await fetch(`/api/wedding/workspaces/${encodeURIComponent(workspace.workspaceSlug)}`, {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'x-wedding-token': workspace.accessToken,
            },
            body: JSON.stringify({}),
          })
            .then(() => loadWorkspaceByRef(workspace.workspaceSlug, workspace.accessToken))
            .catch(() => undefined);
        } else if (!workspace) {
          const res = await fetch('/api/wedding/workspaces', {
            credentials: 'same-origin',
            cache: 'no-store',
          }).catch(() => null);
          if (res?.ok) {
            const data = (await res.json()) as { workspaces?: WeddingWorkspace[] };
            const latest = data.workspaces?.[0];
            if (latest?.workspaceSlug && latest?.accessToken) {
              await loadWorkspaceByRef(latest.workspaceSlug, latest.accessToken);
            }
          }
        }
      } else if (workspace?.ownerUserId) {
        setWorkspace(null);
        setTasks([]);
        setEvents([]);
        setRsvps([]);
        setLinkedBookings([]);
        try {
          localStorage.removeItem(LOCAL_STORAGE_KEY);
        } catch {
          // Non-fatal
        }
      }
    },
    [loadWorkspaceByRef, workspace],
  );

  const progress = useMemo(
    () =>
      summarizeWeddingProgress(
        tasks,
        workspace?.budgetTotal ?? 0,
        workspace?.weddingDate ?? '',
      ),
    [tasks, workspace?.budgetTotal, workspace?.weddingDate],
  );

  const visibleTasks = useMemo(
    () => (stageFilter === 'all' ? tasks : tasks.filter((t) => t.stage === stageFilter)),
    [stageFilter, tasks],
  );

  const stageProviderCounts = useMemo(() => {
    const counts = new Map<WeddingStageKey, number>();
    for (const st of WEDDING_STAGES) {
      counts.set(st.key, providers.filter((p) => providerMatchesWeddingStage(p, st.key)).length);
    }
    return counts;
  }, [providers]);

  const visibleProviders = useMemo(() => {
    const q = providerSearchQuery.trim().toLowerCase();
    return providers.filter((p) => {
      if (!providerMatchesWeddingStage(p, stageFilter)) return false;
      if (!q) return true;
      const provServices = servicesByProvider[p.$id] ?? [];
      const cfg = parseStoreConfig(p.storeConfig);
      const vertical = BUSINESS_VERTICALS[cfg.businessType];
      const haystack = [
        p.name,
        p.tagline,
        p.studioAddress,
        cfg.customCategory ?? '',
        vertical.labelAr,
        vertical.labelEn,
        ...provServices.map((s) => `${s.title} ${s.category} ${s.description ?? ''}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [providers, providerSearchQuery, servicesByProvider, stageFilter]);

  const activeStudio = useMemo(
    () => (selectedStudioId ? providers.find((p) => p.$id === selectedStudioId) ?? null : null),
    [providers, selectedStudioId],
  );

  const visibleRecommendations = useMemo(() => {
    const q = providerSearchQuery.trim().toLowerCase();
    return recommendations.filter((r) => {
      if (stageFilter !== 'all' && r.stageKey !== stageFilter) return false;
      if (!q) return true;
      const text = `${r.titleAr} ${r.titleEn} ${r.descriptionAr} ${r.descriptionEn} ${r.providerName ?? ''} ${r.serviceTitle ?? ''}`.toLowerCase();
      return text.includes(q);
    });
  }, [providerSearchQuery, recommendations, stageFilter]);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://wedding.zahya.tech';
  const partnerShareUrl = workspace
    ? `${origin}/wedding?ws=${encodeURIComponent(workspace.workspaceSlug)}&t=${encodeURIComponent(workspace.accessToken)}`
    : '';
  const liveInviteUrl = workspace
    ? buildWeddingInviteUrl(
        workspace.workspaceSlug,
        typeof window !== 'undefined' && window.location.hostname.startsWith('wedding.')
          ? window.location.origin
          : 'https://wedding.zahya.tech',
      )
    : '';

  if (booting) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f8f6f1] p-6">
        <div className="w-full max-w-md space-y-3 rounded-2xl border border-stone-200/80 bg-white p-8 text-center">
          <Heart className="mx-auto text-[#8b1e2b]" size={26} strokeWidth={1.5} />
          <p className="font-display text-xl font-medium text-stone-900">
            {isAr ? 'جاري تجهيز منصة فرحكم…' : 'Loading Zahya Weddings…'}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#f8f6f1] pb-16 text-stone-900"
    >
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-[#f8f6f1]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#8b1e2b] text-white">
              <Heart size={16} strokeWidth={1.5} className="fill-white/90" />
            </span>
            <div>
              <p className="text-[11px] font-medium text-[#8b1e2b]" dir="ltr">
                wedding.zahya.tech
              </p>
              <h1 className="font-display text-lg font-medium leading-none text-stone-900 sm:text-xl">
                {isAr ? 'زاهية للأفراح' : 'Zahya Weddings'}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!telegramMode && (
              <a
                href="https://www.zahya.tech/"
                className="hidden rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50 sm:inline-flex"
              >
                {isAr ? 'متاجر زاهية' : 'Zahya directory'}
              </a>
            )}
            <button
              type="button"
              onClick={toggleLang}
              className="rounded-lg border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50"
            >
              {isAr ? 'English' : 'العربية'}
            </button>
            <CustomerAuthBar
              lang={lang}
              compact
              portal="wedding"
              onAuthChange={(u) => void handleCustomerAuthChange(u)}
            />
          </div>
        </div>
      </header>

      {saveToast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-stone-700 bg-[#271d1a] px-4 py-2 text-xs font-medium text-white shadow-sm">
          {saveToast}
        </div>
      )}

      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {!workspace ? (
          /* 5-Year-Old Simple Onboarding */
          <section className="mx-auto grid max-w-4xl gap-6 lg:grid-cols-[1.1fr_.9fr]">
            <div className="rounded-2xl border border-stone-200/80 bg-white p-6 sm:p-8">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-3 py-1 text-xs font-medium text-[#8b1e2b]">
                <Heart size={13} strokeWidth={1.5} />
                {customerUser
                  ? isAr
                    ? `مسجل بحساب العميل: ${customerUser.name} — خطتكم تحفظ تلقائياً`
                    : `Signed in as ${customerUser.name} — plan auto-saves`
                  : isAr
                    ? 'إعداد بخطوة واحدة — دون الحاجة لتسجيل الدخول'
                    : '1-step setup — no login required'}
              </span>
              <h2 className="mt-4 font-display text-3xl font-medium leading-snug text-stone-900 sm:text-4xl">
                {isAr
                  ? 'رتّبوا فرحكم كله من مكان واحد'
                  : 'Plan every step of your wedding together'}
              </h2>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                {isAr
                  ? 'أدخل اسم العروس والعريس وتاريخ الفرح لتجهيز قائمة المهام والتقويم والميزانية وروابط الدفع والدعوة الإلكترونية مباشرة.'
                  : 'Enter bride & groom names and wedding date to unlock your checklist, calendar, groom payment links, curated studios, and E-Invite.'}
              </p>

              <form onSubmit={handleStartWedding} className="mt-6 space-y-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'اسم العروس *' : 'Bride name *'}
                    </label>
                    <input
                      required
                      type="text"
                      value={brideName}
                      onChange={(e) => setBrideName(e.target.value)}
                      placeholder={isAr ? 'مثلاً سارة' : 'e.g. Sara'}
                      className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#8b1e2b]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'اسم العريس *' : 'Groom name *'}
                    </label>
                    <input
                      required
                      type="text"
                      value={groomName}
                      onChange={(e) => setGroomName(e.target.value)}
                      placeholder={isAr ? 'مثلاً أحمد' : 'e.g. Ahmed'}
                      className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#8b1e2b]"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'تاريخ الفرح المتوقع' : 'Wedding date'}
                    </label>
                    <input
                      type="date"
                      value={weddingDate}
                      onChange={(e) => setWeddingDate(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'المدينة' : 'City'}
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={isAr ? 'القاهرة / الخرطوم' : 'Cairo / Khartoum'}
                      className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'العملة' : 'Currency'}
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value === 'SDG' ? 'SDG' : 'EGP')}
                      className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm font-medium"
                    >
                      <option value="EGP">EGP (ج.م)</option>
                      <option value="SDG">SDG (ج.س)</option>
                    </select>
                  </div>
                </div>

                {createError && (
                  <p className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-900">{createError}</p>
                )}

                <button
                  type="submit"
                  disabled={creating}
                  className="primary-button flex w-full items-center justify-center gap-2 bg-[#8b1e2b] py-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#721722] disabled:opacity-50"
                >
                  <Heart size={15} strokeWidth={1.5} />
                  {creating
                    ? isAr ? 'جاري تجهيز خطة الزفاف…' : 'Creating wedding hub…'
                    : isAr ? 'ابدأ رحلة الفرح الآن مجاناً' : 'Start free wedding planner'}
                </button>
              </form>
            </div>

            <aside className="space-y-4">
              <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
                <h3 className="font-display text-xl font-medium text-stone-900">
                  {isAr ? 'المميزات المتوفرة في المنصة' : 'Included in your planner'}
                </h3>
                <ul className="mt-4 space-y-3 text-xs leading-5 text-stone-700">
                  <li className="flex gap-2.5">
                    <Check size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#8b1e2b]" />
                    <span>
                      <strong className="font-semibold">{isAr ? 'خطة مهام خطوة بخطوة:' : 'Step-by-step checklist:'}</strong>{' '}
                      {isAr ? 'القاعة، الميكب، الحنة والجرتق، التصوير، الفستان، وشهر العسل.' : 'Hall, glam, henna, photography, attire, and honeymoon.'}
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <Link2 size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[#8b1e2b]" />
                    <span>
                      <strong className="font-semibold">{isAr ? 'روابط دفع مخصصة للعريس:' : 'Groom payment links:'}</strong>{' '}
                      {isAr ? 'احجزي الخدمة وانسخي رابط دفع مباشر للعريس مع تحقق آلي من الإيصال.' : 'Reserve a service, share a direct pay link with the groom, and verify receipts.'}
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <Heart size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[#8b1e2b]" />
                    <span>
                      <strong className="font-semibold">{isAr ? 'دعوة إلكترونية متحركة:' : 'Animated E-Invite:'}</strong>{' '}
                      {isAr ? '4 قوالب برابط خاص وعداد تنازلي وتأكيد حضور الضيوف.' : '4 themes, live countdown, Google Maps directions, and RSVP wall.'}
                    </span>
                  </li>
                </ul>
              </div>
            </aside>
          </section>
        ) : (
          /* Active Wedding Command Center */
          <div className="space-y-6">
            {/* Couple Hero Banner */}
            <section className="overflow-hidden rounded-2xl bg-[#2b181c] p-6 text-white sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-rose-100">
                    <Heart size={12} strokeWidth={1.5} className="text-rose-200" />
                    {progress.daysRemaining !== null
                      ? isAr
                        ? `باقي ${progress.daysRemaining} يوم على الفرح`
                        : `${progress.daysRemaining} days until wedding`
                      : isAr ? 'منصة التجهيز المشتركة' : 'Shared couple workspace'}
                  </span>
                  <h2 className="mt-3 font-display text-3xl font-medium sm:text-4xl">
                    {workspace.brideName} &amp; {workspace.groomName}
                  </h2>
                  <p className="mt-1.5 text-xs tabular-nums text-rose-100/85">
                    <bdi dir="ltr">{workspace.weddingDate}</bdi> {workspace.city ? `· ${workspace.city}` : ''} ·{' '}
                    {progress.doneTasks} / {progress.totalTasks}{' '}
                    {isAr ? 'مهام مكتملة' : 'tasks complete'} ({progress.progressPercent}%)
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyValue('partner', partnerShareUrl)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-medium text-stone-900 transition-colors duration-150 hover:bg-rose-50"
                  >
                    {copiedId === 'partner' ? <Check size={13} className="text-emerald-600" /> : <Share2 size={13} />}
                    {copiedId === 'partner'
                      ? isAr ? 'تم نسخ رابط المشاركة' : 'Partner Link Copied!'
                      : isAr ? 'مشاركة الخطة مع العريس' : 'Share Planner with Partner'}
                  </button>
                  <a
                    href={`/wedding/i/${encodeURIComponent(workspace.workspaceSlug)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-white/20"
                  >
                    <ExternalLink size={13} strokeWidth={1.5} />
                    {isAr ? 'معاينة الدعوة المتحركة' : 'View E-Invite'}
                  </a>
                </div>
              </div>

              {/* Clean Progress Bar */}
              <div className="mt-5 h-2 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#e8c690] transition-[width] duration-300"
                  style={{ width: `${Math.max(4, progress.progressPercent)}%` }}
                />
              </div>
            </section>

            {/* 5 Simple Tabs */}
            <nav className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(
                [
                  ['journey', '', isAr ? 'المهام' : 'Checklist'],
                  ['calendar', '', isAr ? 'التقويم' : 'Calendar'],
                  ['services', '', isAr ? 'الخدمات والترشيحات' : 'Services & Picks'],
                  ['budget', '', isAr ? 'روابط الدفع والميزانية' : 'Pay Links & Budget'],
                  ['invite', '', isAr ? 'الدعوة الإلكترونية' : 'E-Invite'],
                ] as const
              ).map(([key, icon, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors duration-150 ${
                    tab === key
                      ? 'border-stone-900 bg-[#271d1a] text-white'
                      : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {icon && <span>{icon}</span>}
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </nav>

            {/* Stage Filter Chips (shown on Journey & Services tabs) */}
            {(tab === 'journey' || tab === 'services') && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setStageFilter('all');
                    setSelectedStudioId(null);
                  }}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-medium tabular-nums transition-colors duration-150 ${
                    stageFilter === 'all'
                      ? 'bg-[#8b1e2b] text-white'
                      : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {isAr ? 'كل المراحل' : 'All stages'}
                  {tab === 'services' ? ` (${providers.length})` : ''}
                </button>
                {WEDDING_STAGES.map((stage) => {
                  const stageCount = stageProviderCounts.get(stage.key) ?? 0;
                  return (
                    <button
                      key={stage.key}
                      type="button"
                      onClick={() => {
                        setStageFilter(stage.key);
                        setSelectedStudioId(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                        stageFilter === stage.key
                          ? 'bg-[#8b1e2b] text-white'
                          : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      <span>{isAr ? stage.labelAr : stage.labelEn}</span>
                      {tab === 'services' && stageCount > 0 && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                            stageFilter === stage.key
                              ? 'bg-white/25 text-white'
                              : 'bg-rose-50 text-[#8b1e2b]'
                          }`}
                        >
                          {stageCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* TAB 1: JOURNEY & TASKS */}
            {tab === 'journey' && (
              <section className="space-y-4">
                <form
                  onSubmit={handleAddTask}
                  className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-4"
                >
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder={isAr ? 'اكتب مهمة جديدة (مثلاً: حجز كوشة القاعة)...' : 'Add a wedding task...'}
                    className="min-w-48 flex-1 rounded-[10px] border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm outline-none focus:border-stone-900 focus:bg-white"
                  />
                  <select
                    value={newTaskStage}
                    onChange={(e) => setNewTaskStage(e.target.value as WeddingStageKey)}
                    className="rounded-[10px] border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs font-medium"
                  >
                    {WEDDING_STAGES.map((st) => (
                      <option key={st.key} value={st.key}>
                        {isAr ? st.labelAr : st.labelEn}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={newTaskCost}
                    onChange={(e) => setNewTaskCost(e.target.value)}
                    placeholder={isAr ? `التكلفة (${workspace.currency})` : `Cost (${workspace.currency})`}
                    className="w-32 rounded-[10px] border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm tabular-nums"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#271d1a] px-4 py-2.5 text-xs font-medium text-white"
                  >
                    <Plus size={14} /> {isAr ? 'إضافة' : 'Add'}
                  </button>
                </form>

                <EmptyStateTransition
                  isEmpty={visibleTasks.length === 0}
                  emptyContent={
                    <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                      {isAr ? 'لا توجد مهام في هذه المرحلة.' : 'No tasks in this stage yet.'}
                    </div>
                  }
                >
                  <div className="space-y-3">
                    {visibleTasks.map((task) => {
                      const stageMeta = WEDDING_STAGES.find((s) => s.key === task.stage);
                      return (
                        <article
                          key={task.id}
                          className={`rounded-2xl border bg-white p-4 transition-colors ${
                            task.done ? 'border-emerald-200 bg-emerald-50/30' : 'border-stone-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => handleToggleTask(task.id)}
                              className="flex items-start gap-3 text-start"
                            >
                              <span
                                className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors duration-150 ${
                                  task.done
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-stone-300 bg-white'
                                }`}
                              >
                                {task.done && <Check size={13} strokeWidth={2.5} />}
                              </span>
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-[#8b1e2b]">
                                  {isAr ? stageMeta?.labelAr : stageMeta?.labelEn}
                                </span>
                                <h3
                                  className={`mt-1 text-sm font-medium ${
                                    task.done ? 'line-through text-stone-400' : 'text-stone-900'
                                  }`}
                                >
                                  {isAr ? task.titleAr : task.titleEn}
                                </h3>
                                {task.dueDate && (
                                  <p className="text-[11px] tabular-nums text-stone-500" dir="ltr">{task.dueDate}</p>
                                )}
                              </div>
                            </button>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setStageFilter(task.stage);
                                  setTab('services');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-medium text-[#8b1e2b] hover:bg-rose-100"
                              >
                                <Store size={12} strokeWidth={1.5} />
                                {isAr ? 'تصفح الخدمات والترشيحات' : 'Browse services'}
                              </button>
                              <HoldToConfirmButton
                                onConfirm={() => handleDeleteTask(task.id)}
                                holdLabel={isAr ? 'استمر' : 'Hold'}
                                fillClassName="bg-rose-600/20"
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:text-[#8b1e2b]"
                              >
                                <Trash2 size={12} />
                              </HoldToConfirmButton>
                            </div>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-stone-100 pt-3 text-xs">
                            <label className="flex items-center gap-1.5 text-stone-600">
                              <span>{isAr ? 'الميزانية:' : 'Est:'}</span>
                              <input
                                type="number"
                                min={0}
                                value={task.estimatedCost}
                                onChange={(e) =>
                                  handleUpdateTaskMoney(task.id, 'estimatedCost', Number(e.target.value))
                                }
                                className="w-24 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 font-bold text-stone-900"
                              />
                            </label>
                            <label className="flex items-center gap-1.5 text-stone-600">
                              <span>{isAr ? 'المدفوع:' : 'Paid:'}</span>
                              <input
                                type="number"
                                min={0}
                                value={task.paidAmount}
                                onChange={(e) =>
                                  handleUpdateTaskMoney(task.id, 'paidAmount', Number(e.target.value))
                                }
                                className="w-24 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 font-bold text-emerald-800"
                              />
                            </label>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </EmptyStateTransition>
              </section>
            )}

            {/* TAB 2: WEDDING CALENDAR */}
            {tab === 'calendar' && (
              <section className="space-y-4">
                <form
                  onSubmit={handleAddEvent}
                  className="grid gap-3 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-5"
                >
                  <input
                    required
                    type="text"
                    value={newEventTitle}
                    onChange={(e) => setNewEventTitle(e.target.value)}
                    placeholder={isAr ? 'اسم الحدث (مثلاً: بروفة الفستان)...' : 'Event title (e.g. Dress fitting)...'}
                    className="rounded-[10px] border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm sm:col-span-2"
                  />
                  <input
                    required
                    type="date"
                    value={newEventDate}
                    onChange={(e) => setNewEventDate(e.target.value)}
                    className="rounded-[10px] border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm tabular-nums"
                  />
                  <input
                    type="time"
                    value={newEventTime}
                    onChange={(e) => setNewEventTime(e.target.value)}
                    className="rounded-[10px] border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm tabular-nums"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-[#271d1a] px-4 py-2.5 text-xs font-medium text-white"
                  >
                    <Plus size={14} /> {isAr ? 'إضافة موعد' : 'Add event'}
                  </button>
                  <input
                    type="text"
                    value={newEventLocation}
                    onChange={(e) => setNewEventLocation(e.target.value)}
                    placeholder={isAr ? 'المكان (اختياري)' : 'Location (optional)'}
                    className="rounded-[10px] border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs sm:col-span-3"
                  />
                  <select
                    value={newEventStage}
                    onChange={(e) => setNewEventStage(e.target.value as WeddingStageKey)}
                    className="rounded-[10px] border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium sm:col-span-2"
                  >
                    {WEDDING_STAGES.map((st) => (
                      <option key={st.key} value={st.key}>
                        {isAr ? st.labelAr : st.labelEn}
                      </option>
                    ))}
                  </select>
                </form>

                <EmptyStateTransition
                  isEmpty={events.length === 0}
                  emptyContent={
                    <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                      {isAr ? 'لا توجد مواعيد في التقويم بعد.' : 'No calendar events scheduled yet.'}
                    </div>
                  }
                >
                  <div className="space-y-2.5">
                    {events.map((ev) => {
                      const stageMeta = WEDDING_STAGES.find((s) => s.key === ev.stage);
                      return (
                        <div
                          key={ev.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/80 bg-white p-4"
                        >
                          <div className="flex items-center gap-3.5">
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#8b1e2b]">
                              <Calendar size={17} strokeWidth={1.5} />
                            </div>
                            <div>
                              <h3 className="font-medium text-stone-900">
                                {isAr ? ev.titleAr : ev.titleEn}
                              </h3>
                              <p className="text-xs tabular-nums text-stone-500">
                                <bdi dir="ltr">{ev.date} · {ev.time}</bdi>
                                {ev.location ? ` · ${ev.location}` : ''}
                              </p>
                            </div>
                          </div>
                          <HoldToConfirmButton
                            onConfirm={() => handleDeleteEvent(ev.id)}
                            holdLabel={isAr ? 'استمر' : 'Hold'}
                            fillClassName="bg-rose-600/20"
                            className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:text-[#8b1e2b]"
                          >
                            <Trash2 size={13} />
                          </HoldToConfirmButton>
                        </div>
                      );
                    })}
                  </div>
                </EmptyStateTransition>
              </section>
            )}

            {/* TAB 3: SUPERADMIN RECOMMENDATIONS + WEDDING PROVIDERS */}
            {tab === 'services' && (
              <section className="space-y-6">
                {visibleRecommendations.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="font-display text-2xl font-bold text-stone-900">
                      {isAr ? 'ترشيحات زاهية المختارة لفرحك' : 'Curated Zahya wedding picks'}
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {visibleRecommendations.map((rec) => {
                        const recProv = rec.providerId
                          ? providers.find((p) => p.$id === rec.providerId)
                          : undefined;
                        const recSvc =
                          recProv && rec.serviceId
                            ? (servicesByProvider[recProv.$id] ?? []).find(
                                (s) => s.$id === rec.serviceId,
                              )
                            : undefined;

                        return (
                          <article
                            key={rec.$id}
                            className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-950">
                                {rec.badge || (isAr ? 'ترشيح مميز' : 'Featured Pick')}
                              </span>
                              {rec.providerName && (
                                <span className="text-xs font-bold text-stone-600">{rec.providerName}</span>
                              )}
                            </div>
                            <h4 className="mt-2 font-display text-lg font-bold text-stone-900">
                              {isAr ? rec.titleAr : rec.titleEn || rec.titleAr}
                            </h4>
                            <p className="mt-1 text-xs leading-5 text-stone-600">
                              {isAr ? rec.descriptionAr : rec.descriptionEn || rec.descriptionAr}
                            </p>
                            {recProv && recSvc ? (
                              <button
                                type="button"
                                onClick={() => openZahyaBookingDrawer(recProv, [recSvc])}
                                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#271d1a] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#8b1e2b]"
                              >
                                {isAr ? 'احجز الآن' : 'Book Pick'}
                              </button>
                            ) : recProv ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStudioId(recProv.$id);
                                  setStudioCategoryFilter('__all__');
                                }}
                                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#271d1a] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#8b1e2b]"
                              >
                                {isAr ? 'عرض الخدمات والحجز' : 'View Studio Services'}
                              </button>
                            ) : rec.providerSlug ? (
                              <a
                                href={`/${encodeURIComponent(rec.providerSlug)}/${rec.serviceId ? `services/${encodeURIComponent(rec.serviceId)}` : ''}`}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-3 inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-medium text-white"
                              >
                                {isAr ? 'عرض والحجز الآن' : 'Explore & Book'} <ExternalLink size={11} />
                              </a>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-2xl font-bold text-stone-900">
                      {isAr ? 'مقدمو خدمات الزفاف المعتمدون' : 'Approved wedding providers'}
                    </h3>
                    <span className="text-xs font-semibold text-stone-500">
                      {isAr
                        ? 'كل حجز يولّد تلقائياً رابط دفع مباشر ترسلينه للعريس!'
                        : 'Every booking creates an instant Groom Payment Link!'}
                    </span>
                  </div>

                  {/* Search bar across Wedding Studios & Services */}
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-3">
                    <div className="relative min-w-[200px] flex-1">
                      <Search
                        size={15}
                        className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-stone-400"
                      />
                      <input
                        type="search"
                        value={providerSearchQuery}
                        onChange={(e) => setProviderSearchQuery(e.target.value)}
                        placeholder={
                          isAr
                            ? 'ابحثي باسم الاستوديو أو الخدمة أو المدينة…'
                            : 'Search studios, services, or city…'
                        }
                        className="w-full rounded-[10px] border border-stone-200 bg-white py-2 pe-9 ps-10 text-sm outline-none focus:border-[#8b1e2b]"
                      />
                      {providerSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setProviderSearchQuery('')}
                          aria-label="Clear search"
                          className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                    {stageFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          setStageFilter('all');
                          setSelectedStudioId(null);
                        }}
                        className="rounded-lg bg-rose-50 px-3.5 py-2 text-xs font-medium text-[#8b1e2b] hover:bg-rose-100"
                      >
                        {isAr ? 'عرض كل الأقسام' : 'Show All Categories'}
                      </button>
                    )}
                  </div>

                  {stageFilter === 'invites' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200/80 bg-rose-50/50 p-5">
                      <div>
                        <p className="font-display text-xl font-bold text-stone-900">
                          {isAr ? 'صمّم دعوتك الإلكترونية المتحركة مجاناً الآن' : 'Design your animated E-Invite'}
                        </p>
                        <p className="mt-0.5 text-xs text-stone-600">
                          {isAr
                            ? 'أداة الدعوة الإلكترونية جاهزة ومضمنة داخل منصتك مع تأكيد حضور الضيوف RSVP.'
                            : 'Your animated invitation builder & guest RSVP tracker is ready inside the E-Invite tab.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('invite')}
                        className="rounded-lg bg-[#8b1e2b] px-4 py-2 text-xs font-medium text-white hover:bg-[#721722]"
                      >
                        {isAr ? 'افتح محرر الدعوة ←' : 'Open E-Invite Studio →'}
                      </button>
                    </div>
                  )}

                  {activeStudio ? (
                    (() => {
                      const prov = activeStudio;
                      const allStudioServices = servicesByProvider[prov.$id] ?? [];
                      const studioCategories = resolveProviderCategories(prov, allStudioServices);
                      const provT = getStorefrontCopy(lang, prov.storeConfig);
                      const selectedForProv = selectedServiceIdsByProvider[prov.$id] ?? [];
                      const selectedServiceObjects = allStudioServices.filter((s) =>
                        selectedForProv.includes(s.$id),
                      );
                      const studioQuery = providerSearchQuery.trim().toLowerCase();
                      const filteredStudioServices = allStudioServices.filter((svc) => {
                        if (studioCategoryFilter !== '__all__' && svc.category !== studioCategoryFilter) {
                          return false;
                        }
                        if (
                          studioQuery &&
                          !`${svc.title} ${svc.category} ${svc.description ?? ''}`
                            .toLowerCase()
                            .includes(studioQuery) &&
                          !prov.name.toLowerCase().includes(studioQuery)
                        ) {
                          return false;
                        }
                        return true;
                      });
                      const BackIcon = isAr ? ArrowRight : ArrowLeft;

                      return (
                        <article className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
                          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudioId(null);
                                setStudioCategoryFilter('__all__');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-100"
                            >
                              <BackIcon size={14} />
                              {isAr ? 'العودة لكل المتاجر' : 'All Wedding Studios'}
                            </button>

                            <div className="flex flex-wrap items-center gap-2">
                              {selectedServiceObjects.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openZahyaBookingDrawer(prov, selectedServiceObjects)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#8b1e2b] px-4 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#721722]"
                                >
                                  {isAr
                                    ? `احجز المحدد (${selectedServiceObjects.length})`
                                    : `Book Selected (${selectedServiceObjects.length})`}
                                </button>
                              )}
                              <a
                                href={`/${encodeURIComponent(prov.slug)}/`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                              >
                                {isAr ? 'زيارة صفحة المتجر الكاملة' : 'Full Studio Store'}
                                <ExternalLink size={12} />
                              </a>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3.5">
                            <span
                              className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl text-xl font-medium text-white"
                              style={{ backgroundColor: prov.accentColor || '#8b5e68' }}
                            >
                              {prov.logoUrl ? (
                                <img
                                  src={getOptimizedStorageImageUrl(prov.logoUrl, { width: 256 })}
                                  alt={prov.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                prov.name.slice(0, 1)
                              )}
                            </span>
                            <div>
                              <h4 className="font-display text-2xl font-medium text-stone-900">
                                {prov.name}
                              </h4>
                              <p className="text-xs text-stone-600">{prov.tagline || prov.studioAddress}</p>
                              {prov.studioAddress && (
                                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-stone-500">
                                  <MapPin size={11} strokeWidth={1.5} /> {prov.studioAddress}
                                </p>
                              )}
                            </div>
                          </div>

                          {studioCategories.length > 0 && allStudioServices.length > 0 && (
                            <div className="mt-4 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setStudioCategoryFilter('__all__')}
                                className={`rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-colors duration-150 ${
                                  studioCategoryFilter === '__all__'
                                    ? 'bg-[#271d1a] text-white'
                                    : 'border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                                }`}
                              >
                                {isAr ? 'كل خدمات المتجر' : 'All services'} ({allStudioServices.length})
                              </button>
                              {studioCategories.map((cat) => (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => setStudioCategoryFilter(cat)}
                                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                                    studioCategoryFilter === cat
                                      ? 'bg-[#271d1a] text-white'
                                      : 'border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                                  }`}
                                >
                                  {localizedCategory(cat, lang)}
                                </button>
                              ))}
                            </div>
                          )}

                          {filteredStudioServices.length === 0 ? (
                            <div className="mt-5 rounded-xl bg-stone-50 p-6 text-center text-xs text-stone-500">
                              {isAr ? 'لا توجد خدمات مطابقة في هذا القسم.' : 'No services match this category filter.'}
                            </div>
                          ) : (
                            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                              {filteredStudioServices.map((svc) => {
                                const isSelected = selectedForProv.includes(svc.$id);
                                const svcCfg = parseServiceConfig(svc.serviceConfig);
                                const priceLabel =
                                  formatConfiguredServicePrice(prov, svc, undefined, provT.startingFromWord) ||
                                  servicePriceLines(prov, svc)
                                    .map((x) => formatCurrency(x.amount, x.currency))
                                    .join(' / ');

                                return (
                                  <article
                                    key={svc.$id}
                                    onClick={() => toggleWeddingServiceSelection(prov.$id, svc.$id)}
                                    className={`relative cursor-pointer overflow-hidden rounded-2xl border bg-white transition-colors duration-150 select-none ${
                                      isSelected
                                        ? 'border-[#8b1e2b] bg-rose-50/15 ring-1 ring-[#8b1e2b]'
                                        : 'border-stone-200/80 hover:border-stone-300'
                                    }`}
                                  >
                                    <div className="relative aspect-[1.2/1] bg-stone-100">
                                      {svc.imageUrl ? (
                                        <img
                                          src={getOptimizedStorageImageUrl(svc.imageUrl, { width: 700 })}
                                          alt={svc.title}
                                          loading="lazy"
                                          decoding="async"
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        <div className="grid h-full place-items-center text-xs font-medium text-stone-500">
                                          {localizedCategory(svc.category, lang)}
                                        </div>
                                      )}
                                      <span
                                        aria-hidden="true"
                                        className={`absolute end-3 top-3 grid h-8 w-8 place-items-center rounded-lg border transition-colors duration-150 ${
                                          isSelected
                                            ? 'border-[#8b1e2b] bg-[#8b1e2b] text-white'
                                            : 'border-white/80 bg-white/90 text-transparent'
                                        }`}
                                      >
                                        <Check size={15} strokeWidth={2} />
                                      </span>
                                    </div>

                                    <div className="px-4 pt-4">
                                      <p className="text-xs font-medium text-stone-500">
                                        {localizedCategory(svc.category, lang)}
                                      </p>
                                      <h5 className="mt-1 font-display text-xl font-medium text-stone-900">
                                        {svc.title}
                                      </h5>
                                      {svc.description && (
                                        <p className="mt-1.5 line-clamp-2 min-h-10 whitespace-pre-line text-xs leading-5 text-stone-600">
                                          {svc.description}
                                        </p>
                                      )}
                                      {(svcCfg.variants.length > 0 ||
                                        svcCfg.addons.length > 0 ||
                                        svcCfg.rentalReturnNote ||
                                        svcCfg.collateralRequired ||
                                        svcCfg.prepChecklist ||
                                        svcCfg.intakeQuestions.length > 0) && (
                                        <div className="mt-2 flex flex-wrap gap-1 text-[11px] font-medium">
                                          {svcCfg.variants.length + svcCfg.addons.length > 0 && (
                                            <span className="rounded-md bg-stone-100 px-2 py-0.5 tabular-nums text-stone-700">
                                              {svcCfg.variants.length + svcCfg.addons.length}{' '}
                                              {provT.optionsAvailableBadge}
                                            </span>
                                          )}
                                          {svcCfg.unitLabel && (
                                            <span className="rounded-md bg-stone-100 px-2 py-0.5 text-stone-700">
                                              / {svcCfg.unitLabel}
                                            </span>
                                          )}
                                          {(svcCfg.prepChecklist ||
                                            svcCfg.rentalReturnNote ||
                                            svcCfg.collateralRequired ||
                                            svcCfg.intakeQuestions.length > 0) && (
                                            <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-900">
                                              {provT.hasNoticesBadge}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>

                                    <div className="px-4 pb-4">
                                      <div className="mt-3 space-y-1 text-xs tabular-nums text-stone-600">
                                        <p className="flex items-center gap-1.5">
                                          <Clock3 size={13} strokeWidth={1.5} /> {formatDurationLabel(svc.durationMinutes)}{' '}
                                          {provT.slotDurationSuffix}
                                        </p>
                                        <p>
                                          {provT.depositLabel}:{' '}
                                          <span className="font-semibold text-stone-900">
                                            {formatConfiguredDepositPrice(prov, svc)}
                                          </span>
                                        </p>
                                      </div>

                                      <div
                                        className="mt-4 flex items-center justify-between gap-2 border-t border-stone-100 pt-3"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <span className="text-xs font-semibold tabular-nums text-stone-900">{priceLabel}</span>
                                        <div className="flex items-center gap-1.5">
                                          <a
                                            href={`/${encodeURIComponent(prov.slug)}/services/${encodeURIComponent(svc.$id)}/`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="rounded-lg border border-stone-200 px-3 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                                          >
                                            {provT.details}
                                          </a>
                                          <button
                                            type="button"
                                            onClick={() => openZahyaBookingDrawer(prov, [svc])}
                                            className="rounded-lg bg-[#271d1a] px-3.5 py-1.5 text-[11px] font-medium text-white transition-colors duration-150 hover:bg-[#8b1e2b]"
                                          >
                                            {isAr ? 'احجز الآن' : 'Book'}
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  </article>
                                );
                              })}
                            </div>
                          )}
                        </article>
                      );
                    })()
                  ) : (
                    <EmptyStateTransition
                      isEmpty={visibleProviders.length === 0}
                      emptyContent={
                        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
                          <p className="font-display text-xl font-medium text-stone-800">
                            {isAr
                              ? 'لا يوجد مزودو خدمات مطابقون لهذا القسم أو البحث حالياً'
                              : 'No wedding providers match this category or search yet'}
                          </p>
                          <p className="mt-1 text-xs text-stone-500">
                            {isAr
                              ? 'يمكن لأصحاب الصالونات والقاعات والمصورين اختيار أقسامهم وتفعيل إضافة الزفاف من لوحة التحكم.'
                              : 'Businesses can choose their wedding categories and enable the Wedding Add-on in Admin.'}
                          </p>
                        </div>
                      }
                    >
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {visibleProviders.map((prov) => {
                          const provServices = servicesByProvider[prov.$id] ?? [];
                          const cfg = parseStoreConfig(prov.storeConfig);
                          const vertical = BUSINESS_VERTICALS[cfg.businessType];
                          const stageKeys = resolveProviderWeddingStages(prov);
                          const stageLabels = stageKeys
                            .map((k) => WEDDING_STAGES.find((s) => s.key === k))
                            .filter(Boolean)
                            .slice(0, 3);
                          const samplePrices = provServices
                            .flatMap((s) => servicePriceLines(prov, s))
                            .filter((x) => x.amount > 0);
                          const minPrice =
                            samplePrices.length > 0
                              ? samplePrices.reduce((min, cur) => (cur.amount < min.amount ? cur : min))
                              : null;

                          return (
                            <article
                              key={prov.$id}
                              onClick={() => {
                                setSelectedStudioId(prov.$id);
                                setStudioCategoryFilter('__all__');
                              }}
                              className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-stone-200/80 bg-white p-5 transition-colors duration-150 hover:border-[#8b1e2b]/40"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex min-w-0 items-center gap-3.5">
                                    <span
                                      className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl text-lg font-medium text-white"
                                      style={{ backgroundColor: prov.accentColor || '#8b5e68' }}
                                    >
                                      {prov.logoUrl ? (
                                        <img
                                          src={getOptimizedStorageImageUrl(prov.logoUrl, { width: 256 })}
                                          alt={prov.name}
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        prov.name.slice(0, 1)
                                      )}
                                    </span>
                                    <div className="min-w-0">
                                      <p className="truncate text-xs font-medium text-[#8b1e2b]">
                                        {cfg.customCategory || (isAr ? vertical.labelAr : vertical.labelEn)}
                                      </p>
                                      <h4 className="truncate font-display text-xl font-medium text-stone-900">
                                        {prov.name}
                                      </h4>
                                    </div>
                                  </div>
                                  <span className="shrink-0 rounded-md bg-stone-100 px-2.5 py-1 text-[11px] font-medium tabular-nums text-stone-700">
                                    {provServices.length} {isAr ? 'خدمات' : 'svc'}
                                  </span>
                                </div>

                                <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-xs leading-5 text-stone-600">
                                  {prov.tagline || prov.studioAddress || (isAr ? 'خدمات احترافية للعروسين' : 'Curated wedding services')}
                                </p>

                                {stageLabels.length > 0 && (
                                  <div className="mt-3 flex flex-wrap gap-1">
                                    {stageLabels.map((st) => (
                                      <span
                                        key={st!.key}
                                        className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-[#8b1e2b]"
                                      >
                                        {isAr ? st!.labelAr : st!.labelEn}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="mt-4 flex items-center justify-between gap-2 border-t border-stone-100 pt-3">
                                <div className="text-[11px] tabular-nums text-stone-500">
                                  {prov.studioAddress && (
                                    <p className="flex items-center gap-1 truncate max-w-[140px]">
                                      <MapPin size={11} strokeWidth={1.5} /> {prov.studioAddress}
                                    </p>
                                  )}
                                  {minPrice && (
                                    <p className="font-semibold text-stone-800" dir="ltr">
                                      {isAr ? 'تبدأ من ' : 'From '}{formatCurrency(minPrice.amount, minPrice.currency)}
                                    </p>
                                  )}
                                </div>

                                <div
                                  className="flex items-center gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <a
                                    href={`/${encodeURIComponent(prov.slug)}/`}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={isAr ? 'صفحة المتجر الكاملة' : 'Full store'}
                                    className="grid h-9 w-9 place-items-center rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50"
                                  >
                                    <ExternalLink size={13} />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedStudioId(prov.$id);
                                      setStudioCategoryFilter('__all__');
                                    }}
                                    className="rounded-full bg-[#271d1a] px-4 py-2 text-xs font-bold text-white transition group-hover:bg-rose-700"
                                  >
                                    {isAr ? 'عرض الخدمات والحجز' : 'View & Book'}
                                  </button>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </EmptyStateTransition>
                  )}
                </div>
              </section>
            )}

            {/* TAB 4: BUDGET & GROOM PAYMENT LINKS HUB */}
            {tab === 'budget' && (
              <section className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="rounded-2xl border border-stone-200 bg-white p-5">
                    <p className="text-xs font-bold text-stone-500">
                      <Wallet size={13} className="mx-1 inline" />
                      {isAr ? 'إجمالي الميزانية المحددة' : 'Total Wedding Budget'}
                    </p>
                    <input
                      type="number"
                      min={0}
                      value={workspace.budgetTotal}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setWorkspace({ ...workspace, budgetTotal: val });
                      }}
                      onBlur={() => void saveWorkspacePatch({ budgetTotal: workspace.budgetTotal })}
                      className="mt-2 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 font-display text-2xl font-bold text-stone-900"
                    />
                    <p className="mt-1 text-[11px] text-stone-500">{workspace.currency}</p>
                  </div>

                  <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-5">
                    <p className="text-xs font-medium text-emerald-900">
                      {isAr ? 'تم دفعه حتى الآن' : 'Total paid (tasks)'}
                    </p>
                    <p className="mt-2 font-display text-3xl font-medium tabular-nums text-emerald-950" dir="ltr">
                      {formatCurrency(progress.totalPaid, workspace.currency)}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-emerald-800">
                      {isAr
                        ? `من تقديرات ${formatCurrency(progress.totalEstimated, workspace.currency)}`
                        : `of ${formatCurrency(progress.totalEstimated, workspace.currency)} estimated`}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-5">
                    <p className="text-xs font-medium text-amber-950">
                      {isAr ? 'المتبقي في الميزانية' : 'Remaining budget'}
                    </p>
                    <p className="mt-2 font-display text-3xl font-medium tabular-nums text-amber-950" dir="ltr">
                      {formatCurrency(progress.remainingBudget, workspace.currency)}
                    </p>
                  </div>
                </div>

                {/* Linked Bookings & Unique Groom Payment Links */}
                <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-2xl font-medium text-stone-900">
                        {isAr ? 'روابط الدفع المباشرة للعريس' : 'Shareable groom payment links'}
                      </h3>
                      <p className="mt-1 text-xs text-stone-600">
                        {isAr
                          ? 'انسخي رابط أي حجز لإرساله إلى العريس ليرفع الإيصال ويتم التأكيد تلقائياً.'
                          : 'Copy any booking payment link for your partner so they can upload the receipt.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('services')}
                      className="rounded-lg bg-[#271d1a] px-4 py-2 text-xs font-medium text-white"
                    >
                      {isAr ? 'حجز خدمة جديدة' : 'Book wedding service'}
                    </button>
                  </div>

                  <EmptyStateTransition
                    isEmpty={linkedBookings.length === 0}
                    emptyContent={
                      <p className="mt-5 rounded-xl bg-stone-50 p-6 text-center text-xs text-stone-500">
                        {isAr
                          ? 'لا توجد حجوزات مربوطة بعد. اختاري خدمة من الخدمات والترشيحات لإصدار رابط الدفع.'
                          : 'No linked bookings yet. Book any service from Services & Picks to create a Groom Payment Link.'}
                      </p>
                    }
                  >
                    <div className="mt-4 space-y-3">
                      {linkedBookings.map((bk) => (
                        <div
                          key={bk.$id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4"
                        >
                          <div>
                            <p className="text-xs font-medium text-[#8b1e2b]">{bk.providerName}</p>
                            <h4 className="font-display text-lg font-medium text-stone-900">{bk.serviceTitle}</h4>
                            <p className="mt-0.5 text-xs tabular-nums text-stone-600">
                              <bdi dir="ltr">{bk.bookingDate} · {bk.startTime}</bdi> ·{' '}
                              <strong dir="ltr">{formatCurrency(bk.depositRequired, bk.currency)}</strong>{' '}
                              {isAr ? '(العربون)' : '(deposit)'}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                                bk.depositStatus === 'verified'
                                  ? 'bg-emerald-50 text-emerald-900 border border-emerald-200/70'
                                  : bk.depositStatus === 'pending_review'
                                    ? 'bg-amber-50 text-amber-900 border border-amber-200/70'
                                    : 'bg-rose-50 text-rose-900 border border-rose-200/70'
                              }`}
                            >
                              {bk.depositStatus === 'verified'
                                ? isAr ? 'مدفوع ومؤكد' : 'Paid'
                                : bk.depositStatus === 'pending_review'
                                  ? isAr ? 'بانتظار موافقة المتجر' : 'Pending review'
                                  : isAr ? 'بانتظار الدفع' : 'Payment due'}
                            </span>

                            {bk.paymentShareUrl && bk.depositStatus !== 'verified' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => copyValue(bk.$id, bk.paymentShareUrl)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#271d1a] px-3.5 py-2 text-xs font-medium text-white"
                                >
                                  {copiedId === bk.$id ? <Check size={12} /> : <Copy size={12} />}
                                  {copiedId === bk.$id
                                    ? isAr ? 'تم النسخ' : 'Copied'
                                    : isAr ? 'نسخ رابط الدفع' : 'Copy pay link'}
                                </button>
                                <a
                                  href={buildPaymentShareWhatsappUrl({
                                    shareUrl: bk.paymentShareUrl,
                                    amountText: formatCurrency(bk.depositRequired, bk.currency),
                                    studioName: bk.providerName,
                                    serviceTitle: bk.serviceTitle,
                                    lang,
                                  })}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white"
                                >
                                  <MessageCircle size={12} strokeWidth={1.5} />
                                  {isAr ? 'إرسال للعريس' : 'Send groom'}
                                </a>
                              </>
                            )}
                            {bk.qrPassUrl && bk.depositStatus === 'verified' && (
                              <a
                                href={bk.qrPassUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-800"
                              >
                                {isAr ? 'تذكرة الدخول QR' : 'QR pass'} <ExternalLink size={11} strokeWidth={1.5} />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </EmptyStateTransition>
                </div>
              </section>
            )}

            {/* TAB 5: ANIMATED E-INVITE CUSTOMIZER & RSVP WALL */}
            {tab === 'invite' && (
              <section className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveWorkspacePatch(
                      { inviteConfig, inviteExpiresAt: workspace.inviteExpiresAt },
                      isAr ? 'تم حفظ تصميم الدعوة الإلكترونية' : 'E-Invite saved',
                    );
                  }}
                  className="space-y-4 rounded-2xl border border-stone-200/80 bg-white p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-2xl font-medium text-stone-900">
                      {isAr ? 'تخصيص الدعوة الإلكترونية' : 'Customize E-Invite'}
                    </h3>
                    <span className="rounded-md border border-emerald-200/70 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                      {isAr ? 'مفتوحة مجاناً الآن' : 'Free access open'}
                    </span>
                  </div>

                  {/* Theme Swatches */}
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'اختر قالب الدعوة' : 'Choose invitation theme'}
                    </label>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {(Object.keys(WEDDING_TEMPLATE_META) as WeddingInviteTemplate[]).map((tplKey) => {
                        const meta = WEDDING_TEMPLATE_META[tplKey];
                        const selected = inviteConfig.template === tplKey;
                        return (
                          <button
                            key={tplKey}
                            type="button"
                            onClick={() => setInviteConfig({ ...inviteConfig, template: tplKey })}
                            className={`flex items-start gap-2.5 rounded-xl border p-3 text-start transition-colors duration-150 ${
                              selected
                                ? 'border-stone-900 bg-stone-50 ring-1 ring-stone-900'
                                : 'border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            <span
                              className="mt-0.5 h-6 w-6 shrink-0 rounded-md border border-black/10"
                              style={{ backgroundColor: meta.swatch }}
                            />
                            <div>
                              <p className="text-xs font-semibold text-stone-900">
                                {isAr ? meta.nameAr : meta.nameEn}
                              </p>
                              <p className="text-[11px] text-stone-500">
                                {isAr ? meta.descAr : meta.descEn}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-stone-700">
                        {isAr ? 'العنوان بالعربي' : 'Arabic headline'}
                      </label>
                      <input
                        type="text"
                        value={inviteConfig.headlineAr}
                        onChange={(e) => setInviteConfig({ ...inviteConfig, headlineAr: e.target.value })}
                        className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700">
                        {isAr ? 'العنوان بالإنجليزي' : 'English headline'}
                      </label>
                      <input
                        type="text"
                        value={inviteConfig.headlineEn}
                        onChange={(e) => setInviteConfig({ ...inviteConfig, headlineEn: e.target.value })}
                        className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      {isAr ? 'رسالة الترحيب بالضيوف' : 'Welcome note'}
                    </label>
                    <textarea
                      rows={2}
                      value={inviteConfig.welcomeNote}
                      onChange={(e) => setInviteConfig({ ...inviteConfig, welcomeNote: e.target.value })}
                      className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      value={inviteConfig.venueName}
                      onChange={(e) => setInviteConfig({ ...inviteConfig, venueName: e.target.value })}
                      placeholder={isAr ? 'اسم القاعة / المكان' : 'Venue name'}
                      className="rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                    />
                    <input
                      type="text"
                      value={inviteConfig.ceremonyTime}
                      onChange={(e) => setInviteConfig({ ...inviteConfig, ceremonyTime: e.target.value })}
                      placeholder={isAr ? 'الساعة (مثلاً 7:00 PM)' : 'Time (e.g. 7:00 PM)'}
                      className="rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                    />
                    <input
                      type="text"
                      value={inviteConfig.venueAddress}
                      onChange={(e) => setInviteConfig({ ...inviteConfig, venueAddress: e.target.value })}
                      placeholder={isAr ? 'العنوان بالتفصيل' : 'Venue address'}
                      className="rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                    />
                    <input
                      type="url"
                      dir="ltr"
                      value={inviteConfig.venueMapsUrl}
                      onChange={(e) => setInviteConfig({ ...inviteConfig, venueMapsUrl: e.target.value })}
                      placeholder={isAr ? 'رابط خرائط جوجل (اختياري)' : 'Google Maps URL (optional)'}
                      className="rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-start text-sm"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      value={inviteConfig.dressCode}
                      onChange={(e) => setInviteConfig({ ...inviteConfig, dressCode: e.target.value })}
                      placeholder={isAr ? 'الزي (مثلاً كلاسيك / رسمي)' : 'Dress code (e.g. Formal)'}
                      className="rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                    />
                    <div>
                      <label className="block text-xs font-medium text-stone-600">
                        {isAr ? 'تاريخ انتهاء صلاحية رابط الدعوة' : 'Invite link expiration date'}
                      </label>
                      <input
                        type="date"
                        value={workspace.inviteExpiresAt ? workspace.inviteExpiresAt.slice(0, 10) : ''}
                        onChange={(e) =>
                          setWorkspace({
                            ...workspace,
                            inviteExpiresAt: e.target.value ? `${e.target.value}T23:59:59.000Z` : '',
                          })
                        }
                        className="mt-1 w-full rounded-[10px] border border-stone-200 bg-white px-3 py-2 text-xs font-medium tabular-nums"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="primary-button w-full bg-[#271d1a] py-3 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {saving
                      ? isAr ? 'جاري الحفظ…' : 'Saving…'
                      : isAr ? 'حفظ تحديثات الدعوة' : 'Save E-Invite changes'}
                  </button>
                </form>

                {/* Share & Live RSVP Column */}
                <aside className="space-y-4">
                  <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8b1e2b]">
                      <Link2 size={12} strokeWidth={1.5} />
                      {isAr ? 'رابط دعوتكم الخاص' : 'Unique E-Invite URL'}
                    </p>
                    <p className="mt-2 break-all rounded-xl border border-stone-200/70 bg-stone-50 p-3 font-mono text-xs text-stone-800" dir="ltr">
                      {liveInviteUrl}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => copyValue('invite', liveInviteUrl)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#271d1a] px-4 py-2 text-xs font-medium text-white"
                      >
                        {copiedId === 'invite' ? <Check size={12} /> : <Copy size={12} />}
                        {copiedId === 'invite' ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ الرابط' : 'Copy invite link'}
                      </button>
                      <a
                        href={`/wedding/i/${encodeURIComponent(workspace.workspaceSlug)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-[#8b1e2b]"
                      >
                        {isAr ? 'فتح ومعاينة الدعوة' : 'Preview card'} <ExternalLink size={12} strokeWidth={1.5} />
                      </a>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-stone-200/80 bg-white p-6">
                    <div className="flex items-center justify-between">
                      <h4 className="inline-flex items-center gap-1.5 font-display text-xl font-medium text-stone-900">
                        <Users size={16} strokeWidth={1.5} className="text-[#8b1e2b]" />
                        {isAr ? 'ردود وتهاني الضيوف (RSVP)' : 'Guest RSVPs & wishes'}
                      </h4>
                      <span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium tabular-nums text-emerald-900">
                        {rsvps.filter((r) => r.attendance === 'yes').reduce((s, r) => s + (r.guestsCount || 1), 0)}{' '}
                        {isAr ? 'حاضر' : 'attending'}
                      </span>
                    </div>

                    {rsvps.length === 0 ? (
                      <p className="mt-4 text-xs text-stone-500">
                        {isAr
                          ? 'بمجرد مشاركة رابط الدعوة مع ضيوفكم ستظهر تأكيدات الحضور والتهاني هنا مباشرة.'
                          : 'Share your invite link above to see guest confirmations and wishes here.'}
                      </p>
                    ) : (
                      <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto">
                        {rsvps.map((r) => (
                          <div key={r.$id} className="rounded-xl border border-stone-200/70 bg-stone-50/70 p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <strong className="font-semibold text-stone-900">{r.guestName}</strong>
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                                  r.attendance === 'yes'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : r.attendance === 'maybe'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-stone-200 text-stone-700'
                                }`}
                              >
                                {r.attendance === 'yes'
                                  ? isAr ? `حاضر (${r.guestsCount})` : `Yes (${r.guestsCount})`
                                  : r.attendance === 'maybe'
                                    ? isAr ? 'ربما' : 'Maybe'
                                    : isAr ? 'معتذر' : 'No'}
                              </span>
                            </div>
                            {r.wishes && <p className="mt-1 text-stone-600">{r.wishes}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </aside>
              </section>
            )}
          </div>
        )}
      </div>

      {bookingDrawerTarget && (
        <div style={{ ['--accent' as string]: bookingDrawerTarget.provider.accentColor || '#8b5e68' }}>
          <BookingDrawer
            key={`${bookingDrawerTarget.provider.$id}-${bookingDrawerTarget.services.map((s) => s.$id).join(',')}`}
            provider={bookingDrawerTarget.provider}
            services={bookingDrawerTarget.services}
            specialists={bookingDrawerTarget.specialists}
            lang={lang}
            open
            onClose={() => setBookingDrawerTarget(null)}
            onRemoveService={(serviceId) =>
              setBookingDrawerTarget((cur) =>
                cur
                  ? {
                      ...cur,
                      services: cur.services.filter((s) => s.$id !== serviceId),
                    }
                  : null,
              )
            }
            weddingWorkspace={
              workspace
                ? {
                    workspaceId: workspace.$id,
                    workspaceSlug: workspace.workspaceSlug,
                    accessToken: workspace.accessToken,
                    defaultClientName: `${workspace.brideName} & ${workspace.groomName}`,
                  }
                : undefined
            }
            onBookingSuccess={handleBookedFromDrawer}
          />
        </div>
      )}
    </main>
  );
}
