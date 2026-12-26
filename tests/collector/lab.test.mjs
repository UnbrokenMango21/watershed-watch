import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { collectorWorkspace } from '../../profile/collector.mjs';
import { holdReason, sampleState } from '../../profile/lab.mjs';
import { runValidationForSubmission } from '../../validation/orchestrator.mjs';
import { Timestamp } from 'firebase-admin/firestore';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) throw Error('Local emulator required');
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, 'lab-' + randomUUID());
const db = getFirestore(app);
const claims = (uid) => ({ role: uid === 'boss' ? 'QC_REVIEWER' : 'COLLECTOR' });
const auth = {
  getUser: async (uid) => ({ uid, emailVerified: true, email: uid + '@example.org', customClaims: claims(uid) }),
  getUsers: async (ids) => ({ users: ids.map(({ uid }) => ({ uid, emailVerified: true, customClaims: claims(uid) })) }),
};
const now = new Date('2026-09-10T18:00Z');
const siteId = 'lab-site-' + randomUUID(), otherSite = 'lab-site-' + randomUUID();
const call = (uid, data) => collectorWorkspace({ db, auth, uid, data, now });
const sample = async (id) => (await db.doc('labSamples/' + id).get()).data();
const history = async (id) => (await db.collection(`labSamples/${id}/history`).get()).docs.map((d) => d.data()).sort((a, b) => a.version - b.version);
const nitrate = (id, extra = {}) => ({ id, parameter: 'NITRATE_MG_L', outcome: 'MEASURED', value: 6.2, unit: 'mg-no3-l', method: 'Ion chromatography', analyzed: '2026-09-09T11:30', ...extra });
let dayNumber = 1;
/** A field visit waiting for the lab, with a pH the crew measured. */
async function visit(readings = { PH: { value: 7, unit: 'ph-standard' } }) {
  const day = String(dayNumber++).padStart(2, '0');
  const { id } = await call('crew', { action: 'create', siteId, changes: {
    collected: `2026-08-${day}T10:15`, latitude: 40.8, longitude: -77.8, gps_accuracy_m: 10, data_collected_by: 'Field team', test_type: 'Mixed In-situ + Lab',
    weather_condition: 'Cloudy', water_clarity: 'Clear', precipitation: 'None', flow_condition: 'Normal', method_name: 'Field meter', collection_stage: 'LAB_PENDING', readings } });
  return id;
}
const register = async (uid, samples) => call(uid, { action: 'lab.register', requestId: randomUUID(), samples });

before(async () => {
  for (const [id, code] of [[siteId, 'LS1'], [otherSite, 'LS2']])
    await db.doc('siteCatalog/' + id).set({ site_id: id, site_name_display: 'Lab Creek ' + code, site_name_public: 'Study', site_code: code, active: true, publication_approved: true, latitude: 40.8, longitude: -77.8, site_tolerance_m: 35, updated_at: now });
  for (const uid of ['crew', 'bench', 'bench2', 'boss', 'walkin'])
    await db.doc('users/' + uid).set({ active: true, role: claims(uid).role, display_name: uid, lab_access: ['crew', 'bench', 'bench2'].includes(uid) });
});
after(() => deleteApp(app));

test('state follows the record: expected, received, in analysis, done, cancelled', () => {
  const at = (extra) => sampleState({ requested: ['PH', 'TDS_MG_L'], results: [], ...extra }).status;
  assert.equal(at({}), 'EXPECTED');
  assert.equal(at({ received_at: now }), 'RECEIVED');
  assert.equal(at({ received_at: now, results: [{ parameter_code: 'PH' }] }), 'IN_ANALYSIS');
  assert.equal(at({ received_at: now, results: [{ parameter_code: 'PH' }, { parameter_code: 'TDS_MG_L' }] }), 'DONE');
  assert.equal(at({ received_at: now, cancelled_at: now }), 'CANCELLED');
  assert.equal(sampleState({ requested: [], results: [{ parameter_code: 'PH' }], received_at: now }).open, true, 'nothing asked for never counts as finished');
});

