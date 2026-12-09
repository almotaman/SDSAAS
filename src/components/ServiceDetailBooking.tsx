'use client';

import { ArrowUpRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Provider, Service } from '@/types/booking';
import { getProviderAccessState } from '@/lib/subscription';

const BookingDrawer = dynamic(() => import('@/components/BookingDrawer'), { ssr: false });

export default function ServiceDetailBooking({
  provider,
  service,
  compact = false,
}: {
  provider: Provider;
  service: Service;
  compact?: boolean;
}) {
  const [bookingOpen, setBookingOpen] = useState(false);
  const expired = getProviderAccessState(provider).isExpired;
  return (
    <>
      <button
        type="button"
        disabled={expired}
        onClick={() => setBookingOpen(true)}
        className={`primary-button min-h-[44px] shrink-0 gap-1.5 px-4 text-[10px] sm:gap-2 sm:px-6 sm:text-xs ${compact ? 'min-h-[44px] px-4 text-[10px] sm:text-xs' : 'min-h-14 w-full text-sm sm:w-auto'}`}
      >
        {compact ? 'Book Now' : service.category.endsWith('_rental') ? 'Reserve rental slot' : 'Book appointment'}
        <ArrowUpRight size={17} />
      </button>
      {expired && <p className="mt-2 text-xs text-amber-800">This studio is temporarily not accepting online bookings.</p>}
      {bookingOpen && typeof document !== 'undefined' && createPortal(
        <BookingDrawer
          key={service.$id}
          provider={provider}
          service={service}
          open
          onClose={() => setBookingOpen(false)}
        />,
        document.body,
      )}
    </>
  );
}
