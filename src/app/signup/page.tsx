'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Account } from 'appwrite';
import { getAppwriteServices } from '@/lib/appwrite';

export default function SignupPage() {
  const router = useRouter(); const [error,setError]=useState(''); const [busy,setBusy]=useState(false); const [pricing,setPricing]=useState<{monthlyPriceText?:string;annualPriceText?:string;annualBadgeText?:string}|null>(null);
  useEffect(()=>{void fetch('/api/platform-settings',{cache:'no-store'}).then(r=>r.json()).then(setPricing).catch(()=>undefined)},[]);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setError(''); const data=new FormData(event.currentTarget); const name=String(data.get('name')||''); const email=String(data.get('email')||''); const password=String(data.get('password')||''); const whatsappNumber=String(data.get('whatsappNumber')||'');
    try { const response=await fetch('/api/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,email,password,whatsappNumber})}); const result=await response.json(); if(!response.ok) throw new Error(result.error||'Could not create your account.'); const account=new Account(getAppwriteServices().client); await account.deleteSession('current').catch(()=>undefined); await account.createEmailPasswordSession({email,password}); router.replace('/admin?welcome=1'); }
    catch(e){setError(e instanceof Error?e.message:'Could not create your account.');setBusy(false)}
  }
  return <main className="min-h-screen bg-paper px-5 py-12 text-ink"><section className="mx-auto max-w-md rounded-3xl bg-white p-7 shadow-sm"><a href="/" className="font-display text-xl">Zahya</a><h1 className="mt-8 font-display text-4xl">Start your free trial</h1><p className="mt-2 text-sm text-stone-600">Create your shop and get 14 days to set it up.</p><p className="mt-2 text-xs text-stone-500">{pricing?.monthlyPriceText} · {pricing?.annualPriceText} {pricing?.annualBadgeText}</p><form onSubmit={submit} className="mt-7 grid gap-4"><label className="grid gap-1 text-sm">Business / Studio Name<input required name="name" className="rounded-xl border p-3" /></label><label className="grid gap-1 text-sm">Owner Email<input required type="email" name="email" className="rounded-xl border p-3" /></label><label className="grid gap-1 text-sm">Password<input required minLength={8} type="password" name="password" className="rounded-xl border p-3" /></label><label className="grid gap-1 text-sm">WhatsApp Number<input required type="tel" name="whatsappNumber" className="rounded-xl border p-3" /></label>{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}<button disabled={busy} className="primary-button justify-center">{busy?'Creating your shopâ€¦':'Start Your 14-Day Free Trial'}</button></form></section></main>
}
