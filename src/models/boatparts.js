// Upgrade models. Every tier of every track has its own look, and they stack
// onto whatever ship you own via the mount points in its layout.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { UPGRADE_BY_ID } from '../data/upgrades.js';
import { shade, lerp } from '../util.js';

const IRON = 0x3b3f45, STEEL = 0x8f9aa3, BRASS = 0xe8c15a, WOOD = 0x8c6a3c, RUBBER = 0x2a2a2e;

// Hull cladding. Takes whatever surface type is current (see armour() below);
// glow seams are never patterned.
function plates(ctx, t0, t1, v0, v1, n, colFn, out = 0.035, gap = 0.004, layer = 'main') {
  const { b, hullPt } = ctx;
  b.layer(layer);
  b.with(layer === 'main' ? b.sid : 0, () => {
    for (const sg of [1, -1]) for (let i = 0; i < n; i++) {
      const a = lerp(t0, t1, i / n) + gap, c = lerp(t0, t1, (i + 1) / n) - gap;
      b.quad(hullPt(a, sg, v0, out), hullPt(c, sg, v0, out), hullPt(c, sg, v1, out), hullPt(a, sg, v1, out), colFn(i, sg));
    }
  }, b.sscale);
  b.layer('main');
}
// Run an armour tier's plates() calls with a surface type.
const clad = (c, id, scale, fn) => c.b.with(id, fn, scale);
function rivets(ctx, t0, t1, v, n, col = 0x5a626a, out = 0.05) {
  const { b, hullPt } = ctx;
  for (const sg of [1, -1]) for (let i = 0; i <= n; i++) {
    const p = hullPt(lerp(t0, t1, i / n), sg, v, out);
    b.box(p[0], p[1] - 0.03, p[2], 0.06, 0.06, 0.06, col);
  }
}

// ---------------------------------------------------------------------------
const ARMOR = [
  null,
  (c) => { // Tarred planks
    clad(c, SURF.PLANK_H, 1, () => {
      plates(c, 0.02, 0.97, 0.0, 0.3, 12, (i) => (i % 2 ? 0x2b2420 : 0x1f1a17));
      plates(c, 0.1, 0.9, 0.3, 0.42, 9, (i) => (i % 3 === 0 ? 0x2b2420 : 0x1f1a17), 0.035, 0.03);
    });
  },
  (c) => { // Copper sheathing
    clad(c, SURF.METAL, 0.6, () => plates(c, 0.02, 0.98, 0.0, 0.5, 14, (i, sg) => [0xb87333, 0xc98545, 0xa8642c, 0x5fa38c][(i * 7 + (sg > 0 ? 1 : 3)) % 4]));
    rivets(c, 0.05, 0.95, 0.5, 14, 0x7a4a22);
  },
  (c) => { // Iron banding
    clad(c, SURF.METAL, 0.7, () => {
      plates(c, 0.02, 0.98, 0.42, 0.58, 1, () => IRON);
      for (let i = 0; i < 9; i++) plates(c, 0.08 + i * 0.105, 0.105 + i * 0.105, 0.0, 1.0, 1, () => IRON, 0.05);
    });
    rivets(c, 0.05, 0.95, 0.5, 18, 0x6a727a, 0.07);
  },
  (c) => { // Steel plates
    clad(c, SURF.METAL, 1, () => plates(c, 0.1, 0.9, 0.08, 0.8, 9, (i) => (i % 2 ? STEEL : 0x7d8891), 0.045));
    rivets(c, 0.1, 0.9, 0.8, 18); rivets(c, 0.1, 0.9, 0.12, 18);
  },
  (c) => { // Reinforced bow
    clad(c, SURF.METAL, 1, () => {
      plates(c, 0.08, 0.8, 0.08, 0.8, 8, (i) => (i % 2 ? STEEL : 0x7d8891), 0.045);
      plates(c, 0.8, 0.995, 0.0, 1.0, 3, (i) => (i % 2 ? 0x5a646c : 0x4a545c), 0.07);
    });
    plates(c, 0.05, 0.8, 0.84, 0.94, 1, () => 0xd9822b, 0.07);
    rivets(c, 0.1, 0.98, 0.82, 22); rivets(c, 0.8, 0.98, 0.3, 6, 0x9aa4ac, 0.09);
    const p = c.hullPt(1, 1, 0.4, 0);
    c.b.push().move(0, p[1], p[2] - 0.1).rotX(Math.PI / 2); c.b.cyl(0, 0, 0, 0.22 * c.k, 0.05, 0.7 * c.k, 0x4a545c, 5); c.b.pop();
  },
  (c) => { // Titanium shell
    clad(c, SURF.PLATE, 1, () => plates(c, 0.01, 0.99, 0.03, 0.92, 12, (i) => (i % 2 ? 0xcfdde6 : 0xb5c9d6), 0.05));
    plates(c, 0.01, 0.99, 0.92, 0.98, 1, () => 0xf4fbff, 0.06);
    plates(c, 0.01, 0.99, 0.44, 0.48, 12, () => 0x7fb4d6, 0.06, 0.012);
  },
  (c) => { // Abyssal alloy with glowing seams
    clad(c, SURF.METAL, 1.2, () => plates(c, 0.01, 0.99, 0.02, 0.96, 11, (i) => (i % 2 ? 0x2c2440 : 0x3a2f55), 0.055, 0.008));
    plates(c, 0.01, 0.99, 0.02, 0.96, 11, () => 0x4dfff0, 0.045, -0.002, 'glow');
    plates(c, 0.03, 0.97, 0.47, 0.51, 1, () => 0x4dfff0, 0.062, 0, 'glow');
  },
  (c) => { // Leviathan scale
    clad(c, SURF.SCALE, 4, () => { // fish scales, blown up to hand-sized plates
      for (let r = 0; r < 4; r++) plates(c, 0.01 + (r % 2) * 0.025, 0.99, r * 0.24, r * 0.24 + 0.3, 16, (i) => ((i + r) % 3 === 0 ? 0xd9b84a : (i + r) % 2 ? 0x2f8f6b : 0x257a5a), 0.04 + (3 - r) * 0.02, 0.003);
    });
    for (let i = 0; i < 8; i++) for (const sg of [1, -1]) {
      const p = c.hullPt(0.6 + i * 0.05, sg, 1.0, 0);
      c.b.push().move(p[0], p[1], p[2]).rotZ(-sg * 0.9); c.b.cyl(0, 0, 0, 0.1 * c.k, 0, 0.5 * c.k, 0xf0e6c8, 4); c.b.pop();
    }
    for (const sg of [1, -1]) { const p = c.hullPt(0.93, sg, 0.7, 0.1); c.b.layer('glow').sphere(p[0], p[1], p[2], 0.14 * c.k, 0xffe14d, 5).layer('main'); }
  },
];

