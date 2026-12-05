import 'server-only';
import { Account, Client } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { cookies } from 'next/headers';

const allowedEmails = () => (process.env.SUPERADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
function assertAllowed(email:string){if(!allowedEmails().length || !allowedEmails().includes(email.trim().toLowerCase())) throw Object.assign(new Error('Forbidden'),{status:403});}

export async function requireSuperadmin(request: Request) {
  const jwt = /^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!jwt) throw Object.assign(new Error('Unauthorized'),{status:401});
  const services=getAppwriteServerServices(); const client=new Client().setEndpoint(services.endpoint).setProject(services.projectId).setJWT(jwt);
  let user;try{user=await new Account(client).get()}catch{throw Object.assign(new Error('Unauthorized'),{status:401})}
  assertAllowed(user.email);
  return {user,services};
}

export async function requireSuperadminPage(){
  const services=getAppwriteServerServices();const jar=await cookies();const token=jar.get(`a_session_${services.projectId}`)?.value;
  if(!token) return false;
  try{const client=new Client().setEndpoint(services.endpoint).setProject(services.projectId).setSession(token);const user=await new Account(client).get();assertAllowed(user.email);return true}catch{return false}
}
