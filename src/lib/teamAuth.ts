import 'server-only';
import { Account, Client, Query, type Models } from 'node-appwrite';
import { cookies } from 'next/headers';
import { getAppwriteServerServices } from '@/lib/appwriteServer';

export type TeamMember = Models.Row & {
  providerId: string;
  email: string;
  name: string;
  role: string;
  status: 'invited' | 'active' | 'revoked';
  inviteToken?: string;
  invitedAt?: string;
  acceptedAt?: string;
  opsTelegramUserId?: string;
  opsTelegramChatId?: string;
  opsLinkToken?: string;
  opsPasscodeHash?: string;
  opsUnlockedUntil?: string;
  opsLockState?: string;
};

export async function requireTeam(request?: Request) {
  const jar = await cookies();
  const jwt = request
    ? (/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') || '')?.[1] || jar.get('zahya_team_jwt')?.value)
    : jar.get('zahya_team_jwt')?.value;
  if (!jwt) throw Object.assign(new Error('Sign in required.'), { status: 401 });
  const app = getAppwriteServerServices();
  const client = new Client().setEndpoint(app.endpoint).setProject(app.projectId).setJWT(jwt);
  let user;
  try {
    user = await new Account(client).get();
  } catch {
    throw Object.assign(new Error('Sign in required.'), { status: 401 });
  }
  const members = await app.tablesDB.listRows<TeamMember>(app.databaseId, 'team_members', [
    Query.equal('email', user.email.toLowerCase()),
    Query.equal('status', 'active'),
    Query.limit(1),
  ]);
  const member = members.rows[0];
  if (!member) throw Object.assign(new Error('This email has no active team access.'), { status: 403 });
  return { app, user, member };
}