// ---------------------------------------------------------------------------
function bilgeKeels(c, col) {
  const { b, hullPt, k } = c;
  for (const sg of [1, -1]) for (let i = 0; i < 5; i++) {
    const t0 = 0.24 + i * 0.1, t1 = t0 + 0.1;
    const a = hullPt(t0, sg, 0, 0), d = hullPt(t1, sg, 0, 0);
    const w = 0.3 * k * (i === 0 || i === 4 ? 0.5 : 1);
    b.quad(a, d, [d[0] + sg * w, d[1] - 0.02, d[2]], [a[0] + sg * w, a[1] - 0.02, a[2]], col);
  }
}
function finStabs(c, col) {
  const { b, hullPt, k } = c;
  for (const sg of [1, -1]) for (const t of [0.36, 0.6]) {
    const p = hullPt(t, sg, 0.05, 0);
    b.push().move(p[0], p[1], p[2]).rotZ(-sg * 0.25);
    b.box(sg * 0.6 * k, 0, 0, 1.2 * k, 0.07, 0.75 * k, col, { top: 0.8 });
    b.box(sg * 1.15 * k, 0.04, 0, 0.1 * k, 0.3 * k, 0.6 * k, shade(col, 0.75));
    b.pop();
  }
}
const KEEL = [
  null,
  (c) => { // Ballast stones
    const { b, deckY, ship } = c;
    for (let i = 0; i < 5; i++) for (const sg of [1, -1]) {
      const z = lerp(-ship.L * 0.18, ship.L * 0.12, i / 4);
      const x = sg * (c.stationAt((z + ship.L / 2) / ship.L).hb - 0.3 - ship.B * 0.04);
      b.sphere(x, deckY + 0.1, z, 0.17, [0x8a8f93, 0x74797d, 0x9a9488][i % 3], 5, 0.13, 0.2);
    }
  },
  (c) => bilgeKeels(c, 0x7a2b24),
  (c) => { // Outrigger floats
    const { b, hullPt, k, ship } = c;
    bilgeKeels(c, 0x7a2b24);
    for (const sg of [1, -1]) {
      const x = sg * (ship.B / 2 + 1.15 * k);
      for (const t of [0.34, 0.62]) { const p = hullPt(t, sg, 1.0, -0.05); b.beam(p, [x, 0.42, p[2]], 0.06 * k, 0xe8e4d8, 5); }
      const z0 = -ship.L * 0.2, z1 = ship.L * 0.18;
      b.push().move(x, 0, (z0 + z1) / 2);
      b.with(SURF.HULL, () => b.box(0, -0.12, 0, 0.5 * k, 0.5, z1 - z0, 0xf2efe4, { top: 0.8 }));
      b.box(0, 0.38, 0, 0.42 * k, 0.07, (z1 - z0) * 0.95, ship.col.stripe);
      b.push().move(0, 0.13, (z1 - z0) / 2).rotX(Math.PI / 2); b.cyl(0, 0, 0, 0.3 * k, 0, 0.7 * k, 0xf2efe4, 4); b.pop();
      b.pop();
    }
  },
  (c) => { bilgeKeels(c, 0x2c3e50); finStabs(c, 0xf2c14e); },
  (c) => { // Gyro
    const { b, lay, deckY, k } = c;
    bilgeKeels(c, 0x2c3e50); finStabs(c, 0xd0d6da);
    const g = lay.roof ? { x: lay.roof.x - lay.roof.w * 0.28, y: lay.roof.y, z: lay.roof.z - lay.roof.l * 0.3 } : { x: 0, y: deckY, z: 0 };
    b.cyl(g.x, g.y, g.z, 0.42 * k, 0.36 * k, 0.22 * k, 0x4a545c, 8);
    b.sphere(g.x, g.y + 0.36 * k, g.z, 0.3 * k, 0x19a7a0, 7);
    b.cyl(g.x, g.y + 0.3 * k, g.z, 0.44 * k, 0.44 * k, 0.07 * k, BRASS, 8);
  },
  (c) => { // Stormrider foils
    const { b, hullPt, k } = c;
    bilgeKeels(c, 0x16302e);
    for (const sg of [1, -1]) for (const t of [0.2, 0.5, 0.78]) {
      const p = hullPt(t, sg, 0.5, 0);
      b.beam(p, [p[0] + sg * 1.3 * k, 0.12, p[2]], 0.08 * k, 0xcfdde6, 4);
      b.box(p[0] + sg * 1.3 * k, 0.02, p[2], 0.5 * k, 0.07, 1.5 * k, 0xcfdde6, { top: 0.7 });
      b.layer('glow').box(p[0] + sg * 1.3 * k, 0.1, p[2], 0.14 * k, 0.03, 1.2 * k, 0x6affe0).layer('main');
    }
  },
];

