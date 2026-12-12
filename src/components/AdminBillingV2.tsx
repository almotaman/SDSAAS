'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Heart, LoaderCircle, Upload } from 'lucide-react';
import { adminFetch, createAdminJwt } from '@/lib/adminClient';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { getProviderAccessState } from '@/lib/subscription';
import { WEDDING_STAGES, isProviderActiveOnWedding, parseWeddingCategories, type WeddingStageKey } from '@/lib/wedding';
import type { Provider } from '@/types/booking';

type Plan = 'monthly' | 'yearly' | 'wedding';
type ProgressStep = 'uploading' | 'verifying' | 'finalizing';
interface PlatformSettings {
  monthlyPriceText?: string;
  annualPriceText?: string;
  monthlyPriceAmount?: string;
  annualPriceAmount?: string;
  weddingPlanPriceText?: string;
  weddingPlanPriceAmount?: string;
  autoApproveSubscriptions?: boolean;
  platformInstapay?: string;
  platformVodafoneCash?: string;
  platformBankak?: string;
  platformWhatsapp?: string;
}
interface BillingPayment {
  $id: string;
  plan: Plan;
  priceAmount: number;
  currency: 'EGP' | 'SDG' | 'UNKNOWN';
  submittedAt: string;
  status: 'pending_review' | 'rejected' | 'approved' | 'processing';
  aiDecision: 'verified' | 'rejected' | 'manual_review' | 'unverified';
  userMessage: string;
  rejectionReason: string;
}
interface RenewalResponse {
  provider?: Provider;
  payment?: BillingPayment & { activatedPeriodEnd?: string };
  warning?: string;
}
interface StreamEvent {
  type: 'progress' | 'result' | 'error';
  step?: ProgressStep;
  message?: string;
  data?: RenewalResponse;
  uncertain?: boolean;
}

const STEP_COPY: Record<ProgressStep, string> = {
  uploading: 'Uploading receipt...',
  verifying: 'Verifying receipt with AI...',
  finalizing: 'Finalizing subscription review...',
};

function statusStyle(payment: BillingPayment): { label: string; className: string; icon: typeof CheckCircle2 } {
  if (payment.status === 'approved') {
    return { label: 'AI Verified — Plan Active', className: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: CheckCircle2 };
  }
  if (payment.status === 'rejected' || payment.aiDecision === 'rejected') {
    return { label: 'Receipt Not Verified', className: 'border-rose-200 bg-rose-50 text-rose-950', icon: AlertCircle };
  }
  return { label: 'Pending Manual Review', className: 'border-amber-200 bg-amber-50 text-amber-950', icon: Clock3 };
}

