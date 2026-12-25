"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EXPORT_PLOT, figureSvg, svgToPng, type FigureCaption, type KeyEntry } from "@/lib/charts/exportFigure";
import type { Figure, Size } from "@/lib/charts/figure";
import { datasetFiles, type Dataset } from "@/lib/downloads/dataset";
import { zip } from "@/lib/downloads/zip";

export function saveFile(content: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Every published reading in one ZIP: two layouts of the readings, the sites, a data dictionary and a README. */
export function saveDataset(dataset: Dataset) {
  const now = new Date();
  saveFile(zip(datasetFiles(dataset, now), now), "application/zip", `watershed-watch-data-${now.toISOString().slice(0, 10)}.zip`);
}

/**
 * Which edge of the button the panel lines up with. A chart sits in a scrolling box that clips anything outside it,
 * so the room is measured inside the nearest clipping box, not the window.
 */
function panelSide(element: HTMLElement): "start" | "end" {
  const box = element.getBoundingClientRect();
  let clip = { left: 0, right: window.innerWidth };
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") { const rect = node.getBoundingClientRect(); clip = { left: rect.left, right: rect.right }; break; }
  }
  const width = Math.min(290, window.innerWidth - 32);
  return box.right - clip.left >= width + 4 || box.right - clip.left >= clip.right - box.left ? "end" : "start";
}

const demo = process.env.NEXT_PUBLIC_DASHBOARD_DATA_MODE === "demo";
/** Demo charts say so in the picture, the file name and the source line, so they can never pass for observations. */
const sourceLine = () => (demo ? "Demonstration data for testing. Not real observations."
  : `Source: Watershed Watch, reviewed public readings, watershedwatch.app/dashboard. Downloaded ${new Date().toISOString().slice(0, 10)}.`);

export interface ChartDownload {
  stem: string;
  /** The readings in this chart, as CSV text. */
  csv: string;
  build: (size: Size) => Figure;
  caption: Omit<FigureCaption, "source">;
  sites: KeyEntry[];
}

/** One button for everything a chart can save: the picture, its readings, or the whole public dataset. */
export function DownloadMenu({ chart, loadDataset, buttonClass }: { chart: ChartDownload; loadDataset?: () => Promise<Dataset>; buttonClass: string }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  // The panel opens toward the side with room, so it never runs off a narrow screen.
  const [align, setAlign] = useState<"start" | "end">("end");
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away); document.removeEventListener("keydown", key); };
  }, [open]);

  const stem = `${demo ? "demo-data" : "watershed-watch"}-${chart.stem}`;
  const picture = () => figureSvg(chart.build(EXPORT_PLOT), { ...chart.caption, title: demo ? `Demo data: ${chart.caption.title}` : chart.caption.title, source: sourceLine() }, chart.sites);
  const run = (save: () => void | Promise<void>) => async () => {
    if (busy) return;
    setProblem(""); setBusy(true);
    try { await save(); setOpen(false); button.current?.focus(); } catch (error) {
      console.warn("Download failed", error);
      setProblem("That file couldn’t be prepared. Nothing was saved. Try again.");
    } finally { setBusy(false); }
  };
  const item = (label: string, detail: string, save: () => void | Promise<void>) => (
    <li><button type="button" onClick={run(save)}><strong>{label}</strong><span>{detail}</span></button></li>
  );
  return (
    <div className="download-menu" ref={root}>
      <button ref={button} type="button" className={buttonClass} aria-expanded={open} aria-controls={id} onClick={() => {
        if (button.current) setAlign(panelSide(button.current));
        setProblem(""); setOpen((value) => !value);
      }}>Download</button>
      <div id={id} className="download-panel" data-align={align} hidden={!open}>
        <p>This chart</p>
        <ul role="list">
          {item("PNG", "Picture for slides and documents", async () => { const { svg, width, height } = picture(); saveFile(await svgToPng(svg, width, height), "image/png", `${stem}.png`); })}
          {item("SVG", "Scalable picture for papers", () => saveFile(picture().svg, "image/svg+xml;charset=utf-8", `${stem}.svg`))}
          {item("CSV", "Readings in this chart", () => saveFile(chart.csv, "text/csv;charset=utf-8", `${stem}.csv`))}
        </ul>
        {loadDataset && !demo ? (
          <>
            <p>Every published reading</p>
            <ul role="list">{item("ZIP", "CSV files, data dictionary and README", async () => saveDataset(await loadDataset()))}</ul>
          </>
        ) : null}
        <p className="download-problem" role="status">{busy ? "Preparing the file." : problem}</p>
      </div>
    </div>
  );
}
