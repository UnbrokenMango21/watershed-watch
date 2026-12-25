import { markPath, siteColorVar } from "@/lib/charts/siteStyle";

/** A site's color and shape beside its name, the same mark the charts draw. */
export function SiteMark({ slot }: { slot: number }) {
  return <svg className="site-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={markPath(slot, 8, 8, 5.2)} style={{ fill: siteColorVar(slot) }} /></svg>;
}
