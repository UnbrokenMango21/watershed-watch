// Account deletion keeps shared science and removes the person everywhere.
//   firebase emulators:exec --project demo-watershed-collector --only firestore "npm run test:account-deletion"
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { deleteOwnAccount, personalPhoneDraft } from '../../profile/account_deletion.mjs';

if (!(process.env.GCLOUD_PROJECT ?? '').startsWith('demo-')) throw Error('Use a demo-* project id');
const NAME = 'Invented Person Q';

test('classification: only a draft nobody else touched is personal', () => {
  const me = 'u1';
  assert.equal(personalPhoneDraft({ status: 'DRAFT', collector_user_id: me, mobile_app_version: '2.1.0' }, me), true);
  for (const extra of [{ web_owned: true }, { desktop_revision_id: 'r' }, { science_editors: ['lab'] }, { import_source: {} }, { import_batch_id: 'b' }, { mobile_app_version: 'collector-web-1' }, { status: 'NEEDS_CORRECTION' }])
    assert.equal(personalPhoneDraft({ status: 'DRAFT', collector_user_id: me, mobile_app_version: '2.1.0', ...extra }, me), false, JSON.stringify(extra));
});

test('deletion leaves no name in shared drafts, submitted desk history, messages on other visits or site proposals', async () => {
  const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, `deletion-${randomUUID()}`);
  const db = getFirestore(app);
  const uid = `del-${randomUUID()}`;
  const ts = () => FieldValue.serverTimestamp();
  try {
    await db.doc(`users/${uid}`).set({ active: true, role: 'COLLECTOR', lab_access: true, display_name: NAME });
    // 1 personal phone draft, 2 phone draft the lab saved results into, 3 submitted visit with a pre-change desk before-image.
    const personal = db.doc(`submissions/p-${uid}`), shared = db.doc(`submissions/s-${uid}`), old = db.doc(`submissions/o-${uid}`);
    await personal.set({ collector_user_id: uid, status: 'DRAFT', mobile_app_version: '2.1.0' });
    await personal.collection('revisions').doc('r1').set({ data_collected_by: NAME });
    // A phone draft nobody edited, but whose bottle is in the lab.
    const sampled = db.doc(`submissions/b-${uid}`);
    await sampled.set({ collector_user_id: uid, status: 'DRAFT', mobile_app_version: '2.1.0' });
    await sampled.collection('revisions').doc('r1').set({ data_collected_by: NAME });
    await db.doc(`labSamples/b-${uid}`).set({ submission_id: sampled.id });
    await shared.set({ collector_user_id: uid, status: 'DRAFT', mobile_app_version: '2.1.0', desktop_revision_id: 'r1', web_owned: true, science_editors: ['lab-x'] });
    await shared.collection('revisions').doc('r1').set({ data_collected_by: NAME, collector_organization: 'Org Q' });
    await shared.collection('revisions').doc('r1').collection('measurements').doc('m1').set({ value: 7.1 });
    await shared.collection('draftHistory').doc('v1').set({ revision: { data_collected_by: NAME }, actor: 'lab-x' });
    await old.set({ collector_user_id: uid, status: 'APPROVED', science_editors: ['lab-x'] });
    await old.collection('revisions').doc('r1').set({ data_collected_by: NAME });
    await old.collection('draftHistory').doc('v1').set({ revision: { data_collected_by: NAME, collector_organization: 'Org Q' }, actor: 'lab-x' });
    // 4 a message the person (a lab member) sent on someone else's visit; 5 a site proposal.
    const foreign = db.doc(`submissions/f-${uid}`);
    await foreign.set({ collector_user_id: 'someone-else', status: 'PENDING_REVIEW' });
    await foreign.collection('messages').doc('m1').set({ sender_uid: uid, sender_display_name: NAME, text: 'lab note' });
    await db.doc(`siteCoordinateProposals/x-${uid}`).set({ submitted_by_uid: uid, submitted_by_display_name: NAME });

    // Storage stand-in: records which folders are removed.
    const removed = [];
    const bucket = { deleteFiles: async ({ prefix }) => { removed.push(prefix); } };
    const result = await deleteOwnAccount({ db, auth: null, uid, role: 'COLLECTOR', data: { confirm: 'DELETE' }, serverTimestamp: ts, bucket });
    assert.equal(result.draftsDeleted, 1);
    assert.deepEqual(removed, [`users/${uid}/submissions/p-${uid}/`], 'only the deleted personal draft loses its files');
    assert.equal((await foreign.collection('messages').doc('m1').get()).get('text'), 'lab note', 'message text kept');
    assert.equal((await personal.get()).exists, false);
    assert.equal((await sampled.get()).exists, true, 'a visit with a bottle in the lab is kept');
    assert.notEqual((await sampled.collection('revisions').doc('r1').get()).get('data_collected_by'), NAME);
    assert.equal((await shared.get()).exists, true, 'shared lab draft kept');
    assert.equal((await shared.collection('revisions').doc('r1').collection('measurements').doc('m1').get()).get('value'), 7.1);
    assert.notEqual((await shared.collection('revisions').doc('r1').get()).get('data_collected_by'), NAME);
    assert.notEqual((await shared.collection('draftHistory').doc('v1').get()).get('revision.data_collected_by'), NAME);

    const leaks = [];
    if ((await old.collection('draftHistory').doc('v1').get()).get('revision.data_collected_by') === NAME) leaks.push('draftHistory of a submitted visit');
    if ((await foreign.collection('messages').doc('m1').get()).get('sender_display_name') === NAME) leaks.push('messages on visits the person does not own');
    if ((await db.doc(`siteCoordinateProposals/x-${uid}`).get()).get('submitted_by_display_name') === NAME) leaks.push('siteCoordinateProposals.submitted_by_display_name');
    assert.deepEqual(leaks, [], `name left after deletion in: ${leaks.join('; ')}`);
  } finally {
    await deleteApp(app);
  }
});
