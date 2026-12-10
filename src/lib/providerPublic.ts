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
    instagramAccountId: _instagramAccountId,
    instagramUsername: _instagramUsername,
    instagramAccessToken: _instagramAccessToken,
    instagramTokenExpiresAt: _instagramTokenExpiresAt,
    ...publicProvider
  } = provider;
  return publicProvider;
}

export function sanitizeAdminProvider(provider: Provider): Provider & {
  hasCustomerBotConfigured: boolean;
  hasOpsPasscode: boolean;
  hasOpsOwnerLinked: boolean;
  hasOpsBotConfigured: boolean;
  hasInstagramConnected: boolean;
} {
  const {
    telegramBotToken,
    opsTelegramBotToken,
    opsWebhookSecret: _opsWebhookSecret,
    opsOwnerLinkToken: _opsOwnerLinkToken,
    opsOwnerPasscodeHash,
    opsOwnerUnlockedUntil: _opsOwnerUnlockedUntil,
    opsOwnerLockState: _opsOwnerLockState,
    instagramAccessToken,
    ...safeProvider
  } = provider;
  return {
    ...safeProvider,
    telegramBotToken: telegramBotToken ? '••••••••' : '',
    opsTelegramBotToken: opsTelegramBotToken ? '••••••••' : '',
    hasCustomerBotConfigured: Boolean(telegramBotToken && provider.telegramBotUsername),
    hasOpsPasscode: Boolean(opsOwnerPasscodeHash),
    hasOpsOwnerLinked: Boolean(provider.opsOwnerTelegramUserId && provider.opsOwnerTelegramChatId),
    hasOpsBotConfigured: Boolean(opsTelegramBotToken && provider.opsTelegramBotUsername),
    hasInstagramConnected: Boolean(provider.instagramAccountId && instagramAccessToken),
  };
}

export function sanitizeSuperadminProvider(provider: Provider): Provider & {
  hasCustomerBotConfigured: boolean;
  hasOpsPasscode: boolean;
  hasOpsOwnerLinked: boolean;
  hasOpsBotConfigured: boolean;
  hasInstagramConnected: boolean;
} {
  const {
    telegramBotToken,
    opsTelegramBotToken,
    opsWebhookSecret: _opsWebhookSecret,
    opsOwnerLinkToken: _opsOwnerLinkToken,
    opsOwnerPasscodeHash,
    opsOwnerUnlockedUntil: _opsOwnerUnlockedUntil,
    opsOwnerLockState: _opsOwnerLockState,
    instagramAccessToken,
    ...safeProvider
  } = provider;
  return {
    ...safeProvider,
    telegramBotToken: '',
    opsTelegramBotToken: '',
    hasCustomerBotConfigured: Boolean(telegramBotToken && provider.telegramBotUsername),
    hasOpsPasscode: Boolean(opsOwnerPasscodeHash),
    hasOpsOwnerLinked: Boolean(provider.opsOwnerTelegramUserId && provider.opsOwnerTelegramChatId),
    hasOpsBotConfigured: Boolean(opsTelegramBotToken && provider.opsTelegramBotUsername),
    hasInstagramConnected: Boolean(provider.instagramAccountId && instagramAccessToken),
  };
}
