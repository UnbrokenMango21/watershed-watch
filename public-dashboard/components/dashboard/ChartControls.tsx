"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Measures an SVG's real pixel size so axis text renders at its CSS size, in every chart. */
export function useChartSize(initial: { width: number; height: number }, dependency: unknown) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(Math.round(entry.contentRect.width), 220);
      const height = Math.max(Math.round(entry.contentRect.height), 140);
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [dependency]);
  return { ref, size };
}

/**
 * Previous and next arrows around the current option's name. Buttons are real buttons, so they work with
 * Tab, Enter and Space; the label names the option each arrow moves to, and the position is announced politely.
 */
export function ChartStepper<T>({ options, current, labelFor, onChange, noun = "parameter", children }: {
  options: T[];
  current: T;
  labelFor: (option: T) => string;
  onChange: (option: T) => void;
  noun?: string;
  children?: ReactNode;
}) {
  const index = Math.max(options.indexOf(current), 0);
  const previous = options[(index - 1 + options.length) % options.length];
  const next = options[(index + 1) % options.length];
  return (
    <div className="chart-stepper">
      <button type="button" className="chart-step-button" aria-label={`Previous ${noun}: ${labelFor(previous)}`} onClick={() => onChange(previous)}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>
      </button>
      <div className="chart-step-current">
        {children ?? <strong>{labelFor(current)}</strong>}
        <span className="chart-step-position" aria-live="polite">{index + 1} of {options.length}</span>
      </div>
      <button type="button" className="chart-step-button" aria-label={`Next ${noun}: ${labelFor(next)}`} onClick={() => onChange(next)}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
      </button>
    </div>
  );
}
