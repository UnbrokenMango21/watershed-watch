// Independent security review: adversarial Firestore and Storage rules checks.
// Run inside the emulators (demo project only), for example:
//   firebase emulators:exec --project demo-watershed-collector --only firestore,storage \
//     "node --test tests/review/security_rules.test.mjs"
// Each test is named for the behaviour it checks. The reviewer's GAP tests now assert the fixed behaviour.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) throw Error('Local emulator required');
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? '';
if (!PROJECT_ID.startsWith('demo-')) throw Error('Use a demo-* project id');

// Reuse the rules suite's pinned client SDKs so this file needs no new dependencies.
const DIR = path.dirname(fileURLToPath(import.meta.url));
const requireRules = createRequire(path.resolve(DIR, '../firestore-rules/package.json'));
const load = (name) => import(pathToFileURL(requireRules.resolve(name)).href);
const { initializeTestEnvironment, assertSucceeds, assertFails } = await load('@firebase/rules-unit-testing');
const { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } = await load('firebase/firestore');
const { ref, uploadBytes, deleteObject, getBytes } = await load('firebase/storage');

const sub = 'aaaaaaaa-0000-4000-8000-000000000001';
const r1 = 'aaaaaaaa-0000-4000-8000-0000000000r1';
const r2 = 'aaaaaaaa-0000-4000-8000-0000000000r2';
const r2b = 'aaaaaaaa-0000-4000-8000-000000000r2b';
const r2c = 'aaaaaaaa-0000-4000-8000-000000000r2c';
const event = 'aaaaaaaa-0000-4000-8000-0000000000e1';
const site = 'SITE-REVIEW-001';
const at = () => Timestamp.fromDate(new Date('2026-08-08T20:00:00Z'));
let env;

const parent = (o = {}) => ({
  submission_id: sub, event_id: event, collector_user_id: 'phone-owner', site_id: site, status: 'DRAFT',
  current_revision_id: r1, current_revision_no: 1, latest_collected_at: at(), created_at: at(), updated_at: at(),
  submitted_at: null, schema_version: '0.3.0', mobile_app_version: '2.0.0-test', ...o,
});
const revision = (o = {}) => ({
  revision_id: r1, revision_no: 1, submission_id: sub, event_id: event, collector_user_id: 'phone-owner', site_id: site,
  revision_status: 'DRAFT', created_at: at(), submitted_at: null, collected_at: at(), time_known: true, time_imputed: false,
  latitude: 40.79, longitude: -77.86, gps_accuracy_m: 4, site_distance_m: 3, weather_condition: 'Cloudy', water_color: null,
  water_clarity: 'Clear', flow_condition: 'Normal', precipitation: 'None', riparian_buffer: null, collection_stage: 'READY_FOR_REVIEW',
  data_collected_by: 'Field team', test_type: 'In-situ / Field Instrument', test_type_other: null, method_name: 'Field meter',
  instrument_name: null, instrument_other: null, temp_entered_value: 20, temp_entered_unit: 'C', temp_c: 20, temp_f: 68,
  field_notes_original: null, schema_version: '0.3.0', mobile_app_version: '2.0.0-test', ...o,
});
const seed = (p, data) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), p), data));
const as = (uid, claims = {}) => env.authenticatedContext(uid, claims).firestore();
const P = `submissions/${sub}`;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(path.resolve(DIR, '../../firebase/firestore.rules'), 'utf8') },
    storage: process.env.REVIEW_STORAGE === '1'
      ? { rules: fs.readFileSync(path.resolve(DIR, '../../firebase/storage.rules'), 'utf8') } : undefined,
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
});
after(() => env.cleanup());

test('volunteer cannot list every submission, even though missing documents are readable for preflight', async () => {
  await seed(P, parent({ collector_user_id: 'someone-else' }));
  const volunteer = as('volunteer', { email_verified: true });
  await assertFails(getDocs(collection(volunteer, 'submissions')));
  await assertFails(getDocs(query(collection(volunteer, 'submissions'), where('site_id', '==', site))));
  await assertFails(getDoc(doc(volunteer, P)));
  await assertSucceeds(getDoc(doc(volunteer, 'submissions/does-not-exist')));
  await assertSucceeds(getDocs(query(collection(volunteer, 'submissions'), where('collector_user_id', '==', 'volunteer'))));
});

