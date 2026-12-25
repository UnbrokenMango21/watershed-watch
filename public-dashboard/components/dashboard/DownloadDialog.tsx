"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { datasetColumns, datasetFiles, datasetWorkbook, describeSelection, selectDataset, type Dataset, type Selection } from "@/lib/downloads/dataset";
import { zip } from "@/lib/downloads/zip";
import type { DashboardParameter } from "@/lib/data/DashboardDataSource";
import { isoDay } from "./network-data";
import { saveFile } from "./DownloadMenu";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const toggled = <T,>(list: readonly T[], item: T) => (list.includes(item) ? list.filter((other) => other !== item) : [...list, item]);

/** Choose sites, dates and measurements, then save them for Excel or as CSV files. Nothing chosen means everything. */
export function DownloadDialog({ loadDataset, className }: { loadDataset: () => Promise<Dataset>; className: string }) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error" | "saved">("idle");
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [parameters, setParameters] = useState<DashboardParameter[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  const load = () => {
    setState("loading");
    loadDataset().then((loaded) => { setDataset(loaded); setState("idle"); }).catch((error) => { console.warn("Download data failed closed:", error); setState("error"); });
  };
  const open = () => { dialog.current?.showModal(); setState("idle"); if (!dataset) load(); };
  // A press on the dimmed page closes the form, as Escape already does.
  useEffect(() => {
    const element = dialog.current;
    const away = (event: MouseEvent) => { if (event.target === element) element?.close(); };
    element?.addEventListener("click", away);
    return () => element?.removeEventListener("click", away);
  }, []);

  const available = useMemo(() => datasetColumns.filter((item) => dataset?.records.some((record) => record.measurements[item.parameter])), [dataset]);
  const days = useMemo(() => dataset?.records.map((record) => isoDay(record.observedAt)).sort() ?? [], [dataset]);
  const selection: Selection = { siteIds, from, to, parameters };
  const chosen = useMemo(() => dataset && selectDataset(dataset, { siteIds, from, to, parameters }), [dataset, siteIds, from, to, parameters]);
  const visits = chosen?.records.length ?? 0;
  const readings = chosen?.records.reduce((sum, record) => sum + Object.keys(record.measurements).length, 0) ?? 0;
  const backwards = Boolean(from && to && from > to);
  const summary = state === "loading" ? "Loading the readings." : state === "error" ? "The readings couldn’t be loaded. Nothing was saved."
    : backwards ? "The first date is after the last date." : dataset && !visits ? "No published visits match. Widen the dates or choose more sites."
      : `${state === "saved" ? "Saved: " : ""}${visits} ${visits === 1 ? "visit" : "visits"}, ${readings} ${readings === 1 ? "reading" : "readings"}`;

  const save = () => {
    if (!dataset || !chosen || !visits || backwards) return;
    const now = new Date(), text = describeSelection(dataset, selection);
    const part = [siteIds.length === 1 ? dataset.sites.find((site) => site.id === siteIds[0])?.code.toLowerCase() : "", from && `from-${from}`, to && `to-${to}`].filter(Boolean).join("-");
    const name = `watershed-watch-${part || (text ? "selection" : "data")}-saved-${isoDay(now.toISOString())}`;
    try {
      if (format === "xlsx") saveFile(datasetWorkbook(chosen, now, text), XLSX, `${name}.xlsx`);
      else saveFile(zip(datasetFiles(chosen, now, text), now), "application/zip", `${name}.zip`);
      setState("saved");
    } catch (error) { console.warn("Download failed", error); setState("error"); }
  };

  return (
    <>
      <button type="button" className={className} onClick={open}>Download data</button>
      <dialog ref={dialog} className="download-dialog" aria-labelledby={`${id}-title`}>
        <form method="dialog" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <header><h2 id={`${id}-title`}>Download data</h2><button type="button" onClick={() => dialog.current?.close()} aria-label="Close">×</button></header>
          <p>Approved readings only. Leave a group empty to include all of it.</p>
          <fieldset><legend>Sites</legend><div className="download-choices">
            {dataset?.sites.map((site) => <label key={site.id}><input type="checkbox" checked={siteIds.includes(site.id)} onChange={() => { setState("idle"); setSiteIds((list) => toggled(list, site.id)); }} />{site.name}</label>)}
          </div></fieldset>
          <fieldset><legend>Sample dates</legend><div className="download-dates">
            <label>From<input type="date" value={from} min={days[0]} max={days.at(-1)} onChange={(event) => { setState("idle"); setFrom(event.target.value); }} /></label>
            <label>To<input type="date" value={to} min={days[0]} max={days.at(-1)} onChange={(event) => { setState("idle"); setTo(event.target.value); }} /></label>
          </div></fieldset>
          <fieldset><legend>Measurements</legend><div className="download-choices">
            {available.map((item) => <label key={item.parameter}><input type="checkbox" checked={parameters.includes(item.parameter)} onChange={() => { setState("idle"); setParameters((list) => toggled(list, item.parameter)); }} />{item.label}</label>)}
          </div></fieldset>
          <fieldset><legend>File</legend><div className="download-choices">
            <label><input type="radio" name={`${id}-format`} checked={format === "xlsx"} onChange={() => setFormat("xlsx")} />Excel workbook</label>
            <label><input type="radio" name={`${id}-format`} checked={format === "csv"} onChange={() => setFormat("csv")} />CSV files (ZIP)</label>
          </div></fieldset>
          <footer>
            <p role="status">{summary}</p>
            {state === "error" && !dataset ? <button type="button" className="primary" onClick={load}>Try again</button> : <button type="submit" className="primary" aria-disabled={!visits || backwards}>Download</button>}
          </footer>
        </form>
      </dialog>
    </>
  );
}
