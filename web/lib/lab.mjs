// Rules for the lab pages. No React or Firebase, so node --test can exercise them.
import { parseClipboard } from './sheet.mjs';
import { resultMark } from './qualifier.mjs';

export const SAMPLE_STATUS = { EXPECTED: 'To receive', RECEIVED: 'Received', IN_ANALYSIS: 'In analysis', DONE: 'Done', CANCELLED: 'Cancelled' };
export const SAMPLE_KINDS = { SAMPLE: 'Sample', DUPLICATE: 'Duplicate', BLANK: 'Blank' };
export const HOLD_REASONS = {
  NEGATIVE: 'Held. The lab has not decided what a negative result means.',
  BELOW_STATED_LIMIT: 'Held. The number is below the detection limit entered with it.',
};
const NUMBER = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** What one result cell says. Nothing is guessed: unclear text comes back as a message. */
export function readResult(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { state: 'empty' };
  if (NUMBER.test(raw) && Number.isFinite(Number(raw.replace(/,/g, '')))) return { state: 'measured', value: Number(raw.replace(/,/g, '')) };
  const mark = resultMark(raw);
  if (mark === 'below_detection') return { state: 'not-detected', mark: raw.replace(/\s+/g, ' ') };
  if (mark === 'missing') return { state: 'problem', message: 'Leave the cell empty, or open the sample to record why there is no result.' };
  return { state: 'problem', message: 'Enter a number, or a mark such as ND, BDL or <0.05.' };
}

/** A saved result as the cell shows it. */
export const resultText = (r) => (!r ? '' : r.outcome === 'MEASURED' ? String(r.entered_value) : r.outcome === 'NOT_DETECTED' ? r.mark : 'No result');

const labelKey = (text) => String(text ?? '').trim().toUpperCase().replace(/\s+/g, '');

/**
 * Where pasted cells go. When the first pasted column holds sample labels, each line goes to its own
 * sample whatever the order, so an instrument's run list cannot land on the wrong bottles. Otherwise the
 * block goes where the cursor is. Lines for unknown labels are reported and never placed.
 */
export function placePaste(text, labels, start = { r: 0, c: 0 }, width = Infinity) {
  const block = parseClipboard(text);
  const rowOf = new Map(labels.map((label, i) => [labelKey(label), i]));
  const known = block.filter((line) => line.length > 1 && rowOf.has(labelKey(line[0])));
  if (known.length) {
    const cells = [], unmatched = [], seen = new Set(), repeated = [];
    block.forEach((line, i) => {
      const key = labelKey(line[0]);
      if (!key && line.every((v) => !v.trim())) return;
      if (!rowOf.has(key)) { if (i || !/^(?:sample|label|id|bottle|name)/i.test(line[0].trim())) unmatched.push(line[0].trim() || 'no label'); return; }
      if (seen.has(key)) { repeated.push(line[0].trim()); return; }
      seen.add(key);
      line.slice(1).forEach((value, j) => { if (j < width) cells.push({ r: rowOf.get(key), c: j, text: value.trim() }); });
    });
    return { byLabel: true, cells, unmatched, repeated };
  }
  const cells = block.flatMap((line, i) => line.flatMap((value, j) => (start.r + i < labels.length && start.c + j < width ? [{ r: start.r + i, c: start.c + j, text: value.trim() }] : [])));
  return { byLabel: false, cells, unmatched: [], repeated: [] };
}

/**
 * A sample's results grouped by measurement, with the difference between its highest and lowest replicate.
 * The difference is plain arithmetic on two or more numbers in one unit, and null otherwise. It is not a verdict.
 */
export function resultsByMeasurement(results) {
  const groups = new Map();
  for (const r of results) groups.set(r.parameter_code, [...(groups.get(r.parameter_code) ?? []), r]);
  return [...groups].map(([code, list]) => {
    const sorted = [...list].sort((a, b) => a.replicate - b.replicate), unit = sorted[0].entered_unit_code;
    const numbers = sorted.filter((r) => r.outcome === 'MEASURED').map((r) => r.entered_value);
    const comparable = numbers.length > 1 && sorted.every((r) => r.outcome !== 'MEASURED' || r.entered_unit_code === unit);
    return { code, unit, results: sorted, spread: comparable ? Number((Math.max(...numbers) - Math.min(...numbers)).toPrecision(10)) : null };
  });
}

const millis = (value) => (value == null ? null : typeof value.toMillis === 'function' ? value.toMillis() : +value);
/** Whole days a sample has been, or was, in the lab. Null before it arrives. */
export function labDays(sample, now = Date.now()) {
  const from = millis(sample.received_at);
  return from == null ? null : Math.max(0, Math.floor(((millis(sample.closed_at) ?? now) - from) / 86400_000));
}
export const overdue = (sample, today) => Boolean(sample.open && sample.due_on && sample.due_on < today);

/** One line for each result, and one for a sample that has none, so nothing drops out of an export. */
export function sampleRows(samples, { siteName, personName, parameterName, unitName, eastern }) {
  return samples.flatMap((s) => {
    const base = {
      sample_label: s.code, sample_type: SAMPLE_KINDS[s.kind] ?? s.kind, status: SAMPLE_STATUS[s.status] ?? s.status, site: siteName(s.site_id), collected_eastern: eastern(s.collected_at, s.time_known),
      batch: s.batch ?? '', assigned_to: personName(s.assigned_to), received_eastern: eastern(s.received_at), due: s.due_on ?? '', still_to_run: (s.outstanding ?? []).map(parameterName).join(', '),
    };
    const tail = { visit_id: s.submission_id ?? '', sample_id: s.sample_id };
    if (!s.results?.length) return [{ ...base, measurement: '', replicate: null, result: null, reported_as: '', unit: '', detection_limit: null, method: '', instrument: '', analyzed_eastern: '', held: '', in_visit: '', entered_by: '', notes: s.notes ?? '', ...tail }];
    return s.results.map((r) => ({
      ...base, measurement: parameterName(r.parameter_code), replicate: r.replicate, result: r.outcome === 'MEASURED' ? r.entered_value : null,
      reported_as: r.outcome === 'NOT_DETECTED' ? r.mark : r.outcome === 'NO_RESULT' ? 'No result' : '', unit: unitName(r.entered_unit_code), detection_limit: r.detection_limit ?? null,
      method: r.method_name ?? '', instrument: r.instrument_name ?? '', analyzed_eastern: eastern(r.analyzed_at), held: r.hold ? HOLD_REASONS[r.hold] ?? 'Held' : '', in_visit: r.visit ? 'Yes' : r.sent_before ? 'Earlier value' : 'No',
      entered_by: personName(r.entered_by), notes: r.notes ?? '', ...tail,
    }));
  });
}