test('lab access needs a verified email, an active profile and the explicit grant, and stays read-only', async () => {
  await seed(P, parent({ collector_user_id: 'someone-else' }));
  await seed(`${P}/revisions/${r1}`, revision({ collector_user_id: 'someone-else' }));
  await seed('users/lab', { active: true, role: 'COLLECTOR', lab_access: true });
  await seed('users/vol', { active: true, role: 'COLLECTOR', lab_access: false });
  await assertSucceeds(getDocs(collection(as('lab', { email_verified: true }), 'submissions')));
  await assertFails(getDocs(collection(as('lab', { email_verified: false }), 'submissions')));
  await assertFails(getDocs(collection(as('vol', { email_verified: true }), 'submissions')));
  // A forged role claim without a matching profile is not lab or review access.
  await assertFails(getDocs(collection(as('vol', { email_verified: true, role: 'QC_REVIEWER' }), 'submissions')));
  await assertFails(updateDoc(doc(as('lab', { email_verified: true }), P), { status: 'APPROVED' }));
  await assertFails(setDoc(doc(as('lab', { email_verified: true }), `${P}/revisions/${r1}/measurements/x`), { value: 1 }));
  await assertFails(getDoc(doc(as('lab', { email_verified: true }), `${P}/internalNotes/n1`)));
  await assertFails(getDoc(doc(as('lab', { email_verified: true }), 'users/vol')));
});

test('lab samples, their history and held import rows: the lab reads, volunteers do not, and no client writes', async () => {
  await seed('users/lab', { active: true, role: 'COLLECTOR', lab_access: true });
  await seed('users/vol', { active: true, role: 'COLLECTOR', lab_access: false });
  await seed('users/boss', { active: true, role: 'QC_REVIEWER' });
  await seed('users/paused', { active: false, role: 'COLLECTOR', lab_access: true });
  const paths = ['labSamples/s1', 'labSamples/s1/history/h1', 'importHolds/h1'];
  for (const p of paths) await seed(p, { open: true, assigned_to: 'vol' });
  await seed('labSampleCodes/c1', { sample_id: 's1' });
  const verified = { email_verified: true };
  for (const p of paths) {
    await assertSucceeds(getDoc(doc(as('lab', verified), p)));
    await assertSucceeds(getDoc(doc(as('boss', { ...verified, role: 'QC_REVIEWER' }), p)));
    for (const [uid, claims] of [['vol', verified], ['paused', verified], ['lab', { email_verified: false }], ['vol', { ...verified, role: 'QC_REVIEWER' }]]) await assertFails(getDoc(doc(as(uid, claims), p)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), p)));
    for (const [uid, claims] of [['lab', verified], ['boss', { ...verified, role: 'QC_REVIEWER' }]]) {
      await assertFails(updateDoc(doc(as(uid, claims), p), { open: false }));
      await assertFails(deleteDoc(doc(as(uid, claims), p)));
    }
  }
  await assertSucceeds(getDocs(query(collection(as('lab', verified), 'labSamples'), where('open', '==', true))));
  await assertFails(getDocs(query(collection(as('vol', verified), 'labSamples'), where('assigned_to', '==', 'vol'))));
  await assertFails(getDoc(doc(as('lab', verified), 'labSampleCodes/c1')));
});

test('bottle status: the collector reads it beside their own visit, other volunteers do not, and no client writes', async () => {
  for (const [uid, lab] of [['mine', false], ['other', false], ['lab', true]]) await seed('users/' + uid, { active: true, role: 'COLLECTOR', lab_access: lab });
  await seed('submissions/bottle-visit', { collector_user_id: 'mine', status: 'DRAFT' });
  await seed('submissions/bottle-visit/labStatus/s1', { status: 'RECEIVED' });
  const at = (uid) => doc(as(uid, { email_verified: true }), 'submissions/bottle-visit/labStatus/s1');
  await assertSucceeds(getDoc(at('mine')));
  await assertSucceeds(getDocs(collection(as('mine', { email_verified: true }), 'submissions/bottle-visit/labStatus')));
  await assertSucceeds(getDoc(at('lab')));
  await assertFails(getDoc(at('other')));
  for (const uid of ['mine', 'lab']) { await assertFails(setDoc(at(uid), { status: 'DONE' })); await assertFails(deleteDoc(at(uid))); }
});

