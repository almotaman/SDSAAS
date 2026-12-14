import { NextResponse } from 'next/server';
import { InputFile } from 'node-appwrite/file';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID, listAllRows, Query } from '@/lib/appwriteServer';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import {
  sanitizeOptionalPortfolioServiceIds,
  serializePortfolioServiceIds,
} from '@/lib/portfolioLinks';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import type { PortfolioItem } from '@/types/booking';
import type { Models } from 'node-appwrite';

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;

function validImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && value.length <= 2048;
  } catch {
    return false;
  }
}

function managedFileId(imageUrl: string): string | undefined {
  const fileId = /^\/api\/portfolio-images\/([^/]+)\/?$/.exec(imageUrl)?.[1];
  return fileId ? decodeURIComponent(fileId) : undefined;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ portfolioId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { portfolioId } = await params;
    const item = await requireOwnedProviderRow<PortfolioItem & Models.Row>(context, 'portfolio_items', portfolioId);
    const contentType = request.headers.get('content-type') ?? '';
    const isForm = contentType.includes('multipart/form-data');
    const formData = isForm ? await request.formData() : null;
    const body = isForm ? Object.fromEntries(formData!.entries()) as Record<string, unknown> : await request.json() as Record<string, unknown>;
    const data: Partial<PortfolioItem> = {};

    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 128) {
        return NextResponse.json({ error: 'Enter a portfolio title of 1–128 characters.' }, { status: 400 });
      }
      data.title = body.title.trim();
    }
    if (body.category !== undefined) {
      if (typeof body.category !== 'string' || !body.category.trim() || body.category.trim().length > 64) {
        return NextResponse.json({ error: 'Enter a portfolio category up to 64 characters long.' }, { status: 400 });
      }
      data.category = body.category.trim();
    }
    const hasServiceIdsField = isForm
      ? formData!.has('serviceIds')
      : Object.prototype.hasOwnProperty.call(body, 'serviceIds');
    const hasServiceIdField = isForm
      ? formData!.has('serviceId')
      : Object.prototype.hasOwnProperty.call(body, 'serviceId');
    if (hasServiceIdsField || hasServiceIdField) {
      const rawServiceIds = hasServiceIdsField
        ? isForm
          ? formData!.getAll('serviceIds')
          : body.serviceIds
        : undefined;
      const fallbackSingleId = hasServiceIdsField ? undefined : body.serviceId;
      if (hasServiceIdsField && !Array.isArray(rawServiceIds) && typeof rawServiceIds !== 'string') {
        return NextResponse.json({ error: 'Choose valid linked services.' }, { status: 400 });
      }
      if (!hasServiceIdsField && typeof fallbackSingleId !== 'string') {
        return NextResponse.json({ error: 'Choose a valid linked service.' }, { status: 400 });
      }
      const parsedServiceIds = sanitizeOptionalPortfolioServiceIds(rawServiceIds, fallbackSingleId);
      if (!parsedServiceIds.ok) {
        return NextResponse.json({ error: parsedServiceIds.error }, { status: 400 });
      }
      const linkedServiceIds = parsedServiceIds.ids;
      if (linkedServiceIds.length > 0) {
        const { tablesDB, databaseId } = getAppwriteServerServices();
        const ownedServices = await listAllRows<Models.Row>(tablesDB, databaseId, 'services', [
          Query.equal('providerId', context.provider.$id),
          Query.select(['$id']),
        ]);
        const ownedIds = new Set(ownedServices.map((s) => s.$id));
        if (linkedServiceIds.some((id) => !ownedIds.has(id))) {
          return NextResponse.json({ error: 'Choose one of your business services.' }, { status: 400 });
        }
      }
      const serializedLinks = serializePortfolioServiceIds(linkedServiceIds);
      data.serviceId = serializedLinks.serviceId;
      data.serviceIds = serializedLinks.serviceIds;
    }
    if (body.featured !== undefined) {
      if (body.featured !== true && body.featured !== false && body.featured !== 'true' && body.featured !== 'false') {
        return NextResponse.json({ error: 'Choose whether this portfolio item is featured.' }, { status: 400 });
      }
      data.featured = body.featured === true || body.featured === 'true';
    }
    if (body.sortOrder !== undefined) {
      const sortOrder = Number(body.sortOrder);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
        return NextResponse.json({ error: 'Sort order must be a non-negative whole number.' }, { status: 400 });
      }
      data.sortOrder = sortOrder;
    }

    let uploadedFileId: string | undefined;
    let replacementUrl: string | undefined;
    const imageEntry = formData?.get('image');
    if (imageEntry instanceof File && imageEntry.size > 0) {
      if (imageEntry.size > MAX_IMAGE_SIZE) {
        return NextResponse.json({ error: 'Upload an image under 4 MB.' }, { status: 400 });
      }
      const imageBuffer = Buffer.from(await imageEntry.arrayBuffer());
      const mediaCheck = validateUploadedMedia(imageBuffer, imageEntry.type, {
        allowPdf: false,
        maxBytes: MAX_IMAGE_SIZE,
      });
      if (!mediaCheck.ok) {
        return NextResponse.json({ error: 'Upload a valid image under 4 MB.' }, { status: 400 });
      }
      const { storage, portfolioBucketId } = getAppwriteServerServices();
      const file = await storage.createFile(
        portfolioBucketId,
        ID.unique(),
        InputFile.fromBuffer(imageBuffer, `portfolio.${mediaCheck.extension}`),
      );
      uploadedFileId = file.$id;
      replacementUrl = `/api/portfolio-images/${encodeURIComponent(file.$id)}/`;
    } else if (body.imageUrl !== undefined && typeof body.imageUrl === 'string' && body.imageUrl.trim()) {
      if (!validImageUrl(body.imageUrl.trim())) {
        return NextResponse.json({ error: 'Enter a valid HTTP(S) image URL.' }, { status: 400 });
      }
      replacementUrl = body.imageUrl.trim();
    } else if (body.imageUrl !== undefined && typeof body.imageUrl !== 'string') {
      return NextResponse.json({ error: 'Enter a valid HTTP(S) image URL.' }, { status: 400 });
    }
    if (replacementUrl) data.imageUrl = replacementUrl;
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'No portfolio changes were provided.' }, { status: 400 });
    }

    const { tablesDB, databaseId, storage, portfolioBucketId } = getAppwriteServerServices();
    let portfolioItem: PortfolioItem & Models.Row;
    try {
      portfolioItem = await tablesDB.updateRow<PortfolioItem & Models.Row>({
        databaseId,
        tableId: 'portfolio_items',
        rowId: portfolioId,
        data,
      });
      revalidateProviderPublicCache(context.provider.slug);
    } catch (error) {
      if (uploadedFileId) {
        await storage.deleteFile(portfolioBucketId, uploadedFileId);
      }
      throw error;
    }
    const previousFileId = managedFileId(item.imageUrl);
    if (previousFileId && previousFileId !== managedFileId(portfolioItem.imageUrl)) {
      try {
        await storage.deleteFile(portfolioBucketId, previousFileId);
      } catch {
        return NextResponse.json({
          portfolioItem,
          warning: 'Changes were saved, but the previous uploaded image could not be removed.',
        });
      }
    }
    return NextResponse.json({ portfolioItem });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ portfolioId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { portfolioId } = await params;
    const item = await requireOwnedProviderRow<PortfolioItem & Models.Row>(context, 'portfolio_items', portfolioId);
    const { tablesDB, databaseId, storage, portfolioBucketId } = getAppwriteServerServices();
    await tablesDB.deleteRow(databaseId, 'portfolio_items', portfolioId);
    revalidateProviderPublicCache(context.provider.slug);
    const fileId = managedFileId(item.imageUrl);
    if (fileId) {
      try {
        await storage.deleteFile(portfolioBucketId, fileId);
      } catch {
        return NextResponse.json({
          success: true,
          warning: 'The portfolio item was deleted, but its uploaded image could not be removed.',
        });
      }
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
