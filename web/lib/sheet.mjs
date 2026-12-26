// Spreadsheet rules for the Data workspace. No React or Firebase, so node --test can exercise them.
// A row's science is { fields, readings } exactly as the server returns it. The sheet never converts an
// entered value: units are shown when they differ from the column, and only sorting, filtering, checks
// and exports use the catalog's conversion factors.

import { resultMark } from './qualifier.mjs';

const NUMBER = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export const SHEET_UNITS = {
  'ph-standard': '', 'mg-o2-l': 'mg/L', 'umol-o2-l': 'µmol/L', percent: '%', 'us-cm': 'µS/cm', 'ms-cm': 'mS/cm', 's-m': 'S/m',
  'mg-l': 'mg/L', 'ug-l': 'µg/L', 'g-l': 'g/L', mv: 'mV', v: 'V', 'mg-n-l': 'mg/L as N', 'ug-n-l': 'µg/L as N',
  'mg-no3-l': 'mg/L as NO₃', 'ug-no3-l': 'µg/L as NO₃', 'mg-p-l': 'mg/L as P', 'ug-p-l': 'µg/L as P', 'mg-po4-l': 'mg/L as PO₄',
  'ug-po4-l': 'µg/L as PO₄', 'm3-s': 'm³/s', 'l-s': 'L/s', 'ft3-s': 'ft³/s', 'gal-min': 'gal/min', m: 'm', cm: 'cm', ft: 'ft', C: '°C', F: '°F',
};

/** Columns in field-notebook order: the visit, field readings, flow, laboratory results, then notes. */
export function sheetColumns(config, { orp = false, units = {} } = {}) {
  const visuals = config.visuals['0.3.0'];
  const reading = (code) => {
    const p = config.params.find((x) => x.code === code);
    return p && (!p.retired || orp)
      ? [{ key: code, title: SHORT[code] ?? p.name, kind: 'reading', unit: units[code] ?? p.units[0], units: p.units, scale: p.scale, lab: p.lab, readOnly: p.retired, width: 104 }]
      : [];
  };
  const choice = (key, title, width, modern = false) => ({ key, title, kind: 'choice', choices: visuals[key], width, modern });
  const temperature = (key, title, modern = false) => ({ key, title, kind: 'temperature', unit: units[key] ?? 'C', units: ['C', 'F'], width: 92, modern });
  return [
    { key: 'site', title: 'Site', kind: 'site', width: 170 },
    { key: 'collected', title: 'Collected', kind: 'date', width: 150 },
    temperature('temp_entered_value', 'Water temp'),
    temperature('air_temp_entered_value', 'Air temp', true),
    ...['PH', 'DO_MG_L', 'DO_PERCENT', 'CONDUCTIVITY_US_CM', 'TDS_MG_L', 'ORP_MV', 'WATER_DEPTH_M', 'DISCHARGE_M3_S'].flatMap(reading),
    ...['CHLORIDE_MG_L', 'SULFATE_MG_L', 'NITRATE_MG_L', 'PHOSPHATE_MG_L', 'SEDIMENT_MG_L'].flatMap(reading),
    { key: 'lab_analyzed', title: 'Lab analyzed', kind: 'lab', part: 'analyzed', width: 150 },
    { key: 'lab_method', title: 'Lab method', kind: 'lab', part: 'method', width: 150 },
    choice('weather_condition', 'Weather', 130),
    choice('precipitation', 'Precipitation', 120, true),
    choice('water_clarity', 'Clarity', 130, true),
    choice('flow_condition', 'Flow', 100),
    { key: 'collection_stage', title: 'Progress', kind: 'choice', choices: Object.keys(STAGES), labels: STAGES, width: 130 },
    { key: 'test_type', title: 'Test type', kind: 'choice', choices: config.tests, width: 170 },
    { key: 'method_name', title: 'Field method', kind: 'text', width: 150 },
    { key: 'data_collected_by', title: 'Collected by', kind: 'text', width: 140 },
    { key: 'latitude', title: 'Latitude', kind: 'number', width: 110 },
    { key: 'longitude', title: 'Longitude', kind: 'number', width: 110 },
    { key: 'field_notes_original', title: 'Notes', kind: 'text', width: 260, max: 5000 },
    { key: 'revision_note', title: 'Reason for change', kind: 'text', width: 220, max: 1000, corrections: true },
  ];
}
const STAGES = { DRAFT: 'Draft', FIELD_COLLECTED: 'Field complete', LAB_PENDING: 'Awaiting lab', LAB_COMPLETED: 'Lab complete', READY_FOR_REVIEW: 'Ready for review' };
const SHORT = {
  PH: 'pH', DO_MG_L: 'DO', DO_PERCENT: 'DO sat.', CONDUCTIVITY_US_CM: 'Conductivity', TDS_MG_L: 'TDS', WATER_DEPTH_M: 'Depth',
  DISCHARGE_M3_S: 'Discharge',
};

