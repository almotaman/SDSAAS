import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import type { Provider, Service } from '../types/booking';
import {
  appendInstagramNavQuickReplies,
  buildInstagramActionQuickReplies,
  buildInstagramAuthorizeUrl,
  buildInstagramDateCards,
  buildInstagramDateQuickReplies,
  buildInstagramLocationCards,
  buildInstagramServiceCarousel,
  buildInstagramServiceQuickReplies,
  buildInstagramSlotCards,
  buildInstagramSlotQuickReplies,
  classifyInstagramGlobalAction,
  createInstagramOAuthStateToken,
  extractInstagramSenderIdFromBookingNotes,
  findProviderByInstagramAccountId,
  hashInstagramText,
  isAllowedMetaMediaUrl,
  isInstagramHumanOwnerResumeText,
  isLikelyInstagramQuestion,
  makeInstagramBotMidRowId,
  makeInstagramDedupRowId,
  makeInstagramMidHash,
  makeInstagramOutboxRowId,
  makeInstagramSessionRowId,
  matchInstagramServiceSelection,
  parseInstagramEchoEvents,
  parseInstagramWebhookEvents,
  shouldIgnoreInstagramEcho,
  stepBackInstagramSession,
  verifyInstagramWebhookChallenge,
  verifyInstagramWebhookSignature,
  verifyInstagramOAuthStateToken,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './instagram.ts';
import {
  sanitizeAdminProvider,
  sanitizePublicProvider,
  sanitizeSuperadminProvider,
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
} from './providerPublic.ts';

function sampleProvider(overrides: Partial<Provider> = {}): Provider {
  return {
    $id: 'prov_ig_1',
    slug: 'noor-studio',
    name: 'Noor Studio',
    tagline: 'Appointments',
    accentColor: '#8b5e68',
    whatsappNumber: '+201000000000',
    studioAddress: 'Cairo',
    offersHomeService: true,
    depositPercent: 25,
    workingDays: ['sunday', 'monday', 'tuesday'],
    slotIntervalMinutes: 60,
    isActive: true,
    currencyMode: 'EGP',
    ...overrides,
  };
}

test('verifies Meta Instagram GET webhook hub challenge cleanly', () => {
  const valid = verifyInstagramWebhookChallenge(
    new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'zahya_verify_secret_123',
      'hub.challenge': '987654321',
    }),
    'zahya_verify_secret_123',
  );
  assert.deepEqual(valid, { ok: true, challenge: '987654321' });

  const wrongToken = verifyInstagramWebhookChallenge(
    new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'wrong_token',
      'hub.challenge': '987654321',
    }),
    'zahya_verify_secret_123',
  );
  assert.deepEqual(wrongToken, { ok: false });

  const wrongMode = verifyInstagramWebhookChallenge(
    new URLSearchParams({
      'hub.mode': 'unsubscribe',
      'hub.verify_token': 'zahya_verify_secret_123',
      'hub.challenge': '987654321',
    }),
    'zahya_verify_secret_123',
  );
  assert.deepEqual(wrongMode, { ok: false });
});

test('verifies X-Hub-Signature-256 with constant-time HMAC-SHA256', () => {
  const secret = 'ig_app_secret_abc';
  const rawBody = Buffer.from(JSON.stringify({ object: 'instagram', entry: [] }), 'utf8');
  const sig = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;

  assert.equal(verifyInstagramWebhookSignature(rawBody, sig, secret), true);
  assert.equal(verifyInstagramWebhookSignature(rawBody, sig.replace(/.$/, (c) => (c === '0' ? '1' : '0')), secret), false);
  assert.equal(verifyInstagramWebhookSignature(rawBody, 'sha1=invalid', secret), false);
  assert.equal(verifyInstagramWebhookSignature(rawBody, sig, undefined), false);
});

