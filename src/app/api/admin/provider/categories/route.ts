import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';
import { validateServiceCategories } from '@/lib/categories';
import type { PortfolioItem, Provider, Service } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function PATCH(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const body = await request.json() as Record<string, unknown>;
    const categories = validateServiceCategories(body.categories);
    if (!categories) {
      return NextResponse.json({ error: 'Use up to 32 unique category names, each 1–64 characters long.' }, { status: 400 });
    }

    const renameFrom = typeof body.renameFrom === 'string' ? body.renameFrom.trim() : '';
    const renameTo = typeof body.renameTo === 'string' ? body.renameTo.trim() : '';
    const deleteCategory = typeof body.deleteCategory === 'string' ? body.deleteCategory.trim() : '';
    if (Boolean(renameFrom) !== Boolean(renameTo) || renameTo.length > 64 || deleteCategory.length > 64) {
      return NextResponse.json({ error: 'Enter a valid category name to rename.' }, { status: 400 });
    }
    if (renameFrom && deleteCategory) {
      return NextResponse.json({ error: 'Rename or delete a category in one save, not both.' }, { status: 400 });
    }
    if (renameFrom && renameFrom === renameTo) {
      return NextResponse.json({ error: 'Choose a different name for the category.' }, { status: 400 });
    }
    if (renameFrom && !categories.some((category) => category.toLocaleLowerCase() === renameTo.toLocaleLowerCase())) {
      return NextResponse.json({ error: 'The renamed category must remain in your category list.' }, { status: 400 });
    }
    if (deleteCategory && categories.some((category) => category.toLocaleLowerCase() === deleteCategory.toLocaleLowerCase())) {
      return NextResponse.json({ error: 'Remove the category from the order before deleting it.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    if (deleteCategory) {
      const [services, portfolio] = await Promise.all([
        listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
          Query.equal('providerId', provider.$id),
        ]),
        listAllRows<PortfolioItem & Models.Row>(tablesDB, databaseId, 'portfolio_items', [
          Query.equal('providerId', provider.$id),
        ]),
      ]);
      if (services.some((service) => service.category === deleteCategory) ||
          portfolio.some((item) => item.category === deleteCategory)) {
        return NextResponse.json({
          error: 'This category is still used by a service or photo. Move those items to another category first.',
        }, { status: 409 });
      }
    }

    const providerRow = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data: { serviceCategories: JSON.stringify(categories) },
    });

    if (renameFrom) {
      const [services, portfolio] = await Promise.all([
        listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
          Query.equal('providerId', provider.$id),
        ]),
        listAllRows<PortfolioItem & Models.Row>(tablesDB, databaseId, 'portfolio_items', [
          Query.equal('providerId', provider.$id),
        ]),
      ]);
      const serviceRows = services.filter((service) => service.category === renameFrom);
      const portfolioRows = portfolio.filter((item) => item.category === renameFrom);
      for (const service of serviceRows) {
        await tablesDB.updateRow({
          databaseId,
          tableId: 'services',
          rowId: service.$id,
          data: { category: renameTo },
        });
      }
      for (const item of portfolioRows) {
        await tablesDB.updateRow({
          databaseId,
          tableId: 'portfolio_items',
          rowId: item.$id,
          data: { category: renameTo },
        });
      }
    }

    return NextResponse.json({ provider: providerRow });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