export const PINNED_COLUMNS = ['site', 'collected'];
const LAB_VIEW = new Set(['lab_analyzed', 'lab_method', 'collection_stage', 'field_notes_original', 'revision_note']);
const isLab = (c) => Boolean(c.lab) || c.kind === 'lab';
export const BUILT_IN_VIEWS = [
  { name: 'Everything', hidden: () => [] },
  { name: 'Field visit', hidden: (columns) => columns.filter(isLab).map((c) => c.key) },
  { name: 'Laboratory', hidden: (columns) => columns.filter((c) => !isLab(c) && !LAB_VIEW.has(c.key) && !PINNED_COLUMNS.includes(c.key)).map((c) => c.key) },
];
/** The columns to draw. A column that is filtered, or holds a mistake or a conflict, is never hidden. */
export function visibleColumns(columns, hidden, needed = []) {
  const off = new Set(hidden), keep = new Set([...PINNED_COLUMNS, ...needed]);
  return columns.filter((c) => !off.has(c.key) || keep.has(c.key));
}

export const copyScience = (s) => ({ fields: { ...s.fields }, readings: Object.fromEntries(Object.entries(s.readings).map(([k, r]) => [k, { ...r }])) });
const labReadings = (science, columns) => columns.filter((c) => c.lab && science.readings[c.key]).map((c) => science.readings[c.key]);
const unitOf = (science, column) =>
  column.kind === 'reading' ? science.readings[column.key]?.unit : column.kind === 'temperature' ? science.fields[column.key.replace('value', 'unit')] : null;

export function locked(row, column) {
  if (!row.canEdit || column.readOnly) return true;
  if (column.kind === 'site') return !row.isNew;
  if (column.corrections) return row.isNew || (row.status === 'DRAFT' && row.number === 1);
  return row.schema === '0.2.0' && Boolean(column.modern);
}

/** How the lab reported a result that was not detected, exactly as written, or null. It is never a number. */
export const markOf = (science, column) => (column.kind === 'reading' ? science.fields['mark:' + column.key] || null : null);

/** What a cell shows and copies. Units appear only when they differ from the column's. */
export function cellText(science, column, columns = [], siteName = '') {
  if (column.kind === 'site') return siteName;
  if (column.kind === 'lab') {
    const values = [...new Set(labReadings(science, columns).map((r) => r[column.part] || ''))];
    return values.length > 1 ? 'Mixed' : (values[0] ?? '').replace('T', ' ');
  }
  const value = column.kind === 'reading' ? science.readings[column.key]?.value ?? markOf(science, column) : science.fields[column.key];
  if (value == null || value === '') return '';
  if (column.kind === 'date') return String(value).replace('T', ' ');
  if (column.labels) return column.labels[value] ?? String(value);
  const unit = unitOf(science, column);
  return unit && unit !== column.unit ? `${value} ${SHEET_UNITS[unit] ?? unit}` : String(value);
}

/**
 * An entered temperature in another unit for an export, rounded to the places it was entered with plus
 * one (a tenth of a °F is about 0.06 °C), so 70.3 °F exports as 21.28 °C, not 21.277777777777779.
 */
