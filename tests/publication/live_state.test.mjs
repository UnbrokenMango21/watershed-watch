import test from 'node:test';
import assert from 'node:assert/strict';
import { describeBackend } from '../../scripts/ops/live_state.mjs';

const at = (day, n = 1) => `projects/p/locations/l/backends/b/builds/build-${day}-00${n}`;
const rollouts = [
  { build: at('2026-08-17'), state: 'SUCCEEDED', createTime: '2026-08-17T12:51:18Z' },
  { build: at('2026-12-25', 2), state: 'SUCCEEDED', createTime: '2026-12-25T17:30:26Z' },
];

test('visitors get the current split, whatever the traffic record’s own date says', () => {
  // The real shape that made an outside audit report an August release as live on December 26, 2026.
  const state = describeBackend({ rollouts, build: { createTime: '2026-12-25T17:30:24Z' },
    traffic: { updateTime: '2026-08-17T12:51:11Z', current: { splits: [{ build: at('2026-12-25', 2), percent: 100 }] }, rolloutPolicy: { codebaseBranch: 'old', disabled: true } } });
  assert.deepEqual(state.serving, [{ build: 'build-2026-12-25-002', percent: 100 }]);
  assert.deepEqual(state.problems, []);
});

test('a truly stale site, a split, and a branch that releases by itself are all reported', () => {
  const stale = describeBackend({ rollouts, traffic: { current: { splits: [{ build: at('2026-08-17'), percent: 100 }] }, rolloutPolicy: { codebaseBranch: 'old' } } });
  assert.equal(stale.problems.length, 2);
  assert.match(stale.problems[0], /Serving build-2026-08-17-001, but the newest successful rollout is build-2026-12-25-002/);
  assert.match(stale.problems[1], /branch old would release by itself/);
  assert.equal(describeBackend({ traffic: { current: { splits: [{ build: at('2026-12-25'), percent: 60 }, { build: at('2026-12-15'), percent: 40 }] } } }).problems.length, 1);
  assert.equal(describeBackend({ traffic: {} }).problems.length, 1);
});
