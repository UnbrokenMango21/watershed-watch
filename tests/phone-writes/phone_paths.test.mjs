// Replays the exact Firestore writes of the iOS app (Phone App/iPhone App,
// ProductionData.swift saveFieldDraft/sync) and the Android app (main, FirebaseData.kt saveFieldDraft/submit)
// against firebase/firestore.rules, with server steps (validation, reviewer return) written as the server
// modules write them. Demo project and invented data only.
// The lab side runs the collector callables in profile/collector.mjs.
//   firebase emulators:exec --project demo-watershed-collector --only firestore "npm run test:phone-writes"
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { collectorWorkspace } from '../../profile/collector.mjs';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) throw Error('Local emulator required');
if (!(process.env.GCLOUD_PROJECT ?? '').startsWith('demo-')) throw Error('Use a demo-* project id');

const DIR = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.resolve(DIR, '../firestore-rules/package.json'));
const load = (name) => import(pathToFileURL(req.resolve(name)).href);
const { initializeTestEnvironment, assertSucceeds, assertFails } = await load('@firebase/rules-unit-testing');
const { doc, getDoc, serverTimestamp, setDoc, updateDoc, Timestamp, writeBatch, GeoPoint } = await load('firebase/firestore');

const OWNER = 'phone-owner-r2';
const sub = 'bbbbbbbb-0000-4000-8000-000000000001';
const event = 'bbbbbbbb-0000-4000-8000-0000000000e1';
const r1 = 'bbbbbbbb-0000-4000-8000-0000000000a1';
const r2 = 'bbbbbbbb-0000-4000-8000-0000000000a2';
const r2b = 'bbbbbbbb-0000-4000-8000-0000000000b2';
// Sorts before r2, so picking by id alone would choose the older draft.
const r2c = 'bbbbbbbb-0000-4000-8000-000000000002';
const r3 = 'bbbbbbbb-0000-4000-8000-0000000000a3';
const site = 'SITE-R2-001';
const P = `submissions/${sub}`;
const T = (s) => Timestamp.fromDate(new Date(s));
let env;

// FirebaseMapper.submission / FirestoreObservationMapper.submission (status DRAFT).
const mappedSubmission = (rev) => ({
  submission_id: sub, event_id: event, collector_user_id: OWNER, site_id: site, status: 'DRAFT',
  current_revision_id: rev, current_revision_no: 1, latest_collected_at: T('2026-08-08T20:30:00Z'),
  created_at: T('2026-08-08T20:25:00Z'), updated_at: T('2026-08-08T20:45:00Z'), submitted_at: null,
  schema_version: '0.3.0', mobile_app_version: '2.1.0',
});
// FirebaseMapper.revision (status DRAFT), schema 0.3.0.
const mappedRevision = (rev, no, notes = null) => ({
  revision_id: rev, revision_no: no, submission_id: sub, event_id: event, collector_user_id: OWNER, site_id: site,
  revision_status: 'DRAFT', created_at: T('2026-08-08T20:25:00Z'), submitted_at: null, collected_at: T('2026-08-08T20:30:00Z'),
  time_known: true, time_imputed: false, latitude: 40.7934, longitude: -77.86, location: new GeoPoint(40.7934, -77.86),
  gps_accuracy_m: 4.2, site_distance_m: null, weather_condition: 'Partly Cloudy', water_color: null, flow_condition: 'Normal',
  collection_stage: 'READY_FOR_REVIEW', data_collected_by: 'Test Volunteer', test_type: 'In-situ / Field Instrument',
  test_type_other: null, method_name: 'Calibrated field meter', instrument_name: null, instrument_other: null,
  temp_entered_value: 20, temp_entered_unit: 'C', temp_c: 20, temp_f: 68, field_notes_original: notes,
  schema_version: '0.3.0', mobile_app_version: '2.1.0', water_clarity: 'Clear', precipitation: 'None', riparian_buffer: null,
  air_temp_entered_value: null, air_temp_entered_unit: null, air_temp_c: null, collector_organization: null,
});
const mappedMeasurement = (id, value) => ({
  measurement_id: id, parameter_code: 'PH', display_name: 'pH', value, unit_code: 'pH', entered_value: value,
  entered_unit_code: 'ph-standard', method_name: 'Calibrated field meter', instrument_name: null,
  analysis_stage: null, analyzed_at: null, field_exception_reason: null, qualifier: null, notes: null,
  entered_at: T('2026-08-08T20:30:00Z'),
});

