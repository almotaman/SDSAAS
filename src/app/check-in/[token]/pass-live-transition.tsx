'use client';

import { useEffect, useState, type ReactNode } from 'react';

interface PassLiveTransitionProps {
  token: string;
  studioName: string;
  clientName: string;
  serviceName: string;
  initialStatus?: string;
  initialUsedAt?: string;
  children: ReactNode;
}

export default function PassLiveTransition({ token, studioName, clientName, serviceName, initialStatus, initialUsedAt, children }: PassLiveTransitionProps) {
  const [checkedInAt, setCheckedInAt] = useState<string | null>(initialStatus === 'used' ? initialUsedAt ?? null : null);
  const [complete, setComplete] = useState(initialStatus === 'used');

  useEffect(() => {
    if (complete) return;
    let mounted = true;
    const check = async () => {
      try {
        const response = await fetch(`/api/check-in/${encodeURIComponent(token)}/status`, { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json() as { status?: string; bookingStatus?: string; qrUsedAt?: string | null };
        if (mounted && (data.status === 'used' || data.bookingStatus === 'checked_in')) {
          setCheckedInAt(data.qrUsedAt ?? new Date().toISOString());
          setComplete(true);
        }
      } catch {
        // Keep the pass visible and retry on the next poll.
      }
    };
    void check();
    const interval = window.setInterval(() => void check(), 4000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, [complete, token]);

  if (!complete) return <>{children}</>;
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f2ec] p-5">
      <section className="w-full max-w-md rounded-[2rem] border border-[#e7d8c6] bg-white p-8 text-center shadow-xl">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-3xl text-emerald-800">✓</div>
        <p className="mt-5 text-xs font-bold uppercase tracking-[.25em] text-[#9b7653]">{studioName}</p>
        <h1 className="mt-3 font-display text-3xl text-[#271d1a]">Thank You! You’re Checked In</h1>
        <p className="mt-3 text-stone-600">We’re happy to welcome you, {clientName}.</p>
        <p className="mt-2 font-semibold text-stone-800">{serviceName}</p>
        {checkedInAt && <p className="mt-4 text-sm text-stone-500">Checked in at {new Date(checkedInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>}
      </section>
    </main>
  );
}
