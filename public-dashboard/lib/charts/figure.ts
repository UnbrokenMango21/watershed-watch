/**
 * Chart geometry. Each function returns a plain list of shapes, so the page, the SVG download and the PNG download
 * draw the same figure. No DOM and no React: scripts/charts.test.mjs checks the geometry directly.
 */
import type { ChartOption } from "../../components/dashboard/chart-options.ts";
import { describe, formatValue, GAP_DAYS, isQualified, type Distribution } from "../../components/dashboard/chart-data.ts";
import { oxygenSaturation, standardPressure } from "./oxygen.ts";
import { dateTicks, easternWall, linearScale, logScale, tickLabel, type Scale, type ScaleKind } from "./scales.ts";

export interface Size { width: number; height: number }
export type LineStyle = "grid" | "axis" | "tick" | "series" | "median" | "reference";
export type TextStyle = "tick" | "title" | "name" | "note" | "value";

export type FigureNode =
  | { kind: "path"; d: string; style: LineStyle; slot?: number; siteId?: string }
  | { kind: "box"; x: number; y: number; width: number; height: number; slot: number; siteId: string }
  | { kind: "text"; x: number; y: number; text: string; style: TextStyle; anchor?: "start" | "middle" | "end"; siteId?: string }
  /** `hollow` marks a reading with a qualifier, shown by date only and never at a value. */
  | { kind: "mark"; x: number; y: number; r: number; slot: number; siteId: string; hollow?: boolean };

/** One reading a visitor can point to or step to with the arrow keys. */
export interface FigurePoint { id: string; siteId: string; slot: number; x: number; y: number; name: string; date: string; values: string[] }
export interface Figure extends Size { nodes: FigureNode[]; points: FigurePoint[]; notes: string[] }

export interface SiteRef { siteId: string; name: string; slot: number }
export interface TimePoint { observationId: string; observedAt: string; t: number; value: number; qualifier?: string }
export interface TimeSeries extends SiteRef { points: TimePoint[] }
export interface PairedPoint extends SiteRef { observationId: string; observedAt: string; x: number; y: number }

const DAY = 86_400_000;
const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const day = (iso: string) => dateLabel.format(new Date(iso));
const n1 = (value: number) => Math.round(value * 10) / 10;
const line = (x1: number, y1: number, x2: number, y2: number) => `M${n1(x1)} ${n1(y1)}L${n1(x2)} ${n1(y2)}`;
/** A safe estimate of text width at 12 px, for margins only. */
const textWidth = (text: string) => text.length * 6.8;

/** "Nitrate (mg/L as N)", "Water temperature (°C)", "pH". */
export function axisTitle(option: ChartOption): string {
  const name = option.name === "pH" ? "pH" : option.name[0].toUpperCase() + option.name.slice(1);
  return option.unit && option.unit !== "pH" ? `${name} (${option.unit})` : name;
}

/** The scale a chart opens with. Discharge covers several powers of ten, so it opens on a log axis. */
export const defaultScale = (option: ChartOption, values: number[]): ScaleKind =>
  option.parameter === "discharge" && values.length > 0 && values.every((value) => value > 0) ? "log" : "linear";
/** A log axis needs an amount with a true zero and at least two different positive readings. */
export const canLog = (option: ChartOption, values: number[]) => option.ratio && new Set(values.filter((value) => value > 0)).size > 1;

const makeScale = (option: ChartOption, kind: ScaleKind, values: number[], pixels: number, spacing: number): Scale =>
  kind === "log" && canLog(option, values) ? logScale(values, { count: Math.max(3, Math.floor(pixels / (spacing * 0.72))) })
    : linearScale(values, { zero: option.ratio, count: Math.max(2, Math.min(6, Math.floor(pixels / spacing))) });

const omittedNote = (count: number) => count > 0 ? [`${count} ${count === 1 ? "reading of zero is" : "readings of zero are"} in the table but can’t be drawn on a log axis.`] : [];

const qualifiedNote = (count: number) => `${count === 1 ? "One reading carries" : `${count} readings carry`} a qualifier, such as below detection. ${count === 1 ? "It is shown as a hollow mark" : "They are shown as hollow marks"} under the axis, by date only, and left out of lines, ranges and medians. No value is substituted.`;

