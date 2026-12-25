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
async function applyLevel({ db, auth, actor, target, level, reason, serverTimestamp, expectedEmail }) {
  await requireAdmin(db, auth, actor);
  const account = await currentAccount(auth, target, { verified: level !== 'VOLUNTEER', allowDisabled: level === 'VOLUNTEER' });
  if (level !== 'VOLUNTEER' && !account.emailVerified) fail('failed-precondition', 'This person needs to verify their email first.');
  if (expectedEmail && (!account.emailVerified || normalizeEmail(account.email) !== expectedEmail))
    fail('permission-denied', 'The verified invitation address has changed.');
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
  // Version fence: the final write below applies only if nobody else changed this person's role or
  // access version since this call read it (or since this call's own reviewer decision). Two
  // administrators changing one person at once therefore never both report success with a mixed result.
  let fence = profile.access_version ?? null;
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
    fence = (await ref.get()).get('access_version') ?? null;
  }
  const expectedRole = supervisor ? 'QC_REVIEWER' : 'COLLECTOR';
  // Supervisors reach the Collector through their role. Keeping lab_access separate means that ending
  // a review assignment never silently leaves shared access behind.
  const lab = level === 'LAB';
  const freshActor = await requireAdmin(db, auth, actor);
  const freshTarget = await currentAccount(auth, target, { verified: level !== 'VOLUNTEER', allowDisabled: level === 'VOLUNTEER' });
  if (level !== 'VOLUNTEER' && !freshTarget.emailVerified) fail('failed-precondition', 'The target must have a verified email.');
  if (expectedEmail && (!freshTarget.emailVerified || normalizeEmail(freshTarget.email) !== expectedEmail))
    fail('permission-denied', 'The verified invitation address has changed.');
  await db.runTransaction(async (tx) => {
    const [me, them] = await Promise.all([tx.get(db.collection('users').doc(actor)), tx.get(ref)]);
    if (accountLevel({ claims: freshActor.customClaims, profile: me.data(), emailVerified: freshActor.emailVerified }) !== 'ADMIN')
      fail('permission-denied', 'Active administrator authorization is required.');
    if (!them.exists || them.get('role') === 'ADMIN' || freshTarget.customClaims?.role === 'ADMIN' || (level !== 'VOLUNTEER' && them.get('active') !== true))
      fail('permission-denied', 'This membership cannot be changed here.');
    if (them.get('role') !== expectedRole || (them.get('access_version') ?? null) !== fence)
      fail('aborted', 'Someone else changed this person’s access at the same time. Reload the People page and check their role.');
    if ((them.get('lab_access') === true) !== lab) tx.update(ref, { lab_access: lab, updated_at: serverTimestamp() });
    tx.create(db.collection('identityAudit').doc(), {
      event: 'LEVEL_CHANGED', level, actor_uid: actor, target_uid: target, reason, occurred_at: serverTimestamp(),
    });
  });
  return { uid: target, level };
}

/** Claim exactly one pending invitation. Cancellation and replacement cannot race past this claim.
 * Auth and Firestore cannot commit together, so uncertain outcomes require admin reconciliation,
 * not a silent privilege retry. A process crash may leave APPLYING: after APPLYING_TIMEOUT_MS an
 * administrator can mark it FAILED (action 'release'), check the account's actual role, then dismiss it. */
// The redeeming callable times out after 60 s and a reviewer decision lease after 120 s, so an
// invitation still APPLYING after 10 minutes has no live worker left.
export const APPLYING_TIMEOUT_MS = 10 * 60 * 1000;
const stuck = (invite, nowMs) => invite?.status === 'APPLYING'
  && typeof invite.updated_at?.toMillis === 'function' && nowMs - invite.updated_at.toMillis() >= APPLYING_TIMEOUT_MS;
export async function redeemInvite({ db, auth, uid, serverTimestamp, expectedInviteId }) {
  const account = await currentAccount(auth, uid);
  if (!account.emailVerified || !account.email) return null;
  const email = normalizeEmail(account.email);
  const ref = db.collection('accessInvites').doc(inviteId(email));
  const operation = randomUUID();
  const invite = await db.runTransaction(async (tx) => {
    const pending = (await tx.get(ref)).data();
    if (!pending || pending.status !== 'PENDING' || normalizeEmail(pending.email) !== email || !ASSIGNABLE.has(pending.level)) return null;
    if (expectedInviteId && pending.invitation_id !== expectedInviteId) return null;
    tx.update(ref, { status: 'APPLYING', operation_id: operation, target_uid: uid, updated_at: serverTimestamp() });
    return pending;
  });
  if (!invite) return null;
  const settle = (status, extra) => db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (current?.status !== 'APPLYING' || current.operation_id !== operation)
      fail('aborted', 'This invitation operation changed. Check the actual account role.');
    tx.update(ref, { status, ...extra, updated_at: serverTimestamp() });
  });
  try {
    await applyLevel({ db, auth, actor: invite.created_by, target: uid, level: invite.level, reason: 'Invited by an administrator.', serverTimestamp, expectedEmail: email });
    await settle('ACCEPTED', { accepted_by: uid, accepted_at: serverTimestamp() });
    return invite.level;
  } catch (error) {
    // Never automatically retry an uncertain cross-service role assignment.
    try { await settle('FAILED', { failure_code: typeof error.code === 'string' ? error.code : 'unknown' }); }
    catch { /* Preserve the original error; APPLYING is visible for operator review. */ }
    throw error;
  }
}

