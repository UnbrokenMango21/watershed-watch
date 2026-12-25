"use client";

import { useEffect, useRef } from "react";

/** One bend for each step: right-to-left under the first picture, then back. Drawn in a 100 by 400 box. */
const COURSE = "M50 0C50 22 34 22 34 50S66 112 66 150S34 212 34 250S66 312 66 350S50 384 50 400";

/**
 * The stream that carries one reading from the photograph at the top to the chart at the bottom. The reading stays
 * level with the middle of the window while the page moves, so it floats downstream and passes behind each picture.
 */
export function River({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), course = useRef<SVGPathElement>(null), float = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const path = course.current, area = box.current, reading = float.current;
    if (!path || !area || !reading) return;
    const total = path.getTotalLength();
    let frame = 0;
    const place = () => {
      frame = 0;
      const view = area.getBoundingClientRect();
      const y = Math.min(396, Math.max(3, ((window.innerHeight * 0.56 - view.top) / view.height) * 400));
      let low = 0, high = total;
      for (let i = 0; i < 18; i++) { const middle = (low + high) / 2; if (path.getPointAtLength(middle).y < y) low = middle; else high = middle; }
      const point = path.getPointAtLength(low);
      reading.style.transform = `translate(${(point.x / 100) * view.width}px, ${(point.y / 400) * view.height}px) translate(-50%, -50%)`;
      reading.dataset.checked = String(y > 262);
    };
    const queue = () => { frame ||= requestAnimationFrame(place); };
    place();
    window.addEventListener("scroll", queue, { passive: true });
    const size = new ResizeObserver(queue);
    size.observe(area);
    return () => { window.removeEventListener("scroll", queue); size.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return (
    <div className="hm-river" ref={box}>
      <svg viewBox="0 0 100 400" preserveAspectRatio="none" aria-hidden="true">
        <path d={COURSE} className="hm-bank" />
        <path d={COURSE} className="hm-water" ref={course} />
        <path d={COURSE} className="hm-current" />
        <path d={COURSE} className="hm-current hm-current-slow" />
      </svg>
      <div className="hm-reading" ref={float} aria-hidden="true">15.4<small>°C</small></div>
      {children}
    </div>
  );
}
