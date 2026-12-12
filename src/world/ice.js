// Pack ice in the Frostfang Sea (chapter 6), and the ice you carry in the hold.
//
// Two fields of slabs, always in the same place: thin pack round the Ptarmigan, frozen in south of Frostfang
// Station (quest 39), and thick old ice round the last of Dr. Frost's core marks (quest 43). Each slab is a
// small circle the ship bumps against like a rock, with no damage. A bow that is up to it breaks the slab
// instead, as long as the boat keeps moving: the frost steel plate (flag 'iceplate', quest 39) breaks thin
// ice, an icebreaker (the Frostbreaker and up) breaks both. Broken slabs stay broken while you are near,
// so the trail you cut is the trail you tow home along, and grow back once you have sailed well away.
// The slabs are drawn as one instanced mesh per field and bob on the swell when the camera is near.
//
// Ice cargo (CARGO.ice, `melts`) keeps in the Frostfang Sea and melts anywhere else: faster the warmer the
// water, slower in a colder hold.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { markCoast } from '../render/water.js';
import { PLACES } from './landmarks.js';
import { zoneInfo } from '../data/zones.js';
import { G, addCargo, saveGame } from '../game/state.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { makeRng, TAU, rand } from '../util.js';

// hard: 1 thin pack (a frost steel plate breaks it), 2 old pack ice (needs an icebreaker)
export const PACK = [
  { place: 'ptarmigan', R: 46, hole: 10, hard: 1, seed: 71 },
  { place: 'coreC', R: 58, hole: 9, hard: 2, seed: 73 },
];
const SPACING = 3.5;
// How fast a block of ice melts, per block per second, in each zone (the Frostfang Sea keeps it).
const MELT = [0, 1 / 420, 1 / 450, 1 / 480, 1 / 540, 1 / 600, 1 / 720, 0, 1 / 900, 1 / 900];
// and how much a colder hold slows that down, by hold tier
const HOLD_COLD = [1, 1, 1, 0.75, 0.5, 0.3, 0.15];

// How much ice the boat's bow can break: 0 none, 1 thin pack, 2 anything.
export function iceLevel(ship, s = G.s) {
  if (ship && (ship.id === 'icebreaker' || ship.tier >= 7)) return 2;
  return s.flags?.iceplate ? 1 : 0;
}

// One slab, made at radius 1: a flat floe with a little snow on it (thin) or a thick, humped plate (old ice).
function slabGeo(hard, rnd) {
  const b = new Builder();
  b.jit = 0.03;
  const n = 7, top = hard === 2 ? 0.5 : 0.2, bot = -0.45;
  const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = 0.8 + rnd() * 0.3; return [Math.cos(a) * rr, top, Math.sin(a) * rr]; });
  const col = hard === 2 ? 0xfafcfd : 0xf0f8fb, side = hard === 2 ? 0x8fc6de : 0xa8d6ea;
  b.with(SURF.SNOW, () => b.poly(pts, col));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; b.surf(SURF.ICE, 0.8).quad(pts[i], pts[j], [pts[j][0] * 0.95, bot, pts[j][2] * 0.95], [pts[i][0] * 0.95, bot, pts[i][2] * 0.95], side); }
  b.surf(0);
  if (hard === 2) b.with(SURF.SNOW, () => b.sphere(0.1, top - 0.05, -0.1, 0.45, 0xffffff, 6, 0.28, 0.4));
  return b.geometry();
}

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _smp = {};

export class PackIce {
  constructor(game) {
    this.g = game;
    this.fields = [];
    this.active = [];                  // the slabs near the boat, which the world collides against
    game.world.pack = this.active;
    game.world.iceBreak = (c, ship) => this._ram(c, ship);
    this.gatherT = 0; this.hintT = 0; this.crunchT = 0;
    this.melted = 0; this.meltToastT = 0; this.zoneT = 0; this.zone = 1;
    for (const f of PACK) this._field(f);
  }

