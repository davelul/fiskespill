// The world map (M): the whole sea round Saltwhistle, turned the same way as the screen and the minimap.
// It starts under fog. Everywhere you sail you see about 160 m around you, and that stays drawn: the save keeps
// a bit for every 100 m square (G.s.chart). Zones, ports and the fixed places show once you have seen them;
// Dr. Wren's kelp forests are inked in after The Otter's Larder.

import { potFill } from '../game/pots.js';
import { G, saveGame } from '../game/state.js';
import { ZONES, ZONE_COUNT, RINGS, OUTER_R, WORLD_EDGE, zoneInfo } from '../data/zones.js';
import { atBearing } from '../util.js';
import { PLACES, SURVEY_SPOTS } from '../world/landmarks.js';
import { PORTS as PORT_LIST } from '../data/story.js';
import { h, root } from './hud.js';
import { icon, iconPath } from './icons.js';
import { audio } from '../audio/audio.js';

const CELL = 200, HALF = 104, N = HALF * 2;  // 208 x 208 squares of 200 m: the world out to 20.8 km (phase D)
const SEE = 420;                             // how far you can see around the boat, in metres
const HOME_SEEN = 700;
const S = 720;                               // the map canvas, in CSS pixels

const bits = new Uint8Array(N * N / 8);
const enc = () => { let s = ''; for (const b of bits) s += String.fromCharCode(b); return btoa(s); };
function dec(str) { bits.fill(0); if (!str) return; try { const s = atob(str); for (let i = 0; i < Math.min(s.length, bits.length); i++) bits[i] = s.charCodeAt(i); } catch (e) { /* a broken chart starts over */ } }
const has = (i, j) => i >= 0 && j >= 0 && i < N && j < N && (bits[(j * N + i) >> 3] >> ((j * N + i) & 7)) & 1;
const set = (i, j) => { if (i < 0 || j < 0 || i >= N || j >= N) return false; const k = j * N + i; if ((bits[k >> 3] >> (k & 7)) & 1) return false; bits[k >> 3] |= 1 << (k & 7); return true; };
const cellOf = (v) => Math.floor(v / CELL) + HALF;
export function seen(x, z) { return !!has(cellOf(x), cellOf(z)); }

// Places worth a name on the chart, with the icon of their badge.
const MARKS = [
  { id: 'bottleIsle' }, { id: 'northBar' }, { id: 'gannetBar' }, { id: 'teeth' }, { id: 'reef' }, { id: 'outerLight' },
];
const PORTS = Object.values(PORT_LIST).map((p) => ({ id: p.place, flag: p.flag, icon: p.icon, col: p.col }));

export class WorldMap {
  constructor(game) {
    this.g = game;
    this.el = null;
    this.t = 0;
    this._chart = null;
    this.base = null; this.baseR = 0;
  }

  // Load the chart from the save (a new game, Continue, an import).
  _sync() { if (this._chart !== G.s.chart) { dec(G.s.chart); this._chart = G.s.chart; } }

