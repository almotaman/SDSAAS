'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';
import { createAdminJwt, signOutAdmin } from '@/lib/adminClient';

export default function AdminLoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeEmail, setActiveEmail] = useState('');
  const [error, setError] = useState('');
  const [signedInUnauthorized, setSignedInUnauthorized] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkSession() {
      try {
        const user = await new Account(getAppwriteServices().client).get();
        const jwt = await createAdminJwt();
        const sessionRes = await fetch('/api/admin/session/', {
          headers: { Authorization: `Bearer ${jwt}` },
          cache: 'no-store',
        });
        if (active && sessionRes.ok) {
          setActiveEmail(user.email);
        } else if (active) {
          setActiveEmail('');
        }
      } catch {
        if (active) setActiveEmail('');
      } finally {
        if (active) setCheckingSession(false);
      }
    }
    void checkSession();
    return () => { active = false; };
  }, []);

  async function continueToDashboard() {
    setBusy(true);
    setError('');
    try {
      const jwt = await createAdminJwt();
      const response = await fetch('/api/admin/session/', {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setSignedInUnauthorized(response.status === 403 || response.status === 409);
        throw new Error(result.error ?? 'This account cannot access a business dashboard.');
      }
      router.replace('/admin/');
    } catch (sessionError) {
      setError(sessionError instanceof Error ? sessionError.message : 'Could not verify this session.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSignedInUnauthorized(false);
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get('email') ?? '').trim();
    const password = String(formData.get('password') ?? '');

    try {
      const account = new Account(getAppwriteServices().client);
      await account.deleteSession('current').catch(() => undefined);
      try {
        await account.createEmailPasswordSession({ email, password });
      } catch (sessionError) {
        const message = sessionError instanceof Error ? sessionError.message.toLowerCase() : '';
        if (!message.includes('session') || !message.includes('active')) throw sessionError;
        await account.deleteSession('current').catch(() => undefined);
        await account.createEmailPasswordSession({ email, password });
      }
      setActiveEmail(email);
      await continueToDashboard();
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Could not sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await signOutAdmin();
      setActiveEmail('');
      setSignedInUnauthorized(false);
      setError('');
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-paper px-5 py-10 text-ink">
      <section className="w-full max-w-md rounded-2xl border border-stone-200/80 bg-white p-7 sm:p-9">
        <p className="eyebrow">Zahya · Business admin</p>
        <h1 className="mt-2 font-display text-4xl font-medium">Business sign in</h1>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          Sign in with the email and password for your Appwrite account. Business access is granted only when your account is linked to a provider profile.
        </p>
        {checkingSession ? (
          <p className="mt-5 rounded-xl bg-stone-50 p-3 text-sm text-stone-600">Checking for an existing session…</p>
        ) : activeEmail ? (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm text-emerald-950">Already signed in as <strong>{activeEmail}</strong>.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" disabled={busy} onClick={() => void continueToDashboard()} className="text-sm font-medium text-emerald-900 underline underline-offset-2 disabled:opacity-60">
                {busy ? 'Checking access…' : 'Continue to dashboard'}
              </button>
              <button type="button" disabled={busy} onClick={() => void signOut()} className="text-sm font-medium text-stone-700 underline underline-offset-2 disabled:opacity-60">
                Sign out / Switch account
              </button>
            </div>
          </div>
        ) : null}
        <form className="mt-7 space-y-4" onSubmit={submit}>
          <div>
            <label htmlFor="admin-email" className="field-label">Email</label>
            <input id="admin-email" name="email" type="email" required autoComplete="username" className="field-input" />
          </div>
          <div>
            <label htmlFor="admin-password" className="field-label">Password</label>
            <input id="admin-password" name="password" type="password" required autoComplete="current-password" className="field-input" />
          </div>
          {error && (
            <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm leading-6 text-rose-800">
              <p>{error}</p>
              {signedInUnauthorized && (
                <button type="button" onClick={() => void signOut()} className="mt-2 font-semibold underline underline-offset-2">
                  Sign out of this account
                </button>
              )}
            </div>
          )}
          <button type="submit" disabled={busy || checkingSession} className="primary-button w-full bg-ink disabled:opacity-60">
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="mt-5 text-xs leading-5 text-stone-500">
          Need access? Ask the administrator to create your Appwrite account and link its email to your provider profile.
        </p>
        <a href="/signup" className="mt-6 block text-sm font-medium text-ink underline underline-offset-4">New to Zahya? Start 14-day free trial</a>
        <a href="/" className="mt-3 inline-block text-xs font-medium text-stone-600 underline underline-offset-4 hover:text-ink">Back to Zahya</a>
      </section>
    </main>
  );
}
