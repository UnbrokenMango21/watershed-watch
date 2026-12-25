import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVisitCalendar, calendarYears, easternDayNumber, firstWeekStart, weekCount, weekIndex, visitState, isTestSite } from '../../web/lib/visitCalendar.mjs';

const sub = (id, site, collected, status = 'PUBLISHED') => ({ submission_id: id, site_id: site, status, latest_collected_at: collected });
const sites = [
  { site_id: 'one', site_code: 'WS-01', site_name_display: 'Nelson Run', active: true },
  { site_id: 'two', site_code: 'WS-02', site_name_display: 'Beaver Branch', active: true },
  { site_id: 'quiet', site_code: 'WS-03', site_name_display: 'Quiet Creek', active: true },
  { site_id: 'old', site_code: 'WS-09', site_name_display: 'Retired Spring', active: false },
  { site_id: 'test', site_code: 'TEST-01', site_name_display: 'Emulator Creek', active: true },
];

test('weeks start on Monday and dates are read in Eastern time', () => {
  assert.equal(new Date(firstWeekStart(2026)).toISOString().slice(0, 10), '2025-12-29', '1 Jan 2026 is a Thursday');
  assert.equal(weekCount(2026), 53);
  // 03:30 UTC on 2 March is still 1 March in Pennsylvania.
  assert.equal(new Date(easternDayNumber('2026-03-02T03:30:00Z')).toISOString().slice(0, 10), '2026-03-01');
  assert.equal(weekIndex(Date.UTC(2026, 0, 4), 2026), 0, 'Sunday 4 Jan is still in the first week');
  assert.equal(weekIndex(Date.UTC(2026, 0, 5), 2026), 1);
});

test('visit states group submission statuses and leave drafts out', () => {
  assert.equal(visitState('PUBLISH_FAILED'), 'approved', 'approval stands even when publishing failed');
  assert.equal(visitState('RESUBMITTED'), 'waiting');
  assert.equal(visitState('NEEDS_CORRECTION'), 'correction');
  assert.equal(visitState('REJECTED'), 'rejected');
  assert.equal(visitState('DRAFT'), null);
  assert.equal(isTestSite({ site_code: 'syn-4' }), true);
  assert.equal(isTestSite({ site_code: 'WS-01' }), false);
});

test('calendar rows: active sites always shown, test and inactive sites only when visited, last visit across years', () => {
  const submissions = [
    sub('a', 'one', '2026-01-06T15:00:00Z'),
    sub('b', 'one', '2026-01-07T15:00:00Z', 'PENDING_REVIEW'),
    sub('c', 'two', '2025-11-20T15:00:00Z'),
    sub('d', 'two', '2026-12-01T15:00:00Z', 'DRAFT'),
    sub('e', 'test', '2026-02-02T15:00:00Z', 'NEEDS_CORRECTION'),
    sub('f', 'one', null),
    sub('g', 'one', '2027-02-01T15:00:00Z'),
  ];
  const calendar = buildVisitCalendar(submissions, sites, { year: 2026, today: new Date('2026-03-04T17:00:00Z') });
  assert.deepEqual(calendar.rows.map(r => r.siteId), ['two', 'one', 'quiet', 'test'], 'by name, test sites last, inactive unvisited site hidden');
  const one = calendar.rows.find(r => r.siteId === 'one');
  assert.equal(one.visits, 2);
  assert.equal(one.undated, 1);
  assert.deepEqual(one.cells[1].map(v => v.state), ['approved', 'waiting']);
  assert.equal(new Date(one.lastVisitDay).toISOString().slice(0, 10), '2027-02-01', 'latest visit from any year');
  assert.equal(one.weeksSinceLast, null, 'a last visit after "today" has no weeks-since figure');
  const two = calendar.rows.find(r => r.siteId === 'two');
  assert.equal(two.visits, 0, 'draft in 2026 is not a visit');
  assert.equal(two.weeksSinceLast, 14);
  assert.equal(calendar.rows.find(r => r.siteId === 'quiet').lastVisitDay, null);
  assert.equal(calendar.rows.find(r => r.siteId === 'test').test, true);
  assert.equal(calendar.currentWeek, weekIndex(Date.UTC(2026, 2, 4), 2026));
  assert.equal(calendar.months[2].label, 'Mar');
  assert.deepEqual(calendarYears(submissions), [2027, 2026, 2025]);
});

test('a site is overdue only against an interval someone chose', async () => {
  const { isOverdue } = await import('../../web/lib/visitCalendar.mjs');
  const row = { test: false, lastVisitDay: 1, weeksSinceLast: 4 };
  assert.equal(isOverdue(row, 0), false, 'off until chosen');
  assert.equal(isOverdue(row, 4), true);
  assert.equal(isOverdue(row, 6), false);
  assert.equal(isOverdue({ test: false, lastVisitDay: null, weeksSinceLast: null }, 6), true, 'never visited');
  assert.equal(isOverdue({ test: true, lastVisitDay: null, weeksSinceLast: null }, 6), false, 'test sites never');
  assert.equal(isOverdue({ test: false, lastVisitDay: 5, weeksSinceLast: null }, 6), false, 'a visit dated in the future is not overdue');
});
