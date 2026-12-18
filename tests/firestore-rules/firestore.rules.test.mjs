import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from '@firebase/rules-unit-testing';
import {
  collection,
  documentId,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  writeBatch,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp
} from 'firebase/firestore';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'central-pa-watershed-dev';
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.resolve(TEST_DIR, '../../firebase/firestore.rules');

let env;

const submissionId = '11111111-1111-4111-8111-111111111111';
const eventId = '22222222-2222-4222-8222-222222222222';
const revisionId = '33333333-3333-4333-8333-333333333333';
const correctionRevisionId = '44444444-4444-4444-8444-444444444444';
const siteId = 'SITE-TEST-001';

const enteredUnits = [
  ['PH', 'pH', ['ph-standard']],
  ['DO_MG_L', 'mg/L', ['mg-o2-l', 'umol-o2-l']],
  ['DO_PERCENT', 'percent', ['percent']],
  ['CONDUCTIVITY_US_CM', 'uS/cm', ['us-cm', 'ms-cm', 's-m']],
  ['TDS_MG_L', 'mg/L', ['mg-l', 'g-l']],
  ['ORP_MV', 'mV', ['mv', 'v']],
  ['CHLORIDE_MG_L', 'mg/L', ['mg-l', 'ug-l']],
  ['SULFATE_MG_L', 'mg/L', ['mg-l', 'ug-l']],
  ['NITRATE_MG_L', 'mg/L as N', ['mg-n-l', 'ug-n-l', 'mg-no3-l', 'ug-no3-l']],
  ['PHOSPHATE_MG_L', 'mg/L as P', ['mg-p-l', 'ug-p-l', 'mg-po4-l', 'ug-po4-l']],
  ['DISCHARGE_M3_S', 'm3/s', ['m3-s', 'l-s', 'ft3-s', 'gal-min']],
];

function nowString() {
  return Timestamp.fromDate(new Date('2026-08-08T20:00:00Z'));
}

function draftSubmission(overrides = {}) {
  return {
    submission_id: submissionId,
    event_id: eventId,
    collector_user_id: 'collector-a',
    site_id: siteId,
    status: 'DRAFT',
    current_revision_id: revisionId,
    current_revision_no: 1,
    latest_collected_at: nowString(),
    created_at: nowString(),
    updated_at: nowString(),
    submitted_at: null,
    schema_version: '0.2.0',
    mobile_app_version: '0.1.0-test',
    ...overrides
  };
}

// A visit as a reviewer or blocking validation returned it: returned_at and updated_at are written together.
function returnedSubmission(overrides = {}) {
  return draftSubmission({ status: 'NEEDS_CORRECTION', returned_at: nowString(), updated_at: nowString(), ...overrides });
}

// Both phone apps create a correction draft in one batch with a parent updated_at write.
function createCorrection(db, ref, data) {
  const batch = writeBatch(db);
  batch.update(doc(db, `submissions/${submissionId}`), { updated_at: serverTimestamp() });
  batch.set(ref, data);
  return batch.commit();
}

function draftRevision(overrides = {}) {
  return {
    revision_id: revisionId,
    revision_no: 1,
    submission_id: submissionId,
    event_id: eventId,
    collector_user_id: 'collector-a',
    site_id: siteId,
    revision_status: 'DRAFT',
    created_at: nowString(),
    submitted_at: null,
    collected_at: nowString(),
    time_known: true,
    time_imputed: false,
    latitude: 40.7934,
    longitude: -77.86,
    gps_accuracy_m: 4.2,
    site_distance_m: 3.1,
    weather_condition: 'Clear',
    water_color: 'Unknown',
    flow_condition: 'Unknown',
    collection_stage: 'READY_FOR_REVIEW',
    data_collected_by: 'Student/researcher',
    test_type: 'In-situ / Field Instrument',
    test_type_other: null,
    method_name: 'Field meter',
    instrument_name: 'Test instrument',
    instrument_other: null,
    temp_entered_value: 68,
    temp_entered_unit: 'F',
    temp_c: 20,
    temp_f: 68,
    field_notes_original: null,
    schema_version: '0.2.0',
    mobile_app_version: '0.1.0-test',
    ...overrides
  };
}

function measurement(id = 'm-1', overrides = {}) {
  return {
    measurement_id: id,
    parameter_code: 'PH',
    display_name: 'pH',
    value: 7.2,
    unit_code: 'pH',
    entered_value: 7.2,
    entered_unit_code: 'ph-standard',
    method_name: 'Field meter',
    instrument_name: 'Test instrument',
    qualifier: null,
    notes: null,
    entered_at: nowString(),
    analysis_stage: 'FIELD',
    analyzed_at: nowString(),
    field_exception_reason: null,
    ...overrides
  };
}

function attachment(id = 'a-1', overrides = {}) {
  return {
    attachment_id: id,
    storage_path: `users/collector-a/submissions/${submissionId}/revisions/${revisionId}/${id}.jpg`,
    content_type: 'image/jpeg',
    size_bytes: 1024,
    kind: 'SITE_PHOTO',
    caption: null,
    created_at: nowString(),
    ...overrides
  };
}

async function seed(pathString, data) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), pathString), data);
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_PATH, 'utf8')
    }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed(`siteCatalog/${siteId}`, { site_id: siteId, site_name_display: 'Spring Creek at Houserville Road Bridge', active: true });
});

after(async () => {
  await env.cleanup();
});

test('anonymous users cannot read siteCatalog', async () => {
  await seed(`siteCatalog/${siteId}`, { site_id: siteId, active: true });
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, `siteCatalog/${siteId}`)));
});

