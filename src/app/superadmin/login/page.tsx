'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Account, ID } from 'appwrite';
import { useRouter } from 'next/navigation';
import { getAppwriteServices } from '@/lib/appwrite';
import { createAdminJwt } from '@/lib/adminClient';

const buttonClass = 'rounded-[10px] bg-[#1C1917] px-5 py-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#292524] disabled:cursor-not-allowed disabled:opacity-60';

function isMissingSession(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { code?: unknown; status?: unknown };
  return value.code === 401 || value.status === 401;
}

export default function SuperadminLogin() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const account = () => new Account(getAppwriteServices().client);

  async function establishHandoff() {
    const jwt = await createAdminJwt();
    const response = await fetch('/api/superadmin/session', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } });
    if (!response.ok) {
      if (response.status === 401) throw new Error('Your sign-in has expired. Please sign in again.');
      if (response.status === 403) throw new Error('This account is not authorized for the Superadmin panel. Switch accounts or contact the platform owner.');
      throw new Error('The Superadmin service is temporarily unavailable. Your sign-in was kept; please try again shortly.');
    }
    router.replace('/superadmin');
  }

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const cookieCheck = await fetch('/api/superadmin/session', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (cookieCheck.ok) {
          if (live) router.replace('/superadmin');
          return;
        }
        const user = await account().get();
        if (!live || !user?.email) return;
        const jwt = await createAdminJwt();
        const response = await fetch('/api/superadmin/session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}` },
        });
        if (live && response.ok) {
          router.replace('/superadmin');
        }
      } catch {
        // Silently ignore unauthenticated or non-superadmin browser sessions from other portals
      }
    })();
    return () => { live = false; };
  }, [router]);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const normalized = email.trim().toLowerCase();
      // Reuse an existing session only if it matches the entered admin email and passes Superadmin verification.
      try {
        const active = await account().get();
        if (active.email.trim().toLowerCase() === normalized) {
          setEmail(active.email);
          await establishHandoff();
          return;
        }
        await account().deleteSession('current').catch(() => undefined);
      } catch (activeError) {
        if (!isMissingSession(activeError)) {
          await account().deleteSession('current').catch(() => undefined);
        }
      }
      const token = await account().createEmailToken(ID.unique(), normalized);
      setUserId(token.userId); setEmail(normalized); setStep('code');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send the email code.'); }
    finally { setBusy(false); }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const code = String(new FormData(event.currentTarget).get('code') || '');
    try {
      try {
        const active = await account().get();
        if (active.email.trim().toLowerCase() === email.trim().toLowerCase()) {
          setEmail(active.email);
          await establishHandoff();
          return;
        }
        await account().deleteSession('current').catch(() => undefined);
      } catch (activeError) {
        if (!isMissingSession(activeError)) {
          await account().deleteSession('current').catch(() => undefined);
        }
      }
      await account().createSession(userId, code);
      await establishHandoff();
    } catch (e) { setError(e instanceof Error ? e.message : 'Code could not be verified.'); }
    finally { setBusy(false); }
  }

  async function passwordLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const password = String(new FormData(event.currentTarget).get('password') || '');
    try {
      await account().deleteSession('current').catch(() => undefined);
      await account().createEmailPasswordSession(email.trim().toLowerCase(), password);
      await establishHandoff();
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Sign in failed.'); }
    finally { setBusy(false); }
  }

  async function resetSession() {
    setBusy(true); setError('');
    try { await account().deleteSession('current').catch(() => undefined); await fetch('/api/superadmin/session', { method: 'DELETE' }); setStep('email'); setUserId(''); setError('Session cleared. Enter your admin email to continue.'); }
    finally { setBusy(false); }
  }

  return <main className="grid min-h-screen place-items-center bg-paper p-5"><section className="w-full max-w-md rounded-2xl border border-stone-200/80 bg-white p-7"><p className="eyebrow">Zahya platform access</p><h1 className="mt-2 font-display text-3xl font-medium">Superadmin sign in</h1>{step === 'email' ? <form onSubmit={sendCode} className="mt-6 grid gap-4"><label className="grid gap-2 text-sm">Admin email<input required type="email" value={email} onChange={e => setEmail(e.target.value)} className="field-input" /></label><button disabled={busy} className={buttonClass}>{busy ? 'Checking…' : 'Email me a 6-digit code'}</button></form> : <><form onSubmit={verifyCode} className="mt-6 grid gap-4"><label className="grid gap-2 text-sm">6-digit email code<input required name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} className="field-input tabular-nums" /></label><button disabled={busy} className={buttonClass}>{busy ? 'Verifying…' : 'Verify code'}</button></form><details className="mt-5"><summary className="cursor-pointer text-sm underline">Use password instead</summary><form onSubmit={passwordLogin} className="mt-3 grid gap-3"><input required name="password" type="password" className="field-input" placeholder="Password" /><button disabled={busy} className={buttonClass}>Sign in with password</button></form></details></>}{error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}<button type="button" onClick={() => void resetSession()} disabled={busy} className={`${buttonClass} mt-4 w-full`}>Reset session</button><p className="mt-5 text-xs text-stone-500">Only emails listed in <code className="font-mono">SUPERADMIN_EMAILS</code> can access the control panel.</p></section></main>;
}
