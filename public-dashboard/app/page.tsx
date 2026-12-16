import Image from "next/image";
import Link from "next/link";
import { DashboardLink } from "@/components/site/DashboardLink";
import { HomeReadings } from "@/components/site/HomeReadings";
import { Photo } from "@/components/site/Photo";
import { SitePage } from "@/components/site/SitePage";
import { fieldPhotos, galleryPreview } from "@/lib/site/photos";
import "./home.css";

export default function HomePage() {
  return (
    <SitePage>
      <div className="ww-home">
        <section className="ww-home-hero ww-home-dark" aria-labelledby="hero-title">
          {/* A little under full width on phones, so a 3x screen takes the 1080 px file instead of the 1600. */}
          <Photo id="wading-measurement" sizes="(max-width: 600px) 80vw, 100vw" className="ww-home-hero-photo" priority />
          <div className="ww-home-hero-copy">
            <h1 id="hero-title">How much water flows by in a second?</h1>
            <p className="ww-home-lead">Depth and speed change from bank to bank. Penn State researchers measure both across a stream to work out its flow.</p>
            <div className="ww-actions">
              <a href="#flow" className="ww-button ww-button-large ww-button-light">See what they measured</a>
              <DashboardLink className="ww-text-link ww-text-link-light">Open the dashboard</DashboardLink>
            </div>
          </div>
          <p className="ww-home-hero-caption">Measuring across a stream in Central Pennsylvania</p>
        </section>

        <HomeReadings />

        <section className="ww-home-land ww-home-dark" aria-labelledby="land-title">
          <Photo id="farmland-valley" sizes="100vw" className="ww-home-land-photo" />
          <div className="ww-home-land-copy">
            <div className="ww-wrap">
              <h2 id="land-title">Rain carries the land into the stream</h2>
              <div>
                <p className="ww-home-lead">Fertilizer, road salt and loose soil can wash in after a storm. Repeated samples help researchers trace what changes upstream and downstream.</p>
                <Link href="/research" className="ww-text-link ww-text-link-light">Read about the research</Link>
              </div>
            </div>
          </div>
        </section>

        <section className="ww-home-visits" aria-labelledby="visits-title">
          <div className="ww-wrap">
            <header className="ww-home-head">
              <h2 id="visits-title">From our site visits</h2>
              <Link href="/gallery" className="ww-text-link">See all the photographs</Link>
            </header>
            <ul className="ww-home-wall" role="list">
              {galleryPreview.map((id, i) => (
                <li key={id}>
                  <Link href={`/gallery#${id}`} aria-label={`Open in the gallery: ${fieldPhotos[id].caption}`}>
                    <Photo id={id} sizes={`(max-width: 900px) 78vw, ${i < 2 ? "50vw" : "30vw"}`} />
                  </Link>
                  <p>{fieldPhotos[id].caption}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="ww-home-lab" aria-labelledby="lab-title">
          <div className="ww-wrap">
            <div className="ww-home-lab-copy">
              <h2 id="lab-title">Back from the stream?</h2>
              <p className="ww-home-lead">When your phone says “Ready on the web,” open the same visit on your computer. Your field readings are already there.</p>
              <div className="ww-actions">
                <a href="/collect" className="ww-button ww-button-large">Open Collector</a>
                <Link href="/get-the-app" className="ww-text-link">Get the field app</Link>
              </div>
              <dl className="ww-home-steps">
                <div><dt>At the stream</dt><dd>Save the visit on your phone, with or without a signal.</dd></div>
                <div><dt>In the lab</dt><dd>Add results with their units, method and analysis time. Leave pending readings blank.</dd></div>
                <div><dt>Before the map</dt><dd>A second researcher checks the visit and decides whether to publish it.</dd></div>
              </dl>
            </div>
            <div className="ww-home-lab-media">
              <Photo id="sample-bottle" sizes="(max-width: 900px) 100vw, 60vw" className="ww-home-lab-photo" />
              <Image src="/media/interface/phone-ready-on-web.webp" alt="The iPhone app showing a visit marked Ready on the web." width={720} height={1565} sizes="(max-width: 900px) 48vw, 330px" className="ww-home-phone" />
              <p>App shown with a practice visit</p>
            </div>
          </div>
        </section>
      </div>
    </SitePage>
  );
}
