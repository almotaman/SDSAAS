'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';
import { adminFetch, createAdminJwt, signOutAdmin } from '@/lib/adminClient';
import type { Booking, BookingStatus, PortfolioItem, Provider, Service, ServiceCategory, DepositStatus } from '@/types/booking';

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
const BOOKING_STATUSES: BookingStatus[] = ['pending', 'confirmed', 'completed', 'cancelled'];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat('en').format(value)} SDG`;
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; label: string } | null>(null);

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

  useEffect(() => () => {
    if (receiptPreview) URL.revokeObjectURL(receiptPreview.url);
  }, [receiptPreview]);

  async function logout() {
    try {
      await signOutAdmin();
      router.replace('/admin/login/');
    } catch (signOutError) {
      setError(messageOf(signOutError));
    }
  }

  async function showReceipt(booking: Booking) {
    setError('');
    try {
      const jwt = await createAdminJwt();
      const response = await fetch(`/api/admin/bookings/${encodeURIComponent(booking.$id)}/receipt/`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error ?? 'Could not open this receipt.');
      }
      if (receiptPreview) URL.revokeObjectURL(receiptPreview.url);
      setReceiptPreview({ url: URL.createObjectURL(await response.blob()), label: `${booking.clientName} deposit receipt` });
    } catch (previewError) {
      setError(messageOf(previewError));
    }
  }

  async function updateBooking(bookingId: string, patch: Partial<Pick<Booking, 'depositStatus' | 'bookingStatus'>>) {
    setError('');
    try {
      await adminFetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setNotice('Booking status updated.');
      await refresh();
    } catch (updateError) {
      setError(messageOf(updateError));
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

  async function updatePortfolioItem(itemId: string, patch: { featured: boolean } | null) {
    try {
      await adminFetch(`/api/admin/portfolio/${encodeURIComponent(itemId)}/`, patch
        ? { method: 'PATCH', body: JSON.stringify(patch) }
        : { method: 'DELETE' });
      setNotice(patch ? 'Portfolio item updated.' : 'Portfolio item deleted.');
      await refresh();
    } catch (saveError) {
      setError(messageOf(saveError));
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
            <div className="mb-5">
              <p className="eyebrow">Appointments & rental requests</p>
              <h2 className="section-title">Bookings queue</h2>
            </div>
            {data.bookings.length === 0 ? (
              <p className="rounded-2xl bg-white p-6 text-sm text-stone-600">No booking requests yet.</p>
            ) : (
              <div className="space-y-4">
                {data.bookings.map((booking) => {
                  const service = data.services.find((item) => item.$id === booking.serviceId);
                  return (
                    <article key={booking.$id} className="rounded-2xl bg-white p-5 shadow-sm">
                      <div className="flex flex-col justify-between gap-4 lg:flex-row">
                        <div>
                          <p className="eyebrow">{booking.bookingDate} · {booking.startTime}–{booking.endTime}</p>
                          <h3 className="mt-2 font-display text-2xl">{booking.clientName}</h3>
                          <p className="mt-1 text-sm text-stone-600">{service?.title ?? 'Service'} · {booking.locationMode === 'home' ? 'Home visit' : 'Studio'}</p>
                          <p className="mt-1 text-sm text-stone-600">{booking.clientWhatsapp}</p>
                          {booking.clientAddress && <p className="mt-1 text-sm text-stone-600">{booking.clientAddress}</p>}
                          {booking.notes && <p className="mt-3 rounded-xl bg-stone-50 p-3 text-sm text-stone-600">{booking.notes}</p>}
                          <p className="mt-3 text-sm font-semibold">{formatPrice(booking.totalPrice)} · deposit {formatPrice(booking.depositRequired)}</p>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 lg:min-w-72 lg:grid-cols-1">
                          <label className="text-xs font-semibold text-stone-600">
                            Booking status
                            <select className="field-input mt-1" value={booking.bookingStatus} onChange={(event) => void updateBooking(booking.$id, { bookingStatus: event.target.value as BookingStatus })}>
                              {BOOKING_STATUSES.map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                            </select>
                          </label>
                          <label className="text-xs font-semibold text-stone-600">
                            Deposit status
                            <select className="field-input mt-1" value={booking.depositStatus} onChange={(event) => void updateBooking(booking.$id, { depositStatus: event.target.value as DepositStatus })}>
                              {DEPOSIT_STATUSES.map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                            </select>
                          </label>
                          {booking.depositReceiptUrl && (
                            <button type="button" onClick={() => void showReceipt(booking)} className="rounded-xl border border-stone-200 px-4 py-3 text-xs font-semibold sm:col-span-2 lg:col-span-1">
                              View deposit receipt
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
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
              <label className="text-xs font-semibold text-stone-600">Image upload<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" required className="field-input mt-1 file:mr-3 file:rounded-full file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs" /></label>
              <label className="text-xs font-semibold text-stone-600">Sort order<input name="sortOrder" type="number" min="0" defaultValue="0" className="field-input mt-1" /></label>
              <label className="flex items-center gap-2 self-end pb-3 text-xs font-semibold text-stone-600"><input name="featured" type="checkbox" className="accent-stone-900" /> Feature on profile</label>
              <button type="submit" className="primary-button bg-ink sm:col-span-2 lg:col-span-3">Upload portfolio image</button>
            </form>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.portfolio.map((item) => (
                <article key={item.$id} className="overflow-hidden rounded-2xl bg-white">
                  <img src={item.imageUrl} alt={item.title} className="aspect-[1.2/1] w-full object-cover" />
                  <div className="p-4">
                    <p className="eyebrow">{item.category.replace('_', ' ')}</p>
                    <h3 className="mt-1 font-display text-xl">{item.title}</h3>
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-xs font-semibold">
                        <input type="checkbox" checked={item.featured} onChange={(event) => void updatePortfolioItem(item.$id, { featured: event.target.checked })} />
                        Featured
                      </label>
                      <button type="button" onClick={() => void updatePortfolioItem(item.$id, null)} className="text-xs font-semibold text-rose-700 underline underline-offset-2">Delete</button>
                    </div>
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

      {receiptPreview && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-4" role="dialog" aria-modal="true" aria-label={receiptPreview.label}>
          <div className="flex h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white p-3">
            <div className="flex items-center justify-between px-2 pb-3">
              <h2 className="font-semibold">{receiptPreview.label}</h2>
              <button type="button" onClick={() => { URL.revokeObjectURL(receiptPreview.url); setReceiptPreview(null); }} className="rounded-full border border-stone-200 px-3 py-1.5 text-xs font-semibold">Close</button>
            </div>
            <iframe title={receiptPreview.label} src={receiptPreview.url} className="min-h-0 flex-1 rounded-xl border border-stone-200" />
          </div>
        </div>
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
