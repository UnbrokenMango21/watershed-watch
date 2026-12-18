// Independent security review: adversarial checks of the server-side membership, collector, review,
// publication and account-deletion paths against the Firestore and Auth emulators (demo project only):
//   firebase emulators:exec --project demo-watershed-collector --only firestore,auth \
//     "node --test tests/review/security_callables.test.mjs"
// The reviewer's GAP tests now assert the fixed behaviour.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
// Use the repository's own firebase-admin (the one profile/ and publication/ import), not the copy in
// tests/review/node_modules: Firestore rejects GeoPoint and FieldValue objects from another package copy.
const requireRoot = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'));
const load = (name) => import(pathToFileURL(requireRoot.resolve(name)).href);
const { deleteApp, initializeApp } = await load('firebase-admin/app');
const { getAuth } = await load('firebase-admin/auth');
const { FieldValue, GeoPoint, getFirestore, Timestamp } = await load('firebase-admin/firestore');
import { decideReviewerAccess, initializeMembership } from '../../profile/access.mjs';
import { inviteId, managePeople } from '../../profile/people.mjs';
import { accountLevel } from '../../profile/roles.mjs';
import { collectorWorkspace } from '../../profile/collector.mjs';
import { deleteOwnAccount } from '../../profile/account_deletion.mjs';
import { runWorkbookImport } from '../../profile/workbook_import.mjs';
import { runValidationForSubmission } from '../../validation/orchestrator.mjs';
import { applyReviewDecision } from '../../web/lib/reviewSubmission.mjs';
import { publishApprovedSubmission } from '../../publication/orchestrator.mjs';

for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST'])
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env[name] ?? '')) throw Error('Local emulators required');
if (!String(process.env.GCLOUD_PROJECT).startsWith('demo-')) throw Error('Use a demo-* project id');

const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, 'security-review-' + randomUUID());
const db = getFirestore(app), auth = getAuth(app), serverTimestamp = () => FieldValue.serverTimestamp();
const tag = randomUUID().slice(0, 8);
const now = new Date('2026-09-01T20:30Z');
const siteId = 'site-review-' + tag;
const person = async (name, { verified = true, phone } = {}) =>
  (await auth.createUser({ uid: `${name}-${tag}`, ...(phone ? { phoneNumber: phone } : { email: `${name}-${tag}@example.org`, emailVerified: verified }) })).uid;
const profile = (uid, data) => db.doc('users/' + uid).set({ display_name: 'Test Person', ...data });
const level = async (uid) => {
  const a = await auth.getUser(uid);
  return accountLevel({ claims: a.customClaims, profile: (await db.doc('users/' + uid).get()).data(), emailVerified: a.emailVerified });
};
const call = (uid, data) => collectorWorkspace({ db, auth, uid, data, now });
const manage = (uid, data) => managePeople({ db, auth, uid, data, serverTimestamp });
const changes = {
  collected: '2026-08-20T10:15', latitude: 40.8, longitude: -77.8, gps_accuracy_m: 10, data_collected_by: 'Field team',
  test_type: 'Mixed In-situ + Lab', weather_condition: 'Cloudy', water_clarity: 'Clear', precipitation: 'None',
  flow_condition: 'Normal', method_name: 'Field meter', collection_stage: 'LAB_PENDING', readings: { PH: { value: 7, unit: 'ph-standard' } },
};
const ready = {
  collection_stage: 'LAB_COMPLETED',
  readings: { SEDIMENT_MG_L: { value: 3, unit: 'mg-l', method: 'Gravimetric', stage: 'LAB', analyzed: '2026-08-21T11:00' } },
};
let admin, lab, lab2, sup, sup2, volunteer;

