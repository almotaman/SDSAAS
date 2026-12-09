import { NextResponse } from 'next/server';
import {
  clearSuperadminCookies,
  requireSuperadmin,
  setSuperadminCookies,
  verifySuperadminJwt,
} from '@/lib/superadminAuth';
import { errorStatusOf, extractBearerToken } from '@/lib/superadminSession';

export async function POST(request: Request) {
  try {
    const jwt = extractBearerToken(request.headers.get('authorization'));
    if (!jwt) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const user = await verifySuperadminJwt(jwt);
    const response = NextResponse.json({ email: user.email });
    setSuperadminCookies(response, { jwt, email: user.email, userId: user.$id });
    return response;
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Access denied.' },
      { status },
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  clearSuperadminCookies(response);
  return response;
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSuperadmin(request);
    return NextResponse.json({ email: user.email });
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status },
    );
  }
}
