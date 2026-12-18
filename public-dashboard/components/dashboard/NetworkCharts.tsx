"use client";

import { useCallback, useMemo, useState } from "react";
import type { DashboardObservationRecord, DashboardSite } from "@/lib/data/DashboardDataSource";
import type { Dataset } from "@/lib/downloads/dataset";
import { datasetColumns, longCsv } from "@/lib/downloads/dataset";
import { axisTitle, canLog, defaultScale, distributionFigure, pairFigure, qualifiedText, timeFigure, type DistributionRow, type Figure, type PairedPoint, type Size, type TimeSeries } from "@/lib/charts/figure";
import type { ScaleKind } from "@/lib/charts/scales";
import { siteSlots } from "@/lib/charts/siteStyle";
import { countWith, describe, excludedPairs, formatRange, formatValue, isQualified, pairedPoints, siteMedians, summarize } from "./chart-data";
import { dischargeComparisonOptions, dischargeOption, dissolvedOxygenOption, readingOptions, temperatureOption, type ChartOption } from "./chart-options";
import { sampleLine } from "./chart-caption";
import { DownloadMenu, type ChartDownload } from "./DownloadMenu";
import { FigureView } from "./FigureView";
import { ListenButton } from "./ListenButton";
import { SiteMark } from "./SiteMark";
import { CalciteIcon } from "./dashboard-utils";
import { isoDay, slug, toCsv } from "./network-data";
import { OXYGEN_SOURCE_URL } from "@/lib/charts/oxygen";

export type NetworkChartsStatus = "loading" | "error" | "empty" | "ready";

type ChartView = "time" | "sites" | "discharge" | "tempdo";
const VIEWS: Array<{ id: ChartView; label: string }> = [
  { id: "time", label: "Over time" },
  { id: "sites", label: "Compare sites" },
  { id: "discharge", label: "Flow and chemistry" },
  { id: "tempdo", label: "Temperature and oxygen" },
];
const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const day = (iso: string) => dateOnly.format(new Date(iso));
const sentence = (option: ChartOption) => axisTitle(option).split(" (")[0];

interface View {
  summary: string;
  build: (size: Size) => Figure;
  headers: string[];
  rows: string[][];
  download: ChartDownload;
  /** Every plotted value, to decide whether a log axis makes sense. */
  values: number[];
}

/** Network-wide charts from approved, published observations at every public site: one large chart at a time. */
export function NetworkCharts({ status, records, sites, onRetry }: {
  status: NetworkChartsStatus;
  records: DashboardObservationRecord[];
  sites: DashboardSite[];
  onRetry: () => void;
}) {
  return (
    <section className="network-charts" aria-labelledby="network-charts-heading">
      <h2 id="network-charts-heading" className="sr-only">Charts for all monitoring sites</h2>
      {status === "loading" ? (
        <div className="chart-context-empty network-charts-state" role="status">Loading readings…</div>
      ) : status === "error" ? (
        <div className="chart-context-empty network-charts-state" role="alert">
          <strong>Charts could not be loaded</strong>
          <span>Nothing partial is shown. Check your connection and try again.</span>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      ) : status === "empty" || records.length === 0 ? (
        <NetworkChartsEmpty />
      ) : (
        <NetworkChartsReady records={records} sites={sites} />
      )}
    </section>
  );
}

