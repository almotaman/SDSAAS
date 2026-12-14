import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import {
  getAppwriteServerServices,
  getProviderAvailability,
  getReceiptViewUrl,
  ID,
  listAllRows,
  listProviderPublicSpecialists,
  Query,
} from '@/lib/appwriteServer';
import {
  generateAvailableTimeSlots,
  type Booking,
  type Provider,
  type Service,
} from '@/types/booking';
import type { Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import { getProviderAccessState } from '@/lib/subscription';
import { verifyDepositReceiptWithAI } from '@/lib/aiReceiptVerifier';
import { createBookingReceiptAccessToken } from '@/lib/bookingReceiptAccess';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import { formatAiVerificationNote, type ReceiptDecision } from '@/lib/receiptDecision';
import { createBookingProgressResponse, type ReportBookingProgress } from '@/lib/bookingProgress';
import {
  buildCompositeSlotService,
  computeMultiServiceQuote,
  formatBookingNotes,
  resolveAvailableCurrencyLines,
  resolveSelectedServices,
  sanitizeSelectedServiceIds,
  type PublicSpecialist,
} from '@/lib/multiServiceBooking';
import {
  computeConfiguredBookingQuote,
  parseServiceConfig,
  parseStoreConfig,
  type ServiceItemSelectionInput,
} from '@/lib/storefrontConfig';
import { notifyOpsOnBookingEvent } from '@/lib/opsBotNotify';
import { sendTelegramMessage, verifyTelegramInitData } from '@/lib/telegram';
import { sendTelegramBookingConfirmation } from '@/lib/telegramBookingConfirmation';

const MAX_RECEIPT_SIZE = 20 * 1024 * 1024;

function isValidText(value: string, maximumLength: number): boolean {
  return value.length > 0 && value.length <= maximumLength;
}

async function generateQrDataUrl(qrPassUrl: string): Promise<string | undefined> {
  try {
    return await QRCode.toDataURL(qrPassUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#201916', light: '#ffffff' },
    });
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'public-booking', limit: 15, windowMs: 5 * 60 * 1000 });
  if (limited) return limited;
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
    const serviceIdsEntries = formData.getAll('serviceIds');
    const serviceIdFallback = formData.get('serviceId');
    const parsedServiceIds = sanitizeSelectedServiceIds(
      serviceIdsEntries.length > 0 ? serviceIdsEntries : undefined,
      serviceIdFallback,
    );
    const bookingDate = String(formData.get('bookingDate') ?? '');
    const startTime = String(formData.get('startTime') ?? '');
    const clientName = String(formData.get('clientName') ?? '').trim();
    const clientWhatsapp = String(formData.get('clientWhatsapp') ?? '').trim();
    const locationMode = String(formData.get('locationMode') ?? '');
    const clientAddress = String(formData.get('clientAddress') ?? '').trim();
    const notes = String(formData.get('notes') ?? '').trim();
    const rawSpecialistId = String(formData.get('specialistId') ?? '').trim();
    const specialistId = rawSpecialistId && rawSpecialistId !== 'any' ? rawSpecialistId : '';
    const rawCurrency = String(formData.get('currency') ?? '').trim().toUpperCase();
    const requestedCurrency: 'EGP' | 'SDG' | undefined =
      rawCurrency === 'EGP' || rawCurrency === 'SDG' ? rawCurrency : undefined;
    const telegramInitData = String(formData.get('telegramInitData') ?? '').trim();
    const rawItemConfigs = String(formData.get('itemConfigs') ?? '').trim();
    const rawIntakeAnswers = String(formData.get('intakeAnswers') ?? '').trim();
    const policyAccepted = String(formData.get('policyAccepted') ?? '') === 'true';
    const receiptEntry = formData.get('receipt');
    const receipt = receiptEntry instanceof File && receiptEntry.size > 0 ? receiptEntry : undefined;

    let itemSelections: ServiceItemSelectionInput[] = [];
    if (rawItemConfigs) {
      try {
        const parsed = JSON.parse(rawItemConfigs) as unknown;
        if (Array.isArray(parsed)) {
          itemSelections = parsed
            .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
            .map((entry) => ({
              serviceId: typeof entry.serviceId === 'string' ? entry.serviceId.trim() : '',
              qty: typeof entry.qty === 'number' ? entry.qty : undefined,
              variantId: typeof entry.variantId === 'string' ? entry.variantId.trim() : undefined,
              addonIds: Array.isArray(entry.addonIds)
                ? entry.addonIds.filter((id): id is string => typeof id === 'string')
                : undefined,
            }))
            .filter((entry) => Boolean(entry.serviceId));
        }
      } catch {
        return NextResponse.json({ error: 'Invalid service options submitted.' }, { status: 400 });
      }
    }

    let submittedIntakeAnswers: Record<string, string> = {};
    if (rawIntakeAnswers) {
      try {
        const parsed = JSON.parse(rawIntakeAnswers) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string') {
              submittedIntakeAnswers[k.trim()] = v.trim().slice(0, 300);
            }
          }
        }
      } catch {
        return NextResponse.json({ error: 'Invalid booking questions response.' }, { status: 400 });
      }
    }

    if (rawCurrency && !requestedCurrency) {
      return NextResponse.json({ error: 'Choose a valid currency.' }, { status: 400 });
    }
    if (specialistId && !isValidAppwriteId(specialistId)) {
      return NextResponse.json({ error: 'Choose a valid specialist.' }, { status: 400 });
    }
    if (
      !isValidAppwriteId(providerId) ||
      !parsedServiceIds.ok ||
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

    let receiptBuffer: Buffer | undefined;
    let verifiedReceipt: { mimeType: string; extension: string } | undefined;
    if (receipt) {
      if (receipt.size > MAX_RECEIPT_SIZE) {
        return NextResponse.json({ error: 'Upload a supported image or PDF receipt up to 20 MB.' }, { status: 400 });
      }
      receiptBuffer = Buffer.from(await receipt.arrayBuffer());
      const validation = validateUploadedMedia(receiptBuffer, receipt.type, {
        allowPdf: true,
        maxBytes: MAX_RECEIPT_SIZE,
      });
      if (!validation.ok) {
        return NextResponse.json({ error: 'Upload a supported image or PDF receipt up to 20 MB.' }, { status: 400 });
      }
      verifiedReceipt = { mimeType: validation.mimeType, extension: validation.extension };
    }

    const { tablesDB, storage, databaseId, receiptsBucketId } = getAppwriteServerServices();
    let provider: Provider & Models.Row;
    try {
      provider = await tablesDB.getRow<Provider & Models.Row>(databaseId, 'providers', providerId);
    } catch {
      return NextResponse.json({ error: 'This provider or service is no longer available.' }, { status: 400 });
    }
    if (!provider.isActive) {
      return NextResponse.json({ error: 'This provider or service is no longer available.' }, { status: 400 });
    }
    if (getProviderAccessState(provider).isExpired) {
      return NextResponse.json({ error: 'This studio is temporarily not accepting online bookings.' }, { status: 403 });
    }
    if (locationMode === 'home' && !provider.offersHomeService) {
      return NextResponse.json({ error: 'This provider does not offer home appointments.' }, { status: 400 });
    }

    let verifiedTelegramId: string | undefined;
    if (telegramInitData) {
      if (!provider.telegramBotToken) {
        return NextResponse.json({ error: 'Telegram booking is not enabled for this studio.' }, { status: 400 });
      }
      const tgUser = verifyTelegramInitData(telegramInitData, provider.telegramBotToken);
      if (!tgUser) {
        return NextResponse.json({ error: 'Telegram sign-in expired. Close and reopen the mini app.' }, { status: 401 });
      }
      verifiedTelegramId = String(tgUser.id);
    }

    const [bookings, providerServices, specialists] = await Promise.all([
      getProviderAvailability(provider, bookingDate),
      listAllRows<Service & Models.Row>(
        tablesDB,
        databaseId,
        'services',
        [
          Query.equal('providerId', provider.$id),
          Query.select([
            '$id',
            'providerId',
            'title',
            'category',
            'durationMinutes',
            'bufferMinutes',
            'fullPrice',
            'depositAmount',
            'imageUrl',
            'description',
            'isActive',
            'currencyMode',
            'priceEgp',
            'priceSdg',
            'serviceConfig',
          ]),
        ],
      ),
      specialistId ? listProviderPublicSpecialists(provider.$id) : Promise.resolve<PublicSpecialist[]>([]),
    ]);

    const selectedServices = resolveSelectedServices(provider.$id, providerServices, parsedServiceIds.ids);
    if (!selectedServices) {
      return NextResponse.json({ error: 'One or more selected services are no longer available.' }, { status: 400 });
    }

    let chosenSpecialist: PublicSpecialist | undefined;
    if (specialistId) {
      chosenSpecialist = specialists.find((entry) => entry.$id === specialistId);
      if (!chosenSpecialist) {
        return NextResponse.json({ error: 'The selected specialist is no longer available.' }, { status: 400 });
      }
    }

    const availableCurrencyLines = resolveAvailableCurrencyLines(provider, selectedServices);
    const quoteCurrency =
      requestedCurrency ?? (availableCurrencyLines.length > 0 ? availableCurrencyLines[0].currency : undefined);

    let quote;
    try {
      quote = computeMultiServiceQuote(provider, selectedServices, quoteCurrency);
    } catch (quoteError) {
      return NextResponse.json(
        { error: quoteError instanceof Error ? quoteError.message : 'Selected services could not be priced together.' },
        { status: 400 },
      );
    }

    const compositeService = buildCompositeSlotService(selectedServices);
    const slots = generateAvailableTimeSlots({
      provider,
      service: compositeService,
      date: bookingDate,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers: Object.fromEntries(
        providerServices.map((row) => [row.$id, row.bufferMinutes]),
      ),
    });
    const slot = slots.find((availableSlot) => availableSlot.startTime === startTime);
    if (!slot) {
      return NextResponse.json(
        { error: 'That time is no longer available. Choose another available time.' },
        { status: 409 },
      );
    }

    const primaryService = selectedServices[0];
    const effectiveCurrency: 'EGP' | 'SDG' =
      requestedCurrency ||
      availableCurrencyLines[0]?.currency ||
      (primaryService.currencyMode === 'EGP'
        ? 'EGP'
        : primaryService.currencyMode === 'SDG'
          ? 'SDG'
          : provider.currencyMode === 'SDG'
            ? 'SDG'
            : provider.currencyMode === 'EGP'
              ? 'EGP'
              : 'EGP');

    // Enforce required prep checklist & custom intake questions defined on selected services.
    const requiredChecklists = selectedServices
      .map((svc) => parseServiceConfig(svc.serviceConfig).prepChecklist)
      .filter(Boolean);
    if (requiredChecklists.length > 0 && !policyAccepted) {
      return NextResponse.json(
        { error: 'Please confirm the required preparation/policy checklist before booking.' },
        { status: 400 },
      );
    }

    const requiredQuestions = [
      ...new Set(
        selectedServices.flatMap((svc) => parseServiceConfig(svc.serviceConfig).intakeQuestions),
      ),
    ];
    const verifiedIntakePairs: Array<{ question: string; answer: string }> = [];
    for (const question of requiredQuestions) {
      const answer = submittedIntakeAnswers[question] ?? '';
      if (!answer) {
        return NextResponse.json(
          { error: `Please answer: ${question}` },
          { status: 400 },
        );
      }
      verifiedIntakePairs.push({ question, answer });
    }

    const configuredQuote = computeConfiguredBookingQuote({
      provider,
      services: selectedServices,
      selections: itemSelections,
      currency: effectiveCurrency,
      locationMode,
    });
    const hasConfiguredLineDetails = configuredQuote.lines.some(
      (line) => line.qty > 1 || Boolean(line.unitLabel) || Boolean(line.variantLabel) || line.addonLabels.length > 0,
    );
    const onSiteFeeNote =
      configuredQuote.onSiteFee > 0
        ? `${configuredQuote.onSiteFee} ${effectiveCurrency} on-site travel fee included`
        : configuredQuote.distanceFeeTbd
          ? 'Travel fee determined by distance & address'
          : undefined;

    if (receipt && receiptBuffer && verifiedReceipt) {
      const uploaded = await storage.createFile(
        receiptsBucketId,
        ID.unique(),
        InputFile.fromBuffer(receiptBuffer, `booking-receipt.${verifiedReceipt.extension}`),
      );
      uploadedFileId = uploaded.$id;
    }

    const noDepositAutoConfirm = configuredQuote.depositRequired === 0;
    const formattedNotes = formatBookingNotes({
      services: selectedServices,
      totalDurationMinutes: quote.totalDurationMinutes,
      specialist: chosenSpecialist,
      clientNotes: notes,
      telegramCurrency: effectiveCurrency,
      ...(hasConfiguredLineDetails ? { itemSummaries: configuredQuote.lines.map((l) => l.summaryText) } : {}),
      ...(onSiteFeeNote ? { onSiteFeeNote } : {}),
      ...(verifiedIntakePairs.length > 0 ? { intakeAnswers: verifiedIntakePairs } : {}),
    });

    const bookingData = {
      providerId: provider.$id,
      serviceId: primaryService.$id,
      clientName,
      clientWhatsapp,
      bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      locationMode,
      ...(locationMode === 'home' ? { clientAddress } : {}),
      totalPrice: configuredQuote.totalPrice,
      depositRequired: configuredQuote.depositRequired,
      ...(uploadedFileId ? { depositReceiptUrl: getReceiptViewUrl(uploadedFileId) } : {}),
      depositStatus: uploadedFileId ? 'pending_review' : noDepositAutoConfirm ? 'verified' : 'unpaid',
      bookingStatus: noDepositAutoConfirm ? 'confirmed' : 'pending',
      qrToken: crypto.randomUUID(),
      qrStatus: 'active',
      paymentShareToken: `pay_${crypto.randomUUID().replace(/-/g, '')}`,
      ...(verifiedTelegramId ? { telegramChatId: verifiedTelegramId, telegramUserId: verifiedTelegramId } : {}),
      ...(formattedNotes ? { notes: formattedNotes } : {}),
    } satisfies Partial<Booking>;

    const booking = await tablesDB.createRow<Booking & Models.Row>({
      databaseId,
      tableId: 'bookings',
      rowId: ID.unique(),
      data: bookingData,
    });
    bookingCreated = true;
    if (verifiedReceipt?.mimeType.startsWith('image/')) report?.('verifying');
    else report?.('finalizing');

    let bookingStatus: Booking['bookingStatus'] = booking.bookingStatus;
    let depositStatus: Booking['depositStatus'] = booking.depositStatus;
    let verificationMessage: string | undefined;
    let receiptOutcome: ReceiptDecision | 'none' = 'none';
    const baseQrPassUrl = booking.qrToken
      ? new URL(`/check-in/${encodeURIComponent(booking.qrToken)}`, request.url).toString()
      : undefined;
    let qrPassUrl: string | undefined = baseQrPassUrl;

    if (noDepositAutoConfirm && baseQrPassUrl) {
      verificationMessage = 'تم تأكيد حجزك! مش مطلوب عربون، الكود جاهز للدخول. / Confirmed! No deposit needed—show this QR at the door.';
    } else if (!receipt) {
      verificationMessage = 'حجزنا لك الموعد مبدئياً. ادفع العربون وارفع الإيصال عشان يتأكد، والكود هيتفعل فور التأكيد. / Slot held! Send deposit & upload receipt—your QR will activate once confirmed.';
    }

    if (receipt && receiptBuffer && verifiedReceipt && uploadedFileId) {
      let aiResult = {
        decision: 'unverified' as ReceiptDecision,
        transactionRef: null as string | null,
        note: 'Automatic verification was not performed for this receipt.',
        userMessage: 'We could not verify this image automatically. Please upload a clearer payment receipt or contact the studio for help.',
      };

      if (verifiedReceipt.mimeType.startsWith('image/')) {
        try {
          aiResult = await verifyDepositReceiptWithAI({
            imageBuffer: receiptBuffer,
            mimeType: verifiedReceipt.mimeType,
            expectedAmount: configuredQuote.depositRequired,
            currency: effectiveCurrency,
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
          let duplicateRace = false;
          if (provider.autoApproveDeposits === true && aiResult.decision === 'verified' && aiResult.transactionRef) {
            const existingRefs = await listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
              Query.equal('depositTransactionRef', aiResult.transactionRef),
            ]);
            duplicateRace = existingRefs.some((row) =>
              row.$id !== booking.$id &&
              (row.bookingStatus === 'confirmed' || row.bookingStatus === 'checked_in'),
            );
          }
          const autoApproved = provider.autoApproveDeposits === true && aiResult.decision === 'verified' && !duplicateRace;
          bookingStatus = autoApproved ? 'confirmed' : 'pending';
          depositStatus = autoApproved ? 'verified' : 'pending_review';
          const effectiveDecision: ReceiptDecision = duplicateRace ? 'unverified' : aiResult.decision;
          const effectiveNote = duplicateRace
            ? 'This transaction reference has already appeared on another confirmed booking.'
            : aiResult.note;
          const updated = await tablesDB.updateRow<Booking & Models.Row>({
            databaseId,
            tableId: 'bookings',
            rowId: booking.$id,
            data: {
              bookingStatus,
              depositStatus,
              ...(autoApproved ? { qrStatus: 'active' as const } : {}),
              aiVerificationNote: formatAiVerificationNote(effectiveDecision, effectiveNote),
              ...(aiResult.transactionRef ? { depositTransactionRef: aiResult.transactionRef } : {}),
            },
          });
          bookingStatus = updated.bookingStatus;
          depositStatus = updated.depositStatus;
          if (bookingStatus === 'confirmed' && updated.qrToken) {
            qrPassUrl = new URL(`/check-in/${encodeURIComponent(updated.qrToken)}`, request.url).toString();
          }
          receiptOutcome = effectiveDecision;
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
        verificationMessage = 'تم تأكيد الدفع وحجزك مؤكد! ورّي الكود ده عند الوصول. / Payment verified & booking confirmed! Show this QR when you arrive.';
      } else if (receiptOutcome === 'rejected') {
        verificationMessage = `${aiResult.userMessage}\nجرب ترفع صورة أوضح للإيصال أو راسل ${provider.name} على واتساب. / Upload a clearer receipt or message ${provider.name} on WhatsApp.`;
      } else if (receiptOutcome === 'verified') {
        verificationMessage = 'وصلنا الإيصال! جاري المراجعة وتأكيد الموعد قريب جداً. / Receipt looks good! Your booking will be confirmed soon.';
      } else if (verifiedReceipt.mimeType === 'application/pdf') {
        verificationMessage = `وصلنا ملف الإيصال! ${provider.name} هيراجعه ويأكدلك قريب. / Receipt received! ${provider.name} will check it and confirm soon.`;
      } else {
        verificationMessage = aiResult.userMessage;
      }
    }

    const qrDataUrl = qrPassUrl ? await generateQrDataUrl(qrPassUrl) : undefined;
    const storeCfg = parseStoreConfig(provider.storeConfig);

    if (verifiedTelegramId && provider.telegramBotToken) {
      const summaryService: Service = {
        ...primaryService,
        title: configuredQuote.lines.map((l) => l.summaryText).join(' + ') || quote.titlesSummary,
      };
      try {
        if (bookingStatus === 'confirmed') {
          await sendTelegramBookingConfirmation(provider, { ...booking, bookingStatus, depositStatus }, summaryService);
        } else if (depositStatus === 'unpaid' && configuredQuote.depositRequired > 0) {
          const paymentMsg = [
            `أهلاً! حجزنا لك مبدئياً: ${summaryService.title} (${bookingDate} · ${slot.startTime}–${slot.endTime})`,
            `العربون المطلوب: ${configuredQuote.depositRequired} ${effectiveCurrency}`,
            provider.instapayHandle ? `InstaPay: ${provider.instapayHandle}` : '',
            provider.vodafoneCashNumber ? `فودافون كاش / Vodafone Cash: ${provider.vodafoneCashNumber}` : '',
            provider.bankakAccount ? `بنكك / Bankak: ${provider.bankakAccount}` : '',
            storeCfg.paymentNote ? `⚠️ ${storeCfg.paymentNote}` : '',
            'حول العربون وابعت صورة الإيصال هنا عشان يتأكد الحجز فوراً! ✅',
            '',
            `Hi! Your slot is held (${bookingDate} · ${slot.startTime}–${slot.endTime}). Send deposit (${configuredQuote.depositRequired} ${effectiveCurrency}) and reply here with your receipt photo!`,
          ].filter(Boolean).join('\n');
          await sendTelegramMessage(provider.telegramBotToken, verifiedTelegramId, paymentMsg);
        }
      } catch (telegramNotifyError) {
        console.warn('[bookings] Booking saved, but Telegram notification could not be sent.', {
          bookingId: booking.$id,
          error: telegramNotifyError,
        });
      }
    }

    await notifyOpsOnBookingEvent({
      provider,
      booking: { ...booking, bookingStatus, depositStatus },
      services: selectedServices,
      eventType: uploadedFileId ? 'receipt_uploaded' : 'new_booking',
    }).catch(() => {});

    return NextResponse.json({
      bookingId: booking.$id,
      bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      totalPrice: configuredQuote.totalPrice,
      depositRequired: configuredQuote.depositRequired,
      totalDurationMinutes: configuredQuote.totalDurationMinutes,
      serviceIds: quote.serviceIds,
      serviceTitles: configuredQuote.lines.map((l) => l.summaryText),
      ...(chosenSpecialist ? { specialistName: chosenSpecialist.name } : {}),
      currency: effectiveCurrency,
      locationMode,
      bookingStatus,
      depositStatus,
      receiptOutcome,
      receiptAccessToken: createBookingReceiptAccessToken(booking.$id),
      paymentShareToken: booking.paymentShareToken ?? bookingData.paymentShareToken,
      paymentShareUrl: `/pay/${booking.paymentShareToken ?? bookingData.paymentShareToken}`,
      ...(qrPassUrl ? { qrPassUrl } : {}),
      ...(qrDataUrl ? { qrDataUrl } : {}),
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