/** Keeps a reading that sits on the first or last tick clear of the axis line. An axis from zero needs no room below. */
const inset = (scale: Scale) => (scale.min === 0 ? 0 : 8);

function yAxis(nodes: FigureNode[], scale: Scale, plot: Plot, title: string) {
  const y = (value: number) => plot.bottom - inset(scale) - scale.at(value) * (plot.bottom - plot.top - inset(scale));
  for (const tick of scale.ticks) {
    nodes.push({ kind: "path", d: line(plot.left, y(tick), plot.right, y(tick)), style: "grid" });
    nodes.push({ kind: "text", x: plot.left - 9, y: y(tick) + 4, text: tickLabel(scale, tick), style: "tick", anchor: "end" });
  }
  for (const tick of scale.minor) nodes.push({ kind: "path", d: line(plot.left - 4, y(tick), plot.left, y(tick)), style: "tick" });
  nodes.push({ kind: "path", d: line(plot.left, plot.top, plot.left, plot.bottom), style: "axis" });
  nodes.push({ kind: "text", x: 2, y: 12, text: title, style: "title", anchor: "start" });
  return y;
}

function xAxis(nodes: FigureNode[], scale: Scale, plot: Plot, title: string) {
  const x = (value: number) => plot.left + inset(scale) + scale.at(value) * (plot.right - plot.left - inset(scale));
  for (const tick of scale.ticks) {
    nodes.push({ kind: "path", d: line(x(tick), plot.top, x(tick), plot.bottom), style: "grid" });
    nodes.push({ kind: "text", x: x(tick), y: plot.bottom + 18, text: tickLabel(scale, tick), style: "tick", anchor: "middle" });
  }
  for (const tick of scale.minor) nodes.push({ kind: "path", d: line(x(tick), plot.bottom, x(tick), plot.bottom + 4), style: "tick" });
  nodes.push({ kind: "path", d: line(plot.left, plot.bottom, plot.right, plot.bottom), style: "axis" });
  nodes.push({ kind: "text", x: (plot.left + plot.right) / 2, y: plot.bottom + 38, text: title, style: "title", anchor: "middle" });
  return x;
}

type Plot = { left: number; right: number; top: number; bottom: number };
const leftMargin = (scale: Scale) => Math.max(34, Math.max(...scale.ticks.map((tick) => textWidth(tickLabel(scale, tick)))) + 14);

/**
 * Splits a site's readings wherever two in a row are more than GAP_DAYS apart on the New York calendar and clock, so
 * the same time of day 21 days later is joined across a clock change. A qualified reading, and any reading `drawn`
 * rejects (a zero on a log axis), also breaks the line and is left out, so a line never runs past a reading that is
 * not drawn.
 */
export function segments(points: TimePoint[], drawn: (point: TimePoint) => boolean = () => true): TimePoint[][] {
  const out: TimePoint[][] = [];
  let open = false;
  for (const point of points) {
    if (isQualified(point) || !drawn(point)) { open = false; continue; }
    const last = out.at(-1);
    if (open && last && easternWall(point.t) - easternWall(last.at(-1)!.t) <= GAP_DAYS * DAY) last.push(point); else out.push([point]);
    open = true;
  }
  return out;
}

/** "Qualifier <, no value drawn" for the tooltip, the table and the screen reader. Short enough for the tooltip. */
export const qualifiedText = (qualifier: string) => `Qualifier ${qualifier.trim()}, no value drawn`;

