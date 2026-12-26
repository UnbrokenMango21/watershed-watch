// Run against an isolated, disposable demo project only. No Firebase production credentials required.
const { strict: assert } = require('node:assert');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const playwright = require('playwright');
// chrome (default), firefox, or webkit, the engine in Safari.
const ENGINE = process.env.COLLECTOR_ENGINE || 'chrome';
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
      lab_access: ['field', 'lab'].includes(uid),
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
// `scope` limits the accessibility scan, for an open menu that covers part of the page behind it.
async function view(page, name, fullPage = false, scope = null) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(360);
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (width) failures.push({ name, overflow: width });
  if (output)
    await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled', fullPage });
  // Not in Firefox 159: it crashes in a page with date fields once the scanner has run there. The same steps
  // without the scanner work. Chrome and WebKit scan every page.
  if (process.env.COLLECTOR_AXE && ENGINE !== 'firefox') {
    await page.evaluate(require('axe-core').source);
    const problems = await page.evaluate(async (scope) =>
      (
        await axe.run(scope ? document.querySelector(scope) : document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        })
      ).violations.map((v) => [
        v.id,
        v.nodes.length,
        v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
      ]),
      scope,
    );
    if (problems.length) failures.push({ name, problems });
  }
  console.log('Checked', name);
}
async function openPage(browser, who, options = {}) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
    ...options,
  });
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => {
    // WebKit reports the database's open connection as an error each time a page is left.
    if (ENGINE === 'webkit' && /Firestore\/(Listen|Write)\/channel/.test(e.message)) return;
    failures.push({ pageerror: e.message.slice(0, 200) });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.warn('Browser', msg.text().slice(0, 170));
  });
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === '127.0.0.1') return r.continue();
    // The public site's photographs come from this checkout, so the test needs no internet.
    if (u.hostname === 'watershedwatch.app' && /^\/media\/field\/[\w.-]+$/.test(u.pathname))
      return r.fulfill({ path: path.join(__dirname, '../../public-dashboard/public', u.pathname) });
    if (
      who === 'review' &&
      r.request().method() === 'GET' &&
      /\.(arcgis|arcgisonline)\.com$/.test(u.hostname)
    )
      return r.continue();
    return r.abort();
  });
  return page;
}
async function login(browser, who, route = '/collect', options = {}) {
  const page = await openPage(browser, who, options);
  await page.goto(root + route);
  await wait(page, page.locator('input[name=email]'));
  if (who === 'lab' || who === 'review') {
    await page.waitForLoadState('load');
    await page.locator('.ww-entry-photo img').evaluate((img) => img.decode());
    await view(page, 'sign-in-' + who);
    if (who === 'lab') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: 'dark' });
      await view(page, 'sign-in-mobile');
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
  const page = await login(browser, 'lab');
  await wait(page, button(page, 'New observation'));
  assert.deepEqual(await workspaceLinks(page), ['Home', 'Data', 'Lab', 'Export', 'Sites', 'My visits', 'Help']);
  await spreadsheet(page);
  await button(page, 'List').click();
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
  if (ENGINE === 'chrome') await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: root });
  await button(page, 'Copy visit link').click();
  // Only Chrome lets a test read the clipboard back.
  if (ENGINE === 'chrome') assert.equal(await page.evaluate(() => navigator.clipboard.readText()), root + '/collect#' + id);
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
  assert.deepEqual(await workspaceLinks(review), ['Home', 'Data', 'Lab', 'Review', 'Calendar', 'Export', 'Sites', 'Help']);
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
    assert.equal(await review.evaluate(() => document.activeElement.getAttribute('href')), '/');
    await view(review, 'review-menu-' + width, false, '.appbar');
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
  await wait(page, page.getByText(/pH: .* → 7\.3 pH/));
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
  // The bottle behind this visit, with replicates that disagree a little, and the blank from its batch.
  const at = new Date('2026-08-12T15:00Z');
  const bottle = (sample_id, more) => db.doc('labSamples/' + sample_id).set({ sample_id, status: 'DONE', open: false, held: false, outstanding: [], requested: ['CHLORIDE_MG_L'], batch: 'IC run 9', received_at: at, condition: null, results: [], ...more });
  const run = (replicate, more) => ({ result_id: 'r' + replicate, parameter_code: 'CHLORIDE_MG_L', replicate, outcome: 'MEASURED', entered_unit_code: 'mg-l', method_name: 'Ion chromatography', analyzed_at: at, detection_limit: null, notes: null, hold: null, visit: null, ...more });
  await bottle('proof-1', { code: 'Bottle 12', kind: 'SAMPLE', submission_id: id, results: [run(1, { entered_value: 4.1 }), run(2, { entered_value: 4.35 })] });
  await bottle('proof-2', { code: 'Blank 3', kind: 'BLANK', submission_id: null, results: [run(1, { outcome: 'NOT_DETECTED', entered_value: null, mark: 'ND' })] });
  const reviewed = await ref.get();
  await ref.collection('revisions').doc(reviewed.get('current_revision_id')).update({ below_detection: { SULFATE_MG_L: { mark: '<0.05' } } });
  await review.goto(root + '/review/' + id);
  const evidence = review.getByRole('region', { name: 'Results for sample Bottle 12' });
  await wait(review, evidence.getByText('0.25 mg/L'));
  await wait(review, review.getByRole('region', { name: 'Results for sample Blank 3' }).getByText('ND'));
  await wait(review, review.getByText('Sulfate (<0.05)', { exact: false }));
  await evidence.scrollIntoViewIfNeeded();
  await view(review, 'review-lab-evidence');
  await decision('APPROVE', 'Approve submission');
  const current = await ref.get();
  assert.equal(current.get('status'), 'APPROVED');
  assert.equal(current.get('current_revision_no'), 2);
  assert.equal(current.get('collector_user_id'), 'field');
  assert.equal((await ref.collection('revisions').get()).size, 2);
  console.log('Independent reviewer requested changes and approved revision 2.');
  await review.close();
  await page.goto(root + '/collect#import');
  await wait(page, page.locator('input[type=file]'));
  await view(page, 'import');
  await importAndManage(page);
  await laboratory(page);
  await exporting(page);
  await membership(browser);
  await page.goto(root + '/collect#import');
  await wait(page, page.locator('input[type=file]'));
  return page;
}

