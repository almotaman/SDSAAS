import { NextResponse } from 'next/server';
import { Query, type Models } from 'node-appwrite';
import QRCode from 'qrcode';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import { enforceRateLimit } from '@/lib/rateLimit';
import type { Booking } from '@/types/booking';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limited = enforceRateLimit(request, {
    scope: 'check-in-qr-image',
    limit: 120,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const { token } = await params;
  if (!token || token.length > 128 || !/^[A-Za-z0-9._-]+$/.test(token)) {
    return NextResponse.json({ error: 'QR pass not found.' }, { status: 404 });
  }

  const app = getAppwriteServerServices();
  const result = await app.tablesDB.listRows<Booking & Models.Row>(app.databaseId, 'bookings', [
    Query.equal('qrToken', token),
    Query.select(['$id']),
    Query.limit(1),
  ]);
  if (!result.rows[0]) {
    return NextResponse.json({ error: 'QR pass not found.' }, { status: 404 });
  }

  const checkInUrl = new URL(`/check-in/${encodeURIComponent(token)}`, request.url).toString();
  const pngBuffer = await QRCode.toBuffer(checkInUrl, {
    type: 'png',
    width: 320,
    margin: 2,
    color: { dark: '#1c1917', light: '#ffffff' },
  });

  return new Response(new Uint8Array(pngBuffer), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
