"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DashboardLink } from "@/components/site/DashboardLink";
import { markPath, siteColorVar, siteSlots } from "@/lib/charts/siteStyle";
import { ArcgisDashboardDataSource } from "@/lib/data/ArcgisDashboardDataSource";
import type { DashboardObservationRecord, DashboardSite } from "@/lib/data/DashboardDataSource";
import { productionArcgisViews } from "@/lib/data/productionResources";

type Loaded = { sites: DashboardSite[]; records: DashboardObservationRecord[] };
const TOP = 26, BOTTOM = 34, LEFT = 44, RIGHT = 12;
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "America/New_York" });
const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });

/** Every published visit with a water temperature, read live from the approved public views. */
export function EveryVisit({ title, text, button }: { title: string; text: string; button: string }) {
  const [loaded, setLoaded] = useState<Loaded | "failed" | null>(null);
  const [width, setWidth] = useState(1000);
  const [picked, setPicked] = useState<number | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    const source = new ArcgisDashboardDataSource({ ...productionArcgisViews });
    Promise.all([source.listSites(), source.listObservations()])
      .then(([sites, records]) => current && setLoaded({ sites, records }))
      .catch((error) => { console.warn("Home page visits failed to load", error); if (current) setLoaded("failed"); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const size = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    size.observe(element);
    return () => size.disconnect();
  }, []);
  const height = width < 600 ? 320 : 400;
  const plot = useMemo(() => {
    if (!loaded || loaded === "failed") return null;
    const slots = siteSlots(loaded.sites), names = new Map(loaded.sites.map((site) => [site.id, site.name]));
    const visits = loaded.records.flatMap((record) => {
      const reading = record.measurements.waterTemperature;
      return reading && !reading.qualifier ? [{ id: record.observationId, at: Date.parse(record.observedAt), value: reading.value, slot: slots.get(record.siteId) ?? 0, name: names.get(record.siteId) ?? "" }] : [];
    }).sort((a, b) => a.at - b.at);
    if (visits.length < 2) return null;
    const first = visits[0].at, last = visits.at(-1)!.at, top = Math.ceil(Math.max(...visits.map((v) => v.value)) / 10) * 10;
    const x = (at: number) => LEFT + ((at - first) / (last - first || 1)) * (width - LEFT - RIGHT - 16) + 8;
    const y = (value: number) => height - BOTTOM - (value / top) * (height - TOP - BOTTOM);
    const months: number[] = [];
    for (const at = new Date(first); at.getTime() <= last; at.setUTCMonth(at.getUTCMonth() + 1, 1)) months.push(at.getTime());
    const every = width < 600 ? 2 : 1;
    return { visits: visits.map((v) => ({ ...v, x: x(v.at), y: y(v.value) })), lines: Array.from({ length: top / 10 + 1 }, (_, i) => ({ value: i * 10, y: y(i * 10) })), months: months.slice(1).filter((_, i) => i % every === 0).map((at) => ({ label: month.format(at), x: x(at) })) };
  }, [loaded, width, height]);
  const counts = loaded && loaded !== "failed" ? { sites: loaded.sites.length, visits: loaded.records.length, readings: loaded.records.reduce((sum, r) => sum + Object.keys(r.measurements).length, 0) } : null;
  const point = picked === null ? null : plot?.visits[picked];
  const choose = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!plot) return;
    const box = event.currentTarget.getBoundingClientRect(), px = event.clientX - box.left, py = event.clientY - box.top;
    let best = -1, near = 900;
    plot.visits.forEach((v, i) => { const d = (v.x - px) ** 2 + (v.y - py) ** 2; if (d < near) { near = d; best = i; } });
    setPicked(best < 0 ? null : best);
  };
  return (
    <section className="hm-visits" aria-labelledby="visits-title" data-edit="data">
      <div className="ww-wrap">
        <header>
          <div><h2 id="visits-title">{title}</h2>{text ? <p>{text}</p> : null}</div>
          <dl aria-live="off">{([["sites", counts?.sites], ["visits", counts?.visits], ["readings", counts?.readings]] as const).map(([label, value]) => <div key={label}><dd>{value ?? "–"}</dd><dt>{label}</dt></div>)}</dl>
        </header>
        <div className="hm-plot" ref={frame}>
          {loaded === "failed" ? <p role="status">The readings couldn’t be loaded just now. The dashboard may still open.</p> : (
            <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={counts ? `Water temperature at every published visit: ${counts.visits} visits to ${counts.sites} sites.` : "Loading the published visits."} onPointerMove={choose} onPointerDown={choose} onPointerLeave={() => setPicked(null)}>
              {plot?.lines.map((line) => <g key={line.value}><path d={`M${LEFT} ${line.y}H${width - RIGHT}`} className="hm-grid" /><text x={LEFT - 10} y={line.y + 5} textAnchor="end">{line.value}°</text></g>)}
              {plot?.months.map((m) => <text key={m.x} x={m.x} y={height - 8} textAnchor="middle">{m.label}</text>)}
              {plot?.visits.map((v, i) => <path key={v.id} d={markPath(v.slot, v.x, v.y, picked === i ? 9 : 5.5)} fill={siteColorVar(v.slot)} className="hm-mark" style={{ animationDelay: `${Math.round((v.x / width) * 900)}ms` }} />)}
            </svg>
          )}
          {point ? <p className="hm-tip" style={{ left: Math.min(width - 190, Math.max(0, point.x - 90)), top: Math.max(0, point.y - 78) }}><b>{point.value.toFixed(1)} °C</b>{point.name}<br />{day.format(point.at)}</p> : null}
        </div>
        <DashboardLink className="ww-button ww-button-large ww-button-light">{button}</DashboardLink>
      </div>
    </section>
  );
}
