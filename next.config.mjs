/** @type {import('next').NextConfig} */
function originOf(url) {
  try {
    return url ? new URL(url).origin : '';
  } catch {
    return '';
  }
}

const appwriteOrigin = originOf(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT);
const appwriteWsOrigin = appwriteOrigin ? appwriteOrigin.replace(/^http/, 'ws') : '';

const connectSources = [
  "'self'",
  'https://cloud.appwrite.io',
  'wss://cloud.appwrite.io',
  'https://*.appwrite.io',
  'wss://*.appwrite.io',
  'https://*.appwrite.global',
  'wss://*.appwrite.global',
  'https://vitals.vercel-insights.com',
  'https://va.vercel-scripts.com',
  ...(appwriteOrigin ? [appwriteOrigin] : []),
  ...(appwriteWsOrigin ? [appwriteWsOrigin] : []),
].join(' ');

function buildCsp(frameAncestors) {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://telegram.org https://va.vercel-scripts.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connectSources}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
    'upgrade-insecure-requests',
  ].join('; ');
}

const sharedSecurityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Keep Telegram POST webhooks on their exact canonical URL; Next's trailing-slash
  // redirect would otherwise turn /api/... into a 308 before the handler runs.
  trailingSlash: false,
  async headers() {
    return [
      {
        source: '/tg/:path*',
        headers: [
          ...sharedSecurityHeaders,
          {
            key: 'Content-Security-Policy',
            value: buildCsp("'self' https://web.telegram.org https://*.telegram.org"),
          },
        ],
      },
      {
        source: '/((?!tg(?:/|$)).*)',
        headers: [
          ...sharedSecurityHeaders,
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Content-Security-Policy',
            value: buildCsp("'none'"),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
