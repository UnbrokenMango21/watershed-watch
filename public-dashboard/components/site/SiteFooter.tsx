import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="ww-footer">
      <div className="ww-wrap ww-footer-grid">
        <div className="ww-footer-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG lockup */}
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet="/brand/watershed-watch-horizontal-dark.svg" />
            <img src="/brand/watershed-watch-horizontal.svg" alt="Watershed Watch" width={147} height={30} />
          </picture>
          <p>Field observations of stream water quality in Central Pennsylvania, supporting watershed research at Penn State.</p>
        </div>
        <nav aria-label="Footer" className="ww-footer-nav">
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/research">Research</Link>
          <Link href="/how-it-works">How It Works</Link>
          <Link href="/gallery">Gallery</Link>
          <Link href="/about">About</Link>
          <Link href="/get-the-app">Get the App</Link>
        </nav>
        <nav aria-label="Team access and policies" className="ww-footer-nav">
          <a href="/collect">Collector sign-in</a>
          <a href="/review">Reviewer sign-in</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/accessibility">Accessibility</Link>
          <Link href="/support">Support</Link>
        </nav>
        <div className="ww-footer-credits">
          <p>Photographs from the research group’s field work. Screenshot captions say whether they show a test record or published readings. Watershed Watch is an independent project site and is not the official website of Penn State or the WaQuM Lab.</p>
          <p>Watershed boundaries: <a href="https://www.usgs.gov/national-hydrography/watershed-boundary-dataset">USGS Watershed Boundary Dataset</a>. Basemaps and streams: Esri.</p>
        </div>
      </div>
    </footer>
  );
}
