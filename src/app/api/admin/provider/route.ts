import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';
import type { Provider } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { parseStudioCoordinates } from '@/lib/studioLocationLinks';
import { resolveBaseProviderSlug } from '@/lib/providerSlug';
import { sanitizeAdminProvider } from '@/lib/providerPublic';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { normalizeInstagramHandle } from '@/lib/socialLinks';
import { setTelegramWebhook } from '@/lib/telegram';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    return NextResponse.json(
      { provider: sanitizeAdminProvider(provider) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const body = (await request.json()) as Record<string, unknown>;
    const data: Partial<Provider> = {};
    if (body.currencyMode !== undefined) {
      if (!['EGP','SDG','BOTH'].includes(String(body.currencyMode))) return NextResponse.json({error:'Choose EGP, SDG, or BOTH.'},{status:400});
      data.currencyMode = body.currencyMode as Provider['currencyMode'];
    }
    if (body.telegramBotToken !== undefined) {
      if (typeof body.telegramBotToken !== 'string' || body.telegramBotToken.trim().length > 255) return NextResponse.json({ error: 'Enter a valid Telegram bot token.' }, { status: 400 });
      data.telegramBotToken = body.telegramBotToken.trim();
    }
    if (body.telegramBotUsername !== undefined) {
      if (typeof body.telegramBotUsername !== 'string' || body.telegramBotUsername.trim().replace(/^@/, '').length > 128) return NextResponse.json({ error: 'Enter a valid Telegram bot username.' }, { status: 400 });
      data.telegramBotUsername = body.telegramBotUsername.trim().replace(/^@/, '');
    }
    if (body.autoApproveDeposits !== undefined) {
      if (typeof body.autoApproveDeposits !== 'boolean') return NextResponse.json({ error: 'Choose whether valid receipts may be auto-approved.' }, { status: 400 });
      data.autoApproveDeposits = body.autoApproveDeposits;
    }

    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 128) {
        return NextResponse.json({ error: 'Please enter a business name up to 128 characters.' }, { status: 400 });
      }
      const name = body.name.trim();
      data.name = name;

      const baseSlug = resolveBaseProviderSlug(name, provider.$id);

      const { tablesDB, databaseId } = getAppwriteServerServices();
      let candidate = baseSlug;
      let suffix = 2;
      while (true) {
        const existing = await tablesDB.listRows<Provider & Models.Row>(databaseId, 'providers', [
          Query.equal('slug', candidate),
          Query.select(['$id', 'slug']),
          Query.limit(2),
        ]);
        if (!existing.rows.some((row) => row.$id !== provider.$id)) break;
        candidate = `${baseSlug.slice(0, Math.max(1, 58 - String(suffix).length)).replace(/-+$/g, '')}-${suffix}`;
        suffix += 1;
      }
      data.slug = candidate;
    }
    if (body.tagline !== undefined) {
      if (typeof body.tagline !== 'string' || body.tagline.length > 256) {
        return NextResponse.json({ error: 'Please keep the short description under 256 characters.' }, { status: 400 });
      }
      data.tagline = body.tagline.trim();
    }
    if (body.whatsappNumber !== undefined) {
      if (typeof body.whatsappNumber !== 'string' || body.whatsappNumber.trim().length > 32) {
        return NextResponse.json({ error: 'Enter a valid WhatsApp number.' }, { status: 400 });
      }
      data.whatsappNumber = body.whatsappNumber.trim();
    }
    if (body.instagramHandle !== undefined) {
      if (typeof body.instagramHandle !== 'string' || body.instagramHandle.trim().length > 2048) {
        return NextResponse.json({ error: 'Enter an Instagram handle or profile link up to 2048 characters.' }, { status: 400 });
      }
      const input = body.instagramHandle.trim();
      const handle = normalizeInstagramHandle(input);
      if (input && !handle) {
        return NextResponse.json({ error: 'Enter a valid Instagram username, such as @yourstudio.' }, { status: 400 });
      }
      data.instagramHandle = handle;
    }
    if (body.studioAddress !== undefined) {
      if (typeof body.studioAddress !== 'string' || body.studioAddress.length > 512) {
        return NextResponse.json({ error: 'The studio address is too long.' }, { status: 400 });
      }
      data.studioAddress = body.studioAddress.trim();
    }
    if (body.studioMapsUrl !== undefined) {
      if (typeof body.studioMapsUrl !== 'string' || body.studioMapsUrl.trim().length > 2048) {
        return NextResponse.json({ error: 'Enter a Google Maps link up to 2048 characters.' }, { status: 400 });
      }
      const studioMapsUrl = body.studioMapsUrl.trim();
      const coordinates = parseStudioCoordinates(studioMapsUrl);
      if (studioMapsUrl) {
        if (!coordinates) {
          try {
            const url = new URL(studioMapsUrl);
            if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Unsupported link protocol.');
          } catch {
            return NextResponse.json({ error: 'Enter a valid Google Maps link or coordinate pair.' }, { status: 400 });
          }
        }
      }
      data.studioMapsUrl = studioMapsUrl;
      data.studioLat = coordinates?.lat ?? null;
      data.studioLng = coordinates?.lng ?? null;
    }
    for (const [field, maximum] of [
      ['instapayHandle', 128],
      ['vodafoneCashNumber', 32],
      ['bankakAccount', 128],
    ] as const) {
      const value = body[field];
      if (value === undefined) continue;
      if (typeof value !== 'string' || value.trim().length > maximum) {
        return NextResponse.json({ error: `Enter a valid ${field} value.` }, { status: 400 });
      }
      data[field] = value.trim();
    }
    if (body.offersHomeService !== undefined) {
      if (typeof body.offersHomeService !== 'boolean') {
        return NextResponse.json({ error: 'Choose whether home service is offered.' }, { status: 400 });
      }
      data.offersHomeService = body.offersHomeService;
    }
    if (body.workingDays !== undefined) {
      if (
        !Array.isArray(body.workingDays) ||
        body.workingDays.length === 0 ||
        body.workingDays.some((day) => typeof day !== 'string' || !DAYS.includes(day))
      ) {
        return NextResponse.json({ error: 'Choose at least one valid working day.' }, { status: 400 });
      }
      data.workingDays = [...new Set(body.workingDays as string[])];
    }
    if (body.slotIntervalMinutes !== undefined) {
      if (!Number.isInteger(body.slotIntervalMinutes) || (body.slotIntervalMinutes as number) < 5 || (body.slotIntervalMinutes as number) > 240) {
        return NextResponse.json({ error: 'Slot intervals must be between 5 and 240 minutes.' }, { status: 400 });
      }
      data.slotIntervalMinutes = body.slotIntervalMinutes as number;
    }
    if (body.depositPercent !== undefined) {
      if (typeof body.depositPercent !== 'number' || !Number.isFinite(body.depositPercent) || body.depositPercent < 0 || body.depositPercent > 100) {
        return NextResponse.json({ error: 'Deposit percentage must be from 0 to 100.' }, { status: 400 });
      }
      data.depositPercent = body.depositPercent;
    }
    if (body.is24Hours !== undefined) {
      if (typeof body.is24Hours !== 'boolean') {
        return NextResponse.json({ error: 'Choose whether your business is open all day.' }, { status: 400 });
      }
      data.is24Hours = body.is24Hours;
    }
    if (body.openTime !== undefined) {
      if (typeof body.openTime !== 'string' || !TIME_PATTERN.test(body.openTime)) {
        return NextResponse.json({ error: 'Choose a valid opening time.' }, { status: 400 });
      }
      data.openTime = body.openTime;
    }
    if (body.closeTime !== undefined) {
      if (typeof body.closeTime !== 'string' || !TIME_PATTERN.test(body.closeTime)) {
        return NextResponse.json({ error: 'Choose a valid closing time.' }, { status: 400 });
      }
      data.closeTime = body.closeTime;
    }
    const updatedIs24Hours = data.is24Hours ?? provider.is24Hours ?? false;
    const updatedOpenTime = data.openTime ?? provider.openTime ?? '09:00';
    const updatedCloseTime = data.closeTime ?? provider.closeTime ?? '21:00';
    if (!updatedIs24Hours && updatedCloseTime <= updatedOpenTime) {
      return NextResponse.json({ error: 'Closing time must be later than opening time.' }, { status: 400 });
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'No business settings were provided.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const updatedProvider = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data,
    });
    let webhookUrl: string | undefined;
    if (body.telegramBotToken !== undefined) {
      const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
      if (!updatedProvider.telegramBotToken) return NextResponse.json({ error: 'Enter a bot token before connecting the webhook.' }, { status: 400 });
      webhookUrl = `https://www.zahya.tech/api/telegram/webhook/${encodeURIComponent(provider.$id)}`;
      try {
        await setTelegramWebhook(updatedProvider.telegramBotToken, webhookUrl, secret || undefined);
      } catch {
        return NextResponse.json({ error: 'Bot settings were saved, but Telegram could not register the webhook. Check the bot token and try again.' }, { status: 502 });
      }
    }
    revalidateProviderPublicCache(provider.slug);
    if (updatedProvider.slug !== provider.slug) {
      revalidateProviderPublicCache(updatedProvider.slug);
    }
    return NextResponse.json(
      { provider: sanitizeAdminProvider(updatedProvider), ...(webhookUrl ? { webhookUrl } : {}) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}
