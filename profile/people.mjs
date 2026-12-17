// Administrator view of accounts, role changes and email invitations.
// Every role change goes through decideReviewerAccess, so the version fence and audit trail stay in one place.
import { createHash, randomUUID } from 'node:crypto';
import { AccessError, currentAccount, decideReviewerAccess } from './access.mjs';
import { accountLevel, LEVELS } from './roles.mjs';

const fail = (code, message) => { throw new AccessError(code, message); };
const ASSIGNABLE = new Set(LEVELS.filter((level) => level !== 'ADMIN'));
export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();
export const inviteId = (email) => createHash('sha256').update(normalizeEmail(email)).digest('hex');

async function requireAdmin(db, auth, uid) {
  const account = await currentAccount(auth, uid);
  const profile = (await db.collection('users').doc(uid).get()).data();
  if (accountLevel({ claims: account.customClaims, profile, emailVerified: account.emailVerified }) !== 'ADMIN')
    fail('permission-denied', 'Active administrator authorization is required.');
  return account;
}

/** Moves one verified account to a level. `actor` must be an active administrator. */
async function applyLevel({ db, auth, actor, target, level, reason, serverTimestamp }) {
  await requireAdmin(db, auth, actor);
  const account = await currentAccount(auth, target, { verified: level !== 'VOLUNTEER', allowDisabled: level === 'VOLUNTEER' });
  if (level !== 'VOLUNTEER' && !account.emailVerified) fail('failed-precondition', 'This person needs to verify their email first.');
  const ref = db.collection('users').doc(target);
  const profile = (await ref.get()).data();
  if (!profile?.role) fail('failed-precondition', 'This person has not finished their profile. Invite their email instead.');
  if (target === actor || profile.role === 'ADMIN' || account.customClaims?.role === 'ADMIN')
    fail('permission-denied', 'Administrator membership cannot be changed here.');
  if (level !== 'VOLUNTEER' && profile.active !== true) fail('failed-precondition', 'This account is paused.');

  const requestRef = db.collection('reviewerAccessRequests').doc(target);
  const supervisor = level === 'SUPERVISOR';
  const holdsReview = profile.role === 'QC_REVIEWER' || account.customClaims?.role === 'QC_REVIEWER';
  const pending = (await requestRef.get()).data()?.status === 'PENDING';
  if (supervisor || holdsReview || pending) {
    const request = await db.runTransaction(async (tx) => {
      const current = (await tx.get(requestRef)).data();
      if (current && !(supervisor && ['REJECTED', 'REVOKED'].includes(current.status))) return current;
      const next = {
        uid: target, request_id: randomUUID(), status: 'PENDING', reason, opened_by: actor,
        display_name: profile.display_name ?? '', verified_email: account.emailVerified ? account.email : null,
        created_at: serverTimestamp(), updated_at: serverTimestamp(),
      };
      tx.set(requestRef, next);
      return next;
    });
    await decideReviewerAccess({
      db, auth, uid: actor, serverTimestamp,
      data: { uid: target, requestId: request.request_id, status: supervisor ? 'APPROVED' : holdsReview ? 'REVOKED' : 'REJECTED', reason },
    });
  }
  // Supervisors reach the Collector through their role. Keeping lab_access separate means that ending
  // a review assignment never silently leaves shared access behind.
  const lab = level === 'LAB';
  await db.runTransaction(async (tx) => {
    const [me, them] = await Promise.all([tx.get(db.collection('users').doc(actor)), tx.get(ref)]);
    if (me.get('role') !== 'ADMIN' || me.get('active') !== true) fail('permission-denied', 'Active administrator authorization is required.');
    if ((them.get('lab_access') === true) !== lab) tx.update(ref, { lab_access: lab, updated_at: serverTimestamp() });
    tx.create(db.collection('identityAudit').doc(), {
      event: 'LEVEL_CHANGED', level, actor_uid: actor, target_uid: target, reason, occurred_at: serverTimestamp(),
    });
  });
  return { uid: target, level };
}

