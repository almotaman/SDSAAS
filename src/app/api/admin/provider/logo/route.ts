import { NextResponse } from 'next/server';
import { InputFile } from 'node-appwrite/file';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, ID } from '@/lib/appwriteServer';
import { validateUploadedMedia } from '@/lib/fileSecurity';
import { sanitizeAdminProvider } from '@/lib/providerPublic';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import type { Provider } from '@/types/booking';
import type { Models } from 'node-appwrite';

const MAX_FILE_SIZE = 4 * 1024 * 1024;
const MANAGED_LOGO_PATH = /^\/api\/portfolio-images\/([^/]+)\/?$/;

function getManagedFileId(imageUrl?: string): string | undefined {
  const fileId = imageUrl ? MANAGED_LOGO_PATH.exec(imageUrl)?.[1] : undefined;
  return fileId ? decodeURIComponent(fileId) : undefined;
}

export async function POST(request: Request) {
  let uploadedFileId: string | undefined;
  try {
    const { provider } = await requireAdminProvider(request);
    const formData = await request.formData();
    const file = formData.get('logo');
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'Choose a photo under 4 MB for your shop logo.' }, { status: 400 });
    }
    const imageBuffer = Buffer.from(await file.arrayBuffer());
    const mediaCheck = validateUploadedMedia(imageBuffer, file.type, {
      allowPdf: false,
      maxBytes: MAX_FILE_SIZE,
    });
    if (!mediaCheck.ok) {
      return NextResponse.json({ error: 'Use a valid image under 4 MB.' }, { status: 400 });
    }

    const { storage, tablesDB, databaseId, portfolioBucketId } = getAppwriteServerServices();
    const uploaded = await storage.createFile(
      portfolioBucketId,
      ID.unique(),
      InputFile.fromBuffer(imageBuffer, `logo.${mediaCheck.extension}`),
    );
    uploadedFileId = uploaded.$id;
    const previousFileId = getManagedFileId(provider.logoUrl);

    const updatedProvider = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data: { logoUrl: `/api/portfolio-images/${encodeURIComponent(uploadedFileId)}/` },
    });
    revalidateProviderPublicCache(provider.slug);

    if (previousFileId && previousFileId !== uploadedFileId) {
      try {
        await storage.deleteFile(portfolioBucketId, previousFileId);
      } catch {
        return NextResponse.json({
          provider: updatedProvider,
          warning: 'Your new logo is saved, but the old photo could not be removed.',
        });
      }
    }
    return NextResponse.json({ provider: sanitizeAdminProvider(updatedProvider) });
  } catch (error) {
    if (uploadedFileId) {
      try {
        const { storage, portfolioBucketId } = getAppwriteServerServices();
        await storage.deleteFile(portfolioBucketId, uploadedFileId);
      } catch {
        return NextResponse.json({ error: 'The logo could not be saved, and its uploaded photo could not be removed.' }, { status: 500 });
      }
    }
    return adminErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const { storage, tablesDB, databaseId, portfolioBucketId } = getAppwriteServerServices();
    const fileId = getManagedFileId(provider.logoUrl);
    const updatedProvider = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data: { logoUrl: '' },
    });
    revalidateProviderPublicCache(provider.slug);

    if (fileId) {
      try {
        await storage.deleteFile(portfolioBucketId, fileId);
      } catch (error) {
        if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 404)) {
          return NextResponse.json({
            provider: updatedProvider,
            warning: 'Your logo was removed from the shop, but its photo file could not be deleted.',
          });
        }
      }
    }
    return NextResponse.json({ provider: sanitizeAdminProvider(updatedProvider) });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
