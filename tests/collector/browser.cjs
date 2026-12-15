// Run against an isolated, disposable demo project only. No Firebase production credentials required.
const { strict: assert } = require('node:assert');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, GeoPoint } = require('firebase-admin/firestore');
const golden = require('../mobile-contract-fixtures/mobile_golden.json').serializationCases[0].expected;
const projectId = 'demo-watershed-collector';
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS, 'true');
const app = initializeApp({ projectId }),
  db = getFirestore(app),
  auth = getAuth(app);
const output = process.env.COLLECTOR_CAPTURE_DIR;
if (output) fs.mkdirSync(output, { recursive: true });
const root = 'http://127.0.0.1:3100';
const pw = 'A!6-' + randomUUID();
const names = {
  field: 'Field team',
  lab: 'Lab team',
  review: 'Review team',
  manager: 'Manager',
  guest: 'New collector',
};
const address = (name) => name + '@example.org';
const sites = ['Mill Creek', 'North Fork', 'Cedar Run', 'Stone Bridge', 'Spring Hollow'];
const id = '11111111-1111-4111-8111-111111111111';
const fixture = (raw, overrides) =>
  Object.fromEntries(
    Object.entries({ ...raw, ...overrides }).map(([k, v]) => [k, k.endsWith('_at') && v ? new Date(v) : v]),
  );
