'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Eye, LoaderCircle, X } from 'lucide-react';
import { AdminRequestError, isAdminSessionExpired } from '@/lib/adminClient';
import { notifyZahyaLiveSync } from '@/lib/liveSync';
import { superadminFetch, superadminFetchResponse } from '@/lib/superadminClient';
import {
  canOverrideSubscriptionPayment,
  countPendingRenewalApprovals,
  isSubscriptionPaymentReviewable,
} from '@/lib/subscriptionPayments';

type Payment = {
  $id: string;
  providerId: string;
  providerName: string;
  plan: 'monthly' | 'yearly' | 'wedding';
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

function verdict(payment: Payment) {
  if (payment.aiDecision === 'verified') {
    return { label: 'AI Verified', style: 'bg-emerald-100 text-emerald-900', icon: CheckCircle2 };
  }
  if (payment.aiDecision === 'rejected') {
    return { label: 'AI Rejected', style: 'bg-rose-100 text-rose-900', icon: AlertCircle };
  }
  if (payment.aiDecision === 'unverified') {
    return { label: 'AI Unverified', style: 'bg-stone-100 text-stone-800', icon: AlertCircle };
  }
  return { label: 'Pending Manual Review', style: 'bg-amber-100 text-amber-950', icon: Clock3 };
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
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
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
      const result = await superadminFetch<{ payments: Payment[] }>('/api/superadmin/subscription-payments');
      setPayments(result.payments);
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
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(true);
    }, 15000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true);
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
    if (refreshSignal > 0) void refresh(true);
  }, [refreshSignal, refresh]);

  useEffect(() => () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function openPreview(payment: Payment) {
    setError('');
    try {
      const response = await superadminFetchResponse(`/api/superadmin/receipt?paymentId=${encodeURIComponent(payment.$id)}`);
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

  async function review(payment: Payment, action: 'approve' | 'reject' | 'override') {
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
        status: Payment['status'];
        reviewedAt: string;
        reviewedBy: string;
        rejectionReason: string;
        userMessage?: string;
        currentPeriodEnd?: string;
      }>(`/api/superadmin/subscription-payments/${encodeURIComponent(payment.$id)}`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      });
      setPayments((current) => current.map((item) => item.$id === payment.$id ? {
        ...item,
        status: result.status,
        reviewedAt: result.reviewedAt,
        reviewedBy: result.reviewedBy,
        rejectionReason: result.rejectionReason,
        userMessage: result.userMessage ?? item.userMessage,
        activatedPeriodEnd: result.currentPeriodEnd ?? item.activatedPeriodEnd,
      } : item));
      setSuccess(action === 'reject'
        ? `Receipt rejected for ${payment.providerName}. The decision has been saved.`
        : `Subscription approved for ${payment.providerName}. The plan is active.`);
      onProviderChange?.();
      notifyZahyaLiveSync(['providers', 'subscription_payments']);
      await refresh();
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

  return (
    <section className="mx-auto w-full max-w-7xl space-y-5 px-4 py-10 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-500">Subscription management</p>
          <h2 className="mt-2 text-2xl font-bold text-stone-950">Subscription receipt review</h2>
          <p className="mt-1 text-sm text-stone-600">Verify the receipt and plan details before activating a salon subscription.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {loading ? 'Refreshing…' : 'Refresh receipts'}
        </button>
      </header>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-900" role="alert">{error}</p>}
      {success && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-900" role="status">{success}</p>}
      {loading && payments.length === 0 && <p className="text-sm text-stone-600">Loading subscription receipts…</p>}
      {!loading && payments.length === 0 && <p className="rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-600">No subscription payment receipts have been submitted.</p>}

      <div className="grid gap-5 lg:grid-cols-2">
        {payments.map((payment) => {
          const itemVerdict = verdict(payment);
          const Icon = itemVerdict.icon;
          const isBusy = busyPaymentId === payment.$id;
          const reviewable = isSubscriptionPaymentReviewable(payment.status, payment.reviewedAt);
          const canOverride = canOverrideSubscriptionPayment(payment.status, payment.reviewedAt, payment.duplicateReference);
          const showReviewActions = reviewable || canOverride;
          return (
            <article key={payment.$id} className="space-y-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-stone-950">{payment.providerName}</h3>
                  <p className="mt-1 text-sm text-stone-600">
                    {payment.plan === 'wedding'
                      ? 'Wedding Provider'
                      : payment.plan === 'monthly'
                        ? 'Monthly'
                        : 'Yearly'}{' '}
                    plan · {payment.priceAmount || 'Price not configured'} {payment.currency}
                  </p>
                  <p className="text-xs text-stone-500">Submitted {new Date(payment.submittedAt).toLocaleString()}</p>
                </div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${itemVerdict.style}`}>
                  <Icon size={14} aria-hidden="true" />{itemVerdict.label}
                </span>
              </div>

              <button type="button" onClick={() => void openPreview(payment)} className="group relative block w-full overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 text-left">
                <div className="flex min-h-40 items-center justify-center gap-2 text-sm font-semibold text-stone-700">
                  <Eye size={18} /> Preview receipt image
                </div>
              </button>

              <div className="grid gap-2 rounded-2xl bg-stone-50 p-4 text-sm sm:grid-cols-2">
                <p><strong>AI note:</strong> {payment.aiNote || 'No additional verification note.'}</p>
                <p><strong>Extracted amount:</strong> {payment.extractedAmount === null ? 'Not readable' : `${payment.extractedAmount} ${payment.extractedCurrency}`}</p>
                <p><strong>Transaction reference:</strong> {payment.transactionRef || 'Not detected'}</p>
                <p><strong>Recipient:</strong> {payment.recipientStatus === 'match' ? 'Configured platform account' : payment.recipientStatus === 'mismatch' ? 'Mismatch detected' : 'Not confirmed'}</p>
                <p><strong>Evidence:</strong> {payment.evidenceType.replace('_', ' ')}</p>
                <p><strong>Payment state:</strong> {payment.status.replace('_', ' ')}</p>
              </div>

              {payment.duplicateReference && (
                <p className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm font-bold text-rose-950" role="alert">
                  Duplicate-reference warning: this transaction reference was seen on another subscription receipt. Do not activate this plan.
                </p>
              )}
              {payment.rejectionReason && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900"><strong>Owner message:</strong> {payment.rejectionReason}</p>}
              {payment.status === 'approved' && payment.activatedPeriodEnd && <p className="text-sm font-semibold text-emerald-800">Plan active through {new Date(payment.activatedPeriodEnd).toLocaleDateString()}.</p>}

              {showReviewActions && (
                <div className="space-y-3 border-t border-stone-200 pt-4">
                  <label className="block text-sm font-semibold text-stone-800" htmlFor={`review-reason-${payment.$id}`}>Reason for rejection or override</label>
                  <textarea
                    id={`review-reason-${payment.$id}`}
                    value={rejectionReasons[payment.$id] ?? ''}
                    onChange={(event) => setRejectionReasons((current) => ({ ...current, [payment.$id]: event.target.value }))}
                    rows={2}
                    maxLength={500}
                    placeholder="Required for rejection or override. Explain the decision for the audit record."
                    className="w-full rounded-xl border border-stone-300 p-3 text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    {reviewable && payment.aiDecision !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => void review(payment, 'approve')}
                        disabled={isBusy || payment.duplicateReference || payment.status === 'processing'}
                        className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isBusy ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                        Approve &amp; Activate Plan
                      </button>
                    )}
                    {reviewable && (
                      <button
                        type="button"
                        onClick={() => void review(payment, 'reject')}
                        disabled={isBusy}
                        className="rounded-full border border-rose-300 px-4 py-2.5 text-sm font-bold text-rose-900 disabled:opacity-50"
                      >
                        Reject Receipt
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void review(payment, 'override')}
                      disabled={isBusy || !canOverride}
                      className="rounded-full border border-amber-400 px-4 py-2.5 text-sm font-bold text-amber-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Override / Mark Verified
                    </button>
                  </div>
                </div>
              )}
              {payment.status === 'approved' && payment.reviewedBy === 'superadmin-override' && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-950">Manually overridden by Superadmin; the AI verdict above remains unchanged.</p>
              )}
              {payment.status === 'processing' && <p className="flex items-center gap-2 text-sm text-stone-600"><LoaderCircle size={16} className="animate-spin" />Finalizing automatic activation…</p>}
              {payment.status === 'rejected' && payment.reviewedAt && <p className="text-sm text-stone-600">The owner can upload a clearer receipt for another review.</p>}
            </article>
          );
        })}
      </div>

      {preview && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Subscription receipt preview" onClick={() => setPreview(null)}>
          <button type="button" aria-label="Close receipt preview" onClick={() => setPreview(null)} className="absolute right-4 top-4 rounded-full bg-white p-2 text-stone-900"><X size={20} /></button>
          <img src={preview.url} alt="Submitted subscription payment receipt" className="max-h-[90vh] max-w-full rounded-xl object-contain" onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </section>
  );
}