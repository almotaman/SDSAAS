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
    ...publicProvider
  } = provider;
  return publicProvider;
}