test('authenticated collectors can read mobile-safe siteCatalog', async () => {
  await seed(`siteCatalog/${siteId}`, { site_id: siteId, active: true });
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(getDoc(doc(db, `siteCatalog/${siteId}`)));
});

test('collector can create only their own DRAFT submission', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(setDoc(doc(db, `submissions/${submissionId}`), draftSubmission()));
});

test('collector cannot create a submission owned by another uid', async () => {
  const db = env.authenticatedContext('collector-b').firestore();
  await assertFails(setDoc(doc(db, `submissions/${submissionId}`), draftSubmission()));
});

test('ADMIN can create and manage a submission it owns', async () => {
  const db = env.authenticatedContext('admin-1', { role: 'ADMIN' }).firestore();
  await assertSucceeds(setDoc(
    doc(db, `submissions/${submissionId}`),
    draftSubmission({ collector_user_id: 'admin-1' }),
  ));
  await assertSucceeds(updateDoc(doc(db, `submissions/${submissionId}`), {
    mobile_app_version: '0.1.1-admin-test',
    updated_at: nowString(),
  }));
});

test('collector cannot inject server-owned fields into submission creation', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(doc(db, `submissions/${submissionId}`), draftSubmission({ overall_quality_score: 99 })));
});

test('authenticated collector can preflight a missing submission before first sync', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const snapshot = await assertSucceeds(getDoc(doc(db, `submissions/${submissionId}`)));
  assert.equal(snapshot.exists(), false);
});

test('collector cannot read another collector submission', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-b').firestore();
  await assertFails(getDoc(doc(db, `submissions/${submissionId}`)));
});

test('QC reviewer can read collector submission', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed('users/reviewer-1', { display_name: 'Reviewer One', role: 'QC_REVIEWER', active: true });
  const db = env.authenticatedContext('reviewer-1', { role: 'QC_REVIEWER' }).firestore();
  await assertSucceeds(getDoc(doc(db, `submissions/${submissionId}`)));
});

test('reviewer reads need an active reviewer profile, matching the review API', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'PENDING_REVIEW' }));
  await seed('users/collector-b', { display_name: 'Collector B', role: 'COLLECTOR', active: true });
  const read = (uid, claims) => getDoc(doc(env.authenticatedContext(uid, claims).firestore(), `submissions/${submissionId}`));

  // Claim without a profile, an inactive profile, or a non-reviewer profile: refused.
  await assertFails(read('reviewer-noprofile', { role: 'QC_REVIEWER' }));
  await seed('users/reviewer-inactive', { display_name: 'Inactive', role: 'QC_REVIEWER', active: false });
  await assertFails(read('reviewer-inactive', { role: 'QC_REVIEWER' }));
  await seed('users/reviewer-wrongrole', { display_name: 'Wrong role', role: 'COLLECTOR', active: true });
  await assertFails(read('reviewer-wrongrole', { role: 'QC_REVIEWER' }));
  await assertFails(read('admin-noprofile', { role: 'ADMIN' }));
  // Profile without the claim: refused.
  await seed('users/profile-only', { display_name: 'Profile only', role: 'QC_REVIEWER', active: true });
  await assertFails(read('profile-only', {}));

  // Active reviewer and admin profiles: allowed, and deactivation takes effect at once.
  await seed('users/reviewer-1', { display_name: 'Reviewer One', role: 'QC_REVIEWER', active: true });
  await assertSucceeds(read('reviewer-1', { role: 'QC_REVIEWER' }));
  await seed('users/admin-1', { display_name: 'Admin One', role: 'ADMIN', active: true });
  await assertSucceeds(read('admin-1', { role: 'ADMIN' }));
  const adminDb = env.authenticatedContext('admin-1', { role: 'ADMIN' }).firestore();
  await assertSucceeds(getDoc(doc(adminDb, 'users/collector-b')));
  await seed('users/reviewer-1', { display_name: 'Reviewer One', role: 'QC_REVIEWER', active: false });
  await assertFails(read('reviewer-1', { role: 'QC_REVIEWER' }));
});

