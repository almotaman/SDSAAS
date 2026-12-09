import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { Query, type Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import { deleteBookingReceipt } from '@/lib/cleanupExpiredBookings';
import { getAppwriteServerServices, getReceiptViewUrl, ID, listAllRows } from '@/lib/appwriteServer';
import { isValidBookingReceiptAccessToken } from '@/lib/bookingReceiptAccess';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import { formatAiVerificationNote, type ReceiptDecision, type ReceiptDecisionResult } from '@/lib/receiptDecision';
import { createBookingProgressResponse, type ReportBookingProgress } from '@/lib/bookingProgress';
import type { Booking, Provider, Service } from '@/types/booking';

const MAX_RECEIPT_SIZE = 20 * 1024 * 1024;

function receiptCurrency(booking: Booking, service: Service, provider: Provider): 'EGP' | 'SDG' {
  const parsed = parseBookingNotes(booking.notes, [service], booking.serviceId);
  if (parsed.telegramCurrency) return parsed.telegramCurrency;
  const currencyMode = service.currencyMode || provider.currencyMode || 'SDG';
  return currencyMode === 'EGP' || currencyMode === 'BOTH' ? 'EGP' : 'SDG';
}

function manualReviewResult(): ReceiptDecisionResult {
  return {
    decision: 'unverified' as const,
    transactionRef: null,
    note: 'Automatic receipt verification could not be completed.',
    userMessage: 'We could not verify this image automatically. Please upload a clearer payment receipt or contact the studio for help.',
  };
}

export async function POST(request: Request, { params }: { params: Promise<{ bookingId: string }> }) {
  const limited = enforceRateLimit(request, { scope: 'booking-receipt', limit: 15, windowMs: 5 * 60 * 1000 });
  if (limited) return limited;
  if (new URL(request.url).searchParams.get('progress') === '1') {
    return createBookingProgressResponse((report) => processReplacementReceipt(request, params, report));
  }
  return processReplacementReceipt(request, params);
}

async function processReplacementReceipt(
  request: Request,
  params: Promise<{ bookingId: string }>,
  report?: ReportBookingProgress,
): Promise<Response> {
  const { bookingId } = await params;
  if (!isValidAppwriteId(bookingId)) {
    return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
  }
  let uploadedFileId: string | undefined;
  let uploadedReceiptUrl: string | undefined;
  let receiptAttached = false;

  try {
    report?.('uploading');
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > MAX_RECEIPT_SIZE + 1024 * 1024) {
      return NextResponse.json({ error: 'The receipt image is too large.' }, { status: 413 });
    }

    const formData = await request.formData();
    const accessToken = String(formData.get('receiptAccessToken') ?? '');
    if (!isValidBookingReceiptAccessToken(bookingId, accessToken)) {
      return NextResponse.json({ error: 'This receipt upload is not authorized.' }, { status: 401 });
    }

    const receiptEntry = formData.get('receipt');
    const receipt = receiptEntry instanceof File && receiptEntry.size > 0 ? receiptEntry : undefined;
    if (!receipt || receipt.size > MAX_RECEIPT_SIZE) {
      return NextResponse.json({ error: 'Upload a supported image or PDF receipt up to 20 MB.' }, { status: 400 });
    }
    const receiptBuffer = Buffer.from(await receipt.arrayBuffer());
    const mediaCheck = validateUploadedMedia(receiptBuffer, receipt.type, {
      allowPdf: true,
      maxBytes: MAX_RECEIPT_SIZE,
    });
    if (!mediaCheck.ok) {
      return NextResponse.json({ error: 'Upload a supported image or PDF receipt up to 20 MB.' }, { status: 400 });
    }

    const app = getAppwriteServerServices();
    const booking = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
    if (booking.bookingStatus !== 'pending') {
      return NextResponse.json({ error: 'This booking can no longer accept a receipt replacement.' }, { status: 409 });
    }
    const [provider, service] = await Promise.all([
      app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', booking.providerId),
      app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', booking.serviceId),
    ]);

    const uploaded = await app.storage.createFile(
      app.receiptsBucketId,
      ID.unique(),
      InputFile.fromBuffer(receiptBuffer, `booking-receipt.${mediaCheck.extension}`),
    );
    uploadedFileId = uploaded.$id;
    const latestBeforeAttach = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
    if (latestBeforeAttach.bookingStatus !== 'pending') {
      await app.storage.deleteFile(app.receiptsBucketId, uploadedFileId);
      uploadedFileId = undefined;
      return NextResponse.json({ error: 'This booking can no longer accept a receipt replacement.' }, { status: 409 });
    }

    const previousReceipt = latestBeforeAttach.depositReceiptUrl;
    uploadedReceiptUrl = getReceiptViewUrl(uploadedFileId);
    await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'bookings',
      rowId: bookingId,
      data: {
        depositReceiptUrl: uploadedReceiptUrl,
        depositStatus: 'pending_review',
      },
    });
    receiptAttached = true;
    if (mediaCheck.mimeType.startsWith('image/')) report?.('verifying');
    else report?.('finalizing');

    if (previousReceipt && previousReceipt !== uploadedReceiptUrl) {
      try {
        await deleteBookingReceipt({ depositReceiptUrl: previousReceipt });
      } catch (cleanupError) {
        console.warn('[booking-receipt] Could not remove the superseded receipt.', { bookingId, error: cleanupError });
      }
    }

    let aiResult = manualReviewResult();
    if (mediaCheck.mimeType.startsWith('image/')) {
      try {
        aiResult = await verifyDepositReceiptWithAI({
          imageBuffer: receiptBuffer,
          mimeType: mediaCheck.mimeType,
          expectedAmount: booking.depositRequired,
          currency: receiptCurrency(booking, service, provider),
          bookingCreatedAt: booking.$createdAt ?? new Date().toISOString(),
          studioPaymentHandles: {
            instapay: provider.instapayHandle,
            vodafoneCash: provider.vodafoneCashNumber,
            bankak: provider.bankakAccount,
          },
          bookingId: booking.$id,
        });
      } catch (verificationError) {
        console.error('[booking-receipt] Receipt verification could not be completed.', { bookingId, error: verificationError });
      }
    }

    report?.('finalizing');
    let latest = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
    let outcome: ReceiptDecision = aiResult.decision;
    if (latest.bookingStatus === 'pending') {
      let duplicateRace = false;
      if (provider.autoApproveDeposits === true && aiResult.decision === 'verified' && aiResult.transactionRef) {
        const existingRefs = await listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [
          Query.equal('depositTransactionRef', aiResult.transactionRef),
        ]);
        duplicateRace = existingRefs.some((row) =>
          row.$id !== bookingId &&
          (row.bookingStatus === 'confirmed' || row.bookingStatus === 'checked_in'),
        );
      }
      const autoApprove = provider.autoApproveDeposits === true && aiResult.decision === 'verified' && !duplicateRace;
      const qrToken = autoApprove ? latest.qrToken || crypto.randomUUID() : undefined;
      outcome = duplicateRace ? 'unverified' : aiResult.decision;
      const effectiveNote = duplicateRace
        ? 'This transaction reference has already appeared on another confirmed booking.'
        : aiResult.note;
      latest = await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: bookingId,
        data: {
          bookingStatus: autoApprove ? 'confirmed' : 'pending',
          depositStatus: autoApprove ? 'verified' : 'pending_review',
          aiVerificationNote: formatAiVerificationNote(outcome, effectiveNote),
          ...(autoApprove && qrToken ? { qrToken, qrStatus: 'active' as const } : {}),
          ...(aiResult.transactionRef ? { depositTransactionRef: aiResult.transactionRef } : {}),
        },
      });
    } else {
      outcome = latest.depositStatus === 'verified' ? 'verified' : 'unverified';
    }

    let verificationMessage: string;
    if (latest.bookingStatus === 'confirmed' && latest.depositStatus === 'verified') {
      verificationMessage = 'تم تأكيد الدفع وحجزك مؤكد! ورّي الكود ده عند الباب. / Payment verified & booking confirmed! Show this QR at the door.';
      outcome = 'verified';
    } else if (outcome === 'rejected') {
      verificationMessage = `${aiResult.userMessage}\nجرب ترفع صورة أوضح أو كلم ${provider.name} على واتساب. / Upload a clearer photo or message ${provider.name} on WhatsApp.`;
    } else if (outcome === 'verified') {
      verificationMessage = 'وصلنا الإيصال! الصالون هيأكدلك الموعد قريب جداً. / Receipt looks good! The studio will confirm your slot soon.';
    } else if (aiResult.decision === 'manual_review' || aiResult.decision === 'unverified') {
      verificationMessage = aiResult.userMessage;
    } else {
      verificationMessage = 'وصلنا الإيصال! الصالون بيراجعه وهنبعتلك التأكيد قريب. / Receipt received! Studio is reviewing it now.';
    }

    const qrPassUrl = latest.qrToken
      ? new URL(`/check-in/${encodeURIComponent(latest.qrToken)}`, request.url).toString()
      : undefined;
    const qrDataUrl = qrPassUrl
      ? await QRCode.toDataURL(qrPassUrl, { width: 260, margin: 2, color: { dark: '#201916', light: '#ffffff' } }).catch(() => undefined)
      : undefined;

    await notifyOpsOnBookingEvent({
      provider,
      booking: latest,
      services: [service],
      eventType: 'receipt_uploaded',
    }).catch(() => {});

    return NextResponse.json({
      bookingId,
      bookingStatus: latest.bookingStatus,
      depositStatus: latest.depositStatus,
      receiptOutcome: outcome,
      receiptAccessToken: accessToken,
      verificationMessage,
      ...(qrPassUrl ? { qrPassUrl } : {}),
      ...(qrDataUrl ? { qrDataUrl } : {}),
    });
  } catch (error) {
    if (uploadedFileId && !receiptAttached) {
      try {
        const app = getAppwriteServerServices();
        const latest = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
        if (latest.depositReceiptUrl !== uploadedReceiptUrl) {
          await app.storage.deleteFile(app.receiptsBucketId, uploadedFileId);
        }
      } catch (cleanupError) {
        console.error('[booking-receipt] Could not safely determine whether an uploaded receipt is attached.', { bookingId, cleanupError });
      }
    }
    console.error('[booking-receipt] Replacement receipt processing failed.', { bookingId, error });
    return NextResponse.json({ error: 'We could not finish processing this image. Please try again or contact the studio.' }, { status: 500 });
  }
}