'use client';

import { Check, Copy, ExternalLink, KeyRound, ShieldCheck, Unlink } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  EmptyStateTransition,
  HoldToConfirmButton,
  PasscodeLiveFeedback,
} from '@/components/MotionPrimitives';
import { adminFetch } from '@/lib/adminClient';

interface TeamMemberSummary {
  $id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  inviteToken?: string;
  hasOpsPasscode?: boolean;
  hasOpsTelegramLinked?: boolean;
}

export default function AdminTeam() {
  const [members, setMembers] = useState<TeamMemberSummary[]>([]);
  const [opsBotUsername, setOpsBotUsername] = useState('');
  const [hasOpsBot, setHasOpsBot] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [passcodes, setPasscodes] = useState<Record<string, string>>({});
  const [opsLinks, setOpsLinks] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState('');

  useEffect(() => {
    void adminFetch<{
      members: TeamMemberSummary[];
      opsBotUsername?: string;
      hasOpsBotConfigured?: boolean;
    }>('/api/admin/team')
      .then((res) => {
        setMembers(res.members);
        setOpsBotUsername(res.opsBotUsername ?? '');
        setHasOpsBot(Boolean(res.hasOpsBotConfigured));
      })
      .catch((e) => setMessage(e.message));
  }, []);

  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage('');
    try {
      const res = await adminFetch<{ member: TeamMemberSummary; inviteUrl: string }>('/api/admin/team', {
        method: 'POST',
        body: JSON.stringify({ name, email: email.trim().toLowerCase() }),
      });
      setMembers((v) => [...v, res.member]);
      setLink(res.inviteUrl);
      setName('');
      setEmail('');
      setMessage('Invite link created. Share it with the team member.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Invite failed.');
    }
  }

  async function revoke(member: TeamMemberSummary) {
    setMessage('');
    try {
      const res = await adminFetch<{ member: TeamMemberSummary }>(`/api/admin/team/${member.$id}`, {
        method: 'DELETE',
      });
      setMembers((v) => v.map((x) => (x.$id === member.$id ? res.member : x)));
      setOpsLinks((prev) => {
        const next = { ...prev };
        delete next[member.$id];
        return next;
      });
      setMessage(`${member.name} revoked — dashboard and Ops Telegram access disabled immediately.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not revoke member.');
    }
  }

  async function saveStaffPasscode(member: TeamMemberSummary) {
    setMessage('');
    const code = (passcodes[member.$id] ?? '').trim();
    try {
      const res = await adminFetch<{ member: TeamMemberSummary }>(`/api/admin/team/${member.$id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'set_passcode', passcode: code }),
      });
      setMembers((v) => v.map((x) => (x.$id === member.$id ? res.member : x)));
      setPasscodes((prev) => ({ ...prev, [member.$id]: '' }));
      setMessage(`Ops Passcode saved for ${member.name}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not set staff passcode.');
    }
  }

  async function createStaffOpsLink(member: TeamMemberSummary) {
    setMessage('');
    try {
      const res = await adminFetch<{ member: TeamMemberSummary; opsLinkUrl: string }>(
        `/api/admin/team/${member.$id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ action: 'create_ops_link' }),
        },
      );
      setMembers((v) => v.map((x) => (x.$id === member.$id ? res.member : x)));
      setOpsLinks((prev) => ({ ...prev, [member.$id]: res.opsLinkUrl }));
      setMessage(`One-time Ops Telegram link created for ${member.name}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not create Telegram link.');
    }
  }

  async function unlinkStaffOps(member: TeamMemberSummary) {
    setMessage('');
    try {
      const res = await adminFetch<{ member: TeamMemberSummary }>(`/api/admin/team/${member.$id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'unlink_ops' }),
      });
      setMembers((v) => v.map((x) => (x.$id === member.$id ? res.member : x)));
      setOpsLinks((prev) => {
        const next = { ...prev };
        delete next[member.$id];
        return next;
      });
      setMessage(`Disconnected Telegram Ops access for ${member.name}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not disconnect.');
    }
  }

  function copyValue(id: string, value: string) {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? '' : cur)), 1800);
    });
  }

  function href(m: TeamMemberSummary) {
    return `${window.location.origin}/team/login?invite=${encodeURIComponent(m.inviteToken || '')}`;
  }

  function links(url: string) {
    return (
      <>
        <button type="button" onClick={() => void navigator.clipboard.writeText(url)} className="font-semibold underline">
          Copy Invite Link
        </button>
        <a
          target="_blank"
          rel="noreferrer"
          href={`https://wa.me/?text=${encodeURIComponent(`Join our Zahya team: ${url}`)}`}
          className="font-semibold underline"
        >
          Send on WhatsApp
        </a>
      </>
    );
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-display text-3xl">Team Members & Ops Access</h2>
      <p className="mt-1 text-sm text-stone-600">
        Create an invite, set a personal Ops Passcode for active staff, and share their one-time Ops Telegram link
        {hasOpsBot && opsBotUsername ? ` (@${opsBotUsername})` : ' (connect an Ops Bot in Settings first)'}.
      </p>

      <form onSubmit={invite} className="mt-4 grid gap-3 sm:grid-cols-3">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Team member name"
          className="rounded-xl border p-3"
        />
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className="rounded-xl border p-3"
        />
        <button className="rounded-full bg-[#1C1917] px-4 py-3 font-semibold text-white">Create Invite</button>
      </form>

      {link && (
        <div className="mt-3 space-x-3 rounded-xl bg-emerald-50 p-3 text-sm">
          {links(link)}
          <p className="mt-2 break-all">{link}</p>
        </div>
      )}
      {message && <p role="status" className="mt-3 text-sm font-medium text-stone-700">{message}</p>}

      <EmptyStateTransition
        isEmpty={members.length === 0}
        emptyContent={
          <p className="mt-4 rounded-2xl bg-stone-50 p-5 text-center text-sm text-stone-500">
            No team members invited yet. Create an invite above to add staff.
          </p>
        }
      >
      <ul className="mt-4 divide-y">
        {members.map((m) => {
          const opsUrl = opsLinks[m.$id];
          return (
            <li key={m.$id} className="py-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-bold">{m.name}</span> · {m.email} ·{' '}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    m.status === 'active'
                      ? 'bg-emerald-100 text-emerald-900'
                      : m.status === 'revoked'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-900'
                  }`}>
                    {m.status}
                  </span>
                  {m.status === 'active' && (
                    <span className="ml-2 inline-flex items-center gap-1.5 text-xs text-stone-600">
                      {m.hasOpsPasscode ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 font-medium">
                          <KeyRound size={11} /> Passcode Set
                        </span>
                      ) : null}
                      {m.hasOpsTelegramLinked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                          <ShieldCheck size={11} /> Ops Telegram Linked
                        </span>
                      ) : null}
                    </span>
                  )}
                </div>
                <span className="flex items-center gap-3">
                  {m.status === 'invited' && links(href(m))}
                  {m.status !== 'revoked' && (
                    <HoldToConfirmButton
                      onConfirm={() => revoke(m)}
                      holdLabel="Hold"
                      fillClassName="bg-rose-700/20"
                      className="rounded-full border border-rose-200 px-3 py-1 font-semibold text-rose-700 transition hover:bg-rose-50"
                      ariaLabel={`Hold to revoke ${m.name}`}
                    >
                      Hold to Revoke
                    </HoldToConfirmButton>
                  )}
                </span>
              </div>

              {m.status === 'active' && (
                <div className="mt-3 rounded-2xl bg-stone-50 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      maxLength={12}
                      value={passcodes[m.$id] ?? ''}
                      onChange={(e) => setPasscodes((prev) => ({ ...prev, [m.$id]: e.target.value }))}
                      placeholder={m.hasOpsPasscode ? 'New passcode (4-12)' : 'Staff passcode (4-12)'}
                      className="rounded-xl border bg-white px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={(passcodes[m.$id] ?? '').trim().length < 4}
                      onClick={() => void saveStaffPasscode(m)}
                      className="rounded-full bg-[#1C1917] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      {m.hasOpsPasscode ? 'Rotate Passcode' : 'Set Passcode'}
                    </button>
                    <button
                      type="button"
                      disabled={!hasOpsBot || !m.hasOpsPasscode}
                      onClick={() => void createStaffOpsLink(m)}
                      className="rounded-full bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      Connect Staff Telegram
                    </button>
                    {m.hasOpsTelegramLinked && (
                      <HoldToConfirmButton
                        onConfirm={() => unlinkStaffOps(m)}
                        holdLabel="Unlink"
                        fillClassName="bg-rose-700/20"
                        className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50"
                      >
                        <Unlink size={12} /> Hold to Unlink
                      </HoldToConfirmButton>
                    )}
                  </div>
                  <PasscodeLiveFeedback passcode={passcodes[m.$id] ?? ''} />
                  {opsUrl && (
                    <div className="mt-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs">
                      <p className="font-bold text-emerald-950">One-time Staff Ops Telegram link:</p>
                      <p className="mt-1 break-all font-mono text-emerald-900">{opsUrl}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => copyValue(m.$id, opsUrl)}
                          className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold text-stone-800"
                        >
                          {copiedId === m.$id ? <Check size={12} /> : <Copy size={12} />}
                          {copiedId === m.$id ? 'Copied!' : 'Copy Link'}
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(`أهلاً ${m.name}! اضغط هنا لربط حسابك مع بوت الإدارة على تيليجرام:\n${opsUrl}`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1 font-semibold text-white"
                        >
                          Share on WhatsApp <ExternalLink size={11} />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </EmptyStateTransition>
    </section>
  );
}