export default function AdminBillingV2({ provider, onUpdated }: { provider: Provider; onUpdated: (provider: Provider) => void }) {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [payments, setPayments] = useState<BillingPayment[]>([]);
  const [plan, setPlan] = useState<Plan>('monthly');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<ProgressStep>('uploading');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [slow, setSlow] = useState(false);
  const [weddingTags, setWeddingTags] = useState<WeddingStageKey[]>(() =>
    parseWeddingCategories(provider.weddingCategories),
  );
  const [savingTags, setSavingTags] = useState(false);
  const [tagMsg, setTagMsg] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const paymentsRefreshRunning = useRef(false);
  const access = getProviderAccessState(provider);
  const weddingActive = isProviderActiveOnWedding(provider);

  async function toggleWeddingStageTag(tag: WeddingStageKey) {
    const next = weddingTags.includes(tag)
      ? weddingTags.filter((item) => item !== tag)
      : [...weddingTags, tag];
    setWeddingTags(next);
    setSavingTags(true);
    setTagMsg('');
    try {
      const res = await adminFetch<{ provider: Provider }>('/api/admin/provider', {
        method: 'PATCH',
        body: JSON.stringify({ weddingCategories: next.join(',') }),
      });
      onUpdated(res.provider);
      setTagMsg('تم حفظ أقسام الزفاف · Wedding categories saved');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update wedding categories.');
    } finally {
      setSavingTags(false);
    }
  }

  const refreshPayments = useCallback(async () => {
    if (paymentsRefreshRunning.current) return;
    paymentsRefreshRunning.current = true;
    try {
      const result = await adminFetch<{ payments: BillingPayment[] }>('/api/admin/billing/renewal');
      setPayments(result.payments);
    } catch {
      // Keep the last known history visible during a temporary request failure.
    } finally {
      paymentsRefreshRunning.current = false;
    }
  }, []);

  useEffect(() => {
    void fetch('/api/platform-settings', { cache: 'no-store' })
      .then((response) => response.json())
      .then((value: PlatformSettings) => setSettings(value))
      .catch(() => setSettings(null));
    void refreshPayments();
  }, [refreshPayments]);

  const refreshLiveBilling = useCallback(() => {
    void fetch('/api/platform-settings', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: PlatformSettings | null) => {
        if (value) setSettings(value);
      })
      .catch(() => {});
    void adminFetch<{ provider: Provider }>('/api/admin/provider')
      .then((res) => {
        if (res.provider) onUpdated(res.provider);
      })
      .catch(() => {});
    void refreshPayments();
  }, [onUpdated, refreshPayments]);

  useZahyaLiveSync({
    tables: ['platform_settings', 'providers', 'subscription_payments'],
    onSync: refreshLiveBilling,
  });

  useEffect(() => {
    void refreshPayments();
  }, [
    provider.subscriptionStatus,
    provider.currentPeriodEnd,
    provider.trialEndsAt,
    provider.$updatedAt,
    refreshPayments,
  ]);

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setError('');
    setMessage('');
  }

  async function submitReceipt() {
    if (!file) {
      setError('Choose a receipt image before continuing.');
      fileInput.current?.focus();
      return;
    }
    setBusy(true);
    setStep('uploading');
    setSlow(false);
    setMessage('');
    setError('');
    const slowTimer = window.setTimeout(() => setSlow(true), 25000);
    try {
      const jwt = await createAdminJwt();
      const form = new FormData();
      form.set('receipt', file);
      form.set('plan', plan);
      const response = await fetch('/api/admin/billing/renewal?progress=1', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/x-ndjson, application/json' },
        body: form,
        cache: 'no-store',
      });
      let payload: RenewalResponse | null = null;
      let streamError = '';
      if (response.body && response.headers.get('content-type')?.includes('ndjson')) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = '';
        const consume = (line: string) => {
          if (!line.trim()) return;
          const event = JSON.parse(line) as StreamEvent;
          if (event.type === 'progress' && event.step) setStep(event.step);
          if (event.type === 'result') payload = event.data ?? null;
          if (event.type === 'error') streamError = event.message || 'The receipt could not be submitted.';
        };
        while (true) {
          const { value, done } = await reader.read();
          pending += decoder.decode(value, { stream: !done });
          const lines = pending.split('\n');
          pending = lines.pop() ?? '';
          lines.forEach(consume);
          if (done) break;
        }
        consume(pending);
      } else {
        const body = await response.json() as RenewalResponse & { error?: string };
        if (!response.ok) streamError = body.error || 'The receipt could not be submitted.';
        else payload = body;
      }
      if (streamError) throw new Error(streamError);
      if (!response.ok || !payload?.payment) {
        throw new Error('The request ended without a saved receipt result. Check Billing before uploading again; if no receipt appears, contact Zahya support.');
      }
      if (payload.provider) onUpdated(payload.provider);
      const resultPayment = payload.payment;
      if (resultPayment.status === 'approved') setMessage([resultPayment.userMessage || 'Your plan is active.', payload.warning].filter(Boolean).join(' '));
      else if (resultPayment.status === 'rejected') setError([resultPayment.userMessage || 'Receipt not verified. Please upload a clearer receipt.', payload.warning].filter(Boolean).join(' '));
      else setMessage([resultPayment.userMessage || 'Receipt received. The Zahya team will review it before activating your plan.', payload.warning].filter(Boolean).join(' '));
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      await refreshPayments();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The receipt could not be submitted.');
      await refreshPayments();
    } finally {
      window.clearTimeout(slowTimer);
      setSlow(false);
      setBusy(false);
    }
  }

  const latestPayment = payments[0];
  const priceText =
    plan === 'wedding'
      ? settings?.weddingPlanPriceText || '299 EGP / شهر'
      : plan === 'monthly'
        ? settings?.monthlyPriceText
        : settings?.annualPriceText;
  const providerUpdatedMs = provider.$updatedAt ? Date.parse(provider.$updatedAt) : Number.NaN;
  const latestPaymentMs = latestPayment?.submittedAt ? Date.parse(latestPayment.submittedAt) : Number.NaN;
  const supersededByPlanGrant = Boolean(
    latestPayment &&
    latestPayment.status === 'rejected' &&
    access.isActive &&
    Number.isFinite(providerUpdatedMs) &&
    Number.isFinite(latestPaymentMs) &&
    providerUpdatedMs > latestPaymentMs,
  );
  const hasPendingReview = access.isPendingReview || (!access.isActive && latestPayment?.status === 'pending_review');
  const accessMessage = hasPendingReview
    ? 'Subscription Payment Pending Review'
    : access.isExpired
      ? 'Your current subscription period has ended.'
      : access.isActive
        ? `Your current access remains active${Number.isFinite(access.daysRemaining) ? ` for ${access.daysRemaining} more days` : ''}.`
        : 'Subscription status is being checked.';
  const highlightedPayment = latestPayment && !supersededByPlanGrant ? latestPayment : undefined;
  const historyPayments = highlightedPayment ? payments.slice(1) : payments;

  return (
    <section className="space-y-5 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-500">Subscription billing</p>
        <h2 className="mt-2 text-2xl font-bold text-stone-950">Renew your Zahya plan</h2>
        <p className="mt-2 text-sm text-stone-600">{accessMessage}</p>
      </header>

      {highlightedPayment && (() => {
        const style = statusStyle(highlightedPayment);
        const Icon = style.icon;
        return (
          <div className={`rounded-2xl border p-4 ${style.className}`} role="status">
            <div className="flex items-start gap-3">
              <Icon size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="font-bold">{style.label}</h3>
                <p className="mt-1 text-sm leading-6">{highlightedPayment.rejectionReason || highlightedPayment.userMessage}</p>
                <p className="mt-2 text-xs opacity-80">
                  {highlightedPayment.plan === 'wedding'
                    ? 'Wedding Plan'
                    : highlightedPayment.plan === 'monthly'
                      ? 'Monthly'
                      : 'Yearly'}{' '}
                  plan · {new Date(highlightedPayment.submittedAt).toLocaleString()}
                </p>
                {(highlightedPayment.status === 'rejected' || highlightedPayment.aiDecision === 'rejected') && (
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    className="mt-3 rounded-full border border-rose-300 bg-white px-4 py-2 text-sm font-bold text-rose-900 hover:bg-rose-100"
                  >
                    Re-upload Clearer Receipt
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <div className="grid gap-3 sm:grid-cols-3">
        {([
          {
            value: 'monthly' as const,
            label: 'Monthly plan',
            detail: settings?.monthlyPriceText || 'Monthly subscription',
          },
          {
            value: 'yearly' as const,
            label: 'Yearly plan',
            detail: settings?.annualPriceText || 'Annual subscription',
          },
          {
            value: 'wedding' as const,
            label: '💍 Wedding Marketplace',
            detail: settings?.weddingPlanPriceText || '299 EGP / شهر',
          },
        ]).map((item) => {
          const isSelected = plan === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => {
                if (item.value === 'wedding' && plan === 'wedding') {
                  setPlan('monthly');
                } else {
                  setPlan(item.value);
                }
              }}
              aria-pressed={isSelected}
              className={`rounded-2xl border p-4 text-left transition ${
                isSelected
                  ? item.value === 'wedding'
                    ? 'border-rose-700 bg-rose-50 ring-2 ring-rose-700'
                    : 'border-ink bg-stone-100 ring-2 ring-ink'
                  : 'border-stone-200 hover:border-stone-400'
              }`}
            >
              <span className="block font-bold text-stone-950">{item.label}</span>
              <span className="mt-1 block text-sm text-stone-600">{item.detail}</span>
              {isSelected && item.value === 'wedding' && (
                <span className="mt-1.5 inline-block text-[11px] font-bold text-rose-800">
                  ✓ Selected (click to deselect)
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl bg-stone-50 p-4">
        <h3 className="font-bold text-stone-900">Zahya platform payment details</h3>
        <div className="mt-2 grid gap-2 text-sm text-stone-700 sm:grid-cols-2">
          {settings?.platformInstapay && <p><strong>InstaPay:</strong> {settings.platformInstapay}</p>}
          {settings?.platformVodafoneCash && <p><strong>Vodafone Cash:</strong> {settings.platformVodafoneCash}</p>}
          {settings?.platformBankak && <p><strong>Bankak:</strong> {settings.platformBankak}</p>}
          {!settings?.platformInstapay && !settings?.platformVodafoneCash && !settings?.platformBankak && <p>Payment instructions are being updated. You can still submit a receipt for manual review.</p>}
        </div>
      </div>

      <div className="space-y-3">
        <label className="block text-sm font-semibold text-stone-800" htmlFor="subscription-receipt">Transfer receipt image</label>
        <input
          ref={fileInput}
          id="subscription-receipt"
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={chooseFile}
          className="block w-full rounded-xl border border-stone-300 bg-white p-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:font-semibold"
        />
        {file && <p className="text-xs text-stone-600">Selected: {file.name}</p>}
        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
          <span>
            Paying for:{' '}
            <strong className="text-stone-900">
              {plan === 'wedding' ? '💍 Wedding Marketplace' : plan === 'monthly' ? 'Monthly Plan' : 'Yearly Plan'}
            </strong>
            {priceText ? ` (${priceText})` : ''}
          </span>
          {plan === 'wedding' && (
            <button
              type="button"
              onClick={() => setPlan('monthly')}
              className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
            >
              × Deselect Wedding Plan
            </button>
          )}
        </div>

        {busy && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-950" role="status" aria-live="polite">
            <div className="flex items-center gap-2 font-bold"><LoaderCircle className="animate-spin" size={18} />{STEP_COPY[step]}</div>
            <div aria-hidden="true" className="mt-3 h-1 overflow-hidden rounded-full bg-blue-200">
              <div
                style={{
                  width: `${step === 'uploading' ? 33 : step === 'verifying' ? 66 : 100}%`,
                  transition: 'width 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                className="h-full rounded-full bg-blue-700"
              />
            </div>
            <ol className="mt-2.5 grid gap-1 text-xs sm:grid-cols-3">
              {(['uploading', 'verifying', 'finalizing'] as const).map((current, idx) => {
                const activeIdx = (['uploading', 'verifying', 'finalizing'] as const).indexOf(step);
                const done = idx < activeIdx;
                return (
                  <li key={current} className={idx <= activeIdx ? 'font-bold text-blue-950' : 'text-blue-800/70'}>
                    {done ? '✓ ' : idx === activeIdx ? '● ' : '○ '}{STEP_COPY[current].replace('...', '')}
                  </li>
                );
              })}
            </ol>
            {slow && <p className="mt-3 text-sm">This is taking longer than usual. Keep this page open; do not upload again while the request is still running.</p>}
          </div>
        )}
        {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-900" role="alert">{error}</p>}
        {message && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-900" role="status">{message}</p>}
        <button
          type="button"
          onClick={() => void submitReceipt()}
          disabled={busy}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? <LoaderCircle className="animate-spin" size={18} /> : <Upload size={18} />}
          {busy ? STEP_COPY[step] : 'Upload receipt for verification'}
        </button>
      </div>

      {/* Wedding Provider Plan & Marketplace Add-On */}
      <div className="rounded-3xl border border-rose-200 bg-rose-50/50 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-rose-800">
              <Heart size={13} className="fill-rose-600 text-rose-600" />
              wedding.zahya.tech · باقة منصة الزفاف
            </p>
            <h3 className="mt-1 font-display text-xl font-bold text-stone-900">
              Wedding Marketplace Listing
            </h3>
            <p className="mt-1 text-xs leading-5 text-stone-600">
              تظهر خدماتك للعرسان في منصة الزفاف مع حجوزات وروابط دفع مباشرة للعريس.{' '}
              ({settings?.weddingPlanPriceText || '299 EGP / شهر'})
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                weddingActive
                  ? 'bg-emerald-100 text-emerald-900'
                  : provider.weddingPlanStatus === 'pending_review'
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-stone-200 text-stone-700'
              }`}
            >
              {weddingActive
                ? `Active through ${provider.weddingPlanExpiresAt ? new Date(provider.weddingPlanExpiresAt).toLocaleDateString() : 'Active'}`
                : provider.weddingPlanStatus === 'pending_review'
                  ? 'Pending Review'
                  : 'Not Listed Yet'}
            </span>
            <button
              type="button"
              onClick={() => {
                if (plan === 'wedding') {
                  setPlan('monthly');
                } else {
                  setPlan('wedding');
                  fileInput.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
              }}
              aria-pressed={plan === 'wedding'}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                plan === 'wedding'
                  ? 'bg-rose-700 text-white ring-2 ring-rose-300'
                  : 'border border-rose-300 bg-white text-rose-900 hover:bg-rose-100'
              }`}
            >
              {plan === 'wedding' ? '✓ Selected — Click to Deselect' : 'Select Wedding Plan to Pay'}
            </button>
          </div>
        </div>

        <div className="border-t border-rose-200/70 pt-3">
          <p className="text-xs font-bold text-stone-800">
            أقسام الزفاف التي تظهر بها خدماتك / Wedding Categories ({savingTags ? 'Saving…' : weddingTags.length}):
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {WEDDING_STAGES.filter((s) => s.key !== 'invites').map((st) => {
              const active = weddingTags.includes(st.key);
              return (
                <button
                  key={st.key}
                  type="button"
                  disabled={savingTags}
                  onClick={() => void toggleWeddingStageTag(st.key)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    active
                      ? 'bg-[#271d1a] text-white'
                      : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {st.emoji} {st.labelAr}
                </button>
              );
            })}
          </div>
          {tagMsg && <p className="mt-2 text-xs font-semibold text-emerald-800">{tagMsg}</p>}
        </div>
      </div>

      {historyPayments.length > 0 && (
        <div className="border-t border-stone-200 pt-4">
          <h3 className="font-bold text-stone-900">Previous subscription receipts</h3>
          <ul className="mt-2 space-y-2">
            {historyPayments.map((payment) => (
              <li key={payment.$id} className="flex items-center justify-between gap-3 text-sm text-stone-600">
                <span>
                  {payment.plan === 'wedding' ? 'Wedding Plan' : payment.plan === 'monthly' ? 'Monthly' : 'Yearly'} ·{' '}
                  {new Date(payment.submittedAt).toLocaleDateString()}
                </span>
                <span className="font-semibold">{payment.status === 'approved' ? 'Approved' : payment.status === 'rejected' ? 'Rejected' : 'Pending review'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}