test('no client can write membership, invitations, receipts, audit, draft history or publication state', async () => {
  const admin = as('admin', { role: 'ADMIN', email_verified: true });
  await seed('users/admin', { active: true, role: 'ADMIN' });
  for (const p of ['users/admin', 'users/x', 'accessInvites/x', 'collectorCreateRequests/x', 'identityAudit/x',
    'reviewerAccessRequests/admin', `${P}/audit/x`, `${P}/draftHistory/x`, `${P}/publication/x`, 'importBatches/x', `${P}/messages/x`]) {
    await assertFails(setDoc(doc(admin, p), { role: 'ADMIN', lab_access: true }));
  }
  await seed('users/vol', { active: true, role: 'COLLECTOR', lab_access: false });
  await assertFails(updateDoc(doc(as('vol', { email_verified: true }), 'users/vol'), { lab_access: true }));
  await assertFails(getDoc(doc(admin, 'accessInvites/x')));
  await assertFails(getDoc(doc(admin, 'collectorCreateRequests/x')));
});

test('collector cannot create a submission that carries a desktop lock, editors or review fields', async () => {
  const phone = as('phone-owner');
  for (const extra of [{ desktop_revision_id: r1 }, { web_owned: true }, { science_editors: ['phone-owner'] }, { reviewer_user_id: 'x' }, { status: 'APPROVED' }])
    await assertFails(setDoc(doc(phone, P), { ...parent(), ...extra }));
});

test('desk-saved lock: phone cannot write the parent, any revision, measurement or attachment, or start N+1', async () => {
  await seed(P, parent({ status: 'NEEDS_CORRECTION', desktop_revision_id: r2, current_revision_no: 1, submitted_at: at() }));
  await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at() }));
  await seed(`${P}/revisions/${r2}`, revision({ revision_id: r2, revision_no: 2 }));
  const phone = as('phone-owner');
  await assertFails(setDoc(doc(phone, `${P}/revisions/${r2b}`), revision({ revision_id: r2b, revision_no: 2 })));
  await assertFails(updateDoc(doc(phone, `${P}/revisions/${r2}`), { field_notes_original: 'stale phone copy' }));
  await assertFails(deleteDoc(doc(phone, `${P}/revisions/${r2}`)));
  await assertFails(updateDoc(doc(phone, P), { updated_at: serverTimestamp() }));
  const b = writeBatch(phone);
  b.update(doc(phone, `${P}/revisions/${r2}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
  b.update(doc(phone, P), { status: 'RESUBMITTED', current_revision_id: r2, current_revision_no: 2, submitted_at: serverTimestamp(), updated_at: serverTimestamp() });
  await assertFails(b.commit());
});

// A visit as a reviewer or blocking validation returned it: returned_at and updated_at are written together.
const returned = (o = {}) => parent({ status: 'NEEDS_CORRECTION', submitted_at: at(), returned_at: at(), updated_at: at(), ...o });
// Both phone apps create a correction draft in one batch with a parent updated_at write.
const startCorrection = (db, id, o = {}) => {
  const b = writeBatch(db);
  b.update(doc(db, P), { updated_at: serverTimestamp() });
  b.set(doc(db, `${P}/revisions/${id}`), revision({ revision_id: id, revision_no: 2, ...o }));
  return b.commit();
};
const ph = { measurement_id: 'm1', parameter_code: 'PH', display_name: 'pH', value: 7, unit_code: 'pH', entered_value: 7,
  entered_unit_code: 'ph-standard', method_name: 'Field meter', instrument_name: null, entered_at: at() };
const resubmit = (db, id) => {
  const b = writeBatch(db);
  b.update(doc(db, `${P}/revisions/${id}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
  b.update(doc(db, P), { status: 'RESUBMITTED', current_revision_id: id, current_revision_no: 2, submitted_at: serverTimestamp(), updated_at: serverTimestamp() });
  return b.commit();
};

test('a phone-only visit returned for correction can still be corrected and resubmitted from the phone', async () => {
  await seed(P, returned());
  await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at() }));
  const phone = as('phone-owner');
  await assertSucceeds(startCorrection(phone, r2, { field_notes_original: 'phone correction' }));
  await assertSucceeds(setDoc(doc(phone, `${P}/revisions/${r2}`), revision({ revision_id: r2, revision_no: 2, field_notes_original: 'second save' })));
  await assertSucceeds(setDoc(doc(phone, `${P}/revisions/${r2}/measurements/m1`), ph));
  // The apps' full save shape stays inside the rules' document-lookup limits: parent, revision and many readings.
  const b = writeBatch(phone);
  b.update(doc(phone, P), { updated_at: serverTimestamp() });
  b.set(doc(phone, `${P}/revisions/${r2}`), revision({ revision_id: r2, revision_no: 2, field_notes_original: 'third save' }));
  for (let i = 0; i < 30; i++) b.set(doc(phone, `${P}/revisions/${r2}/measurements/m${i}`), { ...ph, measurement_id: `m${i}` });
  await assertSucceeds(b.commit());
  await assertSucceeds(resubmit(phone, r2));
});

