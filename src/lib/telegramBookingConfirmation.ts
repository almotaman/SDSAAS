import 'server-only';
import QRCode from 'qrcode';
import { getStudioLocationLinks } from '@/lib/studioLocationLinks';
import { sendTelegramPhoto, sendTelegramMessage } from '@/lib/telegram';
import type { Booking, Provider, Service } from '@/types/booking';

export async function sendTelegramBookingConfirmation(provider: Provider, booking: Booking, service: Service) {
  if (!provider.telegramBotToken || !booking.telegramChatId || !booking.qrToken) return false;
  const passUrl = `https://www.zahya.tech/check-in/${encodeURIComponent(booking.qrToken)}`;
  const location = booking.locationMode === 'studio'
    ? getStudioLocationLinks({ name: provider.name, address: provider.studioAddress, mapsUrl: provider.studioMapsUrl, lat: provider.studioLat, lng: provider.studioLng })
    : null;
  const lines = [
    `Your appointment at ${provider.name} is confirmed!`,
    `${service.title} · ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `Deposit status: ${booking.depositStatus === 'verified' ? 'Paid / verified' : booking.depositStatus === 'pending_review' ? 'Receipt under review' : 'Awaiting payment'}`,
    ...(location?.mapsUrl ? [`Google Maps: ${location.mapsUrl}`] : []),
    ...(location?.uberUrl ? [`Uber: ${location.uberUrl}`] : []),
    ...(location?.didiUrl ? [`DiDi: ${location.didiUrl}`] : []),
    `Your single-use check-in pass: ${passUrl}`,
  ];
  const text = lines.join('\n');
  const qr = await QRCode.toBuffer(passUrl, { width: 720, margin: 2, errorCorrectionLevel: 'H' });
  await sendTelegramPhoto(provider.telegramBotToken, booking.telegramChatId, qr, text);
  return true;
}

function paymentStatusText(booking: Booking): string {
  if (booking.depositStatus === 'verified') return 'Deposit: paid and verified.';
  if (booking.depositStatus === 'pending_review') return 'Deposit: receipt received and under review.';
  return `Deposit: awaiting payment (${booking.depositRequired} due).`;
}

export async function notifyTelegramBookingStatusChange(
  provider: Provider,
  before: Booking,
  after: Booking,
  service: Service,
): Promise<boolean> {
  const botToken = provider.telegramBotToken;
  const chatId = after.telegramChatId || before.telegramChatId;
  if (!botToken || !chatId) return false;

  const previousStatus = before.bookingStatus;
  const nextStatus = after.bookingStatus;
  const scheduleChanged = before.bookingDate !== after.bookingDate ||
    before.startTime !== after.startTime || before.endTime !== after.endTime;

  if (nextStatus === 'confirmed') {
    if (previousStatus === 'confirmed' && !scheduleChanged) return false;
    return sendTelegramBookingConfirmation(provider, { ...after, telegramChatId: chatId }, service);
  }

  if (nextStatus === 'checked_in') {
    if (previousStatus === 'checked_in') return false;
    await sendTelegramMessage(botToken, chatId, `Thank you, ${after.clientName} — you are checked in at ${provider.name} for ${service.title} today at ${after.startTime}.`);
    return true;
  }

  if (nextStatus === 'cancelled') {
    if (previousStatus === 'cancelled') return false;
    await sendTelegramMessage(botToken, chatId, `Your ${service.title} appointment at ${provider.name} on ${after.bookingDate} at ${after.startTime} has been cancelled. Its time slot has been released and is available to book again.`);
    return true;
  }

  if (nextStatus === 'pending' && (previousStatus !== 'pending' || scheduleChanged)) {
    const rescheduleText = scheduleChanged ? 'Your appointment has been rescheduled.' : 'Your appointment is now pending.';
    await sendTelegramMessage(botToken, chatId, `${rescheduleText}\n${service.title} at ${provider.name}: ${after.bookingDate}, ${after.startTime}–${after.endTime}.\n${paymentStatusText(after)}`);
    return true;
  }

  return false;
}

export async function notifyTelegramBooking(provider: Provider, booking: Booking, text: string) {
  if (!provider.telegramBotToken || !booking.telegramChatId) return false;
  await sendTelegramMessage(provider.telegramBotToken, booking.telegramChatId, text);
  return true;
}