/** Called after a verified person saves their profile. Failure leaves the invitation waiting. */
export async function redeemInvite({ db, auth, uid, serverTimestamp }) {
  const account = await currentAccount(auth, uid);
  if (!account.emailVerified || !account.email) return null;
  const ref = db.collection('accessInvites').doc(inviteId(account.email));
  const invite = (await ref.get()).data();
  if (!invite || invite.status !== 'PENDING' || !ASSIGNABLE.has(invite.level)) return null;
  await applyLevel({ db, auth, actor: invite.created_by, target: uid, level: invite.level, reason: 'Invited by an administrator.', serverTimestamp });
  await ref.update({ status: 'ACCEPTED', accepted_by: uid, accepted_at: serverTimestamp() });
  return invite.level;
}

const millis = (value) => (value ? Date.parse(value) || null : null);

export async function managePeople({ db, auth, uid, data, serverTimestamp }) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid-argument', 'Unsupported request.');
  const allowed = { list: ['action'], level: ['action', 'uid', 'level', 'reason'], invite: ['action', 'email', 'level'], cancel: ['action', 'email'] };
  const keys = allowed[data.action];
  if (!keys || Object.keys(data).some((key) => !keys.includes(key))) fail('invalid-argument', 'Unsupported request.');
  await requireAdmin(db, auth, uid);

  if (data.action === 'list') {
    const [accounts, profiles, requests, invites] = await Promise.all([
      auth.listUsers(1000), db.collection('users').get(), db.collection('reviewerAccessRequests').get(),
      db.collection('accessInvites').where('status', '==', 'PENDING').get(),
    ]);
    const profile = new Map(profiles.docs.map((d) => [d.id, d.data()]));
    const asked = new Map(requests.docs.map((d) => [d.id, d.data()]));
    return {
      people: accounts.users.map((a) => {
        const p = profile.get(a.uid), r = asked.get(a.uid);
        return {
          uid: a.uid, email: a.email ?? '', name: p?.display_name || a.displayName || '',
          verified: a.emailVerified === true, disabled: a.disabled === true, profile: Boolean(p?.role), paused: Boolean(p) && p.active !== true,
          level: a.disabled ? null : accountLevel({ claims: a.customClaims, profile: p, emailVerified: a.emailVerified }),
          providers: a.providerData.map((x) => x.providerId), lastSeen: millis(a.metadata.lastSignInTime),
          request: r?.status === 'PENDING' ? { reason: r.reason } : null,
        };
      }),
      invites: invites.docs.map((d) => ({ email: d.get('email'), level: d.get('level') })),
      more: Boolean(accounts.pageToken),
    };
  }
  if (data.action === 'cancel') {
    const ref = db.collection('accessInvites').doc(inviteId(data.email));
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).data()?.status !== 'PENDING') fail('not-found', 'That invitation is no longer waiting.');
      tx.update(ref, { status: 'CANCELLED', cancelled_by: uid, updated_at: serverTimestamp() });
    });
    return { cancelled: true };
  }
  if (!ASSIGNABLE.has(data.level)) fail('invalid-argument', 'Choose volunteer, lab member or supervisor.');
  if (data.action === 'level') {
    if (typeof data.uid !== 'string' || !data.uid || data.uid.length > 128 || data.uid.includes('/')) fail('invalid-argument', 'Choose an account.');
    const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim().slice(0, 1000) : 'Changed on the People page.';
    if (reason.length < 5) fail('invalid-argument', 'Use at least 5 characters for the reason.');
    return applyLevel({ db, auth, actor: uid, target: data.uid, level: data.level, reason, serverTimestamp });
  }
  const email = normalizeEmail(data.email);
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email) || email.length > 254) fail('invalid-argument', 'Enter a valid email address.');
  // Someone already here with a finished, verified profile gets the level now.
  const existing = await auth.getUserByEmail(email).catch((error) => {
    if (error?.code === 'auth/user-not-found') return null;
    throw error;
  });
  if (existing?.emailVerified && (await db.collection('users').doc(existing.uid).get()).get('role'))
    return { ...(await applyLevel({ db, auth, actor: uid, target: existing.uid, level: data.level, reason: 'Invited by an administrator.', serverTimestamp })), applied: true };
  await db.collection('accessInvites').doc(inviteId(email)).set({
    email, level: data.level, status: 'PENDING', created_by: uid, created_at: serverTimestamp(), updated_at: serverTimestamp(),
  });
  return { applied: false };
}