// ---------------------------------------------------------------------------
function outboard(c, x, col) {
  const { b, ship, k } = c;
  const z = -ship.L / 2 - 0.12, y = ship.free * 0.9;
  b.box(x, y - 0.1, z + 0.12, 0.26, 0.24, 0.2, IRON);
  b.box(x, y + 0.05, z - 0.08, 0.34 * k, 0.5 * k, 0.5 * k, col, { top: 0.82 });
  b.box(x, y + 0.05 + 0.5 * k, z - 0.08, 0.3 * k, 0.07, 0.42 * k, shade(col, 0.7));
  b.box(x, y - 0.75, z - 0.1, 0.12, 0.8, 0.16, 0x5a626a);
  b.box(x, y + 0.2, z + 0.25, 0.05, 0.05, 0.55, RUBBER);
  c.parts.smoke.push({ x, y: 0.15, z: z - 0.3, kind: 'puff' });
}
function stack(c, p, r, h, col, band, opts = {}) {
  const { b } = c;
  b.with(opts.surf ?? 0, () => b.cyl(p.x, p.y, p.z, r * 1.1, r, h, col, 8), 0.8);
  if (band) b.cyl(p.x, p.y + h * 0.66, p.z, r * 1.06, r * 1.04, h * 0.16, band, 8);
  b.cyl(p.x, p.y + h, p.z, r * 1.12, r * 1.12, 0.07, RUBBER, 8);
  if (opts.cap) { b.beam([p.x, p.y + h, p.z], [p.x, p.y + h + 0.22, p.z], 0.03, IRON, 4); b.cyl(p.x, p.y + h + 0.22, p.z, r * 1.3, r * 0.2, 0.12, IRON, 8); }
  c.parts.smoke.push({ x: p.x, y: p.y + h + 0.2, z: p.z, kind: opts.kind ?? 'smoke' });
}
function stackBase(c) {
  const { lay, k } = c;
  return lay.stackOnRoof ?? lay.stack;
}
const ENGINE = [
  null, // oars are animated parts (boat.js)
  (c) => outboard(c, 0, 0xc0392b),
  (c) => { outboard(c, -0.36 * c.k, 0x2471a3); outboard(c, 0.36 * c.k, 0x2471a3); },
  (c) => { const p = stackBase(c); stack(c, p, 0.11 * c.k, 1.1 * c.k, RUBBER, null); c.b.with(SURF.METAL, () => c.b.box(c.lay.stern.x, c.deckY, c.lay.stern.z + 0.9 * c.k, 0.9 * c.k, 0.3, 0.7 * c.k, 0x5a646c), 0.6); },
  (c) => {
    const p = stackBase(c); stack(c, p, 0.16 * c.k, 1.4 * c.k, 0xd0d6da, 0xc0392b, { cap: true, surf: SURF.METAL });
    const q = { x: p.x + 0.5 * c.k, y: p.y, z: p.z };
    c.b.cyl(q.x, q.y, q.z, 0.12 * c.k, 0.12 * c.k, 0.5 * c.k, 0xe8e4d8, 6); c.b.box(q.x, q.y + 0.5 * c.k, q.z + 0.1 * c.k, 0.3 * c.k, 0.3 * c.k, 0.34 * c.k, 0xe8e4d8); c.b.box(q.x, q.y + 0.54 * c.k, q.z + 0.28 * c.k, 0.22 * c.k, 0.22 * c.k, 0.02, 0xc0392b);
  },
  (c) => { if (c.lay.noStack) return twinSmoke(c); const p = stackBase(c); for (const dx of [-0.3, 0.3]) stack(c, { x: p.x + dx * c.k, y: p.y, z: p.z }, 0.17 * c.k, 1.55 * c.k, 0x2c3e50, 0xf2c14e, { cap: true, surf: SURF.METAL }); },
  (c) => { // Gas turbine: wide funnel with grille + scoops
    if (c.lay.noStack) return twinSmoke(c);
    const p = stackBase(c), k = c.k, b = c.b;
    b.with(SURF.METAL, () => b.box(p.x, p.y, p.z, 1.0 * k, 1.3 * k, 1.3 * k, 0xd0d6da, { top: 0.8 }));
    for (let i = 0; i < 4; i++) b.box(p.x, p.y + 0.3 * k + i * 0.2 * k, p.z - 0.62 * k, 0.7 * k, 0.07 * k, 0.05, IRON);
    b.box(p.x, p.y + 1.3 * k, p.z, 0.84 * k, 0.1, 1.08 * k, RUBBER);
    for (const sg of [1, -1]) { b.box(p.x + sg * 0.75 * k, p.y, p.z + 0.2 * k, 0.4 * k, 0.6 * k, 0.6 * k, 0xe8e4d8, { top: 0.7 }); b.box(p.x + sg * 0.75 * k, p.y + 0.3 * k, p.z + 0.5 * k, 0.28 * k, 0.24 * k, 0.03, 0xe8782e); }
    c.parts.smoke.push({ x: p.x, y: p.y + 1.5 * k, z: p.z, kind: 'heat' });
  },
  (c) => { // Hydrojet
    if (!c.lay.noStack) { const p = stackBase(c), k = c.k; c.b.box(p.x, p.y, p.z, 0.8 * k, 1.5 * k, 1.5 * k, 0xf0f3f5, { top: 0.55, shiftZ: -0.3 * k }); c.b.box(p.x, p.y + 0.9 * k, p.z, 0.84 * k, 0.2 * k, 1.2 * k, 0x19a7a0); c.parts.smoke.push({ x: p.x, y: p.y + 1.6 * k, z: p.z - 0.3 * k, kind: 'heat' }); } else twinSmoke(c);
    jets(c, 0xb0b8c0, null);
  },
  (c) => { // Tidal core
    const p = c.lay.noStack ? { x: c.lay.stern.x, y: c.deckY, z: c.lay.stern.z + 4.4 } : stackBase(c), k = c.k, b = c.b;
    if (c.lay.noStack) twinSmoke(c, 'spark');
    b.cyl(p.x, p.y, p.z, 0.6 * k, 0.5 * k, 0.3 * k, 0x2c2440, 8);
    b.layer('glow').cyl(p.x, p.y + 0.3 * k, p.z, 0.32 * k, 0.32 * k, 1.2 * k, 0x5fd0ff, 8).layer('main');
    for (let i = 0; i < 3; i++) b.cyl(p.x, p.y + (0.45 + i * 0.4) * k, p.z, 0.46 * k, 0.46 * k, 0.09 * k, BRASS, 8);
    b.cyl(p.x, p.y + 1.5 * k, p.z, 0.5 * k, 0.2 * k, 0.25 * k, 0x2c2440, 8);
    c.parts.smoke.push({ x: p.x, y: p.y + 1.8 * k, z: p.z, kind: 'spark' });
    c.parts.lights.push({ x: p.x, y: p.y + 1.0 * k, z: p.z, color: 0x5fd0ff, range: 8 });
    jets(c, 0x2c2440, 0x5fd0ff);
  },
];
function twinSmoke(c, kind = 'smoke') {
  // Leviathan's Bane has its own built-in funnels.
  const y = c.lay.roof.y + 2.2;
  for (const sg of [1, -1]) c.parts.smoke.push({ x: sg * 1.5, y, z: 1.6, kind });
}
function jets(c, col, glow) {
  const { b, ship, k } = c;
  for (const sg of [1, -1]) {
    b.push().move(sg * ship.B * 0.2, 0.3, -ship.L / 2 + 0.1).rotX(-Math.PI / 2);
    b.cyl(0, 0, 0, 0.28 * k, 0.2 * k, 0.55 * k, col, 7);
    if (glow) b.layer('glow').cyl(0, 0.5 * k, 0, 0.15 * k, 0.15 * k, 0.08, glow, 7).layer('main');
    b.pop();
  }
}

