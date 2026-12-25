import type { Metadata } from "next";
import { GalleryGrid } from "@/components/site/GalleryGrid";
import { SitePage } from "@/components/site/SitePage";

export const metadata: Metadata = {
  title: "Gallery",
  description: "Photographs from stream sampling visits and conservation sites in Central Pennsylvania.",
  alternates: { canonical: "/gallery" },
};

export default function GalleryPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>In the field</h1>
        <p className="ww-lead">Sampling visits, streams and the conservation work around them.</p>
      </header>
      <section className="ww-wrap ww-gallery-page" aria-label="Field photographs">
        <GalleryGrid />
        <p className="ww-gallery-note">Photographs from the research group’s field work. Captions don’t give exact places.</p>
      </section>
    </SitePage>
  );
}