test('parses DM events, drops echoes, checks CDN URLs, and builds deterministic mid dedup IDs', () => {
  const events = parseInstagramWebhookEvents({
    object: 'instagram',
    entry: [
      {
        id: '178414000111222',
        messaging: [
          {
            sender: { id: 'sender_echo' },
            message: { mid: 'm_echo', is_echo: true, text: 'echo' },
          },
          {
            sender: { id: 'cust_123' },
            message: {
              mid: 'm_real_001',
              text: '',
              attachments: [
                { type: 'image', payload: { url: 'https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=123' } },
                { type: 'image', payload: { url: 'http://169.254.169.254/latest/meta-data/' } },
              ],
            },
          },
          {
            sender: { id: 'cust_123' },
            postback: { mid: 'm_post_002', title: 'Service 1', payload: 'IG_SVC:svc_1' },
          },
          {
            sender: { id: '178414000111222' },
            message: { mid: 'm_self_003', text: 'ignore self' },
          },
        ],
        changes: [
          {
            field: 'messaging_postbacks',
            value: {
              sender: { id: 'cust_456' },
              recipient: { id: '178414000111222' },
              postback: { mid: 'm_chg_004', title: 'Hair Styling', payload: 'IG_SVC:svc_2' },
            },
          },
        ],
      },
    ],
  });

  assert.equal(events.length, 3);
  assert.equal(events[0].accountId, '178414000111222');
  assert.equal(events[0].mid, 'm_real_001');
  assert.deepEqual(events[0].imageUrls, ['https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=123']);
  assert.equal(events[1].postbackPayload, 'IG_SVC:svc_1');
  assert.equal(events[2].senderId, 'cust_456');
  assert.equal(events[2].postbackPayload, 'IG_SVC:svc_2');

  assert.equal(makeInstagramDedupRowId('m_real_001'), makeInstagramDedupRowId('m_real_001'));
  assert.notEqual(makeInstagramDedupRowId('m_real_001'), makeInstagramDedupRowId('m_post_002'));
  assert.ok(makeInstagramDedupRowId('m_real_001').length <= 36);
  assert.ok(makeInstagramSessionRowId('prov_ig_1', 'cust_123').length <= 36);

  const sharedPrefix = 'aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQxNDY5NDQwMzE2NDkwOjM0MD'.repeat(2);
  const longMidA = `${sharedPrefix}_MSG_1`;
  const longMidB = `${sharedPrefix}_MSG_2`;
  assert.equal(makeInstagramMidHash(longMidA).length, 64);
  assert.notEqual(makeInstagramMidHash(longMidA), makeInstagramMidHash(longMidB));
  assert.notEqual(makeInstagramDedupRowId(longMidA), makeInstagramDedupRowId(longMidB));

  assert.equal(isAllowedMetaMediaUrl('https://scontent.cdninstagram.com/v/t51.png'), true);
  assert.equal(isAllowedMetaMediaUrl('https://evil.example.com/ssrf.png'), false);
});

test('routes webhook accountId strictly to matching active tenant and strips tokens from public/admin payloads', () => {
  const providerA = sampleProvider({
    $id: 'prov_A',
    instagramAccountId: '178414000001',
    instagramUsername: 'salon.a',
    instagramAccessToken: 'IGQVJ_SUPER_SECRET_TOKEN_A',
    instagramTokenExpiresAt: '2027-02-01T00:00:00.000Z',
  });
  const providerB = sampleProvider({
    $id: 'prov_B',
    isActive: false,
    instagramAccountId: '178414000002',
    instagramAccessToken: 'IGQVJ_SUPER_SECRET_TOKEN_B',
  });

  assert.equal(findProviderByInstagramAccountId([providerA, providerB], '178414000001')?.$id, 'prov_A');
  assert.equal(findProviderByInstagramAccountId([providerA, providerB], '178414000002'), null);
  assert.equal(findProviderByInstagramAccountId([providerA, providerB], '9999999'), null);

  const pub = sanitizePublicProvider(providerA);
  assert.equal('instagramAccessToken' in pub, false);
  assert.equal('instagramAccountId' in pub, false);
  assert.equal('instagramTokenExpiresAt' in pub, false);

  const adm = sanitizeAdminProvider(providerA);
  assert.equal('instagramAccessToken' in adm, false);
  assert.equal(adm.hasInstagramConnected, true);
  assert.equal(adm.instagramUsername, 'salon.a');

  const sup = sanitizeSuperadminProvider(providerA);
  assert.equal('instagramAccessToken' in sup, false);
  assert.equal(sup.hasInstagramConnected, true);
});

