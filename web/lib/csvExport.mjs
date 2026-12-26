// Private supervisor CSV export for the QC console. Pure and Firebase-free so it can be unit-tested
// with node --test (tests/qc/csv_export.test.mjs).
//
// The export runs in the browser under the signed-in reviewer's own credentials. Every record it
// contains was read through firebase/firestore.rules, which allow these reads only for an active
// QC_REVIEWER or ADMIN profile. Nothing here widens that boundary.
//
// Contents: one row per stored reading (water temperature from the revision, then each measurement
// document), with the canonical value and unit, the value and unit exactly as entered, and the
// analysis stage and time. A revision with no readings still gets one row so its observation is not
// lost. Values are written exactly as stored; nothing is converted or rounded.
//
// Deliberately omitted: collector and reviewer UIDs, reviewer comments, free-text field and
// measurement notes, discussion messages, storage paths and any credential. The collector name
// columns repeat what the console already shows reviewers (the verified profile name in the queue
// and the name recorded on the revision).

import { hasVerifiedCollectorProfile } from './queueFilters.mjs';

/** Statuses that follow a human approval. Approval and publication success remain separate. */
export const APPROVED_STATUSES = ['APPROVED', 'PUBLISHING', 'PUBLISH_FAILED', 'PUBLISHED'];

/**
 * True only for the revision a human approved, and only while it is still the current revision.
 * Mirrors the publisher's own eligibility check (publication/transform.mjs).
 */
export function isApprovedRevision(submission, revisionId) {
  return Boolean(submission)
    && APPROVED_STATUSES.includes(submission.status)
    && submission.review_decision === 'APPROVE'
    && typeof revisionId === 'string' && revisionId.length > 0
    && submission.reviewed_revision_id === revisionId
    && submission.current_revision_id === revisionId;
}

export const EXPORT_COLUMNS = [
  'submission_id',
  'revision_id',
  'revision_no',
  'revision_status',
  'is_current_revision',
  'submission_status',
  'approved_revision',
  'reviewed_at_utc',
  'site_id',
  'site_code',
  'site_name',
  'county',
  'watershed',
  'collected_at_utc',
  'collected_at_eastern',
  'time_known',
  'time_imputed',
  'submitted_at_utc',
  'collector_display_name',
  'collector_name_recorded',
  'latitude',
  'longitude',
  'gps_accuracy_m',
  'site_distance_m',
  'weather_condition',
  'water_color',
  'water_clarity',
  'precipitation',
  'flow_condition',
  'riparian_buffer',
  'air_temp_entered_value',
  'air_temp_entered_unit',
  'below_detection',
  'collection_stage',
  'test_type',
  'test_type_other',
  'revision_method_name',
  'revision_instrument_name',
  'schema_version',
  'overall_quality_score',
  'parameter_code',
  'parameter_name',
  'canonical_value',
  'canonical_unit',
  'entered_value',
  'entered_unit',
  'analysis_stage',
  'analyzed_at_utc',
  'field_exception_reason',
  'measurement_method_name',
  'measurement_instrument_name',
  'qualifier',
  'entered_at_utc',
  'lab_sample_id',
];

/** Leading characters that a spreadsheet can read as the start of a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Neutralises spreadsheet formula injection in a text cell by prefixing a single quote, following
 * the OWASP CSV injection guidance. Only text is prefixed: numbers are written from typed numeric
 * fields, so a negative reading such as -0.4 stays a number instead of becoming text.
 */
export function protectFormula(text) {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function toDate(value) {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.valueOf()) ? null : value;
  if (typeof value === 'object' && typeof value.toDate === 'function') {
    const date = value.toDate();
    return date instanceof Date && !Number.isNaN(date.valueOf()) ? date : null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? null : date;
  }
  return null;
}

/** ISO 8601 in UTC, or empty when the timestamp is missing or unreadable. */
export function isoUtc(value) {
  return toDate(value)?.toISOString() ?? '';
}

const easternParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
});

