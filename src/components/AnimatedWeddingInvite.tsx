'use client';

import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  MapPin,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useZahyaLiveSync } from '@/lib/liveSync';
import {
  WEDDING_STAGES,
  type WeddingCalendarEvent,
  type WeddingInviteConfig,
  type WeddingInviteTemplate,
} from '@/lib/wedding';
import { readSavedUiLang, saveUiLang, type UiLang } from '@/lib/storefrontI18n';

export interface InviteWishSummary {
  $id: string;
  guestName: string;
  attendance: 'yes' | 'no' | 'maybe';
  wishes: string;
  createdAt: string;
}

export interface PublicInviteData {
  slug: string;
  active: boolean;
  expired: boolean;
  inviteExpiresAt: string;
  brideName: string;
  groomName: string;
  weddingDate: string;
  city: string;
  inviteConfig: WeddingInviteConfig;
  events: WeddingCalendarEvent[];
  rsvpStats: {
    totalResponses: number;
    attendingGuests: number;
  };
  wishes: InviteWishSummary[];
}

const TEMPLATE_STYLES: Record<
  WeddingInviteTemplate,
  {
    pageBg: string;
    cardBg: string;
    sealBg: string;
    accentText: string;
    pillBg: string;
    btnBg: string;
    border: string;
    particles: string[];
  }
> = {
  'royal-gold': {
    pageBg: 'bg-gradient-to-b from-[#fdf8ef] via-[#f9edd6] to-[#f4e4c1]',
    cardBg: 'bg-white/95',
    sealBg: 'bg-gradient-to-br from-[#b8860b] to-[#8a6104]',
    accentText: 'text-[#8a6104]',
    pillBg: 'bg-[#fcf3dc] text-[#7a5403] border-[#e8cf91]',
    btnBg: 'bg-[#8a6104] hover:bg-[#704e03]',
    border: 'border-[#e5cb8d]',
    particles: ['✨', '💛', '🌟', '🥂'],
  },
  'velvet-rose': {
    pageBg: 'bg-gradient-to-b from-[#fff5f7] via-[#fde8ee] to-[#fad7e2]',
    cardBg: 'bg-white/95',
    sealBg: 'bg-gradient-to-br from-[#9d4d63] to-[#742f43]',
    accentText: 'text-[#8c364f]',
    pillBg: 'bg-rose-50 text-rose-900 border-rose-200',
    btnBg: 'bg-[#8c364f] hover:bg-[#72293e]',
    border: 'border-rose-200',
    particles: ['🌸', '🌹', '🤍', '✨'],
  },
  'pearl-modern': {
    pageBg: 'bg-gradient-to-b from-[#f8fafc] via-[#f1f5f9] to-[#e2e8f0]',
    cardBg: 'bg-white/95',
    sealBg: 'bg-gradient-to-br from-[#27323f] to-[#111827]',
    accentText: 'text-slate-800',
    pillBg: 'bg-slate-100 text-slate-800 border-slate-200',
    btnBg: 'bg-slate-900 hover:bg-slate-800',
    border: 'border-slate-200',
    particles: ['🤍', '✨', '🕊️', '💍'],
  },
  'sudan-heritage': {
    pageBg: 'bg-gradient-to-b from-[#fef4f2] via-[#fbe4de] to-[#f7d8ce]',
    cardBg: 'bg-white/95',
    sealBg: 'bg-gradient-to-br from-[#8b1e2b] to-[#63111c]',
    accentText: 'text-[#8b1e2b]',
    pillBg: 'bg-[#fdf0ed] text-[#7a1924] border-[#e7b4a8]',
    btnBg: 'bg-[#8b1e2b] hover:bg-[#6e1520]',
    border: 'border-[#e4b3a5]',
    particles: ['❤️', '✨', '🌺', '👑'],
  },
};

function computeCountdownParts(dateStr: string) {
  const targetMs = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? Date.parse(`${dateStr}T19:00:00Z`)
    : NaN;
  if (!Number.isFinite(targetMs)) {
    return { days: 0, hours: 0, mins: 0, secs: 0 };
  }
  const diff = Math.max(0, targetMs - Date.now());
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  const secs = Math.floor((diff % 60_000) / 1000);
  return { days, hours, mins, secs };
}

