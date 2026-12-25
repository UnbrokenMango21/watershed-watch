import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { initializeMembership, requestReviewerAccess } from '../../profile/access.mjs';
import { inviteId, managePeople, redeemInvite } from '../../profile/people.mjs';
import { accountLevel } from '../../profile/roles.mjs';

for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST'])
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env[name] ?? '')) throw Error('Local emulators required');
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, 'people-' + randomUUID());
const db = getFirestore(app), auth = getAuth(app), serverTimestamp = () => FieldValue.serverTimestamp();
const tag = randomUUID().slice(0, 8);
const address = (name) => `${name}-${tag}@example.org`;
const person = async (name, emailVerified = true) => (await auth.createUser({ uid: `${name}-${tag}`, email: address(name), emailVerified })).uid;
const join = (uid, displayName = 'Test Person') => initializeMembership({ db, auth, uid, data: { displayName }, serverTimestamp });
const level = async (uid) => {
  const account = await auth.getUser(uid);
  return accountLevel({ claims: account.customClaims, profile: (await db.doc('users/' + uid).get()).data(), emailVerified: account.emailVerified });
};
let admin;
const manage = (data, uid = admin) => managePeople({ db, auth, uid, data, serverTimestamp });
const redeem = (uid) => redeemInvite({ db, auth, uid, serverTimestamp });

before(async () => {
  admin = await person('admin');
  await auth.setCustomUserClaims(admin, { role: 'ADMIN' });
  await db.doc('users/' + admin).set({ active: true, role: 'ADMIN', display_name: 'Admin' });
});
after(() => deleteApp(app));

test('an administrator moves one person through every level and each change is audited', async () => {
  const uid = await person('sam');
  await join(uid);
  for (const next of ['LAB', 'SUPERVISOR', 'LAB', 'SUPERVISOR', 'VOLUNTEER']) {
    await manage({ action: 'level', uid, level: next });
    assert.equal(await level(uid), next);
  }
  assert.equal((await db.doc('users/' + uid).get()).get('lab_access'), false);
  const events = await db.collection('identityAudit').where('target_uid', '==', uid).get();
  assert.equal(events.size, 5);
  assert.ok(events.docs.every((d) => d.get('actor_uid') === admin && d.get('reason')));
});

test('only an administrator manages people, and no one can assign or change an administrator here', async () => {
  const uid = await person('alex');
  await join(uid);
  await assert.rejects(manage({ action: 'list' }, uid), { code: 'permission-denied' });
  await assert.rejects(manage({ action: 'level', uid, level: 'SUPERVISOR' }, uid), { code: 'permission-denied' });
  await assert.rejects(manage({ action: 'invite', email: address('x'), level: 'LAB' }, uid), { code: 'permission-denied' });
  await manage({ action: 'level', uid, level: 'SUPERVISOR' });
  await assert.rejects(manage({ action: 'level', uid: admin, level: 'VOLUNTEER' }, uid), { code: 'permission-denied' });
  await assert.rejects(manage({ action: 'level', uid: admin, level: 'VOLUNTEER' }), { code: 'permission-denied' });
  await assert.rejects(manage({ action: 'level', uid, level: 'ADMIN' }), { code: 'invalid-argument' });
  await assert.rejects(manage({ action: 'invite', email: address('x'), level: 'ADMIN' }), { code: 'invalid-argument' });
});

test('an invitation opens access only after that address is confirmed, and only once', async () => {
  await manage({ action: 'invite', email: address('Robin').toUpperCase(), level: 'SUPERVISOR' });
  const uid = await person('robin', false);
  await join(uid);
  assert.equal(await level(uid), 'VOLUNTEER');
  await assert.rejects(manage({ action: 'level', uid, level: 'LAB' }), { code: 'failed-precondition' });
  await assert.rejects(redeem(uid), { code: 'failed-precondition' });
  await auth.updateUser(uid, { emailVerified: true });
  await join(uid);
  assert.equal(await redeem(uid), 'SUPERVISOR');
  assert.equal(await level(uid), 'SUPERVISOR');
  await manage({ action: 'level', uid, level: 'VOLUNTEER' });
  assert.equal(await redeem(uid), null);
  assert.equal(await level(uid), 'VOLUNTEER');
});

