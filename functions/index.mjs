import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, GeoPoint, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { DisplayNameError, updateOwnDisplayName } from '../profile/display_name.mjs';
import { proposeCoordinates, decideCoordinates, lookupGeography } from '../profile/coordinate_proposals.mjs';
import { AccessError, initializeMembership, requestReviewerAccess, decideReviewerAccess } from '../profile/access.mjs';
import { managePeople, redeemInvite } from '../profile/people.mjs';
import { postSubmissionMessage } from '../profile/discussion.mjs';
import { collectorWorkspace as workspace } from '../profile/collector.mjs';
import { runWorkbookImport } from '../profile/workbook_import.mjs';
import { AccountDeletionError, deleteOwnAccount } from '../profile/account_deletion.mjs';
import { publishApprovedSubmission, shouldHandleApprovalEvent } from '../publication/orchestrator.mjs';
import { runValidationForSubmission } from '../validation/orchestrator.mjs';

initializeApp();

const CLAIMABLE = new Set(['SUBMITTED', 'RESUBMITTED']);
const ENABLE_ARCGIS_PUBLICATION_FUNCTION = defineBoolean('ENABLE_ARCGIS_PUBLICATION_FUNCTION', {
  default: false,
  description: 'Explicit deployment gate for the approved-only ArcGIS publisher. Keep false until ArcGIS provisioning and verification pass.',
});
const ARCGIS_PUBLICATION_FEATURE_SERVICE_URL = defineString('ARCGIS_PUBLICATION_FEATURE_SERVICE_URL', {
  default: '',
  description: 'Approved-authoritative ArcGIS FeatureServer URL; never point this at the private QC staging service.',
});
const ARCGIS_PORTAL_URL = defineString('ARCGIS_PORTAL_URL', {
  default: 'https://www.arcgis.com',
  description: 'ArcGIS Online/Enterprise portal base URL used for OAuth app authentication.',
});
// The publisher is registered only when both values are set (see publisherConfigured). An
// `omit` CEL expression comparing the URL param fails in the Firebase CLI ("Illegal type coercion
// of param ... to type boolean"), so registration itself is the gate.
void ENABLE_ARCGIS_PUBLICATION_FUNCTION;
// Firebase resolves every declared secret in a codebase before applying --only or
// omit. Do not declare the publisher's secrets in a disabled deployment.
const publisherConfigured = process.env.FUNCTIONS_EMULATOR !== 'true'
  && !process.env.FIRESTORE_EMULATOR_HOST
  && process.env.ENABLE_ARCGIS_PUBLICATION_FUNCTION === 'true'
  && Boolean(process.env.ARCGIS_PUBLICATION_FEATURE_SERVICE_URL);
const ARCGIS_OAUTH_CLIENT_ID = publisherConfigured ? defineSecret('ARCGIS_OAUTH_CLIENT_ID') : null;
const ARCGIS_OAUTH_CLIENT_SECRET = publisherConfigured ? defineSecret('ARCGIS_OAUTH_CLIENT_SECRET') : null;

// A brief outage must not leave a submission waiting forever, so a failed check is tried again. It stops after
// an hour: by then the cause is not brief, the record is back in its submitted state and the log says so.
const VALIDATION_RETRY_MS = 60 * 60 * 1000;
export function validationExpired(eventTime, now = Date.now()) {
  const started = Date.parse(eventTime ?? '');
  return Number.isFinite(started) && now - started > VALIDATION_RETRY_MS;
}

export async function handleSubmissionStatusChange({ before, after, submissionId, db = getFirestore() }) {
  if (!after || !submissionId) return { skipped: 'missing-event-data' };
  if (!CLAIMABLE.has(after.status) || before?.status === after.status) return { skipped: 'not-newly-submitted' };
  // After a failure the server itself puts the record back to submitted. That is not a new submission: without
  // this line a lasting fault would start the check again, without end. The function's own retry handles it.
  if (before?.status === 'VALIDATING') return { skipped: 'released-after-failure' };

  try {
    return await runValidationForSubmission({ db, Timestamp, submissionId });
  } catch (error) {
    if (String(error?.message).includes('is not claimable')) {
      return { skipped: 'already-claimed' };
    }
    throw error;
  }
}

