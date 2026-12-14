'use client';

import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gift,
  Heart,
  MailOpen,
  MapPin,
  Send,
  Shirt,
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
    innerFrame: string;
  }
> = {
  'royal-gold': {
    pageBg: 'bg-[#f8f3e8]',
    cardBg: 'bg-[#fffdf9]',
    sealBg: 'bg-[#8a6104]',
    accentText: 'text-[#8a6104]',
    pillBg: 'bg-[#fbf4e1] text-[#6d4b02] border-[#e5cb8d]',
    btnBg: 'bg-[#8a6104] hover:bg-[#704e03]',
    border: 'border-[#dfd0a8]',
    innerFrame: 'ring-1 ring-inset ring-[#e9dec2]',
  },
  'velvet-rose': {
    pageBg: 'bg-[#fbf2f4]',
    cardBg: 'bg-white',
    sealBg: 'bg-[#8c364f]',
    accentText: 'text-[#8c364f]',
    pillBg: 'bg-rose-50/80 text-[#72293e] border-rose-200',
    btnBg: 'bg-[#8c364f] hover:bg-[#72293e]',
    border: 'border-rose-200/90',
    innerFrame: 'ring-1 ring-inset ring-rose-100',
  },
  'pearl-modern': {
    pageBg: 'bg-[#f5f6f8]',
    cardBg: 'bg-white',
    sealBg: 'bg-slate-900',
    accentText: 'text-slate-800',
    pillBg: 'bg-slate-100 text-slate-800 border-slate-200',
    btnBg: 'bg-slate-900 hover:bg-slate-800',
    border: 'border-slate-200',
    innerFrame: 'ring-1 ring-inset ring-slate-100',
  },
  'sudan-heritage': {
    pageBg: 'bg-[#faf1ee]',
    cardBg: 'bg-[#fffdfc]',
    sealBg: 'bg-[#8b1e2b]',
    accentText: 'text-[#8b1e2b]',
    pillBg: 'bg-[#fdf1ee] text-[#7a1924] border-[#e4b3a5]',
    btnBg: 'bg-[#8b1e2b] hover:bg-[#6e1520]',
    border: 'border-[#dfbdb4]',
    innerFrame: 'ring-1 ring-inset ring-[#edd5ce]',
  },
};

function computeCountdownParts(dateStr: string) {
  if (!dateStr) return { days: 0, hours: 0, mins: 0, secs: 0 };
  const target = new Date(`${dateStr}T18:00:00`).getTime();
  const diff = Math.max(0, target - Date.now());
  return {
    days: Math.floor(diff / (1000 * 60 * 60 * 24)),
    hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
    mins: Math.floor((diff / (1000 * 60)) % 60),
    secs: Math.floor((diff / 1000) % 60),
  };
}

