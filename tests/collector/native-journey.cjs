// Exercises a native saved visit, a separate lab account and independent review.
// Start only the local Auth, Firestore and Functions emulators. No cloud publisher.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, GeoPoint, Timestamp } = require('firebase-admin/firestore');
const { chromium } = require('playwright');
const projectId = 'central-pa-watershed-dev';
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS, 'true');
assert.equal(process.env.NEXT_PUBLIC_FIREBASE_APP_ID, 'emulator-only-app');
const pw = process.env.WW_MOBILE_TEST_PASSWORD;
assert(pw?.length >= 12, 'Set a random temporary WW_MOBILE_TEST_PASSWORD for the local session');
const app = initializeApp({ projectId }),
  db = getFirestore(app),
  auth = getAuth(app);
const output = process.env.WW_MOBILE_EVIDENCE;
const root = 'http://127.0.0.1:3109';
const action = process.argv[2];
const address = (who) => 'journey-' + who + '@emulator.invalid';
const idFor = (who) => 'journey-' + who;
async function seed() {
  for (const [who, name, role] of [
    ['field', 'Field Team', 'COLLECTOR'],
    ['lab', 'Lab Team', 'COLLECTOR'],
    ['review', 'Review Team', 'QC_REVIEWER'],
  ]) {
    const uid = idFor(who);
    const account = { displayName: name, email: address(who), password: pw, emailVerified: true };
    try {
      await auth.updateUser(uid, account);
    } catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
      await auth.createUser({ uid, ...account });
    }
    await auth.setCustomUserClaims(uid, { role });
    await db
      .doc('users/' + uid)
      .set({
        active: true,
        role,
        verified_email: address(who),
        display_name: name,
        lab_access: who === 'lab',
        updated_at: new Date(),
      });
  }
  for (const [os, siteName, lat, lon] of [
    ['android', 'Alder Brook', 40.79355, -77.8601],
    ['ios', 'Juniper Creek', 40.79371, -77.86015],
  ]) {
    const id = 'journey-' + os;
    await db
      .doc('siteCatalog/' + id)
      .set({
        site_id: id,
        site_code: 'LOCAL-' + os,
        site_name_display: siteName,
        site_name_public: 'Sample site',
        county: 'Centre',
        watershed_name: 'Spring Creek',
        latitude: lat,
        longitude: lon,
        location: new GeoPoint(lat, lon),
        site_tolerance_m: 60,
        updated_at: new Date(),
        active: true,
        publication_approved: true,
      });
  }
  console.log(
    'Isolated device journey ready. Sign in as the field team and save a visit for the matching station.',
  );
}
async function main() {
  const hub = await fetch('http://127.0.0.1:4400/emulators').then((r) => r.json());
  assert.equal(hub.firestore.port, 8080);
  assert.equal(hub.auth.port, 9099);
  assert.equal(hub.functions.port, 5001);
  if (action === 'prepare') return seed();
  assert(['android', 'ios'].includes(action));
  if (process.argv.includes('--wait')) {
    const q = db.collection('submissions').where('site_id', '==', 'journey-' + action);
    assert((await q.get()).empty, 'The device journey needs a fresh emulator.');
    const limit = Date.now() + 360000;
    while ((await q.get()).empty) {
      if (Date.now() > limit) throw new Error('No field visit received in six minutes.');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    // Leave time for the device to verify the acknowledged save and capture its share action.
    await new Promise((resolve) => setTimeout(resolve, 5500));
  }
  return complete(action);
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => deleteApp(app));

const button = (page, name) => page.getByRole('button', { name, exact: true });
async function login(browser, who, route) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(16000);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (
      route.request().method() === 'GET' &&
      ((url.hostname === 'watershedwatch.app' && url.pathname.startsWith('/media/field/')) ||
        /\.(arcgis|arcgisonline)\.com$/.test(url.hostname))
    )
      return route.continue();
    return route.abort();
  });
  await page.goto(root + route);
  await page.locator('input[name=email]').fill(address(who));
  await page.locator('input[name=password]').fill(pw);
  await button(page, 'Sign in').click();
  return page;
}
async function capture(page, name) {
  if (!output) return;
  fs.mkdirSync(output, { recursive: true });
  await page.screenshot({ path: path.join(output, action + '-' + name + '.png'), animations: 'disabled' });
}
async function complete(os) {
  const { eastern } = await import('../../profile/collector_science.mjs');
  const { publishApprovedSubmission } = await import('../../publication/orchestrator.mjs');
  const candidates = await db
    .collection('submissions')
    .where('site_id', '==', 'journey-' + os)
    .get();
  assert.equal(candidates.size, 1, 'Use a fresh emulator and one phone visit per station');
  const original = candidates.docs[0];
  const ref = original.ref,
    revisionId = original.get('current_revision_id');
  const revision = ref.collection('revisions').doc(revisionId);
  const readingRows = async () => (await revision.collection('measurements').get()).docs;
  const prior = await revision.get();
  const initialRows = await readingRows();
  const fieldValue = initialRows.find((m) => m.get('parameter_code') === 'PH')?.get('entered_value');
  const initialTemp = prior.get('temp_entered_value');
  assert.equal(original.get('current_revision_no'), 1);
  const owner = original.get('collector_user_id');
  if (os === 'ios') {
    assert.match((await auth.getUser(owner)).email, /^lab-[0-9a-f]{8}@example\.test$/);
    assert.equal(initialTemp, 14.3);
  } else {
    assert.equal(owner, idFor('field'));
    assert.equal(initialTemp, 11.4);
    assert.equal(fieldValue, 7.15);
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (original.get('status') === 'DRAFT') {
      const page = await login(browser, 'lab', '/collect#' + original.id);
      await button(page, 'Field readings').click();
      if (fieldValue != null) assert.equal(await page.locator('#value-PH').inputValue(), String(fieldValue));
      if (initialTemp != null)
        assert.equal(await page.locator('.cw-temperature input').first().inputValue(), String(initialTemp));
      await capture(page, 'received');
      await button(page, 'Lab and flow').click();
      if (!original.get('desktop_revision_id')) {
        assert.equal(prior.get('collection_stage'), 'LAB_PENDING');
        await button(page, 'Calculate').click();
        await page.getByLabel('Area (m²)').fill('1.50');
        await page.getByLabel('Mean velocity (m/s)').fill('0.25');
        await button(page, 'Use result').click();
        await page.locator('#value-SEDIMENT_MG_L').fill('2.5');
        await page.getByLabel(/sediment.*analyzed/i).fill(eastern(new Date()));
        await page.getByLabel(/sediment.*method/i).fill('Gravimetric');
        await page.getByLabel('Work status').selectOption('LAB_COMPLETED');
        await button(page, 'Save draft').click();
        await page.getByText('Draft saved', { exact: true }).waitFor();
      }
      const acquired = await ref.get();
      assert.equal(acquired.get('desktop_revision_id'), revisionId);
      assert.equal(acquired.get('status'), 'DRAFT');
      await capture(page, 'completed');
      console.log('Web took over the original phone revision. Field values were retained.');
      await button(page, 'Review visit').click();
      await capture(page, 'summary');
      await button(page, 'Submit for review').click();
      await button(page, 'Confirm submission').click();
      await page.getByText(/Submitted for validation/).waitFor();
    }
    for (let i = 0; i < 40; i++) {
      const status = (await ref.get()).get('status');
      if (!['SUBMITTED', 'VALIDATING'].includes(status)) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const status = (await ref.get()).get('status');
    if (status === 'PENDING_REVIEW') {
      const review = await login(browser, 'review', '/review/' + original.id);
      const approve = review.locator('[data-decision="APPROVE"]');
      await approve.waitFor();
      await review.waitForTimeout(850);
      await capture(review, 'review');
      await approve.click();
      const [reply] = await Promise.all([
        review.waitForResponse((r) => r.url().endsWith('/review') && r.request().method() === 'POST'),
        button(review, 'Approve submission').click(),
      ]);
      assert.equal(reply.status(), 200);
    }
    const approved = await ref.get();
    assert.equal(approved.get('status'), 'APPROVED');
    assert.equal(approved.get('reviewer_user_id'), idFor('review'));
    assert.equal(approved.get('collector_user_id'), owner);
    assert.equal(approved.get('current_revision_id'), revisionId);
    assert.equal((await ref.collection('revisions').get()).size, 1);
    assert.equal((await revision.get()).get('temp_entered_value'), initialTemp);
    const stored = await readingRows();
    if (fieldValue != null)
      assert.equal(stored.find((m) => m.get('parameter_code') === 'PH').get('entered_value'), fieldValue);
    let observation, latest;
    const result = await publishApprovedSubmission({
      db,
      Timestamp,
      submissionId: original.id,
      approvedRevisionId: revisionId,
      arcgis: {
        ensureSite: async () => ({ created: true }),
        ensureObservation: async (row) => {
          observation = row;
          return { created: true, objectId: 1 };
        },
        ensureMeasurements: async (rid, features) => {
          assert.equal(rid, revisionId);
          assert.equal(
            features.find((m) => m.attributes.parameter_code === 'SEDIMENT_MG_L').attributes.value,
            2.5,
          );
          return { created: features.length };
        },
        refreshLatestForSite: async (siteFeature, build) => {
          latest = build({ siteFeature, latestObservationFeature: observation, sampleCount: 1 });
          return { objectId: 1, sampleCount: 1 };
        },
      },
    });
    assert.equal(result.status, 'PUBLISHED');
    assert.equal(observation.attributes.discharge_m3_s, 0.375);
    assert.equal(latest.attributes.observation_id, observation.attributes.observation_id);
    console.log(
      os + ' → web → validation → independent QC → in-memory ArcGIS sink passed, same visit, same revision.',
    );
  } finally {
    await browser.close();
  }
}