test('site history and supervisor export list queries are reviewer-only under the existing rules', async () => {
  const otherSubmissionId = '55555555-5555-4555-8555-555555555555';
  const otherRevisionId = '66666666-6666-4666-8666-666666666666';
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'APPROVED', review_decision: 'APPROVE', reviewed_revision_id: revisionId }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`, measurement('m-1'));
  await seed(`submissions/${otherSubmissionId}`, draftSubmission({ submission_id: otherSubmissionId, collector_user_id: 'collector-b',
    current_revision_id: otherRevisionId, status: 'PENDING_REVIEW' }));
  await seed('users/reviewer-1', { display_name: 'Reviewer One', role: 'QC_REVIEWER', active: true });
  await seed('users/admin-1', { display_name: 'Admin One', role: 'ADMIN', active: true });
  await seed('users/reviewer-inactive', { display_name: 'Inactive', role: 'QC_REVIEWER', active: false });

  // The exact query shapes web/lib/data.ts uses: site_id equality or status-in, paged by document ID.
  const bySite = db => query(collection(db, 'submissions'), where('site_id', '==', siteId), orderBy(documentId(), 'asc'), limit(101));
  const approved = db => query(collection(db, 'submissions'), where('status', 'in', ['APPROVED', 'PUBLISHING', 'PUBLISH_FAILED', 'PUBLISHED']),
    orderBy(documentId(), 'asc'), limit(101));
  const everything = db => query(collection(db, 'submissions'), orderBy(documentId(), 'asc'), limit(101));

  for (const [uid, claims] of [['reviewer-1', { role: 'QC_REVIEWER' }], ['admin-1', { role: 'ADMIN' }]]) {
    const db = env.authenticatedContext(uid, claims).firestore();
    assert.equal((await assertSucceeds(getDocs(bySite(db)))).size, 2);
    assert.deepEqual((await assertSucceeds(getDocs(approved(db)))).docs.map(d => d.id), [submissionId]);
    assert.equal((await assertSucceeds(getDocs(everything(db)))).size, 2);
    assert.equal((await assertSucceeds(getDocs(collection(db, `submissions/${submissionId}/revisions`)))).size, 1);
    assert.equal((await assertSucceeds(getDocs(collection(db, `submissions/${submissionId}/revisions/${revisionId}/measurements`)))).size, 1);
  }

  // A collector cannot list a site or the archive (the result would include another collector's record),
  // and an inactive reviewer profile is refused at once.
  const collectorDb = env.authenticatedContext('collector-a').firestore();
  await assertFails(getDocs(bySite(collectorDb)));
  await assertFails(getDocs(approved(collectorDb)));
  await assertFails(getDocs(everything(collectorDb)));
  const inactiveDb = env.authenticatedContext('reviewer-inactive', { role: 'QC_REVIEWER' }).firestore();
  await assertFails(getDocs(bySite(inactiveDb)));
  await assertFails(getDocs(approved(inactiveDb)));
  await assertFails(getDocs(collection(inactiveDb, `submissions/${otherSubmissionId}/revisions`)));
});

test('collector can transition own submission DRAFT to SUBMITTED', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED', submitted_at: nowString() }));
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(updateDoc(doc(db, `submissions/${submissionId}`), {
    status: 'SUBMITTED',
    submitted_at: serverTimestamp(),
    updated_at: serverTimestamp()
  }));
});

test('collector can persist a non-final DRAFT without trusted final timestamps', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(updateDoc(doc(db, `submissions/${submissionId}`), {
    mobile_app_version: '0.1.1-test',
    updated_at: nowString(),
  }));
});

test('collector cannot forge submission submitted_at with a phone-supplied timestamp', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED', submitted_at: nowString() }));
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    status: 'SUBMITTED',
    submitted_at: nowString(),
    updated_at: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    status: 'SUBMITTED',
    submitted_at: Timestamp.fromDate(new Date('2099-01-01T00:00:00Z')),
    updated_at: serverTimestamp()
  }));
});

test('collector cannot forge final submission updated_at with old or future timestamps', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED', submitted_at: nowString() }));
  const db = env.authenticatedContext('collector-a').firestore();
  for (const forged of [nowString(), Timestamp.fromDate(new Date('2099-01-01T00:00:00Z'))]) {
    await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
      status: 'SUBMITTED',
      submitted_at: serverTimestamp(),
      updated_at: forged,
    }));
  }
});

test('collector can finalize NEEDS_CORRECTION to RESUBMITTED with trusted timestamps', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'NEEDS_CORRECTION', submitted_at: nowString() }));
  await seed(
    `submissions/${submissionId}/revisions/${correctionRevisionId}`,
    draftRevision({ revision_id: correctionRevisionId, revision_no: 2, revision_status: 'SUBMITTED', submitted_at: nowString() }),
  );
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(updateDoc(doc(db, `submissions/${submissionId}`), {
    status: 'RESUBMITTED',
    current_revision_id: correctionRevisionId,
    current_revision_no: 2,
    latest_collected_at: nowString(),
    submitted_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  }));
});

test('collector cannot forge either final timestamp when resubmitting a correction', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'NEEDS_CORRECTION', submitted_at: nowString() }));
  await seed(
    `submissions/${submissionId}/revisions/${correctionRevisionId}`,
    draftRevision({ revision_id: correctionRevisionId, revision_no: 2, revision_status: 'SUBMITTED', submitted_at: nowString() }),
  );
  const db = env.authenticatedContext('collector-a').firestore();
  const update = {
    status: 'RESUBMITTED',
    current_revision_id: correctionRevisionId,
    current_revision_no: 2,
    latest_collected_at: nowString(),
  };
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    ...update,
    submitted_at: nowString(),
    updated_at: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    ...update,
    submitted_at: serverTimestamp(),
    updated_at: nowString(),
  }));
});

test('collector cannot transition DRAFT directly to APPROVED', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    status: 'APPROVED',
    updated_at: nowString()
  }));
});

test('collector cannot mutate stable event_id', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    event_id: 'different-event'
  }));
});

test('submission deletion is denied', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(deleteDoc(doc(db, `submissions/${submissionId}`)));
});

test('collector can create a valid revision under own DRAFT submission', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision()));
});

test('whole-number water temperatures are accepted in either unit', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  const ref = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  // Integer values once hit integer division in the rules (12 C was refused with 53.6 F).
  await assertSucceeds(setDoc(ref, draftRevision({ temp_entered_value: 12, temp_entered_unit: 'C', temp_c: 12, temp_f: 53.6 })));
  await assertSucceeds(setDoc(ref, draftRevision({ temp_entered_value: 50, temp_entered_unit: 'F', temp_c: 10, temp_f: 50 })));
  await assertSucceeds(setDoc(ref, draftRevision({ temp_entered_value: 41, temp_entered_unit: 'F', temp_c: 5, temp_f: 41 })));
  await assertFails(setDoc(ref, draftRevision({ temp_entered_value: 12, temp_entered_unit: 'C', temp_c: 12, temp_f: 54.5 })));
  await assertFails(setDoc(ref, draftRevision({ temp_entered_value: 50, temp_entered_unit: 'F', temp_c: 11, temp_f: 51.8 })));
});

test('collector revision cannot contain server-owned validation map', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({
    validation: { overall_quality_score: 100 }
  })));
});

test('collector revision must match parent site_id', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({ site_id: 'OTHER-SITE' })));
});

test('collector revision rejects malformed GPS, test type and timestamp fields', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({ latitude: '40.7' })));
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({ latitude: 0, longitude: 0 })));
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({ test_type: 'Unknown Method' })));
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({ test_type: 'Other', test_type_other: null })));
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), draftRevision({ collected_at: 'not-a-timestamp' })));
});

test('collector can submit a DRAFT revision', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(updateDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), {
    revision_status: 'SUBMITTED',
    submitted_at: serverTimestamp()
  }));
});

test('collector cannot forge revision submitted_at with a phone-supplied timestamp', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), {
    revision_status: 'SUBMITTED',
    submitted_at: nowString()
  }));
});

test('submitted revision becomes immutable to collector', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'SUBMITTED' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED' }));
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), {
    temp_c: 25
  }));
});

test('collector can create valid measurement while revision is DRAFT', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(setDoc(
    doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`),
    measurement()
  ));
});

