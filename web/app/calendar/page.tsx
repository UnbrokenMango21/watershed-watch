'use client';

/**
 * /calendar: the sampling calendar. One row per site and one column per week, so the team can see
 * gaps in coverage and plan visits. Reviewer-only and read-only: AuthGate admits an active
 * QC_REVIEWER or ADMIN, and the submission reads are the same client reads firebase/firestore.rules
 * already allow that role. Only submission documents are read, never revisions or measurements.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import AuthGate, { useSession } from '@/components/AuthGate';
import { Notice } from '@/components/ui';
import { fetchVisitCalendarData } from '@/lib/data';
import { formatEasternDate } from '@/lib/format';
import { buildVisitCalendar, calendarYears, isOverdue, type CalendarVisit, type VisitState } from '@/lib/visitCalendar.mjs';
import type { SiteDoc, SubmissionDoc } from '@/lib/types';
import '@/components/review-context.css';

const STATE_LABEL: Record<VisitState, string> = {
  approved: 'Approved',
  waiting: 'Waiting for review',
  correction: 'Returned for a correction',
  rejected: 'Rejected',
};
const LEGEND: VisitState[] = ['approved', 'waiting', 'correction', 'rejected'];
const DAY = 86_400_000;
const FLAG_KEY = 'ww-calendar-flag-weeks';
const FLAG_WEEKS = [2, 4, 6, 8, 12];
const utcDate = (day: number) => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function sinceText(weeks: number | null, lastDay: number | null): string {
  if (lastDay == null) return 'No visits yet';
  if (weeks == null) return utcDate(lastDay);
  if (weeks === 0) return 'This week';
  if (weeks === 1) return '1 week ago';
  return `${weeks} weeks ago`;
}

function Dot({ visit }: { visit: CalendarVisit }) {
  const label = `${STATE_LABEL[visit.state]}, collected ${utcDate(visit.day)}`;
  return (
    <a className="cal-dot" data-state={visit.state} href={`/review/${encodeURIComponent(visit.submissionId)}`} aria-label={label} title={label} />
  );
}

function CalendarWorkspace() {
  const { role } = useSession();
  const reviewer = role === 'QC_REVIEWER' || role === 'ADMIN';
  const [data, setData] = useState<{ submissions: SubmissionDoc[]; sites: SiteDoc[]; truncated: boolean } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [year, setYear] = useState<number | null>(null);
  const [today] = useState(() => new Date());
  // The lab decides how often a site is due, so nothing is flagged until someone chooses an interval.
  const [flagWeeks, setFlagWeeks] = useState(0);
  useEffect(() => { try { const kept = Number(localStorage.getItem(FLAG_KEY)); if (FLAG_WEEKS.includes(kept)) setFlagWeeks(kept); } catch { /* storage is optional */ } }, []);
  const chooseFlag = (weeks: number) => { setFlagWeeks(weeks); try { localStorage.setItem(FLAG_KEY, String(weeks)); } catch { /* storage is optional */ } };

  const load = useCallback(async () => {
    setState('loading');
    try {
      setData(await fetchVisitCalendarData());
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);
  useEffect(() => { if (reviewer) void load(); }, [reviewer, load]);

  const years = useMemo(() => {
    const found = data ? calendarYears(data.submissions) : [];
    const thisYear = today.getFullYear();
    return [...new Set([thisYear, ...found])].sort((a, b) => b - a);
  }, [data, today]);
  const shownYear = year ?? (years.includes(today.getFullYear()) ? today.getFullYear() : years[0]) ?? today.getFullYear();
  const calendar = useMemo(() => (data ? buildVisitCalendar(data.submissions, data.sites, { year: shownYear, today }) : null), [data, shownYear, today]);

  if (!reviewer) {
    return <main className="record-inner"><h1>Supervisor access needed</h1><p>Only a supervisor or admin can open the sampling calendar. Ask an admin to change your role on the People page.</p><a href="/">Back to the workspace</a></main>;
  }

  const monthStarts = new Set(calendar?.months.map(m => m.week) ?? []);
  const visitsThisYear = calendar?.rows.reduce((sum, row) => sum + row.visits, 0) ?? 0;
  const overdue = calendar?.rows.filter(row => isOverdue(row, flagWeeks)) ?? [];
  const undated = calendar?.rows.reduce((sum, row) => sum + row.undated, 0) ?? 0;

  return (
    <main className="record-inner" style={{ maxWidth: 'none', overflow: 'auto' }}>
      <p><a href="/review">Back to review</a></p>
      <h1>Sampling calendar</h1>
      <p className="muted" style={{ maxWidth: '72ch' }}>
        Every site by week, so gaps show up before they grow. Each dot is one visit; select it to open the record.
      </p>

      {state === 'loading' ? <p className="empty-inline" role="status">Loading visits…</p> : null}
      {state === 'error' ? (
        <>
          <Notice kind="error" role="alert">The calendar could not be loaded. Check your connection and try again. If it fails again, ask an admin to check your role.</Notice>
          <p><button type="button" className="btn" onClick={() => void load()}>Try again</button></p>
        </>
      ) : null}

      {state === 'ready' && calendar ? (
        <>
          {data?.truncated ? <Notice kind="warning">Only the first 20,000 submissions were read. Visits beyond that are not shown.</Notice> : null}
          <div className="cal-toolbar">
            <div className="cal-years" role="group" aria-label="Year">
              {years.map(y => (
                <button key={y} type="button" aria-pressed={y === shownYear} onClick={() => setYear(y)}>{y}</button>
              ))}
            </div>
            <label className="cal-flag">Flag sites after
              <select value={flagWeeks} onChange={e => chooseFlag(Number(e.target.value))}>
                <option value={0}>Off</option>
                {FLAG_WEEKS.map(w => <option key={w} value={w}>{w} weeks</option>)}
              </select>
            </label>
            <ul className="cal-legend" aria-label="Visit states">
              {LEGEND.map(s => (
                <li key={s}><span className="cal-dot" data-state={s} aria-hidden="true" />{STATE_LABEL[s]}</li>
              ))}
            </ul>
          </div>
          {flagWeeks ? <p className="cal-due" role="status">{overdue.length ? `${overdue.length} site${overdue.length === 1 ? '' : 's'} with no visit in the last ${flagWeeks} weeks: ${overdue.map(row => row.name).join(', ')}.` : `Every site has a visit in the last ${flagWeeks} weeks.`}</p> : null}
          <div className="cal-scroll">
            <table className="cal-grid">
              <caption className="sr-only">{`Visits per site and week in ${shownYear}. ${visitsThisYear} visits.`}</caption>
              <colgroup>
                <col style={{ width: 'clamp(180px, 16vw, 280px)' }} />
                {Array.from({ length: calendar.weeks }, (_, i) => <col key={i} />)}
                <col style={{ width: 'clamp(110px, 9vw, 150px)' }} />
              </colgroup>
              <thead>
                <tr className="cal-month-row">
                  <th scope="col" className="cal-site">Site</th>
                  {Array.from({ length: calendar.weeks }, (_, i) => {
                    const month = calendar.months.find(m => m.week === i);
                    const start = calendar.firstWeekStart + i * 7 * DAY;
                    return (
                      <th key={i} scope="col" className={monthStarts.has(i) ? 'cal-month-start' : undefined}>
                        {month ? <span aria-hidden="true">{month.label}</span> : null}
                        <span className="sr-only">{`Week of ${utcDate(start)}`}</span>
                      </th>
                    );
                  })}
                  <th scope="col" className="cal-last">Last visit</th>
                </tr>
              </thead>
              <tbody>
                {calendar.rows.map(row => (
                  <tr key={row.siteId}>
                    <th scope="row" className="cal-site">
                      <a href={`/review/sites/${encodeURIComponent(row.siteId)}`}>{row.name}</a>
                      <span className="cal-site-sub">
                        {[row.code, row.test ? 'Test site' : null, `${row.visits} visit${row.visits === 1 ? '' : 's'} in ${shownYear}`].filter(Boolean).join(' · ')}
                      </span>
                    </th>
                    {row.cells.map((visits, i) => {
                      const classes = ['cal-week'];
                      if (monthStarts.has(i)) classes.push('cal-month-start');
                      if (calendar.currentWeek === i) classes.push('is-now');
                      else if (calendar.currentWeek != null && i > calendar.currentWeek) classes.push('is-future');
                      return (
                        <td key={i} className={classes.join(' ')}>
                          {visits.length ? <span className="cal-visits">{visits.map(v => <Dot key={v.submissionId} visit={v} />)}</span> : null}
                        </td>
                      );
                    })}
                    <td className="cal-last" data-due={isOverdue(row, flagWeeks) || undefined}>{sinceText(row.weeksSinceLast, row.lastVisitDay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cal-note">
            {`${visitsThisYear} visit${visitsThisYear === 1 ? '' : 's'} in ${shownYear}. Weeks start on Monday; dates are Eastern time. Today is ${formatEasternDate(today)}.`}
            {undated ? ` ${undated} visit${undated === 1 ? ' has' : 's have'} no collection date and ${undated === 1 ? 'is' : 'are'} not placed.` : ''}
          </p>
        </>
      ) : null}
    </main>
  );
}

export default function CalendarPage() {
  return <AuthGate area="review"><CalendarWorkspace /></AuthGate>;
}
