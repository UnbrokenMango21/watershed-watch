// Step 6 data-level checks for the public dashboard (no browser here; screenshots run in CI visual-qa).
// 6.1-6.3: demo mode source has a reading, a chart series and a CSV download, and is labeled.
// 6.4-6.6: the rehearsal's published rows, exposed as anonymous public views (public fields only),
//          load through the production adapter (ArcgisDashboardDataSource) with a local fake fetch.
// Run with: node --experimental-strip-types scripts/rehearsal/dashboard.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = process.env.REHEARSAL_OUT ?? join(tmpdir(), 'watershed-rehearsal');
const dash = join(root, 'public-dashboard');

// The dashboard uses extensionless relative imports (bundler resolution). Resolve them to .ts here.
registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.includes('/public-dashboard/')) {
      const candidate = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return next(candidate.href, context);
    }
    return next(specifier, context);
  },
});

// The adapter only ever gets the local fake below; any real network call fails the run.
globalThis.fetch = async (input) => { throw Error(`Rehearsal blocked network request to ${input}`); };

const results = [];
async function step(id, title, fn, { needsPublication = false } = {}) {
  if (needsPublication && !published) {
    results.push({ id, title, result: 'BLOCKED', evidence: 'no rows were published in step 5' });
    console.log(`BLOCKED  ${id} ${title} (no published rows)`);
    return;
  }
  try {
    const evidence = await fn();
    results.push({ id, title, result: 'PASS', evidence: String(evidence ?? '') });
    console.log(`PASS  ${id} ${title} :: ${evidence}`);
  } catch (error) {
    results.push({ id, title, result: 'FAIL', evidence: String(error?.message ?? error).slice(0, 400) });
    console.log(`FAIL  ${id} ${title} :: ${error?.stack ?? error}`);
  }
}

const mod = (p) => import(pathToFileURL(join(dash, p)).href);
const { mockDashboardDataSource, demoSites } = await mod('lib/data/MockDashboardDataSource.ts');
const { ArcgisDashboardDataSource } = await mod('lib/data/ArcgisDashboardDataSource.ts');
// The files the Download menu really writes, not a copy of their format.
const { longCsv, wideCsv, LONG_HEADERS } = await mod('lib/downloads/dataset.ts');

await step('6.1', 'Demo mode is explicit and visibly labeled', async () => {
  const shell = readFileSync(join(dash, 'components/DashboardShell.tsx'), 'utf8');
  assert.match(shell, /const demoMode = process\.env\.NEXT_PUBLIC_DASHBOARD_DATA_MODE === "demo"/);
  assert.match(shell, /if \(demoMode\) return mockDashboardDataSource;/);
  assert.match(shell, /<strong>Demo mode<\/strong>/);
  assert.ok(demoSites.every((s) => /^Demo /.test(s.name) && /^DEMO-/.test(s.code)));
  return 'NEXT_PUBLIC_DASHBOARD_DATA_MODE=demo selects the mock source; banner "Demo mode"; all sites named Demo';
});

await step('6.2', 'Demo mode: a latest reading and a chart series for one site', async () => {
  const site = (await mockDashboardDataSource.listSites())[0];
  const latest = await mockDashboardDataSource.getLatestSiteCondition(site.id);
  const ph = latest.measurements.find((m) => m.parameter === 'ph');
  const series = await mockDashboardDataSource.getObservationSeries(site.id, 'ph');
  assert.ok(ph && series.length >= 2);
  return `${site.code} latest pH ${ph.value}; ${series.length}-point pH series`;
});

await step('6.3', 'Demo mode: the chart CSV download has a header and one row per point', async () => {
  const site = (await mockDashboardDataSource.listSites())[0];
  const series = await mockDashboardDataSource.getObservationSeries(site.id, 'ph');
  const records = (await mockDashboardDataSource.listObservations()).filter((r) => r.siteId === site.id);
  const lines = longCsv({ sites: [site], records }, ['ph']).trim().split('\r\n');
  assert.equal(lines[0], LONG_HEADERS.join(','));
  assert.equal(lines.length, series.length + 1);
  return `${lines.length - 1} rows, first: ${lines[1]}`;
});