test('collector cannot inject unknown fields into a measurement', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(
    doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`),
    measurement('m-1', { overall_quality_score: 100 })
  ));
});

test('measurement rejects invalid parameter codes, units, values and forged ids', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`;
  await assertFails(setDoc(doc(db, path), measurement('m-1', { parameter_code: 'DO_PPM', unit_code: 'mg/L' })));
  await assertFails(setDoc(doc(db, path), measurement('m-1', { parameter_code: 'PH', unit_code: 'mg/L' })));
  await assertFails(setDoc(doc(db, path), measurement('m-1', { value: '7.2' })));
  await assertFails(setDoc(doc(db, path), measurement('forged-id')));
});

test('measurement requires entered value/unit provenance alongside the canonical value/unit', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`;
  await assertSucceeds(setDoc(doc(db, path), measurement('m-1', {
    parameter_code: 'CONDUCTIVITY_US_CM',
    unit_code: 'uS/cm',
    value: 350,
    entered_value: 0.35,
    entered_unit_code: 'ms-cm',
  })));
  await assertFails(setDoc(doc(db, path), measurement('m-1', { entered_value: '7.2' })));
  await assertFails(setDoc(doc(db, path), measurement('m-1', { entered_unit_code: '' })));
  const { entered_value, ...withoutEnteredValue } = measurement('m-1');
  await assertFails(setDoc(doc(db, path), withoutEnteredValue));
});

test('every production parameter accepts every mobile stable entered-unit id', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`;
  for (const [parameterCode, unitCode, stableIds] of enteredUnits) {
    for (const enteredUnitCode of stableIds) {
      await assertSucceeds(setDoc(doc(db, path), measurement('m-1', {
        parameter_code: parameterCode,
        unit_code: unitCode,
        entered_unit_code: enteredUnitCode,
        analysis_stage: ['CHLORIDE_MG_L', 'SULFATE_MG_L', 'NITRATE_MG_L', 'PHOSPHATE_MG_L'].includes(parameterCode) ? 'LAB' : 'FIELD',
      })));
    }
  }
});

test('measurement rejects arbitrary, display-label, and wrong-parameter entered units', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`;
  await assertFails(setDoc(doc(db, path), measurement('m-1', { entered_unit_code: 'anything' })));
  await assertFails(setDoc(doc(db, path), measurement('m-1', {
    parameter_code: 'CONDUCTIVITY_US_CM', unit_code: 'uS/cm', entered_unit_code: 'mS/cm',
  })));
  await assertFails(setDoc(doc(db, path), measurement('m-1', { entered_unit_code: 'ms-cm' })));
});

test('measurement still requires the canonical unit for its parameter', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`;
  await assertFails(setDoc(doc(db, path), measurement('m-1', {
    parameter_code: 'CONDUCTIVITY_US_CM', unit_code: 'mg/L', entered_unit_code: 'ms-cm',
  })));
});

test('attachment metadata requires exact owner-scoped storage path, MIME and size', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/attachments/a-1`;
  await assertSucceeds(setDoc(doc(db, path), attachment()));
  await assertFails(setDoc(doc(db, path), attachment('a-1', { storage_path: 'users/collector-b/forged.jpg' })));
  await assertFails(setDoc(doc(db, path), attachment('a-1', { content_type: 'text/plain' })));
  await assertFails(setDoc(doc(db, path), attachment('a-1', { size_bytes: 0 })));
  await assertFails(setDoc(doc(db, path), attachment('different-id')));
});

test('collector cannot edit measurements after revision submission', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'SUBMITTED' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`, measurement());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(updateDoc(
    doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`),
    { value: 8.8 }
  ));
});

test('collector cannot write validationFlags', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(
    doc(db, `submissions/${submissionId}/revisions/${revisionId}/validationFlags/f-1`),
    { flag_id: 'f-1', severity: 'ERROR', message: 'synthetic' }
  ));
});

test('collector cannot write audit records', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(
    doc(db, `submissions/${submissionId}/audit/a-1`),
    { audit_id: 'a-1', event_type: 'FAKE' }
  ));
});

test('QC reviewer has read-only access and cannot update science workflow envelope', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'PENDING_REVIEW' }));
  const db = env.authenticatedContext('reviewer-1', { role: 'QC_REVIEWER' }).firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), {
    status: 'APPROVED'
  }));
});

test('collector cannot forge any review decision fields', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  const db = env.authenticatedContext('collector-a').firestore();

  for (const forged of [
    { status: 'APPROVED', review_decision: 'APPROVE' },
    { status: 'NEEDS_CORRECTION', review_decision: 'NEEDS_CORRECTION' },
    { status: 'REJECTED', review_decision: 'REJECT' },
    { reviewed_at: serverTimestamp(), reviewer_user_id: 'collector-a' },
  ]) {
    await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), forged));
  }
});

test('QC reviewer browser cannot edit science, create audit, or escalate role', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'PENDING_REVIEW' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`, measurement());
  await seed('users/reviewer-1', { display_name: 'Reviewer One', role: 'QC_REVIEWER', active: true });
  const db = env.authenticatedContext('reviewer-1', { role: 'QC_REVIEWER' }).firestore();

  await assertFails(updateDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}`), { temp_c: 99 }));
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`), { value: 9.9 }));
  await assertFails(setDoc(doc(db, `submissions/${submissionId}/audit/forged`), { event_type: 'REVIEW_APPROVED' }));
  await assertFails(updateDoc(doc(db, 'users/reviewer-1'), { role: 'ADMIN' }));
});

