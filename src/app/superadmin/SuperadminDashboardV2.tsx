'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Bot,
  CalendarClock,
  Check,
  Clock3,
  Eye,
  Heart,
  LogOut,
  MessageCircle,
  Receipt,
  RefreshCw,
  Settings,
  Store,
  Users,
  X,
} from 'lucide-react';
import { AdminRequestError, isAdminSessionExpired, signOutAdmin } from '@/lib/adminClient';
import { notifyZahyaLiveSync, useZahyaLiveSync } from '@/lib/liveSync';
import { superadminFetch, superadminFetchResponse } from '@/lib/superadminClient';
import { getProviderAccessState } from '@/lib/subscription';
import {
  canOverrideSubscriptionPayment,
  countPendingRenewalApprovals,
  formatSubscriptionPlanLabel,
  isSubscriptionPaymentReviewable,
  type ProviderPlanAction,
} from '@/lib/subscriptionPayments';
import { isProviderActiveOnWedding } from '@/lib/wedding';
import {
  buildSubscriptionWhatsAppMessage,
  subscriptionWhatsAppUrl,
  type SubscriptionWhatsAppPlan,
  type SubscriptionWhatsAppTemplate,
} from '@/lib/subscriptionWhatsapp';
import type { Provider } from '@/types/booking';
import PlatformSettingsPanel from '@/components/PlatformSettingsPanel';
import {
  getAiAssessmentBadge,
  getFinalDecisionBadge,
  type SuperadminPaymentRecord,
} from './SubscriptionReceiptReview';
import type { SuperadminProviderRow } from './ProviderBotsDrawer';

const SubscriptionReceiptReview = dynamic(() => import('./SubscriptionReceiptReview'), { ssr: false });
const ProviderBotsDrawer = dynamic(() => import('./ProviderBotsDrawer'), { ssr: false });
const SuperadminTeamPanel = dynamic(() => import('./SuperadminTeamPanel'), { ssr: false });
const SuperadminWeddingPanel = dynamic(() => import('@/components/SuperadminWeddingPanel'), { ssr: false });

type Filter = 'all' | 'needs_review' | 'active' | 'trial' | 'wedding' | 'expired';
type DashboardTab = 'stores' | 'receipts' | 'wedding' | 'settings' | 'team';

const STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  trialing: 'Free Trial',
  pending_renewal: 'Receipt Review',
  expired: 'Expired',
};

function dateLabel(value?: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'No expiry date';
  return new Date(value).toLocaleDateString('en');
}

