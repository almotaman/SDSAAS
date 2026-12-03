'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Account } from 'appwrite';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, MapPin, MessageCircle, X } from 'lucide-react';
import { getAppwriteServices } from '@/lib/appwrite';
import { adminFetch, createAdminJwt, signOutAdmin } from '@/lib/adminClient';
import { bookingWhatsAppUrl, buildBookingWhatsAppMessage } from '@/lib/whatsapp';
import type { Booking, PortfolioItem, Provider, Service, ServiceCategory, DepositStatus } from '@/types/booking';

type AdminTab = 'bookings' | 'services' | 'portfolio' | 'settings';
interface AdminUser { $id: string; email: string; name: string }
interface DashboardState {
  user: AdminUser;
  provider: Provider;
  bookings: Booking[];
  services: Service[];
  portfolio: PortfolioItem[];
}

const DAYS = [
  ['sunday', 'Sunday'],
  ['monday', 'Monday'],
  ['tuesday', 'Tuesday'],
  ['wednesday', 'Wednesday'],
  ['thursday', 'Thursday'],
  ['friday', 'Friday'],
  ['saturday', 'Saturday'],
] as const;
function isDaySelected(workingDays: string[], day: string, index: number): boolean {
  return workingDays.some((value) => {
    const normalized = value.trim().toLowerCase();
    return normalized === day || normalized === day.slice(0, 3) || normalized === String(index);
  });
}
const CATEGORIES: { value: ServiceCategory; label: string }[] = [
  { value: 'makeup', label: 'Makeup' },
  { value: 'hair', label: 'Hair' },
  { value: 'bridal', label: 'Bridal' },
  { value: 'dress_rental', label: 'Dress rental' },
  { value: 'thobe_rental', label: 'Thobe rental' },
];
const DEPOSIT_STATUSES: DepositStatus[] = ['unpaid', 'pending_review', 'verified'];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat('en').format(value)} SDG`;
}

function dateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localDate(date: string): Date {
  return new Date(`${date}T12:00:00`);
}

function shiftDate(date: string, days: number): string {
  const shifted = localDate(date);
  shifted.setDate(shifted.getDate() + days);
  return dateString(shifted);
}

function weekStart(date: string): string {
  const start = localDate(date);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return dateString(start);
}

function dateLabel(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en', options).format(localDate(date));
}

function isTerminalBooking(booking: Booking): boolean {
  return booking.bookingStatus === 'completed' || booking.bookingStatus === 'cancelled';
}

function bookingColors(booking: Booking): string {
  if (booking.bookingStatus === 'confirmed') return 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100';
  if (booking.depositStatus === 'pending_review') return 'border-blue-300 bg-blue-50 text-blue-950 hover:bg-blue-100';
  return 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100';
}

function bookingStatusLabel(booking: Booking): string {
  if (booking.bookingStatus === 'confirmed') return 'Confirmed';
  if (booking.depositStatus === 'pending_review') return 'Pending · receipt under review';
  return 'Pending · unpaid deposit';
}

async function loadAdminData(): Promise<DashboardState> {
  const [session, bookingResult, serviceResult, portfolioResult] = await Promise.all([
    adminFetch<{ user: AdminUser; provider: Provider }>('/api/admin/session/'),
    adminFetch<{ bookings: Booking[] }>('/api/admin/bookings/'),
    adminFetch<{ services: Service[] }>('/api/admin/services/'),
    adminFetch<{ portfolio: PortfolioItem[] }>('/api/admin/portfolio/'),
  ]);
  return {
    user: session.user,
    provider: session.provider,
    bookings: bookingResult.bookings,
    services: serviceResult.services,
    portfolio: portfolioResult.portfolio,
  };
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardState | null>(null);
  const [tab, setTab] = useState<AdminTab>('bookings');
  const [calendarView, setCalendarView] = useState<'day' | 'week'>('week');
  const [calendarDate, setCalendarDate] = useState(() => dateString(new Date()));
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingBookingId, setUpdatingBookingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<{ bookingId: string; url: string; label: string; isImage: boolean } | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const receiptObjectUrl = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    setError('');
    try {
      await new Account(getAppwriteServices().client).get();
      setData(await loadAdminData());
    } catch (loadError) {
      const message = messageOf(loadError);
      setError(message);
      if (!message.startsWith('Unauthorized:') && !message.includes('More than one business')) {
        router.replace('/admin/login/');
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const booking = selectedBooking;
    if (!booking || !booking.depositReceiptUrl) {
      setReceiptPreview(null);
      setReceiptLoading(false);
      setReceiptError('');
      return;
    }
    const bookingId = booking.$id;
    const clientName = booking.clientName;

    let active = true;
    setReceiptPreview(null);
    setReceiptError('');
    setReceiptLoading(true);

    async function loadReceipt() {
      try {
        const jwt = await createAdminJwt();
        const response = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/receipt/`, {
          headers: { Authorization: `Bearer ${jwt}` },
        });
        if (!response.ok) {
          const result = (await response.json()) as { error?: string };
          throw new Error(result.error ?? 'Could not load this deposit receipt.');
        }

        const blob = await response.blob();
        const isImage = blob.type.startsWith('image/');
        if (!isImage && blob.type !== 'application/pdf') {
          throw new Error('This receipt is not a supported image or PDF.');
        }

        const url = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        if (receiptObjectUrl.current) URL.revokeObjectURL(receiptObjectUrl.current);
        receiptObjectUrl.current = url;
        setReceiptPreview({
          bookingId,
          url,
          label: `${clientName} deposit receipt`,
          isImage,
        });
      } catch (loadError) {
        if (active) setReceiptError(messageOf(loadError));
      } finally {
        if (active) setReceiptLoading(false);
      }
    }

    void loadReceipt();
    return () => {
      active = false;
      if (receiptObjectUrl.current) {
        URL.revokeObjectURL(receiptObjectUrl.current);
        receiptObjectUrl.current = null;
      }
    };
  }, [selectedBooking?.$id, selectedBooking?.depositReceiptUrl, selectedBooking?.clientName]);

  async function logout() {
    try {
      await signOutAdmin();
      router.replace('/admin/login/');
    } catch (signOutError) {
      setError(messageOf(signOutError));
    }
  }

  async function updateBooking(bookingId: string, patch: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>>) {
    setError('');
    setUpdatingBookingId(bookingId);
    try {
      const { booking } = await adminFetch<{ booking: Booking }>(`/api/admin/bookings/${encodeURIComponent(bookingId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setData((current) => current
        ? { ...current, bookings: current.bookings.map((item) => item.$id === bookingId ? booking : item) }
        : current);
      if (isTerminalBooking(booking)) {
        setSelectedBooking(null);
      } else {
        setSelectedBooking((current) => current?.$id === bookingId ? booking : current);
      }
      setNotice('Booking status updated.');
    } catch (updateError) {
      setError(messageOf(updateError));
    } finally {
      setUpdatingBookingId('');
    }
  }

  async function updateService(serviceId: string, patch: Partial<Service>) {
    setError('');
    try {
      await adminFetch(`/api/admin/services/${encodeURIComponent(serviceId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setNotice('Service or rental updated.');
      await refresh();
    } catch (updateError) {
      setError(messageOf(updateError));
    }
  }

  async function saveService(serviceId: string | undefined, formData: FormData) {
    const body = {
      title: String(formData.get('title') ?? '').trim(),
      category: String(formData.get('category') ?? ''),
      durationMinutes: Number(formData.get('durationMinutes')),
      bufferMinutes: Number(formData.get('bufferMinutes')),
      fullPrice: Number(formData.get('fullPrice')),
      depositAmount: Number(formData.get('depositAmount')),
      imageUrl: String(formData.get('imageUrl') ?? '').trim(),
      description: String(formData.get('description') ?? '').trim(),
    };
    try {
      await adminFetch(
        serviceId ? `/api/admin/services/${encodeURIComponent(serviceId)}/` : '/api/admin/services/',
        { method: serviceId ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      );
      setNotice(serviceId ? 'Service or rental updated.' : 'Service or rental added.');
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
    }
  }

  async function addPortfolioItem(formData: FormData) {
    try {
      await adminFetch('/api/admin/portfolio/', { method: 'POST', body: formData });
      setNotice('Portfolio image added.');
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
    }
  }

  async function updatePortfolioItem(itemId: string, formData: FormData) {
    try {
      const result = await adminFetch<{ warning?: string }>(`/api/admin/portfolio/${encodeURIComponent(itemId)}/`, {
        method: 'PATCH',
        body: formData,
      });
      setNotice(result.warning ?? 'Portfolio item updated.');
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
    }
  }

  async function deletePortfolioItem(itemId: string) {
    try {
      const result = await adminFetch<{ warning?: string }>(`/api/admin/portfolio/${encodeURIComponent(itemId)}/`, { method: 'DELETE' });
      setNotice(result.warning ?? 'Portfolio item deleted.');
      await refresh();
    } catch (deleteError) {
      setError(messageOf(deleteError));
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const body = {
      whatsappNumber: String(formData.get('whatsappNumber') ?? '').trim(),
      studioAddress: String(formData.get('studioAddress') ?? '').trim(),
      offersHomeService: formData.get('offersHomeService') === 'on',
      workingDays: formData.getAll('workingDays').map(String),
      slotIntervalMinutes: Number(formData.get('slotIntervalMinutes')),
      depositPercent: Number(formData.get('depositPercent')),
      instapayHandle: String(formData.get('instapayHandle') ?? '').trim(),
      vodafoneCashNumber: String(formData.get('vodafoneCashNumber') ?? '').trim(),
      bankakAccount: String(formData.get('bankakAccount') ?? '').trim(),
    };
    try {
      await adminFetch('/api/admin/provider/', { method: 'PATCH', body: JSON.stringify(body) });
      setNotice('Business settings saved.');
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
    }
  }

  if (loading) {
    return <main className="grid min-h-screen place-items-center bg-paper text-sm text-stone-600">Verifying business access…</main>;
  }

  if (!data) {
    return (
      <main className="grid min-h-screen place-items-center bg-paper px-5 text-ink">
        <section className="max-w-lg rounded-3xl bg-white p-8 text-center">
          <p className="eyebrow">Business dashboard</p>
          <h1 className="mt-3 font-display text-3xl">Unauthorized / No business linked to this account</h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">{error || 'Sign in with an account linked to a provider profile.'}</p>
          <button type="button" onClick={logout} className="primary-button mt-6 bg-ink">Sign out</button>
        </section>
      </main>
    );
  }

  const tabs: { value: AdminTab; label: string }[] = [
    { value: 'bookings', label: 'Bookings queue' },
    { value: 'services', label: 'Services & rentals' },
    { value: 'portfolio', label: 'Portfolio' },
    { value: 'settings', label: 'Business settings' },
  ];
  const activeBookings = data.bookings.filter((booking) => !isTerminalBooking(booking));
  const selectedService = selectedBooking
    ? data.services.find((service) => service.$id === selectedBooking.serviceId)
    : undefined;

  return (
    <main className="min-h-screen bg-paper text-ink" style={{ '--accent': data.provider.accentColor } as React.CSSProperties}>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <div className="min-w-0">
            <p className="eyebrow">Provider dashboard</p>
            <h1 className="truncate font-display text-2xl sm:text-3xl">{data.provider.name}</h1>
            <p className="mt-1 truncate text-xs text-stone-500">{data.user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <a href={`/${data.provider.slug}/`} className="rounded-full border border-stone-200 px-4 py-2 text-xs font-semibold">View profile</a>
            <button type="button" onClick={logout} className="rounded-full bg-ink px-4 py-2 text-xs font-semibold text-white">Sign out</button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-7 sm:px-8">
        <nav className="mb-6 flex gap-2 overflow-x-auto pb-2" aria-label="Business dashboard sections">
          {tabs.map((entry) => (
            <button key={entry.value} type="button" onClick={() => { setTab(entry.value); setError(''); setNotice(''); }}
              className={`shrink-0 rounded-full border px-4 py-2.5 text-xs font-semibold ${tab === entry.value ? 'border-ink bg-ink text-white' : 'border-stone-200 bg-white text-stone-600'}`}>
              {entry.label}
            </button>
          ))}
        </nav>
        {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {tab === 'bookings' && (
          <section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
              <p className="eyebrow">Appointments & rental requests</p>
                <h2 className="section-title">Booking schedule</h2>
                <p className="mt-2 text-sm text-stone-600">{activeBookings.length} active booking{activeBookings.length === 1 ? '' : 's'} · completed and cancelled requests stay in your records but leave this schedule.</p>
              </div>
              <div className="inline-flex rounded-full border border-stone-200 bg-white p-1" role="group" aria-label="Calendar view">
                {(['day', 'week'] as const).map((view) => (
                  <button key={view} type="button" onClick={() => setCalendarView(view)} aria-pressed={calendarView === view}
                    className={`rounded-full px-4 py-2 text-xs font-semibold capitalize ${calendarView === view ? 'bg-ink text-white' : 'text-stone-600'}`}>
                    {view}
                  </button>
                ))}
              </div>
            </div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3">
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Previous date range" onClick={() => setCalendarDate((date) => shiftDate(date, calendarView === 'day' ? -1 : -7))} className="icon-button h-9 w-9"><ChevronLeft size={17} /></button>
                <button type="button" onClick={() => setCalendarDate(dateString(new Date()))} className="rounded-full border border-stone-200 px-4 py-2 text-xs font-semibold">Today</button>
                <button type="button" aria-label="Next date range" onClick={() => setCalendarDate((date) => shiftDate(date, calendarView === 'day' ? 1 : 7))} className="icon-button h-9 w-9"><ChevronRight size={17} /></button>
              </div>
              <p className="flex items-center gap-2 text-sm font-semibold text-stone-700"><CalendarDays size={16} />{calendarView === 'day'
                ? dateLabel(calendarDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
                : `${dateLabel(weekStart(calendarDate), { month: 'short', day: 'numeric' })} – ${dateLabel(shiftDate(weekStart(calendarDate), 6), { month: 'short', day: 'numeric', year: 'numeric' })}`}
              </p>
            </div>
            <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 rounded-2xl bg-white px-4 py-3 text-xs font-medium text-stone-700" aria-label="Booking status legend">
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-amber-400 bg-amber-100" />Pending — unpaid deposit</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-blue-400 bg-blue-100" />Pending — receipt under review</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-emerald-400 bg-emerald-100" />Confirmed</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-stone-300 bg-stone-100" />Studio</span>
              <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm border border-violet-300 bg-violet-100" />Home</span>
            </div>
            <BookingCalendar
              bookings={activeBookings}
              services={data.services}
              view={calendarView}
              date={calendarDate}
              onSelect={setSelectedBooking}
            />
          </section>
        )}

        {tab === 'services' && (
          <section>
            <div className="mb-5">
              <p className="eyebrow">Offerings</p>
              <h2 className="section-title">Services & rentals</h2>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {data.services.map((service) => (
                <article key={service.$id} className="rounded-2xl bg-white p-5">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 className="font-display text-xl">{service.title}</h3>
                    <button type="button" onClick={() => void updateService(service.$id, { isActive: !service.isActive })} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${service.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-600'}`}>
                      {service.isActive ? 'Active · turn off' : 'Inactive · turn on'}
                    </button>
                  </div>
                  <ServiceForm service={service} onSave={(form) => saveService(service.$id, form)} />
                </article>
              ))}
              <article className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-5 lg:col-span-2">
                <h3 className="mb-4 font-display text-xl">Add a service or rental</h3>
                <ServiceForm onSave={(form) => saveService(undefined, form)} />
              </article>
            </div>
          </section>
        )}

        {tab === 'portfolio' && (
          <section>
            <div className="mb-5">
              <p className="eyebrow">Provider profile</p>
              <h2 className="section-title">Portfolio</h2>
            </div>
            <form action={(form) => void addPortfolioItem(form)} className="mb-6 grid gap-3 rounded-2xl bg-white p-5 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-semibold text-stone-600">Title<input name="title" required maxLength={128} className="field-input mt-1" /></label>
              <label className="text-xs font-semibold text-stone-600">Category<select name="category" className="field-input mt-1">{CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
              <label className="text-xs font-semibold text-stone-600">Related service (optional)<select name="serviceId" className="field-input mt-1"><option value="">Not linked</option>{data.services.map((service) => <option key={service.$id} value={service.$id}>{service.title}</option>)}</select></label>
              <label className="text-xs font-semibold text-stone-600">Image upload<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="field-input mt-1 file:mr-3 file:rounded-full file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs" /></label>
              <label className="text-xs font-semibold text-stone-600">Or image URL<input name="imageUrl" type="url" maxLength={2048} placeholder="https://…" className="field-input mt-1" /></label>
              <label className="text-xs font-semibold text-stone-600">Sort order<input name="sortOrder" type="number" min="0" defaultValue="0" className="field-input mt-1" /></label>
              <label className="flex items-center gap-2 self-end pb-3 text-xs font-semibold text-stone-600"><input name="featured" type="checkbox" value="true" className="accent-stone-900" /> Feature on profile</label>
              <button type="submit" className="primary-button bg-ink sm:col-span-2 lg:col-span-3">Add portfolio item</button>
            </form>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.portfolio.map((item) => (
                <article key={item.$id} className="overflow-hidden rounded-2xl bg-white">
                  <img src={item.imageUrl} alt={item.title} className="aspect-[1.2/1] w-full object-cover" />
                  <div className="p-4">
                    <form action={(form) => void updatePortfolioItem(item.$id, form)} className="grid gap-3">
                      <label className="text-xs font-semibold text-stone-600">Title<input name="title" required maxLength={128} defaultValue={item.title} className="field-input mt-1" /></label>
                      <label className="text-xs font-semibold text-stone-600">Category<select name="category" defaultValue={item.category} className="field-input mt-1">{CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
                      <label className="text-xs font-semibold text-stone-600">Related service<select name="serviceId" defaultValue={item.serviceId ?? ''} className="field-input mt-1"><option value="">Not linked</option>{data.services.map((service) => <option key={service.$id} value={service.$id}>{service.title}</option>)}</select></label>
                      <label className="text-xs font-semibold text-stone-600">Replace image (optional)<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="field-input mt-1 file:mr-2 file:rounded-full file:border-0 file:bg-stone-100 file:px-2 file:py-1.5 file:text-[10px]" /></label>
                      <label className="text-xs font-semibold text-stone-600">Image URL (optional)<input name="imageUrl" type="url" maxLength={2048} defaultValue={item.imageUrl.startsWith('/api/portfolio-images/') ? '' : item.imageUrl} placeholder="Leave blank to keep current image" className="field-input mt-1" /></label>
                      <label className="text-xs font-semibold text-stone-600">Sort order<input name="sortOrder" type="number" min="0" defaultValue={item.sortOrder} className="field-input mt-1" /></label>
                      <input type="hidden" name="featured" value="false" />
                      <label className="flex items-center gap-2 text-xs font-semibold"><input name="featured" type="checkbox" value="true" defaultChecked={item.featured} /> Featured</label>
                      <div className="flex gap-2">
                        <button type="submit" className="primary-button min-h-10 flex-1 bg-ink text-[10px]">Save changes</button>
                        <button type="button" onClick={() => void deletePortfolioItem(item.$id)} className="min-h-10 rounded-full border border-rose-200 px-4 text-xs font-semibold text-rose-700">Delete</button>
                      </div>
                    </form>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section>
            <div className="mb-5">
              <p className="eyebrow">Availability & contact</p>
              <h2 className="section-title">Business settings</h2>
            </div>
            <form onSubmit={saveSettings} className="max-w-3xl space-y-5 rounded-2xl bg-white p-5 sm:p-7">
              <label className="block text-xs font-semibold text-stone-600">WhatsApp number<input name="whatsappNumber" defaultValue={data.provider.whatsappNumber} required className="field-input mt-1" /></label>
              <label className="block text-xs font-semibold text-stone-600">Studio address<textarea name="studioAddress" defaultValue={data.provider.studioAddress} rows={2} className="field-input mt-1" /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-stone-600">InstaPay handle<input name="instapayHandle" maxLength={128} defaultValue={data.provider.instapayHandle ?? ''} className="field-input mt-1" /></label>
                <label className="text-xs font-semibold text-stone-600">Vodafone Cash number<input name="vodafoneCashNumber" maxLength={32} defaultValue={data.provider.vodafoneCashNumber ?? ''} className="field-input mt-1" /></label>
                <label className="text-xs font-semibold text-stone-600 sm:col-span-2">Bankak account details<input name="bankakAccount" maxLength={128} defaultValue={data.provider.bankakAccount ?? ''} className="field-input mt-1" /></label>
              </div>
              <label className="flex items-center gap-2 text-sm"><input name="offersHomeService" type="checkbox" defaultChecked={data.provider.offersHomeService} /> Offer appointments at clients’ homes</label>
              <fieldset>
                <legend className="field-label">Working days</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {DAYS.map(([day, label]) => (
                    <label key={day} className="flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2 text-xs">
                      <input name="workingDays" type="checkbox" value={day} defaultChecked={isDaySelected(data.provider.workingDays, day, DAYS.findIndex(([key]) => key === day))} /> {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-stone-600">Slot interval (minutes)<input name="slotIntervalMinutes" type="number" min="5" max="240" required defaultValue={data.provider.slotIntervalMinutes} className="field-input mt-1" /></label>
                <label className="text-xs font-semibold text-stone-600">Default deposit (%)<input name="depositPercent" type="number" min="0" max="100" step="0.01" required defaultValue={data.provider.depositPercent} className="field-input mt-1" /></label>
              </div>
              <button type="submit" className="primary-button bg-ink">Save business settings</button>
            </form>
          </section>
        )}
      </div>

      {selectedBooking && (
        <BookingDetails
          booking={selectedBooking}
          provider={data.provider}
          service={selectedService}
          busy={updatingBookingId === selectedBooking.$id}
          receiptPreview={receiptPreview?.bookingId === selectedBooking.$id ? receiptPreview : null}
          receiptLoading={receiptLoading}
          receiptError={receiptError}
          onClose={() => setSelectedBooking(null)}
          onAction={(patch) => void updateBooking(selectedBooking.$id, patch)}
        />
      )}
    </main>
  );
}

function ServiceForm({ service, onSave }: { service?: Service; onSave: (formData: FormData) => void }) {
  return (
    <form action={(form) => onSave(form)} className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold text-stone-600">Title<input name="title" required maxLength={128} defaultValue={service?.title ?? ''} className="field-input mt-1" /></label>
      <label className="text-xs font-semibold text-stone-600">Category<select name="category" defaultValue={service?.category ?? 'makeup'} className="field-input mt-1">{CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      <label className="text-xs font-semibold text-stone-600">Slot duration (minutes)<input name="durationMinutes" type="number" min="1" max="720" required defaultValue={service?.durationMinutes ?? 60} className="field-input mt-1" /></label>
      <label className="text-xs font-semibold text-stone-600">Prep / buffer time (minutes)<input name="bufferMinutes" type="number" min="0" max="240" required defaultValue={service?.bufferMinutes ?? 0} className="field-input mt-1" /></label>
      <label className="text-xs font-semibold text-stone-600">Total price (SDG)<input name="fullPrice" type="number" min="0" step="0.01" required defaultValue={service?.fullPrice ?? 0} className="field-input mt-1" /></label>
      <label className="text-xs font-semibold text-stone-600">Fixed deposit (0 = default %)<input name="depositAmount" type="number" min="0" step="0.01" required defaultValue={service?.depositAmount ?? 0} className="field-input mt-1" /></label>
      <label className="text-xs font-semibold text-stone-600 sm:col-span-2">Image URL (optional)<input name="imageUrl" type="url" maxLength={2048} defaultValue={service?.imageUrl ?? ''} className="field-input mt-1" /></label>
      <label className="text-xs font-semibold text-stone-600 sm:col-span-2">Description<textarea name="description" rows={2} maxLength={4096} defaultValue={service?.description ?? ''} className="field-input mt-1" /></label>
      <button type="submit" className="primary-button bg-ink sm:col-span-2">{service ? 'Save changes' : 'Add service or rental'}</button>
    </form>
  );
}

function BookingCalendar({
  bookings,
  services,
  view,
  date,
  onSelect,
}: {
  bookings: Booking[];
  services: Service[];
  view: 'day' | 'week';
  date: string;
  onSelect: (booking: Booking) => void;
}) {
  const firstDate = view === 'day' ? date : weekStart(date);
  const dates = Array.from({ length: view === 'day' ? 1 : 7 }, (_, index) => shiftDate(firstDate, index));
  const visibleBookings = bookings.filter((booking) => booking.bookingDate >= firstDate && booking.bookingDate <= dates[dates.length - 1]);

  function dayContent(day: string) {
    const dayBookings = visibleBookings
      .filter((booking) => booking.bookingDate === day)
      .sort((left, right) => left.startTime.localeCompare(right.startTime));
    return (
      <div className="space-y-2">
        {dayBookings.length ? dayBookings.map((booking) => (
          <button key={booking.$id} type="button" onClick={() => onSelect(booking)}
            className={`block w-full rounded-xl border p-3 text-left transition ${bookingColors(booking)}`}>
            <span className="flex items-center justify-between gap-2 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1"><Clock3 size={12} />{booking.startTime}–{booking.endTime}</span>
              <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${booking.locationMode === 'home' ? 'bg-violet-100 text-violet-800' : 'bg-stone-100 text-stone-700'}`}>
                {booking.locationMode === 'home' ? 'Home' : 'Studio'}
              </span>
            </span>
            <span className="mt-2 block truncate text-sm font-semibold">{booking.clientName}</span>
            <span className="mt-0.5 block truncate text-[11px] opacity-80">
              {services.find((service) => service.$id === booking.serviceId)?.title ?? 'Service'}
            </span>
            <span className="mt-2 inline-flex rounded-full bg-white/70 px-2 py-1 text-[9px] font-semibold">
              {bookingStatusLabel(booking)}
            </span>
          </button>
        )) : (
          <p className="rounded-xl bg-white/70 px-3 py-5 text-center text-xs text-stone-400">No active bookings</p>
        )}
      </div>
    );
  }

  return (
    <div>
      {visibleBookings.length === 0 && (
        <p className="mb-4 rounded-2xl bg-white p-4 text-sm text-stone-600">No active bookings in this {view === 'day' ? 'day' : 'week'}. Completed and cancelled bookings are kept in Appwrite but hidden from this schedule.</p>
      )}
      {view === 'day' ? (
        <section className="rounded-2xl bg-stone-100 p-4 sm:p-5">
          <header className="mb-4 flex items-baseline justify-between gap-3">
            <h3 className="font-display text-xl">{dateLabel(date, { weekday: 'long' })}</h3>
            <time className="text-xs text-stone-500">{dateLabel(date, { month: 'long', day: 'numeric', year: 'numeric' })}</time>
          </header>
          {dayContent(date)}
        </section>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-2xl bg-stone-100 p-3 md:block">
            <div className="grid min-w-[980px] grid-cols-7 gap-2">
              {dates.map((day) => (
                <section key={day} className="min-h-48 rounded-xl bg-white/60 p-2">
                  <header className="mb-2 border-b border-stone-200 px-1 pb-2">
                    <h3 className="text-xs font-bold">{dateLabel(day, { weekday: 'short' })}</h3>
                    <time className="text-[10px] text-stone-500">{dateLabel(day, { month: 'short', day: 'numeric' })}</time>
                  </header>
                  {dayContent(day)}
                </section>
              ))}
            </div>
          </div>
          <div className="space-y-3 md:hidden">
            {dates.map((day) => (
              <section key={day} className="rounded-2xl bg-stone-100 p-3">
                <header className="mb-2 flex items-center justify-between px-1">
                  <h3 className="text-sm font-bold">{dateLabel(day, { weekday: 'long' })}</h3>
                  <time className="text-xs text-stone-500">{dateLabel(day, { month: 'short', day: 'numeric' })}</time>
                </header>
                {dayContent(day)}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function BookingDetails({
  booking,
  provider,
  service,
  busy,
  receiptPreview,
  receiptLoading,
  receiptError,
  onClose,
  onAction,
}: {
  booking: Booking;
  provider: Provider;
  service?: Service;
  busy: boolean;
  receiptPreview: { url: string; label: string; isImage: boolean } | null;
  receiptLoading: boolean;
  receiptError: string;
  onClose: () => void;
  onAction: (patch: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>>) => void;
}) {
  const [pendingAction, setPendingAction] = useState<'completed' | 'cancelled' | null>(null);
  const [receiptImageLoading, setReceiptImageLoading] = useState(true);
  const [receiptImageError, setReceiptImageError] = useState(false);
  const remainingBalance = Math.max(0, booking.totalPrice - booking.depositRequired);
  const actionService = service?.title ?? 'Service or rental';
  const actionDate = dateLabel(booking.bookingDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const whatsapp = bookingWhatsAppUrl(
    booking.clientWhatsapp,
    buildBookingWhatsAppMessage(booking, actionService, provider),
  );

  useEffect(() => {
    setReceiptImageLoading(true);
    setReceiptImageError(false);
  }, [booking.$id, receiptPreview?.url]);

  function confirmAction() {
    if (!pendingAction) return;
    onAction({ bookingStatus: pendingAction });
  }

  return (
    <div className="fixed inset-0 z-50">
      <button type="button" onClick={onClose} aria-label="Close booking details" className="absolute inset-0 bg-ink/50 backdrop-blur-[2px]" />
      <aside role="dialog" aria-modal="true" aria-labelledby="booking-detail-title" className="absolute bottom-0 right-0 flex max-h-[94dvh] w-full flex-col overflow-y-auto rounded-t-3xl bg-paper p-5 shadow-2xl sm:top-0 sm:h-full sm:max-h-none sm:max-w-lg sm:rounded-none sm:p-7">
        <header className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{bookingStatusLabel(booking)}</p>
            <h2 id="booking-detail-title" className="mt-1 font-display text-3xl">{booking.clientName}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-button"><X size={18} /></button>
        </header>

        <div className={`rounded-2xl border p-4 ${bookingColors(booking)}`}>
          <p className="flex items-center gap-2 text-sm font-semibold"><CalendarDays size={16} />{dateLabel(booking.bookingDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
          <p className="mt-2 flex items-center gap-2 text-sm font-semibold"><Clock3 size={16} />{booking.startTime}–{booking.endTime}</p>
          <p className="mt-2 font-display text-xl">{service?.title ?? 'Service or rental'}</p>
          <span className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${booking.locationMode === 'home' ? 'bg-violet-100 text-violet-800' : 'bg-stone-100 text-stone-700'}`}>
            {booking.locationMode === 'home' ? 'Home' : 'Studio'}
          </span>
        </div>

        <div className="mt-4 space-y-4 rounded-2xl bg-white p-4">
          <div>
            <p className="eyebrow">Client contact</p>
            <p className="mt-2 text-sm font-semibold">{booking.clientWhatsapp}</p>
            <a href={whatsapp} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 underline underline-offset-2">
              <MessageCircle size={14} /> Message Client on WhatsApp
            </a>
          </div>
          <div>
            <p className="eyebrow flex items-center gap-1"><MapPin size={12} /> Location</p>
            <p className="mt-2 text-sm">{booking.locationMode === 'home' ? booking.clientAddress || 'Home address not provided' : 'Studio appointment'}</p>
          </div>
          <div className="border-t border-stone-100 pt-3 text-sm">
            <p className="flex justify-between gap-3"><span className="text-stone-500">Total</span><span>{formatPrice(booking.totalPrice)}</span></p>
            <p className="mt-2 flex justify-between gap-3"><span className="text-stone-500">Deposit required</span><span>{formatPrice(booking.depositRequired)}</span></p>
            <p className="mt-2 flex justify-between gap-3 font-semibold"><span>Remaining balance</span><span>{formatPrice(remainingBalance)}</span></p>
          </div>
          {booking.notes && <p className="rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-600">{booking.notes}</p>}
        </div>

        <section className="mt-4 rounded-2xl border border-stone-200 bg-white p-4" aria-labelledby="deposit-receipt-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="deposit-receipt-heading" className="font-display text-xl">Deposit Receipt</h3>
            {booking.depositReceiptUrl ? (
              <span className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-blue-800">
                {booking.depositStatus === 'verified' ? 'Verified' : 'Review deposit'}
              </span>
            ) : (
              <span className="rounded-full bg-stone-100 px-3 py-1 text-[10px] font-semibold text-stone-600">No receipt uploaded yet</span>
            )}
          </div>
          {booking.depositReceiptUrl && (
            <div className="mt-3">
              {receiptLoading ? (
                <div className="grid min-h-40 place-items-center rounded-xl bg-stone-50 text-sm text-stone-500">Loading deposit receipt…</div>
              ) : receiptError || !receiptPreview ? (
                <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm leading-6 text-rose-800">
                  {receiptError || 'The deposit receipt could not be displayed.'}
                </div>
              ) : receiptPreview.isImage ? (
                <div className="relative grid min-h-40 place-items-center overflow-hidden rounded-xl bg-stone-100">
                  {receiptImageLoading && !receiptImageError && (
                    <p className="absolute z-10 text-sm text-stone-500">Loading image preview…</p>
                  )}
                  {receiptImageError ? (
                    <p role="alert" className="p-5 text-center text-sm text-rose-800">This image preview could not be displayed. Open it at full size to try again.</p>
                  ) : (
                    <img
                      src={receiptPreview.url}
                      alt={receiptPreview.label}
                      onLoad={() => setReceiptImageLoading(false)}
                      onError={() => { setReceiptImageLoading(false); setReceiptImageError(true); }}
                      className={`max-h-72 w-full object-contain transition-opacity ${receiptImageLoading ? 'opacity-0' : 'opacity-100'}`}
                    />
                  )}
                </div>
              ) : (
                <iframe
                  title={receiptPreview.label}
                  src={receiptPreview.url}
                  className="h-72 w-full rounded-xl border border-stone-200"
                />
              )}
              {receiptPreview && (
                <a
                  href={receiptPreview.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-10 items-center justify-center rounded-full border border-stone-300 px-4 text-xs font-semibold transition hover:bg-stone-50"
                >
                  View Full Size / Open in New Tab
                </a>
              )}
            </div>
          )}
        </section>

        <div className="mt-3 grid gap-2 border-t border-stone-200 pt-4">
          <button type="button" onClick={() => onAction({ depositStatus: 'verified', bookingStatus: 'confirmed' })}
            disabled={busy || (booking.bookingStatus === 'confirmed' && booking.depositStatus === 'verified')}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-emerald-700 px-5 text-xs font-semibold uppercase tracking-wide text-white transition hover:bg-emerald-800 disabled:opacity-50">
            <Check size={15} /> {busy ? 'Saving…' : 'Verify Deposit & Confirm'}
          </button>
          <button type="button" onClick={() => setPendingAction('completed')} disabled={busy} className="min-h-11 rounded-full border border-stone-300 bg-white px-5 text-xs font-semibold uppercase tracking-wide hover:bg-stone-50 disabled:opacity-50">
            Mark Completed
          </button>
          <button type="button" onClick={() => setPendingAction('cancelled')} disabled={busy} className="min-h-11 rounded-full border border-rose-200 bg-rose-50 px-5 text-xs font-semibold uppercase tracking-wide text-rose-800 hover:bg-rose-100 disabled:opacity-50">
            Cancel Booking
          </button>
        </div>
      </aside>
      {pendingAction && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="booking-action-title" aria-describedby="booking-action-description">
          <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-7">
            <p className={`eyebrow ${pendingAction === 'cancelled' ? 'text-rose-700' : 'text-emerald-700'}`}>
              {pendingAction === 'completed' ? 'Complete booking' : 'Cancel booking'}
            </p>
            <h3 id="booking-action-title" className="mt-2 font-display text-3xl">
              {pendingAction === 'completed' ? 'Mark this booking completed?' : 'Cancel this booking?'}
            </h3>
            <p id="booking-action-description" className="mt-3 text-sm leading-6 text-stone-600">
              {pendingAction === 'completed'
                ? 'Confirm that this appointment or rental has been completed.'
                : 'Please confirm that you want to cancel this booking.'}
            </p>
            <div className="mt-4 rounded-2xl bg-stone-50 p-4 text-sm">
              <p className="font-semibold">{booking.clientName}</p>
              <p className="mt-1 text-stone-600">{actionService}</p>
              <p className="mt-2 text-xs text-stone-500">{actionDate} · {booking.startTime}–{booking.endTime}</p>
            </div>
            <p className={`mt-4 text-xs leading-5 ${pendingAction === 'cancelled' ? 'text-rose-800' : 'text-stone-600'}`}>
              {pendingAction === 'completed'
                ? 'This booking will be removed from the active calendar. Its record will remain in your booking history.'
                : 'This booking will be removed from the active calendar, and its time slot will become available again. Its record will remain in your booking history.'}
            </p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setPendingAction(null)} disabled={busy}
                className="min-h-11 rounded-full border border-stone-300 bg-white px-4 text-xs font-semibold uppercase tracking-wide hover:bg-stone-50 disabled:opacity-50">
                {pendingAction === 'completed' ? 'Keep Booking' : 'Go Back'}
              </button>
              <button type="button" onClick={confirmAction} disabled={busy}
                className={`min-h-11 rounded-full px-4 text-xs font-semibold uppercase tracking-wide text-white disabled:cursor-wait disabled:opacity-60 ${pendingAction === 'cancelled' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-emerald-700 hover:bg-emerald-800'}`}>
                {busy
                  ? 'Updating…'
                  : pendingAction === 'completed'
                    ? 'Confirm Completed'
                    : 'Confirm Cancellation'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
