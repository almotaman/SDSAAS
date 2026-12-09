import { NextResponse } from 'next/server';
import { InputFile } from 'node-appwrite/file';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import type { Service } from '@/types/booking';
import type { Models } from 'node-appwrite';

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const context = await requireAdminProvider(request);
    const { provider } = context;
    const formData = await request.formData();
    const image = formData.get('image');
    const serviceId = String(formData.get('serviceId') ?? '').trim();

    if (!(image instanceof File) || image.size === 0 || image.size > MAX_IMAGE_SIZE) {
      return NextResponse.json({ error: 'Choose an image under 4 MB.' }, { status: 400 });
    }
    const imageBuffer = Buffer.from(await image.arrayBuffer());
    const mediaCheck = validateUploadedMedia(imageBuffer, image.type, {
      allowPdf: false,
      maxBytes: MAX_IMAGE_SIZE,
    });
    if (!mediaCheck.ok) {
      return NextResponse.json({ error: 'Choose a valid image under 4 MB.' }, { status: 400 });
    }

    const { portfolioBucketId, storage } = getAppwriteServerServices();
    if (serviceId) {
      const service = await requireOwnedProviderRow<Service & Models.Row>(
        context,
        'services',
        serviceId,
      );
      if (service.providerId !== provider.$id) {
        return NextResponse.json({ error: 'Choose one of your business services.' }, { status: 400 });
      }
    }

    const file = await storage.createFile(
      portfolioBucketId,
      ID.unique(),
      InputFile.fromBuffer(imageBuffer, `service.${mediaCheck.extension}`),
    );
    return NextResponse.json({
      imageUrl: `/api/portfolio-images/${encodeURIComponent(file.$id)}/`,
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
