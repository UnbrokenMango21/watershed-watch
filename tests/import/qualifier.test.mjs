import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resultMark } from '../../workbook/qualifier.mjs';

test('the lab spreadsheet and the workbook imports read result marks from one definition', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../../web/lib/qualifier.mjs'), read('../../workbook/qualifier.mjs'));
});

test('result marks: no-data marks, below-detection marks kept for their text, and everything else', () => {
  for (const t of ['', '  ', 'NA', 'n/a', 'N.A.', 'no data', '-', '--']) assert.equal(resultMark(t), 'missing', t);
  for (const t of ['BDL', 'bdl', 'ND', 'nd', '<DL', '< DL', '<MDL', '<LOD', '<LOQ', '<RL', '<0.05', '< 0.05', '<.5', '<0.05 mg/L', 'below detection limit', 'Below  detection'])
    assert.equal(resultMark(t), 'below_detection', t);
  for (const t of ['0', '7.2', 'n.d.', 'non-detect', 'U', '0.05U', '<abc', '<', 'trace', '>100']) assert.equal(resultMark(t), null, t);
});