// ---------------------------------------------------------------------------
const NETGEAR = [
  null,
  (c) => { // Hand trawl: bundle of net with floats + two poles
    const { b, lay, deckY: y, k } = c, s = lay.stern;
    b.with(SURF.CLOTH, () => b.sphere(s.x + 0.25, y + 0.14, s.z + 0.55, 0.3, 0x6f8f7a, 6, 0.16, 0.36));
    for (let i = 0; i < 4; i++) b.sphere(s.x + 0.1 + i * 0.1, y + 0.3, s.z + 0.45 + (i % 2) * 0.15, 0.07, 0xe8782e, 4);
    b.beam([s.x - 0.3, y + 0.05, s.z + 0.3], [s.x - 0.25, y + 0.1, s.z + 1.5], 0.03, WOOD, 4);
  },
  (c) => drum(c, 0.9, 0x6f8f7a, 0x2f7fb8),
  (c) => { drum(c, 1.2, 0x6f8f7a, 0xd9822b); gantry(c, 1.5, 0xd9822b, false); otterBoards(c); },
  (c) => { drum(c, 1.3, 0x5f7f9a, 0x2c6e63); gantry(c, 1.6, 0x2c6e63, false); booms(c, 0x2c6e63); },
  (c) => { drum(c, 1.5, 0x9a5f5f, 0xf2c14e); gantry(c, 1.9, 0xf2c14e, true); booms(c, 0xf2c14e); netPile(c, 0x9a5f5f); },
  (c) => { drum(c, 1.7, 0x4a6a5a, 0xe8502e, true); gantry(c, 2.2, 0xe8502e, true); booms(c, 0xe8502e); otterBoards(c); },
  (c) => { // Abyssal dredge
    drum(c, 1.9, 0x3a2f55, 0x2c2440, true); gantry(c, 2.5, 0x2c2440, true); booms(c, 0x2c2440); netPile(c, 0x3a2f55);
    const s = c.lay.stern; c.b.layer('glow').cyl(s.x, c.deckY + 0.5 * c.k, s.z + 1.0 * c.k, 0.2 * c.k, 0.2 * c.k, 2.0 * c.k, 0xb56bff, 6).layer('main');
  },
];
function drum(c, size, netCol, frameCol, double = false) {
  const { b, lay, deckY: y, k } = c, s = lay.stern, w = size * k;
  const z = s.z + 0.8 * k + 0.3;
  for (const dz of double ? [0, 0.85 * k] : [0]) {
    b.push().move(s.x - w / 2, y + 0.45 * k, z + dz).rotZ(-Math.PI / 2);
    b.with(SURF.CLOTH, () => b.cyl(0, 0, 0, 0.34 * k, 0.34 * k, w, netCol, 8));
    b.cyl(0, -0.03, 0, 0.44 * k, 0.44 * k, 0.06, frameCol, 8); b.cyl(0, w - 0.03, 0, 0.44 * k, 0.44 * k, 0.06, frameCol, 8);
    b.pop();
    for (const sg of [1, -1]) b.box(s.x + sg * (w / 2 + 0.06), y, z + dz, 0.1, 0.6 * k, 0.3 * k, frameCol);
  }
  (c.obstacles ??= []).push({ x0: s.x - w / 2 - 0.1, x1: s.x + w / 2 + 0.1, z0: z - 0.4 * k, z1: z + (double ? 1.25 : 0.4) * k });
}
function gantry(c, h, col, block) {
  const { b, lay, deckY: y, k, ship } = c, s = lay.stern;
  const hw = c.stationAt(0.03).hb - 0.25, H = h * k + 0.6;
  for (const sg of [1, -1]) b.beam([sg * hw, y, s.z + 0.2], [sg * hw * 0.8, y + H, s.z - 0.25], 0.09 * k, col, 5);
  b.beam([-hw * 0.8, y + H, s.z - 0.25], [hw * 0.8, y + H, s.z - 0.25], 0.09 * k, col, 5);
  b.box(0, y + H - 0.32 * k, s.z - 0.25, 0.22 * k, 0.26 * k, 0.22 * k, IRON);
  if (block) { b.beam([0, y + H, s.z - 0.25], [0, y + H + 0.9 * k, s.z + 1.6 * k], 0.07 * k, col, 5); b.cyl(0, y + H + 0.7 * k, s.z + 1.5 * k, 0.3 * k, 0.3 * k, 0.24 * k, 0xf2efe4, 8); }
  c.parts.netTop = { x: 0, y: y + H, z: s.z - 0.25 };
}
function booms(c, col) {
  const { b, lay, deckY: y, k, ship } = c;
  const base = lay.aftMast ?? lay.top ?? { x: 0, y: y + 2.5 * k, z: 0 };
  const by = Math.min(base.y - 0.6, y + 2.2 * k + 1);
  for (const sg of [1, -1]) {
    const tip = [sg * (ship.B / 2 + 2.6 * k), by + 0.9 * k, base.z - 0.6 * k];
    b.beam([base.x, by - 0.9 * k, base.z], tip, 0.06 * k, col, 5);
    b.beam([base.x, base.y - 0.2, base.z], tip, 0.02, RUBBER, 3);
    b.beam(tip, [tip[0], tip[1] - 0.8 * k, tip[2]], 0.02, RUBBER, 3);
    b.sphere(tip[0], tip[1] - 0.9 * k, tip[2], 0.14 * k, 0xe8782e, 5);
  }
}
function otterBoards(c) {
  const { b, lay, deckY: y, k } = c, s = lay.stern;
  const hw = c.stationAt(0.03).hb - 0.2;
  b.with(SURF.PLANK_H, () => { for (const sg of [1, -1]) b.box(sg * hw, y + 0.5 * k, s.z + 0.15, 0.08, 0.8 * k, 1.0 * k, 0x7a5a3a, { top: 0.85 }); });
}
function netPile(c, col) {
  const { b, lay, deckY: y, k } = c, s = lay.stern;
  b.with(SURF.CLOTH, () => b.sphere(s.x + 1.0 * k, y + 0.2, s.z + 2.3 * k, 0.6 * k, col, 6, 0.3 * k, 0.8 * k));
  for (let i = 0; i < 6; i++) b.sphere(s.x + 0.7 * k + (i % 3) * 0.25 * k, y + 0.45 * k, s.z + 2.0 * k + (i % 2) * 0.4 * k, 0.09 * k, 0xf2c14e, 4);
}

