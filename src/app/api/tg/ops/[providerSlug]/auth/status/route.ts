import { NextResponse } from 'next/server';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import { getActiveLockoutSeconds } from '@/lib/opsPasscode';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string }> },
) {
  try {
    const { providerSlug } = await params;
    const { actor, unlocked } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: false,
    });
    const hasPasscodeConfigured =
      actor.role === 'owner'
        ? Boolean(actor.provider.opsOwnerPasscodeHash)
        : Boolean(actor.member.opsPasscodeHash);
    const lockState = actor.role === 'owner' ? actor.provider.opsOwnerLockState : actor.member.opsLockState;
    const lockedOutSeconds = getActiveLockoutSeconds(lockState);

    return NextResponse.json(
      {
        role: actor.role,
        displayName: actor.displayName,
        ...(actor.role === 'staff' ? { memberId: actor.member.$id } : {}),
        providerName: actor.provider.name,
        providerSlug: actor.provider.slug,
        accentColor: actor.provider.accentColor || '#8b5e68',
        unlocked,
        hasPasscodeConfigured,
        lockedOutSeconds,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