const seed = (p, data) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), p), data));
const server = (p, data) => env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), p), data));
const read = async (p) => { let v; await env.withSecurityRulesDisabled(async (ctx) => { v = (await getDoc(doc(ctx.firestore(), p))).data(); }); return v; };
const phone = () => env.authenticatedContext(OWNER, { email_verified: true }).firestore();

// saveFieldDraft on either app. `android` adds the second parent update Android writes for a non-correction draft.
async function saveFieldDraft(db, { rev, no, correction, exists, notes, measurementId = 'm1', value = 7, android = false }) {
  const b = writeBatch(db);
  if (exists) {
    if (!correction) b.update(doc(db, P), android ? { latest_collected_at: T('2026-08-08T20:30:00Z') } : { updated_at: serverTimestamp(), latest_collected_at: T('2026-08-08T20:30:00Z') });
    if (android || correction) b.update(doc(db, P), { updated_at: serverTimestamp() });
  } else {
    b.set(doc(db, P), mappedSubmission(rev));
  }
  b.set(doc(db, `${P}/revisions/${rev}`), mappedRevision(rev, no, notes));
  b.set(doc(db, `${P}/revisions/${rev}/measurements/${measurementId}`), mappedMeasurement(measurementId, value));
  return b.commit();
}
// The final batch of iOS sync() and Android submit().
function finalSubmit(db, { rev, no, correction }) {
  const b = writeBatch(db);
  b.update(doc(db, `${P}/revisions/${rev}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
  b.update(doc(db, P), {
    status: correction ? 'RESUBMITTED' : 'SUBMITTED', current_revision_id: rev, current_revision_no: no,
    latest_collected_at: T('2026-08-08T20:30:00Z'), updated_at: serverTimestamp(), submitted_at: serverTimestamp(),
    mobile_app_version: '2.1.0',
  });
  return b.commit();
}
// validation/orchestrator claim + persistence (blocking or not); web/lib/reviewSubmission.mjs return.
async function validate(blocking, at) {
  await server(P, { status: 'VALIDATING', updated_at: T(at) });
  const createdAt = T(at.replace(/:00Z$/, ':30Z'));
  await server(P, { status: blocking ? 'NEEDS_CORRECTION' : 'PENDING_REVIEW', updated_at: createdAt, ...(blocking ? { returned_at: createdAt } : {}), error_flag_count: blocking ? 1 : 0 });
}
async function reviewerReturns(at) {
  const occurredAt = T(at);
  await server(P, { status: 'NEEDS_CORRECTION', review_decision: 'NEEDS_CORRECTION', review_comment: 'Check pH', reviewer_user_id: 'reviewer-r2', reviewed_at: occurredAt, updated_at: occurredAt, returned_at: occurredAt });
}

before(async () => {
  env = await initializeTestEnvironment({ projectId: process.env.GCLOUD_PROJECT, firestore: { rules: fs.readFileSync(path.resolve(DIR, '../../firebase/firestore.rules'), 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
  await seed(`users/${OWNER}`, { active: true, role: 'COLLECTOR', display_name: 'Test Volunteer' });
});
after(() => env.cleanup());

for (const android of [false, true]) {
  const app = android ? 'Android' : 'iOS';
  test(`${app}: phone-only visit is created, edited, submitted, returned by a reviewer, corrected and resubmitted, then returned by validation and corrected again`, async () => {
    const db = phone();
    await assertSucceeds(saveFieldDraft(db, { rev: r1, no: 1, correction: false, exists: false, android }));
    await assertSucceeds(saveFieldDraft(db, { rev: r1, no: 1, correction: false, exists: true, notes: 'edited', android }));
    await assertSucceeds(saveFieldDraft(db, { rev: r1, no: 1, correction: false, exists: true, notes: 'edited again', android }));
    await assertSucceeds(finalSubmit(db, { rev: r1, no: 1, correction: false }));
    await validate(false, '2026-08-09T10:00:00Z');
    await reviewerReturns('2026-08-09T12:00:00Z');
    // Correction draft: first save creates N+1, later saves update it, then resubmit.
    await assertSucceeds(saveFieldDraft(db, { rev: r2, no: 2, correction: true, exists: true, notes: 'correction', android }));
    await assertSucceeds(saveFieldDraft(db, { rev: r2, no: 2, correction: true, exists: true, notes: 'correction 2', measurementId: 'm2', android }));
    await assertSucceeds(finalSubmit(db, { rev: r2, no: 2, correction: true }));
    assert.equal((await read(P)).status, 'RESUBMITTED');
    await validate(true, '2026-08-10T10:00:00Z');
    // iOS sync() for a correction never saved as a draft: saveFieldDraft creates N+2, then the final batch.
    await assertSucceeds(saveFieldDraft(db, { rev: r3, no: 3, correction: true, exists: true, android }));
    await assertSucceeds(finalSubmit(db, { rev: r3, no: 3, correction: true }));
  });
}

// The lab side, as the collector callables (lab sheet rows, open, save) run it on the server.
const LAB = 'lab-member-r2';
const labCall = async (data) => {
  const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, `lab-${randomUUID()}`);
  const auth = { getUser: async (uid) => ({ uid, emailVerified: true, email: `${uid}@example.org`, customClaims: { role: 'COLLECTOR' } }) };
  try {
    return await collectorWorkspace({ db: getAdminFirestore(app), auth, uid: LAB, data, now: new Date('2026-08-12T15:00:00Z') });
  } finally {
    await deleteApp(app);
  }
};
// Revision N and its measurements, to prove a correction never touches them.
const snapshotN = async () => JSON.stringify([await read(`${P}/revisions/${r1}`), await read(`${P}/revisions/${r1}/measurements/m1`)]);

async function returnedVisitWithSavedCorrection(android) {
  const db = phone();
  await assertSucceeds(saveFieldDraft(db, { rev: r1, no: 1, correction: false, exists: false, android }));
  await assertSucceeds(finalSubmit(db, { rev: r1, no: 1, correction: false }));
  await validate(false, '2026-08-09T10:00:00Z');
  await reviewerReturns('2026-08-09T12:00:00Z');
  // Phone A saves its correction for later (LaboratoryDraftCard "Save field collection for later").
  await assertSucceeds(saveFieldDraft(db, { rev: r2, no: 2, correction: true, exists: true, notes: 'phone A', android }));
  return db;
}

for (const android of [false, true]) {
  const app = android ? 'Android' : 'iOS';
  const cases = android ? ['reinstall', 'second phone'] : ['reinstall', 'second phone', 'New observation after Save for later'];
  for (const how of cases) {
    test(`${app} ${how}: the collector can start a new correction draft beside their own saved one, resubmit it, and revision 1 stays untouched`, async () => {
      const phoneA = await returnedVisitWithSavedCorrection(android);
      const before = await snapshotN();
      // The local copy is gone, so iOS correctionDraft() / Android startCorrection() mint a fresh revision id.
      const phoneB = how === 'second phone' ? phone() : phoneA;
      await assertSucceeds(saveFieldDraft(phoneB, { rev: r2b, no: 2, correction: true, exists: true, notes: 'phone B', android }));
      await assertSucceeds(saveFieldDraft(phoneB, { rev: r2b, no: 2, correction: true, exists: true, notes: 'phone B again', measurementId: 'm2', android }));
      await assertSucceeds(finalSubmit(phoneB, { rev: r2b, no: 2, correction: true }));
      const parent = await read(P);
      assert.equal(parent.status, 'RESUBMITTED');
      assert.equal(parent.current_revision_id, r2b);
      assert.equal(await snapshotN(), before, 'revision 1 unchanged');
      // The older draft stays on record and can never become a second submitted revision 2.
      assert.equal((await read(`${P}/revisions/${r2}`)).revision_status, 'DRAFT');
      assert.equal((await read(`${P}/revisions/${r2}`)).field_notes_original, 'phone A');
      await assertFails(finalSubmit(phoneA, { rev: r2, no: 2, correction: true }));
      await assertFails(updateDoc(doc(phoneA, `${P}/revisions/${r2}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
      assert.equal((await read(`${P}/revisions/${r2b}`)).revision_status, 'SUBMITTED');
    });
  }
}

