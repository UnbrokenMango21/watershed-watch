// Journey rehearsal: field draft -> lab spreadsheet edits -> validation -> independent review ->
// isolated publisher (stub client) -> public view projection, then phone hand-off, paused account and
// account deletion (step 7). Runs only inside
// `firebase emulators:exec --project demo-...` (see run.sh). Every account, site and value is invented.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const project = process.env.GCLOUD_PROJECT ?? '';
const out = process.env.REHEARSAL_OUT ?? join(tmpdir(), 'watershed-rehearsal');
const reviewUrl = process.env.REHEARSAL_REVIEW_URL ?? '';
const loopback = /^(127\.0\.0\.1|localhost):\d+$/;

// ---- Safety before anything touches a database -------------------------------------------------
if (!project.startsWith('demo-')) throw Error(`Refusing to run: project '${project}' is not a demo- project`);
for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST']) {
  if (!loopback.test(process.env[name] ?? '')) throw Error(`Refusing to run: ${name} is not a loopback emulator`);
}
if (process.env.GOOGLE_APPLICATION_CREDENTIALS) throw Error('Refusing to run with GOOGLE_APPLICATION_CREDENTIALS set');
if (reviewUrl && !/^http:\/\/127\.0\.0\.1:\d+$/.test(reviewUrl)) throw Error('REHEARSAL_REVIEW_URL must be loopback');

const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST_OVERRIDE ?? '127.0.0.1:5001';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;

const app = initializeApp({ projectId: project }, 'rehearsal');
const db = getFirestore(app);
const auth = getAuth(app);

// ---- Recording ----------------------------------------------------------------------------------
const results = [];
// A failed hand-off blocks the later steps of its own chain. Steps 2 to 5 are the main journey;
// steps 7.1 to 7.8 (phone hand-off, account deletion) and 7.7 (paused account) use their own visits.
const haltedBy = {};
// Guard checks (refusals, replays, privacy) do not block the hand-offs that follow them.
const GUARDS = new Set(['3.2', '3.3', '3.4', '3.5', '3.6', '3.9', '3.10', '4.1', '4.2', '4.5', '4.7', '5.1', '5.3', '5.4', '7.7']);
async function step(id, title, fn, { critical = !GUARDS.has(id), chain = id === '7.7' ? 'paused' : id.startsWith('7.') ? 'phone' : 'journey' } = {}) {
  const started = Date.now();
  if (haltedBy[chain]) {
    results.push({ id, title, result: 'BLOCKED', evidence: `depends on ${haltedBy[chain]}, which failed`, ms: 0 });
    console.log(`BLOCKED  ${id} ${title} (after ${haltedBy[chain]})`);
    return;
  }
  try {
    const evidence = await fn();
    results.push({ id, title, result: 'PASS', evidence: String(evidence ?? ''), ms: Date.now() - started });
    console.log(`PASS  ${id} ${title}${evidence ? ' :: ' + evidence : ''}`);
  } catch (error) {
    results.push({ id, title, result: 'FAIL', evidence: String(error?.message ?? error).slice(0, 400), ms: Date.now() - started });
    console.log(`FAIL  ${id} ${title} :: ${error?.stack ?? error}`);
    if (critical) haltedBy[chain] = id;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Accounts (Auth emulator) -------------------------------------------------------------------
const password = randomBytes(18).toString('base64url');
const people = {
  field: { role: 'COLLECTOR', lab: true, name: 'Field Tester' },
  lab: { role: 'COLLECTOR', lab: true, name: 'Lab Tester' },
  reviewerA: { role: 'QC_REVIEWER', lab: false, name: 'Reviewer A Tester' },
  reviewerB: { role: 'QC_REVIEWER', lab: false, name: 'Reviewer B Tester' },
  outsider: { role: 'COLLECTOR', lab: false, name: 'Volunteer Tester' },
  paused: { role: 'COLLECTOR', lab: true, name: 'Paused Tester' },
};
const run = randomUUID().slice(0, 8);
const uid = (who) => `rehearsal-${who}-${run}`;
const email = (who) => `rehearsal-${who}-${run}@emulator.invalid`;
const tokens = {};

async function signIn(who) {
  const res = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: email(who), password, returnSecureToken: true }),
  });
  const body = await res.json();
  if (!body.idToken) throw Error(`sign-in failed for ${who}: ${JSON.stringify(body).slice(0, 200)}`);
  return body.idToken;
}

// Callable protocol over HTTP to the Functions emulator: the deployed wrappers (membershipCallable,
// deleteMyAccount) run, not only the modules.
const call = (who, data) => callFunction('collectorWorkspace', who, data);
async function callFunction(name, who, data) {
  const res = await fetch(`http://${functionsHost}/${project}/us-east4/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens[who]}` },
    body: JSON.stringify({ data }),
  });
  const body = await res.json().catch(() => ({}));
  if (body.error) {
    const error = Error(body.error.message);
    error.status = body.error.status;
    throw error;
  }
  return body.result;
}
async function rejects(promise, pattern) {
  try { await promise; } catch (error) {
    const text = `${error.status ?? error.code ?? ''} ${error.message}`;
    if (pattern && !pattern.test(text)) throw Error(`rejected for the wrong reason: ${text}`);
    return text.trim();
  }
  throw Error('expected a rejection, the call succeeded');
}

