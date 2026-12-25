import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { datasetWorkbook } from '../../public-dashboard/lib/downloads/dataset.ts';

// The public Excel download, opened by an independent reader. Invented fixture; the extra fields stand in for private data.
const at = '2026-06-01T03:30:00.000Z'; // 23:30 on May 31 in Pennsylvania
const m = (parameter, value, extra = {}) => ({ parameter, value, unit: 'x', observedAt: at, ...extra });
const dataset = {
  sites: [{ id: 'a', code: 'TST-01', name: '=Formula Site', longitude: -77.6, latitude: 40.9, private_site_label: 'SECRET' }],
  records: [{ observationId: '0'.repeat(64), siteId: 'a', observedAt: at, collector_user_id: 'SECRET',
    measurements: { nitrate: m('nitrate', 0.512), phosphate: m('phosphate', 0.01, { qualifier: '<', notes: 'SECRET' }), waterTemperature: m('waterTemperature', 0) } }],
};

test('the public Excel workbook opens in another reader with the published values', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(datasetWorkbook(dataset, new Date('2026-12-18T14:05:09.000Z')));
  assert.deepEqual(book.worksheets.map((s) => s.name), ['Visits', 'Measurements', 'Sites', 'Data dictionary', 'Read me']);
  const table = (name) => {
    const s = book.getWorksheet(name), heads = s.getRow(1).values.slice(1);
    return Array.from({ length: s.rowCount - 1 }, (_, i) => Object.fromEntries(heads.map((h, c) => [h, s.getRow(i + 2).getCell(c + 1).value])));
  };
  const long = table('Measurements'), [visit] = table('Visits');
  assert.equal(long.length, 3);
  assert.strictEqual(long.find((r) => r.parameter === 'nitrate').value, 0.512, 'numbers are numbers');
  assert.strictEqual(visit.water_temperature_c, 0, 'zero stays a reading');
  assert.equal(visit.phosphate_mg_l_as_p, null, 'a qualified value stays out of the visits sheet');
  assert.equal(visit.dissolved_oxygen_mg_l, null, 'not measured is empty, never zero');
  assert.equal(visit.sample_date, '2026-05-31');
  for (const sheet of book.worksheets) sheet.eachRow((row) => row.eachCell((cell) => assert.ok(!cell.formula, 'nothing is a formula')));
  assert.ok(!JSON.stringify(book.worksheets.map((s) => s.getSheetValues())).includes('SECRET'), 'no private field');
});
