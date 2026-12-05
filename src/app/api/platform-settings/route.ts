import {NextResponse} from 'next/server';import {getPlatformSettings} from '@/lib/platformSettings';
export async function GET(){return NextResponse.json(await getPlatformSettings(),{headers:{'Cache-Control':'no-store'}})}
