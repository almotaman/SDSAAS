'use client';

import {
  ChevronDown,
  Eye,
  EyeOff,
  Heart,
  LogIn,
  LogOut,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CustomerAuthError,
  getCurrentCustomerSession,
  signInCustomer,
  signOutCustomer,
  signUpCustomer,
  type CustomerAccountProfile,
  type PortalConflictRole,
} from '@/lib/customerClient';
import type { UiLang } from '@/lib/storefrontI18n';

const AUTH_SYNC_EVENT = 'zahya-customer-auth-changed';

function conflictLinkLabel(role: PortalConflictRole, isAr: boolean): { href: string; label: string } {
  if (role === 'superadmin') {
    return {
      href: '/superadmin/login',
      label: isAr ? 'الانتقال لبوابة الإدارة العليا (/superadmin) ←' : 'Go to Superadmin Sign In →',
    };
  }
  if (role === 'business_team') {
    return {
      href: '/team/login',
      label: isAr ? 'الانتقال لبوابة فريق العمل (/team) ←' : 'Go to Business Team Sign In →',
    };
  }
  return {
    href: '/admin/login',
    label: isAr ? 'الانتقال لبوابة أصحاب المتاجر (/admin) ←' : 'Go to Business Owner Sign In →',
  };
}

export default function CustomerAuthBar({
  lang = 'ar',
  compact = false,
  portal = 'marketplace',
  onAuthChange,
}: {
  lang?: UiLang;
  compact?: boolean;
  portal?: 'marketplace' | 'wedding';
  onAuthChange?: (user: CustomerAccountProfile | null) => void;
}) {
  const isAr = lang === 'ar';
  const [user, setUser] = useState<CustomerAccountProfile | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<{
    role: PortalConflictRole;
    href: string;
    label: string;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const onAuthChangeRef = useRef(onAuthChange);
  onAuthChangeRef.current = onAuthChange;

  useEffect(() => {
    let active = true;
    void getCurrentCustomerSession().then((session) => {
      if (!active) return;
      setUser(session);
      setLoaded(true);
      onAuthChangeRef.current?.(session);
    });

    const onSyncEvent = (ev: Event) => {
      const next = (ev as CustomEvent<CustomerAccountProfile | null>).detail ?? null;
      if (!active) return;
      setUser(next);
      onAuthChangeRef.current?.(next);
    };
    window.addEventListener(AUTH_SYNC_EVENT, onSyncEvent);

    return () => {
      active = false;
      window.removeEventListener(AUTH_SYNC_EVENT, onSyncEvent);
    };
  }, []);

  function broadcastUser(nextUser: CustomerAccountProfile | null) {
    setUser(nextUser);
    onAuthChangeRef.current?.(nextUser);
    window.dispatchEvent(new CustomEvent(AUTH_SYNC_EVENT, { detail: nextUser }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setConflict(null);
    setBusy(true);
    try {
      const profile =
        mode === 'signup'
          ? await signUpCustomer({ name, email, password })
          : await signInCustomer({ email, password });
      broadcastUser(profile);
      setModalOpen(false);
      setPassword('');
    } catch (err) {
      if (err instanceof CustomerAuthError && err.conflictRole && err.conflictRole !== 'customer') {
        const info = conflictLinkLabel(err.conflictRole, isAr);
        setConflict({ role: err.conflictRole, ...info });
      }
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تحقق من البريد وكلمة المرور وحاول مرة أخرى.'
            : 'Check your email and password and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    await signOutCustomer();
    setMenuOpen(false);
    broadcastUser(null);
    setBusy(false);
  }

  if (!loaded) {
    return (
      <span className="inline-block h-9 w-28 animate-pulse rounded-full bg-stone-200/70" />
    );
  }

  const portalSubtitle =
    portal === 'wedding'
      ? isAr
        ? 'لحسابات العرائس والعملاء فقط · لحفظ خطة الزفاف والدعوة والحجوزات على كل أجهزتك'
        : 'For Couples & Consumers only · Save your wedding plan, E-Invite & bookings across devices'
      : isAr
        ? 'لحسابات العملاء فقط · لحفظ حجوزاتك ومزامنة خطة الفرح (اختياري بالكامل)'
        : 'For Consumers only · Save bookings & sync wedding checklists across devices (optional)';

  return (
    <>
      {user ? (
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex min-h-9 items-center gap-2 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-900 shadow-sm transition hover:bg-stone-50"
          >
            <span className="grid h-6 w-6 place-items-center rounded-full bg-[#271d1a] text-[11px] font-bold text-white">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="max-w-28 truncate">{user.name}</span>
            <ChevronDown size={13} className="text-stone-500" />
          </button>

          {menuOpen && (
            <div
              dir={isAr ? 'rtl' : 'ltr'}
              className={`absolute top-full z-50 mt-2 w-60 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl ${
                isAr ? 'left-0' : 'right-0'
              }`}
            >
              <div className="border-b border-stone-100 px-3 py-2">
                <p className="truncate text-xs font-bold text-stone-900">{user.name}</p>
                <p className="truncate text-[11px] text-stone-500">{user.email}</p>
                <p className="mt-0.5 text-[10px] font-semibold text-emerald-700">
                  {isAr ? 'حساب عميل / عرسان' : 'Consumer Account'}
                </p>
              </div>
              <a
                href="/account"
                className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-800 hover:bg-stone-50"
              >
                <User size={14} />
                {isAr ? 'حسابي وحجوزاتي' : 'My Account & Bookings'}
              </a>
              <a
                href="/wedding"
                className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
              >
                <Heart size={14} />
                {isAr ? 'منصة الزفاف' : 'Wedding Planner'}
              </a>
              <a
                href="/"
                className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
              >
                <Sparkles size={14} />
                {isAr ? 'دليل متاجر زاهية' : 'Zahya Marketplace'}
              </a>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignOut()}
                className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
              >
                <LogOut size={14} />
                {isAr ? 'تسجيل الخروج' : 'Sign Out'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError('');
              setConflict(null);
              setModalOpen(true);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-bold text-stone-800 shadow-sm transition hover:bg-stone-50"
          >
            <LogIn size={13} />
            {compact
              ? isAr ? 'دخول' : 'Sign In'
              : isAr ? 'دخول (اختياري)' : 'Sign In (Optional)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
              setConflict(null);
              setModalOpen(true);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#271d1a] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-stone-800"
          >
            <UserPlus size={13} />
            {compact
              ? isAr ? 'حساب جديد' : 'Sign Up'
              : isAr ? 'حساب مجاني' : 'Free Account'}
          </button>
        </div>
      )}

      {modalOpen && (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[2rem] border border-stone-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-rose-700">
                  {portal === 'wedding' ? 'Zahya Weddings · زاهية للأفراح' : 'Zahya · زاهية'}
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-stone-900">
                  {mode === 'signup'
                    ? isAr ? 'إنشاء حساب عميل / عرسان' : 'Create Consumer Account'
                    : isAr ? 'تسجيل دخول العملاء والعرسان' : 'Consumer & Couple Sign In'}
                </h2>
                <p className="mt-1 text-xs text-stone-500">{portalSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-full bg-stone-100 text-stone-600 hover:bg-stone-200"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setConflict(null);
                }}
                className={`rounded-xl py-2 text-xs font-bold transition ${
                  mode === 'signin' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
                }`}
              >
                {isAr ? 'دخول' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setConflict(null);
                }}
                className={`rounded-xl py-2 text-xs font-bold transition ${
                  mode === 'signup' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
                }`}
              >
                {isAr ? 'حساب جديد' : 'Sign Up'}
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-bold text-stone-700">
                    {isAr ? 'الاسم' : 'Your Name'}
                  </label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isAr ? 'مثلاً: سارة وأحمد' : 'e.g. Sara & Ahmed'}
                    className="mt-1 w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm outline-none focus:border-stone-900 focus:bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-stone-700">
                  {isAr ? 'البريد الإلكتروني الشخصي' : 'Personal Email Address'}
                </label>
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm outline-none focus:border-stone-900 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700">
                  {isAr ? 'كلمة المرور' : 'Password'}
                </label>
                <div className="relative mt-1">
                  <input
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm outline-none focus:border-stone-900 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className={`absolute top-1/2 -translate-y-1/2 text-stone-500 ${isAr ? 'left-3' : 'right-3'}`}
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {mode === 'signup' && password.length > 0 && (
                  <p className={`mt-1 text-[11px] font-semibold ${password.length >= 8 ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {password.length >= 8
                      ? isAr ? '✓ كلمة المرور قوية ومناسبة' : '✓ Password length looks good'
                      : isAr ? 'يجب أن تكون 8 أحرف على الأقل' : 'At least 8 characters required'}
                  </p>
                )}
              </div>

              {error && (
                <div role="alert" className="space-y-2 rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-900">
                  <p>{error}</p>
                  {conflict && (
                    <a
                      href={conflict.href}
                      className="inline-flex items-center rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-stone-900 shadow-sm ring-1 ring-rose-200 hover:bg-stone-50"
                    >
                      {conflict.label}
                    </a>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="primary-button flex min-h-11 w-full items-center justify-center gap-2 bg-[#271d1a] text-sm font-bold text-white disabled:opacity-50"
              >
                <ShieldCheck size={15} />
                {busy
                  ? isAr ? 'جاري التنفيذ…' : 'Please wait…'
                  : mode === 'signup'
                    ? isAr ? 'إنشاء حساب العميل والبدء' : 'Create Consumer Account'
                    : isAr ? 'تسجيل الدخول' : 'Sign In'}
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 text-[11px] text-stone-500">
              <div className="flex flex-wrap items-center gap-2">
                <a href="/admin/login" className="font-bold text-stone-700 hover:underline">
                  {isAr ? 'دخول أصحاب المتاجر' : 'Business Login'}
                </a>
                <span>·</span>
                <a href="/team/login" className="font-bold text-stone-700 hover:underline">
                  {isAr ? 'فريق المتجر' : 'Team'}
                </a>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="font-semibold text-stone-500 hover:text-stone-900"
              >
                {isAr ? 'المتابعة كضيف' : 'Continue as Guest'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
