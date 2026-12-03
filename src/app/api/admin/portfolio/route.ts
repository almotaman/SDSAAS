import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID, listAllRows, Query } from '@/lib/appwriteServer';
import type { PortfolioItem, ServiceCategory } from '@/types/booking';
import type { Models } from 'node-appwrite';

const CATEGORIES: ServiceCategory[] = ['makeup', 'hair', 'bridal', 'dress_rental', 'thobe_rental'];
const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;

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
    const category = String(formData.get('category') ?? '') as ServiceCategory;
    const featuredValue = String(formData.get('featured') ?? 'false');
    const sortOrderValue = Number(formData.get('sortOrder') ?? 0);
    const serviceId = String(formData.get('serviceId') ?? '').trim();
    const imageEntry = formData.get('image');
    if (!title || title.length > 128 || !CATEGORIES.includes(category)) {
      return NextResponse.json({ error: 'Enter a title and choose a valid portfolio category.' }, { status: 400 });
    }
    if (featuredValue !== 'true' && featuredValue !== 'false') {
      return NextResponse.json({ error: 'Choose a valid featured setting.' }, { status: 400 });
    }
    if (!Number.isInteger(sortOrderValue) || sortOrderValue < 0 || sortOrderValue > 100000) {
      return NextResponse.json({ error: 'Sort order must be a non-negative whole number.' }, { status: 400 });
    }
    if (!(imageEntry instanceof File) || imageEntry.size === 0) {
      return NextResponse.json({ error: 'Choose a portfolio image to upload.' }, { status: 400 });
    }
    if (imageEntry.size > MAX_IMAGE_SIZE || !IMAGE_TYPES[imageEntry.type]) {
      return NextResponse.json({ error: 'Upload a JPG, PNG, WebP, GIF, or AVIF image up to 10 MB.' }, { status: 400 });
    }

    const { tablesDB, storage, databaseId, portfolioBucketId } = getAppwriteServerServices();
    if (serviceId) {
      const service = await tablesDB.getRow(databaseId, 'services', serviceId);
      if (service.providerId !== provider.$id) {
        return NextResponse.json({ error: 'Choose one of your business services.' }, { status: 400 });
      }
    }
    const file = await storage.createFile(portfolioBucketId, ID.unique(), imageEntry);
    uploadedFileId = file.$id;
    const portfolioItem = await tablesDB.createRow<PortfolioItem & Models.Row>({
      databaseId,
      tableId: 'portfolio_items',
      rowId: ID.unique(),
      data: {
        providerId: provider.$id,
        ...(serviceId ? { serviceId } : {}),
        title,
        category,
        imageUrl: `/api/portfolio-images/${encodeURIComponent(file.$id)}/`,
        featured: featuredValue === 'true',
        sortOrder: sortOrderValue,
      },
    });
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
