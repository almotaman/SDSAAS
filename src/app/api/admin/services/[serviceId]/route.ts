import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Service } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { serviceData } from '@/lib/adminServiceValidation';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ serviceId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { serviceId } = await params;
    const existing = await requireOwnedProviderRow<Service & Models.Row>(context, 'services', serviceId);
    const body = (await request.json()) as Record<string, unknown>;
    const data = serviceData(body, false);
    if (!data || Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Review the service details and try again.' }, { status: 400 });
    }

    if ((data.depositAmount ?? existing.depositAmount) > (data.fullPrice ?? existing.fullPrice)) {
      return NextResponse.json({ error: 'The fixed deposit cannot exceed the service total.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const service = await tablesDB.updateRow<Service & Models.Row>({
      databaseId,
      tableId: 'services',
      rowId: serviceId,
      data,
    });
    return NextResponse.json({ service });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ serviceId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { serviceId } = await params;
    await requireOwnedProviderRow<Service & Models.Row>(context, 'services', serviceId);
    const { tablesDB, databaseId } = getAppwriteServerServices();
    await tablesDB.deleteRow(databaseId, 'services', serviceId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
