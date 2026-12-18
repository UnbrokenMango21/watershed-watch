// Resolves the web app's path aliases for node --test. Test-only.
const here = new URL('./', import.meta.url);
const web = new URL('../../../web/', import.meta.url);
export async function resolve(specifier, context, next) {
  if (specifier === 'react') return { url: new URL('fake-react.mjs', here).href, shortCircuit: true };
  if (specifier === '@/lib/firebase-client') return { url: new URL('fake-firebase-client.mjs', here).href, shortCircuit: true };
  if (specifier.startsWith('@/')) {
    const path = /\.[cm]?[jt]sx?$/.test(specifier) ? specifier.slice(2) : specifier.slice(2) + '.ts';
    return next(new URL(path, web).href, context);
  }
  if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !/\.[cm]?[jt]s$/.test(specifier))
    return next(specifier + '.ts', context);
  return next(specifier, context);
}
