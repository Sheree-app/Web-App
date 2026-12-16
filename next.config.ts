import type { NextConfig } from "next";

/**
 * The mobile app's environment was named for Expo (`EXPO_PUBLIC_*`). Rather than
 * ask for a second set of secrets, the web build re-exports the same values under
 * the `NEXT_PUBLIC_` names the browser needs. Anything already named
 * `NEXT_PUBLIC_*` wins, so the app can be migrated to the web-native names later
 * without touching this file.
 */
const env = {
  NEXT_PUBLIC_API_URL: (process.env.NEXT_PUBLIC_API_URL || process.env.EXPO_PUBLIC_API_URL || "").trim(),
  NEXT_PUBLIC_CONVEX_URL: (process.env.NEXT_PUBLIC_CONVEX_URL || process.env.EXPO_PUBLIC_CONVEX_URL || "").trim(),
  NEXT_PUBLIC_SUPABASE_URL:
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.EXPO_PUBLIC_SUPABASE_KEY ??
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??
    "",
  NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY:
    process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY ?? process.env.EXPO_PUBLIC_PAYSTACK_PUBLIC_KEY ?? "",
  // Web Push: the public VAPID key is safe in the bundle; the private half is a
  // function secret. Accepts either the web-native or the Expo-prefixed name.
  NEXT_PUBLIC_VAPID_PUBLIC_KEY:
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ??
    process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ??
    process.env.VAPID_PUBLIC_KEY ??
    "",
  NEXT_PUBLIC_MEDIA_STORAGE_PROVIDER:
    process.env.NEXT_PUBLIC_MEDIA_STORAGE_PROVIDER ??
    process.env.EXPO_PUBLIC_MEDIA_STORAGE_PROVIDER ??
    "",
  NEXT_PUBLIC_R2_PUBLIC_BASE_URL:
    process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL ?? process.env.EXPO_PUBLIC_R2_PUBLIC_BASE_URL ?? "",
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL ?? process.env.EXPO_PUBLIC_SITE_URL ?? "",
  // The mobile app bakes GOOGLE_PLACES_API_KEY into its binaries for Google
  // Maps, so it is already public. A web-specific, referrer-restricted key in
  // NEXT_PUBLIC_GOOGLE_MAPS_API_KEY takes precedence.
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? process.env.GOOGLE_PLACES_API_KEY ?? "",
};

const r2Host = (() => {
  try {
    return env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL
      ? new URL(env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL).hostname
      : null;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  env,
  // Dev server only. Next blocks its dev scripts for any origin other than
  // localhost, so opening the app from a phone at the Mac's network address
  // (http://192.168.x.x:3001) served the HTML but never ran the JavaScript:
  // nothing worked, and the sign-in form fell back to a plain page reload that
  // just cleared the fields. These are the private (LAN / hotspot) ranges.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local"],
  // The policy page used to live at /privacy-policy; keep old links working.
  async redirects() {
    return [{ source: "/privacy-policy", destination: "/privacy", permanent: true }];
  },
  async headers() {
    const associationHeaders = [
      { key: "Content-Type", value: "application/json; charset=utf-8" },
      {
        key: "Cache-Control",
        value: "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    ];

    return [
      { source: "/.well-known/apple-app-site-association", headers: associationHeaders },
      { source: "/apple-app-site-association", headers: associationHeaders },
      { source: "/.well-known/assetlinks.json", headers: associationHeaders },
    ];
  },
  images: {
    // Serve images straight from their source (R2 / cdn.sheree.world) instead of
    // through Vercel's /_next/image optimizer. The optimizer is metered: once the
    // plan's quota ran out, every optimized image returned 402
    // OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED and failed to load.
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "*.supabase.in" },
      { protocol: "https", hostname: "*.r2.dev" },
      { protocol: "https", hostname: "images.unsplash.com" },
      // Placeholder photos in the staging seed data (picsum redirects to fastly).
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "fastly.picsum.photos" },
      { protocol: "https", hostname: "cdn.sheree.world" },
      ...(r2Host ? [{ protocol: "https" as const, hostname: r2Host }] : []),
    ],
  },
  // The ported mobile source is kept for reference and is not part of the build.
  outputFileTracingExcludes: {
    "*": ["./mobile/**"],
  },
};

export default nextConfig;
