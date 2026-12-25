"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArcgisDashboardDataSource } from "@/lib/data/ArcgisDashboardDataSource";
import { productionArcgisViews } from "@/lib/data/productionResources";
import { SiteMark } from "@/components/dashboard/SiteMark";
import { markPath, siteColorVar, siteSlots } from "@/lib/charts/siteStyle";
import {
  aboutGallons, filledSquares, flowSpan, flowVisits, gallons, guessDays, HOME_SITES, largestFlow, longDate, nearestVisit,
  shortDate, squareScale, temperatureAxes, temperaturePairs, timelinePositions, type FlowVisit, type TemperaturePair,
} from "@/lib/site/homeReadings";

/** The place of Sites 3 and 4 in the public list, which sets the color and shape they have on the dashboard. */
type Slots = Record<Side, number>;
type Readings = { flow: FlowVisit[]; pairs: TemperaturePair[]; slots: Slots };
type State = { kind: "loading" } | { kind: "ready"; readings: Readings } | { kind: "error"; retrying: boolean };
type SectionProps = { state: State; retry: () => void };

/** Reads only the series these two sections show, through the dashboard's own checked adapter. */
async function loadReadings(): Promise<Readings> {
  const source = new ArcgisDashboardDataSource({ ...productionArcgisViews });
  const sites = await source.listSites();
  const series = async (code: string, parameter: "discharge" | "waterTemperature") => {
    const site = sites.find((item) => item.code === code);
    return site ? source.getObservationSeries(site.id, parameter) : [];
  };
  const [discharge, temperature, first, second] = await Promise.all([
    series(HOME_SITES.flow, "discharge"),
    series(HOME_SITES.flow, "waterTemperature"),
    series(HOME_SITES.first, "waterTemperature"),
    series(HOME_SITES.second, "waterTemperature"),
  ]);
  const bySite = siteSlots(sites);
  const slot = (code: string) => bySite.get(sites.find((item) => item.code === code)?.id ?? "") ?? 0;
  return { flow: flowVisits(discharge, temperature), pairs: temperaturePairs(first, second), slots: { first: slot(HOME_SITES.first), second: slot(HOME_SITES.second) } };
}

/** The two home page sections that read approved public results: flow at Site 1, then Sites 3 and 4 side by side. */
export function HomeReadings() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const timeout = window.setTimeout(() => fail(new Error("Timed out")), 20000);
    const settle = (next: State) => {
      if (!current) return;
      current = false;
      window.clearTimeout(timeout);
      setState(next);
    };
    const fail = (error: unknown) => { if (current) console.warn("Home page readings failed to load", error); settle({ kind: "error", retrying: false }); };
    loadReadings().then((readings) => settle({ kind: "ready", readings }), fail);
    return () => { current = false; window.clearTimeout(timeout); };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ kind: "error", retrying: true });
    setAttempt((n) => n + 1);
  }, []);

  return (
    <>
      <noscript>
        <style>{".ww-home-js{display:none!important}"}</style>
      </noscript>
      <FlowSection state={state} retry={retry} />
      <WarmerSection state={state} retry={retry} />
    </>
  );
}

/** Returns a heading ref that takes focus when a retry started in this section succeeds and its button goes away. */
function useRetryFocus(state: State, retry: () => void) {
  const heading = useRef<HTMLHeadingElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (state.kind === "ready" && started.current) { started.current = false; heading.current?.focus({ preventScroll: true }); }
  }, [state]);
  return { heading, onRetry: () => { started.current = true; retry(); } };
}

function LoadError({ what, retrying, onRetry }: { what: string; retrying: boolean; onRetry: () => void }) {
  return (
    <div className="ww-home-message">
      <p role="status">{retrying ? `Trying to load the ${what} again.` : `The ${what} couldn’t be loaded just now.`}</p>
      <div className="ww-actions">
        <button type="button" className="ww-home-button" aria-disabled={retrying} onClick={retrying ? undefined : onRetry}>{retrying ? "Trying again" : "Try again"}</button>
        <Link href="/dashboard" className="ww-text-link">Open the dashboard</Link>
      </div>
    </div>
  );
}

