// The diving bell (phase E, the Abyss Explorer's way of fishing): stop the boat and press B. The bell swings
// out over the stern on its cable and goes down, its lamp fading into the dark below the hull, and comes back
// up with specimens from the deep: the odd, soft, lit things no hook or net brings up. The way down to a whole
// map under the sea is for later (Petter: wait); for now the bell is a sampling trip.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { G, addCatch, rollWeight } from './state.js';
import { FISH } from '../data/fish.js';
import { RARITY, HARBOUR_R } from '../data/zones.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { glowDisc } from '../world/edge.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, rand, weightedPick } from '../util.js';

export const BELL_TIER = 8;
const DOWN = 12, BOTTOM = 6, UP = 7;
const DEEP = new Set(['angler', 'squid', 'jelly', 'eel', 'deep', 'serpent', 'octo', 'shrimp', 'crab']);
export const canBell = () => (SHIP_BY_ID[G.s.ship]?.tier ?? 1) >= BELL_TIER;

function bellMesh() {
  const b = new Builder();
  b.lathe(0, 0, 0, [[0, 2.2], [0.5, 2.15], [0.95, 1.8], [1.15, 1.0], [1.35, 0.15], [1.4, 0]], 0xd9a93a, 12);
  b.cyl(0, 0.45, 0, 1.42, 1.42, 0.18, 0x6b5a2e, 12);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; b.layer('glow').sphere(Math.cos(a) * 1.12, 1.15, Math.sin(a) * 1.12, 0.18, 0x9fffe8, 6).layer('main'); }
  b.cyl(0, 2.2, 0, 0.25, 0.18, 0.4, 0x3a3226, 6);
  return b.build({ castShadow: true });
}

export class Bell {
  constructor(game) {
    this.g = game;
    this.mesh = bellMesh(); this.mesh.visible = false; game.scene.add(this.mesh);
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.cable = new THREE.Line(lg, MAT.rope); this.cable.frustumCulled = false; this.cable.visible = false; game.scene.add(this.cable);
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowDisc(), color: 0x9fffe8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
    this.glow.rotation.x = -Math.PI / 2; this.glow.renderOrder = 2; this.glow.visible = false; game.scene.add(this.glow);
    this.dive = null; // { t, x, z, zone }
  }

  get active() { return !!this.dive; }

  act() {
    const g = this.g, ship = g.ship;
    if (!canBell()) { g.hud.showHint('A diving bell needs the Abyss Explorer and her deep winch.', 4); return; }
    if (this.dive) { if (this.dive.t > DOWN && this.dive.t < DOWN + BOTTOM) this.dive.t = DOWN + BOTTOM; return; }
    if (Math.abs(ship.speed) > 1) { g.hud.showHint('Stop the boat before you lower the bell.', 3); return; }
    if (Math.hypot(ship.x, ship.z) < HARBOUR_R + 300) { g.hud.showHint('The harbour is far too shallow for the bell.', 3.5); return; }
    ship.lever = 0; ship.throttle = 0;
    this.dive = { t: 0, zone: g.world.info.zone.id };
    audio.play('winch', { volume: 0.7 });
    if (!G.s.flags.tBell) { G.s.flags.tBell = true; g.hud.showHint('The bell goes down. It gathers specimens on the bottom and comes back up on its own. <b>B</b> brings it up early.', 7); }
  }

  _haul() {
    const g = this.g, z = this.dive.zone;
    const pool = FISH.filter((f) => f.zone >= Math.max(1, z - 1) && f.zone <= z && DEEP.has(f.shape) && f.rarity <= 3 && !f.hostile && f.method !== 'harpoon');
    const n = pool.length ? Math.round(rand(2, 4.4)) : 0, caught = []; let full = false;
    for (let i = 0; i < n; i++) {
      const sp = weightedPick(pool, (f) => RARITY[f.rarity].weight * (1 + f.rarity * 0.6) * (f.zone === z ? 1.5 : 1));
      const res = addCatch(sp, rollWeight(sp, Math.random, 0.1));
      if (!res.ok) { full = true; break; }
      caught.push({ sp, kg: res.item.kg, ...res });
    }
    G.dirty = true;
    if (!caught.length) { g.hud.showHint('The bell came up with nothing but cold water.', 3.5); return; }
    bus.emit('netHaul', { caught, full, bonus: 1, auto: true, label: 'Diving bell' });
  }

  update(dt) {
    const g = this.g, ship = g.ship, D = this.dive;
    if (!D) { this.mesh.visible = this.cable.visible = this.glow.visible = false; return; }
    if (g.mode !== 'sea') { this.dive = null; return; }
    D.t += dt;
    const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading), back = ship.L / 2 + 2.5;
    const x = ship.x - fx * back, z = ship.z - fz * back, top = ship.stats.ship.free + 3;
    // depth: 0 at the davit, down past the surface into the dark, then back
    const t = D.t, sea = g.sea.height ? g.sea.height(x, z) : 0;
    const dn = t < DOWN ? t / DOWN : t < DOWN + BOTTOM ? 1 : Math.max(0, 1 - (t - DOWN - BOTTOM) / UP);
    const y = lerp(top, sea - 40, dn * dn * (3 - 2 * dn));
    this.mesh.visible = y > sea - 3;
    this.mesh.position.set(x, y - 2.2, z);
    this.mesh.rotation.y += dt * 0.3;
    const p = this.cable.geometry.attributes.position.array;
    p[0] = x; p[1] = top + 1; p[2] = z; p[3] = x; p[4] = Math.max(y, sea - 0.2); p[5] = z;
    this.cable.geometry.attributes.position.needsUpdate = true; this.cable.visible = true;
    // under water only its lamp shows, a green glow that fades and spreads as it sinks
    const under = clamp((sea - y) / 4, 0, 1), deep = clamp((sea - y) / 40, 0, 1);
    this.glow.visible = under > 0;
    this.glow.material.opacity = under * (0.9 - deep * 0.6);
    const s = 3 + deep * 9; this.glow.scale.set(s, s, 1); this.glow.position.set(x, sea + 0.1, z);
    if (under > 0 && Math.random() < dt * 5) g.fx.ringAt(x + rand(-1, 1), z + rand(-1, 1), 0.4, 0.6, 0.05);
    if (t >= DOWN + BOTTOM + UP) { this._haul(); this.dive = null; audio.play('winch', { volume: 0.6 }); }
  }

  prompt() {
    const D = this.dive; if (!D) return '';
    if (D.t < DOWN) return 'Lowering the bell…';
    if (D.t < DOWN + BOTTOM) return 'The bell is on the bottom, gathering · <kbd>B</kbd> bring it up';
    return 'Winching the bell up…';
  }
}
