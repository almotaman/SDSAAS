'use client';

import { Bot, Check, Copy, ExternalLink, KeyRound, MessageCircle, ShieldCheck, Unlink, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AdminRequestError, isAdminSessionExpired } from '@/lib/adminClient';
import { superadminFetch } from '@/lib/superadminClient';
import type { Provider } from '@/types/booking';

export type SuperadminProviderRow = Provider & {
  hasCustomerBotConfigured?: boolean;
  hasOpsBotConfigured?: boolean;
  hasOpsPasscode?: boolean;
  hasOpsOwnerLinked?: boolean;
  hasWhatsAppConnected?: boolean;
};

export default function ProviderBotsDrawer({
  provider,
  onUpdated,
  onClose,
}: {
  provider: SuperadminProviderRow;
  onUpdated: (provider: SuperadminProviderRow) => void;
  onClose: () => void;
}) {
  const [customerToken, setCustomerToken] = useState('');
  const [customerUsername, setCustomerUsername] = useState(provider.telegramBotUsername ?? '');
  const [autoApprove, setAutoApprove] = useState(provider.autoApproveDeposits ?? false);

  const [opsToken, setOpsToken] = useState('');
  const [opsUsername, setOpsUsername] = useState(provider.opsTelegramBotUsername ?? '');
  const [ownerPasscode, setOwnerPasscode] = useState('');
  const [ownerLinkUrl, setOwnerLinkUrl] = useState('');
  const [waPhoneNumberId, setWaPhoneNumberId] = useState(provider.whatsappPhoneNumberId ?? '');
  const [waBusinessId, setWaBusinessId] = useState(provider.whatsappBusinessAccountId ?? '');
  const [waAccessToken, setWaAccessToken] = useState('');

  const [busy, setBusy] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    setCustomerUsername(provider.telegramBotUsername ?? '');
    setAutoApprove(provider.autoApproveDeposits ?? false);
    setOpsUsername(provider.opsTelegramBotUsername ?? '');
    setWaPhoneNumberId(provider.whatsappPhoneNumberId ?? '');
    setWaBusinessId(provider.whatsappBusinessAccountId ?? '');
  }, [
    provider.$id,
    provider.telegramBotUsername,
    provider.autoApproveDeposits,
    provider.opsTelegramBotUsername,
    provider.whatsappPhoneNumberId,
    provider.whatsappBusinessAccountId,
  ]);

  function copyText(key: string, value: string) {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? '' : c)), 1800);
    });
  }

  async function runAction<T extends { provider?: SuperadminProviderRow }>(
    actionKey: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ): Promise<T | null> {
    setBusy(actionKey);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const result = await superadminFetch<T>(
        `/api/superadmin/providers/${encodeURIComponent(provider.$id)}/bots`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      if (result.provider) onUpdated(result.provider);
      setStatusMessage(successMsg);
      return result;
    } catch (err) {
      if ((err instanceof AdminRequestError && err.status === 401) || isAdminSessionExpired(err)) {
        location.replace('/superadmin/login');
        return null;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Provisioning failed.');
      return null;
    } finally {
      setBusy('');
    }
  }

  async function saveCustomerBot() {
    const res = await runAction<{ provider?: SuperadminProviderRow }>(
      'customer_bot',
      {
        action: 'save_customer_bot',
        telegramBotToken: customerToken.trim(),
        telegramBotUsername: customerUsername.trim(),
        autoApproveDeposits: autoApprove,
      },
      'Customer Booking Bot connected (webhook + Menu Button registered).',
    );
    if (res) setCustomerToken('');
  }

  async function saveOpsBot() {
    const res = await runAction<{ provider?: SuperadminProviderRow }>(
      'ops_bot',
      {
        action: 'save_ops_bot',
        opsTelegramBotToken: opsToken.trim(),
        opsTelegramBotUsername: opsUsername.trim(),
      },
      'Dedicated Ops Bot connected (webhook + /tg/ops Menu Button registered).',
    );
    if (res) setOpsToken('');
  }

  async function saveOwnerPasscode() {
    const res = await runAction<{ provider?: SuperadminProviderRow }>(
      'passcode',
      {
        action: 'set_owner_passcode',
        passcode: ownerPasscode.trim(),
      },
      'Initial Owner Ops Passcode hashed and saved securely.',
    );
    if (res) setOwnerPasscode('');
  }

  async function generateOwnerLink() {
    const res = await runAction<{ provider?: SuperadminProviderRow; linkUrl?: string }>(
      'link',
      { action: 'create_owner_link' },
      'Single-use Connect Owner Telegram link generated below.',
    );
    if (res?.linkUrl) setOwnerLinkUrl(res.linkUrl);
  }

  async function unlinkOwner() {
    const res = await runAction<{ provider?: SuperadminProviderRow }>(
      'unlink',
      { action: 'unlink_owner' },
      'Owner Telegram unbound from Ops Bot.',
    );
    if (res) setOwnerLinkUrl('');
  }

  async function saveWhatsAppCloud() {
    const res = await runAction<{
      provider?: SuperadminProviderRow;
      displayPhoneNumber?: string;
    }>(
      'whatsapp_cloud',
      {
        action: 'save_whatsapp_cloud',
        whatsappPhoneNumberId: waPhoneNumberId.trim(),
        whatsappBusinessAccountId: waBusinessId.trim(),
        whatsappAccessToken: waAccessToken.trim(),
      },
      'WhatsApp Cloud API verified and connected.',
    );
    if (res) setWaAccessToken('');
  }

  async function disconnectWhatsAppCloud() {
    const res = await runAction<{ provider?: SuperadminProviderRow }>(
      'disconnect_wa',
      { action: 'disconnect_whatsapp_cloud' },
      'WhatsApp Cloud API disconnected.',
    );
    if (res) {
      setWaPhoneNumberId('');
      setWaBusinessId('');
      setWaAccessToken('');
    }
  }

  const origin = 'https://www.zahya.tech';
  const storefrontUrl = `${origin}/${encodeURIComponent(provider.slug)}`;
  const customerMiniAppUrl = `${origin}/tg/${encodeURIComponent(provider.slug)}`;
  const customerBotUrl = provider.telegramBotUsername
    ? `https://t.me/${encodeURIComponent(provider.telegramBotUsername)}`
    : '';
  const opsBotUrl = provider.opsTelegramBotUsername
    ? `https://t.me/${encodeURIComponent(provider.opsTelegramBotUsername)}`
    : '';

  const handoffSummary = [
    `Zahya Launch Handoff — ${provider.name}`,
    `Storefront URL: ${storefrontUrl}`,
    `Client Mini App URL: ${customerMiniAppUrl}`,
    customerBotUrl ? `Customer Booking Bot: ${customerBotUrl}` : 'Customer Booking Bot: Not configured',
    opsBotUrl ? `Dedicated Ops Bot: ${opsBotUrl}` : 'Dedicated Ops Bot: Not configured',
    ownerLinkUrl ? `Owner Onboarding Link (one-time): ${ownerLinkUrl}` : '',
    '',
    'أهلاً! كل روابط الصالون جاهزة. افتح رابط المالك في تيليجرام وأدخل رمز المرور الذي أرسلناه لك في رسالة منفصلة.',
  ]
    .filter(Boolean)
    .join('\n');

  const customerConfigured = Boolean(provider.hasCustomerBotConfigured || provider.telegramBotUsername);
  const opsConfigured = Boolean(provider.hasOpsBotConfigured || provider.opsTelegramBotUsername);
  const passcodeReady = Boolean(provider.hasOpsPasscode);
  const ownerLinked = Boolean(provider.hasOpsOwnerLinked);
  const waConfigured = Boolean(provider.hasWhatsAppConnected && provider.whatsappPhoneNumberId);
  const waWebhookUrl = `${origin}/api/whatsapp/webhook`;

  return (
    <div
      className="fixed inset-0 z-[95] flex justify-end bg-black/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Telegram Bots & Ops Provisioning for ${provider.name}`}
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-xl flex-col overflow-hidden bg-[#f5f2ee] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-stone-200 bg-white px-5 py-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.16em] text-stone-500">
              White-Glove Onboarding
            </p>
            <h2 className="mt-1 font-display text-2xl text-stone-900">{provider.name}</h2>
            <p className="text-xs text-stone-500">Slug: <code>/{provider.slug}</code></p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-full p-2 text-stone-600 hover:bg-stone-100"
          >
            <X size={20} />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {errorMessage && (
            <p role="alert" className="rounded-2xl bg-rose-100 p-3 text-xs font-semibold text-rose-900">
              {errorMessage}
            </p>
          )}
          {statusMessage && (
            <p role="status" className="rounded-2xl bg-emerald-100 p-3 text-xs font-semibold text-emerald-900">
              {statusMessage}
            </p>
          )}

          {/* 1. Customer Booking Bot */}
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Bot size={17} /> 1. Customer Booking Bot
              </h3>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                customerConfigured ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'
              }`}>
                {customerConfigured ? `@${provider.telegramBotUsername}` : 'Not Connected'}
              </span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-stone-700">
                Customer Bot Token
                <input
                  type="password"
                  autoComplete="new-password"
                  value={customerToken}
                  onChange={(e) => setCustomerToken(e.target.value)}
                  maxLength={255}
                  placeholder={customerConfigured ? 'Saved (paste new token to rotate)' : '123456:ABC...'}
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </label>
              <label className="text-xs font-bold text-stone-700">
                Bot Username (optional)
                <input
                  value={customerUsername}
                  onChange={(e) => setCustomerUsername(e.target.value.replace(/^@/, ''))}
                  maxLength={128}
                  placeholder="Auto-detected via getMe"
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </label>
            </div>
            <label className="mt-3 flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-amber-50 p-3 text-xs font-semibold">
              <span>AI Auto-Approve Valid Receipts</span>
              <input
                type="checkbox"
                checked={autoApprove}
                onChange={(e) => setAutoApprove(e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
            </label>
            <button
              type="button"
              disabled={Boolean(busy) || !customerToken.trim()}
              onClick={() => void saveCustomerBot()}
              className="mt-3 rounded-full bg-[#1C1917] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              {busy === 'customer_bot' ? 'Connecting…' : 'Save & Connect Customer Bot'}
            </button>
          </section>

          {/* 2. Dedicated Ops Bot */}
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <ShieldCheck size={17} className="text-emerald-700" /> 2. Dedicated Salon Ops Bot
              </h3>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                opsConfigured ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'
              }`}>
                {opsConfigured ? `@${provider.opsTelegramBotUsername}` : 'Not Connected'}
              </span>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Registers webhook with high-entropy secret and Menu Button pointing to <code>/tg/ops/{provider.slug}</code>.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-stone-700">
                Ops Bot Token
                <input
                  type="password"
                  autoComplete="new-password"
                  value={opsToken}
                  onChange={(e) => setOpsToken(e.target.value)}
                  maxLength={255}
                  placeholder={opsConfigured ? 'Saved (paste new token to rotate)' : '789012:XYZ...'}
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </label>
              <label className="text-xs font-bold text-stone-700">
                Ops Username (optional)
                <input
                  value={opsUsername}
                  onChange={(e) => setOpsUsername(e.target.value.replace(/^@/, ''))}
                  maxLength={128}
                  placeholder="Auto-detected via getMe"
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </label>
            </div>
            <button
              type="button"
              disabled={Boolean(busy) || !opsToken.trim()}
              onClick={() => void saveOpsBot()}
              className="mt-3 rounded-full bg-[#1C1917] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              {busy === 'ops_bot' ? 'Connecting…' : 'Save & Connect Ops Bot'}
            </button>
          </section>

          {/* 3. Initial Owner Ops Passcode & Link */}
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <KeyRound size={17} /> 3. Owner Passcode & Telegram Link
              </h3>
              <div className="flex gap-1.5 text-[11px] font-bold">
                <span className={`rounded-full px-2.5 py-0.5 ${passcodeReady ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                  {passcodeReady ? 'Passcode Set' : 'Passcode Needed'}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 ${ownerLinked ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'}`}>
                  {ownerLinked ? 'Owner Linked' : 'Not Linked'}
                </span>
              </div>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Set an initial passcode (hashed with salted scrypt), then generate a one-time onboarding link for the owner.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="password"
                maxLength={16}
                value={ownerPasscode}
                onChange={(e) => setOwnerPasscode(e.target.value)}
                placeholder={passcodeReady ? 'Enter new passcode to reset (4-16)' : 'Initial passcode (4-16)'}
                className="min-w-44 flex-1 rounded-xl border border-stone-300 p-2.5 text-xs"
              />
              <button
                type="button"
                disabled={Boolean(busy) || ownerPasscode.trim().length < 4}
                onClick={() => void saveOwnerPasscode()}
                className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {passcodeReady ? 'Reset Passcode' : 'Set Initial Passcode'}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busy) || !opsConfigured || !passcodeReady}
                onClick={() => void generateOwnerLink()}
                className="rounded-full bg-blue-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {ownerLinked ? 'Generate New Owner Link' : 'Connect Owner Telegram'}
              </button>
              {ownerLinked && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void unlinkOwner()}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-50"
                >
                  <Unlink size={12} /> Disconnect Owner
                </button>
              )}
            </div>

            {ownerLinkUrl && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs">
                <p className="font-bold text-emerald-950">One-time Owner Onboarding Link:</p>
                <p className="mt-1 break-all font-mono text-emerald-900">{ownerLinkUrl}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText('ownerLink', ownerLinkUrl)}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold text-stone-800 shadow-sm"
                  >
                    {copiedKey === 'ownerLink' ? <Check size={12} /> : <Copy size={12} />}
                    {copiedKey === 'ownerLink' ? 'Copied!' : 'Copy Link'}
                  </button>
                  <a
                    href={ownerLinkUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1 font-semibold text-white"
                  >
                    Open Telegram <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* 5. WhatsApp Cloud API Bot (Meta Test / Live Number) */}
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <MessageCircle size={17} className="text-emerald-700" /> 5. WhatsApp Cloud API Bot
              </h3>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                waConfigured ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'
              }`}>
                {waConfigured
                  ? provider.whatsappDisplayNumber || `ID: ${provider.whatsappPhoneNumberId}`
                  : 'Not Connected'}
              </span>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Works with Meta&apos;s Test WhatsApp Number (temporary 24h token) or a live permanent System User token.
            </p>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2 text-[11px]">
              <span className="truncate font-mono text-stone-700">Webhook: {waWebhookUrl}</span>
              <button
                type="button"
                onClick={() => copyText('waWebhook', waWebhookUrl)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 font-semibold text-stone-800 shadow-sm"
              >
                {copiedKey === 'waWebhook' ? <Check size={11} /> : <Copy size={11} />}
                {copiedKey === 'waWebhook' ? 'Copied' : 'Copy URL'}
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-stone-700">
                Phone Number ID
                <input
                  value={waPhoneNumberId}
                  onChange={(e) => setWaPhoneNumberId(e.target.value.replace(/[^\d]/g, ''))}
                  maxLength={64}
                  placeholder="e.g. 987654321012345"
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </label>
              <label className="text-xs font-bold text-stone-700">
                WABA ID (optional)
                <input
                  value={waBusinessId}
                  onChange={(e) => setWaBusinessId(e.target.value.replace(/[^\d]/g, ''))}
                  maxLength={64}
                  placeholder="WhatsApp Business Account ID"
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </label>
            </div>
            <label className="mt-3 block text-xs font-bold text-stone-700">
              Access Token (Temporary Test Token or System User Token)
              <input
                type="password"
                autoComplete="new-password"
                value={waAccessToken}
                onChange={(e) => setWaAccessToken(e.target.value)}
                maxLength={1024}
                placeholder={waConfigured ? 'Saved (paste refreshed token to update)' : 'EAAG...'}
                className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busy) || !waPhoneNumberId.trim() || !waAccessToken.trim()}
                onClick={() => void saveWhatsAppCloud()}
                className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {busy === 'whatsapp_cloud' ? 'Verifying…' : 'Verify & Save WhatsApp'}
              </button>
              {waConfigured && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void disconnectWhatsAppCloud()}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-50"
                >
                  <Unlink size={12} /> Disconnect
                </button>
              )}
            </div>
          </section>

          {/* 4. Launch Handoff Summary */}
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold">4. Launch Handoff Summary</h3>
              <button
                type="button"
                onClick={() => copyText('handoff', handoffSummary)}
                className="inline-flex items-center gap-1 rounded-full bg-[#1C1917] px-3 py-1.5 text-xs font-bold text-white"
              >
                {copiedKey === 'handoff' ? <Check size={12} /> : <Copy size={12} />}
                {copiedKey === 'handoff' ? 'Copied!' : 'Copy All'}
              </button>
            </div>
            <pre className="mt-2 whitespace-pre-wrap break-all rounded-xl bg-stone-50 p-3 font-mono text-[11px] leading-5 text-stone-700">
              {handoffSummary}
            </pre>
            <p className="mt-2 text-[11px] text-amber-800">
              Share the initial Owner Ops Passcode separately (e.g. direct WhatsApp) — it is never included in the handoff text.
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
}
