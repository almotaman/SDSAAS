import { NextResponse } from 'next/server';
import { ID, Query, Users, type Models } from 'node-appwrite';
import { evaluateSuperadminStaffTarget } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals, tagUserPortalRole } from '@/lib/portalRoles';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireSuperadmin, SUPERADMIN_STAFF_TABLE_ID } from '@/lib/superadminAuth';
import { errorStatusOf, isAllowedSuperadminEmail } from '@/lib/superadminSession';

type SuperadminStaffDoc = Models.Row & {
  email: string;
  name: string;
  role?: string;
  status?: string;
  addedBy?: string;
  createdAt?: string;
  updatedAt?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeStaffRow(row: SuperadminStaffDoc) {
  return {
    $id: row.$id,
    email: row.email,
    name: row.name,
    role: row.role === 'owner' ? 'owner' : 'staff',
    status: row.status === 'revoked' ? 'revoked' : 'active',
    addedBy: row.addedBy || '',
    createdAt: row.createdAt || row.$createdAt || '',
  };
}

function handleError(error: unknown, fallback: string) {
  const status = errorStatusOf(error) || 500;
  const message =
    status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden — Root Platform Owner access required.'
        : error instanceof Error
          ? error.message
          : fallback;
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(request: Request) {
  try {
    const { services } = await requireSuperadmin(request, { requireOwner: true });
    const res = await services.tablesDB.listRows<SuperadminStaffDoc>(
      services.databaseId,
      SUPERADMIN_STAFF_TABLE_ID,
      [Query.orderDesc('$createdAt'), Query.limit(100)],
    );
    return NextResponse.json(
      { staff: res.rows.map(sanitizeStaffRow) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleError(error, 'Could not load superadmin team.');
  }
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'superadmin-staff', limit: 30, windowMs: 5 * 60 * 1000 });
  if (limited) return limited;

  try {
    const { user, services } = await requireSuperadmin(request, { requireOwner: true });
    const body = (await request.json()) as { email?: unknown; name?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 128) : '';

    if (!EMAIL_RE.test(email) || email.length > 254) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (name.length < 2) {
      return NextResponse.json({ error: 'Enter the staff member name (at least 2 characters).' }, { status: 400 });
    }
    if (isAllowedSuperadminEmail(email, process.env.SUPERADMIN_EMAILS || '')) {
      return NextResponse.json(
        { error: 'This email is already a Root Superadmin in environment config.' },
        { status: 409 },
      );
    }

    const signals = await inspectUserPortalSignals(services, {
      email,
      lookupUserByEmail: true,
    });
    const staffDecision = evaluateSuperadminStaffTarget(signals);
    if (!staffDecision.allowed) {
      return NextResponse.json({ error: staffDecision.error }, { status: 409 });
    }

    const now = new Date().toISOString();
    const existing = await services.tablesDB.listRows<SuperadminStaffDoc>(
      services.databaseId,
      SUPERADMIN_STAFF_TABLE_ID,
      [Query.equal('email', email), Query.limit(1)],
    );

    let saved: SuperadminStaffDoc;
    if (existing.rows[0]) {
      saved = await services.tablesDB.updateRow<SuperadminStaffDoc>({
        databaseId: services.databaseId,
        tableId: SUPERADMIN_STAFF_TABLE_ID,
        rowId: existing.rows[0].$id,
        data: {
          name,
          role: 'staff',
          status: 'active',
          addedBy: user.email,
          updatedAt: now,
        },
      });
    } else {
      saved = await services.tablesDB.createRow<SuperadminStaffDoc>({
        databaseId: services.databaseId,
        tableId: SUPERADMIN_STAFF_TABLE_ID,
        rowId: ID.unique(),
        data: {
          email,
          name,
          role: 'staff',
          status: 'active',
          addedBy: user.email,
          createdAt: now,
          updatedAt: now,
        },
        permissions: [],
      });
    }

    // Best-effort pre-create Appwrite Auth user (Email OTP sign-in also creates on first login if omitted).
    const staffUsers = new Users(services.client);
    const createdStaffUser = await staffUsers
      .create({ userId: ID.unique(), email, name })
      .catch(() => null);
    if (createdStaffUser) {
      await tagUserPortalRole(createdStaffUser, 'superadmin', services);
    }

    return NextResponse.json(
      { member: sanitizeStaffRow(saved) },
      { status: existing.rows[0] ? 200 : 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleError(error, 'Could not save superadmin staff member.');
  }
}

export async function PATCH(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'superadmin-staff', limit: 40, windowMs: 5 * 60 * 1000 });
  if (limited) return limited;

  try {
    const { services } = await requireSuperadmin(request, { requireOwner: true });
    const body = (await request.json()) as { id?: unknown; status?: unknown; name?: unknown };
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!isValidAppwriteId(id)) {
      return NextResponse.json({ error: 'Invalid staff ID.' }, { status: 400 });
    }

    const patch: Record<string, string> = { updatedAt: new Date().toISOString() };
    if (body.status === 'active' || body.status === 'revoked') {
      patch.status = body.status;
    }
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      patch.name = body.name.replace(/\s+/g, ' ').trim().slice(0, 128);
    }
    if (Object.keys(patch).length <= 1) {
      return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
    }

    const updated = await services.tablesDB.updateRow<SuperadminStaffDoc>({
      databaseId: services.databaseId,
      tableId: SUPERADMIN_STAFF_TABLE_ID,
      rowId: id,
      data: patch,
    });
    return NextResponse.json(
      { member: sanitizeStaffRow(updated) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleError(error, 'Could not update staff access.');
  }
}

export async function DELETE(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'superadmin-staff', limit: 30, windowMs: 5 * 60 * 1000 });
  if (limited) return limited;

  try {
    const { services } = await requireSuperadmin(request, { requireOwner: true });
    const url = new URL(request.url);
    let id = url.searchParams.get('id')?.trim() || '';
    if (!id) {
      const body = (await request.json().catch(() => ({}))) as { id?: unknown };
      id = typeof body.id === 'string' ? body.id.trim() : '';
    }
    if (!isValidAppwriteId(id)) {
      return NextResponse.json({ error: 'Invalid staff ID.' }, { status: 400 });
    }

    await services.tablesDB.deleteRow({
      databaseId: services.databaseId,
      tableId: SUPERADMIN_STAFF_TABLE_ID,
      rowId: id,
    });
    return NextResponse.json({ ok: true, id }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return handleError(error, 'Could not remove staff member.');
  }
}