test('collector reads only their own profile and cannot write it directly, even the display name', async () => {
  await seed('users/collector-a', { display_name: 'Collector A', role: 'COLLECTOR', active: true });
  await seed('users/collector-b', { display_name: 'Collector B', role: 'COLLECTOR', active: true });
  const db = env.authenticatedContext('collector-a').firestore();

  await assertSucceeds(getDoc(doc(db, 'users/collector-a')));
  await assertFails(getDoc(doc(db, 'users/collector-b')));
  // The only self-service profile write is the server callable `updateMyDisplayName`.
  await assertFails(updateDoc(doc(db, 'users/collector-a'), { display_name: 'Renamed Directly' }));
  await assertFails(updateDoc(doc(db, 'users/collector-a'), { role: 'ADMIN' }));
  await assertFails(setDoc(doc(db, 'users/collector-new'), { display_name: 'Self Provisioned' }));
});

test('ADMIN browser also uses the server review path and cannot write workflow directly', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission({ status: 'PENDING_REVIEW' }));
  const db = env.authenticatedContext('admin-1', { role: 'ADMIN' }).firestore();
  await assertFails(updateDoc(doc(db, `submissions/${submissionId}`), { status: 'APPROVED' }));
});

test('collector can create a correction revision only when parent is NEEDS_CORRECTION', async () => {
  await seed(`submissions/${submissionId}`, returnedSubmission());
  const db = env.authenticatedContext('collector-a').firestore();
  const correction = doc(db, `submissions/${submissionId}/revisions/${correctionRevisionId}`);
  // A correction draft created without the parent write the apps always send is refused.
  await assertFails(setDoc(correction, draftRevision({ revision_id: correctionRevisionId, revision_no: 2 })));
  await assertSucceeds(createCorrection(db, correction, draftRevision({ revision_id: correctionRevisionId, revision_no: 2 })));
  // Later saves of the same draft are updates.
  await assertSucceeds(createCorrection(db, correction, draftRevision({ revision_id: correctionRevisionId, revision_no: 2, field_notes_original: 'Second save' })));
});

test('default-deny blocks unknown top-level collection writes', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  await assertFails(setDoc(doc(db, 'unknownCollection/x'), { anything: true }));
});

test('test suite sanity check', () => {
  assert.ok(true);
});

