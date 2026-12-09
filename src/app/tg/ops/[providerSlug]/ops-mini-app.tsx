'use client';

import type { BrowserQRCodeReader } from '@zxing/browser';
import {
  Camera,
  Check,
  Clock3,
  Copy,
  Eye,
  Globe,
  KeyRound,
  Lock,
  QrCode,
  RefreshCw,
  Scissors,
  Share2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { getOptimizedStorageImageUrl } from '@/lib/storageImageUrl';
import { readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';

interface TelegramOpsWebApp {
  initData: string;
  ready: () => void;
  expand: () => void;
  HapticFeedback?: {
    impactOccurred?: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged?: () => void;
  };
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  showScanQrPopup?: (params: { text?: string }, callback: (text: string) => boolean | void) => void;
  closeScanQrPopup?: () => void;
}

function getTelegramOpsWebApp(): TelegramOpsWebApp | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Telegram?: { WebApp?: TelegramOpsWebApp } }).Telegram?.WebApp;
}

interface OpsStatusPayload {
  role: 'owner' | 'staff';
  displayName: string;
  memberId?: string;
  providerName: string;
  providerSlug: string;
  accentColor: string;
  unlocked: boolean;
  hasPasscodeConfigured: boolean;
  lockedOutSeconds: number;
}

interface OpsBookingItem {
  $id: string;
  clientName: string;
  clientWhatsapp?: string;
  clientAddress?: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  locationMode: 'studio' | 'home';
  bookingStatus: string;
  depositStatus?: string;
  qrStatus?: string;
  totalPrice?: number;
  depositRequired?: number;
  hasReceipt?: boolean;
  aiVerificationNote?: string;
  serviceNames: string[];
  durationLabel: string;
  specialistName: string;
  clientNotes: string;
  assignedToMe?: boolean;
}

interface OpsServiceItem {
  $id: string;
  title: string;
  durationMinutes: number;
  fullPrice: number;
  isActive: boolean;
}

interface OpsDashboardPayload {
  role: 'owner' | 'staff';
  displayName: string;
  today: string;
  tomorrow: string;
  bookings: OpsBookingItem[];
  services?: OpsServiceItem[];
  summary?: {
    todayCount: number;
    pendingCount: number;
    todayRevenue: number;
    todayDeposits: number;
  };
  shareLinks?: {
    clientMiniAppUrl: string;
    webStorefrontUrl: string;
  };
}

type OpsTab = 'schedule' | 'pending' | 'services' | 'links' | 'qr';

function haptic(type: 'light' | 'medium' | 'success' | 'error' | 'select') {
  const h = typeof window !== 'undefined' ? window.Telegram?.WebApp?.HapticFeedback : undefined;
  if (!h) return;
  try {
    if (type === 'select') h.selectionChanged?.();
    else if (type === 'success' || type === 'error') h.notificationOccurred?.(type);
    else h.impactOccurred?.(type);
  } catch {
    // Ignore haptic errors on desktop Telegram.
  }
}