test('unclear science is held, never changed', () => {
  const r = (parameter_code, entered_value, detection_limit = null) => holdReason({ outcome: 'MEASURED', parameter_code, entered_value, detection_limit });
  assert.equal(r('SEDIMENT_MG_L', -2), 'NEGATIVE');
  assert.equal(r('ORP_MV', -80), null, 'a negative ORP is ordinary');
  assert.equal(r('NITRATE_MG_L', 0), null, 'zero is a result');
  assert.equal(r('NITRATE_MG_L', 0.02, 0.05), 'BELOW_STATED_LIMIT');
});

test('a volunteer cannot read or write lab work through the server', async () => {
  for (const data of [{ action: 'lab.people' }, { action: 'lab.register', requestId: randomUUID(), samples: [{}] }, { action: 'lab.results', entries: [nitrate('x')] }])
    await assert.rejects(call('walkin', data), { code: 'permission-denied' });
  assert.deepEqual((await call('bench', { action: 'lab.people' })).people.map((p) => p.uid).filter((u) => ['crew', 'bench', 'bench2', 'boss', 'walkin'].includes(u)), ['bench', 'bench2', 'boss', 'crew']);
});

test('field visit → sample → results → visit → independent review, with the field reading untouched', async () => {
  const visitId = await visit();
  const requestId = randomUUID(), request = { action: 'lab.register', requestId, samples: [{ submissionId: visitId, requested: ['NITRATE_MG_L', 'SEDIMENT_MG_L'], batch: 'IC run 14', dueOn: '2026-09-20' }] };
  const { ids: [id], codes: [code] } = await call('crew', request);
  assert.match(code, /^LS1-202608\d\d-1$/);
  assert.deepEqual((await call('crew', request)).ids, [id], 'a retry returns the same sample');
  assert.equal((await sample(id)).status, 'EXPECTED');
  assert.equal((await sample(id)).site_id, siteId);
  await call('bench', { action: 'lab.receive', ids: [id], condition: 'Cold, sealed' });
  assert.equal((await call('bench2', { action: 'lab.receive', ids: [id] })).changed, 0, 'the first receipt stands');
  assert.equal((await sample(id)).received_by, 'bench');
  await call('boss', { action: 'lab.update', id, version: 2, changes: { assignedTo: 'bench2' } });
  await assert.rejects(call('boss', { action: 'lab.update', id, version: 2, changes: { batch: 'x' } }), { code: 'aborted' }, 'a stale page cannot overwrite');
  await assert.rejects(call('boss', { action: 'lab.update', id, version: 3, changes: { assignedTo: 'walkin' } }), /lab access/);

  const saved = await call('bench2', { action: 'lab.results', entries: [
    nitrate(id, { limit: 0.05 }), nitrate(id, { replicate: 2, value: 6.4 }),
    { id, parameter: 'SEDIMENT_MG_L', outcome: 'MEASURED', value: -2, unit: 'mg-l', method: 'Gravimetric', analyzed: '2026-09-09T15:00' },
    { id, parameter: 'PH', outcome: 'MEASURED', value: 7.4, unit: 'ph-standard', method: 'Bench meter', analyzed: '2026-09-09T15:00' },
  ] });
  assert.equal(saved.samples[0].saved, 4);
  let s = await sample(id);
  assert.equal(s.status, 'DONE');
  assert.equal(s.held, true);
  assert.equal(s.results.find((r) => r.parameter_code === 'SEDIMENT_MG_L').entered_value, -2, 'a held value is stored as written');
  const result = (parameter, replicate = 1) => s.results.find((r) => r.parameter_code === parameter && r.replicate === replicate);
  const send = (results) => call('bench', { action: 'lab.send', id, version: s.version, results: results.map((r) => r.result_id) });
  await assert.rejects(send([result('SEDIMENT_MG_L')]), /has not decided what a negative result means/);
  await assert.rejects(send([result('PH')]), /visit already has pH: 7\. It stays as recorded/);
  await assert.rejects(send([result('NITRATE_MG_L'), result('NITRATE_MG_L', 2)]), /one replicate/);
  const before = await call('bench', { action: 'open', id: visitId });
  assert.equal(before.data.readings.NITRATE_MG_L, undefined, 'a refused result left the visit alone');
  await send([result('NITRATE_MG_L')]);
  const after = await call('bench', { action: 'open', id: visitId });
  assert.equal(after.data.readings.PH.value, 7);
  assert.equal(after.data.readings.NITRATE_MG_L.value, 6.2);
  assert.equal(after.data.readings.NITRATE_MG_L.unit, 'mg-no3-l');
  assert.equal(after.data.readings.NITRATE_MG_L.sample, id);
  assert.match(after.data.readings.NITRATE_MG_L.notes, /Lab sample LS1-.* Detection limit 0\.05/);
  assert.equal(after.data.collection_stage, 'LAB_COMPLETED');
  s = await sample(id);
  assert.equal(result('NITRATE_MG_L').visit.submission_id, visitId);
  await assert.rejects(call('bench', { action: 'lab.update', id, version: s.version, changes: { submissionId: null }, reason: 'x' }), /already in its visit/);

  // Editing the value by hand breaks the link. Editing only its note does not.
  const reading = after.data.readings.NITRATE_MG_L;
  await call('crew', { action: 'save', id: visitId, version: after.version, changes: { readings: { NITRATE_MG_L: { ...reading, notes: 'Checked.' } } } });
  assert.equal((await call('crew', { action: 'open', id: visitId })).data.readings.NITRATE_MG_L.sample, id);

  await call('crew', { action: 'submit', id: visitId, version: (await call('crew', { action: 'open', id: visitId })).version });
  await runValidationForSubmission({ db, Timestamp, submissionId: visitId, now });
  const ref = db.doc('submissions/' + visitId), parent = (await ref.get()).data();
  assert.equal(parent.status, 'PENDING_REVIEW');
  assert(parent.science_editors.includes('bench2'), 'the analyst counts as someone who worked on the visit');
  // A correction found after sending: the sample keeps both values and says the visit has the older one.
  await assert.rejects(call('bench2', { action: 'lab.results', entries: [nitrate(id, { value: 6.3, revision: 1 })] }).then((r) => { if (r.samples[0].error) throw Error(r.samples[0].error); }), /Say why/);
  const fixed = await call('bench2', { action: 'lab.results', reason: 'Dilution factor corrected', entries: [nitrate(id, { value: 6.3, revision: 1 })] });
  assert.equal(fixed.samples[0].saved, 1);
  s = await sample(id);
  assert.equal(result('NITRATE_MG_L').visit, null);
  assert.equal(result('NITRATE_MG_L').sent_before.submission_id, visitId);
  await assert.rejects(send([result('NITRATE_MG_L')]), /in review or closed/);
  const log = await history(id);
  assert.deepEqual(log.map((h) => h.action), ['REGISTERED', 'RECEIVED', 'CHANGED', 'RESULTS', 'SENT_TO_VISIT', 'RESULTS']);
  const last = log.at(-1);
  assert.equal(last.by, 'bench2');
  assert.equal(last.reason, 'Dilution factor corrected');
  assert.equal(last.changes[0].before.entered_value, 6.2);
  assert.equal(last.changes[0].after.entered_value, 6.3);
});

