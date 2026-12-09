import { NextResponse } from 'next/server';
import { adminErrorResponse, requireAdminProvider } from '@/lib/adminAuth';
import { getAppwriteServerServices, listAllRows, Query } from '@/lib/appwriteServer';
import { resolveProviderCategories, serializeServiceCategories, validateServiceCategories } from '@/lib/categories';
import { sanitizeAdminProvider } from '@/lib/providerPublic';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import type { PortfolioItem, Provider, Service } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function PATCH(request: Request) {
  try {
    const { provider } = await requireAdminProvider(request);
    const body = await request.json() as Record<string, unknown>;
    const categories = validateServiceCategories(body.categories);
    if (!categories) {
      return NextResponse.json({ error: 'Add between 1 and 32 category names. Each name can be up to 64 characters.' }, { status: 400 });
    }

    const renameFrom = typeof body.renameFrom === 'string' ? body.renameFrom.trim() : '';
    const renameTo = typeof body.renameTo === 'string' ? body.renameTo.trim() : '';
    const deleteCategory = typeof body.deleteCategory === 'string' ? body.deleteCategory.trim() : '';
    const addedCategory = typeof body.addedCategory === 'string' ? body.addedCategory.trim() : '';
    if (
      Boolean(renameFrom) !== Boolean(renameTo) ||
      Array.from(renameTo).length > 64 ||
      Array.from(deleteCategory).length > 64 ||
      Array.from(addedCategory).length > 64
    ) {
      return NextResponse.json({ error: 'Enter a valid category name to rename.' }, { status: 400 });
    }
    if (renameFrom && deleteCategory) {
      return NextResponse.json({ error: 'Rename or delete a category in one save, not both.' }, { status: 400 });
    }
    if (renameFrom && renameFrom.toLowerCase() === renameTo.toLowerCase()) {
      return NextResponse.json({ error: 'Choose a different name for the category.' }, { status: 400 });
    }
    if (addedCategory && !categories.some((category) => category.toLowerCase() === addedCategory.toLowerCase())) {
      return NextResponse.json({ error: 'The new category was missing from the category list. Please try again.' }, { status: 400 });
    }
    if (renameFrom && !categories.some((category) => category.toLocaleLowerCase() === renameTo.toLocaleLowerCase())) {
      return NextResponse.json({ error: 'The renamed category must remain in your category list.' }, { status: 400 });
    }
    if (deleteCategory && categories.some((category) => category.toLocaleLowerCase() === deleteCategory.toLocaleLowerCase())) {
      return NextResponse.json({ error: 'Remove the category from the order before deleting it.' }, { status: 400 });
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    let cachedServices: (Service & Models.Row)[] | null = null;
    let cachedPortfolio: (PortfolioItem & Models.Row)[] | null = null;
    if (deleteCategory || addedCategory || renameFrom) {
      [cachedServices, cachedPortfolio] = await Promise.all([
        listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
          Query.equal('providerId', provider.$id),
          Query.select(['$id', 'category']),
        ]),
        listAllRows<PortfolioItem & Models.Row>(tablesDB, databaseId, 'portfolio_items', [
          Query.equal('providerId', provider.$id),
          Query.select(['$id', 'category']),
        ]),
      ]);
      if (addedCategory && resolveProviderCategories(provider, cachedServices, cachedPortfolio)
        .some((category) => category.toLowerCase() === addedCategory.toLowerCase())) {
        return NextResponse.json({ error: 'That category already exists.' }, { status: 409 });
      }
      if (deleteCategory && (cachedServices.some((service) => service.category === deleteCategory) ||
          cachedPortfolio.some((item) => item.category === deleteCategory))) {
        return NextResponse.json({
          error: 'This category is still used by a service or photo. Move those items to another category first.',
        }, { status: 409 });
      }
    }

    const providerRow = await tablesDB.updateRow<Provider & Models.Row>({
      databaseId,
      tableId: 'providers',
      rowId: provider.$id,
      data: { serviceCategories: serializeServiceCategories(categories) },
    });

    if (renameFrom && cachedServices && cachedPortfolio) {
      const serviceRows = cachedServices.filter((service) => service.category === renameFrom);
      const portfolioRows = cachedPortfolio.filter((item) => item.category === renameFrom);
      await Promise.all([
        ...serviceRows.map((service) =>
          tablesDB.updateRow({
            databaseId,
            tableId: 'services',
            rowId: service.$id,
            data: { category: renameTo },
          }),
        ),
        ...portfolioRows.map((item) =>
          tablesDB.updateRow({
            databaseId,
            tableId: 'portfolio_items',
            rowId: item.$id,
            data: { category: renameTo },
          }),
        ),
      ]);
    }

    revalidateProviderPublicCache(provider.slug);
    return NextResponse.json({ provider: sanitizeAdminProvider(providerRow) });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