// Review: the real Next.js route when the web server runs, otherwise the same domain module with the
// route's own access check (reviewerAccessProblem) against the live Auth emulator record.
const reviewModule = await import('../../web/lib/reviewSubmission.mjs');
async function review(who, submissionId, body) {
  if (reviewUrl) {
    const res = await fetch(`${reviewUrl}/api/submissions/${encodeURIComponent(submissionId)}/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens[who]}` },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  const user = await auth.getUser(uid(who));
  const profile = (await db.collection('users').doc(uid(who)).get()).data() ?? null;
  const role = typeof user.customClaims?.role === 'string' ? user.customClaims.role : 'COLLECTOR';
  if (reviewModule.reviewerAccessProblem({ disabled: user.disabled, claimRole: role, accessVersion: user.customClaims?.access_version, profile }))
    return { status: 403, body: { error: 'not authorized' } };
  try {
    const result = await reviewModule.applyReviewDecision({
      db, Timestamp, submissionId, reviewerUid: uid(who), reviewerRole: role,
      expectedRevisionId: body.expectedRevisionId ?? null, decision: body.decision ?? null, reason: body.reason ?? null,
    });
    return { status: 200, body: result };
  } catch (error) {
    if (error instanceof reviewModule.ReviewValidationError) return { status: 400, body: { error: error.message } };
    if (error instanceof reviewModule.ReviewConflictError) return { status: 409, body: { error: error.message } };
    throw error;
  }
}

const submissions = db.collection('submissions');
const parent = async (id) => (await submissions.doc(id).get()).data();
async function waitForStatus(id, wanted, timeoutMs = 90_000) {
  const until = Date.now() + timeoutMs;
  let last;
  while (Date.now() < until) {
    last = (await parent(id))?.status;
    if (wanted.includes(last)) return last;
    await sleep(500);
  }
  throw Error(`status stayed '${last}', expected ${wanted.join('/')} within ${timeoutMs / 1000}s`);
}
async function revisionImage(id, revisionId) {
  const ref = submissions.doc(id).collection('revisions').doc(revisionId);
  const [rev, ms] = await Promise.all([ref.get(), ref.collection('measurements').get()]);
  const image = JSON.stringify({ rev: rev.data(), ms: ms.docs.map((d) => [d.id, d.data()]).sort() });
  return createHash('sha256').update(image).digest('hex');
}

// ---- Fixture: one invented site ----------------------------------------------------------------
const siteId = `rehearsal-site-${run}`;
const now = new Date();
const visitDay = new Date(now.getTime() - 3 * 86400000);
const ymd = visitDay.toISOString().slice(0, 10);
const field = {
  collected: `${ymd}T10:15`,
  latitude: 40.8001, longitude: -77.8002, gps_accuracy_m: 8,
  data_collected_by: 'Rehearsal field team',
  test_type: 'Mixed In-situ + Lab',
  weather_condition: 'Cloudy', water_clarity: 'Clear', precipitation: 'None', flow_condition: 'Normal',
  method_name: 'Field meter',
  collection_stage: 'LAB_PENDING',
  field_notes_original: `PRIVATE-NOTE-${run}`,
  temp_entered_value: 11.4, temp_entered_unit: 'C',
  readings: { PH: { value: 7.1, unit: 'ph-standard' } },
};

let id, firstRevision, secondRevision, firstImage;
const published = { site: [], observation: [], measurements: [], latest: [] };

await step('2.1', 'Emulator-only safety guard (demo project, loopback hosts, no credentials)', async () =>
  `project=${project}; firestore=${firestoreHost}; auth=${authHost}; functions=${functionsHost}; storage=${storageHost}`);

await step('2.2', 'Seed invented accounts and site in the emulators', async () => {
  for (const [who, p] of Object.entries(people)) {
    await auth.createUser({ uid: uid(who), email: email(who), password, emailVerified: true, displayName: p.name });
    await auth.setCustomUserClaims(uid(who), { role: p.role });
    await db.collection('users').doc(uid(who)).set({
      active: true, role: p.role, lab_access: p.lab, display_name: p.name, verified_email: email(who), updated_at: now,
    });
    tokens[who] = await signIn(who);
  }
  await db.collection('siteCatalog').doc(siteId).set({
    site_id: siteId, site_name_display: 'Rehearsal Run', site_name_public: 'Rehearsal public site',
    site_code: `RH${run.slice(0, 4).toUpperCase()}`, active: true, publication_approved: true,
    latitude: 40.8, longitude: -77.8, site_tolerance_m: 35, county: 'Centre County', watershed_name: 'Rehearsal Creek',
    updated_at: now,
  });
  return `${Object.keys(people).length} accounts, 1 site`;
});

await step('3.1', 'Field collector saves a draft through the Collector callable (HTTP, Functions emulator)', async () => {
  ({ id } = await call('field', { action: 'create', siteId, changes: field }));
  const p = await parent(id);
  assert.equal(p.status, 'DRAFT');
  assert.equal(p.collector_user_id, uid('field'));
  return `submission ${id.slice(0, 8)}... status=${p.status}`;
});

await step('3.2', 'Volunteer without lab access is refused', async () =>
  rejects(call('outsider', { action: 'open', id }), /PERMISSION_DENIED/));

await step('3.3', 'Submit is blocked while lab work is pending', async () => {
  const { version } = await call('lab', { action: 'open', id });
  return rejects(call('lab', { action: 'submit', id, version }), /pending laboratory work|Save this draft/);
});

await step('3.4', 'Collector clients cannot write review state directly (Firestore rules, REST as the field user)', async () => {
  const url = `http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents/submissions/${id}?updateMask.fieldPaths=status`;
  const res = await fetch(url, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens.field}` },
    body: JSON.stringify({ fields: { status: { stringValue: 'APPROVED' } } }),
  });
  assert.equal(res.status, 403, `rules answered ${res.status}`);
  assert.equal((await parent(id)).status, 'DRAFT');
  return 'HTTP 403, status still DRAFT';
});

await step('3.5', 'Spreadsheet reads many visits in one call; one version serves both screens', async () => {
  const { rows } = await call('lab', { action: 'rows', ids: [id, 'missing-visit'] });
  assert.equal(rows.length, 2);
  assert.match(rows[1].error, /unavailable/);
  assert.equal(rows[0].data.readings.PH.value, 7.1);
  assert.equal(rows[0].version, (await call('lab', { action: 'open', id })).version);
  return 'rows[0].PH=7.1, missing row reported, versions match';
});

await step('3.6', 'Lab spreadsheet edit: review-state field is refused', async () => {
  const { version } = await call('lab', { action: 'open', id });
  return rejects(call('lab', { action: 'save', id, version, changes: { status: 'APPROVED' } }), /Unsupported|INVALID_ARGUMENT/);
});

await step('3.7', 'Supervisor edits a value in the sheet and becomes a science editor', async () => {
  const { rows } = await call('reviewerA', { action: 'rows', ids: [id] });
  await call('reviewerA', { action: 'save', id, version: rows[0].version, changes: { readings: { TDS_MG_L: { value: 41, unit: 'mg-l' } } } });
  const p = await parent(id);
  assert.ok(p.science_editors.includes(uid('reviewerA')));
  assert.ok(p.desktop_revision_id, 'desktop lock set');
  return 'science_editors includes reviewer A; desktop_revision_id set';
});

await step('3.8', 'Lab completes lab results (nitrate, sediment with analysis time and method)', async () => {
  const opened = await call('lab', { action: 'open', id });
  await call('lab', {
    action: 'save', id, version: opened.version, changes: {
      collection_stage: 'LAB_COMPLETED',
      readings: {
        NITRATE_MG_L: { value: 1.3, unit: 'mg-n-l', method: 'Ion chromatography', stage: 'LAB', analyzed: `${ymd}T15:30` },
        SEDIMENT_MG_L: { value: 0, unit: 'mg-l', method: 'Gravimetric', stage: 'LAB', analyzed: `${ymd}T16:00` },
      },
    },
  });
  const history = await submissions.doc(id).collection('draftHistory').doc(opened.version).get();
  assert.ok(history.exists, 'before-image kept');
  const after = await call('lab', { action: 'open', id });
  assert.equal(after.data.readings.SEDIMENT_MG_L.value, 0, 'zero is kept as zero');
  return 'saved; before-image in draftHistory; sediment 0 kept';
});

await step('3.9', 'Stale spreadsheet save is refused (another device changed the visit)', async () => {
  const stale = (await call('lab', { action: 'open', id })).version;
  await call('lab', { action: 'save', id, version: stale, changes: { temp_entered_value: 11.5, temp_entered_unit: 'C' } });
  return rejects(call('lab', { action: 'save', id, version: stale, changes: {} }), /ABORTED|changed on another device/);
});

await step('3.10', 'Spreadsheet export builds an Excel workbook on the server', async () => {
  const columns = ['SiteID', 'Date', 'PH'].map((title) => ({ title, kind: title === 'Date' ? 'date' : 'text' }));
  const { fileBase64 } = await call('lab', { action: 'workbook', columns, rows: [['RH', `${ymd}T10:15`, 7.1]] });
  const bytes = Buffer.from(fileBase64, 'base64');
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  return `${bytes.length} byte .xlsx`;
});

await step('3.11', 'Lab submits; status SUBMITTED', async () => {
  const { version } = await call('lab', { action: 'open', id });
  const { status } = await call('lab', { action: 'submit', id, version });
  assert.equal(status, 'SUBMITTED');
  firstRevision = (await parent(id)).current_revision_id;
  return `revision 1 ${firstRevision.slice(0, 8)}...`;
});

await step('3.12', 'Validation trigger (Functions emulator) moves the visit to PENDING_REVIEW', async () => {
  const status = await waitForStatus(id, ['PENDING_REVIEW', 'VALIDATION_FAILED']);
  assert.equal(status, 'PENDING_REVIEW');
  const p = await parent(id);
  firstImage = await revisionImage(id, firstRevision);
  return `status=${status}; quality=${p.overall_quality_score ?? 'n/a'}; flags W${p.warning_flag_count ?? 0}/E${p.error_flag_count ?? 0}`;
});

await step('4.1', 'A lab member (COLLECTOR role) cannot review', async () => {
  const r = await review('lab', id, { decision: 'APPROVE', expectedRevisionId: firstRevision });
  assert.equal(r.status, 403);
  return 'HTTP 403';
});

await step('4.2', 'Reviewer A edited the visit, so cannot approve it', async () => {
  const r = await review('reviewerA', id, { decision: 'APPROVE', expectedRevisionId: firstRevision });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.error, /edited this observation/);
  return `HTTP 409: ${r.body.error}`;
});

await step('4.3', 'Correction request needs a reason; Reviewer B returns it with one', async () => {
  const bare = await review('reviewerB', id, { decision: 'NEEDS_CORRECTION', expectedRevisionId: firstRevision });
  assert.equal(bare.status, 400);
  const r = await review('reviewerB', id, { decision: 'NEEDS_CORRECTION', expectedRevisionId: firstRevision, reason: 'Check pH against the notebook' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await parent(id)).status, 'NEEDS_CORRECTION');
  return 'no reason: 400; with reason: 200 NEEDS_CORRECTION';
});

await step('4.4', 'Lab corrects as revision 2; revision 1 stays unchanged', async () => {
  let { version } = await call('lab', { action: 'open', id });
  await call('lab', { action: 'save', id, version, changes: { revision_note: 'Notebook correction', readings: { PH: { value: 7.2, unit: 'ph-standard' } } } });
  ({ version } = await call('lab', { action: 'open', id }));
  const { status } = await call('lab', { action: 'submit', id, version });
  assert.equal(status, 'RESUBMITTED');
  assert.equal(await waitForStatus(id, ['PENDING_REVIEW', 'VALIDATION_FAILED']), 'PENDING_REVIEW');
  const p = await parent(id);
  secondRevision = p.current_revision_id;
  assert.notEqual(secondRevision, firstRevision);
  assert.equal(p.current_revision_no, 2);
  assert.equal(await revisionImage(id, firstRevision), firstImage, 'revision 1 changed');
  const history = (await call('lab', { action: 'open', id })).history.map((h) => h.data.readings.PH.value);
  assert.deepEqual(history, [7.2, 7.1]);
  return 'RESUBMITTED -> PENDING_REVIEW; rev 1 hash unchanged; history pH [7.2, 7.1]';
});

await step('4.5', 'Approval of the superseded revision is refused', async () => {
  const r = await review('reviewerB', id, { decision: 'APPROVE', expectedRevisionId: firstRevision });
  assert.equal(r.status, 409);
  return `HTTP 409`;
});

await step('4.6', 'Reviewer B (independent) approves revision 2; audit written; science untouched', async () => {
  const before = await revisionImage(id, secondRevision);
  const r = await review('reviewerB', id, { decision: 'APPROVE', expectedRevisionId: secondRevision });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = await parent(id);
  assert.equal(p.status, 'APPROVED');
  assert.equal(p.reviewer_user_id, uid('reviewerB'));
  const audit = await submissions.doc(id).collection('audit').doc(`review-${secondRevision}-APPROVE`).get();
  assert.ok(audit.exists);
  assert.equal(await revisionImage(id, secondRevision), before);
  const replay = await review('reviewerB', id, { decision: 'APPROVE', expectedRevisionId: secondRevision });
  assert.equal(replay.body.idempotent, true);
  return 'APPROVED; audit doc present; revision hash unchanged; replay idempotent';
});

await step('4.7', 'Approval does not publish: no publisher runs in the emulator', async () => {
  await sleep(5000);
  const p = await parent(id);
  assert.equal(p.status, 'APPROVED');
  assert.equal(p.published_at ?? null, null);
  const jobs = await submissions.doc(id).collection('publication').get();
  assert.equal(jobs.size, 0);
  return 'after 5 s: status APPROVED, 0 publication jobs, published_at null';
});

// ---- Step 5: isolated publisher with a recording stub; any non-loopback fetch fails the step -----
const realFetch = globalThis.fetch;
const outbound = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    outbound.push(url.host);
    throw Error(`Rehearsal blocked outbound request to ${url.host}`);
  }
  return realFetch(input, init);
};
const { publishApprovedSubmission } = await import('../../publication/orchestrator.mjs');
const { buildLatestFeature } = await import('../../publication/transform.mjs');
let stubCalls = 0;
const stub = {
  ensureSite: async (f) => { stubCalls++; published.site.push(f); return { created: true, objectId: 1 }; },
  ensureObservation: async (f) => { stubCalls++; published.observation.push(f); return { created: true, objectId: 1, globalId: '{REHEARSAL}' }; },
  ensureMeasurements: async (_rev, ms) => { stubCalls++; published.measurements.push(...ms); return { created: ms.length }; },
  refreshLatestForSite: async (siteFeature) => {
    stubCalls++;
    const latest = buildLatestFeature({ siteFeature, latestObservationFeature: published.observation.at(-1), sampleCount: published.observation.length });
    published.latest.push(latest);
    return { objectId: 1 };
  },
};
const publish = (revisionId) => publishApprovedSubmission({ db, Timestamp, submissionId: id, approvedRevisionId: revisionId, arcgis: stub });

await step('5.1', 'Publisher refuses a revision that is not the approved one', async () => {
  const text = await rejects(publish(firstRevision));
  assert.equal(stubCalls, 0);
  return text.slice(0, 120);
});

await step('5.2', 'Isolated publish of the approved revision through the stub (dry run)', async () => {
  const r = await publish(secondRevision);
  assert.equal(r.status, 'PUBLISHED');
  const p = await parent(id);
  assert.equal(p.status, 'PUBLISHED');
  const job = (await submissions.doc(id).collection('publication').doc(secondRevision).get()).data();
  assert.equal(job.status, 'PUBLISHED');
  assert.equal(outbound.length, 0);
  return `PUBLISHED; job attempt ${job.attempt_count}; ${published.measurements.length} measurements; 0 outbound requests`;
});

await step('5.3', 'Published rows fit the publication schema and the public projection holds nothing private', async () => {
  const schema = JSON.parse(readFileSync(join(root, 'config/arcgis_publication_schema.json'), 'utf8'));
  const layer = (name) => schema.layers.find((l) => l.name === name);
  const check = (features, name) => {
    const fields = new Set(layer(name).fields.map((f) => f.name));
    const pub = new Set(layer(name).fields.filter((f) => f.public).map((f) => f.name));
    for (const f of features) {
      const extra = Object.keys(f.attributes).filter((k) => !fields.has(k));
      assert.deepEqual(extra, [], `${name} has fields outside the schema`);
      const projected = JSON.stringify(Object.fromEntries(Object.entries(f.attributes).filter(([k]) => pub.has(k))));
      for (const secret of [uid('field'), uid('lab'), uid('reviewerA'), uid('reviewerB'), email('field'), `PRIVATE-NOTE-${run}`, 'Rehearsal field team', 'Rehearsal Run', id])
        assert.ok(!projected.includes(secret), `${name} public projection leaks a private value`);
    }
  };
  check(published.site, 'SamplingSites');
  check(published.observation, 'ApprovedObservations');
  check(published.measurements, 'Measurements');
  check(published.latest, 'LatestSiteConditions');
  const obs = published.observation[0].attributes;
  assert.equal(obs.ph, 7.2);
  assert.equal(obs.source_revision_id, secondRevision);
  return `observation ph=${obs.ph}; nitrate=${obs.nitrate_mg_l}; no private values in public fields`;
});

await step('5.4', 'Replay is idempotent and does not call ArcGIS again', async () => {
  const before = stubCalls;
  const r = await publish(secondRevision);
  assert.equal(r.idempotent, true);
  assert.equal(stubCalls, before);
  return 'idempotent=true, stub calls unchanged';
});
globalThis.fetch = realFetch;

// ---- Step 7: phone hand-off, paused account and account deletion --------------------------------
// The phone apps write Firestore and Storage directly under the security rules. These steps send the
// same documents as tests/phone-writes/phone_paths.test.mjs (iOS saveFieldDraft and sync, mirrored
// from ProductionData.swift) through the Firebase client SDK, signed in to the Auth emulator with a
// real ID token, so the deployed rules, the Collector callable, the validation trigger and the
// deleteMyAccount callable all take part. Each phone device is its own client app instance.
const webRequire = createRequire(join(root, 'web', 'package.json'));
const clientModule = async (name) => import(pathToFileURL(webRequire.resolve(name)).href);
const sdk = {};
const bucketName = `${project}.appspot.com`;
const adminBucket = getStorage(app).bucket(bucketName);
const fileExists = async (path) => (await adminBucket.file(path).exists())[0];
const devices = [];

async function phoneDevice(who, label) {
  if (!sdk.app) {
    for (const name of ['app', 'auth', 'firestore', 'storage']) sdk[name] = await clientModule(`firebase/${name}`);
  }
  const client = sdk.app.initializeApp({
    apiKey: 'demo-key', projectId: project, authDomain: `${project}.firebaseapp.com`, storageBucket: bucketName, appId: 'demo-rehearsal-phone',
  }, `${label}-${run}`);
  devices.push(client);
  const clientAuth = sdk.auth.getAuth(client);
  sdk.auth.connectAuthEmulator(clientAuth, `http://${authHost}`, { disableWarnings: true });
  await sdk.auth.signInWithEmailAndPassword(clientAuth, email(who), password);
  const store = sdk.firestore.getFirestore(client);
  const [fh, fp] = firestoreHost.split(':');
  sdk.firestore.connectFirestoreEmulator(store, fh, Number(fp));
  const files = sdk.storage.getStorage(client);
  const [sh, sp] = storageHost.split(':');
  sdk.storage.connectStorageEmulator(files, sh, Number(sp));
  return { db: store, storage: files };
}

// FirebaseMapper.submission / revision / measurement, schema 0.3.0, as in the phone-writes test.
// The native apps send temperatures as doubles. The JS SDK sends a whole number as an integer, and
// the rules' Fahrenheit check then divides integers (12 * 9 / 5 == 21), so the fixture uses 12.5 C.
// The lab allows one visit per site and day, so each phone visit is on its own earlier day.
let phoneDays = 3;
const phoneVisit = (who) => {
  phoneDays += 1;
  const day = new Date(now.getTime() - phoneDays * 86400000).toISOString().slice(0, 10);
  return { sub: randomUUID(), event: randomUUID(), collector: uid(who), collected: new Date(`${day}T14:30:00Z`) };
};
const T = (d) => sdk.firestore.Timestamp.fromDate(d);
const mappedSubmission = (v, rev) => ({
  submission_id: v.sub, event_id: v.event, collector_user_id: v.collector, site_id: siteId, status: 'DRAFT',
  current_revision_id: rev, current_revision_no: 1, latest_collected_at: T(v.collected),
  created_at: T(v.collected), updated_at: T(v.collected), submitted_at: null,
  schema_version: '0.3.0', mobile_app_version: '2.1.0',
});
const mappedRevision = (v, rev, no, notes) => ({
  revision_id: rev, revision_no: no, submission_id: v.sub, event_id: v.event, collector_user_id: v.collector, site_id: siteId,
  revision_status: 'DRAFT', created_at: T(v.collected), submitted_at: null, collected_at: T(v.collected),
  time_known: true, time_imputed: false, latitude: 40.8001, longitude: -77.8002, location: new sdk.firestore.GeoPoint(40.8001, -77.8002),
  gps_accuracy_m: 4.2, site_distance_m: null, weather_condition: 'Partly Cloudy', water_color: null, flow_condition: 'Normal',
  collection_stage: 'READY_FOR_REVIEW', data_collected_by: 'Rehearsal phone team', test_type: 'In-situ / Field Instrument',
  test_type_other: null, method_name: 'Calibrated field meter', instrument_name: null, instrument_other: null,
  temp_entered_value: 12.5, temp_entered_unit: 'C', temp_c: 12.5, temp_f: 54.5, field_notes_original: notes,
  schema_version: '0.3.0', mobile_app_version: '2.1.0', water_clarity: 'Clear', precipitation: 'None', riparian_buffer: null,
  air_temp_entered_value: null, air_temp_entered_unit: null, air_temp_c: null, collector_organization: null,
});
const mappedMeasurement = (v, mid, value) => ({
  measurement_id: mid, parameter_code: 'PH', display_name: 'pH', value, unit_code: 'pH', entered_value: value,
  entered_unit_code: 'ph-standard', method_name: 'Calibrated field meter', instrument_name: null,
  analysis_stage: null, analyzed_at: null, field_exception_reason: null, qualifier: null, notes: null,
  entered_at: T(v.collected),
});
// iOS saveFieldDraft: a new visit, an edit of the field draft, or a correction draft N+1.
function saveFieldDraft(device, v, { rev, no, correction, exists, notes, value = 7 }) {
  const { doc, writeBatch, serverTimestamp } = sdk.firestore;
  const P = `submissions/${v.sub}`;
  const b = writeBatch(device.db);
  if (!exists) b.set(doc(device.db, P), mappedSubmission(v, rev));
  else if (correction) b.update(doc(device.db, P), { updated_at: serverTimestamp() });
  else b.update(doc(device.db, P), { updated_at: serverTimestamp(), latest_collected_at: T(v.collected) });
  b.set(doc(device.db, `${P}/revisions/${rev}`), mappedRevision(v, rev, no, notes));
  b.set(doc(device.db, `${P}/revisions/${rev}/measurements/m1`), mappedMeasurement(v, 'm1', value));
  return b.commit();
}
// The final batch of iOS sync().
function finalSubmit(device, v, { rev, no, correction }) {
  const { doc, writeBatch, serverTimestamp } = sdk.firestore;
  const P = `submissions/${v.sub}`;
  const b = writeBatch(device.db);
  b.update(doc(device.db, `${P}/revisions/${rev}`), { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
  b.update(doc(device.db, P), {
    status: correction ? 'RESUBMITTED' : 'SUBMITTED', current_revision_id: rev, current_revision_no: no,
    latest_collected_at: T(v.collected), updated_at: serverTimestamp(), submitted_at: serverTimestamp(), mobile_app_version: '2.1.0',
  });
  return b.commit();
}
// A photo the phone attaches to its draft (the Storage path and metadata the storage rules expect).
async function uploadPhoto(device, v, rev) {
  const attachmentId = randomUUID();
  const path = `users/${v.collector}/submissions/${v.sub}/revisions/${rev}/${attachmentId}.jpg`;
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
  await sdk.storage.uploadBytes(sdk.storage.ref(device.storage, path), jpeg, {
    contentType: 'image/jpeg', customMetadata: { ownerUid: v.collector, submissionId: v.sub, revisionId: rev, attachmentId },
  });
  return path;
}
const revisionRef = (sub, rev) => submissions.doc(sub).collection('revisions').doc(rev);
// Every stored measurement of a visit, across revisions: the science that account deletion must keep.
async function scienceHash(sub) {
  const revisions = await submissions.doc(sub).collection('revisions').get();
  const rows = [];
  for (const r of revisions.docs) {
    const ms = await r.ref.collection('measurements').get();
    rows.push([r.id, r.get('revision_no'), r.get('revision_status'), r.get('collected_at')?.toMillis?.() ?? null,
      ms.docs.map((m) => [m.id, m.get('parameter_code'), m.get('value'), m.get('entered_value'), m.get('entered_unit_code')]).sort()]);
  }
  return createHash('sha256').update(JSON.stringify(rows.sort())).digest('hex');
}
const denied = /permission-denied|PERMISSION_DENIED|storage\/unauthorized/;
const brief = (text) => (/Storage|storage\//.test(text) ? 'Storage 403' : /PERMISSION_DENIED|permission-denied/.test(text) ? 'PERMISSION_DENIED' : text.slice(0, 60));

let phoneA, phoneB, P, pRev, pPhoto, R, rRev, rPhoto, Q, q1, q2a, q2b, qImage;

await step('7.1', 'Phone app (client SDK, Auth emulator ID token) saves field drafts and photos under the rules', async () => {
  phoneA = await phoneDevice('field', 'phone-a');
  P = phoneVisit('field');
  pRev = randomUUID();
  await saveFieldDraft(phoneA, P, { rev: pRev, no: 1, correction: false, exists: false, notes: 'phone draft' });
  await saveFieldDraft(phoneA, P, { rev: pRev, no: 1, correction: false, exists: true, notes: 'phone draft, edited' });
  pPhoto = await uploadPhoto(phoneA, P, pRev);
  R = phoneVisit('field');
  rRev = randomUUID();
  await saveFieldDraft(phoneA, R, { rev: rRev, no: 1, correction: false, exists: false, notes: 'personal draft' });
  rPhoto = await uploadPhoto(phoneA, R, rRev);
  const p = await parent(P.sub);
  assert.equal(p.status, 'DRAFT');
  assert.equal(p.web_owned ?? null, null);
  assert.equal((await revisionRef(P.sub, pRev).get()).get('field_notes_original'), 'phone draft, edited');
  assert.ok(await fileExists(pPhoto), 'photo for the shared draft is in Storage');
  assert.ok(await fileExists(rPhoto), 'photo for the personal draft is in Storage');
  return '2 phone drafts (one edited after saving); 2 photos in the Storage emulator; no web_owned marker yet';
});

await step('7.2', 'Lab desk edit marks the phone visit web_owned; the phone can no longer write it', async () => {
  const opened = await call('lab', { action: 'open', id: P.sub });
  assert.equal(opened.data.field_notes_original, 'phone draft, edited');
  await call('lab', { action: 'save', id: P.sub, version: opened.version, changes: { readings: { TDS_MG_L: { value: 38, unit: 'mg-l' } } } });
  const p = await parent(P.sub);
  assert.equal(p.web_owned, true);
  assert.ok(p.science_editors.includes(uid('lab')));
  assert.equal(p.desktop_revision_id, pRev);
  const write = await rejects(saveFieldDraft(phoneA, P, { rev: pRev, no: 1, correction: false, exists: true, notes: 'late phone edit' }), denied);
  const photo = await rejects(uploadPhoto(phoneA, P, pRev), denied);
  const kept = await call('lab', { action: 'open', id: P.sub });
  assert.equal(kept.data.field_notes_original, 'phone draft, edited');
  assert.equal(kept.data.readings.TDS_MG_L.value, 38);
  return `web_owned=true, lab in science_editors; phone draft write: ${brief(write)}; photo: ${brief(photo)}; lab value 38 kept`;
});

await step('7.3', 'Phone submits a visit; validation sends it to review; reviewer B returns it (returned_at set)', async () => {
  Q = phoneVisit('field');
  q1 = randomUUID();
  await saveFieldDraft(phoneA, Q, { rev: q1, no: 1, correction: false, exists: false, notes: 'phone visit' });
  await finalSubmit(phoneA, Q, { rev: q1, no: 1, correction: false });
  assert.equal(await waitForStatus(Q.sub, ['PENDING_REVIEW', 'VALIDATION_FAILED', 'NEEDS_CORRECTION']), 'PENDING_REVIEW');
  const r = await review('reviewerB', Q.sub, { decision: 'NEEDS_CORRECTION', expectedRevisionId: q1, reason: 'Recheck the pH probe calibration' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = await parent(Q.sub);
  assert.equal(p.status, 'NEEDS_CORRECTION');
  assert.ok(p.returned_at, 'returned_at recorded');
  assert.equal(p.web_owned ?? null, null);
  qImage = await revisionImage(Q.sub, q1);
  return 'SUBMITTED -> PENDING_REVIEW (trigger) -> NEEDS_CORRECTION; returned_at set';
});

await step('7.4', 'Phone A and a second phone each start a correction draft (revision 2); both are accepted', async () => {
  q2a = randomUUID();
  q2b = randomUUID();
  await saveFieldDraft(phoneA, Q, { rev: q2a, no: 2, correction: true, exists: true, notes: 'correction from phone A', value: 7.3 });
  await sleep(1100);
  phoneB = await phoneDevice('field', 'phone-b');
  await saveFieldDraft(phoneB, Q, { rev: q2b, no: 2, correction: true, exists: true, notes: 'correction from phone B', value: 7.4 });
  const [a, b] = await Promise.all([revisionRef(Q.sub, q2a).get(), revisionRef(Q.sub, q2b).get()]);
  assert.equal(a.get('revision_status'), 'DRAFT');
  assert.equal(b.get('revision_status'), 'DRAFT');
  assert.ok(b.createTime.toMillis() > a.createTime.toMillis(), 'phone B draft is the newer one');
  assert.equal(await revisionImage(Q.sub, q1), qImage, 'revision 1 changed');
  return 'two open revision 2 drafts on the server (phone A, then phone B); revision 1 unchanged';
});

await step('7.5', 'Lab opens the newest correction draft; a lab save marks the older one superseded and keeps it', async () => {
  const opened = await call('lab', { action: 'open', id: Q.sub });
  assert.equal(opened.number, 2);
  assert.equal(opened.draft, true);
  assert.equal(opened.data.field_notes_original, 'correction from phone B');
  assert.equal(opened.data.readings.PH.value, 7.4);
  const { rows } = await call('lab', { action: 'rows', ids: [Q.sub] });
  assert.equal(rows[0].error, undefined);
  assert.equal(rows[0].data.field_notes_original, 'correction from phone B');
  await call('lab', { action: 'save', id: Q.sub, version: opened.version, changes: { revision_note: 'Lab checked the newer phone draft' } });
  const p = await parent(Q.sub);
  assert.equal(p.web_owned, true);
  assert.equal(p.desktop_revision_id, q2b);
  const older = (await revisionRef(Q.sub, q2a).get()).data();
  assert.equal(older.revision_status, 'DRAFT');
  assert.equal(older.superseded_by, q2b);
  assert.equal(older.field_notes_original, 'correction from phone A', 'older draft kept as written');
  assert.equal((await revisionRef(Q.sub, q2a).collection('measurements').doc('m1').get()).get('value'), 7.3);
  const late = await rejects(saveFieldDraft(phoneA, Q, { rev: q2a, no: 2, correction: true, exists: true, notes: 'late phone A edit' }), denied);
  const submitOld = await rejects(finalSubmit(phoneA, Q, { rev: q2a, no: 2, correction: true }), denied);
  return `lab opened phone B draft (pH 7.4); phone A draft superseded_by phone B, kept; late edit: ${brief(late)}; submit of older: ${brief(submitOld)}`;
});

await step('7.6', 'Lab submits revision 2; the desktop lock clears but web_owned stays, so a returned visit stays desk-only', async () => {
  const { version } = await call('lab', { action: 'open', id: Q.sub });
  const { status } = await call('lab', { action: 'submit', id: Q.sub, version });
  assert.equal(status, 'RESUBMITTED');
  assert.equal(await waitForStatus(Q.sub, ['PENDING_REVIEW', 'VALIDATION_FAILED']), 'PENDING_REVIEW');
  let p = await parent(Q.sub);
  assert.equal(p.current_revision_id, q2b);
  assert.equal(p.current_revision_no, 2);
  assert.equal(p.desktop_revision_id ?? null, null);
  assert.equal(p.web_owned, true);
  assert.equal(await revisionImage(Q.sub, q1), qImage, 'revision 1 changed');
  const r = await review('reviewerB', Q.sub, { decision: 'NEEDS_CORRECTION', expectedRevisionId: q2b, reason: 'Add the calibration time' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  p = await parent(Q.sub);
  assert.equal(p.status, 'NEEDS_CORRECTION');
  assert.equal(p.desktop_revision_id ?? null, null);
  const third = await rejects(saveFieldDraft(phoneB, Q, { rev: randomUUID(), no: 3, correction: true, exists: true, notes: 'phone revision 3' }), denied);
  const opened = await call('lab', { action: 'open', id: Q.sub });
  assert.equal(opened.number, 2);
  return `RESUBMITTED -> PENDING_REVIEW; lock cleared, web_owned=true; returned again, phone revision 3: ${brief(third)}; lab still opens it`;
});

await step('7.7', 'A paused account is refused by the Collector and the phone rules, and still reads its own draft', async () => {
  const pausedPhone = await phoneDevice('paused', 'phone-paused');
  const S = phoneVisit('paused');
  const sRev = randomUUID();
  await saveFieldDraft(pausedPhone, S, { rev: sRev, no: 1, correction: false, exists: false, notes: 'before the pause' });
  const { rows } = await call('paused', { action: 'rows', ids: [S.sub] });
  assert.equal(rows[0].error, undefined, 'lab member opens the Collector before the pause');
  // An administrator pauses the profile (users/{uid}.active = false); the Auth account stays enabled.
  await db.collection('users').doc(uid('paused')).update({ active: false, updated_at: new Date() });
  const collector = await rejects(call('paused', { action: 'rows', ids: [S.sub] }), /PERMISSION_DENIED/);
  const edit = await rejects(saveFieldDraft(pausedPhone, S, { rev: sRev, no: 1, correction: false, exists: true, notes: 'after the pause' }), denied);
  const S2 = phoneVisit('paused');
  const create = await rejects(saveFieldDraft(pausedPhone, S2, { rev: randomUUID(), no: 1, correction: false, exists: false, notes: 'new after the pause' }), denied);
  const photo = await rejects(uploadPhoto(pausedPhone, S, sRev), denied);
  const own = await sdk.firestore.getDoc(sdk.firestore.doc(pausedPhone.db, `submissions/${S.sub}/revisions/${sRev}`));
  assert.equal(own.get('field_notes_original'), 'before the pause');
  assert.equal((await submissions.doc(S2.sub).get()).exists, false);
  return `Collector: ${brief(collector)}; phone edit, new visit, photo refused; own draft still readable`;
});

await step('7.8', 'Account deletion removes only the personal phone draft and its photo; shared lab work and science stay', async () => {
  const kept = [P.sub, Q.sub, ...(id ? [id] : [])];
  const before = {};
  for (const sub of kept) before[sub] = { status: (await parent(sub)).status, science: await scienceHash(sub) };
  const result = await callFunction('deleteMyAccount', 'field', { confirm: 'DELETE' });
  assert.equal(result.deleted, true);
  assert.equal(result.draftsDeleted, 1);
  assert.equal((await submissions.doc(R.sub).get()).exists, false);
  assert.equal((await submissions.doc(R.sub).collection('revisions').get()).size, 0);
  assert.equal(await fileExists(rPhoto), false, 'personal draft photo removed');
  assert.equal(await fileExists(pPhoto), true, 'shared draft photo kept');
  for (const sub of kept) {
    const p = await parent(sub);
    assert.equal(p.status, before[sub].status);
    assert.equal(p.collector_user_id, uid('field'), 'opaque link kept');
    assert.equal(await scienceHash(sub), before[sub].science, 'measurements unchanged');
    for (const r of (await submissions.doc(sub).collection('revisions').get()).docs) {
      assert.equal(r.get('data_collected_by'), 'Former volunteer');
      assert.equal(r.get('collector_organization') ?? null, null);
    }
    const audit = await submissions.doc(sub).collection('audit').where('action', '==', 'PRIVACY_REDACTION').get();
    assert.equal(audit.size, 1);
  }
  const pAudit = await submissions.doc(P.sub).collection('audit').where('action', '==', 'PRIVACY_REDACTION').get();
  assert.match(pAudit.docs[0].get('reason'), /shared lab draft kept/);
  assert.equal((await parent(P.sub)).web_owned, true);
  assert.equal((await revisionRef(Q.sub, q2a).get()).get('superseded_by'), q2b, 'superseded draft kept');
  await assert.rejects(auth.getUser(uid('field')), /no user record|not-found/i);
  assert.equal((await db.collection('users').doc(uid('field')).get()).exists, false);
  assert.equal((await auth.getUser(uid('lab'))).uid, uid('lab'));
  const main = id ? `; journey visit ${before[id].status}, measurements unchanged` : '';
  return `1 personal draft and its photo deleted; ${result.submissionsRedacted} visits kept with "Former volunteer"${main}; Auth account and profile gone`;
});
for (const client of devices) await sdk.app.deleteApp(client).catch(() => {});

// ---- Output -------------------------------------------------------------------------------------
mkdirSync(out, { recursive: true });
const toPublic = (features, name, schema) => {
  const pub = new Set(schema.layers.find((l) => l.name === name).fields.filter((f) => f.public).map((f) => f.name));
  return features.map((f, i) => ({ OBJECTID: i + 1, ...Object.fromEntries(Object.entries(f.attributes).filter(([k]) => pub.has(k))) }));
};
const schema = JSON.parse(readFileSync(join(root, 'config/arcgis_publication_schema.json'), 'utf8'));
if (published.observation.length) writeFileSync(join(out, 'public-views.json'), JSON.stringify({
  sites: toPublic(published.site, 'SamplingSites', schema),
  observations: toPublic(published.observation, 'ApprovedObservations', schema),
  measurements: toPublic(published.measurements, 'Measurements', schema),
  latest: toPublic(published.latest, 'LatestSiteConditions', schema),
}, null, 1));
writeFileSync(join(out, 'journey-results.json'), JSON.stringify({ project, review: reviewUrl ? 'next-route' : 'domain-module', results }, null, 1));
const failed = results.filter((r) => r.result !== 'PASS');
console.log(`\n${results.length - failed.length}/${results.length} journey steps passed (review via ${reviewUrl ? 'Next.js route' : 'domain module'})`);
process.exit(failed.length ? 1 : 0);
