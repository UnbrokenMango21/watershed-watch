// Supervisor workbook import engine (pure; no Firebase access).
//
// Turns spreadsheet rows into the same submission / revision / measurement documents the field apps
// write, so imported readings go through the same validation, human review and publication path.
// Nothing is guessed: every column must map to a known field, every site must match the catalog
// exactly (by workbook site ID and an approved name or alias), and every cell must parse. Any
// problem is reported per row and blocks the whole import until it is fixed or the row is excluded.

import { createHash } from 'node:crypto';
import { resultMark } from './qualifier.mjs';

export const IMPORT_SCHEMA_VERSION = '0.2.0';
export const IMPORT_APP_VERSION = 'workbook-import-1';

// Entered-unit scale into canonical units, identical to validation/engine.mjs.
const SCALE = {
  'mg-no3-l': 14 / 62,
  'mg-n-l': 1,
  'mg-po4-l': 0.326315789,
  'mg-p-l': 1,
};

// Column vocabulary. `match` is compared against the normalized header (lowercase, units and
// punctuation removed). Unknown headers are errors, never silently ignored.
export const COLUMN_SPECS = [
  { key: 'site_id', match: ['siteid', 'site id', 'site'], kind: 'site_id', required: true },
  { key: 'site_name', match: ['sitename', 'site name', 'site info'], kind: 'text', required: true },
  { key: 'test_type', match: ['test type'], kind: 'text' },
  { key: 'collected_by', match: ['data collected by', 'collected by'], kind: 'text' },
  { key: 'review_status', match: ['review status'], kind: 'text' },
  { key: 'review_comment', match: ['review comment'], kind: 'text' },
  { key: 'latitude', match: ['latitude', 'lat'], kind: 'number' },
  { key: 'longitude', match: ['longitude', 'lon', 'long'], kind: 'number' },
  { key: 'date', match: ['date', 'sample date', 'collection date'], kind: 'date', required: true },
  { key: 'weather', match: ['weather condition', 'weather'], kind: 'text' },
  // The 2025 workbook's "Temp (F)" is air temperature (it is the Weather/°F column of the per-site
  // sheets and never equals Temp_C). It is kept as a note, not as water temperature.
  { key: 'air_temp_f', match: ['temp f', 'air temp f', 'air temperature f'], kind: 'number' },
  { key: 'water_temp_c', match: ['temp c', 'temp_c', 'water temp c', 'temperature c'], kind: 'number' },
  { key: 'PH', match: ['ph'], kind: 'measurement', parameter: 'PH', display: 'pH', unit: 'pH', entered: 'ph-standard', stage: 'FIELD' },
  { key: 'DO_PERCENT', match: ['do %', 'do percent', 'do saturation'], kind: 'measurement', parameter: 'DO_PERCENT', display: 'Dissolved Oxygen Saturation', unit: 'percent', entered: 'percent', stage: 'FIELD' },
  { key: 'DO_MG_L', match: ['do ppm', 'do mg l', 'do mgl'], kind: 'measurement', parameter: 'DO_MG_L', display: 'Dissolved Oxygen', unit: 'mg/L', entered: 'mg-o2-l', stage: 'FIELD' },
  { key: 'CONDUCTIVITY_US_CM', match: ['conductivity us cm', 'conductivity', 'specific conductance'], kind: 'measurement', parameter: 'CONDUCTIVITY_US_CM', display: 'Conductivity', unit: 'uS/cm', entered: 'us-cm', stage: 'FIELD' },
  { key: 'TDS_MG_L', match: ['tds ppm', 'tds mg l', 'tds'], kind: 'measurement', parameter: 'TDS_MG_L', display: 'Total Dissolved Solids', unit: 'mg/L', entered: 'mg-l', stage: 'FIELD' },
  { key: 'ORP_MV', match: ['orp mv', 'orp mc', 'orp'], kind: 'measurement', parameter: 'ORP_MV', display: 'ORP', unit: 'mV', entered: 'mv', stage: 'FIELD' },
  { key: 'CHLORIDE_MG_L', match: ['chloride mg l', 'choride mg l', 'chloride'], kind: 'measurement', parameter: 'CHLORIDE_MG_L', display: 'Chloride', unit: 'mg/L', entered: 'mg-l', stage: 'LAB' },
  { key: 'SULFATE_MG_L', match: ['sulphate mg l', 'sulfate mg l', 'sulphate', 'sulfate'], kind: 'measurement', parameter: 'SULFATE_MG_L', display: 'Sulfate', unit: 'mg/L', entered: 'mg-l', stage: 'LAB' },
  { key: 'NITRATE_MG_L', match: ['nitrate mg l', 'nitrate', 'nitrate mg l as n'], kind: 'measurement', parameter: 'NITRATE_MG_L', display: 'Nitrate', unit: 'mg/L as N', basisDependent: 'nitrate', stage: 'LAB' },
  { key: 'PHOSPHATE_MG_L', match: ['phosphate mg l', 'phosphate', 'phosphate mg l as p'], kind: 'measurement', parameter: 'PHOSPHATE_MG_L', display: 'Phosphate', unit: 'mg/L as P', basisDependent: 'phosphate', stage: 'LAB' },
  { key: 'SEDIMENT_MG_L', match: ['sediment mg l', 'sediment mgl'], kind: 'measurement', parameter: 'SEDIMENT_MG_L', display: 'Sediment', unit: 'mg/L', entered: 'mg-l', stage: 'LAB' },
  { key: 'DISCHARGE_M3_S', match: ['q m3 s', 'q', 'discharge', 'flow m3 s'], kind: 'measurement', parameter: 'DISCHARGE_M3_S', display: 'Discharge / Flow', unit: 'm3/s', entered: 'm3-s', stage: 'FIELD' },
  { key: 'WATER_DEPTH_M', match: ['depth m', 'water depth m', 'water depth'], kind: 'measurement', parameter: 'WATER_DEPTH_M', display: 'Water Depth', unit: 'm', entered: 'm', stage: 'FIELD' },
  // Columns in a lab export that an import does not read. Each is reported to the person importing.
  ...['Time', 'Visit status', 'Visit ID', 'Progress', 'Reason for change', 'Lab analyzed', 'Lab method', 'Precipitation', 'Clarity', 'Flow', 'Field method', 'Notes']
    .map((title) => ({ key: `export:${title}`, match: [title.toLowerCase()], kind: 'reference', title })),
];

