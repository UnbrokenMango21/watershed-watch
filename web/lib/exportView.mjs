// Which records an export holds and how they are laid out. No React or Firebase, so node --test can exercise it.
import { easternLocal } from './csvExport.mjs';

export const EMPTY_FILTER = { scope: 'approved', sites: [], from: '', to: '', parameters: [], layout: 'visits', format: 'xlsx' };
export const PRESETS = [
  { id: 'analysis', name: 'Approved results for analysis', note: 'One line for each visit, one column for each measurement', filter: { ...EMPTY_FILTER } },
  { id: 'full', name: 'Approved results with full detail', note: 'One line for each reading, with units as entered, methods and times', filter: { ...EMPTY_FILTER, layout: 'readings' } },
  { id: 'chemistry', name: 'Approved lab chemistry', note: 'Chloride, sulfate, nitrate, phosphate and sediment', filter: { ...EMPTY_FILTER, layout: 'readings', parameters: ['CHLORIDE_MG_L', 'SULFATE_MG_L', 'NITRATE_MG_L', 'PHOSPHATE_MG_L', 'SEDIMENT_MG_L'] } },
  { id: 'everything', name: 'Everything, with status', note: 'Drafts and earlier revisions too. For checking, not for conclusions', filter: { ...EMPTY_FILTER, scope: 'all', layout: 'readings' } },
];
const text = (value) => (typeof value === 'string' ? value : '');

/** Reads a stored choice. Anything it does not know is dropped, so an old or edited copy cannot break the page. */
export function cleanFilter(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const list = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, 200) : []);
  const day = (value) => (/^\d{4}-\d\d-\d\d$/.test(text(value)) ? value : '');
  return {
    scope: f.scope === 'all' ? 'all' : 'approved', sites: list(f.sites), from: day(f.from), to: day(f.to), parameters: list(f.parameters),
    layout: f.layout === 'readings' ? 'readings' : 'visits', format: f.format === 'csv' ? 'csv' : 'xlsx',
  };
}

const date = (value) => easternLocal(value).slice(0, 10);
/** Whether a visit's own record falls inside the site and day limits. Days are Eastern and both ends count. */
export function visitMatches(submission, filter) {
  if (filter.sites.length && !filter.sites.includes(submission.site_id)) return false;
  if (!filter.from && !filter.to) return true;
  return [submission.latest_collected_at, submission.desktop_collected_at].some((value) => {
    const day = date(value);
    return day && (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
  });
}

/** Keeps the readings asked for. A revision that has none of them leaves the file. */
export function narrowRows(rows, filter) {
  return rows.filter((row) => {
    const day = String(row.collected_at_eastern ?? '').slice(0, 10);
    if ((filter.from && (!day || day < filter.from)) || (filter.to && (!day || day > filter.to))) return false;
    return !filter.parameters.length || filter.parameters.includes(row.parameter_code);
  });
}

const VISIT_COLUMNS = ['site_code', 'site_name', 'county', 'watershed', 'collected_at_eastern', 'time_known', 'submission_status', 'approved_revision', 'latitude', 'longitude', 'gps_accuracy_m', 'weather_condition', 'precipitation', 'water_clarity', 'water_color', 'flow_condition', 'riparian_buffer', 'air_temp_entered_value', 'air_temp_entered_unit', 'collector_name_recorded', 'test_type', 'schema_version', 'below_detection', 'submission_id', 'revision_id', 'revision_no'];
const UNIT = { degC: '°C', 'uS/cm': 'µS/cm', percent: '%', 'm3/s': 'm³/s' };

/** One line for each revision, one column for each measurement, in the catalog's unit. */
export function wideRows(rows) {
  const headings = new Map(), visits = new Map();
  for (const row of rows) {
    if (!visits.has(row.revision_id)) visits.set(row.revision_id, { row, values: new Map() });
    if (!row.parameter_code) continue;
    const unit = UNIT[row.canonical_unit] ?? row.canonical_unit;
    headings.set(row.parameter_code, unit && unit !== 'pH' ? `${row.parameter_name} (${unit})` : row.parameter_name);
    visits.get(row.revision_id).values.set(row.parameter_code, row.canonical_value);
  }
  const order = ['WATER_TEMP_C', 'PH', 'DO_MG_L', 'DO_PERCENT', 'CONDUCTIVITY_US_CM', 'TDS_MG_L', 'ORP_MV', 'WATER_DEPTH_M', 'DISCHARGE_M3_S', 'CHLORIDE_MG_L', 'SULFATE_MG_L', 'NITRATE_MG_L', 'PHOSPHATE_MG_L', 'SEDIMENT_MG_L'];
  const rank = (code) => (order.includes(code) ? order.indexOf(code) : order.length);
  const codes = [...headings.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const split = VISIT_COLUMNS.indexOf('latitude');
  // Every line gets every column, so a measurement missing from the first visit cannot lose its column.
  return [...visits.values()].map(({ row, values }) => Object.fromEntries([
    ...VISIT_COLUMNS.slice(0, split).map((key) => [key, row[key] ?? null]),
    ...codes.map((code) => [headings.get(code), values.get(code) ?? null]),
    ...VISIT_COLUMNS.slice(split).map((key) => [key, row[key] ?? null]),
  ]));
}

/** What the file says about itself, so it still makes sense after someone copies it elsewhere. */
export function aboutLines({ filter, rows, visits, siteNames, parameterNames, now }) {
  return [
    'Watershed Watch private data export',
    `Created ${now.toISOString()} (UTC)`,
    filter.scope === 'approved' ? 'Only revisions that a supervisor approved and that are still current.' : 'Includes drafts, earlier revisions and records nobody has approved. Read the status columns before using a value.',
    `Sites: ${siteNames.length ? siteNames.join(', ') : 'all'}`,
    `Collected: ${filter.from || filter.to ? `${filter.from || 'the first record'} to ${filter.to || 'today'}, both included` : 'any date'}`,
    `Measurements: ${parameterNames.length ? parameterNames.join(', ') : 'all'}`,
    `${rows} lines from ${visits} visits.`,
    'Times ending in “eastern” are US Eastern. Times ending in “utc” are UTC. time_known is false when only the date was recorded.',
    'Canonical values are in the unit beside or above them. Entered values are exactly what was typed, in the entered unit. Nitrate is as N and phosphate as P.',
    'An empty cell means no result was recorded. It does not mean zero. The below_detection column lists results reported as not detected, in the words used.',
    'This file is for the project team. Do not publish it.',
  ];
}
