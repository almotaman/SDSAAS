'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';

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
    <main className="grid min-h-screen place-items-center bg-paper p-5">
      <section className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-xl bg-emerald-100 text-emerald-800">
          <Check size={28} strokeWidth={1.75} />
        </div>
        <p className="eyebrow mt-5">{studioName}</p>
        <h1 className="mt-2 font-display text-3xl text-ink">Checked in</h1>
        <p className="mt-3 text-stone-600">Welcome, {clientName}.</p>
        <p className="mt-2 font-medium text-stone-800">{serviceName}</p>
        {checkedInAt && <p className="mt-4 text-sm text-stone-500 tabular-nums">Checked in at <bdi dir="ltr">{new Date(checkedInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</bdi></p>}
      </section>
    </main>
  );
}
