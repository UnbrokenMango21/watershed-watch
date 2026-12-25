// The publisher's own output, cut to the public allowlist, must load through the production dashboard reader and
// come out of the public download unchanged. The two sides live in different folders and changed in different
// pull requests, so this joins them without an emulator or a network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildLatestFeature, buildPublicationBundle } from '../../publication/transform.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.includes('/public-dashboard/')) {
      const candidate = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return next(candidate.href, context);
    }
    return next(specifier, context);
  },
});
const { ArcgisDashboardDataSource } = await import('../../public-dashboard/lib/data/ArcgisDashboardDataSource.ts');
const { LONG_HEADERS, longCsv, wideCsv } = await import('../../public-dashboard/lib/downloads/dataset.ts');

const schema = JSON.parse(readFileSync(new URL('../../config/arcgis_publication_schema.json', import.meta.url), 'utf8'));
const LAYERS = { sites: 'SamplingSites', observations: 'ApprovedObservations', measurements: 'Measurements', latest: 'LatestSiteConditions' };
const layer = (kind) => schema.layers.find((l) => l.name === LAYERS[kind]);
const publicRows = (kind, features) => {
  const allowed = new Set(layer(kind).fields.filter((f) => f.public).map((f) => f.name));
  return features.map((f, i) => ({ OBJECTID: i + 1, ...Object.fromEntries(Object.entries(f.attributes).filter(([k]) => allowed.has(k))) }));
};

function publish(measurements) {
  const submission = {
    submission_id: 'private-submission', event_id: 'private-event', collector_user_id: 'private-collector', site_id: 'site-1', status: 'APPROVED',
    current_revision_id: 'private-revision', reviewed_revision_id: 'private-revision', review_decision: 'APPROVE', reviewer_user_id: 'private-reviewer',
    science_editors: ['private-editor'], reviewed_at: new Date('2026-08-17T15:00:00Z'), overall_quality_score: 96,
  };
  const revision = {
    revision_id: 'private-revision', revision_no: 2, submission_id: 'private-submission', event_id: 'private-event', collector_user_id: 'private-collector',
    site_id: 'site-1', revision_status: 'SUBMITTED', collected_at: new Date('2026-08-16T14:30:00Z'), latitude: 40.7934, longitude: -77.86,
    data_collected_by: 'Private Name', schema_version: '0.3.0',
  };
  const site = { publication_approved: true, site_id: 'site-1', site_code: 'WB-001', county: 'Centre', watershed_name: 'Spring Creek', latitude: 40.793, longitude: -77.861, active: true, updated_at: new Date('2026-08-01T00:00:00Z') };
  const bundle = buildPublicationBundle({ submission, revision, site, measurements });
  const latest = buildLatestFeature({ siteFeature: bundle.siteFeature, latestObservationFeature: bundle.observationFeature, sampleCount: 1 });
  return {
    sites: publicRows('sites', [bundle.siteFeature]), observations: publicRows('observations', [bundle.observationFeature]),
    measurements: publicRows('measurements', bundle.measurements), latest: publicRows('latest', [latest]),
  };
}

function reader(views) {
  const kinds = Object.keys(LAYERS);
  const urls = Object.fromEntries(kinds.map((k) => [k, `https://services9.arcgis.com/test/arcgis/rest/services/Test_${k}/FeatureServer/0`]));
  return new ArcgisDashboardDataSource(urls, async (input) => {
    const url = new URL(input), kind = kinds.find((k) => url.pathname.includes(`Test_${k}/`)), rows = views[kind];
    let body;
    if (url.pathname.endsWith('/FeatureServer')) body = { isView: true, capabilities: 'Query' };
    else if (!url.pathname.endsWith('/query')) body = { objectIdField: 'OBJECTID', maxRecordCount: 1000, capabilities: 'Query', fields: [{ name: 'OBJECTID', type: 'esriFieldTypeOID' }, ...layer(kind).fields.filter((f) => f.public)] };
    else if (url.searchParams.has('returnIdsOnly')) body = { objectIds: rows.map((r) => r.OBJECTID) };
    else {
      const ids = url.searchParams.get('objectIds').split(',').map(Number);
      body = { features: rows.filter((r) => ids.includes(r.OBJECTID)).map((attributes) => ({ attributes })) };
    }
    return new Response(JSON.stringify(body));
  });
}
const reading = (id, parameter_code, value, unit_code, extra) => ({ measurement_id: id, parameter_code, value, unit_code, entered_value: value, ...extra });

test('an approved visit reaches the public download with its values, basis and zero intact and nothing private', async () => {
  const source = reader(publish([
    reading('m1', 'PH', 7.2, 'pH'), reading('m2', 'NITRATE_MG_L', 1.25, 'mg/L as N', { entered_value: 5.53, entered_unit_code: 'mg-no3-l' }), reading('m3', 'SEDIMENT_MG_L', 0, 'mg/L'),
  ]));
  const dataset = { sites: await source.listSites(), records: await source.listObservations() };
  const long = longCsv(dataset), rows = long.trim().split('\r\n');
  assert.equal(rows[0], LONG_HEADERS.join(','));
  assert.equal(rows.length, 4, 'one row per measurement, none for what was not measured');
  assert.match(long, /,ph,7\.2,pH,,/);
  assert.match(long, /,nitrate,1\.25,mg\/L,as N,/);
  assert.match(long, /,sediment,0,mg\/L,,/);
  assert.doesNotMatch(long + wideCsv(dataset) + JSON.stringify(dataset), /private/i);
});

test('a below-detection result stops at the publisher until the lab agrees how to report it', () => {
  assert.throws(() => publish([reading('m1', 'PHOSPHATE_MG_L', 0.01, 'mg/L as P', { qualifier: '<' })]), /Qualified measurements require/);
});
