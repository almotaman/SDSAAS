import 'server-only';
import { Account, Client } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';

export async function requireSuperadmin(request: Request) {
  const jwt = /^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!jwt) throw new Error('Unauthorized');
  const services=getAppwriteServerServices(); const client=new Client().setEndpoint(services.endpoint).setProject(services.projectId).setJWT(jwt);
  const user=await new Account(client).get();
  const allowed=(process.env.SUPERADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(!allowed.includes(user.email.toLowerCase())) throw new Error('Forbidden');
  return {user,services};
}