async function importAndManage(page) {
  const csv = [
    'SiteID,SiteName,Date,Review Status,Temp_C,Acidity,Nitrate (mg/L),Sediment (mg/L)',
    '1,Mill Creek,2026-09-20,approved,18.2,7.1,3.2,0',
    '1,Mill Creek,2026-09-21,approved,18.1,7.2,3.8,-',
    '1,Mill Creek,2026-09-22,approved,18.1,7.2,3.8,-2',
    '1,Mill Creek,2026-07-29,approved,19.1,7.2,3.8,1.5',
  ].join('\n');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'lab-worksheet.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await wait(page, page.getByText('4 rows', { exact: false }));
  // An unknown heading is asked about, never guessed.
  await wait(page, page.getByRole('alert').filter({ hasText: '"Acidity" is not recognized' }));
  await view(page, 'import-columns');
  await page.getByLabel('Field for Acidity').selectOption('PH');
  await page.getByRole('alert').filter({ hasText: 'not recognized' }).waitFor({ state: 'detached' });
  await page.getByLabel('Nitrate', { exact: true }).selectOption('mg-no3-l');
  await page.getByLabel('Phosphate', { exact: true }).selectOption('mg-po4-l');
  await button(page, 'Check rows').click();
  await wait(page, button(page, 'Select all 2'));
  await button(page, 'Select all 2').click();
  await view(page, 'import-preview');
  page.once('dialog', (d) => d.accept());
  await button(page, 'Save 2 drafts').click();
  await wait(page, page.getByText(/2 private drafts saved/));
  await wait(page, page.getByRole('button', { name: 'Existing visits 3' }));
  await page.getByRole('button', { name: 'Held rows 1' }).click();
  const [list] = await Promise.all([page.waitForEvent('download'), button(page, 'Download the list').click()]);
  assert.match(fs.readFileSync(await list.path(), 'utf8'), /lab-worksheet\.csv,CSV,4,Mill Creek,2026-09-22,Sediment -2 is negative/);
  await button(page, 'Keep for a lab decision').click();
  await wait(page, page.getByText('1 of 1 rows are now kept in Lab', { exact: false }));
  await view(page, 'import-held');
  await page.getByRole('button', { name: 'Existing visits 3' }).click();
  await page.getByRole('row').filter({ hasText: 'Jul 29, 2026' }).getByRole('button').click();
  await wait(page, page.getByRole('heading', { name: 'Compare spreadsheet' }));
  await view(page, 'compare');
  await page.getByLabel('Use Sediment').check();
  await button(page, 'Use selected in draft').click();
  assert.equal(await page.locator('#value-SEDIMENT_MG_L').inputValue(), '1.5');
  page.once('dialog', (d) => d.accept());
  await button(page, 'Observations').first().click();
  await page.locator('input[type=file]').waitFor({ state: 'detached' });
  if (await button(page, 'List').getAttribute('aria-pressed') !== 'true') await button(page, 'List').click();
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
  // A position nobody read from a GPS needs the collector's own estimate, and the notes say so in the phones' words.
  await page.getByLabel('Latitude').fill('40.7935');
  await page.getByLabel('Longitude').fill('-77.8601');
  await page.getByLabel('Where the position came from').selectOption('typed');
  await button(page, 'Save draft').click();
  await wait(page, page.getByText('Choose how close the position is', { exact: false }));
  await page.getByRole('combobox', { name: 'Within about' }).selectOption('50');
  await button(page, 'Save draft').click();
  await wait(page, page.getByText('Draft saved', { exact: true }));
  await page.reload();
  await wait(page, page.getByRole('heading', { name: 'Cedar Run' }));
  assert.equal(await page.getByLabel('Field notes').inputValue(), '[Position typed in by the collector, not read by GPS. Within about 50 m by their estimate.]');
  assert.equal(await page.getByRole('combobox', { name: 'Within about' }).inputValue(), '50');
  console.log(
    'Staged 2 private test drafts, held a negative value, compared changes, exported original units, filled only missing times and created a day-only visit.',
  );
}

