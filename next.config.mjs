import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const appwriteOrigin = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT
  ? new URL(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT).origin
  : "https://cloud.appwrite.io";

const isDev = process.env.NODE_ENV !== "production";

/**
 * BUG-20: security headers for every response.
 * 'unsafe-inline' scripts/styles are required by Next.js hydration and the
 * Radix/recharts inline styles without a nonce setup; framing is denied.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${appwriteOrigin}`,
  "font-src 'self' data:",
  `connect-src 'self' ${appwriteOrigin}`,
  "object-src 'none'",
  "base-uri 'self'",
  `form-action 'self' ${appwriteOrigin}`,
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets the E2E suite build into its own folder (NEXT_PUBLIC_* values are
  // inlined at build time, so it cannot share the regular build).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Pin the project root so a stray lockfile in a parent folder is not
  // mistaken for the workspace root (Next 15 file tracing).
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
  // BUG-20: do not advertise the framework.
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        // Same protocol and host as the Appwrite endpoint (https in
        // production; the local test emulator runs on http).
        protocol: process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT
          ? new URL(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT).protocol.replace(":", "")
          : "https",
        hostname: process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT
          ? new URL(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT).hostname
          : "cloud.appwrite.io",
      }
    ]
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The OAuth callback URL carries a one-time secret: never send it on
      // as a referrer (this later rule overrides the global policy).
      { source: "/oauth", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default nextConfig;
