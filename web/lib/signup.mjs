/**
 * Account creation for email and password. Firebase creates the account first and sends the
 * verification email second, so the two can fail separately. A failed email never reports a failed
 * sign-up: the account exists and the verify step can send the link again.
 */

export const VERIFICATION_NOT_SENT = 'Your account was created, but the verification email did not send.';

/**
 * @template C
 * @param {() => Promise<C & { user: unknown }>} create Creates the account. Its error means no account.
 * @param {(user: unknown) => Promise<unknown>} sendVerification Sends the first verification email.
 */
export async function createAccountWithVerification(create, sendVerification) {
  const credential = await create();
  try {
    await sendVerification(credential.user);
    return { credential, verificationSent: true, notice: null };
  } catch (error) {
    return { credential, verificationSent: false, notice: VERIFICATION_NOT_SENT, error };
  }
}
