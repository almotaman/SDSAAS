'use client';

import { useEffect, useState } from 'react';
import { adminFetch } from '@/lib/adminClient';
import type { Booking } from '@/types/booking';

export default function StaffRedeem({ providerId, token }: { providerId: string; token: string }) {
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        await adminFetch(`/api/check-in/staff-access?providerId=${encodeURIComponent(providerId)}`);
        if (mounted) setAllowed(true);
        return;
      } catch {
        try {
          const response = await fetch(`/api/check-in/staff-access?providerId=${encodeURIComponent(providerId)}`, { cache: 'no-store', credentials: 'include' });
          if (mounted) setAllowed(response.ok);
        } catch {
          if (mounted) setAllowed(false);
        }
      }
    })();
    return () => { mounted = false; };
  }, [providerId]);

  async function redeem() {
    setBusy(true);
    setMessage('');
    try {
      try {
        await adminFetch<{ booking: Booking }>('/api/admin/bookings/redeem-qr', { method: 'POST', body: JSON.stringify({ token }) });
      } catch {
        const response = await fetch('/api/team/redeem-qr', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
        });
        const payload = await response.json() as { error?: string };
        if (!response.ok) throw new Error(payload.error ?? 'Could not redeem this pass.');
      }
      setMessage('Client checked in successfully.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign in as this shop’s staff to redeem.');
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return null;
  return (
    <div className="mt-5">
      <button disabled={busy} onClick={() => void redeem()} className="w-full rounded-full bg-[#1C1917] px-5 py-3 font-semibold text-white disabled:opacity-50">
        {busy ? 'Checking in…' : 'Staff Action: Redeem & Check In Client'}
      </button>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </div>
  );
}
