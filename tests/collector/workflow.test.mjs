import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { collectorWorkspace } from '../../profile/collector.mjs';
import { localDate } from '../../profile/collector_science.mjs';
import { runValidationForSubmission } from '../../validation/orchestrator.mjs';
import { applyReviewDecision } from '../../web/lib/reviewSubmission.mjs';
import { publishApprovedSubmission } from '../../publication/orchestrator.mjs';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? ''))
  throw Error('Local emulator required');
const app = initializeApp(
  { projectId: process.env.GCLOUD_PROJECT || 'central-pa-watershed-dev' },
  'collector-' + randomUUID(),
);
const db = getFirestore(app);
const auth = {
  getUser: async (uid) => ({
    uid,
    emailVerified: true,
    email: uid + '@example.org',
    customClaims: { role: uid === 'manager' ? 'ADMIN' : uid === 'supervisor' ? 'QC_REVIEWER' : 'COLLECTOR' },
  }),
};
const siteId = randomUUID(),
  now = new Date('2026-09-01T20:30Z');
const call = (uid, data) => collectorWorkspace({ db, auth, uid, data, now });
const site = {
  site_id: siteId,
  site_name_display: 'Research Creek',
  site_name_public: 'Study site',
  site_code: 'W01',
  active: true,
  publication_approved: true,
  latitude: 40.8,
  longitude: -77.8,
  site_tolerance_m: 35,
  updated_at: now,
};
const changes = {
  collected: '2026-08-20T10:15',
  latitude: 40.8,
  longitude: -77.8,
  gps_accuracy_m: 10,
  data_collected_by: 'Field team',
  test_type: 'Mixed In-situ + Lab',
  weather_condition: 'Cloudy',
  water_clarity: 'Clear',
  precipitation: 'None',
  flow_condition: 'Normal',
  method_name: 'Field meter',
  collection_stage: 'LAB_PENDING',
  readings: { PH: { value: 7, unit: 'ph-standard' } },
};
before(async () => {
  await db.collection('siteCatalog').doc(siteId).set(site);
  for (const uid of ['field', 'lab', 'outsider', 'manager', 'supervisor'])
    await db
      .collection('users')
      .doc(uid)
      .set({
        active: true,
        role: uid === 'manager' ? 'ADMIN' : uid === 'supervisor' ? 'QC_REVIEWER' : 'COLLECTOR',
        lab_access: ['field', 'lab'].includes(uid),
      });
});
after(async () => {
  await deleteApp(app);
});

test('Eastern date precision and daylight saving checks', () => {
  assert.equal(localDate('2026-07-10').toISOString(), '2026-07-10T16:00:00.000Z');
  assert.throws(() => localDate('2026-02-30'));
  assert.throws(() => localDate('2026-03-08T02:15'));
  assert.throws(() => localDate('2026-11-01T01:15'));
});

