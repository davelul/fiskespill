// The game's own icon set: small line drawings on a 24x24 grid, drawn with the
// current text colour so they sit in a sentence like a letter does.

const P = {
  // money, cargo, ship
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v10M14.6 9.6c-.6-.8-1.5-1.2-2.6-1.2-1.5 0-2.6.7-2.6 1.8 0 2.4 5.2 1.1 5.2 3.6 0 1.1-1.1 1.8-2.6 1.8-1.2 0-2.1-.4-2.7-1.2"/>',
  crate: '<path d="M3.5 8 12 3.5 20.5 8v8L12 20.5 3.5 16z"/><path d="M3.5 8 12 12.5 20.5 8M12 12.5v8"/>',
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13M8.5 11h7M4.5 13.5c0 4 3.5 6.5 7.5 6.5s7.5-2.5 7.5-6.5"/><path d="M2.8 15.3 4.5 13.5l2 1.5M21.2 15.3l-1.7-1.8-2 1.5"/>',
  wave: '<path d="M2 10c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/><path d="M2 17c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3"/><path d="M3 12h15a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
  arrow: '<path d="M20.5 12 5 5l3.5 7L5 19z" fill="currentColor"/>',
  sail: '<path d="M12 3v13M12 4.5c3.8 2.3 5.8 5.8 6.3 10.5H12M12 8c-2.3 1.8-3.8 4-4.3 7H12"/><path d="M4 18h16l-2 3H6z"/>',
  helm: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2.5v8M12 13.5v8M2.5 12h8M13.5 12h8M5.3 5.3l5.6 5.6M13.1 13.1l5.6 5.6M5.3 18.7l5.6-5.6M13.1 10.9l5.6-5.6"/>',
  walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M13 8.5l-3 3.5 3 3v5.5M10 12l-3 1M13 8.5l3 3h2.5M10.8 15.5 8 20.5"/>',
  home: '<path d="M4 11.5 12 4.5l8 7"/><path d="M6.5 10v9.5h11V10"/>',
  // sky
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 6.8 6.8 0 0 0 20 14.5z"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.6a4 4 0 0 1-.5 7.9z"/>',
  cloudsun: '<path d="M12 2.5V4M5.6 5.1l1.1 1.1M18.4 5.1l-1.1 1.1M3 11.5h1.5"/><path d="M8 9.5a4.2 4.2 0 0 1 8.2-.3"/><path d="M8 20.5a3.5 3.5 0 0 1-.4-6.98A5 5 0 0 1 17.2 14.5a3 3 0 0 1-.2 6z"/>',
  fog: '<path d="M4 8h13M7 12h13M4 16h9M16.5 16H20"/>',
  rain: '<path d="M7 15a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17.3 8.5 3.5 3.5 0 0 1 17 15z"/><path d="M8.5 18l-1 3M12.5 18l-1 3M16.5 18l-1 3"/>',
  storm: '<path d="M7 15a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17.3 8.5 3.5 3.5 0 0 1 17 15z"/><path d="M13 15.5l-3 4h4l-2.5 3.5"/>',
  snow: '<path d="M7 15a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17.3 8.5 3.5 3.5 0 0 1 17 15z"/><path d="M8 18.5v.01M12 19.5v.01M16 18.5v.01M10 22v.01M14 22v.01"/>',
  dawn: '<path d="M3 18.5h18M6.5 18.5a5.5 5.5 0 0 1 11 0M12 10V4.5M9.5 7 12 4.5 14.5 7M4.5 12l1.5 1.5M19.5 12 18 13.5"/>',
  dusk: '<path d="M3 18.5h18M6.5 18.5a5.5 5.5 0 0 1 11 0M12 4.5V10M9.5 7.5 12 10l2.5-2.5M4.5 12l1.5 1.5M19.5 12 18 13.5"/>',
  // gear
  rod: '<path d="M3.5 20.5 17 4"/><path d="M17 4c2.3 2.8 3.3 5.8 3.3 9a2.2 2.2 0 0 1-4.4 0"/><circle cx="7.5" cy="15.6" r="2"/>',
  hook: '<circle cx="14" cy="4.5" r="1.5"/><path d="M14 6v8.5a4.5 4.5 0 0 1-9 0V11l2.8 2.8"/>',
  net: '<path d="M3.5 6h17M5 6c0 8 3 13.5 7 13.5S19 14 19 6"/><path d="M9.5 6c0 6 1 10.5 2.5 13.5M14.5 6c0 6-1 10.5-2.5 13.5M5.7 11h12.6M7.5 15.2h9"/>',
  harpoon: '<path d="M4 20 19 5M12 5h7v7M7.5 13.5l3 3"/>',
  spool: '<circle cx="10.5" cy="12" r="7.5"/><circle cx="10.5" cy="12" r="2.5"/><path d="M18 12h3.5v4.5"/>',
  lure: '<path d="M12 2.5V6"/><path d="M12 6c3.2 2.2 3.2 7.3 0 10.5C8.8 13.3 8.8 8.2 12 6z"/><path d="M12 16.5v1.5a2.5 2.5 0 0 0 5 0"/>',
  shield: '<path d="M12 3.5 19 6v6c0 4-3 7-7 8.5C8 19 5 16 5 12V6z"/>',
  keel: '<path d="M4 8.5h16l-2 5.5H6z"/><path d="M2 19c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/>',
  gear: '<circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="2.2"/><path stroke-width="3" d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  bulb: '<path d="M9.5 17.5h5M10.5 20.5h3"/><path d="M8.5 14a6 6 0 1 1 7 0c-.6.5-1 1.2-1 2v1.5h-5V16c0-.8-.4-1.5-1-2z"/>',
  radar: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-6"/>',
  mallet: '<path d="M4.5 19.5 12.5 11.5"/><path d="M10 9l5 5 4.5-4.5-5-5z"/>',
  wrench: '<path d="M5 19l9-9"/><path d="M19.5 7.5a4 4 0 1 1-3-3l-2 2 .5 2.5 2.5.5z"/>',
  // people and places
  buoy: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M6 6l3.5 3.5M14.5 14.5 18 18M6 18l3.5-3.5M14.5 9.5 18 6"/>',
  pot: '<path d="M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z"/><path d="M3 10h18M9.5 6.5c0-1.2 1.5-1.2 1.5-2.5M13.5 6.5c0-1.2 1.5-1.2 1.5-2.5"/>',
  scale: '<path d="M12 4v16M7.5 20h9M5 7h14"/><path d="M5 7 2.5 13.5a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6.5a2.5 2.5 0 0 0 5 0z"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.8 8.2 13.5 13.5 8.2 15.8 10.5 10.5z"/>',
  flask: '<path d="M9 3.5h6M10.5 3.5v6l-5 8.5A1.7 1.7 0 0 0 7 20.5h10a1.7 1.7 0 0 0 1.5-2.5l-5-8.5v-6"/><path d="M8 15h8"/>',
  mug: '<path d="M5 9h10v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M15 11h2a2.5 2.5 0 0 1 0 5h-2"/><path d="M5 9c-1.2-2.8 2-4 3.3-2.6C9.3 4 13 4.3 12.5 6.5c1.5-.7 3 .7 2.5 2.5"/>',
  bed: '<path d="M3 19V6M3 15h18v4M21 15v-2.5a3 3 0 0 0-3-3h-7V15"/><circle cx="7" cy="11.3" r="1.8"/>',
  crew: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3.5 2.7-5 5.5-5s5 1.5 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M16.5 14.2c2.3.2 3.6 1.5 4 4"/>',
  chat: '<path d="M4 5.5h16V16H10l-4 3.5V16H4z"/>',
  // records
  fish: '<path d="M7 12c2.2-3.7 5-5.5 8-5.5 2.8 0 5 2 6.5 5.5-1.5 3.5-3.7 5.5-6.5 5.5-3 0-5.8-1.8-8-5.5z"/><path d="M7 12 2.5 7.5v9z"/><path d="M17 11v.01"/>',
  book: '<path d="M4 5.5c2.5-1 5.5-1 8 .5 2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5z"/><path d="M12 6v13"/>',
  scroll: '<path d="M6 3.5h9l4 4v13H6z"/><path d="M15 3.5v4h4M9 12h7M9 16h5"/>',
  map: '<path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5-5.5 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  spade: '<path d="M12 2.5v9"/><path d="M9.5 2.5h5"/><path d="M8 11.5h8v4.5a4 4 0 0 1-8 0z"/>',
  treasure: '<path d="M5 5l14 14M19 5 5 19" stroke-width="2.6"/>',
  weight: '<circle cx="12" cy="5.5" r="2.5"/><path d="M8 8h8l3 12.5H5z"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.8-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8z"/>',
  // signs
  warn: '<path d="M12 4l9.5 16h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  question: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 16.5v.01"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  log: '<path d="M5 8.5h13M5 15.5h13"/><ellipse cx="5" cy="12" rx="2.5" ry="3.5"/><path d="M18 8.5a2.5 3.5 0 0 1 0 7"/><path d="M5 12v.01"/>',
  stone: '<path d="M4 16.5 6.5 9 12 6l6 2.5 2 7.5-4.5 3h-8z"/><path d="M6.5 9 11 12l7-3.5M11 12l-1 7"/>',
  rope: '<circle cx="8" cy="8" r="4.5"/><path d="M12 10.5c2.5 1.5 3.5 4 6.5 4.5M14 19.5c1-1.5 3-2 4.5-1.5"/>',
  lemon: '<path d="M5 14c0-4.5 3.5-8 8-8 2 0 3.5.5 4.5 1.5 1 1 1.5 2.5 1.5 4.5 0 4.5-3.5 8-8 8-2 0-3.5-.5-4.5-1.5C5.5 17.5 5 16 5 14z"/><path d="M18 6l2-2M4 20l2-2"/>',
  ingot: '<path d="M3 17l3-6h12l3 6z"/><path d="M6 11l2-4h8l2 4"/>',
  barrel: '<path d="M7 4h10c1.5 2.5 2 5 2 8s-.5 5.5-2 8H7c-1.5-2.5-2-5-2-8s.5-5.5 2-8z"/><path d="M5.4 9h13.2M5.4 15h13.2"/>',
  ice: '<path d="M4 8.5 12 4.5l8 4v8l-8 4-8-4z"/><path d="M4 8.5l8 4 8-4M12 12.5v8"/><path d="M7.5 9.2l1.5.8M15 9.2l1.5-.8"/>',
  letter: '<rect x="3.5" y="6" width="17" height="12" rx="1"/><path d="M3.8 6.5 12 13l8.2-6.5"/>',
  bell: '<path d="M6 16.5c1-1.5 1-3.5 1-6a5 5 0 0 1 10 0c0 2.5 0 4.5 1 6z"/><path d="M4.5 16.5h15M10.5 19.5a1.6 1.6 0 0 0 3 0M12 3.5v2"/>',
  glass: '<path d="M9 3.5h6M10 3.5v4.5l-4 3.5v8a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-8l-4-3.5V3.5"/><path d="M6 14h12"/>',
  weed: '<path d="M12 21c0-5-3-7-3-11s3-5 3-7M12 21c0-4 4-5 4-9M12 15c-2-.5-4-2-4.5-4"/>',
};

// As a string, for text that is assembled as HTML (toasts, hints, prompts).
export function ico(name, cls = '') {
  return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? P.question}</svg>`;
}

// As an element, for the DOM helper.
export function icon(name, cls = '') {
  const t = document.createElement('template');
  t.innerHTML = ico(name, cls);
  return t.content.firstChild;
}

export const ICON_NAMES = Object.keys(P);

// As a Path2D (24x24 grid), for drawing on a canvas such as the minimap. Stroke it; filled parts are not kept.
const _paths = {};
export function iconPath(name) {
  if (_paths[name]) return _paths[name];
  const p = new Path2D(), src = P[name] ?? P.question;
  for (const m of src.matchAll(/<path[^>]*\sd="([^"]+)"/g)) p.addPath(new Path2D(m[1]));
  for (const m of src.matchAll(/<circle[^>]*cx="([\d.]+)"[^>]*cy="([\d.]+)"[^>]*r="([\d.]+)"/g)) { const [x, y, r] = [+m[1], +m[2], +m[3]]; p.moveTo(x + r, y); p.arc(x, y, r, 0, Math.PI * 2); }
  return (_paths[name] = p);
}
