import type { Metadata } from "next";
import { HomePreview } from "@/components/home/HomePreview";
import { SitePage } from "@/components/site/SitePage";

export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false } };

/** Shown inside the website editor. It draws what the editor sends and saves nothing. */
export default function PreviewPage() {
  return <SitePage><HomePreview /></SitePage>;
}
