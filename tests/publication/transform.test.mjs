import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicationEligibility, buildPublicationBundle, PublicationEligibilityError } from '../../publication/transform.mjs';

const submission = { submission_id: 'submission-1', event_id: 'event-1', collector_user_id: 'collector-private', site_id: 'site-1', status: 'APPROVED', current_revision_id: 'revision-2', current_revision_no: 2, review_decision: 'APPROVE', reviewed_revision_id: 'revision-2', reviewer_user_id: 'reviewer-private', reviewed_at: new Date('2026-08-16T16:00:00Z'), overall_quality_score: 92.3333, warning_flag_count: 4, validation_rules_version: '0.1.0', quality_algorithm_version: '0.1.0', schema_version: '0.1.0', mobile_app_version: '0.1.0' };
const revision = { revision_id: 'revision-2', revision_no: 2, submission_id: 'submission-1', event_id: 'event-1', collector_user_id: 'collector-private', site_id: 'site-1', revision_status: 'SUBMITTED', collected_at: new Date('2026-08-16T14:30:00Z'), latitude: 40.7934, longitude: -77.86, gps_accuracy_m: 4.2, site_distance_m: 3.1, data_collected_by: 'Student/researcher', test_type: 'In-situ / Field Instrument', method_name: 'Field meter', instrument_name: 'Multiparameter sonde', weather_condition: 'CLEAR', temp_entered_value: 20, temp_entered_unit: 'C', temp_c: 20, temp_f: 68, schema_version: '0.1.0', mobile_app_version: '0.1.0' };
const site = { publication_approved: true, site_id: 'site-1', site_code: 'WB-001', site_name_display: 'Spring Creek at Example Reach', county: 'Centre', watershed_name: 'Spring Creek', latitude: 40.793, longitude: -77.861, active: true, updated_at: new Date('2026-08-16T12:00:00Z') };
const measurements = [
  { measurement_id: 'm-ph', parameter_code: 'PH', display_name: 'pH', value: 7.2, unit_code: 'pH', entered_value: 7.2, entered_unit_code: 'ph-standard', method_name: 'Field meter', instrument_name: 'Sonde' },
  { measurement_id: 'm-do', parameter_code: 'DO_MG_L', display_name: 'DO (mg/L)', value: 9.1, unit_code: 'mg/L', entered_value: 9.1, entered_unit_code: 'mg-o2-l', method_name: 'Field meter', instrument_name: 'Sonde' },
  { measurement_id: 'm-cond', parameter_code: 'CONDUCTIVITY_US_CM', display_name: 'Conductivity (µS/cm)', value: 350, unit_code: 'uS/cm', entered_value: 350, entered_unit_code: 'us-cm', method_name: 'Field meter', instrument_name: 'Sonde' },
];

test('approved current immutable revision maps to typed GIS features and normalized measurements', () => {
  const bundle = buildPublicationBundle({ submission, revision, site, measurements, publishedAt: new Date('2026-08-16T17:00:00Z') });
  assert.equal(bundle.revisionId, 'revision-2'); assert.deepEqual(bundle.observationFeature.geometry.spatialReference, { wkid: 4326 }); assert.equal(bundle.observationFeature.geometry.x, -77.86); assert.equal(bundle.observationFeature.geometry.y, 40.7934);
  assert.equal(bundle.observationFeature.attributes.ph, 7.2); assert.equal(bundle.observationFeature.attributes.do_mg_l, 9.1); assert.equal(bundle.observationFeature.attributes.conductivity_us_cm, 350); assert.equal(bundle.observationFeature.attributes.quality_score, 92.3333); assert.equal(bundle.observationFeature.attributes.quality_context, 'APPROVED_WITH_VALIDATION_CONTEXT');
  assert.equal(bundle.measurements.length, 4); const temp = bundle.measurements.find((i) => i.attributes.parameter_code === 'WATER_TEMP_C'); assert.equal(temp.attributes.value, 20); assert.equal(temp.attributes.unit_code, 'degC'); assert.equal(temp.attributes.entered_value, 20); assert.equal(temp.attributes.entered_unit_code, 'C');
});

