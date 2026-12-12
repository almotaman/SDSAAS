import { NextResponse, type NextRequest } from 'next/server';
import { isWeddingSubdomainHost } from '@/lib/wedding';

const PASSTHROUGH_PREFIXES = [
  '/wedding',
  '/api/',
  '/_next/',
  '/pay/',
  '/check-in/',
  '/account',
  '/admin',
  '/superadmin',
  '/team',
  '/tg',
  '/signup',
];

export function middleware(request: NextRequest) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  if (!isWeddingSubdomainHost(host)) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  if (
    PASSTHROUGH_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/robots.txt' ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  if (pathname === '/') {
    const url = request.nextUrl.clone();
    url.pathname = '/wedding';
    return NextResponse.rewrite(url);
  }

  if (pathname.startsWith('/i/') || pathname.startsWith('/invite/')) {
    const slug = pathname.replace(/^\/(?:invite|i)\//, '');
    const url = request.nextUrl.clone();
    url.pathname = `/wedding/i/${slug}`;
    return NextResponse.rewrite(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
