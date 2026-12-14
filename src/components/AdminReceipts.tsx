'use client';

import { Check, Copy, Download, Eye, LoaderCircle, ReceiptText, RefreshCw, Search, ShieldCheck, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CrossfadeContent,
  ElasticScrollContainer,
  EmptyStateTransition,
  HoldToConfirmButton,
  ParticleBurstLayer,
  SkeletonBlock,
  SwipeActionRow,
  useParticleBurst,
  type SwipeActionItem,
} from '@/components/MotionPrimitives';
import { adminFetch, createAdminJwt } from '@/lib/adminClient';
import {
  buildReceiptDownloadFilename,
  type AdminReceiptListItem,
  type ReceiptOutcomeKind,
  type ReceiptStatsSummary,
} from '@/lib/adminReceipts';
import { formatCurrency } from '@/lib/currencyPricing';
import type { UiLang } from '@/lib/storefrontI18n';

type FilterMode = 'all' | ReceiptOutcomeKind;

const EMPTY_STATS: ReceiptStatsSummary = {
  total: 0,
  aiApproved: 0,
  manualApproved: 0,
  rejected: 0,
  pendingReview: 0,
  verifiedDepositByCurrency: { EGP: 0, SDG: 0 },
};

function cleanNoteText(raw: string): string {
  return raw
    .replace(/^(?:AI_APPROVED|AI_REJECTED|AI_REVIEW|AI_UNVERIFIED|MANUAL_APPROVED|MANUAL_REJECTED):\s*/i, '')
    .trim();
}

function outcomeBadgeStyle(outcome: ReceiptOutcomeKind): string {
  if (outcome === 'ai_approved') return 'bg-emerald-100 text-emerald-900 border-emerald-200';
  if (outcome === 'manual_approved') return 'bg-teal-100 text-teal-900 border-teal-200';
  if (outcome === 'rejected') return 'bg-rose-100 text-rose-900 border-rose-200';
  return 'bg-amber-100 text-amber-950 border-amber-200';
}

function outcomeLabel(outcome: ReceiptOutcomeKind, isAr: boolean): string {
  if (outcome === 'ai_approved') return isAr ? 'مقبول تلقائياً (AI)' : 'AI Accepted';
  if (outcome === 'manual_approved') return isAr ? 'مقبول يدوياً' : 'Manually Accepted';
  if (outcome === 'rejected') return isAr ? 'مرفوض' : 'Rejected';
  return isAr ? 'قيد المراجعة' : 'Pending Review';
}

function extractFilenameFromHeader(header: string | null): string | null {
  if (!header) return null;
  const match = /filename="([^"]+)"/i.exec(header);
  return match?.[1] ?? null;
}

