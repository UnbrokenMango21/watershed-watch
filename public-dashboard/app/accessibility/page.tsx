import type { Metadata } from "next";
import Link from "next/link";
import { SitePage } from "@/components/site/SitePage";

export const metadata: Metadata = {
  title: "Accessibility",
  description: "How the Watershed Watch website and dashboard work with a keyboard, a screen reader and different displays, and what is still being checked.",
  alternates: { canonical: "/accessibility" },
};

export default function AccessibilityPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>Accessibility</h1>
        <p className="ww-lead">We aim for WCAG 2.2 level AA on the website and the dashboard.</p>
      </header>

      <div className="ww-wrap ww-prose">
        <section aria-labelledby="built">
          <h2 id="built">What works today</h2>
          <ul className="ww-list">
            <li>Every page works with a keyboard and has a link to skip to the content.</li>
            <li>Colors are chosen to meet contrast requirements in light and dark.</li>
            <li>Photographs have text descriptions.</li>
            <li>Motion is limited and stops when your device asks for less.</li>
            <li>Pages fit small screens and enlarged text.</li>
          </ul>
        </section>

        <section aria-labelledby="map">
          <h2 id="map">Map and charts</h2>
          <p>Every site on the map is also in the list beside it. Every chart has a table with the same readings, and the arrow keys step through a chart one reading at a time. Each site has its own shape as well as its own color.</p>
        </section>

        <section aria-labelledby="status">
          <h2 id="status">Still to check</h2>
          <p>Pages are tested with automated tools at phone and desktop widths. A full review with screen readers has not been done, so we don’t claim full conformance.</p>
          <p>If something doesn’t work for you, <Link href="/support#contact" className="ww-text-link">tell us</Link> so we can fix it.</p>
        </section>
      </div>
    </SitePage>
  );
}
