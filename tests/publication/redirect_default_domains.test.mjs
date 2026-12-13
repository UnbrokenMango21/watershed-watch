import test from 'node:test';
import assert from 'node:assert/strict';
import { TARGETS, defaultDomainName, patchRequest } from '../../scripts/ops/redirect_default_domains.mjs';

test('default domains redirect to the real domains and keep the path', () => {
  assert.deepEqual(TARGETS.map(t => [t.backend, t.to]), [
    ['public-dashboard-dev', 'https://watershedwatch.app'],
    ['qc-console-dev', 'https://review.watershedwatch.app'],
  ]);
  assert.equal(defaultDomainName('qc-console-dev'),
    'projects/central-pa-watershed-dev/locations/us-central1/backends/qc-console-dev/domains/qc-console-dev--central-pa-watershed-dev.us-central1.hosted.app');
});

test('preview validates only; apply changes only the serve field; undo clears it', () => {
  const preview = patchRequest(TARGETS[0]);
  assert.match(preview.url, /validateOnly=true/);
  assert.match(preview.url, /updateMask=serve/);
  assert.deepEqual(preview.body, { serve: { redirect: { uri: 'https://watershedwatch.app', status: '301' } } });
  const apply = patchRequest(TARGETS[0], { apply: true });
  assert.doesNotMatch(apply.url, /validateOnly/);
  assert.deepEqual(patchRequest(TARGETS[1], { apply: true, undo: true }).body, {});
});
