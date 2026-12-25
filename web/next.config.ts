import type { NextConfig } from 'next';

// Content Security Policy for the reviewer console. Firebase Auth, Firestore and Storage use
// *.googleapis.com; callable functions run on us-east4 (*.cloudfunctions.net / *.run.app); the
// Auth helper iframe lives on the project's firebaseapp.com domain. The sample-location map uses
// ArcGIS like the public dashboard (assets and blob: workers from js.arcgis.com, WebAssembly).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://js.arcgis.com https://apis.google.com blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://*.googleapis.com https://*.cloudfunctions.net https://*.run.app https://*.firebaseapp.com https://js.arcgis.com https://*.arcgis.com https://*.arcgisonline.com",
  "img-src 'self' https://watershedwatch.app data: blob: https://firebasestorage.googleapis.com https://*.googleusercontent.com https://js.arcgis.com https://*.arcgis.com https://*.arcgisonline.com",
  "style-src 'self' 'unsafe-inline' https://js.arcgis.com",
  "font-src 'self' data: https://js.arcgis.com",
  "frame-src 'self' https://watershedwatch.app https://*.firebaseapp.com https://*.watershedwatch.app",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "upgrade-insecure-requests",
].join("; ");

const localTesting = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === 'true' &&
  (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.startsWith('demo-') ||
    (process.env.NEXT_PUBLIC_FIREBASE_APP_ID === 'emulator-only-app' &&
      process.env.FIREBASE_AUTH_EMULATOR_HOST === '127.0.0.1:9099' &&
      process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8080'));
const securityHeaders = [
  { key: "Content-Security-Policy", value: localTesting
    ? csp.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*").replace('upgrade-insecure-requests', '')
    : csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  outputFileTracingRoot: __dirname,
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