test('lab opens a visit with two correction drafts: the newer one is current, the sheet reads it, and a lab save marks the older one superseded', async () => {
  await seed(`users/${LAB}`, { active: true, role: 'COLLECTOR', lab_access: true, display_name: 'Lab Member' });
  await returnedVisitWithSavedCorrection(false);
  await assertSucceeds(saveFieldDraft(phone(), { rev: r2c, no: 2, correction: true, exists: true, notes: 'phone B' }));
  const before = await snapshotN();
  const opened = await labCall({ action: 'open', id: sub });
  assert.equal(opened.number, 2);
  assert.equal(opened.draft, true);
  assert.equal(opened.data.field_notes_original, 'phone B');
  const again = await labCall({ action: 'open', id: sub });
  assert.equal(again.version, opened.version);
  const { rows } = await labCall({ action: 'rows', ids: [sub] });
  assert.equal(rows[0].error, undefined);
  assert.equal(rows[0].data.field_notes_original, 'phone B');
  await labCall({ action: 'save', id: sub, version: opened.version, changes: { field_notes_original: 'lab checked phone B' } });
  const parent = await read(P);
  assert.equal(parent.desktop_revision_id, r2c);
  const older = await read(`${P}/revisions/${r2}`);
  assert.equal(older.revision_status, 'DRAFT');
  assert.equal(older.superseded_by, r2c);
  assert.equal(older.field_notes_original, 'phone A', 'the older draft is kept, not deleted or rewritten');
  assert.equal((await read(`${P}/revisions/${r2}/measurements/m1`)).value, 7);
  assert.equal(await snapshotN(), before, 'revision 1 unchanged');
  // The lab keeps opening the same draft, and the phone can no longer write the visit.
  assert.equal((await labCall({ action: 'open', id: sub })).data.field_notes_original, 'lab checked phone B');
  await assertFails(saveFieldDraft(phone(), { rev: r2, no: 2, correction: true, exists: true, notes: 'phone A late' }));
});

