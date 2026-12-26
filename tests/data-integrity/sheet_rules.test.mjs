// Independent review of web/lib/sheet.mjs against adversarial cell text. Invented values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formConfig } from '../../profile/collector_science.mjs';
import { cellText, changedKeys, convertTemperature, editCell, exportDateTime, mergeIncoming, othersChanges, rebase, resolveSheetConflicts, sameReading, sheetColumns, canSaveEdit } from '../../web/lib/sheet.mjs';

const columns = sheetColumns(formConfig);
const col = (key, cols = columns) => cols.find((c) => c.key === key);
const science = (readings = {}, fields = {}) => ({ fields: { collected: '2026-08-20T10:15', temp_entered_value: 20, temp_entered_unit: 'C', ...fields }, readings });
const reading = (value, unit, extra = {}) => ({ value, unit, method: '', instrument: '', stage: '', analyzed: '', exception: '', notes: '', ...extra });
const row = { canEdit: true, isNew: false, status: 'DRAFT', number: 1, schema: '0.3.0' };

test('below-detection and missing markers in a reading cell', () => {
  const s = science({ NITRATE_MG_L: reading(0.4, 'mg-n-l', { stage: 'LAB' }) });
  const no3 = col('NITRATE_MG_L');
  for (const text of ['ND', 'nd', '<DL', 'BDL', '<0.05', '< 0.05', '<MDL']) {
    const typed = editCell(s, no3, text).science;
    assert.equal(typed.readings.NITRATE_MG_L, undefined, `${text} never becomes a number`);
    assert.equal(cellText(typed, no3), text, 'the lab reads back its own words');
  }
  for (const text of ['n.d.', 'non-detect', 'U', '−0.5', '1,2', '1e400', 'trace']) assert.ok(editCell(s, no3, text).error, text + ' is refused');
  assert.equal(editCell(s, no3, '0').science.readings.NITRATE_MG_L.value, 0, 'a measured 0 is a value');
  assert.equal(editCell(s, no3, '0.000').science.readings.NITRATE_MG_L.value, 0);
  assert.equal(editCell(s, no3, '1,200').science.readings.NITRATE_MG_L.value, 1200);
  assert.equal(editCell(s, no3, '').science.readings.NITRATE_MG_L, undefined, 'an empty cell clears');
});

test('"NA" or "-" typed or pasted over a saved result is refused; only an empty cell clears it', () => {
  // The spreadsheet treats NA, N/A, -, -- and "no data" as an empty cell, so pasting a block that holds
  // "NA" (not analysed) deletes saved results. An explicit empty cell is the only deliberate clear.
  const s = science({ CHLORIDE_MG_L: reading(12.5, 'mg-l', { stage: 'LAB' }) });
  for (const text of ['NA', 'n/a', '-', 'no data']) {
    const r = editCell(s, col('CHLORIDE_MG_L'), text);
    assert.ok(r.error || r.science.readings.CHLORIDE_MG_L?.value === 12.5, `${text} silently cleared a saved 12.5`);
  }
});

test('a bare number under a heading in another unit than the saved result is refused; an empty cell takes the heading unit', () => {
  // The heading shows °F; this visit saved °C. 68 could mean either, so the sheet asks for the unit.
  const cols = sheetColumns(formConfig, { units: { temp_entered_value: 'F' } });
  const temp = col('temp_entered_value', cols);
  assert.equal(temp.unit, 'F');
  const saved = science({}, { temp_entered_value: 20, temp_entered_unit: 'C' });
  assert.match(editCell(saved, temp, '68').error, /recorded Water temp in °C, and the column shows °F\. Type the unit, such as 68 °F/);
  const typed = editCell(saved, temp, '68 F').science.fields;
  assert.deepEqual([typed.temp_entered_value, typed.temp_entered_unit], [68, 'F']);
  const fresh = editCell(science({}, { temp_entered_value: null, temp_entered_unit: null }), temp, '68').science.fields;
  assert.deepEqual([fresh.temp_entered_value, fresh.temp_entered_unit], [68, 'F'], 'with nothing saved, a bare 68 under a °F heading is 68 °F');
});

test('the same applies to readings shown in another unit', () => {
  const cols = sheetColumns(formConfig, { units: { CHLORIDE_MG_L: 'ug-l' } });
  const cl = col('CHLORIDE_MG_L', cols);
  assert.match(editCell(science({ CHLORIDE_MG_L: reading(0.5, 'mg-l', { stage: 'LAB' }) }), cl, '480').error, /Type the unit, such as 480 µg\/L/);
  assert.equal(editCell(science(), cl, '480').science.readings.CHLORIDE_MG_L.unit, 'ug-l', '480 typed under a µg/L heading in an empty cell is 480 µg/L');
  assert.equal(editCell(science({ CHLORIDE_MG_L: reading(0.5, 'ug-l', { stage: 'LAB' }) }), cl, '480').science.readings.CHLORIDE_MG_L.value, 480);
});

