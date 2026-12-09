import 'server-only';
import { cookies } from 'next/headers';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import {
  OPS_SESSION_COOKIE,
  verifyOpsSessionToken,
} from '@/lib/opsPasscode';
import { isValidProviderSlug } from '@/lib/providerSlug';
import type { TeamMember } from '@/lib/teamAuth';
import { verifyTelegramInitData, type TelegramWebAppUser } from '@/lib/telegram';
import type { Provider } from '@/types/booking';

export class OpsAccessError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly locked = false,
  ) {
    super(message);
    this.name = 'OpsAccessError';
  }
}

export type OpsActor =
  | {
      role: 'owner';
      provider: Provider & Models.Row;
      telegramUserId: string;
      telegramChatId: string;
      displayName: string;
    }
  | {
      role: 'staff';
      provider: Provider & Models.Row;
      member: TeamMember;
      telegramUserId: string;
      telegramChatId: string;
      displayName: string;
    };

export function sanitizeAdminTeamMember(member: TeamMember): {
  $id: string;
  providerId: string;
  email: string;
  name: string;
  role: string;
  status: TeamMember['status'];
  inviteToken?: string;
  invitedAt?: string;
  acceptedAt?: string;
  hasOpsPasscode: boolean;
  hasOpsTelegramLinked: boolean;
} {
  return {
    $id: member.$id,
    providerId: member.providerId,
    email: member.email,
    name: member.name,
    role: member.role,
    status: member.status,
    ...(member.status === 'invited' && member.inviteToken ? { inviteToken: member.inviteToken } : {}),
    invitedAt: (member as TeamMember & { invitedAt?: string }).invitedAt,
    acceptedAt: member.acceptedAt,
    hasOpsPasscode: Boolean(member.opsPasscodeHash),
    hasOpsTelegramLinked: Boolean(member.opsTelegramUserId && member.opsTelegramChatId),
  };
}

export async function findProviderForOpsBySlug(
  providerSlug: string,
): Promise<(Provider & Models.Row) | null> {
  if (!isValidProviderSlug(providerSlug)) return null;
  const app = getAppwriteServerServices();
  const rows = await app.tablesDB.listRows<Provider & Models.Row>(app.databaseId, 'providers', [
    Query.equal('slug', providerSlug),
    Query.equal('isActive', true),
    Query.limit(1),
  ]);
  const provider = rows.rows.find((row) => row.isActive && Boolean(row.opsTelegramBotToken));
  return provider ?? null;
}

export async function resolveOpsActorByTelegramUser(
  provider: Provider & Models.Row,
  telegramUserId: string,
): Promise<OpsActor | null> {
  if (!telegramUserId) return null;

  if (provider.opsOwnerTelegramUserId && provider.opsOwnerTelegramUserId === telegramUserId) {
    return {
      role: 'owner',
      provider,
      telegramUserId,
      telegramChatId: provider.opsOwnerTelegramChatId || telegramUserId,
      displayName: provider.name,
    };
  }

  const app = getAppwriteServerServices();
  const members = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
    Query.equal('providerId', provider.$id),
    Query.equal('opsTelegramUserId', telegramUserId),
  ]);
  const activeMember = members.find(
    (entry) => entry.providerId === provider.$id && entry.status === 'active' && entry.opsTelegramUserId === telegramUserId,
  );
  if (!activeMember) return null;

  return {
    role: 'staff',
    provider,
    member: activeMember,
    telegramUserId,
    telegramChatId: activeMember.opsTelegramChatId || telegramUserId,
    displayName: activeMember.name,
  };
}

export async function requireOpsMiniAppActor(
  request: Request,
  providerSlug: string,
  options: {
    initDataOverride?: string;
    requireUnlocked?: boolean;
    requireOwner?: boolean;
  } = {},
): Promise<{ actor: OpsActor; tgUser: TelegramWebAppUser; unlocked: boolean }> {
  const provider = await findProviderForOpsBySlug(providerSlug);
  if (!provider?.opsTelegramBotToken) {
    throw new OpsAccessError('Ops Mini App is not configured for this studio.', 404);
  }

  const initData =
    options.initDataOverride ??
    request.headers.get('x-telegram-init-data') ??
    new URL(request.url).searchParams.get('initData') ??
    '';
  const tgUser = verifyTelegramInitData(initData, provider.opsTelegramBotToken);
  if (!tgUser) {
    throw new OpsAccessError('Telegram sign-in expired. Close and reopen the Ops Mini App.', 401);
  }

  const actor = await resolveOpsActorByTelegramUser(provider, String(tgUser.id));
  if (!actor) {
    throw new OpsAccessError('This Telegram account is not authorized for studio operations.', 403);
  }

  if (options.requireOwner && actor.role !== 'owner') {
    throw new OpsAccessError('Owner access required for this action.', 403);
  }

  const jar = await cookies();
  const rawSession = jar.get(OPS_SESSION_COOKIE)?.value;
  const session = verifyOpsSessionToken(rawSession);

  const hasPasscodeConfigured =
    actor.role === 'owner'
      ? Boolean(provider.opsOwnerPasscodeHash)
      : Boolean(actor.member.opsPasscodeHash);

  const sessionMatchesActor = Boolean(
    session &&
      hasPasscodeConfigured &&
      session.providerId === provider.$id &&
      session.telegramUserId === actor.telegramUserId &&
      session.role === actor.role &&
      (actor.role === 'owner' || session.memberId === actor.member.$id),
  );

  if (options.requireUnlocked && !sessionMatchesActor) {
    throw new OpsAccessError('Enter your Ops Passcode to unlock.', 403, true);
  }

  return { actor, tgUser, unlocked: sessionMatchesActor };
}

export function opsNoStoreErrorResponse(error: unknown): Response {
  const headers = { 'Cache-Control': 'no-store, max-age=0' };
  if (error instanceof OpsAccessError) {
    return Response.json(
      { error: error.message, ...(error.locked ? { locked: true } : {}) },
      { status: error.status, headers },
    );
  }
  const message = error instanceof Error ? error.message : 'Ops request failed.';
  return Response.json({ error: message }, { status: 500, headers });
}
