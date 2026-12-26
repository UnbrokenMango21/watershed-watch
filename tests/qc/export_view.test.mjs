import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { belowDetection, buildExportRows } from '../../web/lib/csvExport.mjs';
import { aboutLines, cleanFilter, EMPTY_FILTER, narrowRows, visitMatches, wideRows } from '../../web/lib/exportView.mjs';
import { workbook } from '../../web/lib/xlsx/xlsx.ts';

const record = (n, readings, extra = {}) => {
  const at = new Date(Date.UTC(2026, 0, 1 + n, 17));
  const ids = { submission_id: `v${n}`, current_revision_id: `r${n}`, reviewed_revision_id: `r${n}`, site_id: n % 2 ? 'a' : 'b' };
  return { submission: { ...ids, status: 'PUBLISHED', review_decision: 'APPROVE', latest_collected_at: at, ...extra }, site: { site_name_display: ids.site_id }, revisions: [{ revision: { revision_id: `r${n}`, revision_no: 1, collected_at: at, temp_c: 5, temp_entered_value: 5, temp_entered_unit: 'C' }, measurements: Object.entries(readings).map(([parameter_code, value]) => ({ parameter_code, display_name: parameter_code, value, entered_value: value, unit_code: 'mg/L' })) }] };
};

test('one line for each visit keeps a column that the first visit does not have', () => {
  const rows = wideRows(buildExportRows([record(1, { PH: 7 }), record(2, { CHLORIDE_MG_L: 0 })]));
  assert.deepEqual(Object.keys(rows[0]), Object.keys(rows[1]));
  assert.equal(rows[0]['CHLORIDE_MG_L (mg/L)'], null, 'not measured is empty');
  assert.equal(rows[1]['CHLORIDE_MG_L (mg/L)'], 0, 'measured zero is zero');
});

test('sites, Eastern days at both ends, and measurements narrow an export', () => {
  const filter = { ...EMPTY_FILTER, sites: ['a'], from: '2026-01-02', to: '2026-01-04', parameters: ['PH'] };
  const records = [1, 2, 3, 4, 5].map((n) => record(n, { PH: 7, TDS_MG_L: 9 })).filter((r) => visitMatches(r.submission, filter));
  assert.deepEqual(records.map((r) => r.submission.submission_id), ['v1', 'v3']);
  const rows = narrowRows(buildExportRows(records), filter);
  assert.deepEqual(rows.map((r) => [r.submission_id, r.parameter_code]), [['v1', 'PH'], ['v3', 'PH']]);
  // 02:00 UTC on January 5 is still January 4 in the watershed.
  assert.equal(visitMatches({ site_id: 'a', latest_collected_at: new Date('2026-01-05T02:00Z') }, filter), true);
  assert.equal(visitMatches({ site_id: 'a', latest_collected_at: new Date('2026-01-05T06:00Z') }, filter), false);
});

test('not detected survives an export, and the rest of the private notes does not', () => {
  const notes = 'Met the landowner. Below detection limit: Nitrate (<0.05, sheet "2" row 4), Phosphate (ND, lab sample LS1-1). Muddy.';
  assert.equal(belowDetection(notes), 'Nitrate (<0.05, sheet "2" row 4), Phosphate (ND, lab sample LS1-1)');
  assert.equal(belowDetection('Nothing here'), null);
  assert.equal(belowDetection('Nothing here', { SULFATE_MG_L: { mark: 'ND' } }), 'Sulfate (ND)', 'a mark typed in the sheet has no sentence');
  assert.equal(belowDetection(notes, { PHOSPHATE_MG_L: { mark: 'ND' } }), belowDetection(notes), 'one already in the sentence is not repeated');
});

test('stored choices are checked before use', () => {
  assert.deepEqual(cleanFilter({ scope: 'secret', sites: ['a', 4], from: 'yesterday', layout: 'x', format: 'exe' }), { ...EMPTY_FILTER, sites: ['a'] });
  assert.deepEqual(cleanFilter(null), EMPTY_FILTER);
});

test('the file explains itself', () => {
  const text = aboutLines({ filter: { ...EMPTY_FILTER, scope: 'all' }, rows: 2, visits: 1, siteNames: [], parameterNames: [], now: new Date() }).join('\n');
  assert.match(text, /nobody has approved/);
});

test('ten thousand visits become a workbook that Excel can read, within seconds', async () => {
  const ExcelJS = createRequire(import.meta.url)('exceljs');
  const records = Array.from({ length: 10_000 }, (_, n) => record(n % 365, { PH: 7, TDS_MG_L: n, CHLORIDE_MG_L: 1, NITRATE_MG_L: 2 })).map((r, n) => { r.revisions[0].revision.revision_id = r.submission.current_revision_id = r.submission.reviewed_revision_id = 'r' + n; return r; });
  const started = Date.now();
  const rows = wideRows(buildExportRows(records)), columns = Object.keys(rows[0]);
  const file = workbook([{ name: 'Visits', rows: [columns, ...rows.map((r) => columns.map((c) => (typeof r[c] === 'boolean' ? String(r[c]) : r[c])))] }], new Date());
  assert.equal(rows.length, 10_000);
  assert(Date.now() - started < 8000, `took ${Date.now() - started} ms`);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(file));
  assert.equal(book.worksheets[0].rowCount, 10_001);
});

test('the Excel writer is the same one the public site uses', () => {
  for (const name of ['xlsx.ts', 'zip.ts'])
    assert.equal(readFileSync(new URL(`../../web/lib/xlsx/${name}`, import.meta.url), 'utf8'), readFileSync(new URL(`../../public-dashboard/lib/downloads/${name}`, import.meta.url), 'utf8'), name);
});
