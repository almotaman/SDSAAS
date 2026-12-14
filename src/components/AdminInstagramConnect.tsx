'use client';

import { CheckCircle2, Instagram, LoaderCircle, RefreshCw, Unlink } from 'lucide-react';
import { useState } from 'react';
import { HoldToConfirmButton } from '@/components/MotionPrimitives';
import { adminFetch } from '@/lib/adminClient';
import type { UiLang } from '@/lib/storefrontI18n';
import type { Provider } from '@/types/booking';

type AdminProviderWithInstagramFlags = Provider & {
  hasInstagramConnected?: boolean;
};

function tokenDaysLeft(expiresAt?: string): number | null {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil((ms - Date.now()) / 86_400_000));
}

export default function AdminInstagramConnect({
  provider,
  lang = 'ar',
  onUpdated,
}: {
  provider: AdminProviderWithInstagramFlags;
  lang?: UiLang;
  onUpdated: (provider: Provider) => void;
}) {
  const isAr = lang === 'ar';
  const [busy, setBusy] = useState<'connect' | 'refresh' | 'disconnect' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isConnected = Boolean(provider.hasInstagramConnected ?? provider.instagramAccountId);
  const isPermanent = provider.instagramTokenExpiresAt?.trim() === 'never';
  const daysLeft = isPermanent ? null : tokenDaysLeft(provider.instagramTokenExpiresAt);

  async function startConnect() {
    if (busy) return;
    setBusy('connect');
    setError('');
    setMessage('');
    try {
      const res = await adminFetch<{ authorizeUrl: string }>('/api/instagram/oauth/start', {
        method: 'POST',
      });
      if (!res.authorizeUrl) throw new Error('Could not build Instagram login URL.');
      window.location.assign(res.authorizeUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر بدء ربط إنستجرام.' : 'Could not start Instagram login.');
      setBusy(null);
    }
  }

  async function refreshToken() {
    if (busy) return;
    setBusy('refresh');
    setError('');
    setMessage('');
    try {
      const res = await adminFetch<{ provider: Provider }>('/api/admin/instagram', {
        method: 'POST',
      });
      onUpdated(res.provider);
      setMessage(isAr ? 'تم تجديد صلاحية الربط لـ 60 يوماً إضافياً' : 'Instagram connection refreshed for another 60 days');
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر تجديد الصلاحية.' : 'Could not refresh token.');
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    if (busy) return;
    setBusy('disconnect');
    setError('');
    setMessage('');
    try {
      const res = await adminFetch<{ provider: Provider }>('/api/admin/instagram', {
        method: 'DELETE',
      });
      onUpdated(res.provider);
      setMessage(isAr ? 'تم فصل حساب إنستجرام.' : 'Instagram disconnected.');
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر فصل الحساب.' : 'Could not disconnect.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#271d1a] text-white">
            <Instagram size={18} strokeWidth={1.5} />
          </span>
          <div>
            <h3 className="font-display text-2xl font-medium">
              {isAr ? 'الحجز التلقائي عبر رسائل إنستجرام (DM)' : 'Instagram DM Auto-Booking'}
            </h3>
            <p className="text-xs text-stone-500">
              {isAr ? 'مجاني بدون أي تكلفة للرسائل (ربط إنستجرام الرسمي)' : 'Zero-cost per message via official Instagram API'}
            </p>
          </div>
        </div>

        {isConnected ? (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200/70 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900">
            <CheckCircle2 size={13} strokeWidth={1.5} /> <bdi dir="ltr">@{provider.instagramUsername || provider.instagramAccountId}</bdi>
          </span>
        ) : (
          <span className="rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
            {isAr ? 'غير متصل' : 'Not connected'}
          </span>
        )}
      </div>

      <p className="mt-3 text-sm leading-6 text-stone-600">
        {isAr
          ? 'اربط حساب إنستجرام الاحترافي (Business أو Creator) بضغطة واحدة. أي عميل يبعت رسالة DM هيظهرله كروت الخدمات، الأيام، الأوقات المتاحة، الدفع، وكود QR تلقائياً.'
          : 'Connect your Instagram Professional (Business or Creator) account in one click. Customers who DM you receive your live services, open dates, time slots, receipt check, and QR pass automatically.'}
      </p>

      {isConnected && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200/70 bg-stone-50 p-3.5 text-xs">
          <div>
            <p className="font-semibold text-stone-800">
              {isAr ? 'الحساب المرتبط:' : 'Connected account:'}{' '}
              <span dir="ltr" className="font-mono">
                @{provider.instagramUsername || provider.instagramAccountId}
              </span>
            </p>
            {isPermanent ? (
              <p className="mt-0.5 font-medium text-emerald-700">
                {isAr
                  ? 'حالة التوكن: دائم ولا ينتهي'
                  : 'Token status: Never expires (System User Token)'}
              </p>
            ) : (
              daysLeft !== null && (
                <p className={`mt-0.5 font-medium tabular-nums ${daysLeft <= 10 ? 'text-amber-800' : 'text-stone-500'}`}>
                  {isAr
                    ? `صلاحية التوكن: متبقي ${daysLeft} يوم (يتجدد تلقائياً قبل الانتهاء)`
                    : `Token expires in ${daysLeft} days (auto-refreshes before expiry)`}
                </p>
              )
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {!isPermanent && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void refreshToken()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-4 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
              >
                {busy === 'refresh' ? <LoaderCircle size={13} className="animate-spin" /> : <RefreshCw size={13} strokeWidth={1.5} />}
                {isAr ? 'تجديد الصلاحية' : 'Refresh token'}
              </button>
            )}
            <HoldToConfirmButton
              disabled={busy !== null}
              onConfirm={disconnect}
              holdLabel={isAr ? 'استمر للفصل' : 'Hold'}
              fillClassName="bg-rose-700/20"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 text-xs font-medium text-rose-800 hover:bg-rose-50 disabled:opacity-50"
            >
              {busy === 'disconnect' ? <LoaderCircle size={13} className="animate-spin" /> : <Unlink size={13} strokeWidth={1.5} />}
              {isAr ? 'اضغط مطولاً للفصل' : 'Hold to disconnect'}
            </HoldToConfirmButton>
          </div>
        </div>
      )}

      {!isConnected && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void startConnect()}
          className="primary-button mt-4 inline-flex min-h-11 items-center gap-2 bg-ink px-5 text-sm disabled:opacity-50"
        >
          {busy === 'connect' ? <LoaderCircle size={16} className="animate-spin" /> : <Instagram size={16} strokeWidth={1.5} />}
          {busy === 'connect'
            ? isAr ? 'جاري التحويل لإنستجرام…' : 'Opening Instagram…'
            : isAr ? 'ربط حساب إنستجرام' : 'Connect Instagram'}
        </button>
      )}

      {message && (
        <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-900">
          {error}
        </p>
      )}
    </section>
  );
}
