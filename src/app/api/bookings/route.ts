import { NextResponse } from 'next/server';
import {
  getAppwriteServerServices,
  getReceiptViewUrl,
  getProviderAvailability,
  ID,
  listAllRows,
  Query,
} from '@/lib/appwriteServer';
import {
  calculateDepositAmount,
  generateAvailableTimeSlots,
  type Booking,
  type Provider,
  type Service,
} from '@/types/booking';
import type { Models } from 'node-appwrite';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import { getProviderAccessState } from '@/lib/subscription';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import { createBookingReceiptAccessToken } from '@/lib/bookingReceiptAccess';
import { formatAiVerificationNote, type ReceiptDecision } from '@/lib/receiptDecision';
import { createBookingProgressResponse, type ReportBookingProgress } from '@/lib/bookingProgress';

const MAX_RECEIPT_SIZE = 20 * 1024 * 1024;
const RECEIPT_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'avif',
  'heic',
  'bmp',
  'tif',
  'tiff',
  'pdf',
]);

function isValidText(value: string, maximumLength: number): boolean {
  return value.length > 0 && value.length <= maximumLength;
}

export async function POST(request: Request) {
  if (new URL(request.url).searchParams.get('progress') === '1') {
    return createBookingProgressResponse((report) => processBooking(request, report));
  }
  return processBooking(request);
}

