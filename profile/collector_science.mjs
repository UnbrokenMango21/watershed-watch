// The private collector uses the installed native protocols and validation engine.
// Only these fields cross the editing boundary. Identity, review state and scores never do.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { enteredUnitScale, loadDefaultConfigs, validateObservation } from '../validation/engine.mjs';
import { calendarDateNoon, haversineMeters } from '../workbook/engine.mjs';
import { resultMark } from '../workbook/qualifier.mjs';
import { AccessError } from './access.mjs';

const config = loadDefaultConfigs();
const { rules } = config;
const catalog = JSON.parse(
  readFileSync(new URL('../config/production_measurement_catalog.json', import.meta.url)),
);
const protocol = JSON.parse(readFileSync(new URL('../config/collection_protocol.json', import.meta.url)));
const params = catalog.measurements
  .filter((m) => m.serializationTarget === 'measurement')
  .map((m) => ({
    code: m.parameterCode,
    name: m.parameterCode === 'DISCHARGE_M3_S' ? 'Discharge' : m.displayName,
    unit: m.canonicalUnit,
    units: Object.keys(enteredUnitScale[m.parameterCode]),
    scale: enteredUnitScale[m.parameterCode],
    lab: rules.analysisProvenance.labDependentParameters.includes(m.parameterCode),
    retired: m.support === 'RETIRED',
  }));
export const formConfig = {
  params,
  visuals: rules.visualObservationsBySchema,
  tests: protocol.testTypeChoices,
  buffers: rules.optionalObservationsBySchema['0.3.0'].riparian_buffer,
};
export const fail = (message, code = 'invalid-argument') => {
  throw new AccessError(code, message);
};
export function only(obj, keys) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !keys.includes(k))
  )
    fail('Unsupported fields. Reload the page and try again.');
}
export function text(v, max = 200) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > max || v.includes('\0'))
    fail('Invalid text or length (maximum ' + max + ').');
  return v.trim() || null;
}
function number(v, name) {
  if (v == null || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) fail('Enter a number for ' + name + '.');
  return v;
}
const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export const eastern = (v) => (v ? dateFormat.format(v.toDate?.() ?? v).replace(' ', 'T') : '');
export function localDate(raw, prior) {
  if (typeof raw !== 'string' || !/^20\d\d-\d\d-\d\d(T\d\d:\d\d)?$/.test(raw))
    fail('Choose a valid date in Eastern time.');
  if (prior && eastern(prior) === raw) return prior; // retain seconds and native timestamp precision
  if (raw.length === 10) {
    const day = new Date(raw + 'T00:00:00Z');
    if (Number.isFinite(+day) && day.toISOString().startsWith(raw)) return calendarDateNoon(day);
  } else {
    const matches = ['-04:00', '-05:00']
      .map((offset) => new Date(raw + ':00' + offset))
      .filter((d) => Number.isFinite(+d) && eastern(d) === raw);
    if (matches.length === 1) return matches[0];
  }
  fail('Check the date and Eastern time. A daylight-saving change can skip or repeat an hour.');
}
const fields = [
  'weather_condition',
  'water_color',
  'water_clarity',
  'precipitation',
  'flow_condition',
  'riparian_buffer',
  'collector_organization',
  'data_collected_by',
  'test_type',
  'test_type_other',
  'instrument_name',
  'instrument_other',
  'method_name',
  'field_notes_original',
  'latitude',
  'longitude',
  'gps_accuracy_m',
  'temp_entered_unit',
  'temp_entered_value',
  'air_temp_entered_unit',
  'air_temp_entered_value',
  'collection_stage',
  'revision_note',
];
// A result the lab reported as not detected. The revision keeps the words exactly as reported, under the
// measurement they belong to. No number is stored, none is worked out, and nothing here is published.
const MARK = 'mark:';
export function editable(rev, measurements) {
  const data = Object.fromEntries(fields.map((k) => [k, rev[k] ?? null]));
  for (const [code, entry] of Object.entries(rev.below_detection ?? {})) data[MARK + code] = entry.mark;
  data.collected = eastern(rev.collected_at).slice(0, rev.time_known === false ? 10 : 16);
  data.readings = {};
  for (const m of measurements) {
    if (!params.some((p) => p.code === m.parameter_code) || data.readings[m.parameter_code])
      fail('This revision needs a curator to check its measurement codes.', 'failed-precondition');
    data.readings[m.parameter_code] = {
      value: m.entered_value,
      unit: m.entered_unit_code,
      method: m.method_name ?? '',
      instrument: m.instrument_name ?? '',
      stage: m.analysis_stage ?? '',
      analyzed: eastern(m.analyzed_at),
      exception: m.field_exception_reason ?? '',
      notes: m.notes ?? '',
      ...(m.lab_sample_id ? { sample: m.lab_sample_id } : {}),
    };
  }
  return data;
}

