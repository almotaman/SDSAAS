'use client';

import dynamic from 'next/dynamic';
import { LocateFixed, MapPin, X } from 'lucide-react';
import { useState } from 'react';

export interface LocationValue {
  address: string;
  mapUrl: string;
}

interface LocationPickerProps {
  value: LocationValue;
  onChange: (value: LocationValue) => void;
}

const LocationMap = dynamic(() => import('./LocationMap'), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-2xl bg-stone-100" />,
});

export default function LocationPicker({ value, onChange }: LocationPickerProps) {
  const [geoError, setGeoError] = useState('');
  const [position, setPosition] = useState<[number, number] | null>(null);

  function setPin(latitude: number, longitude: number) {
    setPosition([latitude, longitude]);
    onChange({
      ...value,
      mapUrl: `https://maps.google.com/?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`,
    });
  }

  function locateMe() {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError('Location services are not available in this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setPin(coords.latitude, coords.longitude),
      () => setGeoError('We could not access your location. You can still add a pin on the map.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="space-y-3">
      <label htmlFor="location-address" className="field-label">
        Delivery address or meeting point <span className="text-rose-700">*</span>
      </label>
      <textarea
        id="location-address"
        required
        rows={2}
        value={value.address}
        onChange={(event) => onChange({ ...value, address: event.target.value })}
        placeholder="Neighborhood, landmark, or street address"
        className="field-input resize-y"
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs leading-5 text-stone-500">A map pin is optional.</p>
        <button type="button" onClick={locateMe} className="text-button">
          <LocateFixed size={15} /> Pin my current location
        </button>
      </div>
      {geoError && <p role="status" className="text-xs text-rose-700">{geoError}</p>}
      <LocationMap position={position} onSelect={setPin} />
      {value.mapUrl && (
        <div className="flex items-center justify-between rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
          <span className="flex min-w-0 items-center gap-2">
            <MapPin size={14} className="shrink-0 text-[var(--accent)]" />
            <span className="truncate">Map pin added</span>
          </span>
          <button
            type="button"
            aria-label="Clear map pin"
            onClick={() => {
              setPosition(null);
              onChange({ ...value, mapUrl: '' });
            }}
            className="rounded-full p-1 hover:bg-stone-200"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
