import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, ID, listAllRows } from '@/lib/appwriteServer';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  isInviteActive,
  normalizeInviteConfig,
  type WeddingCalendarEvent,
  type WeddingRsvp,
  type WeddingWorkspace,
} from '@/lib/wedding';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function parseEvents(raw: string | undefined): WeddingCalendarEvent[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as WeddingCalendarEvent[]) : [];
  } catch {
    return [];
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const { tablesDB, databaseId } = getAppwriteServerServices();

  const found = await tablesDB
    .listRows<WeddingWorkspace & Models.Row>(databaseId, 'wedding_workspaces', [
      Query.equal('workspaceSlug', cleanSlug),
      Query.limit(1),
    ])
    .catch(() => null);
  const ws = found?.rows[0];
  if (!ws) {
    return NextResponse.json({ error: 'Wedding invite not found.' }, { status: 404 });
  }

  const inviteConfig = normalizeInviteConfig(ws.inviteConfigJson);
  const active = isInviteActive(ws) && inviteConfig.enabled !== false;

  const rsvps = await listAllRows<WeddingRsvp & Models.Row>(tablesDB, databaseId, 'wedding_rsvps', [
    Query.equal('workspaceId', ws.$id),
    Query.orderDesc('$createdAt'),
  ]).catch(() => [] as (WeddingRsvp & Models.Row)[]);

  const attendingGuests = rsvps
    .filter((r) => r.attendance === 'yes')
    .reduce((sum, r) => sum + Math.max(1, Number(r.guestsCount) || 1), 0);

  return NextResponse.json(
    {
      active,
      expired: !isInviteActive(ws),
      inviteExpiresAt: ws.inviteExpiresAt,
      brideName: ws.brideName,
      groomName: ws.groomName,
      weddingDate: ws.weddingDate,
      city: ws.city,
      inviteConfig,
      events: parseEvents(ws.eventsJson).slice(0, 6),
      rsvpStats: {
        totalResponses: rsvps.length,
        attendingGuests,
      },
      wishes: rsvps
        .filter((r) => Boolean(r.wishes?.trim()))
        .slice(0, 20)
        .map((r) => ({
          $id: r.$id,
          guestName: r.guestName,
          attendance: r.attendance,
          wishes: r.wishes,
          createdAt: r.createdAt,
        })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const limited = enforceRateLimit(request, {
    scope: 'wedding-invite-rsvp',
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (limited) return limited;

  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const { tablesDB, databaseId } = getAppwriteServerServices();

  const found = await tablesDB
    .listRows<WeddingWorkspace & Models.Row>(databaseId, 'wedding_workspaces', [
      Query.equal('workspaceSlug', cleanSlug),
      Query.limit(1),
    ])
    .catch(() => null);
  const ws = found?.rows[0];
  if (!ws) {
    return NextResponse.json({ error: 'Wedding invite not found.' }, { status: 404 });
  }

  const inviteConfig = normalizeInviteConfig(ws.inviteConfigJson);
  if (!isInviteActive(ws) || inviteConfig.enabled === false) {
    return NextResponse.json(
      { error: 'This wedding invitation link has expired or is currently disabled.' },
      { status: 410 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    guestName?: string;
    guestPhone?: string;
    attendance?: 'yes' | 'no' | 'maybe';
    guestsCount?: number;
    wishes?: string;
  };

  const guestName = (body.guestName ?? '').trim().slice(0, 120);
  const guestPhone = (body.guestPhone ?? '').trim().slice(0, 32);
  const attendance =
    body.attendance === 'no' || body.attendance === 'maybe' ? body.attendance : 'yes';
  const guestsCount = Math.max(1, Math.min(20, Math.round(Number(body.guestsCount) || 1)));
  const wishes = (body.wishes ?? '').trim().slice(0, 1000);

  if (!guestName) {
    return NextResponse.json({ error: 'Please write your name so the couple knows who RSVP’d.' }, { status: 400 });
  }

  const created = await tablesDB.createRow<WeddingRsvp & Models.Row>({
    databaseId,
    tableId: 'wedding_rsvps',
    rowId: ID.unique(),
    data: {
      workspaceId: ws.$id,
      guestName,
      guestPhone,
      attendance,
      guestsCount,
      wishes,
      createdAt: new Date().toISOString(),
    },
  });

  return NextResponse.json({
    ok: true,
    rsvp: {
      $id: created.$id,
      guestName: created.guestName,
      attendance: created.attendance,
      guestsCount: created.guestsCount,
      wishes: created.wishes,
      createdAt: created.createdAt,
    },
  });
}
