/**
 * The browser always talks to its own origin: /api and /socket.io.
 * In development those are proxied to the API on port 4000. Set TICKLN_API_ORIGIN to point elsewhere
 * (for example a staging API behind the same host).
 */
const apiOrigin = process.env.TICKLN_API_ORIGIN || 'http://localhost:4000';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The browser tests build into their own folder, so they never disturb a running dev server.
  distDir: process.env.TICKLN_DIST || '.next',
  // The dev badge would sit over the sidebar account row.
  devIndicators: false,
  // Stop next dev from writing AGENTS.md into the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  // Socket.IO requests /socket.io/?EIO=4 with a trailing slash; don't redirect it away.
  skipTrailingSlashRedirect: true,
  async headers() {
    // The folder name carries the version, so a font file never changes under its address.
    return [{ source: '/fonts/v1/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiOrigin}/api/:path*` },
      // Order matters: the first match wins, and the handshake is /socket.io/?EIO=4 with its slash kept.
      { source: '/socket.io/', destination: `${apiOrigin}/socket.io/` },
      { source: '/socket.io/:path*', destination: `${apiOrigin}/socket.io/:path*` },
    ];
  },
};

export default nextConfig;
