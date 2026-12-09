import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import {
  generateHighEntropyToken,
  hashOpsLinkToken,
  hashOpsPasscode,
  validateOpsPasscodeFormat,
} from '@/lib/opsPasscode';
import { sanitizeAdminProvider } from '@/lib/providerPublic';
import { getTelegramBotInfo, setTelegramMenuButton, setTelegramWebhook } from '@/lib/telegram';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function POST(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const { tablesDB, databaseId } = getAppwriteServerServices();

    if (action === 'save_bot') {
      const rawToken = typeof body.opsTelegramBotToken === 'string' ? body.opsTelegramBotToken.trim() : '';
      const rawUsername = typeof body.opsTelegramBotUsername === 'string'
        ? body.opsTelegramBotUsername.trim().replace(/^@/, '')
        : '';
      if (!rawToken || rawToken.length > 255) {
        return jsonNoStore({ error: 'Enter a valid Ops Telegram bot token from @BotFather.' }, 400);
      }

      let botUsername = rawUsername;
      try {
        const info = await getTelegramBotInfo(rawToken);
        if (info.username) botUsername = info.username;
      } catch {
        return jsonNoStore({ error: 'Telegram rejected this Ops Bot token. Double-check it in @BotFather.' }, 400);
      }
      if (!botUsername || botUsername.length > 128) {
        return jsonNoStore({ error: 'Could not determine the Ops Bot username.' }, 400);
      }

      const webhookSecret = generateHighEntropyToken(24);
      const origin = new URL(request.url).origin.startsWith('https://')
        ? new URL(request.url).origin
        : 'https://www.zahya.tech';
      const webhookUrl = `${origin}/api/telegram/ops-webhook/${encodeURIComponent(provider.$id)}`;
      const miniAppUrl = `${origin}/tg/ops/${encodeURIComponent(provider.slug)}`;

      try {
        await setTelegramWebhook(rawToken, webhookUrl, webhookSecret);
        await setTelegramMenuButton(rawToken, miniAppUrl, 'إدارة الصالون · Ops');
      } catch {
        return jsonNoStore(
          { error: 'Ops bot token verified, but Telegram could not register the webhook or Menu Button.' },
          502,
        );
      }

      const updated = await tablesDB.updateRow<Provider & Models.Row>({
        databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          opsTelegramBotToken: rawToken,
          opsTelegramBotUsername: botUsername,
          opsWebhookSecret: webhookSecret,
        },
      });

      return jsonNoStore({
        provider: sanitizeAdminProvider(updated),
        webhookUrl,
        miniAppUrl,
      });
    }

    if (action === 'set_passcode') {
      const check = validateOpsPasscodeFormat(body.passcode);
      if (!check.ok) {
        return jsonNoStore({ error: check.error }, 400);
      }
      const updated = await tablesDB.updateRow<Provider & Models.Row>({
        databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          opsOwnerPasscodeHash: hashOpsPasscode(check.passcode),
          opsOwnerUnlockedUntil: '',
          opsOwnerLockState: '',
        },
      });
      return jsonNoStore({ ok: true, provider: sanitizeAdminProvider(updated) });
    }

    if (action === 'create_owner_link') {
      if (!provider.opsTelegramBotToken || !provider.opsTelegramBotUsername) {
        return jsonNoStore({ error: 'Connect your Ops Telegram Bot first.' }, 400);
      }
      if (!provider.opsOwnerPasscodeHash) {
        return jsonNoStore({ error: 'Set an Owner Ops Passcode before creating a Telegram link.' }, 400);
      }
      const rawLinkToken = generateHighEntropyToken(20);
      const updated = await tablesDB.updateRow<Provider & Models.Row>({
        databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: { opsOwnerLinkToken: hashOpsLinkToken(rawLinkToken) },
      });
      const linkUrl = `https://t.me/${encodeURIComponent(provider.opsTelegramBotUsername)}?start=${encodeURIComponent(`link_${rawLinkToken}`)}`;
      return jsonNoStore({ linkUrl, provider: sanitizeAdminProvider(updated) });
    }

    if (action === 'unlink_owner') {
      const updated = await tablesDB.updateRow<Provider & Models.Row>({
        databaseId,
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
      return jsonNoStore({ ok: true, provider: sanitizeAdminProvider(updated) });
    }

    return jsonNoStore({ error: 'Choose a valid Ops Bot action.' }, 400);
  } catch (error) {
    return adminErrorResponse(error);
  }
}
