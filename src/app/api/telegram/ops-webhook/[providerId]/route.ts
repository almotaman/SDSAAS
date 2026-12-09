import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { resolveOpsActorByTelegramUser, type OpsActor } from '@/lib/opsAuth';
import {
  OPS_BOT_UNLOCK_WINDOW_MS,
  getActiveLockoutSeconds,
  getActivePasscodeStep,
  hashOpsPasscode,
  isTimestampInFuture,
  recordOpsFailedAttempt,
  serializePasscodeStepState,
  validateOpsPasscodeFormat,
  verifyConstantTimeSecret,
  verifyOpsLinkToken,
  verifyOpsPasscode,
} from '@/lib/opsPasscode';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { TeamMember } from '@/lib/teamAuth';
import {
  answerTelegramCallbackQuery,
  deleteTelegramMessage,
  editTelegramMessageText,
  sendTelegramMessage,
} from '@/lib/telegram';
import { notifyTelegramBookingStatusChange } from '@/lib/telegramBookingConfirmation';
import type { Booking, Provider, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';

interface TelegramOpsMessage {
  message_id: number;
  chat: { id: number | string; type?: string };
  from?: { id: number | string; first_name?: string };
  text?: string;
}

interface TelegramOpsCallbackQuery {
  id: string;
  from: { id: number | string; first_name?: string };
  data?: string;
  message?: { chat: { id: number | string }; message_id: number; text?: string };
}

interface TelegramOpsUpdate {
  message?: TelegramOpsMessage;
  callback_query?: TelegramOpsCallbackQuery;
}

function cairoToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function opsKeyboard(slug: string) {
  const baseUrl = `https://www.zahya.tech/tg/ops/${encodeURIComponent(slug)}`;
  return {
    inline_keyboard: [
      [
        { text: '📱 فتح لوحة الإدارة · Open Ops App', web_app: { url: baseUrl } },
      ],
      [
        { text: '📷 مسح كود QR · Scan QR', web_app: { url: `${baseUrl}?tab=qr` } },
      ],
    ],
  };
}

async function updateActorAuthFields(
  actor: OpsActor,
  patch: { unlockedUntil?: string; lockState?: string; passcodeHash?: string },
): Promise<void> {
  const app = getAppwriteServerServices();
  if (actor.role === 'owner') {
    await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'providers',
      rowId: actor.provider.$id,
      data: {
        ...(patch.unlockedUntil !== undefined ? { opsOwnerUnlockedUntil: patch.unlockedUntil } : {}),
        ...(patch.lockState !== undefined ? { opsOwnerLockState: patch.lockState } : {}),
        ...(patch.passcodeHash !== undefined ? { opsOwnerPasscodeHash: patch.passcodeHash } : {}),
      },
    });
    return;
  }

  await app.tablesDB.updateRow({
    databaseId: app.databaseId,
    tableId: 'team_members',
    rowId: actor.member.$id,
    data: {
      ...(patch.unlockedUntil !== undefined ? { opsUnlockedUntil: patch.unlockedUntil } : {}),
      ...(patch.lockState !== undefined ? { opsLockState: patch.lockState } : {}),
      ...(patch.passcodeHash !== undefined ? { opsPasscodeHash: patch.passcodeHash } : {}),
    },
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerId: string }> },
) {
  const { providerId } = await params;
  if (!isValidAppwriteId(providerId)) {
    return NextResponse.json({ error: 'Invalid provider.' }, { status: 400 });
  }

  const limited = enforceRateLimit(request, {
    scope: 'telegram-ops-webhook',
    subject: providerId,
    limit: 120,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const app = getAppwriteServerServices();
  let provider: Provider & Models.Row;
  try {
    provider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', providerId);
  } catch {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const headerSecret = request.headers.get('x-telegram-bot-api-secret-token');
  if (
    !provider.isActive ||
    !provider.opsTelegramBotToken ||
    !provider.opsWebhookSecret ||
    !verifyConstantTimeSecret(headerSecret, provider.opsWebhookSecret)
  ) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const botToken = provider.opsTelegramBotToken;
  const update = (await request.json().catch(() => ({}))) as TelegramOpsUpdate;

  // Handle inline callback queries (owner-only receipt approval / rejection)
  if (update.callback_query) {
    const cq = update.callback_query;
    const tgUserId = String(cq.from.id);
    const actor = await resolveOpsActorByTelegramUser(provider, tgUserId);
    if (!actor || actor.role !== 'owner') {
      await answerTelegramCallbackQuery(
        botToken,
        cq.id,
        'صلاحية المالك فقط / Owner access only.',
        true,
      ).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    const sessionUnlocked =
      Boolean(provider.opsOwnerPasscodeHash) && isTimestampInFuture(provider.opsOwnerUnlockedUntil);
    if (!sessionUnlocked) {
      await answerTelegramCallbackQuery(
        botToken,
        cq.id,
        'الجلسة مقفولة! ابعت رمز المرور في الشات أولاً. / Locked! Send your passcode in chat first.',
        true,
      ).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    const data = cq.data ?? '';
    const approveMatch = /^approve_booking:([A-Za-z0-9._-]{1,36})$/.exec(data);
    const rejectMatch = /^reject_booking:([A-Za-z0-9._-]{1,36})$/.exec(data);
    const bookingId = approveMatch?.[1] ?? rejectMatch?.[1];
    if (!bookingId || !isValidAppwriteId(bookingId)) {
      await answerTelegramCallbackQuery(botToken, cq.id, 'Invalid booking.', true).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    let booking: Booking & Models.Row;
    try {
      booking = await app.tablesDB.getRow<Booking & Models.Row>(app.databaseId, 'bookings', bookingId);
    } catch {
      await answerTelegramCallbackQuery(botToken, cq.id, 'Booking not found.', true).catch(() => {});
      return NextResponse.json({ ok: true });
    }
    if (booking.providerId !== provider.$id) {
      await answerTelegramCallbackQuery(botToken, cq.id, 'Unauthorized.', true).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    const service = await app.tablesDB
      .getRow<Service & Models.Row>(app.databaseId, 'services', booking.serviceId)
      .catch(() => null);
    const parsed = parseBookingNotes(booking.notes, service ? [service] : [], booking.serviceId);
    const summaryTitle = parsed.serviceNames.join(' + ') || service?.title || 'Appointment';

    if (approveMatch) {
      const updated = await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: {
          bookingStatus: 'confirmed',
          depositStatus: 'verified',
          qrToken: booking.qrToken || crypto.randomUUID(),
          qrStatus: 'active',
        },
      });
      if (booking.telegramChatId && provider.telegramBotToken && service) {
        await notifyTelegramBookingStatusChange(
          provider,
          booking,
          updated,
          { ...service, title: summaryTitle },
        ).catch(() => {});
      }
      await answerTelegramCallbackQuery(botToken, cq.id, 'تم التأكيد! ✅ / Approved!').catch(() => {});
      if (cq.message) {
        await editTelegramMessageText(
          botToken,
          cq.message.chat.id,
          cq.message.message_id,
          `✅ تم تأكيد الحجز (${booking.clientName} · ${summaryTitle} · ${booking.bookingDate} ${booking.startTime})\nApproved by Owner`,
          opsKeyboard(provider.slug),
        ).catch(() => {});
      }
    } else if (rejectMatch) {
      await app.tablesDB.updateRow<Booking & Models.Row>({
        databaseId: app.databaseId,
        tableId: 'bookings',
        rowId: booking.$id,
        data: {
          bookingStatus: 'pending',
          depositStatus: 'unpaid',
          aiVerificationNote: 'AI_REJECTED: Rejected by studio owner from Telegram Ops.',
        },
      });
      if (booking.telegramChatId && provider.telegramBotToken) {
        await sendTelegramMessage(
          provider.telegramBotToken,
          booking.telegramChatId,
          `أهلاً ${booking.clientName}، الصالون راجع الإيصال ومحتاج صورة أوضح أو تحويل صحيح لتأكيد حجز ${summaryTitle}.\nHi ${booking.clientName}, please send a clearer receipt photo to confirm your ${summaryTitle} booking.`,
        ).catch(() => {});
      }
      await answerTelegramCallbackQuery(botToken, cq.id, 'تم رفض الإيصال / Receipt rejected').catch(() => {});
      if (cq.message) {
        await editTelegramMessageText(
          botToken,
          cq.message.chat.id,
          cq.message.message_id,
          `❌ تم رفض الإيصال (${booking.clientName} · ${summaryTitle})\nRejected by Owner — client notified.`,
          opsKeyboard(provider.slug),
        ).catch(() => {});
      }
    }

    return NextResponse.json({ ok: true });
  }

  const message = update.message;
  if (!message?.from || !message.text) {
    return NextResponse.json({ ok: true });
  }

  const chatId = String(message.chat.id);
  const tgUserId = String(message.from.id);
  const text = message.text.trim();

  // 1. Single-use binding link: /start link_<token>
  const linkMatch = /^\/start(?:@\w+)?\s+link_([a-fA-F0-9]{16,128})$/i.exec(text);
  if (linkMatch) {
    const rawToken = linkMatch[1];
    if (provider.opsOwnerLinkToken && verifyOpsLinkToken(rawToken, provider.opsOwnerLinkToken)) {
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'providers',
        rowId: provider.$id,
        data: {
          opsOwnerTelegramUserId: tgUserId,
          opsOwnerTelegramChatId: chatId,
          opsOwnerLinkToken: '',
          opsOwnerUnlockedUntil: '',
          opsOwnerLockState: '',
        },
      });
      await sendTelegramMessage(
        botToken,
        chatId,
        `تم ربط حساب المالك بنجاح في ${provider.name}! 🔐\nاكتب رمز المرور (Ops Passcode) دلوقتي عشان تفتح الأوامر.\n\nOwner account linked for ${provider.name}! Send your Ops Passcode now to unlock.`,
      );
      return NextResponse.json({ ok: true });
    }

    const staffMembers = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
      Query.equal('providerId', provider.$id),
    ]);
    const matchingStaff = staffMembers.find(
      (member) =>
        member.status === 'active' &&
        Boolean(member.opsLinkToken) &&
        verifyOpsLinkToken(rawToken, member.opsLinkToken),
    );
    if (matchingStaff) {
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: matchingStaff.$id,
        data: {
          opsTelegramUserId: tgUserId,
          opsTelegramChatId: chatId,
          opsLinkToken: '',
          opsUnlockedUntil: '',
          opsLockState: '',
        },
      });
      await sendTelegramMessage(
        botToken,
        chatId,
        `أهلاً ${matchingStaff.name}! تم ربط حساب الموظف بنجاح في ${provider.name} 🔐\nاكتب رمز المرور (Passcode) دلوقتي عشان تفتح الجدول والماسح.\n\nStaff account linked for ${provider.name}! Send your Ops Passcode now to unlock.`,
      );
      return NextResponse.json({ ok: true });
    }

    await sendTelegramMessage(
      botToken,
      chatId,
      'الرابط ده غير صالح أو تم استخدامه قبل كده. اطلب رابط جديد من لوحة التحكم.\nThis link is invalid or already used. Request a new link from the dashboard.',
    );
    return NextResponse.json({ ok: true });
  }

  // 2. Resolve bound owner or active staff member for THIS provider only
  const actor = await resolveOpsActorByTelegramUser(provider, tgUserId);
  if (!actor) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `الحساب ده غير مصرح له بإدارة ${provider.name}. اطلب رابط ربط من المالك.\nThis Telegram account is not authorized for ${provider.name}. Ask the owner for a link.`,
    );
    return NextResponse.json({ ok: true });
  }

  const storedHash =
    actor.role === 'owner' ? provider.opsOwnerPasscodeHash : actor.member.opsPasscodeHash;
  const lockState = actor.role === 'owner' ? provider.opsOwnerLockState : actor.member.opsLockState;
  const unlockedUntil =
    actor.role === 'owner' ? provider.opsOwnerUnlockedUntil : actor.member.opsUnlockedUntil;
  const isPrivateChat = !message.chat.type || message.chat.type === 'private';

  // Immediate lock command (clears any in-progress passcode change step while keeping lockouts)
  if (/^\/lock(?:@\w+)?(?:\s|$)/i.test(text)) {
    const clearedStepState = serializePasscodeStepState(lockState, null);
    await updateActorAuthFields(actor, { unlockedUntil: '', lockState: clearedStepState });
    await sendTelegramMessage(
      botToken,
      chatId,
      'تم قفل جلسة الإدارة بنجاح 🔒 ابعت رمز المرور لو حابب تفتحها تاني.\nOps chat locked 🔒 Send your passcode anytime to unlock.',
    );
    return NextResponse.json({ ok: true });
  }

  // Passcode verification (/unlock <code> OR raw passcode when locked)
  const unlockCmd = /^\/unlock(?:@\w+)?\s+(\S+)$/i.exec(text);
  const isAlreadyUnlocked = Boolean(storedHash) && isTimestampInFuture(unlockedUntil);
  const candidatePasscode = unlockCmd ? unlockCmd[1].trim() : !text.startsWith('/') && !isAlreadyUnlocked ? text : '';

  if (candidatePasscode) {
    await deleteTelegramMessage(botToken, chatId, message.message_id).catch(() => {});

    if (!isPrivateChat) {
      await sendTelegramMessage(
        botToken,
        chatId,
        '⚠️ لحماية الأمان، أدخل رمز المرور في محادثة خاصة (DM) مع البوت فقط.\nFor security, send your Ops Passcode in a private chat (DM) with the bot only.',
      );
      return NextResponse.json({ ok: true });
    }

    if (!storedHash) {
      await sendTelegramMessage(
        botToken,
        chatId,
        'لم يتم تعيين رمز مرور بعد في لوحة التحكم. / No Ops Passcode configured yet in dashboard.',
      );
      return NextResponse.json({ ok: true });
    }

    const activeLockSeconds = getActiveLockoutSeconds(lockState);
    if (activeLockSeconds > 0) {
      const mins = Math.ceil(activeLockSeconds / 60);
      await sendTelegramMessage(
        botToken,
        chatId,
        `تم إيقاف المحاولات مؤقتاً بسبب محاولات خاطئة. حاول بعد ${mins} دقيقة.\nToo many wrong attempts. Try again in ${mins} min.`,
      );
      return NextResponse.json({ ok: true });
    }

    if (!verifyOpsPasscode(candidatePasscode, storedHash)) {
      const nextLock = recordOpsFailedAttempt(lockState);
      await updateActorAuthFields(actor, { lockState: nextLock.serialized });
      await sendTelegramMessage(
        botToken,
        chatId,
        nextLock.locked
          ? 'رمز المرور غلط 5 مرات — تم القفل لمدة 15 دقيقة. / Wrong passcode 5 times — locked for 15 min.'
          : `رمز المرور غلط (${nextLock.attempts}/5). حاول تاني.\nWrong passcode (${nextLock.attempts}/5). Try again.`,
      );
      return NextResponse.json({ ok: true });
    }

    const nextUnlockedUntil = new Date(Date.now() + OPS_BOT_UNLOCK_WINDOW_MS).toISOString();
    await updateActorAuthFields(actor, { unlockedUntil: nextUnlockedUntil, lockState: '' });

    const roleHintAr =
      actor.role === 'owner'
        ? 'الأوامر المتاحة: /today /pending /revenue /search /scan /app /setpasscode /lock'
        : 'الأوامر المتاحة: /today /search /scan /app /setpasscode /lock';
    const roleHintEn =
      actor.role === 'owner'
        ? 'Commands: /today /pending /revenue /search /scan /app /setpasscode /lock'
        : 'Commands: /today /search /scan /app /setpasscode /lock';

    await sendTelegramMessage(
      botToken,
      chatId,
      `🔓 أهلاً ${actor.displayName}! تم فتح الإدارة لمدة 24 ساعة.\n${roleHintAr}\n\n🔓 Unlocked for 24h!\n${roleHintEn}`,
      opsKeyboard(provider.slug),
    );
    return NextResponse.json({ ok: true });
  }

  // Session Gate: reject all commands (including /setpasscode) until unlocked
  if (!isAlreadyUnlocked) {
    if (/^\/setpasscode(?:@\w+)?(?:\s|$)/i.test(text)) {
      await deleteTelegramMessage(botToken, chatId, message.message_id).catch(() => {});
    }
    await sendTelegramMessage(
      botToken,
      chatId,
      `🔐 الجلسة مقفولة لحماية بيانات ${provider.name}.\nابعت رمز المرور (Ops Passcode) دلوقتي أو /unlock <الرمز>.\n\n🔐 Locked. Send your Ops Passcode now to unlock.`,
    );
    return NextResponse.json({ ok: true });
  }

  // Self-service passcode change inside private DM (/setpasscode)
  const isSetPasscodeCmd = /^\/setpasscode(?:@\w+)?(?:\s|$)/i.test(text);
  const activePasscodeStep = getActivePasscodeStep(lockState);

  if (isSetPasscodeCmd) {
    await deleteTelegramMessage(botToken, chatId, message.message_id).catch(() => {});

    if (!isPrivateChat) {
      await sendTelegramMessage(
        botToken,
        chatId,
        '⚠️ لتغيير رمز المرور بأمان، افتح محادثة خاصة (DM) مع البوت واستخدم /setpasscode.\nFor security, change your passcode in a private chat (DM) with the bot only.',
      );
      return NextResponse.json({ ok: true });
    }

    if (!storedHash) {
      await sendTelegramMessage(
        botToken,
        chatId,
        'لم يتم تعيين رمز مرور بعد في لوحة التحكم. / No Ops Passcode configured yet in dashboard.',
      );
      return NextResponse.json({ ok: true });
    }

    const activeLockSeconds = getActiveLockoutSeconds(lockState);
    if (activeLockSeconds > 0) {
      const mins = Math.ceil(activeLockSeconds / 60);
      await sendTelegramMessage(
        botToken,
        chatId,
        `تم إيقاف المحاولات مؤقتاً. حاول بعد ${mins} دقيقة.\nToo many wrong attempts. Try again in ${mins} min.`,
      );
      return NextResponse.json({ ok: true });
    }

    const oneLineMatch = /^\/setpasscode(?:@\w+)?\s+(\S+)\s+(\S+)\s*$/i.exec(text);
    const hasExtraArgs = /^\/setpasscode(?:@\w+)?\s+\S+/i.test(text);

    if (hasExtraArgs && !oneLineMatch) {
      await sendTelegramMessage(
        botToken,
        chatId,
        'اكتب الأمر كده:\n/setpasscode <الرمز_الحالي> <الرمز_الجديد>\nأو ابعت /setpasscode بس للمتابعة خطوة بخطوة.\n\nUse:\n/setpasscode <current> <new>\nOr send /setpasscode for step-by-step.',
      );
      return NextResponse.json({ ok: true });
    }

    if (oneLineMatch) {
      const [, currentRaw, nextRaw] = oneLineMatch;
      if (!verifyOpsPasscode(currentRaw.trim(), storedHash)) {
        const nextLock = recordOpsFailedAttempt(lockState);
        await updateActorAuthFields(actor, {
          lockState: nextLock.serialized,
          ...(nextLock.locked ? { unlockedUntil: '' } : {}),
        });
        await sendTelegramMessage(
          botToken,
          chatId,
          nextLock.locked
            ? 'رمز المرور الحالي غلط 5 مرات — تم القفل لمدة 15 دقيقة. / Wrong current passcode 5 times — locked for 15 min.'
            : `رمز المرور الحالي غلط (${nextLock.attempts}/5). حاول تاني.\nWrong current passcode (${nextLock.attempts}/5). Try again.`,
        );
        return NextResponse.json({ ok: true });
      }

      const validNew = validateOpsPasscodeFormat(nextRaw);
      if (!validNew.ok) {
        await sendTelegramMessage(
          botToken,
          chatId,
          `⚠️ رمز المرور الجديد لازم يكون 4 إلى 16 حرف إنجليزي أو رقم بدون مسافات.\n${validNew.error}`,
        );
        return NextResponse.json({ ok: true });
      }

      if (verifyOpsPasscode(validNew.passcode, storedHash)) {
        await sendTelegramMessage(
          botToken,
          chatId,
          '⚠️ اختر رمز مرور جديد مختلف عن الرمز الحالي.\nNew passcode must differ from your current passcode.',
        );
        return NextResponse.json({ ok: true });
      }

      await updateActorAuthFields(actor, {
        passcodeHash: hashOpsPasscode(validNew.passcode),
        lockState: '',
      });
      await sendTelegramMessage(
        botToken,
        chatId,
        '✅ تم تغيير رمز المرور بنجاح وحذف الرسالة لحمايتك!\nPasscode updated successfully and your message was deleted for privacy.',
        opsKeyboard(provider.slug),
      );
      return NextResponse.json({ ok: true });
    }

    // Interactive Step 1
    await updateActorAuthFields(actor, {
      lockState: serializePasscodeStepState(lockState, 'await_current'),
    });
    await sendTelegramMessage(
      botToken,
      chatId,
      '🔐 تغيير رمز المرور (خطوة 1 من 2):\nابعت رمز المرور **الحالي** دلوقتي (أو /cancel للإلغاء).\n\nChange Passcode (Step 1/2):\nSend your **current** passcode now (or /cancel).',
    );
    return NextResponse.json({ ok: true });
  }

  if (activePasscodeStep) {
    if (/^\/cancel(?:@\w+)?(?:\s|$)/i.test(text)) {
      await updateActorAuthFields(actor, {
        lockState: serializePasscodeStepState(lockState, null),
      });
      await sendTelegramMessage(
        botToken,
        chatId,
        'تم إلغاء تغيير رمز المرور.\nPasscode change cancelled.',
        opsKeyboard(provider.slug),
      );
      return NextResponse.json({ ok: true });
    }

    if (!text.startsWith('/')) {
      await deleteTelegramMessage(botToken, chatId, message.message_id).catch(() => {});

      if (!isPrivateChat) {
        await updateActorAuthFields(actor, {
          lockState: serializePasscodeStepState(lockState, null),
        });
        await sendTelegramMessage(
          botToken,
          chatId,
          '⚠️ لتغيير رمز المرور بأمان، افتح محادثة خاصة (DM) مع البوت فقط.\nFor security, change your passcode in a private chat (DM) with the bot only.',
        );
        return NextResponse.json({ ok: true });
      }

      const activeLockSeconds = getActiveLockoutSeconds(lockState);
      if (activeLockSeconds > 0) {
        const mins = Math.ceil(activeLockSeconds / 60);
        await sendTelegramMessage(
          botToken,
          chatId,
          `تم إيقاف المحاولات مؤقتاً. حاول بعد ${mins} دقيقة.\nToo many wrong attempts. Try again in ${mins} min.`,
        );
        return NextResponse.json({ ok: true });
      }

      if (activePasscodeStep === 'await_current') {
        if (!verifyOpsPasscode(text, storedHash)) {
          const nextLock = recordOpsFailedAttempt(lockState);
          await updateActorAuthFields(actor, {
            lockState: nextLock.serialized,
            ...(nextLock.locked ? { unlockedUntil: '' } : {}),
          });
          await sendTelegramMessage(
            botToken,
            chatId,
            nextLock.locked
              ? 'رمز المرور الحالي غلط 5 مرات — تم القفل لمدة 15 دقيقة. / Wrong current passcode 5 times — locked for 15 min.'
              : `رمز المرور الحالي غلط (${nextLock.attempts}/5). حاول تاني (أو /cancel).\nWrong current passcode (${nextLock.attempts}/5). Try again (or /cancel).`,
          );
          return NextResponse.json({ ok: true });
        }

        await updateActorAuthFields(actor, {
          lockState: serializePasscodeStepState(lockState, 'await_new'),
        });
        await sendTelegramMessage(
          botToken,
          chatId,
          '✅ تمام! (خطوة 2 من 2):\nابعت رمز المرور **الجديد** (4 إلى 16 حرف إنجليزي أو رقم بدون مسافات) أو /cancel.\n\nVerified! (Step 2/2):\nSend your **new** passcode (4-16 letters/digits, no spaces) or /cancel.',
        );
        return NextResponse.json({ ok: true });
      }

      if (activePasscodeStep === 'await_new') {
        const validNew = validateOpsPasscodeFormat(text);
        if (!validNew.ok) {
          await sendTelegramMessage(
            botToken,
            chatId,
            `⚠️ رمز المرور الجديد لازم يكون 4 إلى 16 حرف إنجليزي أو رقم بدون مسافات (أو /cancel).\n${validNew.error}`,
          );
          return NextResponse.json({ ok: true });
        }

        if (verifyOpsPasscode(validNew.passcode, storedHash)) {
          await sendTelegramMessage(
            botToken,
            chatId,
            '⚠️ اختر رمز مرور جديد مختلف عن الرمز الحالي (أو /cancel).\nNew passcode must differ from your current passcode.',
          );
          return NextResponse.json({ ok: true });
        }

        await updateActorAuthFields(actor, {
          passcodeHash: hashOpsPasscode(validNew.passcode),
          lockState: '',
        });
        await sendTelegramMessage(
          botToken,
          chatId,
          '✅ تم تغيير رمز المرور بنجاح وحذف الرسائل لحمايتك!\nPasscode updated successfully and your messages were deleted for privacy.',
          opsKeyboard(provider.slug),
        );
        return NextResponse.json({ ok: true });
      }
    }

    // Any other slash command clears the stale interactive step and runs normally
    await updateActorAuthFields(actor, {
      lockState: serializePasscodeStepState(lockState, null),
    });
  }

  // Unlocked Commands
  if (/^\/(start|menu|app|scan)(?:@\w+)?(?:\s|$)/i.test(text)) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `👋 أهلاً ${actor.displayName} في إدارة ${provider.name}!\nاضغط تحت لفتح التطبيق أو مسح كود QR مباشرة 👇`,
      opsKeyboard(provider.slug),
    );
    return NextResponse.json({ ok: true });
  }

  const today = cairoToday();
  const [bookings, services] = await Promise.all([
    listAllRows<Booking & Models.Row>(app.tablesDB, app.databaseId, 'bookings', [
      Query.equal('providerId', provider.$id),
    ]),
    listAllRows<Service & Models.Row>(app.tablesDB, app.databaseId, 'services', [
      Query.equal('providerId', provider.$id),
      Query.select(['$id', 'title', 'durationMinutes']),
    ]),
  ]);

  if (/^\/today(?:@\w+)?(?:\s|$)/i.test(text)) {
    const todayRows = bookings
      .filter((b) => b.bookingDate === today && b.bookingStatus !== 'cancelled' && b.bookingStatus !== 'expired')
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    if (todayRows.length === 0) {
      await sendTelegramMessage(
        botToken,
        chatId,
        `📅 مفيش حجوزات النهاردة (${today}).\nNo bookings today (${today}).`,
        opsKeyboard(provider.slug),
      );
      return NextResponse.json({ ok: true });
    }

    const lines = todayRows.slice(0, 20).map((b) => {
      const parsed = parseBookingNotes(b.notes, services, b.serviceId);
      const svc = parsed.serviceNames.join(' + ') || 'Service';
      const spec = parsed.specialistName ? ` · 👩‍🎨 ${parsed.specialistName}` : '';
      const priceBit = actor.role === 'owner' ? ` · ${b.totalPrice}` : '';
      return `• ${b.startTime}–${b.endTime} | ${b.clientName} | ${svc}${spec}${priceBit} [${b.bookingStatus}]`;
    });

    await sendTelegramMessage(
      botToken,
      chatId,
      `📅 جدول اليوم (${today}) — ${todayRows.length} حجز:\n\n${lines.join('\n')}`,
      opsKeyboard(provider.slug),
    );
    return NextResponse.json({ ok: true });
  }

  if (/^\/pending(?:@\w+)?(?:\s|$)/i.test(text)) {
    if (actor.role !== 'owner') {
      await sendTelegramMessage(
        botToken,
        chatId,
        'الأمر ده للمالك فقط. / Owner access only.',
      );
      return NextResponse.json({ ok: true });
    }
    const pendingRows = bookings
      .filter((b) => b.bookingStatus === 'pending' && b.bookingDate >= today)
      .sort((a, b) => `${a.bookingDate} ${a.startTime}`.localeCompare(`${b.bookingDate} ${b.startTime}`));
    if (pendingRows.length === 0) {
      await sendTelegramMessage(
        botToken,
        chatId,
        '✅ مفيش حجوزات معلقة دلوقتي! / No pending bookings.',
        opsKeyboard(provider.slug),
      );
      return NextResponse.json({ ok: true });
    }
    const first = pendingRows[0];
    const parsedFirst = parseBookingNotes(first.notes, services, first.serviceId);
    const listSummary = pendingRows
      .slice(0, 8)
      .map((b) => {
        const p = parseBookingNotes(b.notes, services, b.serviceId);
        return `• ${b.bookingDate} ${b.startTime} | ${b.clientName} | ${p.serviceNames.join(' + ') || 'Service'} (${b.depositStatus})`;
      })
      .join('\n');

    await sendTelegramMessage(
      botToken,
      chatId,
      `⏳ حجوزات في انتظار التأكيد (${pendingRows.length}):\n\n${listSummary}`,
      {
        inline_keyboard: [
          ...(first.depositReceiptUrl
            ? [
                [
                  { text: `✅ تأكيد: ${first.clientName}`, callback_data: `approve_booking:${first.$id}` },
                  { text: '❌ رفض', callback_data: `reject_booking:${first.$id}` },
                ],
              ]
            : []),
          [{ text: '📱 فتح المراجعة والصور · Open Ops App', web_app: { url: `https://www.zahya.tech/tg/ops/${encodeURIComponent(provider.slug)}` } }],
        ],
      },
    );
    void parsedFirst;
    return NextResponse.json({ ok: true });
  }

  if (/^\/revenue(?:@\w+)?(?:\s|$)/i.test(text)) {
    if (actor.role !== 'owner') {
      await sendTelegramMessage(botToken, chatId, 'الأمر ده للمالك فقط. / Owner access only.');
      return NextResponse.json({ ok: true });
    }
    const todayConfirmed = bookings.filter(
      (b) => b.bookingDate === today && ['confirmed', 'checked_in', 'completed'].includes(b.bookingStatus),
    );
    const totalToday = todayConfirmed.reduce((sum, b) => sum + (Number(b.totalPrice) || 0), 0);
    const depositToday = todayConfirmed.reduce((sum, b) => sum + (Number(b.depositRequired) || 0), 0);
    await sendTelegramMessage(
      botToken,
      chatId,
      `💰 ملخص مبيعات اليوم (${today}):\n• حجوزات مؤكدة: ${todayConfirmed.length}\n• إجمالي القيمة: ${totalToday}\n• إجمالي العربون: ${depositToday}`,
      opsKeyboard(provider.slug),
    );
    return NextResponse.json({ ok: true });
  }

  const searchMatch = /^\/search(?:@\w+)?\s+(.+)$/i.exec(text);
  if (searchMatch) {
    const q = searchMatch[1].trim().toLowerCase();
    const matches = bookings
      .filter((b) =>
        b.bookingDate >= today &&
        b.bookingStatus !== 'cancelled' &&
        (b.clientName.toLowerCase().includes(q) ||
          (actor.role === 'owner' && b.clientWhatsapp.toLowerCase().includes(q))),
      )
      .slice(0, 8);
    if (matches.length === 0) {
      await sendTelegramMessage(botToken, chatId, `🔍 مفيش نتائج لـ "${searchMatch[1]}". / No matches.`);
      return NextResponse.json({ ok: true });
    }
    const out = matches
      .map((b) => {
        const p = parseBookingNotes(b.notes, services, b.serviceId);
        return `• ${b.bookingDate} ${b.startTime} | ${b.clientName} | ${p.serviceNames.join(' + ') || 'Service'} [${b.bookingStatus}]`;
      })
      .join('\n');
    await sendTelegramMessage(botToken, chatId, `🔍 نتائج البحث:\n\n${out}`, opsKeyboard(provider.slug));
    return NextResponse.json({ ok: true });
  }

  await sendTelegramMessage(
    botToken,
    chatId,
    actor.role === 'owner'
      ? 'الأوامر: /today · /pending · /revenue · /search <اسم> · /scan · /app · /lock'
      : 'الأوامر: /today · /search <اسم> · /scan · /app · /lock',
    opsKeyboard(provider.slug),
  );
  return NextResponse.json({ ok: true });
}
