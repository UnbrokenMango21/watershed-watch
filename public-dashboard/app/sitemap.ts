import type { MetadataRoute } from "next";

const PAGES = ["", "/dashboard", "/research", "/gallery", "/support", "/privacy", "/accessibility"];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((path) => ({ url: `https://watershedwatch.app${path}`, changeFrequency: path === "/dashboard" ? "weekly" : "monthly" }));
}