before(async () => {
  await db.doc('siteCatalog/' + siteId).set({ site_id: siteId, site_name_display: 'Review Creek', site_code: 'R01', active: true,
    publication_approved: true, latitude: 40.8, longitude: -77.8, site_tolerance_m: 35, updated_at: now });
  admin = await person('admin');
  await auth.setCustomUserClaims(admin, { role: 'ADMIN' });
  await profile(admin, { active: true, role: 'ADMIN' });
  for (const [name, data] of [['lab', { lab_access: true }], ['lab2', { lab_access: true }], ['vol', { lab_access: false }]]) {
    const uid = await person(name);
    await profile(uid, { active: true, role: 'COLLECTOR', ...data });
    if (name === 'lab') lab = uid; else if (name === 'lab2') lab2 = uid; else volunteer = uid;
  }
  for (const name of ['sup', 'sup2']) {
    const uid = await person(name);
    await auth.setCustomUserClaims(uid, { role: 'QC_REVIEWER' });
    await profile(uid, { active: true, role: 'QC_REVIEWER' });
    if (name === 'sup') sup = uid; else sup2 = uid;
  }
});
after(() => deleteApp(app));

test('a supervisor cannot manage people or decide membership, for others or for themselves', async () => {
  for (const data of [{ action: 'list' }, { action: 'level', uid: lab, level: 'SUPERVISOR' }, { action: 'invite', email: 'x-' + tag + '@example.org', level: 'LAB' }, { action: 'cancel', email: 'x@example.org' }])
    await assert.rejects(manage(sup, data), { code: 'permission-denied' });
  await db.doc('reviewerAccessRequests/' + lab).set({ uid: lab, request_id: 'req-' + tag, status: 'PENDING' });
  for (const target of [lab, sup])
    await assert.rejects(decideReviewerAccess({ db, auth, uid: sup, serverTimestamp, data: { uid: target, requestId: 'req-' + tag, status: 'APPROVED', reason: 'Escalation attempt' } }), { code: 'permission-denied' });
  assert.equal(await level(lab), 'LAB');
});

test('an administrator cannot demote themselves or another administrator by any path', async () => {
  const other = await person('admin2');
  await auth.setCustomUserClaims(other, { role: 'ADMIN' });
  await profile(other, { active: true, role: 'ADMIN' });
  for (const target of [admin, other])
    for (const next of ['VOLUNTEER', 'LAB', 'SUPERVISOR'])
      await assert.rejects(manage(admin, { action: 'level', uid: target, level: next }), { code: 'permission-denied' });
  await db.doc('reviewerAccessRequests/' + admin).set({ uid: admin, request_id: 'self-' + tag, status: 'APPROVED' });
  await assert.rejects(decideReviewerAccess({ db, auth, uid: admin, serverTimestamp, data: { uid: admin, requestId: 'self-' + tag, status: 'REVOKED', reason: 'Self removal attempt' } }), { code: 'permission-denied' });
  assert.equal(await level(admin), 'ADMIN');
  assert.equal(await level(other), 'ADMIN');
});

test('a paused administrator or a mismatched claim cannot manage people', async () => {
  const paused = await person('pausedadmin');
  await auth.setCustomUserClaims(paused, { role: 'ADMIN' });
  await profile(paused, { active: false, role: 'ADMIN' });
  await assert.rejects(manage(paused, { action: 'list' }), { code: 'permission-denied' });
  const forged = await person('forged');
  await auth.setCustomUserClaims(forged, { role: 'ADMIN' });
  await profile(forged, { active: true, role: 'COLLECTOR' });
  await assert.rejects(manage(forged, { action: 'list' }), { code: 'permission-denied' });
});

test('self-service profile setup never lifts a pause or strips a role', async () => {
  const uid = await person('paused');
  await profile(uid, { active: false, role: 'COLLECTOR', lab_access: true });
  await initializeMembership({ db, auth, uid, data: { displayName: 'Paused Person' }, serverTimestamp });
  assert.equal((await db.doc('users/' + uid).get()).get('active'), false);
  assert.equal(await level(uid), null);
  await assert.rejects(initializeMembership({ db, auth, uid, data: { displayName: 'X', role: 'ADMIN' }, serverTimestamp }), { code: 'invalid-argument' });
});

test('collector access: volunteer, unverified email, phone-only and paused accounts are all refused', async () => {
  const unverified = await person('unverified', { verified: false });
  await profile(unverified, { active: true, role: 'COLLECTOR', lab_access: true });
  const phoneOnly = await person('phoneonly', { phone: '+1555' + String(Date.now()).slice(-7) });
  await profile(phoneOnly, { active: true, role: 'COLLECTOR', lab_access: true });
  const paused = await person('pausedlab');
  await profile(paused, { active: false, role: 'COLLECTOR', lab_access: true });
  for (const uid of [volunteer, unverified, phoneOnly, paused])
    for (const data of [{ action: 'config' }, { action: 'rows', ids: ['x'] }, { action: 'create', siteId, changes },
      { action: 'workbook', columns: [{ title: 'A' }], rows: [['1']] }])
      await assert.rejects(call(uid, data), (e) => ['permission-denied', 'failed-precondition'].includes(e.code));
});

