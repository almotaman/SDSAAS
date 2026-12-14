import 'server-only';
import { Query, type Models } from 'node-appwrite';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { formatCurrency } from '@/lib/currencyPricing';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import type { TeamMember } from '@/lib/teamAuth';
import { sendTelegramMessage } from '@/lib/telegram';
import type { Booking, Provider, Service } from '@/types/booking';

export async function notifyOpsOnBookingEvent(input: {
  provider: Provider & Models.Row;
  booking: Booking & Models.Row;
  services: Service[];
  eventType: 'new_booking' | 'receipt_uploaded';
}): Promise<void> {
  const { provider, booking, services, eventType } = input;
  if (!provider.opsTelegramBotToken) return;

  const botToken = provider.opsTelegramBotToken;
  const parsed = parseBookingNotes(booking.notes, services, booking.serviceId);
  const serviceSummary = parsed.serviceNames.join(' + ') || 'Appointment';
  const currency = resolveReceiptCurrency(booking, services, provider);
  const opsMiniAppUrl = `https://www.zahya.tech/tg/ops/${encodeURIComponent(provider.slug)}`;

  const statusLineAr =
    eventType === 'receipt_uploaded'
      ? '🧾 وصل إيصال جديد للمراجعة'
      : '📅 حجز جديد وصل الصالون';
  const statusLineEn =
    eventType === 'receipt_uploaded'
      ? '🧾 New deposit receipt uploaded'
      : '📅 New booking received';

  const ownerMessage = [
    `${statusLineAr} — ${statusLineEn}`,
    `👤 ${booking.clientName} (${booking.clientWhatsapp})`,
    `✨ ${serviceSummary}`,
    `🗓️ ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    ...(parsed.specialistName ? [`👩‍🎨 ${parsed.specialistName}`] : []),
    `💰 ${formatCurrency(booking.totalPrice, currency)} (Deposit: ${formatCurrency(booking.depositRequired, currency)}) · Status: ${booking.bookingStatus}`,
  ].join('\n');

  const ownerButtons: Record<string, unknown>[][] = [
    [{ text: '📱 فتح تطبيق الإدارة · Open Ops App', web_app: { url: opsMiniAppUrl } }],
  ];
  if (booking.bookingStatus === 'pending' && booking.depositReceiptUrl) {
    ownerButtons.push([
      { text: '✅ تأكيد الحجز · Approve', callback_data: `approve_booking:${booking.$id}` },
      { text: '❌ رفض الإيصال · Reject', callback_data: `reject_booking:${booking.$id}` },
    ]);
  }

  const jobs: Array<Promise<unknown>> = [];

  if (provider.opsOwnerTelegramChatId) {
    jobs.push(
      sendTelegramMessage(botToken, provider.opsOwnerTelegramChatId, ownerMessage, {
        inline_keyboard: ownerButtons,
      }),
    );
  }

  if (parsed.specialistId) {
    try {
      const app = getAppwriteServerServices();
      const staffRows = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
        Query.equal('providerId', provider.$id),
      ]);
      const assignedStaff = staffRows.find(
        (member) =>
          member.$id === parsed.specialistId &&
          member.status === 'active' &&
          Boolean(member.opsTelegramChatId) &&
          member.opsTelegramChatId !== provider.opsOwnerTelegramChatId,
      );
      if (assignedStaff?.opsTelegramChatId) {
        const staffMessage = [
          `🔔 موعد مخصص لك — Assigned to you`,
          `👤 ${booking.clientName}`,
          `✨ ${serviceSummary}`,
          `🗓️ ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
          ...(parsed.clientNotes ? [`📝 ${parsed.clientNotes}`] : []),
        ].join('\n');
        jobs.push(
          sendTelegramMessage(botToken, assignedStaff.opsTelegramChatId, staffMessage, {
            inline_keyboard: [[{ text: '📱 فتح الجدول ومسح الكود · Open Ops & QR', web_app: { url: opsMiniAppUrl } }]],
          }),
        );
      }
    } catch {
      // Non-fatal if specialist notification lookup fails.
    }
  }

  await Promise.allSettled(jobs);
}
