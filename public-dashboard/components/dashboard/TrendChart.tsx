"use client";

import { useEffect, useRef, useState } from "react";
import type { DashboardObservationSeriesPoint } from "@/lib/data/DashboardDataSource";
import { formatDateTime, formatShortDate } from "./dashboard-utils";

export function TrendChart({ points, label, decimals, hasHistory }: { points: DashboardObservationSeriesPoint[]; label: string; decimals: number; hasHistory: boolean }) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  // The drawing uses the container's real pixel size, so axis text renders at its CSS size
  // instead of shrinking with a fixed viewBox.
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ width: 830, height: 254 });
  useEffect(() => {
    const element = svgRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(Math.round(entry.contentRect.width), 240);
      const height = Math.max(Math.round(entry.contentRect.height), 120);
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [points.length]);

  if (points.length === 0) {
    const parameter = label === "pH" ? label : label.toLowerCase();
    return (
      <div className="chart-empty" role="status">
        <div className="chart-grid" aria-hidden="true" />
        <div className="chart-empty-copy">
          <strong>{hasHistory ? `No ${parameter} measurements in this range` : `No published ${parameter} measurements at this site`}</strong>
          <span>{hasHistory ? "Choose another time range or parameter." : "Choose another parameter or monitoring site."}</span>
        </div>
      </div>
    );
  }

  const ordered = [...points].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
  const times = ordered.map((point) => Date.parse(point.observedAt));
  const values = ordered.map((point) => point.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = Math.max(rawMax - rawMin, Math.abs(rawMax) * 0.05, 0.1);
  const min = rawMin - spread * 0.18;
  const max = rawMax + spread * 0.18;
  const plot = { left: 58, right: size.width - 14, top: 14, bottom: size.height - 26 };
  const width = plot.right - plot.left;
  const height = plot.bottom - plot.top;
  const timeMin = times[0];
  const timeMax = times.at(-1)!;
  const timeSpan = Math.max(timeMax - timeMin, 1);
  const xForTime = (time: number) => plot.left + ((time - timeMin) / timeSpan) * width;
  const yFor = (value: number) => plot.top + ((max - value) / (max - min)) * height;
  const gridValues = [max, max - (max - min) / 3, max - (2 * (max - min)) / 3, min];
  const unit = ordered[0]?.unit ?? "";

  const differences = times.slice(1).map((time, index) => time - times[index]).sort((a, b) => a - b);
  const medianDifference = differences.length ? differences[Math.floor(differences.length / 2)] : Number.POSITIVE_INFINITY;
  const gapThreshold = medianDifference * 1.6;
  const segments: DashboardObservationSeriesPoint[][] = [];
  const gaps: Array<{ from: number; to: number }> = [];
  let currentSegment: DashboardObservationSeriesPoint[] = [];

  ordered.forEach((point, index) => {
    if (index > 0 && times[index] - times[index - 1] > gapThreshold) {
      segments.push(currentSegment);
      currentSegment = [];
      gaps.push({ from: times[index - 1], to: times[index] });
    }
    currentSegment.push(point);
  });
  if (currentSegment.length) segments.push(currentSegment);

  const hovered = hoveredIndex === null ? null : ordered[hoveredIndex];
  const hoveredX = hovered ? xForTime(Date.parse(hovered.observedAt)) : 0;
  const hoveredY = hovered ? yFor(hovered.value) : 0;
  const tooltipX = Math.max(6, Math.min(size.width - 164, hoveredX > size.width - 190 ? hoveredX - 170 : hoveredX + 12));
  // Labels follow the actual sample dates, which can cluster at either end.
  const middle = Math.floor((ordered.length - 1) / 2);
  const middleX = xForTime(times[middle]);
  const showMiddle = middleX - plot.left >= 122 && plot.right - middleX >= 122;
  const labels = timeMin === timeMax ? [0] : showMiddle ? [0, middle, ordered.length - 1] : [0, ordered.length - 1];
  const tooltipY = Math.max(8, Math.min(hoveredY - 54, plot.bottom - 52));

  return (
    <div className="chart-wrap">
      <svg ref={svgRef} className="trend-chart" viewBox={`0 0 ${size.width} ${size.height}`} role="group" aria-label={`${label} observation series with ${ordered.length} measurements from ${formatShortDate(ordered[0].observedAt)} to ${formatShortDate(ordered.at(-1)!.observedAt)}.`}>
        {gridValues.map((gridValue) => {
          const y = yFor(gridValue);
          return (
            <g key={gridValue}>
              <line x1={plot.left} x2={plot.right} y1={y} y2={y} className="chart-grid-line" />
              <text x={plot.left - 10} y={y + 4} textAnchor="end" className="chart-axis-label">{gridValue.toFixed(decimals > 0 ? Math.min(decimals, 1) : 0)}</text>
            </g>
          );
        })}

        {gaps.map((gap) => {
          const x1 = xForTime(gap.from);
          const x2 = xForTime(gap.to);
          return (
            <g key={`${gap.from}-${gap.to}`}>
              <rect x={x1} y={plot.top} width={Math.max(x2 - x1, 1)} height={height} className="chart-gap-band" />
              {x2-x1>=90 && <text x={(x1 + x2) / 2} y={plot.top + 12} textAnchor="middle" className="chart-gap-label">sampling gap</text>}
            </g>
          );
        })}

        <line x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} className="chart-axis-line" />
        {segments.map((segment, segmentIndex) => segment.length < 2 ? null : (
          <polyline
            key={segmentIndex}
            points={segment.map((point) => `${xForTime(Date.parse(point.observedAt))},${yFor(point.value)}`).join(" ")}
            className="chart-series-line"
          />
        ))}

        {ordered.map((point, index) => (
          <circle
            key={point.observationId}
            cx={xForTime(Date.parse(point.observedAt))}
            cy={yFor(point.value)}
            r={hoveredIndex === index ? 6 : 4.5}
            className="chart-point"
            role="img"
            tabIndex={0}
            aria-label={`${formatDateTime(point.observedAt)}, ${point.value} ${point.unit}`}
            onMouseEnter={() => setHoveredIndex(index)}
            onMouseLeave={() => setHoveredIndex(null)}
            onFocus={() => setHoveredIndex(index)}
            onBlur={() => setHoveredIndex(null)}
          />
        ))}

        {labels.map((index) => (
            <text key={index} x={xForTime(times[index])} y={size.height - 8} textAnchor={index === 0 ? "start" : index === ordered.length - 1 ? "end" : "middle"} className="chart-axis-label">
              {formatShortDate(ordered[index].observedAt)}
            </text>
          ))}
        <text x="14" y={(plot.top + plot.bottom) / 2} transform={`rotate(-90 14 ${(plot.top + plot.bottom) / 2})`} textAnchor="middle" className="chart-unit-label">{unit}</text>

        {hovered && (
          <g className="chart-tooltip" aria-hidden="true">
            <line x1={hoveredX} x2={hoveredX} y1={plot.top} y2={plot.bottom} className="chart-hover-line" />
            <rect x={tooltipX} y={tooltipY} width="158" height="44" rx="5" />
            <text x={tooltipX + 10} y={tooltipY + 17}>{formatDateTime(hovered.observedAt)}</text>
            <text x={tooltipX + 10} y={tooltipY + 34} className="chart-tooltip-value">{hovered.value.toFixed(decimals)}{hovered.unit === "pH" ? "" : `\u00A0${hovered.unit}`}</text>
          </g>
        )}
      </svg>
      <div className="chart-caption">Shaded gaps separate sampling periods.</div>
    </div>
  );
}
