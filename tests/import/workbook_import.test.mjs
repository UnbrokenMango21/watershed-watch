import assert from 'node:assert/strict';
import test from 'node:test';
import { buildImportPlan, calendarDateNoon, mapColumns } from '../../scripts/lib/workbookImport.mjs';

// Test fixture only: an invented site and values, never real lab data.
const sites = [{ site_id: 'site-fixture-01', site_code: 'FX-01', workbook_site_id: '9', workbook_name: 'Fixture Run', latitude: 40.8, longitude: -77.9 }];
const header = ['SiteID', 'SiteName', 'Review Status', 'Latitude', 'Longitude', 'Date', 'Weather Condition', 'Temp (F)', 'Temp_C', 'PH', 'Nitrate (mg/L)', 'Phosphate (mg/L)'];
const base = { fileName: 'fixture.xlsx', fileSha256: 'f'.repeat(64), sites, importerUid: 'uid-fixture', basis: { nitrate: 'mg-no3-l', phosphate: 'mg-po4-l' }, now: new Date('2026-11-30T12:00:00Z') };

test('maps a clean row to a 0.2.0 submission with converted lab values and provenance', () => {
  const plan = buildImportPlan({ ...base, rows: [header, [9, 'Fixture Run', 'approved', 40.8, -77.9, new Date('2025-03-11T00:00:00Z'), 'Sunny', 59, 10.5, 7.4, 1.0, 'BDL']] });
  assert.deepEqual(plan.errors, []);
  const r = plan.records[0];
  assert.equal(r.submission.schema_version, '0.2.0');
  assert.equal(r.revision.temp_c, 10.5);
  assert.equal(r.revision.weather_condition, 'Clear');
  assert.equal(r.revision.time_known, false);
  assert.match(r.revision.field_notes_original, /air temperature: 59 °F/);
  assert.match(r.revision.field_notes_original, /Below detection limit: Phosphate/);
  const no3 = r.measurements.find((m) => m.parameter_code === 'NITRATE_MG_L');
  assert.equal(no3.entered_value, 1.0);
  assert.ok(Math.abs(no3.value - 14 / 62) < 1e-12);
  assert.equal(no3.analysis_stage, 'LAB');
  assert.equal(r.measurements.some((m) => m.parameter_code === 'PHOSPHATE_MG_L'), false);
});

test('blocks the whole import on an unknown site, a mismatched name or an unknown column', () => {
  assert.match(buildImportPlan({ ...base, rows: [header, [7, 'Fixture Run', 'approved', 40.8, -77.9, new Date('2025-03-11'), 'Sunny', 59, 10, 7, 1, 1]] }).errors[0], /not in the site catalog/);
  assert.match(buildImportPlan({ ...base, rows: [header, [9, 'Fixture Rn', 'approved', 40.8, -77.9, new Date('2025-03-11'), 'Sunny', 59, 10, 7, 1, 1]] }).errors[0], /does not match/);
  assert.match(mapColumns([...header, 'Mystery']).errors[0], /not recognized/);
  const plan = buildImportPlan({ ...base, rows: [header, [9, 'Fixture Run', 'approved', 40.8, -77.9, new Date('2025-03-11'), 'Sunny', 59, 'abc', 7, 1, 1]] });
  assert.equal(plan.records.length, 0);
});

test('uses row coordinates and rejects ones far from the site', () => {
  const ok = buildImportPlan({ ...base, rows: [header, [9, 'Fixture Run', 'approved', 40.8001, -77.9001, new Date('2025-03-11'), 'Sunny', 59, 10, 7, 1, 1]] });
  assert.equal(ok.records[0].revision.latitude, 40.8001);
  const far = buildImportPlan({ ...base, rows: [header, [9, 'Fixture Run', 'approved', 40.81, -77.9, new Date('2025-03-11'), 'Sunny', 59, 10, 7, 1, 1]] });
  assert.match(far.errors[0], /m from catalog site/);
  const east = buildImportPlan({ ...base, rows: [header, [9, 'Fixture Run', 'approved', 40.8, 77.9, new Date('2025-03-11'), 'Sunny', 59, 10, 7, 1, 1]] });
  assert.match(east.errors[0], /positive/);
});

test('refuses to guess the nitrate and phosphate basis', () => {
  const plan = buildImportPlan({ ...base, basis: {}, rows: [header] });
  assert.match(plan.errors[0], /basis/);
});

test('stores a date without time at noon Eastern', () => {
  assert.equal(calendarDateNoon(new Date('2025-02-25T00:00:00Z')).toISOString(), '2025-02-25T17:00:00.000Z');
  assert.equal(calendarDateNoon(new Date('2025-07-01T00:00:00Z')).toISOString(), '2025-07-01T16:00:00.000Z');
});

test('combined sediment header, missing markers and date-only laboratory provenance', () => {
  const plan = buildImportPlan({...base, rows:[[...header,'Sediment (mg/L)'],[9,'Fixture Run','approved',40.8,-77.9,'2025-03-11','Foggy/No Sun',50,null,'-','n.a.','No data',0]]});
  assert.deepEqual(plan.errors,[]);
  const [m] = plan.records[0].measurements;
  assert.equal(m.parameter_code,'SEDIMENT_MG_L');
  assert.equal(m.value,0);
  assert.equal(m.analyzed_at,null);
  assert.equal(plan.records[0].revision.time_known,false);
});

test('staged modern drafts preserve missing values, air in Fahrenheit, day precision and provenance',()=>{
  const source=[9,'Fixture Run','approved',null,null,new Date('2025-03-11'),'SunNY',59,0,7.4,'-','BDL',0];
  const stage=row=>buildImportPlan({...base,staging:true,rows:[[...header,'Sediment (mg/L)'],row]});
  const [r]=stage(source).records;
  assert.equal(r.revision.schema_version,'0.3.0');
  assert.equal(r.revision.temp_c,0);
  assert.equal(r.revision.air_temp_c,15);
  assert.equal(r.revision.air_temp_entered_unit,'F');
  assert.equal(r.revision.weather_condition,'Sunny/Clear');
  assert.equal(r.revision.gps_accuracy_m,null);
  assert.equal(r.revision.latitude,null);
  assert.equal(r.revision.time_known,false);
  assert.equal(r.revision.method_name,null);
  assert.equal(r.measurements.length,2);
  assert.equal(r.measurements[1].value,0);
  assert.equal(r.measurements[1].method_name,null);
  assert.equal(r.measurements[1].analyzed_at,null);
  const partial=source.slice();partial[3]=40.8;
  assert.match(stage(partial).errors[0],/both latitude/);
  assert.match(stage([...source,6]).errors[0],/beyond the header/);
});

test('CSV handles quoted multiline comments and rejects a shifted column or unclosed quote',async()=>{
  const {rowsFromCsvText}=await import('../../workbook/io.mjs');
  assert.deepEqual(rowsFromCsvText('\uFEFFSite,Comment,pH\r\n1,"quote ""one"",\nnext",0\r\n'),[['Site','Comment','pH'],['1','quote "one",\nnext','0']]);
  assert.throws(()=>rowsFromCsvText('1,"Run,7'),/Unclosed/);
  assert.throws(()=>rowsFromCsvText('1,"Run"x,7'),/Unexpected/);
});
