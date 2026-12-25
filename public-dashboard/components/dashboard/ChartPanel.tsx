"use client";

import { useMemo, useState } from "react";
import type { DashboardObservationSeriesPoint, DashboardParameter, DashboardSite } from "@/lib/data/DashboardDataSource";
import { axisTitle, canLog, defaultScale, qualifiedText, timeFigure, type Size } from "@/lib/charts/figure";
import type { ScaleKind } from "@/lib/charts/scales";
import { longCsv, type Dataset } from "@/lib/downloads/dataset";
import { sampleLine } from "./chart-caption";
import { formatRange, formatValue, isQualified, summarize } from "./chart-data";
import { optionFor } from "./chart-options";
import { ChartStepper } from "./ChartControls";
import { DownloadMenu } from "./DownloadMenu";
import { FigureView } from "./FigureView";
import { slug } from "./network-data";
import { CalciteIcon, formatDateTime, chartParameterDefinitions as parameterDefinitions, ranges, type RangeName } from "./dashboard-utils";

export function ChartPanel({ site, slot, sourceConnected, recordsLoading, activeParameter, activeRange, points, allPoints, onParameter, onRange, loadDataset, loading, error, onRetry }: {
  recordsLoading: boolean;
  site: DashboardSite | null;
  /** The site's color and shape, the same as in the network charts. */
  slot: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  sourceConnected: boolean;
  activeParameter: DashboardParameter;
  activeRange: RangeName;
  points: DashboardObservationSeriesPoint[];
  /** The whole published record for this site and parameter, for the range, median and sample count. */
  allPoints: DashboardObservationSeriesPoint[];
  onParameter: (parameter: DashboardParameter) => void;
  onRange: (range: RangeName) => void;
  loadDataset?: () => Promise<Dataset>;
}) {
  const definition = parameterDefinitions.find((parameter) => parameter.key === activeParameter) ?? parameterDefinitions[0];
  const option = optionFor(definition.key)!;
  const [mode, setMode] = useState<"chart" | "table">("chart");
  const [scales, setScales] = useState<Partial<Record<DashboardParameter, ScaleKind>>>({});
  const ordered = useMemo(() => points.map((point) => ({ ...point, t: Date.parse(point.observedAt) })).sort((a, b) => a.t - b.t), [points]);
  const values = ordered.filter((point) => !isQualified(point)).map((point) => point.value);
  const loggable = canLog(option, values);
  const scale = scales[definition.key] ?? defaultScale(option, values);
  const build = useMemo(() => (size: Size) => timeFigure({ series: [{ siteId: site?.id ?? "", name: site?.name ?? "", slot, points: ordered }], option, scale }, size), [site, slot, ordered, option, scale]);

  if (!site) {
    return (
      <section className="trend-panel trend-panel-context-empty" aria-labelledby="trend-heading">
        <div className="trend-toolbar compact-context-toolbar">
          <div className="trend-title-block">
            <div className="trend-title-line"><h2 id="trend-heading">Time Series</h2></div>
          </div>
        </div>
        <div className="chart-context-empty" role="status">
          <CalciteIcon icon={sourceConnected || recordsLoading ? "cursor-click" : "offline"} label="Time-series state" />
          <strong>{recordsLoading ? "Checking for approved records…" : sourceConnected ? "Select a monitoring site" : "Records unavailable"}</strong>
          <span>{recordsLoading ? "Readings over time appear when you select a site." : sourceConnected ? "Choose a site from the list or the map." : "Approved records couldn't be loaded. Nothing partial is shown."}</span>
        </div>
      </section>
    );
  }

  return (
    <section className="trend-panel" aria-labelledby="trend-heading">
      <div className="trend-toolbar">
        <div className="trend-title-block">
          <div className="trend-title-line">
            <ChartStepper options={parameterDefinitions} current={definition} labelFor={(parameter) => parameter.label} onChange={(parameter) => onParameter(parameter.key)}>
              <h2 id="trend-heading">{definition.label}</h2>
            </ChartStepper>
            <span className="trend-site-name">{site.name}</span>
          </div>
        </div>
        <div className="chart-actions">
          <div className="range-controls" aria-label="Time range">
            {ranges.map((range) => (
              <button key={range} type="button" className={range === activeRange ? "range-button active" : "range-button"} aria-pressed={range === activeRange} onClick={() => onRange(range)}>{range}</button>
            ))}
          </div>
          {ordered.length > 0 && !loading && !error && (
            <DownloadMenu buttonClass="export-button" loadDataset={loadDataset} chart={{
              stem: `${slug(site.name)}-${slug(option.name)}${activeRange === "All" ? "" : `-${activeRange.toLowerCase()}`}`,
              csv: longCsv({ sites: [site], records: ordered.map((point) => ({ observationId: point.observationId, siteId: site.id, observedAt: point.observedAt, measurements: { [point.parameter]: point } })) }, [definition.key]),
              build,
              caption: { title: `${axisTitle(option)} at ${site.name}`, subtitle: sampleLine(ordered.map((point) => ({ ...point, siteId: site.id }))) },
              sites: [],
            }} />
          )}
        </div>
      </div>

      <div className="trend-subbar">
        <label className="parameter-select-wrap">
          <span>Parameter</span>
          <select aria-label="Water quality parameter" value={activeParameter} onChange={(event) => onParameter(event.target.value as DashboardParameter)}>
            {parameterDefinitions.map((parameter) => <option key={parameter.key} value={parameter.key}>{parameter.label}</option>)}
          </select>
        </label>
        {loading || error ? null : <RecordSummary points={allPoints} decimals={definition.decimals} />}
        {ordered.length > 0 && !loading && !error ? (
          <div className="trend-options">
            {loggable && mode === "chart" ? <button type="button" className="trend-option" aria-pressed={scale === "log"} onClick={() => setScales((all) => ({ ...all, [definition.key]: scale === "log" ? "linear" : "log" }))}>Log axis</button> : null}
            <button type="button" className="trend-option" aria-pressed={mode === "table"} onClick={() => setMode((now) => (now === "table" ? "chart" : "table"))}>Table</button>
          </div>
        ) : null}
      </div>

      <div className="parameter-tabs" role="group" aria-label="Water quality parameter">
        {parameterDefinitions.slice(0, 5).map((parameter) => (
          <button key={parameter.key} aria-pressed={parameter.key === activeParameter} type="button" className={parameter.key === activeParameter ? "parameter-tab active" : "parameter-tab"} onClick={() => onParameter(parameter.key)}>
            <span className="parameter-tab-glyph" aria-hidden="true">{parameter.glyph}</span><span>{parameter.shortLabel}</span>
          </button>
        ))}
      </div>

      {loading ? <div className="chart-context-empty" role="status">Loading approved observations…</div> : error ? <div className="chart-context-empty" role="alert"><span>Readings over time could not be loaded.</span><button type="button" onClick={onRetry}>Try again</button></div> : ordered.length === 0 ? <EmptySeries label={option.name} hasHistory={allPoints.length > 0} /> : mode === "table" ? (
        <div className="network-table trend-table" role="region" aria-label="Readings" tabIndex={0}>
          <table>
            <caption className="ww-visually-hidden">{axisTitle(option)} at {site.name}</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">{axisTitle(option)}</th></tr></thead>
            <tbody>{ordered.map((point) => <tr key={point.observationId}><th scope="row">{formatDateTime(point.observedAt)}</th><td>{isQualified(point) ? qualifiedText(point.qualifier!) : formatValue(point.value, option.decimals, "")}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <FigureView key={`${site.id}:${definition.key}`} className="trend-chart" build={build} label={`${axisTitle(option)} at ${site.name}. ${sampleLine(ordered.map((point) => ({ ...point, siteId: site.id })))}.`} />}
    </section>
  );
}

/** Range, median and sample count over the site's whole published record, not just the visible range. */
function RecordSummary({ points, decimals }: { points: DashboardObservationSeriesPoint[]; decimals: number }) {
  const summary = summarize(points.filter((point) => !isQualified(point)).map((point) => point.value));
  const qualified = points.filter(isQualified).length;
  const unit = points[0]?.unit ?? "";
  if (!summary) return qualified ? <p className="record-summary"><span>{qualified} {qualified === 1 ? "reading" : "readings"} with a qualifier, not drawn at a value</span></p> : null;
  return (
    <p className="record-summary" aria-live="polite">
      <span className="record-summary-scope">Whole record</span>
      <span>Range <strong>{formatRange(summary, decimals, unit)}</strong></span>
      <span>Median <strong>{formatValue(summary.median, decimals, unit)}</strong></span>
      <span><strong>{summary.count}</strong> {summary.count === 1 ? "sample" : "samples"}</span>
      {qualified ? <span><strong>{qualified}</strong> with a qualifier, not in range or median</span> : null}
    </p>
  );
}

function EmptySeries({ label, hasHistory }: { label: string; hasHistory: boolean }) {
  return (
    <div className="chart-empty" role="status">
      <div className="chart-empty-copy">
        <strong>{hasHistory ? `No ${label} measurements in this range` : `No published ${label} measurements at this site`}</strong>
        <span>{hasHistory ? "Choose another time range or parameter." : "Choose another parameter or monitoring site."}</span>
      </div>
    </div>
  );
}