// ---------------------------------------------------------------------------
const HOLD = [
  (c) => { const p = c.lay.holdPos, q = c.lay.bucket2; c.b.cyl(p.x, p.y, p.z, 0.16, 0.2, 0.34, 0x8c9aa3, 7, { topColor: 0x3f6f8c }); if (q) c.b.cyl(q.x, p.y, q.z, 0.16, 0.2, 0.34, 0x8c9aa3, 7, { topColor: 0x3f6f8c }); },
  (c) => { const p = c.lay.holdPos, b = c.b; for (const [dx, dz] of [[0, 0], [0.1, 0.55]]) { b.cyl(p.x + dx, p.y, p.z + dz, 0.2, 0.26, 0.3, 0xc9a35a, 7, { topColor: 0x6e5630 }); } },
  (c) => { const p = c.lay.holdPos, b = c.b; for (const [dx, dy, dz, col] of [[0, 0, 0, 0xb5844c], [0, 0, 0.62, 0x9a7a4a], [0, 0.42, 0.3, 0xc49a5a]]) b.with(SURF.PLANK_H, () => { b.box(p.x + dx, p.y + dy, p.z + dz, 0.55, 0.38, 0.55, col); b.box(p.x + dx, p.y + dy + 0.38, p.z + dz, 0.59, 0.04, 0.59, shade(col, 0.75)); }); b.box(p.x, p.y + 0.8, p.z + 0.3, 0.47, 0.03, 0.47, 0x2a2018); },   // the top crate stands open
  (c) => { const p = c.lay.holdPos, b = c.b, k = c.k; b.box(p.x, p.y, p.z, 0.7 * k, 0.5 * k, 1.1 * k, 0xf2f6f8); b.box(p.x, p.y + 0.5 * k, p.z, 0.74 * k, 0.12 * k, 1.14 * k, 0x2f7fb8); b.box(p.x, p.y + 0.3 * k, p.z + 0.56 * k, 0.2 * k, 0.07, 0.04, IRON); },
  (c) => { const p = c.lay.holdPos, b = c.b, k = c.k; b.box(p.x, p.y, p.z, 0.8 * k, 0.9 * k, 1.3 * k, 0xdfe6ea); for (let i = 0; i < 3; i++) b.box(p.x, p.y + 0.2 * k + i * 0.2 * k, p.z - 0.66 * k, 0.6 * k, 0.07 * k, 0.03, 0x5a646c); b.cyl(p.x, p.y + 0.9 * k, p.z + 0.3 * k, 0.24 * k, 0.24 * k, 0.1 * k, 0x5a646c, 8); b.box(p.x, p.y + 0.9 * k, p.z - 0.3 * k, 0.5 * k, 0.08, 0.5 * k, 0x2f7fb8); },
  (c) => { const p = c.lay.holdPos, b = c.b, k = c.k; b.box(p.x, p.y, p.z, 0.9 * k, 1.1 * k, 1.5 * k, 0xcfe8f2); b.box(p.x, p.y + 1.1 * k, p.z, 0.94 * k, 0.08, 1.54 * k, 0xf4fbff); for (const dz of [-0.4, 0.4]) { b.cyl(p.x, p.y + 1.18 * k, p.z + dz * k, 0.22 * k, 0.22 * k, 0.16 * k, 0x5a646c, 8); } b.beam([p.x + 0.5 * k, p.y, p.z - 0.5 * k], [p.x + 0.5 * k, p.y + 1.3 * k, p.z - 0.5 * k], 0.05 * k, 0x7fb4d6, 5); b.beam([p.x + 0.5 * k, p.y + 1.3 * k, p.z - 0.5 * k], [p.x, p.y + 1.3 * k, p.z - 0.4 * k], 0.05 * k, 0x7fb4d6, 5); },
  (c) => { const p = c.lay.holdPos, b = c.b, k = c.k; b.box(p.x, p.y, p.z, 1.0 * k, 0.5 * k, 1.7 * k, 0x2c2440); for (const dz of [-0.5, 0, 0.5]) { b.layer('glow').cyl(p.x, p.y + 0.5 * k, p.z + dz * k, 0.24 * k, 0.24 * k, 0.9 * k, 0x7de8ff, 7).layer('main'); b.cyl(p.x, p.y + 1.4 * k, p.z + dz * k, 0.28 * k, 0.2 * k, 0.14 * k, 0xd0d6da, 7); b.cyl(p.x, p.y + 0.5 * k, p.z + dz * k, 0.29 * k, 0.29 * k, 0.08 * k, 0xd0d6da, 7); } c.parts.lights.push({ x: p.x, y: p.y + 1.0 * k, z: p.z, color: 0x7de8ff, range: 6 }); },
];
// Phase F: on the big boats the hold is the main hatch, so the cold gear grows round it where you can see it:
// ice crates, then a compressor piped into the coaming, then a blast freezer with frost on the hatch, then cryo tanks.
function holdBig(c, lvl) {
  const h = c.lay.hatch, b = c.b; if (!h || lvl < 3) return false;
  const s = Math.max(h.w, h.l) / 1.8, y = h.y, side = h.x + h.w / 2 + 0.55 * s, z = h.z;
  const pipe = (x0, z0, x1, z1, col = 0x7fb4d6) => { b.beam([x0, y + 0.45 * s, z0], [x1, y + 0.45 * s, z1], 0.06 * s, col, 5); };
  if (lvl === 3) { for (const [dz, dy] of [[-0.45, 0], [0.45, 0], [0, 0.5]]) b.box(side, y + dy * s, z + dz * s, 0.7 * s, 0.5 * s, 0.7 * s, 0xf2f6f8, { top: 0.9 }); (c.obstacles ??= []).push({ x0: side - 0.4 * s, x1: side + 0.4 * s, z0: z - 0.85 * s, z1: z + 0.85 * s }); return true; }
  // a compressor unit beside the hatch, bigger each step
  const cw = (0.6 + (lvl - 4) * 0.25) * s, ch = (0.8 + (lvl - 4) * 0.35) * s, cl = (1.0 + (lvl - 4) * 0.3) * s;
  b.box(side + cw * 0.1, y, z, cw, ch, cl, lvl >= 6 ? 0x2c2440 : 0xdfe6ea);
  b.box(side + cw * 0.1, y + ch, z, cw * 1.05, 0.06 * s, cl * 1.05, lvl >= 6 ? 0x5a4a8a : 0x2f7fb8);
  b.cyl(side + cw * 0.1, y + ch + 0.03 * s, z - cl * 0.2, 0.22 * s, 0.22 * s, 0.08 * s, 0x5a646c, 10);
  for (const dz of lvl >= 5 ? [-0.35, 0, 0.35] : [-0.3, 0.3]) pipe(side - cw * 0.4, z + dz * s * 1.4, h.x + h.w / 2, z + dz * s * 1.4, lvl >= 6 ? 0x7de8ff : 0x7fb4d6);
  if (lvl >= 5) { // frost round the coaming
    for (const sg of [1, -1]) { b.box(h.x, y + 0.17, h.z + sg * (h.l / 2), h.w * 1.02, 0.05, 0.14, 0xf4fbff); b.box(h.x + sg * (h.w / 2), y + 0.17, h.z, 0.14, 0.05, h.l, 0xf4fbff); }
  }
  (c.obstacles ??= []).push({ x0: side - cw * 0.45, x1: side + cw * 0.65, z0: z - cl * 0.55 - (lvl === 3 ? 0.4 * s : 0), z1: z + cl * 0.55 });
  if (lvl >= 6) { for (const dz of [-0.5, 0.5]) { b.layer('glow').cyl(side + cw * 0.1, y + ch, z + dz * s, 0.18 * s, 0.18 * s, 0.7 * s, 0x7de8ff, 8).layer('main'); b.cyl(side + cw * 0.1, y + ch + 0.7 * s, z + dz * s, 0.22 * s, 0.16 * s, 0.1 * s, 0xd0d6da, 8); } c.parts.lights.push({ x: side, y: y + ch + 0.4 * s, z, color: 0x7de8ff, range: 7 }); }
  return true;
}
function holdObstacle(c, lvl) {
  const p = c.lay.holdPos, k = c.k;
  const hw = [0.25, 0.35, 0.35, 0.4 * k, 0.45 * k, 0.5 * k, 0.55 * k][lvl], hl = [0.25, 0.6, 0.65, 0.6 * k, 0.7 * k, 0.8 * k, 0.9 * k][lvl];
  const zc = lvl === 1 || lvl === 2 ? p.z + 0.3 : p.z;
  (c.obstacles ??= []).push({ x0: p.x - hw, x1: p.x + hw, z0: zc - hl, z1: zc + hl });
}