export function convertTemperature(value, from, to) {
  const n = Number(value);
  if (!from || from === to) return n;
  const places = (String(value).toLowerCase().split('e')[0].split('.')[1] ?? '').length + 1;
  const converted = from === 'F' ? ((n - 32) * 5) / 9 : (n * 9) / 5 + 32;
  return Number(converted.toFixed(Math.min(places, 6)));
}

/** The Date and Time cells of an export. Time is empty when only the date was recorded, never 00:00. */
export const exportDateTime = (collected) => {
  const text = String(collected ?? '');
  return [text.slice(0, 10), text.length > 10 ? text.slice(11, 16) : null];
};

/** Comparable number or lowercase text; null for an empty cell. */
export function cellKey(science, column, columns, siteName) {
  if (column.kind === 'reading') {
    const r = science.readings[column.key];
    return r == null || r.value === '' || r.value == null ? null : Number(r.value) * (column.scale?.[r.unit] ?? 1);
  }
  const value = science.fields[column.key];
  if (column.kind === 'temperature') return value == null || value === '' ? null : unitOf(science, column) === 'F' ? ((Number(value) - 32) * 5) / 9 : Number(value);
  if (column.kind === 'number') return value == null || value === '' ? null : Number(value);
  return cellText(science, column, columns, siteName).toLowerCase() || null;
}

function parseDate(raw) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(raw);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:[, ]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?)?$/i.exec(raw);
  if (!m && !us) return null;
  const [y, mo, d, h, min] = m
    ? [m[1], m[2], m[3], m[4], m[5]]
    : [us[3].length === 2 ? '20' + us[3] : us[3], us[1], us[2],
       us[4] && us[6] ? String((Number(us[4]) % 12) + (/pm/i.test(us[6]) ? 12 : 0)) : us[4], us[5]];
  const pad = (x) => String(x).padStart(2, '0');
  if (us?.[6] && (Number(us[4]) < 1 || Number(us[4]) > 12)) return null; // "13:30 AM" is not a time.
  const check = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (check.getUTCMonth() !== Number(mo) - 1 || check.getUTCDate() !== Number(d) || Number(h ?? 0) > 23 || Number(min ?? 0) > 59) return null;
  return `${y}-${pad(mo)}-${pad(d)}${h == null ? '' : `T${pad(h)}:${min}`}`;
}
const same = (text) => text.toLowerCase().replace(/\s+/g, '').replace(/₃/g, '3').replace(/₄/g, '4').replace(/μ|u(?=g|s|mol)/g, 'µ');

/** A typed number with an optional unit: "7.4", "1,200", "55 F", "3.1 mg/L as NO3". */
function parseNumber(raw, column) {
  if (resultMark(raw) === 'below_detection') return { error: `${column.title} needs a number.` };
  const split = /^([+-]?[\d.,]+(?:e[+-]?\d+)?)\s*(.*)$/i.exec(raw);
  if (!split || !NUMBER.test(split[1])) return { error: `“${raw}” is not a number.` };
  const value = Number(split[1].replace(/,/g, ''));
  if (!Number.isFinite(value)) return { error: `“${raw}” is not a number.` };
  if (!split[2]) return { value };
  const wanted = same(split[2]);
  const unit = column.units?.find((u) => same(SHEET_UNITS[u] ?? u) === wanted || u === split[2] || (column.kind === 'temperature' && same(u) === wanted));
  return unit ? { value, unit } : { error: `“${split[2]}” is not a unit for ${column.title}.` };
}