test('creates and verifies HMAC-signed Instagram OAuth state and enforces Meta DM carousel/quick-reply caps', () => {
  const secret = 'oauth_state_secret';
  const now = Date.UTC(2026, 11, 11, 0, 0, 0);
  const state = createInstagramOAuthStateToken(
    { providerId: 'prov_1', userId: 'user_1', nonce: 'nonce_abc' },
    secret,
    now,
    300,
  );

  const parsed = verifyInstagramOAuthStateToken(state, secret, now + 10_000);
  assert.deepEqual(parsed, {
    providerId: 'prov_1',
    userId: 'user_1',
    nonce: 'nonce_abc',
    exp: Math.floor(now / 1000) + 300,
  });

  assert.equal(verifyInstagramOAuthStateToken(state, secret, now + 305_000), null);
  assert.equal(verifyInstagramOAuthStateToken(`${state}tamper`, secret, now + 10_000), null);

  const authUrl = new URL(
    buildInstagramAuthorizeUrl({
      clientId: '123456',
      redirectUri: 'https://www.zahya.tech/api/instagram/oauth/callback',
      state,
    }),
  );
  assert.equal(authUrl.origin + authUrl.pathname, 'https://www.instagram.com/oauth/authorize');
  assert.equal(authUrl.searchParams.get('scope'), 'instagram_business_basic,instagram_business_manage_messages');
  assert.equal(authUrl.searchParams.get('enable_fb_login'), '0');

  const unifiedUrl = new URL(
    buildInstagramAuthorizeUrl({
      clientId: '1734830488209943',
      configId: '1513220920717382',
      redirectUri: 'https://www.zahya.tech/api/instagram/oauth/callback',
      state,
    }),
  );
  assert.equal(unifiedUrl.origin + unifiedUrl.pathname, 'https://www.facebook.com/dialog/oauth');
  assert.equal(unifiedUrl.searchParams.get('client_id'), '1734830488209943');
  assert.equal(unifiedUrl.searchParams.get('config_id'), '1513220920717382');
  assert.equal(unifiedUrl.searchParams.get('override_default_response_type'), 'true');
  assert.equal(unifiedUrl.searchParams.get('response_type'), 'code');
  assert.equal(unifiedUrl.searchParams.get('prompt'), 'login');
  assert.equal(unifiedUrl.searchParams.get('state'), state);

  const provider = sampleProvider();
  const services: Service[] = Array.from({ length: 12 }, (_, idx) => ({
    $id: `svc_${idx + 1}`,
    providerId: provider.$id,
    title: idx === 1 ? 'Short Haircut' : `Service Very Long Title Name Option #${idx + 1} `.repeat(3),
    category: 'cat',
    durationMinutes: 60,
    bufferMinutes: 0,
    fullPrice: 500 + idx * 50,
    depositAmount: 100,
    currencyMode: 'EGP',
    imageUrl: idx === 0 ? 'https://cdn.example.com/img.jpg' : idx === 1 ? '/api/portfolio-images/file123/' : 'http://localhost/bad.png',
    description: 'Details',
    isActive: true,
  }));

  const carousel = buildInstagramServiceCarousel(provider, services, 'https://www.zahya.tech');
  assert.equal(carousel.length, 10);
  assert.ok(Array.from(carousel[0].title).length <= 80);
  assert.equal(carousel[0].image_url, 'https://cdn.example.com/img.jpg');
  assert.equal(carousel[1].image_url, 'https://www.zahya.tech/api/portfolio-images/file123/');
  assert.equal(carousel[2].image_url, undefined);
  assert.equal(carousel[0].buttons[0].payload, 'IG_SVC:svc_1');
  assert.ok(Array.from(carousel[0].buttons[0].title).length <= 20);
  assert.equal(carousel[1].buttons[0].title, '✅ Short Haircut');

  const svcQuickReplies = buildInstagramServiceQuickReplies(services);
  assert.equal(svcQuickReplies.length, 12);
  assert.equal(svcQuickReplies[1].title, 'Short Haircut');
  assert.equal(svcQuickReplies[1].payload, 'IG_SVC:svc_2');

  assert.equal(matchInstagramServiceSelection(services, 'IG_SVC:svc_2', '', false)?.$id, 'svc_2');
  assert.equal(matchInstagramServiceSelection(services, '', carousel[0].buttons[0].title, true)?.$id, 'svc_1');
  assert.equal(matchInstagramServiceSelection(services, '', 'Short Haircut', true)?.$id, 'svc_2');
  assert.equal(matchInstagramServiceSelection(services, '', '✅ Short Haircut', true)?.$id, 'svc_2');
  assert.equal(matchInstagramServiceSelection(services, '', 'Short Haircut', false), undefined);

  const dateCards = buildInstagramDateCards(
    Array.from({ length: 7 }, (_, i) => ({ dateStr: `2026-12-${11 + i}`, label: `Day ${i + 1}` })),
    'Haircut',
  );
  assert.equal(dateCards.length, 3);
  assert.equal(dateCards[0].buttons.length, 3);
  assert.equal(dateCards[2].buttons.length, 1);
  assert.ok(dateCards[0].buttons[0].title.startsWith('🟢 '));

  const slotCards = buildInstagramSlotCards(['09:00', '10:00', '14:00', '20:00'], '2026-12-13', 'Haircut');
  assert.equal(slotCards.length, 2);
  assert.equal(slotCards[0].buttons.length, 3);
  assert.equal(slotCards[1].buttons[0].title, '🟢 20:00 · 8:00م');
  assert.equal(slotCards[1].buttons[0].payload, 'IG_SLOT:20:00');

  const locCards = buildInstagramLocationCards('Melanin');
  assert.equal(locCards.length, 1);
  assert.equal(locCards[0].buttons.length, 2);

  const actionNav = buildInstagramActionQuickReplies({ back: true, human: true, reset: true });
  assert.deepEqual(
    actionNav.map((item) => item.payload),
    ['IG_BACK', 'IG_HUMAN', 'IG_RESET'],
  );
  // FAQ quick reply shortcuts remain disabled so clients never skip booking steps
  assert.equal(classifyInstagramGlobalAction('IG_FAQ:payment', '', 'service'), null);
  assert.equal(classifyInstagramGlobalAction('', 'طرق الدفع', 'date'), null);
  assert.equal(classifyInstagramGlobalAction('', 'العنوان', 'name'), null);

  const dates = buildInstagramDateQuickReplies(
    Array.from({ length: 15 }, (_, i) => ({ dateStr: `2026-12-${11 + i}`, label: `Long Day Label Number ${i}` })),
  );
  assert.equal(dates.length, 13);
  assert.ok(dates.every((d) => Array.from(d.title).length <= 20));

  const slots = buildInstagramSlotQuickReplies(Array.from({ length: 16 }, (_, i) => `${10 + i}:00`));
  assert.equal(slots.length, 13);

  assert.equal(
    extractInstagramSenderIdFromBookingNotes('Services: Hair\nTotal Duration: 1h\nNotes: Instagram DM: 2651861668611801'),
    '2651861668611801',
  );
  assert.equal(extractInstagramSenderIdFromBookingNotes('Services: Hair\nNotes: Walk-in'), null);
  assert.equal(extractInstagramSenderIdFromBookingNotes(undefined), null);
});