const millis = (value) => (value ? Date.parse(value) || null : null);

export async function managePeople({ db, auth, uid, data, serverTimestamp, now = Date.now }) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid-argument', 'Unsupported request.');
  const allowed = { list: ['action'], level: ['action', 'uid', 'level', 'reason'], invite: ['action', 'email', 'level'], cancel: ['action', 'email'], release: ['action', 'email'], confirm: ['action', 'uid'] };
  const keys = allowed[data.action];
  if (!keys || Object.keys(data).some((key) => !keys.includes(key))) fail('invalid-argument', 'Unsupported request.');
  await requireAdmin(db, auth, uid);

  if (data.action === 'list') {
    const [accounts, profiles, requests, invites] = await Promise.all([
      auth.listUsers(1000), db.collection('users').get(), db.collection('reviewerAccessRequests').get(),
      db.collection('accessInvites').where('status', 'in', ['PENDING', 'APPLYING', 'FAILED']).get(),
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
      invites: invites.docs.map((d) => ({ email: d.get('email'), level: d.get('level'), status: d.get('status'), stuck: stuck(d.data(), now()) })),
      more: Boolean(accounts.pageToken),
    };
  }
  if (data.action === 'confirm') {
    // For someone the administrator knows whose confirmation email never arrived. It confirms the address
    // on the account, records who did it, and then applies an invitation waiting for that address.
    if (typeof data.uid !== 'string' || !data.uid || data.uid.length > 128 || data.uid.includes('/')) fail('invalid-argument', 'Choose an account.');
    const account = await currentAccount(auth, data.uid, { verified: false });
    if (!account.email) fail('failed-precondition', 'This account has no email address.');
    if (!account.emailVerified) {
      await db.collection('identityAudit').doc().create({
        event: 'EMAIL_CONFIRMED_BY_ADMIN', actor_uid: uid, target_uid: data.uid, reason: 'Confirmed on the People page.', occurred_at: serverTimestamp(),
      });
      await auth.updateUser(data.uid, { emailVerified: true });
    }
    const profile = db.collection('users').doc(data.uid);
    if (!(await profile.get()).get('role')) return { confirmed: true, level: null };
    await profile.set({ verified_email: account.email, updated_at: serverTimestamp() }, { merge: true });
    await db.collection('reviewerDisplayProfiles').doc(data.uid).set({ uid: data.uid, identity_verified: true, updated_at: serverTimestamp() }, { merge: true });
    return { confirmed: true, level: await redeemInvite({ db, auth, uid: data.uid, serverTimestamp }) };
  }
  if (data.action === 'release') {
    // Marks an invitation left APPLYING by a crashed worker as FAILED. It never changes access: the
    // administrator checks the account's actual role, then dismisses the failed invitation.
    const ref = db.collection('accessInvites').doc(inviteId(data.email));
    await db.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data();
      if (current?.status !== 'APPLYING') fail('not-found', 'That invitation is not applying.');
      if (!stuck(current, now())) fail('failed-precondition', 'This invitation may still be applying. Try again in 10 minutes.');
      tx.update(ref, { status: 'FAILED', failure_code: 'timed-out', released_by: uid, operation_id: null, updated_at: serverTimestamp() });
      tx.create(db.collection('identityAudit').doc(), {
        event: 'INVITE_MARKED_FAILED', actor_uid: uid, target_uid: current.target_uid ?? null, reason: 'Applying for more than 10 minutes.', occurred_at: serverTimestamp(),
      });
    });
    return { released: true };
  }
  if (data.action === 'cancel') {
    const ref = db.collection('accessInvites').doc(inviteId(data.email));
    await db.runTransaction(async (tx) => {
      const status = (await tx.get(ref)).data()?.status;
      if (status === 'APPLYING') fail('failed-precondition', 'This invitation is applying. Check the account role before further changes.');
      if (!['PENDING', 'FAILED'].includes(status)) fail('not-found', 'That invitation is no longer waiting.');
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
  const ref = db.collection('accessInvites').doc(inviteId(email));
  const invitationId = randomUUID();
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (current?.status === 'APPLYING') fail('failed-precondition', 'This invitation is applying. Check the account role before further changes.');
    if (current?.status === 'FAILED') fail('failed-precondition', 'Check the actual account role and dismiss the failed invitation before retrying.');
    tx.set(ref, {
      email, level: data.level, status: 'PENDING', invitation_id: invitationId, created_by: uid,
      created_at: serverTimestamp(), updated_at: serverTimestamp(),
    });
  });
  if (existing?.emailVerified && (await db.collection('users').doc(existing.uid).get()).get('role')) {
    const applied = await redeemInvite({ db, auth, uid: existing.uid, serverTimestamp, expectedInviteId: invitationId });
    return { applied: Boolean(applied), ...(applied ? { uid: existing.uid, level: applied } : {}) };
  }
  return { applied: false };
}
