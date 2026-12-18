"use client";

import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Figure, FigureNode, Size } from "@/lib/charts/figure";
import { markPath, siteColorVar } from "@/lib/charts/siteStyle";
import { useChartSize } from "./ChartControls";
import { SiteMark } from "./SiteMark";

/** How near the pointer must be to a mark, in pixels, to show its reading. */
const REACH = 26;

/**
 * Draws a figure at the size of its box and shows one reading at a time, by pointer, touch or arrow keys. The parent
 * offers the same readings as a table.
 */
export function FigureView({ build, label, highlight = null, className = "" }: {
  build: (size: Size) => Figure;
  label: string;
  /** A site to bring forward. The others stay visible but fade. */
  highlight?: string | null;
  className?: string;
}) {
  const { ref, size } = useChartSize({ width: 860, height: 420 }, null);
  const figure = useMemo(() => build(size), [build, size]);
  const [active, setActive] = useState<string | null>(null);
  const help = useId();

  // Arrow keys move in reading order: by site, then along the axis, as the points were built.
  const points = figure.points;
  const index = active === null ? -1 : points.findIndex((point) => `${point.siteId}|${point.id}` === active);
  const point = index >= 0 ? points[index] : null;
  const select = (at: number) => setActive(points[at] ? `${points[at].siteId}|${points[at].id}` : null);

  const onPointer = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    let best = -1, near = REACH;
    points.forEach((item, i) => {
      const distance = Math.hypot(item.x - x, item.y - y) + (highlight && item.siteId !== highlight ? 10 : 0);
      if (distance < near) { near = distance; best = i; }
    });
    select(best);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = points.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? Math.min(index + 1, last)
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? Math.max(index - 1, 0)
      : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (event.key === "Escape" && active !== null) { event.stopPropagation(); setActive(null); return; }
    if (next === null) return;
    event.preventDefault();
    select(next);
  };

  const faded = (siteId?: string) => Boolean(siteId && highlight && siteId !== highlight);
  return (
    <div className={`figure ${className}`} role="group" aria-label={label} aria-describedby={help} tabIndex={0} onKeyDown={onKey} onBlur={() => setActive(null)}>
      <svg ref={ref} className="figure-svg" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true"
        onPointerMove={onPointer} onPointerDown={onPointer} onPointerLeave={(event) => { if (event.pointerType === "mouse") setActive(null); }}>
        {figure.nodes.map((node, i) => <Node key={i} node={node} faded={"siteId" in node && faded(node.siteId)} />)}
        {point ? <path className="figure-active" d={markPath(point.slot, point.x, point.y, 7)} style={{ fill: siteColorVar(point.slot) }} /> : null}
      </svg>
      {point ? (
        <div className="figure-tip" aria-hidden="true" data-side={point.x > size.width / 2 ? "left" : "right"}
          style={{ left: point.x, top: Math.min(Math.max(point.y, 34), size.height - 34) }}>
          <span className="figure-tip-name"><SiteMark slot={point.slot} />{point.name}</span>
          <span>{point.date}</span>
          {point.values.map((value) => <strong key={value}>{value}</strong>)}
        </div>
      ) : null}
      <p id={help} className="ww-visually-hidden">Use the arrow keys to step through the readings, or choose Table.</p>
      <p className="ww-visually-hidden" aria-live="polite">{point ? `${point.name}, ${point.date}, ${point.values.join(", ")}` : ""}</p>
    </div>
  );
}

function Node({ node, faded }: { node: FigureNode; faded: boolean }) {
  const fade = faded ? "true" : undefined;
  switch (node.kind) {
    case "path": return <path d={node.d} className={`figure-line figure-line-${node.style}`} data-faded={fade} style={node.slot === undefined ? undefined : { stroke: siteColorVar(node.slot) }} />;
    case "box": return <rect x={node.x} y={node.y} width={node.width} height={node.height} rx={2} className="figure-box" data-faded={fade} style={{ fill: siteColorVar(node.slot), stroke: siteColorVar(node.slot) }} />;
    case "mark": return node.hollow
      ? <path d={markPath(node.slot, node.x, node.y, node.r)} className="figure-mark figure-mark-hollow" data-faded={fade} style={{ stroke: siteColorVar(node.slot) }} />
      : <path d={markPath(node.slot, node.x, node.y, node.r)} className="figure-mark" data-faded={fade} style={{ fill: siteColorVar(node.slot) }} />;
    case "text": return <text x={node.x} y={node.y} textAnchor={node.anchor} className={`figure-text figure-text-${node.style}`} data-faded={fade}>{node.text}</text>;
  }
}