  _field(def) {
    const p = PLACES[def.place], rnd = makeRng(def.seed * 977);
    const slabs = [];
    const rows = Math.ceil(def.R / SPACING) + 1;
    for (let j = -rows; j <= rows; j++) for (let i = -rows; i <= rows; i++) {
      const x = (i + (j & 1) * 0.5) * SPACING + (rnd() - 0.5) * SPACING * 0.45, z = j * SPACING * 0.87 + (rnd() - 0.5) * SPACING * 0.45;
      const d = Math.hypot(x, z), a = Math.atan2(z, x);
      const edge = def.R * (1 + Math.sin(a * 3 + def.seed) * 0.12 + Math.cos(a * 5 - 1) * 0.07);
      if (d > edge || d < def.hole) continue;
      if (d > edge - 6 && rnd() < 0.45) continue;           // the edge breaks up into loose floes
      const r = (d > edge - 8 ? 1.1 : 1.6) + rnd() * 0.5;
      slabs.push({ x: p.x + x, z: p.z + z, r, rot: rnd() * TAU, sx: 0.85 + rnd() * 0.3, sz: 0.85 + rnd() * 0.3, alive: true, i: slabs.length, ph: rnd() * TAU });
    }
    // three shapes of slab, each drawn as one instanced mesh, every slab a little lighter or bluer than the next
    const ims = [0, 1, 2].map((v) => {
      const own = slabs.filter((sl, k) => k % 3 === v);
      const im = new THREE.InstancedMesh(slabGeo(def.hard, rnd), MAT.main, Math.max(1, own.length));
      im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; im.userData.noWalkBlock = true;
      own.forEach((sl, k) => { sl.im = im; sl.k = k; const l = 0.96 + rnd() * 0.06; im.setColorAt(k, _c.setRGB(l * (0.96 + rnd() * 0.04), l, Math.min(1, l * 1.02))); });
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.g.scene.add(markCoast(im));
      return im;
    });
    const f = { ...def, x: p.x, z: p.z, slabs, ims, dirty: true, near: false };
    for (const sl of slabs) {
      sl.f = f;
      sl.ca = Math.cos(sl.rot); sl.sa = Math.sin(sl.rot);
      sl.wsx = sl.r * sl.sx; sl.wsz = sl.r * sl.sz;
      sl.c = { x: sl.x, z: sl.z, r: sl.r * 0.9, pack: true, hard: def.hard, slab: sl, ice: true };
      this._place(sl, 0, 0, 0);
    }
    for (const im of ims) im.instanceMatrix.needsUpdate = true;
    // the world keeps its random icebergs and floes off the field
    this.g.landmarks.props.push({ group: new THREE.Group(), x: p.x, z: p.z, r: 0, keep: def.R + 14, isle: null, ph: 0 });
    this.fields.push(f);
  }

  // Fast direct affine matrix write (avoids Euler -> Quaternion -> Matrix4.compose per slab)
  _place(sl, y, tx, tz) {
    const e = _m.elements;
    if (!sl.alive) {
      e[0] = e[1] = e[2] = e[4] = e[5] = e[6] = e[8] = e[9] = e[10] = 0;
      e[12] = sl.x; e[13] = -20; e[14] = sl.z; e[15] = 1;
      sl.im.setMatrixAt(sl.k, _m);
      return;
    }
    const ca = sl.ca, sa = sl.sa, sx = sl.wsx, sz = sl.wsz;
    // Small-angle pitch (tx) and roll (tz) combined with precomputed yaw (ca, sa)
    e[0] = ca * sx;          e[1] = tz * sx;       e[2] = -sa * sx;      e[3] = 0;
    e[4] = -tz * ca + tx * sa; e[5] = 1;           e[6] = tx * ca + tz * sa; e[7] = 0;
    e[8] = sa * sz;          e[9] = -tx * sz;      e[10] = ca * sz;      e[11] = 0;
    e[12] = sl.x;            e[13] = y;            e[14] = sl.z;         e[15] = 1;
    sl.im.setMatrixAt(sl.k, _m);
  }

  _break(sl, ship) {
    if (!sl.alive) return;
    sl.alive = false;
    const k = this.active.indexOf(sl.c); if (k >= 0) this.active.splice(k, 1);
    this._place(sl, 0, 0, 0); sl.im.instanceMatrix.needsUpdate = true;
    this.g.sea.coastDirty = true;   // the sea's coast map loses the slab's edge
    const fx = this.g.fx;
    fx.splash(sl.x, 0.3, sl.z, 10, 2.6, 0xeaf6ff, 0.2);
    fx.spark(sl.x, 0.5, sl.z, 0xffffff, 5, 2.2);
    if (this.crunchT <= 0) { this.crunchT = 0.12; audio.play('crunch', { volume: ship ? 0.55 : 0.3, pitch: rand(0.8, 1.15) }); }
  }

  // The ship's hull has hit a slab. True if the bow broke it (and the ship goes on through).
  _ram(c, ship) {
    const sl = c.slab, lvl = iceLevel(ship.stats?.ship ?? null);
    if (lvl >= c.hard) {
      this._break(sl, true);
      ship.speed *= c.hard === 2 ? (lvl === 2 ? 0.975 : 0.9) : lvl === 2 ? 0.99 : 0.94;
      ship.shake = Math.max(ship.shake ?? 0, lvl === 2 ? 0.12 : 0.25);
      return true;
    }
    if (this.hintT <= 0) {
      this.hintT = 9;
      const msg = c.hard === 2
        ? (lvl ? 'Old pack ice, far too thick for a bow plate. This needs a real icebreaker.' : 'Old pack ice, thick as a wall. This needs a real icebreaker.')
        : 'Pack ice. Your bow would crack on it. Dr. Frost may know a way through.';
      this.g.hud.showHint(msg, 5);
      audio.play('thud', { volume: 0.4, pitch: 1.3 });
    }
    return false;
  }

