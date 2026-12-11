// The longline (phase E, the Ironbelly Longliner's way of fishing): press L and sail, and a line of baited
// hooks pays out astern between two marker buoys, up to 400 m of it. Leave it to soak, then come back to
// either buoy and press L: the winch hauls it in, hook by hook, and the big fish come up with it.

import * as THREE from 'three';
import { G, addCatch, rollSpecies, rollWeight } from './state.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { HARBOUR_R } from '../data/zones.js';
import { potFloat, ropeLine } from './pots.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, rand } from '../util.js';

export const LINE_TIER = 5, LINE_MAX = 400, LINE_SOAK = 3;
const HOOK_GAP = 6, FLOAT_GAP = 25, REACH = 10;
const nowH = () => G.s.day * 24 + G.s.time;
export const canLongline = () => (SHIP_BY_ID[G.s.ship]?.tier ?? 1) >= LINE_TIER;
const lineLen = (pts) => { let d = 0; for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); return d; };
export const lineFill = (L) => clamp((nowH() - L.t) / LINE_SOAK, 0, 1);

export class Longline {
  constructor(game) {
    this.g = game;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.ends = [potFloat(0xd8342a, 0xf4efe2, 1.2), potFloat(0xd8342a, 0xf4efe2, 1.2)];
    this.ends.forEach((m) => { m.visible = false; this.group.add(m); });
    this.floats = [];
    this.rope = ropeLine(this.group, 128, 0xf2e6c4);
    this.shooting = false;
    this.near = null;
    this.haulT = -1;
  }

  get line() { return G.s.longline ?? null; }

  act() {
    const g = this.g, ship = g.ship;
    if (!canLongline()) { g.hud.showHint('A longline needs the Ironbelly Longliner and her steam winch.', 4); return; }
    if (this.haulT >= 0) return;
    if (this.shooting) { this._finishShoot(); return; }
    if (this.line && this.near) { this._startHaul(); return; }
    if (this.line) { g.hud.showHint('Your longline is already out. Sail to one of its red buoys and press <b>L</b> to haul it.', 4.5); return; }
    if (Math.hypot(ship.x, ship.z) < HARBOUR_R + 150) { g.hud.showHint('Not in the harbour. Shoot the line out at sea.', 3.5); return; }
    G.s.longline = { pts: [this._stern()], t: nowH(), zone: g.world.info.zone.id, done: false };
    this.shooting = true;
    audio.play('splash', { volume: 0.6 });
    g.hud.showHint('Shooting the longline. Keep sailing: hooks pay out astern. <b>L</b> again to drop the end buoy (or it stops at 400 m).', 6);
    G.dirty = true;
  }

  _stern() { const s = this.g.ship, fx = Math.sin(s.heading), fz = Math.cos(s.heading), b = s.L / 2 + 2; return { x: Math.round((s.x - fx * b) * 10) / 10, z: Math.round((s.z - fz * b) * 10) / 10 }; }

  _finishShoot() {
    const L = this.line; this.shooting = false;
    if (!L) return;
    if (lineLen(L.pts) < 30) { G.s.longline = null; this.g.hud.showHint('Too short to be worth it. The line is back on the drum.', 3.5); return; }
    L.pts.push(this._stern()); L.done = true; L.t = nowH();
    audio.play('splash', { volume: 0.6 });
    const n = Math.floor(lineLen(L.pts) / HOOK_GAP);
    this.g.hud.showHint(`Line set: ${n} hooks over ${Math.round(lineLen(L.pts))} m. Give it a few hours, then haul it from either buoy.`, 6);
    G.dirty = true;
  }

  _startHaul() {
    this.haulT = 0;
    const ship = this.g.ship; ship.lever = 0; ship.throttle = 0;
    audio.play('winch', { volume: 0.7 });
  }

