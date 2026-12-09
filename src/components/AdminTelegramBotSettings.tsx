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
  // Client-facing customer booking bot state
  const [token, setToken] = useState(provider.telegramBotToken ?? '');
  const [username, setUsername] = useState(provider.telegramBotUsername ?? '');
  const [autoApprove, setAutoApprove] = useState(provider.autoApproveDeposits ?? false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  useEffect(() => {
    setToken(provider.telegramBotToken ?? '');
    setUsername(provider.telegramBotUsername ?? '');
    setAutoApprove(provider.autoApproveDeposits ?? false);
  }, [
    provider.telegramBotToken,
    provider.telegramBotUsername,
    provider.autoApproveDeposits,
  ]);

  async function saveCustomerBot() {
    setBusy(true);
    setMessage('');
    try {
      const result = await adminFetch<{ provider: Provider; webhookUrl?: string }>('/api/admin/provider', {
        method: 'PATCH',
        body: JSON.stringify({
          telegramBotToken: token.trim(),
          telegramBotUsername: username.trim(),
          autoApproveDeposits: autoApprove,
        }),
      });
      onUpdated(result.provider);
      setWebhookUrl(result.webhookUrl ?? '');
      setMessage('Customer booking bot connected and webhook registered successfully.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not connect this bot.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm sm:p-7">
      <h3 className="font-display text-2xl">Customer Telegram Bot & AI Auto-Approval</h3>
      <p className="mt-1 text-sm text-stone-600">
        Connect your customer-facing Telegram bot for booking & receipt screenshots. Bot credentials stay server-side.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-bold">
          Customer Bot Token
          <input
            type="password"
            autoComplete="new-password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            maxLength={255}
            className="field-input mt-2"
            placeholder="123456:ABC…"
          />
        </label>
        <label className="text-sm font-bold">
          Customer Bot Username
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value.replace(/^@/, ''))}
            maxLength={128}
            className="field-input mt-2"
            placeholder="YourStudioBot"
          />
        </label>
      </div>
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
        disabled={busy || !token.trim()}
        onClick={() => void saveCustomerBot()}
        className="primary-button mt-5 min-h-11 bg-ink px-5 disabled:opacity-50"
      >
        {busy ? 'Connecting…' : 'Save & Connect Customer Bot'}
      </button>
      {message && <p role="status" className="mt-3 text-sm text-stone-700">{message}</p>}
      {webhookUrl && <p className="mt-2 break-all text-xs text-stone-600">Registered webhook: <code>{webhookUrl}</code></p>}
    </section>
  );
}
