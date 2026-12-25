"use client";

import { useEffect, useState } from "react";
import { cleanContent, DEFAULT_CONTENT, type SiteContent } from "@/lib/site/site_content.mjs";
import { HomeView } from "./HomeView";

const EDITORS = ["https://review.watershedwatch.app", ...(process.env.NODE_ENV === "development" ? ["http://127.0.0.1:3100"] : [])];

/** Draws the page an editor is working on. Pressing any part tells the editor which fields to open. */
export function HomePreview() {
  const [content, setContent] = useState<SiteContent>(DEFAULT_CONTENT);
  useEffect(() => {
    let editor: { source: Window; origin: string } | null = null;
    const receive = (event: MessageEvent) => {
      if (!EDITORS.includes(event.origin) || event.source !== window.parent || event.data?.type !== "ww-preview") return;
      editor = { source: window.parent, origin: event.origin };
      try { setContent(cleanContent(event.data.content)); } catch { /* Half-typed text: keep the last good page. */ }
    };
    const choose = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const part = (event.target as Element).closest?.("[data-edit]")?.getAttribute("data-edit");
      if (part && editor) editor.source.postMessage({ type: "ww-edit", part }, editor.origin);
    };
    window.addEventListener("message", receive);
    document.addEventListener("click", choose, true);
    for (const origin of EDITORS) if (window.parent !== window) window.parent.postMessage({ type: "ww-ready" }, origin);
    return () => { window.removeEventListener("message", receive); document.removeEventListener("click", choose, true); };
  }, []);
  return <div className="hm-editing"><HomeView content={content} /></div>;
}
