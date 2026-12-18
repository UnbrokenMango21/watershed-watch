import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ArcgisDashboardDataSource, parameterFields } from '../lib/data/ArcgisDashboardDataSource.ts';
import { createRemoteWatershedLookup, createWatershedLookup, LOCAL_OUTLINE_LAYER_URL, parseWatershedLookup, parseWatershedQuery, REGIONAL_OUTLINE_LAYER_URL } from '../lib/geography/watershedContext.ts';

test('watershed requests require one explicit valid level and coordinate pair', () => {
  for (const value of ['level=12', 'level=12&x=-77.86', 'level=12&x=&y=40', 'level=12&x=%20&y=40',
    'level=12&x=0&x=-77.86&y=40', 'level=12&x=-77.86&y=40&url=https://example.test',
    'level=12&x=Infinity&y=40', 'level=12&x=0x10&y=40', 'level=12&x=-181&y=40',
    'level=12&x=-77.86&y=91', 'level=8&x=-77.86&y=40']) {
    assert.equal(parseWatershedQuery(new URLSearchParams(value)), null, value);
  }
  assert.deepEqual(parseWatershedQuery(new URLSearchParams('level=12&x=-77.86&y=40.7934')), { level: 12, longitude: -77.86, latitude: 40.7934 });
  assert.deepEqual(parseWatershedQuery(new URLSearchParams('level=10&x=0&y=0')), { level: 10, longitude: 0, latitude: 0 });
});

const schema = JSON.parse(readFileSync(new URL('../../config/arcgis_publication_schema.json', import.meta.url)));
const kinds = ['sites', 'observations', 'measurements', 'latest'];
const urls = Object.fromEntries(kinds.map((kind, i) => [kind, `https://services9.arcgis.com/test/arcgis/rest/services/Public_${kind}/FeatureServer/${i}`]));
const time = Date.parse('2026-09-01T14:30:00Z');
const record = { observation_id: 'opaque-public-record', site_id: "site's-1", collected_at: time };

function geographyFixture(change = () => {}) {
  const calls = [];
  let clock = time;
  const lookup = createWatershedLookup(async (input, options) => {
    const url = new URL(input); calls.push(url);
    assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    const level = url.pathname.includes('/MapServer/5') ? 10 : 12;
    const code = `huc${level}`;
    let body;
    if (!url.pathname.endsWith('/query')) {
      body = { fields: [{ name: code }, { name: 'name' }], editingInfo: { dataLastEditDate: time - 86400000 } };
    } else {
      assert.equal(url.searchParams.get('spatialRel'), 'esriSpatialRelIntersects');
      assert.equal(url.searchParams.get('inSR'), '4326');
      assert.equal(url.searchParams.get('outFields'), `${code},name`);
      body = { spatialReference: { wkid: 4326 }, features: [{
        attributes: { [code]: level === 10 ? '0205020401' : '020502040102', name: 'Fixture watershed' },
        geometry: { rings: [[[-78, 40], [-77, 40], [-77, 41], [-78, 40]]] },
      }] };
    }
    change(body, url);
    return new Response(JSON.stringify(body));
  }, () => clock);
  return { lookup, calls, advance: () => { clock += 16 * 60 * 1000; } };
}

test('reference geography uses real point queries, bounded field selection and coordinate-specific expiring cache', async () => {
  const f = geographyFixture();
  const [a, b] = await Promise.all([f.lookup(12, -77.86, 40.79), f.lookup(12, -77.86, 40.79)]);
  assert.deepEqual(a, b); assert.equal(a.status, 'found'); assert.equal(a.huc, '020502040102');
  assert.equal(a.dataLastEditedAt, new Date(time - 86400000).toISOString());
  assert.equal(a.polygon.spatialReference.wkid, 4326); assert.equal(f.calls.length, 2);
  await f.lookup(12, -77.860001, 40.79); assert.equal(f.calls.length, 4);
  f.advance(); await f.lookup(12, -77.86, 40.79); assert.equal(f.calls.length, 6);
  const huc10 = await f.lookup(10, -77.86, 40.79);
  assert.equal(huc10.huc, '0205020401'); assert.equal(huc10.polygon, undefined);
});

