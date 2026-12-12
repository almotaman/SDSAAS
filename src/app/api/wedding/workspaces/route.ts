import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, ID, listAllRows } from '@/lib/appwriteServer';
import { getOptionalCustomerUser } from '@/lib/customerAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  buildDefaultWeddingJourney,
  normalizeInviteConfig,
  sanitizeWorkspaceSlug,
  type WeddingWorkspace,
} from '@/lib/wedding';

export const dynamic = 'force-dynamic';

function parseJsonArray<T>(raw: string | undefined, fallback: T[]): T[] {
  if (!raw?.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export async function GET(request: Request) {
  const user = await getOptionalCustomerUser(request);
  if (!user) {
    return NextResponse.json({ workspaces: [] }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const rows = await listAllRows<WeddingWorkspace & Models.Row>(tablesDB, databaseId, 'wedding_workspaces', [
    Query.equal('ownerUserId', user.$id),
    Query.orderDesc('$createdAt'),
  ]).catch(() => []);
  return NextResponse.json({ workspaces: rows }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, {
    scope: 'wedding-workspace-create',
    limit: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const user = await getOptionalCustomerUser(request);
    const body = (await request.json().catch(() => ({}))) as {
      brideName?: string;
      groomName?: string;
      weddingDate?: string;
      city?: string;
      currency?: 'EGP' | 'SDG';
      budgetTotal?: number;
      guestCountEstimate?: number;
      telegramUserId?: string;
    };

    const brideName = (body.brideName ?? '').trim().slice(0, 80);
    const groomName = (body.groomName ?? '').trim().slice(0, 80);
    if (!brideName && !groomName) {
      return NextResponse.json(
        { error: 'Please enter the bride or groom name to start your planner.' },
        { status: 400 },
      );
    }

    const currency: 'EGP' | 'SDG' = body.currency === 'SDG' ? 'SDG' : 'EGP';
    const city = (body.city ?? '').trim().slice(0, 80);
    const budgetTotal = Math.max(0, Number(body.budgetTotal) || (currency === 'EGP' ? 150000 : 15000000));
    const guestCountEstimate = Math.max(10, Math.min(5000, Number(body.guestCountEstimate) || 150));
    const telegramUserId = (body.telegramUserId ?? '').trim().slice(0, 64);

    const defaults = buildDefaultWeddingJourney({
      brideName: brideName || 'العروس',
      groomName: groomName || 'العريس',
      weddingDate: body.weddingDate,
      city,
      currency,
    });

    const baseSlug = sanitizeWorkspaceSlug(`${brideName || 'bride'}-${groomName || 'groom'}`);
    const suffix = randomBytes(3).toString('hex');
    const workspaceSlug = `${baseSlug.slice(0, 48)}-${suffix}`;
    const accessToken = randomBytes(18).toString('hex');

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const created = await tablesDB.createRow<WeddingWorkspace & Models.Row>({
      databaseId,
      tableId: 'wedding_workspaces',
      rowId: ID.unique(),
      data: {
        workspaceSlug,
        accessToken,
        ownerUserId: user?.$id ?? '',
        ownerEmail: user?.email ?? '',
        brideName: brideName || 'العروس',
        groomName: groomName || 'العريس',
        weddingDate: defaults.weddingDate,
        city,
        currency,
        budgetTotal,
        guestCountEstimate,
        eventsJson: JSON.stringify(defaults.events),
        tasksJson: JSON.stringify(defaults.tasks),
        inviteConfigJson: JSON.stringify(defaults.inviteConfig),
        inviteExpiresAt: defaults.inviteExpiresAt,
        invitePlanStatus: 'free_preview',
        telegramUserId,
        updatedAt: new Date().toISOString(),
      },
    });

    return NextResponse.json(
      {
        workspace: created,
        tasks: parseJsonArray(created.tasksJson, defaults.tasks),
        events: parseJsonArray(created.eventsJson, defaults.events),
        inviteConfig: normalizeInviteConfig(created.inviteConfigJson),
        rsvps: [],
        linkedBookings: [],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Create wedding workspace error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not create wedding workspace.' },
      { status: 500 },
    );
  }
}