function NoScript({ what }: { what: string }) {
  return (
    <noscript>
      <p className="ww-home-message">The {what} need JavaScript. Turn it on to see them here or in the <a href="/dashboard">dashboard</a>.</p>
    </noscript>
  );
}

/* ------------------------------------------------------------------ Flow at Sampling Site 1 */

function FlowSection({ state, retry }: SectionProps) {
  const { heading, onRetry } = useRetryFocus(state, retry);
  const visits = state.kind === "ready" ? state.readings.flow : null;
  const ready = visits !== null && visits.length > 0;
  return (
    <section className="ww-home-flow ww-home-dark" id="flow" aria-labelledby="flow-title">
      <div className="ww-wrap">
        <h2 id="flow-title" ref={heading} tabIndex={-1} data-reserve={state.kind === "loading" || ready ? "true" : undefined}>
          {ready ? <FlowHeadline visits={visits} /> : "How much passes Sampling Site 1?"}
        </h2>
        <NoScript what="flow readings" />
        {state.kind === "error" && <LoadError what="flow readings" retrying={state.retrying} onRetry={onRetry} />}
        {visits !== null && !ready && (
          <p className="ww-home-message" role="status">No flow readings have been published for this site yet. <Link href="/dashboard">See the dashboard</Link> for what is available.</p>
        )}
        {(state.kind === "loading" || ready) && <FlowExplorer key={ready ? "ready" : "loading"} visits={ready ? visits : null} />}
      </div>
    </section>
  );
}

function FlowHeadline({ visits }: { visits: FlowVisit[] }) {
  const largest = visits[largestFlow(visits)], latest = visits[visits.length - 1];
  const dates = [largest.at, latest.at];
  const most = aboutGallons(largest.flow);
  return (
    <>
      On {shortDate(largest.at, dates)}, {most.amount} {most.unit}.
      {latest !== largest && <><br />On {shortDate(latest.at, dates)}, {aboutGallons(latest.flow).amount}.</>}
    </>
  );
}

const COLUMNS = 15, CELL = 60, GAP = 7, SIDE = CELL - GAP;

