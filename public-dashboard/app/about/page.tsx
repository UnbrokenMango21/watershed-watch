import type { Metadata } from "next";
import Link from "next/link";
import { DashboardLink } from "@/components/site/DashboardLink";
import { Photo } from "@/components/site/Photo";
import { SitePage } from "@/components/site/SitePage";
import { labLinks } from "@/lib/site/research";

export const metadata: Metadata = {
  title: "About",
  description: "What Watershed Watch is, who it is for, where its map data comes from and who built it.",
};

export default function AboutPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>About Watershed Watch</h1>
        <p className="ww-lead">A public window into the streams Penn State researchers sample in Central Pennsylvania. Part of the lab’s <Link href="/research">watershed research</Link>.</p>
      </header>

      <div className="ww-wrap">
        <figure className="ww-photo ww-photo-wide">
          <Photo id="riparian-buffer" sizes="(min-width: 1296px) 1200px, calc(100vw - 40px)" priority className="ww-about-photo" />
          <figcaption>A wooded buffer along a stream in early spring.</figcaption>
        </figure>
      </div>

      <div className="ww-wrap ww-prose-grid">
        <section aria-labelledby="who">
          <h2 id="who">Who It’s For</h2>
          <p>Collectors record visits in the field and finish them in the <a href="/collect">web collector</a>. An independent reviewer checks each submission. Anyone can explore published readings on the dashboard.</p>
        </section>

        <section aria-labelledby="not">
          <h2 id="not">What It Is Not</h2>
          <p>Not a live sensor network or an alert service. Readings are field samples, published after review. For official assessments, see the EPA’s <a href="https://mywaterway.epa.gov/">How’s My Waterway</a>.</p>
        </section>

        <section aria-labelledby="map-data">
          <h2 id="map-data">Where the Map Comes From</h2>
          <p>Watershed boundaries from the <a href="https://www.usgs.gov/national-hydrography/watershed-boundary-dataset">USGS Watershed Boundary Dataset</a>; terrain and streams from Esri basemaps. Reference geography only.</p>
        </section>

        <section aria-labelledby="status">
          <h2 id="status">Where Things Stand</h2>
          <p>The field app is in testing with the research team on iPhone and Android. The review console and dashboard are live.</p>
          <p><DashboardLink className="ww-text-link">Open the dashboard</DashboardLink></p>
        </section>

        <section aria-labelledby="credits">
          <h2 id="credits">Acknowledgments</h2>
          <p>Designed and built by Parth Chougule in the <a href={labLinks.lab}>Water Quality Management Lab</a> at Penn State, with guidance from <a href={labLinks.pi}>Dr. Femeena Pandara Valappil</a>. Photographs from the lab’s field work.</p>
          <p>This is a project site, not the official website of Penn State or the lab.</p>
        </section>
      </div>
    </SitePage>
  );
}
