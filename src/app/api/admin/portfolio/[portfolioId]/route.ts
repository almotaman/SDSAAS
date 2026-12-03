import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';
import type { PortfolioItem } from '@/types/booking';
import type { Models } from 'node-appwrite';

const CATEGORIES = ['makeup', 'hair', 'bridal', 'dress_rental', 'thobe_rental'] as const;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;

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
      if (typeof body.category !== 'string' || !CATEGORIES.includes(body.category as typeof CATEGORIES[number])) {
        return NextResponse.json({ error: 'Choose a valid portfolio category.' }, { status: 400 });
      }
      data.category = body.category as PortfolioItem['category'];
    }
    if (body.serviceId !== undefined) {
      if (typeof body.serviceId !== 'string') {
        return NextResponse.json({ error: 'Choose a valid linked service.' }, { status: 400 });
      }
      const serviceId = body.serviceId.trim();
      if (serviceId) {
        const { tablesDB, databaseId } = getAppwriteServerServices();
        const service = await tablesDB.getRow(databaseId, 'services', serviceId);
        if (service.providerId !== context.provider.$id) {
          return NextResponse.json({ error: 'Choose one of your business services.' }, { status: 400 });
        }
        data.serviceId = serviceId;
      } else {
        data.serviceId = '';
      }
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
      if (imageEntry.size > MAX_IMAGE_SIZE || !IMAGE_TYPES.has(imageEntry.type)) {
        return NextResponse.json({ error: 'Upload a JPG, PNG, WebP, GIF, or AVIF image up to 10 MB.' }, { status: 400 });
      }
      const { storage, portfolioBucketId } = getAppwriteServerServices();
      const file = await storage.createFile(portfolioBucketId, ID.unique(), imageEntry);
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
