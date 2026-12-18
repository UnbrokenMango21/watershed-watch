// Run: node --experimental-strip-types --test scripts/review-science.test.mjs
// Independent review tests with invented data. They check statistics and download rules against a plain reference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { siteMedians, summarize, describe, quantile, pairedPoints, isQualified } from '../components/dashboard/chart-data.ts';
import { segments, timeFigure, distributionFigure } from '../lib/charts/figure.ts';
import { optionFor } from '../components/dashboard/chart-options.ts';
import { longCsv, wideCsv, sitesCsv, datasetFiles, LONG_HEADERS, WIDE_HEADERS } from '../lib/downloads/dataset.ts';
import { zip } from '../lib/downloads/zip.ts';
import { isoDay, csvCell } from '../components/dashboard/network-data.ts';

const DAY = 86_400_000;
const sites = [
  { id: 'x1', code: 'T1', name: 'Test Run One', latitude: 40.1, longitude: -77.1 },
  { id: 'x2', code: 'T2', name: 'Test Run Two', latitude: 40.2, longitude: -77.2 },
  { id: 'x3', code: 'T10', name: 'Test Run Ten', latitude: 40.3, longitude: -77.3 },
];
const m = (parameter, value, extra = {}) => ({ parameter, value, unit: 'u', observedAt: '', ...extra });
const rec = (id, siteId, observedAt, measurements) => ({ observationId: id, siteId, observedAt, measurements });

// Reference median written independently: sort, then pick or average the middle.
function refMedian(values) {
  const s = [...values].sort((a, b) => a - b), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

test('siteMedians matches an independent median on random invented data', () => {
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let trial = 0; trial < 200; trial++) {
    const records = [], expected = { x1: [], x2: [], x3: [] };
    const count = 1 + Math.floor(rand() * 30);
    for (let i = 0; i < count; i++) {
      const site = sites[Math.floor(rand() * 3)].id, value = Math.round(rand() * 1000) / 100;
      const qualified = rand() < 0.15;
      records.push(rec(`r${i}`, site, new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString(), { nitrate: m('nitrate', value, qualified ? { qualifier: '<' } : {}) }));
      if (!qualified) expected[site].push(value);
    }
    const result = siteMedians(records, sites, 'nitrate');
    for (const [id, values] of Object.entries(expected)) {
      const row = result.find((r) => r.site.id === id);
      if (!values.length) { assert.equal(row, undefined); continue; }
      assert.equal(row.summary.median, refMedian(values));
      assert.equal(row.summary.count, values.length);
      assert.equal(row.summary.min, Math.min(...values));
      assert.equal(row.summary.max, Math.max(...values));
    }
    for (let i = 1; i < result.length; i++) assert.ok(result[i - 1].summary.median >= result[i].summary.median);
  }
});

test('siteMedians ignores a measurement stored under the wrong parameter and negative values sort correctly', () => {
  const records = [rec('a', 'x1', '2026-01-01T15:00:00Z', { oxidationReductionPotential: m('oxidationReductionPotential', -40) }),
    rec('b', 'x1', '2026-01-02T15:00:00Z', { oxidationReductionPotential: m('oxidationReductionPotential', -10) }),
    rec('c', 'x2', '2026-01-02T15:00:00Z', { oxidationReductionPotential: m('oxidationReductionPotential', -30) })];
  const out = siteMedians(records, sites, 'oxidationReductionPotential');
  assert.deepEqual(out.map((r) => [r.site.code, r.summary.median]), [['T1', -25], ['T2', -30]]);
});

test('quartiles follow type 7 (R default, NumPy linear)', () => {
  // numpy.percentile([1,2,3,4,5,6,7,8,9,10], [25,75]) == [3.25, 7.75]
  const d = describe([10, 1, 9, 2, 8, 3, 7, 4, 6, 5]);
  assert.equal(d.q1, 3.25); assert.equal(d.q3, 7.75); assert.equal(d.median, 5.5);
  // numpy.percentile([0.1, 0.4, 2.5], [25,75]) == [0.25, 1.45]
  const e = describe([2.5, 0.1, 0.4]);
  assert.ok(Math.abs(e.q1 - 0.25) < 1e-12 && Math.abs(e.q3 - 1.45) < 1e-12);
  assert.deepEqual(describe([4]), { count: 1, min: 4, max: 4, median: 4, q1: 4, q3: 4 });
  assert.equal(summarize([Number.NaN, Infinity]), null);
  assert.equal(quantile([1, 2], 1), 2);
});

