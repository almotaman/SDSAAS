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
      <section className="rounded-3xl bg-white p-10 text-center shadow">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-rose-700">Zahya</p>
        <h1 className="mt-3 font-display text-3xl">Invalid Booking Pass</h1>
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
        <article className="w-full max-w-md overflow-hidden rounded-[2rem] border border-[#e7d8c6] bg-white shadow-xl">
          <header className="bg-[#271d1a] p-7 text-center text-white">
            <p className="text-xs font-semibold uppercase tracking-[.25em] text-[#e8cda9]">Zahya · تذكرة الحجز · Booking Pass</p>
            <h1 className="mt-3 font-display text-3xl">{provider.name}</h1>
          </header>
          <section className="p-6 text-center">
            <span className={`inline-flex rounded-full px-4 py-2 text-xs font-bold ${
              checkedIn
                ? 'bg-stone-200 text-stone-800'
                : isPending
                  ? 'bg-amber-100 text-amber-900'
                  : isConfirmed
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-rose-100 text-rose-900'
            }`}>
              {checkedIn
                ? 'تم الدخول · Already Checked In'
                : isPending
                  ? 'في انتظار تأكيد المتجر · Waiting Confirmation'
                  : isConfirmed
                    ? 'تذكرة صالحة للدخول · Valid Single-Use Pass'
                    : 'غير متاح · Not Active'}
            </span>
            {checkedIn && <p className="mt-2 text-xs text-stone-500">Used {booking.qrUsedAt ? new Date(booking.qrUsedAt).toLocaleString() : 'already'}</p>}
            {isPending && (
              <p className="mt-2 text-xs text-amber-800">
                الكود ده هيتفعّل أول ما المتجر يأكد الحجز. / Active as soon as the business confirms your booking.
              </p>
            )}
            <dl className="mt-6 grid grid-cols-2 gap-4 text-left">
              <div><dt className="text-xs text-stone-500">العميل · Client</dt><dd className="font-semibold">{booking.clientName}</dd></div>
              <div><dt className="text-xs text-stone-500">الخدمة · Service</dt><dd className="font-semibold">{serviceName}</dd></div>
              <div><dt className="text-xs text-stone-500">التاريخ · Date</dt><dd className="font-semibold">{booking.bookingDate}</dd></div>
              <div><dt className="text-xs text-stone-500">الوقت · Time</dt><dd className="font-semibold">{booking.startTime}–{booking.endTime}</dd></div>
            </dl>
            <div className="mt-6 inline-block rounded-2xl border border-stone-100 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code for this booking pass" width="240" height="240" />
              <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-stone-500">كود الدخول · Pass code</p>
              <p className="break-all font-mono text-xs">{token}</p>
            </div>
            {isConfirmed && !checkedIn && <StaffRedeem providerId={booking.providerId} token={token} />}
          </section>
        </article>
      </main>
    </PassLiveTransition>
  );
}
