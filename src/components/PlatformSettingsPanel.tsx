'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { AdminRequestError, isAdminSessionExpired } from '@/lib/adminClient';
import { notifyZahyaLiveSync } from '@/lib/liveSync';
import { superadminFetch } from '@/lib/superadminClient';

type Settings = {
  monthlyPriceText: string;
  annualPriceText: string;
  monthlyPriceAmount: string;
  annualPriceAmount: string;
  annualBadgeText: string;
  weddingPlanPriceText: string;
  weddingPlanPriceAmount: string;
  autoApproveSubscriptions: boolean;
  defaultTrialDays: number;
  platformInstapay: string;
  platformVodafoneCash: string;
  platformBankak: string;
  platformWhatsapp: string;
  updatedAt: string;
};

const blank: Settings = {
  monthlyPriceText: '',
  annualPriceText: '',
  monthlyPriceAmount: '',
  annualPriceAmount: '',
  annualBadgeText: '',
  weddingPlanPriceText: '',
  weddingPlanPriceAmount: '',
  autoApproveSubscriptions: true,
  defaultTrialDays: 14,
  platformInstapay: '',
  platformVodafoneCash: '',
  platformBankak: '',
  platformWhatsapp: '',
  updatedAt: '',
};

export default function PlatformSettingsPanel() {
  const [value, setValue] = useState(blank);
  const [initial, setInitial] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function request(method: 'GET' | 'PUT', body?: Settings) {
    return superadminFetch<Settings>('/api/superadmin/settings', {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  useEffect(() => {
    void request('GET')
      .then((data) => {
        setValue(data);
        setInitial(data);
      })
      .catch((error) => {
        if ((error instanceof AdminRequestError && error.status === 401) || isAdminSessionExpired(error)) {
          location.replace('/superadmin/login');
          return;
        }
        setMessage(error instanceof Error ? error.message : 'Settings request failed.');
      });
  }, []);

  function set<K extends keyof Settings>(key: K, v: Settings[K]) {
    setValue((x) => ({ ...x, [key]: v }));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const saved = await request('PUT', value);
      setValue(saved);
      setInitial(saved);
      notifyZahyaLiveSync(['platform_settings', 'providers']);
      setMessage('Platform settings saved and live across Zahya immediately.');
    } catch (error) {
      if ((error instanceof AdminRequestError && error.status === 401) || isAdminSessionExpired(error)) {
        location.replace('/superadmin/login');
        return;
      }
      setMessage(error instanceof Error ? error.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  const fields: [keyof Settings, string][] = [
    ['monthlyPriceText', 'Monthly display label (e.g. 1,500 EGP / month)'],
    ['monthlyPriceAmount', 'Monthly numeric amount (e.g. 1500)'],
    ['annualPriceText', 'Yearly display label (e.g. 10,000 EGP / year)'],
    ['annualPriceAmount', 'Yearly numeric amount (e.g. 10000)'],
    ['annualBadgeText', 'Yearly savings badge (e.g. Save 44%)'],
    ['weddingPlanPriceText', 'Wedding add-on display label (e.g. +299 EGP / month)'],
    ['weddingPlanPriceAmount', 'Wedding add-on numeric amount (e.g. 299)'],
    ['platformInstapay', 'InstaPay handle'],
    ['platformVodafoneCash', 'Vodafone Cash'],
    ['platformBankak', 'Bankak'],
    ['platformWhatsapp', 'Platform WhatsApp support'],
  ];

  return (
    <section className="rounded-3xl bg-white p-6">
      <h2 className="font-display text-3xl">Platform Pricing &amp; Settings</h2>
      <p className="mt-1 text-sm text-stone-600">Changes are loaded by signup and Billing &amp; Plan without redeployment.</p>
      <form onSubmit={save} className="mt-5 grid gap-4 sm:grid-cols-2">
        {fields.map(([key, label]) => (
          <label key={key} className="grid gap-1 text-sm font-semibold">
            {label}
            <input value={String(value[key])} onChange={(e) => set(key, e.target.value)} className="rounded-xl border p-3 font-normal" />
          </label>
        ))}
        <label className="grid gap-1 text-sm font-semibold">
          Default free trial days
          <input type="number" min={1} max={90} value={value.defaultTrialDays} onChange={(e) => set('defaultTrialDays', Number(e.target.value))} className="rounded-xl border p-3 font-normal" />
        </label>
        <label className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-3 text-sm font-semibold sm:col-span-2">
          <input
            type="checkbox"
            checked={value.autoApproveSubscriptions !== false}
            onChange={(e) => set('autoApproveSubscriptions', e.target.checked)}
            className="h-4 w-4 accent-stone-900"
          />
          <span>
            Auto-approve valid platform &amp; Wedding Plan receipts with AI (manual approval &amp; override remain available in Superadmin)
          </span>
        </label>
        <div className="flex gap-3 sm:col-span-2">
          <button disabled={busy} className="rounded-full bg-[#1C1917] px-5 py-3 font-semibold text-white">{busy ? 'Saving…' : 'Save Settings'}</button>
          <button type="button" onClick={() => { setValue(initial); setMessage('Unsaved changes reset.'); }} className="rounded-full border px-5 py-3 font-semibold">Reset</button>
        </div>
      </form>
      {message && <p role="status" className="mt-4 text-sm">{message}</p>}
    </section>
  );
}
