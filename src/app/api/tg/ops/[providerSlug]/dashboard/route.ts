import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { formatCurrency, servicePriceLines } from '@/lib/currencyPricing';
import { formatDurationLabel, parseBookingNotes } from '@/lib/multiServiceBooking';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Booking, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function cairoDateOffset(days: number): string {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string }> },
) {
  const { providerSlug } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-dashboard',
    subject: providerSlug,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: true,
    });
    const app = getAppwriteServerServices();
    const today = cairoDateOffset(0);
    const tomorrow = cairoDateOffset(1);

    const [bookingRows, serviceRows] = await Promise.all([
      listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [
        Query.equal('providerId', actor.provider.$id),
      ]),
      listAllRows<Service & Models.Row>(app.tablesDB, app.databaseId, 'services', [
        Query.equal('providerId', actor.provider.$id),
        Query.select(['$id', 'title', 'category', 'durationMinutes', 'fullPrice', 'currencyMode', 'priceEgp', 'priceSdg', 'isActive']),
      ]),
    ]);

    const sortedBookings = bookingRows
      .filter((b) => b.bookingDate >= today && b.bookingStatus !== 'expired')
      .sort((a, b) => `${a.bookingDate} ${a.startTime}`.localeCompare(`${b.bookingDate} ${b.startTime}`));

    const bookings = sortedBookings.map((booking) => {
      const parsed = parseBookingNotes(booking.notes, serviceRows, booking.serviceId);
      const serviceNames =
        parsed.serviceNames.length > 0
          ? parsed.serviceNames
          : [serviceRows.find((s) => s.$id === booking.serviceId)?.title || 'Service'];
      const durationLabel = parsed.totalDurationMinutes
        ? formatDurationLabel(parsed.totalDurationMinutes)
        : '';
      const assignedToMe =
        actor.role === 'staff' &&
        ((Boolean(parsed.specialistId) && parsed.specialistId === actor.member.$id) ||
          (Boolean(parsed.specialistName) &&
            parsed.specialistName!.toLowerCase() === actor.member.name.toLowerCase()));

      if (actor.role === 'staff') {
        // Strictly strip financial fields & receipt URLs for staff role.
        return {
          $id: booking.$id,
          clientName: booking.clientName,
          bookingDate: booking.bookingDate,
          startTime: booking.startTime,
          endTime: booking.endTime,
          locationMode: booking.locationMode,
          bookingStatus: booking.bookingStatus,
          qrStatus: booking.qrStatus,
          serviceNames,
          durationLabel,
          specialistName: parsed.specialistName || '',
          clientNotes: parsed.clientNotes || '',
          assignedToMe,
        };
      }

      return {
        $id: booking.$id,
        clientName: booking.clientName,
        clientWhatsapp: booking.clientWhatsapp,
        clientAddress: booking.clientAddress || '',
        bookingDate: booking.bookingDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        locationMode: booking.locationMode,
        bookingStatus: booking.bookingStatus,
        depositStatus: booking.depositStatus,
        qrStatus: booking.qrStatus,
        totalPrice: booking.totalPrice,
        depositRequired: booking.depositRequired,
        currency: resolveReceiptCurrency(booking, serviceRows, actor.provider),
        hasReceipt: Boolean(booking.depositReceiptUrl),
        aiVerificationNote: booking.aiVerificationNote || '',
        serviceNames,
        durationLabel,
        specialistName: parsed.specialistName || '',
        clientNotes: parsed.clientNotes || '',
        assignedToMe: false,
      };
    });

    const todayConfirmed = bookingRows.filter(
      (b) => b.bookingDate === today && ['confirmed', 'checked_in', 'completed'].includes(b.bookingStatus),
    );
    const todayRevenueByCurrency = { EGP: 0, SDG: 0 };
    const todayDepositsByCurrency = { EGP: 0, SDG: 0 };
    for (const b of todayConfirmed) {
      const ccy = resolveReceiptCurrency(b, serviceRows, actor.provider);
      todayRevenueByCurrency[ccy] += Number(b.totalPrice) || 0;
      todayDepositsByCurrency[ccy] += Number(b.depositRequired) || 0;
    }

    return NextResponse.json(
      {
        role: actor.role,
        displayName: actor.displayName,
        today,
        tomorrow,
        provider: {
          name: actor.provider.name,
          slug: actor.provider.slug,
          accentColor: actor.provider.accentColor || '#8b5e68',
          currencyMode: actor.provider.currencyMode,
        },
        bookings,
        ...(actor.role === 'owner'
          ? {
              services: serviceRows.map((s) => ({
                $id: s.$id,
                title: s.title,
                durationMinutes: s.durationMinutes,
                fullPrice: s.fullPrice,
                priceLabel: servicePriceLines(actor.provider, s)
                  .map((l) => formatCurrency(l.amount, l.currency))
                  .join(' / '),
                isActive: s.isActive,
              })),
              summary: {
                todayCount: bookings.filter((b) => b.bookingDate === today && b.bookingStatus !== 'cancelled').length,
                pendingCount: bookings.filter((b) => b.bookingStatus === 'pending').length,
                todayRevenue: todayConfirmed.reduce((sum, b) => sum + (Number(b.totalPrice) || 0), 0),
                todayDeposits: todayConfirmed.reduce((sum, b) => sum + (Number(b.depositRequired) || 0), 0),
                todayRevenueByCurrency,
                todayDepositsByCurrency,
              },
              shareLinks: {
                clientMiniAppUrl: actor.provider.telegramBotUsername
                  ? `https://t.me/${actor.provider.telegramBotUsername}`
                  : `https://www.zahya.tech/tg/${encodeURIComponent(actor.provider.slug)}`,
                webStorefrontUrl: `https://www.zahya.tech/${encodeURIComponent(actor.provider.slug)}`,
              },
            }
          : {}),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
