// Shared backup and restore verification logic for PA Watershed Watch.
//
// Everything here is read-only against Firestore and Auth. The pure functions
// (normalize, buildManifest, checkIntegrity, compareManifests) take plain
// snapshots so they can be unit tested without an emulator.
//
// A manifest records, for one moment in time:
//   - document counts per collection pattern (submissions/*/revisions, ...)
//   - a SHA-256 digest of every document
//   - a SHA-256 hash of every submitted revision together with its measurements
//   - a digest of every Auth user (no emails or names are stored in the manifest)
//   - the structural integrity findings at capture time
// It never stores field values, so it can sit beside a backup without copying
// scientific data or personal details into a second place.

import { createHash } from 'node:crypto';
import { assertIndependentReviewer } from '../../publication/transform.mjs';

export const MANIFEST_FORMAT = 'pa-watershed-watch-backup-manifest/1';

/** Refuse anything except a demo-* project on the local emulators. */
export function assertEmulatorOnly(projectId, env = process.env) {
  if (!/^demo-[a-z0-9-]+$/.test(projectId ?? '')) {
    throw new Error(`Refusing project '${projectId}'. Backup drills run only on demo-* emulator projects.`);
  }
  if (!env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('Refusing to run without FIRESTORE_EMULATOR_HOST. Start the Firebase emulators first.');
  }
  for (const key of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
    const host = env[key];
    if (host && !/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?$/.test(host)) {
      throw new Error(`Refusing ${key}='${host}'. Only a local emulator host is allowed.`);
    }
  }
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * Convert Firestore values to stable tagged JSON. Works on admin SDK values
 * (Timestamp, GeoPoint, DocumentReference, Buffer/Uint8Array) and on the
 * tagged form itself, so normalize(normalize(x)) === normalize(x).
 */
export function normalize(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return { __nan: true };
    if (!Number.isFinite(value)) return { __inf: value > 0 ? 1 : -1 };
    if (Object.is(value, -0)) return 0;
    return value;
  }
  if (typeof value !== 'object') return value;
  if (value instanceof Uint8Array) return { __bytes: Buffer.from(value).toString('base64') };
  const ctor = value.constructor?.name;
  if (ctor === 'Timestamp' && typeof value.seconds === 'number') {
    return { __ts: [value.seconds, value.nanoseconds] };
  }
  if (ctor === 'GeoPoint' && typeof value.latitude === 'number') {
    return { __geo: [value.latitude, value.longitude] };
  }
  if (ctor === 'DocumentReference' && typeof value.path === 'string') return { __ref: value.path };
  if (value instanceof Date) return { __date: value.toISOString() };
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) continue;
    out[key] = normalize(value[key]);
  }
  return out;
}

export const digest = (value) => sha256(JSON.stringify(normalize(value)));

/** submissions/abc/revisions/r1/measurements -> submissions/*\/revisions/*\/measurements */
export function collectionPattern(docPath) {
  const parts = docPath.split('/');
  const pattern = [];
  for (let i = 0; i < parts.length - 1; i += 2) pattern.push(parts[i]);
  return pattern.join('/*/');
}

/**
 * Read every document in the database, including documents that live under a
 * parent that does not exist (listDocuments returns those parents too). Returns
 * { docs: Map<path, normalizedData>, missingParents: Set<path> }.
 */
export async function readFirestore(db) {
  const docs = new Map();
  const missingParents = new Set();
  async function walkCollection(collectionRef) {
    const refs = await collectionRef.listDocuments();
    for (let i = 0; i < refs.length; i += 200) {
      const chunk = refs.slice(i, i + 200);
      const snaps = chunk.length ? await collectionRef.firestore.getAll(...chunk) : [];
      for (const snap of snaps) {
        if (snap.exists) docs.set(snap.ref.path, normalize(snap.data()));
        else missingParents.add(snap.ref.path);
        for (const sub of await snap.ref.listCollections()) await walkCollection(sub);
      }
    }
  }
  for (const top of await db.listCollections()) await walkCollection(top);
  return { docs, missingParents };
}