test('after the desk submits and clears the lock, the phone cannot start or resubmit N+1 on that visit', async () => {
  // State after profile/collector.mjs saveVisit(submit): desktop_revision_id cleared, web_owned and
  // science_editors set. A reviewer then returned it.
  for (const marker of [{ web_owned: true, science_editors: ['lab-member'] }, { science_editors: ['lab-member'] }, { web_owned: true }]) {
    await env.clearFirestore();
    await seed(P, returned({ desktop_revision_id: null, mobile_app_version: 'collector-web-1', ...marker }));
    await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at(), field_notes_original: 'lab corrected values' }));
    const phone = as('phone-owner');
    await assertFails(startCorrection(phone, r2, { field_notes_original: 'stale phone copy' }));
    await assertFails(updateDoc(doc(phone, P), { updated_at: serverTimestamp() }));
    // Even a revision that reached Firestore another way cannot be submitted by the phone.
    await seed(`${P}/revisions/${r2}`, revision({ revision_id: r2, revision_no: 2 }));
    await assertFails(resubmit(phone, r2));
    await assertFails(setDoc(doc(phone, `${P}/revisions/${r2}/measurements/m1`), ph));
  }
});

test('a paused account cannot create, change or submit a visit; an account with no profile still can (owner decision)', async () => {
  const draft = (db, uid) => {
    const b = writeBatch(db);
    b.set(doc(db, P), parent({ collector_user_id: uid }));
    b.set(doc(db, `${P}/revisions/${r1}`), revision({ collector_user_id: uid }));
    return b.commit();
  };
  const submit = (db) => {
    const f = writeBatch(db);
    f.update(doc(db, `${P}/revisions/${r1}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
    f.update(doc(db, P), { status: 'SUBMITTED', submitted_at: serverTimestamp(), updated_at: serverTimestamp() });
    return f.commit();
  };
  await seed('users/paused', { active: false, role: 'COLLECTOR', lab_access: false });
  const paused = as('paused', { email_verified: true });
  await assertFails(draft(paused, 'paused'));
  // A draft saved before the pause cannot be changed or submitted after it.
  await seed(P, parent({ collector_user_id: 'paused' }));
  await seed(`${P}/revisions/${r1}`, revision({ collector_user_id: 'paused' }));
  await assertFails(updateDoc(doc(paused, `${P}/revisions/${r1}`), { field_notes_original: 'after pause' }));
  await assertFails(setDoc(doc(paused, `${P}/revisions/${r1}/measurements/m1`), ph));
  await assertFails(submit(paused));
  await assertSucceeds(getDoc(doc(paused, P)));
  // Unverified volunteers without a profile keep recording: changing that is a decision for the project owner.
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
  const fresh = as('no-profile-unverified', { email_verified: false });
  await assertSucceeds(draft(fresh, 'no-profile-unverified'));
  await assertSucceeds(submit(fresh));
  // An active profile records as before.
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
  await seed('users/active', { active: true, role: 'COLLECTOR' });
  await assertSucceeds(draft(as('active'), 'active'));
  await assertSucceeds(setDoc(doc(as('active'), `${P}/revisions/${r1}/measurements/m1`), ph));
});

test('the phone owner is never locked out of a correction, and only one N+1 draft can ever be submitted', async () => {
  await seed(P, returned());
  await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at() }));
  const phone = as('phone-owner');
  await assertSucceeds(startCorrection(phone, r2));
  // A reinstall or a second phone mints a new revision id beside the collector's own saved draft.
  await assertSucceeds(startCorrection(phone, r2b));
  // A correction draft still needs the parent write the apps always send.
  await assertFails(setDoc(doc(phone, `${P}/revisions/${r2c}`), revision({ revision_id: r2c, revision_no: 2 })));
  await assertSucceeds(resubmit(phone, r2b));
  // The older draft can no longer be submitted, alone or with the parent.
  await assertFails(updateDoc(doc(phone, `${P}/revisions/${r2}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertFails(resubmit(phone, r2));
  // A second revision 1 beside the current draft is refused too.
  await env.clearFirestore();
  await seed(`siteCatalog/${site}`, { site_id: site, active: true });
  await seed(P, parent());
  await seed(`${P}/revisions/${r1}`, revision());
  await assertFails(setDoc(doc(phone, `${P}/revisions/${r2b}`), revision({ revision_id: r2b, revision_no: 1 })));
});

test('submitted revisions and their measurements are immutable to every client, including the owner', async () => {
  await seed(P, parent({ status: 'SUBMITTED', submitted_at: at() }));
  await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at() }));
  await seed(`${P}/revisions/${r1}/measurements/m1`, { measurement_id: 'm1', parameter_code: 'PH', value: 7 });
  await seed('users/admin', { active: true, role: 'ADMIN' });
  for (const db of [as('phone-owner'), as('admin', { role: 'ADMIN' })]) {
    await assertFails(updateDoc(doc(db, `${P}/revisions/${r1}`), { temp_c: 21 }));
    await assertFails(updateDoc(doc(db, `${P}/revisions/${r1}`), { revision_status: 'DRAFT', submitted_at: null }));
    await assertFails(updateDoc(doc(db, `${P}/revisions/${r1}/measurements/m1`), { value: 8 }));
    await assertFails(deleteDoc(doc(db, `${P}/revisions/${r1}/measurements/m1`)));
    await assertFails(deleteDoc(doc(db, `${P}/revisions/${r1}`)));
  }
});

