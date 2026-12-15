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
async function savedCsv(page, element, header) {
  const [dl] = await Promise.all([page.waitForEvent('download'), element.click()]);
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
    const dates = await page.locator('.trend-chart > .chart-axis-label').evaluateAll((nodes) =>
      nodes.map((el) => {
        const { left, right } = el.getBoundingClientRect();
        return { left, right };
      }),
    );
    assert(dates.length >= 1, 'Missing time series dates');
    for (let i = 1; i < dates.length; i++)
      assert(dates[i].left >= dates[i - 1].right, 'Chart dates must not overlap');
    if (!phone) {
      const fits = await page
        .locator('.chart-caption')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().bottom <= el.closest('.trend-panel').getBoundingClientRect().bottom,
        );
      assert(fits, 'Time series caption should be visible inside the chart');
    }
    await savedCsv(page, page.locator('.export-button'), /site_name/);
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
    await button(page, 'Charts').click();
    await button(page, 'Download CSV').waitFor();
    await check(page, 'network-' + tag);
    await savedCsv(page, button(page, 'Download CSV'), /Site/);
    for (const name of ['Compare sites', 'Flow and chemistry', 'Temperature and oxygen']) {
      await button(page, name).click();
      await button(page, 'Download CSV').waitFor();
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