export default function SuperadminDashboardV2() {
  const [tab, setTab] = useState<DashboardTab>('stores');
  const [rows, setRows] = useState<SuperadminProviderRow[]>([]);
  const [payments, setPayments] = useState<SuperadminPaymentRecord[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [botsDrawerProvider, setBotsDrawerProvider] = useState<SuperadminProviderRow | null>(null);
  const [pendingRenewalCount, setPendingRenewalCount] = useState(0);
  const [receiptRefreshSignal, setReceiptRefreshSignal] = useState(0);
  const [inlineReason, setInlineReason] = useState<Record<string, string>>({});
  const [sessionInfo, setSessionInfo] = useState<{ email: string; role: 'owner' | 'staff' } | null>(null);
  const [whatsAppProvider, setWhatsAppProvider] = useState<Provider | null>(null);
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [whatsAppTemplate, setWhatsAppTemplate] = useState<SubscriptionWhatsAppTemplate>('approved');
  const [whatsAppPlan, setWhatsAppPlan] = useState<SubscriptionWhatsAppPlan>('monthly');
  const [whatsAppReason, setWhatsAppReason] = useState('');
  const refreshRunning = useRef(false);
  const refreshAgain = useRef(false);

  const refresh = useCallback(async () => {
    if (document.visibilityState !== 'visible') return;
    if (refreshRunning.current) {
      refreshAgain.current = true;
      return;
    }
    refreshRunning.current = true;
    try {
      const [providersRes, paymentsRes] = await Promise.all([
        superadminFetch<{ providers: SuperadminProviderRow[] }>('/api/superadmin/providers'),
        superadminFetch<{ payments: SuperadminPaymentRecord[] }>('/api/superadmin/subscription-payments'),
      ]);
      setRows(providersRes.providers ?? []);
      setPayments(paymentsRes.payments ?? []);
      setUpdated(new Date());
      setError('');
    } catch (requestError) {
      if ((requestError instanceof AdminRequestError && requestError.status === 401) || isAdminSessionExpired(requestError)) {
        location.replace('/superadmin/login');
        return;
      }
      setError(requestError instanceof Error ? requestError.message : 'Refresh failed.');
    } finally {
      refreshRunning.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        window.setTimeout(() => void refresh(), 0);
      }
    }
  }, []);

  useEffect(() => {
    void superadminFetch<{ email: string; role?: 'owner' | 'staff' }>('/api/superadmin/session', {
      cache: 'no-store',
    })
      .then((res) => setSessionInfo({ email: res.email, role: res.role ?? 'owner' }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useZahyaLiveSync({
    tables: ['providers', 'subscription_payments'],
    onSync: () => {
      void refresh();
    },
  });

  useEffect(() => {
    setPendingRenewalCount(countPendingRenewalApprovals(payments));
  }, [payments]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const latestPaymentByProvider = useMemo(() => {
    const map = new Map<string, SuperadminPaymentRecord>();
    const sorted = [...payments].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    for (const item of sorted) {
      if (!map.has(item.providerId)) map.set(item.providerId, item);
    }
    return map;
  }, [payments]);

  const states = useMemo(
    () =>
      rows.map((provider) => ({
        provider,
        access: getProviderAccessState(provider),
        weddingActive: isProviderActiveOnWedding(provider),
        latestPayment: latestPaymentByProvider.get(provider.$id),
      })),
    [latestPaymentByProvider, rows],
  );

  const filtered = useMemo(
    () =>
      states.filter(({ provider, access, weddingActive, latestPayment }) => {
        const matchesText = `${provider.name} ${provider.slug} ${provider.ownerEmail || ''}`
          .toLowerCase()
          .includes(q.toLowerCase());
        const needsReview = Boolean(
          latestPayment && isSubscriptionPaymentReviewable(latestPayment.status, latestPayment.reviewedAt),
        );
        const matchesFilter =
          filter === 'all' ||
          (filter === 'needs_review' && (needsReview || provider.subscriptionStatus === 'pending_renewal' || provider.weddingPlanStatus === 'pending_review')) ||
          (filter === 'active' && provider.subscriptionStatus === 'active') ||
          (filter === 'trial' && provider.subscriptionStatus === 'trialing') ||
          (filter === 'wedding' && weddingActive) ||
          (filter === 'expired' && access.isExpired);
        return matchesText && matchesFilter;
      }),
    [states, q, filter],
  );

  async function act(provider: Provider, action: ProviderPlanAction, label: string) {
    setBusy(`${provider.$id}:${action}`);
    setError('');
    try {
      const result = await superadminFetch<{ provider?: SuperadminProviderRow }>(
        `/api/superadmin/providers/${encodeURIComponent(provider.$id)}`,
        {
          method: 'POST',
          body: JSON.stringify({ action }),
        },
      );
      if (!result.provider) throw new Error('Could not update subscription.');
      setRows((current) => current.map((row) => (row.$id === provider.$id ? result.provider! : row)));
      setReceiptRefreshSignal((current) => current + 1);
      notifyZahyaLiveSync(['providers', 'subscription_payments']);
      setToast(`${provider.name}: ${label}`);
      setUpdated(new Date());
      window.setTimeout(() => setToast(''), 3500);
    } catch (requestError) {
      if ((requestError instanceof AdminRequestError && requestError.status === 401) || isAdminSessionExpired(requestError)) {
        location.replace('/superadmin/login');
        return;
      }
      setError(requestError instanceof Error ? requestError.message : 'Could not update subscription.');
    } finally {
      setBusy('');
    }
  }

  async function reviewInlineReceipt(
    payment: SuperadminPaymentRecord,
    action: 'approve' | 'reject' | 'override',
  ) {
    const reason = (inlineReason[payment.$id] ?? '').trim();
    if ((action === 'reject' || action === 'override') && reason.length < 4) {
      setError(`Enter a clear ${action === 'reject' ? 'rejection' : 'override'} note (min 4 characters) for ${payment.providerName}.`);
      return;
    }
    setBusy(`receipt:${payment.$id}`);
    setError('');
    try {
      await superadminFetch(`/api/superadmin/subscription-payments/${encodeURIComponent(payment.$id)}`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      });
      notifyZahyaLiveSync(['providers', 'subscription_payments']);
      setToast(
        action === 'override'
          ? `${payment.providerName}: Receipt manually overridden & plan activated.`
          : action === 'approve'
            ? `${payment.providerName}: Receipt approved & plan activated.`
            : `${payment.providerName}: Receipt rejected.`,
      );
      setReceiptRefreshSignal((c) => c + 1);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not review receipt.');
    } finally {
      setBusy('');
    }
  }

  async function openReceiptPreview(paymentId: string) {
    try {
      const response = await superadminFetchResponse(
        `/api/superadmin/receipt?paymentId=${encodeURIComponent(paymentId)}`,
      );
      if (!response.ok) throw new Error('Receipt image is unavailable.');
      const url = URL.createObjectURL(await response.blob());
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open receipt preview.');
    }
  }

  async function logout() {
    await signOutAdmin().catch(() => undefined);
    await fetch('/api/superadmin/session', { method: 'DELETE' });
    location.replace('/superadmin/login');
  }

  function openWhatsApp(provider: Provider) {
    setWhatsAppProvider(provider);
    setWhatsAppPhone(provider.whatsappNumber || '');
    setWhatsAppTemplate('approved');
    setWhatsAppPlan(provider.renewalPlan?.includes('yearly') ? 'yearly' : 'monthly');
    setWhatsAppReason('');
  }

  const whatsAppMessage = whatsAppProvider
    ? buildSubscriptionWhatsAppMessage(whatsAppTemplate, {
        businessName: whatsAppProvider.name,
        plan: whatsAppPlan,
        periodEnd: whatsAppProvider.currentPeriodEnd,
        rejectionReason: whatsAppReason,
      })
    : '';
  const whatsAppUrl = subscriptionWhatsAppUrl(whatsAppPhone, whatsAppMessage);

  return (
    <main className="min-h-screen bg-[#f5f2ee] p-4 text-stone-900 sm:p-8">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Top Command Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5">
          <div>
            <p className="text-xs font-medium text-stone-500">Zahya Control Center</p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-3xl font-medium">Superadmin</h1>
              {sessionInfo && (
                <span
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    sessionInfo.role === 'owner'
                      ? 'bg-[#1C1917] text-white'
                      : 'bg-blue-50 text-blue-900 border border-blue-200/70'
                  }`}
                >
                  {sessionInfo.role === 'owner' ? 'Platform Owner' : 'Onboarding Staff'}
                  {sessionInfo.email ? ` · ${sessionInfo.email}` : ''}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-md border border-emerald-200/70 bg-emerald-50 px-3 py-1.5 text-xs font-medium tabular-nums text-emerald-800">
              Live sync · {updated ? updated.toLocaleTimeString() : 'Connecting…'}
            </span>
            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1C1917] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#292524]"
            >
              <RefreshCw size={14} strokeWidth={1.5} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium hover:bg-stone-50"
            >
              <LogOut size={14} strokeWidth={1.5} /> Sign out
            </button>
          </div>
        </header>

        {/* KPI Overview Grid */}
        <section className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 tabular-nums">
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <p className="text-xs font-medium text-stone-500">Total stores</p>
            <strong className="mt-1 block text-3xl font-semibold">{rows.length}</strong>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-white p-4">
            <p className="text-xs font-medium text-emerald-700">Active paid</p>
            <strong className="mt-1 block text-3xl font-semibold text-emerald-900">
              {rows.filter((p) => p.subscriptionStatus === 'active').length}
            </strong>
          </div>
          <div className="rounded-xl border border-blue-200/80 bg-white p-4">
            <p className="text-xs font-medium text-blue-700">Free trials</p>
            <strong className="mt-1 block text-3xl font-semibold text-blue-900">
              {rows.filter((p) => p.subscriptionStatus === 'trialing').length}
            </strong>
          </div>
          <div className="rounded-xl border border-rose-200/80 bg-white p-4">
            <p className="text-xs font-medium text-[#8b1e2b]">Wedding listed</p>
            <strong className="mt-1 block text-3xl font-semibold text-[#8b1e2b]">
              {states.filter((s) => s.weddingActive).length}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => setTab('receipts')}
            className={`rounded-xl border p-4 text-start transition-colors duration-150 ${
              pendingRenewalCount > 0
                ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50'
                : 'border-stone-200 bg-white hover:bg-stone-50'
            }`}
          >
            <p className="text-xs font-medium text-amber-900">Needs receipt review</p>
            <strong className="mt-1 block text-3xl font-semibold text-amber-950">{pendingRenewalCount}</strong>
          </button>
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <p className="text-xs font-medium text-stone-500">Expired</p>
            <strong className="mt-1 block text-3xl font-semibold text-rose-800">
              {states.filter(({ access }) => access.isExpired).length}
            </strong>
          </div>
        </section>

        {/* Primary Dashboard Navigation Tabs */}
        <nav className="flex flex-wrap gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-sm">
          <button
            type="button"
            onClick={() => setTab('stores')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              tab === 'stores' ? 'bg-[#1C1917] text-white shadow' : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <Store size={15} /> Stores &amp; Inline Receipts ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('receipts')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              tab === 'receipts' ? 'bg-[#1C1917] text-white shadow' : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <Receipt size={15} /> Receipt Review Queue
            {pendingRenewalCount > 0 && (
              <span className="rounded-md bg-amber-300 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-stone-950">
                {pendingRenewalCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('wedding')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              tab === 'wedding' ? 'bg-rose-700 text-white shadow' : 'text-stone-700 hover:bg-rose-50'
            }`}
          >
            <Heart size={15} /> Wedding Picks &amp; E-Invites
          </button>
          {sessionInfo?.role === 'owner' && (
            <>
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                  tab === 'settings' ? 'bg-[#1C1917] text-white shadow' : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Settings size={15} /> Pricing &amp; Payment Accounts
              </button>
              <button
                type="button"
                onClick={() => setTab('team')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                  tab === 'team' ? 'bg-[#1C1917] text-white shadow' : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Users size={15} /> Team Access
              </button>
            </>
          )}
        </nav>

        {error && <p role="alert" className="rounded-xl bg-rose-100 p-3 text-sm font-semibold text-rose-900">{error}</p>}
        {toast && <p role="status" className="rounded-xl bg-emerald-100 p-3 text-sm font-semibold text-emerald-900">{toast}</p>}

        {/* TAB 1: UNIFIED STORES & INLINE RECEIPT CONTROLS */}
        {tab === 'stores' && (
          <div className="space-y-4">
            <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
              <input
                aria-label="Search businesses"
                placeholder="Search by store name, slug, or owner email…"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                className="min-w-64 flex-1 rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm outline-none focus:border-stone-900 focus:bg-white"
              />
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['needs_review', 'Needs review'],
                    ['active', 'Active'],
                    ['trial', 'Trial'],
                    ['wedding', 'Wedding'],
                    ['expired', 'Expired'],
                  ] as [Filter, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFilter(value)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                      filter === value
                        ? 'bg-[#1C1917] text-white'
                        : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            <section className="grid gap-4">
              {filtered.map(({ provider, access, weddingActive, latestPayment }) => {
                const status = provider.subscriptionStatus || 'active';
                const expiry =
                  status === 'trialing'
                    ? provider.trialEndsAt || provider.currentPeriodEnd
                    : provider.currentPeriodEnd || provider.trialEndsAt;
                const statusStyle =
                  status === 'active'
                    ? 'bg-emerald-100 text-emerald-900'
                    : status === 'trialing'
                      ? 'bg-blue-100 text-blue-900'
                      : status === 'pending_renewal'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-rose-100 text-rose-900';

                const latestReviewable =
                  latestPayment && isSubscriptionPaymentReviewable(latestPayment.status, latestPayment.reviewedAt);
                const latestOverridable =
                  latestPayment &&
                  canOverrideSubscriptionPayment(
                    latestPayment.status,
                    latestPayment.reviewedAt,
                    latestPayment.duplicateReference,
                  );

                return (
                  <article
                    key={provider.$id}
                    className="rounded-2xl border border-stone-200 bg-white p-5"
                  >
                    <div className="grid gap-5 lg:grid-cols-[1.05fr_1.1fr_.95fr]">
                      {/* Column 1: Business & Plans Status */}
                      <section className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl font-bold text-stone-950">{provider.name}</h2>
                          <span className={`rounded-md px-2.5 py-0.5 text-xs font-medium ${statusStyle}`}>
                            {STATUS_LABEL[status] || status}
                          </span>
                          {weddingActive ? (
                            <span className="rounded-md bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-[#8b1e2b]">
                              Wedding add-on active
                            </span>
                          ) : provider.weddingPlanStatus === 'pending_review' ? (
                            <span className="rounded-md bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                              Wedding review
                            </span>
                          ) : null}
                        </div>

                        <p className="text-xs text-stone-600">
                          /{provider.slug} · {provider.ownerEmail || 'Owner email unavailable'}
                        </p>
                        <p className="text-xs tabular-nums text-stone-600">
                          WhatsApp: {provider.whatsappNumber || 'Not set'}
                        </p>

                        <div className="flex flex-wrap gap-3 pt-1 text-xs tabular-nums text-stone-700">
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock size={14} strokeWidth={1.5} /> Base ends {dateLabel(expiry)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock3 size={14} strokeWidth={1.5} />{' '}
                            {access.daysRemaining === Infinity
                              ? 'No expiry'
                              : `${access.daysRemaining}d left`}
                          </span>
                        </div>
                        {weddingActive && (
                          <p className="text-xs font-medium tabular-nums text-[#8b1e2b]">
                            Listed on wedding.zahya.tech until {dateLabel(provider.weddingPlanExpiresAt)}
                          </p>
                        )}
                      </section>

                      {/* Column 2: Latest Receipt Status Inline */}
                      <section className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                        <p className="text-xs font-medium text-stone-500">
                          Latest payment receipt
                        </p>
                        {!latestPayment ? (
                          <p className="mt-2 text-xs text-stone-500">
                            No billing receipts uploaded for this store yet.
                          </p>
                        ) : (
                          <div className="mt-2 space-y-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <strong className="text-stone-900">
                                {formatSubscriptionPlanLabel(latestPayment.plan)}
                              </strong>
                              {(() => {
                                const badge = getFinalDecisionBadge(latestPayment);
                                const Icon = badge.icon;
                                return (
                                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badge.style}`}>
                                    <Icon size={11} /> {badge.label}
                                  </span>
                                );
                              })()}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {(() => {
                                const ai = getAiAssessmentBadge(latestPayment);
                                const AiIcon = ai.icon;
                                return (
                                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${ai.style}`}>
                                    <AiIcon size={10} /> {ai.label}
                                  </span>
                                );
                              })()}
                              <span className="text-stone-500">
                                {new Date(latestPayment.submittedAt).toLocaleDateString('en')}
                              </span>
                              <button
                                type="button"
                                onClick={() => void openReceiptPreview(latestPayment.$id)}
                                className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-white px-2.5 py-0.5 font-bold text-stone-800 hover:bg-stone-100"
                              >
                                <Eye size={11} /> View Receipt
                              </button>
                            </div>

                            <p className="line-clamp-2 text-[11px] text-stone-600">
                              {latestPayment.rejectionReason || latestPayment.aiNote || latestPayment.userMessage}
                            </p>

                            {(latestReviewable || latestOverridable) && (
                              <div className="space-y-2 border-t border-stone-200 pt-2">
                                <input
                                  type="text"
                                  value={inlineReason[latestPayment.$id] ?? ''}
                                  onChange={(e) =>
                                    setInlineReason((cur) => ({ ...cur, [latestPayment.$id]: e.target.value }))
                                  }
                                  placeholder="Note required to Reject or Override…"
                                  className="w-full rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                                <div className="flex flex-wrap gap-1.5">
                                  {latestReviewable && latestPayment.aiDecision !== 'rejected' && (
                                    <button
                                      type="button"
                                      disabled={Boolean(busy)}
                                      onClick={() => void reviewInlineReceipt(latestPayment, 'approve')}
                                      className="rounded-full bg-emerald-700 px-3 py-1 font-bold text-white disabled:opacity-50"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  {latestReviewable && (
                                    <button
                                      type="button"
                                      disabled={Boolean(busy)}
                                      onClick={() => void reviewInlineReceipt(latestPayment, 'reject')}
                                      className="rounded-full border border-rose-300 bg-white px-3 py-1 font-bold text-rose-900 disabled:opacity-50"
                                    >
                                      Reject
                                    </button>
                                  )}
                                  {latestOverridable && (
                                    <button
                                      type="button"
                                      disabled={Boolean(busy)}
                                      onClick={() => void reviewInlineReceipt(latestPayment, 'override')}
                                      className="rounded-full border border-amber-400 bg-amber-100 px-3 py-1 font-bold text-amber-950 disabled:opacity-50"
                                    >
                                      Override &amp; Activate
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </section>

                      {/* Column 3: Manual Plan & Add-On Controls */}
                      <section className="space-y-3">
                        <div>
                          <p className="text-xs font-medium text-stone-500">
                            Base plan controls
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void act(provider, 'monthly', 'Monthly plan activated')}
                              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                            >
                              +30d Monthly
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void act(provider, 'yearly', 'Yearly plan activated')}
                              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                            >
                              +365d Yearly
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void act(provider, 'trial', '7-day trial added')}
                              className="rounded-lg border border-blue-300 px-3 py-1.5 text-xs font-medium text-blue-900 disabled:opacity-50"
                            >
                              +7d Trial
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void act(provider, 'expire', 'Marked expired')}
                              className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-900 disabled:opacity-50"
                            >
                              Expire
                            </button>
                          </div>
                        </div>

                        <div>
                          <p className="text-xs font-medium text-[#8b1e2b]">
                            Wedding add-on (wedding.zahya.tech)
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void act(provider, 'wedding_activate', 'Wedding Add-on activated (+30d)')}
                              className="rounded-lg bg-[#8b1e2b] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                            >
                              Activate wedding add-on
                            </button>
                            {weddingActive && (
                              <button
                                type="button"
                                disabled={Boolean(busy)}
                                onClick={() => void act(provider, 'wedding_expire', 'Wedding Add-on removed')}
                                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-[#8b1e2b] disabled:opacity-50"
                              >
                                Remove add-on
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => openWhatsApp(provider)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#128C7E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0f766e]"
                          >
                            <MessageCircle size={13} strokeWidth={1.5} /> WhatsApp
                          </button>
                          <button
                            type="button"
                            onClick={() => setBotsDrawerProvider(provider)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-900 hover:bg-stone-50"
                          >
                            <Bot size={13} /> Bots &amp; Ops
                          </button>
                        </div>
                      </section>
                    </div>
                  </article>
                );
              })}

              {filtered.length === 0 && (
                <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-600">
                  No businesses match this filter.
                </p>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: RECEIPT REVIEW QUEUE */}
        {tab === 'receipts' && (
          <SubscriptionReceiptReview
            onPendingCountChange={setPendingRenewalCount}
            onProviderChange={() => void refresh()}
            refreshSignal={receiptRefreshSignal}
          />
        )}

        {/* TAB 3: WEDDING PLATFORM & E-INVITES */}
        {tab === 'wedding' && <SuperadminWeddingPanel />}

        {/* TAB 4: PLATFORM SETTINGS */}
        {tab === 'settings' && sessionInfo?.role === 'owner' && <PlatformSettingsPanel />}

        {/* TAB 5: TEAM ACCESS */}
        {tab === 'team' && sessionInfo?.role === 'owner' && <SuperadminTeamPanel />}
      </div>

      {/* WhatsApp Modal */}
      {whatsAppProvider && (
        <div
          className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setWhatsAppProvider(null)}
        >
          <section
            className="w-full max-w-xl space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_20px_50px_rgba(33,28,26,0.16)]"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Auto-fill WhatsApp</p>
                <h2 className="mt-1 text-xl font-semibold">{whatsAppProvider.name}</h2>
              </div>
              <button
                type="button"
                aria-label="Close WhatsApp message"
                onClick={() => setWhatsAppProvider(null)}
                className="rounded-lg p-2 hover:bg-stone-100"
              >
                <X size={20} />
              </button>
            </header>
            <label className="block text-sm font-semibold">
              Business WhatsApp number
              <input
                type="tel"
                value={whatsAppPhone}
                onChange={(event) => setWhatsAppPhone(event.target.value)}
                placeholder="e.g. +249..."
                className="mt-1 w-full rounded-xl border border-stone-300 p-3"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold">
                Template
                <select
                  value={whatsAppTemplate}
                  onChange={(event) => setWhatsAppTemplate(event.target.value as SubscriptionWhatsAppTemplate)}
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-3"
                >
                  <option value="approved">Plan Approved</option>
                  <option value="rejected">Receipt Rejected</option>
                  <option value="reminder">Renewal Reminder</option>
                </select>
              </label>
              <label className="block text-sm font-semibold">
                Plan details
                <select
                  value={whatsAppPlan}
                  onChange={(event) => setWhatsAppPlan(event.target.value as SubscriptionWhatsAppPlan)}
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-3"
                >
                  <option value="monthly">Monthly plan</option>
                  <option value="yearly">Yearly plan</option>
                </select>
              </label>
            </div>
            {whatsAppTemplate === 'rejected' && (
              <input
                value={whatsAppReason}
                onChange={(event) => setWhatsAppReason(event.target.value)}
                placeholder="Rejection reason"
                className="w-full rounded-xl border border-stone-300 p-3 text-sm"
              />
            )}
            <textarea
              readOnly
              value={whatsAppMessage}
              rows={4}
              className="w-full rounded-xl border border-stone-300 bg-stone-50 p-3 text-sm"
            />
            <a
              href={whatsAppUrl || undefined}
              target="_blank"
              rel="noreferrer"
              aria-disabled={!whatsAppUrl}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-white ${
                whatsAppUrl ? 'bg-[#128C7E] hover:bg-[#0f766e]' : 'pointer-events-none bg-stone-400'
              }`}
            >
              <Check size={17} /> Open pre-filled WhatsApp
            </a>
          </section>
        </div>
      )}

      {previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment receipt preview"
          onClick={() => setPreviewUrl('')}
          className="fixed inset-0 z-[100] grid place-items-center bg-black/80 p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewUrl('')}
            className="absolute right-5 top-5 rounded-full bg-white px-4 py-2 font-semibold"
          >
            Close
          </button>
          <img
            onClick={(event) => event.stopPropagation()}
            src={previewUrl}
            alt="Full receipt preview"
            className="max-h-[90vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}

      {botsDrawerProvider && (
        <ProviderBotsDrawer
          provider={botsDrawerProvider}
          onClose={() => setBotsDrawerProvider(null)}
          onUpdated={(updatedProvider) => {
            setRows((cur) => cur.map((r) => (r.$id === updatedProvider.$id ? updatedProvider : r)));
            setBotsDrawerProvider(updatedProvider);
            void refresh();
          }}
        />
      )}
    </main>
  );
}
