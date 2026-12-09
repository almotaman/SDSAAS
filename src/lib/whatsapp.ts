import type { Booking, Provider } from '@/types/booking';
import { normalizeWhatsappDigits } from '@/lib/socialLinks';

type WhatsAppBooking = Pick<
  Booking,
  | 'clientName'
  | 'bookingDate'
  | 'startTime'
  | 'endTime'
  | 'totalPrice'
  | 'depositRequired'
  | 'bookingStatus'
  | 'depositStatus'
  | 'locationMode'
  | 'clientAddress'
>;

function price(value: number): string {
  return `${new Intl.NumberFormat('en').format(value)} SDG`;
}

export function formatWhatsAppPhone(phone: string): string {
  return normalizeWhatsappDigits(phone);
}

export function buildBookingWhatsAppMessage(
  booking: WhatsAppBooking,
  serviceTitle: string,
  provider: Provider,
  direction: 'clientToProvider' | 'providerToClient' = 'providerToClient',
): string {
  const dateTime = `${booking.bookingDate} (${booking.startTime}–${booking.endTime})`;

  if (booking.bookingStatus === 'confirmed') {
    const arLocation = booking.locationMode === 'home'
      ? `في البيت${booking.clientAddress ? ` (${booking.clientAddress})` : ''}`
      : `في الصالون${provider.studioAddress ? ` (${provider.studioAddress})` : ''}`;
    const enLocation = booking.locationMode === 'home'
      ? `${direction === 'clientToProvider' ? 'my home' : 'your home'}${booking.clientAddress ? ` (${booking.clientAddress})` : ''}`
      : `${direction === 'clientToProvider' ? 'your studio' : 'our studio'}${provider.studioAddress ? ` (${provider.studioAddress})` : ''}`;
    const balance = price(Math.max(0, booking.totalPrice - booking.depositRequired));

    if (direction === 'clientToProvider') {
      return [
        `أهلاً ${provider.name}! شكراً على تأكيد حجزي لـ ${serviceTitle} يوم ${dateTime} ${arLocation}.`,
        `المتبقي عند الحضور: ${balance}.`,
        '',
        `Hi ${provider.name}! Thanks for confirming ${serviceTitle} on ${dateTime} at ${enLocation}. Left to pay when I arrive: ${balance}.`,
      ].join('\n');
    }

    return [
      `أهلاً ${booking.clientName}! 🎉 تم تأكيد حجزك في ${provider.name}`,
      `الخدمة: ${serviceTitle}`,
      `الموعد: ${dateTime}`,
      `المكان: ${arLocation}`,
      `المتبقي عند الحضور: ${balance}`,
      'مستنيينك!',
      '',
      `Hi ${booking.clientName}! 🎉 Your booking at ${provider.name} is confirmed for ${serviceTitle} on ${dateTime} at ${enLocation}. Left to pay when you arrive: ${balance}. See you soon!`,
    ].join('\n');
  }

  if (booking.bookingStatus === 'pending' && booking.depositStatus === 'pending_review') {
    if (direction === 'clientToProvider') {
      return [
        `أهلاً ${provider.name}! طلبت حجز لـ ${serviceTitle} يوم ${dateTime} ورفعت صورة الإيصال.`,
        'يا ريت تأكدولي الموعد أول ما تراجعوه.',
        '',
        `Hi ${provider.name}! I booked ${serviceTitle} for ${dateTime} and uploaded my receipt photo. Please let me know once it's confirmed!`,
      ].join('\n');
    }

    return [
      `أهلاً ${booking.clientName}! وصلنا طلب حجزك وإيصال الدفع لـ ${serviceTitle} يوم ${dateTime}.`,
      'بنراجع الإيصال دلوقتي وهنأكدلك الحجز قريب!',
      '',
      `Hi ${booking.clientName}! We got your booking and receipt for ${serviceTitle} on ${dateTime}. We are checking it now and will confirm soon!`,
    ].join('\n');
  }

  if (booking.bookingStatus === 'pending' && booking.depositStatus === 'unpaid') {
    const arMethods = [
      provider.instapayHandle?.trim() ? `• InstaPay: ${provider.instapayHandle.trim()}` : '',
      provider.vodafoneCashNumber?.trim() ? `• فودافون كاش / Vodafone Cash: ${provider.vodafoneCashNumber.trim()}` : '',
      provider.bankakAccount?.trim() ? `• بنكك / Bankak: ${provider.bankakAccount.trim()}` : '',
    ].filter(Boolean);
    const paymentBlock = arMethods.length ? `\n\nتقدر تحول هنا / Pay using:\n${arMethods.join('\n')}` : '';

    if (direction === 'clientToProvider') {
      return [
        `أهلاً ${provider.name}! طلبت حجز لـ ${serviceTitle} يوم ${dateTime}.`,
        `العربون المطلوب لتثبيت الموعد: ${price(booking.depositRequired)}.${paymentBlock}`,
        'هحول العربون وأبعت الإيصال دلوقتي.',
        '',
        `Hi ${provider.name}! I booked ${serviceTitle} for ${dateTime}. Deposit needed: ${price(booking.depositRequired)}. Sending the receipt next!`,
      ].join('\n');
    }

    return [
      `أهلاً ${booking.clientName}! وصلنا طلب حجزك لـ ${serviceTitle} يوم ${dateTime}.`,
      `لتأكيد الموعد، حول العربون: ${price(booking.depositRequired)} وابعتلنا صورة الإيصال.${paymentBlock}`,
      '',
      `Hi ${booking.clientName}! We got your booking request for ${serviceTitle} on ${dateTime}. Please send the ${price(booking.depositRequired)} deposit and share the receipt photo to lock your spot.`,
    ].join('\n');
  }

  return [
    `أهلاً ${booking.clientName}، بخصوص حجزك لـ ${serviceTitle} يوم ${dateTime} — كلمنا لو محتاج أي مساعدة.`,
    '',
    `Hi ${booking.clientName}, about your ${serviceTitle} booking on ${dateTime} — message us if you need any help!`,
  ].join('\n');
}

export function bookingWhatsAppUrl(phone: string, message: string): string {
  return `https://wa.me/${formatWhatsAppPhone(phone)}?text=${encodeURIComponent(message)}`;
}
