import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy — Zahya (zahya.tech)',
  description: 'Privacy Policy and Data Deletion information for Zahya booking platform, Instagram DM, and WhatsApp Business automation.',
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#f5f2ee] px-4 py-12 text-[#1c1917] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6 rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-500">Zahya · زاهية</p>
            <h1 className="mt-1 font-display text-3xl font-bold">Privacy Policy & Data Deletion</h1>
          </div>
          <Link
            href="/"
            className="rounded-full border border-stone-300 px-4 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
          >
            Back to Zahya
          </Link>
        </div>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">1. Information We Collect</h2>
          <p>
            When customers book appointments through Zahya storefronts, Telegram bots, Instagram Direct Messages,
            or WhatsApp Business accounts connected to Zahya (<code>https://www.zahya.tech</code>), we process
            only the booking information submitted during that conversation: customer name, phone number,
            selected service, appointment date and time, optional home visit address, and optional deposit
            transfer receipt images uploaded for verification.
          </p>
          <p>
            For connected business owners using Facebook Login, Instagram Messaging, or WhatsApp Business API,
            we store the business identifier (Instagram Account ID or WhatsApp Phone Number ID) and scoped API
            credentials strictly to reply to incoming customer messages and synchronize bookings for that business.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">2. How Data Is Used</h2>
          <p>
            Customer and business messaging data is used exclusively to schedule appointments, verify deposit
            receipts, issue QR check-in passes, and hand off support conversations to the business owner or staff.
            We never sell user data or share conversation data with third parties for advertising.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">3. Data Retention & Deletion Requests</h2>
          <p>
            Temporary messaging session states expire automatically within 24 hours. Business owners can
            disconnect their Instagram or WhatsApp accounts at any time from their Zahya dashboard, which
            immediately clears stored access tokens.
          </p>
          <p>
            To request deletion of your booking history or messaging data, email{' '}
            <a href="mailto:support@zahya.tech" className="font-semibold underline">
              support@zahya.tech
            </a>{' '}
            or message the connected business directly. Deletion requests are processed promptly.
          </p>
        </section>

        <section dir="rtl" className="space-y-2 border-t border-stone-200 pt-5 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">سياسة الخصوصية وحذف البيانات</h2>
          <p>
            تقوم منصة زاهية (<code>zahya.tech</code>) بمعالجة بيانات الحجز التي يقدمها العميل فقط لإتمام حجوزات
            المواعيد، التحقق من إيصالات العربون، وإرسال تذاكر الدخول (QR) عبر الموقع أو تيليجرام أو رسائل
            إنستجرام وواتساب للأعمال. لا نبيع أو نشارك بياناتك مع أي جهات إعلانية، ويمكن لصاحب النشاط فصل
            الحساب في أي وقت كما يمكنك طلب حذف بياناتك عبر البريد{' '}
            <a href="mailto:support@zahya.tech" className="font-semibold underline">
              support@zahya.tech
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