const workspaceLinks = (page) =>
  page.getByRole('navigation', { name: 'Workspace' }).getByRole('link').evaluateAll((links) => links.map((a) => a.firstChild.textContent));
const cell = (page, site, day, title) =>
  page.evaluate(
    ([site, day, title]) => {
      const c = [...document.querySelectorAll('.sheet-title')].findIndex((h) => h.querySelector('span').textContent.replace(/ [↑↓]$/, '') === title);
      const row = [...document.querySelectorAll('.sheet-row')].find((r) => r.children[1].textContent.startsWith(site) && r.children[2].textContent.startsWith(day));
      return row?.children[c + 1]?.id ?? null;
    },
    [site, day, title],
  );
const shown = async (page, ...at) => (await page.locator('#' + (await cell(page, ...at))).evaluate((el) => el.firstChild?.nodeType === 3 ? el.firstChild.textContent : ''));
// The notice from an earlier save stays on screen, so a save is finished only when nothing waits.
const savedAll = async (page) => {
  await wait(page, button(page, 'Saved'));
  await wait(page, page.getByText('1 visit saved as drafts', { exact: false }));
};
async function spreadsheet(page) {
  const creek = ['Mill Creek', '2026-07-29'], cedar = ['Cedar Run', '2026-08-04'];
  const grid = page.getByRole('grid');
  await page.waitForFunction(() => document.querySelectorAll('.sheet-row').length === 11);
  await view(page, 'sheet');
  const pick = async (...at) => page.locator('#' + (await cell(page, ...at))).click();
  // Typing, a refused entry, undo, and a correction that asks first.
  await pick(...creek, 'TDS');
  await page.keyboard.type('41.5');
  await page.keyboard.press('Enter');
  assert.equal(await shown(page, ...creek, 'TDS'), '41.5');
  await pick(...creek, 'Nitrate');
  await page.keyboard.type('about 3');
  await page.keyboard.press('Tab');
  // The only unsaved visit has a cell to fix, so nothing can save and the button says so.
  assert.equal(await button(page, 'Not saved').isDisabled(), true, 'a visit with a cell to fix does not save');
  await page.keyboard.press('Meta+z');
  assert.equal(await shown(page, ...creek, 'Nitrate'), '');
  // What the lab writes when nothing was found stays in its words. A number typed over it takes its place.
  await pick(...creek, 'Nitrate');
  await page.keyboard.type('<0.05');
  await page.keyboard.press('Tab');
  assert.equal(await shown(page, ...creek, 'Nitrate'), '<0.05');
  // A block copied from Excel fills neighbouring cells.
  await pick(...creek, 'Chloride');
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '9.1\t8.2\t0.48 mg/L as NO3');
    document.querySelector('.sheet-grid').dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
  });
  assert.equal(await shown(page, ...creek, 'Sulfate'), '8.2');
  assert.equal(await shown(page, ...creek, 'Nitrate'), '0.48 mg/L as NO₃');
  await view(page, 'sheet-unsaved');
  await button(page, 'Save 1 visit').click();
  const ask = page.getByRole('dialog');
  await wait(page, ask.getByText('Published values stay as they are', { exact: false }));
  await view(page, 'sheet-correction');
  await button(page, 'Save drafts').click();
  await savedAll(page);
  const visit = (await db.collection('submissions').where('site_id', '==', 'brook-0').get()).docs.find((d) => d.get('latest_collected_at').toDate().toISOString().startsWith('2026-07-29'));
  assert.equal(visit.get('status'), 'PUBLISHED', 'the published record stays published');
  assert.equal(visit.get('current_revision_no'), 1);
  const draft = visit.ref.collection('revisions').doc(visit.get('desktop_revision_id'));
  const nitrate = (await draft.collection('measurements').where('parameter_code', '==', 'NITRATE_MG_L').get()).docs[0];
  assert.equal(nitrate.get('entered_value'), 0.48);
  assert.equal(nitrate.get('entered_unit_code'), 'mg-no3-l');
  // A phone saves a different reading of the same visit while this desk has unsaved cells.
  await page.waitForTimeout(800);
  await pick(...creek, 'Discharge');
  await page.keyboard.type('0.31');
  await page.keyboard.press('Enter');
  const tds = (await draft.collection('measurements').where('parameter_code', '==', 'TDS_MG_L').get()).docs[0];
  await tds.ref.update({ entered_value: 44, value: 44 });
  await visit.ref.update({ updated_at: new Date() });
  await page.waitForFunction((id) => document.getElementById(id).textContent.startsWith('44'), await cell(page, ...creek, 'TDS'));
  assert.equal(await shown(page, ...creek, 'Discharge'), '0.31', 'an incoming change keeps unsaved cells');
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.sheet-row').length === 11);
  await page.waitForFunction(() => [...document.querySelectorAll('.sheet-cell[data-tone=changed]')].some((c) => c.textContent.startsWith('0.31')));
  await button(page, 'Save 1 visit').click();
  await savedAll(page);
  // A real conflict: this desk and a phone change the same cell. Saving waits for a deliberate choice,
  // and choosing keeps every other unsaved cell in the visit.
  const saved = async (code) => {
    const v = await visit.ref.get();
    const rev = visit.ref.collection('revisions').doc(v.get('desktop_revision_id'));
    return (await rev.collection('measurements').where('parameter_code', '==', code).get()).docs[0];
  };
  const tone = async (title) => page.locator('#' + (await cell(page, ...creek, title))).getAttribute('data-tone');
  const conflict = async (deskTds, phoneTds, sulfate) => {
    await page.waitForTimeout(800);
    await pick(...creek, 'Sulfate');
    await page.keyboard.type(sulfate);
    await page.keyboard.press('Enter');
    await pick(...creek, 'TDS');
    await page.keyboard.type(deskTds);
    await page.keyboard.press('Enter');
    await (await saved('TDS_MG_L')).ref.update({ entered_value: Number(phoneTds), value: Number(phoneTds) });
    await visit.ref.update({ updated_at: new Date() });
    await page.waitForFunction((id) => document.getElementById(id).dataset.tone === 'conflict', await cell(page, ...creek, 'TDS'));
    assert.equal(await shown(page, ...creek, 'TDS'), deskTds, 'the desk value stays on screen until a choice is made');
    assert.equal(await shown(page, ...creek, 'Sulfate'), sulfate, 'a conflict elsewhere keeps unsaved cells');
    assert.equal(await tone('Sulfate'), 'changed');
    assert.equal(await button(page, 'Not saved').isDisabled(), true, 'a visit with a conflict does not save');
    await wait(page, page.getByRole('alert').getByText('1 visit has conflicting changes', { exact: false }));
    await pick(...creek, 'TDS');
  };
  await conflict('45', '46', '8.4');
  await view(page, 'sheet-conflict');
  await button(page, 'Use saved values for conflicts').click();
  assert.equal(await shown(page, ...creek, 'TDS'), '46', 'the saved value replaces the conflicting cell');
  assert.notEqual(await tone('TDS'), 'conflict');
  assert.equal(await shown(page, ...creek, 'Sulfate'), '8.4', 'resolving keeps the other unsaved cell');
  assert.equal(await page.getByRole('alert').getByText('conflicting changes', { exact: false }).count(), 0);
  await button(page, 'Save 1 visit').click();
  await savedAll(page);
  assert.equal((await saved('TDS_MG_L')).get('entered_value'), 46);
  assert.equal((await saved('SULFATE_MG_L')).get('entered_value'), 8.4);
  // The other choice asks first, then keeps the desk value over the phone's.
  await conflict('47', '48', '8.6');
  page.once('dialog', (d) => d.accept());
  await button(page, 'Keep my conflicting values').click();
  assert.equal(await shown(page, ...creek, 'TDS'), '47');
  assert.notEqual(await tone('TDS'), 'conflict');
  await button(page, 'Save 1 visit').click();
  await savedAll(page);
  assert.equal((await saved('TDS_MG_L')).get('entered_value'), 47);
  assert.equal((await saved('SULFATE_MG_L')).get('entered_value'), 8.6);
  assert.equal((await visit.ref.get()).get('status'), 'PUBLISHED', 'the published record still stays published');
  // Visits in review stay closed, and the reason is stated.
  const inReview = await page.evaluate(() => [...document.querySelectorAll('.sheet-row')].find((r) => r.children[0].textContent === 'In review').children[6].id);
  await page.locator('#' + inReview).click();
  await page.keyboard.type('9');
  await wait(page, page.getByText('in review or closed', { exact: false }));
  // Sort, filter and clear.
  await page.locator('.sheet-title button').first().click();
  await page.getByRole('dialog', { name: 'Site column' }).getByLabel('Show').selectOption('mill creek');
  await page.waitForFunction(() => [...document.querySelectorAll('.sheet-row')].every((r) => r.children[1].textContent.startsWith('Mill Creek')));
  await view(page, 'sheet-filter');
  await button(page, 'Clear filter').click();
  await button(page, 'Check data').click();
  await view(page, 'sheet-checks');
  await button(page, 'Hide checks').click();
  // Columns: a ready-made view, one column back, a named view, and everything again.
  await button(page, 'Columns').click();
  const views = page.getByRole('dialog', { name: 'Columns and views' });
  await views.getByRole('button', { name: 'Laboratory' }).click();
  await views.getByLabel('pH', { exact: true }).check();
  await views.getByLabel('Save these columns', { exact: false }).fill('Nitrate check');
  await button(views, 'Save view').click();
  await wait(page, views.getByText('Saved “Nitrate check” in this browser.'));
  await view(page, 'sheet-views');
  await button(views, 'Done').click();
  const titles = () => page.locator('.sheet-title span').allTextContents();
  assert.ok((await titles()).includes('pH') && (await titles()).includes('Nitrate') && !(await titles()).includes('Weather'));
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.sheet-row').length === 11);
  assert.ok(!(await titles()).includes('Weather'), 'the choice survives a refresh');
  await page.getByRole('button', { name: /^Columns/ }).click();
  await views.getByRole('button', { name: 'Everything' }).click();
  await views.getByRole('button', { name: 'Nitrate check', exact: true }).click();
  assert.ok(!(await titles()).includes('Weather'), 'the named view came back');
  await page.getByRole('button', { name: /^Columns/ }).click();
  await views.getByRole('button', { name: 'Everything' }).click();
  await button(views, 'Done').click();
  assert.ok((await titles()).includes('Weather'));
  // Sediment for several visits from filter masses.
  await pick(...cedar, 'Sediment');
  await button(page, 'Sediment…').click();
  const masses = page.getByRole('dialog').getByRole('textbox');
  for (const [i, v] of ['0.1000', '0.1025', '250'].entries()) await masses.nth(i).fill(v);
  await view(page, 'sheet-sediment');
  await button(page, 'Use 1 result').click();
  assert.equal(await shown(page, ...cedar, 'Sediment'), '10');
  await page.keyboard.press('Escape');
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Excel').click()]);
  assert.match(file.suggestedFilename(), /^watershed-watch-lab-.*\.xlsx$/);
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await file.path());
  assert.equal(book.worksheets[0].rowCount, 12);
  assert.equal(book.worksheets[0].getRow(1).getCell(2).value, 'SiteName');
  page.once('dialog', (d) => d.accept());
  await button(page, 'Discard').click();
  // A new visit typed in the sheet.
  await button(page, 'Add visit').click();
  await page.waitForTimeout(150);
  for (const text of ['Stone Bridge', '2026-08-30 09:15', '17.2']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Meta+s');
  await savedAll(page);
  await page.waitForFunction(() => [...document.querySelectorAll('.sheet-row')].some((r) => r.children[2].textContent === '2026-08-30 09:15' && r.children[0].textContent === 'Draft'));
  await grid.focus();
  await page.emulateMedia({ colorScheme: 'dark' });
  await view(page, 'sheet-dark');
  await page.setViewportSize({ width: 1024, height: 768 });
  await view(page, 'sheet-1024');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: 'light' });
  console.log('Edited, pasted, undid, merged, corrected, filtered, calculated, exported and created visits in the sheet.');
}

