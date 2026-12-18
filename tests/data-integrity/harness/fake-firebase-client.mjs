// Test double for '@/lib/firebase-client'. Each test sets globalThis.__collectorAction.
export const collectorAction = (data) => globalThis.__collectorAction(data);
