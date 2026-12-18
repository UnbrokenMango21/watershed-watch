// Independent review on local emulators (demo-* project only). Invented sites, people and values.
// Run: firebase emulators:exec --project demo-watershed-collector --only firestore,auth "node --test tests/review/data/emulator_data.test.mjs"
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { collectorWorkspace } from '../../../profile/collector.mjs';
import { runWorkbookImport } from '../../../profile/workbook_import.mjs';
import { runValidationForSubmission } from '../../../validation/orchestrator.mjs';
import { applyReviewDecision } from '../../../web/lib/reviewSubmission.mjs';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) throw Error('Local emulator required');
if (!/^demo-/.test(process.env.GCLOUD_PROJECT ?? '')) throw Error('Use a demo-* project');
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, 'review-data-' + randomUUID());
const db = getFirestore(app);
const now = new Date('2026-09-01T20:30Z');
const roles = { lab: 'COLLECTOR', lab2: 'COLLECTOR', manager: 'ADMIN', rev2: 'QC_REVIEWER' };
const auth = { getUser: async (uid) => ({ uid, emailVerified: true, disabled: false, email: uid + '@example.org', customClaims: { role: roles[uid] } }) };
const basis = { nitrate: 'mg-n-l', phosphate: 'mg-p-l' };
const H = ['SiteID', 'SiteName', 'Date', 'Temp_C', 'PH', 'Chloride (mg/L)'];
const desk = (uid, data) => collectorWorkspace({ db, auth, uid, data, now });

before(async () => {
  for (const [uid, role] of Object.entries(roles)) await db.collection('users').doc(uid).set({ active: true, role, lab_access: uid.startsWith('lab') });
});
after(async () => { await deleteApp(app); });

async function newSite() {
  const site_id = randomUUID();
  await db.collection('siteCatalog').doc(site_id).set({ site_id, site_name_display: 'Fixture Run', site_name_public: 'Study site', site_code: 'RV' + site_id.slice(0, 4),
    active: true, publication_approved: true, latitude: 40.8, longitude: -77.8, site_tolerance_m: 35, updated_at: now });
  return site_id;
}
async function book(rows, extra, header = H) {
  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet('Main');
  s.addRow(header);
  for (const r of rows) s.addRow(r);
  extra?.(wb);
  return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
}
const reviewerImport = (data) => runWorkbookImport({ db, auth, uid: 'manager', data, Timestamp, GeoPoint, runValidationForSubmission, now });
async function stored(id, field = 'current_revision_id') {
  const sub = (await db.collection('submissions').doc(id).get()).data();
  const rev = db.collection('submissions').doc(id).collection('revisions').doc(sub[field]);
  const ms = (await rev.collection('measurements').get()).docs.map((d) => d.data());
  return { sub, rev: (await rev.get()).data(), m: Object.fromEntries(ms.map((x) => [x.parameter_code, x.entered_value])) };
}

const FIELD = ['SiteID', 'SiteName', 'Date', 'Temp_C', 'PH'];
test('reviewer import: the same file twice writes once; a changed file after approval never overwrites the approved values', async () => {
  const siteId = await newSite();
  const siteMap = { '9|fixture run': siteId };
  const v1 = await book([['9', 'Fixture Run', new Date('2026-04-01T00:00:00Z'), 9.5, 7.1]], null, FIELD);
  const first = await reviewerImport({ mode: 'apply', fileName: 'v1.xlsx', fileBase64: v1, siteMap, basis });
  assert.equal(first.applied.created, 1);
  const again = await reviewerImport({ mode: 'apply', fileName: 'v1.xlsx', fileBase64: v1, siteMap, basis });
  assert.deepEqual([again.applied.created, again.applied.skipped], [0, 1], 'idempotent');
  const id = (await db.collection('submissions').where('site_id', '==', siteId).get()).docs[0].id;
  const before = await stored(id);
  assert.equal(before.sub.status, 'PENDING_REVIEW');
  await assert.rejects(applyReviewDecision({ db, Timestamp, submissionId: id, expectedRevisionId: before.sub.current_revision_id, decision: 'APPROVE', reviewerUid: 'manager', reviewerRole: 'ADMIN' }),
    /edited this observation/, 'the reviewer who imported cannot approve it');
  await applyReviewDecision({ db, Timestamp, submissionId: id, expectedRevisionId: before.sub.current_revision_id, decision: 'APPROVE', reviewerUid: 'rev2', reviewerRole: 'QC_REVIEWER' });
  const v2 = await book([['9', 'Fixture Run', new Date('2026-04-01T00:00:00Z'), 9.5, 6.4]], null, FIELD);
  const checked = await reviewerImport({ mode: 'check', fileName: 'v2.xlsx', fileBase64: v2, siteMap, basis });
  assert.equal(checked.existing, 1, 'the check tells the reviewer the visit already exists');
  const second = await reviewerImport({ mode: 'apply', fileName: 'v2.xlsx', fileBase64: v2, siteMap, basis });
  assert.deepEqual([second.applied.created, second.applied.skipped], [0, 1]);
  const after = await stored(id);
  assert.deepEqual(after.m, { PH: 7.1 });
  assert.equal(after.sub.status, 'APPROVED');
  assert.equal(after.sub.reviewed_revision_id, before.sub.current_revision_id);
  // The lab Collector path refuses to stage the changed row over the approved visit.
  const file = { action: 'import', fileName: 'v2.xlsx', fileBase64: v2 };
  const info = await desk('lab', { ...file, mode: 'inspect' });
  const preview = await desk('lab', { ...file, mode: 'preview', sha: info.sha, siteMap, basis });
  assert.deepEqual(preview.records[0].matches, [id]);
  await assert.rejects(desk('lab', { ...file, mode: 'stage', sha: info.sha, siteMap, basis, selected: [2] }), /matches an existing visit/);
  const { rows } = await desk('lab', { action: 'rows', ids: [id] });
  assert.equal(rows[0].canEdit, false, 'an approved visit cannot take workbook results in the sheet');
});