/** Applies typed or pasted text to a copy. Returns { science } or { error } and never changes its input. */
export function editCell(science, column, text, { columns = [], sites = [] } = {}) {
  const raw = String(text ?? '').trim();
  const next = copyScience(science);
  if (column.kind === 'site') {
    const hit = sites.find((s) => [s.id, s.name, s.code].some((v) => v && String(v).toLowerCase() === raw.toLowerCase()));
    return hit || !raw ? { science: next, siteId: hit?.id ?? '' } : { error: `“${raw}” is not a monitoring site.` };
  }
  if (column.kind === 'lab') {
    const readings = labReadings(next, columns).filter((r) => r.stage === 'LAB');
    if (!readings.length) return raw ? { error: 'Enter a lab result first.' } : { science: next };
    const value = column.part === 'analyzed' && raw ? parseDate(raw) : raw;
    if (column.part === 'analyzed' && raw && (!value || value.length !== 16)) return { error: 'Enter a date and time, such as 2026-08-20 14:30.' };
    for (const r of readings) r[column.part] = value;
    return { science: next };
  }
  if (column.kind === 'reading' || column.kind === 'temperature' || column.kind === 'number') {
    const empty = !raw || resultMark(raw) === 'missing';
    // "NA" or "-" pasted over a saved result is not a deliberate clear. Only an empty cell removes one.
    const current = column.kind === 'reading' ? science.readings[column.key]?.value ?? markOf(science, column) : science.fields[column.key];
    if (raw && empty && current != null && current !== '') return { error: `“${raw}” would remove the saved result. Clear the cell to remove it.` };
    // "ND" is a result without a number. It is kept in the words used and takes the place of a number here.
    if (column.kind === 'reading' && resultMark(raw) === 'below_detection') {
      if (raw.length > 40) return { error: 'Use at most 40 characters.' };
      delete next.readings[column.key];
      next.fields['mark:' + column.key] = raw.replace(/\s+/g, ' ');
      return { science: next };
    }
    const parsed = empty ? {} : parseNumber(raw, column);
    if (parsed.error) return parsed;
    // A number typed without a unit means the unit the heading shows. Where this visit recorded the
    // result in another unit, the meaning is unclear (nitrate as NO₃ or as N differ 4.4 times), so ask.
    const saved = unitOf(science, column);
    if (!empty && !parsed.unit && column.unit && saved && saved !== column.unit && current != null && current !== '')
      return { error: `This visit recorded ${column.title} in ${SHEET_UNITS[saved] ?? saved}, and the column shows ${SHEET_UNITS[column.unit] ?? column.unit}. Type the unit, such as ${parsed.value} ${SHEET_UNITS[column.unit] ?? column.unit}.` };
    if (markOf(science, column)) next.fields['mark:' + column.key] = null;
    if (column.kind === 'number') next.fields[column.key] = empty ? null : parsed.value;
    else if (column.kind === 'temperature') {
      const unitKey = column.key.replace('value', 'unit');
      next.fields[column.key] = empty ? null : parsed.value;
      next.fields[unitKey] = empty ? null : parsed.unit ?? column.unit;
    } else if (empty) delete next.readings[column.key];
    else {
      const old = science.readings[column.key];
      next.readings[column.key] = { method: '', instrument: '', analyzed: '', exception: '', notes: '', stage: column.lab ? 'LAB' : '', ...old,
        value: parsed.value, unit: parsed.unit ?? column.unit };
    }
    return { science: next };
  }
  if (!raw) {
    if (column.kind === 'date') return { error: 'Every visit needs a collection date.' };
    next.fields[column.key] = null;
    return { science: next };
  }
  if (column.kind === 'date') {
    const value = parseDate(raw);
    if (!value) return { error: 'Use a date such as 2026-08-20 or 8/20/2026 10:15 AM.' };
    next.fields.collected = value;
  } else if (column.kind === 'choice') {
    const names = column.choices.map((c) => column.labels?.[c] ?? c);
    const exact = names.findIndex((c) => c.toLowerCase() === raw.toLowerCase());
    const starts = names.filter((c) => c.toLowerCase().startsWith(raw.toLowerCase()));
    const hit = exact >= 0 ? exact : starts.length === 1 ? names.indexOf(starts[0]) : -1;
    if (hit < 0) return { error: `Choose one of: ${names.join(', ')}.` };
    next.fields[column.key] = column.choices[hit];
  } else {
    if (raw.length > (column.max ?? 200)) return { error: `Use at most ${column.max ?? 200} characters.` };
    next.fields[column.key] = raw;
  }
  return { science: next };
}
const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const reading = (r) => (r ? [r.value === '' || r.value == null ? null : Number(r.value), r.unit, r.stage || '', r.analyzed || '', r.method || '', r.instrument || '', r.exception || '', r.notes || ''] : null);
export const sameReading = (a, b) => equal(reading(a), reading(b));

