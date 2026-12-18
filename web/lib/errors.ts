/**
 * One plain sentence for an error, saying what happened and what to do next.
 *
 * Messages written by our own callables and API routes already say both, so they pass through. The
 * generic texts that Firebase and the browser produce ("Missing or insufficient permissions.",
 * "internal", "Failed to fetch") are replaced by an explanation a scientist can act on.
 */
const BY_CODE: Record<string, string> = {
  'permission-denied': 'Your account cannot make this change. Ask an admin to check your role, then reload the page.',
  unauthenticated: 'Your sign-in has ended. Sign in again, then repeat the last step.',
  unavailable: 'Could not reach the server. Check your connection, then try again.',
  'deadline-exceeded': 'The server took too long to answer. Reload the page to see what was saved before trying again.',
  internal: 'The server could not finish this step. Reload the page to see what was saved before trying again.',
  'resource-exhausted': 'Too many requests in a short time. Wait a minute, then try again.',
  cancelled: 'The request was cancelled before it finished. Try again.',
  'not-found': 'This record no longer exists. Reload the page to see the current list.',
};

/** Firebase's own wording, which explains nothing to the person reading it. */
const GENERIC = /^(missing or insufficient permissions\.?|internal|unknown|failed to fetch|load failed|networkerror when attempting to fetch resource\.?|the operation was aborted\.?|deadline-exceeded|unavailable|permission[- ]denied|error)$/i;

export function explainError(error: unknown, fallback = 'The last step did not finish. Reload the page, then try again.'): string {
  const raw = (error as { code?: unknown })?.code;
  const code = typeof raw === 'string' ? raw.replace(/^(functions|firestore|storage)\//, '') : '';
  const message = error instanceof Error ? error.message.replace(/^Firebase(Error)?:\s*/, '').replace(/\s*\((?:functions|firestore|auth|storage)\/[\w-]+\)\.?$/, '').trim() : '';
  if (message && !GENERIC.test(message)) return message;
  if (code && BY_CODE[code]) return BY_CODE[code];
  if (/fetch|network/i.test(message)) return BY_CODE.unavailable;
  return fallback;
}
