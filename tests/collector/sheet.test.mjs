import test from 'node:test';
import assert from 'node:assert/strict';
import { formConfig } from '../../profile/collector_science.mjs';
import { canSaveEdit, resolveSheetConflicts, cellKey, cellText, changedKeys, checkRows, markOf, mergeIncoming, compareKeys, editCell, locked, oxygenSaturation, parseClipboard, passes, rebase, sedimentConcentration, sheetColumns, toClipboard } from '../../web/lib/sheet.mjs';

const columns = sheetColumns(formConfig);
const column = (key) => columns.find((c) => c.key === key);
const blank = () => ({ fields: { collected: '2026-08-20T10:15' }, readings: {} });
const put = (science, key, text) => {
  const result = editCell(science, column(key), text, { columns });
  assert.ok(result.science, result.error);
  return result.science;
};

test('typing keeps the entered unit and never changes the original row', () => {
  const start = blank();
  const a = put(start, 'NITRATE_MG_L', '6.2 mg/L as NO3');
  assert.deepEqual(start.readings, {});
  assert.equal(a.readings.NITRATE_MG_L.unit, 'mg-no3-l');
  assert.equal(a.readings.NITRATE_MG_L.stage, 'LAB');
  assert.match(editCell(a, column('NITRATE_MG_L'), '7', { columns }).error, /recorded Nitrate in mg\/L as NO₃.*Type the unit/,
    'a bare number under a heading in another basis is refused, never silently moved to either basis');
  const b = put(a, 'NITRATE_MG_L', '7 mg/L as NO3');
  assert.equal(b.readings.NITRATE_MG_L.unit, 'mg-no3-l', 'a number with its unit keeps the recorded basis');
  assert.equal(cellText(b, column('NITRATE_MG_L')), '7 mg/L as NO₃');
  assert.ok(Math.abs(cellKey(b, column('NITRATE_MG_L')) - (7 * 14) / 62) < 1e-12);
  assert.equal(put(b, 'NITRATE_MG_L', '').readings.NITRATE_MG_L, undefined);
  assert.equal(put(start, 'temp_entered_value', '55 F').fields.temp_entered_unit, 'F');
  assert.equal(put(start, 'CONDUCTIVITY_US_CM', '1,200').readings.CONDUCTIVITY_US_CM.value, 1200);
  assert.equal(put(start, 'PH', '0').readings.PH.value, 0);
});

test('text that is not a number, unit, date or listed choice is refused with a reason', () => {
  for (const [key, text] of [['PH', 'abc'], ['PH', '1.2.3'], ['PH', '7 mV'], ['temp_entered_value', 'BDL'], ['latitude', '<0.05'], ['collected', '2026-02-30'],
    ['collected', ''], ['weather_condition', 'Meh'], ['lab_analyzed', '2026-08-21 11:00']])
    assert.ok(editCell(blank(), column(key), text, { columns }).error, key + ' ' + text);
  assert.equal(put(blank(), 'collected', '8/5/2026 1:05 PM').fields.collected, '2026-08-05T13:05');
  assert.equal(put(blank(), 'collected', '8/5/26').fields.collected, '2026-08-05');
  assert.equal(put(blank(), 'weather_condition', 'sunny').fields.weather_condition, 'Sunny/Clear');
});

test('one laboratory time fills every lab result in the row and no field result', () => {
  let row = put(put(put(blank(), 'PH', '7'), 'CHLORIDE_MG_L', '9'), 'SULFATE_MG_L', '8');
  row = put(row, 'lab_analyzed', '2026-08-21 11:00');
  assert.equal(row.readings.CHLORIDE_MG_L.analyzed, '2026-08-21T11:00');
  assert.equal(row.readings.PH.analyzed, '');
  row.readings.SULFATE_MG_L.analyzed = '2026-08-22T11:00';
  assert.equal(cellText(row, column('lab_analyzed'), columns), 'Mixed');
});

test('older and closed visits lock the cells the server would refuse', () => {
  assert.equal(locked({ canEdit: true, schema: '0.2.0' }, column('water_clarity')), true);
  assert.equal(locked({ canEdit: true, schema: '0.2.0' }, column('PH')), false);
  assert.equal(locked({ canEdit: false, schema: '0.3.0' }, column('PH')), true);
  assert.equal(locked({ canEdit: true, schema: '0.3.0' }, column('site')), true);
});

