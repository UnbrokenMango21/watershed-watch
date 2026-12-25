// Read-only production smoke test. Fresh browser contexts, no sign-in and no research data.
const { strict: assert } = require('node:assert');
const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const output = process.env.WW_SIGNIN_OUTPUT;
const host = 'https://review.watershedwatch.app';
const shortcut = 'https://watershedwatch.app/collect';

async function main() {
  if (output) mkdirSync(output, { recursive: true });
  const redirect = await fetch(shortcut, { redirect: 'manual' });
  assert([302, 307, 308].includes(redirect.status));
  assert.equal(redirect.headers.get('location'), host + '/collect');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const failures = [];
  try {
    for (const [width, height, colorScheme] of [
      [1440, 960, 'light'],
      [390, 844, 'dark'],
      [1024, 768, 'dark'],
      [320, 680, 'light'],
    ]) {
      for (const [route, title] of [
        ['collect', 'Data | Watershed Watch'],
        ['review', 'Watershed Watch | Research workspace'],
      ]) {
        const page = await browser.newPage({
          viewport: { width, height },
          colorScheme,
          reducedMotion: 'reduce',
        });
        const key = route + '-' + width + '-' + colorScheme;
        page.setDefaultTimeout(18000);
        page.on('pageerror', (e) => failures.push([key, e.name, e.message.slice(0, 100)]));
        page.on('request', (r) => {
          if (/(localhost|127\.0\.0\.1|emulator-only|demo-watershed-collector)/.test(r.url()))
            failures.push([key, 'nonproduction dependency']);
        });
        const response = await page.goto(route === 'collect' ? shortcut : host + '/review');
        assert.equal(response.status(), 200);
        assert.equal(page.url(), host + '/' + route);
        const headers = response.headers();
        assert(!/127\.0\.0\.1|localhost/.test(headers['content-security-policy']));
        assert(headers['content-security-policy'].includes('upgrade-insecure-requests'));
        assert(headers['strict-transport-security'].includes('max-age='));
        assert.equal(headers['x-content-type-options'], 'nosniff');
        assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
        // One sign-in screen serves every area of the workspace; the page title tells them apart.
        await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
        assert.equal(await page.title(), title);
        assert(await page.getByRole('button', { name: 'Sign in', exact: true }).isDisabled());
        assert.equal(await page.locator('[name=email]').inputValue(), '');
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() =>
          Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
        );
        if (output)
          await page.screenshot({ path: join(output, key + '.png'), animations: 'disabled', fullPage: true });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 0) failures.push([key, 'overflow', overflow]);
        await page.evaluate(require('axe-core').source);
        const findings = await page.evaluate(async () =>
          (
            await axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
            })
          ).violations.map((f) => [f.id, f.nodes.map((n) => n.target)]),
        );
        if (findings.length) failures.push([key, findings]);
        if (route === 'collect' && width === 1440) {
          await page.getByRole('button', { name: 'Create account', exact: true }).click();
          await page.getByRole('heading', { name: 'Create an account' }).waitFor();
          assert.equal(await page.locator('[name=email]').inputValue(), '');
          await page.getByRole('button', { name: 'Back to sign in' }).click();
        }
        await page.keyboard.press('Tab');
        assert(await page.evaluate(() => document.activeElement !== document.body));
        console.log('Checked', key);
        await page.close();
      }
    }
    assert.deepEqual(failures, []);
    console.log('Live shortcut, sign-in pages, headers, keyboard and automated accessibility checks passed.');
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
