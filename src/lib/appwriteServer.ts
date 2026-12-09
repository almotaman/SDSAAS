import 'server-only';
import { Client, ID, Query, Storage, TablesDB, type Models } from 'node-appwrite';
import type { Booking, PortfolioItem, Provider, Service } from '@/types/booking';

const EXPECTED_PROJECT_ID = '6aeb7def003ccdb081d0';
const EXPECTED_DATABASE_ID = 'BookingsDB';
const EXPECTED_RECEIPTS_BUCKET_ID = 'booking-receipts';
const EXPECTED_PORTFOLIO_BUCKET_ID = 'portfolio-images';

export interface AppwriteServerServices {
  client: Client;
  tablesDB: TablesDB;
  storage: Storage;
  endpoint: string;
  projectId: string;
  databaseId: string;
  receiptsBucketId: string;
  portfolioBucketId: string;
}

export interface ProviderCatalog {
  provider: Provider;
  services: Service[];
  portfolio: PortfolioItem[];
}

let services: AppwriteServerServices | undefined;

export function getAppwriteServerServices(): AppwriteServerServices {
  if (services) return services;

  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
  const databaseId = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID;
  const receiptsBucketId = process.env.NEXT_PUBLIC_APPWRITE_RECEIPTS_BUCKET_ID;
  const apiKey = process.env.APPWRITE_API_KEY;

  if (!endpoint || !projectId || !databaseId || !receiptsBucketId || !apiKey) {
    throw new Error(
      'Server-side Appwrite is not configured. Set the public Appwrite IDs and the server-only APPWRITE_API_KEY.',
    );
  }
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(`This booking flow only supports Appwrite project ${EXPECTED_PROJECT_ID}.`);
  }
  if (
    databaseId !== EXPECTED_DATABASE_ID ||
    receiptsBucketId !== EXPECTED_RECEIPTS_BUCKET_ID
  ) {
    throw new Error('This booking flow only supports BookingsDB and booking-receipts.');
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  services = {
    client,
    tablesDB: new TablesDB(client),
    storage: new Storage(client),
    endpoint,
    projectId,
    databaseId,
    receiptsBucketId,
    portfolioBucketId: EXPECTED_PORTFOLIO_BUCKET_ID,
  };
  return services;
}

export async function listAllRows<Row extends Models.Row>(
  tablesDB: TablesDB,
  databaseId: string,
  tableId: string,
  initialQueries: string[],
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | undefined;

  while (true) {
    const page = await tablesDB.listRows<Row>(
      databaseId,
      tableId,
      [...initialQueries, Query.limit(100), ...(cursor ? [Query.cursorAfter(cursor)] : [])],
    );
    rows.push(...page.rows);
    if (page.rows.length < 100) return rows;
    cursor = page.rows[page.rows.length - 1]?.$id;
    if (!cursor) return rows;
  }
}

export async function findProviderBySlug(slug: string): Promise<Provider | null> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const result = await tablesDB.listRows<Provider & Models.Row>(
    databaseId,
    'providers',
    [Query.equal('slug', slug), Query.limit(1)],
  );
  const provider = result.rows.find((row) => row.isActive);
  if (!provider) return null;
  const {
    ownerUserId: _ownerUserId,
    ownerEmail: _ownerEmail,
    telegramBotToken: _telegramBotToken,
    renewalReceiptUrl: _renewalReceiptUrl,
    renewalSubmittedAt: _renewalSubmittedAt,
    renewalPlan: _renewalPlan,
    ...publicProvider
  } = provider;
  return publicProvider;
}

export async function getProviderCatalog(provider: Provider): Promise<ProviderCatalog> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const [serviceRows, portfolioRows] = await Promise.all([
    listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
      Query.equal('providerId', provider.$id),
    ]),
    listAllRows<PortfolioItem & Models.Row>(tablesDB, databaseId, 'portfolio_items', [
      Query.equal('providerId', provider.$id),
    ]),
  ]);

  const {
    ownerUserId: _ownerUserId,
    ownerEmail: _ownerEmail,
    renewalReceiptUrl: _renewalReceiptUrl,
    renewalSubmittedAt: _renewalSubmittedAt,
    renewalPlan: _renewalPlan,
    ...publicProvider
  } = provider;
  return {
    provider: publicProvider,
    services: serviceRows.filter((service) => service.isActive),
    portfolio: portfolioRows
      .filter((item) => item.imageUrl)
      .sort(
        (left, right) =>
          Number(right.featured) - Number(left.featured) || left.sortOrder - right.sortOrder,
      ),
  };
}

export async function getProviderAvailability(
  provider: Provider,
  date: string,
): Promise<Booking[]> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  return listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', [
    Query.equal('providerId', provider.$id),
    Query.equal('bookingDate', date),
  ]);
}

export async function listActiveProviders(): Promise<Provider[]> {
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const providers = await listAllRows<Provider & Models.Row>(
    tablesDB,
    databaseId,
    'providers',
    [Query.equal('isActive', true)],
  );
  return providers
    .filter((provider) => provider.isActive)
    .map(({
      ownerUserId: _ownerUserId,
      ownerEmail: _ownerEmail,
      telegramBotToken: _telegramBotToken,
      renewalReceiptUrl: _renewalReceiptUrl,
      renewalSubmittedAt: _renewalSubmittedAt,
      renewalPlan: _renewalPlan,
      ...provider
    }) => provider);
}

export function getReceiptViewUrl(fileId: string): string {
  const { endpoint, projectId, receiptsBucketId } = getAppwriteServerServices();
  return `${endpoint}/storage/buckets/${encodeURIComponent(receiptsBucketId)}/files/${encodeURIComponent(fileId)}/view?project=${encodeURIComponent(projectId)}`;
}

export { ID, Query };
