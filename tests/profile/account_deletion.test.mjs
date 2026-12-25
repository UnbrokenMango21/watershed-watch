import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { inviteId } from '../../profile/people.mjs';
import { deleteOwnAccount, deleteOwnInvitations, parseDeletionRequest, REDACTED_COLLECTOR } from '../../profile/account_deletion.mjs';

test('deletion requires the exact confirmation and nothing else', () => {
  assert.throws(() => parseDeletionRequest({}), error => error.code === 'failed-precondition');
  assert.throws(() => parseDeletionRequest({ confirm: 'delete' }), error => error.code === 'failed-precondition');
  assert.throws(() => parseDeletionRequest({ confirm: 'DELETE', uid: 'someone-else' }), error => error.code === 'invalid-argument');
  assert.throws(() => parseDeletionRequest([]), error => error.code === 'invalid-argument');
  parseDeletionRequest({ confirm: 'DELETE' });
});

test('administrators and anonymous callers are refused before any data is touched', async () => {
  await assert.rejects(deleteOwnAccount({ uid: 'admin-1', role: 'ADMIN', data: { confirm: 'DELETE' } }), error => error.code === 'failed-precondition');
  await assert.rejects(deleteOwnAccount({ uid: '', role: 'COLLECTOR', data: { confirm: 'DELETE' } }), error => error.code === 'unauthenticated');
});

// A small stand-in for the three Firestore calls this step makes, so the rule is checked without an emulator.
function inviteStore(entries) {
  const docs = new Map(Object.entries(entries));
  const ref = (id) => ({ path: 'accessInvites/' + id, id });
  return {
    docs,
    db: {
      collection: (name) => {
        assert.equal(name, 'accessInvites');
        return {
          doc: ref,
          where: (field, op, value) => ({ get: async () => ({ docs: [...docs].filter(([, d]) => d[field] === value).map(([id]) => ({ ref: ref(id) })) }) }),
        };
      },
      batch: () => { const gone = []; return { delete: (r) => gone.push(r.id), commit: async () => gone.forEach((id) => docs.delete(id)) }; },
    },
  };
}

test('deletion removes the invitations that hold the person\'s own address, and no one else\'s', async () => {
  const mine = 'Person@Example.test', old = 'old@example.test', other = 'other@example.test';
  const seed = () => ({
    [inviteId(mine)]: { email: 'person@example.test', status: 'PENDING' },
    [inviteId(old)]: { email: old, status: 'ACCEPTED', target_uid: 'u1' },
    [inviteId(other)]: { email: other, status: 'ACCEPTED', target_uid: 'u2' },
  });
  const run = async (auth) => { const store = inviteStore(seed()); await deleteOwnInvitations({ db: store.db, auth, uid: 'u1' }); return [...store.docs.keys()]; };
  assert.deepEqual(await run({ getUser: async () => ({ email: mine, emailVerified: true }) }), [inviteId(other)]);
  // Someone who signs up with an address they never proved must not cancel its owner's invitation.
  assert.deepEqual(await run({ getUser: async () => ({ email: mine, emailVerified: false }) }), [inviteId(mine), inviteId(other)]);
  // A retry after the sign-in is gone still works.
  const gone = Object.assign(Error('gone'), { code: 'auth/user-not-found' });
  assert.deepEqual(await run({ getUser: async () => { throw gone; } }), [inviteId(mine), inviteId(other)]);
  await assert.rejects(run({ getUser: async () => { throw Error('unavailable'); } }), /unavailable/);
});

