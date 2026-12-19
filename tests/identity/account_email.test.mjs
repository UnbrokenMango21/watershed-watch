import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountWithVerification, VERIFICATION_NOT_SENT } from '../../web/lib/signup.mjs';
import { confirmStep, matchesOperation } from '../../web/lib/authAction.mjs';

test('a verification email that does not send still reports the created account', async () => {
  const user = { uid: 'fixture-user' };
  const sent = [];
  const outcome = await createAccountWithVerification(
    async () => ({ user }),
    async (to) => { sent.push(to); throw Object.assign(new Error('quota'), { code: 'auth/too-many-requests' }); },
  );
  assert.deepEqual(sent, [user], 'the first email is attempted for the new account');
  assert.equal(outcome.verificationSent, false);
  assert.equal(outcome.credential.user, user, 'the account is returned, not lost');
  assert.equal(outcome.notice, VERIFICATION_NOT_SENT);
  assert.equal(VERIFICATION_NOT_SENT, 'Your account was created, but the verification email did not send.');
  assert.doesNotMatch(outcome.notice, /failed/i);
});

test('a sent verification email adds no notice', async () => {
  const outcome = await createAccountWithVerification(async () => ({ user: { uid: 'fixture-user' } }), async () => undefined);
  assert.equal(outcome.verificationSent, true);
  assert.equal(outcome.notice, null);
});

test('only a failure to create the account is a failed sign-up', async () => {
  let attempted = false;
  const problem = Object.assign(new Error('in use'), { code: 'auth/email-already-in-use' });
  await assert.rejects(
    createAccountWithVerification(async () => { throw problem; }, async () => { attempted = true; }),
    (error) => error === problem,
  );
  assert.equal(attempted, false, 'no email without an account');
});

test('links that change an account wait for a button, and the code must match the link', () => {
  for (const [mode, operation, button] of [
    ['verifyEmail', 'VERIFY_EMAIL', 'Verify email'],
    ['verifyAndChangeEmail', 'VERIFY_AND_CHANGE_EMAIL', 'Confirm new email'],
    ['recoverEmail', 'RECOVER_EMAIL', 'Restore email'],
  ]) {
    const step = confirmStep(mode);
    assert.equal(step.button, button);
    assert.equal(step.operation, operation);
    assert.ok(matchesOperation(mode, operation));
    assert.match(step.body('fixture@example.test'), /fixture@example\.test/);
    assert.doesNotMatch(step.body(null), /null|undefined/);
  }
  assert.equal(matchesOperation('verifyEmail', 'RECOVER_EMAIL'), false, 'a recover code opened as a verify link is refused');
  assert.equal(matchesOperation('recoverEmail', 'VERIFY_EMAIL'), false);
  assert.equal(confirmStep('resetPassword'), null, 'password reset keeps its own form');
  assert.equal(confirmStep('toString'), null);
  assert.equal(confirmStep(null), null);
});
