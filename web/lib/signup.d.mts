export const VERIFICATION_NOT_SENT: string;
export function createAccountWithVerification<C extends { user: unknown }>(
  create: () => Promise<C>,
  sendVerification: (user: C['user']) => Promise<unknown>,
): Promise<
  | { credential: C; verificationSent: true; notice: null }
  | { credential: C; verificationSent: false; notice: string; error: unknown }
>;
