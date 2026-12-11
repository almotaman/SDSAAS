import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms of Service — Zahya (zahya.tech)',
  description: 'Terms of Service for Zahya multi-tenant booking platform and messaging automations.',
};

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[#f5f2ee] px-4 py-12 text-[#1c1917] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6 rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-500">Zahya · زاهية</p>
            <h1 className="mt-1 font-display text-3xl font-bold">Terms of Service</h1>
          </div>
          <Link
            href="/"
            className="rounded-full border border-stone-300 px-4 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
          >
            Back to Zahya
          </Link>
        </div>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">1. Service Scope</h2>
          <p>
            Zahya (<code>zahya.tech</code> / Meta App <strong>zahya booking auto</strong>) provides independent
            service businesses with online appointment scheduling, deposit receipt verification, QR check-in
            passes, and optional automated booking workflows via Telegram, Instagram Messaging, and WhatsApp
            Business API.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">2. Business &amp; Customer Responsibilities</h2>
          <p>
            Connected businesses remain solely responsible for their service descriptions, pricing, deposits,
            refunds, and compliance with applicable laws and Meta Platform Policies. Automated DM and WhatsApp
            replies operate strictly within customer-initiated 24-hour messaging windows or explicit opt-ins.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">3. Disconnection &amp; Support</h2>
          <p>
            Businesses may disconnect Instagram, WhatsApp, or Telegram integrations at any time from their Zahya
            dashboard. For questions or support, contact{' '}
            <a href="mailto:support@zahya.tech" className="font-semibold underline">
              support@zahya.tech
            </a>
            . See also our{' '}
            <Link href="/privacy" className="font-semibold underline">
              Privacy Policy &amp; Data Deletion
            </Link>
            .
          </p>
        </section>

        <section dir="rtl" className="space-y-2 border-t border-stone-200 pt-5 text-sm leading-6 text-stone-700">
          <h2 className="text-base font-bold text-stone-900">شروط الخدمة — زاهية</h2>
          <p>
            توفر منصة زاهية (<code>zahya.tech</code>) أدوات حجز المواعيد وإصدار تذاكر QR والتحقق من إيصالات
            العربون والردود الآلية لرسائل إنستجرام وواتساب وتيليجرام لأصحاب الأنشطة التجارية. يمكن لصاحب النشاط
            فصل أي قناة أو طلب الدعم عبر{' '}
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
