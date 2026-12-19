import test from 'node:test';
import assert from 'node:assert/strict';
import { ArcGISRestClient, ArcGISConflictError } from '../../publication/arcgisRest.mjs';
import { buildLatestFeature, buildPublicationBundle } from '../../publication/transform.mjs';

function fakeArcGIS() {
  const layers = new Map([[0, []], [1, []], [2, []], [3, []]]); let nextOid = 1;
  const parseWhere = (where) => { const m = /^([A-Za-z0-9_]+) = '((?:''|[^'])*)'$/.exec(where.trim()); if (!m) throw new Error(`Unsupported fake where: ${where}`); return [m[1], m[2].replaceAll("''", "'")]; };
  const response = (payload) => ({ ok: true, status: 200, json: async () => payload });
  const fetchImpl = async (url, options) => {
    if (url.includes('/oauth2/token')) return response({ access_token: 'fake-token', expires_in: 3600 });
    const match = /FeatureServer\/(\d+)\/(query|addFeatures|updateFeatures)$/.exec(url); if (!match) throw new Error(`Unexpected fake URL ${url}`);
    const id = Number(match[1]); const op = match[2]; const body = options.body; const store = layers.get(id);
    if (op === 'query') { const [field, value] = parseWhere(body.get('where')); let features = store.filter((f) => String(f.attributes[field]) === value).map((f) => structuredClone(f)); if (body.get('orderByFields')) features.sort((a,b) => Number(b.attributes.collected_at ?? 0)-Number(a.attributes.collected_at ?? 0) || Number(b.attributes.OBJECTID)-Number(a.attributes.OBJECTID)); const limit = Number(body.get('resultRecordCount') ?? 0); if (limit > 0) features = features.slice(0, limit); if (body.get('returnCountOnly') === 'true') return response({ count: features.length }); return response({ features }); }
    if (op === 'addFeatures') { const results = JSON.parse(body.get('features')).map((feature) => { const stored = structuredClone(feature); stored.attributes.OBJECTID = nextOid++; stored.attributes.GlobalID = `{fake-${stored.attributes.OBJECTID}}`; store.push(stored); return { success: true, objectId: stored.attributes.OBJECTID, globalId: stored.attributes.GlobalID }; }); return response({ addResults: results }); }
    const incoming = JSON.parse(body.get('features'))[0]; const oid = incoming.attributes.OBJECTID; const index = store.findIndex((f) => f.attributes.OBJECTID === oid); if (index < 0) return response({ updateResults: [{ success:false,error:{code:404,description:'not found'} }] }); const gid = store[index].attributes.GlobalID; store[index] = structuredClone(incoming); store[index].attributes.GlobalID = gid; return response({ updateResults: [{ success:true,objectId:oid,globalId:gid }] });
  };
  return { fetchImpl, layers };
}
function bundle(revisionId='rev-1', collectedAt='2026-08-16T14:00:00Z') {
  const submission = { submission_id:`sub-${revisionId}`, event_id:`event-${revisionId}`, collector_user_id:'private', site_id:'site-1', status:'APPROVED', current_revision_id:revisionId, review_decision:'APPROVE', reviewed_revision_id:revisionId, reviewer_user_id:'reviewer-private', reviewed_at:new Date('2026-08-16T15:00:00Z'), overall_quality_score:95, warning_flag_count:0 };
  const revision = { revision_id:revisionId, revision_no:1, submission_id:submission.submission_id, event_id:submission.event_id, site_id:'site-1', revision_status:'SUBMITTED', collected_at:new Date(collectedAt), latitude:40.7, longitude:-77.8, temp_entered_value:20, temp_entered_unit:'C', temp_c:20, temp_f:68, data_collected_by:'Student/researcher', test_type:'In-situ / Field Instrument', method_name:'meter', instrument_name:'sonde' };
  const site = { publication_approved: true, site_id:'site-1', site_code:'S1', site_name_display:'Site 1', county:'Centre', watershed_name:'Spring Creek', latitude:40.71, longitude:-77.81, active:true };
  const measurements = [{ measurement_id:`m-${revisionId}`, parameter_code:'PH', display_name:'pH', value:7, unit_code:'pH', entered_value:7, entered_unit_code:'ph-standard' }]; return buildPublicationBundle({submission,revision,site,measurements});
}
const client = (fake) => new ArcGISRestClient({ layerIds: {sites:0, observations:1, latest:2, measurements:3}, featureServiceUrl:'https://example.test/FeatureServer', clientId:'id', clientSecret:'secret', fetchImpl:fake.fetchImpl });

