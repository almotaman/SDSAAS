import 'server-only';
import { Account, Client } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { cookies } from 'next/headers';

const allowedEmails = () => (process.env.SUPERADMIN_EMAILS || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: unknown; status?: unknown };
  if (typeof value.code === 'number') return value.code;
  return typeof value.status === 'number' ? value.status : undefined;
}

function assertAllowed(email: string) {
  if (!allowedEmails().length || !allowedEmails().includes(email.trim().toLowerCase())) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }
}

async function getUser(token: string, useSession = false) {
  const services = getAppwriteServerServices();
  const client = new Client().setEndpoint(services.endpoint).setProject(services.projectId);
  if (useSession) client.setSession(token);
  else client.setJWT(token);
  try {
    return await new Account(client).get();
  } catch (error) {
    const status = statusOf(error);
    if (status === 401 || status === 403) {
      throw Object.assign(new Error(status === 401 ? 'Unauthorized' : 'Forbidden'), { status });
    }
    throw Object.assign(new Error('The sign-in service is temporarily unavailable.'), { status: 503 });
  }
}

export async function requireSuperadmin(request: Request) {
  const jar = await cookies();
  const services = getAppwriteServerServices();
  const jwt = /^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') ?? '')?.[1] || jar.get('zahya_superadmin_jwt')?.value;
  if (!jwt) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  let user;
  try {
    user = await getUser(jwt);
  } catch (error) {
    const session = jar.get(`a_session_${services.projectId}`)?.value;
    if (statusOf(error) !== 401 || !session) throw error;
    user = await getUser(session, true);
  }
  assertAllowed(user.email);
  return { user, services };
}

export async function requireSuperadminPage() {
  const services = getAppwriteServerServices();
  const jar = await cookies();
  const jwt = jar.get('zahya_superadmin_jwt')?.value;
  const session = jar.get(`a_session_${services.projectId}`)?.value;
  if (!jwt && !session) return false;

  if (jwt) {
    try {
      const user = await getUser(jwt);
      assertAllowed(user.email);
      return true;
    } catch (error) {
      const status = statusOf(error);
      if (status === 403) return false;
      if (status !== 401) return true;
      if (!session) return false;
    }
  }

  if (!session) return false;
  try {
    const user = await getUser(session, true);
    assertAllowed(user.email);
    return true;
  } catch (error) {
    const status = statusOf(error);
    return status !== 401 && status !== 403;
  }
}

export async function verifySuperadminJwt(jwt: string) {
  const user = await getUser(jwt);
  assertAllowed(user.email);
  return user;
}
