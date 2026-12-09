import { NextResponse } from 'next/server';
import { requireSuperadmin, verifySuperadminJwt } from '@/lib/superadminAuth';

export async function POST(request: Request) {
  try {
    const jwt = /^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!jwt) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const user = await verifySuperadminJwt(jwt);
    const response = NextResponse.json({ email: user.email });
    response.cookies.set('zahya_superadmin_jwt', jwt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 15 * 60,
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Access denied.' },
      { status: (error as { status?: number })?.status || 500 },
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set('zahya_superadmin_jwt', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSuperadmin(request);
    return NextResponse.json({ email: user.email });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Forbidden' },
      { status: (error as { status?: number })?.status || 500 },
    );
  }
}
