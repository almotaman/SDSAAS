import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import { revalidatePlatformSettingsCache } from '@/lib/publicCache';
import { requireSuperadmin } from '@/lib/superadminAuth';
import { errorStatusOf } from '@/lib/superadminSession';
import { getPlatformSettings } from '@/lib/platformSettings';

const tableId = 'platform_settings';

export async function GET(request: Request) {
  try {
    await requireSuperadmin(request);
    return NextResponse.json(await getPlatformSettings(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden'
        : error instanceof Error
          ? error.message
          : 'Denied';
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PUT(request: Request) {
  try {
    const { services } = await requireSuperadmin(request, { requireOwner: true });
    const body = await request.json();
    const data = {
      monthlyPriceText: String(body.monthlyPriceText || ''),
      annualPriceText: String(body.annualPriceText || ''),
      monthlyPriceAmount: String(body.monthlyPriceAmount || ''),
      annualPriceAmount: String(body.annualPriceAmount || ''),
      annualBadgeText: String(body.annualBadgeText || ''),
      weddingPlanPriceText: String(body.weddingPlanPriceText || ''),
      weddingPlanPriceAmount: String(body.weddingPlanPriceAmount || ''),
      autoApproveSubscriptions: body.autoApproveSubscriptions !== false,
      defaultTrialDays: Math.max(1, Math.min(90, Math.trunc(Number(body.defaultTrialDays) || 14))),
      platformInstapay: String(body.platformInstapay || ''),
      platformVodafoneCash: String(body.platformVodafoneCash || ''),
      platformBankak: String(body.platformBankak || ''),
      platformWhatsapp: String(body.platformWhatsapp || ''),
      updatedAt: new Date().toISOString(),
    };
    let row;
    try {
      row = await services.tablesDB.getRow<Models.Row>(services.databaseId, tableId, 'default');
    } catch {
      row = null;
    }
    if (row) await services.tablesDB.updateRow({ databaseId: services.databaseId, tableId, rowId: 'default', data });
    else await services.tablesDB.createRow({ databaseId: services.databaseId, tableId, rowId: 'default', data, permissions: [] });
    revalidatePlatformSettingsCache();
    return NextResponse.json(data);
  } catch (error) {
    const status = errorStatusOf(error) || 500;
    const message = status === 401
      ? 'Unauthorized.'
      : status === 403
        ? 'Forbidden'
        : error instanceof Error
          ? error.message
          : 'Could not save settings.';
    return NextResponse.json({ error: message }, { status });
  }
}
