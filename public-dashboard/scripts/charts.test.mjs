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
