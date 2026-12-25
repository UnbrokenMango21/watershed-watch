import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { datasetColumns, datasetFiles, datasetWorkbook, describeSelection, selectDataset, LONG_HEADERS, WIDE_HEADERS, SITE_HEADERS, longCsv, wideCsv, readme, citation, SAMPLE_TIME_ZONE } from '../lib/downloads/dataset.ts';
import { isoDay } from '../components/dashboard/network-data.ts';
import { zip } from '../lib/downloads/zip.ts';

// Invented fixture data. Extra fields stand in for private workflow data that must never reach a download.
const PRIVATE = { collector_user_id: 'uid-SECRET-1', reviewer_email: 'reviewer@secret.invalid', notes: 'PRIVATE NOTE', source_revision_id: 'rev-SECRET-9', private_site_label: 'Back pasture SECRET' };
const sites = [
  { id: 'site-b', code: 'TST-02', name: 'Test Run "B", lower', county: 'Centre County', watershed: 'Test Creek', siteType: 'TypeSECRET', longitude: -77.5, latitude: 40.8, ...PRIVATE },
  { id: 'site-a', code: 'TST-01', name: '=Formula Site', longitude: -77.6, latitude: 40.9, ...PRIVATE },
];
const m = (parameter, value, observedAt, extra = {}) => ({ parameter, value, unit: 'x', observedAt, ...extra });
const at1 = '2026-06-01T03:30:00.000Z'; // 23:30 on May 31 in Pennsylvania
const at2 = '2026-06-10T15:00:00.000Z';
const records = [
  { observationId: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef', siteId: 'site-a', observedAt: at1, ...PRIVATE,
    measurements: { nitrate: m('nitrate', 0.512, at1), phosphate: m('phosphate', 0.01, at1, { qualifier: '<', ...PRIVATE }), waterTemperature: m('waterTemperature', 0, at1) } },
  { observationId: 'fedcba9876543210fedcba9876543210.fedcba9876543210fedcba987654321', siteId: 'site-b', observedAt: at2,
    measurements: { ph: m('ph', 7.25, at2), discharge: m('discharge', 1.2345678, at2) } },
];
const dataset = { sites, records };
const at = new Date('2026-12-18T14:05:09.000Z');