/** Keys that differ between two versions of a visit. Readings are prefixed so they never clash with fields. */
export function changedKeys(before, after) {
  const fields = new Set([...Object.keys(before.fields), ...Object.keys(after.fields)]);
  const readings = new Set([...Object.keys(before.readings), ...Object.keys(after.readings)]);
  return [
    ...[...fields].filter((k) => !equal(before.fields[k], after.fields[k])),
    ...[...readings].filter((k) => !sameReading(before.readings[k], after.readings[k])).map((k) => 'reading:' + k),
  ];
}
const pick = (science, key) => (key.startsWith('reading:') ? science.readings[key.slice(8)] : science.fields[key]);

/**
 * Cells someone else changed, given this sheet's copy before its own save, what it saved, and the copy now
 * stored. A cell this save wrote counts only when the stored value or unit differs from what was sent: the
 * server may fill a reading's method from the visit, which is not another person's change.
 */
export function othersChanges(before, saved, stored) {
  const ours = new Set(changedKeys(before, saved));
  const core = (science, key) => {
    const v = pick(science, key);
    return key.startsWith('reading:') ? (v ? [v.value === '' || v.value == null ? null : Number(v.value), v.unit] : null) : v;
  };
  // Saving also fills an empty method on the visit's other field readings. That is not news either.
  const filled = (a, b) => a && b && !a.method && b.method && sameReading({ ...a, method: b.method }, b);
  return changedKeys(before, stored).filter((key) => (ours.has(key)
    ? !equal(core(saved, key), core(stored, key))
    : !(key.startsWith('reading:') && filled(pick(before, key), pick(stored, key)))));
}

/**
 * A phone or another desk saved this visit while it had unsaved cells here. Untouched cells take the
 * incoming value; edited cells stay. `conflicts` lists cells that both sides changed to different values.
 */
export function rebase(oldBase, newBase, edited) {
  const merged = copyScience(newBase);
  const conflicts = [];
  const localKeys = changedKeys(oldBase, edited);
  // Entered temperature and its unit are one physical quantity. Never combine
  // one writer's magnitude with another writer's unit.
  const handled = new Set();
  for (const field of ['temp_entered_value', 'air_temp_entered_value']) {
    const keys = [field, field.replace('value', 'unit')];
    if (!keys.some((key) => localKeys.includes(key))) continue;
    const pair = (science) => keys.map((key) => science.fields[key]);
    if (!equal(pair(oldBase), pair(newBase)) && !equal(pair(edited), pair(newBase))) conflicts.push(...keys);
    for (const key of keys) {
      handled.add(key);
      if (Object.hasOwn(edited.fields, key)) merged.fields[key] = edited.fields[key];
      else delete merged.fields[key];
    }
  }
  for (const key of localKeys) {
    if (handled.has(key)) continue;
    const mine = pick(edited, key), theirs = pick(newBase, key), was = pick(oldBase, key);
    const agree = key.startsWith('reading:') ? sameReading : equal;
    if (!agree(theirs, was) && !agree(theirs, mine)) conflicts.push(key);
    if (key.startsWith('reading:')) {
      if (mine) merged.readings[key.slice(8)] = { ...mine };
      else delete merged.readings[key.slice(8)];
    } else merged.fields[key] = mine;
  }
  return { science: merged, conflicts };
}

/** Conflicts require a deliberate researcher decision, not another ordinary edit. */
export const canSaveEdit = (edit) => Object.keys(edit.errors).length === 0 && edit.conflicts.length === 0;

/** Keep other unsaved cells while choosing the latest saved values for conflicting keys. */
export function resolveSheetConflicts(base, edited, conflicts, keepMine) {
  const next = copyScience(edited);
  if (!keepMine) for (const key of conflicts) {
    if (key.startsWith('reading:')) {
      const name = key.slice(8), saved = base.readings[name];
      if (saved) next.readings[name] = { ...saved };
      else delete next.readings[name];
    } else if (Object.hasOwn(base.fields, key)) next.fields[key] = base.fields[key];
    else delete next.fields[key];
  }
  return next;
}