export async function handleApprovedSubmission({ before, after, submissionId, db = getFirestore(), arcgisConfig }) {
  if (!after || !submissionId) return { skipped: 'missing-event-data' };
  if (!shouldHandleApprovalEvent(before, after)) return { skipped: 'not-newly-approved' };

  const approvedRevisionId = after.reviewed_revision_id ?? after.current_revision_id;
  return publishApprovedSubmission({
    db,
    Timestamp,
    submissionId,
    approvedRevisionId,
    arcgisConfig,
  });
}

export async function handleDisplayNameUpdate({ auth, data, db = getFirestore(), adminAuth = getAuth() }) {
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to update your name.');
  try {
    return await updateOwnDisplayName({
      db,
      auth: adminAuth,
      uid: auth.uid,
      data,
      serverTimestamp: () => FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof DisplayNameError) throw new HttpsError(error.code, error.message);
    throw error;
  }
}

// The only client-callable profile write: a signed-in person may change their own display name.
// Role, active state and every scientific record stay server-owned (see profile/display_name.mjs).
export const updateMyDisplayName = onCall(
  { region: 'us-east4', maxInstances: 5, timeoutSeconds: 30 },
  async (request) => handleDisplayNameUpdate({ auth: request.auth, data: request.data }),
);

// Membership changes always recheck revocation and current Auth state. A caller cannot
// supply another UID or a role through a registration/access-request payload.
function membershipCallable(operation, options = {}) {
  return onCall({ region: 'us-east4', maxInstances: 5, timeoutSeconds: 60, ...options }, async request => {
    if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
    const bearer = /^Bearer\s+(.+)$/i.exec(request.rawRequest.headers.authorization ?? '');
    if (!bearer) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
    // Only the caller's own token problems mean "sign in again"; errors about other accounts
    // (for example a missing target) are reported by the operation itself.
    let token;
    try {
      token = await getAuth().verifyIdToken(bearer[1], true);
    } catch {
      throw new HttpsError('unauthenticated', 'Sign in again to continue.');
    }
    if (token.uid !== request.auth.uid) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
    try {
      return await operation({
        db: getFirestore(), auth: getAuth(), uid: token.uid, data: request.data,
        serverTimestamp: () => FieldValue.serverTimestamp(),
      });
    } catch (error) {
      if (error instanceof AccessError || error instanceof DisplayNameError) throw new HttpsError(error.code, error.message);
      if (error instanceof HttpsError) throw error;
      logger.error('Membership operation failed', { operation: operation.name, code: error.code ?? 'unknown' });
      throw new HttpsError('internal', 'The account change could not be completed. Please try again.');
    }
  });
}

export const collectorWorkspace = membershipCallable(workspace, { timeoutSeconds: 180, memory: '1GiB', maxInstances: 3 });
// Saving a verified profile also accepts a waiting invitation. A failed invitation never blocks the profile.
export const initializeMyAccount = membershipCallable(async function initializeMyAccount(input) {
  const profile = await initializeMembership(input);
  try {
    return { ...profile, level: await redeemInvite(input) };
  } catch (error) {
    logger.warn('Invitation not applied', { code: error.code ?? 'unknown' });
    return { ...profile, level: null };
  }
});
export const managePeopleAccess = membershipCallable(managePeople);
export const requestMyReviewerAccess = membershipCallable(requestReviewerAccess);
export const decideReviewerMembership = membershipCallable(decideReviewerAccess);

export const proposeSiteCoordinates = membershipCallable(proposeCoordinates);
export const decideSiteCoordinates = membershipCallable(decideCoordinates);
export const lookupSiteGeography = membershipCallable(lookupGeography);
export const sendSubmissionMessage = membershipCallable(postSubmissionMessage);

// Spreadsheet upload from the review console (profile/workbook_import.mjs). Inspect and check write
// nothing; apply re-checks every row on the server and writes only when all of them pass.
export const importWorkbook = onCall({ region: 'us-east4', maxInstances: 2, timeoutSeconds: 540, memory: '1GiB' }, async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  const bearer = /^Bearer\s+(.+)$/i.exec(request.rawRequest.headers.authorization ?? '');
  if (!bearer) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
  let token;
  try { token = await getAuth().verifyIdToken(bearer[1], true); } catch { throw new HttpsError('unauthenticated', 'Sign in again to continue.'); }
  if (token.uid !== request.auth.uid) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
  try {
    return await runWorkbookImport({
      db: getFirestore(), auth: getAuth(), uid: token.uid, data: request.data, Timestamp, GeoPoint, runValidationForSubmission,
    });
  } catch (error) {
    if (error instanceof AccessError) throw new HttpsError(error.code, error.message);
    if (error instanceof HttpsError) throw error;
    logger.error('Workbook import failed', { mode: request.data?.mode ?? null, message: String(error?.message ?? error).slice(0, 300) });
    throw new HttpsError('internal', 'The import could not be completed. Nothing partial is reported as done; check the batch in All history.');
  }
});

