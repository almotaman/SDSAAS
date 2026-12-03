import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider, requireOwnedProviderRow } from '@/lib/adminAuth';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { PortfolioItem } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ portfolioId: string }> },
) {
  try {
    const context = await requireAdminProvider(request);
    const { portfolioId } = await params;
    await requireOwnedProviderRow<PortfolioItem & Models.Row>(context, 'portfolio_items', portfolioId);
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.featured !== 'boolean') {
      return NextResponse.json({ error: 'Choose whether this portfolio item is featured.' }, { status: 400 });
    }
    const { tablesDB, databaseId } = getAppwriteServerServices();
    const portfolioItem = await tablesDB.updateRow<PortfolioItem & Models.Row>({
      databaseId,
      tableId: 'portfolio_items',
      rowId: portfolioId,
      data: { featured: body.featured },
    });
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
    const fileId = /^\/api\/portfolio-images\/([^/]+)\/?$/.exec(item.imageUrl)?.[1];
    if (fileId) await storage.deleteFile(portfolioBucketId, decodeURIComponent(fileId));
    return NextResponse.json({ success: true });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