async function laboratory(page) {
  await page.goto(root + '/');
  await wait(page, page.getByRole('heading', { name: 'Open work' }));
  await wait(page, page.getByRole('link', { name: '1 import row waiting for a decision' }));
  await view(page, 'home', true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await view(page, 'home-mobile', true);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(root + '/lab');
  await wait(page, page.getByRole('heading', { name: 'No samples yet' }));
  // Two bottles from visits, one nobody can place yet.
  await button(page, 'Add samples').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Mill Creek · 2026-09-2[01]/).first().check();
  await dialog.getByLabel(/Mill Creek · 2026-09-2[01]/).last().check();
  for (const name of ['Chloride', 'Sediment']) await dialog.getByRole('checkbox', { name, exact: true }).check();
  await dialog.getByLabel('Batch (optional)').fill('IC run 14');
  await dialog.getByLabel('Due (optional)').fill('2026-10-02');
  await view(page, 'lab-add');
  await button(dialog, 'Add 2 samples').click();
  await wait(page, page.getByText('2 samples added: W01-2026092', { exact: false }));
  await button(page, 'Add samples').click();
  await button(dialog, 'Bottles without a visit').click();
  await dialog.getByLabel('Labels, one on each line').fill('Tape 7');
  await button(dialog, 'Add 1 sample').click();
  await wait(page, page.getByRole('button', { name: 'Tape 7' }));
  await view(page, 'lab-samples');
  // An instrument's list, in its own order, pasted with labels. A bottle that is not here is named, not placed.
  await button(page, 'Enter results').last().click();
  await wait(page, page.getByRole('textbox', { name: 'Chloride, Tape 7' }));
  await page.getByLabel('Analyzed (Eastern)').fill('2026-09-24T09:30');
  await page.getByLabel('Method for Chloride').fill('Ion chromatography');
  await page.getByLabel('Method for Sediment').fill('Gravimetric');
  await page.getByRole('textbox', { name: 'Chloride, Tape 7' }).evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Sample\tCl\tTSS\nTape 7\t5.5\t3\nW01-20260921-1\t9.2\t-1.4\nTape 40\t1\t1\nW01-20260920-1\tND\t2.5');
    el.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
  });
  await wait(page, page.getByText('Not in this list, so left out: Tape 40.', { exact: false }));
  assert.equal(await page.getByRole('textbox', { name: 'Chloride, W01-20260921-1' }).inputValue(), '9.2');
  await wait(page, page.getByText('Negative. Kept, but held from the visit.'));
  await view(page, 'lab-results');
  await page.setViewportSize({ width: 390, height: 844 });
  await view(page, 'lab-results-mobile');
  await page.setViewportSize({ width: 1440, height: 960 });
  // A refresh keeps what was typed.
  page.once('dialog', (d) => d.accept());
  await page.goto(root + '/lab');
  await wait(page, page.getByRole('button', { name: 'Tape 7' }));
  await button(page, 'Enter results').last().click();
  await wait(page, page.getByRole('textbox', { name: 'Chloride, Tape 7' }));
  assert.equal(await page.getByRole('textbox', { name: 'Chloride, Tape 7' }).inputValue(), '5.5');
  await button(page, 'Save 6 results').click();
  await wait(page, page.getByText('Results saved for 3 samples.'));
  await button(page, 'Finished').click();
  await page.getByRole('button', { name: 'W01-20260921-1' }).click();
  await wait(page, dialog.getByText('has not decided what a negative result means', { exact: false }));
  await dialog.getByLabel('Add Chloride replicate 1 to the visit').check();
  assert.equal(await dialog.getByLabel('Add Sediment replicate 1 to the visit').count(), 0, 'a held result cannot be chosen');
  await view(page, 'lab-sample', true);
  await button(dialog, 'Add to the visit (1)').click();
  await wait(page, dialog.getByText('In the visit', { exact: true }));
  const sample = (await db.collection('labSamples').where('code', '==', 'W01-20260921-1').get()).docs[0];
  const parent = (await db.doc('submissions/' + sample.get('submission_id')).get()).data();
  const rows = (await db.collection(`submissions/${parent.submission_id}/revisions/${parent.desktop_revision_id}/measurements`).get()).docs.map((d) => d.data());
  assert.equal(rows.find((m) => m.parameter_code === 'CHLORIDE_MG_L').entered_value, 9.2);
  assert.equal(rows.find((m) => m.parameter_code === 'CHLORIDE_MG_L').lab_sample_id, sample.id);
  assert.equal(rows.find((m) => m.parameter_code === 'SEDIMENT_MG_L'), undefined, 'the held value stayed out of the visit');
  assert.equal(parent.status, 'DRAFT');
  await button(dialog, 'Close').click();
  await page.goto(root + '/lab#held');
  await wait(page, page.getByText('Sediment -2 is negative.'));
  await button(page, 'Decide').click();
  await page.getByLabel('What happened').selectOption('LEFT_OUT');
  await page.getByRole('textbox', { name: 'Note' }).fill('Filter was weighed wet.');
  await view(page, 'lab-held');
  await button(page, 'Save decision').click();
  await wait(page, page.getByRole('heading', { name: 'No held rows' }));
  console.log('Added samples, pasted a run by label, held a negative result, sent one result to its visit and settled a held row.');
}

