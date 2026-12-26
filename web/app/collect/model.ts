import { resultMark } from '@/lib/qualifier.mjs';
import type { SubmissionDoc } from '@/lib/types';
import { explainError } from '@/lib/errors';

export type Site = { id: string; name: string; code: string; lat: number; lon: number; tolerance: number };
export type Visit = SubmissionDoc & {
  desktop_revision_id?: string;
  desktop_collected_at?: SubmissionDoc['latest_collected_at'];
  collector_stage?: string;
};
export type Param = {
  code: string;
  name: string;
  unit: string;
  units: string[];
  scale?: Record<string, number>;
  lab: boolean;
  retired: boolean;
};
export type Settings = {
  admin: boolean;
  params: Param[];
  visuals: Record<string, Record<string, string[]>>;
  tests: string[];
  buffers: string[];
};
export type Reading = {
  value: number | string;
  unit: string;
  stage?: string;
  analyzed?: string;
  method?: string;
  instrument?: string;
  exception?: string;
  notes?: string;
};
export type Fields = Record<string, string | number | null>;
export type Science = { fields: Fields; readings: Record<string, Reading> };
export type Payload = { readings: Record<string, Reading>; collected: string; [key: string]: unknown };
export type Historical = { number: number; submitted: string; data: Payload };
export type Detail = {
  id: string;
  siteId: string;
  status: string;
  number: number;
  schema: string;
  draft: boolean;
  locked: boolean;
  canEdit: boolean;
  version: string;
  data: Payload;
  history: Historical[];
  feedback: string;
  flags: string[];
  source: { file: string; sheet: string; row: number } | null;
};
export type Incoming = { temp: number | null; air: number | null; readings: Record<string, Reading> };
export type Comparison = { incoming: Incoming; source: string };
export const stageLabels: Record<string, string> = {
  DRAFT: 'Draft',
  FIELD_COLLECTED: 'Field complete',
  LAB_PENDING: 'Awaiting lab',
  LAB_COMPLETED: 'Lab complete',
  READY_FOR_REVIEW: 'Ready for review',
};
const statuses: Record<string, string> = {
  PUBLISHED: 'Published',
  APPROVED: 'Approved',
  NEEDS_CORRECTION: 'Changes requested',
  REJECTED: 'Rejected',
  PENDING_REVIEW: 'In review',
  SUBMITTED: 'Submitted',
  RESUBMITTED: 'Resubmitted',
  VALIDATING: 'Checking',
  PUBLISHING: 'Publishing',
  PUBLISH_FAILED: 'Publication stalled',
};
export function label(status: string, stage?: string, locked?: string | boolean) {
  if (locked && status !== 'DRAFT') return 'Correction draft';
  return statuses[status] ?? stageLabels[stage || 'DRAFT'] ?? 'Draft';
}
export const units: Record<string, string> = {
  'ph-standard': 'pH',
  'mg-o2-l': 'mg/L O₂',
  'umol-o2-l': 'µmol/L O₂',
  percent: '%',
  'us-cm': 'µS/cm',
  'ms-cm': 'mS/cm',
  's-m': 'S/m',
  'mg-l': 'mg/L',
  'ug-l': 'µg/L',
  'g-l': 'g/L',
  mv: 'mV',
  v: 'V',
  'mg-n-l': 'mg/L as N',
  'ug-n-l': 'µg/L as N',
  'mg-no3-l': 'mg/L NO₃',
  'ug-no3-l': 'µg/L NO₃',
  'mg-p-l': 'mg/L as P',
  'ug-p-l': 'µg/L as P',
  'mg-po4-l': 'mg/L PO₄',
  'ug-po4-l': 'µg/L PO₄',
  'm3-s': 'm³/s',
  'l-s': 'L/s',
  'ft3-s': 'ft³/s',
  'gal-min': 'US gal/min',
  m: 'm',
  cm: 'cm',
  ft: 'ft',
  F: '°F',
  C: '°C',
};
/** How the lab reported a result that was not detected, or null. */
export const reported = (science: Science, code: string) => (science.fields['mark:' + code] as string | null | undefined) || null;
export function asScience(data?: Payload): Science {
  if (!data) return { fields: { collection_stage: 'DRAFT' }, readings: {} };
  const { readings, ...fields } = data;
  return { fields: fields as Fields, readings };
}
export function problem(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (['functions/unavailable', 'functions/internal', 'functions/deadline-exceeded'].includes(code || ''))
    return 'Could not confirm the result. Check your connection and refresh before retrying.';
  return explainError(err);
}
const numeric = ['temp_entered_value', 'air_temp_entered_value', 'gps_accuracy_m', 'latitude', 'longitude'];
function decimal(value: unknown, name: string) {
  if (value == null || value === '') return null;
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(value).trim()) ||
    !Number.isFinite(Number(value))
  )
    throw Error('Enter a number for ' + name + '.');
  return Number(value);
}
export function patch(data: Science, initial: Science, create: boolean) {
  const changes: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data.fields)) {
    if (!create && initial.fields[k] === v) continue;
    changes[k] = numeric.includes(k) ? decimal(v, k.replaceAll('_', ' ')) : v;
  }
  const readings: Record<string, Reading | null> = {};
  // "ND" typed where a number goes is kept in the lab's words, not as a number.
  for (const [code, row] of Object.entries(data.readings)) {
    if (resultMark(row.value) !== 'below_detection') continue;
    if (row.analyzed || row.instrument || row.method || row.notes || row.exception)
      throw Error(`Clear the details beside “${row.value}”, or enter this result on the Samples page, which keeps its method and time.`);
    changes['mark:' + code] = String(row.value).trim();
    data = { ...data, readings: { ...data.readings } };
    delete data.readings[code];
  }
  for (const code of new Set([...Object.keys(initial.readings), ...Object.keys(data.readings)])) {
    const row = data.readings[code];
    if (!create && JSON.stringify(initial.readings[code]) === JSON.stringify(row)) continue;
    if (!row) {
      readings[code] = null;
      continue;
    }
    const value = decimal(row.value, code);
    if (value == null) {
      if (initial.readings[code]) throw Error('Use Remove to clear a saved reading.');
      if (row.analyzed || row.instrument || row.method || row.notes || row.exception)
        throw Error('Enter a result or clear the details for ' + code + '.');
      continue;
    }
    readings[code] = { ...row, value };
  }
  if (Object.keys(readings).length) changes.readings = readings;
  return changes;
}
export const dayString = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(date);
export const dayLabel = (day: string) =>
  day
    ? new Date(day.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : 'Date needed';