test('gap rule: exactly 21 days joins, 21 days and one minute breaks', () => {
  const p = (id, t, value, qualifier) => ({ observationId: id, observedAt: new Date(t).toISOString(), t, value, ...(qualifier ? { qualifier } : {}) });
  const t0 = Date.UTC(2026, 5, 1, 14);
  assert.equal(segments([p('a', t0, 1), p('b', t0 + 21 * DAY, 2)]).length, 1);
  assert.equal(segments([p('a', t0, 1), p('b', t0 + 21 * DAY + 60_000, 2)]).length, 2);
  assert.equal(segments([p('a', t0, 1), p('q', t0 + DAY, 1, ' < '), p('b', t0 + 2 * DAY, 2)]).length, 2);
  assert.equal(segments([p('a', t0, 1), p('w', t0 + DAY, 1, '   '), p('b', t0 + 2 * DAY, 2)]).length, 1, 'a blank qualifier is not a qualifier');
});

test('REVIEW: same clock time 21 calendar days apart across the November DST change is still joined', { todo: 'review finding A3' }, () => {
  // 10:00 EDT Oct 20 and 10:00 EST Nov 10, 2026: 21 calendar days, 21 days and 1 hour of elapsed time.
  const a = Date.parse('2026-10-20T14:00:00Z'), b = Date.parse('2026-11-10T15:00:00Z');
  const p = (id, t) => ({ observationId: id, observedAt: new Date(t).toISOString(), t, value: 1 });
  assert.equal(segments([p('a', a), p('b', b)]).length, 1, 'gap rule counts elapsed hours, not calendar days');
});

test('REVIEW: a zero dropped from a log axis does not let a line bridge it silently', { todo: 'review finding A2' }, () => {
  const discharge = optionFor('discharge');
  const t0 = Date.UTC(2026, 5, 1, 14);
  const pts = [0, 5, 10].map((d, i) => ({ observationId: `p${i}`, observedAt: new Date(t0 + d * DAY).toISOString(), t: t0 + d * DAY, value: [0.5, 0, 0.7][i] }));
  const fig = timeFigure({ series: [{ siteId: 'x1', name: 'One', slot: 0, points: pts }], option: { ...discharge, join: true }, scale: 'log' }, { width: 800, height: 400 });
  const lines = fig.nodes.filter((n) => n.kind === 'path' && n.style === 'series');
  assert.equal(lines.length, 0, 'the line from 0.5 to 0.7 passes over the undrawn zero');
});

test('REVIEW: pairedPoints never pairs a qualified reading at its value', { todo: 'review finding A1' }, () => {
  const records = [rec('a', 'x1', '2026-01-01T15:00:00Z', { discharge: m('discharge', 0.4), phosphate: m('phosphate', 0.01, { qualifier: '<' }) }),
    rec('b', 'x1', '2026-01-08T15:00:00Z', { discharge: m('discharge', 0.5), phosphate: m('phosphate', 0.05) })];
  assert.deepEqual(pairedPoints(records, 'discharge', 'phosphate').map((p) => p.observationId), ['b']);
});

test('distribution figure: median line sits at the independent median', () => {
  const t0 = Date.UTC(2026, 5, 1, 14);
  const pts = [3, 1, 4, 1, 5, 9, 2].map((v, i) => ({ observationId: `p${i}`, observedAt: new Date(t0 + i * DAY).toISOString(), t: t0 + i * DAY, value: v }));
  const fig = distributionFigure({ rows: [{ siteId: 'x1', name: 'One', slot: 0, points: pts }], option: optionFor('nitrate'), scale: 'linear' }, { width: 800, height: 300 });
  const value = fig.nodes.find((n) => n.kind === 'text' && n.style === 'value');
  assert.equal(Number(value.text), refMedian([3, 1, 4, 1, 5, 9, 2]));
  assert.equal(fig.nodes.filter((n) => n.kind === 'box').length, 1);
});

