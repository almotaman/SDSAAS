'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';
import { createAdminJwt, signOutAdmin } from '@/lib/adminClient';

export default function AdminLoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signedInUnauthorized, setSignedInUnauthorized] = useState(false);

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
      await account.createEmailPasswordSession({ email, password });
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
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Could not sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await signOutAdmin();
      setSignedInUnauthorized(false);
      setError('');
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Could not sign out.');
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-paper px-5 py-10 text-ink">
      <section className="w-full max-w-md rounded-3xl bg-white p-7 shadow-sm sm:p-9">
        <p className="eyebrow">Saha Studio · Provider admin</p>
        <h1 className="mt-3 font-display text-4xl">Business sign in</h1>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          Sign in with the email and password for your Appwrite account. Business access is granted only when your account is linked to a provider profile.
        </p>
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
                <button type="button" onClick={signOut} className="mt-2 font-semibold underline underline-offset-2">
                  Sign out of this account
                </button>
              )}
            </div>
          )}
          <button type="submit" disabled={busy} className="primary-button w-full bg-ink disabled:opacity-60">
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="mt-5 text-xs leading-5 text-stone-500">
          Need access? Ask the administrator to create your Appwrite account and link its email to your provider profile.
        </p>
        <a href="/" className="mt-6 inline-block text-xs font-semibold underline underline-offset-4">Back to Saha Studio</a>
      </section>
    </main>
  );
}