test('geography errors retry without fabricated fallback; empty and ambiguous polygons remain explicit', async () => {
  let failed = false;
  const f = geographyFixture(body => { if (!failed) { failed = true; body.error = { code: 503 }; } });
  assert.equal((await f.lookup(12, -77.86, 40.79)).status, 'error');
  assert.equal((await f.lookup(12, -77.86, 40.79)).status, 'found');
  for (const [change, expected] of [
    [body => { if (body.features) body.features = []; }, 'unmapped'],
    [body => { if (body.features) body.features.push(body.features[0]); }, 'ambiguous'],
    [body => { if (body.features) body.exceededTransferLimit = true; }, 'ambiguous'],
    [body => { if (body.features) body.features[0].attributes.huc12 = 'invalid'; }, 'error'],
    [body => { if (body.fields) body.fields = [{ name: 'private_field' }]; }, 'error'],
    [body => { if (body.features) body.spatialReference.wkid = 3857; }, 'error'],
  ]) {
    const result = await geographyFixture(change).lookup(12, -77.86, 40.79);
    assert.equal(result.status, expected); assert.equal(result.huc, undefined);
  }
  const invalid = geographyFixture();
  assert.equal((await invalid.lookup(12, 181, 40)).status, 'error'); assert.equal(invalid.calls.length, 0);
});
function fixture(mutator = () => {}) {
  const rows = {
    sites: [{ OBJECTID: 1, site_id: record.site_id, site_code: 'PUBLIC-1', site_name: 'Sampling Site PUBLIC-1', longitude: -77, latitude: 41 }],
    observations: [{ OBJECTID: 1, ...record, approved_at: time + 86400000 }],
    measurements: [{ OBJECTID: 1, ...record, parameter_code: 'WATER_TEMP_C', value: 0, unit_code: 'degC' }],
    latest: [{ OBJECTID: 1, ...record, temp_c: 0, ph: null }],
  };
  const calls = [];
  const fetcher = async (input, options) => {
    assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    const url = new URL(input), kind = kinds.find((k) => url.pathname.includes(`Public_${k}/`));
    assert.ok(kind); calls.push(url);
    const dataset = schema.layers[kinds.indexOf(kind)];
    let body;
    if (url.pathname.endsWith('/FeatureServer')) body = { isView: true, capabilities: 'Query' };
    else if (!url.pathname.endsWith('/query')) body = { objectIdField: 'OBJECTID', maxRecordCount: 1, capabilities: 'Query', fields: [{ name: 'OBJECTID', type: 'esriFieldTypeOID' }, ...dataset.fields.filter((f) => f.public)] };
    else if (url.searchParams.has('returnIdsOnly')) {
      const code = /parameter_code='([^']+)'/.exec(url.searchParams.get('where') || '')?.[1];
      body = { objectIds: rows[kind].filter(r => !code || r.parameter_code === code).map((r) => r.OBJECTID) };
    }
    else body = { features: rows[kind].filter((r) => url.searchParams.get('objectIds').split(',').map(Number).includes(r.OBJECTID)).map((attributes) => ({ attributes })) };
    mutator(body, kind, url, rows);
    return new Response(JSON.stringify(body));
  };
  return { source: new ArcgisDashboardDataSource(urls, fetcher), rows, calls };
}

test('public adapter joins opaque IDs, preserves zero/units and uses collection time, not approval time', async () => {
  const { source, calls } = fixture();
  assert.equal((await source.listSites())[0].id, record.site_id);
  const latest = (await source.listLatestSiteConditions())[0];
  assert.equal(latest.observedAt, new Date(time).toISOString());
  assert.equal(latest.measurements.length, 1); assert.equal(latest.measurements[0].value, 0);
  const series = await source.getObservationSeries(record.site_id, 'waterTemperature');
  assert.deepEqual(series, [{ observationId: record.observation_id, observedAt: new Date(time).toISOString(), parameter: 'waterTemperature', value: 0, unit: '°C' }]);
  assert.ok(calls.some((u) => u.searchParams.get('where')?.includes("site_id='site''s-1'")));
  assert.ok(calls.every((u) => !u.searchParams.get('outFields')?.includes('*')));
});

