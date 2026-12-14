'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Heart,
  LoaderCircle,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { adminFetch, createAdminJwt } from '@/lib/adminClient';
import { notifyZahyaLiveSync, useZahyaLiveSync } from '@/lib/liveSync';
import { getProviderAccessState } from '@/lib/subscription';
import {
  composeSubscriptionPlan,
  formatSubscriptionPlanLabel,
  parsePlanAmount,
  type SubscriptionPlan,
} from '@/lib/subscriptionPayments';
import {
  WEDDING_STAGES,
  isProviderActiveOnWedding,
  parseWeddingCategories,
  type WeddingStageKey,
} from '@/lib/wedding';
import type { Provider } from '@/types/booking';

type BaseSelection = 'monthly' | 'yearly' | 'none';
type ProgressStep = 'uploading' | 'verifying' | 'finalizing';

interface PlatformSettings {
  monthlyPriceText?: string;
  annualPriceText?: string;
  monthlyPriceAmount?: string;
  annualPriceAmount?: string;
  annualBadgeText?: string;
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
  plan: SubscriptionPlan | string;
  priceAmount: number;
  currency: 'EGP' | 'SDG' | 'UNKNOWN';
  submittedAt: string;
  status: 'pending_review' | 'rejected' | 'approved' | 'processing';
  aiDecision: 'verified' | 'rejected' | 'manual_review' | 'unverified';
  aiNote?: string;
  userMessage: string;
  rejectionReason: string;
  reviewedAt?: string;
  reviewedBy?: string;
  activatedPeriodEnd?: string;
}

interface RenewalResponse {
  provider?: Provider;
  payment?: BillingPayment;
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
  uploading: 'Uploading receipt…',
  verifying: 'Verifying receipt with AI…',
  finalizing: 'Updating your plan…',
};

function getHonestPaymentBadge(payment: BillingPayment): {
  label: string;
  detail: string;
  className: string;
  icon: typeof CheckCircle2;
} {
  if (payment.status === 'approved') {
    if (payment.reviewedBy === 'superadmin-override') {
      return {
        label: 'Manually Verified (Superadmin Override) — Plan Active',
        detail:
          payment.userMessage ||
          'AI flagged this image, then a Zahya Superadmin manually verified and activated your plan.',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-950',
        icon: ShieldCheck,
      };
    }
    if (payment.reviewedBy === 'superadmin') {
      return {
        label: 'Approved Manually by Zahya Admin — Plan Active',
        detail: payment.userMessage || 'Approved and activated by the Zahya support team.',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-950',
        icon: CheckCircle2,
      };
    }
    return {
      label: 'AI Auto-Verified — Plan Active',
      detail: payment.userMessage || 'Your receipt passed automatic verification.',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-950',
      icon: CheckCircle2,
    };
  }
  if (payment.status === 'rejected') {
    return {
      label: payment.reviewedBy === 'superadmin-rejection'
        ? 'Rejected by Zahya Admin'
        : 'Receipt Not Accepted by AI',
      detail:
        payment.rejectionReason ||
        payment.userMessage ||
        'Please upload a clearer transfer screenshot.',
      className: 'border-rose-200 bg-rose-50 text-rose-950',
      icon: AlertCircle,
    };
  }
  if (payment.status === 'processing') {
    return {
      label: 'Finalizing Plan Activation…',
      detail: payment.userMessage || 'Your receipt is being finalized.',
      className: 'border-blue-200 bg-blue-50 text-blue-950',
      icon: LoaderCircle,
    };
  }
  return {
    label: 'Pending Zahya Admin Review',
    detail:
      payment.userMessage ||
      'Receipt received and queued for manual verification by Zahya Admin.',
    className: 'border-amber-200 bg-amber-50 text-amber-950',
    icon: Clock3,
  };
}

