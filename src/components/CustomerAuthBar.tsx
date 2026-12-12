'use client';

import {
  ChevronDown,
  Eye,
  EyeOff,
  Heart,
  LogIn,
  LogOut,
  ShieldCheck,
  Store,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  getCurrentCustomerSession,
  signInCustomer,
  signOutCustomer,
  signUpCustomer,
  type CustomerAccountProfile,
} from '@/lib/customerClient';
import type { UiLang } from '@/lib/storefrontI18n';

export default function CustomerAuthBar({
  lang = 'ar',
  compact = false,
  onAuthChange,
}: {
  lang?: UiLang;
  compact?: boolean;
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
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void getCurrentCustomerSession().then((session) => {
      if (!active) return;
      setUser(session);
      setLoaded(true);
      onAuthChange?.(session);
    });
    return () => {
      active = false;
    };
  }, [onAuthChange]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const profile =
        mode === 'signup'
          ? await signUpCustomer({ name, email, password })
          : await signInCustomer({ email, password });
      setUser(profile);
      onAuthChange?.(profile);
      setModalOpen(false);
      setPassword('');
    } catch (err) {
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
    setUser(null);
    setMenuOpen(false);
    onAuthChange?.(null);
    setBusy(false);
  }

  if (!loaded) {
    return (
      <span className="inline-block h-9 w-28 animate-pulse rounded-full bg-stone-200/70" />
    );
  }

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
                href="/admin"
                className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
              >
                <Store size={14} />
                {isAr ? 'لوحة تحكم المتجر' : 'Business Owner Panel'}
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
              setModalOpen(true);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-800 shadow-sm transition hover:bg-stone-50"
          >
            <LogIn size={13} />
            {compact
              ? isAr ? 'دخول' : 'Sign In'
              : isAr ? 'دخول (اختياري)' : 'Sign In (Optional)'}
          </button>
          {!compact && (
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError('');
                setModalOpen(true);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#271d1a] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-stone-800"
            >
              <UserPlus size={13} />
              {isAr ? 'حساب مجاني' : 'Free Account'}
            </button>
          )}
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
                  Zahya · زاهية
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-stone-900">
                  {mode === 'signup'
                    ? isAr ? 'إنشاء حساب مجاني (اختياري)' : 'Create Free Account (Optional)'
                    : isAr ? 'تسجيل الدخول لحسابك' : 'Sign In to Zahya'}
                </h2>
                <p className="mt-1 text-xs text-stone-500">
                  {isAr
                    ? 'لحفظ حجوزاتك ومزامنة خطة الفرح والدعوة على كل أجهزتك. يمكنك التخطي والحجز كضيف في أي وقت!'
                    : 'Save bookings, sync wedding checklists, and manage E-Invites across devices — completely optional.'}
                </p>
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
                onClick={() => { setMode('signin'); setError(''); }}
                className={`rounded-xl py-2 text-xs font-bold transition ${
                  mode === 'signin' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
                }`}
              >
                {isAr ? 'دخول' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setError(''); }}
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
                  {isAr ? 'البريد الإلكتروني' : 'Email Address'}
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
                    minLength={8}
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
                <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-900">
                  {error}
                </p>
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
                    ? isAr ? 'إنشاء الحساب والبدء' : 'Create Free Account'
                    : isAr ? 'تسجيل الدخول' : 'Sign In'}
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 text-[11px] text-stone-500">
              <a href="/admin/login" className="font-bold text-stone-700 hover:underline">
                {isAr ? 'دخول أصحاب المتاجر ←' : 'Business Owner Sign In →'}
              </a>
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
