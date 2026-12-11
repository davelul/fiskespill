// The purse seine (phase E, the Tempest Seiner's way of fishing): press G to drop the seine's end buoy, then
// steer a ring right round a shoal (a fishing spot boiling on the surface) and come back to the buoy.
// The net purses shut, and whatever the ring holds comes aboard by the dozen. Miss the shoal and it is empty.

import * as THREE from 'three';
import { G, addCatch, rollSpecies, rollWeight } from './state.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { HARBOUR_R } from '../data/zones.js';
import { potFloat, ropeLine } from './pots.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { rand } from '../util.js';

export const SEINE_TIER = 6;
const STEP = 12, MAX_LEN = 900, CLOSE = 16, MIN_LEN = 70, TIME = 120;
export const canSeine = () => (SHIP_BY_ID[G.s.ship]?.tier ?? 1) >= SEINE_TIER;

function inside(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

export class Seine {
  constructor(game) {
    this.g = game;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.buoy = potFloat(0x2a8f5a, 0xf2c14e, 1.3); this.buoy.visible = false; this.group.add(this.buoy);
    this.floats = [];
    this.rope = ropeLine(this.group, 128, 0xf2c14e);
    this.run = null; // { pts, len, t }
  }

  get active() { return !!this.run; }

  act() {
    const g = this.g, ship = g.ship;
    if (!canSeine()) { g.hud.showHint('A purse seine needs the Tempest Seiner: her power block can close a net round a whole shoal.', 4.5); return; }
    if (this.run) { this._abort('You let the seine go slack and winched it back.'); return; }
    if (Math.hypot(ship.x, ship.z) < HARBOUR_R + 150) { g.hud.showHint('Not in the harbour. Find a shoal at sea.', 3.5); return; }
    const p = this._stern();
    this.run = { pts: [p], len: 0, t: 0 };
    audio.play('splash', { volume: 0.7 });
    if (!G.s.flags.tSeine) { G.s.flags.tSeine = true; g.hud.showHint('Seine out! Steer a ring right round a boiling shoal and come back to the green buoy to purse it shut. <b>G</b> calls it off.', 8); }
    else g.hud.showHint('Seine out. Ring the shoal and come back to the green buoy.', 3.5);
  }

  _stern() { const s = this.g.ship, fx = Math.sin(s.heading), fz = Math.cos(s.heading), b = s.L / 2 + 1; return { x: s.x - fx * b, z: s.z - fz * b }; }

  _abort(msg) { this.run = null; this.g.hud.showHint(msg, 3.5); audio.play('winch', { volume: 0.5 }); }

  _purse() {
    const g = this.g, R = this.run;
    this.run = null;
    audio.play('winch', { volume: 0.8 });
    const ring = R.pts, spots = g.world.hotspots.filter((h) => inside(ring, h.x, h.z));
    if (!spots.length) { g.hud.showHint('The seine pursed shut on empty water. Ring a shoal: the boiling patches on the surface.', 5); return; }
    const zone = g.world.info.zone.id, caught = []; let full = false;
    for (const h of spots) {
      const n = Math.round(rand(9, 15) * (h.gold ? 1.5 : 1));
      for (let i = 0; i < n && !full; i++) {
        const sp = rollSpecies({ zone, method: Math.random() < 0.5 ? 'net' : 'rod', hour: G.s.time, weather: g.weather.type, maxRarity: h.gold ? 3 : 2, tame: true, luck: h.gold ? 0.4 : 0.1 });
        if (!sp) continue;
        const res = addCatch(sp, rollWeight(sp));
        if (!res.ok) { full = true; break; }
        caught.push({ sp, kg: res.item.kg, ...res });
      }
      while (h.left > 0) g.world.useHotspot(h);
      g.fx.splash(h.x, 0.3, h.z, 30, 4);
    }
    G.dirty = true;
    audio.play('net', { volume: 0.9 });
    bus.emit('netHaul', { caught, full, bonus: 1, auto: true, label: `Seine pursed round ${spots.length > 1 ? spots.length + ' shoals' : 'a shoal'}` });
  }

  update(dt) {
    const g = this.g, ship = g.ship, sea = g.sea, R = this.run;
    if (!R) { this.rope.visible = false; this.buoy.visible = false; this.floats.forEach((m) => { m.visible = false; }); return; }
    if (g.mode !== 'sea') { this.run = null; return; }
    R.t += dt;
    const st = this._stern(), last = R.pts[R.pts.length - 1], d = Math.hypot(st.x - last.x, st.z - last.z);
    if (d > STEP) { R.pts.push(st); R.len += d; }
    const home = R.pts[0];
    if (R.len > MIN_LEN && Math.hypot(ship.x - home.x, ship.z - home.z) < CLOSE + ship.L / 2) { this._purse(); return; }
    if (R.len > MAX_LEN) { this._abort('The seine ran out before you closed the ring. Winching it back.'); return; }
    if (R.t > TIME) { this._abort('Too slow: the shoal sounded and the net hung empty. Winching it back.'); return; }
    const t = performance.now() / 1000;
    const place = (m, p, i) => { m.visible = true; m.position.set(p.x, (sea.height ? sea.height(p.x, p.z) : 0) + 0.05, p.z); m.rotation.set(Math.sin(t + i) * 0.1, i, 0); };
    place(this.buoy, home, 0);
    this.rope.set(R.pts, sea, this._stern());
    const mids = R.pts.slice(1);
    while (this.floats.length < mids.length) { const m = potFloat(0xf2c14e, 0xf2c14e, 0.6); this.group.add(m); this.floats.push(m); }
    this.floats.forEach((m, i) => { if (i < mids.length) place(m, mids[i], i + 1); else m.visible = false; });
  }

  prompt() {
    const R = this.run;
    if (!R) return '';
    return `Seine out · ${Math.round(R.len)} m · ${Math.max(0, Math.ceil(TIME - R.t))} s · back to the green buoy to purse it · <kbd>G</kbd> call it off`;
  }
}