function NetworkChartsReady({ records, sites }: { records: DashboardObservationRecord[]; sites: DashboardSite[] }) {
  const slots = useMemo(() => siteSlots(sites), [sites]);
  const refs = useMemo(() => [...sites].sort((a, b) => slots.get(a.id)! - slots.get(b.id)!).map((site) => ({ siteId: site.id, name: site.name, slot: slots.get(site.id)! })), [sites, slots]);

  const measured = useMemo(() => readingOptions.filter((o) => o.parameter && countWith(records, o.parameter) > 0), [records]);
  const flowOptions = useMemo(() => dischargeComparisonOptions.filter((o) => o.parameter && pairedPoints(records, "discharge", o.parameter).length > 0), [records]);
  const views = VIEWS.filter((v) => v.id !== "discharge" || flowOptions.length > 0);

  const [view, setView] = useState<ChartView>("time");
  const [mode, setMode] = useState<"chart" | "table">("chart");
  const [parameterId, setParameterId] = useState<string>(measured.find((o) => o.id === "waterTemperature")?.id ?? measured[0]?.id ?? "");
  const [flowId, setFlowId] = useState<string>(flowOptions[0]?.id ?? "");
  // A visitor's own choice of axis, kept for each chart and reading.
  const [scales, setScales] = useState<Record<string, ScaleKind>>({});
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const option = measured.find((o) => o.id === parameterId) ?? measured[0];
  const flowOption = flowOptions.find((o) => o.id === flowId) ?? flowOptions[0];
  const chosen = view === "discharge" ? flowOption : view === "tempdo" ? dissolvedOxygenOption : option;

  const seriesFor = useCallback((o: ChartOption): TimeSeries[] => refs.map((site) => ({ ...site,
    points: records.filter((r) => r.siteId === site.siteId && r.measurements[o.parameter!])
      .map((r) => ({ observationId: r.observationId, observedAt: r.observedAt, t: Date.parse(r.observedAt), value: r.measurements[o.parameter!]!.value, qualifier: r.measurements[o.parameter!]!.qualifier }))
      .sort((a, b) => a.t - b.t) })).filter((series) => series.points.length > 0), [records, refs]);
  const pairsFor = useCallback((x: ChartOption, y: ChartOption): PairedPoint[] => {
    const points = pairedPoints(records, x.parameter!, y.parameter!);
    return refs.flatMap((site) => points.filter((point) => point.siteId === site.siteId).map((point) => ({ ...point, ...site })));
  }, [records, refs]);

  const series = useMemo(() => (option ? seriesFor(option) : []), [option, seriesFor]);
  const choice = scales[`${view}:${chosen?.id}`];

  const current = useMemo((): { scale: ScaleKind; view: View } | null => {
    if (!chosen) return null;
    if (view === "time" || view === "sites") {
      const readings = series.flatMap((s) => s.points.map((p) => ({ ...p, siteId: s.siteId })));
      const values = readings.filter((p) => !isQualified(p)).map((p) => p.value), stats = summarize(values);
      if (!stats) return null;
      const scale = choice ?? defaultScale(chosen, values);
      const qualified = readings.length - values.length;
      const line = sampleLine(readings) + (qualified ? `. ${qualified} with a qualifier, not drawn at a value` : "");
      const csv = longCsv({ sites, records }, [chosen.parameter!]);
      const legend = series.map(({ name, slot }) => ({ name, slot }));
      if (view === "time") return { scale, view: {
        values, summary: `${line}. Range ${formatRange(stats, chosen.decimals, chosen.unit)}.`,
        build: (size) => timeFigure({ series, option: chosen, scale }, size),
        headers: ["Site", "Date", axisTitle(chosen)],
        rows: series.flatMap((s) => s.points.map((p) => [s.name, day(p.observedAt), isQualified(p) ? qualifiedText(p.qualifier!) : formatValue(p.value, chosen.decimals, "")])),
        download: { stem: `${slug(chosen.name)}-over-time`, csv, build: (size) => timeFigure({ series, option: chosen, scale }, size),
          caption: { title: `${axisTitle(chosen)} over time`, subtitle: line }, sites: legend },
      } };
      // Sites in order of their median (siteMedians), each with its n and the readings left out of the median.
      const medians = siteMedians(records, sites, chosen.parameter!);
      const rows: DistributionRow[] = medians.map((m) => ({ ...series.find((s) => s.siteId === m.site.id)!, excluded: m.excluded }));
      const unranked = series.filter((s) => !medians.some((m) => m.site.id === s.siteId));
      const order = `Sites are in order of median, highest first${unranked.length ? `. Not ranked, every reading qualified: ${unranked.map((s) => s.name).join(", ")}` : ""}`;
      const build = (size: Size) => distributionFigure({ rows, option: chosen, scale }, size);
      return { scale, view: {
        values, summary: `${line}. ${order}.`, build,
        headers: ["Site", "n", "Not in median", "Lowest", "25th percentile", "Median", "75th percentile", "Highest"],
        rows: rows.map((row) => {
          const d = describe(row.points.filter((p) => !isQualified(p)).map((p) => p.value))!;
          return [row.name, String(d.count), String(row.excluded ?? 0), ...[d.min, d.q1, d.median, d.q3, d.max].map((v) => formatValue(v, chosen.decimals, ""))];
        }),
        download: { stem: `${slug(chosen.name)}-by-site`, csv, build,
          caption: { title: `${axisTitle(chosen)} at each site`, subtitle: `${line}. ${order}.` }, sites: [] },
      } };
    }
    const [x, y] = view === "discharge" ? [dischargeOption, chosen] : [temperatureOption, dissolvedOxygenOption];
    const pairs = pairsFor(x, y);
    if (pairs.length === 0) return null;
    const saturation = view === "tempdo";
    const positive = pairs.every((p) => p.x > 0 && p.y > 0);
    const scale = saturation ? "linear" : choice ?? (positive ? "log" : "linear");
    const build = (size: Size) => pairFigure({ pairs, x, y, scale, saturation }, size);
    const skipped = excludedPairs(records, x.parameter!, y.parameter!);
    const left = skipped ? ` ${skipped === 1 ? "One visit with a qualified reading, such as below detection, is" : `${skipped} visits with a qualified reading, such as below detection, are`} left out. No value is substituted.` : "";
    const line = sampleLine(pairs);
    return { scale, view: {
      values: pairs.map((p) => p.y), summary: `${line}. Both were measured on the same visit.${left}`, build,
      headers: ["Site", "Date", axisTitle(x), axisTitle(y)],
      rows: pairs.map((p) => [p.name, day(p.observedAt), formatValue(p.x, x.decimals, ""), formatValue(p.y, y.decimals, "")]),
      download: { stem: `${slug(y.name)}-and-${slug(x.name)}`, build,
        csv: toCsv(["site_name", "sample_date", csvColumn(x), csvColumn(y)], pairs.map((p) => [p.name, isoDay(p.observedAt), p.x, p.y])),
        caption: { title: `${axisTitle(y)} and ${sentence(x).toLowerCase()} (${x.unit})`, subtitle: `${line}. Both measured on the same visit.${left}` },
        sites: refs.filter((site) => pairs.some((p) => p.siteId === site.siteId)).map(({ name, slot }) => ({ name, slot })) },
    } };
  }, [chosen, view, series, choice, sites, records, pairsFor, refs]);

  const loadDataset = useCallback(async (): Promise<Dataset> => ({ sites, records }), [sites, records]);
  const figure = current?.view;
  const highlight = pinned ?? hovered;
  const shown = new Set(view === "time" || view === "sites" ? series.map((s) => s.siteId)
    : pairedPoints(records, view === "discharge" ? "discharge" : "waterTemperature", chosen?.parameter ?? "dissolvedOxygen").map((p) => p.siteId));
  const notes = useMemo(() => figure?.build({ width: 900, height: 480 }).notes ?? [], [figure]);
  const showScale = mode === "chart" && figure && view !== "tempdo" && chosen && canLog(chosen, figure.values);

  return (
    <div className="network-chart-workspace">
      <div className="network-toolbar">
        <div className="network-seg" role="group" aria-label="Chart">
          {views.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>)}
        </div>
        {figure ? <DownloadMenu chart={figure.download} loadDataset={loadDataset} buttonClass="network-action" /> : null}
        <div className="network-toolbar-end">
          {view !== "tempdo" && chosen ? (
            <label className="network-select">
              <span>{view === "discharge" ? "Compare flow with" : "Reading"}</span>
              <select value={chosen.id} onChange={(event) => (view === "discharge" ? setFlowId(event.target.value) : setParameterId(event.target.value))}>
                {(view === "discharge" ? flowOptions : measured).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </label>
          ) : null}
          {showScale ? (
            <div className="network-seg" role="group" aria-label={view === "discharge" ? "Axes" : "Axis"}>
              {(["linear", "log"] as const).map((kind) => (
                <button key={kind} type="button" aria-pressed={current!.scale === kind} onClick={() => setScales((all) => ({ ...all, [`${view}:${chosen!.id}`]: kind }))}>{kind === "log" ? "Log" : "Linear"}</button>
              ))}
            </div>
          ) : null}
          <div className="network-seg" role="group" aria-label="Show as">
            <button type="button" aria-pressed={mode === "chart"} onClick={() => setMode("chart")}>Chart</button>
            <button type="button" aria-pressed={mode === "table"} onClick={() => setMode("table")}>Table</button>
          </div>
          {view === "time" && mode === "chart" && option ? (
            <ListenButton series={series.filter((s) => !pinned || s.siteId === pinned).map((s) => ({ ...s, points: s.points.filter((p) => !isQualified(p)) }))} label={pinned ? `${option.name} at ${refs.find((site) => site.siteId === pinned)?.name}` : `${option.name} at every site`} />
          ) : null}
        </div>
      </div>
      {figure ? (
        <>
          <div className="network-subline">
            <p className="network-chart-summary" aria-live="polite">{figure.summary}</p>
            {mode === "chart" && view !== "sites" ? (
              <ul className="chart-legend" aria-label="Bring one site forward">
                {refs.filter((site) => shown.has(site.siteId)).map((site) => (
                  <li key={site.siteId}>
                    <button type="button" aria-pressed={pinned === site.siteId} onClick={() => setPinned((now) => (now === site.siteId ? null : site.siteId))}
                      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(site.siteId); }} onPointerLeave={() => setHovered(null)}>
                      <SiteMark slot={site.slot} />{site.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {mode === "chart" ? (
            <>
              <div className="network-chart-stage" data-view={view}>
                <FigureView key={`${view}:${chosen!.id}`} build={figure.build} label={`${figure.download.caption.title}. ${figure.summary}`} highlight={view === "sites" ? null : highlight} />
              </div>
              <div className="figure-notes">
                {notes.map((note) => <p key={note}>{note}</p>)}
                {view === "tempdo" ? <p><a href={OXYGEN_SOURCE_URL}>USGS Technical Memorandum 2011.03</a> gives the equations.</p> : null}
              </div>
            </>
          ) : (
            <div className="network-table" role="region" aria-label="Chart data" tabIndex={0}>
              <table>
                <caption className="ww-visually-hidden">{figure.download.caption.title}. {figure.summary}</caption>
                <thead><tr>{figure.headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{figure.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => (j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>))}</tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      ) : <p className="network-chart-summary">{view === "time" || view === "sites" ? "Every published reading of this parameter carries a qualifier, so none can be drawn at a value. Choose Table for the list." : "No visit has both readings yet."}</p>}
    </div>
  );
}

const csvColumn = (option: ChartOption) => datasetColumns.find((column) => column.parameter === option.parameter)!.column;

function NetworkChartsEmpty() {
  return (
    <div className="network-charts-empty" role="status">
      <div className="network-charts-empty-copy">
        <CalciteIcon icon="graph-bar" />
        <strong>No published readings to chart yet</strong>
        <span>Charts appear here after a reviewer approves the first samples.</span>
      </div>
    </div>
  );
}
