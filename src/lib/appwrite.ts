import { Client, Databases, Storage, TablesDB } from 'appwrite';

const EXPECTED_PROJECT_ID = '6aeb7def003ccdb081d0';
const EXPECTED_DATABASE_ID = 'BookingsDB';
const EXPECTED_RECEIPTS_BUCKET_ID = 'booking-receipts';

export interface AppwriteServices {
  client: Client;
  tablesDB: TablesDB;
  databases: Databases;
  storage: Storage;
  databaseId: string;
  receiptsBucketId: string;
}

let services: AppwriteServices | undefined;

export function getAppwriteServices(): AppwriteServices {
  if (services) return services;

  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
  const databaseId = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID;
  const receiptsBucketId = process.env.NEXT_PUBLIC_APPWRITE_RECEIPTS_BUCKET_ID;

  if (!endpoint || !projectId || !databaseId || !receiptsBucketId) {
    throw new Error(
      'Appwrite is not configured. Copy .env.local.example to .env.local and set its public environment variables.',
    );
  }
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `This booking flow is configured for Appwrite project ${EXPECTED_PROJECT_ID}; check NEXT_PUBLIC_APPWRITE_PROJECT_ID.`,
    );
  }
  if (
    databaseId !== EXPECTED_DATABASE_ID ||
    receiptsBucketId !== EXPECTED_RECEIPTS_BUCKET_ID
  ) {
    throw new Error(
      'This booking flow is configured for BookingsDB and booking-receipts; check the Appwrite database and bucket environment variables.',
    );
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId);
  services = {
    client,
    tablesDB: new TablesDB(client),
    databases: new Databases(client),
    storage: new Storage(client),
    databaseId,
    receiptsBucketId,
  };
  return services;
}
