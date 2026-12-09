import { NextResponse } from 'next/server';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import {
  OPS_SESSION_COOKIE,
  OPS_WEBAPP_SESSION_MAX_AGE_SECONDS,
  createOpsSessionToken,
  getActiveLockoutSeconds,
  recordOpsFailedAttempt,
  verifyOpsPasscode,
} from '@/lib/opsPasscode';
import { enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string }> },
) {
  const { providerSlug } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-unlock',
    subject: providerSlug,
    limit: 20,
    windowMs: 5 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    const initData = typeof body.initData === 'string' ? body.initData : undefined;
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      initDataOverride: initData,
      requireUnlocked: false,
    });

    const storedHash =
      actor.role === 'owner' ? actor.provider.opsOwnerPasscodeHash : actor.member.opsPasscodeHash;
    const lockState = actor.role === 'owner' ? actor.provider.opsOwnerLockState : actor.member.opsLockState;

    if (!storedHash) {
      return noStoreJson({ error: 'No Ops Passcode is set yet. Set it in /admin or /team first.' }, 400);
    }

    const activeLockSeconds = getActiveLockoutSeconds(lockState);
    if (activeLockSeconds > 0) {
      return noStoreJson(
        {
          error: `Too many wrong passcodes. Try again in ${Math.ceil(activeLockSeconds / 60)} min.`,
          lockedOutSeconds: activeLockSeconds,
        },
        429,
      );
    }

    const app = getAppwriteServerServices();
    if (!passcode || !verifyOpsPasscode(passcode, storedHash)) {
      const nextLock = recordOpsFailedAttempt(lockState);
      if (actor.role === 'owner') {
        await app.tablesDB.updateRow({
          databaseId: app.databaseId,
          tableId: 'providers',
          rowId: actor.provider.$id,
          data: { opsOwnerLockState: nextLock.serialized },
        });
      } else {
        await app.tablesDB.updateRow({
          databaseId: app.databaseId,
          tableId: 'team_members',
          rowId: actor.member.$id,
          data: { opsLockState: nextLock.serialized },
        });
      }
      return noStoreJson(
        {
          error: nextLock.locked
            ? 'Wrong passcode 5 times — locked for 15 minutes.'
            : `Incorrect passcode (${nextLock.attempts}/5).`,
          lockedOutSeconds: nextLock.retryAfterSeconds,
        },
        nextLock.locked ? 429 : 401,
      );
    }

    // Clear failed-attempt counter on success.
    if (lockState) {
      if (actor.role === 'owner') {
        await app.tablesDB.updateRow({
          databaseId: app.databaseId,
          tableId: 'providers',
          rowId: actor.provider.$id,
          data: { opsOwnerLockState: '' },
        });
      } else {
        await app.tablesDB.updateRow({
          databaseId: app.databaseId,
          tableId: 'team_members',
          rowId: actor.member.$id,
          data: { opsLockState: '' },
        });
      }
    }

    const token = createOpsSessionToken({
      providerId: actor.provider.$id,
      telegramUserId: actor.telegramUserId,
      role: actor.role,
      ...(actor.role === 'staff' ? { memberId: actor.member.$id } : {}),
    });

    const response = noStoreJson({
      unlocked: true,
      role: actor.role,
      displayName: actor.displayName,
    });
    const isProd = process.env.NODE_ENV === 'production';
    response.cookies.set(OPS_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      path: '/',
      maxAge: OPS_WEBAPP_SESSION_MAX_AGE_SECONDS,
    });
    return response;
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
