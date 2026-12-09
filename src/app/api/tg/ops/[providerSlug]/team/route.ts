import { NextResponse } from 'next/server';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import {
  createOpsStaffWithInvite,
  listProviderOpsStaff,
  reinviteOpsStaffMember,
  revokeOpsStaffMember,
} from '@/lib/opsStaffOnboarding';
import { enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string }> },
) {
  const { providerSlug } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-team-list',
    subject: providerSlug,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: true,
      requireOwner: true,
    });
    const staff = await listProviderOpsStaff(actor.provider.$id);
    return jsonNoStore({
      staff,
      opsBotUsername: actor.provider.opsTelegramBotUsername || '',
    });
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string }> },
) {
  const { providerSlug } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-team-mutate',
    subject: providerSlug,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: true,
      requireOwner: true,
    });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');

    if (action === 'add') {
      const invite = await createOpsStaffWithInvite(actor.provider, body.name);
      return jsonNoStore({ ok: true, ...invite }, 201);
    }

    if (action === 'reinvite') {
      const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : '';
      const invite = await reinviteOpsStaffMember(actor.provider, memberId);
      return jsonNoStore({ ok: true, ...invite });
    }

    if (action === 'remove') {
      const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : '';
      const member = await revokeOpsStaffMember(actor.provider, memberId);
      return jsonNoStore({ ok: true, member });
    }

    return jsonNoStore({ error: 'Choose add, reinvite, or remove.' }, 400);
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
