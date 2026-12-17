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

const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** First-of-month ticks, or weeks when the record is short. The year is written on the first label and each January. */
export function dateTicks(from: number, to: number, count: number): DateTick[] {
  const start = new Date(from);
  const months: number[] = [];
  for (let m = 0; ; m++) {
    const t = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1);
    if (t > to) break;
    if (t >= from) months.push(t);
  }
  if (months.length >= 2) {
    const step = [1, 2, 3, 6, 12, 24, 60].find((every) => Math.ceil(months.length / every) <= Math.max(count, 2)) ?? 120;
    const first = months.findIndex((t) => step < 12 || new Date(t).getUTCMonth() === 0);
    let labeled = 0;
    return months.map((t, i) => {
      const date = new Date(t);
      const major = i >= first && first >= 0 && (i - first) % step === 0;
      const year = major && (labeled++ === 0 || date.getUTCMonth() === 0);
      return { t, major, label: major ? `${month.format(date)}${year ? ` ${date.getUTCFullYear()}` : ""}` : "" };
    });
  }
  const day = 86_400_000;
  const every = Math.max(1, Math.ceil((to - from) / day / Math.max(count, 2)));
  const ticks: DateTick[] = [];
  for (let t = Math.ceil(from / day) * day; t <= to; t += every * day) {
    const date = new Date(t);
    ticks.push({ t, major: true, label: `${month.format(date)} ${date.getUTCDate()}${ticks.length === 0 ? `, ${date.getUTCFullYear()}` : ""}` });
  }
  return ticks;
}