test('a supervisor or admin browser cannot approve, publish or edit science directly', async () => {
  await seed(P, parent({ status: 'PENDING_REVIEW', collector_user_id: 'someone-else' }));
  await seed('users/sup', { active: true, role: 'QC_REVIEWER' });
  await seed('users/admin', { active: true, role: 'ADMIN' });
  for (const db of [as('sup', { role: 'QC_REVIEWER' }), as('admin', { role: 'ADMIN' })]) {
    await assertSucceeds(getDoc(doc(db, P)));
    for (const patch of [{ status: 'APPROVED' }, { status: 'PUBLISHED' }, { review_decision: 'APPROVE' }, { published_at: serverTimestamp() }])
      await assertFails(updateDoc(doc(db, P), patch));
  }
});

test('a stale privileged token (profile access_version moved on) loses reads at once', async () => {
  await seed(P, parent({ collector_user_id: 'someone-else' }));
  await seed('users/sup', { active: true, role: 'QC_REVIEWER', access_version: 'v2' });
  await assertFails(getDoc(doc(as('sup', { role: 'QC_REVIEWER', access_version: 'v1' }), P)));
  await assertSucceeds(getDoc(doc(as('sup', { role: 'QC_REVIEWER', access_version: 'v2' }), P)));
  await seed('users/sup', { active: true, role: 'COLLECTOR', access_version: 'v3' });
  await assertFails(getDoc(doc(as('sup', { role: 'QC_REVIEWER', access_version: 'v3' }), P)));
});

