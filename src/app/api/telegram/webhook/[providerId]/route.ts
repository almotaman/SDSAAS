import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { ID, Query, type Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { getAppwriteServerServices, listAllRows, getReceiptViewUrl } from '@/lib/appwriteServer';
import { deleteBookingReceipt } from '@/lib/cleanupExpiredBookings';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import { isValidAppwriteId, isValidProviderSlug } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import { downloadTelegramFile, sendTelegramMessage } from '@/lib/telegram';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import { notifyTelegramBookingStatusChange } from '@/lib/telegramBookingConfirmation';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { formatAiVerificationNote } from '@/lib/receiptDecision';
import type { Booking, Provider, Service } from '@/types/booking';

function isValidWebhookSecret(received: string | null, expected: string | undefined): boolean {
  if (!expected || !received) return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(received, 'utf8');
  return expectedBuf.length === receivedBuf.length && timingSafeEqual(expectedBuf, receivedBuf);
}

const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;
const RECEIPT_EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  'image/tif': 'tiff',
};

interface TelegramDocument {
  file_id: string;
  mime_type?: string;
  file_name?: string;
  file_size?: number;
}

interface TelegramMessage {
  chat: { id: number | string };
  from?: { id: number | string; first_name?: string };
  text?: string;
  photo?: Array<{ file_id: string; width: number; height: number }>;
  document?: TelegramDocument;
}

function truncateCodePoints(value: string, maxCodePoints: number): string {
  const chars = Array.from(value);
  return chars.length <= maxCodePoints ? value : chars.slice(0, maxCodePoints).join('');
}

function isImageDocument(doc: TelegramDocument | undefined): doc is TelegramDocument {
  if (!doc?.file_id) return false;
  if (doc.mime_type?.toLowerCase().startsWith('image/')) return true;
  const ext = doc.file_name?.split('.').pop()?.toLowerCase();
  return Boolean(ext && ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'tif', 'tiff'].includes(ext));
}

