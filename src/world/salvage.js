// Salvage: things the last gale left adrift that you can haul aboard. Logs for Meg's slip, crates and
// barrels with a few coins' worth in them, a life ring, and (while Pip is looking) bottles with letters.
// A handful float around you on open water past the harbour; bring the boat up slowly alongside one and
// press E. Quest items (logs while Meg wants timber, bottles while Pip wants them) carry a gold marker
// and show gold on the minimap.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { flotsamMesh } from './life.js';
import { G } from '../game/state.js';
import { HARBOUR_R } from '../data/zones.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { rand, TAU, fmtMoney } from '../util.js';

// kind -> mesh in life.js's FLOTSAM list, name, what it is worth
export const SALVAGE = {
  log: { mesh: 3, name: 'log', label: 'Haul the log aboard' },
  crate: { mesh: 1, name: 'crate', label: 'Haul the crate aboard', coins: [1.0, 2.2] },
  barrel: { mesh: 0, name: 'barrel', label: 'Haul the barrel aboard', coins: [0.8, 1.8] },
  ring: { mesh: 2, name: 'life ring', label: 'Fish out the life ring', coins: [0.5, 1.0] },
  bottle: { mesh: 6, name: 'bottle', label: 'Fish out the bottle' },
};

const MAX = 4, NEAR = 2.4, SLOW = 2.4, MIN_HOME = HARBOUR_R + 25, MAX_HOME = 460;
const GOLD = 0xffcf5c;
const MARK_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
const _smp = {};

function marker() {
  const b = new Builder();
  b.cyl(0, 0, 0, 0.02, 0.3, 0.38, 0xc9a24a, 4); b.cyl(0, 0.38, 0, 0.3, 0.02, 0.38, GOLD, 4);
  const m = b.mesh(MARK_MAT, false); m.renderOrder = 10; m.scale.setScalar(1.5);
  return m;
}

export class Salvage {
  constructor(game) {
    this.g = game;
    this.items = [];
    this.cd = 2;
    this.near = null;   // the item close enough to haul in, or null
    this.lift = [];     // items on their way up over the rail
  }

  // What the story wants fished out of the sea right now: { log: n left, bottle: n left }
  wants() { return this.g.quests?.salvageWants?.() ?? {}; }

  clear() { for (const it of [...this.items, ...this.lift]) { this.g.scene.remove(it.m); disposeObject(it.m); } this.items = []; this.lift = []; this.near = null; }

  _pick(want) {
    const zone = this.g.world.info.zone.id;
    const opts = [['crate', 3], ['barrel', 3], ['ring', zone >= 2 ? 1 : 0.4], ['log', 2]];
    const have = (k) => this.items.filter((i) => i.kind === k).length;
    if (want.log) opts.push(['log', 9]);
    if (want.bottle && have('bottle') < Math.min(2, want.bottle)) opts.push(['bottle', zone >= 2 ? 6 : 3]);
    const tot = opts.reduce((a, o) => a + o[1], 0);
    let r = rand(tot);
    for (const [k, w] of opts) { if ((r -= w) <= 0) return k; }
    return 'crate';
  }

  _spawn(ship, want) {
    for (let tries = 0; tries < 6; tries++) {
      const a = rand(TAU), r = rand(42, 90), x = ship.x + Math.sin(a) * r, z = ship.z + Math.cos(a) * r, home = Math.hypot(x, z);
      if (home < MIN_HOME || home > MAX_HOME || !this.g.world.openWater(x, z, 3)) continue;
      const kind = this._pick(want), m = new THREE.Group();
      m.add(flotsamMesh(SALVAGE[kind].mesh));
      const mk = marker(); mk.position.y = 1.5; mk.visible = false; m.add(mk);
      this.g.scene.add(m);
      this.items.push({ kind, x, z, h: rand(TAU), ph: rand(10), m, mk, dy: m.children[0].userData.dy ?? 0 });
      return;
    }
  }