test('field collection stays a mutable same-ID cloud draft until laboratory completion and explicit submission', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const parent = doc(db, `submissions/${submissionId}`);
  const revision = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  await assertSucceeds(setDoc(parent, draftSubmission()));
  const emptyScience = { temp_entered_value: null, temp_entered_unit: null, temp_c: null, temp_f: null, instrument_name: null, weather_condition: 'Unknown', water_color: 'Unknown', flow_condition: 'Unknown', collection_stage: 'LAB_PENDING' };
  await assertSucceeds(setDoc(revision, draftRevision(emptyScience)));
  await assertSucceeds(updateDoc(revision, { field_notes_original: 'Field collection completed; analysis pending.' }));
  await assertFails(updateDoc(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertFails(updateDoc(revision, { collection_stage: 'READY_FOR_REVIEW', water_color: '', revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertFails(updateDoc(revision, { temp_c: 0 }));
  await assertSucceeds(updateDoc(revision, { collection_stage: 'LAB_COMPLETED' }));
  const nitrate = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/lab-nitrate`);
  await assertSucceeds(setDoc(nitrate, measurement('lab-nitrate', { parameter_code: 'NITRATE_MG_L', display_name: 'Nitrate', value: 1.2, unit_code: 'mg/L as N', entered_value: 1.2, entered_unit_code: 'mg-n-l', method_name: 'Penn State Lab', instrument_name: null, analysis_stage: 'LAB', analyzed_at: Timestamp.fromDate(new Date('2026-08-09T14:00:00Z')) })));
  await assertSucceeds(updateDoc(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertSucceeds(updateDoc(parent, { status: 'SUBMITTED', submitted_at: serverTimestamp(), updated_at: serverTimestamp() }));
  await assertFails(updateDoc(revision, { temp_c: 10 }));
  await assertFails(updateDoc(nitrate, { value: 9 }));
  const saved = (await getDoc(parent)).data();
  assert.equal(saved.current_revision_id, revisionId);
  assert.equal(saved.current_revision_no, 1);
});

test('water depth is a nonnegative length measurement and cannot use discharge units', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const ref = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/depth`);
  const depth = measurement('depth', { parameter_code: 'WATER_DEPTH_M', display_name: 'Water Depth', value: 0.3, unit_code: 'm', entered_value: 30, entered_unit_code: 'cm', instrument_name: null });
  await assertSucceeds(setDoc(ref, depth));
  await assertFails(setDoc(ref, { ...depth, unit_code: 'm3/s' }));
  await assertFails(setDoc(ref, { ...depth, value: -0.3, entered_value: -30 }));
});

test('v0.2 provenance: laboratory parameters always record it; other parameters record it completely or not at all', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const ref = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`);
  const { analysis_stage, analyzed_at, ...withoutProvenance } = measurement();
  // A non-laboratory value from a laboratory or mixed method leaves provenance unrecorded.
  await assertSucceeds(setDoc(ref, withoutProvenance));
  await assertSucceeds(setDoc(ref, { ...measurement(), analysis_stage: null, analyzed_at: null }));
  await assertFails(setDoc(ref, { ...measurement(), analysis_stage: 'FIELD', analyzed_at: null }));
  await assertFails(setDoc(ref, { ...measurement(), analysis_stage: null }));
  await assertFails(setDoc(ref, { ...measurement(), analysis_stage: 'OFFSITE' }));
  await assertFails(setDoc(ref, { ...measurement(), analyzed_at: '2026-08-08T20:00:00Z' }));
  await assertSucceeds(setDoc(ref, measurement('m-1', { analysis_stage: 'LAB' })));
  const nitrate = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/nitrate`);
  const nitrateValue = measurement('nitrate', { parameter_code: 'NITRATE_MG_L', display_name: 'Nitrate', value: 1.2, unit_code: 'mg/L as N', entered_value: 1.2, entered_unit_code: 'mg-n-l', instrument_name: null });
  const { analysis_stage: s2, analyzed_at: a2, ...nitrateWithoutProvenance } = nitrateValue;
  await assertFails(setDoc(nitrate, nitrateWithoutProvenance));
  await assertSucceeds(setDoc(nitrate, { ...nitrateValue, analysis_stage: 'LAB' }));
});

test('lab-dependent parameters analyzed in the field require a documented exception', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  const db = env.authenticatedContext('collector-a').firestore();
  const ref = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/chloride`);
  const chloride = measurement('chloride', { parameter_code: 'CHLORIDE_MG_L', display_name: 'Chloride', value: 31, unit_code: 'mg/L', entered_value: 31, entered_unit_code: 'mg-l', instrument_name: null });
  await assertFails(setDoc(ref, chloride));
  await assertFails(setDoc(ref, { ...chloride, field_exception_reason: '   ' }));
  await assertSucceeds(setDoc(ref, { ...chloride, field_exception_reason: 'Program-approved chloride test strip protocol.' }));
  await assertFails(setDoc(ref, { ...chloride, analysis_stage: 'LAB', field_exception_reason: 'Not an exception.' }));
  await assertSucceeds(setDoc(ref, { ...chloride, analysis_stage: 'LAB' }));
  const ph = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`);
  await assertFails(setDoc(ph, measurement('m-1', { field_exception_reason: 'pH needs no exception.' })));
});

test('installed 0.1.0 clients keep their original contract during the transition', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const parent = doc(db, `submissions/${submissionId}`);
  const revision = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  const { water_color, flow_condition, collection_stage, ...legacyRevision } = draftRevision({ schema_version: '0.1.0', weather_condition: '' });
  await assertSucceeds(setDoc(parent, draftSubmission({ schema_version: '0.1.0' })));
  await assertFails(setDoc(revision, { ...legacyRevision, temp_entered_value: null, temp_entered_unit: null, temp_c: null, temp_f: null }));
  await assertFails(setDoc(revision, { ...legacyRevision, instrument_name: null }));
  await assertSucceeds(setDoc(revision, legacyRevision));
  const legacyMeasurement = doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`);
  const { analysis_stage, analyzed_at, field_exception_reason, ...legacyValue } = measurement();
  await assertFails(setDoc(legacyMeasurement, measurement()));
  await assertSucceeds(setDoc(legacyMeasurement, legacyValue));
  await assertSucceeds(updateDoc(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertSucceeds(updateDoc(parent, { status: 'SUBMITTED', submitted_at: serverTimestamp(), updated_at: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'submissions/unknown-schema'), draftSubmission({ submission_id: 'unknown-schema', schema_version: '0.4.0' })));
});

test('a revision cannot change schema version to escape its contract', async () => {
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ water_color: '' }));
  const db = env.authenticatedContext('collector-a').firestore();
  const revision = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  await assertFails(updateDoc(revision, { schema_version: '0.1.0', revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertFails(updateDoc(revision, { schema_version: '0.1.0' }));
});

test('a correction follows its observation contract: no downgrade to 0.1.0, legacy may move forward', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const correction = doc(db, `submissions/${submissionId}/revisions/${correctionRevisionId}`);
  const { water_color, flow_condition, collection_stage, ...legacyShape } = draftRevision({ revision_id: correctionRevisionId, revision_no: 2, schema_version: '0.1.0' });
  await seed(`submissions/${submissionId}`, returnedSubmission());
  await assertFails(createCorrection(db, correction, legacyShape));
  await seed(`submissions/${submissionId}`, returnedSubmission({ schema_version: '0.1.0' }));
  await assertSucceeds(createCorrection(db, correction, legacyShape));
  await env.clearFirestore();
  await seed(`siteCatalog/${siteId}`, { site_id: siteId, active: true });
  await seed(`submissions/${submissionId}`, returnedSubmission({ schema_version: '0.1.0' }));
  await assertSucceeds(createCorrection(db, correction, draftRevision({ revision_id: correctionRevisionId, revision_no: 2 })));
});

test('legacy 0.1.0 measurements still require an instrument; 0.2.0 measurements do not', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`;
  const { analysis_stage, analyzed_at, field_exception_reason, ...legacyValue } = measurement();
  await seed(`submissions/${submissionId}`, draftSubmission({ schema_version: '0.1.0' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ schema_version: '0.1.0' }));
  await assertFails(setDoc(doc(db, path), { ...legacyValue, instrument_name: null }));
  await assertFails(setDoc(doc(db, path), { ...legacyValue, instrument_name: '' }));
  await assertSucceeds(setDoc(doc(db, path), legacyValue));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  await assertSucceeds(setDoc(doc(db, path), measurement('m-1', { instrument_name: null })));
});

