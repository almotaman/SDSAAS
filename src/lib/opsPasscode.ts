import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

export const OPS_SESSION_COOKIE = 'zahya_ops_session';
export const OPS_BOT_UNLOCK_WINDOW_MS = 24 * 60 * 60 * 1000;
export const OPS_WEBAPP_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
export const OPS_MAX_FAILED_ATTEMPTS = 5;
export const OPS_LOCKOUT_MS = 15 * 60 * 1000;
export const OPS_PASSCODE_STEP_TTL_MS = 5 * 60 * 1000;

export type OpsPasscodeFlowStep = 'await_current' | 'await_new' | 'await_staff_name';

export interface OpsLockState {
  attempts: number;
  lockedUntil?: string;
  passcodeStep?: OpsPasscodeFlowStep;
  passcodeStepExpiresAt?: string;
}

export interface OpsSessionPayload {
  providerId: string;
  telegramUserId: string;
  role: 'owner' | 'staff';
  memberId?: string;
  exp: number;
}

function getOpsSigningSecret(): string {
  const key = process.env.OPS_SESSION_SECRET || process.env.APPWRITE_API_KEY || '';
  if (!key) {
    throw new Error('Server Ops session secret is not configured.');
  }
  return createHmac('sha256', key).update('zahya-ops-signing-v1').digest('hex');
}

export function validateOpsPasscodeFormat(
  raw: unknown,
): { ok: true; passcode: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Passcode must be 4 to 16 letters or digits.' };
  }
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9]{4,16}$/.test(trimmed)) {
    return { ok: false, error: 'Passcode must be 4 to 16 English letters or numbers (no spaces).' };
  }
  return { ok: true, passcode: trimmed };
}

export function hashOpsPasscode(passcode: string): string {
  const saltHex = randomBytes(16).toString('hex');
  const derivedHex = scryptSync(passcode, saltHex, 32).toString('hex');
  return `scrypt1$${saltHex}$${derivedHex}`;
}

