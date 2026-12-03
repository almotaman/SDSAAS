import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';

export async function GET(request: Request) {
  try {
    const { user, provider } = await requireAdminProvider(request);
    return NextResponse.json({
      user: { $id: user.$id, email: user.email, name: user.name },
      provider,
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
