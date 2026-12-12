import { NextResponse } from 'next/server';
import { ID, Query, type Models } from 'node-appwrite';
import { requireAdminProvider, adminErrorResponse } from '@/lib/adminAuth';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { sanitizeAdminTeamMember } from '@/lib/opsAuth';
import { evaluateTeamInviteTarget } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals } from '@/lib/portalRoles';
import type { TeamMember } from '@/lib/teamAuth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const app = getAppwriteServerServices();
    const members = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
      Query.equal('providerId', provider.$id),
    ]);
    return NextResponse.json(
      {
        members: members.map(sanitizeAdminTeamMember),
        opsBotUsername: provider.opsTelegramBotUsername || '',
        hasOpsBotConfigured: Boolean(provider.opsTelegramBotToken && provider.opsTelegramBotUsername),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (e) {
    return adminErrorResponse(e);
  }
}

export async function POST(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const { name, email } = await request.json() as { name?: unknown; email?: unknown };
    const normalizedName = typeof name === 'string' ? name.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (
      !normalizedName ||
      normalizedName.length > 128 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      normalizedEmail.length > 254
    ) {
      return NextResponse.json({ error: 'Enter a valid team member name and email.' }, { status: 400 });
    }
    const app = getAppwriteServerServices();
    const signals = await inspectUserPortalSignals(app, {
      email: normalizedEmail,
      lookupUserByEmail: true,
    });
    const inviteDecision = evaluateTeamInviteTarget(signals);
    if (!inviteDecision.allowed) {
      return NextResponse.json({ error: inviteDecision.error }, { status: 409 });
    }
    const existing = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
      Query.equal('providerId', provider.$id),
    ]);
    if (existing.some((member) => member.email.toLowerCase() === normalizedEmail && member.status !== 'revoked')) {
      return NextResponse.json({ error: 'This team member already has an active or pending invite.' }, { status: 409 });
    }
    const inviteToken = crypto.randomUUID();
    const member = await app.tablesDB.createRow<TeamMember>({
      databaseId: app.databaseId,
      tableId: 'team_members',
      rowId: ID.unique(),
      data: {
        providerId: provider.$id,
        email: normalizedEmail,
        name: normalizedName.slice(0, 128),
        role: 'staff',
        status: 'invited',
        inviteToken,
        invitedAt: new Date().toISOString(),
      },
    });
    return NextResponse.json({
      member: sanitizeAdminTeamMember(member),
      inviteUrl: `${new URL(request.url).origin}/team/login?invite=${encodeURIComponent(inviteToken)}`,
    }, { status: 201 });
  } catch (e) {
    return adminErrorResponse(e);
  }
}
