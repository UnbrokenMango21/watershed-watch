// Independent review of workbook/engine.mjs and workbook/io.mjs with invented workbooks.
// Tests marked [finding N] assert what the lab needs and fail on the current code.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { buildImportPlan, parseCell, calendarDateNoon } from '../../../workbook/engine.mjs';
import { rowsFromBuffer, rowsFromCsvText, companionBelowDetection } from '../../../workbook/io.mjs';
import { editCell, sheetColumns } from '../../../web/lib/sheet.mjs';
import { formConfig } from '../../../profile/collector_science.mjs';
import { toCsv } from '../../../web/lib/csvExport.mjs';

const sites = [{ site_id: 'site-fx', site_code: 'FX', workbook_site_id: '9', workbook_name: 'Fixture Run', latitude: 40.8, longitude: -77.8 }];
const base = { fileName: 'fx.xlsx', fileSha256: 'a'.repeat(64), sites, importerUid: 'import:fixture', basis: { nitrate: 'mg-n-l', phosphate: 'mg-p-l' }, now: new Date('2026-12-01T12:00:00Z') };
const H = ['SiteID', 'SiteName', 'Date', 'Temp_C', 'PH', 'Nitrate (mg/L as N)', 'Chloride (mg/L)'];
const day = (d) => new Date(d + 'T00:00:00Z');
const plan = (rows, extra = {}) => buildImportPlan({ ...base, rows: [H, ...rows], ...extra });
const xlsx = async (fill) => { const wb = new ExcelJS.Workbook(); fill(wb); return Buffer.from(await wb.xlsx.writeBuffer()); };

test('zero, blank, text zero and numbers stored as text', () => {
  const p = plan([['9', 'Fixture Run', day('2025-06-02'), '0', 0, ' 0.40 ', '1,200']]);
  assert.deepEqual(p.errors, []);
  const m = Object.fromEntries(p.records[0].measurements.map((x) => [x.parameter_code, x.entered_value]));
  assert.deepEqual(m, { PH: 0, NITRATE_MG_L: 0.4, CHLORIDE_MG_L: 1200 });
  assert.equal(p.records[0].revision.temp_c, 0, 'text "0" water temperature is a measured 0');
  const blank = plan([['9', 'Fixture Run', day('2025-06-03'), null, '', null, 3]]);
  assert.deepEqual(blank.records[0].measurements.map((x) => x.parameter_code), ['CHLORIDE_MG_L']);
  assert.equal(blank.records[0].revision.temp_c, null);
});

test('[finding 4] "ND" in a lab column is read as a blank cell, losing the non-detect', () => {
  // The lab spreadsheet (web/lib/sheet.mjs) treats ND as below detection; the importer treats it as no data.
  assert.equal(parseCell('ND').state, 'below_detection', `ND parsed as ${parseCell('ND').state}`);
});

test('below-detection variants on the main sheet: recognised, or the row is refused, never silently dropped', () => {
  for (const cell of ['BDL', 'bdl', '<DL', '<MDL', 'below detection limit']) {
    const p = plan([['9', 'Fixture Run', day('2025-06-04'), 10, 7, cell, 3]]);
    assert.deepEqual(p.errors, [], cell);
    assert.equal(p.records[0].belowDetection[0].qualifier, cell);
    assert.match(p.records[0].revision.field_notes_original, /Below detection limit: Nitrate/);
  }
  for (const cell of ['<0.05', '< DL', '<LOD', 'n.d.', 'U', '0.05U']) assert.match(plan([['9', 'Fixture Run', day('2025-06-04'), 10, 7, cell, 3]]).errors.join(' '), /is not a number/, cell);
});

test('[finding 5] a companion sheet that writes "<0.05" or "ND" loses the qualifier without a word', async () => {
  const buffer = await xlsx((wb) => {
    const s = wb.addWorksheet('9');
    s.addRow(['Date', 'Nitrate (mg/L as N)', 'Chloride (mg/L)']);
    s.addRow([day('2025-06-05'), '<0.05', 'ND']);
  });
  const map = await companionBelowDetection({ buffer, fileName: 'fx.xlsx', sites });
  const found = map.get('site-fx|2025-06-05');
  assert.deepEqual([...(found?.keys() ?? [])].sort(), ['CHLORIDE_MG_L', 'NITRATE_MG_L'], 'companion qualifiers that the main sheet would refuse are dropped');
});

test('[finding 5b] a companion row whose date is text is skipped, so its BDL never reaches the visit', async () => {
  const buffer = await xlsx((wb) => {
    const s = wb.addWorksheet('9');
    s.addRow(['Date', 'Nitrate (mg/L as N)']);
    s.addRow(['2025-06-06', 'BDL']);
  });
  const map = await companionBelowDetection({ buffer, fileName: 'fx.xlsx', sites });
  assert.ok(map.get('site-fx|2025-06-06')?.has('NITRATE_MG_L'), 'the main sheet accepts ISO text dates, the companion does not');
});

