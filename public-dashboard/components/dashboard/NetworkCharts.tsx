"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { DashboardObservationRecord, DashboardSite } from "@/lib/data/DashboardDataSource";
import { countWith, formatRange, formatValue, pairedPoints, sampleWord, siteMedians, summarize } from "./chart-data";
import { dischargeComparisonOptions, dischargeOption, dissolvedOxygenOption, siteComparisonOptions, temperatureOption, type ChartOption } from "./chart-options";
import { ScatterChart } from "./ScatterChart";
import { SiteBarChart } from "./SiteBarChart";
import { SiteTimeChart, type TimeSeries } from "./SiteTimeChart";
import { CalciteIcon } from "./dashboard-utils";
import { ListenButton, type ListenSeries } from "./ListenButton";
import { isoDay, slug, toCsv } from "./network-data";

export type NetworkChartsStatus = "loading" | "error" | "empty" | "ready";


type ChartView = "time" | "sites" | "discharge" | "tempdo";
const VIEWS: Array<{ id: ChartView; label: string }> = [
  { id: "time", label: "Over time" },
  { id: "sites", label: "Compare sites" },
  { id: "discharge", label: "Flow and chemistry" },
  { id: "tempdo", label: "Temperature and oxygen" },
];
const SERIES_SLOTS = 8;
const seriesColor = (index: number) => (index < SERIES_SLOTS ? `var(--series-${index + 1})` : "var(--muted)");
const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const day = (iso: string) => dateOnly.format(new Date(iso));
const withUnit = (option: ChartOption) => (option.unit && option.unit !== "pH" ? `${option.label} (${option.unit})` : option.label);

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
  // Color follows the site: the slot is the site's place in the full public site list, never its rank in a chart.
  const ordered = useMemo(() => [...sites].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })), [sites]);
  const colorFor = useMemo(() => {
    const slots = new Map(ordered.map((site, index) => [site.id, seriesColor(index)]));
    return (siteId: string) => slots.get(siteId) ?? "var(--muted)";
  }, [ordered]);
  const siteName = useMemo(() => {
    const names = new Map(sites.map((site) => [site.id, site.name]));
    return (siteId: string) => names.get(siteId) ?? "Unknown site";
  }, [sites]);

  const measured = useMemo(() => siteComparisonOptions.filter((o) => o.parameter && countWith(records, o.parameter) > 0), [records]);
  const hasDischarge = countWith(records, "discharge") > 0;
  const flowOptions = useMemo(() => dischargeComparisonOptions.filter((o) => o.parameter && pairedPoints(records, "discharge", o.parameter).length > 0), [records]);
  const views = VIEWS.filter((v) => v.id !== "discharge" || (hasDischarge && flowOptions.length > 0));

  const [view, setView] = useState<ChartView>("time");
  const [mode, setMode] = useState<"chart" | "table">("chart");
  const [parameterId, setParameterId] = useState<string>(measured.find((o) => o.id === "waterTemperature")?.id ?? measured[0]?.id ?? "");
  const [flowId, setFlowId] = useState<string>(flowOptions[0]?.id ?? "");
  const [focus, setFocus] = useState<string | null>(null);

  const option = measured.find((o) => o.id === parameterId) ?? measured[0];
  const flowOption = flowOptions.find((o) => o.id === flowId) ?? flowOptions[0];
  const choices = view === "discharge" ? flowOptions : view === "tempdo" ? [] : measured;
  const chosen = view === "discharge" ? flowOption : option;

  let summary = "";
  let chart: ReactNode = null;
  let headers: string[] = [];
  let rows: Array<Array<string | number>> = [];
  let legend = false;
  // The download carries the published values with machine-friendly dates; the table rounds for reading.
  let csvHeaders: string[] = [];
  let csvRows: Array<Array<string | number>> = [];
  let listen: ListenSeries[] = [];

  if (view === "time" && option?.parameter) {
    const param = option.parameter;
    const series: TimeSeries[] = ordered.map((site) => ({
      siteId: site.id, name: site.name, color: colorFor(site.id),
      points: records.filter((r) => r.siteId === site.id && r.measurements[param])
        .map((r) => ({ observationId: r.observationId, observedAt: r.observedAt, t: Date.parse(r.observedAt), value: r.measurements[param]!.value }))
        .sort((a, b) => a.t - b.t),
    })).filter((s) => s.points.length > 0);
    const values = series.flatMap((s) => s.points.map((p) => p.value));
    const stats = summarize(values);
    summary = stats ? `${option.label} at ${series.length} ${series.length === 1 ? "site" : "sites"}, ${sampleWord(values.length)}, ranging ${formatRange(stats, option.decimals, option.unit)}.` : "";
    chart = <SiteTimeChart series={series} option={option} summary={summary} highlight={focus} />;
    legend = series.length > 1;
    headers = ["Site", "Date", withUnit(option)];
    rows = series.flatMap((s) => s.points.map((p) => [s.name, day(p.observedAt), p.value.toFixed(option.decimals)]));
    csvHeaders = ["Site", "Date sampled", withUnit(option)];
    csvRows = series.flatMap((s) => s.points.map((p) => [s.name, isoDay(p.observedAt), p.value]));
    listen = series.filter((s) => !focus || s.siteId === focus).map((s) => ({ name: s.name, points: s.points }));
  } else if (view === "sites" && option?.parameter) {
    const medians = siteMedians(records, sites, option.parameter);
    const total = medians.reduce((sum, row) => sum + row.summary.count, 0);
    summary = medians.length ? `Median ${option.name} at each site, from ${sampleWord(total)}. Highest at ${medians[0].site.name}${medians.length > 1 ? `, lowest at ${medians.at(-1)!.site.name}` : ""}.` : "";
    chart = <SiteBarChart rows={medians} option={option} />;
    headers = ["Site", "Median", "Range", "Samples"];
    rows = medians.map(({ site, summary: m }) => [site.name, formatValue(m.median, option.decimals, option.unit), formatRange(m, option.decimals, option.unit), m.count]);
    csvHeaders = ["Site", `Median ${withUnit(option)}`, "Lowest", "Highest", "Samples"];
    csvRows = medians.map(({ site, summary: m }) => [site.name, m.median, m.min, m.max, m.count]);
  } else if (view === "discharge" && flowOption?.parameter) {
    const points = pairedPoints(records, "discharge", flowOption.parameter);
    summary = `${sampleWord(points.length)} where both flow and ${flowOption.name} were measured. Each dot is one visit.`;
    chart = <ScatterChart points={points} x={dischargeOption} y={flowOption} siteName={siteName} colorFor={colorFor} summary={summary} />;
    legend = true;
    headers = ["Site", "Date", withUnit(dischargeOption), withUnit(flowOption)];
    rows = points.map((p) => [siteName(p.siteId), day(p.observedAt), p.x.toFixed(dischargeOption.decimals), p.y.toFixed(flowOption.decimals)]);
    csvHeaders = ["Site", "Date sampled", withUnit(dischargeOption), withUnit(flowOption)];
    csvRows = points.map((p) => [siteName(p.siteId), isoDay(p.observedAt), p.x, p.y]);
  } else if (view === "tempdo") {
    const points = pairedPoints(records, "waterTemperature", "dissolvedOxygen");
    summary = points.length ? `${sampleWord(points.length)} with both readings. Colder water usually holds more oxygen.` : "No visit has both readings yet.";
    chart = points.length ? <ScatterChart points={points} x={temperatureOption} y={dissolvedOxygenOption} siteName={siteName} colorFor={colorFor} summary={summary} /> : null;
    legend = points.length > 0;
    headers = ["Site", "Date", withUnit(temperatureOption), withUnit(dissolvedOxygenOption)];
    rows = points.map((p) => [siteName(p.siteId), day(p.observedAt), p.x.toFixed(temperatureOption.decimals), p.y.toFixed(dissolvedOxygenOption.decimals)]);
    csvHeaders = ["Site", "Date sampled", withUnit(temperatureOption), withUnit(dissolvedOxygenOption)];
    csvRows = points.map((p) => [siteName(p.siteId), isoDay(p.observedAt), p.x, p.y]);
  }

  const viewLabel = VIEWS.find((v) => v.id === view)?.label ?? "chart";
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(csvHeaders, csvRows)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `watershed-watch-${slug(viewLabel)}${chosen && view !== "tempdo" ? `-${slug(chosen.label)}` : ""}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="network-chart-workspace">
      <div className="network-toolbar">
        <div className="network-seg" role="group" aria-label="Chart">
          {views.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>)}
        </div>
        <div className="network-toolbar-end">
          {choices.length > 0 && chosen ? (
            <label className="network-select">
              <span>{view === "discharge" ? "Compare flow with" : "Reading"}</span>
              <select value={chosen.id} onChange={(event) => (view === "discharge" ? setFlowId(event.target.value) : setParameterId(event.target.value))}>
                {choices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </label>
          ) : null}
          <div className="network-seg" role="group" aria-label="Show as">
            <button type="button" aria-pressed={mode === "chart"} onClick={() => setMode("chart")}>Chart</button>
            <button type="button" aria-pressed={mode === "table"} onClick={() => setMode("table")}>Table</button>
          </div>
          {view === "time" && mode === "chart" && option ? (
            <ListenButton series={listen} label={focus ? `${option.name} at ${siteName(focus)}` : `${option.name} at every site`} />
          ) : null}
          {csvRows.length > 0 ? (
            <button type="button" className="network-action" onClick={download} title="Published values with dates as YYYY-MM-DD">
              Download CSV
            </button>
          ) : null}
        </div>
      </div>
      <div className="network-subline">
        {summary ? <p className="network-chart-summary" aria-live="polite">{summary}</p> : <span />}
        {legend && mode === "chart" ? (
          <ul className="chart-legend" aria-label="Sites">
            {ordered.map((site) => (
              <li key={site.id}>
                <button type="button" aria-pressed={focus === site.id} onClick={() => setFocus((current) => (current === site.id ? null : site.id))}
                  onMouseEnter={() => view === "time" && setFocus(site.id)} onMouseLeave={() => view === "time" && setFocus(null)}>
                  <span className="chart-legend-swatch" style={{ background: colorFor(site.id) }} aria-hidden="true" />{site.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {mode === "chart" ? (
        <div className="network-chart-stage" data-view={view}>{chart ?? <p className="network-chart-summary">Nothing to chart for this choice yet.</p>}</div>
      ) : (
        <div className="network-table" role="region" aria-label="Chart data" tabIndex={0}>
          <table>
            <caption className="sr-only">{summary}</caption>
            <thead><tr>{headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => (j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>))}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NetworkChartsEmpty() {
  return (
    <div className="network-charts-empty" role="status">
      <div className="chart-grid" aria-hidden="true" />
      <div className="network-charts-empty-copy">
        <CalciteIcon icon="graph-bar" />
        <strong>No published readings to chart yet</strong>
        <span>These charts fill in after a reviewer approves the first authorized samples and they are published. Test submissions are never published.</span>
        <ul>
          <li><strong>Site comparison.</strong> Median value at each site for one parameter at a time.</li>
          <li><strong>Discharge and water chemistry.</strong> Each sample&apos;s discharge against nitrate, phosphate, chloride, sulfate, conductivity or dissolved solids.</li>
          <li><strong>Temperature and dissolved oxygen.</strong> Each sample&apos;s water temperature against its dissolved oxygen.</li>
        </ul>
        <span className="network-charts-empty-note">A parameter appears here once it has published readings. Flow comparisons require both values from the same sample.</span>
      </div>
    </div>
  );
}