/** Readings over time, one series per site. */
export function timeFigure({ series, option, scale: kind }: { series: TimeSeries[]; option: ChartOption; scale: ScaleKind }, size: Size): Figure {
  const every = series.flatMap((item) => item.points);
  const all = every.filter((point) => !isQualified(point));
  const qualified = every.length - all.length;
  const nodes: FigureNode[] = [], points: FigurePoint[] = [];
  if (all.length === 0) return { ...size, nodes, points, notes: qualified ? [qualifiedNote(qualified)] : [] };
  const compact = size.height < 230;
  // Qualified readings sit in a strip of their own under the value axis, placed by date only.
  const strip = qualified ? (compact ? 14 : 18) : 0;
  const top = 26, bottom = size.height - (compact ? 24 : 46);
  const scale = makeScale(option, kind, all.map((point) => point.value), bottom - strip - top, compact ? 34 : 64);
  const drawable = (point: TimePoint) => !isQualified(point) && (scale.kind === "linear" || point.value > 0);
  const plot = { left: leftMargin(scale), right: size.width - 14, top, bottom };
  const y = yAxis(nodes, scale, { ...plot, bottom: bottom - strip }, axisTitle(option));
  if (strip) nodes.push({ kind: "path", d: line(plot.left, bottom - strip, plot.right, bottom - strip), style: "grid" });

  const times = every.map((point) => point.t);
  const first = Math.min(...times), last = Math.max(...times);
  const pad = Math.max((last - first) * 0.025, 1.5 * DAY);
  const x = (t: number) => plot.left + ((t - first + pad) / (last - first + 2 * pad)) * (plot.right - plot.left);
  for (const tick of dateTicks(first - pad, last + pad, Math.floor((plot.right - plot.left) / 68))) {
    nodes.push({ kind: "path", d: line(x(tick.t), plot.bottom, x(tick.t), plot.bottom + (tick.major ? 5 : 3)), style: "axis" });
    const half = textWidth(tick.label) / 2;
    if (tick.label) nodes.push({ kind: "text", x: Math.min(Math.max(x(tick.t), plot.left + half - 20), size.width - half), y: plot.bottom + 18, text: tick.label, style: "tick", anchor: "middle" });
  }
  nodes.push({ kind: "path", d: line(plot.left, plot.bottom, plot.right, plot.bottom), style: "axis" });
  if (!compact) nodes.push({ kind: "text", x: (plot.left + plot.right) / 2, y: plot.bottom + 38, text: "Sampling date", style: "title", anchor: "middle" });

  let joined = false;
  if (option.join) for (const item of series) for (const segment of segments(item.points, drawable)) {
    if (segment.length < 2) continue;
    joined = true;
    nodes.push({ kind: "path", d: segment.map((point, i) => `${i ? "L" : "M"}${n1(x(point.t))} ${n1(y(point.value))}`).join(""), style: "series", slot: item.slot, siteId: item.siteId });
  }
  // One pass per site in date order, so the arrow keys reach a qualified reading between its neighbours.
  for (const item of series) for (const point of item.points) {
    if (isQualified(point)) {
      const place = { x: n1(x(point.t)), y: n1(bottom - strip / 2), siteId: item.siteId, slot: item.slot };
      nodes.push({ kind: "mark", r: compact ? 3 : 3.6, hollow: true, ...place });
      points.push({ id: point.observationId, name: item.name, date: day(point.observedAt), values: [qualifiedText(point.qualifier!)], ...place });
    } else if (drawable(point)) {
      const place = { x: n1(x(point.t)), y: n1(y(point.value)), siteId: item.siteId, slot: item.slot };
      nodes.push({ kind: "mark", r: compact ? 3.6 : 4.2, ...place });
      points.push({ id: point.observationId, name: item.name, date: day(point.observedAt), values: [formatValue(point.value, option.decimals, option.unit)], ...place });
    }
  }
  const notes = [
    joined ? `Lines join visits up to ${GAP_DAYS} days apart. They guide the eye and are not readings.`
      : option.join ? "" : `${axisTitle(option).split(" (")[0]} can change within hours, so the visits are not joined by a line.`,
    ...omittedNote(all.length - all.filter(drawable).length),
    ...(qualified ? [qualifiedNote(qualified)] : []),
  ].filter(Boolean);
  return { ...size, nodes, points, notes };
}

export interface DistributionRow extends SiteRef {
  points: TimePoint[];
  /** Readings left out of this row's median (qualified or not a number). Defaults to the qualified points given. */
  excluded?: number;
}

/** "n = 12" or "n = 12, 2 not in median". */
export const rowCount = (count: number, excluded: number) => `n = ${count}${excluded ? `, ${excluded} not in median` : ""}`;
/** Fewer readings than this show as points and a median only. */
export const BOX_MINIMUM = 5;