export function verifyOpsPasscode(passcode: string, storedHash: string | undefined | null): boolean {
  if (!passcode || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt1') return false;
  const [, saltHex, expectedHex] = parts;
  if (!/^[a-f0-9]{32}$/i.test(saltHex) || !/^[a-f0-9]{64}$/i.test(expectedHex)) return false;

  try {
    const derivedBuf = scryptSync(passcode, saltHex, 32);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    return derivedBuf.length === expectedBuf.length && timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function generateHighEntropyToken(byteLength = 24): string {
  return randomBytes(byteLength).toString('hex');
}

export function generateSixDigitPasscode(): string {
  return String(randomInt(100000, 1000000));
}

export function validateStaffDisplayName(
  raw: unknown,
): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'اكتبي اسم الموظفة (حرفين على الأقل). / Enter a staff name (at least 2 characters).' };
  }
  const cleaned = raw.replace(/[\r\n\t\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 80 || cleaned.startsWith('/')) {
    return {
      ok: false,
      error: 'الاسم لازم يكون من 2 إلى 80 حرف بدون رموز أوامر. / Name must be 2–80 characters.',
    };
  }
  return { ok: true, name: cleaned };
}

export function buildOpsStaffInvitePayload(input: {
  providerName: string;
  staffName: string;
  opsBotUsername: string;
  rawLinkToken: string;
  passcode: string;
}): {
  linkUrl: string;
  messageText: string;
  shareUrl: string;
} {
  const cleanBot = input.opsBotUsername.replace(/^@/, '').trim();
  const linkUrl = `https://t.me/${encodeURIComponent(cleanBot)}?start=${encodeURIComponent(`link_${input.rawLinkToken}`)}`;
  const messageText = [
    `👋 أهلاً يا ${input.staffName}! تم إضافتك في فريق ${input.providerName}.`,
    `1️⃣ افتحي البوت من الرابط: ${linkUrl}`,
    `2️⃣ اضغطي Start وبعدين اكتبي الرمز (PIN): ${input.passcode}`,
    `🔒 لتغيير الرمز لاحقاً اكتبي /setpasscode في البوت.`,
    '',
    `Hi ${input.staffName}! Welcome to ${input.providerName}.`,
    `1) Open: ${linkUrl}`,
    `2) Tap Start and enter Passcode: ${input.passcode}`,
  ].join('\n');

  const shareText = [
    `👋 أهلاً يا ${input.staffName}! تم إضافتك في فريق ${input.providerName}.`,
    `اضغطي الرابط واضغطي Start وبعدين اكتبي رمز الدخول (PIN): ${input.passcode}`,
    `Hi ${input.staffName}, open this link and enter Passcode: ${input.passcode}`,
  ].join('\n');

  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(linkUrl)}&text=${encodeURIComponent(shareText)}`;
  return { linkUrl, messageText, shareUrl };
}

export function assertOpsOwnerCommandAuthorized(input: {
  actorRole: 'owner' | 'staff' | null | undefined;
  unlocked: boolean;
  isPrivateChat: boolean;
}): { ok: true } | { ok: false; status: 400 | 401 | 403; error: string } {
  if (!input.actorRole || input.actorRole !== 'owner') {
    return {
      ok: false,
      status: 403,
      error: 'الأمر ده للمالك فقط. / Owner access only.',
    };
  }
  if (!input.unlocked) {
    return {
      ok: false,
      status: 401,
      error: 'الجلسة مقفولة! ابعت رمز المرور في الشات أولاً. / Locked! Send your passcode first.',
    };
  }
  if (!input.isPrivateChat) {
    return {
      ok: false,
      status: 400,
      error: '⚠️ إدارة الفريق متاحة في المحادثة الخاصة (DM) مع البوت فقط.\nStaff management is only allowed in a private DM chat.',
    };
  }
  return { ok: true };
}

export function assertStaffTenantBelongsToProvider(
  memberProviderId: string | undefined | null,
  expectedProviderId: string,
): { ok: true } | { ok: false; status: 403; error: string } {
  if (!memberProviderId || !expectedProviderId || memberProviderId !== expectedProviderId) {
    return {
      ok: false,
      status: 403,
      error: 'Unauthorized.',
    };
  }
  return { ok: true };
}

export function buildStaffOnboardingRecord(input: {
  providerId: string;
  name: string;
  nowIso?: string;
}) {
  const passcode = generateSixDigitPasscode();
  const rawLinkToken = generateHighEntropyToken(20);
  const nowIso = input.nowIso ?? new Date().toISOString();
  // team_members.email is required; use a non-routable .invalid address so email login cannot hijack Telegram staff.
  const internalEmail = `staff.${generateHighEntropyToken(6)}@ops.zahya.invalid`;

  return {
    passcode,
    rawLinkToken,
    data: {
      providerId: input.providerId,
      email: internalEmail,
      name: input.name,
      role: 'staff',
      status: 'active' as const,
      invitedAt: nowIso,
      acceptedAt: nowIso,
      opsTelegramUserId: '',
      opsTelegramChatId: '',
      opsPasscodeHash: hashOpsPasscode(passcode),
      opsLinkToken: hashOpsLinkToken(rawLinkToken),
      opsUnlockedUntil: '',
      opsLockState: '',
    },
  };
}

export function buildRevokedStaffRecord() {
  return {
    status: 'revoked' as const,
    inviteToken: '',
    opsTelegramUserId: '',
    opsTelegramChatId: '',
    opsLinkToken: '',
    opsPasscodeHash: '',
    opsUnlockedUntil: '',
    opsLockState: '',
  };
}

export function hashOpsLinkToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function verifyOpsLinkToken(rawToken: string, storedHash: string | undefined | null): boolean {
  if (!rawToken || !storedHash || !/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  try {
    const actualBuf = createHash('sha256').update(rawToken.trim()).digest();
    const expectedBuf = Buffer.from(storedHash, 'hex');
    return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function verifyConstantTimeSecret(received: string | null | undefined, expected: string | null | undefined): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parseOpsLockState(raw: string | undefined | null): OpsLockState {
  if (!raw) return { attempts: 0 };
  try {
    const parsed = JSON.parse(raw) as Partial<OpsLockState>;
    const validStep =
      parsed.passcodeStep === 'await_current' ||
      parsed.passcodeStep === 'await_new' ||
      parsed.passcodeStep === 'await_staff_name'
        ? parsed.passcodeStep
        : undefined;
    return {
      attempts: typeof parsed.attempts === 'number' && Number.isFinite(parsed.attempts) && parsed.attempts >= 0
        ? Math.floor(parsed.attempts)
        : 0,
      ...(typeof parsed.lockedUntil === 'string' && parsed.lockedUntil ? { lockedUntil: parsed.lockedUntil } : {}),
      ...(validStep ? { passcodeStep: validStep } : {}),
      ...(typeof parsed.passcodeStepExpiresAt === 'string' && parsed.passcodeStepExpiresAt
        ? { passcodeStepExpiresAt: parsed.passcodeStepExpiresAt }
        : {}),
    };
  } catch {
    return { attempts: 0 };
  }
}

export function getActivePasscodeStep(
  raw: string | undefined | null,
  nowMs = Date.now(),
): OpsPasscodeFlowStep | null {
  const state = parseOpsLockState(raw);
  if (!state.passcodeStep || !state.passcodeStepExpiresAt) return null;
  const expiresMs = Date.parse(state.passcodeStepExpiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return null;
  return state.passcodeStep;
}

export function serializePasscodeStepState(
  raw: string | undefined | null,
  step: OpsPasscodeFlowStep | null,
  nowMs = Date.now(),
): string {
  const current = parseOpsLockState(raw);
  const next: OpsLockState = {
    attempts: current.attempts,
    ...(current.lockedUntil ? { lockedUntil: current.lockedUntil } : {}),
    ...(step
      ? {
          passcodeStep: step,
          passcodeStepExpiresAt: new Date(nowMs + OPS_PASSCODE_STEP_TTL_MS).toISOString(),
        }
      : {}),
  };
  if (next.attempts === 0 && !next.lockedUntil && !next.passcodeStep) return '';
  return JSON.stringify(next);
}

export function getActiveLockoutSeconds(raw: string | undefined | null, nowMs = Date.now()): number {
  const state = parseOpsLockState(raw);
  if (!state.lockedUntil) return 0;
  const lockedMs = Date.parse(state.lockedUntil);
  if (!Number.isFinite(lockedMs) || lockedMs <= nowMs) return 0;
  return Math.max(1, Math.ceil((lockedMs - nowMs) / 1000));
}

export function recordOpsFailedAttempt(
  raw: string | undefined | null,
  nowMs = Date.now(),
): { attempts: number; locked: boolean; retryAfterSeconds: number; serialized: string } {
  const current = parseOpsLockState(raw);
  const currentlyLocked = current.lockedUntil && Date.parse(current.lockedUntil) > nowMs;
  if (currentlyLocked) {
    return {
      attempts: current.attempts,
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((Date.parse(current.lockedUntil!) - nowMs) / 1000)),
      serialized: JSON.stringify(current),
    };
  }

  const baseAttempts = current.lockedUntil && Date.parse(current.lockedUntil) <= nowMs ? 0 : current.attempts;
  const nextAttempts = baseAttempts + 1;
  const shouldLock = nextAttempts >= OPS_MAX_FAILED_ATTEMPTS;
  const preserveStep =
    !shouldLock && current.passcodeStep && current.passcodeStepExpiresAt && Date.parse(current.passcodeStepExpiresAt) > nowMs;
  const nextState: OpsLockState = shouldLock
    ? { attempts: nextAttempts, lockedUntil: new Date(nowMs + OPS_LOCKOUT_MS).toISOString() }
    : {
        attempts: nextAttempts,
        ...(preserveStep
          ? { passcodeStep: current.passcodeStep, passcodeStepExpiresAt: current.passcodeStepExpiresAt }
          : {}),
      };

  return {
    attempts: nextAttempts,
    locked: shouldLock,
    retryAfterSeconds: shouldLock ? Math.ceil(OPS_LOCKOUT_MS / 1000) : 0,
    serialized: JSON.stringify(nextState),
  };
}

export function isTimestampInFuture(iso: string | undefined | null, nowMs = Date.now()): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts > nowMs;
}

export function createOpsSessionToken(
  input: Omit<OpsSessionPayload, 'exp'> & { ttlSeconds?: number },
  secretOverride?: string,
): string {
  const secret = secretOverride || getOpsSigningSecret();
  const payload: OpsSessionPayload = {
    providerId: input.providerId,
    telegramUserId: input.telegramUserId,
    role: input.role,
    ...(input.memberId ? { memberId: input.memberId } : {}),
    exp: Math.floor(Date.now() / 1000) + (input.ttlSeconds ?? OPS_WEBAPP_SESSION_MAX_AGE_SECONDS),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOpsSessionToken(
  token: string | undefined | null,
  secretOverride?: string,
): OpsSessionPayload | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  try {
    const secret = secretOverride || getOpsSigningSecret();
    const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<OpsSessionPayload>;
    if (
      typeof parsed.providerId !== 'string' ||
      typeof parsed.telegramUserId !== 'string' ||
      (parsed.role !== 'owner' && parsed.role !== 'staff') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return {
      providerId: parsed.providerId,
      telegramUserId: parsed.telegramUserId,
      role: parsed.role,
      ...(typeof parsed.memberId === 'string' && parsed.memberId ? { memberId: parsed.memberId } : {}),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
