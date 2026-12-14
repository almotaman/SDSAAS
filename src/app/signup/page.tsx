'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { BUSINESS_VERTICALS, type BusinessVertical } from '@/lib/storefrontConfig';
import { readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';

interface PricingSummary {
  monthlyPriceText?: string;
  annualPriceText?: string;
  monthlyPriceAmount?: string;
  annualPriceAmount?: string;
  annualBadgeText?: string;
  defaultTrialDays?: number;
}

function formatPlanChunk(text?: string, amount?: string, suffix?: string): string {
  const raw = (text ?? '').trim();
  const num = (amount ?? '').trim();
  const value = raw || num;
  if (!value) return '';
  if (/^\d[\d,.]*$/.test(value)) {
    return `${value} EGP${suffix ? ` ${suffix}` : ''}`;
  }
  return value;
}

export default function SignupPage() {
  const router = useRouter();
  const [lang, setLang] = useState<UiLang>('en');
  const [error, setError] = useState('');
  const [conflictHref, setConflictHref] = useState('');
  const [busy, setBusy] = useState(false);
  const [businessType, setBusinessType] = useState<BusinessVertical>('general');
  const [businessName, setBusinessName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [pricing, setPricing] = useState<PricingSummary | null>(null);

  const isAr = lang === 'ar';

  const loadPricing = useCallback(() => {
    void fetch('/api/platform-settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PricingSummary | null) => {
        if (data) setPricing(data);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setLang(readSavedUiLang());
    loadPricing();
  }, [loadPricing]);

  useZahyaLiveSync({
    tables: ['platform_settings'],
    onSync: loadPricing,
  });

  function toggleLang() {
    const next: UiLang = isAr ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  const monthlyPart = formatPlanChunk(
    pricing?.monthlyPriceText,
    pricing?.monthlyPriceAmount,
    isAr ? 'شهرياً' : '/ mo',
  );
  const annualPart = formatPlanChunk(
    pricing?.annualPriceText,
    pricing?.annualPriceAmount,
    isAr ? 'سنوياً' : '/ yr',
  );
  const badgePart = (pricing?.annualBadgeText ?? '').trim();
  const pricingLine = [
    monthlyPart,
    annualPart ? `${annualPart}${badgePart ? ` (${badgePart})` : ''}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setConflictHref('');

    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') || '').trim();
    const email = String(data.get('email') || '').trim();
    const submittedPassword = String(data.get('password') || '');
    const submittedPhone = String(data.get('whatsappNumber') || '').trim();

    try {
      const response = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          password: submittedPassword,
          whatsappNumber: submittedPhone,
          businessType,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        redirectTo?: string;
      };
      if (!response.ok) {
        if (result.redirectTo) setConflictHref(result.redirectTo);
        throw new Error(result.error || 'Could not create your business account.');
      }

      const account = new Account(getAppwriteServices().client);
      await account.deleteSession('current').catch(() => undefined);
      await account.createEmailPasswordSession({ email, password: submittedPassword });
      router.replace('/admin?welcome=1');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create your business account.');
      setBusy(false);
    }
  }

  const trialDays = pricing?.defaultTrialDays || 14;

  return (
    <main
      dir={isAr ? 'rtl' : 'ltr'}
      className="grid min-h-screen place-items-center bg-paper px-5 py-10 text-ink"
    >
      <section className="w-full max-w-md rounded-2xl border border-stone-200/80 bg-white p-7 sm:p-9">
        <div className="flex items-center justify-between gap-3">
          <a href="/" className="font-display text-xl font-medium tracking-tight text-ink hover:opacity-80">
            Zahya
          </a>
          <button
            type="button"
            onClick={toggleLang}
            className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50"
          >
            {isAr ? 'English' : 'العربية'}
          </button>
        </div>

        <p className="eyebrow mt-7">
          {isAr ? 'زاهية · بوابة أصحاب الأعمال' : 'Zahya · Business registration'}
        </p>
        <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-ink sm:text-4xl">
          {isAr ? `ابدأ تجربتك المجانية (${trialDays} يوماً)` : `Start your ${trialDays}-day free trial`}
        </h1>
        <p className="mt-2.5 text-sm leading-6 text-stone-600">
          {isAr
            ? 'أنشئ صفحة حجز متجرك واستقبل طلبات العملاء وتأكيد الإيصالات في دقيقة واحدة.'
            : 'Launch your booking storefront in one minute — built for studios, clinics, rentals, and venues.'}
        </p>

        {pricingLine && (
          <p className="mt-2 text-xs font-medium text-stone-500">{pricingLine}</p>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="signup-business-type" className="field-label">
              {isAr ? 'مجال النشاط' : 'Business Category'}
            </label>
            <select
              id="signup-business-type"
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value as BusinessVertical)}
              className="field-input"
            >
              {Object.values(BUSINESS_VERTICALS).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {isAr ? preset.labelAr : preset.labelEn}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="signup-business-name" className="field-label">
              {isAr ? 'اسم المتجر أو الاستوديو' : 'Business Name'}
            </label>
            <input
              id="signup-business-name"
              required
              minLength={2}
              maxLength={128}
              name="name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder={isAr ? 'مثلاً: استوديو سارة للتجميل' : 'e.g. Nora Beauty Studio'}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="field-label">
              {isAr ? 'بريد صاحب المتجر' : 'Owner Email'}
            </label>
            <input
              id="signup-email"
              required
              type="email"
              name="email"
              autoComplete="email"
              placeholder="owner@yourstudio.com"
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="signup-password" className="field-label">
              {isAr ? 'كلمة المرور' : 'Password'}
            </label>
            <div className="relative">
              <input
                id="signup-password"
                required
                minLength={8}
                maxLength={128}
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="field-input pe-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute end-3.5 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-800"
              >
                {showPassword ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
              </button>
            </div>
            <p className="mt-1 text-xs tabular-nums text-stone-500">
              {isAr ? '8 أحرف على الأقل' : 'At least 8 characters'}
            </p>
          </div>

          <div>
            <label htmlFor="signup-whatsapp" className="field-label">
              {isAr ? 'رقم الواتساب' : 'WhatsApp number'}
            </label>
            <input
              id="signup-whatsapp"
              required
              type="tel"
              name="whatsappNumber"
              autoComplete="tel"
              dir="ltr"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="+20 100 000 0000"
              className="field-input text-start tabular-nums"
            />
          </div>

          {error && (
            <div role="alert" className="space-y-2 rounded-xl bg-rose-50 p-3.5 text-sm text-rose-900">
              <p className="font-medium">{error}</p>
              {conflictHref && (
                <a
                  href={conflictHref}
                  className="inline-block text-xs font-medium underline underline-offset-4"
                >
                  {conflictHref === '/admin/login'
                    ? isAr ? 'الانتقال لتسجيل دخول المتاجر' : 'Go to business sign in'
                    : isAr ? 'الانتقال للصفحة المناسبة' : 'Open matching sign-in page'}
                </a>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex min-h-11 w-full items-center justify-center rounded-[10px] bg-[#271d1a] px-6 py-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy
              ? isAr ? 'جاري إنشاء صفحتك…' : 'Creating your page…'
              : isAr ? `ابدأ التجربة المجانية (${trialDays} يوماً)` : `Start ${trialDays}-day free trial`}
          </button>
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-5 text-xs text-stone-600">
          <a href="/admin/login" className="font-medium text-ink hover:underline underline-offset-4">
            {isAr ? 'لديك متجر بالفعل؟ تسجيل الدخول' : 'Already have a business? Sign in'}
          </a>
          <a href="/" className="hover:text-ink hover:underline underline-offset-4">
            {isAr ? 'العودة لزاهية' : 'Back to Zahya'}
          </a>
        </div>
      </section>
    </main>
  );
}
