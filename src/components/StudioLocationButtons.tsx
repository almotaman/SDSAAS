import { CarFront, MapPinned } from 'lucide-react';

import { getStudioLocationLinks, type StudioLocationInput } from '@/lib/studioLocationLinks';

export default function StudioLocationButtons({
  location,
  className = '',
}: {
  location: StudioLocationInput;
  className?: string;
}) {
  const links = getStudioLocationLinks(location);
  if (!links.hasLocation) return null;

  const buttonClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-stone-200 bg-white px-4 text-xs font-medium text-ink transition-colors duration-150 hover:border-stone-300 hover:bg-stone-50';
  return (
    <div className={`flex flex-wrap gap-2 ${className}`} aria-label="Studio directions and rides">
      {links.mapsUrl && (
        <a className={buttonClass} href={links.mapsUrl} target="_blank" rel="noopener noreferrer">
          <MapPinned size={15} /> Google Maps
        </a>
      )}
      {links.uberUrl && (
        <a className={buttonClass} href={links.uberUrl} target="_blank" rel="noopener noreferrer">
          <CarFront size={15} /> Uber
        </a>
      )}
      {links.didiUrl && (
        <a className={buttonClass} href={links.didiUrl} target="_blank" rel="noopener noreferrer">
          <CarFront size={15} /> DiDi
        </a>
      )}
    </div>
  );
}