/**
 * Lays workbook results over a saved visit as unsaved cells. Blank workbook cells never clear a saved
 * result, equal results are skipped whatever their unit, and values this visit cannot hold are ignored.
 */
export function mergeIncoming(row, science, incoming, columns, note) {
  const next = copyScience(science);
  for (const column of columns) {
    if (locked(row, column)) continue;
    if (column.kind === 'reading' && incoming.readings[column.key]) {
      const theirs = incoming.readings[column.key], ours = next.readings[column.key];
      const [a, b] = [theirs, ours].map((r) => (r ? Number(r.value) * (column.scale?.[r.unit] ?? 1) : null));
      // The workbook brings a value, a unit and possibly an analysis time and method. A saved stage,
      // instrument, exception or note stays unless the saved reading has none.
      if (b === null || Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(b))) {
        const detail = (key, workbookFirst) => (workbookFirst ? theirs[key] || ours?.[key] : ours?.[key] || theirs[key]) || '';
        next.readings[column.key] = { ...ours, ...theirs, analyzed: detail('analyzed', true), method: detail('method', true),
          stage: detail('stage'), instrument: detail('instrument'), exception: detail('exception'), notes: detail('notes') };
        if (markOf(next, column)) next.fields['mark:' + column.key] = null;
      }
    }
    const temperature = { temp_entered_value: ['temp', 'C'], air_temp_entered_value: ['air', 'F'] }[column.key];
    if (temperature && incoming[temperature[0]] != null) {
      const trial = copyScience(next);
      trial.fields[column.key] = incoming[temperature[0]];
      trial.fields[column.key.replace('value', 'unit')] = temperature[1];
      const [a, b] = [trial, next].map((s) => cellKey(s, column, columns, ''));
      if (b === null || Math.abs(a - b) > 1e-6) next.fields = trial.fields;
    }
  }
  if (changedKeys(science, next).length && note && !locked(row, { corrections: true, kind: 'text' }) && !next.fields.revision_note) next.fields.revision_note = note.slice(0, 1000);
  return next;
}

/** Tab-separated text as Excel and Google Sheets put it on the clipboard, including quoted cells. */
export function parseClipboard(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const input = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < input.length; i += 1) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === '\t' || c === '\n') {
      rows.at(-1).push(cell);
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}
export const toClipboard = (rows) =>
  rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join('\t')).join('\n');

export function passes(key, filter) {
  if (!filter) return true;
  if (filter.empty === 'empty') return key === null;
  if (filter.empty === 'filled' && key === null) return false;
  if (filter.text && !String(key ?? '').includes(filter.text.toLowerCase())) return false;
  if (filter.min != null && !(typeof key === 'number' && key >= filter.min)) return false;
  return !(filter.max != null && !(typeof key === 'number' && key <= filter.max));
}
export function compareKeys(a, b) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1; // empty cells stay last in both directions
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
}