test('publication preserves canonical units and does not silently convert measurement values', () => {
  const base = buildPublicationBundle({ submission, revision, site, measurements }); const nitrate = { measurement_id: 'm-n', parameter_code: 'NITRATE_MG_L', display_name: 'Nitrate', value: 1.25, unit_code: 'mg/L as N', entered_value: 5.53, entered_unit_code: 'mg-no3-l' };
  const changed = buildPublicationBundle({ submission, revision, site, measurements: [...measurements, nitrate] }); const published = changed.measurements.find((i) => i.attributes.measurement_id === 'm-n').attributes;
  assert.equal(published.value, 1.25); assert.equal(published.unit_code, 'mg/L as N'); assert.equal(published.entered_value, 5.53); assert.equal(published.entered_unit_code, 'mg-no3-l'); assert.notEqual(base.observationFeature.attributes.record_hash, changed.observationFeature.attributes.record_hash);
});

test('unapproved and rejected submissions are never publication eligible', () => { for (const status of ['DRAFT','SUBMITTED','VALIDATING','PENDING_REVIEW','NEEDS_CORRECTION','REJECTED']) assert.throws(() => assertPublicationEligibility({ ...submission, status }, 'revision-2'), PublicationEligibilityError, status); assert.throws(() => assertPublicationEligibility({ ...submission, review_decision: 'REJECT' }, 'revision-2'), PublicationEligibilityError); });
test('an old reviewed revision cannot publish after a newer current revision exists', () => assert.throws(() => assertPublicationEligibility({ ...submission, current_revision_id: 'revision-3' }, 'revision-2'), /no longer the current revision/));
test('timestamp is preserved as the exact UTC instant in ArcGIS epoch milliseconds', () => assert.equal(buildPublicationBundle({ submission, revision, site, measurements }).observationFeature.attributes.collected_at, Date.parse('2026-08-16T14:30:00Z')));

test('public join ID is opaque, stable on retry, revision-specific and never reveals internal IDs', () => {
  const a = buildPublicationBundle({ submission, revision, site, measurements, publishedAt: 100 });
  const retry = buildPublicationBundle({ submission, revision, site, measurements, publishedAt: 200 });
  const id = a.observationFeature.attributes.observation_id;
  assert.match(id, /^[a-f0-9]{64}$/);
  assert.equal(id, retry.observationFeature.attributes.observation_id);
  assert.equal(a.observationFeature.attributes.record_hash, retry.observationFeature.attributes.record_hash);
  for (const m of a.measurements) assert.equal(m.attributes.observation_id, id);
  assert.equal(a.observationFeature.attributes.site_name, 'Sampling Site WB-001');
  assert.notEqual(a.observationFeature.attributes.collected_at, a.observationFeature.attributes.approved_at);
  const next = buildPublicationBundle({ submission: { ...submission, current_revision_id: 'revision-3', reviewed_revision_id: 'revision-3' }, revision: { ...revision, revision_id: 'revision-3', revision_no: 3 }, site, measurements });
  assert.notEqual(next.observationFeature.attributes.observation_id, id);
});


test('publisher rejects missing dates, unexpected canonical units and unhandled qualifiers', () => {
  for (const change of [{ unit_code: 'degF' }, { qualifier: '<' }, { parameter_code: 'UNKNOWN' }]) {
    assert.throws(() => buildPublicationBundle({ submission, revision, site, measurements: [{ ...measurements[0], ...change }] }), PublicationEligibilityError);
  }
  assert.throws(() => buildPublicationBundle({ submission, revision: { ...revision, collected_at: null }, site, measurements }), /timestamps are required/);
});


test('public release clearance fails closed for unknown, private and test sites', () => {
  for (const change of [{ publication_approved: undefined }, { publication_approved: false }, { publication_approved: 'true' }, { site_code: 'TEST-014' }]) {
    assert.throws(() => buildPublicationBundle({ submission, revision, measurements, site: { ...site, ...change } }), /not cleared/);
  }
  for (const collected_at of [new Date('invalid'), NaN, Infinity, { toMillis: () => NaN }]) {
    assert.throws(() => buildPublicationBundle({ submission, site, measurements, revision: { ...revision, collected_at } }), /valid timestamp/);
  }
});