/** With `visits` null this draws the same layout, empty, so nothing moves when the readings arrive. */
function FlowExplorer({ visits }: { visits: FlowVisit[] | null }) {
  const largest = visits ? largestFlow(visits) : 0;
  const latest = visits ? visits.length - 1 : 0;
  const [index, setIndex] = useState(largest);
  const input = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const positions = useMemo(() => (visits ? timelinePositions(visits) : []), [visits]);
  const scale = useMemo(() => (visits ? squareScale(visits[largest].flow) : { size: 0.01, count: COLUMNS * 9 }), [visits, largest]);

  const visit = visits?.[index];
  const filled = visit ? filledSquares(visit.flow, scale.size) : 0;
  const rows = 9;
  const dates = visits ? visits.map((item) => item.at) : [];
  const jumps = visits ? [...new Set([largest, latest])] : [];

  const follow = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    // Dots sit at their true dates, so a pointer picks the nearest visit rather than an even step.
    setIndex(nearestVisit(positions, (event.clientX - box.left) / box.width));
  };

  return (
    <div className="ww-home-js" aria-busy={!visits}>
      <p className="ww-home-lead" data-reserve="true">
        {visits
          ? `${jumps.length > 1 ? "Both readings come" : "This reading comes"} from Sampling Site 1. The team measured its flow ${flowSpan(visits)}. Each is a periodic sample from one visit, not a continuous record. Drag through the visits.`
          : "Loading the approved readings."}
      </p>
      <div className="ww-home-meter">
        <div className="ww-home-read">
          <p className="ww-home-day">{visit ? `Sampled ${longDate(visit.at)}` : " "}</p>
          <p className="ww-home-big">{visit ? Math.round(gallons(visit.flow)).toLocaleString("en-US") : " "}</p>
          <p className="ww-home-unit">gallons each second</p>
          <dl>
            <dt>Recorded flow</dt><dd>{visit ? `${visit.flow.toLocaleString("en-US", { maximumFractionDigits: 4 })} m³/s` : " "}</dd>
            <dt>Water temperature</dt><dd>{!visit ? " " : visit.temperature === null ? "Not recorded" : `${visit.temperature.toFixed(1)} °C`}</dd>
          </dl>
        </div>
        <div>
          <svg className="ww-home-cells" viewBox={`0 0 ${COLUMNS * CELL - GAP} ${rows * CELL - GAP}`} role="img"
            aria-label={visit ? `${Number(filled.toFixed(1))} of ${scale.count} squares filled for ${longDate(visit.at)}` : "Loading"}>
            {Array.from({ length: scale.count }, (_, i) => {
              const x = (i % COLUMNS) * CELL, y = (rows - 1 - Math.floor(i / COLUMNS)) * CELL;
              const part = Math.max(0, Math.min(1, filled - i));
              return (
                <g key={i}>
                  <rect x={x} y={y} width={SIDE} height={SIDE} rx={3} className="ww-home-cell" />
                  <rect x={x} y={y} width={part > 0 ? Math.max(2, SIDE * part) : SIDE} height={SIDE} rx={3} className="ww-home-drop" style={{ opacity: part > 0 ? 1 : 0 }} />
                </g>
              );
            })}
          </svg>
          <p className="ww-home-key">One full square is {scale.size} cubic meters, or {(scale.size * 1000).toLocaleString("en-US")} liters.</p>
        </div>
      </div>
      <div className="ww-home-scrub">
        <label htmlFor="flow-visit">Choose a visit</label>
        <div
          className="ww-home-track"
          onPointerDown={visits ? (event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            input.current?.focus({ preventScroll: true });
            follow(event);
          } : undefined}
          onPointerMove={(event) => { if (dragging.current) follow(event); }}
          onPointerUp={() => { dragging.current = false; }}
          onPointerCancel={() => { dragging.current = false; }}
        >
          <input
            ref={input} id="flow-visit" type="range" min={0} max={Math.max(latest, 1)} step={1} value={index} disabled={!visits || latest === 0}
            aria-valuetext={visit ? `${longDate(visit.at)}, about ${Math.round(gallons(visit.flow)).toLocaleString("en-US")} gallons each second` : "Loading"}
            onChange={(event) => setIndex(Math.min(Number(event.target.value), latest))}
          />
          <svg aria-hidden="true" width="100%" height="64">
            <line x1="0" x2="100%" y1="32" y2="32" />
            {positions.map((position, i) => i !== index && <circle key={i} cx={`${position * 100}%`} cy="32" r="5" />)}
            {visit && <circle className="ww-home-knob" cx={`${positions[index] * 100}%`} cy="32" r="13" />}
          </svg>
        </div>
        <div className="ww-home-ends" aria-hidden="true">
          <span>{visits ? shortDate(visits[0].at, dates) : " "}</span>
          {latest > 0 && visits && <span>{shortDate(visits[latest].at, dates)}</span>}
        </div>
        <div className="ww-home-jump">
          {visits && jumps.map((i) => (
            <button key={i} type="button" className="ww-home-button" aria-pressed={i === index} onClick={() => setIndex(i)}>{shortDate(visits[i].at, jumps.map((j) => visits[j].at))}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Sites 3 and 4 */

function WarmerSection({ state, retry }: SectionProps) {
  const { heading, onRetry } = useRetryFocus(state, retry);
  const pairs = state.kind === "ready" ? state.readings.pairs : null;
  const ready = pairs !== null && pairs.length > 0;
  return (
    <section className="ww-home-warm" aria-labelledby="warm-title">
      <div className="ww-wrap">
        <h2 id="warm-title" ref={heading} tabIndex={-1}>Which site was warmer?</h2>
        <p className="ww-home-lead">Sites 3 and 4 are neighbors in the Marsh Creek watershed. On some days one is warmer. On other days, the other. Each pair is a periodic sample taken at both sites on the date shown.</p>
        {state.kind === "loading" && <WarmerLoading />}
        {ready && state.kind === "ready" && <WarmerGame pairs={pairs} slots={state.readings.slots} />}
        <div className="ww-home-warm-message">
          <NoScript what="temperature readings" />
          {state.kind === "error" && <LoadError what="temperature readings" retrying={state.retrying} onRetry={onRetry} />}
          {pairs !== null && !ready && (
            <p className="ww-home-message" role="status">These two sites have no published temperatures from the same day yet. <Link href="/dashboard">See the dashboard</Link> for what is available.</p>
          )}
        </div>
      </div>
    </section>
  );
}

function WarmerLoading() {
  return (
    <>
      <div className="ww-home-ask ww-home-js" aria-busy="true"><p className="ww-home-question">Loading the approved readings.</p></div>
      <figure className="ww-home-chart ww-home-js">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
          {[0, 0.2, 0.4, 0.6, 0.8, 1].map((level) => <path key={level} className="ww-home-grid" d={`M${LEFT} ${plotY(level)}H${RIGHT}`} />)}
        </svg>
        <figcaption>{" "}</figcaption>
      </figure>
    </>
  );
}

const SITE_NAMES = { first: "Site 3", second: "Site 4" } as const;
type Side = keyof typeof SITE_NAMES;
const SiteLabel = ({ side, slots }: { side: Side; slots: Slots }) => <><SiteMark slot={slots[side]} />{SITE_NAMES[side]}</>;

function WarmerGame({ pairs, slots }: { pairs: TemperaturePair[]; slots: Slots }) {
  const days = useMemo(() => guessDays(pairs), [pairs]);
  const dates = useMemo(() => pairs.map((pair) => pair.at), [pairs]);
  const [turn, setTurn] = useState(0);
  const [guess, setGuess] = useState<Side | null>(null);
  const ask = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  // The button that was pressed is replaced, so focus moves to the first one that takes its place.
  useEffect(() => {
    if (moved.current) ask.current?.querySelector("button")?.focus({ preventScroll: true });
    moved.current = true;
  }, [turn, guess]);

  const day = days[turn];
  const warmer: Side = day && day.first > day.second ? "first" : "second";
  const result = day && guess
    ? `${guess === warmer ? "Yes." : "Not this time."} ${SITE_NAMES[warmer]} was about ${Math.abs(day.first - day.second).toFixed(1)} °C warmer on ${shortDate(day.at, dates).replace(" ", " ")}.`
    : "";
  return (
    <>
      <div className="ww-home-ask" ref={ask}>
        <p className="ww-visually-hidden" aria-live="polite">{result && `${result} Site 3 ${day.first.toFixed(1)} °C, Site 4 ${day.second.toFixed(1)} °C.`}</p>
        {day && !guess && (
          <>
            <h3 className="ww-home-question">{shortDate(day.at, dates)}. What’s your guess?</h3>
            <div className="ww-home-pick">
              {(["first", "second"] as const).map((side) => (
                <button key={side} type="button" className="ww-home-button" onClick={() => setGuess(side)}><SiteLabel side={side} slots={slots} /></button>
              ))}
            </div>
          </>
        )}
        {day && guess && (
          <>
            <h3 className="ww-home-question">{result}</h3>
            <dl className="ww-home-answer">
              {(["first", "second"] as const).map((side) => <div key={side}><dt><SiteLabel side={side} slots={slots} /></dt><dd>{day[side].toFixed(1)}°</dd></div>)}
            </dl>
            <button type="button" className="ww-button ww-button-large" onClick={() => { setGuess(null); setTurn((turn + 1) % days.length); }}>
              {turn < days.length - 1 ? "Try another day" : "Start again"}
            </button>
          </>
        )}
      </div>
      <PairChart pairs={pairs} slots={slots} focus={day} open={guess !== null} />
    </>
  );
}

const WIDTH = 760, HEIGHT = 530, LEFT = 58, RIGHT = 752, TOP = 48, BOTTOM = 480;
const plotY = (share: number) => BOTTOM - share * (BOTTOM - TOP);
const plotX = (share: number) => LEFT + share * (RIGHT - LEFT);

function PairChart({ pairs, slots, focus, open }: { pairs: TemperaturePair[]; slots: Slots; focus?: TemperaturePair; open: boolean }) {
  const axes = useMemo(() => temperatureAxes(pairs), [pairs]);
  const firstDay = pairs[0].at, lastDay = pairs[pairs.length - 1].at;
  const sameYear = longDate(firstDay).slice(-4) === longDate(lastDay).slice(-4);
  const range = `${sameYear ? longDate(firstDay).slice(0, -6) : longDate(firstDay)} to ${longDate(lastDay)}`;
  const y = (value: number) => plotY(axes.y(value)), x = (day: string) => plotX(axes.x(day));
  const ring = focus && (open
    ? { y: y(Math.max(focus.first, focus.second)) - 17, height: y(Math.min(focus.first, focus.second)) - y(Math.max(focus.first, focus.second)) + 34 }
    : { y: TOP - 8, height: BOTTOM - TOP + 16 });
  return (
    <figure className="ww-home-chart">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Water temperature at Sites 3 and 4, ${range}. The readings are in the table that follows.`}>
        <text x={LEFT - 12} y={TOP - 22} textAnchor="end">°C</text>
        {axes.levels.map((level) => (
          <g key={level}>
            <path className="ww-home-grid" d={`M${LEFT} ${y(level)}H${RIGHT}`} />
            <text x={LEFT - 12} y={y(level) + 7} textAnchor="end">{level}</text>
          </g>
        ))}
        {axes.ticks.map((tick) => <text key={tick.x} x={plotX(tick.x)} y={HEIGHT - 12} textAnchor={tick.x > 0.95 ? "end" : "start"}>{tick.label}</text>)}
        {pairs.map((pair) => (pair !== focus || open) && (
          <g key={pair.day}>
            <path className="ww-home-stem" d={`M${x(pair.day)} ${y(pair.first)}V${y(pair.second)}`} />
            <path className="ww-home-point" d={markPath(slots.first, x(pair.day), y(pair.first), 7)} style={{ fill: siteColorVar(slots.first) }} />
            <path className="ww-home-point" d={markPath(slots.second, x(pair.day), y(pair.second), 7)} style={{ fill: siteColorVar(slots.second) }} />
          </g>
        ))}
        {focus && ring && <rect className="ww-home-ring" x={x(focus.day) - 16} width={32} y={ring.y} height={ring.height} rx={15} strokeDasharray={open ? undefined : "5 6"} />}
      </svg>
      <figcaption>
        {pairs.length === 1 ? "One visit" : `${pairs.length} visits`} with a temperature at both sites, {pairs.length === 1 ? longDate(firstDay) : range}. The readings alone can’t explain why they differ.
      </figcaption>
      <div className="ww-visually-hidden">
        <table>
          <caption>Water temperature in °C</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">Site 3</th><th scope="col">Site 4</th></tr></thead>
          <tbody>{pairs.map((pair) => <tr key={pair.day}><th scope="row">{longDate(pair.at)}</th><td>{pair.first.toFixed(1)}</td><td>{pair.second.toFixed(1)}</td></tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}
