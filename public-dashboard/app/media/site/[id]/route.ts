import { loadSitePhoto } from "@/lib/site/content";
import { isUpload } from "@/lib/site/site_content.mjs";

/** A photograph added in the website editor. Its id is a hash of its bytes, so it can be cached for good. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const photo = isUpload(id) ? await loadSitePhoto(id).catch(() => null) : null;
  if (!photo) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(photo.bytes), { headers: { "Content-Type": photo.type, "Cache-Control": "public, max-age=31536000, immutable", "Content-Disposition": "inline" } });
}
