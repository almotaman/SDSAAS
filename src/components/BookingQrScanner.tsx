'use client';

import { useEffect, useRef, useState } from 'react';
import { adminFetch } from '@/lib/adminClient';
import type { Booking } from '@/types/booking';

export function normalizeBookingQrToken(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split('/').filter(Boolean);
    const checkInIndex = segments.lastIndexOf('check-in');
    if (checkInIndex >= 0 && segments[checkInIndex + 1]) {
      return decodeURIComponent(segments[checkInIndex + 1]);
    }
  } catch {
    // Raw QR tokens are not URLs.
  }
  return trimmed.replace(/\/+$/, '');
}

export default function BookingQrScanner({
  endpoint = '/api/admin/bookings/redeem-qr',
}: {
  endpoint?: string;
}) {
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [active, setActive] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    void (async () => {
      try {
        const Detector = (window as unknown as {
          BarcodeDetector?: new (options: { formats: string[] }) => {
            detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
          };
        }).BarcodeDetector;
        if (!Detector) throw new Error('Camera scanning is not supported in this browser. Enter the code manually.');
        const detector = new Detector({ formats: ['qr_code'] });
        stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (video.current) video.current.srcObject = stream.current;
        await video.current?.play();
        while (!stop && video.current) {
          const codes = await detector.detect(video.current);
          if (codes[0]?.rawValue) {
            setToken(normalizeBookingQrToken(codes[0].rawValue));
            setActive(false);
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Camera permission was denied. Enter the code manually.');
        setActive(false);
      }
    })();
    return () => {
      stop = true;
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    };
  }, [active]);

  async function redeem() {
    setMessage('');
    setBooking(null);
    try {
      const result = await adminFetch<{ booking: Booking }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ token: normalizeBookingQrToken(token) }),
      });
      setBooking(result.booking);
      setMessage('Booking checked in. This QR code is now used.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Invalid or already-used code.');
    }
  }

  return (
    <section className="rounded-2xl border bg-white p-4">
      <h3 className="font-display text-xl">Check-In QR Scanner</h3>
      {active && <video ref={video} muted playsInline className="mt-3 max-h-64 w-full rounded-xl bg-black" />}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => setActive((value) => !value)} className="rounded-full bg-[#1C1917] px-4 py-2 text-sm font-semibold text-white">
          {active ? 'Stop camera' : 'Scan with camera'}
        </button>
        <input value={token} onChange={(event) => setToken(event.target.value)} placeholder="Enter booking QR code" className="min-w-52 rounded-xl border p-2" />
        <button onClick={() => void redeem()} disabled={!token} className="rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50">Redeem once</button>
      </div>
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
      {booking && <p className="mt-1 text-sm font-semibold">{booking.clientName} · {booking.bookingDate} · {booking.startTime}</p>}
    </section>
  );
}
