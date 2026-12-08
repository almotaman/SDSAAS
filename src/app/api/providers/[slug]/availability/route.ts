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

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    await cleanupExpiredBookings();
    const { slug: providerId } = await params;
    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') ?? '';
    const serviceId = searchParams.get('serviceId') ?? '';
    const { tablesDB, databaseId } = getAppwriteServerServices();

    const provider = await tablesDB.getRow<Provider & Models.Row>(
      databaseId,
      'providers',
      providerId,
    );
    if (!provider.isActive) {
      return NextResponse.json({ error: 'Provider is not active.' }, { status: 404 });
    }

    const service = await tablesDB.getRow<Service & Models.Row>(
      databaseId,
      'services',
      serviceId,
    );
    if (!service.isActive || service.providerId !== provider.$id) {
      return NextResponse.json({ error: 'Service is not available.' }, { status: 404 });
    }

    const bookings = await getProviderAvailability(provider, date);
    const serviceRows = await listAllRows<Service & Models.Row>(
      tablesDB,
      databaseId,
      'services',
      [Query.equal('providerId', provider.$id)],
    );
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