/** "2026-10-15 14:05 EDT" in the watershed's local time, or empty. */
export function easternLocal(value) {
  const date = toDate(value);
  if (!date) return '';
  const parts = Object.fromEntries(easternParts.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} ${parts.timeZoneName}`;
}

/** One CSV field: typed values are written plainly, text is formula-protected and quoted when needed. */
export function csvCell(value) {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const text = protectFormula(String(value));
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The whole file. A UTF-8 byte order mark lets Excel read unit symbols and names correctly; lines end
 * with CRLF as RFC 4180 describes.
 */
export function toCsv(rows, columns = EXPORT_COLUMNS, { bom = true } = {}) {
  const lines = [columns.map(csvCell).join(',')];
  for (const row of rows) lines.push(columns.map(column => csvCell(row[column])).join(','));
  return `${bom ? '﻿' : ''}${lines.join('\r\n')}\r\n`;
}

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

// The names the workbook import and the lab page use in their sentence.
export const MARKED = {
  PH: 'pH', DO_MG_L: 'Dissolved Oxygen', DO_PERCENT: 'Dissolved Oxygen Saturation', CONDUCTIVITY_US_CM: 'Conductivity', TDS_MG_L: 'Total Dissolved Solids', ORP_MV: 'ORP',
  CHLORIDE_MG_L: 'Chloride', SULFATE_MG_L: 'Sulfate', NITRATE_MG_L: 'Nitrate', PHOSPHATE_MG_L: 'Phosphate', DISCHARGE_M3_S: 'Discharge', WATER_DEPTH_M: 'Water Depth', SEDIMENT_MG_L: 'Sediment',
};

/**
 * Results reported as not detected: from the revision, and from the sentence that the workbook import and
 * the lab page write in the private field notes, which is all that older visits have. Only that sentence is exported, never the rest of the notes, so an
 * export cannot quietly drop them.
 */
export function belowDetection(notes, reported = null) {
  const found = [...String(notes ?? '').matchAll(/Below detection limit: (.+?\))\.(?=\s|$)/g)].map((m) => m[1]);
  // A mark typed in the spreadsheet has no sentence. One that the sentence already names is not repeated.
  for (const [code, entry] of Object.entries(reported ?? {})) {
    const name = MARKED[code] ?? code;
    if (entry?.mark && !found.some((line) => line.includes(`${name} (`))) found.push(`${name} (${entry.mark})`);
  }
  return found.length ? found.join('; ') : null;
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Rows for one revision.
 *
 * @param {{ submission: any, site?: any, revision: any, measurements?: any[], collectorProfile?: any }} record
 */
export function exportRowsForRevision({ submission, site = null, revision, measurements = [], collectorProfile = null }) {
  const verified = hasVerifiedCollectorProfile({ submission, currentRevision: revision, collectorProfile });
  const isCurrent = revision.revision_id === submission.current_revision_id;
  const base = {
    submission_id: submission.submission_id,
    revision_id: revision.revision_id,
    revision_no: Number.isInteger(revision.revision_no) ? revision.revision_no : null,
    revision_status: revision.revision_status ?? null,
    is_current_revision: isCurrent,
    // A superseded revision's own decision is not the submission's current status.
    submission_status: submission.status ?? null,
    approved_revision: isApprovedRevision(submission, revision.revision_id),
    reviewed_at_utc: submission.reviewed_revision_id === revision.revision_id ? isoUtc(submission.reviewed_at) : '',
    site_id: submission.site_id ?? revision.site_id ?? null,
    site_code: text(site?.site_code),
    site_name: text(site?.site_name_display),
    county: text(site?.county),
    watershed: text(site?.watershed_name),
    collected_at_utc: isoUtc(revision.collected_at),
    collected_at_eastern: easternLocal(revision.collected_at),
    time_known: typeof revision.time_known === 'boolean' ? revision.time_known : null,
    time_imputed: typeof revision.time_imputed === 'boolean' ? revision.time_imputed : null,
    submitted_at_utc: isoUtc(revision.submitted_at),
    collector_display_name: verified ? collectorProfile.display_name.trim() : null,
    collector_name_recorded: text(revision.data_collected_by),
    latitude: finiteOrNull(revision.latitude),
    longitude: finiteOrNull(revision.longitude),
    gps_accuracy_m: finiteOrNull(revision.gps_accuracy_m),
    site_distance_m: finiteOrNull(revision.site_distance_m),
    weather_condition: text(revision.weather_condition),
    water_color: text(revision.water_color),
    water_clarity: text(revision.water_clarity),
    precipitation: text(revision.precipitation),
    flow_condition: text(revision.flow_condition),
    riparian_buffer: text(revision.riparian_buffer),
    air_temp_entered_value: finiteOrNull(revision.air_temp_entered_value),
    air_temp_entered_unit: text(revision.air_temp_entered_unit),
    below_detection: belowDetection(revision.field_notes_original, revision.below_detection),
    collection_stage: text(revision.collection_stage),
    test_type: text(revision.test_type),
    test_type_other: text(revision.test_type_other),
    revision_method_name: text(revision.method_name),
    revision_instrument_name: text(revision.instrument_name),
    schema_version: text(revision.schema_version ?? submission.schema_version),
    overall_quality_score: finiteOrNull(revision.validation?.overall_quality_score ?? (isCurrent ? submission.overall_quality_score : null)),
  };

  const readings = [];
  const hasTemperature = finiteOrNull(revision.temp_c) != null || finiteOrNull(revision.temp_entered_value) != null;
  if (hasTemperature) {
    readings.push({
      parameter_code: 'WATER_TEMP_C',
      parameter_name: 'Water Temperature',
      canonical_value: finiteOrNull(revision.temp_c),
      canonical_unit: 'degC',
      entered_value: finiteOrNull(revision.temp_entered_value),
      entered_unit: text(revision.temp_entered_unit),
    });
  }
  const sorted = [...measurements].sort((a, b) =>
    String(a.parameter_code ?? a.display_name ?? '').localeCompare(String(b.parameter_code ?? b.display_name ?? ''))
    || String(a.measurement_id ?? '').localeCompare(String(b.measurement_id ?? '')));
  for (const measurement of sorted) {
    readings.push({
      parameter_code: text(measurement.parameter_code),
      parameter_name: text(measurement.display_name),
      canonical_value: finiteOrNull(measurement.value),
      canonical_unit: text(measurement.unit_code),
      entered_value: finiteOrNull(measurement.entered_value),
      entered_unit: text(measurement.entered_unit_code),
      analysis_stage: text(measurement.analysis_stage),
      analyzed_at_utc: isoUtc(measurement.analyzed_at),
      field_exception_reason: text(measurement.field_exception_reason),
      measurement_method_name: text(measurement.method_name),
      measurement_instrument_name: text(measurement.instrument_name),
      qualifier: text(measurement.qualifier),
      entered_at_utc: isoUtc(measurement.entered_at),
      lab_sample_id: text(measurement.lab_sample_id),
    });
  }
  return readings.length ? readings.map(reading => ({ ...base, ...reading })) : [{ ...base }];
}

/**
 * Builds export rows for loaded records. scope 'approved' keeps only each submission's current
 * human-approved revision; scope 'all' keeps every loaded revision, with the status columns
 * describing each one.
 *
 * @param {Array<{ submission: any, site?: any, collectorProfile?: any, revisions: Array<{ revision: any, measurements?: any[] }> }>} records
 * @param {{ scope?: 'approved' | 'all' }} [options]
 */
export function buildExportRows(records, { scope = 'approved' } = {}) {
  if (scope !== 'approved' && scope !== 'all') throw new Error(`Unknown export scope '${scope}'.`);
  const rows = [];
  for (const record of records ?? []) {
    for (const entry of record.revisions ?? []) {
      if (scope === 'approved' && !isApprovedRevision(record.submission, entry.revision?.revision_id)) continue;
      rows.push(...exportRowsForRevision({ ...record, revision: entry.revision, measurements: entry.measurements ?? [] }));
    }
  }
  const time = value => (value ? Date.parse(value) : Number.NaN);
  // Oldest collection first reads naturally in a workbook; undated rows go last.
  return rows.sort((a, b) => {
    const left = time(a.collected_at_utc), right = time(b.collected_at_utc);
    if (left !== right && !(Number.isNaN(left) && Number.isNaN(right))) {
      if (Number.isNaN(left)) return 1;
      if (Number.isNaN(right)) return -1;
      return left - right;
    }
    return String(a.site_id ?? '').localeCompare(String(b.site_id ?? ''))
      || a.submission_id.localeCompare(b.submission_id)
      || (a.revision_no ?? 0) - (b.revision_no ?? 0);
  });
}

/** A safe, descriptive download name, such as watershed-watch-approved-site-abc-2026-11-28.csv. */
export function exportFileName({ scope = 'approved', siteId = '', now = new Date() } = {}) {
  const day = toDate(now)?.toISOString().slice(0, 10) ?? 'undated';
  const site = String(siteId ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `watershed-watch-${scope === 'all' ? 'all-records' : 'approved'}${site ? `-site-${site}` : ''}-${day}.csv`;
}