  update(dt) {
    const g = this.g, ship = g.ship, at = g.at, sea = g.mode === 'sea' && !g.sinking;
    this.hintT -= dt; this.crunchT -= dt;
    this.gatherT -= dt;
    const gather = this.gatherT <= 0;
    if (gather) { this.gatherT = 0.12; this.active.length = 0; }
    // Stagger bobbing across the 3 instanced buckets at ~10Hz per slab (~30Hz total, smooth on heavy ice floes)
    this._bobT = (this._bobT ?? 0) - dt;
    const doBob = this._bobT <= 0;
    if (doBob) {
      this._bobT = 0.034;
      this._bobSlot = ((this._bobSlot ?? 0) + 1) % 3;
    }
    const slot = this._bobSlot ?? 0;
    for (const f of this.fields) {
      const dShip = Math.hypot(ship.x - f.x, ship.z - f.z), dCam = Math.hypot(at.x - f.x, at.z - f.z);
      // sailed well away: the trail freezes over again
      if (dShip > f.R + 320 && dCam > f.R + 320 && f.slabs.some((s) => !s.alive)) { for (const s of f.slabs) s.alive = true; f.dirty = true; g.sea.coastDirty = true; }
      const vis = dCam < f.R + 260;
      for (const im of f.ims) im.visible = vis;
      if (gather && sea && dShip < f.R + 30) for (const s of f.slabs) if (s.alive && Math.abs(s.x - ship.x) < 22 && Math.abs(s.z - ship.z) < 22) this.active.push(s.c);
      // a boat under tow breaks her own way along your trail
      const r = g.rescue;
      if (r?.towing && r.def && Math.hypot(r.tb.x - f.x, r.tb.z - f.z) < f.R + 10) {
        const reach = r.def.L * 0.45;
        for (const s of f.slabs) if (s.alive && Math.hypot(s.x - r.tb.x, s.z - r.tb.z) < reach + s.r) this._break(s, false);
      }
      if (!vis) continue;
      // bob on the swell near the camera (one instanced mesh bucket per tick unless dirty)
      const dirty = f.dirty;
      if (!dirty && !doBob) continue;
      let moved = false;
      const imSlot = f.ims[slot];
      for (let i = 0; i < f.slabs.length; i++) {
        const s = f.slabs[i];
        if (!dirty && s.im !== imSlot) continue;
        if (!s.alive) { if (dirty) { this._place(s, 0, 0, 0); moved = true; } continue; }
        if (Math.abs(s.x - at.x) > 48 || Math.abs(s.z - at.z) > 48) { if (dirty) { this._place(s, 0, 0, 0); moved = true; } continue; }
        const smp = g.sea.sample(s.x, s.z, _smp);
        this._place(s, smp.h * 0.85, smp.sz * 0.5, -smp.sx * 0.5);
        moved = true;
      }
      f.dirty = false;
      if (dirty) { for (const im of f.ims) im.instanceMatrix.needsUpdate = true; }
      else if (moved) imSlot.instanceMatrix.needsUpdate = true;
    }
    this._melt(dt);
  }

  // Ice in the hold melts outside the Frostfang Sea.
  _melt(dt) {
    const s = G.s, g = this.g, n = s.cargo?.ice ?? 0;
    this.meltToastT -= dt;
    if (!n) { this.melted = 0; return; }
    this.zoneT -= dt;
    if (this.zoneT <= 0) { this.zoneT = 1; this.zone = zoneInfo(g.at.x, g.at.z).zone.id; }
    const k = MELT[this.zone] ?? 0;
    if (!k || g.panels?.harbor || g.dialogue?.open) return;
    const cold = HOLD_COLD[s.up?.hold ?? 0] ?? 1;
    s.iceMelt = (s.iceMelt ?? 0) + n * k * cold * dt;
    while (s.iceMelt >= 1 && (s.cargo.ice ?? 0) > 0) { s.iceMelt -= 1; addCargo('ice', -1); this.melted++; }
    if (this.melted && this.meltToastT <= 0) {
      const left = s.cargo.ice ?? 0;
      g.hud.toast(`${ico('ice')} ${this.melted > 1 ? this.melted + ' blocks' : 'A block'} of ice melted in the hold · <b>${left} left</b>`, 3.5);
      if (!s.flags.iceHint) { s.flags.iceHint = true; g.hud.showHint('Ice melts in warm water. Sail straight home with it; a colder hold keeps it longer.', 7); }
      this.melted = 0; this.meltToastT = 10;
      saveGame();
    }
  }
}