export default function AnimatedWeddingInvite({ initialData }: { initialData: PublicInviteData }) {
  const [data, setData] = useState<PublicInviteData>(initialData);
  const [lang, setLang] = useState<UiLang>('ar');
  const [opened, setOpened] = useState(false);
  const [countdown, setCountdown] = useState(() => computeCountdownParts(initialData.weddingDate));

  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [attendance, setAttendance] = useState<'yes' | 'no' | 'maybe'>('yes');
  const [guestsCount, setGuestsCount] = useState(1);
  const [wishes, setWishes] = useState('');
  const [busy, setBusy] = useState(false);
  const [rsvpError, setRsvpError] = useState('');
  const [rsvpSuccess, setRsvpSuccess] = useState(false);

  const isAr = lang === 'ar';
  const theme = TEMPLATE_STYLES[data.inviteConfig.template] ?? TEMPLATE_STYLES['sudan-heritage'];

  useEffect(() => {
    setLang(readSavedUiLang());
  }, []);

  useEffect(() => {
    if (!data.weddingDate || !data.inviteConfig.showCountdown) return;
    const timer = window.setInterval(() => {
      setCountdown(computeCountdownParts(data.weddingDate));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [data.weddingDate, data.inviteConfig.showCountdown]);

  const reloadInvite = useCallback(async () => {
    try {
      const res = await fetch(`/api/wedding/invite/${encodeURIComponent(data.slug)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const next = (await res.json()) as { invite?: PublicInviteData };
      if (next.invite) setData(next.invite);
    } catch {
      // keep existing state on transient error
    }
  }, [data.slug]);

  useZahyaLiveSync({
    tables: ['wedding_workspaces', 'wedding_rsvps'],
    onSync: () => {
      void reloadInvite();
    },
  });

  function toggleLang() {
    const next: UiLang = isAr ? 'en' : 'ar';
    setLang(next);
    saveUiLang(next);
  }

  async function submitRsvp(e: FormEvent) {
    e.preventDefault();
    if (!guestName.trim()) return;
    setBusy(true);
    setRsvpError('');
    setRsvpSuccess(false);
    try {
      const res = await fetch(`/api/wedding/invite/${encodeURIComponent(data.slug)}/rsvp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
          attendance,
          guestsCount: attendance === 'no' ? 0 : guestsCount,
          wishes: wishes.trim(),
        }),
      });
      const json = (await res.json()) as {
        rsvp?: InviteWishSummary;
        rsvpStats?: { totalResponses: number; attendingGuests: number };
        error?: string;
      };
      if (!res.ok) {
        setRsvpError(json.error ?? 'Could not submit RSVP.');
        return;
      }
      setRsvpSuccess(true);
      setGuestName('');
      setGuestPhone('');
      setWishes('');
      if (json.rsvpStats) {
        setData((prev) => ({
          ...prev,
          rsvpStats: json.rsvpStats!,
          wishes: json.rsvp?.wishes ? [json.rsvp, ...prev.wishes] : prev.wishes,
        }));
      } else {
        void reloadInvite();
      }
    } catch {
      setRsvpError(isAr ? 'حدث خطأ في الاتصال. حاول مرة أخرى.' : 'Network error. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!data.active || data.expired) {
    return (
      <main dir={isAr ? 'rtl' : 'ltr'} className={`grid min-h-screen place-items-center p-5 ${theme.pageBg}`}>
        <article className={`w-full max-w-md rounded-2xl border p-8 text-center ${theme.cardBg} ${theme.border} ${theme.innerFrame}`}>
          <p className={`text-xs font-medium ${theme.accentText}`}>Zahya Weddings</p>
          <h1 className="mt-2 font-display text-2xl font-medium text-stone-900">
            {isAr ? 'انتهت صلاحية رابط الدعوة' : 'Invitation link expired'}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {isAr
              ? `انتهت فترة صلاحية دعوة ${data.brideName} و ${data.groomName} بتاريخ ${data.inviteExpiresAt ? new Date(data.inviteExpiresAt).toLocaleDateString('ar-EG') : ''}.`
              : `This wedding invite for ${data.brideName} & ${data.groomName} has reached its expiration date.`}
          </p>
          <a
            href="/wedding"
            className={`mt-6 inline-flex rounded-[10px] px-5 py-2.5 text-xs font-medium text-white ${theme.btnBg}`}
          >
            {isAr ? 'صمّم دعوتك على زاهية' : 'Create your own on Zahya Weddings'}
          </a>
        </article>
      </main>
    );
  }

  const headline = isAr ? data.inviteConfig.headlineAr : data.inviteConfig.headlineEn;

  return (
    <main dir={isAr ? 'rtl' : 'ltr'} className={`relative min-h-screen overflow-hidden px-4 py-6 ${theme.pageBg}`}>
      {/* Top Language Pill */}
      <div className="relative z-20 mx-auto mb-5 flex max-w-xl items-center justify-between">
        <a href="/wedding" className={`inline-flex items-center gap-1.5 text-xs font-medium ${theme.accentText} hover:underline`}>
          <Heart size={13} strokeWidth={1.5} />
          {isAr ? 'زاهية للأفراح' : 'Zahya Weddings'}
        </a>
        <button
          type="button"
          onClick={toggleLang}
          className="rounded-lg border border-black/10 bg-white/90 px-3 py-1.5 text-xs font-medium text-stone-800 transition-colors duration-150 hover:bg-white"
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
            className={`group w-full cursor-pointer rounded-2xl border p-8 text-center transition-colors duration-200 sm:p-10 ${theme.cardBg} ${theme.border} ${theme.innerFrame}`}
          >
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-black/5 bg-stone-100/70">
              <div
                className={`grid h-14 w-14 place-items-center rounded-full text-white transition-colors duration-200 ${theme.sealBg}`}
              >
                <Heart size={24} strokeWidth={1.5} className="fill-white/90" />
              </div>
            </div>
            <p className={`mt-6 text-xs font-medium ${theme.accentText}`}>
              {isAr ? 'دعوة زفاف خاصة' : 'Wedding invitation'}
            </p>
            <h1 className="mt-2 font-display text-3xl font-medium leading-snug text-stone-900 sm:text-4xl">
              {headline || `${data.brideName} & ${data.groomName}`}
            </h1>
            {data.weddingDate && (
              <p className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-medium tabular-nums text-stone-600">
                <Calendar size={14} strokeWidth={1.5} className={theme.accentText} />
                <bdi dir="ltr">{data.weddingDate}</bdi>
                {data.city ? ` · ${data.city}` : ''}
              </p>
            )}
            <p className="mt-5 text-xs text-stone-500">
              {isAr ? 'اضغط لفتح بطاقة الدعوة والتفاصيل' : 'Select to open your invitation'}
            </p>
            <span className={`mt-5 inline-flex items-center gap-2 rounded-[10px] px-6 py-3 text-sm font-medium text-white transition-colors duration-150 ${theme.btnBg}`}>
              <MailOpen size={15} strokeWidth={1.5} />
              {isAr ? 'افتح الدعوة' : 'Open invitation'}
            </span>
          </div>
        </section>
      ) : (
        <div className="animate-fade-content relative z-10 mx-auto max-w-xl space-y-5">
          {/* Hero Invite Card */}
          <article className={`overflow-hidden rounded-2xl border p-7 text-center sm:p-10 ${theme.cardBg} ${theme.border} ${theme.innerFrame}`}>
            <span className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium ${theme.pillBg}`}>
              <Heart size={12} strokeWidth={1.5} />
              {isAr ? 'يسعدنا حضوركم ومشاركتكم فرحتنا' : 'Together with our families'}
            </span>

            <h1 className="mt-4 font-display text-4xl font-medium leading-tight text-stone-900 sm:text-5xl">
              {headline}
            </h1>

            <p className="mt-4 whitespace-pre-line text-sm leading-7 text-stone-700">
              {data.inviteConfig.welcomeNote}
            </p>

            {/* Date / Time / Dress Code Badges */}
            <div className="mt-6 flex flex-wrap justify-center gap-2 text-xs font-medium text-stone-800">
              {data.weddingDate && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 bg-stone-50 px-3 py-1.5 tabular-nums">
                  <Calendar size={13} strokeWidth={1.5} className={theme.accentText} />
                  <bdi dir="ltr">{data.weddingDate}</bdi>
                </span>
              )}
              {data.inviteConfig.ceremonyTime && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 bg-stone-50 px-3 py-1.5 tabular-nums">
                  <Clock size={13} strokeWidth={1.5} className={theme.accentText} />
                  <bdi dir="ltr">{data.inviteConfig.ceremonyTime}</bdi>
                </span>
              )}
              {data.inviteConfig.dressCode && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 bg-stone-50 px-3 py-1.5">
                  <Shirt size={13} strokeWidth={1.5} className={theme.accentText} />
                  {data.inviteConfig.dressCode}
                </span>
              )}
            </div>

            {/* Live Countdown */}
            {data.inviteConfig.showCountdown && data.weddingDate && (
              <div className="mt-7 grid grid-cols-4 gap-2" dir="ltr">
                {[
                  { label: isAr ? 'يوم' : 'Days', value: countdown.days },
                  { label: isAr ? 'ساعة' : 'Hours', value: countdown.hours },
                  { label: isAr ? 'دقيقة' : 'Mins', value: countdown.mins },
                  { label: isAr ? 'ثانية' : 'Secs', value: countdown.secs },
                ].map((unit) => (
                  <div key={unit.label} className={`rounded-xl border p-3 ${theme.pillBg}`}>
                    <p className="font-display text-2xl font-semibold tabular-nums sm:text-3xl">{unit.value}</p>
                    <p className="mt-0.5 text-[11px] font-medium opacity-80">{unit.label}</p>
                  </div>
                ))}
              </div>
            )}
          </article>

          {/* Venue & Map Card */}
          {data.inviteConfig.showMap && (data.inviteConfig.venueName || data.inviteConfig.venueAddress || data.inviteConfig.venueMapsUrl) && (
            <section className={`rounded-2xl border p-6 ${theme.cardBg} ${theme.border}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className={`inline-flex items-center gap-1 text-xs font-medium ${theme.accentText}`}>
                    <MapPin size={13} strokeWidth={1.5} />
                    {isAr ? 'مكان الحفل' : 'Venue & directions'}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-medium text-stone-900">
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
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white ${theme.btnBg}`}
                  >
                    {isAr ? 'خرائط جوجل' : 'Open map'}
                    <ExternalLink size={12} strokeWidth={1.5} />
                  </a>
                )}
              </div>
              {data.inviteConfig.giftNote && (
                <p className="mt-4 flex items-start gap-2 rounded-xl bg-stone-50 p-3.5 text-xs leading-6 text-stone-600">
                  <Gift size={14} strokeWidth={1.5} className={`mt-1 shrink-0 ${theme.accentText}`} />
                  <span>{data.inviteConfig.giftNote}</span>
                </p>
              )}
            </section>
          )}

          {/* Ceremony Schedule Events */}
          {data.events.length > 0 && (
            <section className={`rounded-2xl border p-6 ${theme.cardBg} ${theme.border}`}>
              <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-stone-900">
                <Calendar size={18} strokeWidth={1.5} className={theme.accentText} />
                {isAr ? 'برنامج الفرح والمواعيد' : 'Wedding schedule'}
              </h2>
              <div className="mt-4 space-y-2.5">
                {data.events.map((ev) => {
                  const stage = WEDDING_STAGES.find((s) => s.key === ev.stage);
                  return (
                    <div key={ev.id} className="flex items-center justify-between gap-3 rounded-xl border border-stone-200/70 bg-stone-50/70 p-3.5">
                      <div>
                        <p className="text-sm font-medium text-stone-900">
                          {stage ? `${isAr ? stage.labelAr : stage.labelEn} · ` : ''}{isAr ? ev.titleAr : ev.titleEn}
                        </p>
                        {ev.location && <p className="text-xs text-stone-500">{ev.location}</p>}
                      </div>
                      <span className="shrink-0 rounded-lg border border-stone-200 bg-white px-3 py-1 text-xs font-medium tabular-nums text-stone-700" dir="ltr">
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
            <section className={`rounded-2xl border p-6 ${theme.cardBg} ${theme.border}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-stone-900">
                  <MailOpen size={18} strokeWidth={1.5} className={theme.accentText} />
                  {isAr ? 'تأكيد الحضور والتهنئة (RSVP)' : 'Confirm attendance & wishes'}
                </h2>
                <span className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums ${theme.pillBg}`}>
                  <Users size={13} strokeWidth={1.5} />
                  {isAr ? `${data.rsvpStats.attendingGuests} ضيف مؤكد` : `${data.rsvpStats.attendingGuests} attending`}
                </span>
              </div>

              {rsvpSuccess && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-emerald-950">
                  <CheckCircle2 size={22} strokeWidth={1.5} className="mx-auto text-emerald-600" />
                  <p className="mt-1 text-sm font-medium">
                    {isAr ? 'وصلت رسالتك وتأكيد الحضور للعروسين' : 'Your RSVP and wishes were sent'}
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
                    placeholder={isAr ? 'الاسم الكريم *' : 'Your full name *'}
                    className="w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-900"
                  />
                  <input
                    type="tel"
                    dir="ltr"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder={isAr ? 'رقم الهاتف (اختياري)' : 'Phone (optional)'}
                    className="w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-start text-sm tabular-nums outline-none focus:border-stone-900"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['yes', isAr ? 'سأحضر' : 'Attending'],
                      ['maybe', isAr ? 'ربما' : 'Maybe'],
                      ['no', isAr ? 'أعتذر' : 'Cannot attend'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAttendance(val)}
                      className={`rounded-lg border py-2.5 text-xs font-medium transition-colors duration-150 ${
                        attendance === val
                          ? `${theme.btnBg} border-transparent text-white`
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {attendance !== 'no' && (
                  <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-medium text-stone-700">
                    <span>{isAr ? 'عدد الحضور (شاملك)' : 'Number of guests'}</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setGuestsCount((c) => Math.max(1, c - 1))}
                        className="grid h-7 w-7 place-items-center rounded-md border border-stone-200 bg-white"
                      >
                        -
                      </button>
                      <span className="text-sm tabular-nums">{guestsCount}</span>
                      <button
                        type="button"
                        onClick={() => setGuestsCount((c) => Math.min(15, c + 1))}
                        className="grid h-7 w-7 place-items-center rounded-md border border-stone-200 bg-white"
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
                  placeholder={isAr ? 'اكتب كلمة تهنئة للعروسين…' : 'Leave a heartfelt wish for the couple…'}
                  className="w-full rounded-[10px] border border-stone-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-900"
                />

                {rsvpError && <p className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-900">{rsvpError}</p>}

                <button
                  type="submit"
                  disabled={busy}
                  className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] text-sm font-medium text-white transition-colors duration-150 disabled:opacity-50 ${theme.btnBg}`}
                >
                  <Send size={15} strokeWidth={1.5} />
                  {busy ? (isAr ? 'جاري الإرسال…' : 'Sending…') : isAr ? 'إرسال التأكيد والتهنئة' : 'Send RSVP & wishes'}
                </button>
              </form>

              {data.wishes.length > 0 && (
                <div className="mt-6 space-y-2.5 border-t border-stone-100 pt-5">
                  <p className="text-xs font-medium text-stone-500">
                    {isAr ? 'تهاني الضيوف' : 'Guest wishes'}
                  </p>
                  {data.wishes.map((w) => (
                    <div key={w.$id} className="rounded-xl border border-stone-200/70 bg-stone-50/70 p-3.5 text-sm">
                      <p className="font-medium text-stone-900">{w.guestName}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-stone-600">{w.wishes}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <p className="pb-6 text-center text-xs text-stone-500">
            <a href="/wedding" className="font-medium hover:underline">
              {isAr ? (
                <>
                  صُمّمت على منصة زاهية للأفراح · <bdi dir="ltr">wedding.zahya.tech</bdi>
                </>
              ) : (
                'Crafted on Zahya Weddings · wedding.zahya.tech'
              )}
            </a>
          </p>
        </div>
      )}
    </main>
  );
}