test('re-import after a correction: revision 1 and the lab draft of revision 2 are both left alone', async () => {
  const siteId = await newSite();
  const siteMap = { '9|fixture run': siteId };
  const v1 = await book([['9', 'Fixture Run', new Date('2026-04-03T00:00:00Z'), 9.5, 7.1, 12]]);
  await reviewerImport({ mode: 'apply', fileName: 'c1.xlsx', fileBase64: v1, siteMap, basis });
  const id = (await db.collection('submissions').where('site_id', '==', siteId).get()).docs[0].id;
  const r1 = await stored(id);
  assert.equal(r1.sub.status, 'NEEDS_CORRECTION', 'lab results without an analysis time go back for correction');
  const { version } = await desk('lab', { action: 'open', id });
  await desk('lab', { action: 'save', id, version, changes: { revision_note: 'Analysis time from the lab book.', readings: { CHLORIDE_MG_L: { value: 12.4, unit: 'mg-l', stage: 'LAB', analyzed: '2026-04-04T09:00', method: 'Ion chromatography' } } } });
  const draft = await stored(id, 'desktop_revision_id');
  assert.equal(draft.rev.revision_no, 2);
  const v2 = await book([['9', 'Fixture Run', new Date('2026-04-03T00:00:00Z'), 9.5, 6.0, 99]]);
  const again = await reviewerImport({ mode: 'apply', fileName: 'c2.xlsx', fileBase64: v2, siteMap, basis });
  assert.deepEqual([again.applied.created, again.applied.skipped], [0, 1]);
  assert.deepEqual((await stored(id)).m, r1.m, 'revision 1 unchanged');
  assert.deepEqual((await stored(id, 'desktop_revision_id')).m, { PH: 7.1, CHLORIDE_MG_L: 12.4 }, 'revision 2 draft unchanged');
});

test('[finding 12] reviewer path: a value that a companion sheet calls below detection is written with no trace on the record', async () => {
  const siteId = await newSite();
  const fileBase64 = await book([['9', 'Fixture Run', new Date('2026-04-02T00:00:00Z'), 9.5, 7.1, 4.2]], (wb) => {
    const s = wb.addWorksheet('9'); s.addRow(['Date', 'Chloride (mg/L)']); s.addRow([new Date('2026-04-02T00:00:00Z'), 'BDL']);
  });
  const data = { fileName: 'conflict.xlsx', fileBase64, siteMap: { '9|fixture run': siteId }, basis };
  const checked = await reviewerImport({ ...data, mode: 'check' });
  assert.equal(checked.warningCount, 1);
  let applied;
  try { applied = await reviewerImport({ ...data, mode: 'apply' }); } catch (error) { return; } // refusing is acceptable
  assert.equal(applied.applied.created, 1);
  const id = (await db.collection('submissions').where('site_id', '==', siteId).get()).docs[0].id;
  const { rev, m } = await stored(id);
  assert.equal(m.CHLORIDE_MG_L, 4.2);
  const flags = (await db.collection('submissions').doc(id).collection('revisions').doc(rev.revision_id).collection('validationFlags').get()).docs.map((d) => d.get('message'));
  assert.ok(/chloride/i.test(rev.field_notes_original) || flags.some((f) => /below detection/i.test(f)), 'the reviewer of this visit cannot see that a companion sheet says BDL');
});

