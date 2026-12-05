import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/superadminAuth';
export async function GET(request:Request){try{const {user}=await requireSuperadmin(request);return NextResponse.json({email:user.email})}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Forbidden'},{status:(e as {status?:number})?.status||500})}}