async function seed() {
  // Never clear a shared project. Only this demo project on a literal loopback endpoint.
  const resp = await fetch(
    'http://127.0.0.1:8080/emulator/v1/projects/demo-watershed-collector/databases/(default)/documents',
    { method: 'DELETE' },
  );
  assert(resp.ok);
  for (const [uid, displayName] of Object.entries(names)) {
    const props = { email: address(uid), displayName, password: pw, emailVerified: true };
    await auth.updateUser(uid, props).catch((e) => {
      if (e.code !== 'auth/user-not-found') throw e;
      return auth.createUser({ uid, ...props });
    });
    const role = uid === 'review' ? 'QC_REVIEWER' : uid === 'manager' ? 'ADMIN' : 'COLLECTOR';
    await auth.setCustomUserClaims(uid, { role });
    await db.doc('users/' + uid).set({
      active: true,
      role,
      display_name: displayName,
      verified_email: props.email,
      lab_access: uid === 'lab',
      updated_at: new Date(),
    });
  }
  for (let i = 0; i < sites.length; i++) {
    const site_id = 'brook-' + i;
    await db.doc('siteCatalog/' + site_id).set({
      site_id,
      site_name_display: sites[i],
      site_name_public: sites[i],
      site_code: 'W0' + (i + 1),
      active: true,
      publication_approved: true,
      latitude: 40.7934,
      longitude: -77.86,
      site_tolerance_m: 40,
      updated_at: new Date(),
    });
  }
  for (let i = 0; i < 11; i++) {
    const submission_id = i === 0 ? id : randomUUID(),
      status =
        ['DRAFT', 'DRAFT', 'NEEDS_CORRECTION', 'PENDING_REVIEW', 'DRAFT', 'PUBLISHED', 'PUBLISHED'][i] ||
        'PUBLISHED';
    const draft = status === 'DRAFT',
      collected = new Date(Date.parse('2026-08-08T20:30:00Z') - i * 2 * 86400_000);
    const links = {
      site_id: 'brook-' + (i % 5),
      submission_id,
      collector_user_id: i % 3 === 2 ? 'lab' : 'field',
      event_id: randomUUID(),
      created_at: collected,
      submitted_at: draft ? null : collected,
    };
    const current_revision_id = randomUUID(),
      collection_stage = i === 1 ? 'FIELD_COLLECTED' : draft ? 'LAB_PENDING' : 'READY_FOR_REVIEW';
    const ref = db.doc('submissions/' + submission_id),
      rev = ref.collection('revisions').doc(current_revision_id);
    const batch = db.batch();
    batch.set(
      ref,
      fixture(golden.submission, {
        ...links,
        current_revision_id,
        status,
        latest_collected_at: collected,
        updated_at: collected,
        ...(i !== 0 && draft ? { desktop_revision_id: rev.id, collector_stage: collection_stage } : {}),
      }),
    );
    batch.set(
      rev,
      fixture(golden.revision, {
        ...links,
        revision_id: rev.id,
        // Keep the exact alternate-unit float from a native field save through lab completion.
        ...(i === 0
          ? { temp_entered_value: 11.4, temp_entered_unit: 'C', temp_c: 11.4, temp_f: 52.519999999999996 }
          : {}),
        revision_status: draft ? 'DRAFT' : 'SUBMITTED',
        collected_at: collected,
        collection_stage,
        location: new GeoPoint(40.7934, -77.86),
        test_type: 'Mixed In-situ + Lab',
      }),
    );
    for (const m of golden.measurements.slice(0, 2))
      batch.set(
        rev.collection('measurements').doc(m.measurement_id),
        fixture(m, { entered_at: collected, analyzed_at: collected }),
      );
    await batch.commit();
  }
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const wait = async (page, locator) => {
  try {
    await locator.first().waitFor({ state: 'visible', timeout: 15000 });
  } catch (e) {
    console.error((await page.locator('body').innerText()).slice(0, 420));
    throw e;
  }
};
const failures = [];
async function view(page, name, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(360);
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (width) failures.push({ name, overflow: width });
  if (output)
    await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled', fullPage });
  if (process.env.COLLECTOR_AXE) {
    await page.evaluate(require('axe-core').source);
    const problems = await page.evaluate(async () =>
      (
        await axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        })
      ).violations.map((v) => [
        v.id,
        v.nodes.length,
        v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
      ]),
    );
    if (problems.length) failures.push({ name, problems });
  }
  console.log('Checked', name);
}
async function login(browser, who, route = '/collect', options = {}) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
    ...options,
  });
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => failures.push({ pageerror: e.message.slice(0, 200) }));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.warn('Browser', msg.text().slice(0, 170));
  });
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (
      u.hostname === '127.0.0.1' ||
      (u.hostname === 'watershedwatch.app' &&
        u.pathname.startsWith('/media/field/') &&
        r.request().method() === 'GET')
    )
      return r.continue();
    if (
      who === 'review' &&
      r.request().method() === 'GET' &&
      /\.(arcgis|arcgisonline)\.com$/.test(u.hostname)
    )
      return r.continue();
    return r.abort();
  });
  await page.goto(root + route);
  await wait(page, page.locator('input[name=email]'));
  if (who === 'lab' || who === 'review') {
    await page.waitForLoadState('load');
    await page.locator('.ww-entry-photo img').evaluate((img) => img.decode());
    await view(page, who === 'lab' ? 'collector-sign-in' : 'review-sign-in');
    if (who === 'lab') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: 'dark' });
      await view(page, 'collector-sign-in-mobile');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 1440, height: 960 });
    }
  }
  await page.locator('input[name=email]').fill(address(who));
  await page.locator('input[name=password]').fill(pw);
  await button(page, 'Sign in').click();
  return page;
}
async function exercise(browser) {
  const field = await login(browser, 'field', '/collect#' + id);
  await wait(field, button(field, 'Lab and flow'));
  assert.equal(await button(field, 'Import').count(), 0);
  const page = await login(browser, 'lab');
  await wait(page, button(page, 'New observation'));
  await wait(page, page.getByRole('row').filter({ hasText: 'Mill Creek' }));
  await view(page, 'observations');
  await page.emulateMedia({ colorScheme: 'dark' });
  await view(page, 'observations-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await view(page, 'observations-mobile');
  const statusPicker = page.locator('.cw-compact-tabs select');
  await statusPicker.selectOption('Awaiting lab');
  assert.equal(await page.locator('.cw-table tbody tr').count(), 2);
  await statusPicker.selectOption('All visits');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('row').filter({ hasText: 'Mill Creek' }).first().getByRole('button').click();
  await wait(page, button(page, 'Lab and flow'));
  await view(page, 'editor');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: root });
  await button(page, 'Copy visit link').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), root + '/collect#' + id);
  await button(page, 'Observations').last().click();
  await page.waitForFunction(() => document.activeElement.id.startsWith('visit-'));
  await page.keyboard.press('Enter');
  await wait(page, button(page, 'Lab and flow'));
  await button(page, 'Lab and flow').click();
  await view(page, 'laboratory');
  await button(page, 'Calculate').click();
  await page.getByLabel('Area (m²)').fill('1.5');
  await page.getByLabel('Mean velocity (m/s)').fill('0.25');
  await button(page, 'Add section').click();
  await page.getByLabel('Area (m²)').last().fill('0.5');
  await page.getByLabel('Mean velocity (m/s)').last().fill('0.25');
  await view(page, 'discharge');
  await button(page, 'Use result').click();
  assert.equal(await page.locator('#value-DISCHARGE_M3_S').inputValue(), '0.5');
  const sm = page.locator('#value-SEDIMENT_MG_L');
  await sm.fill('0');
  await page.getByLabel(/sediment.*analysis setting/i).selectOption('FIELD');
  await page.getByLabel('Field exception reason').fill('Mobile lab on site for this collection.');
  await page.getByLabel(/sediment.*analyzed/i).fill('2026-08-08T16:45');
  await page.getByLabel(/sediment.*method/i).fill('Gravimetric');
  await page.getByLabel('Work status').selectOption('LAB_COMPLETED');
  await button(page, 'Save draft').click();
  await wait(page, page.getByText('Draft saved', { exact: true }));
  await view(page, 'lab-details');
  await field.waitForFunction(() => document.querySelector('.cw-stage select')?.value === 'LAB_COMPLETED');
  await button(field, 'Lab and flow').click();
  assert.equal(await field.locator('#value-SEDIMENT_MG_L').inputValue(), '0');
  await field.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => scrollTo(0, 0));
  await view(page, 'lab-mobile');
  await page.getByRole('combobox', { name: 'Section', exact: true }).selectOption('Summary');
  await view(page, 'summary-mobile');
  await page.getByRole('combobox', { name: 'Section', exact: true }).selectOption('Lab and flow');
  await page.setViewportSize({ width: 1440, height: 960 });
  await button(page, 'Review visit').click();
  await view(page, 'summary');
  await button(page, 'Submit for review').click();
  await button(page, 'Confirm submission').click();
  await wait(page, page.getByText(/Submitted for validation/));
  const ref = db.doc('submissions/' + id);
  let status;
  for (let i = 0; i < 24; i++) {
    status = (await ref.get()).get('status');
    if (['PENDING_REVIEW', 'NEEDS_CORRECTION'].includes(status)) break;
    await page.waitForTimeout(500);
  }
  console.log('After validation', status);
  assert.equal(status, 'PENDING_REVIEW');
  const review = await login(browser, 'review', '/review/' + id);
  const decision = async (key, title, message) => {
    const b = review.locator('[data-decision="' + key + '"]');
    await wait(review, b);
    await b.click();
    if (message) await review.locator('textarea[aria-describedby="decision-reason-help"]').fill(message);
    const [reply] = await Promise.all([
      review.waitForResponse((r) => r.url().endsWith('/review') && r.request().method() === 'POST'),
      button(review, title).click(),
    ]);
    assert.equal(reply.status(), 200, await reply.text());
  };
  await wait(review, review.locator('[data-decision="APPROVE"]'));
  await review.waitForTimeout(1000);
  const temperatures = review.locator('.temp-figures .figure');
  assert.equal(await temperatures.first().textContent(), '11.4°C');
  assert.equal(await temperatures.last().textContent(), '≈52.52°F');
  await view(review, 'quality-review');
  await review.emulateMedia({ colorScheme: 'dark' });
  for (const width of [1200, 1024, 390, 320]) {
    await review.setViewportSize({ width, height: 844 });
    await view(review, 'quality-review-' + width);
    if (width >= 1200) continue;
    const menu = button(review, 'Menu');
    await menu.focus();
    await review.keyboard.press('Enter');
    await review.keyboard.press('Tab');
    assert.equal(await review.evaluate(() => document.activeElement.getAttribute('href')), '/review');
    await view(review, 'review-menu-' + width);
    await review.keyboard.press('Escape');
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    assert.equal(await menu.evaluate((el) => el === document.activeElement), true);
    if (width === 320) {
      const exact = review.locator('.temp-precision');
      await exact.locator('summary').press('Enter');
      assert.equal(await exact.locator('span').innerText(), '52.519999999999996 °F');
      await exact.scrollIntoViewIfNeeded();
      await view(review, 'review-temperature-320');
      await exact.locator('summary').press('Enter');
      const notes = review.locator('.stack-table .note-row');
      const flowNote = notes.filter({ hasText: 'Sum of area' });
      const exception = notes.filter({ hasText: 'Mobile lab on site' });
      assert(await flowNote.isVisible(), 'Discharge source notes must stay visible');
      assert(await exception.isVisible(), 'A reviewer must see the field exception');
      await flowNote.scrollIntoViewIfNeeded();
      await view(review, 'review-notes-320');
      await exception.scrollIntoViewIfNeeded();
      await view(review, 'review-exception-320');
      assert(await notes.evaluateAll((rows) =>
        rows.every((row) => {
          const parent = row.closest('table').getBoundingClientRect();
          const box = row.getBoundingClientRect();
          return box.left >= parent.left && box.right <= parent.right && row.scrollWidth <= row.clientWidth;
        }),
      ));
      const provenance = review.locator('details.disclosure').filter({ hasText: 'Technical provenance' });
      await provenance.locator('summary').click();
      await view(review, 'review-history-320');
      await provenance.locator('summary').click();
      await review.locator('.decision-choices').scrollIntoViewIfNeeded();
      await view(review, 'review-decision-320');
    }
  }
  await review.setViewportSize({ width: 1440, height: 960 });
  await review.emulateMedia({ colorScheme: 'light' });
  await decision('NEEDS_CORRECTION', 'Request correction', 'Check the pH against the notebook.');
  await page.goto(root + '/collect#' + id);
  await wait(page, page.getByLabel('Reason for revision'));
  await page.getByLabel('Reason for revision').fill('Confirmed the field notebook pH.');
  await button(page, 'Field readings').click();
  await page.locator('#value-PH').fill('7.3');
  await page.keyboard.press('Meta+s');
  await wait(page, page.getByText('Draft saved', { exact: true }));
  await button(page, 'History').click();
  await wait(page, page.getByText('Revision history'));
  await view(page, 'history');
  await button(page, 'Review visit').click();
  await button(page, 'Submit for review').click();
  await button(page, 'Confirm submission').click();
  await wait(page, page.getByText(/Submitted for validation/));
  for (let i = 0; i < 24; i++) {
    if ((await ref.get()).get('status') === 'PENDING_REVIEW') break;
    await page.waitForTimeout(500);
  }
  assert.equal((await ref.get()).get('status'), 'PENDING_REVIEW');
  await review.goto(root + '/review/' + id);
  await decision('APPROVE', 'Approve submission');
  const current = await ref.get();
  assert.equal(current.get('status'), 'APPROVED');
  assert.equal(current.get('current_revision_no'), 2);
  assert.equal(current.get('collector_user_id'), 'field');
  assert.equal((await ref.collection('revisions').get()).size, 2);
  console.log('Independent reviewer requested changes and approved revision 2.');
  await review.close();
  await button(page, 'Import').click();
  await view(page, 'import');
  await importAndManage(page);
  await membership(browser);
  await page.goto(root + '/collect#import');
  await wait(page, page.locator('input[type=file]'));
  return page;
}