test('not detected goes to the visit in words, never as a number', async () => {
  const visitId = await visit();
  const { ids: [id] } = await register('bench', [{ submissionId: visitId, requested: ['NITRATE_MG_L'], received: true }]);
  const nd = { id, parameter: 'NITRATE_MG_L', outcome: 'NOT_DETECTED', mark: 'ND', unit: 'mg-n-l', limit: 0.05 };
  const refused = async (entry, message) => assert.match((await call('bench', { action: 'lab.results', entries: [entry] })).samples[0].error, message);
  await refused({ ...nd, value: 0 }, /cannot have a number/);
  await refused({ ...nd, mark: 'zero' }, /how the lab reported/);
  await refused({ id, parameter: 'NITRATE_MG_L', outcome: 'NO_RESULT', unit: 'mg-n-l' }, /Say why/);
  await refused(nitrate(id, { analyzed: '2026-07-01T10:00' }), /before the sample was collected/);
  await refused(nitrate(id, { unit: 'percent' }), /unit/);
  await call('bench', { action: 'lab.results', entries: [nd] });
  const s = await sample(id);
  assert.equal(s.results[0].value, null);
  await call('bench', { action: 'lab.send', id, version: s.version, results: [s.results[0].result_id] });
  const { data } = await call('bench', { action: 'open', id: visitId });
  assert.equal(data.readings.NITRATE_MG_L, undefined);
  assert.match(data.field_notes_original, /Below detection limit: Nitrate \(ND, lab sample /);
  assert.equal(data['mark:NITRATE_MG_L'], 'ND');
  const stored = (await db.collection(`submissions/${visitId}/revisions`).get()).docs[0].get('below_detection').NITRATE_MG_L;
  assert.deepEqual([stored.mark, stored.detection_limit, stored.unit_code, stored.lab_sample_id], ['ND', 0.05, 'mg-n-l', id]);
});

test('a mark typed into the visit: kept as written, replaced by a number, refused beside one, carried into a correction', async () => {
  const id = await visit();
  const open = () => call('bench', { action: 'open', id });
  const save = async (changes) => call('bench', { action: 'save', id, version: (await open()).version, changes });
  await assert.rejects(save({ 'mark:SULFATE_MG_L': 'none' }), /how the lab reported Sulfate/);
  await assert.rejects(save({ 'mark:SULFATE_MG_L': '0' }), /how the lab reported Sulfate/);
  await assert.rejects(save({ 'mark:NOT_A_CODE': 'ND' }), /Unsupported fields/);
  await assert.rejects(save({ 'mark:PH': 'ND' }), /has a number for pH/);
  await save({ 'mark:SULFATE_MG_L': '<0.05', 'mark:CHLORIDE_MG_L': 'BDL' });
  assert.equal((await open()).data['mark:SULFATE_MG_L'], '<0.05');
  assert.equal((await db.collectionGroup('measurements').get()).docs.some((d) => d.ref.path.includes(id) && d.get('parameter_code') === 'SULFATE_MG_L'), false, 'no number is made from the mark');
  const sulfate = { value: 4, unit: 'mg-l', stage: 'LAB', method: 'IC', analyzed: '' };
  await save({ readings: { SULFATE_MG_L: sulfate } });
  let { data } = await open();
  assert.equal(data['mark:SULFATE_MG_L'], undefined, 'the number replaced the mark');
  assert.equal(data['mark:CHLORIDE_MG_L'], 'BDL', 'and only that one');
  await save({ 'mark:SULFATE_MG_L': 'ND', readings: { SULFATE_MG_L: null } });
  await save({ 'mark:CHLORIDE_MG_L': null });
  ({ data } = await open());
  assert.deepEqual([data['mark:SULFATE_MG_L'], data['mark:CHLORIDE_MG_L'], data.readings.SULFATE_MG_L], ['ND', undefined, undefined]);
  const log = (await call('bench', { action: 'changes', id })).entries.flatMap((e) => e.changes.map((c) => c.field));
  assert.ok(log.filter((f) => f === 'mark:SULFATE_MG_L').length >= 3, 'every step is in the change list');
  // A submitted and returned visit opens its correction with the mark.
  await save({ collection_stage: 'LAB_COMPLETED' });
  await call('bench', { action: 'submit', id, version: (await open()).version });
  await db.doc('submissions/' + id).update({ status: 'NEEDS_CORRECTION' });
  await save({ revision_note: 'Checked again.' });
  assert.equal((await open()).data['mark:SULFATE_MG_L'], 'ND');
  assert.equal((await open()).number, 2);
});

test('the collector can see where a bottle is, never its results, and only beside its own visit', async () => {
  const first = await visit(), second = await visit();
  const beside = async (visitId) => (await db.collection(`submissions/${visitId}/labStatus`).get()).docs.map((d) => d.data());
  const { ids: [id] } = await register('bench', [{ submissionId: first, requested: ['NITRATE_MG_L'] }]);
  await register('bench', [{ submissionId: first, kind: 'BLANK' }]);
  assert.deepEqual((await beside(first)).map((s) => s.status), ['EXPECTED'], 'blanks are the lab\'s own checks');
  await call('bench', { action: 'lab.receive', ids: [id] });
  await call('bench', { action: 'lab.results', entries: [nitrate(id)] });
  const [status] = await beside(first);
  assert.equal(status.status, 'DONE');
  assert.deepEqual(Object.keys(status).sort(), ['code', 'received_at', 'sample_id', 'status', 'updated_at']);
  await call('bench', { action: 'lab.update', id, version: (await sample(id)).version, changes: { submissionId: second }, reason: 'Matched to the wrong visit.' });
  assert.equal((await beside(first)).length, 0);
  assert.equal((await beside(second)).length, 1);
  await call('bench', { action: 'lab.update', id, version: (await sample(id)).version, changes: { kind: 'DUPLICATE' }, reason: 'It is the second bottle.' });
  assert.equal((await beside(second)).length, 0);
});

test('a sample takes the visit\'s corrected date when its results go in', async () => {
  const visitId = await visit();
  const { ids: [id] } = await register('bench', [{ submissionId: visitId, requested: ['NITRATE_MG_L'], received: true }]);
  await call('bench', { action: 'lab.results', entries: [nitrate(id)] });
  const { version } = await call('crew', { action: 'open', id: visitId });
  await call('crew', { action: 'save', id: visitId, version, changes: { collected: '2026-07-15T09:00' } });
  const s = await sample(id);
  await call('bench', { action: 'lab.send', id, version: s.version, results: [s.results[0].result_id] });
  assert.equal((await sample(id)).collected_at.toDate().toISOString(), '2026-07-15T13:00:00.000Z');
});

test('a bottle without a visit waits, and matching checks site and day', async () => {
  const visitId = await visit();
  const { ids: [id] } = await register('bench', [{ code: 'Tape 7', siteId: otherSite, collected: '2026-08-02', received: true }]);
  await assert.rejects(register('bench', [{ code: 'tape7' }]), /already used/, 'the same label in another spelling is the same bottle');
  const s = await sample(id);
  await assert.rejects(call('bench', { action: 'lab.send', id, version: s.version, results: ['x'] }), /Match this sample/);
  await assert.rejects(call('bench', { action: 'lab.update', id, version: s.version, changes: { submissionId: visitId } }), /differs from that visit/);
  await call('bench', { action: 'lab.update', id, version: s.version, changes: { submissionId: visitId }, reason: 'Label was read wrong. Confirmed with the field notebook.' });
  const linked = await sample(id);
  assert.equal(linked.site_id, siteId);
  const entry = (await history(id)).at(-1);
  assert.deepEqual(entry.changes.map((c) => c.field).sort(), ['collected_at', 'site_id', 'submission_id']);
  await assert.rejects(call('bench', { action: 'lab.update', id, version: linked.version, changes: { code: 'Tape 8' } }), /Say why/);
  await call('bench', { action: 'lab.update', id, version: linked.version, changes: { code: 'Tape 8' }, reason: 'Relabelled' });
  await register('bench', [{ code: 'Tape 7' }]); // The old label is free again.
});

test('one bad entry does not stop the run, two people cannot overwrite each other, and only a supervisor cancels', async () => {
  const { ids } = await register('bench', [{ code: 'Run A', requested: ['CHLORIDE_MG_L'] }, { code: 'Run B' }, { code: 'Run C' }]);
  const chloride = (id, value, extra) => ({ id, parameter: 'CHLORIDE_MG_L', outcome: 'MEASURED', value, unit: 'mg-l', ...extra });
  const { samples } = await call('bench', { action: 'lab.results', entries: [chloride(ids[0], 9.1), chloride(ids[1], 9.2, { unit: 'percent' }), chloride(ids[2], 9.3)] });
  assert.deepEqual(ids.map((id) => Boolean(samples.find((s) => s.id === id).error)), [false, true, false]);
  assert.equal((await sample(ids[0])).status, 'DONE');
  assert((await sample(ids[0])).received_at, 'work on a bottle proves it arrived');
  const clash = await call('bench2', { action: 'lab.results', entries: [chloride(ids[0], 12)] });
  assert.match(clash.samples[0].error, /not seen/);
  const [one, two] = await Promise.all(['bench', 'bench2'].map((uid) => call(uid, { action: 'lab.results', reason: 'Rerun', entries: [chloride(ids[2], uid === 'bench' ? 10 : 11, { revision: 1 })] })));
  assert.equal([one, two].filter((r) => r.samples[0].error).length, 1, 'exactly one of two simultaneous changes lands');
  const s = await sample(ids[1]);
  await assert.rejects(call('bench', { action: 'lab.cancel', id: ids[1], version: s.version, cancelled: true, reason: 'Broken' }), { code: 'permission-denied' });
  await call('boss', { action: 'lab.cancel', id: ids[1], version: s.version, cancelled: true, reason: 'Broken' });
  assert.match((await call('bench', { action: 'lab.results', entries: [chloride(ids[1], 9)] })).samples[0].error, /cancelled/);
});

test('a month of results for 50 samples saves in one request', async () => {
  const { ids } = await register('bench', Array.from({ length: 50 }, (_, i) => ({ code: `Bulk ${i + 1}`, requested: ['CHLORIDE_MG_L', 'SULFATE_MG_L'] })));
  const entries = ids.flatMap((id, i) => ['CHLORIDE_MG_L', 'SULFATE_MG_L'].map((parameter) => ({ id, parameter, outcome: 'MEASURED', value: i + 0.5, unit: 'mg-l' })));
  const first = await call('bench', { action: 'lab.results', entries });
  assert.equal(first.samples.reduce((n, s) => n + (s.saved ?? 0), 0), 100);
  const again = await call('bench', { action: 'lab.results', entries });
  assert.equal(again.samples.reduce((n, s) => n + (s.saved ?? 0), 0), 0, 'sending the same run again changes nothing');
  assert.equal((await db.collection('labSamples').where('open', '==', false).get()).docs.filter((d) => ids.includes(d.id)).length, 50);
});

/** The December workbook's shape with invented values: 373 rows, 304 usable, 13 negative sediment, 56 empty. */
function workbook() {
  const head = ['Site ID', 'Site Name', 'Date', 'Collected', 'pH', 'TDS (ppm)', 'Sediment (mg/L)', 'Bottle colour'];
  const rows = Array.from({ length: 373 }, (_, i) => {
    const day = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), first = ['1', 'Lab Creek LS1', day, 'Crew'];
    if (i % 28 === 5 && i < 364) return [...first, 7.1, 120, -1.5, 'blue'];
    if (i % 6 === 0 && i / 6 < 56) return [...first, '', '', '', 'blue'];
    return [...first, 7 + (i % 9) / 10, 100 + i, i % 5, 'blue'];
  });
  return [head, ...rows].map((r) => r.join(',')).join('\n');
}
test('a whole workbook: usable rows go in, doubtful rows are kept for a decision, nothing repeats', async () => {
  const text = workbook(), fileBase64 = Buffer.from(text).toString('base64'), sha = createHash('sha256').update(Buffer.from(text)).digest('hex');
  const lines = text.split('\n').slice(1).map((l) => l.split(','));
  const negative = lines.filter((l) => Number(l[6]) < 0).length, empty = lines.filter((l) => !l[4] && !l[5] && !l[6]).length, good = 373 - negative - empty;
  assert.equal(negative, 13);
  const file = { action: 'import', fileName: 'invented.csv', fileBase64 };
  const first = await call('bench', { ...file, mode: 'inspect' });
  assert.deepEqual(first.headers.filter((h) => h.key === null).map((h) => h.title), ['Collected', 'Bottle colour'], 'unknown headings are asked about, not guessed');
  const columns = { 3: 'collected_by', 7: '' };
  const seen = await call('bench', { ...file, mode: 'inspect', columns });
  assert.deepEqual(seen.errors, []);
  assert.deepEqual(seen.skipped, ['Bottle colour']);
  await assert.rejects(call('bench', { ...file, mode: 'inspect', columns: { 3: 'status' } }), /listed field/);
  const request = { ...file, sha, sheet: seen.sheet, columns, siteMap: { [seen.sites[0].key]: siteId }, basis: { nitrate: 'mg-n-l', phosphate: 'mg-p-l' } };
  const preview = await call('bench', { ...request, mode: 'preview' });
  assert.equal(preview.records.length, good);
  assert.equal(preview.issues.length, 13);
  assert.equal(preview.empty, empty);
  assert(preview.issues.every((i) => /Sediment -1\.5 is negative/.test(i.message) && i.siteId === siteId && i.day));
  assert.equal((await db.collection('submissions').where('collector_user_id', '==', 'bench').where('site_id', '==', siteId).get()).docs.filter((d) => d.get('import_source')).length, 0, 'a preview writes nothing');
  assert.deepEqual(await call('bench', { ...request, mode: 'hold' }), { kept: 13, total: 13 });
  const held = async () => (await db.collection('importHolds').where('file_sha256', '==', sha).get()).docs;
  const [row] = await held();
  assert.equal(row.get('cells').SEDIMENT_MG_L == -1.5, true, 'the original cell is kept');
  await assert.rejects(call('bench', { action: 'lab.held', id: row.id, outcome: 'LEFT_OUT' }), /short note/);
  await call('boss', { action: 'lab.held', id: row.id, outcome: 'LEFT_OUT', note: 'Filter weighed wet.' });
  assert.deepEqual(await call('bench', { ...request, mode: 'hold' }), { kept: 0, total: 13 }, 'the same file again changes no decision');
  assert.equal((await held()).filter((d) => d.get('open')).length, 12);
  // Stop after three groups, as a closed laptop would, then carry on from a fresh preview.
  const rows = preview.records.map((r) => r.row);
  for (let i = 0; i < 60; i += 20) await call('bench', { ...request, mode: 'stage', selected: rows.slice(i, i + 20) });
  await assert.rejects(call('bench', { ...request, mode: 'stage', selected: rows.slice(0, 1) }), { code: 'already-exists' });
  await assert.rejects(call('bench', { ...request, mode: 'stage', selected: [preview.issues[0].row] }), /Only checked/, 'a held row can never be staged');
  const rest = await call('bench', { ...request, mode: 'preview' });
  const left = rest.records.filter((r) => !r.matches.length).map((r) => r.row);
  assert.equal(left.length, good - 60);
  for (let i = 0; i < left.length; i += 20) await call('bench', { ...request, mode: 'stage', selected: left.slice(i, i + 20) });
  const made = (await db.collection('submissions').where('collector_user_id', '==', 'bench').get()).docs.filter((d) => d.get('import_source')?.file_sha256 === sha);
  assert.equal(made.length, good);
  assert(made.every((d) => d.get('status') === 'DRAFT'), 'imported visits are private drafts');
});

test('the change list says who changed what, when, from what to what', async () => {
  const id = await visit({ PH: { value: 7, unit: 'ph-standard' }, TDS_MG_L: { value: 90, unit: 'mg-l' } });
  const open = () => call('bench', { action: 'open', id });
  await call('bench', { action: 'save', id, version: (await open()).version, changes: { readings: { PH: { value: 7.2, unit: 'ph-standard' } } } });
  await call('bench2', { action: 'save', id, version: (await open()).version, changes: { weather_condition: 'Partly Cloudy', readings: { TDS_MG_L: null } } });
  const { entries } = await call('crew', { action: 'changes', id });
  assert.equal(entries.length, 2);
  const by = (name) => entries.find((e) => e.by === name).changes;
  const ph = by('bench').find((c) => c.field === 'reading:PH');
  assert.deepEqual([ph.before.value, ph.after.value], [7, 7.2]);
  assert.deepEqual(by('bench2').map((c) => c.field).sort(), ['reading:TDS_MG_L', 'weather_condition']);
  assert.equal(by('bench2').find((c) => c.field === 'reading:TDS_MG_L').before.value, 90, 'a cleared reading is still on record');
  await assert.rejects(call('walkin', { action: 'changes', id }), { code: 'permission-denied' });
});
