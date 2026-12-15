import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./site.css";

const publicSans = localFont({
  src: "./fonts/PublicSans-Variable-latin.woff2",
  weight: "400 700",
  variable: "--pww-font-sans-face",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://watershedwatch.app"),
  title: { default: "Watershed Watch", template: "%s | Watershed Watch" },
  description:
    "Water quality readings from Central Pennsylvania streams, collected in the field and reviewed by a person before they are published.",
  applicationName: "Watershed Watch",
  icons: { icon: "/brand/watershed-watch-mark.svg", apple: "/apple-touch-icon.png" },
  robots: { index: true, follow: true },
  // Link previews (Slack, Messages, social). No og:title here, so each page's own title is used.
  openGraph: {
    type: "website",
    siteName: "Watershed Watch",
    locale: "en_US",
    images: [{ url: "/og/watershed-watch.jpg", width: 1200, height: 630, alt: "Watershed Watch over a Central Pennsylvania stream valley" }],
  },
  twitter: { card: "summary_large_image", images: ["/og/watershed-watch.jpg"] },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F3EC" },
    { media: "(prefers-color-scheme: dark)", color: "#0F1A17" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="system" className={publicSans.variable}>
      <head>
        {/* The dashboard's map tiles and public views come from these hosts. */}
        <link rel="preconnect" href="https://services.arcgisonline.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://services9.arcgis.com" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
