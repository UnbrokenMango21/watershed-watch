import { register } from 'node:module';
register('./loader.mjs', import.meta.url);
globalThis.window ??= globalThis;
globalThis.sessionStorage ??= (() => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
