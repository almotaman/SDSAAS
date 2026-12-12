'use client';

import { useCallback, useEffect, useState } from 'react';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';
import { createAdminJwt, signOutAdmin } from '@/lib/adminClient';
import BookingQrScanner from '@/components/BookingQrScanner';
import type { Booking } from '@/types/booking';

interface TeamMemberInfo {
  name: string;
  role: string;
  providerName: string;
}

interface TeamOpsSetupState {
  hasOpsBotConfigured: boolean;
  opsBotUsername: string;
  hasOpsPasscode: boolean;
  hasOpsTelegramLinked: boolean;
}

export default function TeamDashboard() {
  const [rows, setRows] = useState<Booking[]>([]);
  const [member, setMember] = useState<TeamMemberInfo | null>(null);
  const [opsState, setOpsState] = useState<TeamOpsSetupState | null>(null);
  const [passcode, setPasscode] = useState('');
  const [opsLink, setOpsLink] = useState('');
  const [opsNotice, setOpsNotice] = useState('');

  const refreshBookings = useCallback(async () => {
    const jwt = await createAdminJwt();
    const [bookingsRes, opsRes] = await Promise.all([
      fetch('/api/team/bookings', { cache: 'no-store', headers: { Authorization: `Bearer ${jwt}` } }),
      fetch('/api/team/ops-setup', { cache: 'no-store', headers: { Authorization: `Bearer ${jwt}` } }),
    ]);
    if (!bookingsRes.ok) throw new Error('Team session expired.');
    const result = (await bookingsRes.json()) as { bookings: Booking[]; member: TeamMemberInfo };
    setRows(result.bookings);
    setMember(result.member);
    if (opsRes.ok) {
      const opsData = (await opsRes.json()) as TeamOpsSetupState;
      setOpsState(opsData);
    }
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
    const interval = window.setInterval(() => {
      if (!document.hidden) void safeRefresh();
    }, 10_000);
    const onFocus = () => {
      if (!document.hidden) void safeRefresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refreshBookings]);

  async function saveMyPasscode() {
    setOpsNotice('');
    try {
      const jwt = await createAdminJwt();
      const response = await fetch('/api/team/ops-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ action: 'set_passcode', passcode: passcode.trim() }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not update passcode.');
      setPasscode('');
      setOpsState((prev) => (prev ? { ...prev, hasOpsPasscode: true } : prev));
      setOpsNotice('Personal Ops Passcode saved.');
    } catch (error) {
      setOpsNotice(error instanceof Error ? error.message : 'Could not update passcode.');
    }
  }

  async function generateMyTelegramLink() {
    setOpsNotice('');
    try {
      const jwt = await createAdminJwt();
      const response = await fetch('/api/team/ops-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ action: 'create_link' }),
      });
      const data = (await response.json()) as { opsLinkUrl?: string; error?: string };
      if (!response.ok || !data.opsLinkUrl) throw new Error(data.error || 'Could not create link.');
      setOpsLink(data.opsLinkUrl);
      setOpsNotice('One-time Connect Telegram link created below.');
    } catch (error) {
      setOpsNotice(error instanceof Error ? error.message : 'Could not create link.');
    }
  }

  return (
    <main className="min-h-screen bg-paper p-5 text-ink">
      <header className="flex justify-between rounded-2xl bg-white p-5">
        <div>
          <p className="font-display text-2xl">{member?.providerName || 'Team dashboard'}</p>
          <p className="text-sm">{member?.name} · {member?.role}</p>
        </div>
        <button
          onClick={() =>
            void signOutAdmin()
              .catch(() => undefined)
              .then(() => fetch('/api/team/accept-invite', { method: 'DELETE' }))
              .finally(() => location.replace('/team/login'))
          }
          className="rounded-full border px-4 py-2"
        >
          Sign Out
        </button>
      </header>

      <div className="mt-5">
        <BookingQrScanner endpoint="/api/team/redeem-qr" onSuccess={() => refreshBookings()} />
      </div>

      {opsState && (
        <section className="mt-5 rounded-2xl bg-white p-5">
          <h2 className="font-display text-2xl">Telegram Ops Access</h2>
          <p className="mt-1 text-sm text-stone-600">
            {opsState.hasOpsBotConfigured
              ? `Studio Ops Bot: @${opsState.opsBotUsername} · ${opsState.hasOpsTelegramLinked ? 'Telegram Linked' : 'Not Linked'}`
              : 'The studio owner has not connected an Ops Telegram Bot yet.'}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              type="password"
              maxLength={12}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={opsState.hasOpsPasscode ? 'Rotate passcode (4-12)' : 'Set passcode (4-12)'}
              className="rounded-xl border px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={passcode.trim().length < 4}
              onClick={() => void saveMyPasscode()}
              className="rounded-full bg-[#1C1917] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              {opsState.hasOpsPasscode ? 'Rotate My Passcode' : 'Set My Passcode'}
            </button>
            <button
              type="button"
              disabled={!opsState.hasOpsBotConfigured || !opsState.hasOpsPasscode}
              onClick={() => void generateMyTelegramLink()}
              className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              Connect Staff Telegram
            </button>
          </div>
          {opsNotice && <p role="status" className="mt-2 text-sm text-stone-700">{opsNotice}</p>}
          {opsLink && (
            <div className="mt-2 rounded-xl bg-emerald-50 p-3 text-xs">
              <a href={opsLink} target="_blank" rel="noreferrer" className="font-bold text-emerald-900 underline break-all">
                {opsLink}
              </a>
            </div>
          )}
        </section>
      )}

      <section className="mt-5 rounded-2xl bg-white p-5">
        <h2 className="font-display text-2xl">Upcoming bookings</h2>
        {rows.length === 0 && <p className="py-4 text-sm text-stone-500">No upcoming bookings.</p>}
        {rows.map((booking) => (
          <div key={booking.$id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3">
            <p>{booking.bookingDate} · {booking.startTime} · {booking.clientName}</p>
            {booking.bookingStatus === 'checked_in' || booking.qrStatus === 'used' ? (
              <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-bold text-teal-900">Checked In</span>
            ) : (
              <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">{booking.bookingStatus}</span>
            )}
          </div>
        ))}
      </section>
    </main>
  );
}
