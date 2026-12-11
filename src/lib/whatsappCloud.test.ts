import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import {
  sanitizeAdminProvider,
  sanitizePublicProvider,
  sanitizeSuperadminProvider,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './providerPublic.ts';
import {
  buildWhatsAppDateListPayload,
  buildWhatsAppLocationButtons,
  buildWhatsAppNavButtons,
  buildWhatsAppPhoneButtons,
  buildWhatsAppServiceListPayload,
  buildWhatsAppSlotListPayload,
  classifyWhatsAppGlobalAction,
  extractWhatsAppSenderIdFromBookingNotes,
  findProviderByWhatsAppPhoneNumberId,
  isAllowedWhatsAppMediaUrl,
  makeWhatsAppDedupRowId,
  makeWhatsAppSessionRowId,
  matchWhatsAppServiceSelection,
  parseWhatsAppWebhookEvents,
  verifyWhatsAppWebhookChallenge,
  verifyWhatsAppWebhookSignature,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './whatsappCloud.ts';
import type { Provider, Service } from '../types/booking.ts';

function sampleProvider(overrides: Partial<Provider> = {}): Provider {
  return {
    $id: 'prov_wa_1',
    slug: 'melanin',
    name: 'Melanin Studio',
    tagline: 'Hair & Beauty',
    accentColor: '#1C1917',
    whatsappNumber: '+201000000001',
    studioAddress: 'Cairo, Egypt',
    offersHomeService: true,
    depositPercent: 25,
    workingDays: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
    slotIntervalMinutes: 60,
    isActive: true,
    currencyMode: 'EGP',
    ...overrides,
  };
}

test('verifies WhatsApp GET webhook hub challenge cleanly', () => {
  const ok = verifyWhatsAppWebhookChallenge(
    new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'secret_verify_wa',
      'hub.challenge': '99112233',
    }),
    'secret_verify_wa',
  );
  assert.deepEqual(ok, { ok: true, challenge: '99112233' });

  const bad = verifyWhatsAppWebhookChallenge(
    new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'wrong_token',
      'hub.challenge': '99112233',
    }),
    'secret_verify_wa',
  );
  assert.deepEqual(bad, { ok: false });
});

test('verifies X-Hub-Signature-256 with constant-time HMAC-SHA256 for WhatsApp webhooks', () => {
  const secret = 'meta_wa_app_secret';
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  const digest = createHmac('sha256', secret).update(body, 'utf8').digest('hex');

  assert.equal(verifyWhatsAppWebhookSignature(body, `sha256=${digest}`, secret), true);
  assert.equal(verifyWhatsAppWebhookSignature(body, `sha256=${'f'.repeat(64)}`, secret), false);
  assert.equal(verifyWhatsAppWebhookSignature(body, null, secret), false);
  assert.equal(verifyWhatsAppWebhookSignature(body, `sha256=${digest}`, undefined), false);
});

