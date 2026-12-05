import 'server-only';
import { Account, Client } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { cookies } from 'next/headers';

const allowedEmails = () => (process.env.SUPERADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
function assertAllowed(email:string){if(!allowedEmails().length || !allowedEmails().includes(email.trim().toLowerCase())) throw Object.assign(new Error('Forbidden'),{status:403});}

export async function requireSuperadmin(request: Request) {
  const jar=await cookies();
  const jwt = /^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') ?? '')?.[1] || jar.get('zahya_superadmin_jwt')?.value;
  if (!jwt) throw Object.assign(new Error('Unauthorized'),{status:401});
  const services=getAppwriteServerServices(); const client=new Client().setEndpoint(services.endpoint).setProject(services.projectId).setJWT(jwt);
  let user;try{user=await new Account(client).get()}catch{throw Object.assign(new Error('Unauthorized'),{status:401})}
  assertAllowed(user.email);
  return {user,services};
}

export async function requireSuperadminPage(){
  const services=getAppwriteServerServices();const jar=await cookies();const jwt=jar.get('zahya_superadmin_jwt')?.value;const session=jar.get(`a_session_${services.projectId}`)?.value;
  const token=jwt||session;
  if(!token) return false;
  try{const client=new Client().setEndpoint(services.endpoint).setProject(services.projectId);if(jwt)client.setJWT(jwt);else client.setSession(session!);const user=await new Account(client).get();assertAllowed(user.email);return true}catch{return false}
}

export async function verifySuperadminJwt(jwt:string){const services=getAppwriteServerServices();const client=new Client().setEndpoint(services.endpoint).setProject(services.projectId).setJWT(jwt);const user=await new Account(client).get();assertAllowed(user.email);return user}