test('a phone save merges around unsaved cells and reports only real conflicts', () => {
  const base = put(put(blank(), 'PH', '7'), 'TDS_MG_L', '40');
  const mine = put(put(base, 'PH', '7.1'), 'field_notes_original', 'Desk note');
  const phone = put(put(base, 'TDS_MG_L', '41'), 'DO_MG_L', '9');
  const clean = rebase(base, phone, mine);
  assert.deepEqual(clean.conflicts, []);
  assert.equal(clean.science.readings.PH.value, 7.1);
  assert.equal(clean.science.readings.TDS_MG_L.value, 41);
  assert.equal(clean.science.readings.DO_MG_L.value, 9);
  assert.deepEqual(changedKeys(phone, clean.science).sort(), ['field_notes_original', 'reading:PH']);
  assert.deepEqual(rebase(base, put(base, 'PH', '7.4'), mine).conflicts, ['reading:PH']);
  assert.deepEqual(rebase(base, put(base, 'PH', '7.1'), mine).conflicts, [], 'the same value twice is agreement');
  assert.equal(rebase(base, phone, put(base, 'PH', '')).science.readings.PH, undefined, 'clearing a cell survives a merge');
});

test('clipboard text survives a round trip with quotes, tabs and line breaks', () => {
  const rows = [['Mill Creek', 'says "clear"', ''], ['two\nlines', 'a\tb', '7.1']];
  assert.deepEqual(parseClipboard(toClipboard(rows)), rows);
  assert.deepEqual(parseClipboard('1\t2\r\n3\t4\r\n'), [['1', '2'], ['3', '4']]);
});

test('filters and sorting treat zero as a value and an empty cell as empty', () => {
  assert.equal(passes(0, { empty: 'filled' }), true);
  assert.equal(passes(null, { min: 0 }), false);
  assert.equal(passes(0, { min: 0, max: 1 }), true);
  assert.deepEqual([3, null, 0].sort(compareKeys), [0, 3, null]);
});

test('checks point at slips, copied rows and oxygen that does not fit, and leave ordinary data alone', () => {
  assert.ok(Math.abs(oxygenSaturation(20) - 9.09) < 0.02);
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: 'v' + i, siteId: 's', science: put(put(put(put({ fields: { collected: `2026-03-${10 + i}` }, readings: {} }, 'PH', String(7.5 + (i % 4) / 10)), 'CHLORIDE_MG_L', String(8 + (i % 5) / 5)), 'temp_entered_value', '10'), 'DO_MG_L', String(10 + i / 100)),
  }));
  assert.deepEqual(checkRows(rows, columns), []);
  rows[3].science = put(rows[3].science, 'CHLORIDE_MG_L', '84');
  rows[5].science = put(rows[5].science, 'DO_PERCENT', '12');
  rows[7].science.fields.collected = rows[6].science.fields.collected;
  const found = checkRows(rows, columns);
  assert.match(found.find((f) => f.id === 'v3').message, /decimal point/);
  assert.match(found.find((f) => f.id === 'v5').message, /89% saturation/);
  assert.equal(found.filter((f) => /same site and day/.test(f.message)).length, 2);
});

