import assert from 'node:assert/strict';
import test from 'node:test';
import type { Provider } from '../types/booking.ts';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { buildBookingWhatsAppMessage, resolveBookingMessageCurrency } from './whatsapp.ts';

const baseProvider = {
  $id: 'prov_1',
  name: 'Melanin',
  slug: 'melanin',
  currencyMode: 'BOTH',
  instapayHandle: '1286667988',
  vodafoneCashNumber: '01280249587',
  bankakAccount: '4122522 almotaman',
} as Provider;

test('formats unpaid deposit WhatsApp message in EGP instead of hardcoded SDG', () => {
  const message = buildBookingWhatsAppMessage(
    {
      clientName: 'lubna test wedings',
      bookingDate: '2026-12-22',
      startTime: '15:00',
      endTime: '16:00',
      totalPrice: 2500,
      depositRequired: 500,
      bookingStatus: 'pending',
      depositStatus: 'unpaid',
      locationMode: 'studio',
      notes: 'Services: extention\nTelegram currency: EGP',
    },
    'extention',
    baseProvider,
    'providerToClient',
  );

  assert.match(message, /500 EGP/);
  assert.doesNotMatch(message, /\b500 SDG\b/);
  assert.match(message, /Please send the 500 EGP deposit/);
});

test('formats confirmed booking balance in resolved currency for both directions', () => {
  const toClient = buildBookingWhatsAppMessage(
    {
      clientName: 'Salma',
      bookingDate: '2026-12-24',
      startTime: '13:00',
      endTime: '14:00',
      totalPrice: 3000,
      depositRequired: 500,
      bookingStatus: 'confirmed',
      depositStatus: 'verified',
      locationMode: 'studio',
    },
    'Bridal Package',
    { ...baseProvider, currencyMode: 'EGP' },
    'providerToClient',
  );

  assert.match(toClient, /2,500 EGP/);
  assert.doesNotMatch(toClient, /SDG/);

  const toProvider = buildBookingWhatsAppMessage(
    {
      clientName: 'Salma',
      bookingDate: '2026-12-24',
      startTime: '13:00',
      endTime: '14:00',
      totalPrice: 30000,
      depositRequired: 10000,
      bookingStatus: 'confirmed',
      depositStatus: 'verified',
      locationMode: 'studio',
      currency: 'SDG',
    },
    'Bridal Package',
    { ...baseProvider, currencyMode: 'EGP' },
    'clientToProvider',
  );

  assert.match(toProvider, /20,000 SDG/);
});

test('resolveBookingMessageCurrency prioritizes explicit currency, booking currency, trusted notes, then provider default', () => {
  assert.equal(
    resolveBookingMessageCurrency(
      { notes: 'Telegram currency: SDG', currency: 'SDG' },
      { currencyMode: 'SDG' },
      'EGP',
    ),
    'EGP',
  );

  assert.equal(
    resolveBookingMessageCurrency(
      { notes: 'Telegram currency: EGP\nClient notes: Telegram currency: SDG' },
      { currencyMode: 'SDG' },
    ),
    'EGP',
  );

  assert.equal(
    resolveBookingMessageCurrency(
      { notes: 'Client notes:\nTelegram currency: EGP' },
      { currencyMode: 'SDG' },
    ),
    'SDG',
  );

  assert.equal(
    resolveBookingMessageCurrency({}, { currencyMode: 'EGP' }),
    'EGP',
  );
});
