import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID, listAllRows, Query } from '@/lib/appwriteServer';
import type { Service } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { serviceData } from '@/lib/adminServiceValidation';
import { revalidateProviderPublicCache } from '@/lib/publicCache';

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const services = await listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
      Query.equal('providerId', provider.$id),
    ]);
    return NextResponse.json({ services });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const body = (await request.json()) as Record<string, unknown>;
    const data = serviceData(body, true);
    if (!data) return NextResponse.json({ error: 'Review the service details and try again.' }, { status: 400 });

    const { tablesDB, databaseId } = getAppwriteServerServices();
    const service = await tablesDB.createRow<Service & Models.Row>({
      databaseId,
      tableId: 'services',
      rowId: ID.unique(),
      data: { ...data, ...(data.priceEgp!==undefined?{priceEgp:String(data.priceEgp)}:{}), ...(data.priceSdg!==undefined?{priceSdg:String(data.priceSdg)}:{}), providerId: provider.$id },
    });
    revalidateProviderPublicCache(provider.slug);
    return NextResponse.json({ service }, { status: 201 });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
