import { NextResponse } from 'next/server';
import { requireAdminProvider, requireOwnedProviderRow, adminErrorResponse } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { TeamMember } from '@/lib/teamAuth';

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ memberId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { memberId } = await params;
    await requireOwnedProviderRow<TeamMember>(context, 'team_members', memberId);
    const app = getAppwriteServerServices();
    const updated = await app.tablesDB.updateRow({
      databaseId: app.databaseId,
      tableId: 'team_members',
      rowId: memberId,
      data: { status: 'revoked', inviteToken: '' },
    });
    return NextResponse.json({ member: updated });
  } catch (e) {
    return adminErrorResponse(e);
  }
}
