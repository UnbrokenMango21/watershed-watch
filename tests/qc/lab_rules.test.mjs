import test from 'node:test';
import assert from 'node:assert/strict';
import { labDays, overdue, placePaste, readResult, sampleRows } from '../../web/lib/lab.mjs';

test('a result cell is a number, a below-detection mark or a question, never a guess', () => {
  assert.deepEqual(readResult(' 1,204.5 '), { state: 'measured', value: 1204.5 });
  assert.deepEqual(readResult('-2'), { state: 'measured', value: -2 });
  assert.deepEqual(readResult('0'), { state: 'measured', value: 0 });
  assert.deepEqual(readResult('<0.05'), { state: 'not-detected', mark: '<0.05' });
  assert.deepEqual(readResult('nd'), { state: 'not-detected', mark: 'nd' });
  assert.equal(readResult('').state, 'empty');
  for (const text of ['trace', '3.2 mg', 'n/a', '1.2.3', '5?']) assert.equal(readResult(text).state, 'problem', text);
});

test('a pasted run list finds its own bottles, whatever the order', () => {
  const labels = ['LS1-20260801-1', 'Tape 7', 'Tape 8'];
  const placed = placePaste('Sample\tNO3\tCl\ntape7\t1.1\t9\nLS1-20260801-1\t2.2\t8\nTape 99\t5\t5\nTAPE 7\t3\t3\n', labels);
  assert.equal(placed.byLabel, true);
  assert.deepEqual(placed.cells, [{ r: 1, c: 0, text: '1.1' }, { r: 1, c: 1, text: '9' }, { r: 0, c: 0, text: '2.2' }, { r: 0, c: 1, text: '8' }]);
  assert.deepEqual(placed.unmatched, ['Tape 99']);
  assert.deepEqual(placed.repeated, ['TAPE 7']);
});

test('without labels a block goes to the cursor and stops at the edges', () => {
  assert.deepEqual(placePaste('1\t2\n3\t4\n5\t6', ['a', 'b', 'c'], { r: 1, c: 1 }, 2).cells, [{ r: 1, c: 1, text: '1' }, { r: 2, c: 1, text: '3' }]);
});

test('days in the lab and lateness', () => {
  const day = 86400_000;
  assert.equal(labDays({ received_at: null }), null);
  assert.equal(labDays({ received_at: 0, closed_at: null }, 3.5 * day), 3);
  assert.equal(labDays({ received_at: 0, closed_at: 2 * day }, 9 * day), 2);
  assert.equal(overdue({ open: true, due_on: '2026-12-25' }, '2026-12-26'), true);
  assert.equal(overdue({ open: false, due_on: '2026-12-25' }, '2026-12-26'), false);
});

test('an export keeps samples without results, and a mark never becomes a number', () => {
  const names = { siteName: () => 'Creek', personName: (id) => id ?? '', parameterName: (c) => c, unitName: (u) => u, eastern: () => '' };
  const base = { code: 'A', kind: 'SAMPLE', status: 'RECEIVED', outstanding: ['PH'] };
  const rows = sampleRows([{ ...base, results: [] }, { ...base, code: 'B', results: [{ parameter_code: 'NITRATE_MG_L', replicate: 1, outcome: 'NOT_DETECTED', mark: '<0.05', entered_unit_code: 'mg-n-l' }] }], names);
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[1].result, rows[1].reported_as], [null, '<0.05']);
  assert.deepEqual(Object.keys(rows[0]), Object.keys(rows[1]), 'every row has the same columns');
});

test('replicates sit together, with a difference only between numbers in one unit', async () => {
  const { resultsByMeasurement } = await import('../../web/lib/lab.mjs');
  const r = (parameter_code, replicate, entered_value, extra = {}) => ({ parameter_code, replicate, outcome: 'MEASURED', entered_value, entered_unit_code: 'mg-l', ...extra });
  const [chloride, sulfate, nitrate] = resultsByMeasurement([
    r('CHLORIDE_MG_L', 2, 4.3), r('CHLORIDE_MG_L', 1, 4.1), r('SULFATE_MG_L', 1, 5), r('SULFATE_MG_L', 2, null, { outcome: 'NOT_DETECTED' }),
    r('NITRATE_MG_L', 1, 5), r('NITRATE_MG_L', 2, 1.1, { entered_unit_code: 'mg-n-l' })]);
  assert.deepEqual([chloride.results.map((x) => x.replicate), chloride.spread], [[1, 2], 0.2]);
  assert.equal(sulfate.spread, null, 'one number has nothing to differ from');
  assert.equal(nitrate.spread, null, 'two units are never subtracted');
});
