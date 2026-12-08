import { NextResponse } from 'next/server';
import { ID, Query, type Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { getAppwriteServerServices, listAllRows, getReceiptViewUrl } from '@/lib/appwriteServer';
import { downloadTelegramFile, sendTelegramMessage } from '@/lib/telegram';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import { sendTelegramBookingConfirmation } from '@/lib/telegramBookingConfirmation';
import type { Booking, Provider, Service } from '@/types/booking';

interface TelegramMessage {
  chat: { id: number | string };
  from?: { id: number | string; first_name?: string };
  text?: string;
  photo?: Array<{ file_id: string; width: number; height: number }>
}

function menuMarkup(slug: string) {
  return { inline_keyboard: [[
    { text: '📅 Book Appointment', web_app: { url: `https://www.zahya.tech/tg/${encodeURIComponent(slug)}?mode=book` } },
  ], [
    { text: '✏️ Edit / Reschedule', web_app: { url: `https://www.zahya.tech/tg/${encodeURIComponent(slug)}?mode=edit` } },
  ], [
    { text: '❌ Cancel Appointment', web_app: { url: `https://www.zahya.tech/tg/${encodeURIComponent(slug)}?mode=cancel` } },
  ]] };
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export async function POST(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && request.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  try {
    const { providerId } = await params;
    const app = getAppwriteServerServices();
    let provider: (Provider & Models.Row) | undefined;
    try {
      provider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', providerId);
    } catch {
      const matches = await app.tablesDB.listRows<Provider & Models.Row>(app.databaseId, 'providers', [Query.equal('slug', providerId), Query.limit(1)]);
      provider = matches.rows[0];
    }
    if (!provider?.telegramBotToken) return NextResponse.json({ ok: true });
    const update = await request.json() as { message?: TelegramMessage };
    const message = update.message;
    if (!message) return NextResponse.json({ ok: true });
    const chatId = String(message.chat.id);

    if (message.text && /^\/(start|menu)(?:@\w+)?(?:\s|$)/i.test(message.text)) {
      await sendTelegramMessage(provider.telegramBotToken, message.chat.id, `Welcome to ${provider.name}! How can we help you today?`, menuMarkup(provider.slug));
      return NextResponse.json({ ok: true });
    }

    if (!message.photo?.length || !message.from) return NextResponse.json({ ok: true });
    const userId = String(message.from.id);
    const providerBookings = await listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [Query.equal('providerId', provider.$id)]);
    const pending = providerBookings.filter((booking) => booking.bookingStatus === 'pending' && (booking.telegramChatId === chatId || booking.telegramUserId === userId))
      .sort((left, right) => (right.$createdAt ?? '').localeCompare(left.$createdAt ?? ''))[0];
    if (!pending) {
      const confirmed = providerBookings
        .filter((booking) => (booking.telegramChatId === chatId || booking.telegramUserId === userId) &&
          (booking.bookingStatus === 'confirmed' || booking.bookingStatus === 'checked_in') && booking.bookingDate >= cairoToday())
        .sort((left, right) => `${left.bookingDate} ${left.startTime}`.localeCompare(`${right.bookingDate} ${right.startTime}`))[0];
      if (confirmed) {
        const pass = confirmed.qrToken ? ` Your check-in pass: https://www.zahya.tech/check-in/${encodeURIComponent(confirmed.qrToken)}` : '';
        await sendTelegramMessage(provider.telegramBotToken, message.chat.id, `Your appointment at ${provider.name} is already confirmed for ${confirmed.bookingDate} at ${confirmed.startTime}.${pass}`);
        return NextResponse.json({ ok: true });
      }
      await sendTelegramMessage(provider.telegramBotToken, message.chat.id, 'Please book an appointment first. Send /start to choose an available time slot.');
      return NextResponse.json({ ok: true });
    }

    const largestPhoto = [...message.photo].sort((left, right) => right.width * right.height - left.width * left.height)[0];
    const { buffer, mimeType } = await downloadTelegramFile(provider.telegramBotToken, largestPhoto.file_id);
    if (!mimeType.startsWith('image/')) throw new Error('Telegram receipt is not an image.');
    const extension = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
    const receiptFile = await app.storage.createFile(
      app.receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(buffer, `telegram-receipt.${extension}`),
    );
    const receiptUrl = getReceiptViewUrl(receiptFile.$id);
    await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: pending.$id,
      data: { depositReceiptUrl: receiptUrl, depositStatus: 'pending_review', telegramChatId: chatId, telegramUserId: userId },
    });

    const service = await app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', pending.serviceId);
    const currencyMatch = /(?:^|\n)Telegram currency: (EGP|SDG)(?:$|\n)/.exec(pending.notes ?? '');
    const currency = currencyMatch?.[1] === 'EGP' ? 'EGP' : currencyMatch?.[1] === 'SDG' ? 'SDG' : (provider.currencyMode === 'EGP' ? 'EGP' : 'SDG');
    const aiResult = await verifyDepositReceiptWithAI({
      imageBuffer: buffer,
      mimeType,
      expectedAmount: pending.depositRequired,
      currency,
      bookingCreatedAt: pending.$createdAt ?? new Date().toISOString(),
      studioPaymentHandles: {
        instapay: provider.instapayHandle,
        vodafoneCash: provider.vodafoneCashNumber,
        bankak: provider.bankakAccount,
      },
      bookingId: pending.$id,
    });

    if (provider.autoApproveDeposits === true && aiResult.approved) {
      const latest = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', pending.$id);
      if (latest.bookingStatus !== 'pending') return NextResponse.json({ ok: true });
      const qrToken = crypto.randomUUID();
      const confirmed = await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: pending.$id,
        data: {
          depositStatus: 'verified',
          bookingStatus: 'confirmed',
          qrToken,
          qrStatus: 'active',
          ...(aiResult.transactionRef ? { depositTransactionRef: aiResult.transactionRef } : {}),
          aiVerificationNote: `AI_APPROVED: ${aiResult.note}`.slice(0, 1000),
        },
      });
      await sendTelegramBookingConfirmation(provider, confirmed as Booking, service);
    } else {
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: pending.$id,
        data: {
          aiVerificationNote: `${aiResult.approved ? 'AI_APPROVED' : 'AI_REJECTED'}: ${aiResult.note}`.slice(0, 1000),
          ...(aiResult.transactionRef ? { depositTransactionRef: aiResult.transactionRef } : {}),
        },
      });
      if (!aiResult.approved) {
        const reason = aiResult.note.trim().slice(0, 600) || 'The receipt did not contain enough information to verify the transfer.';
        await sendTelegramMessage(
          provider.telegramBotToken,
          message.chat.id,
          `We couldn't automatically approve this receipt: ${reason}\n\nPlease send a clear screenshot of the completed transfer showing the amount, recipient, and transaction reference. ${provider.name} can still review it manually.`,
        );
      } else {
        await sendTelegramMessage(provider.telegramBotToken, message.chat.id, `Receipt received! The transfer details look valid, and we've sent it to ${provider.name} for review. We'll send your confirmation and QR pass here shortly.`);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook failed', error);
    // Acknowledge authenticated updates so Telegram does not retry indefinitely.
    return NextResponse.json({ ok: true });
  }
}
