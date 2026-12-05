import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { listAllRows } from '@/lib/appwriteServer';
import type { Provider } from '@/types/booking';
import type { Models } from 'node-appwrite';
export async function GET(request:Request){try{const {services}=await requireSuperadmin(request);const providers=await listAllRows<Provider & Models.Row>(services.tablesDB,services.databaseId,'providers',[]);return NextResponse.json({providers})}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Forbidden'},{status:(e as {status?:number})?.status||500})}}
