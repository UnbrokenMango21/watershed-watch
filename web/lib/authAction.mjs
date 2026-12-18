/**
 * What each link in a Watershed Watch account email does, for the branded /auth/action page.
 *
 * Applying a code uses it up. Mail scanners and link previews open links before people do, so the page
 * may only inspect a code on load (checkActionCode, verifyPasswordResetCode). The change itself waits
 * for a button press.
 */

/** Firebase's operation for each mode that applies a code. */
const CONFIRM = {
  verifyEmail: {
    operation: 'VERIFY_EMAIL',
    title: 'Verify your email',
    body: (email) => `Confirm ${email ?? 'this address'} for your Watershed Watch account.`,
    button: 'Verify email',
    working: 'Verifying',
    doneTitle: 'Your email is verified',
    doneBody: () => 'You can close this page. In the Watershed Watch app, tap I’ve Verified. In the web workspace, choose I opened the link.',
  },
  verifyAndChangeEmail: {
    operation: 'VERIFY_AND_CHANGE_EMAIL',
    title: 'Change your sign-in email',
    body: (email) => `Your account will sign in with ${email ?? 'the new address'} from now on.`,
    button: 'Confirm new email',
    working: 'Updating your email',
    doneTitle: 'Your sign-in email is updated',
    doneBody: (email) => `From now on, sign in with ${email ?? 'your new email address'}.`,
  },
  recoverEmail: {
    operation: 'RECOVER_EMAIL',
    title: 'Restore your sign-in email',
    body: (email) => `Your account will sign in with ${email ?? 'your original address'} again. Use this if you did not ask for the change.`,
    button: 'Restore email',
    working: 'Restoring your email',
    doneTitle: 'Your sign-in email is restored',
    doneBody: (email) => `Your account uses ${email ?? 'your original email address'} again. If you did not ask for the change, reset your password now.`,
  },
};

/** The confirmation step for a mode that applies a code, or null for any other mode. */
export function confirmStep(mode) {
  return Object.hasOwn(CONFIRM, mode ?? '') ? CONFIRM[mode] : null;
}

/** True when the inspected code is the kind of link the address says it is. */
export function matchesOperation(mode, operation) {
  const step = confirmStep(mode);
  return Boolean(step) && step.operation === operation;
}