async function exporting(page) {
  const ExcelJS = require('exceljs');
  await page.goto(root + '/export');
  await wait(page, page.getByRole('checkbox', { name: 'Mill Creek' }));
  await view(page, 'export', true);
  const read = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await file.path());
    const [heads, ...lines] = book.worksheets[0].getSheetValues().slice(1).map((r) => r.slice(1));
    return { book, lines: lines.map((r) => Object.fromEntries(heads.map((h, i) => [h, r[i] ?? null]))) };
  };
  const wide = await read();
  assert(wide.lines.length > 0);
  assert(wide.lines.every((l) => l.approved_revision === 'true'), 'the first preset holds approved results only');
  assert.match(String(wide.book.worksheets[1].getCell('A3').value), /supervisor approved/);
  await page.getByRole('button', { name: 'Everything, with status' }).click();
  await page.getByRole('checkbox', { name: 'Mill Creek' }).check();
  await page.getByLabel('From', { exact: true }).fill('2026-09-20');
  await page.getByLabel('To', { exact: true }).fill('2026-09-21');
  const { lines } = await read();
  assert.deepEqual([...new Set(lines.map((l) => l.site_name))], ['Mill Creek']);
  assert(lines.every((l) => /^2026-09-2[01]/.test(l.collected_at_eastern)));
  const chloride = lines.find((l) => l.parameter_code === 'CHLORIDE_MG_L');
  assert.equal(chloride.entered_value, 9.2);
  assert(chloride.lab_sample_id, 'the file says which bottle a result came from');
  await page.getByLabel('Name for these choices').fill('September check');
  await button(page, 'Save choices').click();
  await wait(page, button(page, 'September check'));
  await page.setViewportSize({ width: 390, height: 844 });
  await view(page, 'export-mobile', true);
  await page.setViewportSize({ width: 1440, height: 960 });
  console.log('Exported approved and filtered records and read them back.');
}