test('two devices racing to start the correction: every accepted draft is the collector own, and the lab still opens one current draft', async () => {
  await seed(`users/${LAB}`, { active: true, role: 'COLLECTOR', lab_access: true, display_name: 'Lab Member' });
  const db = phone();
  await assertSucceeds(saveFieldDraft(db, { rev: r1, no: 1, correction: false, exists: false }));
  await assertSucceeds(finalSubmit(db, { rev: r1, no: 1, correction: false }));
  await reviewerReturns('2026-08-09T12:00:00Z');
  const results = await Promise.allSettled([
    saveFieldDraft(phone(), { rev: r2, no: 2, correction: true, exists: true, notes: 'race A' }),
    saveFieldDraft(phone(), { rev: r2b, no: 2, correction: true, exists: true, notes: 'race B' }),
  ]);
  assert.ok(results.some((r) => r.status === 'fulfilled'), JSON.stringify(results.map((r) => r.status)));
  const first = await labCall({ action: 'open', id: sub });
  const second = await labCall({ action: 'open', id: sub });
  assert.equal(first.number, 2);
  assert.equal(first.draft, true);
  assert.equal(second.data.field_notes_original, first.data.field_notes_original);
  assert.equal(second.version, first.version);
});

test('visit returned before returned_at existed still allows a correction (and, as documented, a second N+1)', async () => {
  const db = phone();
  await assertSucceeds(saveFieldDraft(db, { rev: r1, no: 1, correction: false, exists: false }));
  await assertSucceeds(finalSubmit(db, { rev: r1, no: 1, correction: false }));
  await server(P, { status: 'NEEDS_CORRECTION', updated_at: T('2026-01-01T00:00:00Z') });
  await assertSucceeds(saveFieldDraft(db, { rev: r2, no: 2, correction: true, exists: true }));
  await assertSucceeds(saveFieldDraft(phone(), { rev: r2b, no: 2, correction: true, exists: true }));
  await assertSucceeds(finalSubmit(db, { rev: r2, no: 2, correction: true }));
});

test('a profile without an active flag, or no profile at all, can still record; a paused one cannot', async () => {
  await seed(`users/${OWNER}`, { role: 'COLLECTOR', display_name: 'Test Volunteer' });
  await assertSucceeds(saveFieldDraft(phone(), { rev: r1, no: 1, correction: false, exists: false }));
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
  await assertSucceeds(saveFieldDraft(phone(), { rev: r1, no: 1, correction: false, exists: false }));
  await assertSucceeds(finalSubmit(phone(), { rev: r1, no: 1, correction: false }));
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
  await seed(`users/${OWNER}`, { active: false, role: 'COLLECTOR' });
  await assertFails(saveFieldDraft(phone(), { rev: r1, no: 1, correction: false, exists: false }));
});
