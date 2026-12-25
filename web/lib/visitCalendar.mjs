// Pure shaping for the sampling calendar: one row per site, one column per week, so the team can
// see gaps in coverage. Weeks start on Monday and dates are read in America/New_York, the time zone
// every other date in the console uses. No Firebase imports (tests/qc/visit_calendar.test.mjs).

const DAY = 86_400_000;
const easternDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

function dateNumber(value) {
  if (value == null) return null;
  const date = typeof value?.toDate === 'function' ? value.toDate() : value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.valueOf();
}

/** The Eastern calendar date of an instant as a UTC-midnight number, so day arithmetic is exact. */
export function easternDayNumber(value) {
  const ms = dateNumber(value);
  if (ms == null) return null;
  const [y, m, d] = easternDay.format(new Date(ms)).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Monday on or before 1 January of `year`, as a UTC-midnight number. */
export function firstWeekStart(year) {
  const jan1 = Date.UTC(year, 0, 1);
  const weekday = (new Date(jan1).getUTCDay() + 6) % 7; // Monday = 0
  return jan1 - weekday * DAY;
}

export function weekCount(year) {
  return Math.floor((Date.UTC(year, 11, 31) - firstWeekStart(year)) / DAY / 7) + 1;
}

export function weekIndex(dayNumber, year) {
  return Math.floor((dayNumber - firstWeekStart(year)) / DAY / 7);
}

const STATUS_GROUP = {
  APPROVED: 'approved', PUBLISHING: 'approved', PUBLISHED: 'approved', PUBLISH_FAILED: 'approved',
  SUBMITTED: 'waiting', VALIDATING: 'waiting', PENDING_REVIEW: 'waiting', RESUBMITTED: 'waiting',
  NEEDS_CORRECTION: 'correction',
  REJECTED: 'rejected',
};

/** The calendar's four visit states. Drafts are not visits yet and are left out. */
export function visitState(status) {
  return STATUS_GROUP[status] ?? null;
}

const TEST_CODE = /^(TEST|SYN)/i;
export function isTestSite(site) {
  return TEST_CODE.test(String(site?.site_code ?? '')) || TEST_CODE.test(String(site?.site_id ?? ''));
}

function siteLabel(site, siteId) {
  return site?.site_name_display ?? site?.site_name_public ?? site?.site_code ?? siteId;
}

/** True when a real site has gone at least `weeks` full weeks without a visit, or has never had one. Off when `weeks` is 0. */
export function isOverdue(row, weeks) {
  return weeks > 0 && !row.test && (row.lastVisitDay == null || (row.weeksSinceLast != null && row.weeksSinceLast >= weeks));
}

/** Calendar years that have at least one dated visit, newest first. */
export function calendarYears(submissions) {
  const years = new Set();
  for (const submission of submissions ?? []) {
    if (!visitState(submission?.status)) continue;
    const day = easternDayNumber(submission.latest_collected_at);
    if (day != null) years.add(new Date(day).getUTCFullYear());
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * Rows for one calendar year. Active non-test catalog sites always get a row, so a site nobody
 * visited shows as an empty row rather than disappearing; any other site appears when it has a
 * visit that year. `today` sets the "weeks since last visit" figure and marks future weeks.
 *
 * @param {any[]} submissions submission documents (no subcollections needed)
 * @param {any[]} sites siteCatalog documents
 * @param {{ year: number, today?: Date | number }} options
 */
export function buildVisitCalendar(submissions, sites, { year, today = new Date() }) {
  const catalog = new Map((sites ?? []).map(site => [site.site_id, site]));
  const weeks = weekCount(year);
  const todayDay = easternDayNumber(today);
  // The latest visit per site across every year, so "last visit" is right whichever year is shown.
  const lastVisit = new Map();
  for (const submission of submissions ?? []) {
    if (!visitState(submission?.status) || !submission.site_id) continue;
    const day = easternDayNumber(submission.latest_collected_at);
    if (day != null && (!lastVisit.has(submission.site_id) || day > lastVisit.get(submission.site_id))) lastVisit.set(submission.site_id, day);
  }
  const rows = new Map();
  const ensure = (siteId) => {
    if (!rows.has(siteId)) {
      const site = catalog.get(siteId) ?? null;
      rows.set(siteId, {
        siteId,
        name: siteLabel(site, siteId),
        code: site?.site_code ?? null,
        test: isTestSite(site ?? { site_id: siteId }),
        cells: Array.from({ length: weeks }, () => []),
        visits: 0,
        undated: 0,
        lastVisitDay: lastVisit.get(siteId) ?? null,
      });
    }
    return rows.get(siteId);
  };
  for (const site of sites ?? []) {
    if (site?.active !== false && !isTestSite(site)) ensure(site.site_id);
  }
  for (const submission of submissions ?? []) {
    const state = visitState(submission?.status);
    if (!state || !submission.site_id) continue;
    const day = easternDayNumber(submission.latest_collected_at);
    if (day == null) {
      ensure(submission.site_id).undated += 1;
      continue;
    }
    if (new Date(day).getUTCFullYear() !== year) continue;
    const row = ensure(submission.site_id);
    row.cells[weekIndex(day, year)].push({ submissionId: submission.submission_id, state, day });
    row.visits += 1;
  }
  const currentWeek = todayDay != null && new Date(todayDay).getUTCFullYear() === year ? weekIndex(todayDay, year) : null;
  const list = [...rows.values()].map(row => ({
    ...row,
    weeksSinceLast: row.lastVisitDay != null && todayDay != null && todayDay >= row.lastVisitDay
      ? Math.floor((todayDay - row.lastVisitDay) / DAY / 7)
      : null,
  }));
  list.sort((a, b) => Number(a.test) - Number(b.test) || String(a.name).localeCompare(String(b.name), 'en', { numeric: true }));
  const months = Array.from({ length: 12 }, (_, month) => ({
    month,
    label: new Date(Date.UTC(year, month, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
    week: weekIndex(Date.UTC(year, month, 1), year),
  }));
  return { year, weeks, currentWeek, months, rows: list, firstWeekStart: firstWeekStart(year) };
}
