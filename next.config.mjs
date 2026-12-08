/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Keep Telegram POST webhooks on their exact canonical URL; Next's trailing-slash
  // redirect would otherwise turn /api/... into a 308 before the handler runs.
  trailingSlash: false,
};

export default nextConfig;
