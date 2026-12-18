/** Axis scales and ticks. Pure functions, so node --test can load them. */

export type ScaleKind = "linear" | "log";

export interface Scale {
  kind: ScaleKind;
  min: number;
  max: number;
  /** Labeled ticks. */
  ticks: number[];
  /** Unlabeled ticks between them (log axes only). */
  minor: number[];
  /** 0 at the low end of the axis, 1 at the high end. */
  at: (value: number) => number;
}

/** Rounded ticks that cover [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) { const pad = Math.abs(min) * 0.1 || 1; min -= pad; max += pad; }
  const raw = (max - min) / Math.max(count, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw * (1 - 1e-9)) ?? 10 * power;
  const first = Math.floor(min / step + 1e-9), last = Math.ceil(max / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** A linear scale. With `zero`, the axis starts at zero, as amounts and concentrations should. */
export function linearScale(values: number[], { zero = false, count = 5 }: { zero?: boolean; count?: number } = {}): Scale {
  let min = Math.min(...values), max = Math.max(...values);
  if (zero) { min = Math.min(0, min); max = Math.max(0, max); }
  const ticks = niceTicks(min, max, count);
  const low = ticks[0], high = ticks[ticks.length - 1];
  return { kind: "linear", min: low, max: high, ticks, minor: [], at: (value) => (value - low) / (high - low) };
}

const round = (value: number) => Number(value.toPrecision(12));

/**
 * A base-10 log scale over positive values. The ends sit on 1, 2 or 5 times a power of ten. Labels are at 1, 2
 * and 5 when they fit in `count`, otherwise at powers of ten.
 */
export function logScale(values: number[], { count = 8 }: { count?: number } = {}): Scale {
  const positive = values.filter((value) => value > 0);
  const min = Math.min(...positive), max = Math.max(...positive);
  const steps: number[] = [];
  for (let power = Math.floor(Math.log10(min)) - 1; power <= Math.ceil(Math.log10(max)) + 1; power++) {
    for (const base of [1, 2, 5]) steps.push(round(base * 10 ** power));
  }
  const low = steps.filter((step) => step <= min * (1 + 1e-9)).at(-1)!;
  const high = steps.find((step) => step >= max * (1 - 1e-9) && step > low)!;
  const inside = steps.filter((step) => step >= low && step <= high);
  const decades = inside.filter((step) => Math.abs(Math.log10(step) - Math.round(Math.log10(step))) < 1e-9);
  const ticks = inside.length <= count || decades.length < 2 ? inside : decades;
  const minor: number[] = [];
  for (let power = Math.floor(Math.log10(low)); power <= Math.ceil(Math.log10(high)); power++) {
    for (let base = 1; base <= 9; base++) {
      const value = round(base * 10 ** power);
      if (value >= low && value <= high && !ticks.includes(value)) minor.push(value);
    }
  }
  const from = Math.log10(low), span = Math.log10(high) - from;
  return { kind: "log", min: low, max: high, ticks, minor, at: (value) => (Math.log10(value) - from) / span };
}

/** One number of decimals for a whole linear axis; each log label keeps only the digits it needs. */
export function tickLabel(scale: Scale, tick: number): string {
  if (scale.kind === "log") return tick.toLocaleString("en-US", { maximumSignificantDigits: 2, maximumFractionDigits: 6 });
  const decimals = Math.max(0, ...scale.ticks.map((value) => (String(Math.abs(value)).split(".")[1] ?? "").length));
  return (tick === 0 ? 0 : tick).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export interface DateTick { t: number; label: string; major: boolean }

/** Samples are dated in the time zone of the field sites. */
export const SAMPLE_ZONE = "America/New_York";
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: SAMPLE_ZONE });
const wallParts = new Intl.DateTimeFormat("en-US", {
  timeZone: SAMPLE_ZONE, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
});

/** The New York clock reading at an instant, written as if it were UTC. Differences between two of these are calendar time. */
export function easternWall(t: number): number {
  const parts = Object.fromEntries(wallParts.formatToParts(new Date(t)).map((part) => [part.type, part.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second, new Date(t).getUTCMilliseconds());
}

/** The instant of midnight in New York on a calendar date. Month and day may overflow, as with Date.UTC. */
export function easternMidnight(year: number, monthIndex: number, day: number): number {
  const wall = Date.UTC(year, monthIndex, day);
  // Clocks change at 2 AM, so midnight always exists once; two passes settle the offset.
  let t = wall - (easternWall(wall) - wall);
  t = wall - (easternWall(t) - t);
  return t;
}

/** Year, month index and day of an instant on the New York calendar. */
function easternDate(t: number) {
  const wall = new Date(easternWall(t));
  return { year: wall.getUTCFullYear(), month: wall.getUTCMonth(), day: wall.getUTCDate() };
}

/** First-of-month ticks, or days when the record is short, all at New York midnight. The year is written on the first label and each January. */
export function dateTicks(from: number, to: number, count: number): DateTick[] {
  const start = easternDate(from);
  const months: Array<{ t: number; year: number; month: number }> = [];
  for (let m = 0; ; m++) {
    const t = easternMidnight(start.year, start.month + m, 1);
    if (t > to) break;
    const { year, month: index } = easternDate(t);
    if (t >= from) months.push({ t, year, month: index });
  }
  if (months.length >= 2) {
    const step = [1, 2, 3, 6, 12, 24, 60].find((every) => Math.ceil(months.length / every) <= Math.max(count, 2)) ?? 120;
    const first = months.findIndex((item) => step < 12 || item.month === 0);
    let labeled = 0;
    return months.map((item, i) => {
      const major = i >= first && first >= 0 && (i - first) % step === 0;
      const year = major && (labeled++ === 0 || item.month === 0);
      return { t: item.t, major, label: major ? `${month.format(new Date(item.t))}${year ? ` ${item.year}` : ""}` : "" };
    });
  }
  const day = 86_400_000;
  const every = Math.max(1, Math.ceil((to - from) / day / Math.max(count, 2)));
  const ticks: DateTick[] = [];
  const begin = easternDate(from);
  // The first New York midnight at or after `from`.
  const skip = easternMidnight(begin.year, begin.month, begin.day) < from ? 1 : 0;
  for (let n = skip; ; n += every) {
    const t = easternMidnight(begin.year, begin.month, begin.day + n);
    if (t > to) break;
    const date = easternDate(t);
    ticks.push({ t, major: true, label: `${month.format(new Date(t))} ${date.day}${ticks.length === 0 ? `, ${date.year}` : ""}` });
  }
  return ticks;
}