test('ID pagination loads every row even when each service page holds only one record', async () => {
  const { source, rows, calls } = fixture();
  rows.sites.push({ ...rows.sites[0], OBJECTID: 2, site_id: 'site-2', site_code: 'PUBLIC-2' });
  assert.equal((await source.listSites()).length, 2);
  assert.equal(calls.filter((u) => u.searchParams.has('objectIds')).length, 2);
});

test('privacy/schema failures, private sources and partial pages fail closed', async () => {
  for (const mutate of [
    (body) => { if (body.fields) body.fields.push({ name: 'collector_user_id', type: 'esriFieldTypeString' }); },
    (body) => { if ('isView' in body) body.isView = false; },
    (body) => { if (body.capabilities) body.capabilities = 'Query,Update'; },
    (body) => { if (body.features) body.exceededTransferLimit = true; },
    (body) => { if (body.objectIds) body.exceededTransferLimit = true; },
  ]) await assert.rejects(fixture(mutate).source.listSites());
  assert.throws(() => new ArcgisDashboardDataSource({ ...urls, sites: urls.sites + '?token=credential' }));
});

test('orphan/wrong-site/duplicate measurements and unexpected units cannot silently enter a series', async () => {
  for (const change of [
    (r) => { r.measurements[0].observation_id = 'orphan'; },
    (r) => { r.measurements[0].site_id = 'other-site'; },
    (r) => { r.measurements[0].unit_code = 'degF'; },
    (r) => { r.measurements.push({ ...r.measurements[0], OBJECTID: 2 }); },
    (r) => { r.measurements[0].value = null; },
    (r) => { r.measurements[0].qualifier = '<'; },
    (r) => { r.measurements[0].collected_at += 1; },
  ]) { const f = fixture(); change(f.rows); await assert.rejects(f.source.getObservationSeries(record.site_id, 'waterTemperature')); }
});

test('empty approved views stay empty, invalid dates fail, errors do not become demo records', async () => {
  const f = fixture(); f.rows.sites.length = 0; assert.deepEqual(await f.source.listSites(), []);
  await assert.rejects(f.source.getObservationSeries(record.site_id, 'waterTemperature', 'invalid'));
  await assert.rejects(fixture((body) => { body.error = { code: 403 }; }).source.listSites());
  assert.equal(parameterFields.nitrate.unit, 'mg/L as N');
  assert.equal(parameterFields.phosphate.unit, 'mg/L as P');
});

test('optional water depth uses approved generic measurements, preserves absence and cannot widen public schemas', async () => {
  const f = fixture();
  assert.deepEqual(await f.source.getObservationSeries(record.site_id, 'waterDepth'), []);
  assert.equal((await f.source.listLatestSiteConditions())[0].measurements.some(m => m.parameter === 'waterDepth'), false);
  f.rows.measurements.push({ OBJECTID: 2, ...record, parameter_code: 'WATER_DEPTH_M', value: 0, unit_code: 'm' });
  const series = await f.source.getObservationSeries(record.site_id, 'waterDepth');
  assert.equal(series.length, 1); assert.equal(series[0].value, 0); assert.equal(series[0].unit, 'm');
  f.rows.measurements[1].unit_code = 'm3/s';
  await assert.rejects(f.source.getObservationSeries(record.site_id, 'waterDepth'));
  for (const name of ['weather_condition', 'water_color', 'flow_condition', 'water_depth_m']) {
    await assert.rejects(fixture((body, kind) => {
      if (kind === 'latest' && body.fields) body.fields.push({ name, type: 'esriFieldTypeString' });
    }).source.listLatestSiteConditions());
  }
});