export default function AdminReceipts({
  lang,
  onBookingMutated,
}: {
  lang: UiLang;
  onBookingMutated?: () => Promise<void> | void;
}) {
  const isAr = lang === 'ar';
  const [days, setDays] = useState<60 | 90>(60);
  const [receipts, setReceipts] = useState<AdminReceiptListItem[]>([]);
  const [stats, setStats] = useState<ReceiptStatsSummary>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');
  const [copiedRefId, setCopiedRefId] = useState('');
  const [downloadingId, setDownloadingId] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const { bursts, triggerBurst } = useParticleBurst();

  // On-demand single-receipt preview state
  const [previewItem, setPreviewItem] = useState<AdminReceiptListItem | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState('');
  const [previewIsImage, setPreviewIsImage] = useState(true);
  const activeObjectUrl = useRef<string | null>(null);

  const revokePreviewUrl = useCallback(() => {
    if (activeObjectUrl.current) {
      URL.revokeObjectURL(activeObjectUrl.current);
      activeObjectUrl.current = null;
    }
    setPreviewBlobUrl('');
  }, []);

  useEffect(() => () => revokePreviewUrl(), [revokePreviewUrl]);

  const loadReceipts = useCallback(async (lookbackDays: 60 | 90) => {
    setLoading(true);
    setError('');
    try {
      const data = await adminFetch<{
        days: number;
        stats: ReceiptStatsSummary;
        receipts: AdminReceiptListItem[];
      }>(`/api/admin/receipts/?days=${lookbackDays}`, { cache: 'no-store' });
      setReceipts(data.receipts ?? []);
      setStats(data.stats ?? EMPTY_STATS);
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر تحميل الإيصالات.' : 'Could not load receipts.');
    } finally {
      setLoading(false);
    }
  }, [isAr]);

  useEffect(() => {
    void loadReceipts(days);
  }, [days, loadReceipts]);

  async function openPreview(item: AdminReceiptListItem) {
    setPreviewItem(item);
    setPreviewLoading(true);
    setPreviewError('');
    revokePreviewUrl();
    try {
      const jwt = await createAdminJwt();
      const response = await fetch(`/api/admin/bookings/${encodeURIComponent(item.bookingId)}/receipt/`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${jwt}` },
      });
      if (!response.ok) {
        const resJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(resJson.error ?? (isAr ? 'تعذر فتح الإيصال.' : 'Could not load receipt.'));
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      activeObjectUrl.current = url;
      setPreviewBlobUrl(url);
      setPreviewIsImage(blob.type.startsWith('image/'));
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : isAr ? 'تعذر عرض الإيصال.' : 'Could not display receipt.');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function downloadReceipt(item: AdminReceiptListItem) {
    if (downloadingId) return;
    setDownloadingId(item.bookingId);
    setError('');
    try {
      const jwt = await createAdminJwt();
      const response = await fetch(
        `/api/admin/bookings/${encodeURIComponent(item.bookingId)}/receipt/?download=1`,
        {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${jwt}` },
        },
      );
      if (!response.ok) {
        const resJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(resJson.error ?? (isAr ? 'تعذر تحميل الإيصال.' : 'Download failed.'));
      }
      const blob = await response.blob();
      const fallbackName = buildReceiptDownloadFilename(
        {
          $id: item.bookingId,
          bookingDate: item.bookingDate,
          depositTransactionRef: item.transactionRef,
          clientName: item.clientName,
        },
        blob.type,
      );
      const filename = extractFilenameFromHeader(response.headers.get('content-disposition')) || fallbackName;
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر تحميل الملف.' : 'Download failed.');
    } finally {
      setDownloadingId('');
    }
  }

  async function reviewReceiptDecision(
    item: AdminReceiptListItem,
    decision: 'approve' | 'reject',
    anchorEl?: HTMLElement | null,
  ) {
    if (updatingId) return;
    setUpdatingId(item.bookingId);
    setError('');
    try {
      await adminFetch(`/api/admin/bookings/${encodeURIComponent(item.bookingId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(
          decision === 'approve'
            ? { depositStatus: 'verified', bookingStatus: 'confirmed' }
            : { depositStatus: 'unpaid', bookingStatus: 'pending' },
        ),
      });
      if (decision === 'approve') triggerBurst(anchorEl, '#10b981');
      await loadReceipts(days);
      if (onBookingMutated) await onBookingMutated();
      setPreviewItem(null);
      revokePreviewUrl();
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر تحديث حالة الإيصال.' : 'Could not update status.');
    } finally {
      setUpdatingId('');
    }
  }

  function copyRef(bookingId: string, ref: string) {
    if (!ref) return;
    void navigator.clipboard?.writeText(ref).then(() => {
      setCopiedRefId(bookingId);
      window.setTimeout(() => setCopiedRefId(''), 1600);
    });
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return receipts.filter((item) => {
      if (filter !== 'all' && item.outcome !== filter) return false;
      if (!query) return true;
      return `${item.clientName} ${item.clientWhatsapp} ${item.transactionRef} ${item.serviceSummary} ${item.bookingDate}`
        .toLowerCase()
        .includes(query);
    });
  }, [receipts, filter, search]);

  const verifiedTotalsText = [
    stats.verifiedDepositByCurrency.EGP > 0
      ? formatCurrency(stats.verifiedDepositByCurrency.EGP, 'EGP')
      : null,
    stats.verifiedDepositByCurrency.SDG > 0
      ? formatCurrency(stats.verifiedDepositByCurrency.SDG, 'SDG')
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className="space-y-5">
      <ParticleBurstLayer bursts={bursts} />
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{isAr ? 'أرشيف إثباتات التحويل للوسطاء والمراجعة' : 'Deposit proofs archive for settlement & lenders'}</p>
          <h2 className="section-title flex items-center gap-2.5">
            <ReceiptText size={24} className="text-stone-700" />
            {isAr ? `الإيصالات (آخر ${days} يوم)` : `Receipts Archive (Last ${days} Days)`}
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            {isAr
              ? 'عاين أو حمّل أي إيصال مباشرة وقت الحاجة لتصفية حسابك مع وسطاء التحويل — يتم تحميل الصور عند الضغط فقط حفاظاً على السرعة.'
              : 'Preview or download any original deposit receipt for agent/lender settlement — images load on demand to keep your dashboard fast.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-stone-200 bg-white p-1 text-xs font-bold">
            {([60, 90] as const).map((windowDays) => (
              <button
                key={windowDays}
                type="button"
                onClick={() => setDays(windowDays)}
                className={`rounded-full px-3.5 py-1.5 transition ${
                  days === windowDays ? 'bg-ink text-white' : 'text-stone-600'
                }`}
              >
                {isAr ? `${windowDays} يوم` : `${windowDays}d`}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadReceipts(days)}
            disabled={loading}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-stone-200 bg-white px-4 py-1.5 text-xs font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Summary Stat Cards (also work as quick filters) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-2xl border p-4 text-start transition ${
            filter === 'all' ? 'border-ink bg-white ring-2 ring-ink shadow-sm' : 'border-stone-200 bg-white hover:border-stone-300'
          }`}
        >
          <p className="text-xs font-bold text-stone-500">{isAr ? 'إجمالي الإيصالات' : 'Total Receipts'}</p>
          <p className="mt-1 font-display text-3xl text-stone-900">{stats.total}</p>
          <p className="mt-1 truncate text-[11px] font-semibold text-emerald-800">
            {verifiedTotalsText
              ? `${isAr ? 'إجمالي المؤكد:' : 'Verified:'} ${verifiedTotalsText}`
              : isAr ? 'لا يوجد عربون مؤكد بعد' : 'No verified deposits yet'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('ai_approved')}
          className={`rounded-2xl border p-4 text-start transition ${
            filter === 'ai_approved'
              ? 'border-emerald-700 bg-emerald-50/70 ring-2 ring-emerald-700 shadow-sm'
              : 'border-stone-200 bg-white hover:border-emerald-300'
          }`}
        >
          <p className="flex items-center gap-1 text-xs font-medium text-emerald-900">
            <ShieldCheck size={13} strokeWidth={1.5} /> {isAr ? 'مقبول تلقائياً' : 'Auto-accepted'}
          </p>
          <p className="mt-1 font-display text-3xl font-medium tabular-nums text-emerald-900">{stats.aiApproved}</p>
          <p className="mt-1 text-[11px] text-emerald-700">
            {isAr ? 'تأكيد تلقائي فوري' : 'Verified automatically'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('manual_approved')}
          className={`rounded-2xl border p-4 text-start transition ${
            filter === 'manual_approved'
              ? 'border-teal-700 bg-teal-50/70 ring-2 ring-teal-700 shadow-sm'
              : 'border-stone-200 bg-white hover:border-teal-300'
          }`}
        >
          <p className="flex items-center gap-1 text-xs font-bold text-teal-900">
            <ShieldCheck size={13} /> {isAr ? 'مقبول يدوياً' : 'Manually Accepted'}
          </p>
          <p className="mt-1 font-display text-3xl text-teal-900">{stats.manualApproved}</p>
          <p className="mt-1 text-[11px] text-teal-700">
            {isAr ? 'تم اعتماده بواسطتك' : 'Approved by owner'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('rejected')}
          className={`rounded-2xl border p-4 text-start transition ${
            filter === 'rejected'
              ? 'border-rose-700 bg-rose-50/70 ring-2 ring-rose-700 shadow-sm'
              : 'border-stone-200 bg-white hover:border-rose-300'
          }`}
        >
          <p className="flex items-center gap-1 text-xs font-bold text-rose-900">
            <XCircle size={13} /> {isAr ? 'مرفوض' : 'Rejected'}
          </p>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <p className="font-display text-3xl text-rose-900">{stats.rejected}</p>
            {stats.pendingReview > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                +{stats.pendingReview} {isAr ? 'بانتظارك' : 'pending'}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-rose-700">
            {isAr ? 'رفض تلقائي أو يدوي' : 'Auto or owner rejected'}
          </p>
        </button>
      </div>

      {/* Search & Filter Strip */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm">
        <label className="relative min-w-60 flex-1">
          <Search
            size={15}
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-stone-400 ${
              isAr ? 'right-3.5' : 'left-3.5'
            }`}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isAr
                ? 'ابحث بالاسم، رقم الهاتف، أو رقم العملية المرجعي...'
                : 'Search client name, phone, or transaction ref...'
            }
            className={`w-full rounded-xl border border-stone-200 bg-stone-50 py-2.5 text-sm outline-none focus:border-ink ${
              isAr ? 'pl-4 pr-10' : 'pl-10 pr-4'
            }`}
          />
        </label>

        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {(
            [
              ['all', isAr ? `الكل (${stats.total})` : `All (${stats.total})`],
              ['ai_approved', isAr ? `تلقائي (${stats.aiApproved})` : `AI (${stats.aiApproved})`],
              ['manual_approved', isAr ? `يدوي (${stats.manualApproved})` : `Manual (${stats.manualApproved})`],
              ['rejected', isAr ? `مرفوض (${stats.rejected})` : `Rejected (${stats.rejected})`],
              ['pending_review', isAr ? `قيد المراجعة (${stats.pendingReview})` : `Pending (${stats.pendingReview})`],
            ] as [FilterMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-full px-3 py-1.5 transition ${
                filter === key
                  ? 'bg-ink text-white'
                  : 'border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-semibold text-rose-900">
          {error}
        </p>
      )}

      {/* List */}
      <CrossfadeContent
        loading={loading}
        skeleton={
          <div className="space-y-2.5" aria-label={isAr ? 'جاري تحميل أرشيف الإيصالات…' : 'Loading receipts…'}>
            {[1, 2, 3, 4].map((slot) => (
              <div
                key={slot}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white p-4"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <SkeletonBlock className="h-5 w-36" />
                    <SkeletonBlock className="h-5 w-24 rounded-full" />
                    <SkeletonBlock className="h-5 w-16 rounded-full" />
                  </div>
                  <SkeletonBlock className="h-3.5 w-64 max-w-full" />
                </div>
                <div className="flex items-center gap-2">
                  <SkeletonBlock className="h-10 w-24 rounded-xl" />
                  <SkeletonBlock className="h-10 w-24 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        }
      >
        <EmptyStateTransition
          isEmpty={filtered.length === 0}
          emptyContent={
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
              {isAr
                ? `لا توجد إيصالات مطابقة في آخر ${days} يوم.`
                : `No matching receipts in the last ${days} days.`}
            </div>
          }
        >
          <div className="space-y-2.5">
            {filtered.map((item) => {
              const note = cleanNoteText(item.aiVerificationNote);
              const swipeActions: SwipeActionItem[] = [
                {
                  id: 'preview',
                  label: isAr ? 'معاينة' : 'Preview',
                  tone: 'stone',
                  icon: <Eye size={14} />,
                  onTrigger: () => void openPreview(item),
                },
                ...(item.outcome !== 'ai_approved' && item.outcome !== 'manual_approved'
                  ? [
                      {
                        id: 'approve',
                        label: isAr ? 'اعتماد' : 'Accept',
                        tone: 'emerald' as const,
                        icon: <Check size={14} />,
                        disabled: updatingId === item.bookingId,
                        onTrigger: () => void reviewReceiptDecision(item, 'approve'),
                      },
                    ]
                  : []),
                ...(item.outcome !== 'rejected'
                  ? [
                      {
                        id: 'reject',
                        label: isAr ? 'رفض' : 'Reject',
                        tone: 'rose' as const,
                        icon: <XCircle size={14} />,
                        disabled: updatingId === item.bookingId,
                        onTrigger: () => void reviewReceiptDecision(item, 'reject'),
                      },
                    ]
                  : []),
              ];
              return (
                <SwipeActionRow
                  key={item.bookingId}
                  dir={isAr ? 'rtl' : 'ltr'}
                  actions={swipeActions}
                  className="rounded-2xl"
                >
                  <article className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-stone-900">{item.clientName}</h3>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${outcomeBadgeStyle(
                            item.outcome,
                          )}`}
                        >
                          {outcomeLabel(item.outcome, isAr)}
                        </span>
                        <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-stone-800">
                          {formatCurrency(item.depositRequired, item.currency)}
                        </span>
                      </div>

                      <p className="text-xs text-stone-600">
                        {item.serviceSummary} · <span dir="ltr">{item.bookingDate} {item.startTime}</span> ·{' '}
                        <span dir="ltr">{item.clientWhatsapp}</span>
                      </p>

                      {item.transactionRef && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                          <span className="font-semibold text-stone-500">
                            {isAr ? 'رقم العملية:' : 'Ref:'}
                          </span>
                          <code dir="ltr" className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-stone-800">
                            {item.transactionRef}
                          </code>
                          <button
                            type="button"
                            onClick={() => copyRef(item.bookingId, item.transactionRef)}
                            className="inline-flex items-center gap-1 rounded-full border border-stone-200 px-2 py-0.5 font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            {copiedRefId === item.bookingId ? <Check size={11} /> : <Copy size={11} />}
                            {copiedRefId === item.bookingId ? (isAr ? 'اتنسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}
                          </button>
                        </div>
                      )}

                      {note && (
                        <p className="line-clamp-1 text-[11px] text-stone-500">{note}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void openPreview(item)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 text-xs font-bold text-stone-800 transition hover:bg-stone-100"
                      >
                        <Eye size={14} /> {isAr ? 'معاينة' : 'Preview'}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === item.bookingId}
                        onClick={() => void downloadReceipt(item)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-ink px-4 text-xs font-bold text-white transition hover:bg-stone-800 disabled:opacity-50"
                      >
                        {downloadingId === item.bookingId ? (
                          <LoaderCircle size={14} className="animate-spin" />
                        ) : (
                          <Download size={14} />
                        )}
                        {isAr ? 'تحميل' : 'Download'}
                      </button>
                    </div>
                  </article>
                </SwipeActionRow>
              );
            })}
          </div>
        </EmptyStateTransition>
      </CrossfadeContent>

      {/* Preview & Lender Action Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4 backdrop-blur-[2px]">
          <button
            type="button"
            aria-label={isAr ? 'إغلاق المعاينة' : 'Close preview'}
            onClick={() => {
              setPreviewItem(null);
              revokePreviewUrl();
            }}
            className="absolute inset-0"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={previewItem.clientName}
            className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-stone-200 bg-paper shadow-[0_20px_50px_rgba(33,28,26,0.16)]"
          >
            <header className="flex items-start justify-between gap-3 border-b border-stone-200 bg-white px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate font-display text-2xl text-stone-900">{previewItem.clientName}</h3>
                  <span
                    className={`rounded-md border px-2.5 py-0.5 text-xs font-medium ${outcomeBadgeStyle(
                      previewItem.outcome,
                    )}`}
                  >
                    {outcomeLabel(previewItem.outcome, isAr)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-stone-600">
                  {formatCurrency(previewItem.depositRequired, previewItem.currency)} · {previewItem.serviceSummary} ·{' '}
                  <span dir="ltr">{previewItem.bookingDate}</span>
                </p>
              </div>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => {
                  setPreviewItem(null);
                  revokePreviewUrl();
                }}
                className="icon-button shrink-0"
              >
                <X size={18} />
              </button>
            </header>

            <ElasticScrollContainer className="flex-1 space-y-3 overflow-y-auto p-5">
              {previewItem.transactionRef && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white p-3 text-xs">
                  <span>
                    <strong className="text-stone-600">{isAr ? 'المرجع:' : 'Reference:'}</strong>{' '}
                    <code dir="ltr" className="font-mono font-bold text-stone-900">
                      {previewItem.transactionRef}
                    </code>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyRef(previewItem.bookingId, previewItem.transactionRef)}
                    className="inline-flex items-center gap-1 rounded-full border border-stone-200 px-2.5 py-1 font-semibold"
                  >
                    <Copy size={12} /> {copiedRefId === previewItem.bookingId ? (isAr ? 'اتنسخ!' : 'Copied!') : (isAr ? 'نسخ' : 'Copy')}
                  </button>
                </div>
              )}

              {cleanNoteText(previewItem.aiVerificationNote) && (
                <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                  {cleanNoteText(previewItem.aiVerificationNote)}
                </p>
              )}

              <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
                {previewLoading ? (
                  <div className="grid min-h-60 place-items-center gap-2 text-sm text-stone-500">
                    <LoaderCircle size={22} className="animate-spin" />
                  </div>
                ) : previewError ? (
                  <p role="alert" className="p-6 text-center text-sm text-rose-800">{previewError}</p>
                ) : previewBlobUrl ? (
                  previewIsImage ? (
                    <img
                      src={previewBlobUrl}
                      alt={`${previewItem.clientName} receipt`}
                      className="max-h-[55dvh] w-full bg-stone-100 object-contain"
                    />
                  ) : (
                    <iframe
                      title={`${previewItem.clientName} receipt PDF`}
                      src={previewBlobUrl}
                      className="h-[55dvh] w-full"
                    />
                  )
                ) : null}
              </div>
            </ElasticScrollContainer>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-white px-5 py-4">
              <div className="flex flex-wrap gap-2">
                {previewItem.outcome !== 'ai_approved' && previewItem.outcome !== 'manual_approved' && (
                  <button
                    type="button"
                    disabled={updatingId === previewItem.bookingId}
                    onClick={(event) => void reviewReceiptDecision(previewItem, 'approve', event.currentTarget)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-emerald-700 px-4 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Check size={14} /> {isAr ? 'اعتماد يدوياً' : 'Accept Manually'}
                  </button>
                )}
                {previewItem.outcome !== 'rejected' && (
                  <HoldToConfirmButton
                    disabled={updatingId === previewItem.bookingId}
                    onConfirm={() => reviewReceiptDecision(previewItem, 'reject')}
                    holdLabel={isAr ? 'استمر للرفض' : 'Hold'}
                    fillClassName="bg-rose-700/20"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-rose-200 px-4 text-xs font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <XCircle size={14} /> {isAr ? 'اضغط مطولاً للرفض' : 'Hold to Reject'}
                  </HoldToConfirmButton>
                )}
              </div>

              <button
                type="button"
                disabled={downloadingId === previewItem.bookingId}
                onClick={() => void downloadReceipt(previewItem)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-xs font-bold text-white disabled:opacity-50"
              >
                {downloadingId === previewItem.bookingId ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Download size={14} />
                )}
                {isAr ? 'تحميل الإيصال' : 'Download Receipt'}
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}
