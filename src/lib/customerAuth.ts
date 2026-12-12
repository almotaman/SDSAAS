import 'server-only';
import { Account, Client, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';

export interface CustomerIdentity {
  $id: string;
  email: string;
  name: string;
}

export async function getOptionalCustomerUser(request: Request): Promise<CustomerIdentity | null> {
  const authHeader = request.headers.get('authorization')?.trim() || '';
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader);
  const jwt = match?.[1];
  if (!jwt) return null;

  try {
    const app = getAppwriteServerServices();
    const client = new Client().setEndpoint(app.endpoint).setProject(app.projectId).setJWT(jwt);
    const user: Models.User<Models.Preferences> = await new Account(client).get();
    return {
      $id: user.$id,
      email: (user.email || '').trim().toLowerCase(),
      name: (user.name || '').trim() || 'Guest',
    };
  } catch {
    return null;
  }
}

export async function requireCustomerUser(request: Request): Promise<CustomerIdentity> {
  const user = await getOptionalCustomerUser(request);
  if (!user) {
    throw Object.assign(new Error('Please sign in to your Zahya account.'), { status: 401 });
  }
  return user;
}
