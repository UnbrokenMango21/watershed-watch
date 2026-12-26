import test from 'node:test';
import assert from 'node:assert/strict';
import { handleSubmissionStatusChange, validateSubmittedObservation, validationExpired } from '../../functions/index.mjs';

const failing = () => { let calls = 0; return { db: { collection: () => ({ doc: () => ({}) }), runTransaction: async () => { calls += 1; throw new Error('database unavailable'); } }, calls: () => calls }; };

test('putting a record back after a failure does not start the check again', async () => {
  const { db, calls } = failing();
  for (const status of ['SUBMITTED', 'RESUBMITTED']) {
    assert.deepEqual(await handleSubmissionStatusChange({ before: { status: 'VALIDATING' }, after: { status }, submissionId: 's', db }), { skipped: 'released-after-failure' });
  }
  assert.equal(calls(), 0);
});

test('a real submission is checked, and a failure is thrown so the platform tries again', async () => {
  for (const before of ['DRAFT', 'NEEDS_CORRECTION']) {
    const { db, calls } = failing();
    await assert.rejects(handleSubmissionStatusChange({ before: { status: before }, after: { status: 'SUBMITTED' }, submissionId: 's', db }), /database unavailable/);
    assert.equal(calls(), 1);
  }
  assert.equal(validateSubmittedObservation.__endpoint.eventTrigger.retry, true);
});

test('retries stop after an hour', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  assert.equal(validationExpired('2026-12-26T11:30:00Z', now), false);
  assert.equal(validationExpired('2026-12-26T10:59:00Z', now), true);
  assert.equal(validationExpired(undefined, now), false);
});