function formatPriceLabel(
  labelText: string | undefined,
  amountText: string | undefined,
  fallback: string,
): string {
  const cleanLabel = (labelText ?? '').trim();
  if (cleanLabel) return cleanLabel;
  const parsed = parsePlanAmount(amountText ?? '');
  if (parsed !== null) {
    return `${new Intl.NumberFormat('en').format(parsed)} EGP`;
  }
  return fallback;
}

export default function AdminBillingV2({
  provider,
  onUpdated,
}: {
  provider: Provider;
  onUpdated: (provider: Provider) => void;
}) {
  const access = getProviderAccessState(provider);
  const weddingActive = isProviderActiveOnWedding(provider);
  const canAddonOnly = !access.isExpired;

  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [payments, setPayments] = useState<BillingPayment[]>([]);
  const [baseSelection, setBaseSelection] = useState<BaseSelection>(() =>
    canAddonOnly ? 'none' : 'monthly',
  );
  const [includeWeddingAddon, setIncludeWeddingAddon] = useState<boolean>(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<ProgressStep>('uploading');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [lastSubmittedPayment, setLastSubmittedPayment] = useState<BillingPayment | null>(null);
  const [copiedHandle, setCopiedHandle] = useState('');
  const [slow, setSlow] = useState(false);
  const [weddingTags, setWeddingTags] = useState<WeddingStageKey[]>(() =>
    parseWeddingCategories(provider.weddingCategories),
  );
  const [savingTags, setSavingTags] = useState(false);
  const [tagMsg, setTagMsg] = useState('');

  const fileInput = useRef<HTMLInputElement>(null);
  const paymentsRefreshRunning = useRef(false);

  const selectedPlan = composeSubscriptionPlan(baseSelection, includeWeddingAddon);

  const refreshPayments = useCallback(async () => {
    if (paymentsRefreshRunning.current) return;
    paymentsRefreshRunning.current = true;
    try {
      const result = await adminFetch<{ payments: BillingPayment[] }>('/api/admin/billing/renewal');
      setPayments(result.payments ?? []);
    } catch {
      // Keep last visible history if offline
    } finally {
      paymentsRefreshRunning.current = false;
    }
  }, []);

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

  useEffect(() => {
    void fetch('/api/platform-settings', { cache: 'no-store' })
      .then((response) => response.json())
      .then((value: PlatformSettings) => setSettings(value))
      .catch(() => setSettings(null));
    void refreshPayments();
  }, [refreshPayments]);

  useEffect(() => {
    if (access.isExpired && baseSelection === 'none') {
      setBaseSelection('monthly');
    }
  }, [access.isExpired, baseSelection]);

  useEffect(() => {
    setWeddingTags(parseWeddingCategories(provider.weddingCategories));
  }, [provider.weddingCategories]);

  useZahyaLiveSync({
    tables: ['platform_settings', 'providers', 'subscription_payments'],
    onSync: refreshLiveBilling,
  });

  function copyPaymentValue(id: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedHandle(id);
      window.setTimeout(() => setCopiedHandle((cur) => (cur === id ? '' : cur)), 1600);
    });
  }

  function handleSelectBase(next: BaseSelection) {
    setBaseSelection(next);
    if (next === 'none' && !includeWeddingAddon) {
      setIncludeWeddingAddon(true);
    }
    setMessage('');
    setError('');
  }

  function handleToggleWeddingAddon() {
    const next = !includeWeddingAddon;
    if (!next && baseSelection === 'none') {
      setBaseSelection('monthly');
    }
    setIncludeWeddingAddon(next);
    setMessage('');
    setError('');
  }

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
      notifyZahyaLiveSync('providers');
      setTagMsg('تم حفظ أقسام الزفاف · Wedding categories saved');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update wedding categories.');
    } finally {
      setSavingTags(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setError('');
    setMessage('');
  }

  async function submitReceipt() {
    if (!selectedPlan) {
      setError('Select a subscription plan or Wedding Add-on before uploading.');
      return;
    }
    if (!file) {
      setError('Choose a transfer receipt image before continuing.');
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
      form.set('plan', selectedPlan);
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
        const body = (await response.json()) as RenewalResponse & { error?: string };
        if (!response.ok) streamError = body.error || 'The receipt could not be submitted.';
        else payload = body;
      }
      if (streamError) throw new Error(streamError);
      if (!response.ok || !payload?.payment) {
        throw new Error(
          'The request ended without a saved receipt result. Check Billing history below before uploading again.',
        );
      }
      if (payload.provider) onUpdated(payload.provider);
      const resultPayment = payload.payment;
      setLastSubmittedPayment(resultPayment);
      if (resultPayment.status === 'approved') {
        setMessage([resultPayment.userMessage || 'Your plan is active.', payload.warning].filter(Boolean).join(' '));
      } else if (resultPayment.status === 'rejected') {
        setError(
          [
            resultPayment.rejectionReason || resultPayment.userMessage || 'Receipt not verified. Please upload a clearer receipt.',
            payload.warning,
          ]
            .filter(Boolean)
            .join(' '),
        );
      } else {
        setMessage(
          [
            resultPayment.userMessage || 'Receipt received and queued for manual review by the Zahya team.',
            payload.warning,
          ]
            .filter(Boolean)
            .join(' '),
        );
      }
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

  const monthlyLabel = formatPriceLabel(settings?.monthlyPriceText, settings?.monthlyPriceAmount, 'Monthly subscription');
  const annualLabel = formatPriceLabel(settings?.annualPriceText, settings?.annualPriceAmount, 'Annual subscription');
  const weddingAddonLabel = formatPriceLabel(
    settings?.weddingPlanPriceText,
    settings?.weddingPlanPriceAmount,
    '299 EGP / month',
  );

  const monthlyNum = parsePlanAmount(settings?.monthlyPriceAmount || settings?.monthlyPriceText || '');
  const annualNum = parsePlanAmount(settings?.annualPriceAmount || settings?.annualPriceText || '');
  const weddingNum = parsePlanAmount(settings?.weddingPlanPriceAmount || settings?.weddingPlanPriceText || '');

  const computedTotalLabel = (() => {
    const baseNum =
      baseSelection === 'monthly'
        ? monthlyNum
        : baseSelection === 'yearly'
          ? annualNum
          : 0;
    const addonNum = includeWeddingAddon ? weddingNum : 0;
    if (baseSelection === 'none' && includeWeddingAddon) {
      return weddingAddonLabel;
    }
    if (baseNum !== null && (!includeWeddingAddon || addonNum !== null)) {
      const sum = baseNum + (addonNum ?? 0);
      return `${new Intl.NumberFormat('en').format(sum)} EGP`;
    }
    if (baseSelection === 'monthly') {
      return includeWeddingAddon ? `${monthlyLabel} + ${weddingAddonLabel}` : monthlyLabel;
    }
    return includeWeddingAddon ? `${annualLabel} + ${weddingAddonLabel}` : annualLabel;
  })();

  const pendingOrActiveSubmission =
    lastSubmittedPayment ??
    payments.find((p) => p.status === 'pending_review' || p.status === 'processing');

  return (
    <section className="space-y-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-stone-500">
            Subscription &amp; Add-ons
          </p>
          <h2 className="mt-1 font-display text-3xl font-medium text-stone-950">
            Manage your Zahya plan
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Pick your main subscription (Monthly or Yearly) and optionally toggle on the{' '}
            <strong className="font-semibold">Wedding Marketplace Add-on</strong>.
          </p>
        </div>
      </header>

      {/* Live Status Cards (Base Plan + Wedding Add-On) */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div
          className={`rounded-xl border p-4 ${
            access.isPendingReview
              ? 'border-amber-200 bg-amber-50/70'
              : access.isExpired
                ? 'border-rose-200 bg-rose-50/70'
                : 'border-emerald-200 bg-emerald-50/60'
          }`}
        >
          <p className="text-xs font-medium text-stone-600">
            Main store subscription
          </p>
          <p className="mt-1 text-base font-semibold tabular-nums text-stone-950">
            {access.isPendingReview
              ? 'Payment under review'
              : access.isExpired
                ? 'Subscription expired'
                : provider.subscriptionStatus === 'active'
                  ? `Active (${Number.isFinite(access.daysRemaining) ? `${access.daysRemaining} days left` : 'Active'})`
                  : `Free trial (${Number.isFinite(access.daysRemaining) ? `${access.daysRemaining} days left` : 'Active'})`}
          </p>
          {provider.currentPeriodEnd && (
            <p className="mt-0.5 text-xs tabular-nums text-stone-600">
              Renews / expires: {new Date(provider.currentPeriodEnd).toLocaleDateString('en')}
            </p>
          )}
        </div>

        <div
          className={`rounded-xl border p-4 ${
            weddingActive
              ? 'border-rose-200 bg-rose-50/60'
              : provider.weddingPlanStatus === 'pending_review'
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-stone-200 bg-stone-50/70'
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#8b1e2b]">
            <Heart size={12} strokeWidth={1.5} className="text-[#8b1e2b]" />
            Wedding Marketplace Add-On (wedding.zahya.tech)
          </p>
          <p className="mt-1 text-base font-semibold tabular-nums text-stone-950">
            {weddingActive
              ? `Active until ${provider.weddingPlanExpiresAt ? new Date(provider.weddingPlanExpiresAt).toLocaleDateString('en') : 'Active'}`
              : provider.weddingPlanStatus === 'pending_review'
                ? 'Add-on receipt pending review'
                : 'Not added yet'}
          </p>
          <p className="mt-0.5 text-xs text-stone-600">
            {weddingActive
              ? 'Your services appear to couples on wedding.zahya.tech & Telegram Wedding Mini App.'
              : 'Optional add-on to appear in the Wedding Planner marketplace.'}
          </p>
        </div>
      </div>

      {/* Step 1: Base Plan Selector */}
      <div className="space-y-3">
        <p className="text-xs font-semibold text-stone-700">
          Step 1 · Choose base subscription plan
        </p>
        <div className={`grid gap-3 ${canAddonOnly ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <button
            type="button"
            onClick={() => handleSelectBase('monthly')}
            aria-pressed={baseSelection === 'monthly'}
            className={`rounded-xl border p-4 text-left transition-colors duration-150 ${
              baseSelection === 'monthly'
                ? 'border-ink bg-stone-100 ring-1 ring-ink'
                : 'border-stone-200 hover:border-stone-400'
            }`}
          >
            <span className="block text-sm font-semibold text-stone-950">Monthly plan</span>
            <span className="mt-1 block text-lg font-semibold tabular-nums text-stone-900">{monthlyLabel}</span>
            <span className="mt-0.5 block text-xs text-stone-500">30 days store access</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectBase('yearly')}
            aria-pressed={baseSelection === 'yearly'}
            className={`relative rounded-xl border p-4 text-left transition-colors duration-150 ${
              baseSelection === 'yearly'
                ? 'border-ink bg-stone-100 ring-1 ring-ink'
                : 'border-stone-200 hover:border-stone-400'
            }`}
          >
            {settings?.annualBadgeText && (
              <span className="mb-1 inline-block rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-900">
                {settings.annualBadgeText}
              </span>
            )}
            <span className="block text-sm font-semibold text-stone-950">Yearly plan</span>
            <span className="mt-1 block text-lg font-semibold tabular-nums text-stone-900">{annualLabel}</span>
            <span className="mt-0.5 block text-xs text-stone-500">365 days store access</span>
          </button>

          {canAddonOnly && (
            <button
              type="button"
              onClick={() => handleSelectBase('none')}
              aria-pressed={baseSelection === 'none'}
              className={`rounded-xl border p-4 text-left transition-colors duration-150 ${
                baseSelection === 'none'
                  ? 'border-[#8b1e2b] bg-rose-50/70 ring-1 ring-[#8b1e2b]'
                  : 'border-stone-200 hover:border-stone-400'
              }`}
            >
              <span className="block text-sm font-semibold text-stone-950">Keep current plan</span>
              <span className="mt-1 block text-sm font-semibold text-[#8b1e2b]">Add-on only</span>
              <span className="mt-0.5 block text-xs text-stone-500">
                Your store is already active — pay only for Wedding Add-on
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Step 2: Optional Wedding Marketplace Add-On */}
      <div
        className={`rounded-2xl border p-5 space-y-4 transition-colors duration-150 ${
          includeWeddingAddon
            ? 'border-[#8b1e2b]/60 bg-rose-50/50'
            : 'border-stone-200 bg-stone-50/60'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={includeWeddingAddon}
              onChange={handleToggleWeddingAddon}
              className="mt-1 h-4 w-4 rounded accent-[#8b1e2b]"
            />
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8b1e2b]">
                <Heart size={13} strokeWidth={1.5} />
                Step 2 · Optional add-on (+ {weddingAddonLabel})
              </p>
              <h3 className="mt-0.5 font-display text-xl font-medium text-stone-950">
                Add Wedding Marketplace listing (wedding.zahya.tech)
              </h3>
              <p className="mt-1 text-xs leading-5 text-stone-600">
                Include your studio in Zahya Weddings so couples discover you, book packages,
                and share direct Groom Payment Links. Toggle off anytime to pay only for your main plan.
              </p>
            </div>
          </label>

          <button
            type="button"
            onClick={handleToggleWeddingAddon}
            aria-pressed={includeWeddingAddon}
            className={`shrink-0 rounded-lg px-4 py-2 text-xs font-medium transition-colors duration-150 ${
              includeWeddingAddon
                ? 'bg-[#8b1e2b] text-white hover:bg-[#721722]'
                : 'border border-rose-300 bg-white text-[#8b1e2b] hover:bg-rose-50'
            }`}
          >
            {includeWeddingAddon ? 'Added — click to remove' : `Add wedding (+${weddingAddonLabel})`}
          </button>
        </div>

        {(weddingActive || includeWeddingAddon) && (
          <div className="border-t border-rose-200/70 pt-3">
            <p className="text-xs font-medium text-stone-800 tabular-nums">
              أقسام الزفاف التي تظهر بها خدماتك / Wedding Categories ({savingTags ? 'Saving…' : weddingTags.length})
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
                    className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-[#271d1a] text-white'
                        : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {st.labelAr}
                  </button>
                );
              })}
            </div>
            {tagMsg && <p className="mt-2 text-xs font-medium text-emerald-800">{tagMsg}</p>}
          </div>
        )}
      </div>

      {/* Step 3: Transfer Details + Upload New Receipt */}
      <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3">
          <div>
            <p className="text-xs font-medium text-stone-500">
              Step 3 · Transfer &amp; upload receipt
            </p>
            <p className="mt-0.5 text-base font-semibold text-stone-950">
              {selectedPlan ? formatSubscriptionPlanLabel(selectedPlan) : 'Select a plan above'}
            </p>
          </div>
          <div className="text-end">
            <p className="text-xs font-medium text-stone-500">Amount due</p>
            <p className="font-display text-2xl font-semibold tabular-nums text-stone-950">{computedTotalLabel}</p>
          </div>
        </div>

        <div className="grid gap-2 text-xs sm:grid-cols-3">
          {[
            { id: 'instapay', label: 'InstaPay', value: settings?.platformInstapay },
            { id: 'vf', label: 'Vodafone Cash', value: settings?.platformVodafoneCash },
            { id: 'bankak', label: 'Bankak', value: settings?.platformBankak },
          ]
            .filter((item) => Boolean(item.value))
            .map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="font-medium text-stone-500">{item.label}</p>
                  <p className="truncate font-mono text-xs font-semibold tabular-nums text-stone-900">
                    {item.value}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyPaymentValue(item.id, item.value || '')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-stone-100 px-2.5 py-1 font-medium text-stone-800 hover:bg-stone-200"
                >
                  {copiedHandle === item.id ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                  {copiedHandle === item.id ? 'Copied' : 'Copy'}
                </button>
              </div>
            ))}
        </div>

        {!settings?.platformInstapay && !settings?.platformVodafoneCash && !settings?.platformBankak && (
          <p className="text-xs text-stone-600">
            Payment instructions are being updated. You can still upload a receipt for manual review.
          </p>
        )}

        <div className="space-y-3">
          <label className="block text-sm font-bold text-stone-900" htmlFor="subscription-receipt">
            Upload NEW transfer receipt image for {selectedPlan ? formatSubscriptionPlanLabel(selectedPlan) : 'selected plan'}
          </label>
          <input
            ref={fileInput}
            id="subscription-receipt"
            type="file"
            accept="image/*"
            disabled={busy || !selectedPlan}
            onChange={chooseFile}
            className="block w-full rounded-xl border border-stone-300 bg-white p-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:font-semibold"
          />
          {file && <p className="text-xs font-semibold text-stone-700">Ready to upload: {file.name}</p>}

          {busy && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-950" role="status" aria-live="polite">
              <div className="flex items-center gap-2 font-bold">
                <LoaderCircle className="animate-spin" size={18} />
                {STEP_COPY[step]}
              </div>
              <div aria-hidden="true" className="mt-3 h-1 overflow-hidden rounded-full bg-blue-200">
                <div
                  style={{
                    width: `${step === 'uploading' ? 33 : step === 'verifying' ? 66 : 100}%`,
                    transition: 'width 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  className="h-full rounded-full bg-blue-700"
                />
              </div>
              <p className="mt-2 text-xs text-blue-900">
                {slow
                  ? 'Verification is taking longer than usual; please wait while we confirm.'
                  : settings?.autoApproveSubscriptions === false
                    ? 'Sending receipt to Zahya Admin for manual verification.'
                    : 'Uploading and running automatic AI verification.'}
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-900" role="alert">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="mt-2 rounded-full border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-bold text-rose-900 hover:bg-rose-100"
              >
                Re-upload Clearer Receipt
              </button>
            </div>
          )}

          {message && (
            <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-900" role="status">
              {message}
            </p>
          )}

          <button
            type="button"
            onClick={() => void submitReceipt()}
            disabled={busy || !file || !selectedPlan}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-ink px-6 py-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-stone-800 disabled:opacity-45"
          >
            {busy ? <LoaderCircle className="animate-spin" size={18} /> : <Upload size={17} strokeWidth={1.5} />}
            {busy
              ? 'Submitting receipt…'
              : `Upload & submit for ${selectedPlan ? formatSubscriptionPlanLabel(selectedPlan) : 'plan'}`}
          </button>
        </div>
      </div>

      {/* Live Current Submission / Recent Receipt History */}
      {(pendingOrActiveSubmission || payments.length > 0) && (
        <div className="space-y-3 border-t border-stone-200 pt-5">
          <h3 className="text-sm font-semibold text-stone-700">
            Receipt verification history
          </h3>
          <div className="space-y-2.5">
            {payments.slice(0, 6).map((payment) => {
              const badge = getHonestPaymentBadge(payment);
              const Icon = badge.icon;
              return (
                <div
                  key={payment.$id}
                  className={`rounded-xl border p-4 text-sm ${badge.className}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Icon size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">{badge.label}</p>
                        <p className="mt-0.5 text-xs opacity-90">{badge.detail}</p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md bg-white/80 px-2.5 py-1 text-xs font-medium tabular-nums text-stone-800">
                      {formatSubscriptionPlanLabel(payment.plan)} ·{' '}
                      {new Date(payment.submittedAt).toLocaleDateString('en')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