test('the editing boundary refuses identity, state and timestamp fields from the client', async () => {
  const { id } = await call(lab, { action: 'create', siteId, changes: { ...changes, collected: '2026-07-01' } });
  const open = await call(lab, { action: 'open', id });
  for (const forged of [{ collector_user_id: lab2 }, { revision_status: 'SUBMITTED' }, { submitted_at: '2026-01-01' }, { created_at: '2020-01-01' },
    { science_editors: [] }, { desktop_revision_id: null }, { revision_no: 9 }, { schema_version: '0.1.0' }, { status: 'APPROVED' }])
    await assert.rejects(call(lab, { action: 'save', id, version: open.version, changes: forged }), /Unsupported/);
  await assert.rejects(call(lab, { action: 'save', id, version: open.version, changes: { collected: '2099-01-01' } }), /future/);
  await assert.rejects(call(lab, { action: 'submit', id, version: open.version, changes: {} }), /Unsupported/);
  await assert.rejects(call(lab, { action: 'create', siteId, changes, collector_user_id: lab2 }), /Unsupported/);
});

test('a create request id reused by another person never returns the first person\'s visit', async () => {
  const requestId = 'new-' + randomUUID();
  const data = { action: 'create', siteId, requestId, changes: { ...changes, collected: '2026-07-02' } };
  const first = await call(lab, data);
  await assert.rejects(call(lab2, data), { code: 'already-exists' }); // the day guard, not the receipt
  assert.equal((await call(lab, data)).id, first.id);
  await db.doc('users/' + lab).update({ lab_access: false });
  await assert.rejects(call(lab, data), { code: 'permission-denied' }); // a replay is re-authorized
  await db.doc('users/' + lab).update({ lab_access: true });
});

test('lab members cannot edit a visit in review, approved or rejected; publication only changes through N+1', async () => {
  const { id } = await call(lab, { action: 'create', siteId, changes: { ...changes, collected: '2026-07-03' } });
  const ref = db.doc('submissions/' + id);
  await call(lab, { action: 'save', id, version: (await call(lab, { action: 'open', id })).version, changes: ready });
  await call(lab, { action: 'submit', id, version: (await call(lab, { action: 'open', id })).version });
  assert.equal((await runValidationForSubmission({ db, Timestamp, submissionId: id, now })).final_status, 'PENDING_REVIEW');
  const tryEdit = async () => call(lab2, { action: 'save', id, version: (await call(lab2, { action: 'open', id })).version, changes: { field_notes_original: 'edit in review' } });
  await assert.rejects(tryEdit(), /in review or closed/);
  const first = (await ref.get()).get('current_revision_id');
  const decide = (uid, decision) => applyReviewDecision({ db, Timestamp, submissionId: id, expectedRevisionId: first, reviewerUid: uid, reviewerRole: 'QC_REVIEWER', decision, reason: 'Checked', now });
  await assert.rejects(decide(lab, 'APPROVE'), /Another reviewer/); // the editor, even if later promoted
  await decide(sup, 'APPROVE');
  await assert.rejects(tryEdit(), /in review or closed/);
  const firstRev = ref.collection('revisions').doc(first);
  const before = { rev: (await firstRev.get()).updateTime, ms: (await firstRev.collection('measurements').get()).docs.map((d) => [d.id, d.updateTime.toMillis()]) };
  const result = await publishApprovedSubmission({ db, Timestamp, submissionId: id, approvedRevisionId: first, arcgis: {
    ensureSite: async () => ({}), ensureObservation: async () => ({ created: true, objectId: 1 }), ensureMeasurements: async () => ({}), refreshLatestForSite: async () => ({ objectId: 1 }) } });
  assert.equal(result.status, 'PUBLISHED');
  await call(lab2, { action: 'save', id, version: (await call(lab2, { action: 'open', id })).version, changes: { revision_note: 'Recalibrated meter', readings: { PH: { value: 7.4, unit: 'ph-standard' } } } });
  const after = (await ref.get()).data();
  assert.equal(after.status, 'PUBLISHED');
  assert.equal(after.current_revision_id, first, 'the published revision stays current until N+1 is approved');
  assert.notEqual(after.desktop_revision_id, first);
  assert.ok((await firstRev.get()).updateTime.isEqual(before.rev), 'revision N is untouched');
  assert.deepEqual((await firstRev.collection('measurements').get()).docs.map((d) => [d.id, d.updateTime.toMillis()]), before.ms);
  assert.equal((await ref.collection('revisions').doc(after.desktop_revision_id).get()).get('revision_no'), 2);
});