test('lab members read attachment records like revisions and measurements, but not audit', async () => {
  await seed(P, parent({ collector_user_id: 'someone-else' }));
  await seed(`${P}/revisions/${r1}`, revision({ collector_user_id: 'someone-else' }));
  await seed(`${P}/revisions/${r1}/attachments/a1`, { attachment_id: 'a1' });
  await seed(`${P}/audit/x`, { event_type: 'DESKTOP_SAVED' });
  await seed('users/lab', { active: true, role: 'COLLECTOR', lab_access: true });
  await seed('users/vol', { active: true, role: 'COLLECTOR', lab_access: false });
  const lab = as('lab', { email_verified: true });
  await assertSucceeds(getDoc(doc(lab, `${P}/revisions/${r1}`)));
  await assertSucceeds(getDoc(doc(lab, `${P}/revisions/${r1}/attachments/a1`)));
  await assertFails(getDoc(doc(lab, `${P}/audit/x`)));
  await assertFails(getDoc(doc(as('vol', { email_verified: true }), `${P}/revisions/${r1}/attachments/a1`)));
  await assertFails(setDoc(doc(lab, `${P}/revisions/${r1}/attachments/a2`), { attachment_id: 'a2' }));
});

const STORAGE = { skip: process.env.REVIEW_STORAGE !== '1' && 'set REVIEW_STORAGE=1 with the storage emulator (cross-service rules)' };
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const fileMeta = (id) => ({ contentType: 'image/jpeg', customMetadata: { ownerUid: 'phone-owner', submissionId: sub, revisionId: r1, attachmentId: id } });

test('storage: the phone adds and removes files only on its own unlocked draft, never on a desk-owned visit or while paused', STORAGE, async () => {
  const ctx = env.authenticatedContext('phone-owner');
  const object = (id) => `users/phone-owner/submissions/${sub}/revisions/${r1}/${id}.jpg`;
  await env.clearStorage();
  await seed(P, parent());
  await seed(`${P}/revisions/${r1}`, revision());
  await assertSucceeds(uploadBytes(ref(ctx.storage(), object('a0')), jpeg, fileMeta('a0')));
  await assertSucceeds(deleteObject(ref(ctx.storage(), object('a0'))));
  for (const marker of [{ desktop_revision_id: r1 }, { web_owned: true }, { science_editors: ['lab-member'] }]) {
    await env.clearStorage();
    await seed(P, parent(marker));
    await env.withSecurityRulesDisabled((c) => uploadBytes(ref(c.storage(), object('a1')), jpeg, fileMeta('a1')));
    await assertFails(setDoc(doc(ctx.firestore(), `${P}/revisions/${r1}/attachments/a1`), {
      attachment_id: 'a1', storage_path: object('a1'), content_type: 'image/jpeg', size_bytes: 4, kind: 'SITE_PHOTO', created_at: at(),
    }));
    await assertFails(uploadBytes(ref(ctx.storage(), object('a2')), jpeg, fileMeta('a2')));
    await assertFails(deleteObject(ref(ctx.storage(), object('a1'))));
  }
  await env.clearStorage();
  await seed(P, parent());
  await seed('users/phone-owner', { active: false, role: 'COLLECTOR' });
  await assertFails(uploadBytes(ref(ctx.storage(), object('a3')), jpeg, fileMeta('a3')));
});

test('storage: a lab member reads another collector\'s attachment file; a volunteer and an unverified lab account cannot', STORAGE, async () => {
  await env.clearStorage();
  await seed(P, parent());
  await seed(`${P}/revisions/${r1}`, revision());
  await seed('users/lab', { active: true, role: 'COLLECTOR', lab_access: true });
  const object = `users/phone-owner/submissions/${sub}/revisions/${r1}/a2.jpg`;
  await env.withSecurityRulesDisabled((c) => uploadBytes(ref(c.storage(), object), new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' }));
  await assertSucceeds(getBytes(ref(env.authenticatedContext('lab', { email_verified: true }).storage(), object)));
  await assertFails(getBytes(ref(env.authenticatedContext('lab', { email_verified: false }).storage(), object)));
  await assertFails(getBytes(ref(env.authenticatedContext('vol').storage(), object)));
  await assertSucceeds(getBytes(ref(env.authenticatedContext('phone-owner').storage(), object)));
});
