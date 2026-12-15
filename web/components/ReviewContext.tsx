'use client';

/**
 * Context a reviewer sees while deciding, built from the site's own stored records:
 *  - beside each reading, the approved history at this site with the new value marked;
 *  - for a corrected submission, two revisions side by side with the changes marked.
 *
 * Display only. Values are shown as stored; ranges are shortened for reading, never rewritten.
 */
import { useEffect, useMemo, useState } from 'react';

import { fetchSiteHistory, type SiteHistoryResult } from '@/lib/data';
import { approvedReadingHistory, readingContext, revisionDiff, type FieldDiff, type MeasurementSide, type ReadingHistory } from '@/lib/reviewContext.mjs';
import { NOT_RECORDED, formatEastern, formatEasternDate, formatUnit, humanizeCode } from '@/lib/format';
import type { MeasurementDoc, RevisionDoc } from '@/lib/types';
import './review-context.css';

/* ------------------------------------------------------------ data -- */

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; load: Promise<SiteHistoryResult> }>();

function loadSite(siteId: string): Promise<SiteHistoryResult> {
  const hit = cache.get(siteId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.load;
  const load = fetchSiteHistory(siteId);
  cache.set(siteId, { at: Date.now(), load });
  load.catch(() => cache.delete(siteId));
  return load;
}

export type SiteContextState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; history: Map<string, ReadingHistory>; ownRevisions: Array<{ revision: RevisionDoc; measurements: MeasurementDoc[] }> };

/** Loads the site's records once per minute and shapes them for this submission. */
export function useSiteContext(siteId: string | null | undefined, submissionId: string): SiteContextState {
  const [state, setState] = useState<SiteContextState>({ status: siteId ? 'loading' : 'idle' });
  useEffect(() => {
    if (!siteId) { setState({ status: 'idle' }); return; }
    let live = true;
    setState({ status: 'loading' });
    loadSite(siteId).then(result => {
      if (!live) return;
      const own = result.records.find(record => record.submission.submission_id === submissionId);
      setState({
        status: 'ready',
        history: approvedReadingHistory(result.records, { excludeSubmissionId: submissionId }),
        ownRevisions: (own?.revisions ?? []).map(entry => ({ revision: entry.revision, measurements: entry.measurements ?? [] })),
      });
    }).catch(() => { if (live) setState({ status: 'error' }); });
    return () => { live = false; };
  }, [siteId, submissionId]);
  return state;
}

/* ------------------------------------------------------- formatting -- */

/** Up to four significant digits for reading a range; the stored value is untouched. */
export function shortNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return String(value);
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 10 ? 2 : abs >= 1 ? 3 : 4;
  return String(Number(value.toFixed(digits)));
}

// pH carries its own name as its unit; repeating it would read as "7.3–7.9 pH".
const unitText = (unit: string | null | undefined) => (unit === 'degC' ? '°C' : unit && unit !== 'pH' ? formatUnit(unit) : '');

/* -------------------------------------------------------- sparkline -- */

const W = 132, H = 30, PAD = 4;

function Spark({ points, current }: { points: Array<{ t: number | null; value: number }>; current: { t: number | null; value: number } | null }) {
  const plotted = points.filter((p): p is { t: number; value: number } => p.t != null);
  const all = current?.t != null ? [...plotted, current as { t: number; value: number }] : plotted;
  if (all.length < 2) return null;
  const ts = all.map(p => p.t), vs = all.map(p => p.value);
  const t0 = Math.min(...ts), t1 = Math.max(...ts), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const x = (t: number) => (t1 === t0 ? W / 2 : PAD + ((t - t0) / (t1 - t0)) * (W - 2 * PAD));
  const y = (v: number) => (v1 === v0 ? H / 2 : H - PAD - ((v - v0) / (v1 - v0)) * (H - 2 * PAD));
  const path = plotted.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return (
    <svg className="ctx-spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" focusable="false">
      <path d={path} className="ctx-spark-line" />
      {plotted.map((p, i) => <circle key={i} cx={x(p.t)} cy={y(p.value)} r={2} className="ctx-spark-dot" />)}
      {current?.t != null ? <circle cx={x(current.t)} cy={y(current.value)} r={3.6} className="ctx-spark-now" /> : null}
    </svg>
  );
}