test('the publisher re-checks reviewer independence and fails closed before any ArcGIS write', async () => {
  // An approval written by any trusted path other than applyReviewDecision (an admin script, a future
  // route) is refused when the recorded reviewer is the person who entered the science.
  const { id } = await call(lab, { action: 'create', siteId, changes: { ...changes, collected: '2026-07-04' } });
  const ref = db.doc('submissions/' + id);
  await call(lab, { action: 'save', id, version: (await call(lab, { action: 'open', id })).version, changes: ready });
  await call(lab, { action: 'submit', id, version: (await call(lab, { action: 'open', id })).version });
  await runValidationForSubmission({ db, Timestamp, submissionId: id, now });
  const rev = (await ref.get()).get('current_revision_id');
  for (const reviewer of [lab, null]) {
    await ref.update({ status: 'APPROVED', review_decision: 'APPROVE', reviewed_revision_id: rev, reviewer_user_id: reviewer, reviewed_at: Timestamp.fromDate(now) });
    let reached = false;
    const result = await publishApprovedSubmission({ db, Timestamp, submissionId: id, approvedRevisionId: rev, arcgis: {
      ensureSite: async () => { reached = true; return {}; }, ensureObservation: async () => { reached = true; return { created: true, objectId: 2 }; },
      ensureMeasurements: async () => ({}), refreshLatestForSite: async () => ({ objectId: 2 }) } });
    assert.equal(reached, false, 'a record approved by its own editor, or by nobody, never reaches the ArcGIS writer');
    assert.equal(result.status, 'PUBLISH_FAILED');
    assert.equal(result.error_code, 'PUBLICATION_NOT_ELIGIBLE');
    assert.notEqual((await ref.get()).get('status'), 'PUBLISHED');
  }
});

test('deleting a lab member account keeps the shared desk draft, its audit and history, and redacts the person', async () => {
  const doomed = await person('leaver');
  await profile(doomed, { active: true, role: 'COLLECTOR', lab_access: true });
  const { id } = await call(doomed, { action: 'create', siteId, changes: { ...changes, collected: '2026-07-05', readings: { PH: { value: 6.9, unit: 'ph-standard' } } } });
  // A second lab member adds laboratory results to the same draft.
  await call(lab2, { action: 'save', id, version: (await call(lab2, { action: 'open', id })).version, changes: ready });
  const before = (await db.doc('submissions/' + id).get()).data();
  assert.ok(before.science_editors.includes(lab2) && before.desktop_revision_id && before.web_owned === true);
  const auditBefore = (await db.collection(`submissions/${id}/audit`).get()).size;
  const historyBefore = (await db.collection(`submissions/${id}/draftHistory`).get()).size;
  // A purely personal phone draft of the same person is still deleted.
  const personal = db.doc('submissions/personal-' + tag);
  await personal.set({ submission_id: personal.id, collector_user_id: doomed, status: 'DRAFT', current_revision_id: 'p1', mobile_app_version: '2.0.0' });
  await personal.collection('revisions').doc('p1').set({ revision_id: 'p1', data_collected_by: 'Leaver Name' });
  const result = await deleteOwnAccount({ db, auth, uid: doomed, role: null, data: { confirm: 'DELETE' }, serverTimestamp });
  assert.equal(result.draftsDeleted, 1);
  assert.equal((await personal.get()).exists, false);
  const kept = await db.doc('submissions/' + id).get();
  assert.equal(kept.exists, true, 'the shared lab draft stays');
  assert.equal(kept.get('status'), 'DRAFT');
  assert.equal(kept.get('desktop_revision_id'), before.desktop_revision_id);
  const draftRev = await db.doc(`submissions/${id}/revisions/${before.desktop_revision_id}`).get();
  assert.equal(draftRev.get('data_collected_by'), 'Former volunteer');
  assert.equal(draftRev.get('collector_organization'), null);
  const measurements = await draftRev.ref.collection('measurements').get();
  assert.ok(measurements.docs.some((m) => m.get('parameter_code') === 'SEDIMENT_MG_L'), 'lab results stay');
  assert.equal((await db.collection(`submissions/${id}/audit`).get()).size, auditBefore + 1, 'audit kept, one redaction entry added');
  assert.equal((await db.collection(`submissions/${id}/draftHistory`).get()).size, historyBefore);
  // The lab can still open and finish the draft.
  assert.equal((await call(lab2, { action: 'open', id })).id, id);
});

