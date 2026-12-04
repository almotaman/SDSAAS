import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID, listAllRows, Query } from '@/lib/appwriteServer';
import type { PortfolioItem, ServiceCategory } from '@/types/booking';
import type { Models } from 'node-appwrite';

const CATEGORIES: ServiceCategory[] = ['makeup', 'hair', 'bridal', 'dress_rental', 'thobe_rental'];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/webp']);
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
    const category = String(formData.get('category') ?? '') as ServiceCategory;
    const featuredValue = String(formData.get('featured') ?? 'false');
    const sortOrderValue = Number(formData.get('sortOrder') ?? 0);
    const serviceId = String(formData.get('serviceId') ?? '').trim();
    const imageEntry = formData.get('image');
    const imageUrl = String(formData.get('imageUrl') ?? '').trim();
    if (!title || title.length > 128 || !CATEGORIES.includes(category)) {
      return NextResponse.json({ error: 'Enter a title and choose a valid portfolio category.' }, { status: 400 });
    }
    if (featuredValue !== 'true' && featuredValue !== 'false') {
      return NextResponse.json({ error: 'Choose a valid featured setting.' }, { status: 400 });
    }
    if (!Number.isInteger(sortOrderValue) || sortOrderValue < 0 || sortOrderValue > 100000) {
      return NextResponse.json({ error: 'Sort order must be a non-negative whole number.' }, { status: 400 });
    }
    const hasUpload = imageEntry instanceof File && imageEntry.size > 0;
    if (!hasUpload && !validImageUrl(imageUrl)) {
      return NextResponse.json({ error: 'Upload an image or enter a valid HTTP(S) image URL.' }, { status: 400 });
    }
    if (hasUpload && (imageEntry.size > MAX_IMAGE_SIZE || !IMAGE_TYPES.has(imageEntry.type))) {
      return NextResponse.json({ error: 'Upload a compressed JPG or WebP image under 4 MB.' }, { status: 400 });
    }

    const { tablesDB, storage, databaseId, portfolioBucketId } = getAppwriteServerServices();
    if (serviceId) {
      const service = await tablesDB.getRow(databaseId, 'services', serviceId);
      if (service.providerId !== provider.$id) {
        return NextResponse.json({ error: 'Choose one of your business services.' }, { status: 400 });
      }
    }
    let storedImageUrl = imageUrl;
    if (hasUpload) {
      const file = await storage.createFile(portfolioBucketId, ID.unique(), imageEntry);
      uploadedFileId = file.$id;
      storedImageUrl = `/api/portfolio-images/${encodeURIComponent(file.$id)}/`;
    }
    const portfolioItem = await tablesDB.createRow<PortfolioItem & Models.Row>({
      databaseId,
      tableId: 'portfolio_items',
      rowId: ID.unique(),
      data: {
        providerId: provider.$id,
        ...(serviceId ? { serviceId } : {}),
        title,
        category,
        imageUrl: storedImageUrl,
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