const POSITION_TEXT = { within: 'Within the approved range', above: 'Higher than any approved visit', below: 'Lower than any approved visit' } as const;

/**
 * One reading against the site's approved history for the same parameter and unit.
 * `collectedAt` places the new value on the time axis.
 */
export function ReadingContextCell({ state, code, unit, value, label, collectedAt }: {
  state: SiteContextState;
  code: string | null | undefined;
  unit: string | null | undefined;
  value: number | null | undefined;
  label: string;
  collectedAt: unknown;
}) {
  if (state.status !== 'ready') {
    if (state.status === 'loading') return <span className="ctx-muted" aria-busy="true">Loading history…</span>;
    return <span className="ctx-muted">{state.status === 'error' ? 'History unavailable' : 'No site'}</span>;
  }
  const context = readingContext(state.history, { code, unit, value });
  if (!context.enough) {
    return <span className="ctx-muted">{context.count === 0 ? 'No approved visits yet' : `${context.count} approved visit${context.count === 1 ? '' : 's'} so far`}</span>;
  }
  const u = unitText(unit);
  const range = `${shortNumber(context.min)}–${shortNumber(context.max)}${u ? ` ${u}` : ''}`;
  const t = (() => { const d = collectedAt as { toDate?: () => Date } | null; const date = d?.toDate ? d.toDate() : collectedAt ? new Date(collectedAt as string) : null; return date && !Number.isNaN(date.valueOf()) ? date.valueOf() : null; })();
  const position = context.position ? POSITION_TEXT[context.position] : null;
  const summary = `${label} at this site: ${context.count} approved visits, ${range}, median ${shortNumber(context.median)}.${position && value != null ? ` This reading, ${shortNumber(value)}, is ${position.charAt(0).toLowerCase()}${position.slice(1)}.` : ''}`;
  return (
    <span className="ctx-cell" role="img" aria-label={summary} title={summary}>
      <Spark points={context.points} current={value != null && Number.isFinite(value) ? { t, value } : null} />
      <span className="ctx-text">
        <span className="ctx-range">{range}</span>
        <span className={`ctx-position${context.position && context.position !== 'within' ? ' is-outside' : ''}`}>
          {position ?? `${context.count} approved visits`}
        </span>
      </span>
    </span>
  );
}

/* --------------------------------------------------- revision compare -- */

function fieldText(field: FieldDiff, side: 'before' | 'after'): string | null {
  const value = field[side];
  if (value == null) return null;
  if (field.kind === 'datetime') return formatEastern(value, NOT_RECORDED);
  if (field.kind === 'code') return humanizeCode(String(value));
  return String(value);
}

function measurementText(side: MeasurementSide | null): string | null {
  if (!side) return null;
  const parts: string[] = [];
  parts.push(side.entered == null ? NOT_RECORDED : `${side.entered}${side.enteredUnit ? ` ${formatUnit(side.enteredUnit)}` : ''}`);
  if (side.stage) parts.push(side.stage === 'LAB' ? 'lab' : 'field');
  if (side.analyzedAt) parts.push(`analyzed ${formatEasternDate(side.analyzedAt)}`);
  if (side.method) parts.push(side.method);
  if (side.qualifier) parts.push(`qualifier ${side.qualifier}`);
  if (side.notes) parts.push(`note: ${side.notes}`);
  return parts.join(' · ');
}

function Cell({ text, strong }: { text: string | null; strong?: boolean }) {
  if (text == null) return <span className="ctx-muted">{NOT_RECORDED}</span>;
  return strong ? <strong>{text}</strong> : <span>{text}</span>;
}