const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
test('keeps submitted science, removes the person, deletes drafts, leaves other collectors alone', { skip: !emulated }, async () => {
  const suffix = randomUUID();
  const app = initializeApp({ projectId: 'central-pa-watershed-dev' }, `deletion-${suffix}`);
  const db = getFirestore(app), auth = getAuth(app), serverTimestamp = () => FieldValue.serverTimestamp();
  const collector = `deleting-${suffix}`, other = `staying-${suffix}`;
  const submitted = db.collection('submissions').doc(`submitted-${suffix}`);
  const draft = db.collection('submissions').doc(`draft-${suffix}`);
  const foreign = db.collection('submissions').doc(`foreign-${suffix}`);
  try {
    for (const uid of [collector, other]) {
      await auth.createUser({ uid, email: `${uid}@example.test`, emailVerified: true });
      await db.collection('users').doc(uid).set({ active: true, role: 'COLLECTOR', display_name: `Name ${uid}` });
    }
    await db.collection('reviewerDisplayProfiles').doc(collector).set({ uid: collector, display_name: 'Real Name' });
    await db.collection('accessInvites').doc(inviteId(`${collector}@example.test`)).set({ email: `${collector}@example.test`, status: 'ACCEPTED', target_uid: collector });
    await db.collection('reviewerAccessRequests').doc(collector).set({ uid: collector, status: 'PENDING' });
    await db.collection('reviewerAccessRequests').doc(collector).collection('audit').doc('a').set({ action: 'REQUESTED' });

    await submitted.set({ collector_user_id: collector, status: 'APPROVED', current_revision_id: 'r1' });
    await submitted.collection('revisions').doc('r1').set({ revision_id: 'r1', data_collected_by: 'Real Name', collector_organization: 'Spring Creek Club', temp_c: 11.2 });
    await submitted.collection('revisions').doc('r1').collection('measurements').doc('m1').set({ parameter_code: 'DO_MG_L', value: 9.1 });
    await submitted.collection('messages').doc('mine').set({ sender_uid: collector, sender_display_name: 'Real Name', text: 'Cloudy after rain.' });
    await submitted.collection('messages').doc('reviewer').set({ sender_uid: 'reviewer-x', sender_display_name: 'Reviewer', text: 'Thanks.' });

    await draft.set({ collector_user_id: collector, status: 'DRAFT' });
    await draft.collection('revisions').doc('d1').set({ revision_id: 'd1', data_collected_by: 'Real Name' });

    await foreign.set({ collector_user_id: other, status: 'APPROVED' });
    await foreign.collection('revisions').doc('f1').set({ revision_id: 'f1', data_collected_by: 'Another Person' });

    const result = await deleteOwnAccount({ db, auth, uid: collector, role: 'COLLECTOR', data: { confirm: 'DELETE' }, serverTimestamp });
    assert.deepEqual({ ...result }, { deleted: true, draftsDeleted: 1, submissionsRedacted: 1 });

    const revision = (await submitted.collection('revisions').doc('r1').get()).data();
    assert.equal(revision.data_collected_by, REDACTED_COLLECTOR);
    assert.equal(revision.collector_organization, null);
    assert.equal(revision.temp_c, 11.2, 'science values are untouched');
    assert.equal((await submitted.collection('revisions').doc('r1').collection('measurements').doc('m1').get()).get('value'), 9.1);
    assert.equal((await submitted.get()).get('status'), 'APPROVED');
    assert.equal((await submitted.collection('messages').doc('mine').get()).get('sender_display_name'), REDACTED_COLLECTOR);
    assert.equal((await submitted.collection('messages').doc('mine').get()).get('text'), 'Cloudy after rain.');
    assert.equal((await submitted.collection('messages').doc('reviewer').get()).get('sender_display_name'), 'Reviewer');
    const audit = await submitted.collection('audit').where('action', '==', 'PRIVACY_REDACTION').get();
    assert.equal(audit.size, 1);

    assert.equal((await draft.get()).exists, false);
    assert.equal((await draft.collection('revisions').doc('d1').get()).exists, false);
    for (const name of ['users', 'reviewerDisplayProfiles', 'reviewerAccessRequests']) {
      assert.equal((await db.collection(name).doc(collector).get()).exists, false, `${name} profile removed`);
    }
    assert.equal((await db.collection('reviewerAccessRequests').doc(collector).collection('audit').doc('a').get()).exists, false);
    assert.equal((await db.collection('accessInvites').doc(inviteId(`${collector}@example.test`)).get()).exists, false, 'the invitation held their address');
    await assert.rejects(auth.getUser(collector), error => error.code === 'auth/user-not-found');

    assert.equal((await foreign.collection('revisions').doc('f1').get()).get('data_collected_by'), 'Another Person');
    assert.equal((await db.collection('users').doc(other).get()).exists, true);

    const again = await deleteOwnAccount({ db, auth, uid: collector, role: 'COLLECTOR', data: { confirm: 'DELETE' }, serverTimestamp });
    assert.equal(again.deleted, true, 'a retry after partial failure is safe');
  } finally {
    await auth.deleteUser(other).catch(() => {});
    for (const ref of [submitted, draft, foreign, db.collection('users').doc(other)]) await db.recursiveDelete(ref);
    await deleteApp(app);
  }
});