test('companion BDL fills a blank, a separate companion file wins over own sheets, and a value beside a BDL only warns', async () => {
  const own = await xlsx((wb) => {
    wb.addWorksheet('Main').addRow(H);
    const s = wb.addWorksheet('9'); s.addRow(['Date', 'Nitrate (mg/L as N)', 'Chloride (mg/L)']); s.addRow([day('2025-06-07'), 'BDL', 'BDL']);
  });
  const companion = await xlsx((wb) => { const s = wb.addWorksheet('9'); s.addRow(['Date', 'Nitrate (mg/L as N)']); s.addRow([day('2025-06-07'), '<DL']); });
  const map = await companionBelowDetection({ buffer: own, fileName: 'fx.xlsx', companion, companionName: 'bdl.xlsx', sites });
  assert.equal(map.get('site-fx|2025-06-07').get('NITRATE_MG_L').qualifier, '<DL');
  assert.equal(map.get('site-fx|2025-06-07').get('NITRATE_MG_L').file, 'bdl.xlsx');
  assert.equal(map.get('site-fx|2025-06-07').get('CHLORIDE_MG_L').file, 'fx.xlsx');
  const p = plan([['9', 'Fixture Run', day('2025-06-07'), 10, 7, null, 4.2]], { belowDetection: map });
  assert.deepEqual(p.errors, []);
  assert.match(p.warnings.join(' '), /Chloride is 4.2 here but below detection on a companion sheet/);
  assert.ok(p.records.length === 1 && p.records[0].measurements.some((m) => m.parameter_code === 'CHLORIDE_MG_L'),
    'reviewer path: the conflicting value is still in the plan that apply writes');
  assert.doesNotMatch(p.records[0].revision.field_notes_original, /Chloride/, 'and the stored record carries no trace of the companion BDL');
});

test('a formula with no cached result is refused', async () => {
  const buffer = await xlsx((wb) => { const s = wb.addWorksheet('S'); s.addRow(H); s.addRow(['9', 'Fixture Run', day('2025-06-08'), 10, { formula: 'B1*0' }, 1, 2]); });
  await assert.rejects(rowsFromBuffer(buffer, 'fx.xlsx'), /recalculate formulas/);
});

test('[finding 2] a filled-down (shared) formula with no cached result imports as a blank', async () => {
  const buffer = await xlsx((wb) => {
    const s = wb.addWorksheet('S'); s.addRow(H);
    s.addRow(['9', 'Fixture Run', day('2025-06-09'), 10, 7, 1, { formula: 'F2*2', shareType: 'shared', ref: 'G2:G3', result: 2 }]);
    s.addRow(['9', 'Fixture Run', day('2025-06-10'), 10, 7, 1.5, { sharedFormula: 'G2' }]);
  });
  await assert.rejects(rowsFromBuffer(buffer, 'fx.xlsx'), /recalculate formulas/, 'the second chloride cell has no value and must not become an empty result');
});

test('cached formula results, rich text and hyperlinks read as their values', async () => {
  const buffer = await xlsx((wb) => {
    const s = wb.addWorksheet('S'); s.addRow(H);
    s.addRow([{ richText: [{ text: '9' }] }, { text: 'Fixture Run', hyperlink: 'https://example.org' }, { formula: 'DATE(2025,6,11)', result: day('2025-06-11') }, { formula: '5*2', result: 10 }, 7, { formula: '1', result: 1 }, 3]);
  });
  const { rows } = await rowsFromBuffer(buffer, 'fx.xlsx');
  const p = plan(rows.slice(1));
  assert.deepEqual(p.errors, []);
  assert.equal(p.records[0].measurements.find((m) => m.parameter_code === 'NITRATE_MG_L').entered_value, 1);
});