export function RevisionCompare({ revisions, currentRevisionId }: {
  revisions: Array<{ revision: RevisionDoc; measurements: MeasurementDoc[] }>;
  currentRevisionId: string | null | undefined;
}) {
  const submitted = useMemo(
    () => revisions.filter(r => r.revision.revision_status === 'SUBMITTED').sort((a, b) => (a.revision.revision_no ?? 0) - (b.revision.revision_no ?? 0)),
    [revisions],
  );
  const currentIndex = Math.max(0, submitted.findIndex(r => r.revision.revision_id === currentRevisionId));
  const defaultTo = submitted.length ? (currentIndex > 0 ? currentIndex : submitted.length - 1) : 0;
  const [toIndex, setToIndex] = useState(defaultTo);
  const [fromIndex, setFromIndex] = useState(Math.max(0, defaultTo - 1));
  const [showAll, setShowAll] = useState(false);
  if (submitted.length < 2) return null;
  const from = submitted[Math.min(fromIndex, submitted.length - 1)];
  const to = submitted[Math.min(toIndex, submitted.length - 1)];
  const diff = revisionDiff(from, to);
  const name = (entry: { revision: RevisionDoc }) =>
    `Revision ${entry.revision.revision_no ?? '?'}${entry.revision.revision_id === currentRevisionId ? ' (current)' : ''}`;
  const fields = showAll ? diff.fields : diff.fields.filter(f => f.changed);
  const measurements = showAll ? diff.measurements : diff.measurements.filter(m => m.changed);
  const unchanged = diff.fields.length + diff.measurements.length - diff.changedCount;
  const option = (entry: { revision: RevisionDoc }, i: number) => (
    <option key={entry.revision.revision_id} value={i}>
      {name(entry)} · submitted {formatEasternDate(entry.revision.submitted_at)}
    </option>
  );
  return (
    <div className="ctx-compare">
      <div className="ctx-compare-bar">
        <label>
          <span>From</span>
          <select value={fromIndex} onChange={e => setFromIndex(Number(e.target.value))}>{submitted.map(option)}</select>
        </label>
        <label>
          <span>To</span>
          <select value={toIndex} onChange={e => setToIndex(Number(e.target.value))}>{submitted.map(option)}</select>
        </label>
        <p className="ctx-compare-count" aria-live="polite">
          {from === to ? 'Pick two different revisions.' : diff.changedCount === 0 ? 'No differences.' : `${diff.changedCount} change${diff.changedCount === 1 ? '' : 's'}`}
        </p>
        {unchanged > 0 && from !== to ? (
          <button type="button" className="btn" aria-pressed={showAll} onClick={() => setShowAll(v => !v)}>
            {showAll ? 'Changes only' : `Show unchanged (${unchanged})`}
          </button>
        ) : null}
      </div>
      {from !== to && (fields.length > 0 || measurements.length > 0) ? (
        <div className="table-scroll" role="region" aria-label="Compare readings" tabIndex={0}>
          <table className="dtable stack-table ctx-compare-table">
            <caption className="sr-only">{`${name(from)} compared with ${name(to)}. Changed rows are marked.`}</caption>
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">{name(from)}</th>
                <th scope="col">{name(to)}</th>
              </tr>
            </thead>
            <tbody>
              {fields.map(f => (
                <tr key={f.key} className={f.changed ? 'is-changed' : undefined}>
                  <th scope="row">{f.label}{f.changed ? <span className="sr-only"> (changed)</span> : null}</th>
                  <td data-label={name(from)}><Cell text={fieldText(f, 'before')} /></td>
                  <td data-label={name(to)}><Cell text={fieldText(f, 'after')} strong={f.changed} /></td>
                </tr>
              ))}
              {measurements.map(m => (
                <tr key={`m-${m.key}`} className={m.changed ? 'is-changed' : undefined}>
                  <th scope="row">{m.label}{m.changed ? <span className="sr-only"> (changed)</span> : null}</th>
                  <td data-label={name(from)}><Cell text={measurementText(m.before)} /></td>
                  <td data-label={name(to)}><Cell text={measurementText(m.after)} strong={m.changed} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