test('deleting a volunteer account keeps lab work saved on their adopted phone draft', async () => {
  const phoneUser = await person('phoneuser');
  const id = 'sub-adopt-' + tag, rev = 'rev-adopt-' + tag;
  // Shape of a desk-adopted phone visit: owned by the phone user, saved and locked by the lab.
  await db.doc('submissions/' + id).set({ submission_id: id, event_id: 'e2-' + tag, collector_user_id: phoneUser, site_id: siteId, status: 'DRAFT',
    current_revision_id: rev, current_revision_no: 1, desktop_revision_id: rev, science_editors: [lab], schema_version: '0.3.0' });
  await db.doc(`submissions/${id}/revisions/${rev}`).set({ revision_id: rev, data_collected_by: 'Phone Person', collector_organization: 'Creek Club' });
  await db.doc(`submissions/${id}/revisions/${rev}/measurements/m1`).set({ parameter_code: 'NITRATE_MG_L', entered_value: 1.2, analysis_stage: 'LAB' });
  // Imported and other-editor drafts without a lock are kept too.
  const imported = db.doc('submissions/imp-' + tag), edited = db.doc('submissions/edit-' + tag);
  await imported.set({ collector_user_id: phoneUser, status: 'DRAFT', import_batch_id: 'batch-x' });
  await edited.set({ collector_user_id: phoneUser, status: 'DRAFT', science_editors: [phoneUser, lab2] });
  await deleteOwnAccount({ db, auth, uid: phoneUser, role: null, data: { confirm: 'DELETE' }, serverTimestamp });
  assert.equal((await db.doc(`submissions/${id}/revisions/${rev}/measurements/m1`).get()).get('entered_value'), 1.2, 'the lab result stays');
  const r = (await db.doc(`submissions/${id}/revisions/${rev}`).get()).data();
  assert.equal(r.data_collected_by, 'Former volunteer');
  assert.equal(r.collector_organization, null);
  assert.equal((await imported.get()).exists, true);
  assert.equal((await edited.get()).exists, true);
});

test('workbook import is reviewer-only and the importer cannot approve what they imported', async () => {
  const data = { mode: 'inspect', fileName: 'x.csv', fileBase64: Buffer.from('SiteID,SiteName,Date,Temp_C\n1,Review Creek,2026-03-01,4').toString('base64') };
  const args = (uid, d = data) => ({ db, auth, uid, data: d, Timestamp, GeoPoint, runValidationForSubmission, now });
  for (const uid of [lab, volunteer]) await assert.rejects(runWorkbookImport(args(uid)), { code: 'permission-denied' });
  const apply = { ...data, mode: 'apply', siteMap: { '1|review creek': siteId }, basis: { nitrate: 'mg-n-l', phosphate: 'mg-p-l' } };
  const { applied } = await runWorkbookImport(args(sup, apply));
  const imported = (await db.collection('submissions').where('import_batch_id', '==', applied.batchId).get()).docs[0];
  assert.deepEqual(imported.get('science_editors'), [sup]);
  if (imported.get('status') === 'PENDING_REVIEW')
    await assert.rejects(applyReviewDecision({ db, Timestamp, submissionId: imported.id, expectedRevisionId: imported.get('current_revision_id'),
      reviewerUid: sup, reviewerRole: 'QC_REVIEWER', decision: 'APPROVE', now }), /Another reviewer/);
});

