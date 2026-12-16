import type { DashboardObservationSeriesPoint } from "@/lib/data/DashboardDataSource";

/**
 * Pure calculations behind the home page readings. Every number and date on the page comes from the
 * approved public views through these functions. Nothing here holds a measured value.
 */

/** Public site codes used on the home page. */
export const HOME_SITES = { flow: "WS-01", first: "WS-03", second: "WS-04" } as const;

/** Collection dates (Eastern Time) left out of the Sites 3 and 4 comparison: held for lab review. */
const HELD_COMPARISON_DATES: ReadonlySet<string> = new Set(["2025-09-05"]);

const GALLONS_PER_CUBIC_METER = 264.172;
/** The grid is 15 squares wide and at most 9 high. */
const MAX_SQUARES = 135;

type Point = Pick<DashboardObservationSeriesPoint, "observationId" | "observedAt" | "value">;
export type FlowVisit = { id: string; at: string; flow: number; temperature: number | null };
export type TemperaturePair = { day: string; at: string; first: number; second: number };

const eastern = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...options });
const dayMonth = eastern({ month: "long", day: "numeric" });
const dayMonthYear = eastern({ month: "long", day: "numeric", year: "numeric" });
const monthName = eastern({ month: "long" });
const yearOnly = eastern({ year: "numeric" });
const isoDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

export const longDate = (at: string) => dayMonthYear.format(new Date(at));
const year = (at: string) => yearOnly.format(new Date(at));
/** "May 6", or "May 6, 2025" when the dates being compared fall in different years. */
export const shortDate = (at: string, others: readonly string[]) =>
  others.every((other) => year(other) === year(at)) ? dayMonth.format(new Date(at)) : longDate(at);

export const gallons = (cubicMeters: number) => cubicMeters * GALLONS_PER_CUBIC_METER;

/** A spoken estimate: two significant figures above 100 gallons, whole gallons below. */
export function aboutGallons(cubicMeters: number): { amount: string; unit: string } {
  const value = gallons(cubicMeters);
  if (value < 1) return { amount: "less than 1", unit: "gallon" };
  const step = value < 100 ? 1 : 10 ** (Math.floor(Math.log10(value)) - 1);
  const rounded = Math.round(value / step) * step;
  return { amount: `about ${rounded.toLocaleString("en-US")}`, unit: rounded === 1 ? "gallon" : "gallons" };
}

/** Each approved flow reading with the water temperature from the same visit, oldest first. */
export function flowVisits(discharge: readonly Point[], temperature: readonly Point[]): FlowVisit[] {
  const temperatures = new Map(temperature.map((point) => [point.observationId, point.value]));
  return discharge
    .filter((point) => point.value >= 0)
    .map((point) => ({ id: point.observationId, at: point.observedAt, flow: point.value, temperature: temperatures.get(point.observationId) ?? null }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function largestFlow(visits: readonly FlowVisit[]): number {
  return visits.reduce((best, visit, i) => (visit.flow > visits[best].flow ? i : best), 0);
}

/** "23 times between February and September 2025" */
export function flowSpan(visits: readonly FlowVisit[]): string {
  const first = visits[0].at, last = visits[visits.length - 1].at;
  const month = (at: string) => monthName.format(new Date(at));
  const times = visits.length === 1 ? "once" : visits.length === 2 ? "twice" : `${visits.length} times`;
  if (year(first) !== year(last)) return `${times} between ${month(first)} ${year(first)} and ${month(last)} ${year(last)}`;
  if (month(first) === month(last)) return `${times} in ${month(last)} ${year(last)}`;
  return `${times} between ${month(first)} and ${month(last)} ${year(last)}`;
}

/** The smallest round square size (1, 2 or 5 steps from 0.01 m³) that fits the largest reading in the grid. */
export function squareScale(maximum: number): { size: number; count: number } {
  for (let power = -2; ; power++) {
    for (const base of [1, 2, 5]) {
      const size = Number((base * 10 ** power).toPrecision(1));
      const count = Math.ceil(filledSquares(maximum, size));
      if (count <= MAX_SQUARES) return { size, count: Math.max(1, count) };
    }
  }
}
export const filledSquares = (flow: number, size: number) => Number((flow / size).toFixed(6));

/** Position of each visit along the timeline, 0 to 1, by true date. */
export function timelinePositions(visits: readonly FlowVisit[]): number[] {
  const start = Date.parse(visits[0].at), span = Date.parse(visits[visits.length - 1].at) - start;
  return visits.map((visit) => (span > 0 ? (Date.parse(visit.at) - start) / span : 0.5));
}
export const nearestVisit = (positions: readonly number[], at: number) =>
  positions.reduce((best, position, i) => (Math.abs(position - at) < Math.abs(positions[best] - at) ? i : best), 0);

/** Days with exactly one approved temperature at each site. Days on hold are left out. */
export function temperaturePairs(first: readonly Point[], second: readonly Point[]): TemperaturePair[] {
  const byDay = (points: readonly Point[]) => {
    const days = new Map<string, Point[]>();
    for (const point of points) {
      const day = isoDay.format(new Date(point.observedAt));
      days.set(day, [...(days.get(day) ?? []), point]);
    }
    return days;
  };
  const others = byDay(second);
  return [...byDay(first)].flatMap(([day, a]) => {
    const b = others.get(day);
    return b?.length === 1 && a.length === 1 && !HELD_COMPARISON_DATES.has(day)
      ? [{ day, at: a[0].observedAt, first: a[0].value, second: b[0].value }] : [];
  }).sort((a, b) => a.day.localeCompare(b.day));
}

/** Up to three days to guess, taking the clearest differences and alternating which site was warmer. */
export function guessDays(pairs: readonly TemperaturePair[]): TemperaturePair[] {
  const gap = (pair: TemperaturePair) => Math.abs(pair.first - pair.second);
  const clear = pairs.filter((pair) => gap(pair) >= 0.1).sort((a, b) => gap(b) - gap(a));
  const sides = [clear.filter((pair) => pair.first > pair.second), clear.filter((pair) => pair.first < pair.second)];
  const days: TemperaturePair[] = [];
  for (let i = 0; days.length < Math.min(3, clear.length); i++) {
    const next = sides[i % 2].shift() ?? sides[(i + 1) % 2].shift();
    if (next) days.push(next);
  }
  return days;
}

/** Chart axes: whole months across, 5 °C steps up. */
export function temperatureAxes(pairs: readonly TemperaturePair[]) {
  const [startYear, startMonth] = pairs[0].day.split("-").map(Number);
  const [endYear, endMonth] = pairs[pairs.length - 1].day.split("-").map(Number);
  const months = (endYear - startYear) * 12 + endMonth - startMonth + 1;
  const every = Math.ceil((months + 1) / 7);
  const at = (offset: number) => Date.UTC(startYear, startMonth - 1 + offset, 1);
  const start = at(0), end = at(months);
  const ticks = Array.from({ length: Math.floor(months / every) + 1 }, (_, i) => {
    const time = at(i * every);
    return { x: (time - start) / (end - start), label: new Date(time).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) };
  });
  const values = pairs.flatMap((pair) => [pair.first, pair.second]);
  const low = Math.floor(Math.min(...values) / 5) * 5, high = Math.max(low + 5, Math.ceil(Math.max(...values) / 5) * 5);
  return {
    ticks,
    levels: Array.from({ length: (high - low) / 5 + 1 }, (_, i) => low + i * 5),
    x: (day: string) => (Date.parse(`${day}T12:00:00Z`) - start) / (end - start),
    y: (value: number) => (value - low) / (high - low),
  };
}
