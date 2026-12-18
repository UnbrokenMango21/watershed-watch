// Unit tests for the backup verifier. No emulator needed: snapshots are plain maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Timestamp, GeoPoint } from 'firebase-admin/firestore';
import {
  assertEmulatorOnly, buildManifest, checkIntegrity, collectionPattern, compareImmutable, compareManifests, normalize, revisionHash,
} from '../../scripts/backup/lib.mjs';
import { exportMode, productionPlan } from '../../scripts/backup/backup.mjs';

const ts = (s) => ({ __ts: [s, 0] });

function healthy() {
  const S = 'submissions/v1';
  const docs = new Map([
    ['siteCatalog/s1', { site_id: 's1' }],
    [S, {
      submission_id: 'v1', site_id: 's1', event_id: 'e1', collector_user_id: 'u-col', status: 'PUBLISHED',
      current_revision_id: 'r2', current_revision_no: 2, review_decision: 'APPROVE', reviewed_revision_id: 'r2',
      reviewer_user_id: 'u-rev', science_editors: ['u-ed'], reviewed_at: ts(100), published_at: ts(200),
    }],
    [`${S}/revisions/r1`, { revision_id: 'r1', revision_no: 1, submission_id: 'v1', site_id: 's1', event_id: 'e1', revision_status: 'SUBMITTED' }],
    [`${S}/revisions/r1/measurements/m1`, { measurement_id: 'm1', value: 6.4 }],
    [`${S}/revisions/r2`, { revision_id: 'r2', revision_no: 2, submission_id: 'v1', site_id: 's1', event_id: 'e1', revision_status: 'SUBMITTED' }],
    [`${S}/revisions/r2/measurements/m1`, { measurement_id: 'm1', value: 6.9 }],
    [`${S}/audit/review-r1-NEEDS_CORRECTION`, { event_type: 'REVIEW_NEEDS_CORRECTION' }],
    [`${S}/audit/review-r2-APPROVE`, { event_type: 'REVIEW_APPROVED' }],
    [`${S}/publication/r2`, { revision_id: 'r2', status: 'PUBLISHED' }],
    [`${S}/audit/publish-r2`, { event_type: 'ARCGIS_PUBLISHED' }],
  ]);
  return docs;
}
const codes = (findings) => findings.map((f) => f.code).sort();
const manifest = (docs, authUsers = new Map([['u-col', 'h1']])) => buildManifest({ projectId: 'demo-x', docs, authUsers, capturedAt: new Date(0) });

test('a healthy visit with a correction chain, approval and publication has no findings', () => {
  assert.deepEqual(checkIntegrity({ docs: healthy() }), []);
});

test('normalize is stable for Firestore types and idempotent', () => {
  const raw = { b: Timestamp.fromMillis(1_700_000_000_123), a: new GeoPoint(40.8, -77.8), c: [1, undefined, null], d: -0 };
  const once = normalize(raw);
  assert.deepEqual(Object.keys(once), ['a', 'b', 'c', 'd']);
  assert.deepEqual(once.b, { __ts: [1_700_000_000, 123_000_000] });
  assert.deepEqual(once.a, { __geo: [40.8, -77.8] });
  assert.equal(once.d, 0);
  assert.deepEqual(normalize(once), once);
});

test('collection patterns replace ids', () => {
  assert.equal(collectionPattern('submissions/a/revisions/b/measurements/c'), 'submissions/*/revisions/*/measurements');
  assert.equal(collectionPattern('users/u1'), 'users');
});

test('a gap in the revision chain is reported', () => {
  const docs = healthy();
  docs.set('submissions/v1/revisions/r2', { ...docs.get('submissions/v1/revisions/r2'), revision_no: 3 });
  assert.ok(codes(checkIntegrity({ docs })).includes('REVISION_CHAIN_BROKEN'));
});

test('an earlier revision that is not submitted is reported', () => {
  const docs = healthy();
  docs.set('submissions/v1/revisions/r1', { ...docs.get('submissions/v1/revisions/r1'), revision_status: 'DRAFT' });
  assert.ok(codes(checkIntegrity({ docs })).includes('EARLIER_REVISION_NOT_SUBMITTED'));
});

test('an approval pointing at a missing revision or missing audit is reported', () => {
  const docs = healthy();
  docs.set('submissions/v1', { ...docs.get('submissions/v1'), reviewed_revision_id: 'gone' });
  const found = codes(checkIntegrity({ docs }));
  assert.ok(found.includes('REVIEWED_REVISION_MISSING'));
  assert.ok(found.includes('REVIEW_AUDIT_MISSING'));
  assert.ok(found.includes('PUBLICATION_WITHOUT_APPROVAL'));
});

test('a reviewer who also edited the visit is reported', () => {
  const docs = healthy();
  docs.set('submissions/v1', { ...docs.get('submissions/v1'), reviewer_user_id: 'u-ed' });
  assert.ok(codes(checkIntegrity({ docs })).includes('REVIEWER_NOT_INDEPENDENT'));
});