test('an administrator can confirm a person whose email never arrived, which applies their invitation', async () => {
  const uid = await person('noor', false), other = await person('pat');
  await join(uid);
  await join(other);
  await manage({ action: 'invite', email: address('noor'), level: 'LAB' });
  assert.equal(await level(uid), 'VOLUNTEER');
  await assert.rejects(manage({ action: 'confirm', uid }, other), { code: 'permission-denied' });
  await assert.rejects(manage({ action: 'confirm', uid }, uid), (error) => ['permission-denied', 'failed-precondition'].includes(error.code));
  assert.deepEqual(await manage({ action: 'confirm', uid }), { confirmed: true, level: 'LAB' });
  assert.equal(await level(uid), 'LAB');
  assert.equal((await db.doc('reviewerDisplayProfiles/' + uid).get()).get('identity_verified'), true);
  const events = (await db.collection('identityAudit').where('target_uid', '==', uid).get()).docs.map((d) => d.get('event'));
  assert.ok(events.includes('EMAIL_CONFIRMED_BY_ADMIN'));
});

test('inviting someone who already has a profile applies at once, and cancelling stops a waiting one', async () => {
  const uid = await person('kim');
  await join(uid);
  assert.equal((await manage({ action: 'invite', email: address('kim'), level: 'LAB' })).applied, true);
  assert.equal(await level(uid), 'LAB');
  await manage({ action: 'invite', email: address('lee'), level: 'LAB' });
  await manage({ action: 'cancel', email: address('lee') });
  const lee = await person('lee');
  await join(lee);
  assert.equal(await redeem(lee), null);
});

test('an invitation from someone who is no longer an administrator does nothing', async () => {
  const former = await person('former');
  await join(former);
  const uid = await person('casey');
  await db.doc('accessInvites/' + inviteId(address('casey'))).set({ email: address('casey'), level: 'SUPERVISOR', status: 'PENDING', created_by: former });
  await join(uid);
  await assert.rejects(redeem(uid), { code: 'permission-denied' });
  assert.equal(await level(uid), 'VOLUNTEER');
});

test('a request is settled by the level an administrator chooses', async () => {
  const uid = await person('jo');
  await join(uid);
  await requestReviewerAccess({ db, auth, uid, data: { reason: 'Lab analyst' }, serverTimestamp });
  const mine = async () => (await manage({ action: 'list' })).people.find((p) => p.uid === uid);
  assert.equal((await mine()).request.reason, 'Lab analyst');
  await manage({ action: 'level', uid, level: 'LAB' });
  assert.equal((await mine()).request, null);
  assert.equal((await mine()).level, 'LAB');
});

 test('two simultaneous invitation redemptions claim the invitation exactly once', async () => {
  const email = address('concurrent');
  await manage({ action: 'invite', email, level: 'LAB' });
  const uid = await person('concurrent');
  await join(uid);
  const results = await Promise.all([redeem(uid), redeem(uid)]);
  assert.equal(results.filter((r) => r === 'LAB').length, 1);
  assert.equal(results.filter((r) => r === null).length, 1);
  const stored = (await db.doc('accessInvites/' + inviteId(email)).get()).data();
  assert.equal(stored.status, 'ACCEPTED');
  assert.equal(await level(uid), 'LAB');
  const events = await db.collection('identityAudit').where('target_uid', '==', uid).get();
  assert.equal(events.size, 1);
});
test('an in-progress invitation cannot be cancelled or replaced and a failed one requires reconciliation', async () => {
  const email = address('in-progress');
  const ref = db.doc('accessInvites/' + inviteId(email));
  await ref.set({ email, level: 'SUPERVISOR', status: 'APPLYING', created_by: admin, operation_id: 'fixture' });
  await assert.rejects(manage({ action: 'cancel', email }), { code: 'failed-precondition' });
  await assert.rejects(manage({ action: 'invite', email, level: 'LAB' }), { code: 'failed-precondition' });
  assert.equal((await ref.get()).get('status'), 'APPLYING');
  await ref.update({ status: 'FAILED' });
  assert.ok((await manage({ action: 'list' })).invites.some((i) => i.email === email && i.status === 'FAILED'));
  await assert.rejects(manage({ action: 'invite', email, level: 'LAB' }), { code: 'failed-precondition' });
  await manage({ action: 'cancel', email });
  await manage({ action: 'invite', email, level: 'LAB' });
  assert.equal((await ref.get()).get('status'), 'PENDING');
});
