'use client';

import { useEffect, useState } from 'react';
import type { Provider } from '@/types/booking';
import { adminFetch } from '@/lib/adminClient';

export default function AdminTelegramBotSettings({
  provider,
  onUpdated,
}: {
  provider: Provider;
  onUpdated: (provider: Provider) => void;
}) {
  const [autoApprove, setAutoApprove] = useState(provider.autoApproveDeposits ?? false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setAutoApprove(provider.autoApproveDeposits ?? false);
  }, [provider.autoApproveDeposits]);

  async function saveAutoApproveSetting() {
    setBusy(true);
    setMessage('');
    try {
      const result = await adminFetch<{ provider: Provider }>('/api/admin/provider', {
        method: 'PATCH',
        body: JSON.stringify({
          autoApproveDeposits: autoApprove,
        }),
      });
      onUpdated(result.provider);
      setMessage(
        result.provider.autoApproveDeposits
          ? 'AI Auto-Approve Valid Deposits enabled.'
          : 'AI Auto-Approve Valid Deposits disabled (manual review required).',
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update deposit approval setting.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-2xl">AI Deposit Verification</h3>
        <div className="flex flex-wrap items-center gap-2">
          {(provider as Provider & { hasWhatsAppConnected?: boolean }).hasWhatsAppConnected && (
            <span className="rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900">
              WhatsApp Bot: {provider.whatsappDisplayNumber || 'Connected'}
            </span>
          )}
          {provider.telegramBotUsername && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
              Customer Bot: @{provider.telegramBotUsername}
            </span>
          )}
        </div>
      </div>
      <p className="mt-1 text-sm text-stone-600">
        Control whether high-confidence deposit receipts are confirmed automatically. Telegram bot setup is managed by platform onboarding.
      </p>
      <label className="mt-5 flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-amber-50 p-4 text-sm font-semibold">
        <span>
          <span className="block">AI Auto-Approve Valid Deposits</span>
          <span className="mt-1 block text-xs font-normal text-stone-600">
            Only receipts that pass every high-confidence check are confirmed automatically.
          </span>
        </span>
        <input
          type="checkbox"
          checked={autoApprove}
          onChange={(event) => setAutoApprove(event.target.checked)}
          className="h-6 w-6 accent-emerald-600"
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => void saveAutoApproveSetting()}
        className="primary-button mt-5 min-h-11 bg-ink px-5 disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Save Auto-Approve Setting'}
      </button>
      {message && <p role="status" className="mt-3 text-sm text-stone-700">{message}</p>}
    </section>
  );
}