const median = (values) => {
  const a = [...values].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
/** Oxygen saturation in fresh water at sea level, mg/L (Benson and Krause 1984, as used by USGS DOTABLES). */
export function oxygenSaturation(celsius) {
  const t = celsius + 273.15;
  return Math.exp(-139.34411 + 1.575701e5 / t - 6.642308e7 / t ** 2 + 1.2438e10 / t ** 3 - 8.621949e11 / t ** 4);
}
const STORM_DRIVEN = new Set(['DISCHARGE_M3_S', 'SEDIMENT_MG_L']);
const short = (n) => String(Number(Number(n).toPrecision(4)));

/**
 * Statistical and cross-measurement checks. They point at cells to compare with the notebook. They
 * never change a value and say nothing about whether a visit should be approved.
 * rows: [{ id, siteId, siteName, science }]
 */
export function checkRows(rows, columns) {
  const found = [];
  const say = (row, key, message) => found.push({ id: row.id, key, message });
  const values = rows.map((row) => Object.fromEntries(columns.map((c) => [c.key, ['reading', 'temperature'].includes(c.kind) ? cellKey(row.science, c, columns, '') : null])));
  const bySite = new Map();
  rows.forEach((row, i) => bySite.set(row.siteId, [...(bySite.get(row.siteId) ?? []), i]));

  for (const [siteId, indexes] of bySite) {
    if (!siteId) continue;
    for (const c of columns.filter((x) => x.kind === 'reading')) {
      const points = indexes.map((i) => [i, values[i][c.key]]).filter(([, v]) => v !== null);
      if (points.length < 8) continue;
      // Flow and sediment rise many times over in a storm, so compare them by ratio instead of difference.
      const storm = STORM_DRIVEN.has(c.key);
      const at = storm ? (v) => Math.log(Math.max(v, 1e-6)) : (v) => v;
      const centre = median(points.map(([, v]) => v));
      const spread = 1.4826 * median(points.map(([, v]) => Math.abs(at(v) - at(centre))));
      if (!(spread > 0)) continue;
      const factor = c.scale?.[c.unit] ?? 1;
      for (const [i, v] of points) {
        if ((storm && v === 0) || Math.abs(at(v) - at(centre)) / spread <= 6) continue; // A dry stream is a real result.
        const slip = !storm && centre > 0 && [10, 100, 0.1, 0.01].some((f) => Math.abs(v / f - centre) <= 0.35 * centre);
        say(rows[i], c.key, `${short(v / factor)} is far from the usual ${short(centre / factor)} at this site (${points.length} visits).${slip ? ' Check the decimal point.' : ''}`);
      }
    }
    const days = new Map();
    for (const i of indexes) {
      const day = String(rows[i].science.fields.collected ?? '').slice(0, 10);
      if (day) days.set(day, [...(days.get(day) ?? []), i]);
    }
    for (const same of days.values()) if (same.length > 1) for (const i of same) say(rows[i], 'collected', 'Another visit has the same site and day.');
    const prints = new Map();
    for (const i of indexes) {
      const entries = Object.entries(rows[i].science.readings).filter(([, r]) => r.value !== '' && r.value != null);
      if (entries.length < 4) continue;
      const print = JSON.stringify(entries.map(([k, r]) => [k, Number(r.value), r.unit]).sort());
      prints.set(print, [...(prints.get(print) ?? []), i]);
    }
    for (const twins of prints.values()) if (twins.length > 1) for (const i of twins) say(rows[i], 'collected', 'Every reading matches another visit at this site. Check for a copied row.');
  }
  rows.forEach((row, i) => {
    const v = values[i], t = v.temp_entered_value;
    if (v.DO_MG_L !== null && v.DO_PERCENT !== null && t !== null && t > -1 && t < 40) {
      const implied = (100 * v.DO_MG_L) / oxygenSaturation(t);
      if (Math.abs(implied - v.DO_PERCENT) > 25) say(row, 'DO_PERCENT', `${short(v.DO_MG_L)} mg/L at ${short(t)} °C is about ${Math.round(implied)}% saturation, not ${short(v.DO_PERCENT)}%.`);
    }
    if (v.TDS_MG_L > 0 && v.CONDUCTIVITY_US_CM > 0) {
      const ratio = v.TDS_MG_L / v.CONDUCTIVITY_US_CM;
      if (ratio < 0.4 || ratio > 1) say(row, 'TDS_MG_L', `TDS is ${short(ratio)} times conductivity. Most fresh water falls between 0.5 and 0.8.`);
    }
    if (v.PH !== null && (v.PH < 0 || v.PH > 14)) say(row, 'PH', 'pH runs from 0 to 14.');
    for (const c of columns.filter((x) => x.kind === 'reading' && x.key !== 'ORP_MV')) if (v[c.key] < 0) say(row, c.key, 'This measurement cannot be negative.');
  });
  return found;
}

/** Sediment concentration from filter masses in grams and a sample volume in millilitres. */
export function sedimentConcentration({ before, after, volume }) {
  if (![before, after, volume].every((n) => typeof n === 'number' && Number.isFinite(n)) || volume <= 0 || before < 0 || after < before) return null;
  return Number((((after - before) * 1e6) / volume).toPrecision(12));
}
