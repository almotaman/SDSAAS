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
  const dateTime = `${booking.bookingDate} at ${booking.startTime}–${booking.endTime}`;

  if (booking.bookingStatus === 'confirmed') {
    const location = booking.locationMode === 'home'
      ? `${direction === 'clientToProvider' ? 'my home' : 'your home'}${booking.clientAddress ? ` (${booking.clientAddress})` : ''}`
      : `${direction === 'clientToProvider' ? 'your studio' : 'our studio'}${provider.studioAddress ? ` (${provider.studioAddress})` : ''}`;
    const balance = price(Math.max(0, booking.totalPrice - booking.depositRequired));
    return direction === 'clientToProvider'
      ? `Hello ${provider.name}, thank you for confirming my booking for ${serviceTitle} on ${dateTime} at ${location}. I understand the remaining balance due is ${balance}.`
      : `Hello ${booking.clientName}, your booking for ${serviceTitle} is confirmed for ${dateTime} at ${location}. Remaining balance due: ${balance}. We look forward to seeing you!`;
  }

  if (booking.bookingStatus === 'pending' && booking.depositStatus === 'pending_review') {
    return direction === 'clientToProvider'
      ? `Hello ${provider.name}, I submitted a booking request for ${serviceTitle} on ${dateTime} and uploaded my deposit receipt. Please let me know once it has been reviewed.`
      : `Hello ${booking.clientName}, we received your booking request and deposit receipt for ${serviceTitle} on ${dateTime}. Your request and receipt are under review. We will message you when it is confirmed.`;
  }

  if (booking.bookingStatus === 'pending' && booking.depositStatus === 'unpaid') {
    const methods = [
      provider.instapayHandle?.trim() ? `InstaPay: ${provider.instapayHandle.trim()}` : '',
      provider.vodafoneCashNumber?.trim() ? `Vodafone Cash: ${provider.vodafoneCashNumber.trim()}` : '',
      provider.bankakAccount?.trim() ? `Bankak: ${provider.bankakAccount.trim()}` : '',
    ].filter(Boolean);
    const paymentDetails = methods.length
      ? `\n\nSend the deposit using:\n${methods.map((method) => `• ${method}`).join('\n')}`
      : '';
    return direction === 'clientToProvider'
      ? `Hello ${provider.name}, I submitted a booking request for ${serviceTitle} on ${dateTime}. The deposit required is ${price(booking.depositRequired)}.${paymentDetails}\n\nI will transfer the deposit and send or upload the receipt to hold my slot.`
      : `Hello ${booking.clientName}, we received your booking request for ${serviceTitle} on ${dateTime}. Deposit required to hold your slot: ${price(booking.depositRequired)}.${paymentDetails}\n\nPlease transfer the deposit and send or upload the receipt so we can lock in your slot.`;
  }

  return `Hello ${booking.clientName}, regarding your booking for ${serviceTitle} on ${dateTime}, please contact us if you have any questions.`;
}

export function bookingWhatsAppUrl(phone: string, message: string): string {
  return `https://wa.me/${formatWhatsAppPhone(phone)}?text=${encodeURIComponent(message)}`;
}
