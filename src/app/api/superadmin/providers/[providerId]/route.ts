import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { sanitizeSuperadminProvider } from '@/lib/providerPublic';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import { buildProviderPlanUpdate, type ProviderPlanAction } from '@/lib/subscriptionPayments';
import type { Provider } from '@/types/booking';

const ALLOWED_ACTIONS = new Set<ProviderPlanAction>([
  'monthly',
  'yearly',
  'trial',
  'expire',
  'wedding_activate',
  'wedding_expire',
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerId: string }> },
) {
  try {
    const { services } = await requireSuperadmin(request);
    const { providerId } = await params;
    const body = await request.json() as { action?: string };
    const action = body.action as ProviderPlanAction;
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    }
    const current = await services.tablesDB.getRow<Provider & Models.Row>(
      services.databaseId,
      'providers',
      providerId,
    );
    const data = buildProviderPlanUpdate(current, action);
    const provider = await services.tablesDB.updateRow<Provider & Models.Row>({
      databaseId: services.databaseId,
      tableId: 'providers',
      rowId: providerId,
      data,
    });
    revalidateProviderPublicCache(provider.slug);
    return NextResponse.json(
      { provider: sanitizeSuperadminProvider(provider) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden'
        : error instanceof Error
          ? error.message
          : 'Could not update subscription.';
    return NextResponse.json({ error: message }, { status });
  }
}