test('published state without its job, or published before approval, is reported', () => {
  const docs = healthy();
  docs.delete('submissions/v1/publication/r2');
  docs.set('submissions/v1', { ...docs.get('submissions/v1'), published_at: ts(50) });
  const found = codes(checkIntegrity({ docs }));
  assert.ok(found.includes('PUBLICATION_JOB_MISSING'));
  assert.ok(found.includes('PUBLISHED_BEFORE_APPROVAL'));
});

test('orphan measurements are reported', () => {
  const docs = healthy();
  docs.set('submissions/v1/revisions/r9/measurements/m1', { measurement_id: 'm1', value: 1 });
  docs.set('submissions/nope/revisions/r1/measurements/m1', { measurement_id: 'm1', value: 1 });
  const found = checkIntegrity({ docs }).filter((f) => f.code === 'ORPHAN_MEASUREMENT');
  assert.equal(found.length, 2);
});

test('a restored copy identical to the backup passes', () => {
  assert.deepEqual(compareManifests(manifest(healthy()), manifest(healthy())), []);
});

test('changing a revision 1 measurement after backup is named as a revision 1 change', () => {
  const base = manifest(healthy());
  const docs = healthy();
  docs.set('submissions/v1/revisions/r1/measurements/m1', { measurement_id: 'm1', value: 9.9 });
  const found = codes(compareManifests(base, manifest(docs)));
  assert.deepEqual(found, ['DOCUMENT_CHANGED', 'REVISION_1_HASH_CHANGED']);
});

test('the revision hash covers measurements, so a deleted measurement changes it', () => {
  const docs = healthy();
  const before = revisionHash(docs, 'submissions/v1/revisions/r2');
  docs.delete('submissions/v1/revisions/r2/measurements/m1');
  assert.notEqual(revisionHash(docs, 'submissions/v1/revisions/r2'), before);
});

test('missing documents, added documents, count changes and Auth changes are all reported', () => {
  const base = manifest(healthy());
  const docs = healthy();
  docs.delete('submissions/v1/audit/publish-r2');
  docs.set('users/new', { role: 'COLLECTOR' });
  const found = codes(compareManifests(base, manifest(docs, new Map([['u-col', 'changed'], ['u-x', 'h']]))));
  for (const c of ['DOCUMENT_MISSING', 'DOCUMENT_ADDED', 'COUNT_CHANGED', 'AUTH_USER_CHANGED', 'AUTH_USER_ADDED', 'PUBLICATION_AUDIT_MISSING']) {
    assert.ok(found.includes(c), `${c} in ${found}`);
  }
});

test('the manifest stores digests, never field values or emails', () => {
  const docs = healthy();
  docs.set('users/u-col', { email: 'someone@emulator.invalid', display_name: 'Someone' });
  const text = JSON.stringify(manifest(docs));
  assert.ok(!text.includes('someone@emulator.invalid'));
  assert.ok(!text.includes('Someone'));
  assert.ok(!text.includes('6.4'));
});

test('only demo-* projects on a local emulator are accepted', () => {
  const env = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' };
  assert.doesNotThrow(() => assertEmulatorOnly('demo-watershed-backup', env));
  assert.throws(() => assertEmulatorOnly('central-pa-watershed-dev', env), /demo-\*/);
  assert.throws(() => assertEmulatorOnly('demo-watershed-backup', {}), /FIRESTORE_EMULATOR_HOST/);
  assert.throws(() => assertEmulatorOnly('demo-watershed-backup', { FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443' }), /local emulator/);
});

test('the production plan is printed, never executed', () => {
  const plan = productionPlan({ projectId: 'example-project', bucket: 'gs://example-bucket', date: '2026-12-18' });
  assert.match(plan.split('\n')[0], /^# NOT RUN/);
  assert.match(plan, /gcloud firestore export gs:\/\/example-bucket\/firestore\/2026-12-18/);
  assert.match(plan, /firebase auth:export/);
  for (const file of ['backup.mjs', 'verify.mjs', 'lib.mjs', 'drill.mjs']) {
    const source = readFileSync(new URL(`../../scripts/backup/${file}`, import.meta.url), 'utf8');
    assert.ok(!/child_process|execSync|spawnSync/.test(source), `${file} must not start other programs`);
  }
});

test('export mode uses the hub unless an egress proxy is present or a mode is forced', () => {
  assert.equal(exportMode({}), 'hub');
  assert.equal(exportMode({ HTTPS_PROXY: 'http://127.0.0.1:1' }), 'direct');
  assert.equal(exportMode({ HTTPS_PROXY: 'x', BACKUP_EXPORT_MODE: 'hub' }), 'hub');
});

test('point-in-time comparison accepts growth but not changes to submitted revisions', () => {
  const base = manifest(healthy());
  const grown = healthy();
  grown.set('submissions/v2', { submission_id: 'v2', status: 'DRAFT', site_id: 's1', event_id: 'e2' });
  grown.set('users/new', { role: 'COLLECTOR' });
  assert.deepEqual(compareImmutable(base, manifest(grown, new Map([['u-col', 'h1'], ['u-new', 'h2']]))), []);
  grown.set('submissions/v1/revisions/r2/measurements/m1', { measurement_id: 'm1', value: 7.5 });
  assert.deepEqual(codes(compareImmutable(base, manifest(grown, new Map()))), ['AUTH_USER_MISSING', 'SUBMITTED_REVISION_HASH_CHANGED']);
});
