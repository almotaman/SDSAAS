'use client';

import { Check, Copy, ExternalLink, KeyRound, ShieldCheck, Unlink } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Provider } from '@/types/booking';
import { adminFetch } from '@/lib/adminClient';

type AdminProviderWithOpsFlags = Provider & {
  hasOpsPasscode?: boolean;
  hasOpsOwnerLinked?: boolean;
  hasOpsBotConfigured?: boolean;
};

export default function AdminTelegramBotSettings({
  provider,
  onUpdated,
}: {
  provider: AdminProviderWithOpsFlags;
  onUpdated: (provider: Provider) => void;
}) {
  // Client-facing customer booking bot state
  const [token, setToken] = useState(provider.telegramBotToken ?? '');
  const [username, setUsername] = useState(provider.telegramBotUsername ?? '');
  const [autoApprove, setAutoApprove] = useState(provider.autoApproveDeposits ?? false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  // Dedicated Ops Bot state (owner & staff management)
  const [opsToken, setOpsToken] = useState('');
  const [opsUsername, setOpsUsername] = useState(provider.opsTelegramBotUsername ?? '');
  const [opsPasscode, setOpsPasscode] = useState('');
  const [opsBusy, setOpsBusy] = useState(false);
  const [opsMessage, setOpsMessage] = useState('');
  const [opsWebhookUrl, setOpsWebhookUrl] = useState('');
  const [ownerLinkUrl, setOwnerLinkUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    setToken(provider.telegramBotToken ?? '');
    setUsername(provider.telegramBotUsername ?? '');
    setAutoApprove(provider.autoApproveDeposits ?? false);
    setOpsUsername(provider.opsTelegramBotUsername ?? '');
  }, [
    provider.telegramBotToken,
    provider.telegramBotUsername,
    provider.autoApproveDeposits,
    provider.opsTelegramBotUsername,
  ]);

  function copyText(key: string, value: string) {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? '' : current)), 1800);
    });
  }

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

  async function saveOpsBot() {
    setOpsBusy(true);
    setOpsMessage('');
    try {
      const result = await adminFetch<{ provider: AdminProviderWithOpsFlags; webhookUrl?: string; miniAppUrl?: string }>(
        '/api/admin/ops-bot',
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_bot',
            opsTelegramBotToken: opsToken.trim(),
            opsTelegramBotUsername: opsUsername.trim(),
          }),
        },
      );
      onUpdated(result.provider);
      setOpsToken('');
      setOpsWebhookUrl(result.webhookUrl ?? '');
      setOpsMessage(`Ops Bot @${result.provider.opsTelegramBotUsername} connected with webhook and Ops Mini App menu.`);
    } catch (error) {
      setOpsMessage(error instanceof Error ? error.message : 'Could not connect Ops Bot.');
    } finally {
      setOpsBusy(false);
    }
  }

  async function saveOwnerPasscode() {
    setOpsBusy(true);
    setOpsMessage('');
    try {
      const result = await adminFetch<{ provider: AdminProviderWithOpsFlags }>('/api/admin/ops-bot', {
        method: 'POST',
        body: JSON.stringify({ action: 'set_passcode', passcode: opsPasscode.trim() }),
      });
      onUpdated(result.provider);
      setOpsPasscode('');
      setOpsMessage('Owner Ops Passcode updated (stored securely hashed). Active Telegram Ops sessions must re-unlock.');
    } catch (error) {
      setOpsMessage(error instanceof Error ? error.message : 'Could not update passcode.');
    } finally {
      setOpsBusy(false);
    }
  }

  async function generateOwnerLink() {
    setOpsBusy(true);
    setOpsMessage('');
    try {
      const result = await adminFetch<{ provider: AdminProviderWithOpsFlags; linkUrl: string }>('/api/admin/ops-bot', {
        method: 'POST',
        body: JSON.stringify({ action: 'create_owner_link' }),
      });
      onUpdated(result.provider);
      setOwnerLinkUrl(result.linkUrl);
      setOpsMessage('One-time Connect Owner Telegram link generated below.');
    } catch (error) {
      setOpsMessage(error instanceof Error ? error.message : 'Could not create owner link.');
    } finally {
      setOpsBusy(false);
    }
  }

  async function unlinkOwner() {
    setOpsBusy(true);
    setOpsMessage('');
    try {
      const result = await adminFetch<{ provider: AdminProviderWithOpsFlags }>('/api/admin/ops-bot', {
        method: 'POST',
        body: JSON.stringify({ action: 'unlink_owner' }),
      });
      onUpdated(result.provider);
      setOwnerLinkUrl('');
      setOpsMessage('Owner Telegram disconnected from Ops Bot.');
    } catch (error) {
      setOpsMessage(error instanceof Error ? error.message : 'Could not unlink owner Telegram.');
    } finally {
      setOpsBusy(false);
    }
  }

  const opsConfigured = Boolean(provider.hasOpsBotConfigured || provider.opsTelegramBotUsername);
  const opsPasscodeReady = Boolean(provider.hasOpsPasscode);
  const ownerLinked = Boolean(provider.hasOpsOwnerLinked);

  return (
    <div className="space-y-6">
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

      {/* Dedicated Per-Salon Ops Bot & Passcode Guard */}
      <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-2xl">
              <ShieldCheck size={22} className="text-emerald-700" /> Dedicated Salon Ops Bot & QR Mini App
            </h3>
            <p className="mt-1 text-sm text-stone-600">
              Separate private Telegram bot for you and your staff (<code>/tg/ops/{provider.slug}</code>), protected by role passcodes.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
            <span className={`rounded-full px-3 py-1 ${opsConfigured ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'}`}>
              {opsConfigured ? `Bot: @${provider.opsTelegramBotUsername}` : 'Ops Bot Not Set'}
            </span>
            <span className={`rounded-full px-3 py-1 ${opsPasscodeReady ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
              {opsPasscodeReady ? 'Owner Passcode Set' : 'Passcode Needed'}
            </span>
            <span className={`rounded-full px-3 py-1 ${ownerLinked ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'}`}>
              {ownerLinked ? 'Owner Linked' : 'Owner Not Linked'}
            </span>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-bold">
            Ops Bot Token (@BotFather)
            <input
              type="password"
              autoComplete="new-password"
              value={opsToken}
              onChange={(event) => setOpsToken(event.target.value)}
              maxLength={255}
              className="field-input mt-2"
              placeholder={opsConfigured ? 'Token saved (paste new token to rotate)' : '789012:XYZ…'}
            />
          </label>
          <label className="text-sm font-bold">
            Ops Bot Username
            <input
              value={opsUsername}
              onChange={(event) => setOpsUsername(event.target.value.replace(/^@/, ''))}
              maxLength={128}
              className="field-input mt-2"
              placeholder="YourStudioOpsBot"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={opsBusy || !opsToken.trim()}
          onClick={() => void saveOpsBot()}
          className="primary-button mt-4 min-h-11 bg-ink px-5 disabled:opacity-50"
        >
          {opsBusy ? 'Saving Ops Bot…' : 'Save & Connect Ops Bot'}
        </button>

        {/* Owner Ops Passcode */}
        <div className="mt-6 rounded-2xl bg-stone-50 p-4">
          <p className="flex items-center gap-2 text-sm font-bold">
            <KeyRound size={16} /> Owner Ops Passcode (4–12 letters/numbers)
          </p>
          <p className="mt-1 text-xs text-stone-600">
            Required inside the Ops Bot chat and Ops Mini App before viewing receipts, revenue, or bookings. Stored salted with scrypt.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="password"
              value={opsPasscode}
              onChange={(event) => setOpsPasscode(event.target.value)}
              maxLength={12}
              placeholder={opsPasscodeReady ? 'Enter new passcode to rotate' : 'e.g. 4829'}
              className="field-input min-w-44 flex-1 bg-white"
            />
            <button
              type="button"
              disabled={opsBusy || opsPasscode.trim().length < 4}
              onClick={() => void saveOwnerPasscode()}
              className="rounded-full bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {opsPasscodeReady ? 'Rotate Owner Passcode' : 'Set Owner Passcode'}
            </button>
          </div>
        </div>

        {/* One-time Owner Deep Link */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={opsBusy || !opsConfigured || !opsPasscodeReady}
            onClick={() => void generateOwnerLink()}
            className="primary-button min-h-11 bg-[var(--accent)] px-5 text-xs disabled:opacity-50"
          >
            {ownerLinked ? 'Generate New Owner Link' : 'Connect Owner Telegram'}
          </button>
          {ownerLinked && (
            <button
              type="button"
              disabled={opsBusy}
              onClick={() => void unlinkOwner()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rose-200 px-4 text-xs font-bold text-rose-800 hover:bg-rose-50"
            >
              <Unlink size={14} /> Disconnect Owner
            </button>
          )}
        </div>

        {ownerLinkUrl && (
          <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
            <p className="font-bold text-emerald-950">Single-use Connect Owner Telegram link:</p>
            <p className="mt-1 break-all font-mono text-emerald-900">{ownerLinkUrl}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText('ownerLink', ownerLinkUrl)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 font-semibold text-stone-800 shadow-sm"
              >
                {copiedKey === 'ownerLink' ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === 'ownerLink' ? 'Copied!' : 'Copy Link'}
              </button>
              <a
                href={ownerLinkUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1.5 font-semibold text-white"
              >
                Open in Telegram <ExternalLink size={12} />
              </a>
            </div>
          </div>
        )}

        {opsMessage && <p role="status" className="mt-3 text-sm font-medium text-stone-700">{opsMessage}</p>}
        {opsWebhookUrl && (
          <p className="mt-2 break-all text-xs text-stone-500">
            Ops webhook: <code>{opsWebhookUrl}</code>
          </p>
        )}
      </section>
    </div>
  );
}