test('retry recovers transient failure, and configured units match the native production contract', async () => {
  let failures = 0;
  const f = fixture((body, kind, url) => {
    if (url.searchParams.has('objectIds') && failures++ === 0) throw new Error('temporary network outage');
  });
  assert.equal((await f.source.listSites()).length, 1);
  assert.equal(failures, 2);
  const catalog = JSON.parse(readFileSync(new URL('../../config/production_measurement_catalog.json', import.meta.url)));
  for (const p of Object.values(parameterFields)) {
    assert.equal(p.unit, catalog.measurements.find((m) => m.parameterCode === p.code).canonicalUnit);
  }
  const series = await f.source.getObservationSeries(record.site_id, 'waterTemperature', new Date(time + 1).toISOString());
  assert.deepEqual(series, []);
});

test('production public sites become map markers without demo mode, and an empty view yields none', async () => {
  const { siteMarkerAttributes } = await import('../components/dashboard/siteMarkers.ts');
  const sites = await fixture().source.listSites();
  const markers = siteMarkerAttributes(sites, () => 'Reviewed');
  assert.deepEqual(markers.map((m) => [m.siteId, m.code]), [[record.site_id, 'PUBLIC-1']]);
  const none = fixture();
  none.rows.sites.length = 0;
  const empty = await none.source.listSites();
  assert.deepEqual(siteMarkerAttributes(empty, () => 'Reviewed'), []);
  const mapSource = readFileSync(new URL('../components/dashboard/useDashboardMap.ts', import.meta.url), 'utf8');
  assert.ok(!/demoMode/.test(mapSource), 'site plotting must not depend on demo mode');
});

test('site search filters by stable local object IDs and never embeds search strings', async () => {
  const { markerFilter, siteMarkerAttributes } = await import('../components/dashboard/siteMarkers.ts');
  const sites = [{ id: 'one' }, { id: "site's own ID" }, { id: 'three' }];
  const markers = siteMarkerAttributes(sites, () => 'Reviewed');
  assert.equal(markerFilter(markers, new Set(sites.map(site => site.id))), '');
  assert.equal(markerFilter(markers, new Set(["site's own ID"])), 'ObjectID IN (2)');
  assert.equal(markerFilter(markers, new Set(['one', 'three'])), 'ObjectID IN (1,3)');
  assert.equal(markerFilter(markers, new Set(['not-in-view'])), '1=0');
  assert.equal(markerFilter([], new Set()), '1=0');
});

test('browser watershed lookups use the same-origin route, validate responses strictly and never cache failures', async () => {
  // Map outlines come from CORS-enabled Esri copies of the USGS WBD; identification never calls USGS from the browser.
  for (const url of [REGIONAL_OUTLINE_LAYER_URL, LOCAL_OUTLINE_LAYER_URL]) assert.match(url, /^https:\/\/services\.arcgis\.com\/.+\/FeatureServer\/0$/);
  const calls = [];
  let reply = { status: 'found', level: 12, sourceUrl: 'https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/6', checkedAt: '2026-10-16T12:00:00.000Z',
    huc: '020502040102', name: 'Slab Cabin Run', polygon: { rings: [[[-77.9, 40.7], [-77.8, 40.7], [-77.8, 40.8], [-77.9, 40.7]]], spatialReference: { wkid: 4326 } } };
  const lookup = createRemoteWatershedLookup(async (input, options) => {
    calls.push({ input, options });
    if (reply instanceof Error) throw reply;
    return { ok: true, json: async () => reply };
  }, () => Date.parse('2026-10-16T12:00:00Z'));
  const found = await lookup(12, -77.86, 40.7934);
  assert.equal(found.status, 'found'); assert.equal(found.huc, '020502040102'); assert.ok(found.polygon);
  assert.equal(calls[0].input, '/api/watershed?level=12&x=-77.86&y=40.7934');
  assert.equal(calls[0].options.credentials, 'omit');
  await lookup(12, -77.86, 40.7934);
  assert.equal(calls.length, 1, 'successful lookups are cached per exact coordinates');
  for (const bad of [{ ...reply, level: 10 }, { ...reply, huc: '0205' }, { ...reply, sourceUrl: 'http://example.test' },
    { ...reply, polygon: { rings: [[[999, 40]]], spatialReference: { wkid: 4326 } } }, { status: 'mystery' }]) {
    assert.equal(parseWatershedLookup(bad, 12), null, JSON.stringify(bad));
  }
  reply = new Error('offline');
  assert.equal((await lookup(10, -77.86, 40.7934)).status, 'error');
  assert.equal((await lookup(10, -77.86, 40.7934)).status, 'error');
  assert.equal(calls.length, 3, 'errors are not cached, so Retry issues a real request');
});

