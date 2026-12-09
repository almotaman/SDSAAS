'use client';

import { useEffect, useMemo, useState } from 'react';
import { calculateDepositAmount, type Provider, type Service } from '@/types/booking';
import { servicePriceLines, formatCurrency } from '@/lib/currencyPricing';
import { categoryLabel } from '@/lib/categories';

declare global {
  interface Window { Telegram?: { WebApp?: { initData: string; initDataUnsafe?: { user?: { first_name?: string; last_name?: string } }; ready: () => void; expand: () => void; close: () => void } } }
}

interface Props { provider: Provider; services: Service[]; mode: 'book' | 'edit' | 'cancel' }
interface MiniBooking { $id: string; bookingDate: string; startTime: string; endTime: string; bookingStatus: string; serviceId: string }

export default function TelegramMiniApp({ provider, services, mode }: Props) {
  const [initData, setInitData] = useState('');
  const [userName, setUserName] = useState('');
  const [serviceId, setServiceId] = useState(mode === 'book' ? '' : services[0]?.$id ?? '');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showComparison, setShowComparison] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [currency, setCurrency] = useState<'EGP' | 'SDG'>(() => {
    const firstLine = services[0] ? servicePriceLines(provider, services[0])[0] : undefined;
    return firstLine?.currency === 'EGP' ? 'EGP' : 'SDG';
  });
  const [slots, setSlots] = useState<string[]>([]);
  const [bookings, setBookings] = useState<MiniBooking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const service = services.find((entry) => entry.$id === serviceId) ?? (mode === 'book' ? undefined : services[0]);
  const prices = useMemo(() => service ? servicePriceLines(provider, service) : [], [provider, service]);
  const categories = useMemo(() => ['All', ...new Set(services.map((entry) => entry.category).filter(Boolean))], [services]);
  const filteredServices = useMemo(() => {
    const query = search.trim().toLowerCase();
    return services.filter((entry) =>
      (category === 'All' || entry.category === category) &&
      (!query || `${entry.title} ${entry.description ?? ''}`.toLowerCase().includes(query)),
    );
  }, [services, category, search]);
  const comparedServices = compareIds.map((id) => services.find((entry) => entry.$id === id)).filter((entry): entry is Service => Boolean(entry));

  function chooseService(entry: Service) {
    setServiceId(entry.$id);
    setTime('');
    const servicePrices = servicePriceLines(provider, entry);
    setCurrency((current) => servicePrices.some((line) => line.currency === current)
      ? current
      : servicePrices[0]?.currency === 'EGP' ? 'EGP' : 'SDG');
  }

  function toggleComparison(entry: Service) {
    setCompareIds((current) => current.includes(entry.$id)
      ? current.filter((id) => id !== entry.$id)
      : current.length < 3 ? [...current, entry.$id] : current);
  }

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
    let active = true;
    setSlots([]);
    void fetch(`/api/slots?${new URLSearchParams({ providerId: provider.$id, date, serviceId: targetService.$id })}`, { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => { if (active) setSlots((data.slots ?? []).map((slot: { startTime: string }) => slot.startTime)); })
      .catch(() => { if (active) setSlots([]); });
    return () => { active = false; };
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
          <div>
            <div className="flex items-end justify-between gap-3">
              <div><h2 className="text-lg font-bold">Service catalog</h2><p className="mt-1 text-xs text-stone-500">Compare the price, time, and deposit before choosing.</p></div>
              <button type="button" disabled={compareIds.length < 2} onClick={() => setShowComparison((open) => !open)} className="shrink-0 rounded-full border border-stone-300 px-3 py-2 text-xs font-semibold disabled:opacity-40">{showComparison ? 'Hide comparison' : `Compare (${compareIds.length})`}</button>
            </div>
            <label className="mt-4 block text-xs font-semibold">Search services<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or detail" className="mt-2 w-full rounded-xl border p-3 text-sm" /></label>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Filter services by category">
              {categories.map((entry) => <button type="button" key={entry} onClick={() => setCategory(entry)} aria-pressed={category === entry} className={`shrink-0 rounded-full px-3 py-2 text-xs font-semibold ${category === entry ? 'bg-[#271d1a] text-white' : 'bg-stone-100 text-stone-700'}`}>{entry === 'All' ? 'All services' : categoryLabel(entry)}</button>)}
            </div>
            <div className="mt-3 space-y-3">
              {filteredServices.map((entry) => {
                const servicePrices = servicePriceLines(provider, entry);
                return <article key={entry.$id} className={`rounded-2xl border p-4 ${serviceId === entry.$id ? 'border-amber-700 ring-1 ring-amber-700' : 'border-stone-200'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div><span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-900">{categoryLabel(entry.category)}</span><h3 className="mt-2 font-bold">{entry.title}</h3></div>
                    <label className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-stone-600"><input type="checkbox" checked={compareIds.includes(entry.$id)} onChange={() => toggleComparison(entry)} aria-label={`Add ${entry.title} to comparison`} />Compare</label>
                  </div>
                  {entry.description && <p className="mt-2 text-xs leading-5 text-stone-600">{entry.description}</p>}
                  <p className="mt-2 text-xs text-stone-500">Duration · {entry.durationMinutes} min</p>
                  <div className="mt-3 space-y-2 rounded-xl bg-stone-50 p-3 text-xs">
                    {servicePrices.map((line) => {
                      const deposit = Math.min(line.amount, entry.depositAmount > 0 ? entry.depositAmount : calculateDepositAmount(line.amount, provider.depositPercent));
                      return <div key={line.currency} className="grid grid-cols-3 gap-2">
                        <p><span className="block text-[10px] text-stone-500">Full price</span><strong>{formatCurrency(line.amount, line.currency)}</strong></p>
                        <p><span className="block text-[10px] text-stone-500">Deposit</span><strong>{formatCurrency(deposit, line.currency)}</strong></p>
                        <p><span className="block text-[10px] text-stone-500">Due at studio</span><strong>{formatCurrency(Math.max(0, line.amount - deposit), line.currency)}</strong></p>
                      </div>;
                    })}
                  </div>
                  <button type="button" onClick={() => chooseService(entry)} aria-pressed={serviceId === entry.$id} className={`mt-3 w-full rounded-full p-3 text-sm font-bold ${serviceId === entry.$id ? 'bg-amber-100 text-amber-950' : 'bg-[#1c1917] text-white'}`}>{serviceId === entry.$id ? 'Selected' : 'Select service'}</button>
                </article>;
              })}
              {filteredServices.length === 0 && <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-600">No services match that search.</p>}
            </div>
            {compareIds.length === 3 && <p className="mt-2 text-[11px] text-stone-500">Compare up to three services at a time.</p>}
            {showComparison && comparedServices.length > 1 && <div className="mt-4 overflow-x-auto rounded-2xl border border-stone-200 p-3">
              <table className="min-w-full text-left text-xs">
                <thead><tr><th className="p-2 text-stone-500">Compare</th>{comparedServices.map((entry) => <th key={entry.$id} className="min-w-32 p-2 align-top font-bold">{entry.title}</th>)}</tr></thead>
                <tbody>
                  <tr className="border-t"><th className="p-2 font-medium text-stone-500">Duration</th>{comparedServices.map((entry) => <td key={entry.$id} className="p-2">{entry.durationMinutes} min</td>)}</tr>
                  <tr className="border-t"><th className="p-2 font-medium text-stone-500">Full price</th>{comparedServices.map((entry) => <td key={entry.$id} className="p-2">{servicePriceLines(provider, entry).map((line) => <span key={line.currency} className="block">{formatCurrency(line.amount, line.currency)}</span>)}</td>)}</tr>
                  <tr className="border-t"><th className="p-2 font-medium text-stone-500">Deposit</th>{comparedServices.map((entry) => <td key={entry.$id} className="p-2">{servicePriceLines(provider, entry).map((line) => <span key={line.currency} className="block">{formatCurrency(Math.min(line.amount, entry.depositAmount > 0 ? entry.depositAmount : calculateDepositAmount(line.amount, provider.depositPercent)), line.currency)}</span>)}</td>)}</tr>
                  <tr className="border-t"><th className="p-2 font-medium text-stone-500">Due at studio</th>{comparedServices.map((entry) => <td key={entry.$id} className="p-2">{servicePriceLines(provider, entry).map((line) => <span key={line.currency} className="block">{formatCurrency(Math.max(0, line.amount - Math.min(line.amount, entry.depositAmount > 0 ? entry.depositAmount : calculateDepositAmount(line.amount, provider.depositPercent))), line.currency)}</span>)}</td>)}</tr>
                </tbody>
              </table>
            </div>}
          </div>
          {service && <>
            <div className="rounded-2xl bg-amber-50 p-4 text-sm">
              <p className="font-bold">{service.title} selected</p>
              {prices.length > 1 && <label className="mt-3 block text-xs font-semibold">Currency<select value={currency} onChange={(e) => setCurrency(e.target.value as 'EGP'|'SDG')} className="mt-2 w-full rounded-xl border bg-white p-3 text-sm">{prices.map((line) => <option value={line.currency} key={line.currency}>{line.currency}</option>)}</select></label>}
              {(() => {
                const line = prices.find((price) => price.currency === currency) ?? prices[0];
                if (!line) return null;
                const deposit = Math.min(line.amount, service.depositAmount > 0 ? service.depositAmount : calculateDepositAmount(line.amount, provider.depositPercent));
                return <p className="mt-2 text-xs text-stone-700">Full price {formatCurrency(line.amount, line.currency)} · Deposit {formatCurrency(deposit, line.currency)} · Due at studio {formatCurrency(Math.max(0, line.amount - deposit), line.currency)}</p>;
              })()}
            </div>
            <label className="block text-sm font-semibold">Date<input type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} className="mt-2 w-full rounded-xl border p-3" /></label>
            <label className="block text-sm font-semibold">Available time<select value={time} onChange={(e) => setTime(e.target.value)} className="mt-2 w-full rounded-xl border p-3"><option value="">Choose a slot</option>{slots.map((slot) => <option key={slot}>{slot}</option>)}</select></label>
            <button disabled={busy || !date || !time || !userName.trim()} onClick={() => void submit({ action: 'book', serviceId: service.$id, bookingDate: date, startTime: time, currency, clientName: userName })} className="w-full rounded-full bg-[#1c1917] p-3 font-bold text-white disabled:opacity-50">{busy ? 'Booking…' : 'Book this slot'}</button>
          </>}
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
