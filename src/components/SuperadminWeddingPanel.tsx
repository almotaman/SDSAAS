'use client';

import { Calendar, ExternalLink, Heart, Plus, Star, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { superadminFetch } from '@/lib/superadminClient';
import { notifyZahyaLiveSync } from '@/lib/liveSync';
import { WEDDING_STAGES, type WeddingRecommendation, type WeddingStageKey } from '@/lib/wedding';

interface WorkspaceRow {
  $id: string;
  workspaceSlug: string;
  brideName: string;
  groomName: string;
  weddingDate: string;
  city: string;
  inviteExpiresAt: string;
  invitePlanStatus: 'free_preview' | 'active' | 'expired';
}

interface ProviderOption {
  $id: string;
  name: string;
  slug: string;
}

interface ServiceOption {
  $id: string;
  providerId: string;
  title: string;
}

export default function SuperadminWeddingPanel() {
  const [recommendations, setRecommendations] = useState<WeddingRecommendation[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Recommendation form
  const [stageKey, setStageKey] = useState<WeddingStageKey>('venue');
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [providerId, setProviderId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [badge, setBadge] = useState('ترشيح زاهية');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await superadminFetch<{
        recommendations: WeddingRecommendation[];
        workspaces: WorkspaceRow[];
        providers: ProviderOption[];
        services: ServiceOption[];
      }>('/api/superadmin/wedding');
      setRecommendations(res.recommendations ?? []);
      setWorkspaces(res.workspaces ?? []);
      setProviders(res.providers ?? []);
      setServices(res.services ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load wedding data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function addRecommendation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!titleAr.trim() || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await superadminFetch<{ recommendation: WeddingRecommendation }>('/api/superadmin/wedding', {
        method: 'POST',
        body: JSON.stringify({
          stageKey,
          titleAr: titleAr.trim(),
          titleEn: titleEn.trim() || titleAr.trim(),
          descriptionAr: descriptionAr.trim(),
          descriptionEn: descriptionAr.trim(),
          providerId,
          serviceId,
          badge: badge.trim() || 'ترشيح زاهية',
        }),
      });
      setRecommendations((cur) => [...cur, res.recommendation]);
      setTitleAr('');
      setTitleEn('');
      setDescriptionAr('');
      setServiceId('');
      notifyZahyaLiveSync(['wedding_recommendations', 'providers']);
      setMessage('Wedding recommendation saved and published live to wedding.zahya.tech.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save recommendation.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRecActive(rec: WeddingRecommendation) {
    try {
      await superadminFetch('/api/superadmin/wedding', {
        method: 'PATCH',
        body: JSON.stringify({ recommendationId: rec.$id, isActive: !rec.isActive }),
      });
      setRecommendations((cur) =>
        cur.map((r) => (r.$id === rec.$id ? { ...r, isActive: !rec.isActive } : r)),
      );
      notifyZahyaLiveSync(['wedding_recommendations', 'providers']);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function deleteRec(id: string) {
    try {
      await superadminFetch(`/api/superadmin/wedding?recommendationId=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      setRecommendations((cur) => cur.filter((r) => r.$id !== id));
      notifyZahyaLiveSync(['wedding_recommendations', 'providers']);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function updateInviteAccess(
    ws: WorkspaceRow,
    patch: { invitePlanStatus?: WorkspaceRow['invitePlanStatus']; inviteExpiresAt?: string },
  ) {
    try {
      await superadminFetch('/api/superadmin/wedding', {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId: ws.$id, ...patch }),
      });
      setWorkspaces((cur) =>
        cur.map((row) => (row.$id === ws.$id ? { ...row, ...patch } : row)),
      );
      notifyZahyaLiveSync(['wedding_workspaces']);
      setMessage(`Updated E-Invite settings for ${ws.brideName} & ${ws.groomName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update invite settings.');
    }
  }

  const filteredServices = providerId
    ? services.filter((s) => s.providerId === providerId)
    : [];

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#8b1e2b]" dir="ltr">
            wedding.zahya.tech Control Center
          </p>
          <h2 className="mt-1 flex items-center gap-2 text-2xl font-semibold text-stone-950">
            <Heart size={19} strokeWidth={1.5} className="text-[#8b1e2b]" />
            Wedding recommendations &amp; E-Invites
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Set curated recommendations per wedding milestone and manage couple E-Invite expiration dates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-800 hover:bg-stone-50"
        >
          Refresh wedding data
        </button>
      </header>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-900">{error}</p>}
      {message && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-900">{message}</p>}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recommendations Card */}
        <article className="space-y-4 rounded-2xl border border-stone-200/80 bg-white p-6">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Star size={16} strokeWidth={1.5} className="text-amber-700" />
            Wedding stage recommendations
          </h3>

          <form onSubmit={addRecommendation} className="grid gap-3 sm:grid-cols-2">
            <select
              value={stageKey}
              onChange={(e) => setStageKey(e.target.value as WeddingStageKey)}
              className="rounded-[10px] border border-stone-200 bg-white px-3 py-2.5 text-xs font-medium"
            >
              {WEDDING_STAGES.map((st) => (
                <option key={st.key} value={st.key}>
                  {st.labelAr} ({st.labelEn})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              placeholder="Badge (e.g. ترشيح زاهية)"
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs font-semibold"
            />
            <input
              required
              type="text"
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder="Arabic Title *"
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs"
            />
            <input
              type="text"
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="English Title"
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs"
            />
            <select
              value={providerId}
              onChange={(e) => {
                setProviderId(e.target.value);
                setServiceId('');
              }}
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs"
            >
              <option value="">Link Studio (optional)</option>
              {providers.map((p) => (
                <option key={p.$id} value={p.$id}>
                  {p.name} (/{p.slug})
                </option>
              ))}
            </select>
            <select
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              disabled={!providerId}
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs disabled:opacity-50"
            >
              <option value="">Link Specific Service (optional)</option>
              {filteredServices.map((s) => (
                <option key={s.$id} value={s.$id}>
                  {s.title}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={descriptionAr}
              onChange={(e) => setDescriptionAr(e.target.value)}
              placeholder="Recommendation description / wedding tip..."
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs sm:col-span-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-stone-900 px-4 py-2.5 text-xs font-medium text-white sm:col-span-2"
            >
              <Plus size={14} strokeWidth={1.5} /> {busy ? 'Saving…' : 'Publish recommendation'}
            </button>
          </form>

          <div className="space-y-2 pt-2">
            {loading && recommendations.length === 0 ? (
              <p className="text-xs text-stone-500">Loading recommendations…</p>
            ) : recommendations.length === 0 ? (
              <p className="text-xs text-stone-500">No wedding recommendations configured yet.</p>
            ) : (
              recommendations.map((rec) => {
                const st = WEDDING_STAGES.find((s) => s.key === rec.stageKey);
                return (
                  <div
                    key={rec.$id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs"
                  >
                    <div>
                      <span className="font-medium text-[#8b1e2b]">
                        {st?.labelEn || rec.stageKey}
                      </span>{' '}
                      · <span className="font-medium text-amber-800">{rec.badge}</span>
                      <p className="mt-0.5 font-semibold text-stone-900">{rec.titleAr}</p>
                      {rec.descriptionAr && <p className="text-stone-600">{rec.descriptionAr}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleRecActive(rec)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                          rec.isActive
                            ? 'bg-emerald-50 text-emerald-900 border border-emerald-200/70'
                            : 'bg-stone-200 text-stone-700'
                        }`}
                      >
                        {rec.isActive ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteRec(rec.$id)}
                        className="rounded-md p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                        aria-label="Delete recommendation"
                      >
                        <Trash2 size={13} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </article>

        {/* E-Invites & Workspaces Card */}
        <article className="space-y-4 rounded-2xl border border-stone-200/80 bg-white p-6">
          <h3 className="text-lg font-semibold tabular-nums text-stone-900">
            Couple workspaces &amp; E-Invite expiry ({workspaces.length})
          </h3>
          {workspaces.length === 0 ? (
            <p className="text-xs text-stone-500">No couple wedding workspaces created yet.</p>
          ) : (
            <div className="max-h-[460px] space-y-2.5 overflow-y-auto pe-1">
              {workspaces.map((ws) => (
                <div
                  key={ws.$id}
                  className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-stone-900">
                        {ws.brideName} &amp; {ws.groomName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 tabular-nums text-stone-500">
                        <Calendar size={11} strokeWidth={1.5} />
                        <bdi dir="ltr">{ws.weddingDate || 'No date'}</bdi> {ws.city ? `· ${ws.city}` : ''}
                      </p>
                    </div>
                    <a
                      href={`/wedding/i/${encodeURIComponent(ws.workspaceSlug)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1 font-medium text-[#8b1e2b]"
                    >
                      Open E-Invite <ExternalLink size={11} strokeWidth={1.5} />
                    </a>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <select
                      value={ws.invitePlanStatus}
                      onChange={(e) =>
                        void updateInviteAccess(ws, {
                          invitePlanStatus: e.target.value as WorkspaceRow['invitePlanStatus'],
                        })
                      }
                      className="rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 font-bold"
                    >
                      <option value="free_preview">Free Preview (Open)</option>
                      <option value="active">Active (Paid)</option>
                      <option value="expired">Expired (Locked)</option>
                    </select>
                    <input
                      type="date"
                      value={ws.inviteExpiresAt ? ws.inviteExpiresAt.slice(0, 10) : ''}
                      onChange={(e) =>
                        void updateInviteAccess(ws, {
                          inviteExpiresAt: e.target.value ? `${e.target.value}T23:59:59.000Z` : '',
                        })
                      }
                      className="rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 font-semibold"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>
      </div>
    </section>
  );
}