  _finishHaul() {
    const g = this.g, L = this.line, fill = lineFill(L), hooks = Math.floor(lineLen(L.pts) / HOOK_GAP);
    const n = Math.round(hooks * fill * rand(0.1, 0.16));
    const caught = []; let full = false;
    for (let i = 0; i < n; i++) {
      const sp = rollSpecies({ zone: L.zone, method: 'rod', hour: G.s.time, weather: g.weather.type, maxRarity: 4, tame: true, luck: 0.2 });
      if (!sp) continue;
      const res = addCatch(sp, rollWeight(sp, Math.random, 0.15));
      if (!res.ok) { full = true; break; }
      caught.push({ sp, kg: res.item.kg, ...res });
    }
    G.s.longline = null; this.haulT = -1;
    audio.play('net', { volume: 0.8 });
    G.dirty = true;
    if (!caught.length) { g.hud.showHint(fill < 0.3 ? 'Bare hooks. A longline needs hours to soak.' : 'Bare hooks. The bait was picked clean.', 4); return; }
    bus.emit('netHaul', { caught, full, bonus: 1, auto: true, label: 'Longline hauled' });
  }

  update(dt) {
    const g = this.g, ship = g.ship, L = this.line, sea = g.sea;
    this.near = null;
    if (!L) { this.rope.visible = false; this.ends.forEach((m) => { m.visible = false; }); this.floats.forEach((m) => { m.visible = false; }); this.shooting = false; return; }
    if (this.shooting) {
      const last = L.pts[L.pts.length - 1], st = this._stern();
      if (Math.hypot(st.x - last.x, st.z - last.z) > FLOAT_GAP) { L.pts.push(st); if (Math.random() < 0.7) g.fx.splash(st.x, 0.2, st.z, 4, 1.2); }
      if (lineLen(L.pts) >= LINE_MAX) this._finishShoot();
      if (g.mode !== 'sea') this._finishShoot();
    }
    // the haul: the winch eats the line from the far end, one float at a time
    if (this.haulT >= 0) {
      this.haulT += dt;
      const k = Math.min(1, this.haulT / 5);
      const keep = Math.ceil(L.pts.length * (1 - k));
      if (Math.random() < dt * 6) { const p = L.pts[Math.max(0, keep - 1)]; if (p) g.fx.splash(p.x, 0.3, p.z, 3, 1.4); }
      if (this.haulT >= 5) { this._finishHaul(); return; }
      this._draw(L.pts.slice(0, Math.max(1, keep)), sea);
      return;
    }
    this._draw(L.pts, sea);
    if (L.done && g.mode === 'sea' && Math.abs(ship.speed) < 2.4) {
      for (const p of [L.pts[0], L.pts[L.pts.length - 1]]) if (Math.hypot(p.x - ship.x, p.z - ship.z) - ship.L / 2 < REACH) this.near = p;
    }
  }

  _draw(pts, sea) {
    const t = performance.now() / 1000;
    const place = (m, p, i) => { m.visible = true; m.position.set(p.x, (sea.height ? sea.height(p.x, p.z) : 0) + 0.05, p.z); m.rotation.set(Math.sin(t * 1.2 + i) * 0.1, i, Math.cos(t + i) * 0.1); };
    place(this.ends[0], pts[0], 0);
    if (this.line.done && pts.length > 1) place(this.ends[1], pts[pts.length - 1], 1); else this.ends[1].visible = false;
    this.rope.set(pts, sea, this.shooting ? this._stern() : null);
    const mids = pts.slice(1, this.line.done ? -1 : undefined);
    while (this.floats.length < mids.length) { const m = potFloat(0xf28a2e, 0xf28a2e, 0.6); this.group.add(m); this.floats.push(m); }
    this.floats.forEach((m, i) => { if (i < mids.length) place(m, mids[i], i + 2); else m.visible = false; });
  }

  prompt() {
    if (this.shooting) return `Shooting the longline · ${Math.round(lineLen(this.line.pts))} / ${LINE_MAX} m · <kbd>L</kbd> drop the end buoy`;
    if (this.haulT >= 0) return 'Winching in the longline…';
    if (!this.near) return '';
    const f = lineFill(this.line);
    return `<kbd>L</kbd> Haul the longline · ${f >= 1 ? '<b>soaked</b>' : `${Math.round(f * 100)}% soaked`}`;
  }
}