async function importAndManage(page) {
  const csv = [
    'SiteID,SiteName,Date,Review Status,Temp_C,pH,Nitrate (mg/L),Sediment (mg/L)',
    '1,Mill Creek,2026-09-20,approved,18.2,7.1,3.2,0',
    '1,Mill Creek,2026-09-21,approved,18.1,7.2,3.8,-',
    '1,Mill Creek,2026-09-22,approved,18.1,7.2,3.8,-2',
    '1,Mill Creek,2026-07-29,approved,19.1,7.2,3.8,1.5',
  ].join('\n');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'lab-worksheet.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await wait(page, page.getByText('4 rows', { exact: false }));
  await page.getByLabel('Nitrate').selectOption('mg-no3-l');
  await page.getByLabel('Phosphate').selectOption('mg-po4-l');
  await button(page, 'Check rows').click();
  await wait(page, button(page, 'Select first 2'));
  await button(page, 'Select first 2').click();
  await view(page, 'import-preview');
  page.once('dialog', (d) => d.accept());
  await button(page, 'Save 2 drafts').click();
  await wait(page, page.getByText(/2 private drafts saved/));
  await wait(page, page.getByRole('button', { name: 'Existing visits 3' }));
  await page.getByRole('row').filter({ hasText: 'Jul 29, 2026' }).getByRole('button').click();
  await wait(page, page.getByRole('heading', { name: 'Compare spreadsheet' }));
  await view(page, 'compare');
  await page.getByLabel('Use Sediment').check();
  await button(page, 'Use selected in draft').click();
  assert.equal(await page.locator('#value-SEDIMENT_MG_L').inputValue(), '1.5');
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('navigation', { name: 'Collector' })
    .getByRole('button', { name: 'Observations' })
    .click();
  await page.getByLabel('Search observations').fill('2026-09');
  await wait(page, page.getByText('Mill Creek', { exact: true }).and(page.locator('td')));
  await button(page, 'Select visits').click();
  await button(page, 'Select all').click();
  await button(page, 'Manage selected').click();
  const popup = page.getByRole('dialog');
  await wait(page, popup.getByText('2 of 2 included'));
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download CSV').click()]);
  const text = fs.readFileSync(await download.path(), 'utf8');
  assert.match(text, /SEDIMENT_MG_L,0,mg-l/);
  assert.match(text, /NITRATE_MG_L,3.2,mg-no3-l/);
  assert.doesNotMatch(text, /example.org/);
  await popup.getByLabel('Action').selectOption('time');
  await popup.getByLabel('Lab result').selectOption('NITRATE_MG_L');
  await popup.getByLabel('Analyzed (Eastern)').fill('2026-09-22T09:30');
  assert.match(await popup.innerText(), /3.8 mg\/L NO₃/);
  await view(page, 'bulk');
  page.once('dialog', (d) => d.accept());
  await button(page, 'Save times').click();
  await wait(page, popup.getByText('2 of 2 processed', { exact: false }));
  assert.equal(await popup.getByText('Saved', { exact: true }).count(), 2);
  await button(page, 'Done').click();
  await button(page, 'Select all').click();
  await button(page, 'Manage selected').click();
  await wait(page, popup.getByText('2 of 2 included'));
  await popup.getByLabel('Action').selectOption('time');
  await popup.getByLabel('Lab result').selectOption('NITRATE_MG_L');
  await wait(page, popup.getByText('0 of 2 included'));
  assert.equal(await popup.getByText('Time already recorded', { exact: true }).count(), 2);
  await button(page, 'Close').click();
  await button(page, 'Cancel selection').click();
  await button(page, 'New observation').click();
  await page.getByLabel('Monitoring site', { exact: false }).selectOption('brook-2');
  await page.getByLabel('Collection date').fill('2026-09-03');
  await page.getByLabel('Collected by').fill('Field crew');
  await button(page, 'Save draft').click();
  await wait(page, page.getByText(/Draft saved. Complete the visit/));
  await wait(page, page.getByRole('heading', { name: 'Cedar Run' }));
  assert.equal(await page.getByLabel('Time (Eastern, if known)').inputValue(), '');
  assert.equal(await page.getByLabel('Location accuracy (m)').inputValue(), '');
  console.log(
    'Staged 2 private test drafts, held a negative value, compared changes, exported original units, filled only missing times and created a day-only visit.',
  );
}