async function processBooking(request: Request, report?: ReportBookingProgress): Promise<Response> {
  let uploadedFileId: string | undefined;
  let bookingCreated = false;
  try {
    report?.('uploading');
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > MAX_RECEIPT_SIZE + 1024 * 1024) {
      return NextResponse.json({ error: 'The booking request is too large.' }, { status: 413 });
    }

    const formData = await request.formData();
    const providerId = String(formData.get('providerId') ?? '');
    const serviceId = String(formData.get('serviceId') ?? '');
    const bookingDate = String(formData.get('bookingDate') ?? '');
    const startTime = String(formData.get('startTime') ?? '');
    const clientName = String(formData.get('clientName') ?? '').trim();
    const clientWhatsapp = String(formData.get('clientWhatsapp') ?? '').trim();
    const locationMode = String(formData.get('locationMode') ?? '');
    const clientAddress = String(formData.get('clientAddress') ?? '').trim();
    const notes = String(formData.get('notes') ?? '').trim();
    const receiptEntry = formData.get('receipt');
    const receipt = receiptEntry instanceof File && receiptEntry.size > 0 ? receiptEntry : undefined;

    if (
      !providerId ||
      !serviceId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(bookingDate) ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)
    ) {
      return NextResponse.json({ error: 'Choose a valid provider, service, date, and time.' }, { status: 400 });
    }
    if (
      !isValidText(clientName, 256) ||
      !isValidText(clientWhatsapp, 32) ||
      (locationMode !== 'studio' && locationMode !== 'home') ||
      (locationMode === 'home' && !isValidText(clientAddress, 1024)) ||
      clientAddress.length > 1024 ||
      notes.length > 4096
    ) {
      return NextResponse.json({ error: 'Review the booking details and try again.' }, { status: 400 });
    }
    if (receipt) {
      const extension = receipt.name.split('.').pop()?.toLowerCase();
      const isImage = receipt.type.startsWith('image/');
      if (
        receipt.size > MAX_RECEIPT_SIZE ||
        !extension ||
        !RECEIPT_EXTENSIONS.has(extension) ||
        (!isImage && receipt.type !== 'application/pdf')
      ) {
        return NextResponse.json({ error: 'Upload a supported image or PDF receipt up to 20 MB.' }, { status: 400 });
      }
    }

    const { tablesDB, storage, databaseId, receiptsBucketId } = getAppwriteServerServices();
    const provider = await tablesDB.getRow<Provider & Models.Row>(
      databaseId,
      'providers',
      providerId,
    );
    const service = await tablesDB.getRow<Service & Models.Row>(
      databaseId,
      'services',
      serviceId,
    );
    if (!provider.isActive || !service.isActive || service.providerId !== provider.$id) {
      return NextResponse.json({ error: 'This provider or service is no longer available.' }, { status: 400 });
    }
    if (getProviderAccessState(provider).isExpired) {
      return NextResponse.json({ error: 'This studio is temporarily not accepting online bookings.' }, { status: 403 });
    }
    if (locationMode === 'home' && !provider.offersHomeService) {
      return NextResponse.json({ error: 'This provider does not offer home appointments.' }, { status: 400 });
    }

    const bookings = await getProviderAvailability(provider, bookingDate);
    const relatedServices = await listAllRows<Service & Models.Row>(
      tablesDB,
      databaseId,
      'services',
      [Query.equal('providerId', provider.$id)],
    );
    const slots = generateAvailableTimeSlots({
      provider,
      service,
      date: bookingDate,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers: Object.fromEntries(
        relatedServices.map((row) => [row.$id, row.bufferMinutes]),
      ),
    });
    const slot = slots.find((availableSlot) => availableSlot.startTime === startTime);
    if (!slot) {
      return NextResponse.json(
        { error: 'That time is no longer available. Choose another available time.' },
        { status: 409 },
      );
    }

    const depositRequired = Math.min(
      service.fullPrice,
      service.depositAmount > 0
        ? service.depositAmount
        : calculateDepositAmount(service.fullPrice, provider.depositPercent),
    );
    if (receipt) {
      const uploaded = await storage.createFile(receiptsBucketId, ID.unique(), receipt);
      uploadedFileId = uploaded.$id;
    }

    const bookingData = {
      providerId: provider.$id,
      serviceId: service.$id,
      clientName,
      clientWhatsapp,
      bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      locationMode,
      ...(locationMode === 'home' ? { clientAddress } : {}),
      totalPrice: service.fullPrice,
      depositRequired,
      ...(uploadedFileId
        ? {
            depositReceiptUrl: getReceiptViewUrl(uploadedFileId),
          }
        : {}),
      depositStatus: uploadedFileId ? 'pending_review' : 'unpaid',
      bookingStatus: 'pending',
      qrToken: crypto.randomUUID(),
      qrStatus: 'active',
      ...(notes ? { notes } : {}),
    } satisfies Partial<Booking>;

    const booking = await tablesDB.createRow({
      databaseId,
      tableId: 'bookings',
      rowId: ID.unique(),
      data: bookingData,
    });
    bookingCreated = true;
    if (receipt && receipt.type.startsWith('image/')) report?.('verifying');
    else report?.('finalizing');

    let bookingStatus: Booking['bookingStatus'] = 'pending';
    let depositStatus: Booking['depositStatus'] = uploadedFileId ? 'pending_review' : 'unpaid';
    let verificationMessage: string | undefined;
    let receiptOutcome: ReceiptDecision | 'none' = 'none';
    let qrPassUrl: string | undefined;
    if (receipt && uploadedFileId) {
      const currencyMode = service.currencyMode || provider.currencyMode || 'SDG';
      const currency = currencyMode === 'EGP' || currencyMode === 'BOTH' ? 'EGP' : 'SDG';
      let aiResult = {
        decision: 'unverified' as ReceiptDecision,
        transactionRef: null as string | null,
        note: 'Automatic verification was not performed for this receipt.',
        userMessage: 'We could not verify this image automatically. Please upload a clearer payment receipt or contact the studio for help.',
      };

      if (receipt.type.startsWith('image/')) {
        try {
          aiResult = await verifyDepositReceiptWithAI({
            imageBuffer: Buffer.from(await receipt.arrayBuffer()),
            mimeType: receipt.type,
            expectedAmount: depositRequired,
            currency,
            bookingCreatedAt: booking.$createdAt ?? new Date().toISOString(),
            studioPaymentHandles: {
              instapay: provider.instapayHandle,
              vodafoneCash: provider.vodafoneCashNumber,
              bankak: provider.bankakAccount,
            },
            bookingId: booking.$id,
          });
        } catch (verificationError) {
          console.error('[bookings] Receipt verification could not be completed.', {
            bookingId: booking.$id,
            error: verificationError,
          });
          aiResult = {
            decision: 'unverified',
            transactionRef: null,
            note: verificationError instanceof Error ? verificationError.message : 'Receipt verification could not be completed.',
            userMessage: 'We could not verify this image automatically. Please upload a clearer payment receipt or contact the studio for help.',
          };
        }
      }

      report?.('finalizing');
      try {
        const latest = await tablesDB.getRow<Booking & Models.Row>(databaseId, 'bookings', booking.$id);
        if (latest.bookingStatus === 'pending') {
          const autoApproved = provider.autoApproveDeposits === true && aiResult.decision === 'verified';
          bookingStatus = autoApproved ? 'confirmed' : 'pending';
          depositStatus = autoApproved ? 'verified' : 'pending_review';
          const updated = await tablesDB.updateRow<Booking & Models.Row>({
            databaseId,
            tableId: 'bookings',
            rowId: booking.$id,
            data: {
              bookingStatus,
              depositStatus,
              ...(autoApproved ? { qrStatus: 'active' as const } : {}),
              aiVerificationNote: formatAiVerificationNote(aiResult.decision, aiResult.note),
              ...(aiResult.transactionRef ? { depositTransactionRef: aiResult.transactionRef } : {}),
            },
          });
          bookingStatus = updated.bookingStatus;
          depositStatus = updated.depositStatus;
          if (bookingStatus === 'confirmed' && updated.qrToken) {
            qrPassUrl = new URL(`/check-in/${encodeURIComponent(updated.qrToken)}`, request.url).toString();
          }
          receiptOutcome = aiResult.decision;
        } else {
          bookingStatus = latest.bookingStatus;
          depositStatus = latest.depositStatus;
          receiptOutcome = latest.depositStatus === 'verified' ? 'verified' : 'unverified';
          if (latest.bookingStatus === 'confirmed' && latest.qrToken) {
            qrPassUrl = new URL(`/check-in/${encodeURIComponent(latest.qrToken)}`, request.url).toString();
          }
        }
      } catch (verificationUpdateError) {
        console.error('[bookings] Receipt was saved but verification status could not be updated.', {
          bookingId: booking.$id,
          error: verificationUpdateError,
        });
        receiptOutcome = 'unverified';
      }

      if (bookingStatus === 'confirmed' && depositStatus === 'verified') {
        verificationMessage = 'Your deposit was verified automatically and your booking is confirmed.';
      } else if (receiptOutcome === 'rejected') {
        verificationMessage = `${aiResult.userMessage} You can upload a replacement receipt here, or message ${provider.name} on WhatsApp.`;
      } else if (receiptOutcome === 'verified') {
        verificationMessage = 'Your transfer details were verified. The studio owner will confirm your booking shortly.';
      } else if (receipt.type === 'application/pdf') {
        verificationMessage = `Your receipt is queued for ${provider.name} to review. Please wait for the studio team to update you.`;
      } else {
        verificationMessage = aiResult.userMessage;
      }
    }

    return NextResponse.json({
      bookingId: booking.$id,
      bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      totalPrice: service.fullPrice,
      depositRequired,
      locationMode,
      bookingStatus,
      depositStatus,
      receiptOutcome,
      receiptAccessToken: createBookingReceiptAccessToken(booking.$id),
      ...(qrPassUrl ? { qrPassUrl } : {}),
      ...(verificationMessage ? { verificationMessage } : {}),
    });
  } catch (error) {
    if (uploadedFileId && !bookingCreated) {
      try {
        const { storage, receiptsBucketId } = getAppwriteServerServices();
        await storage.deleteFile(receiptsBucketId, uploadedFileId);
      } catch (cleanupError) {
        const originalMessage = error instanceof Error ? error.message : 'Booking creation failed.';
        const cleanupMessage =
          cleanupError instanceof Error ? cleanupError.message : 'Receipt cleanup failed.';
        return NextResponse.json(
          { error: `${originalMessage} The uploaded receipt could not be removed: ${cleanupMessage}` },
          { status: 500 },
        );
      }
    }

    const message = error instanceof Error ? error.message : 'Could not create the booking.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
