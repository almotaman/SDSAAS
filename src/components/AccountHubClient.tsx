'use client';

import {
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  LogIn,
  LogOut,
  Sparkles,
  Store,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CustomerAuthError,
  getCurrentCustomerSession,
  signInCustomer,
  signOutCustomer,
  signUpCustomer,
  type CustomerAccountProfile,
  type PortalConflictRole,
} from '@/lib/customerClient';
import { formatCurrency } from '@/lib/currencyPricing';
import { readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';

interface AccountBookingRow {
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
  qrPassUrl: string;
  paymentShareToken: string;
  paymentShareUrl: string;
}

interface AccountWorkspaceRow {
  $id: string;
  workspaceSlug: string;
  accessToken: string;
  brideName: string;
  groomName: string;
  weddingDate: string;
  inviteExpiresAt: string;
  inviteUrl: string;
}

export default function AccountHubClient({
  initialMode = 'signin',
}: {
  initialMode?: 'signin' | 'signup';
} = {}) {
  const [lang, setLang] = useState<UiLang>(() => (typeof window !== 'undefined' ? readSavedUiLang() : 'ar'));
  const [user, setUser] = useState<CustomerAccountProfile | null>(null);
  const [bookings, setBookings] = useState<AccountBookingRow[]>([]);
  const [workspaces, setWorkspaces] = useState<AccountWorkspaceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflictRedirect, setConflictRedirect] = useState<{ role: PortalConflictRole; href: string } | null>(null);
  const [copiedId, setCopiedId] = useState('');

  const isAr = lang === 'ar';

  async function loadAccountData() {
    setLoading(true);
    try {
      const session = await getCurrentCustomerSession();
      setUser(session);
      if (!session) {
        setBookings([]);
        setWorkspaces([]);
        return;
      }
      const response = await fetch('/api/account/bookings', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (response.ok) {
        const data = (await response.json()) as {
          bookings?: AccountBookingRow[];
          workspaces?: AccountWorkspaceRow[];
        };
        setBookings(data.bookings ?? []);
        setWorkspaces(data.workspaces ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAccountData();
  }, []);

  function toggleLang() {
    const next: UiLang = isAr ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  function copyLink(id: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? '' : cur)), 1800);
    });
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setConflictRedirect(null);
    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUpCustomer({ name, email, password });
      } else {
        await signInCustomer({ email, password });
      }
      setPassword('');
      await loadAccountData();
    } catch (err) {
      if (err instanceof CustomerAuthError && err.redirectTo && err.conflictRole && err.conflictRole !== 'customer') {
        setConflictRedirect({ role: err.conflictRole, href: err.redirectTo });
      }
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر تسجيل الدخول. تأكد من البيانات.'
            : 'Could not sign in. Please check your credentials.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    await signOutCustomer();
    setUser(null);
    setBookings([]);
    setWorkspaces([]);
  }

  return (
    <main dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f7f2ec] px-4 py-8 text-stone-900">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <a href="/" className="text-xs font-bold uppercase tracking-widest text-rose-700 hover:underline">
              ← {isAr ? 'الرئيسية · Zahya' : 'Zahya Home'}
            </a>
            <h1 className="mt-1 font-display text-3xl font-bold text-stone-900">
              {isAr ? 'حسابي على زاهية' : 'My Zahya Account'}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/wedding"
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 ring-1 ring-rose-200 hover:bg-rose-100"
            >
              <Heart size={13} />
              {isAr ? 'منصة الزفاف' : 'Wedding Planner'}
            </a>
            <button
              type="button"
              onClick={toggleLang}
              className="rounded-full border border-stone-200 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 hover:bg-stone-50"
            >
              {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </header>

        {loading ? (
          <div className="rounded-[2rem] bg-white p-8 shadow-sm">
            <div className="h-6 w-48 animate-pulse rounded-full bg-stone-200" />
            <div className="mt-4 h-24 animate-pulse rounded-2xl bg-stone-100" />
          </div>
        ) : !user ? (
          <div className="grid gap-6 md:grid-cols-[1.1fr_.9fr]">
            <section className="rounded-[2rem] border border-stone-200 bg-white p-6 shadow-md sm:p-8">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <Sparkles size={13} />
                {isAr ? 'اختياري بالكامل — يمكنك الحجز والتخطيط بدون حساب' : '100% Optional — Book & Plan Without Signing In'}
              </span>
              <h2 className="mt-3 font-display text-2xl font-bold">
                {mode === 'signup'
                  ? isAr ? 'إنشاء حساب شخصي مجاني' : 'Create Free Customer / Couple Account'
                  : isAr ? 'تسجيل الدخول للعملاء والأزواج' : 'Customer & Couple Sign In'}
              </h2>

              <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => { setMode('signin'); setError(''); }}
                  className={`rounded-xl py-2 text-xs font-bold ${mode === 'signin' ? 'bg-white shadow-sm' : 'text-stone-600'}`}
                >
                  <LogIn size={13} className="mx-1 inline" />
                  {isAr ? 'دخول' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('signup'); setError(''); }}
                  className={`rounded-xl py-2 text-xs font-bold ${mode === 'signup' ? 'bg-white shadow-sm' : 'text-stone-600'}`}
                >
                  <UserPlus size={13} className="mx-1 inline" />
                  {isAr ? 'حساب جديد' : 'Sign Up'}
                </button>
              </div>

              <form onSubmit={submitAuth} className="mt-5 space-y-3.5">
                {mode === 'signup' && (
                  <div>
                    <label className="block text-xs font-bold text-stone-700">
                      {isAr ? 'الاسم الكامل' : 'Full Name'}
                    </label>
                    <input
                      required
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={isAr ? 'مثلاً: آية ومحمد' : 'e.g. Aya & Mohamed'}
                      className="mt-1 w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm outline-none focus:border-stone-900 focus:bg-white"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-stone-700">
                    {isAr ? 'البريد الإلكتروني' : 'Email Address'}
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="mt-1 w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm outline-none focus:border-stone-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700">
                    {isAr ? 'كلمة المرور (8 أحرف فأكثر)' : 'Password (min 8 chars)'}
                  </label>
                  <div className="relative mt-1">
                    <input
                      required
                      minLength={mode === 'signup' ? 8 : 1}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm outline-none focus:border-stone-900 focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className={`absolute top-1/2 -translate-y-1/2 text-stone-500 ${isAr ? 'left-3.5' : 'right-3.5'}`}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                {error && (
                  <div className="space-y-2 rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-900">
                    <p>{error}</p>
                    {conflictRedirect && (
                      <a
                        href={conflictRedirect.href}
                        className="inline-flex rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-stone-900 shadow-sm ring-1 ring-rose-200 hover:bg-stone-50"
                      >
                        {conflictRedirect.role === 'superadmin'
                          ? isAr ? 'الانتقال لبوابة الإدارة العليا (/superadmin) ←' : 'Go to Superadmin Sign In →'
                          : conflictRedirect.role === 'business_team'
                            ? isAr ? 'الانتقال لبوابة فريق العمل (/team) ←' : 'Go to Team Sign In →'
                            : isAr ? 'الانتقال لبوابة أصحاب المتاجر (/admin) ←' : 'Go to Business Owner Sign In →'}
                      </a>
                    )}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="primary-button w-full bg-[#271d1a] py-3.5 text-sm font-bold text-white disabled:opacity-50"
                >
                  {busy
                    ? isAr ? 'جاري التحميل…' : 'Please wait…'
                    : mode === 'signup'
                      ? isAr ? 'إنشاء الحساب المجاني' : 'Create Free Account'
                      : isAr ? 'دخول لحسابي' : 'Sign In'}
                </button>
              </form>
            </section>

            <aside className="space-y-4">
              <div className="rounded-[2rem] border border-stone-200 bg-white p-6 shadow-sm">
                <h3 className="font-display text-xl font-bold">
                  {isAr ? 'هل أنت صاحب متجر أو صالون؟' : 'Are you a Business Owner?'}
                </h3>
                <p className="mt-2 text-xs leading-6 text-stone-600">
                  {isAr
                    ? 'إدارة المواعيد والخدمات والاشتراكات والدخول في دليل زفاف زاهية تتم من بوابة الأعمال.'
                    : 'Manage your services, bookings, auto-approve AI, and Wedding Marketplace from your business portal.'}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <a
                    href="/admin/login"
                    className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-bold text-white"
                  >
                    <Store size={13} />
                    {isAr ? 'دخول الأعمال' : 'Business Login'}
                  </a>
                  <a
                    href="/signup"
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-bold text-stone-800 hover:bg-stone-50"
                  >
                    {isAr ? 'تسجيل متجر جديد' : 'Open a Studio'}
                  </a>
                </div>
              </div>

              <div className="rounded-[2rem] border border-rose-200 bg-gradient-to-br from-rose-50 to-amber-50 p-6">
                <h3 className="font-display text-xl font-bold text-rose-950">
                  {isAr ? 'تجهيزات الفرح أسهل بكتير 💍' : 'Stress-Free Wedding Planning 💍'}
                </h3>
                <p className="mt-2 text-xs leading-6 text-rose-900/90">
                  {isAr
                    ? 'رتّبوا المهام والتقويم والميزانية وشاركوا رابط الدفع المباشر مع العريس + أنشئوا دعوة إلكترونية متحركة مجاناً.'
                    : 'Organize tasks, calendar events, groom payment share links, and animated E-Invites in one place.'}
                </p>
                <a
                  href="/wedding"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-rose-700 px-4 py-2 text-xs font-bold text-white"
                >
                  {isAr ? 'افتح منصة الزفاف الآن' : 'Launch Wedding Planner'}
                </a>
              </div>
            </aside>
          </div>
        ) : (
          <div className="space-y-6">
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-[2rem] border border-stone-200 bg-white p-6 shadow-sm">
              <div>
                <p className="text-xs font-bold text-stone-500">{isAr ? 'أهلاً بك' : 'Signed in as'}</p>
                <h2 className="font-display text-2xl font-bold">{user.name}</h2>
                <p className="text-xs text-stone-500">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                <LogOut size={14} />
                {isAr ? 'تسجيل الخروج' : 'Sign Out'}
              </button>
            </section>

            {/* Wedding Workspaces */}
            <section className="rounded-[2rem] border border-stone-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-xl font-bold">
                  {isAr ? '💍 ملفات التجهيز والدعوات الإلكترونية' : '💍 My Wedding Plans & E-Invites'}
                </h3>
                <a
                  href="/wedding"
                  className="rounded-full bg-[#271d1a] px-4 py-2 text-xs font-bold text-white"
                >
                  {isAr ? '+ فتح منصة الزفاف' : '+ Open Wedding Platform'}
                </a>
              </div>
              {workspaces.length === 0 ? (
                <p className="mt-4 text-xs text-stone-500">
                  {isAr
                    ? 'لم يتم حفظ ملف زفاف على هذا الحساب بعد — افتح منصة الزفاف وابدأ خلال ثوانٍ.'
                    : 'No wedding planner saved to this account yet — open the Wedding Platform to create one.'}
                </p>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {workspaces.map((ws) => (
                    <div key={ws.$id} className="rounded-2xl border border-rose-100 bg-rose-50/50 p-4">
                      <p className="font-display text-lg font-bold text-stone-900">
                        {ws.brideName || 'Bride'} &amp; {ws.groomName || 'Groom'}
                      </p>
                      <p className="mt-1 text-xs text-stone-600">
                        {ws.weddingDate ? `📅 ${ws.weddingDate}` : isAr ? 'التاريخ لم يحدد بعد' : 'Date TBD'}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <a
                          href={`/wedding?ws=${encodeURIComponent(ws.workspaceSlug)}&t=${encodeURIComponent(ws.accessToken)}`}
                          className="rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-bold text-white"
                        >
                          {isAr ? 'فتح المهام والتقويم' : 'Open Planner'}
                        </a>
                        {ws.inviteUrl && (
                          <a
                            href={`/wedding/i/${encodeURIComponent(ws.workspaceSlug)}`}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200"
                          >
                            {isAr ? 'عرض الدعوة' : 'View E-Invite'}
                            <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Saved Bookings */}
            <section className="rounded-[2rem] border border-stone-200 bg-white p-6 shadow-sm">
              <h3 className="font-display text-xl font-bold">
                {isAr ? '📅 حجوزاتي وروابط الدفع' : '📅 My Bookings & Payment Links'}
              </h3>
              {bookings.length === 0 ? (
                <p className="mt-4 text-xs text-stone-500">
                  {isAr
                    ? 'لا توجد حجوزات محفوظة لهذا الحساب بعد.'
                    : 'No bookings saved on this account yet.'}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {bookings.map((booking) => (
                    <div
                      key={booking.$id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-4"
                    >
                      <div>
                        <p className="text-xs font-bold text-rose-700">{booking.providerName}</p>
                        <p className="font-display text-lg font-bold text-stone-900">{booking.serviceTitle}</p>
                        <p className="mt-1 flex items-center gap-2 text-xs text-stone-600">
                          <Calendar size={12} /> {booking.bookingDate} · {booking.startTime}–{booking.endTime} ·{' '}
                          <strong>{formatCurrency(booking.depositRequired, booking.currency)}</strong>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-bold ${
                            booking.depositStatus === 'verified'
                              ? 'bg-emerald-100 text-emerald-900'
                              : booking.depositStatus === 'pending_review'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-stone-200 text-stone-800'
                          }`}
                        >
                          {booking.depositStatus === 'verified'
                            ? isAr ? 'مؤكد ✅' : 'Confirmed ✅'
                            : booking.depositStatus === 'pending_review'
                              ? isAr ? 'قيد المراجعة' : 'Under Review'
                              : isAr ? 'بانتظار الدفع' : 'Deposit Due'}
                        </span>
                        {booking.paymentShareUrl && booking.depositStatus !== 'verified' && (
                          <button
                            type="button"
                            onClick={() => copyLink(booking.$id, booking.paymentShareUrl)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#271d1a] px-3.5 py-1.5 text-xs font-bold text-white"
                          >
                            {copiedId === booking.$id ? <Check size={12} /> : <Copy size={12} />}
                            {copiedId === booking.$id
                              ? isAr ? 'تم نسخ الرابط' : 'Copied!'
                              : isAr ? 'نسخ رابط الدفع للعريس' : 'Copy Groom Pay Link'}
                          </button>
                        )}
                        {booking.qrPassUrl && (
                          <a
                            href={booking.qrPassUrl}
                            className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-800"
                          >
                            {isAr ? 'تذكرة QR' : 'QR Pass'} <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
