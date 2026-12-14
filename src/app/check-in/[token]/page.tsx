import QRCode from 'qrcode';
import { Query, type Models } from 'node-appwrite';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import type { Booking, Provider, Service } from '@/types/booking';
import StaffRedeem from './staff-redeem';
import PassLiveTransition from './pass-live-transition';

export const dynamic = 'force-dynamic';

function InvalidPass() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f2ec] p-5">
      <section className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
        <p className="text-xs font-medium text-[#8b1e2b]">Zahya</p>
        <h1 className="mt-2 font-display text-3xl font-medium">Invalid booking pass</h1>
        <p className="mt-2 text-sm text-stone-600">This pass could not be found. Please contact the studio.</p>
      </section>
    </main>
  );
}

export default async function BookingPassPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const app = getAppwriteServerServices();
  const found = await app.tablesDB.listRows<Booking & Models.Row>(app.databaseId, 'bookings', [Query.equal('qrToken', token), Query.limit(1)]);
  const booking = found.rows[0];
  if (!booking) return <InvalidPass />;

  const [provider, service] = await Promise.all([
    app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', booking.providerId),
    app.tablesDB.getRow<Service & Models.Row>(app.databaseId, 'services', booking.serviceId).catch(() => null),
  ]);
  const parsed = parseBookingNotes(booking.notes, service ? [service] : [], booking.serviceId);
  const serviceName = parsed.serviceNames.join(' + ') || service?.title || 'Booking';
  const checkedIn = booking.qrStatus === 'used' || booking.bookingStatus === 'checked_in';
  const isConfirmed = booking.bookingStatus === 'confirmed';
  const isPending = booking.bookingStatus === 'pending';
  const passUrl = `https://www.zahya.tech/check-in/${encodeURIComponent(token)}`;
  const qr = await QRCode.toDataURL(passUrl, { width: 280, margin: 2, color: { dark: '#201916', light: '#ffffff' } });

  return (
    <PassLiveTransition token={token} studioName={provider.name} clientName={booking.clientName} serviceName={serviceName} initialStatus={checkedIn ? 'used' : booking.qrStatus} initialUsedAt={booking.qrUsedAt}>
      <main className="grid min-h-screen place-items-center bg-[#f7f2ec] p-5">
        <article className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
          <header className="bg-[#271d1a] p-7 text-center text-white">
            <p className="text-xs font-medium text-[#e8cda9]">Zahya · تذكرة الحجز · Booking pass</p>
            <h1 className="mt-2 font-display text-3xl font-medium">{provider.name}</h1>
          </header>
          <section className="p-6 text-center">
            <span className={`inline-flex rounded-lg px-3.5 py-2 text-xs font-medium ${
              checkedIn
                ? 'bg-stone-100 text-stone-800'
                : isPending
                  ? 'bg-amber-50 text-amber-900 border border-amber-200/70'
                  : isConfirmed
                    ? 'bg-emerald-50 text-emerald-900 border border-emerald-200/70'
                    : 'bg-rose-50 text-rose-900 border border-rose-200/70'
            }`}>
              {checkedIn
                ? 'تم الدخول · Already checked in'
                : isPending
                  ? 'في انتظار تأكيد المتجر · Waiting confirmation'
                  : isConfirmed
                    ? 'تذكرة صالحة للدخول · Valid single-use pass'
                    : 'غير متاح · Not active'}
            </span>
            {checkedIn && <p className="mt-2 text-xs tabular-nums text-stone-500">Used {booking.qrUsedAt ? new Date(booking.qrUsedAt).toLocaleString() : 'already'}</p>}
            {isPending && (
              <p className="mt-2 text-xs text-amber-800">
                الكود ده هيتفعّل أول ما المتجر يأكد الحجز · Active as soon as the business confirms your booking
              </p>
            )}
            <dl className="mt-6 grid grid-cols-2 gap-4 text-start">
              <div><dt className="text-xs text-stone-500">العميل · Client</dt><dd className="font-medium">{booking.clientName}</dd></div>
              <div><dt className="text-xs text-stone-500">الخدمة · Service</dt><dd className="font-medium">{serviceName}</dd></div>
              <div><dt className="text-xs text-stone-500">التاريخ · Date</dt><dd className="font-medium tabular-nums" dir="ltr">{booking.bookingDate}</dd></div>
              <div><dt className="text-xs text-stone-500">الوقت · Time</dt><dd className="font-medium tabular-nums" dir="ltr">{booking.startTime}–{booking.endTime}</dd></div>
            </dl>
            <div className="mt-6 inline-block rounded-xl border border-stone-200 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code for this booking pass" width="240" height="240" />
              <p className="mt-2 text-xs font-medium text-stone-500">كود الدخول · Pass code</p>
              <p className="break-all font-mono text-xs tabular-nums" dir="ltr">{token}</p>
            </div>
            {isConfirmed && !checkedIn && <StaffRedeem providerId={booking.providerId} token={token} />}
          </section>
        </article>
      </main>
    </PassLiveTransition>
  );
}