/** Writes the workbook, then sets every cached formula value to 0 in the sheet XML, exactly as Excel stores it. */
async function cachedZero(fill, formula = /(<f[^>]*(?:\/>|>[^<]*<\/f>))<v>[^<]*<\/v>/g) {
  const zip = await JSZip.loadAsync(await xlsx(fill));
  const path = 'xl/worksheets/sheet1.xml';
  zip.file(path, (await zip.file(path).async('string')).replace(formula, '$1<v>0</v>'));
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('[finding 2b] a formula whose cached result is 0 is read as no result (ExcelJS drops falsy results)', async () => {
  // Plain formula = 0: the whole file is refused with "recalculate formulas" although Excel saved the value.
  const plain = await cachedZero((wb) => { const s = wb.addWorksheet('S'); s.addRow(H); s.addRow(['9', 'Fixture Run', day('2025-06-20'), 10, 7, { formula: 'E2*0', result: 5 }, 2]); });
  const read = await rowsFromBuffer(plain, 'fx.xlsx').catch((e) => e);
  assert.ok(!(read instanceof Error), 'a saved 0 from a formula must import: ' + read.message);
});

test('[finding 2c] a filled-down formula whose cached result is 0 becomes a blank cell, so a measured 0 is lost', async () => {
  const shared = await cachedZero((wb) => {
    const s = wb.addWorksheet('S'); s.addRow(H);
    s.addRow(['9', 'Fixture Run', day('2025-06-21'), 10, 7, 1, { formula: 'F2*0', shareType: 'shared', ref: 'G2:G3', result: 5 }]);
    s.addRow(['9', 'Fixture Run', day('2025-06-22'), 10, 7, 0, { sharedFormula: 'G2', result: 5 }]);
  }, /(<f t="shared" si="0"\/>)<v>[^<]*<\/v>/g); // only the filled-down cell evaluates to 0
  const read = await rowsFromBuffer(shared, 'fx.xlsx').catch((e) => e);
  if (read instanceof Error) return; // refusing the file is safe
  assert.equal(read.rows[2][6], 0, `row 3 chloride read as ${JSON.stringify(read.rows[2][6])} instead of the cached 0`);
});

test('dates: serials and US text are refused; ISO text, DST days and visits near midnight keep the calendar day', () => {
  assert.match(plan([['9', 'Fixture Run', 45814, 10, 7, 1, 2]]).errors.join(), /number, not a date/);
  assert.match(plan([['9', 'Fixture Run', '6/12/2025', 10, 7, 1, 2]]).errors.join(), /could not be read/);
  const late = plan([['9', 'Fixture Run', new Date('2025-07-14T23:50:00Z'), 10, 7, 1, 2]]);
  assert.equal(late.records[0].day, '2025-07-14', 'ExcelJS reads the sheet clock as UTC; 23:50 stays on the 14th');
  assert.equal(late.records[0].revision.time_known, false, 'the time of day is dropped, never shifted');
  assert.equal(calendarDateNoon(day('2025-03-09')).toISOString(), '2025-03-09T16:00:00.000Z');
  assert.equal(calendarDateNoon(day('2025-11-02')).toISOString(), '2025-11-02T17:00:00.000Z');
  assert.equal(plan([['9', 'Fixture Run', '2025-06-13', 10, 7, 1, 2]]).records[0].day, '2025-06-13');
});

test('duplicate site and day in one sheet blocks both the plan and the day guard key', () => {
  const p = plan([['9', 'Fixture Run', day('2025-06-14'), 10, 7, 1, 2], ['9', 'fixture  run', '2025-06-14', 11, 7, 1, 2]]);
  assert.match(p.errors.join(), /Duplicate reading/);
  assert.equal(p.records.length, 0);
});

test('large, negative and non-finite numbers', () => {
  assert.match(plan([['9', 'Fixture Run', day('2025-06-15'), 10, 7, -0.2, 2]]).errors.join(), /negative/);
  const huge = plan([['9', 'Fixture Run', day('2025-06-16'), 10, 7, 1e300, 2]]);
  assert.deepEqual(huge.errors, [], 'a huge value passes the importer; range checks belong to validation');
  assert.equal(parseCell('1e400').state, 'invalid');
  assert.equal(parseCell(Number.NaN).state, 'invalid');
});

test('[finding 10] a site name typed with a different Unicode form is refused as a different site', () => {
  const u = [{ ...sites[0], workbook_name: 'Bäck Run' }];
  const nfd = 'Ba\u0308ck Run';
  const p = buildImportPlan({ ...base, sites: u, rows: [H, ['9', nfd, day('2025-06-17'), 10, 7, 1, 2]] });
  assert.deepEqual(p.errors, [], 'the same visible name in NFD form');
});

test('[finding 11] a CSV exported by the lab spreadsheet does not read back when visits have a time', () => {
  // Sheet.tsx exports the Date column as the text "2026-08-20T10:15" in CSV; the importer accepts only yyyy-mm-dd text.
  const titles = ['SiteID', 'SiteName', 'Date', 'Temp_C', 'PH'];
  const csv = toCsv([{ SiteID: '9', SiteName: 'Fixture Run', Date: '2025-06-18T10:15', Temp_C: 11.2, PH: 7.1 }], titles, { bom: true });
  const rows = rowsFromCsvText(csv);
  const p = buildImportPlan({ ...base, fileName: 'fx.csv', rows: rows.filter((r) => r.some((c) => c != null)) });
  assert.deepEqual(p.errors, []);
});

test('the sheet and the importer agree on what counts as below detection', () => {
  const no3 = sheetColumns(formConfig).find((c) => c.key === 'NITRATE_MG_L');
  const s = { fields: {}, readings: {} };
  const disagreements = ['ND', 'nd', '<0.05', '<LOD', 'BDL', '<DL', '<MDL', 'below detection limit', 'NA', '-'].filter((text) => {
    const sheetBelow = /below-detection/i.test(editCell(s, no3, text).error ?? '');
    const importBelow = parseCell(text).state === 'below_detection';
    return sheetBelow !== importBelow;
  });
  assert.deepEqual(disagreements, [], 'texts the two paths classify differently');
});