test('parses WhatsApp text, interactive list/button replies, and images while ignoring statuses', () => {
  const events = parseWhatsAppWebhookEvents({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA_ID_1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '15550001111',
                phone_number_id: '987654321012345',
              },
              contacts: [{ wa_id: '201012345678', profile: { name: 'Amina Hassan' } }],
              statuses: [{ id: 'wamid.status_only', status: 'delivered' }],
              messages: [
                {
                  from: '201012345678',
                  id: 'wamid.HBgLMjAxMDEyMzQ1Njc4FQIAERgSNjM5',
                  type: 'text',
                  text: { body: 'السلام عليكم' },
                },
                {
                  from: '201012345678',
                  id: 'wamid.list_reply_002',
                  type: 'interactive',
                  interactive: {
                    type: 'list_reply',
                    list_reply: { id: 'WA_SVC:svc_1', title: '✅ Bridal Hair' },
                  },
                },
                {
                  from: '201012345678',
                  id: 'wamid.btn_reply_003',
                  type: 'interactive',
                  interactive: {
                    type: 'button_reply',
                    button_reply: { id: 'WA_LOC:home', title: '🏠 لموقعي · Home' },
                  },
                },
                {
                  from: '201012345678',
                  id: 'wamid.img_004',
                  type: 'image',
                  image: { id: 'media_id_7788', mime_type: 'image/jpeg', caption: 'الإيصال' },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  assert.equal(events.length, 4);
  assert.equal(events[0].phoneNumberId, '987654321012345');
  assert.equal(events[0].contactName, 'Amina Hassan');
  assert.equal(events[0].text, 'السلام عليكم');
  assert.equal(events[1].interactiveId, 'WA_SVC:svc_1');
  assert.equal(events[2].interactiveId, 'WA_LOC:home');
  assert.equal(events[3].imageMediaId, 'media_id_7788');

  assert.equal(makeWhatsAppDedupRowId('wamid.1'), makeWhatsAppDedupRowId('wamid.1'));
  assert.notEqual(makeWhatsAppDedupRowId('wamid.1'), makeWhatsAppDedupRowId('wamid.2'));
  assert.ok(makeWhatsAppDedupRowId('wamid.1').length <= 36);
  assert.ok(makeWhatsAppSessionRowId('prov_wa_1', '201012345678').length <= 36);

  assert.equal(isAllowedWhatsAppMediaUrl('https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=123'), true);
  assert.equal(isAllowedWhatsAppMediaUrl('https://mmg.whatsapp.net/v/t62.jpg'), true);
  assert.equal(isAllowedWhatsAppMediaUrl('https://evil.example.com/payload.png'), false);
  assert.equal(isAllowedWhatsAppMediaUrl('http://graph.facebook.com/insecure'), false);
});

test('routes WhatsApp phone_number_id strictly to active matching provider and strips secrets', () => {
  const providerA = sampleProvider({
    $id: 'prov_A',
    whatsappPhoneNumberId: '100200300',
    whatsappBusinessAccountId: '999888777',
    whatsappDisplayNumber: '+1 555 010 9999',
    whatsappAccessToken: 'EAAG_SECRET_WA_TOKEN_A',
  });
  const providerB = sampleProvider({
    $id: 'prov_B',
    isActive: false,
    whatsappPhoneNumberId: '400500600',
    whatsappAccessToken: 'EAAG_SECRET_WA_TOKEN_B',
  });

  assert.equal(findProviderByWhatsAppPhoneNumberId([providerA, providerB], '100200300')?.$id, 'prov_A');
  assert.equal(findProviderByWhatsAppPhoneNumberId([providerA, providerB], '400500600'), null);
  assert.equal(findProviderByWhatsAppPhoneNumberId([providerA, providerB], '000'), null);

  const pub = sanitizePublicProvider(providerA);
  assert.equal('whatsappAccessToken' in pub, false);
  assert.equal('whatsappPhoneNumberId' in pub, false);
  assert.equal('whatsappBusinessAccountId' in pub, false);
  assert.equal('whatsappDisplayNumber' in pub, false);

  const adm = sanitizeAdminProvider(providerA);
  assert.equal('whatsappAccessToken' in adm, false);
  assert.equal(adm.hasWhatsAppConnected, true);

  const sup = sanitizeSuperadminProvider(providerA);
  assert.equal('whatsappAccessToken' in sup, false);
  assert.equal(sup.hasWhatsAppConnected, true);

  assert.equal(
    extractWhatsAppSenderIdFromBookingNotes('Services: Bridal\nNotes: WhatsApp: 201012345678'),
    '201012345678',
  );
  assert.equal(extractWhatsAppSenderIdFromBookingNotes('Notes: Web booking'), null);
});

test('enforces Meta WhatsApp Interactive List/Button limits and paginated slot lists', () => {
  const provider = sampleProvider();
  const services: Service[] = Array.from({ length: 12 }, (_, idx) => ({
    $id: `svc_${idx + 1}`,
    providerId: provider.$id,
    title: `Service Very Long Arabic Title Number ${idx + 1}`,
    category: 'hair',
    durationMinutes: 60,
    bufferMinutes: 0,
    fullPrice: 1300 + idx * 100,
    depositAmount: 300,
    currencyMode: 'EGP',
    imageUrl: '',
    description: 'Long description here',
    isActive: true,
  }));

  const page0 = buildWhatsAppServiceListPayload(provider, services, 0);
  const totalRowsP0 = page0.action.sections.reduce((sum, sec) => sum + sec.rows.length, 0);
  assert.ok(totalRowsP0 <= 10);
  assert.ok(Array.from(page0.action.button).length <= 20);
  for (const sec of page0.action.sections) {
    assert.ok(Array.from(sec.title).length <= 24);
    for (const row of sec.rows) {
      assert.ok(Array.from(row.title).length <= 24);
      if (row.description) assert.ok(Array.from(row.description).length <= 72);
    }
  }
  assert.ok(page0.action.sections[1].rows.some((r) => r.id === 'WA_SVC_PAGE:1'));
  assert.ok(page0.action.sections[1].rows.some((r) => r.id === 'WA_HUMAN'));

  const page1 = buildWhatsAppServiceListPayload(provider, services, 1);
  assert.equal(page1.action.sections[0].rows.length, 4);

  const dateList = buildWhatsAppDateListPayload(
    Array.from({ length: 7 }, (_, i) => ({ dateStr: `2026-12-${12 + i}`, label: `Day ${i + 1}` })),
    services[0].title,
  );
  assert.equal(dateList.action.sections.reduce((sum, s) => sum + s.rows.length, 0), 10);

  const slotsList = buildWhatsAppSlotListPayload(
    ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'],
    '2026-12-13',
    'Hair',
    0,
  );
  assert.equal(slotsList.action.sections.reduce((sum, s) => sum + s.rows.length, 0), 10);
  assert.ok(slotsList.action.sections[1].rows.some((r) => r.id === 'WA_SLOT_PAGE:1'));

  const locBtns = buildWhatsAppLocationButtons('Where?');
  assert.equal(locBtns.action.buttons.length, 3);
  assert.ok(locBtns.action.buttons.every((b) => Array.from(b.reply.title).length <= 20));

  const navBtns = buildWhatsAppNavButtons('Enter name:', { back: true, human: true, reset: true });
  assert.deepEqual(
    navBtns.action.buttons.map((b) => b.reply.id),
    ['WA_BACK', 'WA_HUMAN', 'WA_RESET'],
  );

  const phoneBtns = buildWhatsAppPhoneButtons('Confirm phone:');
  assert.equal(phoneBtns.action.buttons[0].reply.id, 'WA_USE_PHONE');

  assert.equal(classifyWhatsAppGlobalAction('WA_BACK', '', 'slot'), 'back');
  assert.equal(classifyWhatsAppGlobalAction('WA_RESET', '', 'phone'), 'reset');
  assert.equal(classifyWhatsAppGlobalAction('WA_HUMAN', '', 'date'), 'human');
  assert.equal(classifyWhatsAppGlobalAction('', 'رجوع', 'slot'), 'back');

  assert.equal(matchWhatsAppServiceSelection(services, 'WA_SVC:svc_3', '', false)?.$id, 'svc_3');
});
