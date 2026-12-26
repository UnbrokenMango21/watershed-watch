// Self-service account deletion (App Store Review Guideline 5.1.1(v)).
//
// Policy decided by the project owner on 2026-11-28: submitted science stays, the person does not.
// - Only purely personal phone drafts are deleted with their subcollections: status DRAFT, never
//   saved on the web (no desktop lock, no web_owned marker, no web app version), not staged from a
//   spreadsheet (no import source or batch) and edited by nobody else (science_editors empty or only
//   the owner). Shared lab work is never deleted: a draft the lab saved, imported or added results
//   to, or matched a laboratory sample to, is kept, with the same attribution redaction and an audit entry as a submitted record.
//   Keeping and redacting is the safe default; reassigning such drafts to a lab owner instead is a
//   decision left to the project owner (see docs/DELIVERY.md, 2026-12-18).
// - Submitted records keep every measurement, timestamp, location and validation/review result.
//   Only personal attribution is redacted: `data_collected_by` becomes "Former volunteer" and
//   `collector_organization` is cleared on each revision and in the lab's draft before-images;
//   every discussion message the person sent, on any visit, keeps its text but loses the sender's
//   name, and their site coordinate proposals lose the proposer's name. Storage files of a deleted
//   personal draft are removed with it. `collector_user_id` stays as an opaque link that
//   no longer resolves to a person once the Auth account is gone.
// - Every redaction leaves a server-authored audit entry on the submission.
// - Email invitations addressed to the person are deleted, because each one stores that address.
// - The profile, reviewer display profile, reviewer access request and Firebase Auth account
//   are deleted last, so a failure part-way leaves a signed-in account that can retry.
// - Administrators cannot delete themselves here: another administrator must change their role
//   first, so the project can never lose its last administrator by accident.

import { inviteId } from './people.mjs';

export const REDACTED_COLLECTOR = 'Former volunteer';
export const CONFIRMATION = 'DELETE';

export class AccountDeletionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AccountDeletionError';
    this.code = code;
  }
}

const fail = (code, message) => { throw new AccountDeletionError(code, message); };

export function parseDeletionRequest(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid-argument', 'Request must be an object.');
  const extra = Object.keys(data).filter((key) => key !== 'confirm');
  if (extra.length) fail('invalid-argument', `Unsupported field(s): ${extra.join(', ')}.`);
  if (data.confirm !== CONFIRMATION) fail('failed-precondition', 'Confirm account deletion to continue.');
}

/** A draft only the deleted person ever wrote, from a phone. Anything else is shared lab work. */
export function personalPhoneDraft(submission, uid) {
  const editors = Array.isArray(submission.science_editors) ? submission.science_editors : [];
  return submission.status === 'DRAFT'
    && submission.collector_user_id === uid
    && !submission.desktop_revision_id
    && submission.web_owned !== true
    && !String(submission.mobile_app_version ?? '').startsWith('collector-web-')
    && !submission.import_source
    && !submission.import_batch_id
    && editors.every((editor) => editor === uid);
}

async function commitInChunks(db, writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const write of writes.slice(i, i + 400)) write(batch);
    await batch.commit();
  }
}

async function redactSubmission({ db, submission, uid, serverTimestamp, keptDraft = false }) {
  const revisions = await submission.ref.collection('revisions').get();
  const messages = await submission.ref.collection('messages').where('sender_uid', '==', uid).get();
  // Older desk saves kept attribution in their private before-images, also on visits submitted
  // since; remove it there too.
  const history = await submission.ref.collection('draftHistory').get();
  const writes = [];
  for (const revision of revisions.docs) {
    writes.push((batch) => batch.update(revision.ref, {
      data_collected_by: REDACTED_COLLECTOR,
      collector_organization: null,
      privacy_redacted_at: serverTimestamp(),
    }));
  }
  for (const message of messages.docs) {
    writes.push((batch) => batch.update(message.ref, { sender_display_name: REDACTED_COLLECTOR, privacy_redacted_at: serverTimestamp() }));
  }
  for (const entry of history.docs) {
    const before = entry.get('revision');
    if (before && (before.data_collected_by != null || before.collector_organization != null))
      writes.push((batch) => batch.update(entry.ref, { 'revision.data_collected_by': REDACTED_COLLECTOR, 'revision.collector_organization': null }));
  }
  writes.push((batch) => batch.set(submission.ref.collection('audit').doc(), {
    action: 'PRIVACY_REDACTION',
    actor: 'system',
    reason: keptDraft
      ? 'Collector deleted their account; personal attribution removed, shared lab draft kept.'
      : 'Collector deleted their account; personal attribution removed, science retained.',
    revisions_redacted: revisions.size,
    messages_redacted: messages.size,
    created_at: serverTimestamp(),
  }));
  await commitInChunks(db, writes);
  return { revisions: revisions.size, messages: messages.size };
}

