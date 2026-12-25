// A minimal single-component hook runtime so node --test can drive web/app/collect/useSheet.ts
// without a DOM. Test-only. Implements useState, useRef, useCallback, useMemo and useEffect.
let active = null;
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

export function mount(hook, props) {
  const comp = { hook, props, slots: [], index: 0, effects: [], result: undefined, dirty: false, scheduled: false };
  const render = () => {
    comp.dirty = false;
    comp.index = 0;
    comp.effects = [];
    active = comp;
    try { comp.result = comp.hook(comp.props); } finally { active = null; }
    for (const run of comp.effects) run();
  };
  comp.schedule = () => {
    comp.dirty = true;
    if (comp.scheduled) return;
    comp.scheduled = true;
    queueMicrotask(() => { comp.scheduled = false; if (comp.dirty) render(); });
  };
  render();
  return {
    get current() { return comp.result; },
    rerender(props) { comp.props = { ...comp.props, ...props }; render(); },
    /** Lets timers, fetches and re-renders run until nothing is pending. */
    async settle(ms = 60) {
      for (let i = 0; i < 6; i += 1) {
        await new Promise((r) => setTimeout(r, ms / 6));
        if (comp.dirty) render();
      }
    },
  };
}
const slot = (init) => {
  const comp = active;
  const i = comp.index++;
  if (!(i in comp.slots)) comp.slots[i] = init();
  return [comp, comp.slots[i]];
};
export function useState(initial) {
  const [comp, s] = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
  s.set ??= (v) => { s.value = typeof v === 'function' ? v(s.value) : v; comp.schedule(); };
  return [s.value, s.set];
}
export function useRef(initial) { return slot(() => ({ current: initial }))[1]; }
export function useMemo(make, deps) {
  const [, s] = slot(() => ({}));
  if (!s.deps || !same(s.deps, deps)) { s.value = make(); s.deps = deps; }
  return s.value;
}
export const useCallback = (fn, deps) => useMemo(() => fn, deps);
export function useEffect(effect, deps) {
  const [comp, s] = slot(() => ({}));
  if (s.deps && same(s.deps, deps)) return;
  s.deps = deps;
  comp.effects.push(() => { if (typeof s.cleanup === 'function') s.cleanup(); s.cleanup = effect(); });
}
export default { useState, useRef, useMemo, useCallback, useEffect };
