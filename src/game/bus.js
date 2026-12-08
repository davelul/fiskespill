// Tiny event bus so gameplay code can talk to the UI without importing it.
const map = new Map();
export const bus = {
  on(ev, fn) { (map.get(ev) ?? map.set(ev, []).get(ev)).push(fn); return fn; },
  emit(ev, ...args) { const l = map.get(ev); if (l) for (const fn of l) fn(...args); },
};
