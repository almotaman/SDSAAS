import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/webp', 'image/png', 'image/avif', 'image/gif']);
const MAX_IMAGE_SIZE = 4 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    await requireAdminProvider(request);
    const formData = await request.formData();
    const image = formData.get('image');
    if (!(image instanceof File) || image.size === 0) {
      return NextResponse.json({ error: 'Choose a photo to upload.' }, { status: 400 });
    }
    if (image.size > MAX_IMAGE_SIZE || !IMAGE_TYPES.has(image.type)) {
      return NextResponse.json({ error: 'Choose an image under 4 MB.' }, { status: 400 });
    }

    const { storage, portfolioBucketId } = getAppwriteServerServices();
    const file = await storage.createFile(portfolioBucketId, ID.unique(), image);
    return NextResponse.json({
      imageUrl: `/api/portfolio-images/${encodeURIComponent(file.$id)}/`,
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
