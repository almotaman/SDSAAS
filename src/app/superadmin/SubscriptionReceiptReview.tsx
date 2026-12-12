'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Eye,
  LoaderCircle,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AdminRequestError, isAdminSessionExpired } from '@/lib/adminClient';
import { notifyZahyaLiveSync, useZahyaLiveSync } from '@/lib/liveSync';
import { superadminFetch, superadminFetchResponse } from '@/lib/superadminClient';
import {
  canOverrideSubscriptionPayment,
  countPendingRenewalApprovals,
  formatSubscriptionPlanLabel,
  isSubscriptionPaymentReviewable,
  type SubscriptionPlan,
} from '@/lib/subscriptionPayments';

export type SuperadminPaymentRecord = {
  $id: string;
  providerId: string;
  providerName: string;
  plan: SubscriptionPlan | string;
  priceAmount: number;
  currency: 'EGP' | 'SDG' | 'UNKNOWN';
  receiptFileId: string;
  submittedAt: string;
  status: 'pending_review' | 'rejected' | 'approved' | 'processing';
  aiDecision: 'verified' | 'rejected' | 'manual_review' | 'unverified';
  aiNote: string;
  userMessage: string;
  extractedAmount: number | null;
  extractedCurrency: 'EGP' | 'SDG' | 'UNKNOWN';
  transactionRef: string | null;
  duplicateReference: boolean;
  recipientStatus: 'match' | 'mismatch' | 'unknown';
  evidenceType: 'payment_receipt' | 'wallet_notification' | 'not_payment' | 'unclear';
  rejectionReason: string;
  reviewedAt: string;
  reviewedBy: string;
  activatedPeriodEnd: string;
};

type QueueFilter = 'all' | 'needs_action' | 'overridden' | 'approved' | 'rejected';

export function getAiAssessmentBadge(payment: SuperadminPaymentRecord) {
  if (payment.aiDecision === 'verified') {
    return { label: 'AI: Verified', style: 'bg-emerald-50 text-emerald-900 border-emerald-200', icon: CheckCircle2 };
  }
  if (payment.aiDecision === 'rejected') {
    return { label: 'AI: Rejected', style: 'bg-rose-50 text-rose-900 border-rose-200', icon: AlertCircle };
  }
  if (payment.aiDecision === 'unverified') {
    return { label: 'AI: Unverified', style: 'bg-stone-100 text-stone-800 border-stone-200', icon: AlertCircle };
  }
  return { label: 'AI: Manual Check Needed', style: 'bg-amber-50 text-amber-950 border-amber-200', icon: Clock3 };
}

export function getFinalDecisionBadge(payment: SuperadminPaymentRecord) {
  if (payment.status === 'approved') {
    if (payment.reviewedBy === 'superadmin-override') {
      return {
        label: 'Overridden & Activated by Admin',
        style: 'bg-amber-100 text-amber-950',
        icon: ShieldCheck,
      };
    }
    if (payment.reviewedBy === 'superadmin') {
      return {
        label: 'Approved by Admin',
        style: 'bg-emerald-100 text-emerald-950',
        icon: CheckCircle2,
      };
    }
    return {
      label: 'AI Auto-Approved',
      style: 'bg-emerald-100 text-emerald-950',
      icon: CheckCircle2,
    };
  }
  if (payment.status === 'rejected') {
    return {
      label: payment.reviewedBy === 'superadmin-rejection' ? 'Rejected by Admin' : 'AI Rejected',
      style: 'bg-rose-100 text-rose-900',
      icon: AlertCircle,
    };
  }
  if (payment.status === 'processing') {
    return { label: 'Activating…', style: 'bg-blue-100 text-blue-900', icon: LoaderCircle };
  }
  return { label: 'Needs Review', style: 'bg-amber-100 text-amber-950', icon: Clock3 };
}