// Schema 0.3.0 (supervisor email 2026-10-20): visual inspection vocabularies, optional riparian
// buffer / air temperature / organization, and ORP retired for new observations.
function v3Revision(overrides = {}) {
  return draftRevision({
    schema_version: '0.3.0', weather_condition: 'Sunny/Clear', water_color: null, water_clarity: 'Slightly turbid',
    flow_condition: 'Normal', precipitation: 'Light', riparian_buffer: 'Good (51-75%)', air_temp_entered_value: 59,
    air_temp_entered_unit: 'F', air_temp_c: 15, collector_organization: 'Example University', instrument_name: null, ...overrides,
  });
}

test('v0.3 revisions: supervisor vocabularies, optional context and the trusted submission path', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const parent = doc(db, `submissions/${submissionId}`);
  const revision = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  await assertSucceeds(setDoc(parent, draftSubmission({ schema_version: '0.3.0' })));
  // Optional context is validated on every write; missing values are null.
  await assertFails(setDoc(revision, v3Revision({ water_color: 'Clear' })));
  await assertFails(setDoc(revision, v3Revision({ riparian_buffer: 'Mostly trees' })));
  await assertFails(setDoc(revision, v3Revision({ collector_organization: '' })));
  await assertFails(setDoc(revision, v3Revision({ collector_organization: 'x'.repeat(201) })));
  await assertFails(setDoc(revision, v3Revision({ air_temp_c: null })));
  await assertFails(setDoc(revision, v3Revision({ air_temp_c: 20 })));
  await assertFails(setDoc(revision, v3Revision({ air_temp_entered_value: 60, air_temp_entered_unit: 'C', air_temp_c: 60 })));
  await assertSucceeds(setDoc(revision, v3Revision({ riparian_buffer: null, collector_organization: null, air_temp_entered_value: null, air_temp_entered_unit: null, air_temp_c: null, weather_condition: '', precipitation: '' })));
  await assertSucceeds(setDoc(revision, v3Revision()));
  // Final submission requires the four visual observations in the 0.3.0 vocabularies.
  for (const invalid of [{ weather_condition: 'Clear' }, { flow_condition: 'Moderate' }, { water_clarity: '' }, { precipitation: 'Drizzle' }]) {
    await assertSucceeds(setDoc(revision, v3Revision(invalid)));
    await assertFails(updateDoc(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  }
  await assertSucceeds(setDoc(revision, v3Revision({ weather_condition: 'Unknown', water_clarity: 'Unknown', flow_condition: 'Unknown', precipitation: 'Unknown' })));
  await assertSucceeds(updateDoc(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
  await assertSucceeds(updateDoc(parent, { status: 'SUBMITTED', submitted_at: serverTimestamp(), updated_at: serverTimestamp() }));
  await assertFails(updateDoc(revision, { collector_organization: 'Changed later' }));
});

test('earlier contracts never carry 0.3.0 fields, and 0.3.0 never falls back to Water Color', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const revision = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  await seed(`submissions/${submissionId}`, draftSubmission());
  for (const field of [{ water_clarity: 'Clear' }, { precipitation: 'None' }, { riparian_buffer: 'Poor (<25%)' }, { collector_organization: 'Org' }, { air_temp_entered_value: 10, air_temp_entered_unit: 'C', air_temp_c: 10 }]) {
    await assertFails(setDoc(revision, draftRevision(field)));
  }
  await assertSucceeds(setDoc(revision, draftRevision()));
  // A 0.2.0 vocabulary on a 0.3.0 record cannot be submitted.
  await env.clearFirestore();
  await seed(`siteCatalog/${siteId}`, { site_id: siteId, active: true });
  await seed(`submissions/${submissionId}`, draftSubmission({ schema_version: '0.3.0' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, v3Revision({ weather_condition: 'Clear', water_color: null, water_clarity: null, flow_condition: 'Low', precipitation: null }));
  await assertFails(updateDoc(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() }));
});

test('a mutable 0.2.0 draft may move forward to 0.3.0; submitted revisions and downgrades may not', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const revision = doc(db, `submissions/${submissionId}/revisions/${revisionId}`);
  await seed(`submissions/${submissionId}`, draftSubmission());
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  await assertSucceeds(setDoc(revision, v3Revision()));
  await assertFails(setDoc(revision, draftRevision()), 'no move back to 0.2.0');
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision({ revision_status: 'SUBMITTED', submitted_at: nowString() }));
  await assertFails(setDoc(revision, v3Revision({ revision_status: 'SUBMITTED', submitted_at: nowString() })));
  // Corrections move older observations forward to 0.3.0, never a 0.3.0 observation back.
  const correction = doc(db, `submissions/${submissionId}/revisions/${correctionRevisionId}`);
  for (const previous of ['0.1.0', '0.2.0']) {
    await seed(`submissions/${submissionId}`, returnedSubmission({ schema_version: previous }));
    await assertSucceeds(createCorrection(db, correction, v3Revision({ revision_id: correctionRevisionId, revision_no: 2 })));
    await env.withSecurityRulesDisabled(async (ctx) => deleteDoc(doc(ctx.firestore(), `submissions/${submissionId}/revisions/${correctionRevisionId}`)));
  }
  await seed(`submissions/${submissionId}`, returnedSubmission({ schema_version: '0.3.0' }));
  await assertFails(createCorrection(db, correction, draftRevision({ revision_id: correctionRevisionId, revision_no: 2 })));
  await assertSucceeds(createCorrection(db, correction, v3Revision({ revision_id: correctionRevisionId, revision_no: 2 })));
});

test('ORP is retired for new 0.3.0 observations but kept for readings carried forward from earlier contracts', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const path = `submissions/${submissionId}/revisions/${revisionId}/measurements/m-orp`;
  const orp = measurement('m-orp', { parameter_code: 'ORP_MV', display_name: 'ORP', value: -122.4, unit_code: 'mV', entered_value: -0.1224, entered_unit_code: 'v' });
  await seed(`submissions/${submissionId}`, draftSubmission({ schema_version: '0.3.0' }));
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, v3Revision());
  await assertFails(setDoc(doc(db, path), orp));
  await assertSucceeds(setDoc(doc(db, `submissions/${submissionId}/revisions/${revisionId}/measurements/m-1`), measurement('m-1', { instrument_name: null })));
  for (const previous of ['0.1.0', '0.2.0']) {
    await seed(`submissions/${submissionId}`, draftSubmission({ schema_version: previous }));
    await assertSucceeds(setDoc(doc(db, path), orp));
  }
  await seed(`submissions/${submissionId}/revisions/${revisionId}`, draftRevision());
  await assertSucceeds(setDoc(doc(db, path), orp), '0.2.0 revisions keep ORP');
});

