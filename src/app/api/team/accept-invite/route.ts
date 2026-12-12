import { NextResponse } from 'next/server';
import { Account, Client, Query } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { evaluateTeamMemberPortalAccess } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals, tagUserPortalRole } from '@/lib/portalRoles';
import { enforceRateLimit } from '@/lib/rateLimit';
import { extractBearerToken } from '@/lib/superadminSession';
import type { TeamMember } from '@/lib/teamAuth';

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'team-accept-invite', limit: 15, windowMs: 5 * 60 * 1000 });
  if (limited) return limited;

  try {
    const jwt = extractBearerToken(request.headers.get('authorization'));
    if (!jwt) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const app = getAppwriteServerServices();
    const user = await new Account(new Client().setEndpoint(app.endpoint).setProject(app.projectId).setJWT(jwt)).get();
    const body = await request.json() as { inviteToken?: unknown };
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
    const rows = await listAllRows<TeamMember>(app.tablesDB, app.databaseId, 'team_members', [
      Query.equal('email', user.email.toLowerCase()),
    ]);
    const member = rows.find((row) =>
      row.status === 'active' ||
      (row.status === 'invited' && inviteToken.length >= 16 && Boolean(row.inviteToken) && row.inviteToken === inviteToken),
    );
    const signals = await inspectUserPortalSignals(app, { user, email: user.email });
    const accessDecision = evaluateTeamMemberPortalAccess({
      ...signals,
      isTeamMember: Boolean(member),
    });
    if (!member || !accessDecision.allowed) {
      return NextResponse.json(
        { error: accessDecision.error || 'This invite is invalid, used, or belongs to another email.' },
        { status: 403 },
      );
    }
    if (member.status === 'invited') {
      await app.tablesDB.updateRow({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: member.$id,
        data: { status: 'active', inviteToken: '', acceptedAt: new Date().toISOString() },
      });
    }
    await tagUserPortalRole(user, 'business_team', app);
    const res = NextResponse.json({ ok: true });
    res.cookies.set('zahya_team_jwt', jwt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 900,
    });
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invite could not be accepted.' },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set('zahya_team_jwt', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}
