import { NextResponse } from 'next/server';
import { requireAdminProvider, requireOwnedProviderRow, adminErrorResponse } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { sanitizeAdminTeamMember } from '@/lib/opsAuth';
import {
  generateHighEntropyToken,
  hashOpsLinkToken,
  hashOpsPasscode,
  validateOpsPasscodeFormat,
} from '@/lib/opsPasscode';
import type { TeamMember } from '@/lib/teamAuth';

export const dynamic = 'force-dynamic';

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ memberId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { memberId } = await params;
    const member = await requireOwnedProviderRow<TeamMember>(context, 'team_members', memberId);
    if (member.status !== 'active') {
      return jsonNoStore({ error: 'Only active team members can configure Ops Telegram access.' }, 400);
    }

    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const app = getAppwriteServerServices();

    if (action === 'set_passcode') {
      const check = validateOpsPasscodeFormat(body.passcode);
      if (!check.ok) return jsonNoStore({ error: check.error }, 400);
      const updated = await app.tablesDB.updateRow<TeamMember>({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: memberId,
        data: {
          opsPasscodeHash: hashOpsPasscode(check.passcode),
          opsUnlockedUntil: '',
          opsLockState: '',
        },
      });
      return jsonNoStore({ member: sanitizeAdminTeamMember(updated) });
    }

    if (action === 'create_ops_link') {
      if (!context.provider.opsTelegramBotToken || !context.provider.opsTelegramBotUsername) {
        return jsonNoStore({ error: 'Connect the salon Ops Telegram Bot in Settings first.' }, 400);
      }
      if (!member.opsPasscodeHash) {
        return jsonNoStore({ error: 'Set a Staff Ops Passcode for this member before generating a Telegram link.' }, 400);
      }
      const rawToken = generateHighEntropyToken(20);
      const updated = await app.tablesDB.updateRow<TeamMember>({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: memberId,
        data: { opsLinkToken: hashOpsLinkToken(rawToken) },
      });
      const opsLinkUrl = `https://t.me/${encodeURIComponent(context.provider.opsTelegramBotUsername)}?start=${encodeURIComponent(`link_${rawToken}`)}`;
      return jsonNoStore({ member: sanitizeAdminTeamMember(updated), opsLinkUrl });
    }

    if (action === 'unlink_ops') {
      const updated = await app.tablesDB.updateRow<TeamMember>({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: memberId,
        data: {
          opsTelegramUserId: '',
          opsTelegramChatId: '',
          opsLinkToken: '',
          opsUnlockedUntil: '',
          opsLockState: '',
        },
      });
      return jsonNoStore({ member: sanitizeAdminTeamMember(updated) });
    }

    return jsonNoStore({ error: 'Choose a valid staff Ops action.' }, 400);
  } catch (e) {
    return adminErrorResponse(e);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ memberId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { memberId } = await params;
    await requireOwnedProviderRow<TeamMember>(context, 'team_members', memberId);
    const app = getAppwriteServerServices();
    const updated = await app.tablesDB.updateRow<TeamMember>({
      databaseId: app.databaseId,
      tableId: 'team_members',
      rowId: memberId,
      data: {
        status: 'revoked',
        inviteToken: '',
        opsTelegramUserId: '',
        opsTelegramChatId: '',
        opsLinkToken: '',
        opsPasscodeHash: '',
        opsUnlockedUntil: '',
        opsLockState: '',
      },
    });
    return jsonNoStore({ member: sanitizeAdminTeamMember(updated) });
  } catch (e) {
    return adminErrorResponse(e);
  }
}
