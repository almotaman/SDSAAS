import type { Metadata } from 'next';
import { Query, type Models } from 'node-appwrite';
import AnimatedWeddingInvite from '@/components/AnimatedWeddingInvite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import {
  isInviteActive,
  normalizeInviteConfig,
  type WeddingCalendarEvent,
  type WeddingRsvp,
  type WeddingWorkspace,
} from '@/lib/wedding';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function parseEvents(raw: string | undefined): WeddingCalendarEvent[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as WeddingCalendarEvent[]) : [];
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const found = await tablesDB
    .listRows<WeddingWorkspace & Models.Row>(databaseId, 'wedding_workspaces', [
      Query.equal('workspaceSlug', cleanSlug),
      Query.limit(1),
    ])
    .catch(() => null);
  const ws = found?.rows[0];
  if (!ws) {
    return { title: 'Wedding Invitation · Zahya Weddings' };
  }
  return {
    title: `${ws.brideName} & ${ws.groomName} — Wedding Invitation`,
    description: `You are invited to celebrate ${ws.brideName} & ${ws.groomName} on ${ws.weddingDate || 'their special day'}.`,
  };
}

export default async function WeddingInvitePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const { tablesDB, databaseId } = getAppwriteServerServices();
  const found = await tablesDB
    .listRows<WeddingWorkspace & Models.Row>(databaseId, 'wedding_workspaces', [
      Query.equal('workspaceSlug', cleanSlug),
      Query.limit(1),
    ])
    .catch(() => null);
  const ws = found?.rows[0];

  if (!ws) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f2ec] p-5 text-center">
        <section className="w-full max-w-md rounded-[2rem] border border-stone-200 bg-white p-8 shadow-xl">
          <p className="text-xs font-bold uppercase tracking-widest text-rose-700">Zahya Weddings</p>
          <h1 className="mt-3 font-display text-2xl font-bold text-stone-900">
            الدعوة غير موجودة · Invitation Not Found
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            تأكد من رابط الدعوة أو صمّم دعوتك الإلكترونية مجاناً عبر منصة زاهية.
          </p>
          <a
            href="/wedding"
            className="mt-6 inline-flex rounded-full bg-stone-900 px-5 py-2.5 text-xs font-bold text-white"
          >
            فتح منصة الزفاف · Zahya Weddings
          </a>
        </section>
      </main>
    );
  }

  const inviteConfig = normalizeInviteConfig(ws.inviteConfigJson, {
    headlineAr: `زفاف ${ws.brideName} و ${ws.groomName}`,
    headlineEn: `${ws.brideName} & ${ws.groomName}`,
  });
  const active = isInviteActive(ws) && inviteConfig.enabled !== false;

  const rsvps = await listAllRows<WeddingRsvp & Models.Row>(tablesDB, databaseId, 'wedding_rsvps', [
    Query.equal('workspaceId', ws.$id),
    Query.orderDesc('$createdAt'),
  ]).catch(() => [] as (WeddingRsvp & Models.Row)[]);

  const attendingGuests = rsvps
    .filter((r) => r.attendance === 'yes')
    .reduce((sum, r) => sum + Math.max(1, Number(r.guestsCount) || 1), 0);

  return (
    <AnimatedWeddingInvite
      initial={{
        slug: ws.workspaceSlug,
        active,
        expired: !isInviteActive(ws),
        inviteExpiresAt: ws.inviteExpiresAt,
        brideName: ws.brideName,
        groomName: ws.groomName,
        weddingDate: ws.weddingDate,
        city: ws.city,
        inviteConfig,
        events: parseEvents(ws.eventsJson).slice(0, 6),
        rsvpStats: {
          totalResponses: rsvps.length,
          attendingGuests,
        },
        wishes: rsvps
          .filter((r) => Boolean(r.wishes?.trim()))
          .slice(0, 20)
          .map((r) => ({
            $id: r.$id,
            guestName: r.guestName,
            attendance: r.attendance,
            wishes: r.wishes,
            createdAt: r.createdAt,
          })),
      }}
    />
  );
}
