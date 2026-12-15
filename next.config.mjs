/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets the E2E suite build into its own folder (NEXT_PUBLIC_* values are
  // inlined at build time, so it cannot share the regular build).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT
          ? new URL(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT).hostname
          : "cloud.appwrite.io",
      }
    ]
  }
};

export default nextConfig;