test('network observations join approved records across sites and fail closed like a single-site series', async () => {
  const f = fixture();
  f.rows.measurements.push({ OBJECTID: 2, ...record, parameter_code: 'DO_MG_L', value: 9.4, unit_code: 'mg/L' });
  f.rows.measurements.push({ OBJECTID: 3, ...record, parameter_code: 'NOT_CHARTED', value: 1, unit_code: 'x' });
  const records = await f.source.listObservations();
  assert.equal(records.length, 1);
  assert.equal(records[0].siteId, record.site_id);
  assert.equal(records[0].observedAt, new Date(time).toISOString());
  assert.deepEqual(Object.keys(records[0].measurements).sort(), ['dissolvedOxygen', 'waterTemperature']);
  assert.equal(records[0].measurements.waterTemperature.value, 0);
  assert.equal(records[0].measurements.dissolvedOxygen.unit, 'mg/L');
  const empty = fixture(); empty.rows.observations.length = 0; empty.rows.measurements.length = 0;
  assert.deepEqual(await empty.source.listObservations(), []);
  for (const change of [
    (r) => { r.measurements[0].observation_id = 'orphan'; },
    (r) => { r.measurements[0].site_id = 'other-site'; },
    (r) => { r.measurements[0].unit_code = 'degF'; },
    (r) => { r.measurements.push({ ...r.measurements[0], OBJECTID: 2 }); },
    (r) => { r.measurements[0].qualifier = '<'; },
    (r) => { r.measurements[0].collected_at += 1; },
    (r) => { r.observations.push({ ...r.observations[0], OBJECTID: 2 }); },
    (r) => { delete r.observations[0].approved_at; },
  ]) { const g = fixture(); change(g.rows); await assert.rejects(g.source.listObservations()); }
});

test('chart statistics use only published values: median, range, count, pairing and per-site medians', async () => {
  const { summarize, pairedPoints, siteMedians, formatRange, formatValue, stepOption } = await import('../components/dashboard/chart-data.ts');
  const { niceTicks } = await import('../lib/charts/scales.ts');
  assert.equal(summarize([]), null);
  assert.deepEqual(summarize([3, 0.5, 1]), { count: 3, min: 0.5, max: 3, median: 1 });
  assert.equal(summarize([4, 1, 3, 2]).median, 2.5);
  assert.equal(summarize([0]).median, 0, 'zero is a reading, not a missing value');
  assert.equal(formatRange(summarize([0.5, 3]), 1, 'mg/L'), '0.5 to 3.0 mg/L');
  assert.equal(formatValue(7.2, 2, 'pH'), '7.20');
  const at = (d) => new Date(Date.UTC(2026, 5, d)).toISOString();
  const records = [
    { observationId: 'a', siteId: 's1', observedAt: at(1), measurements: { discharge: { value: 1.2 }, nitrate: { value: 0.5 } } },
    { observationId: 'b', siteId: 's1', observedAt: at(2), measurements: { nitrate: { value: 0.7 } } },
    { observationId: 'c', siteId: 's2', observedAt: at(3), measurements: { discharge: { value: 2.4 } } },
    { observationId: 'd', siteId: 's2', observedAt: at(4), measurements: { nitrate: { value: 1.1 } } },
  ];
  assert.deepEqual(pairedPoints(records, 'discharge', 'nitrate').map((p) => [p.observationId, p.x, p.y]), [['a', 1.2, 0.5]], 'pairs never cross observations');
  const sites = [{ id: 's1', code: 'A', name: 'A' }, { id: 's2', code: 'B', name: 'B' }, { id: 's3', code: 'C', name: 'C' }];
  const medians = siteMedians(records, sites, 'nitrate');
  assert.deepEqual(medians.map((m) => [m.site.id, m.summary.median, m.summary.count]), [['s2', 1.1, 1], ['s1', 0.6, 2]], 'sites without the parameter are left out, not zero');
  assert.ok(medians.every((m) => m.excluded === 0));
  const ticks = niceTicks(0.42, 3.1);
  assert.ok(ticks[0] <= 0.42 && ticks.at(-1) >= 3.1 && ticks.length >= 3);
  assert.equal(stepOption(['a', 'b', 'c'], 'a', -1), 'c');
  assert.equal(stepOption(['a', 'b', 'c'], 'c', 1), 'a');
});