/** Read every Auth user as a digest. Emails and names never leave this function. */
export async function readAuthUsers(auth) {
  const users = new Map();
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const u of page.users) {
      users.set(u.uid, digest({
        uid: u.uid,
        email: u.email ?? null,
        emailVerified: u.emailVerified,
        disabled: u.disabled,
        displayName: u.displayName ?? null,
        customClaims: u.customClaims ?? null,
        providers: (u.providerData ?? []).map((p) => p.providerId).sort(),
        passwordHash: u.passwordHash ?? null,
      }));
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

function childrenOf(docs, parentPath, collection) {
  const prefix = `${parentPath}/${collection}/`;
  const out = [];
  for (const [path, data] of docs) {
    if (path.startsWith(prefix) && !path.slice(prefix.length).includes('/')) out.push([path, data]);
  }
  return out;
}

function tsSeconds(value) {
  return value && typeof value === 'object' && Array.isArray(value.__ts) ? value.__ts[0] + value.__ts[1] / 1e9 : null;
}

/** Hash of one revision and all its measurements, as stored. */
export function revisionHash(docs, revisionPath) {
  const revision = docs.get(revisionPath);
  const measurements = childrenOf(docs, revisionPath, 'measurements')
    .map(([path, data]) => [path.split('/').pop(), data])
    .sort(([a], [b]) => a.localeCompare(b));
  return digest({ revision, measurements });
}

// Fields that account deletion (profile/account_deletion.mjs) rewrites on every revision of the
// person's visits: the attribution goes, the science stays.
export const REDACTION_FIELDS = ['data_collected_by', 'collector_organization', 'privacy_redacted_at'];

/** Hash of one revision and its measurements without the attribution fields account deletion redacts. */
export function scienceHash(docs, revisionPath) {
  const revision = { ...docs.get(revisionPath) };
  for (const field of REDACTION_FIELDS) delete revision[field];
  const measurements = childrenOf(docs, revisionPath, 'measurements')
    .map(([path, data]) => [path.split('/').pop(), data])
    .sort(([a], [b]) => a.localeCompare(b));
  return digest({ revision, measurements });
}

const REVIEW_AUDIT_PREFIX = { APPROVE: 'review', NEEDS_CORRECTION: 'review', REJECT: 'review' };
const PUBLICATION_STATES = new Set(['PUBLISHING', 'PUBLISH_FAILED', 'PUBLISHED']);

/**
 * Structural checks that hold for any healthy copy, with or without a
 * baseline. Returns a list of { code, path, detail } findings.
 */
export function checkIntegrity({ docs, missingParents = new Set() }) {
  const findings = [];
  const add = (code, path, detail) => findings.push({ code, path, detail });

  // Orphans: any document under submissions/{id}/... whose ancestor document is missing.
  for (const path of docs.keys()) {
    const parts = path.split('/');
    for (let depth = 2; depth < parts.length - 1; depth += 2) {
      const ancestor = parts.slice(0, depth).join('/');
      if (!docs.has(ancestor)) {
        const kind = parts[parts.length - 2];
        add(kind === 'measurements' ? 'ORPHAN_MEASUREMENT' : 'ORPHAN_DOCUMENT', path, `missing parent ${ancestor}`);
        break;
      }
    }
  }
  // A missing document that still has children is reported above through each child.
  for (const path of missingParents) {
    if (collectionPattern(path) === 'submissions/*/revisions') add('REVISION_DOCUMENT_MISSING', path, 'children exist without the revision');
  }

  for (const [subPath, sub] of docs) {
    if (collectionPattern(subPath) !== 'submissions') continue;
    const submissionId = subPath.split('/')[1];
    if (sub.submission_id !== submissionId) add('SUBMISSION_ID_MISMATCH', subPath, `submission_id is ${sub.submission_id}`);

    const revisions = childrenOf(docs, subPath, 'revisions').map(([path, data]) => ({ path, data, id: path.split('/').pop() }));
    const byId = new Map(revisions.map((r) => [r.id, r]));

    // Chain: submitted revisions are numbered 1..N with no gaps or duplicates. Drafts are not part of
    // the chain: a collector may leave more than one N+1 correction draft (a reinstall, a second
    // phone), and an older one stays on record beside the revision that was submitted instead.
    const submittedNumbers = revisions.filter((r) => r.data.revision_status === 'SUBMITTED').map((r) => r.data.revision_no).sort((a, b) => a - b);
    const submittedSet = new Set(submittedNumbers);
    const newestSubmitted = submittedNumbers.length ? submittedNumbers[submittedNumbers.length - 1] : 0;
    if (submittedNumbers.some((n, i) => n !== i + 1)) {
      add('REVISION_CHAIN_BROKEN', subPath, `submitted revision numbers are ${submittedNumbers.join(',')}, expected 1..${submittedNumbers.length}`);
    }

    for (const r of revisions) {
      if (r.data.revision_id !== r.id) add('REVISION_ID_MISMATCH', r.path, `revision_id is ${r.data.revision_id}`);
      if (r.data.submission_id !== submissionId) add('REVISION_PARENT_MISMATCH', r.path, `submission_id is ${r.data.submission_id}`);
      if (r.data.site_id !== sub.site_id || r.data.event_id !== sub.event_id) {
        add('REVISION_IDENTITY_MISMATCH', r.path, 'site_id or event_id differs from the visit');
      }
      const no = r.data.revision_no;
      if (r.data.revision_status === 'DRAFT') {
        // A draft is either the open N+1 or a draft left beside the submitted revision of its number.
        // A draft below the newest submitted revision with no submitted revision of its own number
        // means a submitted revision lost its status.
        if (no > newestSubmitted + 1) add('DRAFT_REVISION_OUT_OF_CHAIN', r.path, `draft revision ${no} after submitted revision ${newestSubmitted}`);
        else if (no <= newestSubmitted && !submittedSet.has(no)) add('EARLIER_REVISION_NOT_SUBMITTED', r.path, `revision ${no} is DRAFT and no revision ${no} was submitted`);
      } else if (r.data.revision_status !== 'SUBMITTED') {
        add('REVISION_STATUS_UNKNOWN', r.path, `revision ${no} is ${r.data.revision_status}`);
      }
      // The lab marks the other open drafts as replaced by the one it works in (profile/collector.mjs).
      // A superseded draft is kept on record, so it is not an orphan, but its link must hold.
      if (r.data.superseded_by != null) {
        const target = byId.get(r.data.superseded_by);
        if (r.data.revision_status !== 'DRAFT') add('SUPERSEDED_REVISION_NOT_DRAFT', r.path, `revision ${no} is ${r.data.revision_status} and marked superseded`);
        if (!target) add('SUPERSEDED_BY_MISSING', r.path, `superseded_by ${r.data.superseded_by} not found`);
        else if (target.id === r.id || target.data.revision_no !== no) add('SUPERSEDED_BY_MISMATCH', r.path, `superseded_by ${target.id} is revision ${target.data.revision_no}`);
      }
      for (const [mPath, m] of childrenOf(docs, r.path, 'measurements')) {
        if (m.measurement_id !== mPath.split('/').pop()) add('MEASUREMENT_ID_MISMATCH', mPath, `measurement_id is ${m.measurement_id}`);
        if (typeof m.value !== 'number') add('MEASUREMENT_VALUE_NOT_NUMBER', mPath, 'value is not a number');
      }
    }

    const current = byId.get(sub.current_revision_id);
    if (sub.status !== 'DRAFT' || revisions.length) {
      if (!current) add('CURRENT_REVISION_MISSING', subPath, `current_revision_id ${sub.current_revision_id} not found`);
      else if (current.data.revision_no !== sub.current_revision_no) {
        add('CURRENT_REVISION_NUMBER_MISMATCH', subPath, `current_revision_no ${sub.current_revision_no}, revision says ${current.data.revision_no}`);
      }
    }
    // Past DRAFT, the visit points at a submitted revision (an older phone build that submits in two
    // steps can leave this for a moment between its two writes).
    if (sub.status !== 'DRAFT' && current && current.data.revision_status !== 'SUBMITTED') {
      add('CURRENT_REVISION_NOT_SUBMITTED', subPath, `status ${sub.status}, current revision ${current.data.revision_no} is ${current.data.revision_status}`);
    }
    if (sub.desktop_revision_id && !byId.has(sub.desktop_revision_id)) {
      add('DESKTOP_REVISION_MISSING', subPath, `desktop_revision_id ${sub.desktop_revision_id} not found`);
    }
    // When the lab saves on the desk, every other open draft of the same number is marked superseded
    // in the same transaction, so the lab and the sheet always open one draft.
    const desk = sub.desktop_revision_id ? byId.get(sub.desktop_revision_id) : null;
    if (desk && desk.data.revision_status === 'DRAFT') {
      for (const r of revisions) {
        if (r.id !== desk.id && r.data.revision_status === 'DRAFT' && r.data.revision_no === desk.data.revision_no && r.data.superseded_by == null) {
          add('DESK_DRAFT_SIBLING_NOT_SUPERSEDED', r.path, `open beside the lab draft ${desk.id}`);
        }
      }
    }

    // Approval link: a recorded decision points at a real revision and has its audit event.
    if (sub.review_decision) {
      const reviewed = sub.reviewed_revision_id;
      if (!byId.has(reviewed)) add('REVIEWED_REVISION_MISSING', subPath, `reviewed_revision_id ${reviewed} not found`);
      else if (byId.get(reviewed).data.revision_status !== 'SUBMITTED') add('REVIEWED_REVISION_NOT_SUBMITTED', subPath, reviewed);
      const auditPath = `${subPath}/audit/${REVIEW_AUDIT_PREFIX[sub.review_decision] ?? 'review'}-${reviewed}-${sub.review_decision}`;
      if (!docs.has(auditPath)) add('REVIEW_AUDIT_MISSING', subPath, `expected ${auditPath}`);
      const reviewedCollector = byId.get(reviewed)?.data.collector_user_id;
      if (sub.reviewer_user_id && (sub.reviewer_user_id === sub.collector_user_id || sub.reviewer_user_id === reviewedCollector
        || sub.science_editors?.includes(sub.reviewer_user_id))) {
        add('REVIEWER_NOT_INDEPENDENT', subPath, 'reviewer also collected or edited this visit');
      }
    }

    // Publication link: publication state needs an approval of the same revision and its job record.
    const jobs = childrenOf(docs, subPath, 'publication');
    for (const [jobPath, job] of jobs) {
      const revId = jobPath.split('/').pop();
      if (!byId.has(revId)) add('PUBLICATION_REVISION_MISSING', jobPath, `revision ${revId} not found`);
      if (job.revision_id !== revId) add('PUBLICATION_ID_MISMATCH', jobPath, `revision_id is ${job.revision_id}`);
    }
    if (PUBLICATION_STATES.has(sub.status)) {
      if (sub.review_decision !== 'APPROVE' || sub.reviewed_revision_id !== sub.current_revision_id) {
        add('PUBLICATION_WITHOUT_APPROVAL', subPath, `status ${sub.status} without approval of the current revision`);
      }
      // The same rule the publisher applies before it writes anything (publication/transform.mjs):
      // a recorded reviewer who is not the collector and did not edit the visit's science.
      try {
        assertIndependentReviewer(sub, current?.data ?? null);
      } catch (error) {
        add('PUBLICATION_REVIEWER_NOT_INDEPENDENT', subPath, error.message);
      }
      const jobPath = `${subPath}/publication/${sub.current_revision_id}`;
      const job = docs.get(jobPath);
      if (!job) add('PUBLICATION_JOB_MISSING', subPath, `expected ${jobPath}`);
      else if (sub.status === 'PUBLISHED' && job.status !== 'PUBLISHED') add('PUBLICATION_STATE_MISMATCH', jobPath, `job is ${job.status}`);
      if (sub.status === 'PUBLISHED' && !docs.has(`${subPath}/audit/publish-${sub.current_revision_id}`)) {
        add('PUBLICATION_AUDIT_MISSING', subPath, `expected audit publish-${sub.current_revision_id}`);
      }
      if (sub.status === 'PUBLISHED') {
        const approved = tsSeconds(sub.reviewed_at);
        const published = tsSeconds(sub.published_at);
        if (approved != null && published != null && published < approved) add('PUBLISHED_BEFORE_APPROVAL', subPath, 'published_at precedes reviewed_at');
      }
    }
  }
  // Laboratory samples: a bottle matched to a visit needs that visit, and a reading that names a bottle
  // needs that bottle and the same visit.
  const labelled = new Set([...docs].filter(([path]) => collectionPattern(path) === 'labSampleCodes').map(([, claim]) => claim.sample_id));
  for (const [path, sample] of docs) {
    if (collectionPattern(path) === 'labSamples') {
      if (sample.submission_id && !docs.has(`submissions/${sample.submission_id}`)) add('LAB_SAMPLE_VISIT_MISSING', path, `visit ${sample.submission_id} not found`);
      if (!labelled.has(path.split('/')[1])) add('LAB_SAMPLE_LABEL_NOT_RESERVED', path, 'another bottle could take the same label');
    } else if (collectionPattern(path) === 'submissions/*/revisions/*/measurements' && sample.lab_sample_id) {
      const bottle = docs.get(`labSamples/${sample.lab_sample_id}`);
      if (!bottle) add('LAB_RESULT_SAMPLE_MISSING', path, `sample ${sample.lab_sample_id} not found`);
      else if (bottle.submission_id !== path.split('/')[1]) add('LAB_RESULT_SAMPLE_MISMATCH', path, 'the sample belongs to another visit');
    }
  }

  return findings;
}

export function buildManifest({ projectId, docs, missingParents = new Set(), authUsers = new Map(), capturedAt = new Date() }) {
  const counts = {};
  const docDigests = {};
  const revisionHashes = {};
  for (const [path, data] of [...docs].sort(([a], [b]) => a.localeCompare(b))) {
    const pattern = collectionPattern(path);
    counts[pattern] = (counts[pattern] ?? 0) + 1;
    docDigests[path] = digest(data);
    if (pattern === 'submissions/*/revisions' && data.revision_status === 'SUBMITTED') {
      revisionHashes[path] = {
        revision_no: data.revision_no,
        hash: revisionHash(docs, path),
        science_hash: scienceHash(docs, path),
        privacy_redacted: data.privacy_redacted_at != null,
      };
    }
  }
  const auth = {};
  for (const [uid, d] of [...authUsers].sort(([a], [b]) => a.localeCompare(b))) auth[uid] = d;
  return {
    format: MANIFEST_FORMAT,
    project_id: projectId,
    captured_at: capturedAt.toISOString(),
    totals: { documents: docs.size, auth_users: authUsers.size, submitted_revisions: Object.keys(revisionHashes).length },
    counts,
    doc_digests: docDigests,
    revision_hashes: revisionHashes,
    auth_users: auth,
    integrity: checkIntegrity({ docs, missingParents }),
  };
}

/**
 * Compare a restored (or current) manifest to the baseline taken at backup
 * time. Every difference is a finding. Integrity findings in the current copy
 * are findings too, unless the same finding already existed in the baseline.
 */
export function compareManifests(baseline, current) {
  if (baseline.format !== MANIFEST_FORMAT) throw new Error(`Unknown baseline format ${baseline.format}`);
  const findings = [];
  const add = (code, path, detail) => findings.push({ code, path, detail });

  const patterns = new Set([...Object.keys(baseline.counts), ...Object.keys(current.counts)]);
  for (const p of [...patterns].sort()) {
    const a = baseline.counts[p] ?? 0;
    const b = current.counts[p] ?? 0;
    if (a !== b) add('COUNT_CHANGED', p, `backup ${a}, restored ${b}`);
  }
  for (const [path, d] of Object.entries(baseline.doc_digests)) {
    if (!(path in current.doc_digests)) add('DOCUMENT_MISSING', path, 'present in backup, absent now');
    else if (current.doc_digests[path] !== d) add('DOCUMENT_CHANGED', path, 'content differs from backup');
  }
  for (const path of Object.keys(current.doc_digests)) {
    if (!(path in baseline.doc_digests)) add('DOCUMENT_ADDED', path, 'absent from backup');
  }
  for (const [path, { revision_no: n, hash }] of Object.entries(baseline.revision_hashes)) {
    const now = current.revision_hashes[path];
    if (!now) add(n === 1 ? 'REVISION_1_MISSING' : 'SUBMITTED_REVISION_MISSING', path, `revision ${n}`);
    else if (now.hash !== hash) add(n === 1 ? 'REVISION_1_HASH_CHANGED' : 'SUBMITTED_REVISION_HASH_CHANGED', path, `revision ${n} or its measurements changed`);
  }
  for (const [uid, d] of Object.entries(baseline.auth_users)) {
    if (!(uid in current.auth_users)) add('AUTH_USER_MISSING', uid, 'present in backup');
    else if (current.auth_users[uid] !== d) add('AUTH_USER_CHANGED', uid, 'account record differs');
  }
  for (const uid of Object.keys(current.auth_users)) {
    if (!(uid in baseline.auth_users)) add('AUTH_USER_ADDED', uid, 'absent from backup');
  }
  const known = new Set(baseline.integrity.map((f) => `${f.code}|${f.path}`));
  for (const f of current.integrity) if (!known.has(`${f.code}|${f.path}`)) findings.push(f);
  return findings;
}

/**
 * Point-in-time comparison between a backup and a later copy (for example the
 * live database, or a restore made from a newer snapshot). New visits, new
 * revisions, reviews and publication progress are normal growth and are not
 * findings. What must never change is any revision that was already submitted
 * at backup time, together with its measurements, and the Auth accounts that
 * existed then. Structural integrity of the later copy is checked as well.
 * A revision whose only change is the attribution redaction of an account deletion is not a finding;
 * the deleted person's Auth account is still reported as missing, because nothing in the copy proves
 * that it was deleted on purpose.
 */
export function compareImmutable(baseline, later) {
  if (baseline.format !== MANIFEST_FORMAT) throw new Error(`Unknown baseline format ${baseline.format}`);
  const findings = [];
  for (const [path, { revision_no: n, hash, science_hash: science }] of Object.entries(baseline.revision_hashes)) {
    const now = later.revision_hashes[path];
    // Account deletion after the backup redacts attribution on the person's revisions. That is
    // policy, not damage, as long as everything else in the revision and its measurements is the same.
    const redactedOnly = now && science && now.privacy_redacted === true && now.science_hash === science;
    if (!now) findings.push({ code: n === 1 ? 'REVISION_1_MISSING' : 'SUBMITTED_REVISION_MISSING', path, detail: `revision ${n} existed at backup time` });
    else if (now.hash !== hash && !redactedOnly) findings.push({ code: n === 1 ? 'REVISION_1_HASH_CHANGED' : 'SUBMITTED_REVISION_HASH_CHANGED', path, detail: `revision ${n} or its measurements changed after the backup` });
  }
  for (const uid of Object.keys(baseline.auth_users)) {
    if (!(uid in later.auth_users)) findings.push({ code: 'AUTH_USER_MISSING', path: uid, detail: 'existed at backup time' });
  }
  const known = new Set(baseline.integrity.map((f) => `${f.code}|${f.path}`));
  for (const f of later.integrity) if (!known.has(`${f.code}|${f.path}`)) findings.push(f);
  return findings;
}

export function formatFindings(findings, limit = 50) {
  if (!findings.length) return '  none';
  const lines = findings.slice(0, limit).map((f) => `  ${f.code}  ${f.path}  (${f.detail})`);
  if (findings.length > limit) lines.push(`  ... and ${findings.length - limit} more`);
  return lines.join('\n');
}