  // Mark what you can see from here. Called every frame; does the work twice a second.
  update(dt) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    this._sync();
    const g = this.g, at = g.at;
    if (g.mode !== 'sea' && !(g.mode === 'town' && g.town.site)) { if (!G.s.chart) this._see(0, 0, HOME_SEEN); return; }
    if (this._see(at.x, at.z, SEE) || !G.s.chart) { this._see(0, 0, HOME_SEEN); G.s.chart = enc(); this._chart = G.s.chart; G.dirty = true; if (this.el) this.draw(); }
  }
  _see(x, z, r) {
    let changed = false;
    const i0 = cellOf(x - r), i1 = cellOf(x + r), j0 = cellOf(z - r), j1 = cellOf(z + r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = (i - HALF + 0.5) * CELL, cz = (j - HALF + 0.5) * CELL;
      if (Math.hypot(cx - x, cz - z) < r + CELL * 0.5 && set(i, j)) changed = true;
    }
    return changed;
  }

  toggle() { if (this.el) this.close(); else this.open(); }
  open() {
    const p = this.g.panels;
    if (this.el || p.open) return;
    this._sync();
    this.cv = h('canvas', { width: S * 2, height: S * 2, onclick: (e) => this._click(e), onmousemove: (e) => { this.cv.style.cursor = this._hit(e) ? 'pointer' : ''; } });
    this.foot = h('div', { class: 'foot' });
    this.el = h('div', { id: 'worldmap', class: 'frame click', onclick: () => this.close() },
      h('div', { class: 'head' }, h('h2', {}, icon('map'), ' Chart of the Saltwhistle Sea'), h('span', { class: 'sp' }), p._btn(icon('close'), () => this.close(), 'small')),
      h('div', { class: 'body' }, this.cv), this.foot);
    this.shade = h('div', { id: 'shade', class: 'click', onclick: () => this.close() });
    p.layer.append(this.shade, this.el);
    p.mapEl = this.el;
    root().classList.add('modal-open');
    this.draw();
    audio.play('open');
  }
  close() {
    if (!this.el) return;
    this.el.remove(); this.shade.remove(); this.el = null; this.g.panels.mapEl = null;
    if (!this.g.panels.pause) root().classList.remove('modal-open');
    audio.play('close');
  }

  // Harbours you have found can be clicked: the boat sails straight there (phase D, game.voyage).
  _hit(e) {
    const r = this.cv.getBoundingClientRect(), x = (e.clientX - r.left) * (this.cv.width / r.width), y = (e.clientY - r.top) * (this.cv.height / r.height);
    return (this.hits ?? []).find((p) => Math.hypot(p.sx - x, p.sy - y) < 34) ?? null;
  }
  _click(e) {
    const p = this._hit(e);
    if (!p) return;
    e.stopPropagation();
    this.g.voyage(p);
  }

  // How far out the chart reaches: a little past the furthest square you have seen.
  _radius() {
    let far = 1600;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (has(i, j)) { const d = Math.hypot((i - HALF + 0.5) * CELL, (j - HALF + 0.5) * CELL); if (d > far) far = d; }
    return Math.min(WORLD_EDGE + 800, Math.ceil(far * 1.18 / 200) * 200);
  }

  // The sea, coloured zone by zone, for one radius (kept until the radius changes).
  _baseFor(R) {
    if (this.base && this.baseR === R) return this.base;
    const n = 260, c = document.createElement('canvas'); c.width = c.height = n;
    const x = c.getContext('2d'), img = x.createImageData(n, n), info = {};
    for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
      // screen (u right, v down) back to the world: inverse of the 45 degree turn
      const u = (px / n - 0.5) * 2 * R, v = (py / n - 0.5) * 2 * R;
      const wx = (u + v) * Math.SQRT1_2, wz = (v - u) * Math.SQRT1_2;
      zoneInfo(wx, wz, info);
      const pal = info.zone.pal, m = pal.mid, l = pal.light;
      const k = (py * n + px) * 4;
      img.data[k] = (m.r + (l.r - m.r) * 0.18) * 255;
      img.data[k + 1] = (m.g + (l.g - m.g) * 0.18) * 255;
      img.data[k + 2] = (m.b + (l.b - m.b) * 0.18) * 255;
      img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    this.base = c; this.baseR = R;
    return c;
  }

  draw() {
    if (!this.el) return;
    const g = this.g, s = G.s, c = this.cv.getContext('2d'), W = S * 2, C = W / 2;
    const R = this._radius(), k = C / R;
    const P = (wx, wz) => [C + (wx - wz) * Math.SQRT1_2 * k, C + (wx + wz) * Math.SQRT1_2 * k];
    c.save();
    c.clearRect(0, 0, W, W);
    c.imageSmoothingEnabled = true;
    c.drawImage(this._baseFor(R), 0, 0, W, W);
    // zone borders, dashed, as on the minimap
    c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 2; c.setLineDash([10, 8]);
    for (let i = 2; i <= RINGS; i++) if (ZONES[i].r0 < R * 1.45) { c.beginPath(); c.arc(C, C, ZONES[i].r0 * k, 0, Math.PI * 2); c.stroke(); }
    if (OUTER_R < R * 1.45) {
      c.beginPath(); c.arc(C, C, OUTER_R * k, 0, Math.PI * 2); c.stroke();
      for (const b of [45, 135, 225, 315]) { const a = atBearing(b, OUTER_R), e = atBearing(b, WORLD_EDGE), [x0, y0] = P(a.x, a.z), [x1, y1] = P(e.x, e.z); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    }
    c.setLineDash([]);
    // fog over everything you have not seen: a soft-edged hole for every square you have
    let fog = this._fog;
    if (!fog) { fog = this._fog = document.createElement('canvas'); fog.width = fog.height = 600; }
    const f = fog.getContext('2d'), fk = 300 / R;
    f.globalCompositeOperation = 'source-over';
    f.fillStyle = '#c9c1ad'; f.fillRect(0, 0, 600, 600);
    f.globalCompositeOperation = 'destination-out'; f.fillStyle = '#000';
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!has(i, j)) continue;
      const wx = (i - HALF + 0.5) * CELL, wz = (j - HALF + 0.5) * CELL;
      const u = 300 + (wx - wz) * Math.SQRT1_2 * fk, v = 300 + (wx + wz) * Math.SQRT1_2 * fk;
      f.beginPath(); f.arc(u, v, Math.max(1.6, CELL * 0.9 * fk), 0, Math.PI * 2); f.fill();
    }
    c.filter = 'blur(6px)';
    c.drawImage(fog, 0, 0, W, W);
    c.filter = 'none';
    // paper grain over the fog, so it reads as an unfinished chart
    c.globalAlpha = 0.08; c.fillStyle = '#5a4a30';
    for (let i = 0; i < 360; i++) { const a = (i * 2.399) % (Math.PI * 2), r = ((i * 97) % 1000) / 1000 * C * 1.4; c.fillRect(C + Math.cos(a) * r, C + Math.sin(a) * r, 2, 2); }
    c.globalAlpha = 1;

    const label = (txt, x, y, col = '#fff8e6', size = 22, weight = 800) => {
      c.font = `${weight} ${Math.round(size * 1.45)}px Nunito, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 5; c.strokeStyle = 'rgba(6,13,24,0.75)'; c.strokeText(txt, x, y); c.fillStyle = col; c.fillText(txt, x, y);
    };
    const dot = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r + 2.5, 0, Math.PI * 2); c.fillStyle = 'rgba(6,13,24,0.85)'; c.fill(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); };
    const badge = (x, y, r, fill, ic) => {
      dot(x, y, r, fill);
      c.save(); c.translate(x - r * 0.72, y - r * 0.72); c.scale(r * 1.44 / 24, r * 1.44 / 24);
      c.strokeStyle = '#fff8e6'; c.lineWidth = 2.4; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(iconPath(ic)); c.restore();
    };
    // zone names, up the screen side of each ring, once you have been there
    for (let i = 1; i <= ZONE_COUNT; i++) {
      if (!s.zones[i]) continue;
      const z = ZONES[i];
      if (i > RINGS) { const p = atBearing(z.dir, 15000), [x, y] = P(p.x, p.z); if (Math.hypot(x - C, y - C) < C * 0.95) label(z.name.toUpperCase(), x, y, 'rgba(255,248,230,0.9)', 20, 900); continue; }
      const r1 = i < RINGS ? ZONES[i + 1].r0 : OUTER_R, mid = i === 1 ? r1 * 0.55 : (z.r0 + r1) / 2;
      if (mid * k > C * 0.98 || (i > 1 ? (r1 - z.r0) * k < 60 : r1 * k < 70)) continue;   // too thin a ring to name at this scale
      label(z.name.toUpperCase(), C, C - mid * k, 'rgba(255,248,230,0.9)', 20, 900);
    }
    // the kelp forests, once Dr. Wren has inked them in
    if (s.flags.kelpMap) for (const sp of Object.values(SURVEY_SPOTS)) if (sp.kelp) {
      const [x, y] = P(sp.x, sp.z);
      c.fillStyle = 'rgba(90,140,60,0.55)'; c.beginPath(); c.arc(x, y, 22 * k * 4 + 6, 0, Math.PI * 2); c.fill();
      label(sp.name.replace(/^the /, ''), x, y + 30, '#c9f0a0', 17, 800);
    }
    // islands you have seen (phase G): land you can step onto, bird rocks, and the named ones
    const isl = g.isles;
    for (const d of isl?.defs ?? []) {
      if (!seen(d.x, d.z)) continue;
      const [x, y] = P(d.x, d.z);
      if (d.kind === 'skerry') { dot(x, y, 2.5, '#8a9098'); continue; }
      c.beginPath(); c.arc(x, y, Math.max(4, d.R * k * 2), 0, Math.PI * 2); c.fillStyle = '#d9c48a'; c.fill(); c.lineWidth = 2; c.strokeStyle = 'rgba(6,13,24,0.6)'; c.stroke();
      if (d.name && d.kind !== 'lighthouse') label(d.name.replace(/^the /, ''), x, y - 22, '#fff8e6', 16, 700);
    }
    // fixed places you have seen
    for (const m of MARKS) {
      const pl = PLACES[m.id]; if (!pl || !seen(pl.x, pl.z)) continue;
      const [x, y] = P(pl.x, pl.z);
      dot(x, y, 5, m.id === 'outerLight' && s.flags.outerLight ? '#ffe2a0' : '#d9d2c0');
      label(pl.name, x, y - 24, '#fff8e6', 16, 700);
    }
    // ports you have found
    this.hits = [];
    for (const pt of PORTS) {
      if (!s.flags[pt.flag]) continue;
      const pl = PLACES[pt.id]; if (!pl) continue;
      const [x, y] = P(pl.x, pl.z);
      badge(x, y, 16, pt.col, pt.icon); label(pl.name, x, y - 38, '#ffcf5c', 19, 900);
      this.hits.push({ sx: x, sy: y, name: pl.name, x: pl.x, z: pl.z, r: pl.r });
    }
    // the old light, once it burns again, is somewhere to sail to
    const brack = isl?.bySp.brack;
    if (brack && seen(brack.x, brack.z)) {
      const [x, y] = P(brack.x, brack.z), lit = !!s.flags.brackLit;
      if (lit) { badge(x, y, 14, '#e0b84a', 'bulb'); this.hits.push({ sx: x, sy: y, name: brack.name, x: brack.x, z: brack.z, r: brack.R }); }
      else dot(x, y, 5, '#d9d2c0');
      label(brack.name, x, y - (lit ? 34 : 22), lit ? '#ffcf5c' : '#fff8e6', lit ? 18 : 16, lit ? 900 : 700);
    }
    // where your treasure maps say to dig: a red X
    for (const sp of isl?.mapSpots() ?? []) {
      const [x, y] = P(sp.x, sp.z);
      c.save(); c.lineCap = 'round';
      c.strokeStyle = 'rgba(6,13,24,0.85)'; c.lineWidth = 9; c.beginPath(); c.moveTo(x - 10, y - 10); c.lineTo(x + 10, y + 10); c.moveTo(x + 10, y - 10); c.lineTo(x - 10, y + 10); c.stroke();
      c.strokeStyle = '#e0402e'; c.lineWidth = 5; c.stroke(); c.restore();
    }
    // home
    badge(C, C, 16, '#ffcf5c', 'anchor'); label('Saltwhistle', C, C + 38, '#ffcf5c', 19, 900);
    this.hits.push({ sx: C, sy: C, name: 'Saltwhistle', x: 0, z: 0, home: true });
    // a boat calling for a tow (the radio gives her position); quest places are not marked on the chart
    const calls = []; g.rescue?.spots(calls);
    for (const sp of calls) { const [x, y] = P(sp.x, sp.z); c.beginPath(); c.arc(x, y, 13, 0, Math.PI * 2); c.fillStyle = 'rgba(255,207,92,0.3)'; c.fill(); dot(x, y, 6.5, '#ffcf5c'); }
    // your pots: an orange float, gold when it is full
    for (const pt of G.s.pots ?? []) { const [x, y] = P(pt.x, pt.z); dot(x, y, 5, potFill(pt) >= 1 ? '#ffcf5c' : '#f26a2e'); }
    // you
    const at = g.at, [mx, my] = P(at.x, at.z), hdg = g.mode === 'town' ? 0 : g.ship.heading, fx = Math.sin(hdg), fz = Math.cos(hdg);
    const a = Math.atan2((fx + fz) * Math.SQRT1_2, (fx - fz) * Math.SQRT1_2);
    c.save(); c.translate(mx, my); c.rotate(a);
    c.beginPath(); c.moveTo(15, 0); c.lineTo(-11, -11); c.lineTo(-5, 0); c.lineTo(-11, 11); c.closePath();
    c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = 3; c.strokeStyle = 'rgba(6,13,24,0.9)'; c.stroke(); c.restore();
    // a scale bar
    const step = R > 12000 ? 5000 : R > 2500 ? 1000 : R > 1000 ? 500 : 200, bw = step * k;
    c.fillStyle = 'rgba(8,15,28,0.78)'; c.fillRect(24, W - 64, bw + 24, 40);
    c.fillStyle = '#fff8e6'; c.fillRect(36, W - 38, bw, 5);
    c.font = '800 24px Nunito, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(step >= 1000 ? `${step / 1000} km` : `${step} m`, 36, W - 44);
    c.restore();
    let n = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (has(i, j) && Math.hypot((i - HALF + 0.5) * CELL, (j - HALF + 0.5) * CELL) < WORLD_EDGE) n++;
    const total = Math.round(Math.PI * (WORLD_EDGE / CELL) ** 2);
    this.foot.textContent = `${Math.min(100, Math.round((n / total) * 100))}% of the sea charted · click a harbour to sail straight there · M or Esc to close`;
  }
}
