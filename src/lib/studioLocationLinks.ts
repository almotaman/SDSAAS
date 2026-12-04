export interface StudioLocationInput {
  name: string;
  address: string;
  mapsUrl?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface StudioLocationLinks {
  mapsUrl: string;
  uberUrl: string;
  didiUrl: string;
  hasLocation: boolean;
}

const COORDINATE_PATTERN = /(-?\d{1,2}(?:\.\d+)?)[,\s]+(-?\d{1,3}(?:\.\d+)?)/;

function validCoordinates(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function parseCoordinatePair(value: string): { lat: number; lng: number } | null {
  const match = COORDINATE_PATTERN.exec(value);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return validCoordinates(lat, lng) ? { lat, lng } : null;
}

export function parseStudioCoordinates(value: string): { lat: number; lng: number } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const plainCoordinates = parseCoordinatePair(trimmed);
  if (plainCoordinates && COORDINATE_PATTERN.exec(trimmed)?.[0] === trimmed) return plainCoordinates;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const atCoordinates = /@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(url.pathname);
  if (atCoordinates) {
    const coordinates = parseCoordinatePair(`${atCoordinates[1]},${atCoordinates[2]}`);
    if (coordinates) return coordinates;
  }
  const encodedCoordinates = /!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/.exec(url.href);
  if (encodedCoordinates) {
    const coordinates = parseCoordinatePair(`${encodedCoordinates[1]},${encodedCoordinates[2]}`);
    if (coordinates) return coordinates;
  }

  for (const key of ['q', 'll', 'daddr', 'destination']) {
    const parameter = url.searchParams.get(key);
    if (parameter) {
      const coordinates = parseCoordinatePair(parameter);
      if (coordinates) return coordinates;
    }
  }
  return null;
}

function validMapsUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function getStudioLocationLinks({
  name,
  address,
  mapsUrl,
  lat,
  lng,
}: StudioLocationInput): StudioLocationLinks {
  const hasCoordinates = typeof lat === 'number' && typeof lng === 'number' && validCoordinates(lat, lng);
  const formattedAddress = address.trim();
  const validSavedMapUrl = validMapsUrl(mapsUrl);
  const destination = hasCoordinates ? `${lat},${lng}` : formattedAddress;
  const googleMapsUrl = validSavedMapUrl
    ?? (destination
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
      : '');
  const rideDestination = destination || validSavedMapUrl || '';

  const rideParams = new URLSearchParams({
    action: 'setPickup',
    pickup: 'my_location',
  });
  if (hasCoordinates) {
    rideParams.set('dropoff[latitude]', String(lat));
    rideParams.set('dropoff[longitude]', String(lng));
  }
  if (name.trim()) rideParams.set('dropoff[nickname]', name.trim());
  if (formattedAddress || validSavedMapUrl) {
    rideParams.set('dropoff[formatted_address]', formattedAddress || validSavedMapUrl!);
  }
  const uberUrl = rideDestination ? `https://m.uber.com/ul/?${rideParams.toString()}` : '';

  const didiParams = new URLSearchParams();
  if (hasCoordinates) {
    didiParams.set('dropoff_latitude', String(lat));
    didiParams.set('dropoff_longitude', String(lng));
  }
  if (name.trim()) didiParams.set('dropoff_name', name.trim());
  if (formattedAddress) didiParams.set('dropoff_address', formattedAddress);
  if (rideDestination) didiParams.set('destination', rideDestination);
  const didiUrl = rideDestination
    ? `https://page.didiglobal.com/${didiParams.size ? `?${didiParams.toString()}` : ''}`
    : '';

  return {
    mapsUrl: googleMapsUrl,
    uberUrl,
    didiUrl,
    hasLocation: Boolean(googleMapsUrl || formattedAddress || hasCoordinates),
  };
}