// Messages the person sent on visits they did not collect (a lab member's question, a reviewer's
// decision note) keep their text and lose the sender's name. Own visits were handled above.
async function redactMessagesElsewhere({ db, uid, serverTimestamp }) {
  const writes = [];
  for (const group of ['messages', 'internalNotes']) {
    const sent = await db.collectionGroup(group).where('sender_uid', '==', uid).get();
    for (const message of sent.docs) {
      const visit = message.ref.parent.parent;
      if (visit?.parent?.id !== 'submissions') continue;
      if (message.get('sender_display_name') === REDACTED_COLLECTOR) continue;
      writes.push((batch) => batch.update(message.ref, { sender_display_name: REDACTED_COLLECTOR, privacy_redacted_at: serverTimestamp() }));
    }
  }
  await commitInChunks(db, writes);
  return writes.length;
}

// Site coordinate proposals keep the proposal and its decision; only the proposer's name goes.
async function redactProposals({ db, uid, serverTimestamp }) {
  const proposals = await db.collection('siteCoordinateProposals').where('submitted_by_uid', '==', uid).get();
  const writes = proposals.docs
    .filter((proposal) => proposal.get('submitted_by_display_name') != null)
    .map((proposal) => (batch) => batch.update(proposal.ref, { submitted_by_display_name: null, privacy_redacted_at: serverTimestamp() }));
  await commitInChunks(db, writes);
  return writes.length;
}

async function deleteDraftFiles(bucket, prefix) {
  if (!bucket) return;
  try {
    await bucket.deleteFiles({ prefix });
  } catch (error) {
    // A project without a default Storage bucket has no draft files to remove.
    if (error?.code !== 404) throw error;
  }
}

// An administrator's email invitation holds the person's address. It goes with the account: the one kept
// under their verified address and any this account redeemed. An unverified address proves nothing, so
// it never removes an invitation that may belong to someone else. The role history (identityAudit) stays,
// with the opaque account ID and no address.
export async function deleteOwnInvitations({ db, auth, uid }) {
  const invites = db.collection('accessInvites');
  const redeemed = await invites.where('target_uid', '==', uid).get();
  const refs = new Map(redeemed.docs.map((invite) => [invite.ref.path, invite.ref]));
  const account = auth ? await auth.getUser(uid).catch((error) => {
    if (error?.code === 'auth/user-not-found') return null; // A retry after the sign-in was removed.
    throw error;
  }) : null;
  if (account?.email && account.emailVerified === true) {
    const own = invites.doc(inviteId(account.email));
    refs.set(own.path, own);
  }
  await commitInChunks(db, [...refs.values()].map((ref) => (batch) => batch.delete(ref)));
}

/**
 * Deletes the caller's own account. `uid` and `role` must come from a verified ID token,
 * never from the request body.
 */
export async function deleteOwnAccount({ db, auth, uid, role, data, serverTimestamp, bucket = null }) {
  if (typeof uid !== 'string' || !uid) fail('unauthenticated', 'Sign in to delete your account.');
  parseDeletionRequest(data);
  if (role === 'ADMIN') {
    fail('failed-precondition', 'Administrator accounts cannot be deleted from the app. Ask another administrator to change your role first.');
  }

  const owned = await db.collection('submissions').where('collector_user_id', '==', uid).get();
  let draftsDeleted = 0, submissionsRedacted = 0;
  for (const submission of owned.docs) {
    // A bottle in the lab makes the visit lab work: its results would lose the place and date they belong to.
    const sampled = !(await db.collection('labSamples').where('submission_id', '==', submission.id).limit(1).get()).empty;
    if (!sampled && personalPhoneDraft(submission.data(), uid)) {
      // Photos and recordings of a personal draft live under the person's own Storage folder.
      await deleteDraftFiles(bucket, `users/${uid}/submissions/${submission.id}/`);
      await db.recursiveDelete(submission.ref);
      draftsDeleted += 1;
    } else {
      await redactSubmission({ db, submission, uid, serverTimestamp, keptDraft: submission.get('status') === 'DRAFT' });
      submissionsRedacted += 1;
    }
  }
  await redactMessagesElsewhere({ db, uid, serverTimestamp });
  await redactProposals({ db, uid, serverTimestamp });
  await deleteOwnInvitations({ db, auth, uid });

  for (const path of [['users', uid], ['reviewerDisplayProfiles', uid], ['reviewerAccessRequests', uid]]) {
    await db.recursiveDelete(db.collection(path[0]).doc(path[1]));
  }
  if (auth) {
    try {
      await auth.deleteUser(uid);
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
    }
  }
  return { deleted: true, draftsDeleted, submissionsRedacted };
}
