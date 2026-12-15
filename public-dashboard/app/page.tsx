import Link from "next/link";
import { DashboardLink } from "@/components/site/DashboardLink";
import { Photo } from "@/components/site/Photo";
import { LiveStreams } from "@/components/site/LiveStreams";
import { SitePage } from "@/components/site/SitePage";
import { fieldPhotos, galleryPreview } from "@/lib/site/photos";

export default function HomePage() {
  return (
    <SitePage>
      <section className="ww-wrap ww-intro-split" aria-labelledby="hero-title">
        <div className="ww-intro-copy">
          <h1 id="hero-title">Understanding Our Waterways</h1>
          <p className="ww-intro-lead">Penn State researchers measure the streams of Central Pennsylvania through the seasons. Explore the observations they’ve reviewed, one site at a time.</p>
          <div className="ww-actions">
            <DashboardLink className="ww-button ww-button-large">Explore the Dashboard</DashboardLink>
            <Link href="/research" className="ww-text-link">About the research</Link>
          </div>
        </div>
        <figure className="ww-intro-photo">
          <Photo id="sampling-upstream" sizes="(min-width: 960px) 44vw, 100vw" priority />
          <figcaption>Collecting a water sample in late winter.</figcaption>
        </figure>
      </section>

      <section className="ww-wrap ww-section ww-product" aria-labelledby="product-title">
        <header className="ww-section-head ww-section-head-split">
          <div>
            <h2 id="product-title">See What We’ve Measured</h2>
            <p className="ww-section-lead">Temperature, oxygen, nutrients and flow at each site we visit, checked by a researcher before it appears.</p>
          </div>
        </header>
        <LiveStreams />
      </section>

      <section className="ww-feature" aria-labelledby="why-title">
        <Photo id="streambank-stabilization" sizes="100vw" className="ww-feature-photo" />
        <div className="ww-feature-shade" aria-hidden="true" />
        <div className="ww-wrap ww-feature-copy">
          <h2 id="why-title">How Land Use Shapes a Stream</h2>
          <p>Fertilizer, road salt and loose soil can reach a stream after rain. Repeated samples help researchers trace how water quality changes upstream and downstream.</p>
          <p><Link href="/research" className="ww-text-link ww-text-link-light">Read about the research</Link></p>
        </div>
      </section>

      <section className="ww-wrap ww-section" aria-labelledby="gallery-title">
        <header className="ww-section-head ww-section-head-split">
          <div>
            <h2 id="gallery-title">From Our Site Visits</h2>
          </div>
          <Link href="/gallery" className="ww-button ww-button-large">View the Gallery</Link>
        </header>
        <ul className="ww-strip" role="list">
          {galleryPreview.map((id) => (
            <li key={id}>
              <Link href={`/gallery#${id}`} className="ww-strip-link" aria-label={`Open in the gallery: ${fieldPhotos[id].caption}`}>
                <Photo id={id} sizes="(min-width: 960px) 25vw, 50vw" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="ww-wrap ww-section ww-cta" aria-labelledby="cta-title">
        <div className="ww-cta-copy">
          <h2 id="cta-title">For the Field Team</h2>
          <p className="ww-section-lead">Record a visit on your phone, even without a signal. Once it syncs, open the same visit on a computer to add lab results or check a reading.</p>
          <div className="ww-actions">
            <a href="/collect" className="ww-button ww-button-large">Open Collector</a>
            <Link href="/get-the-app" className="ww-text-link">Get the Field App</Link>
          </div>
        </div>
        <Photo id="meter-case" sizes="(min-width: 960px) 44vw, 100vw" className="ww-cta-photo" />
      </section>
    </SitePage>
  );
}