// ---------------------------------------------------------------------------
function lamp(c, x, y, z, r, col = 0xffe9a8, range = 7) {
  c.b.layer('glow').sphere(x, y, z, r, col, 5).layer('main');
  c.parts.lights.push({ x, y, z, color: col, range });
}
const LIGHTS = [
  null,
  (c) => { const p = c.lay.lightPos, b = c.b; b.cyl(p.x, c.deckY, p.z, 0.07, 0.055, 0.1, IRON, 6); b.beam([p.x, c.deckY, p.z], [p.x, p.y + 1.3, p.z], 0.035, WOOD, 4); b.beam([p.x, p.y + 1.3, p.z], [p.x + 0.3, p.y + 1.3, p.z], 0.025, WOOD, 4); b.box(p.x + 0.3, p.y + 0.92, p.z, 0.16, 0.06, 0.16, IRON); b.box(p.x + 0.3, p.y + 1.2, p.z, 0.16, 0.05, 0.16, IRON); lamp(c, p.x + 0.3, p.y + 1.08, p.z, 0.09, 0xffc76a, 9); },
  (c) => {
    LIGHTS[1](c);
    const r = c.lay.roof, b = c.b;
    if (r) { for (let i = 0; i < 5; i++) { const z = r.z - r.l / 2 + (i + 0.5) * r.l / 5; for (const sg of [1, -1]) { b.layer('glow').sphere(r.x + sg * (r.w / 2 + 0.16), r.y - 0.25, z, 0.07, [0xffe9a8, 0xff9a6a, 0xa8f0ff][i % 3], 4).layer('main'); } } c.parts.lights.push({ x: r.x, y: r.y, z: r.z - r.l / 2 - 1, color: 0xffe9a8, range: 9 }); }
    else { const p = c.lay.pole; b.beam([p.x, p.y, p.z], [p.x, p.y + 0.9, p.z], 0.03, 0xc9d2d8, 4); lamp(c, p.x, p.y + 0.95, p.z, 0.1, 0xffe9a8, 9); }
  },
  (c) => { LIGHTS[2](c); spot(c, 0, 0.26); },
  (c) => {
    LIGHTS[2](c);
    const r = c.lay.roof ?? { x: c.lay.pole.x, y: c.lay.pole.y, z: c.lay.pole.z, w: 0.78, l: 0.38 }, b = c.b, k = c.k;
    const y = r.y + 0.75 * k, z = r.z + r.l * 0.2;
    for (const sg of [1, -1]) b.beam([r.x + sg * r.w * 0.4, r.y, z], [r.x + sg * r.w * 0.4, y, z], 0.04 * k, IRON, 4);
    b.box(r.x, y, z, r.w * 0.95, 0.08 * k, 0.1 * k, IRON);
    for (let i = 0; i < 4; i++) { const x = r.x - r.w * 0.36 + i * r.w * 0.24; b.box(x, y + 0.08 * k, z, 0.3 * k, 0.26 * k, 0.2 * k, 0x4a545c); c.b.layer('glow').box(x, y + 0.1 * k, z + 0.11 * k, 0.24 * k, 0.2 * k, 0.03, 0xfff6d0).layer('main'); }
    c.parts.spotAt = { x: r.x, y: y + 0.12 * k, z: z + 0.15 * k, tier: c.up.lights ?? 4 };
    c.parts.lights.push({ x: r.x, y, z: z + 3, color: 0xfff6d0, range: 16, steady: true });
    c.parts.lights.push({ x: r.x, y: 1.6, z: z + 13, color: 0xfff4cc, range: 20, power: 0.95, steady: true });
  },
  (c) => {
    LIGHTS[4](c);
    const b = c.b, k = c.k;
    const p = c.lay.top ?? { x: c.lay.pole.x, y: c.lay.pole.y + 1.55 * k, z: c.lay.pole.z };
    if (!c.lay.top) b.beam([p.x, c.lay.pole.y, p.z], [p.x, p.y - 0.85 * k, p.z], 0.045 * k, IRON, 5);
    b.cyl(p.x, p.y - 0.9 * k, p.z, 0.2 * k, 0.2 * k, 0.12 * k, BRASS, 8);
    b.layer('glow').cyl(p.x, p.y - 0.78 * k, p.z, 0.16 * k, 0.16 * k, 0.5 * k, 0xbfe9ff, 8).layer('main');
    b.cyl(p.x, p.y - 0.28 * k, p.z, 0.22 * k, 0.05, 0.16 * k, BRASS, 8);
    c.parts.lights.push({ x: p.x, y: p.y, z: p.z, color: 0xbfe9ff, range: 24, steady: true });
  },
];
function spot(c, dx, r) {
  const rf = c.lay.roof ?? { x: c.lay.pole.x, y: c.lay.pole.y, z: c.lay.pole.z, w: 0.6, l: 0.6 }, b = c.b, k = c.k;
  const x = rf.x + dx - rf.w * 0.3, z = rf.z + rf.l * 0.35;
  b.beam([x, rf.y, z], [x, rf.y + 0.3 * k, z], 0.04 * k, IRON, 4);
  b.push().move(x, rf.y + 0.42 * k, z).rotX(Math.PI / 2 - 0.35);
  b.cyl(0, -0.14 * k, 0, r * 0.7 * k, r * k, 0.3 * k, 0x4a545c, 7);
  b.layer('glow').cyl(0, 0.16 * k, 0, r * 0.85 * k, r * 0.85 * k, 0.03, 0xfff6d0, 7).layer('main');
  b.pop();
  c.parts.spotAt = { x, y: rf.y + 0.42 * k, z: z + 0.18 * k, tier: c.up.lights ?? 3 };
  c.parts.lights.push({ x, y: rf.y + 0.4 * k, z: z + 2.5, color: 0xfff6d0, range: 13, steady: true });
  c.parts.lights.push({ x, y: 1.4, z: z + 10.5, color: 0xfff2c2, range: 16, power: 0.85, steady: true });
}

// ---------------------------------------------------------------------------
const SONAR = [
  null,
  (c) => { const p = c.lay.sonarPos, b = c.b; b.push().move(p.x, p.y + 0.16, p.z).rotZ(Math.PI / 2); b.cyl(0, -0.1, 0, 0.14, 0.14, 0.2, 0xd9c79a, 7); b.cyl(0, -0.13, 0, 0.19, 0.19, 0.03, WOOD, 7); b.cyl(0, 0.1, 0, 0.19, 0.19, 0.03, WOOD, 7); b.pop(); b.box(p.x, p.y, p.z, 0.1, 0.08, 0.26, WOOD); b.sphere(p.x + 0.12, p.y - 0.15, p.z, 0.07, 0x7d8891, 4); },
  (c) => { const p = c.lay.sonarPos, b = c.b; b.box(p.x, p.y, p.z, 0.08, 0.22, 0.08, IRON); b.box(p.x, p.y + 0.22, p.z, 0.4, 0.3, 0.12, 0x2a2a2e); b.layer('glow').box(p.x, p.y + 0.26, p.z - 0.065, 0.32, 0.22, 0.01, 0x6affb0).layer('main'); const s = c.lay.stern; b.beam([s.x + 0.4, c.ship.free, s.z + 0.1], [s.x + 0.4, -0.3, s.z - 0.1], 0.03, 0xc9d2d8, 4); },
  (c) => { SONAR[2](c); const r = roofSpot(c, -0.25, -0.2), b = c.b, k = c.kk ?? c.k; b.cyl(r.x, r.y, r.z, 0.3 * k, 0.26 * k, 0.16 * k, 0xcfd6da, 8); b.sphere(r.x, r.y + 0.16 * k, r.z, 0.3 * k, 0xf5f7f8, 7, 0.26 * k, 0.3 * k); },
  (c) => { SONAR[3](c); const r = roofSpot(c, 0.25, 0.1), b = c.b, k = c.kk ?? c.k; b.cyl(r.x, r.y, r.z, 0.09 * k, 0.07 * k, 0.9 * k, 0xe8e4d8, 6); b.box(r.x, r.y + 0.45 * k, r.z, 0.5 * k, 0.05, 0.05, 0xe8e4d8); c.parts.radarAt = { x: r.x, y: r.y + 0.92 * k, z: r.z }; },
  (c) => {
    SONAR[4](c); const b = c.b, k = c.kk ?? c.k, r = roofSpot(c, 0, -0.38);
    b.cyl(r.x, r.y, r.z, 0.1 * k, 0.1 * k, 0.5 * k, 0xcfd6da, 6);
    b.push().move(r.x, r.y + 0.75 * k, r.z).rotX(-0.7); b.cyl(0, -0.1 * k, 0, 0.12 * k, 0.6 * k, 0.26 * k, 0xf5f7f8, 9, { noTop: true }); b.beam([0, -0.1 * k, 0], [0, 0.4 * k, 0], 0.025, IRON, 4); b.pop();
    for (const dx of [-0.42, 0.42]) { const q = roofSpot(c, dx, 0.36); b.beam([q.x, q.y, q.z], [q.x, q.y + 1.5 * k, q.z], 0.02, 0x2a2a2e, 3); b.layer('glow').sphere(q.x, q.y + 1.5 * k, q.z, 0.06 * k, 0xff5a5a, 4).layer('main'); }
  },
];
function roofSpot(c, fx, fz) {
  const r = c.lay.roof;
  if (r) return { x: r.x + r.w * fx, y: r.y, z: r.z + r.l * fz };
  const p = c.lay.pole;
  return { x: p.x + fx * 0.6, y: p.y, z: p.z + fz * 0.6 };
}