test('collector → shared lab → validation → independent review → isolated publisher, including correction', async () => {
  const { id } = await call('field', { action: 'create', siteId, changes });
  const ref = db.collection('submissions').doc(id);
  const open = () => call('lab', { action: 'open', id });
  const submit = async () => call('lab', { action: 'submit', id, version: (await open()).version });
  for (const request of [{ action: 'config' }, { action: 'open', id }, { action: 'rows', ids: [id] }, { action: 'create', siteId, changes }])
    await assert.rejects(call('outsider', request), { code: 'permission-denied' });
  await assert.rejects(call('field', { action: 'create', siteId, changes }), /already exists/);
  await assert.rejects(submit(), /pending/);
  const original = await open();
  const save = (version, changes) => call('lab', { action: 'save', id, version, changes });
  await assert.rejects(save(original.version, { status: 'APPROVED' }), /Unsupported/);
  await save(original.version, {
    collection_stage: 'LAB_COMPLETED',
    readings: {
      DISCHARGE_M3_S: { value: 500, unit: 'l-s', method: 'Velocity area' },
      SEDIMENT_MG_L: {
        value: 0,
        unit: 'mg-l',
        method: 'Gravimetric',
        stage: 'LAB',
        analyzed: '2026-08-21T11:00',
      },
      NITRATE_MG_L: {
        value: 6.2,
        unit: 'mg-no3-l',
        method: 'Ion chromatography',
        stage: 'LAB',
        analyzed: '2026-08-21T11:30',
      },
    },
  });
  const beforeImage = (await ref.collection('draftHistory').doc(original.version).get()).data();
  assert.equal(beforeImage.readings[0].entered_value, 7);
  assert.equal(beforeImage.revision.data_collected_by, undefined);
  assert.equal(beforeImage.revision.collector_organization, undefined);
  await assert.rejects(save(original.version, {}), /changed/);
  await submit();
  const validate = () => runValidationForSubmission({ db, Timestamp, submissionId: id, now });
  assert.equal((await validate()).final_status, 'PENDING_REVIEW');
  const first = (await ref.get()).get('current_revision_id');
  const decide = (expectedRevisionId, reviewerUid, decision) =>
    applyReviewDecision({
      db,
      Timestamp,
      submissionId: id,
      expectedRevisionId,
      reviewerUid,
      reviewerRole: 'QC_REVIEWER',
      decision,
      reason: 'Check against notes',
      now,
    });
  await assert.rejects(decide(first, 'lab', 'APPROVE'), /Another reviewer/);
  await assert.rejects(decide(first, 'field', 'APPROVE'), /Another reviewer/);
  const published = [];
  const publisher = (revisionId) =>
    publishApprovedSubmission({
      db,
      Timestamp,
      submissionId: id,
      approvedRevisionId: revisionId,
      arcgis: {
        ensureSite: async () => ({}),
        ensureObservation: async (row) => {
          published.push(row);
          return { created: true, objectId: 1 };
        },
        ensureMeasurements: async (_, ms) => {
          assert.equal(ms.find((m) => m.attributes.parameter_code === 'SEDIMENT_MG_L').attributes.value, 0);
        },
        refreshLatestForSite: async () => ({ objectId: 1 }),
      },
    });
  await assert.rejects(publisher(first));
  assert.equal(published.length, 0);
  await decide(first, 'reviewer', 'NEEDS_CORRECTION');
  const correct = async (value) => {
    await save((await open()).version, {
      revision_note: 'Notebook correction',
      readings: { PH: { value, unit: 'ph-standard' } },
    });
    await submit();
    assert.equal((await validate()).final_status, 'PENDING_REVIEW');
    return (await ref.get()).get('current_revision_id');
  };
  const second = await correct(7.2);
  assert.notEqual(first, second);
  await assert.rejects(decide(first, 'reviewer', 'APPROVE'));
  await decide(second, 'reviewer', 'APPROVE');
  assert.equal((await publisher(second)).status, 'PUBLISHED');
  assert.equal(published[0].attributes.discharge_m3_s, 0.5);
  const third = await correct(7.3);
  await decide(third, 'reviewer', 'APPROVE');
  await publisher(third);
  assert.equal(
    published[0].attributes.observation_id.slice(0, 32),
    published[1].attributes.observation_id.slice(0, 32),
  );
  assert.deepEqual(
    (await open()).history.map((x) => x.data.readings.PH.value),
    [7.3, 7.2, 7],
  );
  assert.equal((await ref.get()).get('collector_user_id'), 'field');
});

test('draft staging blocks a replay, holds unmatched sites and ignores source approval labels', async () => {
  const csv =
    'SiteID,SiteName,Date,Review Status,Temp_C,Sediment (mg/L)\n1,Research Creek,2026-02-01,approved,10,0\n2,Unmapped,2026-02-01,approved,15,2\n1,Research Creek,2026-02-03,approved,10,-1';
  const payload = {
    action: 'import',
    fileBase64: Buffer.from(csv).toString('base64'),
    fileName: 'example.csv',
    mode: 'inspect',
  };
  await assert.rejects(call('outsider', payload), { code: 'permission-denied' });
  const result = await call('lab', payload);
  const check = {
    ...payload,
    sha: result.sha,
    siteMap: { '1|research creek': siteId },
    basis: { nitrate: 'mg-n-l', phosphate: 'mg-p-l' },
    mode: 'preview',
  };
  const preview = await call('lab', check);
  assert.equal(preview.issues.length, 2);
  assert.equal(preview.records.length, 1);
  const stage = { ...check, mode: 'stage', selected: [2] };
  const { ids } = await call('lab', stage);
  const visit = await call('lab', { action: 'open', id: ids[0] });
  assert.equal(visit.status, 'DRAFT');
  assert.equal(visit.data.readings.SEDIMENT_MG_L.value, 0);
  assert.equal(visit.data.readings.SEDIMENT_MG_L.analyzed, '');
  await assert.rejects(call('lab', stage), /matches an existing/);
  assert.deepEqual((await call('lab', check)).records[0].matches, ids);
});