test('per-site medians: odd and even counts, zero kept, missing and qualified readings never become zero', async () => {
  const { siteMedians } = await import('../components/dashboard/chart-data.ts');
  const at = (d) => new Date(Date.UTC(2026, 5, d)).toISOString();
  const reading = (value, extra = {}) => ({ parameter: 'nitrate', value, unit: 'mg/L', observedAt: at(1), ...extra });
  const row = (id, siteId, nitrate) => ({ observationId: id, siteId, observedAt: at(1), measurements: nitrate === undefined ? { ph: { parameter: 'ph', value: 7, unit: 'pH', observedAt: at(1) } } : { nitrate } });
  const sites = [{ id: 'odd', code: 'B' }, { id: 'even', code: 'A' }, { id: 'zero', code: 'C' }, { id: 'bdl', code: 'D' }, { id: 'none', code: 'E' }, { id: 'tie', code: 'F' }];
  const records = [
    row('1', 'odd', reading(5)), row('2', 'odd', reading(1)), row('3', 'odd', reading(3)), row('4', 'odd'),
    row('5', 'even', reading(4)), row('6', 'even', reading(1)), row('7', 'even', reading(2)), row('8', 'even', reading(10)),
    row('9', 'zero', reading(0)), row('10', 'zero', reading(0)), row('11', 'zero', reading(0.4)),
    row('12', 'bdl', reading(0.2, { qualifier: '<' })), row('13', 'bdl', reading(0.8)), row('14', 'bdl', reading(1.2)),
    row('15', 'bdl', reading(Number.NaN)), row('16', 'none', reading(0.1, { qualifier: 'BDL' })), row('17', 'none'),
    row('18', 'tie', reading(3)), row('19', 'elsewhere', reading(99)),
  ];
  const result = siteMedians(records, sites, 'nitrate');
  const by = Object.fromEntries(result.map((m) => [m.site.id, m]));
  assert.equal(by.odd.summary.median, 3, 'odd count takes the middle reading');
  assert.equal(by.odd.summary.count, 3, 'a visit without the parameter adds nothing');
  assert.equal(by.even.summary.median, 3, 'even count averages the two middle readings (2 and 4)');
  assert.equal(by.zero.summary.median, 0, 'zero is a reading, not a missing value');
  assert.deepEqual([by.bdl.summary.median, by.bdl.summary.count, by.bdl.excluded], [1, 2, 2], 'qualified and non-finite readings are excluded and counted, not set to zero');
  assert.equal(by.none, undefined, 'a site whose only reading is qualified has no median rather than a zero');
  assert.ok(!result.some((m) => m.site.id === 'elsewhere'), 'records for unknown sites are ignored');
  assert.deepEqual(result.map((m) => m.site.code), ['A', 'B', 'F', 'D', 'C'], 'highest median first, ties by site code');
  assert.deepEqual(siteMedians([], sites, 'nitrate'), []);
});