// Two administrators change one person at once. The version fence in applyLevel makes a call that lost
// the race fail instead of reporting success, so the person always ends at the level reported last.
test('concurrent level changes: the change reported last is the level the person ends with', async () => {
  const admin2 = await person('admin3');
  await auth.setCustomUserClaims(admin2, { role: 'ADMIN' });
  await profile(admin2, { active: true, role: 'ADMIN' });
  const seen = [];
  for (let i = 0; i < 8; i++) {
    const target = await person('contested' + i);
    await profile(target, { active: true, role: 'COLLECTOR', lab_access: false });
    const order = [];
    const go = (actor, next) => manage(actor, { action: 'level', uid: target, level: next, reason: 'Concurrent change' })
      .then(() => order.push(next), () => {});
    await Promise.all([go(admin, 'SUPERVISOR'), go(admin2, 'LAB')]);
    const p = (await db.doc('users/' + target).get()).data();
    seen.push({ last: order.at(-1), final: await level(target), lab_access: p.lab_access });
  }
  for (const s of seen) {
    assert.ok(s.last, 'at least one of the two changes succeeds: ' + JSON.stringify(seen));
    assert.equal(s.final, s.last, JSON.stringify(seen));
    assert.equal(s.lab_access, s.last === 'LAB', JSON.stringify(seen));
  }
});

test('an invitation stuck while applying can be marked failed by an administrator only after the timeout', async () => {
  const email = 'stuck-' + tag + '@example.org';
  const ref = db.collection('accessInvites').doc(inviteId(email));
  const minutesAgo = (m) => Timestamp.fromMillis(Date.now() - m * 60_000);
  // The invited person exists as a volunteer; the stuck invitation would have made them a lab member.
  const target = await person('stuck-target');
  await profile(target, { active: true, role: 'COLLECTOR', lab_access: false });
  const access = async () => {
    const a = await auth.getUser(target);
    return JSON.stringify({ claims: a.customClaims ?? null, profile: (await db.doc('users/' + target).get()).data(), level: await level(target) });
  };
  const before = await access();
  const audits = async () => (await db.collection('identityAudit').where('target_uid', '==', target).get()).docs.map((d) => d.data());
  await ref.set({ email, level: 'LAB', status: 'APPLYING', invitation_id: 'i-' + tag, operation_id: 'op-' + tag, target_uid: target, created_by: admin, updated_at: minutesAgo(2) });
  await assert.rejects(manage(admin, { action: 'release', email }), { code: 'failed-precondition' });
  assert.equal((await manage(admin, { action: 'list' })).invites.find((i) => i.email === email).stuck, false);
  await ref.update({ updated_at: minutesAgo(11) });
  assert.equal((await manage(admin, { action: 'list' })).invites.find((i) => i.email === email).stuck, true);
  await assert.rejects(manage(sup, { action: 'release', email }), { code: 'permission-denied' });
  await assert.rejects(manage(lab, { action: 'release', email }), { code: 'permission-denied' });
  assert.deepEqual(await manage(admin, { action: 'release', email }), { released: true });
  const failed = (await ref.get()).data();
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.failure_code, 'timed-out');
  assert.equal(failed.operation_id, null, 'a late worker can no longer settle it');
  assert.equal(failed.released_by, admin);
  // Exactly one audit entry names who marked it failed, for whom and why; the refused attempts left none.
  const entries = await audits();
  assert.equal(entries.length, 1, JSON.stringify(entries));
  assert.equal(entries[0].event, 'INVITE_MARKED_FAILED');
  assert.equal(entries[0].actor_uid, admin);
  assert.ok(entries[0].reason && entries[0].occurred_at);
  assert.equal(await access(), before, 'marking it failed changed no access');
  assert.equal(await level(target), 'VOLUNTEER');
  await assert.rejects(manage(admin, { action: 'release', email }), { code: 'not-found' });
  // The existing dismiss path then clears it without changing access.
  assert.deepEqual(await manage(admin, { action: 'cancel', email }), { cancelled: true });
  assert.equal((await ref.get()).get('status'), 'CANCELLED');
  assert.equal(await access(), before, 'dismissing it changed no access');
  assert.equal((await audits()).length, 1);
});