const FIELD_TITLES = {
  site_id: 'Site ID', site_name: 'Site name', test_type: 'Test type', collected_by: 'Collected by', review_status: 'Review status', review_comment: 'Review comment',
  latitude: 'Latitude', longitude: 'Longitude', date: 'Collection date', weather: 'Weather', air_temp_f: 'Air temperature (°F)', water_temp_c: 'Water temperature (°C)',
};

// 2025 workbook weather words → 0.2.0 vocabulary. Anything unlisted is an error until mapped.
// Rain intensity was not recorded, so rain maps to Other with the original words kept in the notes.
export const WEATHER_MAP = {
  sunny: 'Clear',
  clear: 'Clear',
  cloudy: 'Cloudy',
  'partly cloudy': 'Partly Cloudy',
  overcast: 'Overcast',
  'sunny/windy': 'Windy',
  'cloudy/windy': 'Windy',
  windy: 'Windy',
  'cloudy/rainy': 'Other',
  rain: 'Other',
  rainy: 'Other',
  foggy: 'Other',
  'foggy/no sun': 'Other',
  frozen: 'Other',
  snow: 'Snow',
  'sunny/clear': 'Clear',
  'light rain': 'Light Rain',
  'heavy rain': 'Heavy Rain',
  other: 'Other',
  unknown: 'Unknown',
};


