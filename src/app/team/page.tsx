'use client';

import { useCallback, useEffect, useState } from 'react';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';
import { createAdminJwt, signOutAdmin } from '@/lib/adminClient';
import BookingQrScanner from '@/components/BookingQrScanner';
import type { Booking } from '@/types/booking';

interface TeamMemberInfo { name: string; role: string; providerName: string }

export default function TeamDashboard() {
  const [rows, setRows] = useState<Booking[]>([]);
  const [member, setMember] = useState<TeamMemberInfo | null>(null);

  const refreshBookings = useCallback(async () => {
    const jwt = await createAdminJwt();
    const response = await fetch('/api/team/bookings', { cache: 'no-store', headers: { Authorization: `Bearer ${jwt}` } });
    if (!response.ok) throw new Error('Team session expired.');
    const result = await response.json() as { bookings: Booking[]; member: TeamMemberInfo };
    setRows(result.bookings);
    setMember(result.member);
  }, []);

  useEffect(() => {
    let mounted = true;
    const safeRefresh = async () => {
      try {
        await new Account(getAppwriteServices().client).get();
        await refreshBookings();
      } catch {
        if (mounted) location.replace('/team/login');
      }
    };
    void safeRefresh();
    const interval = window.setInterval(() => { if (!document.hidden) void safeRefresh(); }, 10_000);
    const onFocus = () => { if (!document.hidden) void safeRefresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refreshBookings]);

  return (
    <main className="min-h-screen bg-paper p-5 text-ink">
      <header className="flex justify-between rounded-2xl bg-white p-5">
        <div>
          <p className="font-display text-2xl">{member?.providerName || 'Team dashboard'}</p>
          <p className="text-sm">{member?.name} · {member?.role}</p>
        </div>
        <button onClick={() => void signOutAdmin().then(() => fetch('/api/superadmin/session', { method: 'DELETE' })).finally(() => location.replace('/team/login'))} className="rounded-full border px-4 py-2">Sign Out</button>
      </header>
      <div className="mt-5"><BookingQrScanner endpoint="/api/team/redeem-qr" onSuccess={() => refreshBookings()} /></div>
      <section className="mt-5 rounded-2xl bg-white p-5">
        <h2 className="font-display text-2xl">Upcoming bookings</h2>
        {rows.length === 0 && <p className="py-4 text-sm text-stone-500">No upcoming bookings.</p>}
        {rows.map((booking) => (
          <div key={booking.$id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3">
            <p>{booking.bookingDate} · {booking.startTime} · {booking.clientName}</p>
            {booking.bookingStatus === 'checked_in' || booking.qrStatus === 'used'
              ? <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-bold text-teal-900">Checked In</span>
              : <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">{booking.bookingStatus}</span>}
          </div>
        ))}
      </section>
    </main>
  );
}
