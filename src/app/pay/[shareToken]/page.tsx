import QRCode from 'qrcode';
import { Query, type Models } from 'node-appwrite';
import PayLinkClient from '@/components/PayLinkClient';
import { resolveReceiptCurrency } from '@/lib/adminReceipts';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { parseBookingNotes } from '@/lib/multiServiceBooking';
import { sanitizePaymentShareToken } from '@/lib/paymentShare';
import { sanitizePublicProvider } from '@/lib/providerPublic';
import type { Booking, Provider, Service } from '@/types/booking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function InvalidPayLink() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f2ec] p-5 text-center">
      <section className="w-full max-w-md rounded-[2rem] border border-stone-200 bg-white p-8 shadow-lg">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-700">Zahya · زاهية</p>
        <h1 className="mt-3 font-display text-2xl font-bold text-stone-900">
          رابط الدفع غير صالح · Payment Link Not Found
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          تأكد من نسخ الرابط بالكامل أو اطلب رابطاً جديداً من صاحب الحجز.
          <br />
          Double-check the payment URL or ask for an updated link.
        </p>
        <a
          href="/"
          className="mt-6 inline-flex rounded-full bg-stone-900 px-5 py-2.5 text-xs font-bold text-white"
        >
          العودة للرئيسية · Back to Zahya
        </a>
      </section>
    </main>
  );
}

export default async function PaySharePage({
  params,
}: {
  params: Promise<{ shareToken: string }>;
}) {
  const { shareToken: rawToken } = await params;
  const shareToken = sanitizePaymentShareToken(rawToken);
  if (!shareToken) return <InvalidPayLink />;

  const { tablesDB, databaseId } = getAppwriteServerServices();
  const found = await tablesDB
    .listRows<Booking & Models.Row>(databaseId, 'bookings', [
      Query.equal('paymentShareToken', shareToken),
      Query.limit(1),
    ])
    .catch(() => null);
  const booking = found?.rows[0];
  if (!booking) return <InvalidPayLink />;

  const provider = await tablesDB
    .getRow<Provider & Models.Row>(databaseId, 'providers', booking.providerId)
    .catch(() => null);
  if (!provider) return <InvalidPayLink />;

  const services = await listAllRows<Service & Models.Row>(tablesDB, databaseId, 'services', [
    Query.equal('providerId', provider.$id),
  ]);
  const parsed = parseBookingNotes(booking.notes, services, booking.serviceId);
  const currency = resolveReceiptCurrency(booking, services, provider);
  const serviceTitle = parsed.serviceNames.join(' + ') || 'Booking';
  const publicProvider = sanitizePublicProvider(provider);

  const isConfirmed =
    booking.bookingStatus === 'confirmed' || booking.bookingStatus === 'checked_in';
  const isClosed =
    booking.bookingStatus === 'cancelled' || booking.bookingStatus === 'expired';
  const isPaid = booking.depositStatus === 'verified' || isConfirmed;

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') || 'https://www.zahya.tech';

  let qrPassUrl: string | undefined;
  let qrDataUrl: string | undefined;
  if (isConfirmed && booking.qrToken) {
    qrPassUrl = `${origin}/check-in/${encodeURIComponent(booking.qrToken)}`;
    qrDataUrl = await QRCode.toDataURL(qrPassUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#201916', light: '#ffffff' },
    });
  }

  return (
    <PayLinkClient
      initial={{
        shareToken,
        bookingId: booking.$id,
        clientName: booking.clientName,
        serviceTitle,
        bookingDate: booking.bookingDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        locationMode: booking.locationMode,
        totalPrice: booking.totalPrice,
        depositRequired: booking.depositRequired,
        currency,
        depositStatus: booking.depositStatus,
        bookingStatus: booking.bookingStatus,
        aiVerificationNote: booking.aiVerificationNote ?? '',
        hasReceipt: Boolean(booking.depositReceiptUrl),
        autoApproveDeposits: provider.autoApproveDeposits !== false,
        canUpload: !isPaid && !isClosed && booking.depositRequired > 0,
        provider: {
          name: publicProvider.name,
          slug: publicProvider.slug,
          logoUrl: publicProvider.logoUrl ?? '',
          accentColor: publicProvider.accentColor || '#8b5e68',
          instapayHandle: publicProvider.instapayHandle ?? '',
          vodafoneCashNumber: publicProvider.vodafoneCashNumber ?? '',
          bankakAccount: publicProvider.bankakAccount ?? '',
          whatsappNumber: publicProvider.whatsappNumber ?? '',
        },
        ...(qrPassUrl ? { qrPassUrl } : {}),
        ...(qrDataUrl ? { qrDataUrl } : {}),
      }}
    />
  );
}
