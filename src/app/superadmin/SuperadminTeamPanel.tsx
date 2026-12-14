'use client';

import { Check, Copy, Pause, Play, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { superadminFetch } from '@/lib/superadminClient';

interface SuperadminStaffMember {
  $id: string;
  email: string;
  name: string;
  role: 'owner' | 'staff';
  status: 'active' | 'revoked';
  addedBy: string;
  createdAt: string;
}

export default function SuperadminTeamPanel() {
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState<SuperadminStaffMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [inviteInfo, setInviteInfo] = useState<{ name: string; email: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await superadminFetch<{ staff: SuperadminStaffMember[] }>('/api/superadmin/staff/', {
        cache: 'no-store',
      });
      setStaff(res.staff ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load superadmin team.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadStaff();
  }, [open, loadStaff]);

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setInviteInfo(null);
    try {
      const res = await superadminFetch<{ member: SuperadminStaffMember }>('/api/superadmin/staff/', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), email: email.trim() }),
      });
      setStaff((prev) => {
        const next = prev.filter((item) => item.$id !== res.member.$id);
        return [res.member, ...next];
      });
      setInviteInfo({ name: res.member.name, email: res.member.email });
      setName('');
      setEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add employee.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(member: SuperadminStaffMember) {
    if (busy) return;
    setBusy(true);
    setError('');
    const nextStatus = member.status === 'active' ? 'revoked' : 'active';
    try {
      const res = await superadminFetch<{ member: SuperadminStaffMember }>('/api/superadmin/staff/', {
        method: 'PATCH',
        body: JSON.stringify({ id: member.$id, status: nextStatus }),
      });
      setStaff((prev) => prev.map((item) => (item.$id === member.$id ? res.member : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update access.');
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(member: SuperadminStaffMember) {
    if (busy) return;
    if (!window.confirm(`Remove ${member.name} (${member.email}) from Superadmin team immediately?`)) return;
    setBusy(true);
    setError('');
    try {
      await superadminFetch(`/api/superadmin/staff/?id=${encodeURIComponent(member.$id)}`, {
        method: 'DELETE',
      });
      setStaff((prev) => prev.filter((item) => item.$id !== member.$id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove employee.');
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    if (!inviteInfo) return;
    const text = `أهلاً ${inviteInfo.name}!\nتم إضافتك في فريق إدارة وتشغيل زاهية (Zahya Onboarding Staff).\n\n1) افتح صفحة الدخول:\nhttps://www.zahya.tech/superadmin/login\n2) سجل بالإيميل ده:\n${inviteInfo.email}\n3) هيوصلك كود دخول (OTP) على الإيميل فوراً.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy invite message.');
    }
  }

  const activeCount = staff.filter((item) => item.status === 'active').length;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-700" /> Root owner controls
          </p>
          <h2 className="mt-0.5 flex items-center gap-2 font-display text-2xl">
            <Users size={20} /> Onboarding & Management Team
            {open && (
              <span className="rounded-md bg-stone-100 px-2.5 py-0.5 font-sans text-xs font-medium text-stone-700 tabular-nums">
                {activeCount} active
              </span>
            )}
          </h2>
          <p className="text-xs text-stone-500">
            Employees added here can onboard businesses, configure Telegram bots, review subscription receipts, and grant plans — without editing Zahya bank details or managing other staff.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-800 hover:bg-stone-50"
        >
          {open ? 'Hide team' : 'Manage staff'}
        </button>
      </div>

      {open && (
        <div className="mt-4 space-y-4 border-t border-stone-100 pt-4">
          <form onSubmit={addMember} className="grid gap-3 rounded-2xl bg-stone-50 p-4 sm:grid-cols-[1fr_1.2fr_auto] sm:items-end">
            <label className="text-xs font-bold text-stone-700">
              Employee Name
              <input
                required
                maxLength={128}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Omar Hassan"
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-bold text-stone-700">
              Work Email (receives login OTP)
              <input
                required
                type="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="omar@zahya.tech"
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !name.trim() || !email.trim()}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1C1917] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <UserPlus size={14} /> {busy ? 'Saving…' : 'Add Employee'}
            </button>
          </form>

          {error && (
            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}

          {inviteInfo && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs">
              <div>
                <p className="flex items-center gap-1.5 font-semibold text-emerald-950">
                  <Check size={14} strokeWidth={2} />
                  Access enabled for {inviteInfo.name} ({inviteInfo.email})
                </p>
                <p className="mt-1 text-emerald-900">
                  They can sign in right away at <span className="font-mono font-semibold">/superadmin/login</span> with their email OTP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyInvite()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-2 font-medium text-white"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy invite message'}
              </button>
            </div>
          )}

          <div className="space-y-2">
            {loading ? (
              <p className="py-4 text-center text-xs text-stone-500">Loading staff…</p>
            ) : staff.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-4 text-center text-xs text-stone-500">
                No superadmin employees added yet. Only root env emails currently have access.
              </p>
            ) : (
              staff.map((member) => (
                <div
                  key={member.$id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-3.5 text-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-stone-900">{member.name}</strong>
                      <span
                        className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium ${
                          member.status === 'active'
                            ? 'bg-emerald-50 text-emerald-900 border border-emerald-200/70'
                            : 'bg-rose-50 text-rose-900 border border-rose-200/70'
                        }`}
                      >
                        {member.status === 'active' ? 'Active' : 'Paused / Revoked'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-stone-600">{member.email}</p>
                    {member.addedBy && (
                      <p className="mt-0.5 text-[11px] text-stone-400">Added by {member.addedBy}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void toggleStatus(member)}
                      className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                    >
                      {member.status === 'active' ? (
                        <>
                          <Pause size={13} /> Pause Access
                        </>
                      ) : (
                        <>
                          <Play size={13} /> Restore
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void removeMember(member)}
                      aria-label={`Remove ${member.name}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
