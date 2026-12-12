'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Channel } from 'appwrite';
import { Bot, CalendarClock, Check, Clock3, Eye, LogOut, MessageCircle, RefreshCw, X } from 'lucide-react';
import { AdminRequestError, isAdminSessionExpired, signOutAdmin } from '@/lib/adminClient';
import { notifyZahyaLiveSync } from '@/lib/liveSync';
import { superadminFetch } from '@/lib/superadminClient';
import { getAppwriteServices } from '@/lib/appwrite';
import { getProviderAccessState } from '@/lib/subscription';
import {
  buildSubscriptionWhatsAppMessage,
  subscriptionWhatsAppUrl,
  type SubscriptionWhatsAppPlan,
  type SubscriptionWhatsAppTemplate,
} from '@/lib/subscriptionWhatsapp';
import type { Provider } from '@/types/booking';
import PlatformSettingsPanel from '@/components/PlatformSettingsPanel';
import type { SuperadminProviderRow } from './ProviderBotsDrawer';

const SubscriptionReceiptReview = dynamic(() => import('./SubscriptionReceiptReview'), { ssr: false });
const ProviderBotsDrawer = dynamic(() => import('./ProviderBotsDrawer'), { ssr: false });
const SuperadminTeamPanel = dynamic(() => import('./SuperadminTeamPanel'), { ssr: false });
const SuperadminWeddingPanel = dynamic(() => import('@/components/SuperadminWeddingPanel'), { ssr: false });

type Filter = 'all' | 'pending' | 'active' | 'trial' | 'expired';
type ProviderAction = 'monthly' | 'yearly' | 'trial' | 'expire' | 'wedding_activate' | 'wedding_expire';

const STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  trialing: 'Free Trial',
  pending_renewal: 'Renewal Under Review',
  expired: 'Expired',
};

function dateLabel(value?: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'No expiry date set';
  return new Date(value).toLocaleDateString('en');
}

