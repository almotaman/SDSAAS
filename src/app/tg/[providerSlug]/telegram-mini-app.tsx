'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Provider, Service } from '@/types/booking';
import { servicePriceLines, formatCurrency } from '@/lib/currencyPricing';

declare global {
  interface Window { Telegram?: { WebApp?: { initData: string; initDataUnsafe?: { user?: { first_name?: string; last_name?: string } }; ready: () => void; expand: () => void; close: () => void } } }
}

interface Props { provider: Provider; services: Service[]; mode: 'book' | 'edit' | 'cancel' }
interface MiniBooking { $id: string; bookingDate: string; startTime: string; endTime: string; bookingStatus: string; serviceId: string }

export default function TelegramMiniApp({ provider, services, mode }: Props) {
  const [initData, setInitData] = useState('');
  const [userName, setUserName] = useState('');
  const [serviceId, setServiceId] = useState(services[0]?.$id ?? '');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>('EGP');
  const [slots, setSlots] = useState<string[]>([]);
  const [bookings, setBookings] = useState<MiniBooking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const service = services.find((entry) => entry.$id === serviceId) ?? services[0];
  const prices = useMemo(() => service ? servicePriceLines(provider, service) : [], [provider, service]);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    webApp.ready();
    webApp.expand();
    setInitData(webApp.initData);
    setUserName(`${webApp.initDataUnsafe?.user?.first_name ?? ''} ${webApp.initDataUnsafe?.user?.last_name ?? ''}`.trim());
  }, []);

  useEffect(() => {
    if (mode === 'book') return;
    void request({ action: 'list' }).then((data) => setBookings(data.bookings ?? [])).catch((e) => setError(e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initData]);

  useEffect(() => {
    if (mode !== 'book' && mode !== 'edit') return;
    const targetService = mode === 'edit' ? services.find((entry) => entry.$id === bookings.find((booking) => booking.$id === selectedBooking)?.serviceId) : service;
    if (!targetService || !date) { setSlots([]); return; }
    void fetch(`/api/providers/${encodeURIComponent(provider.$id)}/availability/?${new URLSearchParams({ date, serviceId: targetService.$id })}`)
      .then((response) => response.json())
      .then((data) => setSlots((data.slots ?? []).map((slot: { startTime: string }) => slot.startTime)))
      .catch(() => setSlots([]));
  }, [mode, service, services, provider.$id, date, bookings, selectedBooking]);

  async function request(body: Record<string, unknown>) {
    const response = await fetch(`/api/tg/${encodeURIComponent(provider.slug)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, initData }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not complete the request.');
    return data;
  }

  async function submit(body: Record<string, unknown>) {
    setBusy(true); setError('');
    try {
      const result = await request(body);
      if (result.close) window.Telegram?.WebApp?.close();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not complete the request.'); }
    finally { setBusy(false); }
  }

  if (!initData) return <main className="mx-auto max-w-lg p-5"><h1 className="font-display text-2xl">Open this booking page inside Telegram.</h1></main>;
  return (
    <main className="mx-auto min-h-screen max-w-lg bg-[#fbf8f4] p-4 text-stone-900">
      <header className="rounded-3xl bg-[#271d1a] p-5 text-white"><p className="text-xs uppercase tracking-widest text-amber-200">Zahya · Telegram</p><h1 className="mt-2 font-display text-3xl">{provider.name}</h1><p className="mt-1 text-sm text-white/85">{mode === 'book' ? 'Choose a service and time.' : mode === 'edit' ? 'Reschedule an upcoming appointment.' : 'Manage an upcoming appointment.'}</p></header>
      {error && <p role="alert" className="mt-4 rounded-xl bg-rose-100 p-3 text-sm text-rose-900">{error}</p>}
      {mode === 'book' ? (
        <section className="mt-4 space-y-4 rounded-3xl bg-white p-5">
          <label className="block text-sm font-semibold">Your name<input value={userName} onChange={(e) => setUserName(e.target.value)} className="mt-2 w-full rounded-xl border p-3" /></label>
          <label className="block text-sm font-semibold">Service<select value={serviceId} onChange={(e) => { setServiceId(e.target.value); setTime(''); }} className="mt-2 w-full rounded-xl border p-3">{services.map((entry) => <option value={entry.$id} key={entry.$id}>{entry.title}</option>)}</select></label>
          {prices.length > 1 && <label className="block text-sm font-semibold">Currency<select value={currency} onChange={(e) => setCurrency(e.target.value as 'EGP'|'SDG')} className="mt-2 w-full rounded-xl border p-3"><option value="EGP">EGP</option><option value="SDG">SDG</option></select></label>}
          {service && <p className="text-sm">Price: {formatCurrency(prices.find((line) => line.currency === currency)?.amount ?? prices[0]?.amount ?? 0, currency)}</p>}
          <label className="block text-sm font-semibold">Date<input type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} className="mt-2 w-full rounded-xl border p-3" /></label>
          <label className="block text-sm font-semibold">Available time<select value={time} onChange={(e) => setTime(e.target.value)} className="mt-2 w-full rounded-xl border p-3"><option value="">Choose a slot</option>{slots.map((slot) => <option key={slot}>{slot}</option>)}</select></label>
          <button disabled={busy || !service || !date || !time || !userName.trim()} onClick={() => void submit({ action: 'book', serviceId: service!.$id, bookingDate: date, startTime: time, currency, clientName: userName })} className="w-full rounded-full bg-[#1c1917] p-3 font-bold text-white disabled:opacity-50">{busy ? 'Booking…' : 'Book this slot'}</button>
        </section>
      ) : (
        <section className="mt-4 space-y-3 rounded-3xl bg-white p-5">
          {bookings.length === 0 && <p className="text-sm text-stone-600">No upcoming bookings were found.</p>}
          {bookings.map((booking) => <article key={booking.$id} className="rounded-2xl border p-4"><label className="flex gap-3 text-sm"><input type="radio" checked={selectedBooking === booking.$id} onChange={() => { setSelectedBooking(booking.$id); setDate(''); setTime(''); }} /><span>{services.find((entry) => entry.$id === booking.serviceId)?.title} · {booking.bookingDate} · {booking.startTime} <b className="ml-1">{booking.bookingStatus}</b></span></label></article>)}
          {mode === 'edit' && selectedBooking && <><label className="block text-sm font-semibold">New date<input type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} className="mt-2 w-full rounded-xl border p-3" /></label><label className="block text-sm font-semibold">Available time<select value={time} onChange={(e) => setTime(e.target.value)} className="mt-2 w-full rounded-xl border p-3"><option value="">Choose a slot</option>{slots.map((slot) => <option key={slot}>{slot}</option>)}</select></label><button disabled={busy || !time || !date} onClick={() => void submit({ action: 'edit', bookingId: selectedBooking, serviceId: bookings.find((b) => b.$id === selectedBooking)?.serviceId, bookingDate: date, startTime: time })} className="w-full rounded-full bg-[#1c1917] p-3 font-bold text-white disabled:opacity-50">Save new time</button></>}
          {mode === 'cancel' && selectedBooking && <button disabled={busy} onClick={() => void submit({ action: 'cancel', bookingId: selectedBooking })} className="w-full rounded-full bg-rose-800 p-3 font-bold text-white disabled:opacity-50">Cancel booking</button>}
        </section>
      )}
    </main>
  );
}
