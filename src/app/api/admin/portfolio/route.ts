import { NextResponse } from 'next/server';
import { InputFile } from 'node-appwrite/file';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID, listAllRows, Query } from '@/lib/appwriteServer';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import {
  sanitizeOptionalPortfolioServiceIds,
  serializePortfolioServiceIds,
} from '@/lib/portfolioLinks';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import type { PortfolioItem, Service } from '@/types/booking';
import type { Models } from 'node-appwrite';

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;

function validImageUrl(value: string): boolean {
  if (value.length > 2048) return false;
  if (/^\/api\/portfolio-images\/[^/]+\/?$/.test(value)) {
    try {
      const segments = value.split('/').filter(Boolean);
      decodeURIComponent(segments[segments.length - 1] ?? '');
      return true;
    } catch {
      return false;
    }
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const portfolio = await listAllRows<PortfolioItem & Models.Row>(
      tablesDB,
      databaseId,
      'portfolio_items',
      [Query.equal('providerId', provider.$id)],
    );
    return NextResponse.json({ portfolio });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function POST(request: Request) {
  let uploadedFileId: string | undefined;
  try {
    const { provider } = await requireAdminProvider(request);
    const formData = await request.formData();
    const title = String(formData.get('title') ?? '').trim();
    const category = String(formData.get('category') ?? '').trim();
    const featuredValue = String(formData.get('featured') ?? 'false');
    const sortOrderValue = Number(formData.get('sortOrder') ?? 0);
    const parsedServiceIds = sanitizeOptionalPortfolioServiceIds(
      formData.has('serviceIds') ? formData.getAll('serviceIds') : undefined,
      formData.get('serviceId'),
    );
    const imageEntry = formData.get('image');
    const imageUrl = String(formData.get('imageUrl') ?? '').trim();
    if (!title || title.length > 128 || !category || category.length > 64) {
      return NextResponse.json({ error: 'Enter a title and choose a valid portfolio category.' }, { status: 400 });
    }
    if (featuredValue !== 'true' && featuredValue !== 'false') {
      return NextResponse.json({ error: 'Choose a valid featured setting.' }, { status: 400 });
    }
    if (!Number.isInteger(sortOrderValue) || sortOrderValue < 0 || sortOrderValue > 100000) {
      return NextResponse.json({ error: 'Sort order must be a non-negative whole number.' }, { status: 400 });
    }
    if (!parsedServiceIds.ok) {
      return NextResponse.json({ error: parsedServiceIds.error }, { status: 400 });
    }
    const linkedServiceIds = parsedServiceIds.ids;
    const hasUpload = imageEntry instanceof File && imageEntry.size > 0;
    if (!hasUpload && !validImageUrl(imageUrl)) {
      return NextResponse.json({ error: 'Upload an image or enter a valid HTTP(S) image URL.' }, { status: 400 });
    }
    let uploadBuffer: Buffer | undefined;
    let uploadExtension: string | undefined;
    if (hasUpload) {
      if (imageEntry.size > MAX_IMAGE_SIZE) {
        return NextResponse.json({ error: 'Upload an image under 4 MB.' }, { status: 400 });
      }
      uploadBuffer = Buffer.from(await imageEntry.arrayBuffer());
      const mediaCheck = validateUploadedMedia(uploadBuffer, imageEntry.type, {
        allowPdf: false,
        maxBytes: MAX_IMAGE_SIZE,
      });
      if (!mediaCheck.ok) {
        return NextResponse.json({ error: 'Upload a valid image under 4 MB.' }, { status: 400 });
      }
      uploadExtension = mediaCheck.extension;
    }

    const { tablesDB, storage, databaseId, portfolioBucketId } = getAppwriteServerServices();
    if (linkedServiceIds.length > 0) {
      const ownedServices = await listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
        Query.equal('providerId', provider.$id),
        Query.select(['$id']),
      ]);
      const ownedIds = new Set(ownedServices.map((s) => s.$id));
      if (linkedServiceIds.some((id) => !ownedIds.has(id))) {
        return NextResponse.json({ error: 'Choose one of your business services.' }, { status: 400 });
      }
    }
    const serializedLinks = serializePortfolioServiceIds(linkedServiceIds);
    let storedImageUrl = imageUrl;
    if (hasUpload && uploadBuffer && uploadExtension) {
      const file = await storage.createFile(
        portfolioBucketId,
        ID.unique(),
        InputFile.fromBuffer(uploadBuffer, `portfolio.${uploadExtension}`),
      );
      uploadedFileId = file.$id;
      storedImageUrl = `/api/portfolio-images/${encodeURIComponent(file.$id)}/`;
    }
    const portfolioItem = await tablesDB.createRow<PortfolioItem & Models.Row>({
      databaseId,
      tableId: 'portfolio_items',
      rowId: ID.unique(),
      data: {
        providerId: provider.$id,
        ...(serializedLinks.serviceId
          ? {
              serviceId: serializedLinks.serviceId,
              serviceIds: serializedLinks.serviceIds,
            }
          : {}),
        title,
        category,
        imageUrl: storedImageUrl,
        featured: featuredValue === 'true',
        sortOrder: sortOrderValue,
      },
    });
    revalidateProviderPublicCache(provider.slug);
    return NextResponse.json({ portfolioItem }, { status: 201 });
  } catch (error) {
    if (uploadedFileId) {
      try {
        const { storage, portfolioBucketId } = getAppwriteServerServices();
        await storage.deleteFile(portfolioBucketId, uploadedFileId);
      } catch {
        return NextResponse.json(
          { error: 'The portfolio item could not be saved and its uploaded image could not be removed.' },
          { status: 500 },
        );
      }
    }
    return adminErrorResponse(error);
  }
}