test('explicit verified lab membership reads science only and desktop adoption fences stale mobile writes', async () => {
  const path = 'submissions/' + submissionId;
  await seed(path,draftSubmission({ desktop_revision_id:revisionId }));
  await seed(path+'/revisions/'+revisionId,draftRevision());
  await seed('users/lab',{active:true,lab_access:true,role:'COLLECTOR'});
  const lab = env.authenticatedContext('lab',{email_verified:true}).firestore();
  const phone = env.authenticatedContext('collector-a').firestore();
  await assertSucceeds(getDoc(doc(lab,path)));
  await assertSucceeds(getDoc(doc(lab,path+'/revisions/'+revisionId)));
  await assertFails(getDoc(doc(lab,path+'/internalNotes/secret')));
  await assertFails(updateDoc(doc(lab,path),{status:'APPROVED'}));
  await assertFails(updateDoc(doc(phone,path),{updated_at:serverTimestamp()}));
  await assertFails(deleteDoc(doc(phone,path+'/revisions/'+revisionId)));
  await assertFails(setDoc(doc(phone,path+'/revisions/'+revisionId+'/measurements/m-1'),measurement()));
  await assertFails(getDoc(doc(env.authenticatedContext('lab',{email_verified:false}).firestore(),path)));
  await seed('users/lab',{active:false,lab_access:true,role:'COLLECTOR'});
  await assertFails(getDoc(doc(lab,path)));
});

test('a complete phone draft becomes visible at once and can be submitted atomically', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const parent = doc(db, 'submissions', submissionId);
  const revision = doc(parent, 'revisions', revisionId);
  const draft = writeBatch(db);
  draft.set(parent, draftSubmission({ schema_version: '0.3.0' }));
  draft.set(revision, v3Revision());
  // Exercise the multi-write document-access budget with more fields than a typical phone.
  for (let i = 0; i < 16; i++) draft.set(doc(revision, 'measurements', 'm-' + i), measurement('m-' + i));
  await assertSucceeds(draft.commit());
  const final = writeBatch(db);
  final.update(revision, { revision_status: 'SUBMITTED', submitted_at: serverTimestamp() });
  final.update(parent, { status: 'SUBMITTED', submitted_at: serverTimestamp(), updated_at: serverTimestamp() });
  await assertSucceeds(final.commit());
  await assertFails(updateDoc(doc(revision, 'measurements', 'm-1'), {value: 8}));
});

test('a failed measurement rolls back its draft, and a stale phone cannot clear desktop ownership', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const parent = doc(db, 'submissions', submissionId);
  const revision = doc(parent, 'revisions', revisionId);
  const draft = writeBatch(db);
  draft.set(parent, draftSubmission({ schema_version: '0.3.0' }));
  draft.set(revision, v3Revision());
  draft.set(doc(revision, 'measurements', 'm-1'), measurement('m-1', {unit_code: 'wrong'}));
  await assertFails(draft.commit());
  assert.equal((await getDoc(parent)).exists(), false);
  await seed(parent.path, draftSubmission({ desktop_revision_id: revisionId }));
  await seed(revision.path, draftRevision());
  const overwrite = writeBatch(db);
  overwrite.set(parent, draftSubmission());
  overwrite.set(revision, draftRevision({ field_notes_original: 'stale' }));
  await assertFails(overwrite.commit());
  assert.equal((await getDoc(parent)).get('desktop_revision_id'), revisionId);
});

test('phone cannot repoint a draft or resubmit a prior revision to skip correction', async () => {
  const db = env.authenticatedContext('collector-a').firestore();
  const parent = doc(db, 'submissions', submissionId);
  await seed(parent.path, draftSubmission());
  await assertFails(updateDoc(parent, {current_revision_no: 16, current_revision_id: correctionRevisionId}));
  await seed(parent.path, draftSubmission({ status:'NEEDS_CORRECTION', submitted_at: nowString() }));
  await seed(doc(parent, 'revisions', revisionId).path, draftRevision({ revision_status:'SUBMITTED', submitted_at:nowString() }));
  await assertFails(updateDoc(parent, {status:'RESUBMITTED', submitted_at:serverTimestamp(),updated_at:serverTimestamp()}));
});
