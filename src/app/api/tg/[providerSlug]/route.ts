import { NextResponse } from 'next/server';
import { ID, Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { verifyTelegramInitData, sendTelegramMessage } from '@/lib/telegram';
import { notifyTelegramBookingStatusChange, sendTelegramBookingConfirmation } from '@/lib/telegramBookingConfirmation';
import { calculateDepositAmount, generateAvailableTimeSlots, type Booking, type Provider, type Service } from '@/types/booking';
import { servicePriceLines } from '@/lib/currencyPricing';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import {
  buildCompositeSlotService,
  parseBookingNotes,
  resolveSelectedServices,
} from '@/lib/multiServiceBooking';
import { isValidAppwriteId, isValidProviderSlug } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import { getProviderAccessState } from '@/lib/subscription';

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export async function POST(request: Request, { params }: { params: Promise<{ providerSlug: string }> }) {
  const limited = enforceRateLimit(request, { scope: 'telegram-mini-app', limit: 30, windowMs: 60 * 1000 });
  if (limited) return limited;
  try {
    const { providerSlug } = await params;
    if (!isValidProviderSlug(providerSlug)) {
      return NextResponse.json({ error: 'This Telegram mini app is unavailable.' }, { status: 404 });
    }
    const body = await request.json() as Record<string, unknown>;
    const initData = typeof body.initData === 'string' ? body.initData : '';
    const action = String(body.action ?? '');
    const app = getAppwriteServerServices();
    const providers = await listAllRows<Provider & Models.Row>(app.tablesDB, app.databaseId, 'providers', [Query.equal('slug', providerSlug)]);
    const provider = providers.find((row) => row.isActive);
    if (!provider?.telegramBotToken) return NextResponse.json({ error: 'This Telegram mini app is unavailable.' }, { status: 404 });
    const user = verifyTelegramInitData(initData, provider.telegramBotToken);
    if (!user) return NextResponse.json({ error: 'Telegram sign-in expired. Close and reopen the mini app.' }, { status: 401 });
    const telegramUserId = String(user.id);
    const chatId = String(user.id);

    if (action === 'list') {
      const [rows, providerServices] = await Promise.all([
        listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [
          Query.equal('providerId', provider.$id),
        ]),
        listAllRows<Service & Models.Row>(app.tablesDB, app.databaseId, 'services', [
          Query.equal('providerId', provider.$id),
          Query.select(['$id', 'title', 'durationMinutes']),
        ]),
      ]);
      const bookings = rows.filter((row) => row.telegramUserId === telegramUserId && row.bookingDate >= cairoToday() && (row.bookingStatus === 'pending' || row.bookingStatus === 'confirmed'))
        .sort((a, b) => `${a.bookingDate} ${a.startTime}`.localeCompare(`${b.bookingDate} ${b.startTime}`));
      return NextResponse.json({
        bookings: bookings.map((row) => {
          const parsed = parseBookingNotes(row.notes, providerServices, row.serviceId);
          return {
            $id: row.$id,
            bookingDate: row.bookingDate,
            startTime: row.startTime,
            endTime: row.endTime,
            bookingStatus: row.bookingStatus,
            serviceId: row.serviceId,
            serviceIds: parsed.serviceIds,
            serviceTitle: parsed.serviceNames.join(' + ') || undefined,
          };
        }),
      });
    }

    if (action === 'cancel') {
      const bookingId = String(body.bookingId ?? '');
      if (!isValidAppwriteId(bookingId)) {
        return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
      }
      const booking = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
      if (booking.providerId !== provider.$id || booking.telegramUserId !== telegramUserId || !['pending', 'confirmed'].includes(booking.bookingStatus) || booking.bookingDate < cairoToday()) {
        return NextResponse.json({ error: 'This booking can no longer be cancelled here.' }, { status: 403 });
      }
      const cancelled = await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: { bookingStatus: 'cancelled' },
      });
      let notificationWarning: string | undefined;
      try {
        const service = await app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', booking.serviceId);
        await notifyTelegramBookingStatusChange(provider, booking, cancelled, service);
      } catch (notificationError) {
        console.error('[telegram-mini-app] Cancellation saved but Telegram notification failed.', {
          providerId: provider.$id,
          bookingId,
          error: notificationError,
        });
        notificationWarning = 'Cancellation saved, but Telegram could not send the confirmation message.';
      }
      return NextResponse.json({ ok: true, close: true, ...(notificationWarning ? { notificationWarning } : {}) });
    }

    if (action !== 'book' && action !== 'edit') return NextResponse.json({ error: 'Choose a valid mini app action.' }, { status: 400 });
    if (getProviderAccessState(provider).isExpired) return NextResponse.json({ error: 'This studio is temporarily not accepting online bookings.' }, { status: 403 });
    const serviceId = String(body.serviceId ?? '');
    const bookingDate = String(body.bookingDate ?? '');
    const startTime = String(body.startTime ?? '');
    const requestedCurrencyRaw = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : '';
    if (!isValidAppwriteId(serviceId)) {
      return NextResponse.json({ error: 'This service is unavailable.' }, { status: 404 });
    }
    const service = await app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', serviceId);
    if (!service.isActive || service.providerId !== provider.$id) return NextResponse.json({ error: 'This service is unavailable.' }, { status: 404 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate) || bookingDate < cairoToday() || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)) {
      return NextResponse.json({ error: 'Choose a valid date and time.' }, { status: 400 });
    }
    const priceLines = servicePriceLines(provider, service);
    const currency =
      requestedCurrencyRaw || priceLines[0]?.currency || (provider.currencyMode === 'EGP' ? 'EGP' : 'SDG');
    const priceLine = priceLines.find((line) => line.currency === currency);
    if (!priceLine) return NextResponse.json({ error: 'Choose a currency offered for this service.' }, { status: 400 });

    let rescheduleBooking: (Booking & Models.Row) | undefined;
    if (action === 'edit') {
      const editBookingId = String(body.bookingId ?? '');
      if (!isValidAppwriteId(editBookingId)) {
        return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
      }
      rescheduleBooking = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', editBookingId);
      if (rescheduleBooking.providerId !== provider.$id || rescheduleBooking.telegramUserId !== telegramUserId || !['pending', 'confirmed'].includes(rescheduleBooking.bookingStatus) || rescheduleBooking.bookingDate < cairoToday()) {
        return NextResponse.json({ error: 'Only upcoming pending bookings can be rescheduled here.' }, { status: 403 });
      }
      if (rescheduleBooking.serviceId !== service.$id) return NextResponse.json({ error: 'Choose the service from your existing booking.' }, { status: 400 });
    }
    const [bookings, services] = await Promise.all([
      listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [
        Query.equal('providerId', provider.$id),
        Query.equal('bookingDate', bookingDate),
      ]),
      listAllRows<Service & Models.Row>(app.tablesDB, app.databaseId, 'services', [
        Query.equal('providerId', provider.$id),
      ]),
    ]);
    const parsedEdit = rescheduleBooking ? parseBookingNotes(rescheduleBooking.notes, services, rescheduleBooking.serviceId) : null;
    const slotTargetServices = parsedEdit?.serviceIds.length
      ? resolveSelectedServices(provider.$id, services, parsedEdit.serviceIds) ?? [service]
      : [service];
    const slotService = buildCompositeSlotService(slotTargetServices);
    const available = generateAvailableTimeSlots({
      provider, service: slotService, date: bookingDate, workingHours: WORKING_HOURS,
      bookings: bookings.filter((row) => row.$id !== rescheduleBooking?.$id),
      bookedServiceBuffers: Object.fromEntries(services.map((row) => [row.$id, row.bufferMinutes])),
    }).some((slot) => slot.startTime === startTime);
    if (!available) return NextResponse.json({ error: 'That slot is no longer available. Choose another time.' }, { status: 409 });

    if (rescheduleBooking) {
      const endTime = generateAvailableTimeSlots({ provider, service: slotService, date: bookingDate, workingHours: WORKING_HOURS, bookings: bookings.filter((row) => row.$id !== rescheduleBooking!.$id), bookedServiceBuffers: Object.fromEntries(services.map((row) => [row.$id, row.bufferMinutes])) }).find((slot) => slot.startTime === startTime)!.endTime;
      const rescheduled = await app.tablesDB.updateRow<Booking & Models.Row>({ databaseId: app.databaseId, tableId: 'bookings', rowId: rescheduleBooking.$id, data: { bookingDate, startTime, endTime } });
      const summaryService: Service = {
        ...service,
        title: parsedEdit?.serviceNames.join(' + ') || service.title,
      };
      await notifyTelegramBookingStatusChange(provider, rescheduleBooking, rescheduled, summaryService);
      return NextResponse.json({ ok: true, close: true });
    }

    const price = priceLine.amount;
    const depositRequired = Math.min(price, service.depositAmount > 0 ? service.depositAmount : calculateDepositAmount(price, provider.depositPercent));
    const pending = depositRequired > 0;
    const endTime = generateAvailableTimeSlots({ provider, service, date: bookingDate, workingHours: WORKING_HOURS, bookings, bookedServiceBuffers: Object.fromEntries(services.map((row) => [row.$id, row.bufferMinutes])) }).find((slot) => slot.startTime === startTime)!.endTime;
    const qrToken = crypto.randomUUID();
    const paymentShareToken = `pay_${crypto.randomUUID().replace(/-/g, '')}`;
    const bookingData = {
      providerId: provider.$id, serviceId: service.$id,
      clientName: `${user.first_name} ${user.last_name ?? ''}`.trim(),
      clientWhatsapp: `Telegram:${telegramUserId}`,
      bookingDate, startTime, endTime, locationMode: 'studio',
      totalPrice: price, depositRequired,
      depositStatus: pending ? 'unpaid' : 'verified',
      bookingStatus: pending ? 'pending' : 'confirmed',
      qrToken, qrStatus: 'active',
      paymentShareToken,
      telegramChatId: chatId, telegramUserId,
      notes: `Telegram currency: ${currency}`,
    } satisfies Partial<Booking>;
    const created = await app.tablesDB.createRow<Booking & Models.Row>({ databaseId: app.databaseId, tableId: 'bookings', rowId: ID.unique(), data: bookingData });
    const origin = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.zahya.tech').trim().replace(/\/+$/, '');
    const paymentShareUrl = `${origin}/pay/${paymentShareToken}`;
    if (pending) {
      const payment = [
        `Your ${service.title} slot is held pending deposit confirmation.`,
        `Deposit: ${depositRequired} ${currency}.`,
        `InstaPay: ${provider.instapayHandle || 'not provided'}`,
        `Vodafone Cash: ${provider.vodafoneCashNumber || 'not provided'}`,
        `Bankak: ${provider.bankakAccount || 'not provided'}`,
        `💳 Pay or share this payment link (e.g. with family/groom): ${paymentShareUrl}`,
        'Or reply here with a screenshot of your receipt.',
      ].join('\n');
      await sendTelegramMessage(provider.telegramBotToken, chatId, payment);
    } else {
      await sendTelegramBookingConfirmation(provider, created, service);
    }
    return NextResponse.json({
      ok: true,
      close: !pending,
      bookingId: created.$id,
      paymentShareToken,
      paymentShareUrl,
      pendingDeposit: pending,
    });
  } catch (error) {
    console.error('Telegram Mini App request failed', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not update your booking.' }, { status: 500 });
  }
}
