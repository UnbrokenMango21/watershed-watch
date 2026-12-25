import { GAP_DAYS } from "./chart-data.ts";

// Plain helpers for the network chart's download and sound. No React and no DOM at module level,
// so they are unit-tested with node --test (scripts/adapter.test.mjs).

const easternDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** The sampling date in Pennsylvania as YYYY-MM-DD, the form spreadsheets sort correctly. */
export function isoDay(iso: string): string {
  return easternDay.format(new Date(iso));
}

/** One CSV cell. Text that a spreadsheet would run as a formula is prefixed so it stays text. */
export function csvCell(value: string | number): string {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const text = /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "data";
}

export interface ToneStep {
  /** Seconds from the start. */
  at: number;
  /** Hertz; null is a rest that marks a gap between visits. */
  frequency: number | null;
}

const NOTE = 0.16;
const REST = 0.14;
const LOW = 220;
const OCTAVES = 2.5;

/**
 * Turns a series into notes: higher readings play higher. The pitch scale comes from `min` and
 * `max` so different sites play on the same scale. A gap longer than GAP_DAYS between
 * visits plays a short rest, the same gaps the line chart leaves open.
 */
export function toneSteps(points: Array<{ t: number; value: number }>, min: number, max: number): { steps: ToneStep[]; duration: number } {
  const steps: ToneStep[] = [];
  let at = 0;
  let previous: number | null = null;
  const span = max - min;
  for (const point of points) {
    if (previous != null && point.t - previous > GAP_DAYS * 86_400_000) {
      steps.push({ at, frequency: null });
      at += REST;
    }
    const norm = span > 0 ? Math.min(1, Math.max(0, (point.value - min) / span)) : 0.5;
    steps.push({ at, frequency: Math.round(LOW * 2 ** (OCTAVES * norm) * 100) / 100 });
    at += NOTE;
    previous = point.t;
  }
  return { steps, duration: Math.round(at * 1000) / 1000 };
}

export const TONE_NOTE_SECONDS = NOTE;
