// Independent security review: adversarial Firestore and Storage rules checks.
// Run inside the emulators (demo project only), for example:
//   firebase emulators:exec --project demo-watershed-collector --only firestore,storage \
//     "node --test tests/review/security_rules.test.mjs"
// Each test is named for what it tries. A test named "GAP:" asserts the current, unwanted behaviour,
// so it passes while the gap exists and fails once the rules close it (then flip the assertion).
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
  for (const extra of [{ desktop_revision_id: r1 }, { science_editors: ['phone-owner'] }, { reviewer_user_id: 'x' }, { status: 'APPROVED' }])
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

test('GAP: after the desk submits, the lock is gone, so the phone can resubmit N+1 over a desk-edited visit returned for correction', async () => {
  // State after profile/collector.mjs saveVisit(submit): desktop_revision_id cleared, mobile_app_version 'collector-web-1',
  // science_editors set. A reviewer then returned it. The phone owner's stale copy can become the current revision.
  await seed(P, parent({ status: 'NEEDS_CORRECTION', desktop_revision_id: null, mobile_app_version: 'collector-web-1',
    science_editors: ['lab-member'], submitted_at: at() }));
  await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at(), field_notes_original: 'lab corrected values' }));
  const phone = as('phone-owner');
  await assertSucceeds(setDoc(doc(phone, `${P}/revisions/${r2}`), revision({ revision_id: r2, revision_no: 2, field_notes_original: 'stale phone copy' })));
  const b = writeBatch(phone);
  b.update(doc(phone, `${P}/revisions/${r2}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
  b.update(doc(phone, P), { status: 'RESUBMITTED', current_revision_id: r2, current_revision_no: 2, submitted_at: serverTimestamp(), updated_at: serverTimestamp() });
  await assertSucceeds(b.commit());
});

test('GAP: a paused account (profile active=false) and an account with no profile can still create and submit visits', async () => {
  await seed('users/paused', { active: false, role: 'COLLECTOR', lab_access: false });
  for (const uid of ['paused', 'no-profile-unverified']) {
    await env.clearFirestore();
    await seed(`siteCatalog/${site}`, { site_id: site, active: true });
    if (uid === 'paused') await seed('users/paused', { active: false, role: 'COLLECTOR' });
    const db = as(uid, { email_verified: false });
    const b = writeBatch(db);
    b.set(doc(db, P), parent({ collector_user_id: uid }));
    b.set(doc(db, `${P}/revisions/${r1}`), revision({ collector_user_id: uid }));
    await assertSucceeds(b.commit());
    const f = writeBatch(db);
    f.update(doc(db, `${P}/revisions/${r1}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
    f.update(doc(db, P), { status: 'SUBMITTED', submitted_at: serverTimestamp(), updated_at: serverTimestamp() });
    await assertSucceeds(f.commit()); // reaches the validation trigger and then the review queue
  }
});

test('GAP: the phone owner can create two N+1 drafts, which blocks the lab from opening the visit', async () => {
  await seed(P, parent({ status: 'NEEDS_CORRECTION', submitted_at: at() }));
  await seed(`${P}/revisions/${r1}`, revision({ revision_status: 'SUBMITTED', submitted_at: at() }));
  const phone = as('phone-owner');
  await assertSucceeds(setDoc(doc(phone, `${P}/revisions/${r2}`), revision({ revision_id: r2, revision_no: 2 })));
  await assertSucceeds(setDoc(doc(phone, `${P}/revisions/${r2b}`), revision({ revision_id: r2b, revision_no: 2 })));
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

test('lab members can read revisions and measurements but not attachment records (inconsistent scope)', async () => {
  await seed(P, parent({ collector_user_id: 'someone-else' }));
  await seed(`${P}/revisions/${r1}`, revision({ collector_user_id: 'someone-else' }));
  await seed(`${P}/revisions/${r1}/attachments/a1`, { attachment_id: 'a1' });
  await seed(`${P}/audit/x`, { event_type: 'DESKTOP_SAVED' });
  await seed('users/lab', { active: true, role: 'COLLECTOR', lab_access: true });
  const lab = as('lab', { email_verified: true });
  await assertSucceeds(getDoc(doc(lab, `${P}/revisions/${r1}`)));
  await assertFails(getDoc(doc(lab, `${P}/revisions/${r1}/attachments/a1`)));
  await assertFails(getDoc(doc(lab, `${P}/audit/x`)));
});

test('GAP (storage): the phone can upload and delete attachment files on a desk-locked draft revision', { skip: process.env.REVIEW_STORAGE !== '1' && 'set REVIEW_STORAGE=1 with the storage emulator (cross-service rules)' }, async () => {
  await env.clearStorage();
  await seed(P, parent({ desktop_revision_id: r1 }));
  await seed(`${P}/revisions/${r1}`, revision());
  const ctx = env.authenticatedContext('phone-owner');
  const object = `users/phone-owner/submissions/${sub}/revisions/${r1}/a1.jpg`;
  const meta = { contentType: 'image/jpeg', customMetadata: { ownerUid: 'phone-owner', submissionId: sub, revisionId: r1, attachmentId: 'a1' } };
  // Firestore refuses the attachment record under the lock...
  await assertFails(setDoc(doc(ctx.firestore(), `${P}/revisions/${r1}/attachments/a1`), {
    attachment_id: 'a1', storage_path: object, content_type: 'image/jpeg', size_bytes: 4, kind: 'SITE_PHOTO', created_at: at(),
  }));
  // ...but Storage does not check desktop_revision_id, so the file itself can be added and removed.
  await assertSucceeds(uploadBytes(ref(ctx.storage(), object), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), meta));
  await assertSucceeds(deleteObject(ref(ctx.storage(), object)));
});

test('storage: a lab member cannot read another collector\'s attachment file; a volunteer cannot either', { skip: process.env.REVIEW_STORAGE !== '1' && 'set REVIEW_STORAGE=1 with the storage emulator (cross-service rules)' }, async () => {
  await env.clearStorage();
  await seed(P, parent());
  await seed(`${P}/revisions/${r1}`, revision());
  await seed('users/lab', { active: true, role: 'COLLECTOR', lab_access: true });
  const object = `users/phone-owner/submissions/${sub}/revisions/${r1}/a2.jpg`;
  await env.withSecurityRulesDisabled((c) => uploadBytes(ref(c.storage(), object), new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' }));
  await assertFails(getBytes(ref(env.authenticatedContext('lab', { email_verified: true }).storage(), object)));
  await assertFails(getBytes(ref(env.authenticatedContext('vol').storage(), object)));
  await assertSucceeds(getBytes(ref(env.authenticatedContext('phone-owner').storage(), object)));
});
