'use client';

import type { BrowserQRCodeReader } from '@zxing/browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminFetch } from '@/lib/adminClient';
import type { Booking } from '@/types/booking';

export function normalizeBookingQrToken(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split('/').filter(Boolean);
    const checkInIndex = segments.lastIndexOf('check-in');
    if (checkInIndex >= 0 && segments[checkInIndex + 1]) return decodeURIComponent(segments[checkInIndex + 1]);
  } catch {
    // Raw QR tokens are not URLs.
  }
  return trimmed.replace(/\/+$/, '');
}

function isCameraConstraintError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'OverconstrainedError' || error.name === 'NotFoundError');
}

function cameraHelp(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access was denied. Open this page in Safari or Chrome and allow camera access, or enter the pass code manually.';
  }
  return 'Camera scanning is unavailable here. Open this page in Safari or Chrome, or enter the pass code manually.';
}

export default function BookingQrScanner({
  endpoint = '/api/admin/bookings/redeem-qr',
  onSuccess,
}: {
  endpoint?: string;
  onSuccess?: (booking: Booking) => void | Promise<void>;
}) {
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [active, setActive] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const reader = useRef<BrowserQRCodeReader | null>(null);
  const controls = useRef<{ stop: () => void } | null>(null);
  const resetTimer = useRef<number | undefined>(undefined);

  const stopCamera = useCallback(() => {
    controls.current?.stop();
    controls.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setCameraFailed(false);
    setMessage('');

    void (async () => {
      try {
        const getUserMedia = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
        if (!getUserMedia) throw new Error('unsupported-camera');
        let cameraStream: MediaStream;
        try {
          cameraStream = await getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        } catch (error) {
          if (!isCameraConstraintError(error)) throw error;
          cameraStream = await getUserMedia({ video: true, audio: false });
        }
        if (cancelled) {
          cameraStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = cameraStream;
        const element = video.current;
        if (!element) throw new Error('Camera preview could not be started.');
        element.srcObject = cameraStream;
        const [{ BrowserQRCodeReader: QrReader }] = await Promise.all([
          import('@zxing/browser'),
          element.play(),
        ]);
        reader.current = new QrReader();
        controls.current = await reader.current.decodeFromStream(cameraStream, element, (result) => {
          if (!result || cancelled) return;
          setToken(normalizeBookingQrToken(result.getText()));
          setActive(false);
        });
      } catch (error) {
        if (cancelled) return;
        setCameraFailed(true);
        setMessage(cameraHelp(error));
        setActive(false);
        stopCamera();
      }
    })();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [active, stopCamera]);

  useEffect(() => () => {
    if (resetTimer.current !== undefined) window.clearTimeout(resetTimer.current);
    stopCamera();
  }, [stopCamera]);

  async function redeem() {
    setMessage('');
    setBooking(null);
    setRedeeming(true);
    try {
      const result = await adminFetch<{ booking: Booking }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ token: normalizeBookingQrToken(token) }),
      });
      setBooking(result.booking);
      setMessage(`Checked In — ${result.booking.clientName}`);
      try {
        await onSuccess?.(result.booking);
      } catch {
        // A dashboard refresh failure does not undo a successful redemption.
      }
      if (resetTimer.current !== undefined) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => {
        setToken('');
        setBooking(null);
        setMessage('');
        setCameraFailed(false);
      }, 2500);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Invalid or already-used code.');
    } finally {
      setRedeeming(false);
    }
  }

  function retryCamera() {
    setCameraFailed(false);
    setMessage('');
    setActive(false);
    window.setTimeout(() => setActive(true), 0);
  }

  return (
    <section className="rounded-2xl border bg-white p-4">
      <h3 className="font-display text-xl">Check-In QR Scanner</h3>
      {active && <video ref={video} muted playsInline autoPlay className="mt-3 max-h-64 w-full rounded-xl bg-black object-cover" />}
      {booking && <p role="status" className="mt-3 rounded-xl bg-emerald-100 px-4 py-3 text-sm font-bold text-emerald-950">{message}</p>}
      {!booking && message && <p role="status" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">{message}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => { if (active) { setActive(false); stopCamera(); } else { setMessage(''); setActive(true); } }} className="rounded-full bg-[#1C1917] px-4 py-2 text-sm font-semibold text-white">
          {active ? 'Stop camera' : 'Scan with camera'}
        </button>
        {cameraFailed && <button onClick={retryCamera} className="rounded-full border px-4 py-2 text-sm font-semibold">Retry Camera</button>}
        <input value={token} onChange={(event) => setToken(event.target.value)} placeholder="Enter booking QR code" className="min-w-52 rounded-xl border p-2" />
        <button onClick={() => void redeem()} disabled={!token || redeeming} className="rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {redeeming ? 'Checking in…' : 'Redeem once'}
        </button>
      </div>
    </section>
  );
}