test('temperature text with units and value plus unit kept as one quantity', () => {
  const t = col('temp_entered_value');
  assert.deepEqual(['55 F', '55°F', '55 °f', '12.5 C'].map((x) => { const f = editCell(science(), t, x).science.fields; return [f.temp_entered_value, f.temp_entered_unit]; }),
    [[55, 'F'], [55, 'F'], [55, 'F'], [12.5, 'C']]);
  assert.ok(editCell(science(), t, '290 K').error);
  const cleared = editCell(science(), t, '').science.fields;
  assert.deepEqual([cleared.temp_entered_value, cleared.temp_entered_unit], [null, null]);
});

test('rebase: phone converts 20 °C to 68 °F while the desk types 21 °C; the pair conflicts and never mixes', () => {
  const was = science();
  const phone = science({}, { temp_entered_value: 68, temp_entered_unit: 'F' });
  const desk = editCell(was, col('temp_entered_value'), '21').science;
  const { science: merged, conflicts } = rebase(was, phone, desk);
  assert.deepEqual(conflicts.sort(), ['temp_entered_unit', 'temp_entered_value']);
  assert.deepEqual([merged.fields.temp_entered_value, merged.fields.temp_entered_unit], [21, 'C']);
  assert.equal(canSaveEdit({ errors: {}, conflicts }), false);
  const useSaved = resolveSheetConflicts(phone, merged, conflicts, false);
  assert.deepEqual([useSaved.fields.temp_entered_value, useSaved.fields.temp_entered_unit], [68, 'F']);
  const keepMine = resolveSheetConflicts(phone, merged, conflicts, true);
  assert.deepEqual([keepMine.fields.temp_entered_value, keepMine.fields.temp_entered_unit], [21, 'C']);
});

test('rebase: water temperature on the desk and air temperature on the phone do not conflict', () => {
  const was = science({}, { air_temp_entered_value: 60, air_temp_entered_unit: 'F' });
  const phone = science({}, { air_temp_entered_value: 15, air_temp_entered_unit: 'C' });
  const desk = editCell(was, col('temp_entered_value'), '18.5').science;
  const { science: merged, conflicts } = rebase(was, phone, desk);
  assert.deepEqual(conflicts, []);
  assert.deepEqual([merged.fields.temp_entered_value, merged.fields.air_temp_entered_value, merged.fields.air_temp_entered_unit], [18.5, 15, 'C']);
});

test('rebase: the phone removes a reading the desk changed, and the desk removes one the phone changed', () => {
  const was = science({ PH: reading(7, 'ph-standard'), DO_MG_L: reading(9, 'mg-o2-l') });
  const phone = science({ DO_MG_L: reading(8.2, 'mg-o2-l') });
  const desk = editCell(editCell(was, col('PH'), '7.2').science, col('DO_MG_L'), '').science;
  const { conflicts } = rebase(was, phone, desk);
  assert.deepEqual(conflicts.sort(), ['reading:DO_MG_L', 'reading:PH']);
});

test('a saved reading whose value is empty differs from a measured 0', () => {
  // sameReading uses Number(value); Number(null) and Number('') are 0. A change from "no value" to a
  // measured 0 is then invisible to changedKeys, rebase and the save filter.
  assert.equal(sameReading(reading(null, 'mg-l'), reading(0, 'mg-l')), false);
  assert.equal(sameReading(reading('', 'mg-l'), reading(0, 'mg-l')), false);
  assert.deepEqual(changedKeys(science({ SULFATE_MG_L: reading(null, 'mg-l') }), science({ SULFATE_MG_L: reading(0, 'mg-l') })), ['reading:SULFATE_MG_L']);
});

test('laying workbook results over a saved reading keeps its instrument, notes and stage', () => {
  const saved = science({ PH: reading(7.0, 'ph-standard', { instrument: 'Meter A', notes: 'Calibrated at 09:00', stage: 'FIELD', method: 'Probe' }) });
  // Shape of collector_import preview `incoming`, built by editable() from a staged workbook row.
  const incoming = { temp: null, air: null, readings: { PH: reading(7.3, 'ph-standard') } };
  const merged = mergeIncoming(row, saved, incoming, columns, 'Results from fixture.xlsx.');
  const ph = merged.readings.PH;
  assert.equal(ph.value, 7.3);
  assert.deepEqual([ph.instrument, ph.notes, ph.stage], ['Meter A', 'Calibrated at 09:00', 'FIELD'], 'provenance from the saved reading was overwritten by empty workbook fields');
});