export default function OpsMiniApp({
  provider,
  initialTab,
}: {
  provider: { name: string; slug: string; accentColor: string; logoUrl?: string };
  initialTab: 'schedule' | 'qr';
}) {
  const [lang, setLang] = useState<UiLang>('ar');
  const [initData, setInitData] = useState('');
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [status, setStatus] = useState<OpsStatusPayload | null>(null);
  const [passcode, setPasscode] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  const [dashboard, setDashboard] = useState<OpsDashboardPayload | null>(null);
  const [tab, setTab] = useState<OpsTab>(initialTab);
  const [dateFilter, setDateFilter] = useState<'today' | 'tomorrow' | 'all'>('today');
  const [staffFilter, setStaffFilter] = useState<'all' | 'mine'>('all');
  const [busyBookingId, setBusyBookingId] = useState('');
  const [busyServiceId, setBusyServiceId] = useState('');
  const [notice, setNotice] = useState('');

  // Receipt viewer state (owner only)
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptMime, setReceiptMime] = useState('');
  const [receiptLoading, setReceiptLoading] = useState(false);

  // QR Scanner state
  const [qrInput, setQrInput] = useState('');
  const [qrBusy, setQrBusy] = useState(false);
  const [qrResult, setQrResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  const [copiedKey, setCopiedKey] = useState('');

  const isAr = lang === 'ar';

  useEffect(() => {
    setLang(readSavedUiLang());
    const webApp = getTelegramOpsWebApp();
    if (!webApp) {
      setLoading(false);
      return;
    }
    webApp.ready();
    webApp.expand();
    setInitData(webApp.initData || '');
  }, []);

  const opsFetch = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const headers = new Headers(init?.headers);
      if (initData) headers.set('x-telegram-init-data', initData);
      if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      const res = await fetch(`/api/tg/ops/${encodeURIComponent(provider.slug)}${path}`, {
        ...init,
        headers,
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as T & { error?: string; locked?: boolean };
      if (!res.ok) {
        if (data.locked) {
          setStatus((cur) => (cur ? { ...cur, unlocked: false } : cur));
          setDashboard(null);
        }
        throw new Error(data.error || 'Request failed.');
      }
      return data;
    },
    [initData, provider.slug],
  );

  const loadStatusAndDashboard = useCallback(async () => {
    if (!initData) return;
    setLoading(true);
    setAuthError('');
    try {
      const st = await opsFetch<OpsStatusPayload>('/auth/status');
      setStatus(st);
      if (st.unlocked) {
        const dash = await opsFetch<OpsDashboardPayload>('/dashboard');
        setDashboard(dash);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authorization failed.');
    } finally {
      setLoading(false);
    }
  }, [initData, opsFetch]);

  useEffect(() => {
    if (initData) void loadStatusAndDashboard();
  }, [initData, loadStatusAndDashboard]);

  // Telegram BackButton support when viewing receipt modal or secondary tabs
  useEffect(() => {
    const back = getTelegramOpsWebApp()?.BackButton;
    if (!back) return;
    const shouldShow = Boolean(receiptUrl) || tab !== 'schedule';
    if (!shouldShow) {
      back.hide();
      return;
    }
    const handler = () => {
      haptic('select');
      if (receiptUrl) {
        URL.revokeObjectURL(receiptUrl);
        setReceiptUrl(null);
      } else {
        setTab('schedule');
      }
    };
    back.show();
    back.onClick(handler);
    return () => {
      back.offClick(handler);
      back.hide();
    };
  }, [receiptUrl, tab]);

  const stopCamera = useCallback(() => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => () => {
    stopCamera();
  }, [stopCamera]);

  const redeemQrCode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code || qrBusy) return;
      setQrBusy(true);
      setQrResult(null);
      try {
        const res = await opsFetch<{
          ok: boolean;
          booking: { clientName: string; bookingDate: string; startTime: string };
        }>('/redeem-qr', {
          method: 'POST',
          body: JSON.stringify({ token: code, initData }),
        });
        haptic('success');
        setQrInput('');
        setQrResult({
          ok: true,
          text: isAr
            ? `✅ تم تسجيل دخول ${res.booking.clientName} (${res.booking.startTime})`
            : `✅ Checked in ${res.booking.clientName} (${res.booking.startTime})`,
        });
        const dash = await opsFetch<OpsDashboardPayload>('/dashboard');
        setDashboard(dash);
      } catch (err) {
        haptic('error');
        setQrResult({
          ok: false,
          text: err instanceof Error ? err.message : isAr ? 'تعذر مسح الكود.' : 'Check-in failed.',
        });
      } finally {
        setQrBusy(false);
      }
    },
    [initData, isAr, opsFetch, qrBusy],
  );

  // Start fallback browser camera scanner when requested
  useEffect(() => {
    if (!cameraActive || tab !== 'qr') {
      stopCamera();
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const getUserMedia = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
        if (!getUserMedia) throw new Error('no-camera');
        const camStream = await getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled) {
          camStream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = camStream;
        const video = videoRef.current;
        if (!video) throw new Error('no-video');
        video.srcObject = camStream;
        const [{ BrowserQRCodeReader }] = await Promise.all([
          import('@zxing/browser'),
          video.play(),
        ]);
        const reader: BrowserQRCodeReader = new BrowserQRCodeReader();
        controlsRef.current = await reader.decodeFromStream(camStream, video, (result) => {
          if (!result || cancelled) return;
          setCameraActive(false);
          void redeemQrCode(result.getText());
        });
      } catch {
        if (!cancelled) {
          setCameraActive(false);
          setQrResult({
            ok: false,
            text: isAr
              ? 'الكاميرا غير متاحة هنا — استخدم الماسح الأصلي أو اكتب الكود يدوياً.'
              : 'Camera unavailable here — use Telegram scanner or type code manually.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [cameraActive, tab, stopCamera, redeemQrCode, isAr]);

  function launchQuickQrScan() {
    haptic('light');
    setTab('qr');
    setQrResult(null);
    const tg = getTelegramOpsWebApp();
    if (tg?.showScanQrPopup) {
      tg.showScanQrPopup(
        { text: isAr ? 'وجّه الكاميرا على كود حجز العميل' : 'Point camera at the booking QR pass' },
        (scannedText: string) => {
          tg.closeScanQrPopup?.();
          if (scannedText) void redeemQrCode(scannedText);
          return true;
        },
      );
      return;
    }
    setCameraActive(true);
  }

  async function submitUnlock(e: FormEvent) {
    e.preventDefault();
    if (!passcode.trim() || unlockBusy) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      await opsFetch('/auth/unlock', {
        method: 'POST',
        body: JSON.stringify({ passcode: passcode.trim(), initData }),
      });
      haptic('success');
      setPasscode('');
      await loadStatusAndDashboard();
    } catch (err) {
      haptic('error');
      setUnlockError(err instanceof Error ? err.message : 'Unlock failed.');
    } finally {
      setUnlockBusy(false);
    }
  }

  async function lockNow() {
    haptic('select');
    await opsFetch('/auth/lock', { method: 'POST' }).catch(() => {});
    setDashboard(null);
    setStatus((cur) => (cur ? { ...cur, unlocked: false } : cur));
  }

  async function mutateBooking(bookingId: string, action: 'approve' | 'reject' | 'complete' | 'cancel') {
    setBusyBookingId(bookingId);
    setNotice('');
    try {
      await opsFetch(`/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      haptic('success');
      setNotice(isAr ? 'تم التحديث بنجاح!' : 'Updated!');
      const dash = await opsFetch<OpsDashboardPayload>('/dashboard');
      setDashboard(dash);
    } catch (err) {
      haptic('error');
      setNotice(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyBookingId('');
    }
  }

  async function openReceipt(bookingId: string) {
    if (receiptUrl) URL.revokeObjectURL(receiptUrl);
    setReceiptUrl(null);
    setReceiptLoading(true);
    try {
      const headers = new Headers();
      if (initData) headers.set('x-telegram-init-data', initData);
      const res = await fetch(
        `/api/tg/ops/${encodeURIComponent(provider.slug)}/bookings/${encodeURIComponent(bookingId)}/receipt`,
        { headers, cache: 'no-store' },
      );
      if (!res.ok) throw new Error(isAr ? 'مقدرناش نعرض الإيصال.' : 'Could not load receipt.');
      const blob = await res.blob();
      setReceiptMime(blob.type);
      setReceiptUrl(URL.createObjectURL(blob));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Receipt failed.');
    } finally {
      setReceiptLoading(false);
    }
  }

  async function toggleService(service: OpsServiceItem) {
    setBusyServiceId(service.$id);
    try {
      await opsFetch(`/services/${encodeURIComponent(service.$id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !service.isActive }),
      });
      haptic('light');
      const dash = await opsFetch<OpsDashboardPayload>('/dashboard');
      setDashboard(dash);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not toggle service.');
    } finally {
      setBusyServiceId('');
    }
  }

  function toggleLanguage() {
    haptic('select');
    const next: UiLang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  function copyLink(key: string, value: string) {
    void navigator.clipboard?.writeText(value).then(() => {
      haptic('select');
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? '' : c)), 1600);
    });
  }

  const visibleBookings = useMemo(() => {
    if (!dashboard) return [];
    let list = dashboard.bookings;
    if (tab === 'pending') {
      return list.filter((b) => b.bookingStatus === 'pending');
    }
    if (dateFilter === 'today') list = list.filter((b) => b.bookingDate === dashboard.today);
    else if (dateFilter === 'tomorrow') list = list.filter((b) => b.bookingDate === dashboard.tomorrow);
    if (dashboard.role === 'staff' && staffFilter === 'mine') {
      list = list.filter((b) => b.assignedToMe);
    }
    return list;
  }, [dashboard, tab, dateFilter, staffFilter]);

  const themeStyle = { '--accent': provider.accentColor || '#8b5e68' } as CSSProperties;

  if (!initData && !loading) {
    return (
      <main style={themeStyle} dir={isAr ? 'rtl' : 'ltr'} className="grid min-h-screen place-items-center bg-[#fbf8f4] p-6 text-center text-stone-900">
        <section className="max-w-sm rounded-3xl bg-white p-6 shadow-sm">
          <ShieldCheck size={32} className="mx-auto text-emerald-700" />
          <h1 className="mt-3 font-display text-2xl">
            {isAr ? 'افتح التطبيق من بوت الإدارة في تيليجرام' : 'Open from your Telegram Ops Bot'}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {isAr
              ? 'لوحة الإدارة دي محمية برمز مرور وتفتح فقط من داخل بوت تيليجرام الخاص بالصالون.'
              : 'This Ops Mini App is passcode-protected and launches inside your studio Telegram Ops Bot.'}
          </p>
        </section>
      </main>
    );
  }

  return (
    <main style={themeStyle} dir={isAr ? 'rtl' : 'ltr'} className="mx-auto min-h-screen max-w-lg bg-[#fbf8f4] pb-28 text-stone-900">
      {/* Ops Header */}
      <header className="bg-[#271d1a] px-4 pb-4 pt-4 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-white/20 font-display text-base font-bold text-white"
              style={{ backgroundColor: provider.accentColor }}
            >
              {provider.logoUrl ? (
                <img
                  src={getOptimizedStorageImageUrl(provider.logoUrl, { width: 96 })}
                  alt={provider.name}
                  width={40}
                  height={40}
                  className="h-full w-full object-cover"
                />
              ) : (
                provider.name.charAt(0).toUpperCase()
              )}
            </span>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg">{provider.name}</h1>
              <p className="text-[11px] text-amber-200">
                {status?.role === 'owner'
                  ? isAr ? 'إدارة المالك · Owner' : 'Owner Ops'
                  : status?.role === 'staff'
                    ? isAr ? `الموظفة: ${status.displayName}` : `Staff: ${status.displayName}`
                    : isAr ? 'إدارة الصالون' : 'Salon Ops'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {status?.unlocked && (
              <button
                type="button"
                onClick={launchQuickQrScan}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-bold text-stone-950 shadow-sm"
              >
                <QrCode size={14} /> {isAr ? 'مسح QR' : 'Scan QR'}
              </button>
            )}
            {status?.unlocked && (
              <button
                type="button"
                onClick={() => void lockNow()}
                aria-label={isAr ? 'قفل الجلسة' : 'Lock'}
                className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
              >
                <Lock size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-white"
            >
              <Globe size={12} /> {isAr ? 'EN' : 'عربي'}
            </button>
          </div>
        </div>
      </header>

      {loading ? (
        <div className="p-8 text-center text-sm text-stone-600">
          {isAr ? 'جاري التحقق من الحساب…' : 'Checking studio access…'}
        </div>
      ) : authError ? (
        <section className="m-4 rounded-3xl bg-white p-6 text-center shadow-sm">
          <p className="font-bold text-rose-700">{authError}</p>
        </section>
      ) : !status?.unlocked ? (
        /* Passcode Unlock Gate */
        <section className="m-4 rounded-3xl bg-white p-6 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-stone-100 text-stone-800">
            <KeyRound size={24} />
          </div>
          <h2 className="mt-4 text-center font-display text-2xl">
            {isAr ? 'أدخل رمز المرور للمتابعة' : 'Enter Ops Passcode'}
          </h2>
          <p className="mt-1 text-center text-xs text-stone-600">
            {status?.role === 'owner'
              ? isAr ? 'حساب المالك مربوط — اكتب رمز مرور المالك' : 'Owner linked — enter Owner Passcode'
              : isAr ? `أهلاً ${status?.displayName} — اكتب رمز مرور الموظف` : `Hi ${status?.displayName} — enter Staff Passcode`}
          </p>
          {!status?.hasPasscodeConfigured ? (
            <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-center text-xs font-medium text-amber-900">
              {isAr
                ? 'لم يتم تعيين رمز مرور بعد في لوحة التحكم (/admin).'
                : 'No Ops Passcode is set yet in /admin.'}
            </p>
          ) : (
            <form onSubmit={(e) => void submitUnlock(e)} className="mt-5 space-y-3">
              <input
                type="password"
                inputMode="text"
                maxLength={12}
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isAr ? 'رمز المرور (4-12)' : 'Passcode (4-12)'}
                className="w-full rounded-2xl border border-stone-300 bg-stone-50 p-3.5 text-center text-lg font-bold tracking-widest"
              />
              {unlockError && (
                <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-center text-xs font-semibold text-rose-800">
                  {unlockError}
                </p>
              )}
              <button
                type="submit"
                disabled={unlockBusy || !passcode.trim()}
                className="w-full rounded-full bg-[var(--accent)] py-3.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {unlockBusy ? (isAr ? 'جاري الفتح…' : 'Unlocking…') : isAr ? 'فتح الإدارة 🔓' : 'Unlock Ops 🔓'}
              </button>
            </form>
          )}
        </section>
      ) : dashboard ? (
        <>
          {notice && (
            <p role="status" className="mx-4 mt-3 rounded-2xl bg-emerald-50 p-3 text-center text-xs font-bold text-emerald-900">
              {notice}
            </p>
          )}

          {/* Owner Summary Strip */}
          {dashboard.role === 'owner' && dashboard.summary && tab !== 'qr' && (
            <div className="mx-4 mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-white p-3 text-center shadow-sm">
                <p className="text-[10px] text-stone-500">{isAr ? 'مواعيد اليوم' : 'Today'}</p>
                <p className="mt-0.5 text-lg font-bold">{dashboard.summary.todayCount}</p>
              </div>
              <div className="rounded-2xl bg-white p-3 text-center shadow-sm">
                <p className="text-[10px] text-stone-500">{isAr ? 'في الانتظار' : 'Pending'}</p>
                <p className="mt-0.5 text-lg font-bold text-amber-700">{dashboard.summary.pendingCount}</p>
              </div>
              <div className="rounded-2xl bg-white p-3 text-center shadow-sm">
                <p className="text-[10px] text-stone-500">{isAr ? 'مبيعات اليوم' : 'Today Rev'}</p>
                <p className="mt-0.5 text-lg font-bold text-emerald-700">
                  {new Intl.NumberFormat('en').format(dashboard.summary.todayRevenue)}
                </p>
              </div>
            </div>
          )}

          {/* Tabs */}
          <div className="mx-4 mt-3 flex gap-1.5 overflow-x-auto pb-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab('schedule')}
              className={`shrink-0 rounded-full px-3.5 py-2 ${tab === 'schedule' ? 'bg-[#271d1a] text-white' : 'bg-white text-stone-700'}`}
            >
              {isAr ? 'الجدول' : 'Schedule'}
            </button>
            {dashboard.role === 'owner' && (
              <button
                type="button"
                onClick={() => setTab('pending')}
                className={`shrink-0 rounded-full px-3.5 py-2 ${tab === 'pending' ? 'bg-[#271d1a] text-white' : 'bg-white text-stone-700'}`}
              >
                {isAr ? `معلقة (${dashboard.summary?.pendingCount ?? 0})` : `Pending (${dashboard.summary?.pendingCount ?? 0})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('qr')}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-2 ${tab === 'qr' ? 'bg-emerald-700 text-white' : 'bg-emerald-50 text-emerald-900'}`}
            >
              <QrCode size={13} /> {isAr ? 'مسح QR' : 'Scan QR'}
            </button>
            {dashboard.role === 'owner' && (
              <>
                <button
                  type="button"
                  onClick={() => setTab('services')}
                  className={`shrink-0 rounded-full px-3.5 py-2 ${tab === 'services' ? 'bg-[#271d1a] text-white' : 'bg-white text-stone-700'}`}
                >
                  {isAr ? 'الخدمات' : 'Services'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('links')}
                  className={`shrink-0 rounded-full px-3.5 py-2 ${tab === 'links' ? 'bg-[#271d1a] text-white' : 'bg-white text-stone-700'}`}
                >
                  {isAr ? 'الروابط' : 'Links'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void loadStatusAndDashboard()}
              aria-label="Refresh"
              className="shrink-0 rounded-full bg-white p-2 text-stone-600"
            >
              <RefreshCw size={14} />
            </button>
          </div>

          {/* Schedule & Pending Views */}
          {(tab === 'schedule' || tab === 'pending') && (
            <section className="space-y-3 px-4 pt-3">
              {tab === 'schedule' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5 text-xs font-semibold">
                    {(['today', 'tomorrow', 'all'] as const).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDateFilter(key)}
                        className={`rounded-full px-3 py-1.5 ${dateFilter === key ? 'bg-[var(--accent)] text-white' : 'bg-white text-stone-600'}`}
                      >
                        {key === 'today' ? (isAr ? 'اليوم' : 'Today') : key === 'tomorrow' ? (isAr ? 'بكرة' : 'Tomorrow') : (isAr ? 'الكل' : 'All')}
                      </button>
                    ))}
                  </div>
                  {dashboard.role === 'staff' && (
                    <button
                      type="button"
                      onClick={() => setStaffFilter((f) => (f === 'all' ? 'mine' : 'all'))}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                        staffFilter === 'mine' ? 'bg-emerald-700 text-white' : 'bg-white text-stone-700'
                      }`}
                    >
                      <UserCheck size={12} /> {staffFilter === 'mine' ? (isAr ? 'مواعيدي فقط' : 'My Bookings') : (isAr ? 'كل الصالون' : 'All Studio')}
                    </button>
                  )}
                </div>
              )}

              {visibleBookings.length === 0 ? (
                <p className="rounded-3xl bg-white p-6 text-center text-sm text-stone-500">
                  {isAr ? 'مفيش حجوزات هنا دلوقتي.' : 'No bookings in this view.'}
                </p>
              ) : (
                visibleBookings.map((b) => (
                  <article
                    key={b.$id}
                    className={`rounded-3xl border bg-white p-4 shadow-sm ${
                      b.assignedToMe ? 'border-emerald-400 ring-1 ring-emerald-400' : 'border-stone-200/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold">
                            <Clock3 size={11} /> {b.bookingDate} · {b.startTime}–{b.endTime}
                          </span>
                          {b.durationLabel && (
                            <span className="text-[11px] text-stone-500">({b.durationLabel})</span>
                          )}
                          {b.assignedToMe && (
                            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-900">
                              {isAr ? 'مخصص لك' : 'Assigned to you'}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2 font-display text-lg">{b.clientName}</h3>
                        {b.clientWhatsapp && (
                          <p dir="ltr" className="text-xs text-stone-500">{b.clientWhatsapp}</p>
                        )}
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                        b.bookingStatus === 'confirmed'
                          ? 'bg-emerald-100 text-emerald-900'
                          : b.bookingStatus === 'checked_in'
                            ? 'bg-teal-100 text-teal-900'
                            : b.bookingStatus === 'pending'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-stone-100 text-stone-700'
                      }`}>
                        {b.bookingStatus}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {b.serviceNames.map((svc, idx) => (
                        <span key={`${svc}-${idx}`} className="rounded-full bg-[#fbf8f4] px-2.5 py-1 text-xs font-semibold text-stone-800">
                          {svc}
                        </span>
                      ))}
                    </div>

                    {b.specialistName && (
                      <p className="mt-2 text-xs text-stone-600">
                        👩‍🎨 {isAr ? 'الأخصائية:' : 'Specialist:'} <b>{b.specialistName}</b>
                      </p>
                    )}

                    {b.clientNotes && (
                      <p className="mt-2 rounded-xl bg-stone-50 p-2.5 text-xs text-stone-700">
                        📝 {b.clientNotes}
                      </p>
                    )}

                    {dashboard.role === 'owner' && (
                      <div className="mt-3 space-y-2 border-t border-stone-100 pt-3">
                        <p className="flex justify-between text-xs">
                          <span className="text-stone-500">{isAr ? 'الإجمالي / العربون' : 'Total / Deposit'}</span>
                          <b>
                            {b.totalPrice ?? 0} ({b.depositRequired ?? 0} · {b.depositStatus})
                          </b>
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {b.hasReceipt && (
                            <button
                              type="button"
                              onClick={() => void openReceipt(b.$id)}
                              className="inline-flex items-center gap-1 rounded-full border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-800"
                            >
                              <Eye size={13} /> {isAr ? 'عرض الإيصال' : 'View Receipt'}
                            </button>
                          )}
                          {b.bookingStatus === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={busyBookingId === b.$id}
                                onClick={() => void mutateBooking(b.$id, 'approve')}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                              >
                                <Check size={13} /> {isAr ? 'تأكيد' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                disabled={busyBookingId === b.$id}
                                onClick={() => void mutateBooking(b.$id, 'reject')}
                                className="inline-flex items-center gap-1 rounded-full bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                              >
                                <X size={13} /> {isAr ? 'رفض' : 'Reject'}
                              </button>
                            </>
                          )}
                          {b.bookingStatus === 'confirmed' && (
                            <button
                              type="button"
                              disabled={busyBookingId === b.$id}
                              onClick={() => void mutateBooking(b.$id, 'complete')}
                              className="rounded-full bg-[#271d1a] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {isAr ? 'تمت الخدمة' : 'Mark Completed'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                ))
              )}
            </section>
          )}

          {/* Easy QR Scanner Tab */}
          {tab === 'qr' && (
            <section className="mx-4 mt-3 space-y-4 rounded-3xl bg-white p-5 shadow-sm">
              <div className="text-center">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-800">
                  <QrCode size={26} />
                </div>
                <h2 className="mt-3 font-display text-2xl">
                  {isAr ? 'تسجيل دخول العميل بـ QR' : 'QR Pass Check-In'}
                </h2>
                <p className="mt-1 text-xs text-stone-600">
                  {isAr
                    ? 'امسح كود التذكرة بكاميرا تيليجرام أو أدخل الكود يدوياً.'
                    : 'Scan client booking pass with Telegram camera or enter the pass code.'}
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-2">
                {Boolean(getTelegramOpsWebApp()?.showScanQrPopup) && (
                  <button
                    type="button"
                    onClick={launchQuickQrScan}
                    className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-sm"
                  >
                    <Camera size={16} /> {isAr ? 'مسح بكاميرا تيليجرام' : 'Open Telegram QR Scanner'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCameraActive((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-stone-50 px-4 py-3 text-xs font-bold text-stone-800"
                >
                  <Camera size={14} /> {cameraActive ? (isAr ? 'إيقاف الكاميرا' : 'Stop Camera') : (isAr ? 'كاميرا المتصفح' : 'Browser Camera')}
                </button>
              </div>

              {cameraActive && (
                <div className="overflow-hidden rounded-2xl bg-black">
                  <video ref={videoRef} playsInline muted className="max-h-64 w-full object-cover" />
                </div>
              )}

              <div className="space-y-2 border-t border-stone-100 pt-3">
                <label className="block text-xs font-bold text-stone-600">
                  {isAr ? 'أو الصق كود التذكرة يدوياً' : 'Or paste pass code manually'}
                  <input
                    value={qrInput}
                    dir="ltr"
                    onChange={(e) => setQrInput(e.target.value)}
                    placeholder="https://www.zahya.tech/check-in/..."
                    className="mt-1.5 w-full rounded-xl border border-stone-200 p-3 text-xs"
                  />
                </label>
                <button
                  type="button"
                  disabled={qrBusy || !qrInput.trim()}
                  onClick={() => void redeemQrCode(qrInput)}
                  className="w-full rounded-full bg-[#271d1a] py-3 text-xs font-bold text-white disabled:opacity-40"
                >
                  {qrBusy ? (isAr ? 'جاري التحقق…' : 'Checking…') : (isAr ? 'تسجيل الدخول الآن ✅' : 'Redeem & Check In')}
                </button>
              </div>

              {qrResult && (
                <div
                  role={qrResult.ok ? 'status' : 'alert'}
                  className={`rounded-2xl p-4 text-center text-sm font-bold ${
                    qrResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'
                  }`}
                >
                  {qrResult.text}
                </div>
              )}
            </section>
          )}

          {/* Owner Services Quick Toggles */}
          {tab === 'services' && dashboard.role === 'owner' && dashboard.services && (
            <section className="mx-4 mt-3 space-y-2.5">
              {dashboard.services.map((svc) => (
                <div key={svc.$id} className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate font-semibold text-sm">
                      <Scissors size={14} /> {svc.title}
                    </p>
                    <p className="text-xs text-stone-500">
                      {svc.durationMinutes}m · {svc.fullPrice}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyServiceId === svc.$id}
                    onClick={() => void toggleService(svc)}
                    className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
                      svc.isActive ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {svc.isActive ? (isAr ? 'متاح' : 'Active') : (isAr ? 'موقف' : 'Paused')}
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* Owner Share Links */}
          {tab === 'links' && dashboard.role === 'owner' && dashboard.shareLinks && (
            <section className="mx-4 mt-3 space-y-3 rounded-3xl bg-white p-5 shadow-sm">
              <h2 className="flex items-center gap-2 font-display text-xl">
                <Share2 size={18} /> {isAr ? 'روابط الصالون للعملاء' : 'Studio Booking Links'}
              </h2>
              <div className="space-y-3 text-xs">
                <div className="rounded-2xl bg-stone-50 p-3">
                  <p className="font-bold">{isAr ? 'رابط بوت / تطبيق العملاء على تيليجرام' : 'Customer Telegram Bot'}</p>
                  <p dir="ltr" className="mt-1 break-all font-mono text-stone-600">{dashboard.shareLinks.clientMiniAppUrl}</p>
                  <button
                    type="button"
                    onClick={() => copyLink('tg', dashboard.shareLinks!.clientMiniAppUrl)}
                    className="mt-2 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold shadow-sm"
                  >
                    <Copy size={12} /> {copiedKey === 'tg' ? (isAr ? 'اتنسخ!' : 'Copied!') : (isAr ? 'نسخ' : 'Copy')}
                  </button>
                </div>
                <div className="rounded-2xl bg-stone-50 p-3">
                  <p className="font-bold">{isAr ? 'رابط صفحة الحجز على الويب' : 'Web Booking Storefront'}</p>
                  <p dir="ltr" className="mt-1 break-all font-mono text-stone-600">{dashboard.shareLinks.webStorefrontUrl}</p>
                  <button
                    type="button"
                    onClick={() => copyLink('web', dashboard.shareLinks!.webStorefrontUrl)}
                    className="mt-2 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold shadow-sm"
                  >
                    <Copy size={12} /> {copiedKey === 'web' ? (isAr ? 'اتنسخ!' : 'Copied!') : (isAr ? 'نسخ' : 'Copy')}
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      ) : null}

      {/* Persistent Bottom Quick-Scan QR Bar (when unlocked & not already on QR tab) */}
      {status?.unlocked && tab !== 'qr' && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-6px_20px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-600">
              <Sparkles size={13} className="text-[var(--accent)]" />
              {status.role === 'owner' ? (isAr ? 'إدارة المالك مفتوحة' : 'Owner Unlocked') : (isAr ? 'حساب الموظفة مفتوح' : 'Staff Unlocked')}
            </span>
            <button
              type="button"
              onClick={launchQuickQrScan}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm"
            >
              <QrCode size={15} /> {isAr ? 'امسح كود QR للدخول' : 'Scan Check-In QR'}
            </button>
          </div>
        </div>
      )}

      {/* Owner Receipt Preview Modal */}
      {(receiptLoading || receiptUrl) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="relative max-h-[88dvh] w-full max-w-md overflow-auto rounded-3xl bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-display text-lg">{isAr ? 'صورة إيصال التحويل' : 'Deposit Receipt'}</p>
              <button
                type="button"
                onClick={() => {
                  if (receiptUrl) URL.revokeObjectURL(receiptUrl);
                  setReceiptUrl(null);
                }}
                className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
              >
                <X size={18} />
              </button>
            </div>
            {receiptLoading ? (
              <p className="py-12 text-center text-sm text-stone-500">{isAr ? 'جاري تحميل الإيصال…' : 'Loading receipt…'}</p>
            ) : receiptMime === 'application/pdf' ? (
              <a
                href={receiptUrl!}
                target="_blank"
                rel="noreferrer"
                className="block rounded-2xl bg-stone-100 p-6 text-center text-sm font-bold text-[var(--accent)] underline"
              >
                {isAr ? 'افتح ملف الـ PDF' : 'Open PDF Receipt'}
              </a>
            ) : (
              <img src={receiptUrl!} alt="Deposit receipt preview" className="max-h-[68dvh] w-full rounded-2xl object-contain" />
            )}
          </div>
        </div>
      )}
    </main>
  );
}