/** Spreads marks that would overlap, up or down from the middle of the row, so every reading can be seen. */
function swarm(xs: number[], gap: number, limit: number): number[] {
  const placed: Array<{ x: number; dy: number }> = [];
  const offsets = new Array<number>(xs.length).fill(0);
  for (const index of xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b])) {
    const near = placed.filter((item) => Math.abs(item.x - xs[index]) < gap);
    let best = 0, room = -1;
    for (let step = 0; step * gap * 0.5 <= limit; step++) {
      const options = step ? [step * gap * 0.5, -step * gap * 0.5] : [0];
      const found = options.find((dy) => near.every((item) => Math.hypot(item.x - xs[index], item.dy - dy) >= gap * 0.92));
      if (found !== undefined) { best = found; room = Infinity; break; }
      for (const dy of options) {
        const clear = Math.min(...near.map((item) => Math.hypot(item.x - xs[index], item.dy - dy)));
        if (clear > room) { room = clear; best = dy; }
      }
    }
    offsets[index] = best;
    placed.push({ x: xs[index], dy: best });
  }
  return offsets;
}

/** Every reading at each site, with a box for the middle half of them and a line at the median. */
export function distributionFigure({ rows: given, option, scale: kind }: { rows: DistributionRow[]; option: ChartOption; scale: ScaleKind }, size: Size): Figure {
  const rows = given.map((row) => {
    const usable = row.points.filter((point) => !isQualified(point) && Number.isFinite(point.value));
    return { ...row, points: usable, excluded: row.excluded ?? row.points.length - usable.length };
  }).filter((row) => row.points.length > 0);
  const all = rows.flatMap((row) => row.points.map((point) => point.value));
  const nodes: FigureNode[] = [], points: FigurePoint[] = [];
  if (all.length === 0) return { ...size, nodes, points, notes: [] };
  const top = 26, longest = Math.max(...rows.map((row) => Math.max(textWidth(row.name), textWidth(rowCount(row.points.length, row.excluded)))));
  const plot = { left: Math.min(longest + 16, size.width * 0.36), right: size.width - 66, top, bottom: 0 };
  const band = Math.min((size.height - top - 46) / rows.length, 104);
  plot.bottom = top + band * rows.length;
  const scale = makeScale(option, kind, all, plot.right - plot.left, 84);
  const drawable = (value: number) => scale.kind === "linear" || value > 0;
  const x = xAxis(nodes, scale, plot, axisTitle(option));
  nodes.push({ kind: "text", x: size.width - 2, y: 14, text: "Median", style: "title", anchor: "end" });

  const thick = Math.min(band * 0.5, 44), r = Math.min(4.2, Math.max(3, band * 0.07));
  rows.forEach((row, index) => {
    const middle = top + band * (index + 0.5);
    const stats = describe(row.points.map((point) => point.value))!;
    nodes.push({ kind: "text", x: 2, y: middle - 2, text: row.name, style: "name", anchor: "start", siteId: row.siteId });
    nodes.push({ kind: "text", x: 2, y: middle + 14, text: rowCount(stats.count, row.excluded), style: "note", anchor: "start", siteId: row.siteId });
    if (stats.count >= BOX_MINIMUM && drawable(stats.q1)) {
      nodes.push({ kind: "box", x: n1(x(stats.q1)), y: n1(middle - thick / 2), width: n1(Math.max(x(stats.q3) - x(stats.q1), 1)), height: n1(thick), slot: row.slot, siteId: row.siteId });
    }
    const shown = row.points.filter((point) => drawable(point.value));
    const xs = shown.map((point) => x(point.value));
    const offsets = swarm(xs, r * 2.1, band * 0.4);
    shown.forEach((point, i) => {
      const place = { x: n1(xs[i]), y: n1(middle + offsets[i]), siteId: row.siteId, slot: row.slot };
      nodes.push({ kind: "mark", r, ...place });
      points.push({ id: point.observationId, name: row.name, date: day(point.observedAt), values: [formatValue(point.value, option.decimals, option.unit)], ...place });
    });
    if (drawable(stats.median)) nodes.push({ kind: "path", d: line(x(stats.median), middle - thick / 2 - 5, x(stats.median), middle + thick / 2 + 5), style: "median", siteId: row.siteId });
    nodes.push({ kind: "text", x: size.width - 2, y: middle + 4, text: formatValue(stats.median, option.decimals, ""), style: "value", anchor: "end", siteId: row.siteId });
  });
  return { ...size, nodes, points, notes: [
    "Each mark is one reading. The box covers the middle half (25th to 75th percentile) and the dark line is the median.",
    "Sites were not all visited on the same days, so part of a difference can come from timing.",
    ...(rows.some((row) => row.excluded) ? ["Readings with a qualifier, such as below detection, are counted beside n but left out of the box and the median. No value is substituted."] : []),
    ...omittedNote(all.length - all.filter(drawable).length),
  ] };
}

