import test from 'node:test';
import assert from 'node:assert/strict';
import { groupErrors, redact } from '../../scripts/ops/usage.mjs';

test('a log line keeps its meaning and loses names, addresses and record ids', () => {
  assert.equal(redact('Failed for someone@example.edu on 9f1c2d3e4b5a69788796a5b4c3d2e1f0\nstack'), 'Failed for <address> on <id>');
});

test('the same error is counted once per service, with its latest time', () => {
  const entry = (timestamp, service, textPayload) => ({ timestamp, textPayload, resource: { labels: { service_name: service } } });
  assert.deepEqual(groupErrors([entry('2026-12-02', 'a', 'Boom'), entry('2026-12-05', 'a', 'Boom'), entry('2026-12-01', 'b', 'Boom')]),
    [{ key: 'a: Boom', count: 2, latest: '2026-12-05' }, { key: 'b: Boom', count: 1, latest: '2026-12-01' }]);
});
