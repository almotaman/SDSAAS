import 'server-only';
import QRCode from 'qrcode';
import { InputFile } from 'node-appwrite/file';
import type { Models } from 'node-appwrite';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import {
  getAppwriteServerServices,
  getReceiptViewUrl,
  ID,
  listAllRows,
} from '@/lib/appwriteServer';
import { SAFE_IMAGE_MIME_SET, validateUploadedMedia } from '@/lib/fileSecurity';
import { extractInstagramSenderIdFromBookingNotes } from '@/lib/instagram';
import { notifyInstagramBookingStatusChange } from '@/lib/instagramBookingConfirmation';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { formatAiVerificationNote, type ReceiptDecision } from '@/lib/receiptDecision';
import { notifyTelegramBookingStatusChange } from '@/lib/telegramBookingConfirmation';
import { extractWhatsAppSenderIdFromBookingNotes } from '@/lib/whatsappCloud';
import { notifyWhatsAppBookingStatusChange } from '@/lib/whatsappBookingConfirmation';
import type { Booking, Provider, Service } from '@/types/booking';

export const MAX_DEPOSIT_RECEIPT_SIZE = 20 * 1024 * 1024;

export interface VerifyAndAttachBookingReceiptInput {
  booking: Booking & Models.Row;
  provider: Provider & Models.Row;
  file: File;
  publicOrigin: string;
  payerLabel?: string;
}

export interface VerifyAndAttachBookingReceiptResult {
  booking: Booking & Models.Row;
  receiptOutcome: ReceiptDecision;
  verificationMessage: string;
  qrPassUrl?: string;
  qrDataUrl?: string;
}

