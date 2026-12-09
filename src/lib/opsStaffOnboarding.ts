import 'server-only';
import { ID, Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { OpsAccessError } from '@/lib/opsAuth';
import {
  assertStaffTenantBelongsToProvider,
  buildOpsStaffInvitePayload,
  buildRevokedStaffRecord,
  buildStaffOnboardingRecord,
  generateHighEntropyToken,
  generateSixDigitPasscode,
  hashOpsLinkToken,
  hashOpsPasscode,
  validateStaffDisplayName,
} from '@/lib/opsPasscode';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import type { TeamMember } from '@/lib/teamAuth';
import type { Provider } from '@/types/booking';

export interface OpsStaffSummary {
  $id: string;
  name: string;
  role: string;
  status: TeamMember['status'];
  hasOpsPasscode: boolean;
  hasOpsTelegramLinked: boolean;
}

export interface OpsStaffInviteResult {
  member: OpsStaffSummary;
  passcode: string;
  linkUrl: string;
  messageText: string;
  shareUrl: string;
}

export function sanitizeOpsStaffSummary(member: TeamMember): OpsStaffSummary {
  return {
    $id: member.$id,
    name: member.name,
    role: member.role || 'staff',
    status: member.status,
    hasOpsPasscode: Boolean(member.opsPasscodeHash),
    hasOpsTelegramLinked: Boolean(member.opsTelegramUserId && member.opsTelegramChatId),
  };
}

export async function listProviderOpsStaff(providerId: string): Promise<OpsStaffSummary[]> {
  const app = getAppwriteServerServices();
  const rows = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
    Query.equal('providerId', providerId),
    Query.select([
      '$id',
      'providerId',
      'name',
      'role',
      'status',
      'opsTelegramUserId',
      'opsTelegramChatId',
      'opsPasscodeHash',
    ]),
  ]);

  return rows
    .filter((entry) => entry.providerId === providerId && entry.status === 'active')
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(sanitizeOpsStaffSummary);
}

export async function createOpsStaffWithInvite(
  provider: Provider & Models.Row,
  rawName: unknown,
): Promise<OpsStaffInviteResult> {
  if (!provider.opsTelegramBotToken || !provider.opsTelegramBotUsername) {
    throw new OpsAccessError(
      'بوت الإدارة غير مفعّل لهذا الصالون بعد. / Salon Ops Bot is not configured yet.',
      400,
    );
  }

  const nameCheck = validateStaffDisplayName(rawName);
  if (!nameCheck.ok) {
    throw new OpsAccessError(nameCheck.error, 400);
  }

  const app = getAppwriteServerServices();
  const { passcode, rawLinkToken, data } = buildStaffOnboardingRecord({
    providerId: provider.$id,
    name: nameCheck.name,
  });

  const created = await app.tablesDB.createRow<TeamMember>({
    databaseId: app.databaseId,
    tableId: 'team_members',
    rowId: ID.unique(),
    data,
  });

  revalidateProviderPublicCache(provider.slug);

  const payload = buildOpsStaffInvitePayload({
    providerName: provider.name,
    staffName: created.name,
    opsBotUsername: provider.opsTelegramBotUsername,
    rawLinkToken,
    passcode,
  });

  return {
    member: sanitizeOpsStaffSummary(created),
    passcode,
    ...payload,
  };
}

export async function reinviteOpsStaffMember(
  provider: Provider & Models.Row,
  memberId: string,
): Promise<OpsStaffInviteResult> {
  if (!isValidAppwriteId(memberId)) {
    throw new OpsAccessError('Invalid staff identifier.', 400);
  }
  if (!provider.opsTelegramBotToken || !provider.opsTelegramBotUsername) {
    throw new OpsAccessError(
      'بوت الإدارة غير مفعّل لهذا الصالون بعد. / Salon Ops Bot is not configured yet.',
      400,
    );
  }

  const app = getAppwriteServerServices();
  let existing: TeamMember;
  try {
    existing = await app.tablesDB.getRow<TeamMember>(app.databaseId, 'team_members', memberId);
  } catch {
    throw new OpsAccessError('Staff member not found.', 404);
  }
  const ownerCheck = assertStaffTenantBelongsToProvider(existing.providerId, provider.$id);
  if (!ownerCheck.ok) {
    throw new OpsAccessError(ownerCheck.error, ownerCheck.status);
  }
  if (existing.status !== 'active') {
    throw new OpsAccessError('Only active staff members can receive a new invite.', 400);
  }

  const passcode = generateSixDigitPasscode();
  const rawLinkToken = generateHighEntropyToken(20);
  const updated = await app.tablesDB.updateRow<TeamMember>({
    databaseId: app.databaseId,
    tableId: 'team_members',
    rowId: existing.$id,
    data: {
      opsTelegramUserId: '',
      opsTelegramChatId: '',
      opsPasscodeHash: hashOpsPasscode(passcode),
      opsLinkToken: hashOpsLinkToken(rawLinkToken),
      opsUnlockedUntil: '',
      opsLockState: '',
    },
  });

  const payload = buildOpsStaffInvitePayload({
    providerName: provider.name,
    staffName: updated.name,
    opsBotUsername: provider.opsTelegramBotUsername,
    rawLinkToken,
    passcode,
  });

  return {
    member: sanitizeOpsStaffSummary(updated),
    passcode,
    ...payload,
  };
}

export async function revokeOpsStaffMember(
  provider: Provider & Models.Row,
  memberId: string,
): Promise<OpsStaffSummary> {
  if (!isValidAppwriteId(memberId)) {
    throw new OpsAccessError('Invalid staff identifier.', 400);
  }

  const app = getAppwriteServerServices();
  let existing: TeamMember;
  try {
    existing = await app.tablesDB.getRow<TeamMember>(app.databaseId, 'team_members', memberId);
  } catch {
    throw new OpsAccessError('Staff member not found.', 404);
  }
  const ownerCheck = assertStaffTenantBelongsToProvider(existing.providerId, provider.$id);
  if (!ownerCheck.ok) {
    throw new OpsAccessError(ownerCheck.error, ownerCheck.status);
  }

  const updated = await app.tablesDB.updateRow<TeamMember>({
    databaseId: app.databaseId,
    tableId: 'team_members',
    rowId: existing.$id,
    data: buildRevokedStaffRecord(),
  });

  revalidateProviderPublicCache(provider.slug);

  return sanitizeOpsStaffSummary(updated);
}
