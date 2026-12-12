import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { isValidBookingReceiptAccessToken } from '@/lib/bookingReceiptAccess';
import { getOptionalCustomerUser } from '@/lib/customerAuth';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { buildPublicPaymentShareUrl, sanitizePaymentShareToken } from '@/lib/paymentShare';
import {
  normalizeInviteConfig,
  type WeddingCalendarEvent,
  type WeddingInviteConfig,
  type WeddingRsvp,
  type WeddingTask,
  type WeddingWorkspace,
} from '@/lib/wedding';
import type { Booking, Provider, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function parseArray<T>(raw: string | undefined): T[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

async function resolveAuthorizedWorkspace(request: Request, slug: string) {
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  if (!cleanSlug) return null;

  const { tablesDB, databaseId } = getAppwriteServerServices();
  const found = await tablesDB.listRows<WeddingWorkspace & Models.Row>(databaseId, 'wedding_workspaces', [
    Query.equal('workspaceSlug', cleanSlug),
    Query.limit(1),
  ]);
  const workspace = found.rows[0];
  if (!workspace) return { errorStatus: 404 as const };

  const token = (
    request.headers.get('x-wedding-token') ||
    new URL(request.url).searchParams.get('t') ||
    ''
  ).trim();
  const user = await getOptionalCustomerUser(request);

  const authorizedByToken = Boolean(token && workspace.accessToken && token === workspace.accessToken);
  const authorizedByUser = Boolean(user && workspace.ownerUserId && user.$id === workspace.ownerUserId);

  if (!authorizedByToken && !authorizedByUser) {
    return { errorStatus: 403 as const };
  }

  return { workspace, user, tablesDB, databaseId };
}

async function loadWorkspaceExtras(
  tablesDB: ReturnType<typeof getAppwriteServerServices>['tablesDB'],
  databaseId: string,
  workspace: WeddingWorkspace & Models.Row,
  origin: string,
) {
  const [rsvps, bookings] = await Promise.all([
    listAllRows<WeddingRsvp & Models.Row>(tablesDB, databaseId, 'wedding_rsvps', [
      Query.equal('workspaceId', workspace.$id),
      Query.orderDesc('$createdAt'),
    ]).catch(() => [] as (WeddingRsvp & Models.Row)[]),
    listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
      Query.equal('weddingWorkspaceId', workspace.$id),
      Query.orderDesc('$createdAt'),
    ]).catch(() => [] as (Booking & Models.Row)[]),
  ]);

  const [providers, services] =
    bookings.length > 0
      ? await Promise.all([
          listAllRows<Provider & Models.Row>(tablesDB, databaseId, 'providers', []),
          listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', []),
        ])
      : [[], []];

  const providerById = new Map(providers.map((p) => [p.$id, p]));
  const linkedBookings = bookings.map((booking) => {
    const provider = providerById.get(booking.providerId);
    const ownedServices = services.filter((s) => s.providerId === booking.providerId);
    const parsed = parseBookingNotes(booking.notes, ownedServices, booking.serviceId);
    const currency = resolveReceiptCurrency(booking, ownedServices, provider ?? { currencyMode: 'SDG' });
    const shareToken = sanitizePaymentShareToken(booking.paymentShareToken);
    return {
      $id: booking.$id,
      providerId: booking.providerId,
      providerName: provider?.name ?? 'Studio',
      providerSlug: provider?.slug ?? '',
      serviceTitle: parsed.serviceNames.join(' + ') || 'Booking',
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      totalPrice: booking.totalPrice,
      depositRequired: booking.depositRequired,
      currency,
      depositStatus: booking.depositStatus,
      bookingStatus: booking.bookingStatus,
      paymentShareToken: shareToken ?? '',
      paymentShareUrl: shareToken ? buildPublicPaymentShareUrl(shareToken, origin) : '',
      qrPassUrl: booking.qrToken ? `${origin}/check-in/${encodeURIComponent(booking.qrToken)}` : '',
    };
  });

  return { rsvps, linkedBookings };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const auth = await resolveAuthorizedWorkspace(request, slug);
  if (!auth) {
    return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
  }
  if ('errorStatus' in auth) {
    return NextResponse.json(
      { error: auth.errorStatus === 404 ? 'Wedding planner not found.' : 'Invalid wedding workspace access.' },
      { status: auth.errorStatus, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
    new URL(request.url).origin;

  const extras = await loadWorkspaceExtras(auth.tablesDB, auth.databaseId, auth.workspace, origin);
  return NextResponse.json(
    {
      workspace: auth.workspace,
      tasks: parseArray<WeddingTask>(auth.workspace.tasksJson),
      events: parseArray<WeddingCalendarEvent>(auth.workspace.eventsJson),
      inviteConfig: normalizeInviteConfig(auth.workspace.inviteConfigJson, {
        headlineAr: `زفاف ${auth.workspace.brideName} و ${auth.workspace.groomName}`,
        headlineEn: `${auth.workspace.brideName} & ${auth.workspace.groomName}`,
      }),
      ...extras,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const auth = await resolveAuthorizedWorkspace(request, slug);
  if (!auth) {
    return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
  }
  if ('errorStatus' in auth) {
    return NextResponse.json(
      { error: auth.errorStatus === 404 ? 'Wedding planner not found.' : 'Access denied.' },
      { status: auth.errorStatus },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    brideName?: string;
    groomName?: string;
    weddingDate?: string;
    city?: string;
    currency?: 'EGP' | 'SDG';
    budgetTotal?: number;
    guestCountEstimate?: number;
    tasks?: WeddingTask[];
    events?: WeddingCalendarEvent[];
    inviteConfig?: Partial<WeddingInviteConfig>;
    inviteExpiresAt?: string;
    attachBooking?: {
      bookingId?: string;
      receiptAccessToken?: string;
    };
  };

  const updateData: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  if (typeof body.brideName === 'string' && body.brideName.trim()) {
    updateData.brideName = body.brideName.trim().slice(0, 80);
  }
  if (typeof body.groomName === 'string' && body.groomName.trim()) {
    updateData.groomName = body.groomName.trim().slice(0, 80);
  }
  if (typeof body.weddingDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.weddingDate.trim())) {
    updateData.weddingDate = body.weddingDate.trim();
  }
  if (typeof body.city === 'string') {
    updateData.city = body.city.trim().slice(0, 80);
  }
  if (body.currency === 'EGP' || body.currency === 'SDG') {
    updateData.currency = body.currency;
  }
  if (typeof body.budgetTotal === 'number' && Number.isFinite(body.budgetTotal)) {
    updateData.budgetTotal = Math.max(0, Math.round(body.budgetTotal));
  }
  if (typeof body.guestCountEstimate === 'number' && Number.isFinite(body.guestCountEstimate)) {
    updateData.guestCountEstimate = Math.max(1, Math.min(10000, Math.round(body.guestCountEstimate)));
  }
  if (Array.isArray(body.tasks)) {
    const json = JSON.stringify(body.tasks.slice(0, 80));
    if (json.length <= 28000) updateData.tasksJson = json;
  }
  if (Array.isArray(body.events)) {
    const json = JSON.stringify(body.events.slice(0, 60));
    if (json.length <= 24000) updateData.eventsJson = json;
  }
  if (body.inviteConfig && typeof body.inviteConfig === 'object') {
    const currentConfig = normalizeInviteConfig(auth.workspace.inviteConfigJson);
    const merged = normalizeInviteConfig(JSON.stringify({ ...currentConfig, ...body.inviteConfig }));
    const json = JSON.stringify(merged);
    if (json.length <= 16000) updateData.inviteConfigJson = json;
  }
  if (typeof body.inviteExpiresAt === 'string' && body.inviteExpiresAt.trim()) {
    const parsedMs = Date.parse(body.inviteExpiresAt.trim());
    if (Number.isFinite(parsedMs)) {
      updateData.inviteExpiresAt = new Date(parsedMs).toISOString();
      if (parsedMs > Date.now() && auth.workspace.invitePlanStatus === 'expired') {
        updateData.invitePlanStatus = 'free_preview';
      }
    }
  }
  if (auth.user && !auth.workspace.ownerUserId) {
    updateData.ownerUserId = auth.user.$id;
    updateData.ownerEmail = auth.user.email;
  }

  // Optional verified booking link attachment into wedding workspace
  if (body.attachBooking?.bookingId && body.attachBooking?.receiptAccessToken) {
    const bookingId = body.attachBooking.bookingId.trim();
    if (isValidBookingReceiptAccessToken(bookingId, body.attachBooking.receiptAccessToken.trim())) {
      await auth.tablesDB
        .updateRow({
          databaseId: auth.databaseId,
          tableId: 'bookings',
          rowId: bookingId,
          data: {
            weddingWorkspaceId: auth.workspace.$id,
            ...(auth.user ? { clientUserId: auth.user.$id } : {}),
          },
        })
        .catch(() => {});
    }
  }

  const updated = await auth.tablesDB.updateRow<WeddingWorkspace & Models.Row>({
    databaseId: auth.databaseId,
    tableId: 'wedding_workspaces',
    rowId: auth.workspace.$id,
    data: updateData,
  });

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') ||
    new URL(request.url).origin;
  const extras = await loadWorkspaceExtras(auth.tablesDB, auth.databaseId, updated, origin);

  return NextResponse.json({
    workspace: updated,
    tasks: parseArray<WeddingTask>(updated.tasksJson),
    events: parseArray<WeddingCalendarEvent>(updated.eventsJson),
    inviteConfig: normalizeInviteConfig(updated.inviteConfigJson),
    ...extras,
  });
}
