import test from 'node:test';
import assert from 'node:assert/strict';
import { aboutGallons, filledSquares, flowSpan, flowVisits, guessDays, largestFlow, nearestVisit, shortDate, squareScale, temperatureAxes, temperaturePairs, timelinePositions } from '../lib/site/homeReadings.ts';

// Invented values. None of these are measurements.
const point = (day, value, hour = '16') => ({ observationId: `id-${day}-${hour}`, observedAt: `${day}T${hour}:00:00.000Z`, value });

test('flow visits join temperature by observation, keep gaps and sort by date', () => {
  const visits = flowVisits([point('2030-05-02', 0.4), point('2030-03-01', 1.2), point('2030-06-01', 0.02)], [point('2030-03-01', 7.5)]);
  assert.deepEqual(visits.map((v) => [v.flow, v.temperature]), [[1.2, 7.5], [0.4, null], [0.02, null]]);
  assert.equal(largestFlow(visits), 0);
  assert.equal(flowSpan(visits), '3 times between March and June 2030');
  assert.equal(flowSpan(visits.slice(0, 1)), 'once in March 2030');
  assert.equal(flowSpan([visits[0], { ...visits[1], at: '2031-01-05T17:00:00.000Z' }]), 'twice between March 2030 and January 2031');
  const positions = timelinePositions(visits);
  assert.deepEqual([positions[0], positions[2]], [0, 1]);
  assert.equal(nearestVisit(positions, 0.7), 1);
  assert.equal(nearestVisit(positions, 2), 2);
  assert.deepEqual(timelinePositions(visits.slice(0, 1)), [0.5]);
});

test('spoken gallons and dates stay honest at every size', () => {
  assert.deepEqual(aboutGallons(0), { amount: 'less than 1', unit: 'gallon' });
  assert.deepEqual(aboutGallons(0.004), { amount: 'about 1', unit: 'gallon' });
  assert.deepEqual(aboutGallons(0.1), { amount: 'about 26', unit: 'gallons' });
  assert.deepEqual(aboutGallons(1), { amount: 'about 260', unit: 'gallons' });
  assert.deepEqual(aboutGallons(20), { amount: 'about 5,300', unit: 'gallons' });
  // Late evening in Pennsylvania is already the next day in UTC.
  assert.equal(shortDate('2030-03-02T02:00:00.000Z', ['2030-06-01T16:00:00.000Z']), 'March 1');
  assert.equal(shortDate('2030-03-02T16:00:00.000Z', ['2031-06-01T16:00:00.000Z']), 'March 2, 2030');
});

test('the square grid always fits its largest reading', () => {
  for (const maximum of [0, 0.004, 0.57, 1.29, 1.35, 1.351, 2.7, 9, 140, 5000]) {
    const { size, count } = squareScale(maximum);
    assert.ok(count >= 1 && count <= 135, String(maximum));
    assert.ok(filledSquares(maximum, size) <= count, String(maximum));
  }
  assert.deepEqual(squareScale(1.29), { size: 0.01, count: 129 });
  assert.deepEqual(squareScale(1.351), { size: 0.02, count: 68 });
});

test('comparison days need one reading at each site and leave out days on hold', () => {
  const first = [point('2025-09-05', 1), point('2030-04-01', 10), point('2030-04-08', 12), point('2030-04-15', 9), point('2030-04-15', 9.5, '18'), point('2030-05-01', 14)];
  const second = [point('2025-09-05', 2), point('2030-04-01', 11.5), point('2030-04-08', 11), point('2030-04-15', 8), point('2030-06-01', 15)];
  const pairs = temperaturePairs(first, second);
  assert.deepEqual(pairs.map((p) => p.day), ['2030-04-01', '2030-04-08']);
  assert.deepEqual(guessDays(pairs).map((p) => p.day), ['2030-04-08', '2030-04-01']);
  assert.deepEqual(guessDays([{ day: '2030-04-01', at: '', first: 10, second: 10.04 }]), []);
});

test('chart axes cover every reading', () => {
  for (const pairs of [
    [{ day: '2030-04-01', at: '', first: 10, second: 10 }],
    [{ day: '2030-03-11', at: '', first: 8.7, second: 27.5 }, { day: '2030-08-29', at: '', first: 16, second: 20 }],
    [{ day: '2029-11-30', at: '', first: -0.2, second: 3 }, { day: '2031-02-28', at: '', first: 31, second: 20 }],
  ]) {
    const axes = temperatureAxes(pairs);
    assert.ok(axes.ticks.length >= 2 && axes.ticks.length <= 8 && axes.ticks.every((t) => t.x >= 0 && t.x <= 1));
    for (const p of pairs) for (const share of [axes.x(p.day), axes.y(p.first), axes.y(p.second)]) assert.ok(share >= 0 && share <= 1);
  }
});
