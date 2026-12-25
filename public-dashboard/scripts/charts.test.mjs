import test from 'node:test';
import assert from 'node:assert/strict';
import { segments, timeFigure, distributionFigure, qualifiedText } from '../lib/charts/figure.ts';
import { optionFor } from '../components/dashboard/chart-options.ts';
import { GAP_DAYS } from '../components/dashboard/chart-data.ts';

const DAY = 86_400_000;
const start = Date.UTC(2026, 4, 1, 14);
const point = (id, days, value, qualifier) => ({ observationId: id, observedAt: new Date(start + days * DAY).toISOString(), t: start + days * DAY, value, ...(qualifier ? { qualifier } : {}) });
const size = { width: 800, height: 400 };
const phosphate = optionFor('phosphate');

test('lines break at gaps longer than GAP_DAYS and at a qualified reading', () => {
  assert.equal(GAP_DAYS, 21);
  const ids = (list) => segments(list).map((segment) => segment.map((p) => p.observationId));
  assert.deepEqual(ids([point('a', 0, 1), point('b', 21, 2), point('c', 43, 3)]), [['a', 'b'], ['c']], '21 days joins, 22 days does not');
  assert.deepEqual(ids([point('a', 0, 1), point('b', 7, 2, '<'), point('c', 14, 3), point('d', 21, 4)]), [['a'], ['c', 'd']], 'a qualified reading is left out and breaks the line');
});

test('a qualified reading is a hollow mark under the value axis, never drawn at its value or counted in the scale', () => {
  const series = [{ siteId: 's1', name: 'Site one', slot: 0, points: [point('a', 0, 0.02), point('b', 7, 999, '<'), point('c', 14, 0.04), point('d', 21, 0.03)] }];
  const figure = timeFigure({ series, option: phosphate, scale: 'linear' }, size);
  const marks = figure.nodes.filter((node) => node.kind === 'mark');
  const hollow = marks.filter((node) => node.hollow);
  assert.equal(marks.length, 4);
  assert.equal(hollow.length, 1, 'exactly the qualified reading is hollow');
  const solidLowest = Math.max(...marks.filter((node) => !node.hollow).map((node) => node.y));
  assert.ok(hollow[0].y > solidLowest, 'the hollow mark sits below every value');
  const ticks = figure.nodes.filter((node) => node.kind === 'text' && node.style === 'tick' && node.anchor === 'end').map((node) => Number(node.text));
  assert.ok(Math.max(...ticks) < 1, 'the value 999 behind the qualifier does not stretch the axis');
  const lines = figure.nodes.filter((node) => node.kind === 'path' && node.style === 'series');
  assert.equal(lines.length, 1, 'only c to d is joined: a qualified reading breaks the line');
  assert.ok(!lines[0].d.includes(String(hollow[0].x)), 'no line runs through the qualified reading');
  assert.deepEqual(figure.points.map((p) => p.id), ['a', 'b', 'c', 'd'], 'arrow keys reach every reading in date order');
  assert.deepEqual(figure.points[1].values, [qualifiedText('<')]);
  assert.ok(figure.notes.some((note) => /qualifier/.test(note) && /No value is substituted/.test(note)));
});

test('without qualified readings the time figure has no hollow marks and no qualifier note', () => {
  const series = [{ siteId: 's1', name: 'Site one', slot: 0, points: [point('a', 0, 1), point('b', 7, 2)] }];
  const figure = timeFigure({ series, option: phosphate, scale: 'linear' }, size);
  assert.ok(!figure.nodes.some((node) => node.kind === 'mark' && node.hollow));
  assert.ok(!figure.notes.some((note) => /qualifier/.test(note)));
  assert.ok(figure.nodes.some((node) => node.kind === 'text' && node.text === 'Phosphate (mg/L as P)'), 'the axis title carries the unit and basis');
});

test('when every reading is qualified nothing is drawn at a value and a note says why', () => {
  const figure = timeFigure({ series: [{ siteId: 's1', name: 'Site one', slot: 0, points: [point('a', 0, 1, '<')] }], option: phosphate, scale: 'linear' }, size);
  assert.equal(figure.nodes.length, 0);
  assert.match(figure.notes.join(' '), /qualifier/);
});

test('site comparison rows show n and the readings left out of the median', () => {
  const rows = [
    { siteId: 's1', name: 'Site one', slot: 0, points: [point('a', 0, 1), point('b', 7, 2), point('c', 14, 3, '<')], excluded: 1 },
    { siteId: 's2', name: 'Site two', slot: 1, points: [point('d', 0, 5), point('e', 7, 6)] },
    { siteId: 's3', name: 'Site three', slot: 2, points: [point('f', 0, 5, '<')] },
  ];
  const figure = distributionFigure({ rows, option: phosphate, scale: 'linear' }, size);
  const texts = figure.nodes.filter((node) => node.kind === 'text').map((node) => node.text);
  assert.ok(texts.includes('n = 2, 1 not in median'));
  assert.ok(texts.includes('n = 2'));
  assert.ok(!texts.includes('Site three'), 'a site with only qualified readings has no row and no median');
  assert.equal(figure.points.length, 4, 'qualified readings are not drawn as values');
  assert.ok(figure.notes.some((note) => /not in median|left out of the box and the median/.test(note)));
});

