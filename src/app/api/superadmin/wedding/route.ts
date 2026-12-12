import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, ID, listAllRows } from '@/lib/appwriteServer';
import { adminErrorResponse } from '@/lib/adminAuth';
import { sanitizePublicProvider } from '@/lib/providerPublic';
import { requireSuperadmin } from '@/lib/superadminAuth';
import {
  WEDDING_STAGES,
  type WeddingRecommendation,
  type WeddingStageKey,
  type WeddingWorkspace,
} from '@/lib/wedding';
import type { Provider, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';

const VALID_STAGES = new Set<string>(WEDDING_STAGES.map((s) => s.key));

export async function GET(request: Request) {
  try {
    await requireSuperadmin(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();

    const [recommendations, workspaces, providers, services] = await Promise.all([
      listAllRows<WeddingRecommendation & Models.Row>(tablesDB, databaseId, 'wedding_recommendations', [
        Query.orderAsc('sortOrder'),
      ]).catch(() => [] as (WeddingRecommendation & Models.Row)[]),
      listAllRows<WeddingWorkspace & Models.Row>(tablesDB, databaseId, 'wedding_workspaces', [
        Query.orderDesc('$createdAt'),
      ]).catch(() => [] as (WeddingWorkspace & Models.Row)[]),
      listAllRows<Provider & Models.Row>(tablesDB, databaseId, 'providers', [
        Query.equal('isActive', true),
      ]),
      listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
        Query.equal('isActive', true),
      ]),
    ]);

    return NextResponse.json(
      {
        recommendations,
        workspaces: workspaces.slice(0, 80).map((ws) => ({
          $id: ws.$id,
          workspaceSlug: ws.workspaceSlug,
          brideName: ws.brideName,
          groomName: ws.groomName,
          weddingDate: ws.weddingDate,
          city: ws.city,
          currency: ws.currency,
          inviteExpiresAt: ws.inviteExpiresAt,
          invitePlanStatus: ws.invitePlanStatus,
        })),
        providers: providers.map((p) => sanitizePublicProvider(p)),
        services: services.map((s) => ({
          $id: s.$id,
          providerId: s.providerId,
          title: s.title,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireSuperadmin(request);
    const body = (await request.json().catch(() => ({}))) as {
      stageKey?: string;
      titleAr?: string;
      titleEn?: string;
      descriptionAr?: string;
      descriptionEn?: string;
      providerId?: string;
      serviceId?: string;
      badge?: string;
      sortOrder?: number;
      isActive?: boolean;
    };

    const stageKey = VALID_STAGES.has(String(body.stageKey))
      ? (body.stageKey as WeddingStageKey)
      : 'general';
    const titleAr = (body.titleAr ?? '').trim().slice(0, 128);
    const titleEn = (body.titleEn ?? '').trim().slice(0, 128) || titleAr;
    if (!titleAr) {
      return NextResponse.json({ error: 'Recommendation title is required.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const created = await tablesDB.createRow<WeddingRecommendation & Models.Row>({
      databaseId,
      tableId: 'wedding_recommendations',
      rowId: ID.unique(),
      data: {
        stageKey,
        titleAr,
        titleEn,
        descriptionAr: (body.descriptionAr ?? '').trim().slice(0, 512),
        descriptionEn: (body.descriptionEn ?? '').trim().slice(0, 512),
        providerId: (body.providerId ?? '').trim().slice(0, 64),
        serviceId: (body.serviceId ?? '').trim().slice(0, 64),
        badge: (body.badge ?? '').trim().slice(0, 64) || 'ترشيح زاهية',
        sortOrder: Math.max(0, Math.round(Number(body.sortOrder) || 0)),
        isActive: body.isActive !== false,
      },
    });

    revalidatePath('/wedding');
    revalidatePath('/tg/wedding');
    return NextResponse.json({ recommendation: created });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await requireSuperadmin(request);
    const body = (await request.json().catch(() => ({}))) as {
      recommendationId?: string;
      isActive?: boolean;
      workspaceId?: string;
      inviteExpiresAt?: string;
      invitePlanStatus?: 'free_preview' | 'active' | 'expired';
    };

    const { tablesDB, databaseId } = getAppwriteServerServices();

    if (body.recommendationId) {
      const updated = await tablesDB.updateRow({
        databaseId,
        tableId: 'wedding_recommendations',
        rowId: body.recommendationId.trim(),
        data: {
          ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}),
        },
      });
      revalidatePath('/wedding');
      revalidatePath('/tg/wedding');
      return NextResponse.json({ recommendation: updated });
    }

    if (body.workspaceId) {
      const patch: Record<string, unknown> = {
        updatedAt: new Date().toISOString(),
      };
      if (typeof body.inviteExpiresAt === 'string') {
        const ms = Date.parse(body.inviteExpiresAt);
        if (Number.isFinite(ms)) patch.inviteExpiresAt = new Date(ms).toISOString();
      }
      if (
        body.invitePlanStatus === 'free_preview' ||
        body.invitePlanStatus === 'active' ||
        body.invitePlanStatus === 'expired'
      ) {
        patch.invitePlanStatus = body.invitePlanStatus;
      }
      const updated = await tablesDB.updateRow<WeddingWorkspace & Models.Row>({
        databaseId,
        tableId: 'wedding_workspaces',
        rowId: body.workspaceId.trim(),
        data: patch,
      });
      revalidatePath('/wedding');
      revalidatePath(`/wedding/i/${encodeURIComponent(updated.workspaceSlug)}`);
      return NextResponse.json({ workspace: updated });
    }

    return NextResponse.json({ error: 'Specify recommendationId or workspaceId.' }, { status: 400 });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await requireSuperadmin(request);
    const recommendationId = new URL(request.url).searchParams.get('recommendationId')?.trim();
    if (!recommendationId) {
      return NextResponse.json({ error: 'recommendationId is required.' }, { status: 400 });
    }
    const { tablesDB, databaseId } = getAppwriteServerServices();
    await tablesDB.deleteRow(databaseId, 'wedding_recommendations', recommendationId);
    revalidatePath('/wedding');
    revalidatePath('/tg/wedding');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
