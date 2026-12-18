// Journey rehearsal: field draft -> lab spreadsheet edits -> validation -> independent review ->
// isolated publisher (stub client) -> public view projection. Runs only inside
// `firebase emulators:exec --project demo-...` (see run.sh). Every account, site and value is invented.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const project = process.env.GCLOUD_PROJECT ?? '';
const out = process.env.REHEARSAL_OUT ?? join(tmpdir(), 'watershed-rehearsal');
const reviewUrl = process.env.REHEARSAL_REVIEW_URL ?? '';
const loopback = /^(127\.0\.0\.1|localhost):\d+$/;

// ---- Safety before anything touches a database -------------------------------------------------
if (!project.startsWith('demo-')) throw Error(`Refusing to run: project '${project}' is not a demo- project`);
for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
  if (!loopback.test(process.env[name] ?? '')) throw Error(`Refusing to run: ${name} is not a loopback emulator`);
}
if (process.env.GOOGLE_APPLICATION_CREDENTIALS) throw Error('Refusing to run with GOOGLE_APPLICATION_CREDENTIALS set');
if (reviewUrl && !/^http:\/\/127\.0\.0\.1:\d+$/.test(reviewUrl)) throw Error('REHEARSAL_REVIEW_URL must be loopback');

const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST_OVERRIDE ?? '127.0.0.1:5001';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;

const app = initializeApp({ projectId: project }, 'rehearsal');
const db = getFirestore(app);
const auth = getAuth(app);

// ---- Recording ----------------------------------------------------------------------------------
const results = [];
let haltedBy = null; // a failed hand-off blocks the steps that depend on it
// Guard checks (refusals, replays, privacy) do not block the hand-offs that follow them.
const GUARDS = new Set(['3.2', '3.3', '3.4', '3.5', '3.6', '3.9', '3.10', '4.1', '4.2', '4.5', '4.7', '5.1', '5.3', '5.4']);
async function step(id, title, fn, { critical = !GUARDS.has(id) } = {}) {
  const started = Date.now();
  if (haltedBy) {
    results.push({ id, title, result: 'BLOCKED', evidence: `depends on ${haltedBy}, which failed`, ms: 0 });
    console.log(`BLOCKED  ${id} ${title} (after ${haltedBy})`);
    return;
  }
  try {
    const evidence = await fn();
    results.push({ id, title, result: 'PASS', evidence: String(evidence ?? ''), ms: Date.now() - started });
    console.log(`PASS  ${id} ${title}${evidence ? ' :: ' + evidence : ''}`);
  } catch (error) {
    results.push({ id, title, result: 'FAIL', evidence: String(error?.message ?? error).slice(0, 400), ms: Date.now() - started });
    console.log(`FAIL  ${id} ${title} :: ${error?.stack ?? error}`);
    if (critical) haltedBy = id;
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

// Callable protocol over HTTP to the Functions emulator: the real membershipCallable wrapper runs.
async function call(who, data) {
  const res = await fetch(`http://${functionsHost}/${project}/us-east4/collectorWorkspace`, {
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
    const text = `${error.status ?? ''} ${error.message}`;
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
  `project=${project}; firestore=${firestoreHost}; auth=${authHost}; functions=${functionsHost}`);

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
