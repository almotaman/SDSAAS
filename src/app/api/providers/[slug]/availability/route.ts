import { NextResponse } from 'next/server';
import {
  getProviderAvailability,
  getAppwriteServerServices,
  listAllRows,
} from '@/lib/appwriteServer';
import { Query, type Models } from 'node-appwrite';
import { generateTimeSlotOptions, type Provider, type Service } from '@/types/booking';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import { cleanupExpiredBookings } from '@/lib/cleanupExpiredBookings';
import { isValidAppwriteId, isValidProviderSlug } from '@/lib/providerSlug';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    await cleanupExpiredBookings();
    const { slug: providerKey } = await params;
    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') ?? '';
    const serviceId = searchParams.get('serviceId') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidAppwriteId(serviceId)) {
      return NextResponse.json(
        { error: 'Provide a valid service and booking date.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    let provider: (Provider & Models.Row) | null = null;
    if (isValidAppwriteId(providerKey)) {
      try {
        provider = await tablesDB.getRow<Provider & Models.Row>(databaseId, 'providers', providerKey);
      } catch {
        provider = null;
      }
    }
    if (!provider && isValidProviderSlug(providerKey)) {
      const rows = await tablesDB.listRows<Provider & Models.Row>(databaseId, 'providers', [
        Query.equal('slug', providerKey),
        Query.limit(1),
      ]);
      provider = rows.rows[0] ?? null;
    }
    if (!provider || !provider.isActive) {
      return NextResponse.json({ error: 'Provider is not active.' }, { status: 404 });
    }

    let service: Service & Models.Row;
    try {
      service = await tablesDB.getRow<Service & Models.Row>(databaseId, 'services', serviceId);
    } catch {
      return NextResponse.json({ error: 'Service is not available.' }, { status: 404 });
    }
    if (!service.isActive || service.providerId !== provider.$id) {
      return NextResponse.json({ error: 'Service is not available.' }, { status: 404 });
    }

    const [bookings, serviceRows] = await Promise.all([
      getProviderAvailability(provider, date),
      listAllRows<Service & Models.Row>(
        tablesDB,
        databaseId,
        'services',
        [Query.equal('providerId', provider.$id), Query.select(['$id', 'bufferMinutes'])],
      ),
    ]);
    const bookedServiceBuffers = Object.fromEntries(
      serviceRows.map((row) => [row.$id, row.bufferMinutes]),
    );

    const slots = generateTimeSlotOptions({
      provider,
      service,
      date,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers,
    });

    return NextResponse.json({ slots }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not check availability.';
    return NextResponse.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } });
  }
}
