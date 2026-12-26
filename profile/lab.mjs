// Laboratory samples: what was taken from the stream, where the bottle is, and every result measured on it.
//
// A sample is its own record. It may point at a field visit, or wait without one until somebody finds the
// visit. Entering a result here never touches the visit. Sending a chosen result to the visit is a separate
// act: it goes into the visit's lab draft through the same path as any other edit, so revision history,
// independent review and publication are unchanged. A field reading is never replaced.
//
// Only this server writes. Every change adds an entry to the sample's history with who, when, why, and the
// value before and after. Replaced and removed results stay in that history. Open scientific questions are
// listed in config/lab_policy.json. A result that depends on one is kept as written and held back.
import { readFileSync } from 'node:fs';
import { enteredUnitScale } from '../validation/engine.mjs';
import { calendarDay, stableId } from '../workbook/engine.mjs';
import { resultMark } from '../workbook/qualifier.mjs';
import { visitDay } from '../workbook/visits.mjs';
import { AccessError } from './access.mjs';
import { accountLevel, canOpen } from './roles.mjs';
import { eastern, fail, formConfig, localDate, only, text } from './collector_science.mjs';

export const labPolicy = JSON.parse(readFileSync(new URL('../config/lab_policy.json', import.meta.url)));
export const KINDS = ['SAMPLE', 'DUPLICATE', 'BLANK'];
export const OUTCOMES = ['MEASURED', 'NOT_DETECTED', 'NO_RESULT'];
const MAX_RESULTS = 120, MAX_SAMPLES = 50, MAX_ENTRIES = 400;
const parameters = new Map(formConfig.params.filter((p) => !p.retired).map((p) => [p.code, p]));
const REQUEST = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A bottle label: what people write on tape, compared without case or spacing. */
export function sampleCode(value) {
  const code = String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!code || code.length > 60 || !/^[\p{L}\p{N}][\p{L}\p{N} ._/#()-]*$/u.test(code)) fail('Use a sample label of letters, numbers, spaces and . _ / # ( ) -.');
  return code;
}
const codeKey = (code) => stableId('lab-sample-code', code.toUpperCase().replace(/\s+/g, ''));

/** Why a result cannot go to a visit yet, or null. It never changes the result. */
export function holdReason(result) {
  if (result.outcome !== 'MEASURED') return null;
  if (labPolicy.negativeResults.rule === 'HOLD' && result.entered_value < 0 && !labPolicy.negativeResults.exceptParameters.includes(result.parameter_code)) return 'NEGATIVE';
  if (labPolicy.belowStatedLimit.rule === 'HOLD' && result.detection_limit != null && result.entered_value < result.detection_limit) return 'BELOW_STATED_LIMIT';
  return null;
}
const HOLD_TEXT = {
  NEGATIVE: 'is negative. The lab has not decided what a negative result means',
  BELOW_STATED_LIMIT: 'is below the detection limit entered with it. Enter it as not detected, or correct the limit',
};

/** Where a sample stands, worked out from its record so that it cannot disagree with it. */
export function sampleState(sample) {
  const done = new Set((sample.results ?? []).map((r) => r.parameter_code));
  const outstanding = (sample.requested ?? []).filter((code) => !done.has(code));
  const status = sample.cancelled_at ? 'CANCELLED'
    : !sample.received_at ? 'EXPECTED'
    : sample.requested?.length && !outstanding.length ? 'DONE'
    : done.size ? 'IN_ANALYSIS' : 'RECEIVED';
  return { status, outstanding, held: (sample.results ?? []).some((r) => r.hold), open: !['DONE', 'CANCELLED'].includes(status) };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const plain = (value) => (value?.toDate ? value.toDate().toISOString() : value instanceof Date ? value.toISOString() : value ?? null);

/** Writes the sample with its worked-out state, and one history entry that keeps every earlier value. */
function store(tx, ref, { before = null, after, uid, now, action, reason = null, changes }) {
  const state = sampleState(after);
  const doc = {
    ...after, ...state,
    version: (before?.version ?? 0) + 1,
    updated_at: now, updated_by: uid,
    // Set once the work ends, so the finished list can be read by date without the open ones.
    closed_at: state.open ? null : before?.closed_at ?? now,
  };
  if (before) tx.set(ref, doc);
  else tx.create(ref, doc);
  tx.create(ref.collection('history').doc(), {
    at: now, by: uid, action, reason, version: doc.version,
    changes: changes.map((c) => ({ field: c.field, before: plain(c.before), after: plain(c.after) })),
  });
  // Where each bottle stands, for the person who collected it. No result is in it: a collector sees results
  // when the visit has them. The phone reads it beside the visit it belongs to.
  const besideVisit = (visit) => ref.firestore.collection('submissions').doc(visit).collection('labStatus').doc(ref.id);
  if (before?.submission_id && before.submission_id !== after.submission_id) tx.delete(besideVisit(before.submission_id));
  if (after.submission_id && after.kind === 'SAMPLE')
    tx.set(besideVisit(after.submission_id), { sample_id: ref.id, code: after.code, status: doc.status, received_at: after.received_at, updated_at: now });
  else if (after.submission_id && before?.kind === 'SAMPLE') tx.delete(besideVisit(after.submission_id));
  return doc;
}

const list = (value, max, what) => {
  if (!Array.isArray(value) || !value.length || value.length > max) fail(`Choose between 1 and ${max} ${what}.`);
  return value;
};
function requested(value) {
  if (!Array.isArray(value) || value.length > parameters.size) fail('Choose the measurements to run.');
  const codes = [...new Set(value)];
  if (codes.some((code) => !parameters.has(code))) fail('Choose listed measurements only.');
  return [...parameters.keys()].filter((code) => codes.includes(code));
}
function day(value, name) {
  if (value == null || value === '') return null;
  if (calendarDay(value) !== value) fail(`Enter a real date for ${name}.`);
  return value;
}

export function createLab({ siteFor, readVisit, saveVisit, id }) {
  const samples = (db) => db.collection('labSamples');
  const visitRef = (db, value) => db.collection('submissions').doc(id(value));

  async function linkedVisit(tx, db, value) {
    const visit = (await tx.get(visitRef(db, value))).data();
    if (!visit) fail('That visit no longer exists.', 'not-found');
    return visit;
  }
  /** The person must hold lab access now, so nobody is assigned work they cannot open. */
  async function labPerson(tx, db, auth, uid) {
    const profile = (await tx.get(db.collection('users').doc(id(uid)))).data();
    const account = await auth.getUser(uid).catch(() => null);
    const level = account && accountLevel({ claims: account.customClaims, profile, emailVerified: account.emailVerified });
    if (!canOpen(level, 'collector')) fail('Choose someone with lab access.');
    return uid;
  }

  async function people({ db, auth }) {
    const profiles = (await db.collection('users').get()).docs;
    const accounts = new Map();
    for (let i = 0; i < profiles.length; i += 100) {
      const found = await auth.getUsers(profiles.slice(i, i + 100).map((d) => ({ uid: d.id })));
      for (const user of found.users) accounts.set(user.uid, user);
    }
    return {
      people: profiles.flatMap((d) => {
        const user = accounts.get(d.id);
        const level = user && accountLevel({ claims: user.customClaims, profile: d.data(), emailVerified: user.emailVerified });
        return canOpen(level, 'collector') ? [{ uid: d.id, name: d.get('display_name') || 'Lab member' }] : [];
      }).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** New samples. The same request sent twice returns the samples it already made. */
  async function register({ tx, db, uid, data, now }) {
    only(data, ['action', 'requestId', 'samples']);
    if (typeof data.requestId !== 'string' || !REQUEST.test(data.requestId)) fail('Invalid request identifier.');
    const wanted = list(data.samples, MAX_SAMPLES, 'samples');
    const ids = wanted.map((_, i) => stableId('lab-sample', uid, data.requestId, String(i)));
    const existing = await Promise.all(ids.map((value) => tx.get(samples(db).doc(value))));
    if (existing.every((s) => s.exists)) return { ids, codes: existing.map((s) => s.get('code')) };
    if (existing.some((s) => s.exists)) fail('This request already saved different samples. Refresh and check the list.', 'already-exists');

    const taken = new Set(), planned = [];
    for (const [i, input] of wanted.entries()) {
      only(input, ['code', 'kind', 'submissionId', 'siteId', 'collected', 'requested', 'batch', 'dueOn', 'notes', 'received', 'condition']);
      const kind = input.kind ?? 'SAMPLE';
      if (!KINDS.includes(kind)) fail('Choose sample, duplicate or blank.');
      const visit = input.submissionId ? await linkedVisit(tx, db, input.submissionId) : null;
      const siteId = visit?.site_id ?? (input.siteId || null);
      const site = siteId ? await siteFor(tx, db, siteId) : null;
      const collected = visit ? visit.desktop_collected_at ?? visit.latest_collected_at : input.collected ? localDate(input.collected) : null;
      if (collected && eastern(collected).slice(0, 10) > eastern(now).slice(0, 10)) fail('The collection date cannot be in the future.');
      // A label from the site and day when nobody wrote one, with a number so it stays unique.
      const stem = input.code ? null : [site?.site_code || 'SAMPLE', collected ? visitDay(collected).replaceAll('-', '') : eastern(now).slice(0, 10).replaceAll('-', '')].join('-');
      let code = input.code ? sampleCode(input.code) : null, claim;
      for (let n = 1; ; n += 1) {
        const candidate = code ?? `${stem}-${n}`, key = codeKey(candidate);
        claim = db.collection('labSampleCodes').doc(key);
        if (!taken.has(key) && !(await tx.get(claim)).exists) { taken.add(key); code = candidate; break; }
        if (code) fail(`The label ${code} is already used. Each bottle needs its own label.`, 'already-exists');
        if (n > 200) fail('Enter a label for this sample.');
      }
      planned.push({ ref: samples(db).doc(ids[i]), claim, sample: {
        sample_id: ids[i], code, kind,
        submission_id: input.submissionId ? id(input.submissionId) : null,
        site_id: siteId,
        collected_at: collected,
        // A visit's own record says whether its time was known. Here only the person's typing can.
        time_known: visit ? null : collected ? input.collected.length > 10 : null,
        requested: requested(input.requested ?? []),
        batch: text(input.batch, 60), due_on: day(input.dueOn, 'the due date'), notes: text(input.notes, 2000),
        assigned_to: null,
        received_at: input.received ? now : null, received_by: input.received ? uid : null, condition: text(input.condition, 500),
        cancelled_at: null, results: [], created_at: now, created_by: uid,
      } });
    }
    for (const { ref, claim, sample } of planned) {
      tx.create(claim, { sample_id: ref.id, code: sample.code, created_at: now });
      store(tx, ref, { after: sample, uid, now, action: sample.received_at ? 'REGISTERED_AND_RECEIVED' : 'REGISTERED', changes: [{ field: 'code', after: sample.code }] });
    }
    return { ids, codes: planned.map((p) => p.sample.code) };
  }

  async function openSample(tx, db, value, version) {
    const ref = samples(db).doc(id(value));
    const before = (await tx.get(ref)).data();
    if (!before) fail('That sample no longer exists.', 'not-found');
    if (version !== undefined && before.version !== version) fail(`Sample ${before.code} changed since you opened it. Check it and try again.`, 'aborted');
    return { ref, before };
  }
  const working = (sample) => { if (sample.cancelled_at) fail(`Sample ${sample.code} is cancelled. Reopen it first.`, 'failed-precondition'); };

  async function receive({ tx, db, uid, data, now }) {
    only(data, ['action', 'ids', 'condition']);
    const found = [];
    for (const value of [...new Set(list(data.ids, MAX_SAMPLES, 'samples'))]) found.push(await openSample(tx, db, value));
    const condition = text(data.condition, 500);
    let changed = 0;
    for (const { ref, before } of found) {
      working(before);
      if (before.received_at) continue; // Received once. The first record of it stands.
      const after = { ...before, received_at: now, received_by: uid, condition: condition ?? before.condition };
      store(tx, ref, { before, after, uid, now, action: 'RECEIVED', changes: [{ field: 'received_at', before: null, after: now }, ...(condition ? [{ field: 'condition', before: before.condition, after: condition }] : [])] });
      changed += 1;
    }
    return { changed };
  }

  const IDENTITY = ['code', 'kind', 'submission_id', 'site_id', 'collected_at'];
  async function update({ tx, db, auth, uid, data, now }) {
    only(data, ['action', 'id', 'version', 'changes', 'reason']);
    if (!Number.isInteger(data.version)) fail('Refresh the sample before changing it.');
    const { ref, before } = await openSample(tx, db, data.id, data.version);
    working(before);
    const c = data.changes;
    only(c, ['code', 'kind', 'submissionId', 'siteId', 'collected', 'requested', 'assignedTo', 'batch', 'dueOn', 'notes', 'condition']);
    const reason = text(data.reason, 1000);
    const after = { ...before };
    if ('kind' in c) { if (!KINDS.includes(c.kind)) fail('Choose sample, duplicate or blank.'); after.kind = c.kind; }
    if ('requested' in c) after.requested = requested(c.requested);
    if ('assignedTo' in c) after.assigned_to = c.assignedTo ? await labPerson(tx, db, auth, c.assignedTo) : null;
    if ('batch' in c) after.batch = text(c.batch, 60);
    if ('dueOn' in c) after.due_on = day(c.dueOn, 'the due date');
    if ('notes' in c) after.notes = text(c.notes, 2000);
    if ('condition' in c) after.condition = text(c.condition, 500);
    if ('siteId' in c) after.site_id = c.siteId ? (await siteFor(tx, db, c.siteId)).site_id : null;
    if ('collected' in c) {
      after.collected_at = c.collected ? localDate(c.collected) : null;
      after.time_known = c.collected ? c.collected.length > 10 : null;
      if (after.collected_at && eastern(after.collected_at).slice(0, 10) > eastern(now).slice(0, 10)) fail('The collection date cannot be in the future.');
    }
    if ('submissionId' in c && (c.submissionId || null) !== before.submission_id) {
      if (before.results.some((r) => r.visit)) fail('Results from this sample are already in its visit. Correct them there first.', 'failed-precondition');
      after.submission_id = c.submissionId ? id(c.submissionId) : null;
      if (after.submission_id) {
        const visit = await linkedVisit(tx, db, after.submission_id);
        // The label on the bottle and the visit must agree, or a person says why they do not.
        const visitDate = visit.desktop_collected_at ?? visit.latest_collected_at;
        const differs = (after.site_id && after.site_id !== visit.site_id) || (after.collected_at && visitDay(after.collected_at) !== visitDay(visitDate));
        if (differs && !reason) fail('The site or date on this sample differs from that visit. Say why they belong together.', 'failed-precondition');
        Object.assign(after, { site_id: visit.site_id, collected_at: visitDate, time_known: null });
      }
    } else if (before.submission_id && (!same(after.site_id, before.site_id) || !same(plain(after.collected_at), plain(before.collected_at)))) {
      fail('The visit gives this sample its site and date. Unlink the visit to change them.', 'failed-precondition');
    }
    let claim, release;
    if ('code' in c && sampleCode(c.code) !== before.code) {
      after.code = sampleCode(c.code);
      if (codeKey(after.code) !== codeKey(before.code)) {
        claim = db.collection('labSampleCodes').doc(codeKey(after.code));
        if ((await tx.get(claim)).exists) fail(`The label ${after.code} is already used. Each bottle needs its own label.`, 'already-exists');
        release = db.collection('labSampleCodes').doc(codeKey(before.code));
      }
    }
    const fields = ['code', 'kind', 'submission_id', 'site_id', 'collected_at', 'requested', 'assigned_to', 'batch', 'due_on', 'notes', 'condition'];
    const changes = fields.filter((f) => !same(plain(before[f]), plain(after[f]))).map((field) => ({ field, before: before[field], after: after[field] }));
    if (!changes.length) return { version: before.version };
    // Filling in what was missing explains itself. Changing which water this is does not.
    if (!reason && changes.some((ch) => IDENTITY.includes(ch.field) && ch.before != null)) fail('Say why the label, site, date or visit changes.', 'failed-precondition');
    if (claim) tx.create(claim, { sample_id: ref.id, code: after.code, created_at: now });
    if (release) tx.delete(release);
    return { version: store(tx, ref, { before, after, uid, now, action: 'CHANGED', reason, changes }).version };
  }

  function readEntry(entry, sample, now) {
    only(entry, ['id', 'parameter', 'replicate', 'outcome', 'value', 'mark', 'unit', 'limit', 'method', 'instrument', 'analyzed', 'notes', 'revision']);
    const p = parameters.get(entry.parameter);
    if (!p) fail('Choose a listed measurement.');
    if (!OUTCOMES.includes(entry.outcome)) fail(`Choose what happened with ${p.name}.`);
    if (!p.units.includes(entry.unit)) fail(`Check the unit for ${p.name}.`);
    const replicate = entry.replicate ?? 1;
    if (!Number.isInteger(replicate) || replicate < 1 || replicate > 9) fail('Use replicate 1 to 9.');
    const measured = entry.outcome === 'MEASURED';
    if (measured !== (typeof entry.value === 'number' && Number.isFinite(entry.value))) fail(measured ? `Enter a number for ${p.name}.` : `${p.name} cannot have a number and no result.`);
    if (entry.limit != null && !(typeof entry.limit === 'number' && entry.limit > 0 && Number.isFinite(entry.limit))) fail(`Check the detection limit for ${p.name}.`);
    const mark = text(entry.mark, 40);
    if (entry.outcome === 'NOT_DETECTED' && resultMark(mark) !== 'below_detection') fail(`Write how the lab reported ${p.name}, such as ND, BDL or <0.05.`);
    const notes = text(entry.notes, 1000);
    if (entry.outcome === 'NO_RESULT' && !notes) fail(`Say why ${p.name} has no result.`);
    const analyzed = entry.analyzed ? localDate(entry.analyzed) : null;
    if (analyzed && analyzed > now) fail(`The analysis time for ${p.name} is in the future.`);
    if (analyzed && entry.analyzed.length !== 16) fail('Record the analysis date and time.');
    if (analyzed && sample.collected_at && visitDay(analyzed) < visitDay(sample.collected_at)) fail(`${p.name} was analyzed before the sample was collected. Check both dates.`);
    const result = {
      parameter_code: p.code, replicate, outcome: entry.outcome,
      entered_value: measured ? entry.value : null, entered_unit_code: entry.unit,
      value: measured ? entry.value * enteredUnitScale[p.code][entry.unit] : null, unit_code: p.unit,
      mark: measured ? null : entry.outcome === 'NOT_DETECTED' ? mark : null,
      detection_limit: entry.limit ?? null,
      method_name: text(entry.method), instrument_name: text(entry.instrument), analyzed_at: analyzed, notes,
    };
    return { ...result, hold: holdReason(result) };
  }

  /** Each sample saves on its own, so one refused bottle never holds back the rest of the run. */
  async function results({ db, uid, data, now, accessFor }) {
    only(data, ['action', 'entries', 'reason']);
    const entries = list(data.entries, MAX_ENTRIES, 'results');
    const reason = text(data.reason, 1000);
    const groups = new Map();
    for (const entry of entries) {
      const key = id(entry?.id);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    if (groups.size > MAX_SAMPLES) fail(`Save results for up to ${MAX_SAMPLES} samples at a time.`);
    const saveOne = async ([sampleId, group]) => {
      try {
        return await db.runTransaction(async (tx) => {
          await accessFor(tx);
          const { ref, before } = await openSample(tx, db, sampleId);
          working(before);
          const next = [...before.results], changes = [];
          for (const entry of group) {
            const read = readEntry(entry, before, now);
            const at = next.findIndex((r) => r.parameter_code === read.parameter_code && r.replicate === read.replicate);
            const old = next[at];
            const facts = ({ parameter_code, replicate, outcome, entered_value, entered_unit_code, mark, detection_limit, method_name, instrument_name, analyzed_at, notes }) =>
              ({ parameter_code, replicate, outcome, entered_value, entered_unit_code, mark, detection_limit, method_name, instrument_name, analyzed_at: plain(analyzed_at), notes });
            if (old && same(facts(old), facts(read))) continue; // A retry, or a cell nobody changed.
            const name = parameters.get(read.parameter_code).name;
            if (old && old.revision !== entry.revision) fail(`${name} already has a result that you have not seen. Check it and try again.`, 'aborted');
            if (old && !reason) fail(`Say why ${name} changes. The earlier result stays in the history.`, 'failed-precondition');
            const result = { ...read, result_id: old?.result_id ?? stableId('lab-result', sampleId, read.parameter_code, String(read.replicate)), revision: (old?.revision ?? 0) + 1, entered_by: uid, entered_at: now, visit: null };
            // The visit still holds the earlier number. Remember that, so the change can be sent on.
            if (old?.visit) result.sent_before = old.visit;
            else if (old?.sent_before) result.sent_before = old.sent_before;
            if (old) next[at] = result;
            else next.push(result);
            changes.push({ field: `result:${read.parameter_code}:${read.replicate}`, before: old ? facts(old) : null, after: facts(result) });
          }
          if (next.length > MAX_RESULTS) fail(`A sample can hold ${MAX_RESULTS} results.`);
          if (!changes.length) return { id: sampleId, saved: 0, version: before.version };
          // Work on a bottle proves it arrived, even if nobody pressed Receive.
          const after = { ...before, results: next, ...(before.received_at ? {} : { received_at: now, received_by: uid }) };
          const doc = store(tx, ref, { before, after, uid, now, action: 'RESULTS', reason, changes });
          return { id: sampleId, saved: changes.length, version: doc.version };
        });
      } catch (error) {
        if (!(error instanceof AccessError)) throw error;
        if (error.code === 'permission-denied') throw error;
        return { id: sampleId, error: error.message };
      }
    };
    const queue = [...groups], saved = [];
    await Promise.all(Array.from({ length: 5 }, async () => { for (let next = queue.shift(); next; next = queue.shift()) saved.push(await saveOne(next)); }));
    return { samples: saved };
  }

  async function remove({ tx, db, uid, data, now }) {
    only(data, ['action', 'id', 'version', 'resultId', 'reason']);
    const { ref, before } = await openSample(tx, db, data.id, data.version);
    working(before);
    const reason = text(data.reason, 1000);
    if (!reason) fail('Say why this result is removed. It stays in the history.');
    const old = before.results.find((r) => r.result_id === data.resultId);
    if (!old) fail('That result was already removed.', 'not-found');
    if (old.visit || old.sent_before) fail('This result is in the visit. Correct it there first.', 'failed-precondition');
    const after = { ...before, results: before.results.filter((r) => r !== old) };
    const doc = store(tx, ref, { before, after, uid, now, action: 'RESULT_REMOVED', reason, changes: [{ field: `result:${old.parameter_code}:${old.replicate}`, before: { ...old, analyzed_at: plain(old.analyzed_at), entered_at: plain(old.entered_at) }, after: null }] });
    return { version: doc.version };
  }

  async function cancel({ tx, db, uid, data, now, access }) {
    only(data, ['action', 'id', 'version', 'cancelled', 'reason']);
    if (!canOpen(access.level, 'review')) fail('A supervisor cancels or reopens samples.', 'permission-denied');
    const { ref, before } = await openSample(tx, db, data.id, data.version);
    const reason = text(data.reason, 1000);
    if (!reason) fail('Say why. The sample and its results are kept.');
    if (Boolean(before.cancelled_at) === Boolean(data.cancelled)) return { version: before.version };
    const after = { ...before, cancelled_at: data.cancelled ? now : null };
    return { version: store(tx, ref, { before, after, uid, now, action: data.cancelled ? 'CANCELLED' : 'REOPENED', reason, changes: [{ field: 'cancelled_at', before: before.cancelled_at, after: after.cancelled_at }] }).version };
  }

  /** Puts chosen results into the visit's lab draft. A field reading is never replaced, whatever its value. */
  async function send({ tx, db, uid, account, data, now }) {
    only(data, ['action', 'id', 'version', 'results']);
    const { ref, before } = await openSample(tx, db, data.id, data.version);
    working(before);
    if (!before.submission_id) fail('Match this sample to a visit first.', 'failed-precondition');
    if (before.kind !== 'SAMPLE') fail('Duplicates and blanks check the work. They do not go into a visit.', 'failed-precondition');
    const chosen = list(data.results, parameters.size, 'results').map((value) => before.results.find((r) => r.result_id === value) ?? fail('A chosen result was removed. Refresh and try again.', 'aborted'));
    if (new Set(chosen.map((r) => r.parameter_code)).size !== chosen.length) fail('Choose one replicate for each measurement. The lab has not set a rule for averages.');
    const visit = await readVisit(tx, visitRef(db, before.submission_id));
    const readings = {}, links = {}, marks = {}, reported = {}, below = [];
    for (const r of chosen) {
      const name = parameters.get(r.parameter_code).name;
      if (r.hold) fail(`${name} ${HOLD_TEXT[r.hold]}. It stays with the sample.`, 'failed-precondition');
      const present = visit.readings.find((m) => m.parameter_code === r.parameter_code);
      if (present && present.lab_sample_id !== before.sample_id)
        fail(`The visit already has ${name}: ${present.entered_value}. It stays as recorded. The lab result stays with the sample until the lab decides which one to use.`, 'failed-precondition');
      if (r.outcome === 'NO_RESULT') fail(`${name} has no result to send.`, 'failed-precondition');
      if (r.outcome === 'NOT_DETECTED') {
        if (present) fail(`The visit has a number for ${name} from this sample. Clear it in the visit before sending “${r.mark}”.`, 'failed-precondition');
        reported['mark:' + r.parameter_code] = r.mark;
        marks[r.parameter_code] = { detection_limit: r.detection_limit, unit_code: r.entered_unit_code, lab_sample_id: before.sample_id, lab_result_id: r.result_id };
        below.push(`${name} (${r.mark}, lab sample ${before.code}${r.replicate > 1 ? ` replicate ${r.replicate}` : ''})`);
        continue;
      }
      readings[r.parameter_code] = {
        value: r.entered_value, unit: r.entered_unit_code, stage: 'LAB', method: r.method_name ?? '', instrument: r.instrument_name ?? '',
        analyzed: r.analyzed_at ? eastern(r.analyzed_at) : '', exception: '',
        notes: [`Lab sample ${before.code}${r.replicate > 1 ? `, replicate ${r.replicate}` : ''}.`, r.detection_limit != null ? `Detection limit ${r.detection_limit}.` : null, r.notes].filter(Boolean).join(' ').slice(0, 1000),
      };
      links[r.parameter_code] = { lab_sample_id: before.sample_id, lab_result_id: r.result_id };
    }
    const changes = { ...reported, ...(Object.keys(readings).length ? { readings } : {}) };
    if (below.length) {
      // The visit also says it in words, as a workbook import does, for readers that show only the notes.
      const notes = visit.rev.field_notes_original ?? '';
      const fresh = below.filter((line) => !notes.includes(line));
      if (fresh.length) changes.field_notes_original = [notes, `Below detection limit: ${fresh.join(', ')}.`].filter(Boolean).join(' ');
    }
    if (visit.rev.revision_status === 'SUBMITTED') changes.revision_note = `Laboratory results added from sample ${before.code}.`;
    const pending = before.requested.filter((code) => !before.results.some((r) => r.parameter_code === code));
    if (!pending.length && visit.rev.collection_stage === 'LAB_PENDING') changes.collection_stage = 'LAB_COMPLETED';
    const saved = await saveVisit({
      tx, db, account, now, data: { action: 'save', id: before.submission_id, version: visit.version, changes },
      links, marks,
      // Whoever measured or typed a result cannot later approve it.
      editors: chosen.map((r) => r.entered_by),
    });
    const sentIds = new Set(chosen.map((r) => r.result_id));
    const after = {
      ...before,
      // The visit gives the sample its site and date. Its date may have been corrected since they were matched.
      site_id: visit.parent.site_id, collected_at: visit.rev.collected_at,
      results: before.results.map((r) => {
        if (!sentIds.has(r.result_id)) return r;
        const { sent_before, ...rest } = r;
        return { ...rest, visit: { submission_id: before.submission_id, at: now, by: uid } };
      }),
    };
    const doc = store(tx, ref, { before, after, uid, now, action: 'SENT_TO_VISIT', changes: chosen.map((r) => ({ field: `result:${r.parameter_code}:${r.replicate}`, before: null, after: r.outcome === 'NOT_DETECTED' ? r.mark : r.entered_value })) });
    return { version: doc.version, status: saved.status };
  }

  /** Rows an import could not take, until a person says what happened to each. */
  async function settleHeldRow({ tx, db, uid, data, now }) {
    only(data, ['action', 'id', 'outcome', 'note']);
    const ref = db.collection('importHolds').doc(id(data.id));
    const row = (await tx.get(ref)).data();
    if (!row) fail('That row no longer exists.', 'not-found');
    if (!['OPEN', 'ENTERED_BY_HAND', 'LEFT_OUT', 'SOURCE_CORRECTED'].includes(data.outcome)) fail('Choose what happened to this row.');
    const note = text(data.note, 1000);
    if (!note) fail('Write a short note, so the next person knows why.');
    tx.update(ref, { state: data.outcome, open: data.outcome === 'OPEN', note, decided_by: uid, decided_at: now, decisions: [...(row.decisions ?? []), { state: data.outcome, note, by: uid, at: now }] });
    return { state: data.outcome };
  }

  const single = { 'lab.register': register, 'lab.receive': receive, 'lab.update': update, 'lab.remove': remove, 'lab.cancel': cancel, 'lab.send': send, 'lab.held': settleHeldRow };
  return async function lab({ db, auth, account, data, now, accessFor }) {
    const uid = account.uid;
    if (data.action === 'lab.people') {
      only(data, ['action']);
      await db.runTransaction(accessFor, { readOnly: true });
      return people({ db, auth });
    }
    if (data.action === 'lab.results') return results({ db, uid, data, now, accessFor });
    const run = single[data.action] ?? fail('Unknown lab action.');
    return db.runTransaction(async (tx) => run({ tx, db, auth, uid, account, data, now, access: await accessFor(tx) }));
  };
}
