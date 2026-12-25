import type { SiteDoc, SubmissionDoc } from './types';

export type VisitState = 'approved' | 'waiting' | 'correction' | 'rejected';
export interface CalendarVisit { submissionId: string; state: VisitState; day: number }
export interface CalendarRow {
  siteId: string;
  name: string;
  code: string | null;
  test: boolean;
  cells: CalendarVisit[][];
  visits: number;
  undated: number;
  lastVisitDay: number | null;
  weeksSinceLast: number | null;
}
export interface VisitCalendar {
  year: number;
  weeks: number;
  currentWeek: number | null;
  months: Array<{ month: number; label: string; week: number }>;
  rows: CalendarRow[];
  firstWeekStart: number;
}
export function easternDayNumber(value: unknown): number | null;
export function firstWeekStart(year: number): number;
export function weekCount(year: number): number;
export function weekIndex(dayNumber: number, year: number): number;
export function visitState(status: string | null | undefined): VisitState | null;
export function isTestSite(site: Partial<SiteDoc> | null | undefined): boolean;
export function isOverdue(row: Pick<CalendarRow, 'test' | 'lastVisitDay' | 'weeksSinceLast'>, weeks: number): boolean;
export function calendarYears(submissions: Array<Partial<SubmissionDoc>>): number[];
export function buildVisitCalendar(
  submissions: Array<Partial<SubmissionDoc>>,
  sites: Array<Partial<SiteDoc> & { site_id: string }>,
  options: { year: number; today?: Date | number },
): VisitCalendar;
