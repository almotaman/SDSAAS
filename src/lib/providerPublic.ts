import type { Provider } from '@/types/booking';

export function sanitizePublicProvider(provider: Provider): Provider {
  const {
    ownerUserId: _ownerUserId,
    ownerEmail: _ownerEmail,
    telegramBotToken: _telegramBotToken,
    renewalReceiptUrl: _renewalReceiptUrl,
    renewalSubmittedAt: _renewalSubmittedAt,
    renewalPlan: _renewalPlan,
    autoApproveDeposits: _autoApproveDeposits,
    opsTelegramBotToken: _opsTelegramBotToken,
    opsTelegramBotUsername: _opsTelegramBotUsername,
    opsWebhookSecret: _opsWebhookSecret,
    opsOwnerTelegramUserId: _opsOwnerTelegramUserId,
    opsOwnerTelegramChatId: _opsOwnerTelegramChatId,
    opsOwnerLinkToken: _opsOwnerLinkToken,
    opsOwnerPasscodeHash: _opsOwnerPasscodeHash,
    opsOwnerUnlockedUntil: _opsOwnerUnlockedUntil,
    opsOwnerLockState: _opsOwnerLockState,
    ...publicProvider
  } = provider;
  return publicProvider;
}

export function sanitizeAdminProvider(provider: Provider): Provider & {
  hasOpsPasscode: boolean;
  hasOpsOwnerLinked: boolean;
  hasOpsBotConfigured: boolean;
} {
  const {
    opsWebhookSecret: _opsWebhookSecret,
    opsOwnerLinkToken: _opsOwnerLinkToken,
    opsOwnerPasscodeHash,
    opsOwnerUnlockedUntil: _opsOwnerUnlockedUntil,
    opsOwnerLockState: _opsOwnerLockState,
    ...safeProvider
  } = provider;
  return {
    ...safeProvider,
    opsTelegramBotToken: provider.opsTelegramBotToken ? '••••••••' : '',
    hasOpsPasscode: Boolean(opsOwnerPasscodeHash),
    hasOpsOwnerLinked: Boolean(provider.opsOwnerTelegramUserId && provider.opsOwnerTelegramChatId),
    hasOpsBotConfigured: Boolean(provider.opsTelegramBotToken && provider.opsTelegramBotUsername),
  };
}
