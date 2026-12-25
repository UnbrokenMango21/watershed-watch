import { cleanContent, DEFAULT_CONTENT, type SiteContent } from "./site_content.mjs";

/** Public documents only. firebase/firestore.rules opens exactly these two paths to everyone. */
const DOCUMENTS = "https://firestore.googleapis.com/v1/projects/central-pa-watershed-dev/databases/(default)/documents";
const demo = () => process.env.NEXT_PUBLIC_DASHBOARD_DATA_MODE === "demo";

/** The published home page. Anything missing, slow or malformed shows the built-in page instead of an error. */
export async function loadSiteContent(): Promise<SiteContent> {
  if (demo()) return DEFAULT_CONTENT;
  try {
    const response = await fetch(`${DOCUMENTS}/siteContent/home`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(4000) });
    if (!response.ok) return DEFAULT_CONTENT;
    const body = await response.json() as { fields?: { content?: { stringValue?: string } } };
    return cleanContent(JSON.parse(body.fields?.content?.stringValue ?? "null"));
  } catch {
    return DEFAULT_CONTENT;
  }
}

export async function loadSitePhoto(id: string): Promise<{ type: string; bytes: Buffer } | null> {
  const response = await fetch(`${DOCUMENTS}/sitePhotos/${id}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const { fields } = await response.json() as { fields?: { data?: { stringValue?: string }; type?: { stringValue?: string } } };
  const type = fields?.type?.stringValue;
  return fields?.data?.stringValue && (type === "image/webp" || type === "image/jpeg") ? { type, bytes: Buffer.from(fields.data.stringValue, "base64") } : null;
}
