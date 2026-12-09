import { NextResponse } from 'next/server';
import { OPS_SESSION_COOKIE } from '@/lib/opsPasscode';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST() {
  const response = NextResponse.json(
    { locked: true },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
  const isProd = process.env.NODE_ENV === 'production';
  response.cookies.set(OPS_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
