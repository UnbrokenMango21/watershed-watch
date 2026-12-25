/** Pure chart statistics. Type-only imports, so the node test runner can load this file directly. */
import type { DashboardObservationRecord, DashboardParameter, DashboardSite } from "@/lib/data/DashboardDataSource";

/** Visits more than this many days apart are never joined by a line. Most sites were visited every 4 to 16 days. */
export const GAP_DAYS = 21;

/** A reading that carries a published qualifier (for example below detection). It is never drawn at a value. */
export const isQualified = (reading: { qualifier?: string | null } | undefined) => Boolean(reading?.qualifier && String(reading.qualifier).trim());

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

const usable = (reading: { value: number; qualifier?: string | null } | undefined) =>
  Boolean(reading) && !isQualified(reading) && typeof reading!.value === "number" && Number.isFinite(reading!.value);

/**
 * Observations that carry both parameters as plain numbers. Nothing is interpolated or paired across observations.
 * An observation where either reading carries a qualifier (or is not a number) is left out, never drawn at its value;
 * see excludedPairs for the count a caption shows.
 */
export function pairedPoints(records: DashboardObservationRecord[], x: DashboardParameter, y: DashboardParameter): PairPoint[] {
  return records.flatMap((record) => {
    const a = record.measurements[x], b = record.measurements[y];
    return a && b && usable(a) && usable(b) ? [{ observationId: record.observationId, siteId: record.siteId, observedAt: record.observedAt, x: a.value, y: b.value }] : [];
  });
}

/** Observations that carry both parameters but were left out of pairedPoints because a reading is qualified or not a number. */
export const excludedPairs = (records: DashboardObservationRecord[], x: DashboardParameter, y: DashboardParameter) =>
  records.filter((record) => {
    const a = record.measurements[x], b = record.measurements[y];
    return a && b && !(usable(a) && usable(b));
  }).length;

export const countWith = (records: DashboardObservationRecord[], parameter: DashboardParameter) =>
  records.filter((record) => record.measurements[parameter]).length;

export interface SiteMedian {
  site: DashboardSite;
  summary: Summary;
  /** Readings at this site that were left out of the median because they carry a qualifier or are not finite numbers. */
  excluded: number;
}

/**
 * Median per site for one parameter, highest median first, ties by site code.
 *
 * - Odd count: the middle reading. Even count: the mean of the two middle readings (see summarize).
 * - Missing: a visit without this parameter adds nothing. A site with no usable reading is left out
 *   of the result, never shown as zero. A reading of 0 is a real reading and is kept.
 * - Below detection and other qualifiers: there is no agreed numeric rule for these yet (an open
 *   scientific decision), so a qualified reading is EXCLUDED from the median, never set to zero, half
 *   the limit or the limit, and it is counted in `excluded` so a caption can say so. Today the public
 *   adapter rejects qualified measurements before they reach a chart, so `excluded` is normally 0.
 * - Records for sites that are not in `sites` are ignored.
 */
export function siteMedians(records: DashboardObservationRecord[], sites: DashboardSite[], parameter: DashboardParameter): SiteMedian[] {
  const values = new Map<string, number[]>();
  const excluded = new Map<string, number>();
  for (const record of records) {
    const measurement = record.measurements[parameter];
    if (!measurement) continue;
    if (isQualified(measurement) || typeof measurement.value !== "number" || !Number.isFinite(measurement.value)) {
      excluded.set(record.siteId, (excluded.get(record.siteId) ?? 0) + 1);
      continue;
    }
    const list = values.get(record.siteId);
    if (list) list.push(measurement.value); else values.set(record.siteId, [measurement.value]);
  }
  return sites.flatMap((site) => {
    const summary = summarize(values.get(site.id) ?? []);
    return summary ? [{ site, summary, excluded: excluded.get(site.id) ?? 0 }] : [];
  }).sort((a, b) => b.summary.median - a.summary.median || a.site.code.localeCompare(b.site.code));
}

/** Step through options with wrap-around, for previous and next arrows. */
export function stepOption<T>(list: T[], current: T, direction: 1 | -1): T {
  const index = list.indexOf(current);
  return list[(index + direction + list.length) % list.length];
}