test('Collector staging stages up to 20 rows and refuses 21', async () => {
  const siteId = await newSite();
  const rows = Array.from({ length: 21 }, (_, i) => ['9', 'Fixture Run', new Date(Date.UTC(2026, 0, 1 + i)), 5, 7, 1]);
  const fileBase64 = await book(rows);
  const file = { action: 'import', fileName: 'many.xlsx', fileBase64 };
  const info = await desk('lab', { ...file, mode: 'inspect' });
  const check = { ...file, sha: info.sha, siteMap: { '9|fixture run': siteId }, basis };
  await assert.rejects(desk('lab', { ...check, mode: 'stage', selected: rows.map((_, i) => i + 2) }), /between 1 and 20/);
  await assert.rejects(desk('lab', { ...check, mode: 'stage', selected: [2, 2] }), /between 1 and 20/);
  const { ids } = await desk('lab', { ...check, mode: 'stage', selected: rows.slice(0, 20).map((_, i) => i + 2) });
  assert.equal(ids.length, 20);
  const s = await stored(ids[0]);
  assert.equal(s.sub.status, 'DRAFT');
  assert.equal(s.rev.revision_status, 'DRAFT');
  await assert.rejects(desk('lab', { ...check, mode: 'stage', selected: [2] }), /matches an existing visit/, 'staging twice is refused');
});

test('two desks save the same visit at once: exactly one save lands, the other is told to reload', async () => {
  const siteId = await newSite();
  const changes = { collected: '2026-08-20T10:15', collection_stage: 'DRAFT', method_name: 'Field meter', readings: { PH: { value: 7, unit: 'ph-standard' } } };
  const { id } = await desk('lab', { action: 'create', siteId, changes });
  const { version } = await desk('lab', { action: 'open', id });
  const results = await Promise.allSettled([
    desk('lab', { action: 'save', id, version, changes: { readings: { PH: { value: 7.4, unit: 'ph-standard' } } } }),
    desk('lab2', { action: 'save', id, version, changes: { readings: { PH: { value: 6.6, unit: 'ph-standard' } } } }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'aborted');
  const audit = (await db.collection('submissions').doc(id).collection('audit').where('event_type', '==', 'DESKTOP_SAVED').get()).size;
  assert.equal(audit, 1);
  assert.equal((await db.collection('submissions').doc(id).collection('draftHistory').get()).size, 1, 'one before-image per landed save');
});

test('temperature: °F is stored as entered with a matching °C, and a unit-only change reconverts', async () => {
  const siteId = await newSite();
  const { id } = await desk('lab', { action: 'create', siteId, changes: { collected: '2026-08-21', collection_stage: 'DRAFT', temp_entered_value: 68, temp_entered_unit: 'F' } });
  let s = await stored(id);
  assert.deepEqual([s.rev.temp_entered_value, s.rev.temp_entered_unit, s.rev.temp_c, s.rev.temp_f], [68, 'F', 20, 68]);
  const { version } = await desk('lab', { action: 'open', id });
  await desk('lab', { action: 'save', id, version, changes: { temp_entered_unit: 'C' } });
  s = await stored(id, 'desktop_revision_id');
  assert.deepEqual([s.rev.temp_entered_value, s.rev.temp_entered_unit, s.rev.temp_c, s.rev.temp_f], [68, 'C', 68, 154.4]);
  await assert.rejects(desk('lab', { action: 'save', id, version: (await desk('lab', { action: 'open', id })).version, changes: { temp_entered_unit: 'K' } }), /°C or °F/);
});

test('Eastern days: visits a minute either side of midnight are different days; DST gaps and repeats are refused', async () => {
  const siteId = await newSite();
  const make = (collected) => desk('lab', { action: 'create', siteId, changes: { collected, collection_stage: 'DRAFT' } });
  await make('2026-08-22T23:59');
  await make('2026-08-23T00:01');
  await assert.rejects(make('2026-08-22T00:05'), /already exists/);
  await assert.rejects(make('2026-03-08T02:30'), /daylight-saving/);
  await assert.rejects(make('2025-11-02T01:30'), /daylight-saving/, '[observation] a real 01:30 visit on the fall-back night cannot be entered at all');
});

test('[finding 13] a new sheet row with a field reading and no field method can be created', async () => {
  // patch() sends only the cells the user filled. editScience() then sets measurement.method_name to
  // rev.method_name, which is undefined, and Firestore refuses the write.
  const siteId = await newSite();
  const created = await desk('lab', { action: 'create', siteId, requestId: 'new-' + randomUUID(),
    changes: { collection_stage: 'DRAFT', collected: '2026-08-24', readings: { PH: { value: 7.2, unit: 'ph-standard', method: '', instrument: '', stage: '', analyzed: '', exception: '', notes: '' } } } });
  assert.ok(created.id);
});
