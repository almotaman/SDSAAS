import 'server-only';
import { Query, Users, type Models } from 'node-appwrite';
import { getAppwriteServerServices, type AppwriteServerServices } from '@/lib/appwriteServer';
import {
  mergePortalLabels,
  type PortalAccountRole,
  type PortalSignals,
} from '@/lib/portalRolePolicy';
import { SUPERADMIN_STAFF_TABLE_ID } from '@/lib/superadminAuth';
import { isAllowedSuperadminEmail } from '@/lib/superadminSession';
import type { TeamMember } from '@/lib/teamAuth';
import type { Provider } from '@/types/booking';

type SuperadminStaffRow = Models.Row & {
  email?: string;
  status?: string;
};

function errorStatusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: unknown; status?: unknown };
  if (typeof value.code === 'number') return value.code;
  return typeof value.status === 'number' ? value.status : undefined;
}

export async function findAppwriteUserByEmail(
  services: AppwriteServerServices,
  email: string,
): Promise<Models.User<Models.Preferences> | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const users = new Users(services.client);
    const list = await users.list({ queries: [Query.equal('email', normalized), Query.limit(5)] });
    return (
      list.users.find((u) => (u.email || '').trim().toLowerCase() === normalized) ?? null
    );
  } catch {
    return null;
  }
}

export async function inspectUserPortalSignals(
  services: AppwriteServerServices,
  input: {
    user?: Models.User<Models.Preferences> | null;
    userId?: string;
    email: string;
    lookupUserByEmail?: boolean;
  },
): Promise<PortalSignals> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const isSuperadminOwner = isAllowedSuperadminEmail(
    normalizedEmail,
    process.env.SUPERADMIN_EMAILS || '',
  );

  let resolvedUser = input.user ?? null;
  if (!resolvedUser && input.lookupUserByEmail && normalizedEmail) {
    resolvedUser = await findAppwriteUserByEmail(services, normalizedEmail);
  }
  const userId = resolvedUser?.$id ?? input.userId ?? '';

  const [ownedByUserRes, ownedByEmailRes, teamRes, staffRes] = await Promise.all([
    userId
      ? services.tablesDB
          .listRows<Provider & Models.Row>(services.databaseId, 'providers', [
            Query.equal('ownerUserId', userId),
            Query.select(['$id', 'name', 'ownerEmail', 'ownerUserId']),
            Query.limit(2),
          ])
          .catch(() => ({ rows: [] as (Provider & Models.Row)[] }))
      : Promise.resolve({ rows: [] as (Provider & Models.Row)[] }),
    normalizedEmail
      ? services.tablesDB
          .listRows<Provider & Models.Row>(services.databaseId, 'providers', [
            Query.equal('ownerEmail', normalizedEmail),
            Query.select(['$id', 'name', 'ownerEmail', 'ownerUserId']),
            Query.limit(5),
          ])
          .catch(() => ({ rows: [] as (Provider & Models.Row)[] }))
      : Promise.resolve({ rows: [] as (Provider & Models.Row)[] }),
    normalizedEmail
      ? services.tablesDB
          .listRows<TeamMember>(services.databaseId, 'team_members', [
            Query.equal('email', normalizedEmail),
            Query.select(['$id', 'email', 'status']),
            Query.limit(10),
          ])
          .catch(() => ({ rows: [] as TeamMember[] }))
      : Promise.resolve({ rows: [] as TeamMember[] }),
    normalizedEmail
      ? services.tablesDB
          .listRows<SuperadminStaffRow>(services.databaseId, SUPERADMIN_STAFF_TABLE_ID, [
            Query.equal('email', normalizedEmail),
            Query.limit(5),
          ])
          .catch((err) => {
            if (errorStatusOf(err) === 404) return { rows: [] as SuperadminStaffRow[] };
            return { rows: [] as SuperadminStaffRow[] };
          })
      : Promise.resolve({ rows: [] as SuperadminStaffRow[] }),
  ]);

  const matchedProvider =
    ownedByUserRes.rows[0] ??
    ownedByEmailRes.rows.find(
      (candidate) => candidate.ownerEmail?.trim().toLowerCase() === normalizedEmail,
    ) ??
    null;

  const isTeamMember = teamRes.rows.some(
    (row) =>
      row.email?.trim().toLowerCase() === normalizedEmail &&
      row.status !== 'revoked',
  );

  const isSuperadminStaff = staffRes.rows.some(
    (row) =>
      row.email?.trim().toLowerCase() === normalizedEmail &&
      row.status === 'active',
  );

  const prefs = resolvedUser?.prefs as Record<string, unknown> | undefined;
  const prefsPortalRole =
    typeof prefs?.portalRole === 'string' ? prefs.portalRole : null;

  return {
    email: normalizedEmail,
    userExists: Boolean(resolvedUser),
    isSuperadminOwner,
    isSuperadminStaff,
    ownedProviderName: matchedProvider?.name ?? null,
    isTeamMember,
    labels: resolvedUser?.labels ?? [],
    prefsPortalRole,
  };
}

export async function tagUserPortalRole(
  user: Models.User<Models.Preferences>,
  targetRole: PortalAccountRole,
  servicesOverride?: AppwriteServerServices,
): Promise<void> {
  try {
    const services = servicesOverride ?? getAppwriteServerServices();
    const users = new Users(services.client);
    const nextLabels = mergePortalLabels(user.labels, targetRole);
    const currentPrefs = (user.prefs ?? {}) as Record<string, unknown>;
    const needsLabels =
      nextLabels.length !== (user.labels ?? []).length ||
      nextLabels.some((label) => !(user.labels ?? []).includes(label));
    const needsPrefs = currentPrefs.portalRole !== targetRole;

    await Promise.all([
      needsLabels
        ? users.updateLabels({ userId: user.$id, labels: nextLabels })
        : Promise.resolve(),
      needsPrefs
        ? users.updatePrefs({
            userId: user.$id,
            prefs: { ...currentPrefs, portalRole: targetRole },
          })
        : Promise.resolve(),
    ]);
  } catch {
    // Non-fatal metadata tagging
  }
}