// ---------------------------------------------------------------------------
export function addUpgradeModels(c) {
  const up = c.up;
  ARMOR[up.armor ?? 0]?.(c);
  KEEL[up.keel ?? 0]?.(c);
  ENGINE[up.engine ?? 0]?.(c);
  NETGEAR[up.net ?? 0]?.(c);
  if (!holdBig(c, up.hold ?? 0)) { HOLD[up.hold ?? 0]?.(c); holdObstacle(c, up.hold ?? 0); }
  LIGHTS[up.lights ?? 0]?.(c);
  SONAR[up.sonar ?? 0]?.(c);
  // rod holder tube
  const rp = c.lay.rodPos;
  c.b.cyl(rp.x + 0.25 * rp.side, c.deckY, rp.z - 0.9, 0.06, 0.06, 0.3, 0x5a646c, 5);
  tackleBox(c, up.lure ?? 0, up.line ?? 0);
}

// Phase F: the bait and line you have bought sit in a tackle box by the rod holder. It grows with the lures:
// a tin, a wooden box, a two-tray box, then a lit cabinet, and the lid shows the colour of your best lure
// and a spool of your line on top.
function tackleBox(c, lure, line) {
  const rp = c.lay.rodPos, st = c.lay.stern, b = c.b, y = c.deckY;
  const x = st ? st.x - rp.side * c.ship.B * 0.28 : rp.x + 0.25 * rp.side, z = st ? st.z + 0.7 * c.k : rp.z - 0.35;
  const lc = UPGRADE_BY_ID.lure.tiers[lure]?.col ?? 0xd9777a, sc = UPGRADE_BY_ID.line.tiers[line]?.col ?? 0xdff3ff;
  const sz = [0.26, 0.3, 0.36, 0.42, 0.48, 0.54, 0.6, 0.66, 0.72][Math.min(8, lure)] * c.k;
  const body = lure < 2 ? 0x8c9aa3 : lure < 4 ? 0x9a6b42 : lure < 6 ? 0x2f6f8f : 0x2a2a32;
  b.box(x, y, z, sz * 1.4, sz * 0.55, sz, body);
  b.box(x, y + sz * 0.55, z, sz * 1.44, sz * 0.08, sz * 1.04, shade(body, 0.8));
  if (lure >= 2) b.box(x + sz * 0.3, y + sz * 0.63, z, sz * 0.5, sz * 0.12, sz * 0.6, lc);        // the best lure on the lid
  if (lure >= 6) b.layer('glow').box(x - sz * 0.3, y + sz * 0.63, z, sz * 0.3, sz * 0.1, sz * 0.3, lc).layer('main');
  b.push().move(x - sz * 0.35, y + sz * 0.7, z).rotZ(Math.PI / 2); b.cyl(0, -sz * 0.12, 0, sz * 0.18, sz * 0.18, sz * 0.24, sc, 8); b.pop();   // spool of line
}

// Open hoop with a woven basket. The handle pivots independently so it
// reaches the angler's free hand on both high decks and low quays.
export function buildLandingNet() {
  const b = new Builder(), pole = new Builder();
  const knot = (i, row) => {
    const angle = Math.PI * (i + row * 0.5) / 8;
    const radius = [1, 0.94, 0.76, 0.49, 0.12][row];
    return [Math.sin(angle) * radius, -0.18 * row, Math.cos(angle) * radius];
  };
  for (let i = 0; i < 16; i++) {
    b.beam(knot(i, 0), knot(i + 1, 0), 0.048, i % 4 ? 0x81452b : BRASS, 6);
    for (let row = 0; row < 4; row++) {
      b.beam(knot(i, row), knot(i, row + 1), 0.012, 0x70c3bc, 3);
      b.beam(knot(i, row), knot(i - 1, row + 1), 0.012, 0x328c91, 3);
    }
  }
  pole.cyl(0, 0, 0, 0.046, 0.041, 1, 0xc37a39, 6);
  pole.cyl(0, 0, 0, 0.061, 0.061, 0.13, RUBBER, 6);
  pole.cyl(0, 0.89, 0, 0.059, 0.059, 0.11, BRASS, 6);
  const group = new THREE.Group(), hoop = b.mesh(), handle = pole.mesh();
  group.add(hoop, handle);
  group.visible = false;
  return { group, hoop, handle };
}

// A fishing rod pointing along +Y from the grip at the origin. Tip is at userData.tip.
export function buildRod(tier, lineTier = 0) {
  const t = UPGRADE_BY_ID.rod.tiers[tier];
  const len = 1.9 + tier * 0.14;
  const b = new Builder();
  const col = t.col;
  b.cyl(0, -0.25, 0, 0.065, 0.065, 0.45, tier < 2 ? shade(col, 0.8) : 0x2a2a2e, 5); // grip
  // Split the shaft so it can bend along its length without moving the grip.
  for (let i = 0; i < 7; i++) {
    b.cyl(0, 0.2 + len * i / 7, 0, lerp(0.058, 0.04, i / 7), lerp(0.058, 0.04, (i + 1) / 7),
      len / 7, col, 5, { noTop: i < 6, noBottom: i > 0 });
  }
  if (tier >= 1) { // reel
    const rc = [0, 0x8c6a3c, 0xb0b8c0, 0xc0392b, 0xe8c15a, 0x2471a3, 0xf1c40f, 0x9fe3f5, 0x7d3cff, 0xffd76a][tier];
    b.push().move(0.07, 0.22, 0).rotZ(Math.PI / 2); b.cyl(0, -0.04, 0, 0.07 + tier * 0.004, 0.07 + tier * 0.004, 0.08, rc, 7); b.pop();
    b.box(0.13, 0.2, 0, 0.03, 0.04, 0.1, IRON);
  }
  const guides = Math.min(6, 1 + Math.floor(tier / 1.5));
  for (let i = 1; i <= guides; i++) b.box(0.05, 0.2 + (len * i) / (guides + 0.3), 0, 0.06, 0.06, 0.06, tier >= 6 ? 0xfff2b0 : 0xb0b8c0);
  if (tier >= 4) b.cyl(0, 0.2 + len * 0.35, 0, 0.03, 0.028, 0.1, BRASS, 5);
  if (tier >= 6) b.layer('glow').cyl(0, 0.2 + len * 0.6, 0, 0.062, 0.05, len * 0.38, tier === 9 ? 0xfff2b0 : tier === 8 ? 0xb56bff : tier === 7 ? 0xaef6ff : 0xffe14d, 4).layer('main');
  const g = b.build({ castShadow: true });
  g.userData.tip = new THREE.Vector3(0, 0.2 + len, 0);
  g.userData.len = len;
  return g;
}