test('approved revision retry is idempotent: exactly one observation and one copy of every measurement', async () => { const fake=fakeArcGIS(), arcgis=client(fake), data=bundle(); await arcgis.ensureSite(data.siteFeature); const first=await arcgis.ensureObservation(data.observationFeature); await arcgis.ensureMeasurements(data.revisionId,data.measurements); await arcgis.refreshLatestForSite(data.siteFeature,buildLatestFeature); const second=await arcgis.ensureObservation(data.observationFeature); await arcgis.ensureMeasurements(data.revisionId,data.measurements); await arcgis.refreshLatestForSite(data.siteFeature,buildLatestFeature); assert.equal(first.created,true); assert.equal(second.created,false); assert.equal(fake.layers.get(1).length,1); assert.equal(fake.layers.get(3).length,data.measurements.length); assert.equal(fake.layers.get(2).length,1); });
test('historical approved observation is immutable when same revision id arrives with different science', async () => { const fake=fakeArcGIS(), arcgis=client(fake), original=bundle(); await arcgis.ensureObservation(original.observationFeature); const changed=structuredClone(original.observationFeature); changed.attributes.ph=9; changed.attributes.record_hash='different-hash'; await assert.rejects(()=>arcgis.ensureObservation(changed),ArcGISConflictError); assert.equal(fake.layers.get(1)[0].attributes.ph,7); });
test('latest-site materialization selects newest approved observation while retaining historical records', async () => { const fake=fakeArcGIS(), arcgis=client(fake), older=bundle('rev-old','2026-08-15T10:00:00Z'), newer=bundle('rev-new','2026-08-16T10:00:00Z'); await arcgis.ensureSite(older.siteFeature); await arcgis.ensureObservation(newer.observationFeature); await arcgis.ensureObservation(older.observationFeature); const latest=await arcgis.refreshLatestForSite(older.siteFeature,buildLatestFeature); assert.equal(latest.sampleCount,2); assert.equal(fake.layers.get(1).length,2); assert.equal(fake.layers.get(2)[0].attributes.source_revision_id,'rev-new'); });

test('authoritative dataset IDs are discovered by name rather than assumed numeric order', async () => {
  const response = (payload) => ({ ok:true, status:200, json:async()=>payload });
  const fetchImpl = async (url) => {
    if (url.includes('/oauth2/token')) return response({ access_token:'token', expires_in:3600 });
    if (url === 'https://example.test/FeatureServer') return response({
      layers:[
        { id:7, name:'SamplingSites' },
        { id:9, name:'ApprovedObservations' },
        { id:11, name:'LatestSiteConditions' },
      ],
      tables:[{ id:3, name:'Measurements' }],
    });
    throw new Error(`Unexpected URL ${url}`);
  };
  const arcgis = new ArcGISRestClient({ featureServiceUrl:'https://example.test/FeatureServer', clientId:'id', clientSecret:'secret', fetchImpl });
  assert.deepEqual(await arcgis.ensureLayerIds(), { sites:7, observations:9, measurements:3, latest:11 });
});

test('an approved date correction counts once and recomputes latest without deleting history', async () => {
  const fake = fakeArcGIS(), api = client(fake);
  const first = bundle('first','2026-08-16T10:00:00Z'), other = bundle('other','2026-08-15T10:00:00Z');
  const amended = bundle('amendment','2026-08-14T10:00:00Z');
  amended.observationFeature.attributes.source_submission_id = first.observationFeature.attributes.source_submission_id;
  amended.observationFeature.attributes.revision_no = 2;
  for (const record of [first, other, amended]) await api.ensureObservation(record.observationFeature);
  assert.equal((await api.refreshLatestForSite(first.siteFeature,buildLatestFeature)).sampleCount,2);
  assert.equal(fake.layers.get(1).length,3);
  assert.equal(fake.layers.get(2)[0].attributes.source_revision_id,'other');
});
