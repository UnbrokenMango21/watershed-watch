import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountLevel, canOpen } from '../../profile/roles.mjs';
import { createAuthSequence, nextStep } from '../../web/lib/gate.mjs';

test('the web service uses the same role definition as the server', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../../web/lib/roles.mjs'), read('../../profile/roles.mjs'));
});

test('a level needs an active profile, matching claims and a confirmed email', () => {
  const at = (profile, claims = {}, emailVerified = true) => accountLevel({ profile, claims, emailVerified });
  assert.equal(at({ active: true, role: 'COLLECTOR' }), 'VOLUNTEER');
  assert.equal(at({ active: true, role: 'COLLECTOR', lab_access: true }), 'LAB');
  assert.equal(at({ active: true, role: 'COLLECTOR', lab_access: true }, {}, false), 'VOLUNTEER');
  assert.equal(at({ active: true, role: 'QC_REVIEWER' }, { role: 'QC_REVIEWER' }), 'SUPERVISOR');
  assert.equal(at({ active: true, role: 'QC_REVIEWER' }, { role: 'COLLECTOR' }), 'VOLUNTEER');
  assert.equal(at({ active: true, role: 'COLLECTOR' }, { role: 'ADMIN' }), 'VOLUNTEER');
  assert.equal(at({ active: true, role: 'ADMIN', access_version: 'b' }, { role: 'ADMIN', access_version: 'a' }), 'VOLUNTEER');
  assert.equal(at({ active: false, role: 'ADMIN' }, { role: 'ADMIN' }), null);
  assert.equal(at(null, { role: 'ADMIN' }), null);
});

test('each level opens exactly its areas', () => {
  const areas = (level) => ['collector', 'review', 'people'].filter((area) => canOpen(level, area));
  assert.deepEqual(areas('VOLUNTEER'), []);
  assert.deepEqual(areas('LAB'), ['collector']);
  assert.deepEqual(areas('SUPERVISOR'), ['collector', 'review']);
  assert.deepEqual(areas('ADMIN'), ['collector', 'review', 'people']);
  assert.deepEqual(areas(null), []);
});

test('sign-in leads to the next unfinished step', () => {
  const step = (input) => nextStep({ verified: true, emailVerified: true, claims: {}, profile: null, area: 'collector', ...input }).step;
  // A new person adds a name and can work as a volunteer before the email arrives. Only lab work waits for it.
  const waiting = { verified: false, emailVerified: false };
  assert.equal(step(waiting), 'profile');
  assert.equal(step({ ...waiting, profile: { active: true, role: 'COLLECTOR' }, area: null }), 'ready');
  assert.equal(step({ ...waiting, profile: { active: true, role: 'COLLECTOR' } }), 'verify');
  assert.equal(step({ ...waiting, profile: { active: true, role: 'COLLECTOR', lab_access: true } }), 'verify');
  assert.equal(step({}), 'profile');
  assert.equal(step({ profile: { active: false, role: 'COLLECTOR' } }), 'paused');
  assert.equal(step({ profile: { active: true, role: 'COLLECTOR' } }), 'denied');
  assert.equal(step({ profile: { active: true, role: 'COLLECTOR' }, area: null }), 'ready');
  assert.equal(step({ profile: { active: true, role: 'COLLECTOR', lab_access: true } }), 'ready');
  assert.equal(step({ profile: { active: true, role: 'QC_REVIEWER', access_version: 'new' }, claims: { role: 'QC_REVIEWER', access_version: 'old' } }), 'refresh');
});

test('work from an earlier sign-in never applies after a later one', () => {
  const sequence = createAuthSequence();
  const first = sequence.begin(), second = sequence.begin();
  assert.equal(first(), false);
  assert.equal(second(), true);
  sequence.invalidate();
  assert.equal(second(), false);
});