export default function SubscriptionReceiptReview({
  onPendingCountChange,
  onProviderChange,
  refreshSignal = 0,
}: {
  onPendingCountChange?: (count: number) => void;
  onProviderChange?: () => void;
  refreshSignal?: number;
}) {
  const [payments, setPayments] = useState<SuperadminPaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [search, setSearch] = useState('');
  const [busyPaymentId, setBusyPaymentId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ paymentId: string; url: string } | null>(null);
  const refreshRunning = useRef(false);
  const refreshAgain = useRef(false);

  const refresh = useCallback(async (silent = false) => {
    if (refreshRunning.current) {
      refreshAgain.current = true;
      return;
    }
    refreshRunning.current = true;
    if (!silent) setLoading(true);
    try {
      const result = await superadminFetch<{ payments: SuperadminPaymentRecord[] }>(
        '/api/superadmin/subscription-payments',
      );
      setPayments(result.payments ?? []);
      setError('');
    } catch (requestError) {
      if ((requestError instanceof AdminRequestError && requestError.status === 401) || isAdminSessionExpired(requestError)) {
        location.replace('/superadmin/login');
        return;
      }
      setError(requestError instanceof Error ? requestError.message : 'Subscription receipts could not be loaded.');
    } finally {
      if (!silent) setLoading(false);
      refreshRunning.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        window.setTimeout(() => void refresh(true), 0);
      }
    }
  }, []);

  useEffect(() => {
    onPendingCountChange?.(countPendingRenewalApprovals(payments));
  }, [payments, onPendingCountChange]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (refreshSignal > 0) void refresh(true);
  }, [refreshSignal, refresh]);

  useZahyaLiveSync({
    tables: ['subscription_payments', 'providers'],
    onSync: () => {
      void refresh(true);
    },
  });

  useEffect(() => () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function openPreview(payment: SuperadminPaymentRecord) {
    setError('');
    try {
      const response = await superadminFetchResponse(
        `/api/superadmin/receipt?paymentId=${encodeURIComponent(payment.$id)}`,
      );
      if (response.status === 401) {
        location.replace('/superadmin/login');
        return;
      }
      if (!response.ok) throw new Error('Receipt preview is unavailable.');
      const url = URL.createObjectURL(await response.blob());
      setPreview((current) => {
        if (current?.url) URL.revokeObjectURL(current.url);
        return { paymentId: payment.$id, url };
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Receipt preview is unavailable.');
    }
  }

  async function review(payment: SuperadminPaymentRecord, action: 'approve' | 'reject' | 'override') {
    const reason = rejectionReasons[payment.$id]?.trim() ?? '';
    if ((action === 'reject' || action === 'override') && reason.length < 4) {
      setError(`Add a clear ${action === 'reject' ? 'rejection' : 'override'} reason for ${payment.providerName} before continuing.`);
      return;
    }
    setBusyPaymentId(payment.$id);
    setError('');
    setSuccess('');
    try {
      const result = await superadminFetch<{
        status: SuperadminPaymentRecord['status'];
        reviewedAt: string;
        reviewedBy: string;
        rejectionReason: string;
        userMessage?: string;
        currentPeriodEnd?: string;
      }>(`/api/superadmin/subscription-payments/${encodeURIComponent(payment.$id)}`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      });
      setPayments((current) =>
        current.map((item) =>
          item.$id === payment.$id
            ? {
                ...item,
                status: result.status,
                reviewedAt: result.reviewedAt,
                reviewedBy: result.reviewedBy,
                rejectionReason: result.rejectionReason,
                userMessage: result.userMessage ?? item.userMessage,
                activatedPeriodEnd: result.currentPeriodEnd ?? item.activatedPeriodEnd,
              }
            : item,
        ),
      );
      setSuccess(
        action === 'reject'
          ? `Receipt rejected for ${payment.providerName}.`
          : action === 'override'
            ? `Manual override saved and plan activated for ${payment.providerName}.`
            : `Subscription approved and activated for ${payment.providerName}.`,
      );
      onProviderChange?.();
      notifyZahyaLiveSync(['providers', 'subscription_payments']);
      await refresh(true);
    } catch (requestError) {
      if ((requestError instanceof AdminRequestError && requestError.status === 401) || isAdminSessionExpired(requestError)) {
        location.replace('/superadmin/login');
        return;
      }
      setError(requestError instanceof Error ? requestError.message : 'The subscription decision could not be saved.');
    } finally {
      setBusyPaymentId('');
    }
  }

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((payment) => {
      if (q && !`${payment.providerName} ${payment.transactionRef ?? ''} ${payment.plan}`.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === 'needs_action') {
        return isSubscriptionPaymentReviewable(payment.status, payment.reviewedAt);
      }
      if (filter === 'overridden') {
        return payment.status === 'approved' && payment.reviewedBy === 'superadmin-override';
      }
      if (filter === 'rejected') {
        return payment.status === 'rejected';
      }
      if (filter === 'approved') {
        return payment.status === 'approved';
      }
      return true;
    });
  }, [filter, payments, search]);

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-500">
            Subscription &amp; Add-On Receipts
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold text-stone-950">
            Receipt Review Queue ({filteredPayments.length})
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Inspect AI assessment separately from manual admin approval &amp; override decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store or ref…"
            className="rounded-full border border-stone-300 bg-stone-50 px-4 py-2 text-xs outline-none focus:border-stone-900 focus:bg-white"
          />
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="rounded-full border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', `All (${payments.length})`],
            ['needs_action', `Needs Review (${countPendingRenewalApprovals(payments)})`],
            ['overridden', 'Admin Overrides'],
            ['approved', 'Approved'],
            ['rejected', 'Rejected'],
          ] as [QueueFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              filter === key
                ? 'bg-[#1C1917] text-white'
                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-900" role="alert">{error}</p>}
      {success && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-900" role="status">{success}</p>}

      {loading && payments.length === 0 ? (
        <p className="rounded-2xl bg-white p-6 text-sm text-stone-600">Loading subscription receipts…</p>
      ) : filteredPayments.length === 0 ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600">
          No receipts match this filter right now.
        </p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {filteredPayments.map((payment) => {
            const finalBadge = getFinalDecisionBadge(payment);
            const aiBadge = getAiAssessmentBadge(payment);
            const FinalIcon = finalBadge.icon;
            const AiIcon = aiBadge.icon;
            const isBusy = busyPaymentId === payment.$id;
            const reviewable = isSubscriptionPaymentReviewable(payment.status, payment.reviewedAt);
            const canOverride = canOverrideSubscriptionPayment(
              payment.status,
              payment.reviewedAt,
              payment.duplicateReference,
            );
            const showReviewActions = reviewable || canOverride;

            return (
              <article
                key={payment.$id}
                className="space-y-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-stone-950">{payment.providerName}</h3>
                    <p className="mt-0.5 text-sm font-semibold text-stone-700">
                      {formatSubscriptionPlanLabel(payment.plan)} ·{' '}
                      {payment.priceAmount ? `${payment.priceAmount} ${payment.currency}` : 'Manual verification'}
                    </p>
                    <p className="text-xs text-stone-500">
                      Submitted {new Date(payment.submittedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${finalBadge.style}`}>
                      <FinalIcon size={13} aria-hidden="true" />
                      {finalBadge.label}
                    </span>
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${aiBadge.style}`}>
                      <AiIcon size={11} aria-hidden="true" />
                      {aiBadge.label}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void openPreview(payment)}
                  className="group relative flex min-h-36 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 text-sm font-semibold text-stone-700 hover:bg-stone-200/70"
                >
                  <Eye size={18} /> Preview Receipt Image
                </button>

                <div className="grid gap-2 rounded-2xl bg-stone-50 p-4 text-xs sm:grid-cols-2">
                  <p className="sm:col-span-2">
                    <strong>Notes &amp; Audit Trail:</strong> {payment.aiNote || 'No verification note recorded.'}
                  </p>
                  <p>
                    <strong>Extracted amount:</strong>{' '}
                    {payment.extractedAmount === null ? 'Not readable' : `${payment.extractedAmount} ${payment.extractedCurrency}`}
                  </p>
                  <p>
                    <strong>Transaction ref:</strong> {payment.transactionRef || 'Not detected'}
                  </p>
                  <p>
                    <strong>Recipient match:</strong> {payment.recipientStatus}
                  </p>
                  <p>
                    <strong>Evidence:</strong> {payment.evidenceType.replace('_', ' ')}
                  </p>
                </div>

                {payment.duplicateReference && (
                  <p className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-950" role="alert">
                    Duplicate-reference warning: this transaction reference appeared on another payment.
                  </p>
                )}
                {payment.rejectionReason && (
                  <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-900">
                    <strong>Rejection reason:</strong> {payment.rejectionReason}
                  </p>
                )}
                {payment.status === 'approved' && payment.activatedPeriodEnd && (
                  <p className="text-xs font-bold text-emerald-800">
                    Active through {new Date(payment.activatedPeriodEnd).toLocaleDateString('en')}.
                  </p>
                )}

                {showReviewActions && (
                  <div className="space-y-3 border-t border-stone-200 pt-4">
                    <textarea
                      id={`review-reason-${payment.$id}`}
                      value={rejectionReasons[payment.$id] ?? ''}
                      onChange={(event) =>
                        setRejectionReasons((current) => ({ ...current, [payment.$id]: event.target.value }))
                      }
                      rows={2}
                      maxLength={500}
                      placeholder="Required for rejection or override (e.g. Verified manually via InstaPay statement)"
                      className="w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      {reviewable && payment.aiDecision !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => void review(payment, 'approve')}
                          disabled={isBusy || payment.duplicateReference || payment.status === 'processing'}
                          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {isBusy ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                          Approve &amp; Activate
                        </button>
                      )}
                      {reviewable && (
                        <button
                          type="button"
                          onClick={() => void review(payment, 'reject')}
                          disabled={isBusy}
                          className="rounded-full border border-rose-300 px-4 py-2 text-xs font-bold text-rose-900 disabled:opacity-50"
                        >
                          Reject Receipt
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void review(payment, 'override')}
                        disabled={isBusy || !canOverride}
                        className="rounded-full border border-amber-400 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950 disabled:opacity-50"
                      >
                        Override &amp; Activate
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {preview && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Subscription receipt preview"
          onClick={() => setPreview(null)}
        >
          <button
            type="button"
            aria-label="Close receipt preview"
            onClick={() => setPreview(null)}
            className="absolute right-4 top-4 rounded-full bg-white p-2 text-stone-900"
          >
            <X size={20} />
          </button>
          <img
            src={preview.url}
            alt="Submitted subscription payment receipt"
            className="max-h-[90vh] max-w-full rounded-xl object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}
