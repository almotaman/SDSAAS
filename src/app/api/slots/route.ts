import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices, getProviderAvailability, listAllRows } from '@/lib/appwriteServer';
import { cleanupExpiredBookings } from '@/lib/cleanupExpiredBookings';
import { WORKING_HOURS } from '@/lib/bookingSchedule';
import {
  buildCompositeSlotService,
  parseServiceIdsFromSearchParams,
  resolveSelectedServices,
} from '@/lib/multiServiceBooking';
import { isValidAppwriteId } from '@/lib/providerSlug';
import { generateTimeSlotOptions, type Provider, type Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    await cleanupExpiredBookings();
    const params = new URL(request.url).searchParams;
    const providerId = params.get('providerId') ?? '';
    const date = params.get('date') ?? '';
    const parsedIds = parseServiceIdsFromSearchParams(params);
    if (!isValidAppwriteId(providerId) || !parsedIds.ok || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { error: 'Provide a provider, service, and valid booking date.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const { tablesDB, databaseId } = getAppwriteServerServices();
    let provider: Provider & Models.Row;
    try {
      provider = await tablesDB.getRow<Provider & Models.Row>(databaseId, 'providers', providerId);
    } catch {
      return NextResponse.json(
        { error: 'This provider or service is unavailable.' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }
    if (!provider.isActive) {
      return NextResponse.json(
        { error: 'This provider or service is unavailable.' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const [bookings, services] = await Promise.all([
      getProviderAvailability(provider, date),
      listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
        Query.equal('providerId', provider.$id),
        Query.select(['$id', 'providerId', 'durationMinutes', 'bufferMinutes', 'isActive']),
      ]),
    ]);
    const selectedServices = resolveSelectedServices(provider.$id, services, parsedIds.ids);
    if (!selectedServices) {
      return NextResponse.json(
        { error: 'This provider or service is unavailable.' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const compositeService = buildCompositeSlotService(selectedServices);
    const slots = generateTimeSlotOptions({
      provider,
      service: compositeService,
      date,
      workingHours: WORKING_HOURS,
      bookings,
      bookedServiceBuffers: Object.fromEntries(services.map((item) => [item.$id, item.bufferMinutes])),
    });
    return NextResponse.json(
      { slots, totalDurationMinutes: compositeService.durationMinutes },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not check available slots.';
    return NextResponse.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } });
  }
}
