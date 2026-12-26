// How the Data page behaves with thousands of visits. Emulators and invented data only. Not part of CI:
//   COLLECTOR_SCALE=3000 node tests/collector/scale.cjs   (inside the same emulators and server as verify_collector.sh)
const { strict: assert } = require('node:assert');
const { chromium } = require('playwright');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
assert.equal(process.env.GCLOUD_PROJECT, 'demo-watershed-collector');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
const total = Number(process.env.COLLECTOR_SCALE ?? 3000), password = 'A!6-scale-' + Date.now();
(async () => {
  const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }), db = getFirestore(app), auth = getAuth(app);
  await auth.createUser({ uid: 'scale', email: 'scale@example.org', emailVerified: true, displayName: 'Scale', password });
  await auth.setCustomUserClaims('scale', { role: 'COLLECTOR' });
  await db.doc('users/scale').set({ active: true, role: 'COLLECTOR', display_name: 'Scale', lab_access: true });
  for (let s = 0; s < 6; s++) await db.doc('siteCatalog/s' + s).set({ site_id: 's' + s, site_name_display: 'Scale ' + s, site_code: 'X' + s, active: true, latitude: 40.8, longitude: -77.8, site_tolerance_m: 40 });
  const writer = db.bulkWriter();
  for (let i = 0; i < total; i++) {
    const at = new Date(Date.UTC(2026, 11, 1, 15) - i * 8 * 3600_000), id = 'v' + i, rev = 'r' + i, site = 's' + (i % 6);
    const link = { submission_id: id, event_id: 'e' + i, collector_user_id: 'scale', site_id: site, schema_version: '0.3.0', mobile_app_version: 'collector-web-1' };
    const status = i % 100 === 0 ? 'DRAFT' : 'PUBLISHED';
    writer.set(db.doc('submissions/' + id), { ...link, status, current_revision_id: rev, current_revision_no: 1, latest_collected_at: at, created_at: at, updated_at: at });
    writer.set(db.doc(`submissions/${id}/revisions/${rev}`), { ...link, revision_id: rev, revision_no: 1, revision_status: status === 'DRAFT' ? 'DRAFT' : 'SUBMITTED', collected_at: at, created_at: at, time_known: true, collection_stage: 'DRAFT', temp_entered_value: 12, temp_entered_unit: 'C' });
    writer.set(db.doc(`submissions/${id}/revisions/${rev}/measurements/ph`), { measurement_id: 'ph', parameter_code: 'PH', entered_value: 7, entered_unit_code: 'ph-standard', value: 7, unit_code: 'pH' });
  }
  await writer.close();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.goto('http://127.0.0.1:3100/collect');
  await page.locator('input[name=email]').fill('scale@example.org');
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const started = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('.sheet-row').length > 5, null, { timeout: 60000 });
  const first = Date.now() - started;
  await page.waitForFunction(() => /^\d+ visits$/.test(document.querySelector('.sheet-foot span')?.textContent ?? ''), null, { timeout: 90000 });
  const count = async () => Number.parseInt(await page.locator('.sheet-foot span').first().innerText(), 10);
  const loaded = await count(), all = Date.now() - started;
  const drawn = await page.locator('.sheet-row').count();
  const drafts = Math.ceil(total / 100), recentDrafts = Math.ceil(200 / 100);
  assert.equal(loaded, 200 + drafts - recentDrafts, 'the newest visits and every unfinished one');
  assert(drawn < 60, 'only rows near the screen are drawn');
  const slowest = await page.evaluate(async () => {
    const grid = document.querySelector('.sheet-grid');
    let worst = 0;
    for (let i = 0; i < 60; i++) { const t = performance.now(); grid.scrollTop = (i * 137) % grid.scrollHeight; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); worst = Math.max(worst, performance.now() - t); }
    return worst;
  });
  await page.getByRole('button', { name: 'Show older visits' }).click();
  await page.waitForFunction((n) => Number.parseInt(document.querySelector('.sheet-foot span').textContent, 10) > n, loaded, { timeout: 60000 });
  await page.waitForFunction(() => /^\d+ visits$/.test(document.querySelector('.sheet-foot span')?.textContent ?? ''), null, { timeout: 90000 });
  console.log(JSON.stringify({ total, loaded, afterOlder: await count(), drawn, firstRowsMs: first, allLoadedMs: all, slowestScrollMs: Math.round(slowest) }));
  await browser.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