test('approved observations without numerical readings publish nulls and no fabricated temperature measurement', () => {
  const empty = { ...revision, temp_entered_value: null, temp_entered_unit: null, temp_c: null, temp_f: null };
  const bundle = buildPublicationBundle({ submission, revision: empty, site, measurements: [] });
  assert.equal(bundle.observationFeature.attributes.temp_c, null);
  assert.equal(bundle.observationFeature.attributes.temp_f, null);
  assert.equal(bundle.observationFeature.attributes.ph, null);
  assert.equal(bundle.measurements.length, 0);
  assert.throws(() => buildPublicationBundle({ submission, revision: { ...empty, temp_c: 0 }, site, measurements: [] }), /finite number/);
  assert.throws(() => buildPublicationBundle({ submission, revision: { ...revision, temp_f: 0 }, site, measurements: [] }), /conversion mismatch/);
});

test('water depth publishes as a normalized length measurement without expanding ArcGIS wide schemas', () => {
  const depth = { measurement_id: 'depth', parameter_code: 'WATER_DEPTH_M', value: 0.3, unit_code: 'm', entered_value: 30, entered_unit_code: 'cm' };
  const bundle = buildPublicationBundle({ submission, revision, site, measurements: [depth] });
  assert.equal(bundle.measurements.find((row) => row.attributes.parameter_code === 'WATER_DEPTH_M').attributes.unit_code, 'm');
  assert.equal(Object.hasOwn(bundle.observationFeature.attributes, 'water_depth_m'), false);
  assert.equal(Object.hasOwn(bundle.observationFeature.attributes, 'water_color'), false);
});

test('schema 0.3.0 field context stays private: no new revision field reaches the ArcGIS features', () => {
  const v3 = {
    ...revision, schema_version: '0.3.0', weather_condition: 'Sunny/Clear', water_color: null, water_clarity: 'Slightly turbid',
    flow_condition: 'Normal', precipitation: 'Light', riparian_buffer: 'Good (51-75%)', air_temp_entered_value: 59, air_temp_entered_unit: 'F',
    air_temp_c: 15, collector_organization: 'Example University', field_notes_original: 'Culvert replaced upstream last month.',
  };
  const bundle = buildPublicationBundle({ submission, revision: v3, site, measurements });
  const published = [bundle.observationFeature.attributes, bundle.siteFeature.attributes, ...bundle.measurements.map((row) => row.attributes)];
  for (const key of ['water_clarity', 'precipitation', 'riparian_buffer', 'air_temp_entered_value', 'air_temp_entered_unit', 'air_temp_c', 'collector_organization', 'field_notes_original', 'water_color']) {
    assert.equal(published.some((attributes) => Object.hasOwn(attributes, key)), false, `${key} must not be published`);
  }
  const text = JSON.stringify(bundle);
  for (const value of ['Example University', 'Culvert replaced', 'Slightly turbid', 'Good (51-75%)']) assert.equal(text.includes(value), false, `${value} must not be published`);
});

test('ORP retired from 0.3.0 still publishes for an approved historical record', () => {
  const orp = { measurement_id: 'm-orp', parameter_code: 'ORP_MV', value: -122.4, unit_code: 'mV', entered_value: -0.1224, entered_unit_code: 'v' };
  const bundle = buildPublicationBundle({ submission, revision, site, measurements: [...measurements, orp] });
  assert.equal(bundle.observationFeature.attributes.orp_mv, -122.4);
  assert.equal(bundle.measurements.find((row) => row.attributes.parameter_code === 'ORP_MV').attributes.display_name, 'ORP');
});

test('the publisher fails closed unless an independent reviewer approved the revision', () => {
  assert.throws(() => buildPublicationBundle({ submission: { ...submission, reviewer_user_id: undefined }, revision, site, measurements }), /does not record a reviewer/);
  assert.throws(() => buildPublicationBundle({ submission: { ...submission, reviewer_user_id: '' }, revision, site, measurements }), /does not record a reviewer/);
  assert.throws(() => buildPublicationBundle({ submission: { ...submission, reviewer_user_id: 'collector-private' }, revision, site, measurements }), /collected this observation/);
  assert.throws(() => buildPublicationBundle({ submission: { ...submission, reviewer_user_id: 'revision-author' }, revision: { ...revision, collector_user_id: 'revision-author' }, site, measurements }), /collected this observation/);
  assert.throws(() => buildPublicationBundle({ submission: { ...submission, science_editors: ['lab-editor', 'reviewer-private'] }, revision, site, measurements }), PublicationEligibilityError);
  assert.doesNotThrow(() => buildPublicationBundle({ submission: { ...submission, science_editors: ['lab-editor'] }, revision, site, measurements }));
});
