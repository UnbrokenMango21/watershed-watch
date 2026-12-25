"use client";

import { useState } from "react";
import { ArcgisDashboardDataSource } from "@/lib/data/ArcgisDashboardDataSource";
import { productionArcgisViews } from "@/lib/data/productionResources";
import { saveDataset } from "./DownloadMenu";

/** Reads the approved public views when pressed, then saves them as one ZIP. Saves nothing if any part fails its checks. */
export function DatasetButton({ className }: { className: string }) {
  const [state, setState] = useState<"idle" | "loading" | "error" | "done">("idle");
  const download = async () => {
    if (state === "loading") return;
    setState("loading");
    try {
      const source = new ArcgisDashboardDataSource({ ...productionArcgisViews });
      const [sites, records] = await Promise.all([source.listSites(), source.listObservations()]);
      saveDataset({ sites, records });
      setState("done");
    } catch (error) {
      console.warn("Dataset download failed closed:", error);
      setState("error");
    }
  };
  return (
    <span className="dataset-button">
      <button type="button" className={className} aria-disabled={state === "loading"} onClick={download}>Download the data</button>
      <span role="status">{state === "loading" ? "Preparing the files." : state === "error" ? "The readings couldn’t be loaded. Try again." : state === "done" ? "Saved as a ZIP file." : ""}</span>
    </span>
  );
}
