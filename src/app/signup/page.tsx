'use client';
import { Check } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useZahyaLiveSync } from '@/lib/liveSync';
import { Account } from 'appwrite';
import {
  LivePhoneFeedback,
  PasswordStrengthMeter,
  ThemeToggle,
} from '@/components/MotionPrimitives';
import { getAppwriteServices } from '@/lib/appwrite';
import { BUSINESS_VERTICALS, type BusinessVertical } from '@/lib/storefrontConfig';

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [businessType, setBusinessType] = useState<BusinessVertical>('general');
  const [businessName, setBusinessName] = useState('');
  const [password, setPassword] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [pricing, setPricing] = useState<{ monthlyPriceText?: string; annualPriceText?: string; annualBadgeText?: string } | null>(null);
  const loadPricing = useCallback(() => {
    void fetch('/api/platform-settings', { cache: 'no-store' }).then((r) => r.json()).then(setPricing).catch(() => undefined);
  }, []);

  useEffect(() => {
    loadPricing();
  }, [loadPricing]);

  useZahyaLiveSync({
    tables: ['platform_settings'],
    onSync: loadPricing,
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') || '');
    const email = String(data.get('email') || '');
    const password = String(data.get('password') || '');
    const whatsappNumber = String(data.get('whatsappNumber') || '');
    try {
      const response = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, whatsappNumber, businessType }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not create your account.');
      const account = new Account(getAppwriteServices().client);
      await account.deleteSession('current').catch(() => undefined);
      await account.createEmailPasswordSession({ email, password });
      router.replace('/admin?welcome=1');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create your account.');
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-paper px-5 py-12 text-ink">
      <section className="mx-auto max-w-md rounded-3xl bg-white p-7 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <a href="/" className="font-display text-xl">Zahya</a>
          <ThemeToggle />
        </div>
        <h1 className="mt-8 font-display text-4xl">Start your free trial</h1>
        <p className="mt-2 text-sm text-stone-600">Create your booking page in 1 minute — works for any appointment or rental business.</p>
        <p className="mt-2 text-xs text-stone-500">{pricing?.monthlyPriceText} · {pricing?.annualPriceText} {pricing?.annualBadgeText}</p>
        <form onSubmit={submit} className="mt-7 grid gap-4">
          <label className="grid gap-1 text-sm font-medium">
            Business Type
            <select
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value as BusinessVertical)}
              className="rounded-xl border bg-white p-3"
            >
              {Object.values(BUSINESS_VERTICALS).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.emoji} {preset.labelEn} — {preset.labelAr}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            <span className="flex items-center justify-between">
              <span>Business Name</span>
              {businessName.trim().length >= 2 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 animate-fade-content">
                  <Check size={12} /> Ready
                </span>
              )}
            </span>
            <input
              required
              name="name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="rounded-xl border p-3"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">Owner Email<input required type="email" name="email" className="rounded-xl border p-3" /></label>
          <div className="grid gap-1 text-sm font-medium">
            <label htmlFor="signup-password">Password</label>
            <input
              id="signup-password"
              required
              minLength={8}
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-xl border p-3"
            />
            <PasswordStrengthMeter password={password} minLength={8} />
          </div>
          <div className="grid gap-1 text-sm font-medium">
            <label htmlFor="signup-whatsapp">WhatsApp Number</label>
            <input
              id="signup-whatsapp"
              required
              type="tel"
              name="whatsappNumber"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              className="rounded-xl border p-3"
            />
            <LivePhoneFeedback phone={whatsappNumber} />
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button disabled={busy} className="primary-button justify-center">{busy ? 'Creating your page…' : 'Start Your 14-Day Free Trial'}</button>
        </form>
      </section>
    </main>
  );
}