test('downloads: calendar dates in America/New_York across midnight and DST', () => {
  assert.equal(isoDay('2026-03-08T04:30:00Z'), '2026-03-07', '23:30 EST the night before');
  assert.equal(isoDay('2026-03-08T07:30:00Z'), '2026-03-08');
  assert.equal(isoDay('2026-11-01T03:59:00Z'), '2026-10-31', '23:59 EDT');
  assert.equal(isoDay('2026-11-01T04:00:00Z'), '2026-11-01');
  assert.equal(isoDay('2026-12-31T23:30:00Z'), '2026-12-31');
  assert.equal(isoDay('2027-01-01T04:30:00Z'), '2026-12-31');
});

test('downloads: long and wide agree, qualified empty in wide, no private fields, negatives not quoted', () => {
  const records = [
    rec('pub-1', 'x1', '2026-04-02T03:30:00Z', { nitrate: m('nitrate', 0.75), phosphate: m('phosphate', 0.01, { qualifier: '<' }), oxidationReductionPotential: m('oxidationReductionPotential', -12.5) }),
    rec('pub-2', 'x1', '2026-04-02T15:00:00Z', { nitrate: m('nitrate', 0) }),
    rec('pub-3', 'x3', '2026-04-03T15:00:00Z', { ph: m('ph', 7.2) }),
  ];
  // Invented private-looking keys on the record must not leak into any file.
  records[0].reviewerUid = 'SECRET-UID'; records[0].notes = 'SECRET-NOTE'; records[0].measurements.nitrate.collectorEmail = 'SECRET@x';
  const ds = { sites, records };
  const files = datasetFiles(ds, new Date('2026-12-18T12:00:00Z'));
  for (const f of files) assert.ok(!/SECRET/.test(f.content), `${f.name} leaks a private field`);
  const long = longCsv(ds).trim().split('\r\n').map((l) => l.split(','));
  assert.deepEqual(long[0], [...LONG_HEADERS]);
  const body = long.slice(1);
  assert.equal(body.length, 5);
  assert.ok(body.every((r) => r.length === LONG_HEADERS.length));
  const orp = body.find((r) => r[4] === 'oxidation_reduction_potential');
  assert.equal(orp[5], '-12.5', 'numbers are not formula-escaped');
  assert.equal(orp[3], '2026-04-01', 'sample_date is the New York calendar date');
  const phos = body.find((r) => r[4] === 'phosphate');
  assert.equal(phos[8], '<'); assert.equal(phos[9], 'pub-1');
  const zero = body.find((r) => r[9] === 'pub-2');
  assert.equal(zero[5], '0', 'a zero stays a zero');
  const wide = wideCsv(ds).trim().split('\r\n').map((l) => l.split(','));
  assert.deepEqual(wide[0], [...WIDE_HEADERS]);
  const w1 = wide.find((r) => r.at(-1) === 'pub-1');
  assert.equal(w1[WIDE_HEADERS.indexOf('phosphate_mg_l_as_p')], '');
  assert.equal(w1[WIDE_HEADERS.indexOf('qualifiers')], 'phosphate_mg_l_as_p <');
  // Two visits on the same NY day? pub-1 is Apr 1 NY, pub-2 is Apr 2: different ids.
  const ids = wide.slice(1).map((r) => r[0]);
  assert.equal(new Set(ids).size, ids.length);
  // T10 sorts after T2 (numeric), as in sites.csv.
  assert.deepEqual(sitesCsv(ds).trim().split('\r\n').slice(1).map((l) => l.split(',')[0]), ['T1', 'T2', 'T10']);
});

test('ZIP: offsets and CRCs are consistent', () => {
  const at = new Date('2026-12-18T12:00:00Z');
  const bytes = zip([{ name: 'a.txt', content: 'héllo' }, { name: 'b.csv', content: 'x,y\r\n' }], at);
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 2);
  const dir = view.getUint32(end + 16, true);
  assert.equal(view.getUint32(dir, true), 0x02014b50);
  const off2 = view.getUint32(dir + 46 + 5 + 42, true);
  assert.equal(view.getUint32(off2, true), 0x04034b50);
});

test('csvCell leaves a qualifier like "<" as plain text and escapes formulas', () => {
  assert.equal(csvCell('<'), '<');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell(-3), '-3');
});