test('month ticks sit at New York midnight and carry New York month names', async () => {
  const { dateTicks, easternMidnight, easternWall } = await import('../lib/charts/scales.ts');
  // Midnight on the first of each month in New York: 05:00 UTC in winter, 04:00 UTC in summer.
  assert.equal(easternMidnight(2026, 0, 1), Date.parse('2026-01-01T05:00:00Z'));
  assert.equal(easternMidnight(2026, 6, 1), Date.parse('2026-07-01T04:00:00Z'));
  assert.equal(easternMidnight(2026, 10, 1), Date.parse('2026-11-01T04:00:00Z'), 'EDT still holds at midnight on the day clocks fall back');
  assert.equal(easternMidnight(2026, 2, 8), Date.parse('2026-03-08T05:00:00Z'), 'EST still holds at midnight on the day clocks spring forward');
  assert.equal(easternWall(Date.parse('2026-11-10T15:00:00Z')) - easternWall(Date.parse('2026-10-20T14:00:00Z')), 21 * 86_400_000);
  const ticks = dateTicks(Date.parse('2026-09-20T12:00:00Z'), Date.parse('2027-02-10T12:00:00Z'), 12);
  assert.deepEqual(ticks.map((t) => new Date(t.t).toISOString()), ['2026-10-01T04:00:00.000Z', '2026-11-01T04:00:00.000Z', '2026-12-01T05:00:00.000Z', '2027-01-01T05:00:00.000Z', '2027-02-01T05:00:00.000Z']);
  assert.deepEqual(ticks.map((t) => t.label), ['Oct 2026', 'Nov', 'Dec', 'Jan 2027', 'Feb']);
  // A visit at 22:00 EST on Jan 31 sits before the Feb tick, as its New York date says.
  assert.ok(Date.parse('2027-02-01T03:00:00Z') < ticks[4].t);
  // Short records get day ticks at New York midnight.
  const days = dateTicks(Date.parse('2026-11-01T12:00:00Z'), Date.parse('2026-11-05T12:00:00Z'), 10);
  assert.deepEqual(days.map((t) => t.label), ['Nov 2, 2026', 'Nov 3', 'Nov 4', 'Nov 5']);
  assert.equal(new Date(days[0].t).toISOString(), '2026-11-02T05:00:00.000Z');
});

test('pairs leave out a visit where either reading is qualified, and count it', async () => {
  const { pairedPoints, excludedPairs } = await import('../components/dashboard/chart-data.ts');
  const m = (parameter, value, qualifier) => ({ parameter, value, unit: 'u', observedAt: '', ...(qualifier ? { qualifier } : {}) });
  const r = (id, measurements) => ({ observationId: id, siteId: 's', observedAt: '2026-05-01T15:00:00Z', measurements });
  const records = [
    r('both', { discharge: m('discharge', 0.4), nitrate: m('nitrate', 0.5) }),
    r('y-below', { discharge: m('discharge', 0.4), nitrate: m('nitrate', 0.1, '<') }),
    r('x-above', { discharge: m('discharge', 9, '>'), nitrate: m('nitrate', 0.5) }),
    r('blank', { discharge: m('discharge', 0.3, '  '), nitrate: m('nitrate', 0.2) }),
    r('one-only', { discharge: m('discharge', 0.3) }),
  ];
  assert.deepEqual(pairedPoints(records, 'discharge', 'nitrate').map((p) => p.observationId), ['both', 'blank']);
  assert.equal(excludedPairs(records, 'discharge', 'nitrate'), 2);
});

test('a zero on a log axis breaks the line, and the line resumes after it', () => {
  const t0 = Date.UTC(2026, 5, 1, 14), DAY = 86_400_000;
  const pts = [0.5, 0.6, 0, 0.7, 0.8].map((value, i) => ({ observationId: `p${i}`, observedAt: new Date(t0 + i * DAY).toISOString(), t: t0 + i * DAY, value }));
  const fig = timeFigure({ series: [{ siteId: 'x1', name: 'One', slot: 0, points: pts }], option: { ...optionFor('discharge'), join: true }, scale: 'log' }, { width: 800, height: 400 });
  assert.equal(fig.nodes.filter((n) => n.kind === 'path' && n.style === 'series').length, 2);
  assert.equal(fig.points.length, 4);
  const linear = timeFigure({ series: [{ siteId: 'x1', name: 'One', slot: 0, points: pts }], option: { ...optionFor('discharge'), join: true }, scale: 'linear' }, { width: 800, height: 400 });
  assert.equal(linear.nodes.filter((n) => n.kind === 'path' && n.style === 'series').length, 1, 'on a linear axis the zero is drawn and joined');
});