export default function SuperadminDashboardV2() {
  const [rows, setRows] = useState<SuperadminProviderRow[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const [preview, setPreview] = useState<SuperadminProviderRow | null>(null);
  const [botsDrawerProvider, setBotsDrawerProvider] = useState<SuperadminProviderRow | null>(null);
  const [pendingRenewalCount, setPendingRenewalCount] = useState(0);
  const [receiptRefreshSignal, setReceiptRefreshSignal] = useState(0);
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
      const data = await superadminFetch<{ providers: Provider[] }>('/api/superadmin/providers');
      setRows(data.providers);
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
    const timer = window.setInterval(() => void refresh(), 15000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    try {
      const { client, databaseId } = getAppwriteServices();
      unsubscribe = client.subscribe(
        Channel.tablesdb(databaseId).table('providers').row(),
        () => {
          if (active) void refresh();
        },
      );
    } catch (realtimeError) {
      console.warn('Superadmin provider Realtime subscription could not be opened; polling remains enabled.', realtimeError);
    }
    return () => {
      active = false;
      unsubscribe();
    };
  }, [refresh]);

  const states = rows.map((provider) => ({ provider, access: getProviderAccessState(provider) }));
  const filtered = useMemo(() => states.filter(({ provider, access }) => {
    const matchesText = `${provider.name} ${provider.ownerEmail || ''}`.toLowerCase().includes(q.toLowerCase());
    const matchesFilter = filter === 'all'
      || (filter === 'active' && provider.subscriptionStatus === 'active')
      || (filter === 'trial' && provider.subscriptionStatus === 'trialing')
      || (filter === 'pending' && provider.subscriptionStatus === 'pending_renewal')
      || (filter === 'expired' && access.isExpired);
    return matchesText && matchesFilter;
  }), [states, q, filter]);

  async function act(provider: Provider, action: ProviderAction, label: string) {
    setBusy(`${provider.$id}:${action}`);
    setError('');
    try {
      const result = await superadminFetch<{ provider?: Provider }>(
        `/api/superadmin/providers/${encodeURIComponent(provider.$id)}`,
        {
          method: 'POST',
          body: JSON.stringify({ action }),
        },
      );
      if (!result.provider) throw new Error('Could not update subscription.');
      setRows((current) => current.map((row) => row.$id === provider.$id ? result.provider! : row));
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

  async function logout() {
    await signOutAdmin().catch(() => undefined);
    await fetch('/api/superadmin/session', { method: 'DELETE' });
    location.replace('/superadmin/login');
  }

  function openWhatsApp(provider: Provider) {
    setWhatsAppProvider(provider);
    setWhatsAppPhone(provider.whatsappNumber || '');
    setWhatsAppTemplate('approved');
    setWhatsAppPlan(provider.renewalPlan === 'yearly' ? 'yearly' : 'monthly');
    setWhatsAppReason('');
  }

  const cards: Array<[string, number]> = [
    ['Total Businesses', rows.length],
    ['Active Paid', rows.filter((provider) => provider.subscriptionStatus === 'active').length],
    ['In Free Trial', rows.filter((provider) => provider.subscriptionStatus === 'trialing').length],
    ['Pending Renewal Approval', pendingRenewalCount],
    ['Expired', states.filter(({ access }) => access.isExpired).length],
  ];
  const whatsAppMessage = whatsAppProvider ? buildSubscriptionWhatsAppMessage(whatsAppTemplate, {
    businessName: whatsAppProvider.name,
    plan: whatsAppPlan,
    periodEnd: whatsAppProvider.currentPeriodEnd,
    rejectionReason: whatsAppReason,
  }) : '';
  const whatsAppUrl = subscriptionWhatsAppUrl(whatsAppPhone, whatsAppMessage);

  return (
    <main className="min-h-screen bg-[#f5f2ee] p-4 text-stone-900 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-stone-500">Zahya platform</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-3xl">Superadmin</h1>
            {sessionInfo && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  sessionInfo.role === 'owner'
                    ? 'bg-[#1C1917] text-white'
                    : 'bg-blue-100 text-blue-900'
                }`}
              >
                {sessionInfo.role === 'owner' ? 'Platform Owner' : 'Onboarding Staff'}
                {sessionInfo.email ? ` · ${sessionInfo.email}` : ''}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-emerald-700">Live sync | {updated ? `Updated ${updated.toLocaleTimeString()}` : 'Connecting...'}</span>
          <button type="button" onClick={() => void refresh()} className="inline-flex items-center gap-2 rounded-full bg-[#1C1917] px-4 py-2 text-sm font-semibold text-white hover:bg-[#292524]">
            <RefreshCw size={15} /> Refresh Now
          </button>
          <button type="button" onClick={() => void logout()} className="inline-flex items-center gap-2 rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold">
            <LogOut size={15} /> Sign Out / Lock
          </button>
        </div>
      </header>

      {sessionInfo?.role === 'owner' && (
        <div className="mt-5 space-y-4">
          <PlatformSettingsPanel />
          <SuperadminTeamPanel />
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded-xl bg-rose-100 p-3 text-sm text-rose-900">{error}</p>}
      {toast && <p role="status" className="mt-4 rounded-xl bg-emerald-100 p-3 text-sm text-emerald-900">{toast}</p>}

      <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map(([label, value]) => (
          <article key={label} className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold text-stone-500">{label}</p>
            <strong className="mt-1 block text-3xl">{value}</strong>
          </article>
        ))}
      </section>

      <section className="mt-6 flex flex-wrap items-center gap-3">
        <input aria-label="Search businesses" placeholder="Search business or owner email" value={q} onChange={(event) => setQ(event.target.value)} className="min-w-64 flex-1 rounded-xl border border-stone-300 bg-white p-3" />
        <div className="flex flex-wrap gap-2">
          {([['all', 'All'], ['pending', 'Pending Review'], ['active', 'Active'], ['trial', 'Trial'], ['expired', 'Expired']] as [Filter, string][]).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className={`rounded-full px-4 py-2 text-xs font-bold ${filter === value ? 'bg-[#1C1917] text-white' : 'border border-stone-300 bg-white'}`}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-5 grid gap-4">
        {filtered.map(({ provider, access }) => {
          const status = provider.subscriptionStatus || 'active';
          const expiry = status === 'trialing'
            ? (provider.trialEndsAt || provider.currentPeriodEnd)
            : (provider.currentPeriodEnd || provider.trialEndsAt);
          const statusStyle = status === 'active' ? 'bg-emerald-100 text-emerald-900'
            : status === 'trialing' ? 'bg-blue-100 text-blue-900'
              : status === 'pending_renewal' ? 'bg-amber-100 text-amber-950' : 'bg-rose-100 text-rose-900';
          return (
            <article key={provider.$id} className="rounded-2xl bg-white p-5 shadow-sm">
              <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr_.85fr]">
                <section>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold">{provider.name}</h2>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusStyle}`}>{STATUS_LABEL[status] || status}</span>
                    {provider.weddingListed && provider.weddingPlanStatus !== 'expired' && (
                      <span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-800">
                        💍 Wedding Listed
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-stone-600">{provider.ownerEmail || 'Owner email unavailable'}</p>
                  <p className="mt-1 text-sm text-stone-600">WhatsApp: {provider.whatsappNumber || 'Not set'}</p>
                  <p className="mt-3 flex items-center gap-2 text-sm text-stone-700"><CalendarClock size={16} /> Period ends {dateLabel(expiry)}</p>
                  <p className="mt-1 flex items-center gap-2 text-sm text-stone-700"><Clock3 size={16} /> {access.daysRemaining === Infinity ? 'No expiry date set' : `${access.daysRemaining} ${access.daysRemaining === 1 ? 'day' : 'days'} remaining`}</p>
                  {provider.renewalPlan && <p className="mt-2 text-sm font-semibold text-amber-900">Submitted renewal: {provider.renewalPlan}</p>}
                  {provider.renewalSubmittedAt && <p className="mt-1 text-xs text-stone-500">Renewal submitted {dateLabel(provider.renewalSubmittedAt)}</p>}
                  {provider.renewalReceiptUrl && (
                    <button type="button" onClick={() => setPreview(provider)} className="mt-3 inline-flex items-center gap-2 rounded-full border border-stone-300 px-3 py-2 text-sm font-semibold">
                      <Eye size={16} /> Preview legacy renewal receipt
                    </button>
                  )}
                </section>

                <section className="flex flex-wrap content-start gap-2">
                  <p className="w-full text-xs font-bold uppercase tracking-wide text-stone-500">Plan actions</p>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(provider, 'monthly', 'monthly plan activated')} className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Activate Monthly</button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(provider, 'yearly', 'yearly plan activated')} className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Activate Yearly</button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(provider, 'trial', 'trial extended')} className="rounded-full border border-blue-300 px-4 py-2 text-sm font-bold text-blue-900 disabled:opacity-50">Add 7-Day Trial</button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(provider, 'expire', 'subscription marked expired')} className="rounded-full border border-rose-300 px-4 py-2 text-sm font-bold text-rose-900 disabled:opacity-50">Mark Expired</button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(provider, 'wedding_activate', 'wedding listing activated (30d)')} className="rounded-full bg-rose-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Activate Wedding Plan</button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(provider, 'wedding_expire', 'wedding listing expired')} className="rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 disabled:opacity-50">Expire Wedding</button>
                </section>

                <section className="flex flex-col items-start gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-stone-500">Business contact & onboarding</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => openWhatsApp(provider)} className="inline-flex items-center gap-2 rounded-full bg-[#128C7E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0f766e]">
                      <MessageCircle size={17} /> Auto-Fill WhatsApp
                    </button>
                    <button type="button" onClick={() => setBotsDrawerProvider(provider)} className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-stone-900 hover:bg-stone-50">
                      <Bot size={17} /> Bots & Ops
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    <span className={`rounded-full px-2.5 py-0.5 ${(provider.hasCustomerBotConfigured || provider.telegramBotUsername) ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>
                      {(provider.hasCustomerBotConfigured || provider.telegramBotUsername) ? `Customer: @${provider.telegramBotUsername}` : 'Customer Bot: Off'}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 ${(provider.hasOpsBotConfigured || provider.opsTelegramBotUsername) ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>
                      {(provider.hasOpsBotConfigured || provider.opsTelegramBotUsername) ? `Ops: @${provider.opsTelegramBotUsername}` : 'Ops Bot: Off'}
                    </span>
                  </div>
                </section>
              </div>
            </article>
          );
        })}
        {filtered.length === 0 && <p className="rounded-2xl bg-white p-5 text-sm text-stone-600">No businesses match this filter.</p>}
      </section>

      <SubscriptionReceiptReview
        onPendingCountChange={setPendingRenewalCount}
        onProviderChange={() => void refresh()}
        refreshSignal={receiptRefreshSignal}
      />

      <SuperadminWeddingPanel />

      {whatsAppProvider && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={`WhatsApp message for ${whatsAppProvider.name}`} onClick={() => setWhatsAppProvider(null)}>
          <section className="w-full max-w-xl space-y-4 rounded-3xl bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-stone-500">Auto-Fill WhatsApp</p>
                <h2 className="mt-1 text-xl font-bold">{whatsAppProvider.name}</h2>
              </div>
              <button type="button" aria-label="Close WhatsApp message" onClick={() => setWhatsAppProvider(null)} className="rounded-full p-2 hover:bg-stone-100"><X size={20} /></button>
            </header>
            <label className="block text-sm font-semibold">Business phone / WhatsApp number
              <input type="tel" value={whatsAppPhone} onChange={(event) => setWhatsAppPhone(event.target.value)} placeholder="Enter international number, e.g. +249..." className="mt-1 w-full rounded-xl border border-stone-300 p-3" />
              {!whatsAppProvider.whatsappNumber && <span className="mt-1 block text-xs font-normal text-amber-800">No business number is saved; enter one to create the WhatsApp link.</span>}
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold">Message template
                <select value={whatsAppTemplate} onChange={(event) => setWhatsAppTemplate(event.target.value as SubscriptionWhatsAppTemplate)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-3">
                  <option value="approved">Plan Approved</option>
                  <option value="rejected">Receipt Rejected - Please Re-upload</option>
                  <option value="reminder">Renewal Reminder</option>
                </select>
              </label>
              <label className="block text-sm font-semibold">Plan details
                <select value={whatsAppPlan} onChange={(event) => setWhatsAppPlan(event.target.value as SubscriptionWhatsAppPlan)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-3">
                  <option value="monthly">Monthly plan</option>
                  <option value="yearly">Yearly plan</option>
                </select>
              </label>
            </div>
            {whatsAppTemplate === 'rejected' && (
              <label className="block text-sm font-semibold">Optional rejection reason
                <input value={whatsAppReason} onChange={(event) => setWhatsAppReason(event.target.value)} placeholder="For example, the receipt image was unclear" className="mt-1 w-full rounded-xl border border-stone-300 p-3" />
              </label>
            )}
            <label className="block text-sm font-semibold">Ready-to-send message
              <textarea readOnly value={whatsAppMessage} rows={4} className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 p-3 text-sm" />
            </label>
            <a href={whatsAppUrl || undefined} target="_blank" rel="noreferrer" aria-disabled={!whatsAppUrl} className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-white ${whatsAppUrl ? 'bg-[#128C7E] hover:bg-[#0f766e]' : 'pointer-events-none bg-stone-400'}`}>
              <Check size={17} /> Open pre-filled WhatsApp
            </a>
          </section>
        </div>
      )}

      {preview && (
        <div role="dialog" aria-modal="true" aria-label="Payment receipt preview" onClick={() => setPreview(null)} className="fixed inset-0 z-[100] grid place-items-center bg-black/80 p-4">
          <button type="button" onClick={() => setPreview(null)} className="absolute right-5 top-5 rounded-full bg-white px-4 py-2 font-semibold">Close</button>
          <img onClick={(event) => event.stopPropagation()} src={`/api/superadmin/receipt?providerId=${encodeURIComponent(preview.$id)}`} alt={`Full receipt from ${preview.name}`} className="max-h-[90vh] max-w-full rounded-xl object-contain" />
        </div>
      )}

      {botsDrawerProvider && (
        <ProviderBotsDrawer
          provider={botsDrawerProvider}
          onClose={() => setBotsDrawerProvider(null)}
          onUpdated={(updatedProvider) => {
            setRows((current) => current.map((row) => row.$id === updatedProvider.$id ? updatedProvider : row));
            setBotsDrawerProvider(updatedProvider);
          }}
        />
      )}
    </main>
  );
}