export default function AnimatedWeddingInvite({ initial }: { initial: PublicInviteData }) {
  const [data, setData] = useState<PublicInviteData>(initial);
  const [lang, setLang] = useState<UiLang>(() => (typeof window !== 'undefined' ? readSavedUiLang() : 'ar'));
  const [opened, setOpened] = useState(false);
  const [countdown, setCountdown] = useState(() => computeCountdownParts(initial.weddingDate));

  // RSVP state
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [attendance, setAttendance] = useState<'yes' | 'no' | 'maybe'>('yes');
  const [guestsCount, setGuestsCount] = useState(1);
  const [wishes, setWishes] = useState('');
  const [busy, setBusy] = useState(false);
  const [rsvpSuccess, setRsvpSuccess] = useState(false);
  const [rsvpError, setRsvpError] = useState('');

  const isAr = lang === 'ar';
  const theme = TEMPLATE_STYLES[data.inviteConfig.template] ?? TEMPLATE_STYLES['royal-gold'];

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown(computeCountdownParts(data.weddingDate));
    }, 1000);
    return () => window.clearInterval(id);
  }, [data.weddingDate]);

  const refreshInviteLive = useCallback(async () => {
    try {
      const response = await fetch(`/api/wedding/invites/${encodeURIComponent(data.slug)}/rsvp`, {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const fresh = (await response.json()) as Partial<PublicInviteData>;
      setData((prev) => ({
        ...prev,
        ...fresh,
        slug: prev.slug,
      }));
    } catch {
      // Keep current invite data if offline
    }
  }, [data.slug]);

  useZahyaLiveSync({
    tables: ['wedding_workspaces', 'wedding_rsvps'],
    onSync: () => {
      void refreshInviteLive();
    },
  });

  function toggleLang() {
    const next: UiLang = isAr ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  async function submitRsvp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setRsvpError('');
    setBusy(true);
    try {
      const response = await fetch(`/api/wedding/invites/${encodeURIComponent(data.slug)}/rsvp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guestName, guestPhone, attendance, guestsCount, wishes }),
      });
      const result = (await response.json()) as {
        error?: string;
        rsvp?: InviteWishSummary & { guestsCount: number };
      };
      if (!response.ok) {
        throw new Error(result.error ?? 'Could not save your RSVP.');
      }

      setRsvpSuccess(true);
      setData((prev) => ({
        ...prev,
        rsvpStats: {
          totalResponses: prev.rsvpStats.totalResponses + 1,
          attendingGuests:
            attendance === 'yes'
              ? prev.rsvpStats.attendingGuests + guestsCount
              : prev.rsvpStats.attendingGuests,
        },
        wishes:
          wishes.trim() && result.rsvp
            ? [result.rsvp, ...prev.wishes]
            : prev.wishes,
      }));
      setGuestName('');
      setGuestPhone('');
      setWishes('');
    } catch (err) {
      setRsvpError(err instanceof Error ? err.message : 'Could not send RSVP.');
    } finally {
      setBusy(false);
    }
  }

  if (!data.active || data.expired) {
    return (
      <main dir={isAr ? 'rtl' : 'ltr'} className={`grid min-h-screen place-items-center p-5 ${theme.pageBg}`}>
        <article className={`w-full max-w-md rounded-[2rem] border p-8 text-center shadow-xl ${theme.cardBg} ${theme.border}`}>
          <p className={`text-xs font-bold uppercase tracking-widest ${theme.accentText}`}>Zahya Weddings</p>
          <h1 className="mt-3 font-display text-2xl font-bold text-stone-900">
            {isAr ? 'انتهت صلاحية رابط الدعوة' : 'Invitation Link Expired'}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {isAr
              ? `انتهت فترة صلاحية دعوة ${data.brideName} و ${data.groomName} بتاريخ ${data.inviteExpiresAt ? new Date(data.inviteExpiresAt).toLocaleDateString('ar-EG') : ''}.`
              : `This E-Wedding Invite for ${data.brideName} & ${data.groomName} has reached its expiration date.`}
          </p>
          <a
            href="/wedding"
            className={`mt-6 inline-flex rounded-full px-5 py-2.5 text-xs font-bold text-white ${theme.btnBg}`}
          >
            {isAr ? 'صمّم دعوتك على زاهية' : 'Create Your Own on Zahya Weddings'}
          </a>
        </article>
      </main>
    );
  }

  const headline = isAr ? data.inviteConfig.headlineAr : data.inviteConfig.headlineEn;

  return (
    <main dir={isAr ? 'rtl' : 'ltr'} className={`relative min-h-screen overflow-hidden px-4 py-6 ${theme.pageBg}`}>
      {/* Subtle Ambient Animated Floating Petals / Sparkles */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden opacity-45">
        {theme.particles.map((glyph, idx) => (
          <span
            key={idx}
            className="absolute animate-bounce text-xl sm:text-2xl motion-reduce:animate-none"
            style={{
              left: `${12 + idx * 23}%`,
              top: `${8 + (idx % 2) * 14}%`,
              animationDuration: `${3.2 + idx * 0.7}s`,
            }}
          >
            {glyph}
          </span>
        ))}
      </div>

      {/* Top Language Pill */}
      <div className="relative z-20 mx-auto mb-4 flex max-w-xl items-center justify-between">
        <a href="/wedding" className={`text-xs font-bold ${theme.accentText} hover:underline`}>
          ✨ {isAr ? 'زاهية للأفراح' : 'Zahya Weddings'}
        </a>
        <button
          type="button"
          onClick={toggleLang}
          className="rounded-full border border-black/10 bg-white/80 px-3.5 py-1.5 text-xs font-bold text-stone-800 backdrop-blur transition hover:bg-white"
        >
          {isAr ? 'English' : 'العربية'}
        </button>
      </div>

      {/* Envelope Seal Reveal Gate OR Opened Invitation */}
      {!opened ? (
        <section className="relative z-10 mx-auto grid min-h-[78vh] max-w-lg place-items-center">
          <div
            onClick={() => setOpened(true)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setOpened(true); }}
            className={`group w-full cursor-pointer rounded-[2.4rem] border p-8 text-center shadow-2xl transition duration-500 hover:-translate-y-1 ${theme.cardBg} ${theme.border}`}
          >
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-stone-100/80 shadow-inner">
              <div
                className={`grid h-16 w-16 place-items-center rounded-full text-2xl text-white shadow-lg transition duration-300 group-hover:scale-110 ${theme.sealBg}`}
              >
                <Heart size={28} className="fill-white" />
              </div>
            </div>
            <p className={`mt-6 text-xs font-bold uppercase tracking-[0.25em] ${theme.accentText}`}>
              {isAr ? 'دعوة زفاف خاصة' : 'Wedding Invitation'}
            </p>
            <h1 className="mt-3 font-display text-3xl font-bold leading-snug text-stone-900 sm:text-4xl">
              {headline || `${data.brideName} & ${data.groomName}`}
            </h1>
            {data.weddingDate && (
              <p className="mt-2 text-sm font-semibold text-stone-600">
                📅 {data.weddingDate} {data.city ? `· ${data.city}` : ''}
              </p>
            )}
            <p className="mt-5 text-xs text-stone-500">
              {isAr ? 'اضغط على الظرف لفتح الدعوة المتحركة ✨' : 'Tap the wax seal to open your animated invite ✨'}
            </p>
            <span className={`mt-5 inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-sm font-bold text-white shadow-lg transition group-hover:scale-105 ${theme.btnBg}`}>
              <Sparkles size={16} />
              {isAr ? 'افتح الدعوة' : 'Open Invitation'}
            </span>
          </div>
        </section>
      ) : (
        <div className="relative z-10 mx-auto max-w-xl space-y-5 animate-[fade-in_450ms_ease-out]">
          {/* Hero Invite Card */}
          <article className={`overflow-hidden rounded-[2.4rem] border p-7 text-center shadow-2xl sm:p-10 ${theme.cardBg} ${theme.border}`}>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-bold ${theme.pillBg}`}>
              <Sparkles size={13} />
              {isAr ? 'يسعدنا حضوركم ومشاركتكم فرحتنا' : 'Together with our families'}
            </span>

            <h1 className="mt-4 font-display text-4xl font-bold leading-tight text-stone-900 sm:text-5xl">
              {headline}
            </h1>

            <p className="mt-4 whitespace-pre-line text-sm leading-7 text-stone-700">
              {data.inviteConfig.welcomeNote}
            </p>

            {/* Date / Time / Dress Code Badges */}
            <div className="mt-6 flex flex-wrap justify-center gap-2.5 text-xs font-bold text-stone-800">
              {data.weddingDate && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3.5 py-2">
                  <Calendar size={14} className={theme.accentText} /> {data.weddingDate}
                </span>
              )}
              {data.inviteConfig.ceremonyTime && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3.5 py-2">
                  <Clock size={14} className={theme.accentText} /> {data.inviteConfig.ceremonyTime}
                </span>
              )}
              {data.inviteConfig.dressCode && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3.5 py-2">
                  ✨ {data.inviteConfig.dressCode}
                </span>
              )}
            </div>

            {/* Live Countdown */}
            {data.inviteConfig.showCountdown && data.weddingDate && (
              <div className="mt-7 grid grid-cols-4 gap-2">
                {[
                  { label: isAr ? 'يوم' : 'Days', value: countdown.days },
                  { label: isAr ? 'ساعة' : 'Hours', value: countdown.hours },
                  { label: isAr ? 'دقيقة' : 'Mins', value: countdown.mins },
                  { label: isAr ? 'ثانية' : 'Secs', value: countdown.secs },
                ].map((unit) => (
                  <div key={unit.label} className={`rounded-2xl border p-3 ${theme.pillBg}`}>
                    <p className="font-display text-2xl font-extrabold sm:text-3xl">{unit.value}</p>
                    <p className="mt-0.5 text-[10px] font-bold uppercase opacity-75">{unit.label}</p>
                  </div>
                ))}
              </div>
            )}
          </article>

          {/* Venue & Map Card */}
          {data.inviteConfig.showMap && (data.inviteConfig.venueName || data.inviteConfig.venueAddress || data.inviteConfig.venueMapsUrl) && (
            <section className={`rounded-[2rem] border p-6 shadow-lg ${theme.cardBg} ${theme.border}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className={`text-xs font-bold uppercase tracking-wider ${theme.accentText}`}>
                    <MapPin size={13} className="mx-1 inline" />
                    {isAr ? 'مكان الحفل' : 'Venue & Directions'}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-stone-900">
                    {data.inviteConfig.venueName || data.city}
                  </h2>
                  {data.inviteConfig.venueAddress && (
                    <p className="mt-1 text-sm text-stone-600">{data.inviteConfig.venueAddress}</p>
                  )}
                </div>
                {data.inviteConfig.venueMapsUrl && (
                  <a
                    href={data.inviteConfig.venueMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold text-white shadow-sm ${theme.btnBg}`}
                  >
                    {isAr ? 'خرائط جوجل' : 'Open Map'}
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
              {data.inviteConfig.giftNote && (
                <p className="mt-4 rounded-2xl bg-stone-50 p-3.5 text-xs leading-6 text-stone-600">
                  💝 {data.inviteConfig.giftNote}
                </p>
              )}
            </section>
          )}

          {/* Ceremony Schedule Events */}
          {data.events.length > 0 && (
            <section className={`rounded-[2rem] border p-6 shadow-lg ${theme.cardBg} ${theme.border}`}>
              <h2 className="font-display text-2xl font-bold text-stone-900">
                {isAr ? '🗓️ برنامج الفرح والمواعيد' : '🗓️ Wedding Schedule'}
              </h2>
              <div className="mt-4 space-y-2.5">
                {data.events.map((ev) => {
                  const stage = WEDDING_STAGES.find((s) => s.key === ev.stage);
                  return (
                    <div key={ev.id} className="flex items-center justify-between gap-3 rounded-2xl bg-stone-50 p-3.5">
                      <div>
                        <p className="text-sm font-bold text-stone-900">
                          {stage?.emoji ?? '✨'} {isAr ? ev.titleAr : ev.titleEn}
                        </p>
                        {ev.location && <p className="text-xs text-stone-500">{ev.location}</p>}
                      </div>
                      <span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-stone-700 ring-1 ring-stone-200">
                        {ev.date} · {ev.time}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Live RSVP Form */}
          {data.inviteConfig.showRsvp && (
            <section className={`rounded-[2rem] border p-6 shadow-lg ${theme.cardBg} ${theme.border}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-bold text-stone-900">
                  {isAr ? '💌 تأكيد الحضور والتهنئة (RSVP)' : '💌 Confirm Attendance & Wishes'}
                </h2>
                <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold ${theme.pillBg}`}>
                  <Users size={13} />
                  {isAr ? `${data.rsvpStats.attendingGuests} ضيف مؤكد` : `${data.rsvpStats.attendingGuests} attending`}
                </span>
              </div>

              {rsvpSuccess && (
                <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center text-emerald-950">
                  <CheckCircle2 size={24} className="mx-auto text-emerald-600" />
                  <p className="mt-1 text-sm font-bold">
                    {isAr ? 'وصلت رسالتك وتأكيدك للعروسين بكل حب! 🎉' : 'Your RSVP & wishes were sent! 🎉'}
                  </p>
                </div>
              )}

              <form onSubmit={submitRsvp} className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    required
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={isAr ? 'الاسم الكريم *' : 'Your Full Name *'}
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm outline-none focus:border-stone-900 focus:bg-white"
                  />
                  <input
                    type="tel"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder={isAr ? 'رقم الهاتف (اختياري)' : 'Phone (optional)'}
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm outline-none focus:border-stone-900 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['yes', isAr ? 'سأحضر 🎉' : 'Attending 🎉'],
                      ['maybe', isAr ? 'ربما 🤔' : 'Maybe 🤔'],
                      ['no', isAr ? 'أعتذر 💐' : 'Cannot Make It'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAttendance(val)}
                      className={`rounded-2xl border py-2.5 text-xs font-bold transition ${
                        attendance === val
                          ? `${theme.btnBg} border-transparent text-white shadow-sm`
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {attendance !== 'no' && (
                  <div className="flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-bold text-stone-700">
                    <span>{isAr ? 'عدد الحضور (شاملك):' : 'Number of Guests:'}</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setGuestsCount((c) => Math.max(1, c - 1))}
                        className="grid h-7 w-7 place-items-center rounded-full bg-white shadow-sm"
                      >
                        -
                      </button>
                      <span className="text-sm">{guestsCount}</span>
                      <button
                        type="button"
                        onClick={() => setGuestsCount((c) => Math.min(15, c + 1))}
                        className="grid h-7 w-7 place-items-center rounded-full bg-white shadow-sm"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}

                <textarea
                  rows={2}
                  value={wishes}
                  onChange={(e) => setWishes(e.target.value)}
                  placeholder={isAr ? 'اكتب كلمة تهنئة جميلة للعروسين...' : 'Leave a heartfelt wish for the couple...'}
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm outline-none focus:border-stone-900 focus:bg-white"
                />

                {rsvpError && <p className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-900">{rsvpError}</p>}

                <button
                  type="submit"
                  disabled={busy}
                  className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold text-white shadow-md transition disabled:opacity-50 ${theme.btnBg}`}
                >
                  <Send size={15} />
                  {busy ? (isAr ? 'جاري الإرسال…' : 'Sending…') : isAr ? 'إرسال التأكيد والتهنئة' : 'Send RSVP & Wishes'}
                </button>
              </form>

              {data.wishes.length > 0 && (
                <div className="mt-6 space-y-2.5 border-t border-stone-100 pt-5">
                  <p className="text-xs font-bold text-stone-500">
                    {isAr ? 'أجمل التهاني من الضيوف:' : 'Warm wishes from guests:'}
                  </p>
                  {data.wishes.map((w) => (
                    <div key={w.$id} className="rounded-2xl bg-stone-50 p-3.5 text-sm">
                      <p className="font-bold text-stone-900">{w.guestName}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-stone-600">{w.wishes}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <p className="pb-6 text-center text-xs text-stone-500">
            <a href="/wedding" className="font-bold hover:underline">
              {isAr ? 'صُمّمت بكل حب على منصة زاهية للأفراح · wedding.zahya.tech' : 'Crafted on Zahya Weddings · wedding.zahya.tech'}
            </a>
          </p>
        </div>
      )}
    </main>
  );
}