export async function verifyAndAttachBookingReceipt(
  input: VerifyAndAttachBookingReceiptInput,
): Promise<VerifyAndAttachBookingReceiptResult> {
  const { booking, provider, file, publicOrigin, payerLabel } = input;
  if (file.size === 0 || file.size > MAX_DEPOSIT_RECEIPT_SIZE) {
    throw Object.assign(new Error('Upload a supported image or PDF receipt up to 20 MB.'), { status: 400 });
  }

  const receiptBuffer = Buffer.from(await file.arrayBuffer());
  const validation = validateUploadedMedia(receiptBuffer, file.type, {
    allowPdf: true,
    allowGenericBinaryClaim: true,
    maxBytes: MAX_DEPOSIT_RECEIPT_SIZE,
  });
  if (!validation.ok) {
    throw Object.assign(new Error(validation.error), { status: 400 });
  }

  const { tablesDB, storage, databaseId, receiptsBucketId } = getAppwriteServerServices();
  const providerServices = await listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', []);
  const ownedServices = providerServices.filter((svc) => svc.providerId === provider.$id);

  let uploadedFileId = '';
  try {
    const safeName = `receipt-${Date.now()}.${validation.extension}`;
    const uploaded = await storage.createFile(
      receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(receiptBuffer, safeName),
    );
    uploadedFileId = uploaded.$id;

    const receiptCurrency = resolveReceiptCurrency(booking, ownedServices, provider);
    const createdIso = typeof booking.$createdAt === 'string' && booking.$createdAt
      ? booking.$createdAt
      : new Date().toISOString();

    let receiptOutcome: ReceiptDecision = 'manual_review';
    let verificationMessage =
      'Receipt uploaded. It has been sent to the business owner for manual verification.';
    let noteToSave = payerLabel
      ? `AI_REVIEW: Uploaded via shared payer link (${payerLabel}). Pending business review.`
      : 'AI_REVIEW: Uploaded via payment link. Pending business review.';
    let transactionRef: string | null = null;

    if (provider.autoApproveDeposits === false) {
      receiptOutcome = 'manual_review';
      verificationMessage =
        'Receipt received. This studio verifies receipts manually — the owner has been notified.';
      noteToSave = `MANUAL_REVIEW: Studio uses manual approval${payerLabel ? ` (payer: ${payerLabel})` : ''}.`;
    } else if (!SAFE_IMAGE_MIME_SET.has(validation.mimeType)) {
      receiptOutcome = 'manual_review';
      verificationMessage =
        'PDF receipt uploaded! Our team / studio owner will verify it shortly.';
      noteToSave = `AI_REVIEW: PDF receipt uploaded${payerLabel ? ` (payer: ${payerLabel})` : ''}. Requires manual owner review.`;
    } else {
      try {
        const aiResult = await verifyDepositReceiptWithAI({
          imageBuffer: receiptBuffer,
          mimeType: validation.mimeType,
          expectedAmount: booking.depositRequired > 0 ? booking.depositRequired : null,
          currency: receiptCurrency,
          bookingCreatedAt: createdIso,
          studioPaymentHandles: {
            instapay: provider.instapayHandle,
            vodafoneCash: provider.vodafoneCashNumber,
            bankak: provider.bankakAccount,
          },
          bookingId: booking.$id,
          referenceScope: 'bookings',
          requireTimestampAfterCreatedAt: false,
        });
        receiptOutcome = aiResult.decision;
        transactionRef = aiResult.transactionRef;
        noteToSave = formatAiVerificationNote(
          aiResult.decision,
          payerLabel ? `${aiResult.note} [Payer: ${payerLabel}]` : aiResult.note,
        );
        verificationMessage = aiResult.userMessage;
      } catch (aiError) {
        console.error('AI verification unavailable in payment share link; queueing manual review.', aiError);
        receiptOutcome = 'unverified';
        verificationMessage =
          'Receipt received safely! Automatic check is busy, so the business owner will confirm it manually.';
        noteToSave = formatAiVerificationNote(
          'unverified',
          payerLabel ? `Fallback manual review (${payerLabel}).` : 'Fallback manual review.',
        );
      }
    }

    const receiptUrl = getReceiptViewUrl(uploadedFileId);
    const isAutoApproved = receiptOutcome === 'verified' && provider.autoApproveDeposits !== false;
    const isRejected = receiptOutcome === 'rejected';
    const nextQrToken = booking.qrToken || crypto.randomUUID();

    const updated = await tablesDB.updateRow<Booking & Models.Row>({
      databaseId,
      tableId: 'bookings',
      rowId: booking.$id,
      data: {
        depositReceiptUrl: receiptUrl,
        depositStatus: isAutoApproved ? 'verified' : isRejected ? 'unpaid' : 'pending_review',
        bookingStatus: isAutoApproved ? 'confirmed' : 'pending',
        aiVerificationNote: noteToSave,
        qrToken: nextQrToken,
        qrStatus: 'active',
        ...(transactionRef ? { depositTransactionRef: transactionRef } : {}),
      },
    });

    const parsed = parseBookingNotes(updated.notes, ownedServices, updated.serviceId);
    const primarySvc = ownedServices.find((svc) => svc.$id === updated.serviceId);
    const summaryService: Service = {
      ...(primarySvc ?? {
        $id: updated.serviceId,
        providerId: provider.$id,
        title: parsed.serviceNames.join(' + ') || 'Booking',
        category: 'booking',
        durationMinutes: parsed.totalDurationMinutes ?? 60,
        bufferMinutes: 0,
        fullPrice: updated.totalPrice,
        depositAmount: updated.depositRequired,
        imageUrl: '',
        description: '',
        isActive: true,
      }),
      title: parsed.serviceNames.join(' + ') || primarySvc?.title || 'Booking',
    };

    await notifyOpsOnBookingEvent({
      provider,
      booking: updated,
      services: ownedServices,
      eventType: 'receipt_uploaded',
    }).catch(() => {});

    let qrPassUrl: string | undefined;
    let qrDataUrl: string | undefined;
    if (updated.bookingStatus === 'confirmed' && updated.qrToken) {
      const cleanOrigin = publicOrigin.trim().replace(/\/+$/, '') || 'https://www.zahya.tech';
      qrPassUrl = `${cleanOrigin}/check-in/${encodeURIComponent(updated.qrToken)}`;
      qrDataUrl = await QRCode.toDataURL(qrPassUrl, {
        width: 280,
        margin: 2,
        color: { dark: '#201916', light: '#ffffff' },
      });
    }

    if (booking.bookingStatus !== updated.bookingStatus || booking.depositStatus !== updated.depositStatus) {
      const hasTelegram = Boolean(updated.telegramChatId && provider.telegramBotToken);
      const hasInstagram = Boolean(
        provider.instagramAccessToken?.trim() && extractInstagramSenderIdFromBookingNotes(updated.notes),
      );
      const hasWhatsApp = Boolean(
        provider.whatsappPhoneNumberId?.trim() &&
          provider.whatsappAccessToken?.trim() &&
          extractWhatsAppSenderIdFromBookingNotes(updated.notes),
      );
      await Promise.allSettled([
        ...(hasTelegram ? [notifyTelegramBookingStatusChange(provider, booking, updated, summaryService)] : []),
        ...(hasInstagram
          ? [notifyInstagramBookingStatusChange(provider, booking, updated, summaryService, publicOrigin)]
          : []),
        ...(hasWhatsApp
          ? [notifyWhatsAppBookingStatusChange(provider, booking, updated, summaryService, publicOrigin)]
          : []),
      ]);
    }

    return {
      booking: updated,
      receiptOutcome,
      verificationMessage,
      ...(qrPassUrl ? { qrPassUrl } : {}),
      ...(qrDataUrl ? { qrDataUrl } : {}),
    };
  } catch (error) {
    if (uploadedFileId) {
      await storage.deleteFile(receiptsBucketId, uploadedFileId).catch(() => {});
    }
    throw error;
  }
}
