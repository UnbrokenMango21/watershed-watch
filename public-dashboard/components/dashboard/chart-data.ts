/** Pure chart statistics. Type-only imports, so the node test runner can load this file directly. */
import type { DashboardObservationRecord, DashboardParameter, DashboardSite } from "@/lib/data/DashboardDataSource";

/** Visits more than this many days apart are never joined by a line. Most sites were visited every 4 to 16 days. */
export const GAP_DAYS = 21;

export interface Summary { count: number; min: number; max: number; median: number }

/** Count, minimum, maximum and median of finite values; null when there are none. */
export function summarize(values: number[]): Summary | null {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { count: sorted.length, min: sorted[0], max: sorted.at(-1)!, median };
}

export interface Distribution extends Summary { q1: number; q3: number }

/** A quantile by linear interpolation between ordered readings (type 7, the default in R, NumPy and Excel). */
export function quantile(sorted: number[], p: number): number {
  const at = (sorted.length - 1) * p, low = Math.floor(at);
  return sorted[low] + (at - low) * ((sorted[low + 1] ?? sorted[low]) - sorted[low]);
}

/** Summary with the quartiles. */
export function describe(values: number[]): Distribution | null {
  const summary = summarize(values);
  if (!summary) return null;
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return { ...summary, q1: quantile(sorted, 0.25), q3: quantile(sorted, 0.75) };
}

/** A value with its unit. pH has no unit after the number. */
export function formatValue(value: number, decimals: number, unit: string) {
  const number = value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return unit && unit !== "pH" ? `${number} ${unit}` : number;
}

export function formatRange(summary: Summary, decimals: number, unit: string) {
  const min = summary.min.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${min} to ${formatValue(summary.max, decimals, unit)}`;
}

export const sampleWord = (count: number) => `${count} ${count === 1 ? "sample" : "samples"}`;

export interface PairPoint { observationId: string; siteId: string; observedAt: string; x: number; y: number }

/** Observations that carry both parameters. Nothing is interpolated or paired across observations. */
export function pairedPoints(records: DashboardObservationRecord[], x: DashboardParameter, y: DashboardParameter): PairPoint[] {
  return records.flatMap((record) => {
    const a = record.measurements[x], b = record.measurements[y];
    return a && b ? [{ observationId: record.observationId, siteId: record.siteId, observedAt: record.observedAt, x: a.value, y: b.value }] : [];
  });
}

export const countWith = (records: DashboardObservationRecord[], parameter: DashboardParameter) =>
  records.filter((record) => record.measurements[parameter]).length;

/** Step through options with wrap-around, for previous and next arrows. */
export function stepOption<T>(list: T[], current: T, direction: 1 | -1): T {
  const index = list.indexOf(current);
  return list[(index + direction + list.length) % list.length];
}