test('ORP remains retired and the sediment option refers only to its own measurement', async () => {
  const utils = readFileSync(new URL('../components/dashboard/dashboard-utils.tsx', import.meta.url), 'utf8');
  assert.match(utils, /key: "oxidationReductionPotential"[^\n]*retired: true/);
  const options = readFileSync(new URL('../components/dashboard/chart-options.ts', import.meta.url), 'utf8');
  assert.ok(options.includes('sediment: option("sediment", "Sediment", "sediment", 3)'));
  assert.ok(!options.includes('option("totalSuspendedSolids"'));
  assert.ok(!/oxidationReductionPotential/.test(options));
  const catalog = JSON.parse(readFileSync(new URL('../../config/production_measurement_catalog.json', import.meta.url)));
  assert.equal(catalog.measurements.find((m) => m.uiKey === 'totalSuspendedSolids').support, 'FEATURE_GATED');
});

test('network chart downloads keep values exact, dates sortable and formulas inert', async () => {
  const { csvCell, isoDay, slug, toCsv, toneSteps } = await import('../components/dashboard/network-data.ts');
  assert.equal(isoDay('2026-03-02T03:30:00Z'), '2026-03-01', 'Eastern calendar date, not UTC');
  assert.equal(csvCell(12.3456789), '12.3456789');
  assert.equal(csvCell('-3.5'), '-3.5', 'a negative number stays a number');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell('Sampling Site 1, upper'), '"Sampling Site 1, upper"');
  assert.equal(toCsv(['Site', 'Value'], [['Sampling Site 1', 4.2]]), 'Site,Value\r\nSampling Site 1,4.2\r\n');
  assert.equal(slug('Flow and chemistry / Nitrate (as N)'), 'flow-and-chemistry-nitrate-as-n');
});

test('chart sound: higher readings play higher, long gaps rest, one shared scale', async () => {
  const { toneSteps } = await import('../components/dashboard/network-data.ts');
  const day = 86_400_000;
  const { steps, duration } = toneSteps([{ t: 0, value: 0 }, { t: 21 * day, value: 10 }, { t: 43 * day, value: 5 }], 0, 10);
  assert.deepEqual(steps.map((s) => s.frequency), [220, 1244.51, null, 523.25]);
  assert.deepEqual(toneSteps([{ t: 0, value: 0 }, { t: 30 * day, value: 10 }, { t: 120 * day, value: 5 }], 0, 10).steps.map((s) => s.frequency), [220, null, 1244.51, null, 523.25], 'gaps beyond 21 days are represented by rests');
  assert.ok(steps[1].frequency > steps[0].frequency);
  assert.equal(duration, 0.62);
  assert.equal(toneSteps([{ t: 0, value: 3 }], 3, 3).steps[0].frequency, 523.25, 'a flat scale plays the middle note');
});

test('approved amendments replace a chart point and an export row without changing the public field list', async () => {
  const f = fixture();
  const family = 'a'.repeat(32);
  const oldId = family + 'b'.repeat(32), newId = family + '.' + 'c'.repeat(31);
  f.rows.observations[0].observation_id = oldId;
  f.rows.measurements[0].observation_id = oldId;
  f.rows.observations.push({...f.rows.observations[0],OBJECTID:2,observation_id:newId,approved_at:time+172800000});
  f.rows.measurements.push({...f.rows.measurements[0],OBJECTID:2,observation_id:newId,value:12.2});
  f.rows.measurements.push({...f.rows.measurements[0],OBJECTID:3,observation_id:newId,parameter_code:'SEDIMENT_MG_L',unit_code:'mg/L',value:0});
  const records = await f.source.listObservations();
  assert.equal(records.length,1);
  assert.equal(records[0].measurements.sediment.value,0);
  assert.deepEqual((await f.source.getObservationSeries(record.site_id,'waterTemperature')).map(x=>x.value),[12.2]);
  assert.equal((await f.source.getObservationSeries(record.site_id,'sediment'))[0].value,0);
});
