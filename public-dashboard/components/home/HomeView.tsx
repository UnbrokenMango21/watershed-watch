import Image from "next/image";
import Link from "next/link";
import { DashboardLink } from "@/components/site/DashboardLink";
import { Photo } from "@/components/site/Photo";
import { fieldPhotos, type FieldPhotoId } from "@/lib/site/photos";
import type { SiteContent, SitePhoto } from "@/lib/site/site_content.mjs";
import { EveryVisit } from "./EveryVisit";
import { River } from "./River";
import "./home.css";

function Picture({ photo, sizes, className, priority, decorative }: { photo: SitePhoto; sizes: string; className?: string; priority?: boolean; decorative?: boolean }) {
  if (photo.id in fieldPhotos) return <Photo id={photo.id as FieldPhotoId} sizes={sizes} className={className} priority={priority} decorative={decorative} />;
  // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed by the website editor
  return <span className={["ww-pic", className].filter(Boolean).join(" ")}><img src={`/media/site/${photo.id}`} alt={decorative ? "" : photo.alt} width={photo.width} height={photo.height} loading={priority ? "eager" : "lazy"} decoding="async" /></span>;
}

const VALUE = "15.4";

/** The four things that happen to a reading, drawn rather than described. All use one practice reading. */
function Phone() {
  return (
    <div className="hm-phone" aria-hidden="true">
      <div className="hm-phone-top"><b>Water temperature</b><i>4 of 6</i></div>
      <p className="hm-phone-value">{VALUE}<small>°C</small></p>
      <div className="hm-phone-keys">{["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map((key) => <span key={key}>{key}</span>)}</div>
      <p className="hm-phone-saved"><Tick /> Saved on this phone</p>
    </div>
  );
}
const Tick = () => <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function LabSheet() {
  const rows = [["Site 1", VALUE, "7.7", "1.2", "18.0"], ["Site 2", "14.9", "7.6", "0.9", "16.4"], ["Site 3", "17.2", "7.9", "2.1", null], ["Site 4", "16.8", "7.8", null, null], ["Site 5", "15.1", "7.5", null, null]];
  return (
    <div className="hm-sheet" aria-hidden="true">
      <table>
        <thead><tr><th>Visit</th><th>°C</th><th>pH</th><th className="hm-lab">Nitrate</th><th className="hm-lab">Chloride</th></tr></thead>
        <tbody>{rows.map((row, r) => <tr key={row[0]}>{row.map((cell, c) => <td key={c} data-follow={r === 0 && c === 1 ? "true" : undefined} data-active={r === 2 && c === 4 ? "true" : undefined} data-new={c > 2 && cell ? "true" : undefined}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function SecondCheck() {
  return (
    <div className="hm-check" aria-hidden="true">
      <div className="hm-people">
        <span><Person /><b>Collected it</b></span>
        <svg viewBox="0 0 120 16" className="hm-arrow"><path d="M2 8h112M107 2l7 6-7 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span data-second="true"><Person /><b>Approves it</b></span>
      </div>
      <p className="hm-check-value">{VALUE}<small>°C</small><em><Tick /></em></p>
    </div>
  );
}
const Person = () => <svg viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r="31" className="hm-person-back" /><circle cx="32" cy="25" r="10" /><path d="M13 54c2-11 10-16 19-16s17 5 19 16a31 31 0 0 1-38 0Z" /></svg>;

export function HomeView({ content }: { content: SiteContent }) {
  const { hero, steps, data, photos, sections, team, notice } = content;
  const visuals = [
    <div className="hm-field" key="field"><Picture photo={steps[0].photo ?? { id: "sample-bottle" }} sizes="(max-width: 860px) 100vw, 60vw" /><Phone /></div>,
    <LabSheet key="lab" />,
    <SecondCheck key="check" />,
    <DashboardLink key="map" className="hm-map"><Image src="/media/interface/map-sites.webp" alt="The public map, with the group’s sampling sites marked across Central Pennsylvania." width={1038} height={510} sizes="(max-width: 860px) 100vw, 60vw" /></DashboardLink>,
  ];
  return (
    <div className="hm">
      {notice ? <p className="hm-notice" data-edit="notice">{notice}</p> : null}
      <section className="hm-hero" aria-labelledby="hero-title" data-edit="hero">
        <Picture photo={hero.photo} sizes="(max-width: 600px) 80vw, 100vw" className="hm-hero-photo" priority />
        <div className="ww-wrap hm-hero-copy">
          <h1 id="hero-title">{hero.title}</h1>
          <div>
            {hero.text ? <p>{hero.text}</p> : null}
            <DashboardLink className="ww-button ww-button-large ww-button-light">{hero.button}</DashboardLink>
          </div>
        </div>
      </section>

      <River>
        <ol className="hm-steps">
          {steps.map((step, i) => (
            <li key={i} className="hm-step" data-edit={`step-${i}`}>
              <div className="hm-step-visual">{visuals[i]}</div>
              <div className="hm-step-copy"><h2>{step.title}</h2>{step.text ? <p>{step.text}</p> : null}</div>
            </li>
          ))}
        </ol>
      </River>

      <EveryVisit {...data} />

      {sections.map((section, i) => (
        <section className="hm-extra" key={i} data-edit={`section-${i}`} data-photo={section.photo ? "true" : undefined}>
          <div className="ww-wrap">
            {section.photo ? <Picture photo={section.photo} sizes="(max-width: 860px) 100vw, 55vw" /> : null}
            <div><h2>{section.title}</h2>{section.text ? <p>{section.text}</p> : null}{section.url ? <a className="ww-text-link" href={section.url}>{section.label}</a> : null}</div>
          </div>
        </section>
      ))}

      <section className="hm-photos" aria-labelledby="photos-title" data-edit="photos">
        <header className="ww-wrap"><h2 id="photos-title">{photos.title}</h2><Link href="/gallery" className="ww-text-link">All photographs</Link></header>
        {/* Scrollable with the keyboard, so it can take focus. */}
        <ul tabIndex={0} aria-label="Photographs from site visits">
          {photos.items.map((photo, i) => <li key={`${photo.id}-${i}`}><Picture photo={photo} sizes="(max-width: 860px) 82vw, 46vw" /></li>)}
        </ul>
      </section>

      <section className="hm-team" aria-labelledby="team-title" data-edit="team">
        <div className="ww-wrap">
          <div><h2 id="team-title">{team.title}</h2>{team.text ? <p>{team.text}</p> : null}</div>
          <Link href="/support#app" className="hm-door"><PhoneIcon /><b>Get the field app</b></Link>
          <a href="https://review.watershedwatch.app/" className="hm-door"><ScreenIcon /><b>Sign in</b></a>
        </div>
      </section>
    </div>
  );
}
const PhoneIcon = () => <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><rect x="14" y="4" width="20" height="40" rx="5" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M21 38h6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>;
const ScreenIcon = () => <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><rect x="5" y="9" width="38" height="25" rx="4" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M2 40h44M5 18h38M18 18v16M30 18v16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>;
