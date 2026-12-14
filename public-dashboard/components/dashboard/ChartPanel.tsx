"use client";

import type { DashboardObservationSeriesPoint, DashboardParameter, DashboardSite } from "@/lib/data/DashboardDataSource";
import { formatRange, formatValue, summarize } from "./chart-data";
import { ChartStepper } from "./ChartControls";
import { CalciteIcon, chartParameterDefinitions as parameterDefinitions, ranges, type RangeName } from "./dashboard-utils";
import { TrendChart } from "./TrendChart";

export function ChartPanel({ site, sourceConnected, recordsLoading, activeParameter, activeRange, points, allPoints, onParameter, onRange, onExport, loading, error, onRetry }: {
  recordsLoading: boolean;
  site: DashboardSite | null;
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
  onExport: () => void;
}) {
  const definition = parameterDefinitions.find((parameter) => parameter.key === activeParameter) ?? parameterDefinitions[0];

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
          {points.length > 0 && <button type="button" className="export-button" onClick={onExport} data-tooltip="Download these readings"><CalciteIcon icon="download" label="Export CSV" /><span>CSV</span></button>}
        </div>
      </div>

      <div className="trend-subbar">
        <label className="parameter-select-wrap">
          <span>Parameter</span>
          <select aria-label="Water quality parameter" value={activeParameter} onChange={(event) => onParameter(event.target.value as DashboardParameter)}>
            {parameterDefinitions.map((parameter) => <option key={parameter.key} value={parameter.key}>{parameter.label}</option>)}
          </select>
        </label>
        {loading || error ? null : <RecordSummary points={allPoints} decimals={definition.decimals} label={definition.label} />}
      </div>

      <div className="parameter-tabs" role="group" aria-label="Water quality parameter">
        {parameterDefinitions.slice(0, 5).map((parameter) => (
          <button key={parameter.key} aria-pressed={parameter.key === activeParameter} type="button" className={parameter.key === activeParameter ? "parameter-tab active" : "parameter-tab"} onClick={() => onParameter(parameter.key)}>
            <span className="parameter-tab-glyph" aria-hidden="true">{parameter.glyph}</span><span>{parameter.shortLabel}</span>
          </button>
        ))}
      </div>

      {loading ? <div className="chart-context-empty" role="status">Loading approved observations…</div> : error ? <div className="chart-context-empty" role="alert"><span>Readings over time could not be loaded.</span><button type="button" onClick={onRetry}>Try again</button></div> : <TrendChart points={points} label={definition.label} decimals={definition.decimals} />}
    </section>
  );
}

/** Range, median and sample count over the site's whole published record, not just the visible range. */
function RecordSummary({ points, decimals, label }: { points: DashboardObservationSeriesPoint[]; decimals: number; label: string }) {
  const summary = summarize(points.map((point) => point.value));
  const unit = points[0]?.unit ?? "";
  if (!summary) return <p className="record-summary" aria-live="polite">No published {label === "pH" ? "pH" : label.toLowerCase()} measurements at this site.</p>;
  return (
    <p className="record-summary" aria-live="polite">
      <span className="record-summary-scope">Whole record</span>
      <span>Range <strong>{formatRange(summary, decimals, unit)}</strong></span>
      <span>Median <strong>{formatValue(summary.median, decimals, unit)}</strong></span>
      <span><strong>{summary.count}</strong> {summary.count === 1 ? "sample" : "samples"}</span>
    </p>
  );
}
