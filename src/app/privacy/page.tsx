import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy & Data Deletion — Zahya (zahya.tech)',
  description: 'Privacy Policy and User Data Deletion instructions for Zahya (Meta App: zahya booking auto), Instagram DM, and WhatsApp Business automation.',
};

export default async function PrivacyPolicyPage({
  searchParams,
}: {
  searchParams?: Promise<{ deletion_code?: string }>;
}) {
  const resolved = searchParams ? await searchParams : {};
  const deletionCode = typeof resolved?.deletion_code === 'string'
    ? resolved.deletion_code.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)
    : '';

  return (
    <main className="min-h-screen bg-[#f5f2ee] px-4 py-12 text-[#1c1917] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6 rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-500">Zahya · زاهية</p>
            <h1 className="mt-1 font-display text-3xl font-bold">Privacy Policy &amp; Data Deletion</h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/terms"
              className="rounded-full border border-stone-300 px-4 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Terms
            </Link>
            <Link
              href="/"
              className="rounded-full border border-stone-300 px-4 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Back to Zahya
            </Link>
          </div>
        </div>

        {deletionCode && (
          <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
            <p className="font-bold">Data Deletion Request Completed</p>
            <p className="mt-1 text-xs">
              Confirmation code: <code className="font-mono font-bold">{deletionCode}</code>. Any linked
              Instagram tokens and temporary messaging session records for that account have been cleared.
            </p>
          </div>
        )}

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">1. Information We Collect</h2>
          <p>
            When customers book appointments through Zahya storefronts, Telegram bots, Instagram Direct Messages,
            or WhatsApp Business accounts connected via Zahya (<code>https://www.zahya.tech</code> / Meta App{' '}
            <strong>zahya booking auto</strong>), we collect only the details submitted during booking:
            customer name, contact phone number, selected service, appointment date and time, optional home
            address, and optional deposit transfer screenshot for verification.
          </p>
          <p>
            For business owners connecting their Instagram Professional account via Meta Login, we store only the
            connected Instagram Account ID, username, and scoped access token required to receive Direct Messages
            and send booking confirmations on that business&apos;s behalf.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">2. How Data Is Used</h2>
          <p>
            Customer and business messaging data is used strictly to present open booking slots, record
            appointments, verify deposit receipts, deliver QR check-in passes, and pause automated replies when
            a human staff member steps in. We never sell user data, share DMs across unrelated businesses, or
            use messaging content for advertising.
          </p>
        </section>

        <section id="data-deletion" className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">3. User Data Deletion Instructions</h2>
          <p>
            Temporary messaging session states expire automatically after 24 hours. To remove your connected
            account or request full data deletion from <strong>zahya booking auto</strong> / Zahya:
          </p>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              <strong>In Zahya Dashboard:</strong> Log into{' '}
              <Link href="/admin" className="font-semibold underline">
                /admin
              </Link>{' '}
              → <strong>Shop &amp; Pay</strong> → click <strong>Disconnect</strong> on Instagram DM Auto-Booking
              to wipe your stored access token immediately.
            </li>
            <li>
              <strong>In Facebook / Instagram Settings:</strong> Open Facebook Settings &amp; Privacy → Settings →{' '}
              <strong>Business Integrations</strong> (or Instagram → Apps and Websites) → select{' '}
              <strong>zahya booking auto</strong> and click <strong>Remove</strong> (or trigger data deletion,
              handled automatically via <code>https://www.zahya.tech/api/meta/data-deletion</code>).
            </li>
            <li>
              <strong>By Email:</strong> Send your business name or Instagram username to{' '}
              <a href="mailto:support@zahya.tech" className="font-semibold underline">
                support@zahya.tech
              </a>{' '}
              and we will purge your records within 48 hours.
            </li>
          </ol>
        </section>

        <section dir="rtl" className="space-y-2 border-t border-stone-200 pt-5 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">سياسة الخصوصية وحذف البيانات</h2>
          <p>
            تقوم منصة زاهية (<code>zahya.tech</code> / تطبيق Meta: <strong>zahya booking auto</strong>) بمعالجة
            بيانات الحجز التي يقدمها العميل فقط لتأكيد المواعيد، التحقق من إيصالات العربون، وإرسال تذاكر QR عبر
            الموقع أو إنستجرام أو واتساب أو تيليجرام. لا نبيع أو نشارك بياناتك نهائياً.
          </p>
          <p>
            لحذف بياناتك أو فصل حساب إنستجرام: اضغط <strong>فصل الحساب (Disconnect)</strong> من لوحة التحكم في{' '}
            <code>/admin</code>، أو قم بإزالة التطبيق من إعدادات فيسبوك / إنستجرام، أو تواصل عبر{' '}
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
