import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

function receiptAccessSecret(): string {
  const secret = process.env.APPWRITE_API_KEY;
  if (!secret) throw new Error('Receipt access is not configured.');
  return secret;
}

export function createBookingReceiptAccessToken(bookingId: string): string {
  return createHmac('sha256', receiptAccessSecret()).update(`booking-receipt:${bookingId}`).digest('hex');
}

export function isValidBookingReceiptAccessToken(bookingId: string, token: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(token)) return false;
  const expected = Buffer.from(createBookingReceiptAccessToken(bookingId), 'hex');
  const supplied = Buffer.from(token, 'hex');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}