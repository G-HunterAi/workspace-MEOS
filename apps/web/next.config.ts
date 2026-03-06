import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@meos/db', '@meos/types', '@meos/validators'],
  allowedDevOrigins: ['192.168.1.70'],
  experimental: {
    typedRoutes: true,
  },
  // Security headers
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // HSTS: enforce HTTPS for 1 year, all subdomains
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          // Legacy XSS filter — defence-in-depth for older browsers
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          // CSP: allow self + Clerk (required for auth iframes/scripts)
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://clerk.com https://*.clerk.com https://*.clerk.dev",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https:",
              "font-src 'self' data:",
              "connect-src 'self' https://clerk.com https://*.clerk.com https://*.clerk.dev",
              "frame-src 'self' https://clerk.com https://*.clerk.com https://*.clerk.dev",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