function menuMarkup(slug: string) {
  return { inline_keyboard: [[
    { text: '📅 احجز موعد · Book Now', web_app: { url: `https://www.zahya.tech/tg/${encodeURIComponent(slug)}?mode=book` } },
  ], [
    { text: '✏️ تغيير الموعد · Reschedule', web_app: { url: `https://www.zahya.tech/tg/${encodeURIComponent(slug)}?mode=edit` } },
  ], [
    { text: '❌ إلغاء الحجز · Cancel', web_app: { url: `https://www.zahya.tech/tg/${encodeURIComponent(slug)}?mode=cancel` } },
  ], [
    { text: '💍 منصة تخطيط الفرح · Wedding Planner', web_app: { url: 'https://www.zahya.tech/tg/wedding' } },
  ]] };
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function bookingStatusOf(booking: Booking & Models.Row): string | undefined {
  return booking.bookingStatus || (booking as Booking & Models.Row & { status?: string }).status;
}

function confirmationReply(booking: Booking & Models.Row, provider: Provider & Models.Row): string {
  const pass = booking.qrToken ? `\n🎟️ تذكرة الدخول / Pass: https://www.zahya.tech/check-in/${encodeURIComponent(booking.qrToken)}` : '';
  return `حجزك مؤكد بالفعل في ${provider.name} يوم ${booking.bookingDate} الساعة ${booking.startTime} ✅\nYour booking at ${provider.name} is already confirmed for ${booking.bookingDate} at ${booking.startTime}.${pass}`;
}

function errorDetails(error: unknown): { message: string; code?: number | string; type?: string } {
  if (error && typeof error === 'object') {
    const value = error as { message?: unknown; code?: unknown; type?: unknown };
    return {
      message: typeof value.message === 'string' ? value.message : 'Unknown Appwrite error.',
      ...(typeof value.code === 'number' || typeof value.code === 'string' ? { code: value.code } : {}),
      ...(typeof value.type === 'string' ? { type: value.type } : {}),
    };
  }
  return { message: typeof error === 'string' ? error : 'Unknown Appwrite error.' };
}

export async function POST(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!isValidWebhookSecret(request.headers.get('x-telegram-bot-api-secret-token'), secret)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  const { providerId } = await params;
  const limited = enforceRateLimit(request, { scope: 'telegram-webhook', subject: providerId, limit: 120, windowMs: 60 * 1000 });
  if (limited) return limited;
  let providerIdForLog = 'unknown';
  let stage = 'initialize webhook';
  let providerForReply: (Provider & Models.Row) | undefined;
  let appForRecovery: ReturnType<typeof getAppwriteServerServices> | undefined;
  let messageForReply: TelegramMessage | undefined;
  let replyToChat: ((text: string) => Promise<void>) | undefined;
  let isPhotoReceipt = false;
  let receiptAttached = false;
  let replyAttempted = false;
  let bookingIdForLog: string | undefined;
  try {
    providerIdForLog = providerId;
    stage = 'initialize Appwrite server client';
    const app = getAppwriteServerServices();
    appForRecovery = app;
    stage = 'load provider';
    let provider: (Provider & Models.Row) | undefined;
    if (isValidAppwriteId(providerId)) {
      try {
        provider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', providerId);
      } catch {
        provider = undefined;
      }
    }
    if (!provider && isValidProviderSlug(providerId)) {
      const matches = await app.tablesDB.listRows<Provider & Models.Row>(app.databaseId, 'providers', [Query.equal('slug', providerId), Query.limit(1)]);
      provider = matches.rows[0];
    }
    if (!provider?.isActive || !provider?.telegramBotToken) return NextResponse.json({ ok: true });
    providerForReply = provider;
    stage = 'parse Telegram update';
    const update = await request.json() as { message?: TelegramMessage };
    const message = update.message;
    if (!message) return NextResponse.json({ ok: true });
    messageForReply = message;
    replyToChat = async (text: string) => {
      try {
        await sendTelegramMessage(provider!.telegramBotToken!, message.chat.id, text);
        replyAttempted = true;
      } catch (replyError) {
        replyAttempted = false;
        throw replyError;
      }
    };
    const chatId = String(message.chat.id);

    if (message.text && /^\/(start|menu)(?:@\w+)?(?:\s|$)/i.test(message.text)) {
      stage = 'send Telegram welcome menu';
      await sendTelegramMessage(
        provider.telegramBotToken,
        message.chat.id,
        `أهلاً بك في ${provider.name}! اختار من القائمة 👇\nWelcome to ${provider.name}! Pick an option below:`,
        menuMarkup(provider.slug),
      );
      return NextResponse.json({ ok: true });
    }

    const hasPhoto = Boolean(message.photo?.length);
    const hasImageDocument = isImageDocument(message.document);
    if ((!hasPhoto && !hasImageDocument) || !message.from) return NextResponse.json({ ok: true });
    isPhotoReceipt = true;
    if (!hasPhoto && message.document?.file_size && message.document.file_size > MAX_RECEIPT_BYTES) {
      await replyToChat('حجم الصورة كبير جداً (الحد الأقصى 20 ميجا). ابعت صورة أصغر.\nPhoto is too big (max 20 MB). Please send a smaller screenshot.');
      return NextResponse.json({ ok: true });
    }
    const userId = String(message.from.id);
    stage = 'load provider bookings';
    const providerBookings = await listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [Query.equal('providerId', provider.$id)]);
    const pending = providerBookings.filter((booking) => bookingStatusOf(booking) === 'pending' && (booking.telegramChatId === chatId || booking.telegramUserId === userId))
      .sort((left, right) => (right.$createdAt ?? '').localeCompare(left.$createdAt ?? ''))[0];
    if (!pending) {
      const confirmed = providerBookings
        .filter((booking) => (booking.telegramChatId === chatId || booking.telegramUserId === userId) &&
          (bookingStatusOf(booking) === 'confirmed' || bookingStatusOf(booking) === 'checked_in') && booking.bookingDate >= cairoToday())
        .sort((left, right) => `${left.bookingDate} ${left.startTime}`.localeCompare(`${right.bookingDate} ${right.startTime}`))[0];
      if (confirmed) {
        await replyToChat(confirmationReply(confirmed, provider));
        return NextResponse.json({ ok: true });
      }
      await replyToChat('احجز موعد الأول وبعدين ابعت الإيصال هنا! اضغط /start للحجز.\nPlease book an appointment first, then send the receipt here. Tap /start to book.');
      return NextResponse.json({ ok: true });
    }
    bookingIdForLog = pending.$id;

    stage = 'download Telegram photo';
    const fileId = hasPhoto
      ? [...message.photo!].sort((left, right) => right.width * right.height - left.width * left.height)[0].file_id
      : message.document!.file_id;
    const { buffer, mimeType } = await downloadTelegramFile(provider.telegramBotToken, fileId);
    const mediaCheck = validateUploadedMedia(buffer, mimeType, {
      allowPdf: false,
      allowGenericBinaryClaim: true,
      maxBytes: MAX_RECEIPT_BYTES,
    });
    if (!mediaCheck.ok) {
      await replyToChat('من فضلك ابعت صورة واضحة للإيصال (JPG أو PNG أو WEBP أقل من 20 ميجا).\nPlease send a clear photo of your receipt (JPG, PNG, or WEBP under 20 MB).');
      return NextResponse.json({ ok: true });
    }
    const normalizedMime = mediaCheck.mimeType;
    const extension = RECEIPT_EXTENSION_BY_MIME[normalizedMime] ?? mediaCheck.extension;
    stage = 'upload receipt to booking-receipts';
    const receiptFile = await app.storage.createFile(
      app.receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(buffer, `telegram-receipt.${extension}`),
    );
    bookingIdForLog = pending.$id;
    stage = 'attach uploaded receipt to booking';
    try {
      const receiptUrl = getReceiptViewUrl(receiptFile.$id);
      if (receiptUrl.length > 2048) {
        throw new Error('Generated receipt URL exceeds bookings.depositReceiptUrl max length (2048).');
      }
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: pending.$id,
        // The Telegram IDs were already used to match this booking. Keep this
        // receipt write limited to the two fields required by the admin preview.
        data: { depositReceiptUrl: receiptUrl, depositStatus: 'pending_review' },
      });
      receiptAttached = true;
      if (pending.depositReceiptUrl && pending.depositReceiptUrl !== receiptUrl) {
        try {
          await deleteBookingReceipt(pending);
        } catch (oldCleanupError) {
          console.warn('[telegram-webhook] Could not remove superseded receipt file.', {
            providerId,
            bookingId: pending.$id,
            error: oldCleanupError,
          });
        }
      }
    } catch (updateError) {
      const details = errorDetails(updateError);
      console.error('[telegram-webhook] Booking receipt update failed; removing uploaded receipt file.', {
        providerId,
        bookingId: pending.$id,
        receiptFileId: receiptFile.$id,
        appwriteCode: details.code,
        appwriteType: details.type,
        errorMessage: details.message,
      });
      try {
        await app.storage.deleteFile(app.receiptsBucketId, receiptFile.$id);
      } catch (cleanupError) {
        console.error('[telegram-webhook] Failed to delete orphaned receipt file after booking update failure.', {
          providerId,
          bookingId: pending.$id,
          receiptFileId: receiptFile.$id,
          error: cleanupError,
        });
      }
      await replyToChat('حصلت مشكلة بسيطة واحنا بنحفظ الإيصال. جرب تبعته تاني كمان شوية.\nCould not save receipt right now. Please try sending the photo again in a moment.');
      return NextResponse.json({ ok: true });
    }

    stage = 'load booking service for verification';
    const service = await app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', pending.serviceId);
    const currencyMatch = /(?:^|\n)Telegram currency: (EGP|SDG)(?:$|\n)/.exec(pending.notes ?? '');
    const currency = currencyMatch?.[1] === 'EGP' ? 'EGP' : currencyMatch?.[1] === 'SDG' ? 'SDG' : (provider.currencyMode === 'EGP' ? 'EGP' : 'SDG');
    stage = 'verify receipt with Gemini';
    const aiResult = await verifyDepositReceiptWithAI({
      imageBuffer: buffer,
      mimeType: normalizedMime,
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

    stage = 'recheck booking state after receipt verification';
    const latest = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', pending.$id);
    const latestStatus = bookingStatusOf(latest);
    if (latestStatus !== 'pending') {
      if (latestStatus === 'confirmed' || latestStatus === 'checked_in') {
        await replyToChat(confirmationReply(latest, provider));
      } else {
        await replyToChat(`وصلنا الإيصال، بس حالة الحجز ده حالياً (${latestStatus || 'غير متاح'}). كلم ${provider.name} لو محتاج مساعدة.\nGot your receipt, but this booking is ${latestStatus || 'closed'}. Please message ${provider.name} for help.`);
      }
      return NextResponse.json({ ok: true });
    }

    const boundedTransactionRef = aiResult.transactionRef?.trim()
      ? truncateCodePoints(aiResult.transactionRef.trim(), 128)
      : undefined;

    let duplicateRace = false;
    if (provider.autoApproveDeposits === true && aiResult.decision === 'verified' && boundedTransactionRef) {
      const existingRefs = await listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [
        Query.equal('depositTransactionRef', boundedTransactionRef),
      ]);
      duplicateRace = existingRefs.some((row) =>
        row.$id !== pending.$id &&
        (row.bookingStatus === 'confirmed' || row.bookingStatus === 'checked_in'),
      );
    }

    if (provider.autoApproveDeposits === true && aiResult.decision === 'verified' && !duplicateRace) {
      stage = 'save AI-approved booking confirmation';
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
          ...(!latest.telegramChatId ? { telegramChatId: truncateCodePoints(chatId, 64) } : {}),
          ...(boundedTransactionRef ? { depositTransactionRef: boundedTransactionRef } : {}),
          aiVerificationNote: formatAiVerificationNote(aiResult.decision, aiResult.note),
        },
      });
      stage = 'send confirmed booking details to Telegram';
      await notifyTelegramBookingStatusChange(provider, pending, confirmed as Booking, service);
    } else {
      stage = 'save AI verification result for manual review';
      const effectiveDecision = duplicateRace ? 'unverified' : aiResult.decision;
      const effectiveNote = duplicateRace
        ? 'This transaction reference has already appeared on another confirmed booking.'
        : aiResult.note;
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: pending.$id,
        data: {
          aiVerificationNote: formatAiVerificationNote(effectiveDecision, effectiveNote),
          ...(boundedTransactionRef ? { depositTransactionRef: boundedTransactionRef } : {}),
        },
      });
      if (effectiveDecision === 'rejected') {
        stage = 'send receipt rejection explanation to Telegram';
        await replyToChat(
          `${aiResult.userMessage}\n\nابعت صورة واضحة بتظهر المبلغ والمستلم ورقم العملية، أو كلم ${provider.name} على واتساب.\nPlease send a clear screenshot showing the amount, account, and reference number, or contact ${provider.name}.`,
        );
      } else if (effectiveDecision === 'manual_review' || effectiveDecision === 'verified') {
        stage = 'send manual-review confirmation to Telegram';
        const reviewMessage = effectiveDecision === 'verified'
          ? 'وصلنا الإيصال! الصالون هيأكدلك الحجز قريب جداً ويبعتلك كود الدخول. / Receipt looks good! Studio will confirm and send your QR pass soon.'
          : `${aiResult.userMessage}\nالصالون هيراجع الإيصال ويبعتلك التأكيد وكود الدخول هنا قريب.`;
        await replyToChat(reviewMessage);
      } else {
        stage = 'send receipt verification guidance to Telegram';
        const guidance = duplicateRace
          ? 'رقم العملية ده مستخدم قبل كده! كلم الصالون الأول قبل أي تحويل جديد. / This transaction number was already used. Contact the studio first.'
          : aiResult.userMessage;
        await replyToChat(`${guidance}\nالحجز هيتأكد أول ما نراجع الدفع. / Your booking confirms once payment is checked.`);
      }
    }

    const updatedAfter = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', pending.$id).catch(() => pending);
    await notifyOpsOnBookingEvent({
      provider,
      booking: updatedAfter,
      services: [service],
      eventType: 'receipt_uploaded',
    }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (error) {
    const details = errorDetails(error);
    console.error('[telegram-webhook] Receipt update failed.', {
      providerId: providerIdForLog,
      bookingId: bookingIdForLog,
      chatId: messageForReply?.chat.id,
      stage,
      appwriteCode: details.code,
      appwriteType: details.type,
      errorMessage: details.message,
    });
    if (isPhotoReceipt && replyToChat && !replyAttempted) {
      let recoveryMessage = receiptAttached
        ? `وصلنا الإيصال! ${providerForReply?.name ?? 'الصالون'} هيراجعه ويأكدلك قريب، استنى ردنا قبل ما تبعت تاني.\nWe got your receipt! The studio will check it soon.`
        : 'مقدرناش نكمل حفظ الإيصال دلوقتي. ابعت الصورة تاني كمان دقيقة.\nCould not save photo right now. Please send it again in a moment.';
      if (receiptAttached && appForRecovery && bookingIdForLog && providerForReply) {
        try {
          const latest = await appForRecovery.tablesDB.getRow<Booking & Models.Row>(appForRecovery.databaseId, 'bookings', bookingIdForLog);
          const latestStatus = bookingStatusOf(latest);
          if (latestStatus === 'confirmed' || latestStatus === 'checked_in') {
            recoveryMessage = confirmationReply(latest, providerForReply);
          }
        } catch (recoveryError) {
          console.error('[telegram-webhook] Could not reload booking state while preparing error reply.', {
            providerId: providerIdForLog,
            bookingId: bookingIdForLog,
            stage,
            error: recoveryError,
          });
        }
      }
      try {
        await replyToChat(recoveryMessage);
      } catch (replyError) {
        console.error('[telegram-webhook] Could not send receipt-processing error reply.', {
          providerId: providerIdForLog,
          bookingId: bookingIdForLog,
          chatId: messageForReply?.chat.id,
          stage,
          error: replyError,
        });
      }
    }
    // Acknowledge authenticated updates so Telegram does not retry indefinitely.
    return NextResponse.json({ ok: true });
  }
}