async function membership(browser) {
  const manager = await login(browser, 'manager', '/admin/access');
  const guest = await login(browser, 'guest');
  await wait(guest, guest.getByRole('heading', { name: 'Your account is ready' }));
  assert.deepEqual(await workspaceLinks(guest), ['Home', 'Sites', 'My visits', 'Help']);
  await guest.getByLabel('Your role in the project').fill('Lab analyst');
  await view(guest, 'volunteer');
  await button(guest, 'Ask for access').click();
  await wait(guest, guest.getByRole('heading', { name: 'Your request is with the lab' }));
  await manager.reload();
  await wait(manager, manager.getByText('“Lab analyst”', { exact: false }));
  await view(manager, 'people');
  const role = manager.getByLabel('Role for New collector');
  await role.selectOption('LAB');
  await wait(manager, manager.getByText('New collector is now a lab member.'));
  await wait(guest, button(guest, 'New observation'));
  await role.selectOption('SUPERVISOR');
  await wait(manager, manager.getByText('New collector is now a supervisor.'));
  await wait(guest, guest.getByRole('link', { name: /^Review/ }));
  await role.selectOption('VOLUNTEER');
  await wait(guest, guest.getByRole('heading', { name: 'Your account is ready' }));
  await manager.getByLabel('Add someone by email').fill('colleague@example.org');
  await button(manager, 'Add').click();
  await wait(manager, manager.getByRole('heading', { name: 'Not signed in yet' }));
  await manager.setViewportSize({ width: 390, height: 844 });
  await view(manager, 'people-mobile');
  console.log('Asked for, granted, raised and ended access with the workspace opening and closing live.');
  await manager.close();
  await guest.close();
}
// The links the emulator would have emailed, newest last.
async function emailedCodes(email, requestType) {
  const response = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/oobCodes`);
  assert(response.ok);
  return (await response.json()).oobCodes.filter((c) => c.email === email && c.requestType === requestType);
}
// A new account whose first verification email does not send, then the emailed link, which must wait for
// a click: a mail scanner that opens the link first must not use up the code.
async function accountEmails(browser) {
  const person = 'signup-' + randomUUID().slice(0, 8) + '@example.org';
  const page = await openPage(browser, 'signup');
  await page.goto(root + '/collect');
  await wait(page, page.locator('input[name=email]'));
  let sends = 0;
  await page.route((url) => url.pathname.endsWith('/accounts:sendOobCode'), (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    sends += 1;
    if (sends > 1) return route.fallback();
    return route.fulfill({
      status: 400,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 400, message: 'TOO_MANY_ATTEMPTS_TRY_LATER', errors: [] } }),
    });
  });
  await button(page, 'Create account').click();
  await page.locator('input[name=email]').fill(person);
  await page.locator('input[name=password]').fill(pw);
  await button(page, 'Create account').click();
  const notice = page.getByRole('alert').filter({ hasText: 'Your account was created, but the verification email did not send.' });
  // A new person is let in at once: name first, and only the lab workspace waits for the address.
  await wait(page, page.getByRole('heading', { name: 'Add your name' }));
  await page.getByLabel('Full name').fill('New Person');
  await button(page, 'Continue').click();
  await wait(page, page.getByRole('heading', { name: 'One step left for lab access' }));
  await wait(page, notice);
  assert.equal(sends, 1, 'the first email was attempted once');
  assert.equal(await page.getByText(/sign-in failed|sign-up failed|signup failed/i).count(), 0, 'no failed sign-up after the account exists');
  assert.equal((await auth.getUserByEmail(person)).emailVerified, false);
  assert.equal((await emailedCodes(person, 'VERIFY_EMAIL')).length, 0, 'the failed send made no link');
  await view(page, 'signup-email-not-sent');
  await button(page, 'Send the link again').click();
  await wait(page, page.getByText('A new link is on its way', { exact: false }));
  assert.equal(sends, 2, 'the retry sends the email');
  assert.equal(await notice.count(), 0, 'the notice goes once a link is sent');
  const [code] = await emailedCodes(person, 'VERIFY_EMAIL');
  assert(code, 'the resent email carries a verification link');

  const link = await openPage(browser, 'signup');
  const href = `${root}/auth/action?mode=verifyEmail&oobCode=${encodeURIComponent(code.oobCode)}&apiKey=demo-only-key&lang=en`;
  await link.goto(href);
  await wait(link, button(link, 'Verify email'));
  await wait(link, link.getByText(person, { exact: false }));
  // Opening the link twice, as a scanner and then the person might, changes nothing.
  await link.reload();
  await wait(link, button(link, 'Verify email'));
  await link.waitForTimeout(600);
  assert.equal((await auth.getUserByEmail(person)).emailVerified, false, 'loading the page does not verify the email');
  assert.equal((await emailedCodes(person, 'VERIFY_EMAIL')).length, 1, 'loading the page does not use up the code');
  await view(link, 'verify-email-confirm');
  await button(link, 'Verify email').click();
  await wait(link, link.getByRole('heading', { name: 'Your email is verified' }));
  assert.equal((await auth.getUserByEmail(person)).emailVerified, true, 'the button verifies the email');
  assert.equal((await emailedCodes(person, 'VERIFY_EMAIL')).length, 0, 'the button uses up the code');
  await view(link, 'verify-email-done');
  await link.goto(href);
  await wait(link, link.getByRole('heading', { name: 'This link has expired' }));
  assert.equal(await button(link, 'Verify email').count(), 0);
  await link.close();

  // The verify step also checks on its own every few seconds, so it may already have moved on.
  await page.bringToFront();
  const ready = page.getByRole('heading', { name: 'Your account is ready' });
  if (!(await ready.isVisible())) await button(page, 'I opened the link').click();
  await wait(page, ready);
  await page.close();
  console.log('Kept a new account whose first email did not send, resent it, and verified only on the button.');
}
async function main(inspectPrivateWorkbook) {
  await seed();
  const browser = await (ENGINE === 'chrome' ? playwright.chromium.launch({ channel: 'chrome', headless: true }) : playwright[ENGINE].launch({ headless: true }));
  try {
    await accountEmails(browser);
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
