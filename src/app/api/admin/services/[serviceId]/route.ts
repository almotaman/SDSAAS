import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Service } from '@/types/booking';
import type { Models } from 'node-appwrite';
import { serviceData } from '@/lib/adminServiceValidation';
import { revalidateProviderPublicCache } from '@/lib/publicCache';

function managedFileId(imageUrl: string): string | undefined {
  const fileId = /^\/api\/portfolio-images\/([^/]+)\/?$/.exec(imageUrl)?.[1];
  if (!fileId) return undefined;
  try {
    return decodeURIComponent(fileId);
  } catch {
    return undefined;
  }
}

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

    const { tablesDB, databaseId, storage, portfolioBucketId } = getAppwriteServerServices();
    const service = await tablesDB.updateRow<Service & Models.Row>({
      databaseId,
      tableId: 'services',
      rowId: serviceId,
      data: { ...data, ...(data.priceEgp!==undefined?{priceEgp:String(data.priceEgp)}:{}), ...(data.priceSdg!==undefined?{priceSdg:String(data.priceSdg)}:{}) },
    });
    revalidateProviderPublicCache(context.provider.slug);
    const previousFileId = managedFileId(existing.imageUrl);
    if (previousFileId && previousFileId !== managedFileId(service.imageUrl)) {
      try {
        await storage.deleteFile(portfolioBucketId, previousFileId);
      } catch {
        return NextResponse.json({
          service,
          warning: 'Changes were saved, but the previous uploaded photo could not be removed.',
        });
      }
    }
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
    const service = await requireOwnedProviderRow<Service & Models.Row>(context, 'services', serviceId);
    const { tablesDB, databaseId, storage, portfolioBucketId } = getAppwriteServerServices();
    await tablesDB.deleteRow(databaseId, 'services', serviceId);
    revalidateProviderPublicCache(context.provider.slug);
    const fileId = managedFileId(service.imageUrl);
    if (fileId) {
      try {
        await storage.deleteFile(portfolioBucketId, fileId);
      } catch {
        return NextResponse.json({
          success: true,
          warning: 'The service was deleted, but its uploaded photo could not be removed.',
        });
      }
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
