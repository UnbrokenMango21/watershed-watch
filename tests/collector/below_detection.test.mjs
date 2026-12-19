// One synthetic workbook through both import paths: the lab Collector staging import and the
// reviewer import. Invented sites and values only. Runs on local emulators.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { collectorWorkspace } from '../../profile/collector.mjs';
import { runWorkbookImport } from '../../profile/workbook_import.mjs';
import { runValidationForSubmission } from '../../validation/orchestrator.mjs';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? ''))
  throw Error('Local emulator required');
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'central-pa-watershed-dev' }, 'bdl-' + randomUUID());
const db = getFirestore(app);
const now = new Date('2026-09-01T20:30Z');
const roles = { lab: 'COLLECTOR', manager: 'ADMIN' };
const auth = {
  getUser: async (uid) => ({ uid, emailVerified: true, disabled: false, email: uid + '@example.org', customClaims: { role: roles[uid] } }),
};
const basis = { nitrate: 'mg-n-l', phosphate: 'mg-p-l' };
const DAY = '2026-03-10';
const HEADERS = ['SiteID', 'SiteName', 'Date', 'Temp_C', 'Nitrate (mg/L as N)', 'Phosphate (mg/L as P)', 'Sediment (mg/L)', 'Chloride (mg/L)'];

/**
 * Main sheet: nitrate is blank but the per-site sheet says "<DL"; phosphate is truly blank on both;
 * sediment is a measured 0; chloride says "BDL" on the main sheet itself.
 */
