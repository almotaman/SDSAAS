'use client';

import { ArrowUpRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { PublicSpecialist } from '@/lib/multiServiceBooking';
import type { Provider, Service } from '@/types/booking';
import { getProviderAccessState } from '@/lib/subscription';
import { getStorefrontCopy, readSavedUiLang } from '@/lib/storefrontI18n';

const BookingDrawer = dynamic(() => import('@/components/BookingDrawer'), { ssr: false });

export default function ServiceDetailBooking({
  provider,
  service,
  specialists = [],
  compact = false,
}: {
  provider: Provider;
  service: Service;
  specialists?: PublicSpecialist[];
  compact?: boolean;
}) {
  const [bookingOpen, setBookingOpen] = useState(false);
  const lang = typeof window !== 'undefined' ? readSavedUiLang() : 'ar';
  const t = getStorefrontCopy(lang, provider.storeConfig);
  const expired = getProviderAccessState(provider).isExpired;
  return (
    <>
      <button
        type="button"
        disabled={expired}
        onClick={() => setBookingOpen(true)}
        className={`primary-button min-h-[44px] shrink-0 gap-1.5 px-4 text-[10px] sm:gap-2 sm:px-6 sm:text-xs ${compact ? 'min-h-[44px] px-4 text-[10px] sm:text-xs' : 'min-h-14 w-full text-sm sm:w-auto'}`}
      >
        {t.bookAppointmentBtn}
        <ArrowUpRight size={17} />
      </button>
      {expired && <p className="mt-2 text-xs text-amber-800">{t.closedBanner}</p>}
      {bookingOpen && typeof document !== 'undefined' && createPortal(
        <BookingDrawer
          key={service.$id}
          provider={provider}
          service={service}
          specialists={specialists}
          lang={lang}
          open
          onClose={() => setBookingOpen(false)}
        />,
        document.body,
      )}
    </>
  );
}
