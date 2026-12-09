import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { sanitizeAdminProvider } from '@/lib/providerPublic';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { user, provider } = await requireAdminProvider(request);
    return NextResponse.json(
      {
        user: { $id: user.$id, email: user.email, name: user.name },
        provider: sanitizeAdminProvider(provider),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}
