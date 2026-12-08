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

export async function notifyTelegramBooking(provider: Provider, booking: Booking, text: string) {
  if (!provider.telegramBotToken || !booking.telegramChatId) return false;
  await sendTelegramMessage(provider.telegramBotToken, booking.telegramChatId, text);
  return true;
}