// Fake anonymous public views built from the rehearsal's published rows (public fields only).
const viewsFile = join(out, 'public-views.json');
const views = existsSync(viewsFile) ? JSON.parse(readFileSync(viewsFile, 'utf8')) : null;
const published = Boolean(views?.observations?.length);
const schema = JSON.parse(readFileSync(join(root, 'config/arcgis_publication_schema.json'), 'utf8'));
const kinds = ['sites', 'observations', 'measurements', 'latest'];
const urls = Object.fromEntries(kinds.map((k, i) => [k, `https://services9.arcgis.com/rehearsal/arcgis/rest/services/Rehearsal_${k}/FeatureServer/${i}`]));
const fetcher = async (input, options) => {
  assert.equal(options.credentials, 'omit');
  const url = new URL(input);
  const kind = kinds.find((k) => url.pathname.includes(`Rehearsal_${k}/`));
  assert.ok(kind, 'adapter asked for an unknown source');
  const rows = views[kind];
  const layer = schema.layers[kinds.indexOf(kind)];
  let body;
  if (url.pathname.endsWith('/FeatureServer')) body = { isView: true, capabilities: 'Query' };
  else if (!url.pathname.endsWith('/query')) body = { objectIdField: 'OBJECTID', maxRecordCount: 1000, capabilities: 'Query', fields: [{ name: 'OBJECTID', type: 'esriFieldTypeOID' }, ...layer.fields.filter((f) => f.public)] };
  else if (url.searchParams.has('returnIdsOnly')) {
    const code = /parameter_code='([^']+)'/.exec(url.searchParams.get('where') || '')?.[1];
    const site = /site_id='([^']+)'/.exec(url.searchParams.get('where') || '')?.[1];
    body = { objectIds: rows.filter((r) => (!code || r.parameter_code === code) && (!site || r.site_id === site)).map((r) => r.OBJECTID) };
  } else {
    const ids = url.searchParams.get('objectIds').split(',').map(Number);
    body = { features: rows.filter((r) => ids.includes(r.OBJECTID)).map((attributes) => ({ attributes })) };
  }
  return new Response(JSON.stringify(body));
};
const source = published ? new ArcgisDashboardDataSource(urls, fetcher) : null;

await step('6.4', 'Rehearsed reading loads through the production adapter from public-only views', async () => {
  const sites = await source.listSites();
  assert.equal(sites.length, 1);
  const latest = (await source.listLatestSiteConditions())[0];
  const ph = latest.measurements.find((m) => m.parameter === 'ph');
  assert.equal(ph?.value, 7.2, 'approved revision 2 value');
  return `site ${sites[0].code}; latest pH ${ph.value} (approved revision 2, not 7.1)`;
}, { needsPublication: true });

let chartPoints;
await step('6.5', 'Rehearsed reading appears in the site chart series, zero kept', async () => {
  const site = (await source.listSites())[0];
  chartPoints = await source.getObservationSeries(site.id, 'ph');
  assert.equal(chartPoints.length, 1);
  assert.equal(chartPoints[0].value, 7.2);
  const sediment = await source.getObservationSeries(site.id, 'sediment');
  assert.equal(sediment[0]?.value, 0);
  return `pH series [${chartPoints.map((p) => p.value)}]; sediment series [${sediment.map((p) => p.value)}]`;
}, { needsPublication: true });

await step('6.6', 'Rehearsed reading in the CSV download', async () => {
  const dataset = { sites: await source.listSites(), records: await source.listObservations() };
  const long = longCsv(dataset).trim().split('\r\n'), wide = wideCsv(dataset).trim().split('\r\n');
  assert.equal(long[0], LONG_HEADERS.join(','));
  const ph = long.filter((line) => line.includes(',ph,'));
  assert.equal(ph.length, 1, 'only the latest approved revision');
  assert.match(ph[0], /,ph,7\.2,pH,/);
  assert.equal(long.filter((line) => /,sediment,0,mg\/L,/.test(line)).length, 1, 'a measured zero stays in the file');
  assert.equal(wide.length, 2, 'one visit row');
  return ph[0];
}, { needsPublication: true });

const file = join(out, 'journey-results.json');
const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { project: process.env.GCLOUD_PROJECT ?? null, review: null, results: [] };
saved.results.push(...results);
writeFileSync(file, JSON.stringify(saved, null, 1));
process.exit(results.some((r) => r.result === 'FAIL') ? 1 : 0);
