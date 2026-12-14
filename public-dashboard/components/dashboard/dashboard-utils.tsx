import { createElement } from "react";
import type { DashboardParameter, LatestSiteCondition } from "@/lib/data/DashboardDataSource";

export const parameterDefinitions: Array<{
  key: DashboardParameter;
  label: string;
  shortLabel: string;
  glyph: string;
  decimals: number;
  /** Charted from the approved measurement table only; the public latest-condition view has no field for it. */
  seriesOnly?: boolean;
  /** No longer collected. Never charted; a published reading still shows in the latest readings if one exists. */
  retired?: boolean;
}> = [
  { key: "waterTemperature", label: "Water Temperature", shortLabel: "Temperature", glyph: "°C", decimals: 1 },
  { key: "ph", label: "pH", shortLabel: "pH", glyph: "pH", decimals: 2 },
  { key: "dissolvedOxygen", label: "Dissolved Oxygen", shortLabel: "Dissolved Oxygen", glyph: "O₂", decimals: 1 },
  { key: "specificConductivity", label: "Specific Conductivity", shortLabel: "Conductivity", glyph: "µS", decimals: 0 },
  { key: "nitrate", label: "Nitrate (as N)", shortLabel: "Nitrate", glyph: "N", decimals: 2 },
  { key: "dissolvedOxygenSaturation", label: "Dissolved Oxygen Saturation", shortLabel: "DO saturation", glyph: "%", decimals: 1 },
  { key: "totalDissolvedSolids", label: "Total Dissolved Solids", shortLabel: "TDS", glyph: "TDS", decimals: 1 },
  { key: "oxidationReductionPotential", label: "Oxidation-Reduction Potential", shortLabel: "ORP", glyph: "mV", decimals: 0, retired: true },
  { key: "chloride", label: "Chloride", shortLabel: "Chloride", glyph: "Cl", decimals: 2 },
  { key: "sulfate", label: "Sulfate", shortLabel: "Sulfate", glyph: "SO₄", decimals: 2 },
  { key: "phosphate", label: "Phosphate (as P)", shortLabel: "Phosphate", glyph: "P", decimals: 2 },
  { key: "discharge", label: "Discharge", shortLabel: "Discharge", glyph: "Q", decimals: 3 },
  { key: "sediment", label: "Sediment", shortLabel: "Sediment", glyph: "mg/L", decimals: 3, seriesOnly: true },
  { key: "waterDepth", label: "Water Depth", shortLabel: "Water Depth", glyph: "m", decimals: 3, seriesOnly: true },
];

export const ranges = ["7D", "30D", "90D", "1Y", "All"] as const;
export type RangeName = (typeof ranges)[number];
export type MapTool = "layers" | "legend" | "basemap" | null;
export type MobileView = "sites" | "map" | "data";

export function CalciteIcon({ icon, label, scale = "s" }: { icon: string; label?: string; scale?: "s" | "m" | "l" }) {
  return createElement("calcite-icon", {
    icon,
    scale,
    ...(label ? { "text-label": label } : { "aria-hidden": "true" }),
  });
}

// Public views mix exact and date-only visits. Their timestamps do not carry a precision
// flag, so show the Eastern sampling date without implying a measured time of day.
export function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  }).format(new Date(iso));
}

export function formatShortDate(iso: string) {
  // Readings from an earlier year always carry their year, so "Sep 5" is never mistaken for this fall.
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "America/New_York" }).format(date);
}

export function rangeStart(range: RangeName, timestamps: string[]) {
  if (range === "All" || timestamps.length === 0) return Number.NEGATIVE_INFINITY;
  const latest = Math.max(...timestamps.map((iso) => Date.parse(iso)));
  const days = range === "7D" ? 7 : range === "30D" ? 30 : range === "90D" ? 90 : 365;
  return latest - days * 24 * 60 * 60 * 1000;
}

/** Parameters the charts can show. ORP is no longer collected and is never charted. */
export const chartParameterDefinitions = parameterDefinitions.filter((parameter) => !parameter.retired);

/** Parameters the latest-condition view can report; series-only parameters appear in charts instead. */
export const latestParameterDefinitions = parameterDefinitions.filter((parameter) => !parameter.seriesOnly && !parameter.retired);

/** Retired parameters appear in the latest readings only when the published sample actually carries them. */
export function latestRowsFor(condition: LatestSiteCondition) {
  return parameterDefinitions.filter((parameter) => !parameter.seriesOnly &&
    (!parameter.retired || condition.measurements.some((measurement) => measurement.parameter === parameter.key)));
}

export function completenessFor(condition: LatestSiteCondition | null | undefined) {
  if (!condition) return "missing" as const;
  const primaryCount = condition.measurements.filter((measurement) =>
    latestParameterDefinitions.some((parameter) => parameter.key === measurement.parameter),
  ).length;
  return primaryCount >= latestParameterDefinitions.length ? "complete" as const : "partial" as const;
}

export function completenessLabel(completeness: "complete" | "partial" | "missing") {
  return completeness === "complete" ? "Reviewed" : completeness === "partial" ? "Reviewed" : "No sample";
}