async function workbook({ perSiteSheet }) {
  const wb = new ExcelJS.Workbook();
  const main = wb.addWorksheet('Combined');
  main.addRow(HEADERS);
  main.addRow(['9', 'Fixture Run', new Date(DAY + 'T00:00:00Z'), 8.5, null, null, 0, 'BDL']);
  if (perSiteSheet) addSiteSheet(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
function addSiteSheet(wb) {
  const site = wb.addWorksheet('9');
  site.addRow(['Date', 'Nitrate (mg/L as N)', 'Phosphate (mg/L as P)', 'Sediment (mg/L)']);
  site.addRow([new Date(DAY + 'T00:00:00Z'), '<DL', null, 0]);
}
async function companionOnly() {
  const wb = new ExcelJS.Workbook();
  addSiteSheet(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function newSite() {
  const site_id = randomUUID();
  await db.collection('siteCatalog').doc(site_id).set({
    site_id, site_name_display: 'Fixture Run', site_name_public: 'Study site', site_code: 'BD' + site_id.slice(0, 4),
    active: true, publication_approved: true, latitude: 40.8, longitude: -77.8, site_tolerance_m: 35, updated_at: now,
  });
  return site_id;
}
async function measurementsOf(submissionId, revisionField = 'current_revision_id') {
  const submission = (await db.collection('submissions').doc(submissionId).get()).data();
  const revision = db.collection('submissions').doc(submissionId).collection('revisions').doc(submission[revisionField]);
  const readings = (await revision.collection('measurements').get()).docs.map((d) => d.data());
  return { notes: (await revision.get()).get('field_notes_original'), byCode: new Map(readings.map((m) => [m.parameter_code, m])) };
}
function checkBelowDetection(record, { companionFile }) {
  const nitrate = record.belowDetection.find((b) => b.parameter_code === 'NITRATE_MG_L');
  assert.equal(nitrate.qualifier, '<DL', 'the companion qualifier is kept exactly as written');
  assert.deepEqual({ kind: nitrate.source.kind, sheet: nitrate.source.sheet, row: nitrate.source.row }, { kind: 'companion', sheet: '9', row: 2 });
  assert.equal(nitrate.source.file, companionFile);
  const chloride = record.belowDetection.find((b) => b.parameter_code === 'CHLORIDE_MG_L');
  assert.equal(chloride.qualifier, 'BDL');
  assert.equal(chloride.source.kind, 'main');
  assert.equal(record.belowDetection.some((b) => b.parameter_code === 'PHOSPHATE_MG_L'), false, 'a blank cell is not below detection');
}
function checkStored({ notes, byCode }) {
  assert.match(notes, /Below detection limit: .*Nitrate \(<DL, .*sheet "9" row 2\)/);
  assert.match(notes, /Chloride \(BDL, sheet "Combined" row 2\)/);
  assert.doesNotMatch(notes, /Phosphate/);
  assert.equal(byCode.has('NITRATE_MG_L'), false, 'below detection is never stored as a number');
  assert.equal(byCode.has('PHOSPHATE_MG_L'), false, 'a blank cell stays missing');
  assert.equal(byCode.get('SEDIMENT_MG_L').entered_value, 0, 'a measured 0 stays the number 0');
  assert.equal(byCode.get('SEDIMENT_MG_L').value, 0);
}

before(async () => {
  for (const [uid, role] of Object.entries(roles))
    await db.collection('users').doc(uid).set({ active: true, role, lab_access: uid === 'lab' });
});
after(async () => {
  await deleteApp(app);
});

for (const variant of [
  { name: 'per-site sheets in the same workbook', perSiteSheet: true, companion: false, file: 'lab.xlsx' },
  { name: 'per-site sheets in a separate companion workbook', perSiteSheet: false, companion: true, file: 'companion workbook' },
]) {
  test(`Collector staging keeps below detection from ${variant.name}, blanks missing and zeros as 0`, async () => {
    const siteId = await newSite();
    const fileBase64 = (await workbook(variant)).toString('base64');
    const bdl = variant.companion ? { bdlBase64: (await companionOnly()).toString('base64') } : {};
    const call = (data) => collectorWorkspace({ db, auth, uid: 'lab', data, now });
    const file = { action: 'import', fileName: 'lab.xlsx', fileBase64 };
    const info = await call({ ...file, mode: 'inspect' });
    const check = { ...file, ...bdl, mode: 'preview', sha: info.sha, sheet: info.sheet, siteMap: { '9|fixture run': siteId }, basis };
    const preview = await call(check);
    assert.deepEqual(preview.issues, []);
    assert.deepEqual(preview.records[0].belowDetection.sort(), ['Chloride', 'Nitrate']);
    assert.equal(preview.belowDetectionCount, 1);
    const { ids } = await call({ ...check, mode: 'stage', selected: [2] });
    checkStored(await measurementsOf(ids[0]));
    const selections = await db.collection('importBatches').doc('wb-' + info.sha.slice(0, 16)).collection('selections').where('actor', '==', 'lab').get();
    const original = selections.docs.map((d) => d.get('originals')[0]).find((o) => o.below_detection?.length);
    checkBelowDetection({ belowDetection: original.below_detection }, { companionFile: variant.file });
  });

  test(`reviewer import keeps below detection from ${variant.name}, blanks missing and zeros as 0`, async () => {
    const siteId = await newSite();
    const data = {
      mode: 'check', fileName: 'lab.xlsx', fileBase64: (await workbook(variant)).toString('base64'),
      siteMap: { '9|fixture run': siteId }, basis,
      ...(variant.companion ? { bdlBase64: (await companionOnly()).toString('base64') } : {}),
    };
    const args = { db, auth, uid: 'manager', data, Timestamp, GeoPoint, runValidationForSubmission, now };
    const checked = await runWorkbookImport(args);
    assert.deepEqual(checked.errors, []);
    assert.equal(checked.belowDetectionCount, 1);
    const { applied } = await runWorkbookImport({ ...args, data: { ...data, mode: 'apply' } });
    assert.equal(applied.created, 1);
    const submission = (await db.collection('submissions').where('site_id', '==', siteId).get()).docs[0];
    checkStored(await measurementsOf(submission.id));
  });
}

test('a value on the main sheet that a companion sheet calls below detection is held for reconciliation', async () => {
  const siteId = await newSite();
  const wb = new ExcelJS.Workbook();
  const main = wb.addWorksheet('Combined');
  main.addRow(HEADERS);
  main.addRow(['9', 'Fixture Run', new Date(DAY + 'T00:00:00Z'), 8.5, 0.4, null, 0, null]);
  addSiteSheet(wb);
  const fileBase64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  const call = (data) => collectorWorkspace({ db, auth, uid: 'lab', data, now });
  const file = { action: 'import', fileName: 'lab.xlsx', fileBase64 };
  const info = await call({ ...file, mode: 'inspect' });
  const preview = await call({ ...file, mode: 'preview', sha: info.sha, sheet: info.sheet, siteMap: { '9|fixture run': siteId }, basis });
  assert.equal(preview.records.length, 0, 'the row is not offered for staging');
  assert.match(preview.issues[0].message, /Nitrate is 0.4 here but below detection on a companion sheet/);
});
