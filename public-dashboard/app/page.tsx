import { HomeView } from "@/components/home/HomeView";
import { SitePage } from "@/components/site/SitePage";
import { loadSiteContent } from "@/lib/site/content";

/** Picks up changes made in the website editor within about a minute. */
export const revalidate = 60;

export default async function HomePage() {
  return <SitePage><HomeView content={await loadSiteContent()} /></SitePage>;
}
