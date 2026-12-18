import type { NextConfig } from "next";

// Content Security Policy, browser-tested against the live map (2026-11-28):
// - ArcGIS loads its assets and blob: workers from js.arcgis.com and needs WebAssembly
//   ('wasm-unsafe-eval'); tiles and public views come from *.arcgis.com and *.arcgisonline.com.
// - 'unsafe-inline' scripts: Next.js inlines its bootstrap; pages stay static (no per-request nonce).
// - eval stays blocked. ArcGIS probes Function() once to detect CSP and then avoids it.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://js.arcgis.com blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://js.arcgis.com https://*.arcgis.com https://*.arcgisonline.com",
  "img-src 'self' data: blob: https://js.arcgis.com https://*.arcgis.com https://*.arcgisonline.com",
  "style-src 'self' 'unsafe-inline' https://js.arcgis.com",
  "font-src 'self' data: https://js.arcgis.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  output: "standalone",
  poweredByHeader: false,
  // The reviewer console lives on its own origin so reviewer sign-in never shares the public site's.
  async redirects() {
    return [
      // Pages merged on December 17, 2026. Temporary redirects, so browsers do not remember them if a page returns.
      { source: "/how-it-works", destination: "/research#method", permanent: false },
      { source: "/about", destination: "/research#about", permanent: false },
      { source: "/get-the-app", destination: "/support#app", permanent: false },
      { source: "/collect", destination: "https://review.watershedwatch.app/collect", permanent: false },
      { source: "/review", destination: "https://review.watershedwatch.app/review", permanent: false },
      { source: "/review/:path*", destination: "https://review.watershedwatch.app/review/:path*", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  outputFileTracingRoot: __dirname,
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
