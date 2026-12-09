import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { opsNoStoreErrorResponse, requireOpsMiniAppActor } from '@/lib/opsAuth';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ providerSlug: string; serviceId: string }> },
) {
  const { providerSlug, serviceId } = await params;
  const limited = enforceRateLimit(request, {
    scope: 'ops-service-toggle',
    subject: providerSlug,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    if (!isValidAppwriteId(serviceId)) {
      return NextResponse.json({ error: 'Invalid service identifier.' }, { status: 400 });
    }
    const { actor } = await requireOpsMiniAppActor(request, providerSlug, {
      requireUnlocked: true,
      requireOwner: true,
    });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.isActive !== 'boolean') {
      return NextResponse.json({ error: 'Choose active or inactive status.' }, { status: 400 });
    }

    const app = getAppwriteServerServices();
    let existing: Service & Models.Row;
    try {
      existing = await app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', serviceId);
    } catch {
      return NextResponse.json({ error: 'Service not found.' }, { status: 404 });
    }
    if (existing.providerId !== actor.provider.$id) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 403 });
    }

    const updated = await app.tablesDB.updateRow<Service & Models.Row>({
      databaseId: app.databaseId,
      tableId: 'services',
      rowId: serviceId,
      data: { isActive: body.isActive },
    });
    revalidateProviderPublicCache(actor.provider.slug);

    return NextResponse.json(
      { ok: true, isActive: updated.isActive },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return opsNoStoreErrorResponse(error);
  }
}