test('supports Back/Reset/Human navigation, question detection, and human-echo takeover parsing', () => {
  assert.equal(classifyInstagramGlobalAction('', 'رجوع', 'slot'), 'back');
  assert.equal(classifyInstagramGlobalAction('IG_BACK', '', 'name'), 'back');
  assert.equal(classifyInstagramGlobalAction('', 'ابدأ من جديد', 'slot'), 'reset');
  assert.equal(classifyInstagramGlobalAction('', 'موظف', 'date'), 'human');
  // Random letter or normal greeting inside an active step must NOT force reset!
  assert.equal(classifyInstagramGlobalAction('', 'ا', 'slot'), null);
  assert.equal(classifyInstagramGlobalAction('', 'السلام عليكم', 'slot'), null);
  assert.equal(classifyInstagramGlobalAction('', 'احجز', 'human_handoff'), 'resume_bot');
  assert.equal(classifyInstagramGlobalAction('', 'احجز', 'phone'), null);

  assert.equal(isLikelyInstagramQuestion('بكام؟'), true);
  assert.equal(isLikelyInstagramQuestion('ممكن اجيب صاحبتي'), true);
  assert.equal(isLikelyInstagramQuestion('سارة محمد'), false);
  assert.equal(isInstagramHumanOwnerResumeText('#bot'), true);

  // Back stack preserves earlier selections without restarting!
  const stepPhoneBack = stepBackInstagramSession(
    'phone',
    { selectedServiceId: 'svc_1', bookingDate: '2026-12-13', startTime: '14:00', locationMode: 'studio', clientName: 'Sara' },
    true,
  );
  assert.equal(stepPhoneBack.step, 'name');
  assert.equal(stepPhoneBack.state.selectedServiceId, 'svc_1');
  assert.equal(stepPhoneBack.state.bookingDate, '2026-12-13');
  assert.equal(stepPhoneBack.state.startTime, '14:00');
  assert.equal(stepPhoneBack.state.clientName, undefined);

  const stepNameBackHome = stepBackInstagramSession(
    'name',
    { selectedServiceId: 'svc_1', bookingDate: '2026-12-13', startTime: '14:00', locationMode: 'home', clientAddress: 'Maadi' },
    true,
  );
  assert.equal(stepNameBackHome.step, 'address');

  const stepSlotBack = stepBackInstagramSession(
    'slot',
    { selectedServiceId: 'svc_1', bookingDate: '2026-12-13' },
    false,
  );
  assert.equal(stepSlotBack.step, 'date');
  assert.equal(stepSlotBack.state.selectedServiceId, 'svc_1');

  const navReplies = appendInstagramNavQuickReplies(
    Array.from({ length: 13 }, (_, i) => ({ content_type: 'text' as const, title: `${10 + i}:00`, payload: `IG_SLOT:${10 + i}:00` })),
    { back: true, human: true, reset: true },
  );
  assert.equal(navReplies.length, 13);
  assert.equal(navReplies[10].payload, 'IG_BACK');
  assert.equal(navReplies[11].payload, 'IG_HUMAN');
  assert.equal(navReplies[12].payload, 'IG_RESET');

  // Parse echoes cleanly, distinguishing bot echo (with app_id) from native human IG reply (no app_id)
  const echoes = parseInstagramEchoEvents({
    object: 'instagram',
    entry: [
      {
        id: '17841469440316490',
        messaging: [
          {
            sender: { id: '17841469440316490' },
            recipient: { id: '2651861668611801' },
            message: { is_echo: true, app_id: '1734830488209943', mid: 'mid_bot', text: 'Bot reply' },
          },
          {
            sender: { id: '17841469440316490' },
            recipient: { id: '2651861668611801' },
            message: { is_echo: true, mid: 'mid_human', text: 'اهلا حبيبتي تحت امرك' },
          },
          {
            sender: { id: '2651861668611801' },
            recipient: { id: '17841469440316490' },
            message: { mid: 'mid_cust', text: 'Hello' },
          },
        ],
      },
    ],
  });
  assert.equal(echoes.length, 2);
  assert.equal(echoes[0].appId, '1734830488209943');
  assert.equal(echoes[1].appId, undefined);
  assert.equal(echoes[1].customerId, '2651861668611801');
  assert.ok(makeInstagramBotMidRowId('mid_bot').startsWith('igbot_'));
  assert.ok(makeInstagramOutboxRowId('prov_1', 'cust_1').startsWith('igout_'));

  // Outbox text & media suppressor catches bot echoes even without app_id and with rewritten mid!
  const botText = 'أهلاً بك في Melanin!\nاختار الخدمة:';
  const botHash = hashInstagramText(botText);
  assert.equal(
    shouldIgnoreInstagramEcho({
      echo: { accountId: 'acc', customerId: 'cust', mid: 'rewritten_mid_1', text: botText },
      recentTextHashes: [botHash],
    }),
    true,
  );
  // Bot carousel/attachment echo (empty text) within media window is ignored
  assert.equal(
    shouldIgnoreInstagramEcho({
      echo: { accountId: 'acc', customerId: 'cust', mid: 'rewritten_mid_2', text: '' },
      mediaUntil: 200_000,
      nowMs: 150_000,
    }),
    true,
  );
  // Real human owner message inside Instagram app triggers handoff (NOT ignored)
  assert.equal(
    shouldIgnoreInstagramEcho({
      echo: { accountId: 'acc', customerId: 'cust', mid: 'human_mid_1', text: 'أهلاً حبيبتي منورة' },
      recentTextHashes: [botHash],
      mediaUntil: 200_000,
      nowMs: 150_000,
    }),
    false,
  );
  // Human attachment after media window expires also triggers handoff
  assert.equal(
    shouldIgnoreInstagramEcho({
      echo: { accountId: 'acc', customerId: 'cust', mid: 'human_mid_2', text: '' },
      mediaUntil: 100_000,
      nowMs: 150_000,
    }),
    false,
  );
});
