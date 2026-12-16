"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Photo } from "./Photo";

const steps = [
  {
    title: "Collect Observations",
    body: "A collector records conditions and readings at the stream. The phone saves the visit offline. Once it syncs, the lab can add results on a computer.",
    visual: <Photo id="sample-bottle" sizes="(min-width: 960px) 48vw, 100vw" decorative />,
    note: "Filling a sample bottle in the current.",
  },
  {
    title: "Review Their Quality",
    body: "Automatic checks flag missing details and unit problems. Then a person approves the record, sends it back for a correction, or rejects it. A correction is a new version, and the original is kept.",
    visual: <Image src="/media/interface/qc-review-decision.webp" alt="" width={362} height={722} sizes="(min-width: 960px) 300px, 60vw" className="ww-story-console" />,
    note: "Review console with a test record.",
  },
  {
    title: "Publish Approved Information",
    body: "The dashboard shows the latest published revision of each visit. Names, notes and private site details stay inside the project.",
    visual: <Image src="/media/interface/qc-real-record.webp" alt="" width={706} height={374} sizes="(min-width: 960px) 40vw, 90vw" className="ww-story-shot" />,
    note: "What reviewers see, and the public name the dashboard uses. The private name is covered.",
  },
  {
    title: "Explore the Results",
    body: "Anyone can open the dashboard, find a site on the map, follow its readings over time and download them. No account is needed.",
    visual: <Image src="/media/dashboard-real.webp" alt="" width={1600} height={787} sizes="(min-width: 960px) 44vw, 92vw" className="ww-story-shot" />,
    note: "The public dashboard showing Sampling Site 1.",
  },
] as const;

/** Four steps from stream to dashboard. On wide screens the visual stays pinned and changes as each step scrolls past. */
export function FieldStory() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((node) => node && observer.observe(node));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="ww-story">
      <div className="ww-story-stage" aria-hidden="true">
        {steps.map((step, i) => (
          <div key={step.title} className="ww-story-visual" data-active={i === active ? "true" : undefined}>
            {step.visual}
            <span className="ww-story-note">{step.note}</span>
          </div>
        ))}
      </div>
      <ol className="ww-story-steps">
        {steps.map((step, i) => (
          <li key={step.title} ref={(node) => { refs.current[i] = node; }} data-step={i} data-active={i === active ? "true" : undefined}>
            <div className="ww-story-inline" aria-hidden="true">{step.visual}</div>
            <h2>{step.title}</h2>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