  update(dt, t) {
    const g = this.g, ship = g.ship, sea = g.mode === 'sea' && !g.sinking && G.s.boat;
    const home = Math.hypot(ship.x, ship.z), want = this.wants();
    const wx = Math.sin(g.weather.windDir) * 0.12, wz = Math.cos(g.weather.windDir) * 0.12;
    // drop what is far behind, keep a few about
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (!sea || Math.hypot(it.x - ship.x, it.z - ship.z) > 140) { g.scene.remove(it.m); disposeObject(it.m); this.items.splice(i, 1); }
    }
    const room = (want.log || want.bottle) ? MAX + 1 : MAX;
    // the story wants something none of these are: let the farthest ordinary piece drift off out of sight
    if (sea && this.items.length >= room && Object.keys(want).some((k) => want[k] > 0 && !this.items.some((i) => i.kind === k))) {
      const far = this.items.filter((i) => !want[i.kind]).sort((a, b) => Math.hypot(b.x - ship.x, b.z - ship.z) - Math.hypot(a.x - ship.x, a.z - ship.z))[0];
      if (far && Math.hypot(far.x - ship.x, far.z - ship.z) > 45) { g.scene.remove(far.m); disposeObject(far.m); this.items.splice(this.items.indexOf(far), 1); }
    }
    if (sea && home > MIN_HOME - 20 && home < MAX_HOME && this.items.length < room && (this.cd -= dt) <= 0) {
      this.cd = this.items.length < 2 ? rand(1, 3) : rand(6, 14);
      this._spawn(ship, want);
    }
    // bob on the waves, drift with the wind; find the one alongside
    this.near = null;
    let best = NEAR + ship.L * 0.5;
    const slow = Math.abs(ship.speed) < SLOW && ship.pl.mode !== 'auto';
    for (const it of this.items) {
      it.x += wx * dt; it.z += wz * dt;
      const s = g.sea.sample(it.x, it.z, _smp);
      it.m.position.set(it.x, s.h + it.dy, it.z);
      it.m.children[0].rotation.set(s.sz * 0.7 + Math.sin(t * 1.1 + it.ph) * 0.07, it.h + t * 0.04, -s.sx * 0.7 + Math.sin(t * 0.8 + it.ph) * 0.07, 'YXZ');
      it.gold = !!want[it.kind];
      it.mk.visible = it.gold;
      if (it.gold) { it.mk.position.y = 1.5 + Math.sin(t * 2.6 + it.ph) * 0.12; it.mk.rotation.y = t * 1.4; }
      const d = Math.hypot(it.x - ship.x, it.z - ship.z);
      if (sea && slow && d < best) { best = d; this.near = it; }
    }
    // hauled items swing up over the rail and vanish into the boat
    for (let i = this.lift.length - 1; i >= 0; i--) {
      const it = this.lift[i]; it.t += dt / 0.55;
      const k = Math.min(1, it.t), e = k * k * (3 - 2 * k);
      it.m.position.set(it.x + (ship.x - it.x) * e, it.y0 + Math.sin(k * Math.PI) * 1.6 + (ship.y ?? 0) * e, it.z + (ship.z - it.z) * e);
      it.m.scale.setScalar(1 - 0.75 * e);
      if (k >= 1) { g.scene.remove(it.m); disposeObject(it.m); this.lift.splice(i, 1); }
    }
  }

  get prompt() { return this.near ? SALVAGE[this.near.kind].label : null; }

  // Press E alongside: lift it in and see what it was worth.
  haul() {
    const it = this.near, g = this.g, s = G.s;
    if (!it) return false;
    this.items.splice(this.items.indexOf(it), 1); this.near = null;
    it.mk.visible = false; it.t = 0; it.y0 = it.m.position.y; this.lift.push(it);
    audio.play('splash', { volume: 0.5 }); audio.play('equip', { delay: 0.3 });
    const d = SALVAGE[it.kind];
    s.stats.salvaged = (s.stats.salvaged ?? 0) + 1;
    if (g.quests.salvaged(it.kind)) return true;   // the story counts it and says so
    if (d.coins) {
      const v = Math.max(2, Math.round(g.world.info.zone.value * rand(d.coins[0], d.coins[1])));
      s.money += v; s.stats.earned += v; G.dirty = true;
      audio.play('coin', { delay: 0.45 });
      const what = it.kind === 'crate' ? 'Tinned pilchards and a dry coil of rope' : it.kind === 'barrel' ? 'Half a barrel of good tar' : 'A life ring with a lost boat\'s name on it';
      g.hud.toast(`${ico('crate')} ${what}: <span class="money">+${fmtMoney(v)}</span>`, 3.5);
    } else g.hud.toast(`${ico('crate')} Hauled aboard: <b>${d.name}</b>. Nobody needs it just now, but it burns well.`, 3.5);
    return true;
  }

  // For the minimap: [{ x, z, gold }]
  dots() { return this.items; }
}