// Only the rod in hand needs a flex target. Bend every layer (including the
// guides) along the same arc and move the line attachment with its tip.
export function bendRod(rod, load) {
  const { len, tip } = rod.userData;
  const drop = len * 0.48, shorten = len * 0.17;
  for (const mesh of rod.children) {
    if (!mesh.morphTargetInfluences) {
      if (!load) continue;
      const geo = mesh.geometry, bent = geo.attributes.position.clone();
      for (let i = 0; i < bent.count; i++) {
        const t = Math.max(0, (bent.getY(i) - 0.2) / len);
        bent.setY(i, bent.getY(i) - shorten * t ** 3);
        bent.setZ(i, bent.getZ(i) + drop * t ** 2);
      }
      geo.morphAttributes.position = [bent];
      mesh.updateMorphTargets();
    }
    mesh.morphTargetInfluences[0] = load;
  }
  tip.set(0, 0.2 + len - shorten * load, drop * load);
}

// Swivelling harpoon weapon; +Z is the firing direction. userData.muzzle = tip.
export function buildHarpoonGun(tier, k = 1) {
  const b = new Builder();
  const s = 0.8 + 0.2 * k;
  b.scale(s);
  const bolt = (x, y, col = 0xd0d6da, head = 0xb0b8c0, L = 1.6) => {
    b.push().move(x, y, 0).rotX(Math.PI / 2);
    b.cyl(0, -0.2, 0, 0.03, 0.03, L, col, 4);
    b.cyl(0, L - 0.2, 0, 0.09, 0, 0.3, head, 4);
    b.pop();
  };
  let muzzle = 1.6, h = 0.9;
  if (tier === 1) { // spear in a rack
    h = 0.55;
    b.with(SURF.WOOD, () => { for (const z of [-0.3, 0.5]) { b.box(0, 0, z, 0.08, 0.5, 0.08, WOOD); b.box(0, 0.5, z, 0.3, 0.06, 0.06, WOOD); } });
    bolt(0, 0.6, WOOD, 0xb0b8c0, 1.8);
    b.cyl(-0.3, 0, -0.1, 0.2, 0.2, 0.08, 0xd9c79a, 8);
  } else if (tier === 2) { // crossbow
    b.with(SURF.WOOD, () => {
      b.cyl(0, 0, 0, 0.1, 0.07, 0.8, WOOD, 6);
      b.box(0, 0.8, 0.1, 0.14, 0.12, 1.1, 0x6e4a2e);
    });
    b.beam([-0.6, 0.88, 0.45], [0.6, 0.88, 0.45], 0.035, 0x8c6a3c, 4);
    b.beam([-0.6, 0.88, 0.45], [0, 0.9, -0.2], 0.012, 0xe8e2cf, 3); b.beam([0.6, 0.88, 0.45], [0, 0.9, -0.2], 0.012, 0xe8e2cf, 3);
    bolt(0, 0.95);
  } else if (tier === 3) { // deck gun
    b.cyl(0, 0, 0, 0.26, 0.16, 0.7, IRON, 7);
    b.box(0, 0.7, 0, 0.3, 0.3, 0.6, 0x4a545c);
    b.push().move(0, 0.85, 0.2).rotX(Math.PI / 2); b.cyl(0, 0, 0, 0.11, 0.09, 1.0, 0x5a646c, 7); b.pop();
    b.box(0, 0.74, -0.45, 0.4, 0.06, 0.06, WOOD);
    bolt(0, 0.85, 0xd0d6da, 0xb0b8c0, 1.7); muzzle = 1.7;
  } else if (tier === 4) { // pneumatic
    b.cyl(0, 0, 0, 0.3, 0.2, 0.75, 0x4a545c, 8);
    b.box(0, 0.75, 0, 0.4, 0.34, 0.8, 0xd9822b);
    b.push().move(0, 0.92, 0.3).rotX(Math.PI / 2); b.cyl(0, 0, 0, 0.13, 0.11, 1.2, 0xb0b8c0, 8); b.pop();
    b.push().move(0.3, 0.9, -0.5).rotX(Math.PI / 2); b.cyl(0, 0, 0, 0.14, 0.14, 0.8, 0x2f7fb8, 7); b.pop();
    bolt(0, 0.92, 0xd0d6da, 0xe8e4d8, 1.9); muzzle = 1.9;
  } else if (tier === 5) { // twin launcher
    b.cyl(0, 0, 0, 0.34, 0.24, 0.8, 0x4a545c, 8);
    b.box(0, 0.8, 0, 0.7, 0.36, 0.9, 0x2c3e50);
    for (const x of [-0.2, 0.2]) { b.push().move(x, 0.98, 0.3).rotX(Math.PI / 2); b.cyl(0, 0, 0, 0.12, 0.1, 1.2, 0x8f9aa3, 7); b.pop(); bolt(x, 0.98, 0xd0d6da, 0xc0392b, 1.9); }
    b.box(0, 1.16, -0.1, 0.5, 0.3, 0.05, 0x8f9aa3); muzzle = 1.9;
  } else if (tier === 6) { // tesla lance
    b.cyl(0, 0, 0, 0.36, 0.26, 0.8, 0x2c3e50, 8);
    b.box(0, 0.8, 0, 0.46, 0.4, 1.0, 0x34495e);
    b.push().move(0, 1.0, 0.3).rotX(Math.PI / 2);
    b.cyl(0, 0, 0, 0.08, 0.06, 1.7, 0xd0d6da, 6);
    for (let i = 0; i < 5; i++) b.cyl(0, 0.2 + i * 0.26, 0, 0.17, 0.17, 0.07, 0xb87333, 8);
    b.layer('glow').sphere(0, 1.8, 0, 0.13, 0x7de8ff, 6).layer('main');
    b.pop();
    for (const x of [-0.3, 0.3]) b.layer('glow').cyl(x, 0.9, -0.3, 0.07, 0.07, 0.5, 0x7de8ff, 5).layer('main');
    muzzle = 2.1;
  } else { // leviathan piercer
    b.cyl(0, 0, 0, 0.46, 0.34, 0.9, 0x23232d, 8);
    b.cyl(0, 0.9, 0, 0.5, 0.5, 0.1, 0xd9a93a, 8);
    b.box(0, 1.0, 0, 0.6, 0.5, 1.3, 0x34343f);
    b.beam([-1.2, 1.3, 0.5], [1.2, 1.3, 0.5], 0.06, 0xd9a93a, 5);
    b.beam([-1.2, 1.3, 0.5], [0, 1.3, -0.5], 0.015, 0xe8e2cf, 3); b.beam([1.2, 1.3, 0.5], [0, 1.3, -0.5], 0.015, 0xe8e2cf, 3);
    b.push().move(0, 1.3, 0.2).rotX(Math.PI / 2); b.cyl(0, 0, 0, 0.16, 0.12, 1.5, 0x4a4a58, 8); b.cyl(0, 1.4, 0, 0.2, 0, 0.7, 0xd9a93a, 5); b.pop();
    b.layer('glow').box(0, 1.52, 0, 0.3, 0.05, 0.9, 0xffd76a).layer('main');
    muzzle = 2.4; h = 1.3;
  }
  const g = b.build();
  g.userData.muzzle = new THREE.Vector3(0, h * s, muzzle * s);
  return g;
}