async function membership(browser) {
  const manager = await login(browser, 'manager', '/admin/access');
  const guest = await login(browser, 'guest');
  await wait(guest, button(guest, 'New observation'));
  assert.equal(await button(guest, 'Import').count(), 0);
  const row = manager.getByText('New collector', { exact: true }).locator('../..');
  await wait(manager, row);
  manager.once('dialog', (d) => d.accept());
  await button(row, 'Grant lab access').click();
  await wait(guest, button(guest, 'Import'));
  await wait(guest, guest.getByRole('row').filter({ hasText: 'Mill Creek' }));
  await view(manager, 'access');
  manager.once('dialog', (d) => d.accept());
  await button(row, 'Remove lab access').click();
  await wait(guest, guest.getByText('No observations yet'));
  assert.equal(await button(guest, 'Import').count(), 0);
  console.log('Granted and revoked isolated lab access, with live removal of shared observations.');
  await manager.close();
  await guest.close();
}
async function main(inspectPrivateWorkbook) {
  await seed();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await exercise(browser);
    if (inspectPrivateWorkbook) await inspectPrivateWorkbook({ page, db, button, wait, assert });
  } finally {
    if (failures.length) console.log(JSON.stringify(failures, null, 2));
    await browser.close();
    await deleteApp(app);
  }
  assert.equal(failures.length, 0);
}
module.exports = main;
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
