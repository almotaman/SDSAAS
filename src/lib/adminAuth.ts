import 'server-only';
import { Account, Client, Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { detectMetadataPortalRole, evaluateBusinessAdminAccess } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals, tagUserPortalRole } from '@/lib/portalRoles';
import { isValidAppwriteId } from '@/lib/providerSlug';
import type { Provider } from '@/types/booking';

export class AdminAccessError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'AdminAccessError';
  }
}

export interface AdminContext {
  user: Models.User<Models.Preferences>;
  provider: Provider & Models.Row;
}

function appwriteStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: unknown; status?: unknown };
  if (typeof value.code === 'number') return value.code;
  return typeof value.status === 'number' ? value.status : undefined;
}

export function adminErrorResponse(error: unknown): Response {
  if (error instanceof AdminAccessError) {
    return Response.json({ error: error.message }, { status: error.status });
  }

  const message = error instanceof Error ? error.message : 'The admin request failed.';
  return Response.json({ error: message }, { status: 500 });
}

export async function requireAdminProvider(request: Request): Promise<AdminContext> {
  const authorization = request.headers.get('authorization') ?? '';
  const jwt = /^Bearer ([^\s]+)$/.exec(authorization)?.[1];
  if (!jwt) {
    throw new AdminAccessError('Sign in to access the business dashboard.', 401);
  }

  const services = getAppwriteServerServices();
  const sessionClient = new Client()
    .setEndpoint(services.endpoint)
    .setProject(services.projectId)
    .setJWT(jwt);

  let user: Models.User<Models.Preferences>;
  try {
    user = await new Account(sessionClient).get();
  } catch (error) {
    const status = appwriteStatus(error);
    if (status === 401 || status === 403) {
      throw new AdminAccessError('Your sign-in could not be verified. Please sign in again if the issue continues.', status);
    }
    throw new AdminAccessError('The sign-in service is temporarily unavailable. Please try again shortly.', 503);
  }

  const metaPortalRole = detectMetadataPortalRole(
    user.labels ?? [],
    typeof (user.prefs as Record<string, unknown> | undefined)?.portalRole === 'string'
      ? ((user.prefs as Record<string, unknown>).portalRole as string)
      : null,
  );
  if (metaPortalRole === 'customer') {
    throw new AdminAccessError(
      'This is a Consumer / Wedding account. Business Owners must sign in with a store owner account or register a store at /signup.',
      403,
    );
  }

  const ownedProviders = await services.tablesDB.listRows<Provider & Models.Row>(
    services.databaseId,
    'providers',
    [Query.equal('ownerUserId', user.$id), Query.limit(2)],
  );
  if (ownedProviders.rows.length > 1) {
    throw new AdminAccessError('More than one business is linked to this account.', 409);
  }
  if (ownedProviders.rows.length === 1) {
    await tagUserPortalRole(user, 'business_owner', services);
    return { user, provider: ownedProviders.rows[0] };
  }

  const emailMatches = await services.tablesDB.listRows<Provider & Models.Row>(
    services.databaseId,
    'providers',
    [Query.equal('ownerEmail', user.email), Query.limit(5)],
  );
  const matchingProviders = emailMatches.rows.filter(
    (candidate) => candidate.ownerEmail?.trim().toLowerCase() === user.email.toLowerCase(),
  );
  if (matchingProviders.length > 1) {
    throw new AdminAccessError('More than one business uses this owner email.', 409);
  }
  const provider = matchingProviders[0];
  if (!provider) {
    const signals = await inspectUserPortalSignals(services, {
      user,
      email: user.email,
    });
    const decision = evaluateBusinessAdminAccess(signals);
    throw new AdminAccessError(
      decision.error || 'Unauthorized: no business is linked to this account.',
      403,
    );
  }
  if (provider.ownerUserId && provider.ownerUserId !== user.$id) {
    throw new AdminAccessError('Unauthorized: this business is linked to another account.', 403);
  }

  const linkedProvider = await services.tablesDB.updateRow<Provider & Models.Row>({
    databaseId: services.databaseId,
    tableId: 'providers',
    rowId: provider.$id,
    data: { ownerUserId: user.$id },
  });
  await tagUserPortalRole(user, 'business_owner', services);
  return { user, provider: linkedProvider };
}

export async function requireOwnedProviderRow<Row extends Models.Row & { providerId: string }>(
  context: AdminContext,
  tableId: 'services' | 'portfolio_items' | 'bookings' | 'team_members',
  rowId: string,
): Promise<Row> {
  if (!isValidAppwriteId(rowId)) {
    throw new AdminAccessError('This record identifier is invalid.', 400);
  }
  const { tablesDB, databaseId } = getAppwriteServerServices();
  let row: Row;
  try {
    row = await tablesDB.getRow<Row>(databaseId, tableId, rowId);
  } catch (error) {
    if (appwriteStatus(error) === 404) {
      throw new AdminAccessError('This record was not found.', 404);
    }
    throw error;
  }
  if (row.providerId !== context.provider.$id) {
    throw new AdminAccessError('This record does not belong to your business.', 404);
  }
  return row;
}
