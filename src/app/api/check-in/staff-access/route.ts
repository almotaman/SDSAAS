import { NextResponse } from 'next/server';
import { requireAdminProvider } from '@/lib/adminAuth';
import { requireTeam } from '@/lib/teamAuth';

export async function GET(request: Request) {
  const providerId = new URL(request.url).searchParams.get('providerId');
  if (!providerId) return NextResponse.json({ allowed: false }, { status: 400 });
  try {
    const { provider } = await requireAdminProvider(request);
    if (provider.$id === providerId) return NextResponse.json({ allowed: true });
  } catch {
    // Team members use the scoped HttpOnly session cookie instead of an owner JWT.
  }
  try {
    const { member } = await requireTeam();
    if (member.providerId === providerId) return NextResponse.json({ allowed: true });
  } catch {
    // Public viewers and unrelated shop accounts cannot redeem this pass.
  }
  return NextResponse.json({ allowed: false }, { status: 403 });
}
