// Read-only browser acceptance. Use the approved-data build on loopback or the public domain.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = process.env.WW_PUBLIC_VERIFY || 'http://127.0.0.1:3200';
assert(['http://127.0.0.1:3200', 'https://watershedwatch.app'].includes(root));
const out = process.env.WW_PUBLIC_OUTPUT;
if (out) fs.mkdirSync(out, { recursive: true });
const issues = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function check(page, key) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.race([
      new Promise((resolve) => setTimeout(resolve, 3000)),
      Promise.all(
        [...document.images]
          .filter((i) => i.offsetWidth > 0 && i.getBoundingClientRect().y < innerHeight)
          .map((i) => i.decode().catch(() => null)),
      ),
    ]);
  });
  await pause(450);
  const spill = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (spill > 1) issues.push({ key, overflow: spill });
  if (out) await page.screenshot({ path: path.join(out, key + '.png'), animations: 'disabled' });
  if (process.env.WW_AXE) {
    await page.evaluate(require('axe-core').source);
    const problems = await page.evaluate(async () => {
      const result = await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      });
      return result.violations.map((x) => [
        x.id,
        x.nodes.length,
        x.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
      ]);
    });
    if (problems.length) issues.push({ key, problems });
  }
  console.log('Checked', key);
}
const button = (p, name) => p.getByRole('button', { name, exact: true });
async function savedCsv(page, area, header) {
  const menu = area.locator('.download-menu');
  await menu.locator('button').first().click();
  const [dl] = await Promise.all([page.waitForEvent('download'), menu.locator('li button', { hasText: /^CSV/ }).first().click()]);
  const raw = fs.readFileSync(await dl.path(), 'utf8').trim();
  const lines = raw.split(/\r?\n/);
  assert.match(lines[0], header);
  assert.doesNotMatch(
    raw,
    /collector_user|submission_id|reviewer|draft|access_token|@example\.org|firebase/i,
  );
  assert(lines.length > 1);
  console.log('CSV data rows', lines.length - 1);
}
async function visit(browser, width, height, scheme) {
  const phone = width <= 960;
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: scheme,
    reducedMotion: 'reduce',
  });
  page.on('pageerror', (err) => issues.push({ width, pageerror: (err.stack || err.message).slice(0, 720) }));
  page.setDefaultTimeout(30000);
  const browserErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') browserErrors.push(msg.text().slice(0, 115));
  });
  try {
    const tag = phone ? 'mobile' : scheme;
    for (const section of ['', 'get-the-app', 'how-it-works', 'support', 'privacy', 'about']) {
      const response = await page.goto(root + '/' + section, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200);
      if (!section) {
        await page.waitForTimeout(1100);
        const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        assert.equal(background, scheme === 'dark' ? 'rgb(15, 26, 23)' : 'rgb(246, 243, 236)');
      }
      await check(page, (section || 'home') + '-' + tag);
      if (section !== 'privacy') assert((await page.locator('a[href="/collect"]').count()) > 0);
    }
    const redirect = await page.request.get(root + '/collect', { maxRedirects: 0 });
    assert([301, 302, 307, 308].includes(redirect.status()));
    assert.equal(redirect.headers().location, 'https://review.watershedwatch.app/collect');
    await page.goto(root + '/dashboard', { waitUntil: 'domcontentloaded' });
    await page.locator('.site-row').first().waitFor({ state: 'attached' });
    assert.equal(await page.locator('.demo-banner,.source-error').count(), 0);
    console.log('Public sites', await page.locator('.site-row').count());
    await page.waitForFunction(
      () => {
        const map = document.querySelector('arcgis-map');
        return (
          map?.ready &&
          map.stationary &&
          !map.updating &&
          map.dataset.watershedLayerReady === 'true' &&
          map.dataset.viewStable === 'true'
        );
      },
      null,
      { timeout: 90000 },
    );
    assert.equal(await page.getByRole('link', { name: 'Watershed Watch home' }).getAttribute('href'), '/');
    await check(page, 'map-' + tag);
    await button(page, 'Layers').click();
    await page.locator('.map-tool-panel[data-map-panel="layers"]').waitFor();
    await button(page, 'Close Layers').click();
    if (phone) await button(page, 'Sites').click();
    const name = await page.locator('.site-row strong').first().innerText();
    const filter = page.locator('.site-search-input');
    // A filter is a local visibility change. Keep the live basemap, zoom and chosen layers.
    const map = await page.locator('arcgis-map').elementHandle();
    const zoom = await map.evaluate((el) => el.zoom);
    const total = await page.locator('.site-row').count();
    async function expectSites(count) {
      await page.waitForFunction(
        async ({ map, count }) => {
          const layer = map.map?.layers.find((l) => l.title === 'Monitoring sites');
          return (
            document.querySelectorAll('.site-row').length === count &&
            layer?.loaded &&
            (await layer.queryFeatureCount()) === count
          );
        },
        { map, count },
        { timeout: 12000 },
      );
      assert(await map.evaluate((el) => el === document.querySelector('arcgis-map')));
      if (!phone) assert.equal(await map.evaluate((el) => el.zoom), zoom);
      assert.equal(await page.locator('[data-map-notice]').count(), 0);
    }
    await filter.fill('no-matching-station-325471');
    await expectSites(0);
    await button(page, 'Clear filters').click();
    await expectSites(total);
    await filter.fill(name);
    await expectSites(1);
    console.log('Search preserved map and matching site counts', tag);
    await page.locator('.site-row').first().click();
    if (phone) await button(page, 'Time series').click();
    await button(page, 'All').click();
    const select = page.locator('.parameter-select-wrap select');
    if (await select.isVisible()) await select.selectOption('ph');
    else await button(page, 'pH').click();
    await page.locator('.export-button').waitFor();
    await check(page, 'time-series-' + tag);
    // The dates are the lowest row of text in the figure.
    const dates = await page.locator('.trend-chart svg text').evaluateAll((nodes) => {
      const boxes = nodes.filter((el) => el.textContent !== 'Sampling date').map((el) => el.getBoundingClientRect()).map(({ left, right, bottom }) => ({ left, right, bottom }));
      const last = Math.max(...boxes.map((box) => box.bottom));
      return boxes.filter((box) => last - box.bottom < 4).sort((x, y) => x.left - y.left);
    });
    assert(dates.length >= 2, 'Missing time series dates');
    for (let i = 1; i < dates.length; i++)
      assert(dates[i].left >= dates[i - 1].right, 'Chart dates must not overlap');
    await savedCsv(page, page.locator('.trend-panel'), /site_name/);
    if (phone && (await select.isVisible()) && (await select.locator('[value=sediment]').count())) {
      await select.selectOption('sediment');
      await page.waitForFunction(
        () =>
          document.querySelector('.chart-empty')?.textContent?.toLowerCase().includes('sediment') ||
          (document.querySelector('#trend-heading')?.textContent === 'Sediment' &&
            !!document.querySelector('.export-button')),
      );
      await check(page, 'sediment-' + tag);
    }
    // One site from the download form, as Excel and as CSV files.
    await button(page, 'Download data').click();
    const form = page.getByRole('dialog', { name: 'Download data' });
    await form.getByText(/^\d+ visits, \d+ readings$/).waitFor();
    const everything = await form.getByRole('status').textContent();
    await form.locator('fieldset').first().getByRole('checkbox').first().check();
    assert.notEqual(await form.getByRole('status').textContent(), everything, 'Choosing a site narrows the download');
    await check(page, 'download-form-' + tag);
    for (const [kind, ending] of [['Excel workbook', '.xlsx'], ['CSV files (ZIP)', '.zip']]) {
      await form.getByRole('radio', { name: kind }).check();
      const [dl] = await Promise.all([page.waitForEvent('download'), form.getByRole('button', { name: 'Download', exact: true }).click()]);
      assert(dl.suggestedFilename().endsWith(ending));
      assert(fs.readFileSync(await dl.path()).subarray(0, 2).equals(Buffer.from('PK')), 'The file opens as a real archive');
    }
    await form.getByRole('button', { name: 'Close' }).click();
    await button(page, 'Charts').click();
    await page.locator('.network-charts .download-menu').waitFor();
    await check(page, 'network-' + tag);
    await savedCsv(page, page.locator('.network-charts'), /site/i);
    for (const name of ['Compare sites', 'Flow and chemistry', 'Temperature and oxygen']) {
      await button(page, name).click();
      await page.locator('.network-charts .download-menu').waitFor();
      await check(page, name.toLowerCase().replaceAll(' ', '-') + '-' + tag);
    }
    await button(page, 'Table').click();
    await page.locator('.network-charts table').waitFor();
    await check(page, 'table-' + tag);
  } catch (e) {
    console.error(width, e.message.slice(0, 620));
    issues.push({ width, error: e.message.slice(0, 250) });
    if (out) await page.screenshot({ path: path.join(out, 'problem-' + width + '.png') }).catch(() => null);
    console.error(browserErrors.slice(-4));
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await visit(browser, 1600, 1000, 'light');
    await visit(browser, 390, 844, 'dark');
    if (process.env.WW_EXTENDED) await visit(browser, 1280, 800, 'dark');
    if (out)
      fs.writeFileSync(
        path.join(out, 'results.json'),
        JSON.stringify({ root, time: new Date(), issues }, null, 2),
      );
    if (issues.length) {
      console.log(
        'Findings',
        issues.map((v) => v.key || v.width),
      );
      process.exitCode = 1;
    } else console.log('Public browser verification passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