function temperature(rev, prefix) {
  const n = number(rev[prefix + 'temp_entered_value'], 'temperature');
  const unit = rev[prefix + 'temp_entered_unit'];
  if (n != null && !['F', 'C'].includes(unit)) fail('Choose °C or °F for each temperature.');
  const c = n == null ? null : unit === 'C' ? n : ((n - 32) * 5) / 9;
  rev[prefix + 'temp_c'] = c;
  if (n == null) rev[prefix + 'temp_entered_unit'] = null;
  if (!prefix) rev.temp_f = c == null ? null : unit === 'F' ? n : (c * 9) / 5 + 32;
}
export function editScience({ base, readings, changes, site, now, submitting = false, links = {}, marks = {} }) {
  only(changes, [...fields, 'collected', 'readings', ...params.map((p) => MARK + p.code)]);
  const rev = { ...base };
  const legacy = base.schema_version === '0.2.0';
  if (!legacy && base.schema_version !== '0.3.0')
    fail('This legacy protocol needs manual review before editing.', 'failed-precondition');
  for (const k of fields) {
    if (!(k in changes) || changes[k] === (base[k] ?? null)) continue;
    if (
      legacy &&
      [
        'water_clarity',
        'precipitation',
        'riparian_buffer',
        'collector_organization',
        'air_temp_entered_value',
        'air_temp_entered_unit',
      ].includes(k)
    )
      fail('This field belongs to the newer protocol.');
    if (!legacy && k === 'water_color') fail('Use water clarity for this visit.');
    rev[k] = [
      'latitude',
      'longitude',
      'gps_accuracy_m',
      'temp_entered_value',
      'air_temp_entered_value',
    ].includes(k)
      ? number(changes[k], k)
      : text(changes[k], k === 'field_notes_original' ? 5000 : k === 'revision_note' ? 1000 : 200);
  }
  if (changes.collected !== undefined) {
    rev.collected_at = localDate(changes.collected, base.collected_at);
    rev.time_known = changes.collected.length > 10;
    rev.time_imputed = !rev.time_known;
  }
  if (!rev.collected_at) fail('Enter the collection date.');
  if (eastern(rev.collected_at).slice(0, 10) > eastern(now).slice(0, 10))
    fail('Collection date cannot be in the future.');
  if (
    !['DRAFT', 'FIELD_COLLECTED', 'LAB_PENDING', 'LAB_COMPLETED', 'READY_FOR_REVIEW'].includes(
      rev.collection_stage,
    )
  )
    fail('Choose a collection stage.');
  if (rev.test_type && !formConfig.tests.includes(rev.test_type)) fail('Choose a listed test type.');
  for (const [name, choices] of Object.entries(formConfig.visuals[rev.schema_version])) {
    if (rev[name] && !choices.includes(rev[name])) fail('Check ' + name.replaceAll('_', ' ') + '.');
  }
  if (rev.riparian_buffer && !formConfig.buffers.includes(rev.riparian_buffer))
    fail('Check the riparian buffer.');
  if (Math.abs(rev.latitude) > 90 || Math.abs(rev.longitude) > 180 || rev.gps_accuracy_m < 0)
    fail('Check the coordinates and location uncertainty.');
  rev.site_distance_m =
    rev.latitude != null && rev.longitude != null
      ? haversineMeters(rev.latitude, rev.longitude, site.latitude, site.longitude)
      : null;
  if (
    !base.collected_at ||
    rev.temp_entered_unit !== base.temp_entered_unit ||
    rev.temp_entered_value !== base.temp_entered_value
  )
    temperature(rev, '');
  if (!legacy) temperature(rev, 'air_');
  const byCode = new Map(readings.map((m) => [m.parameter_code, { ...m }]));
  if (byCode.size !== readings.length) fail('Resolve duplicate measurements before editing.');
  const updates = changes.readings ?? {};
  only(
    updates,
    params.map((p) => p.code),
  );
  for (const [code, entry] of Object.entries(updates)) {
    const p = params.find((x) => x.code === code);
    const previous = byCode.get(code);
    if (entry === null) {
      byCode.delete(code);
      continue;
    }
    only(entry, ['value', 'unit', 'method', 'instrument', 'stage', 'analyzed', 'exception', 'notes', 'sample']);
    if (p.retired && !previous && !legacy) fail('ORP is retired for new observations.');
    const value = number(entry.value, p.name);
    if (value == null || !p.units.includes(entry.unit)) fail('Check the value and unit for ' + p.name + '.');
    const stage = text(entry.stage);
    if (stage && !['LAB', 'FIELD'].includes(stage)) fail('Choose field or lab analysis.');
    if (entry.analyzed && entry.analyzed.length !== 16) fail('Record the analysis date and time.');
    const analyzed = entry.analyzed ? localDate(entry.analyzed, previous?.analyzed_at) : null;
    // A new visit may have no field method yet. Firestore refuses undefined, so store null.
    const method = text(entry.method) ?? (p.lab || code === 'DISCHARGE_M3_S' ? null : rev.method_name ?? null);
    const exception = text(entry.exception, 1000);
    if (exception && (!p.lab || stage !== 'FIELD'))
      fail('A field exception applies only to a lab result measured in the field.');
    // A result typed over by hand no longer speaks for the lab sample it came from.
    const kept = { ...previous };
    if (previous && (previous.entered_value !== value || previous.entered_unit_code !== entry.unit)) {
      delete kept.lab_sample_id;
      delete kept.lab_result_id;
    }
    const m = {
      ...kept,
      ...links[code],
      measurement_id: previous?.measurement_id ?? randomUUID(),
      parameter_code: code,
      display_name: p.name,
      unit_code: p.unit,
      value: value * enteredUnitScale[code][entry.unit],
      entered_unit_code: entry.unit,
      entered_value: value,
      entered_at: now,
      method_name: method,
      instrument_name: text(entry.instrument),
      analysis_stage: stage,
      analyzed_at: analyzed,
      field_exception_reason: exception,
      notes: text(entry.notes, 1000),
    };
    if (!Number.isFinite(m.value)) fail('Value outside the supported range.');
    byCode.set(code, m);
  }
  const reported = { ...base.below_detection };
  for (const p of params) {
    const raw = changes[MARK + p.code];
    if (raw !== undefined) {
      const mark = text(raw, 40);
      if (!mark) delete reported[p.code];
      else if (resultMark(mark) !== 'below_detection') fail('Write how the lab reported ' + p.name + ', such as ND, BDL or <0.05.');
      else if (p.retired) fail('ORP is retired for new observations.');
      else if (byCode.has(p.code)) fail('This visit has a number for ' + p.name + '. Clear it before recording “' + mark + '”.');
      else if (reported[p.code]?.mark !== mark || marks[p.code]) reported[p.code] = { mark, entered_at: now, ...marks[p.code] };
    } else if (updates[p.code] && reported[p.code]) delete reported[p.code]; // A number typed over it replaces it.
  }
  if (Object.keys(reported).length) rev.below_detection = reported;
  else delete rev.below_detection;
  const measurements = [...byCode.values()];
  if (!submitting && rev.method_name)
    for (const reading of measurements) {
      const parameter = params.find((p) => p.code === reading.parameter_code);
      if (!reading.method_name && parameter && !parameter.lab && parameter.code !== 'DISCHARGE_M3_S')
        reading.method_name = rev.method_name;
    }
  if (submitting) {
    if (rev.collection_stage === 'LAB_PENDING')
      fail('Resolve the pending laboratory work before submission.');
    if (rev.revision_no > 1 && !text(rev.revision_note, 1000)) fail('Explain what changed in this revision.');
    const sediment = byCode.get('SEDIMENT_MG_L');
    if (
      sediment &&
      (!sediment.method_name ||
        !sediment.analyzed_at ||
        !sediment.analysis_stage ||
        (sediment.analysis_stage === 'FIELD' && !sediment.field_exception_reason))
    )
      fail('Record the sediment analysis time and method, including any field exception.');
    rev.collection_stage = 'READY_FOR_REVIEW';
    rev.submitted_at = now;
    rev.revision_status = 'SUBMITTED';
    const check = validateObservation({ revision: rev, measurements, site, now }, config);
    if (check.blocking)
      fail(
        check.flags
          .filter((f) => f.severity === 'ERROR')
          .map((f) => (f.parameter_code ? f.parameter_code + ' · ' : '') + f.message)
          .join(' ')
          .slice(0, 1400),
        'failed-precondition',
      );
  }
  return { revision: rev, measurements };
}
