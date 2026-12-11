// Pots (phase E, the Puffin Skiff's own way of fishing): drop a baited cage on a rope with a float and a flag,
// sail off, and come back later. Pots soak in game time, so a pot left out while you fish elsewhere fills up.
// They catch what walks and crawls: crabs, prawns, lobsters, whelks, squid and octopus.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { G, addCatch, rollWeight } from './state.js';
import { FISH } from '../data/fish.js';
import { RARITY, HARBOUR_R } from '../data/zones.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, rand, weightedPick } from '../util.js';

export const POT_SOAK = 4;        // game hours to fill a pot (about two and a half real minutes)
const REACH = 9;                  // metres from the hull at which you can grab the float
const POT_SHAPES = new Set(['crab', 'shrimp', 'shell', 'octo', 'squid']);
const nowH = () => G.s.day * 24 + G.s.time;
export const potCap = (shipId = G.s.ship) => { const t = SHIP_BY_ID[shipId]?.tier ?? 1; return t < 2 ? 0 : Math.min(6, t + 1); };
export const potFill = (p) => clamp((nowH() - p.t) / POT_SOAK, 0, 1);

// what a pot in this zone can hold: the crawlers of the zone, never a mythic or a monster
const POOL = {};
function poolFor(zone) {
  return POOL[zone] ??= FISH.filter((f) => f.zone === zone && POT_SHAPES.has(f.shape) && f.method !== 'harpoon' && f.rarity <= 3 && !f.hostile);
}

export function potFloat(col = 0xf26a2e, flag = 0xffd24a, k = 1) {
  const b = new Builder();
  b.scale(k);
  b.sphere(0, 0.1, 0, 0.75, col, 8, 0.55, 0.75);
  b.cyl(0, 0.5, 0, 0.12, 0.08, 0.14, 0xf4efe2, 8);
  b.cyl(0, 0.3, 0, 0.07, 0.05, 2.6, 0x3a3226, 5);
  b.at(0.05, 2.15, 0, () => b.prism([[0, 0], [1.0, 0.3], [0, 0.6]], -0.03, 0.06, 0xffd24a));
  return b.build({ castShadow: false });
}

// A floating rope drawn through points on the water (longline and seine headlines).
export function ropeLine(scene, max = 128, col = 0xf2e6c4) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3)); g.setDrawRange(0, 0);
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: col })); l.frustumCulled = false; scene.add(l);
  l.set = (pts, sea, extra) => {
    const a = g.attributes.position.array, all = extra ? [...pts, extra] : pts, n = Math.min(max, all.length);
    for (let i = 0; i < n; i++) { const p = all[i]; a[i * 3] = p.x; a[i * 3 + 1] = (sea.height ? sea.height(p.x, p.z) : 0) + 0.15; a[i * 3 + 2] = p.z; }
    g.attributes.position.needsUpdate = true; g.setDrawRange(0, n); l.visible = n > 1;
  };
  return l;
}

export class Pots {
  constructor(game) {
    this.g = game;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.meshes = [];
    this.near = null;
    this.ringT = 0;
  }

  get list() { return (G.s.pots ??= []); }

  // P: haul the pot you are next to, or put one over the side
  act() {
    const g = this.g, ship = g.ship;
    const cap = potCap();
    if (!cap) { g.hud.showHint('Pots need a proper workboat. The Puffin Skiff carries them.', 4); return; }
    if (this.near) { this.haul(this.near); return; }
    if (Math.abs(ship.speed) > 2.4) { g.hud.showHint('Slow down to put a pot over the side.', 3); return; }
    if (Math.hypot(ship.x, ship.z) < HARBOUR_R + 40) { g.hud.showHint('Nothing worth potting in the harbour. Try further out.', 3.5); return; }
    if (this.list.length >= cap) { g.hud.showHint(`All ${cap} of your pots are out. Haul one in before you set another.`, 4); return; }
    const side = this.list.length % 2 ? -1 : 1, rx = Math.cos(ship.heading) * side, rz = -Math.sin(ship.heading) * side;
    const x = ship.x + rx * (ship.B / 2 + 2.5), z = ship.z + rz * (ship.B / 2 + 2.5);
    this.list.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, t: nowH(), zone: g.world.info.zone.id });
    g.fx.splash(x, 0.2, z, 10, 2);
    audio.play('splash', { volume: 0.6 });
    G.dirty = true;
    if (!G.s.flags.tPot) { G.s.flags.tPot = true; g.hud.showHint(`Pot set. It fills while you are away: come back in a couple of hours of game time. You have ${cap} pots; they show on your chart.`, 8); }
    else g.hud.showHint(`Pot set (${this.list.length} / ${cap} out).`, 2.5);
  }

  haul(p) {
    const g = this.g, fill = potFill(p), tier = SHIP_BY_ID[G.s.ship].tier;
    const pool = poolFor(p.zone);
    const n = pool.length ? Math.round(fill * (2 + tier * 0.6) + (fill >= 1 ? rand(0, 1.2) : 0)) : 0;
    const caught = []; let full = false;
    for (let i = 0; i < n; i++) {
      const sp = weightedPick(pool, (f) => RARITY[f.rarity].weight * (fill >= 1 ? 1 + f.rarity * 0.35 : 1));
      const res = addCatch(sp, rollWeight(sp));
      if (!res.ok) { full = true; break; }
      caught.push({ sp, kg: res.item?.kg ?? 0, ...res });
    }
    this.list.splice(this.list.indexOf(p), 1);
    g.fx.splash(p.x, 0.3, p.z, 16, 2.6);
    audio.play('net', { volume: 0.7 });
    G.dirty = true;
    if (!caught.length) { g.hud.showHint(fill < 0.25 ? 'Empty. A pot needs time to soak: leave it a few hours next time.' : 'Empty. Something stole the bait.', 4); return; }
    bus.emit('netHaul', { caught, full, bonus: 1, auto: true, label: 'Pot hauled' });
  }

  update(dt) {
    const g = this.g, ship = g.ship, sea = g.mode === 'sea', list = this.list;
    while (this.meshes.length < list.length) { const m = potFloat(); this.group.add(m); this.meshes.push(m); }
    this.meshes.forEach((m, i) => { m.visible = i < list.length; });
    const t = performance.now() / 1000;
    this.near = null;
    let best = 1e9;
    this.ringT -= dt;
    for (let i = 0; i < list.length; i++) {
      const p = list[i], m = this.meshes[i];
      const y = g.sea.height ? g.sea.height(p.x, p.z) : 0;
      m.position.set(p.x, y + 0.05, p.z);
      m.rotation.set(Math.sin(t * 1.3 + i) * 0.12, i * 1.7 + t * 0.05, Math.cos(t * 1.1 + i * 2) * 0.12);
      const d = Math.hypot(p.x - ship.x, p.z - ship.z) - ship.L / 2;
      if (sea && d < REACH && d < best && Math.abs(ship.speed) < 2.4) { best = d; this.near = p; }
      // a full pot bobs a little ring now and then, so you can see it is ready
      if (potFill(p) >= 1 && this.ringT <= 0 && Math.hypot(p.x - ship.x, p.z - ship.z) < 120) { g.fx.ringAt(p.x, p.z, 1.4, 1.2, 0); this.ringT = 1.4; }
    }
  }

  prompt() {
    if (!this.near) return '';
    const f = potFill(this.near);
    return `<kbd>P</kbd> Haul your pot · ${f >= 1 ? '<b>full</b>' : `${Math.round(f * 100)}% soaked`}`;
  }
}