test('two collectors racing to create the same day produce one visit across desktop and reviewer import', async () => {
  const create = (uid) =>
    call(uid, { action: 'create', siteId, changes: { ...changes, collected: '2026-02-20T23:30' } });
  const results = await Promise.allSettled([create('lab'), create('field')]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  const { runWorkbookImport } = await import('../../profile/workbook_import.mjs');
  const { GeoPoint } = await import('firebase-admin/firestore');
  const data = {
    mode: 'check',
    fileName: 'duplicate.csv',
    fileBase64: Buffer.from(
      'SiteID,SiteName,Date,Temp_C\n1,Research Creek,2026-02-20,1\n1,Research Creek,2026-02-21,2',
    ).toString('base64'),
    siteMap: { '1|research creek': siteId },
    basis: { nitrate: 'mg-n-l', phosphate: 'mg-p-l' },
  };
  const args = { db, auth, uid: 'manager', data, Timestamp, GeoPoint, runValidationForSubmission, now };
  assert.equal((await runWorkbookImport(args)).existing, 1);
  const { applied } = await runWorkbookImport({ ...args, data: { ...data, mode: 'apply' } });
  assert.equal(applied.skipped, 1);
  assert.equal(applied.created, 1);
  const replay = await runWorkbookImport({ ...args, data: { ...data, mode: 'apply' } });
  assert.equal(replay.applied.skipped, 2);
  assert.equal(replay.applied.created, 0);
  const records = await db.collection('submissions').where('site_id', '==', siteId).get();
  const imported = records.docs.find((d) => d.get('import_batch_id') === applied.batchId);
  assert.deepEqual(imported.get('science_editors'), ['manager']);
  const revision = await imported.ref.collection('revisions').doc(imported.get('current_revision_id')).get();
  assert.ok(revision.get('location') instanceof GeoPoint);
});

test('the sheet reads many visits at once and a save through it keeps the phone out', async () => {
  const make = (day) => call('field', { action: 'create', siteId, changes: { ...changes, collected: day } });
  const [a, b] = [(await make('2026-05-05')).id, (await make('2026-05-06')).id];
  const { rows } = await call('supervisor', { action: 'rows', ids: [a, 'missing-visit', b] });
  assert.deepEqual(rows.map((r) => r.id), [a, 'missing-visit', b]);
  assert.match(rows[1].error, /unavailable/);
  assert.equal(rows[0].data.readings.PH.value, 7);
  assert.equal(rows[0].version, (await call('lab', { action: 'open', id: a })).version, 'one version works in both screens');
  await call('supervisor', { action: 'save', id: a, version: rows[0].version, changes: { readings: { TDS_MG_L: { value: 41, unit: 'mg-l' } } } });
  const saved = (await db.collection('submissions').doc(a).get()).data();
  assert.ok(saved.desktop_revision_id);
  assert.ok(saved.science_editors.includes('supervisor'), 'a supervisor who edits a visit cannot review it');
  await assert.rejects(call('lab', { action: 'save', id: a, version: rows[0].version, changes: {} }), { code: 'aborted' });
  await assert.rejects(call('lab', { action: 'rows', ids: Array.from({ length: 41 }, (_, i) => 'v' + i) }), { code: 'invalid-argument' });
});

test('an Excel export reads back through the importer with the same values', async () => {
  const columns = ['SiteID', 'SiteName', 'Date', 'Temp_C', 'PH', 'Nitrate (mg/L as N)', 'Sediment (mg/L)', 'Notes', 'Visit ID'].map((title) => ({ title, kind: title === 'Date' ? 'date' : 'text' }));
  const rows = [['W01', 'Research Creek', '2026-02-11T09:05', 0, 7.25, 0.4, null, '=1+1', 'abc'], ['W01', 'Research Creek', '2026-02-12', 11.5, null, null, 12.21052631578947, null, null]];
  await assert.rejects(call('outsider', { action: 'workbook', columns, rows }), { code: 'permission-denied' });
  const { fileBase64 } = await call('lab', { action: 'workbook', columns, rows });
  const file = { action: 'import', fileBase64, fileName: 'export.xlsx' };
  const info = await call('lab', { ...file, mode: 'inspect' });
  assert.deepEqual(info.errors, []);
  assert.deepEqual(info.skipped, ['Notes', 'Visit ID']);
  const check = { ...file, mode: 'preview', sha: info.sha, siteMap: { 'W01|research creek': siteId }, basis: { nitrate: 'mg-no3-l', phosphate: 'mg-p-l' } };
  await assert.rejects(call('lab', check), /states its basis/);
  check.basis.nitrate = 'mg-n-l';
  const preview = await call('lab', check);
  assert.deepEqual(preview.issues, []);
  assert.deepEqual(preview.records.map((r) => [r.day, r.values]), [['2026-02-11', 3], ['2026-02-12', 2]]);
});

test('ending lab access stops work that was already open', async () => {
  const { id } = await call('field', { action: 'create', siteId, changes: { ...changes, collected: '2026-05-09' } });
  const opened = await call('lab', { action: 'open', id });
  await db.collection('users').doc('lab').update({ lab_access: false });
  await assert.rejects(call('lab', { action: 'save', id, version: opened.version, changes: { field_notes_original: 'Update' } }), { code: 'permission-denied' });
  await db.collection('users').doc('lab').update({ lab_access: true });
});

 test('spreadsheet create retries return the original visit and reject a changed request', async () => {
  const requestId = 'new-72fd6acd-2168-4c88-95f6-40877ae4d733';
  const data = { action: 'create', siteId, requestId, changes: { ...changes, collected: '2026-05-19' } };
  const [a, b] = await Promise.all([call('field', data), call('field', data)]);
  assert.equal(a.id, b.id);
  assert.equal((await call('field', data)).id, a.id);
  await assert.rejects(call('field', { ...data, changes: { ...data.changes, collected: '2026-05-20' } }), /already saved a different visit/);
  await assert.rejects(call('field', { ...data, requestId: 'invalid' }), /Invalid creation request identifier/);
});
