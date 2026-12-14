import 'server-only';
import QRCode from 'qrcode';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getStudioLocationLinks } from '@/lib/studioLocationLinks';
import { sendTelegramPhoto, sendTelegramMessage } from '@/lib/telegram';
import type { Booking, Provider, Service } from '@/types/booking';

export async function sendTelegramBookingConfirmation(provider: Provider, booking: Booking, service: Service) {
  if (!provider.telegramBotToken || !booking.telegramChatId || !booking.qrToken) return false;
  const passUrl = `https://www.zahya.tech/check-in/${encodeURIComponent(booking.qrToken)}`;
  const location = booking.locationMode === 'studio'
    ? getStudioLocationLinks({ name: provider.name, address: provider.studioAddress, mapsUrl: provider.studioMapsUrl, lat: provider.studioLat, lng: provider.studioLng })
    : null;
  const arStatus = booking.depositStatus === 'verified'
    ? 'تم دفع وتأكيد العربون ✅'
    : booking.depositStatus === 'pending_review'
      ? 'الإيصال قيد المراجعة'
      : 'الدفع عند الحضور';
  const enStatus = booking.depositStatus === 'verified'
    ? 'Paid / Ready ✅'
    : booking.depositStatus === 'pending_review'
      ? 'Checking receipt'
      : 'Pay at arrival';

  const lines = [
    `🎉 تم تأكيد حجزك في ${provider.name}!`,
    `الخدمة: ${service.title}`,
    `الموعد: ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `الحالة: ${arStatus}`,
    'ورّي صورة الكود دي عند الباب للدخول 👇',
    '',
    `🎉 Your booking at ${provider.name} is confirmed!`,
    `${service.title} · ${booking.bookingDate} · ${booking.startTime}–${booking.endTime}`,
    `Payment: ${enStatus}`,
    'Show this QR picture at the door when you arrive.',
    ...(location?.mapsUrl ? [`🗺️ Google Maps: ${location.mapsUrl}`] : []),
    ...(location?.uberUrl ? [`🚗 Uber: ${location.uberUrl}`] : []),
    ...(location?.didiUrl ? [`🚕 DiDi: ${location.didiUrl}`] : []),
    `🎟️ التذكرة / Pass: ${passUrl}`,
  ];
  const text = lines.join('\n');
  const qr = await QRCode.toBuffer(passUrl, { width: 720, margin: 2, errorCorrectionLevel: 'H' });
  await sendTelegramPhoto(provider.telegramBotToken, booking.telegramChatId, qr, text);
  return true;
}

function paymentStatusText(booking: Booking, currency: 'EGP' | 'SDG'): string {
  if (booking.depositStatus === 'verified') {
    return 'العربون مؤكد ✅ / Deposit paid!';
  }
  if (booking.depositStatus === 'pending_review') {
    return 'وصلنا الإيصال وبنراجعه دلوقتي / We got your receipt and are checking it!';
  }
  return `العربون المطلوب: ${booking.depositRequired} ${currency} — ابعت صورة الإيصال هنا / Deposit needed: ${booking.depositRequired} ${currency} — reply with receipt photo.`;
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
    await sendTelegramMessage(
      botToken,
      chatId,
      [
        `أهلاً بك يا ${after.clientName}! تم تسجيل دخولك في ${provider.name} لـ ${service.title} اليوم الساعة ${after.startTime} ✅`,
        '',
        `Welcome ${after.clientName}! You are checked in at ${provider.name} for ${service.title} today at ${after.startTime} ✅`,
      ].join('\n'),
    );
    return true;
  }

  if (nextStatus === 'cancelled') {
    if (previousStatus === 'cancelled') return false;
    await sendTelegramMessage(
      botToken,
      chatId,
      [
        `تم إلغاء حجز ${service.title} في ${provider.name} يوم ${after.bookingDate} الساعة ${after.startTime}. تقدر تحجز وقت تاني في أي وقت!`,
        '',
        `Your ${service.title} booking at ${provider.name} on ${after.bookingDate} at ${after.startTime} was cancelled. You can book a new time anytime!`,
      ].join('\n'),
    );
    return true;
  }

  if (nextStatus === 'pending' && (previousStatus !== 'pending' || scheduleChanged)) {
    const arHeader = scheduleChanged ? 'تم تغيير موعد حجزك 🕒' : 'حجزك قيد الانتظار ⏳';
    const enHeader = scheduleChanged ? 'Your booking time changed 🕒' : 'Your booking is pending ⏳';
    await sendTelegramMessage(
      botToken,
      chatId,
      [
        `${arHeader} — ${enHeader}`,
        `${service.title} · ${provider.name}: ${after.bookingDate} · ${after.startTime}–${after.endTime}`,
        paymentStatusText(after, resolveReceiptCurrency(after, [service], provider)),
      ].join('\n'),
    );
    return true;
  }

  return false;
}

export async function notifyTelegramBooking(provider: Provider, booking: Booking, text: string) {
  if (!provider.telegramBotToken || !booking.telegramChatId) return false;
  await sendTelegramMessage(provider.telegramBotToken, booking.telegramChatId, text);
  return true;
}
