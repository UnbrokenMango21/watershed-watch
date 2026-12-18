import type { Metadata } from "next";
import Link from "next/link";
import { DatasetButton } from "@/components/dashboard/DatasetButton";
import { DashboardLink } from "@/components/site/DashboardLink";
import { Photo } from "@/components/site/Photo";
import { SitePage } from "@/components/site/SitePage";
import { labLinks, labProjects, publications, themes } from "@/lib/site/research";

export const metadata: Metadata = {
  title: "Research",
  description: "Stream water quality research in Penn State’s Water Quality Management Lab, how each reading is made and what the readings can tell you.",
  alternates: { canonical: "/research" },
};

export default function ResearchPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>Stream research at Penn State</h1>
        <p className="ww-lead">
          How do farms, roads and towns change the water in Pennsylvania’s streams, and what helps? The{" "}
          <a href={labLinks.lab}>Water Quality Management Lab</a> works on these questions in the Department of Agricultural and Biological
          Engineering, led by <a href={labLinks.pi}>Dr. Femeena Pandara Valappil</a>.
        </p>
      </header>

      <div className="ww-wrap">
        <figure className="ww-photo ww-photo-wide">
          <Photo id="sampling-upstream" sizes="(min-width: 1296px) 1200px, calc(100vw - 40px)" priority className="ww-wide-photo" />
          <figcaption>Collecting a water sample in late winter.</figcaption>
        </figure>
      </div>

      <section className="ww-wrap ww-section" aria-labelledby="themes-title">
        <h2 id="themes-title" className="ww-section-title">What the lab studies</h2>
        <ul className="ww-themes" role="list">
          {themes.map((theme) => (
            <li key={theme.title}>
              <h3>{theme.title}</h3>
              <p>{theme.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="ww-band" id="method" aria-labelledby="method-title">
        <div className="ww-wrap ww-split">
          <div>
            <h2 id="method-title">How a reading is made</h2>
            <dl className="ww-steps">
              <div><dt>At the stream</dt><dd>The team measures the water and notes the weather, clarity and flow. They record only what they measured.</dd></div>
              <div><dt>In the lab</dt><dd>Chloride, sulfate, nitrate, phosphate and sediment come later. Each result keeps its unit, method and analysis time.</dd></div>
              <div><dt>In review</dt><dd>Someone who did not collect or edit the visit approves it, asks for a correction or rejects it.</dd></div>
              <div><dt>In public</dt><dd>Approved readings go on the dashboard. A correction is a new version, and the original is kept.</dd></div>
            </dl>
          </div>
          <Photo id="rinse-and-sample" sizes="(min-width: 960px) 44vw, 100vw" className="ww-split-photo" />
        </div>
      </section>

      <section className="ww-wrap ww-section" id="data" aria-labelledby="data-title">
        <h2 id="data-title">Using the readings</h2>
        <div className="ww-columns">
          <p>Each reading is a periodic sample from one visit to one place, shown with its sample date. It is not continuous monitoring, and it can’t tell you whether water is safe to drink or swim in. For official assessments, see the EPA’s <a href="https://mywaterway.epa.gov/">How’s My Waterway</a>.</p>
          <p>The download has every published reading as CSV files, with a data dictionary for the units. Names, notes and drafts are never published. <Link href="/privacy#published">Privacy</Link> lists what is.</p>
        </div>
        <div className="ww-actions">
          <DashboardLink className="ww-button ww-button-large">Explore approved data</DashboardLink>
          <DatasetButton className="ww-text-button" />
        </div>
      </section>

      <section className="ww-wrap ww-section ww-section-ruled" aria-labelledby="projects-title">
        <h2 id="projects-title">Current projects</h2>
        <ul className="ww-list">
          {labProjects.map((project) => <li key={project}>{project}</li>)}
        </ul>
        <p className="ww-more"><a href={labLinks.projects}>All of the lab’s projects</a></p>
      </section>

      <section className="ww-wrap ww-section ww-section-ruled" aria-labelledby="pubs-title">
        <h2 id="pubs-title">Selected publications</h2>
        <ol className="ww-pubs">
          {publications.map((pub) => (
            <li key={pub.doi}>
              <p className="ww-pub-title"><a href={`https://doi.org/${pub.doi}`}>{pub.title}</a></p>
              <p className="ww-pub-meta">{pub.authors} ({pub.year}). <cite>{pub.venue}</cite>.</p>
            </li>
          ))}
        </ol>
        <p className="ww-more"><a href={labLinks.publications}>All of the lab’s publications</a></p>
      </section>

      <section className="ww-wrap ww-section ww-section-ruled" id="about" aria-labelledby="about-title">
        <h2 id="about-title">About this site</h2>
        <div className="ww-columns">
          <p>Watershed Watch is how the lab records and shares its stream visits. Parth Chougule designed and built it in the lab, with guidance from Dr. Pandara Valappil. The projects and publications above belong to the lab and its collaborators.</p>
          <p>This is a project site, not the official website of Penn State or the lab. For news and people, see the <a href={labLinks.lab}>lab’s website</a> and <a href={labLinks.team}>team</a>. Penn State Extension has practical guides to <a href={labLinks.extension}>water quality</a>.</p>
        </div>
      </section>
    </SitePage>
  );
}