// Self-service account deletion: the UID and role come only from a freshly verified, non-revoked
// ID token. Submitted science is retained with personal attribution removed (profile/account_deletion.mjs).
// The project's default Storage bucket, or null where none is configured (no draft files to remove).
function defaultBucket() {
  try {
    return getStorage().bucket();
  } catch {
    return null;
  }
}

export const deleteMyAccount = onCall({ region: 'us-east4', maxInstances: 5, timeoutSeconds: 300 }, async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to delete your account.');
  const bearer = /^Bearer\s+(.+)$/i.exec(request.rawRequest.headers.authorization ?? '');
  if (!bearer) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
  let token;
  try {
    token = await getAuth().verifyIdToken(bearer[1], true);
  } catch {
    throw new HttpsError('unauthenticated', 'Sign in again to continue.');
  }
  if (token.uid !== request.auth.uid) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
  try {
    return await deleteOwnAccount({
      db: getFirestore(), auth: getAuth(), uid: token.uid, role: token.role ?? null, data: request.data,
      serverTimestamp: () => FieldValue.serverTimestamp(), bucket: defaultBucket(),
    });
  } catch (error) {
    if (error instanceof AccountDeletionError) throw new HttpsError(error.code, error.message);
    logger.error('Account deletion failed', { code: error.code ?? 'unknown' });
    throw new HttpsError('internal', 'Your account could not be deleted. Please try again.');
  }
});

export const validateSubmittedObservation = onDocumentUpdated(
  {
    document: 'submissions/{submissionId}',
    region: 'us-east4',
    timeoutSeconds: 120,
    memory: '512MiB',
    maxInstances: 10,
    retry: true,
  },
  async (event) => {
    const submissionId = event.params.submissionId;
    if (validationExpired(event.time)) {
      logger.error('Observation validation gave up after an hour of retries', { submissionId });
      return { skipped: 'retry-window-passed' };
    }
    const result = await handleSubmissionStatusChange({
      before: event.data?.before.data(),
      after: event.data?.after.data(),
      submissionId,
    });
    logger.info('Observation validation trigger completed', {
      submissionId,
      finalStatus: result?.final_status ?? null,
      skipped: result?.skipped ?? null,
    });
    return result;
  },
);

export const publishApprovedObservation = publisherConfigured ? onDocumentUpdated(
  {
    document: 'submissions/{submissionId}',
    region: 'us-east4',
    timeoutSeconds: 180,
    memory: '512MiB',
    maxInstances: 5,
    retry: true,
    secrets: [ARCGIS_OAUTH_CLIENT_ID, ARCGIS_OAUTH_CLIENT_SECRET],
  },
  async (event) => {
    const submissionId = event.params.submissionId;
    const before = event.data?.before.data();
    const after = event.data?.after.data();

    // Do not resolve secret/config values for the many unrelated submission updates
    // that necessarily hit this document-level Firestore trigger.
    if (!shouldHandleApprovalEvent(before, after)) {
      return { skipped: 'not-newly-approved' };
    }

    const result = await handleApprovedSubmission({
      before,
      after,
      submissionId,
      arcgisConfig: {
        featureServiceUrl: ARCGIS_PUBLICATION_FEATURE_SERVICE_URL.value(),
        portalUrl: ARCGIS_PORTAL_URL.value(),
        clientId: ARCGIS_OAUTH_CLIENT_ID.value(),
        clientSecret: ARCGIS_OAUTH_CLIENT_SECRET.value(),
      },
    });
    logger.info('Approved ArcGIS publication trigger completed', {
      submissionId,
      revisionId: after?.reviewed_revision_id ?? after?.current_revision_id ?? null,
      status: result?.status ?? null,
      skipped: result?.skipped ?? null,
      idempotent: result?.idempotent ?? null,
    });
    return result;
  },
) : undefined;