/** Two readings from the same visit. `saturation` adds the theoretical oxygen curve and needs x in °C and y in mg/L. */
export function pairFigure({ pairs, x: xOption, y: yOption, scale: kind, saturation = false }: {
  pairs: PairedPoint[]; x: ChartOption; y: ChartOption; scale: ScaleKind; saturation?: boolean;
}, size: Size): Figure {
  const nodes: FigureNode[] = [], points: FigurePoint[] = [];
  const xs = pairs.map((pair) => pair.x), ys = pairs.map((pair) => pair.y);
  if (pairs.length === 0) return { ...size, nodes, points, notes: [] };
  const top = 26, bottom = size.height - 46;
  const curveTop = saturation ? [oxygenSaturation(Math.max(0, Math.min(...xs)))] : [];
  const yScale = makeScale(yOption, kind, [...ys, ...curveTop], bottom - top, 64);
  const plot = { left: leftMargin(yScale), right: size.width - 18, top, bottom };
  const xScale = makeScale(xOption, kind, xs, plot.right - plot.left, 84);
  const drawable = (pair: PairedPoint) => (xScale.kind === "linear" || pair.x > 0) && (yScale.kind === "linear" || pair.y > 0);
  const y = yAxis(nodes, yScale, plot, axisTitle(yOption));
  const x = xAxis(nodes, xScale, plot, axisTitle(xOption));

  if (saturation) {
    const from = Math.max(0, xScale.min), to = Math.min(40, xScale.max), curve: string[] = [];
    for (let i = 0; i <= 80; i++) {
      const t = from + ((to - from) * i) / 80, value = oxygenSaturation(t);
      if (value <= yScale.max && value >= yScale.min) curve.push(`${curve.length ? "L" : "M"}${n1(x(t))} ${n1(y(value))}`);
    }
    nodes.push({ kind: "path", d: curve.join(""), style: "reference" });
    const at = from + (to - from) * 0.3;
    nodes.push({ kind: "text", x: x(at) + 10, y: y(oxygenSaturation(at)) - 6, text: size.width < 520 ? "Saturation, 1 atm" : "Oxygen saturation at 1 atmosphere", style: "note", anchor: "start" });
  }
  for (const pair of pairs.filter(drawable)) {
    const place = { x: n1(x(pair.x)), y: n1(y(pair.y)), siteId: pair.siteId, slot: pair.slot };
    nodes.push({ kind: "mark", r: 4.4, ...place });
    points.push({ id: pair.observationId, name: pair.name, date: day(pair.observedAt),
      values: [`${axisTitle(xOption).split(" (")[0]} ${formatValue(pair.x, xOption.decimals, xOption.unit)}`, `${axisTitle(yOption).split(" (")[0]} ${formatValue(pair.y, yOption.decimals, yOption.unit)}`], ...place });
  }
  return { ...size, nodes, points, notes: [
    ...(saturation ? [`The dashed curve is saturation in fresh water at 1 atmosphere (760 mmHg), from Benson and Krause (1980, 1984) as adopted by the USGS. Pressure falls with elevation: at 300 m saturation is about ${((1 - oxygenSaturation(15, standardPressure(300)) / oxygenSaturation(15)) * 100).toFixed(0)}% lower.`] : []),
    ...(saturation ? [] : ["Each mark is one visit where both were measured. No trend line is fitted."]),
    ...omittedNote(pairs.length - pairs.filter(drawable).length),
  ] };
}

export type { Distribution };