/** RFC 4180 reader: quoted fields, doubled quotes, CRLF rows. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += c;
  }
  assert.equal(field, '', 'the file ends with a line break');
  const [headers, ...body] = rows;
  return { headers, rows: body.map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i]]))) };
}

test('column names are stable: existing columns keep their place and new ones are at the end', () => {
  assert.deepEqual([...LONG_HEADERS], ['visit_id', 'site_code', 'site_name', 'sample_date', 'parameter', 'value', 'unit', 'reporting_basis', 'qualifier', 'public_observation_id']);
  assert.deepEqual(WIDE_HEADERS.slice(0, 4), ['visit_id', 'site_code', 'site_name', 'sample_date']);
  assert.deepEqual(WIDE_HEADERS.slice(4, 4 + datasetColumns.length), datasetColumns.map((c) => c.column));
  assert.deepEqual(WIDE_HEADERS.slice(-2), ['qualifiers', 'public_observation_id']);
  assert.deepEqual([...SITE_HEADERS], ['site_code', 'site_name', 'watershed', 'county', 'latitude', 'longitude', 'visits']);
  assert.ok(datasetColumns.every((c) => /^[a-z0-9_]+$/.test(c.column)), 'column names are plain snake case');
});

test('every exported file holds only public fields, never private workflow data', () => {
  const files = datasetFiles(dataset, at);
  assert.deepEqual(files.map((f) => f.name), ['README.txt', 'measurements_long.csv', 'visits_wide.csv', 'sites.csv', 'data_dictionary.csv']);
  const expected = { 'measurements_long.csv': [...LONG_HEADERS], 'visits_wide.csv': [...WIDE_HEADERS], 'sites.csv': [...SITE_HEADERS] };
  for (const file of files) {
    for (const [key, value] of Object.entries(PRIVATE)) {
      assert.ok(!file.content.includes(value), `${file.name} leaks ${key}`);
      assert.ok(!file.content.includes(key), `${file.name} names private field ${key}`);
    }
    assert.ok(!file.content.includes('SECRET'), `${file.name} leaks unpublished data`);
    if (expected[file.name]) assert.deepEqual(parseCsv(file.content).headers, expected[file.name], `${file.name} has exactly the public columns`);
  }
  const dictionary = parseCsv(files.find((f) => f.name === 'data_dictionary.csv').content).rows.map((r) => r.column);
  for (const header of new Set([...LONG_HEADERS, ...WIDE_HEADERS, ...SITE_HEADERS])) assert.ok(dictionary.includes(header), `data dictionary describes ${header}`);
});

test('the long file round-trips: every published value, unit, basis, qualifier, date and revision id comes back', () => {
  const { rows } = parseCsv(longCsv(dataset));
  const expected = records.flatMap((record) => datasetColumns.filter((c) => record.measurements[c.parameter]).map((c) => ({ record, c, measurement: record.measurements[c.parameter] })));
  assert.equal(rows.length, expected.length, 'one row per published measurement, none invented');
  for (const { record, c, measurement } of expected) {
    const row = rows.find((r) => r.public_observation_id === record.observationId && r.parameter === c.code);
    assert.ok(row, `${c.code} for ${record.observationId}`);
    assert.equal(Number(row.value), measurement.value, 'value is exactly as published');
    assert.equal(row.unit, c.unit);
    assert.equal(row.reporting_basis, c.basis);
    assert.equal(row.qualifier, measurement.qualifier ?? '');
    assert.equal(row.sample_date, isoDay(record.observedAt));
    assert.match(row.sample_date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(row.site_code, sites.find((s) => s.id === record.siteId).code);
  }
  assert.equal(rows.find((r) => r.parameter === 'water_temperature').value, '0', 'zero stays a reading');
  assert.equal(rows.find((r) => r.parameter === 'nitrate').sample_date, '2026-05-31', 'dates are Pennsylvania calendar dates, not UTC');
  assert.equal(rows.find((r) => r.site_code === 'TST-01').site_name, "'=Formula Site", 'text a spreadsheet could run stays text');
  assert.equal(rows.find((r) => r.site_code === 'TST-02').site_name, 'Test Run "B", lower', 'quotes and commas survive');
});

test('the wide file leaves a qualified value empty and names it, and keeps every other value', () => {
  const { rows } = parseCsv(wideCsv(dataset));
  assert.equal(rows.length, 2);
  const a = rows.find((r) => r.site_code === 'TST-01');
  assert.equal(a.phosphate_mg_l_as_p, '', 'a qualified value is never left where a spreadsheet would average it');
  assert.equal(a.qualifiers, 'phosphate_mg_l_as_p <');
  assert.equal(a.nitrate_mg_l_as_n, '0.512');
  assert.equal(a.water_temperature_c, '0');
  assert.equal(a.dissolved_oxygen_mg_l, '', 'not measured is empty, never zero');
  const b = rows.find((r) => r.site_code === 'TST-02');
  assert.equal(b.discharge_m3_s, '1.2345678', 'values are not rounded');
  assert.equal(b.public_observation_id, records[1].observationId);
  assert.equal(b.qualifiers, '');
});

test('the README states source, status, units, qualifiers, revisions, time zone, download time and citation', () => {
  const text = readme(dataset, at);
  assert.ok(!text.includes('\n') || text.split('\n').every((line, i, all) => i === all.length - 1 || line.endsWith('\r')), 'Windows line endings');
  for (const phrase of ['Approved and published records only', 'independent reviewer', 'Downloaded   2026-12-18T14:05:09Z (UTC)', 'https://watershedwatch.app/dashboard',
    SAMPLE_TIME_ZONE, 'public_observation_id', 'Qualified    1 measurement with a qualifier', 'No value is substituted', citation(at), 'No data licence has been chosen yet']) {
    assert.ok(text.includes(phrase), phrase);
  }
  for (const c of datasetColumns) assert.ok(text.includes(c.column), `units list ${c.column}`);
  assert.ok(text.includes('nitrate_mg_l_as_n') && /nitrate_mg_l_as_n\s+mg\/L as N/.test(text));
});

test('the ZIP holds each file byte for byte', () => {
  const files = datasetFiles(dataset, at);
  const bytes = zip(files, at), view = new DataView(bytes.buffer), decoder = new TextDecoder();
  let offset = 0;
  const found = [];
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true), nameLength = view.getUint16(offset + 26, true), extra = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const content = decoder.decode(bytes.subarray(offset + 30 + nameLength + extra, offset + 30 + nameLength + extra + size));
    found.push({ name, content });
    offset += 30 + nameLength + extra + size;
  }
  assert.deepEqual(found, files);
});

test('a selection keeps only what was asked for and changes no value', () => {
  assert.deepEqual(selectDataset(dataset, {}), dataset);
  const one = selectDataset(dataset, { siteIds: ['site-a'] });
  assert.deepEqual([one.sites.length, one.records.length], [1, 1]);
  // 23:30 on May 31 in Pennsylvania is June 1 in UTC. The visitor means the Pennsylvania day.
  assert.equal(selectDataset(dataset, { from: '2026-05-31', to: '2026-05-31' }).records.length, 1);
  assert.equal(selectDataset(dataset, { from: '2026-06-01', to: '2026-06-09' }).records.length, 0);
  assert.equal(selectDataset(dataset, { from: '2026-06-10' }).records[0], records[1]);
  const nitrate = selectDataset(dataset, { parameters: ['nitrate'] });
  assert.deepEqual(nitrate.records.map((r) => r.measurements), [{ nitrate: records[0].measurements.nitrate }], 'a visit without the measurement is left out');
  assert.equal(describeSelection(dataset, {}), null);
  assert.equal(describeSelection(dataset, { siteIds: ['site-b'], from: '2026-06-01', parameters: ['ph'] }), 'sites TST-02; sample dates 2026-06-01 to the latest visit; measurements ph');
  assert.ok(readme(one, at, 'sites TST-01').includes('Part of the public record: sites TST-01'));
});

test('the Excel workbook opens in another reader with the same values as the CSV files', async () => {
  const ExcelJS = createRequire(new URL('../../package.json', import.meta.url))('exceljs');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(datasetWorkbook(dataset, at));
  assert.deepEqual(book.worksheets.map((s) => s.name), ['Visits', 'Measurements', 'Sites', 'Data dictionary', 'Read me']);
  const table = (name) => { const s = book.getWorksheet(name), heads = s.getRow(1).values.slice(1); return Array.from({ length: s.rowCount - 1 }, (_, i) => Object.fromEntries(heads.map((h, c) => [h, s.getRow(i + 2).getCell(c + 1).value]))); };
  const long = table('Measurements'), wide = table('Visits');
  assert.equal(long.length, parseCsv(longCsv(dataset)).rows.length);
  assert.strictEqual(long.find((r) => r.parameter === 'nitrate').value, 0.512, 'numbers are numbers');
  const a = wide.find((r) => r.site_code === 'TST-01');
  assert.strictEqual(a.water_temperature_c, 0, 'zero stays a reading');
  assert.equal(a.phosphate_mg_l_as_p, null, 'a qualified value stays out');
  assert.equal(a.dissolved_oxygen_mg_l, null, 'not measured is empty, never zero');
  assert.equal(a.sample_date, '2026-05-31');
  assert.ok(book.worksheets.every((s) => { let formula = false; s.eachRow((row) => row.eachCell((c) => { formula ||= Boolean(c.formula); })); return !formula; }), 'nothing is a formula');
  assert.ok(!JSON.stringify(book.worksheets.map((s) => s.getSheetValues())).includes('SECRET'), 'no private field');
});