test('sediment uses the mass gained per volume filtered', () => {
  assert.equal(sedimentConcentration({ before: 0.1, after: 0.1025, volume: 250 }), 10);
  assert.equal(sedimentConcentration({ before: 0.2, after: 0.1, volume: 250 }), null);
  assert.equal(sedimentConcentration({ before: 0.1, after: 0.1, volume: 0 }), null);
});

 test('conflicting visits cannot save without a deliberate resolution; saved values preserve unrelated edits', () => {
  const original = put(put(blank(), 'PH', '7'), 'TDS_MG_L', '40');
  const local = put(put(original, 'PH', '7.1'), 'TDS_MG_L', '42');
  const remote = put(original, 'PH', '7.4');
  const merged = rebase(original, remote, local);
  assert.equal(canSaveEdit({ errors: {}, conflicts: merged.conflicts }), false);
  const useSaved = resolveSheetConflicts(remote, merged.science, merged.conflicts, false);
  assert.equal(useSaved.readings.PH.value, 7.4);
  assert.equal(useSaved.readings.TDS_MG_L.value, 42);
  assert.equal(resolveSheetConflicts(remote, merged.science, merged.conflicts, true).readings.PH.value, 7.1);
  assert.equal(canSaveEdit({ errors: {}, conflicts: [] }), true);
  assert.equal(canSaveEdit({ errors: { PH: 'invalid' }, conflicts: [] }), false);
  const cleared = resolveSheetConflicts({fields:{}, readings:{}}, merged.science, ['reading:PH'], false);
  assert.equal(cleared.readings.PH, undefined);
  assert.equal(merged.science.readings.PH.value, 7.1, 'resolution does not mutate its input');
});

 test('concurrent temperature magnitude and unit edits conflict as one quantity', () => {
  const original = put(blank(), 'temp_entered_value', '20 C');
  const mine = put(original, 'temp_entered_value', '21 C');
  const theirs = put(original, 'temp_entered_value', '68 F');
  const merged = rebase(original, theirs, mine);
  assert.deepEqual(merged.conflicts.sort(), ['temp_entered_unit', 'temp_entered_value']);
  assert.equal(merged.science.fields.temp_entered_value, 21);
  assert.equal(merged.science.fields.temp_entered_unit, 'C');
  const saved = resolveSheetConflicts(theirs, merged.science, merged.conflicts, false);
  assert.equal(saved.fields.temp_entered_value, 68);
  assert.equal(saved.fields.temp_entered_unit, 'F');
});

test('a not-detected mark fills the cell, replaces a number and gives way to one', () => {
  const c = column('SULFATE_MG_L');
  const nd = put(blank(), c.key, ' < 0.05 ');
  assert.equal(cellText(nd, c), '< 0.05');
  assert.equal(cellKey(nd, c, columns, ''), null, 'it is not a number for sorting, statistics or checks');
  assert.deepEqual(changedKeys(blank(), nd), ['mark:SULFATE_MG_L']);
  assert.match(editCell(nd, c, 'NA', { columns }).error, /would remove the saved result/);
  assert.equal(markOf(put(nd, c.key, ''), c), null, 'an empty cell clears it');
  const number = put(nd, c.key, '3.1');
  assert.deepEqual([number.readings.SULFATE_MG_L.value, markOf(number, c)], [3.1, null]);
  const back = put(number, c.key, 'ND');
  assert.deepEqual([back.readings.SULFATE_MG_L, markOf(back, c)], [undefined, 'ND']);
  assert.ok(editCell(blank(), column('temp_entered_value'), 'ND', { columns }).error, 'a temperature is a number');
  assert.equal(rebase(blank(), nd, put(blank(), 'PH', '7')).science.fields['mark:SULFATE_MG_L'], '< 0.05', 'another desk\'s mark survives a merge');
  const merged = mergeIncoming({ canEdit: true, status: 'DRAFT', number: 1, schema: '0.3.0' }, nd, { readings: { SULFATE_MG_L: { value: 2, unit: 'mg-l' } } }, columns);
  assert.deepEqual([merged.readings.SULFATE_MG_L.value, markOf(merged, c)], [2, null]);
});

test('hidden columns stay out of the way, except where something needs attention', async () => {
  const { BUILT_IN_VIEWS, visibleColumns } = await import('../../web/lib/sheet.mjs');
  const keys = (hidden, needed) => visibleColumns(columns, hidden, needed).map((c) => c.key);
  const [all, field, lab] = BUILT_IN_VIEWS.map((v) => keys(v.hidden(columns)));
  assert.equal(all.length, columns.length);
  assert.ok(field.includes('PH') && !field.includes('NITRATE_MG_L') && !field.includes('lab_method'));
  assert.ok(lab.includes('NITRATE_MG_L') && lab.includes('lab_analyzed') && !lab.includes('PH') && !lab.includes('weather_condition'));
  for (const view of [field, lab]) assert.deepEqual(view.slice(0, 2), ['site', 'collected']);
  assert.deepEqual(keys(columns.map((c) => c.key), ['PH']), ['site', 'collected', 'PH'], 'a filtered or broken column cannot be hidden');
});
