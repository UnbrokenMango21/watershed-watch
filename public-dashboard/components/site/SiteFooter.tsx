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
          <p>Stream readings from Central Pennsylvania, for watershed research at Penn State.</p>
        </div>
        <nav aria-label="Footer" className="ww-footer-nav">
          <Link href="/research">Research</Link>
          <Link href="/gallery">Gallery</Link>
          <Link href="/dashboard">Dashboard</Link>
        </nav>
        <nav aria-label="Field team" className="ww-footer-nav">
          <a href="/collect">Collector sign-in</a>
          <a href="/review">Reviewer sign-in</a>
          <Link href="/support">Support</Link>
        </nav>
        <nav aria-label="Policies" className="ww-footer-nav">
          <Link href="/privacy">Privacy</Link>
          <Link href="/accessibility">Accessibility</Link>
        </nav>
        <p className="ww-footer-credits">A project site, not the official website of Penn State or the Water Quality Management Lab. Photographs from the research group’s field work. Map data from the <a href="https://www.usgs.gov/national-hydrography/watershed-boundary-dataset">USGS Watershed Boundary Dataset</a> and Esri.</p>
      </div>
    </footer>
  );
}