test('mergeIncoming: blanks never clear, equal values in another unit are skipped, water temp is °C and air is °F', () => {
  const saved = science({ NITRATE_MG_L: reading(1, 'mg-n-l', { stage: 'LAB' }), PH: reading(7, 'ph-standard') }, { temp_entered_value: 68, temp_entered_unit: 'F' });
  const incoming = { temp: 20, air: 59, readings: { NITRATE_MG_L: reading(62 / 14, 'mg-no3-l', { stage: 'LAB' }) } };
  const merged = mergeIncoming(row, saved, incoming, columns, 'Imported.');
  assert.equal(merged.readings.NITRATE_MG_L.unit, 'mg-n-l', 'same nitrate in another basis is not a change');
  assert.equal(merged.readings.PH.value, 7, 'a result absent from the workbook stays');
  assert.deepEqual([merged.fields.temp_entered_value, merged.fields.temp_entered_unit], [68, 'F'], '20 °C equals the saved 68 °F');
  assert.deepEqual([merged.fields.air_temp_entered_value, merged.fields.air_temp_entered_unit], [59, 'F']);
});

test('date text: 13:30 with "am" is refused instead of read as 01:30', () => {
  const d = col('collected');
  assert.equal(editCell(science(), d, '8/20/2026 2:30 PM').science.fields.collected, '2026-08-20T14:30');
  assert.equal(editCell(science(), d, '8/20/2026 12:05 AM').science.fields.collected, '2026-08-20T00:05');
  assert.ok(editCell(science(), d, '46254').error, 'an Excel serial is not a date');
  assert.ok(editCell(science(), d, '2026-02-30').error);
  assert.ok(editCell(science(), d, '8/20/2026 13:30 AM').error, `13:30 AM became ${editCell(science(), d, '8/20/2026 13:30 AM').science?.fields.collected}`);
});

test('unicode in text cells and long notes', () => {
  const r = editCell(science(), col('field_notes_original'), 'Bäck Run · ⌀ 3 m · 渓流');
  assert.equal(r.science.fields.field_notes_original, 'Bäck Run · ⌀ 3 m · 渓流');
  assert.ok(editCell(science(), col('field_notes_original'), 'x'.repeat(5001)).error);
  assert.equal(cellText(science({ PH: reading(7, 'ph-standard') }), col('PH')), '7');
});

test('othersChanges: a method the server fills on a saved reading is not news; a different stored value is', () => {
  const before = science({ PH: reading(7.1, 'ph-standard') });
  const saved = science({ PH: reading(7.5, 'ph-standard') });
  assert.deepEqual(othersChanges(before, saved, science({ PH: reading(7.5, 'ph-standard', { method: 'Field meter' }) })), []);
  assert.deepEqual(othersChanges(before, saved, science({ PH: reading(7.0, 'ph-standard') })), ['reading:PH']);
  assert.deepEqual(othersChanges(before, saved, science({ PH: reading(7.5, 'ph-standard') }, { weather_condition: 'Cloudy' })), ['weather_condition']);
  const withTds = (ph, tds) => science({ PH: reading(ph, 'ph-standard'), TDS_MG_L: tds });
  assert.deepEqual(othersChanges(withTds(7.1, reading(40, 'mg-l')), withTds(7.5, reading(40, 'mg-l')), withTds(7.5, reading(40, 'mg-l', { method: 'Field meter' }))), [],
    'the method filled on an untouched reading is not news');
  assert.deepEqual(othersChanges(withTds(7.1, reading(40, 'mg-l')), withTds(7.5, reading(40, 'mg-l')), withTds(7.5, reading(41, 'mg-l', { method: 'Field meter' }))), ['reading:TDS_MG_L']);
});

test('exports: temperatures keep the places entered plus one, and a day-only visit has an empty time', () => {
  assert.equal(convertTemperature(70.3, 'F', 'C'), 21.28);
  assert.equal(convertTemperature(68, 'F', 'C'), 20);
  assert.equal(convertTemperature(12.25, 'C', 'C'), 12.25);
  assert.equal(convertTemperature(15, 'C', 'F'), 59);
  assert.equal(convertTemperature(15.5, null, 'C'), 15.5);
  assert.deepEqual(exportDateTime('2026-08-20T10:15'), ['2026-08-20', '10:15']);
  assert.deepEqual(exportDateTime('2026-08-20T00:00'), ['2026-08-20', '00:00']);
  assert.deepEqual(exportDateTime('2026-08-20'), ['2026-08-20', null]);
});
