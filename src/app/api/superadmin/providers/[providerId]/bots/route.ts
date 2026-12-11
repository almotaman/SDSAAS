import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import {
  generateHighEntropyToken,
  hashOpsLinkToken,
  hashOpsPasscode,
  validateOpsPasscodeFormat,
} from '@/lib/opsPasscode';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { sanitizeSuperadminProvider } from '@/lib/providerPublic';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import {
  getTelegramBotInfo,
  setTelegramMenuButton,
  setTelegramWebhook,
} from '@/lib/telegram';
import {
  subscribeWhatsAppWabaWebhooks,
  verifyWhatsAppCloudCredentials,
} from '@/lib/whatsappCloudServer';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

function resolvePublicOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured?.startsWith('https://')) {
    return configured.replace(/\/+$/, '');
  }
  const reqOrigin = new URL(request.url).origin;
  if (reqOrigin.startsWith('https://')) return reqOrigin;
  return 'https://www.zahya.tech';
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerId: string }> },
) {
  const { providerId } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'superadmin-provider-bots',
    subject: providerId,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { services } = await requireSuperadmin(request);
    if (!isValidAppwriteId(providerId)) {
      return noStoreJson({ error: 'Invalid provider identifier.' }, 400);
    }

    let provider: Provider & Models.Row;
    try {
      provider = await services.tablesDB.getRow<Provider & Models.Row>(
        services.databaseId,
        'providers',
        providerId,
      );
    } catch {
      return noStoreJson({ error: 'Business not found.' }, 404);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const origin = resolvePublicOrigin(request);

    if (action === 'save_customer_bot') {
      const rawToken = typeof body.telegramBotToken === 'string' ? body.telegramBotToken.trim() : '';
      const rawUsername = typeof body.telegramBotUsername === 'string'
        ? body.telegramBotUsername.trim().replace(/^@/, '')
        : '';
      const autoApprove =
        typeof body.autoApproveDeposits === 'boolean' ? body.autoApproveDeposits : undefined;

      if (!rawToken || rawToken.length > 255) {
        return noStoreJson({ error: 'Enter a valid Customer Bot token from @BotFather.' }, 400);
      }

      let botUsername = rawUsername;
      try {
        const info = await getTelegramBotInfo(rawToken);
        if (info.username) botUsername = info.username;
      } catch {
        return noStoreJson(
          { error: 'Telegram rejected this Customer Bot token. Verify it in @BotFather.' },
          400,
        );
      }
      if (!botUsername || botUsername.length > 128) {
        return noStoreJson({ error: 'Could not determine the Customer Bot username.' }, 400);
      }

      const webhookUrl = `${origin}/api/telegram/webhook/${encodeURIComponent(provider.$id)}`;
      const menuUrl = `${origin}/tg/${encodeURIComponent(provider.slug)}`;
      try {
        await setTelegramWebhook(rawToken, webhookUrl, process.env.TELEGRAM_WEBHOOK_SECRET || undefined);
        await setTelegramMenuButton(rawToken, menuUrl, 'احجز موعد · Book Now');
      } catch {
        return noStoreJson(
          { error: 'Customer bot verified, but Telegram webhook or menu button registration failed.' },
          502,
        );
      }

      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          telegramBotToken: rawToken,
          telegramBotUsername: botUsername,
          ...(autoApprove !== undefined ? { autoApproveDeposits: autoApprove } : {}),
        },
      });
      revalidateProviderPublicCache(provider.slug);

      return noStoreJson({
        ok: true,
        provider: sanitizeSuperadminProvider(updated),
        webhookUrl,
        menuUrl,
        botLink: `https://t.me/${encodeURIComponent(botUsername)}`,
      });
    }

    if (action === 'save_ops_bot') {
      const rawToken = typeof body.opsTelegramBotToken === 'string' ? body.opsTelegramBotToken.trim() : '';
      const rawUsername = typeof body.opsTelegramBotUsername === 'string'
        ? body.opsTelegramBotUsername.trim().replace(/^@/, '')
        : '';

      if (!rawToken || rawToken.length > 255) {
        return noStoreJson({ error: 'Enter a valid Ops Bot token from @BotFather.' }, 400);
      }

      let botUsername = rawUsername;
      try {
        const info = await getTelegramBotInfo(rawToken);
        if (info.username) botUsername = info.username;
      } catch {
        return noStoreJson(
          { error: 'Telegram rejected this Ops Bot token. Verify it in @BotFather.' },
          400,
        );
      }
      if (!botUsername || botUsername.length > 128) {
        return noStoreJson({ error: 'Could not determine the Ops Bot username.' }, 400);
      }

      const opsWebhookSecret = generateHighEntropyToken(24);
      const webhookUrl = `${origin}/api/telegram/ops-webhook/${encodeURIComponent(provider.$id)}`;
      const menuUrl = `${origin}/tg/ops/${encodeURIComponent(provider.slug)}`;
      try {
        await setTelegramWebhook(rawToken, webhookUrl, opsWebhookSecret);
        await setTelegramMenuButton(rawToken, menuUrl, 'إدارة الصالون · Ops');
      } catch {
        return noStoreJson(
          { error: 'Ops bot verified, but Telegram webhook or menu button registration failed.' },
          502,
        );
      }

      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          opsTelegramBotToken: rawToken,
          opsTelegramBotUsername: botUsername,
          opsWebhookSecret,
        },
      });

      return noStoreJson({
        ok: true,
        provider: sanitizeSuperadminProvider(updated),
        webhookUrl,
        menuUrl,
        botLink: `https://t.me/${encodeURIComponent(botUsername)}`,
      });
    }

    if (action === 'set_owner_passcode') {
      const check = validateOpsPasscodeFormat(body.passcode);
      if (!check.ok) {
        return noStoreJson({ error: check.error }, 400);
      }
      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          opsOwnerPasscodeHash: hashOpsPasscode(check.passcode),
          opsOwnerUnlockedUntil: '',
          opsOwnerLockState: '',
        },
      });
      return noStoreJson({
        ok: true,
        provider: sanitizeSuperadminProvider(updated),
      });
    }

    if (action === 'create_owner_link') {
      if (!provider.opsTelegramBotToken || !provider.opsTelegramBotUsername) {
        return noStoreJson({ error: 'Save & connect the salon Ops Bot first.' }, 400);
      }
      if (!provider.opsOwnerPasscodeHash) {
        return noStoreJson({ error: 'Set an initial Owner Ops Passcode first.' }, 400);
      }
      const rawToken = generateHighEntropyToken(20);
      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: { opsOwnerLinkToken: hashOpsLinkToken(rawToken) },
      });
      const linkUrl = `https://t.me/${encodeURIComponent(provider.opsTelegramBotUsername)}?start=${encodeURIComponent(`link_${rawToken}`)}`;
      return noStoreJson({
        ok: true,
        linkUrl,
        provider: sanitizeSuperadminProvider(updated),
      });
    }

    if (action === 'unlink_owner') {
      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          opsOwnerTelegramUserId: '',
          opsOwnerTelegramChatId: '',
          opsOwnerLinkToken: '',
          opsOwnerUnlockedUntil: '',
          opsOwnerLockState: '',
        },
      });
      return noStoreJson({
        ok: true,
        provider: sanitizeSuperadminProvider(updated),
      });
    }

    if (action === 'save_whatsapp_cloud') {
      const phoneNumberId =
        typeof body.whatsappPhoneNumberId === 'string' ? body.whatsappPhoneNumberId.trim() : '';
      const wabaId =
        typeof body.whatsappBusinessAccountId === 'string'
          ? body.whatsappBusinessAccountId.trim()
          : '';
      const accessToken =
        typeof body.whatsappAccessToken === 'string' ? body.whatsappAccessToken.trim() : '';

      let verified: { phoneNumberId: string; displayPhoneNumber: string; verifiedName: string };
      try {
        verified = await verifyWhatsAppCloudCredentials({ phoneNumberId, accessToken });
      } catch (err) {
        return noStoreJson(
          { error: err instanceof Error ? err.message : 'Meta rejected WhatsApp Cloud credentials.' },
          400,
        );
      }

      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          whatsappPhoneNumberId: verified.phoneNumberId,
          whatsappBusinessAccountId: wabaId.slice(0, 64),
          whatsappDisplayNumber: verified.displayPhoneNumber.slice(0, 32),
          whatsappAccessToken: accessToken,
        },
      });
      const wabaSubscribed = wabaId
        ? await subscribeWhatsAppWabaWebhooks(wabaId, accessToken).catch(() => false)
        : false;
      revalidateProviderPublicCache(provider.slug);

      return noStoreJson({
        ok: true,
        provider: sanitizeSuperadminProvider(updated),
        webhookUrl: `${origin}/api/whatsapp/webhook`,
        displayPhoneNumber: verified.displayPhoneNumber,
        verifiedName: verified.verifiedName,
        wabaSubscribed,
      });
    }

    if (action === 'disconnect_whatsapp_cloud') {
      const updated = await services.tablesDB.updateRow<Provider & Models.Row>({
        databaseId: services.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          whatsappPhoneNumberId: '',
          whatsappBusinessAccountId: '',
          whatsappDisplayNumber: '',
          whatsappAccessToken: '',
        },
      });
      revalidateProviderPublicCache(provider.slug);

      return noStoreJson({
        ok: true,
        provider: sanitizeSuperadminProvider(updated),
      });
    }

    return noStoreJson({ error: 'Unknown bot provisioning action.' }, 400);
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message =
      status === 401
        ? 'Unauthorized.'
        : status === 403
          ? 'Forbidden'
          : error instanceof Error
            ? error.message
            : 'Could not update bot configuration.';
    return noStoreJson({ error: message }, status);
  }
}
