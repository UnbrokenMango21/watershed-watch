import { sampleWord } from "./chart-data.ts";

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const longDay = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });

/** "February 25 to August 21, 2025", with both years when they differ. */
export function dateRange(dates: string[]): string {
  if (dates.length === 0) return "";
  const sorted = [...dates].sort(), first = new Date(sorted[0]), last = new Date(sorted[sorted.length - 1]);
  const from = longDate.format(first), to = longDate.format(last);
  if (from === to) return to;
  return from.slice(-4) === to.slice(-4) ? `${longDay.format(first)} to ${to}` : `${from} to ${to}`;
}

export const siteWord = (count: number) => `${count} ${count === 1 ? "site" : "sites"}`;

/** The n, the number of sites and the dates behind a figure. */
export const sampleLine = (readings: Array<{ siteId: string; observedAt: string }>) =>
  `${sampleWord(readings.length)} at ${siteWord(new Set(readings.map((reading) => reading.siteId)).size)}, ${dateRange(readings.map((reading) => reading.observedAt))}`;