export function normalizeHeader(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[µμ]/g, 'u')
    .replace(/m³|m3/g, 'm3')
    .replace(/[()[\]/°_.,:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What a person may choose when a heading is not recognized. */
export const COLUMN_CHOICES = COLUMN_SPECS.filter((s) => s.kind !== 'reference').map((s) => ({
  key: s.key, title: s.display ? `${s.display}${s.basisDependent ? '' : ` (${s.unit})`}` : FIELD_TITLES[s.key], required: Boolean(s.required),
}));

/**
 * @param {unknown[]} headers
 * @param {Record<string, string>} [choices] column number -> field key, or '' to leave the column out.
 *   A choice wins over the heading, so a person can correct a wrong guess. Nothing else is assumed.
 */
export function mapColumns(headers, choices = {}) {
  const mapping = new Map();
  const errors = [];
  const used = new Set();
  headers.forEach((header, index) => {
    if (header == null || String(header).trim() === '') return;
    const norm = normalizeHeader(header);
    if (choices[index] === '') { mapping.set(index, { key: `left-out:${index}`, kind: 'reference', title: String(header).trim() }); return; }
    const spec = choices[index] ? COLUMN_SPECS.find((s) => s.key === choices[index] && s.kind !== 'reference') : COLUMN_SPECS.find((s) => s.match.includes(norm))
      ?? COLUMN_SPECS.find((s) => s.match.some((m) => m.length > 3 && norm === m.replace(/ /g, '')));
    if (!spec) {
      errors.push(`Column "${header}" is not recognized. Add it to the import vocabulary or remove it.`);
      return;
    }
    if (used.has(spec.key)) {
      errors.push(`Column "${header}" maps to ${spec.key}, which another column already uses.`);
      return;
    }
    used.add(spec.key);
    mapping.set(index, spec);
  });
  for (const spec of COLUMN_SPECS.filter((s) => s.required)) {
    if (!used.has(spec.key)) errors.push(`Required column for ${spec.key} is missing.`);
  }
  return { mapping, errors };
}

export function parseCell(raw) {
  if (raw == null) return { state: 'missing' };
  if (typeof raw === 'number') return Number.isFinite(raw) ? { state: 'value', value: raw } : { state: 'invalid', raw };
  if (raw instanceof Date) return { state: 'date', value: raw };
  const text = String(raw).trim();
  const mark = resultMark(text);
  if (mark === 'missing') return { state: 'missing', raw: text || null };
  if (mark === 'below_detection') return { state: 'below_detection', raw: text };
  const n = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text.replace(/,/g, '')) : NaN;
  if (text !== '' && Number.isFinite(n)) return { state: 'value', value: n };
  return { state: 'invalid', raw: text };
}

/**
 * The calendar day a date cell names, as yyyy-mm-dd, or null. A date cell, or ISO text with or without a
 * time of day (the lab sheet's CSV export writes "2026-08-20T10:15"). The time of day is never kept.
 */
export function calendarDay(raw) {
  if (raw instanceof Date) return Number.isFinite(+raw) ? raw.toISOString().slice(0, 10) : null;
  const m = typeof raw === 'string' && /^(\d{4}-\d{2}-\d{2})(?:[T ]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(raw.trim());
  if (!m) return null;
  const date = new Date(`${m[1]}T00:00:00Z`);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === m[1] ? m[1] : null;
}

// A calendar date with no time of day. Stored at 12:00 America/New_York (16:00 or 17:00 UTC) and
// flagged time_known=false / time_imputed=true, exactly as the validation engine expects.
export function calendarDateNoon(date) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  // Eastern daylight time runs from the second Sunday of March to the first Sunday of November.
  const secondSundayMarch = 1 + ((7 - new Date(Date.UTC(y, 2, 1)).getUTCDay()) % 7) + 7;
  const firstSundayNov = 1 + ((7 - new Date(Date.UTC(y, 10, 1)).getUTCDay()) % 7);
  const t = Date.UTC(y, m, d);
  const dst = t >= Date.UTC(y, 2, secondSundayMarch) && t < Date.UTC(y, 10, firstSundayNov);
  return new Date(Date.UTC(y, m, d, dst ? 16 : 17));
}

export function stableId(...parts) {
  const h = createHash('sha256').update(parts.join('|')).digest('hex');
  // UUID-shaped so it looks like every other document ID; deterministic so a re-run never duplicates.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const r = 6371008.8; const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

function siteKey(value) {
  // NFC, so "ä" typed as one character or as "a" and a combining mark is the same name.
  return String(value ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * @param {object} args
 * @param {Array<Array<unknown>>} args.rows  sheet rows including the header row
 * @param {string} args.fileName
 * @param {string} args.fileSha256
 * @param {Array<object>} args.sites  siteCatalog docs with workbook_site_id and workbook_names
 * @param {{nitrate: 'mg-no3-l'|'mg-n-l', phosphate: 'mg-po4-l'|'mg-p-l'}} args.basis
 * @param {Map<string, Map<string, {qualifier: string, sheet: string, row: number, file?: string|null}>|Set<string>>} [args.belowDetection]
 *   "siteId|yyyy-mm-dd" -> parameter codes reported below detection on a companion sheet, with the cell text and where it was
 * @param {string} args.importerUid
 * @param {Date} args.now
 */
export function buildImportPlan({ rows, sheetName = 'Sheet1', fileName, fileSha256, sites, basis, belowDetection = new Map(), importerUid, now = new Date(), staging = false, columns = {} }) {
  const errors = [];
  const warnings = [];
  const records = [];
  if (!basis?.nitrate || !basis?.phosphate) errors.push('Nitrate and phosphate reporting basis must be stated before import.');
  const [header, ...body] = rows;
  const { mapping, errors: columnErrors } = mapColumns(header ?? [], columns);
  errors.push(...columnErrors);
  if (columnErrors.length) return { records, errors, warnings, summary: null };

  // A heading that names its chemical basis must agree with the basis chosen for the file.
  for (const [index, spec] of mapping) {
    const expected = spec.basisDependent && / as (?:n|p)$/.test(normalizeHeader(header[index])) ? (spec.basisDependent === 'nitrate' ? 'mg-n-l' : 'mg-p-l') : null;
    if (expected && basis?.[spec.basisDependent] !== expected) errors.push(`The heading "${header[index]}" states its basis. Choose the same basis for ${spec.display}.`);
  }
  if (errors.length) return { records, errors, warnings, summary: null };

  const byWorkbookId = new Map(sites.map((s) => [String(s.workbook_site_id), s]));
  const seen = new Set();

  body.forEach((cells, i) => {
    const rowNumber = i + 2;
    if (!cells || cells.every((c) => c == null || String(c).trim() === '')) return;
    const rowErrors = [];
    if(cells.slice(header.length).some(c=>c!=null&&String(c).trim()))rowErrors.push('Row contains data beyond the header. Check column alignment.');
    const get = {};
    for (const [index, spec] of mapping) get[spec.key] = cells[index];

    const wbSite = String(get.site_id ?? '').trim();
    const site = byWorkbookId.get(wbSite);
    if (!site) rowErrors.push(`Site ID "${wbSite}" is not in the site catalog.`);
    else {
      const names = new Set([site.workbook_name, ...(site.workbook_aliases ?? [])].map(siteKey));
      if (!names.has(siteKey(get.site_name))) rowErrors.push(`Site name "${get.site_name}" does not match catalog site ${wbSite}. Confirm it as an alias before importing.`);
    }
    // Row coordinates (decimal degrees) become the reading's location. They must sit within four
    // site tolerances of the catalog site, or the row belongs to a different or new site.
    const latCell = parseCell(get.latitude);
    const lonCell = parseCell(get.longitude);
    let point = null;
    if (latCell.state === 'value' && lonCell.state === 'value') {
      const [lat, lon] = [latCell.value, lonCell.value];
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) rowErrors.push(`Coordinates ${lat}, ${lon} are not valid decimal degrees.`);
      else if (lat > 39 && lat < 43 && lon > 0) rowErrors.push(`Longitude ${lon} is positive; Pennsylvania longitudes are negative (west).`);
      else point = { lat, lon };
    } else if (latCell.state !== 'missing' || lonCell.state !== 'missing') rowErrors.push('Provide both latitude and longitude in decimal degrees, or leave both empty.');
    if (site && point) {
      const distance = haversineMeters(point.lat, point.lon, site.latitude, site.longitude);
      const tolerance = site.site_tolerance_m ?? 30;
      if (distance > 4 * tolerance) rowErrors.push(`Coordinates are ${Math.round(distance)} m from catalog site ${wbSite}; propose a new site or correct the row.`);
    }

    const dateCell = parseCell(get.date);
    const calendar = calendarDay(get.date);
    let date = calendar ? new Date(`${calendar}T00:00:00Z`) : null;
    if (!date && dateCell.state === 'value') rowErrors.push('Date is a number, not a date. Format the column as a date.');
    if (!date) rowErrors.push(`Date "${get.date ?? ''}" could not be read.`);
    if (date && date > now) rowErrors.push('Date is in the future.');

    const weatherRaw = String(get.weather ?? '').trim();
    const weather = weatherRaw ? WEATHER_MAP[weatherRaw.toLowerCase()] : 'Unknown';
    if (weatherRaw && !weather) rowErrors.push(`Weather "${weatherRaw}" has no agreed mapping.`);

    const status = String(get.review_status ?? '').trim().toLowerCase();
    if (!staging && status && status !== 'approved') rowErrors.push(`Review status "${get.review_status}" is not "approved"; only reviewed rows are imported.`);

    const dayKey = date ? date.toISOString().slice(0, 10) : null;
    const dup = site && dayKey ? `${site.site_id}|${dayKey}` : null;
    if (dup && seen.has(dup)) rowErrors.push(`Duplicate reading for ${site.site_id} on ${dayKey}.`);
    if (dup) seen.add(dup);

    const air = parseCell(get.air_temp_f);
    const water = parseCell(get.water_temp_c);
    if (['invalid', 'below_detection'].includes(air.state)) rowErrors.push(`Air temperature "${air.raw}" is not a number.`);
    if (['invalid', 'below_detection'].includes(water.state)) rowErrors.push(`Water temperature "${water.raw}" is not a number.`);

    const measurements = [];
    const bdlNotes = [];
    const bdl = [];
    const knownBdl = dup ? belowDetection.get(dup) ?? new Map() : new Map();
    for (const [, spec] of mapping) {
      if (spec.kind !== 'measurement') continue;
      const cell = parseCell(get[spec.key]);
      if (cell.state === 'invalid') { rowErrors.push(`${spec.display} "${cell.raw}" is not a number.`); continue; }
      // A blank cell is only below detection when a companion sheet says so; a measured 0 stays a value.
      const elsewhere = cell.state === 'missing' && knownBdl.has(spec.parameter);
      if (cell.state === 'below_detection' || elsewhere) {
        const found = elsewhere && typeof knownBdl.get === 'function' ? knownBdl.get(spec.parameter) : null;
        const source = elsewhere
          ? { kind: 'companion', sheet: found?.sheet ?? null, row: found?.row ?? null, file: found?.file ?? null }
          : { kind: 'main', sheet: sheetName, row: rowNumber, file: fileName ?? null };
        const qualifier = elsewhere ? found?.qualifier ?? 'BDL' : cell.raw;
        bdl.push({ parameter_code: spec.parameter, display_name: spec.display, qualifier, source });
        bdlNotes.push(`${spec.display} (${qualifier}, ${source.file && source.kind === 'companion' ? source.file + ' ' : ''}sheet "${source.sheet ?? '?'}" row ${source.row ?? '?'})`);
        continue;
      }
      // Both import paths refuse the row: storing the value would hide the companion mark from review.
      if (cell.state === 'value' && knownBdl.has(spec.parameter)) {
        const mark = typeof knownBdl.get === 'function' ? knownBdl.get(spec.parameter) : null;
        const where = mark?.sheet ? ` (${mark.file ? mark.file + ' ' : ''}sheet "${mark.sheet}" row ${mark.row ?? '?'}${mark.qualifier ? ', ' + mark.qualifier : ''})` : '';
        rowErrors.push(`${spec.display} is ${cell.value} here but below detection on a companion sheet${where}. Reconcile the two before importing.`);
        continue;
      }
      if (cell.state !== 'value') continue;
      if (cell.value < 0 && spec.parameter !== 'ORP_MV') { rowErrors.push(`${spec.display} ${cell.value} is negative.`); continue; }
      const entered = spec.basisDependent ? basis?.[spec.basisDependent] : spec.entered;
      const value = spec.basisDependent ? cell.value * (SCALE[entered] ?? NaN) : cell.value;
      const lab = spec.stage === 'LAB';
      measurements.push({
        measurement_id: `m-${spec.parameter}`,
        parameter_code: spec.parameter,
        display_name: spec.display,
        value,
        unit_code: spec.unit,
        entered_value: cell.value,
        entered_unit_code: entered,
        method_name: staging ? null : lab ? 'Penn State laboratory analysis (supervisor workbook)' : 'Field meter (supervisor workbook)',
        instrument_name: null,
        // The reporting basis lives in entered_unit_code (e.g. mg-no3-l) with the canonical value as N/P.
        // A qualifier would mark the value as needing interpretation and block publication.
        qualifier: null,
        notes: lab
          ? `Analysis time absent from the workbook. Confirm in the lab record.${spec.basisDependent ? ` Workbook value reported as ${entered === 'mg-no3-l' ? 'NO3' : entered === 'mg-po4-l' ? 'PO4' : entered === 'mg-n-l' ? 'N' : 'P'}; stored as ${spec.unit}.` : ''}`
          : null,
        analysis_stage: lab ? 'LAB' : null,
        analyzed_at: null,
        field_exception_reason: null,
      });
    }

    if (rowErrors.length) {
      errors.push(...rowErrors.map((e) => `${sheetName} row ${rowNumber}: ${e}`));
      return;
    }

    const collectedAt = calendarDateNoon(date);
    const submissionId = stableId('workbook-import', site.site_id, dayKey);
    const revisionId = stableId('workbook-import-rev1', site.site_id, dayKey);
    const eventId = stableId('workbook-import-event', site.site_id, dayKey);
    const noteParts = [
      `Imported from ${fileName} (${sheetName} row ${rowNumber}, sha256 ${fileSha256.slice(0, 12)}).`,
      status ? 'Source review label: ' + status.slice(0, 80) + '. Independent review required.' : null,
      weatherRaw ? `Workbook weather: ${weatherRaw}.` : null,
      air.state === 'value' ? `Workbook air temperature: ${air.value} °F.` : null,
      bdlNotes.length ? `Below detection limit: ${bdlNotes.join(', ')}.` : null,
      staging ? 'Time of day and location accuracy are absent from the source. Confirm the sampling location and uncertainty before submitting.' :
      point ? `Time of day not recorded. Location from the workbook latitude/longitude; no device accuracy recorded, uncertainty set to the site tolerance (${site.site_tolerance_m ?? 30} m).` : `Time of day not recorded. No coordinates in the row: location is the catalog site position, uncertainty set to the site tolerance (${site.site_tolerance_m ?? 30} m).`,
    ].filter(Boolean);
    const tempC = water.state === 'value' ? water.value : null;
    if (!measurements.length && tempC == null && !bdlNotes.length) {
      warnings.push(`${sheetName} row ${rowNumber}: no measured values; row left out (nothing to review or publish).`);
      return;
    }

    const stagedFields = staging ? {
      schema_version:'0.3.0',
      weather_condition:({'Clear':'Sunny/Clear','Partly Cloudy':'Partly Cloudy', Cloudy:'Cloudy',Snow:'Snow','Light Rain':'Light Rain','Heavy Rain':'Heavy Rain'})[weather] ?? 'Unknown',
      water_color:null, water_clarity:'Unknown', precipitation:'Unknown',
      air_temp_entered_value:air.state==='value'?air.value:null,
      air_temp_entered_unit:air.state==='value'?'F':null,
      air_temp_c:air.state==='value'?(air.value-32)*5/9:null,
      latitude:point?.lat??null, longitude:point?.lon??null, gps_accuracy_m:null,
      site_distance_m:point?haversineMeters(point.lat,point.lon,site.latitude,site.longitude):null,
      data_collected_by:String(get.collected_by??'').trim()||null,
      test_type:String(get.test_type??'').trim()==='In-situ/Penn State Lab'?'Mixed In-situ + Lab':null,
      method_name:null,
    }:{};
    records.push({
      rowNumber,
      siteId: site.site_id,
      day: dayKey,
      belowDetection: bdl,
      submission: {
        submission_id: submissionId,
        event_id: eventId,
        collector_user_id: importerUid,
        site_id: site.site_id,
        status: 'SUBMITTED',
        current_revision_id: revisionId,
        current_revision_no: 1,
        latest_collected_at: collectedAt,
        created_at: now,
        updated_at: now,
        submitted_at: now,
        schema_version: staging?'0.3.0':IMPORT_SCHEMA_VERSION,
        mobile_app_version: IMPORT_APP_VERSION,
        import_source: { kind: 'SUPERVISOR_WORKBOOK', file_name: fileName, file_sha256: fileSha256, sheet: sheetName, row: rowNumber },
      },
      revision: {
        revision_id: revisionId,
        revision_no: 1,
        submission_id: submissionId,
        event_id: eventId,
        collector_user_id: importerUid,
        site_id: site.site_id,
        revision_status: 'SUBMITTED',
        created_at: now,
        submitted_at: now,
        collected_at: collectedAt,
        time_known: false,
        time_imputed: true,
        latitude: point?.lat ?? site.latitude,
        longitude: point?.lon ?? site.longitude,
        // No GPS fix exists for workbook rows. The reading was taken at the catalog site, so the
        // stated uncertainty is the site tolerance, not an invented device accuracy.
        gps_accuracy_m: site.site_tolerance_m ?? 30,
        site_distance_m: 0,
        weather_condition: weather,
        water_color: 'Unknown',
        flow_condition: 'Unknown',
        collection_stage: 'READY_FOR_REVIEW',
        data_collected_by: String(get.collected_by ?? '').trim() || 'Student/Researcher',
        test_type: 'Mixed In-situ + Lab',
        test_type_other: null,
        method_name: 'Field meter and Penn State laboratory analysis (supervisor workbook)',
        instrument_name: null,
        instrument_other: null,
        temp_entered_value: tempC,
        temp_entered_unit: tempC == null ? null : 'C',
        temp_c: tempC,
        temp_f: tempC == null ? null : Math.round((tempC * 9 / 5 + 32) * 100) / 100,
        field_notes_original: noteParts.join(' '),
        schema_version: IMPORT_SCHEMA_VERSION,
        mobile_app_version: IMPORT_APP_VERSION,
        ...stagedFields,
      },
      measurements,
    });
  });

  const perSite = {};
  for (const r of records) perSite[r.siteId] = (perSite[r.siteId] ?? 0) + 1;
  return {
    records: errors.length && !staging ? [] : records,
    errors,
    warnings,
    summary: {
      rows: body.filter((c) => c && c.some((v) => v != null && String(v).trim() !== '')).length,
      ready: errors.length ? 0 : records.length,
      perSite,
      measurements: records.reduce((n, r) => n + r.measurements.length, 0),
    },
  };
}
