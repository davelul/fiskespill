// Procedural ships. A hull is lofted from the parameters in data/ships.js,
// each ship gets its own superstructure, and every upgrade tier bolts its own
// model onto mount points (see boatparts.js).
//
// Local frame: +Z forward (bow), +Y up, y = 0 at the waterline.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { shade, mixHex, lerp, smooth, clamp } from '../util.js';
import { cutterHouse, cutterRails, cutterNet, cutterRig } from './cutter.js';
import { addUpgradeModels, buildRod, buildHarpoonGun } from './boatparts.js';

const N_ST = 14;

// What each ship is made of: surface types (see SURF in render/builder.js) for
// the hull shell, the main deck, the house walls and the house roofs / upper decks.
// `wood` ships also get timber grain on rails, masts and deck furniture.
// Never use the world-mapped ground types here: a boat moves.
const { HULL, PLANK_H, PLANK_V, METAL, PLATE, WOOD } = SURF;
const SKIN = {
  dinghy:     { wood: true, hull: PLANK_H, deck: PLANK_V },
  skiff:      { wood: true, hull: HULL, deck: PLANK_V },
  cutter:     { wood: true, hull: HULL, deck: PLANK_V, wall: PLANK_V },
  trawler:    { wood: true, hull: HULL, deck: PLANK_V, wall: PLANK_V },
  longliner:  { hull: METAL, hullS: 1.25, deck: METAL, deckS: 1.4, wall: METAL, roof: METAL },
  seiner:     { hull: METAL, hullS: 1.4, deck: METAL, deckS: 1.5, wall: METAL, wallS: 1.2, roof: METAL, roofS: 1.2 },
  icebreaker: { hull: METAL, hullS: 1.6, deck: METAL, deckS: 1.6, wall: METAL, wallS: 1.3, roof: METAL, roofS: 1.3 },
  explorer:   { hull: PLATE, hullS: 1.7, deck: METAL, deckS: 1.8, wall: PLATE, wallS: 1.5, roof: PLATE, roofS: 1.5 }, // kept spotless
  bane:       { hull: METAL, hullS: 1.8, deck: PLANK_V, deckS: 1.5, wall: METAL, wallS: 1.4, roof: METAL, roofS: 1.5 }, // dark timber deck over black iron
};
const skinOf = (s) => SKIN[s.id] ?? {};

export function hullStations(s) {
  const st = [];
  for (let i = 0; i <= N_ST; i++) {
    const t = i / N_ST;
    let f = t < 0.38 ? lerp(s.sternW, 1, smooth(t / 0.38)) : 1 - Math.pow((t - 0.38) / 0.62, s.bowPow);
    f = Math.max(f, 0.02);
    st.push({
      t,
      z: -s.L / 2 + s.L * t,
      hb: (s.B / 2) * f,
      sheer: s.free * (1 + s.bowRise * Math.pow(t, 2.4) + s.sternRise * Math.pow(1 - t, 3)),
      keel: -s.draft * (1 - 0.8 * Math.pow(t, 4)) * (t < 0.14 ? lerp(0.5, 1, t / 0.14) : 1),
      rake: s.rake * Math.pow(t, 3),
    });
  }
  return st;
}

function stationAt(st, t) {
  const f = clamp(t, 0, 1) * N_ST;
  const i = Math.min(N_ST - 1, Math.floor(f)), k = f - i;
  const a = st[i], b = st[i + 1];
  return { t, z: lerp(a.z, b.z, k), hb: lerp(a.hb, b.hb, k), sheer: lerp(a.sheer, b.sheer, k), keel: lerp(a.keel, b.keel, k), rake: lerp(a.rake, b.rake, k) };
}

// Deck half-width (walkable) at local z.
export function deckHalfWidth(s, st, z) {
  const t = (z + s.L / 2) / s.L;
  if (t < 0 || t > 1) return 0;
  return Math.max(0, stationAt(st, t).hb - 0.16 - s.B * 0.03);
}

// Point on the outer hull skin. v: 0 = waterline chine, 1 = sheer.
function hullPt(st, t, sg, v, out = 0.03) {
  const a = stationAt(st, t);
  return [sg * (lerp(a.hb * 0.96, a.hb, v) + out), lerp(0.1, a.sheer, v), a.z + a.rake * lerp(0.5, 1, v)];
}

function buildHull(b, s, st, deckY) {
  const c = s.col, K = skinOf(s);
  const rail = K.wood ? WOOD : 0;
  const wall = 0.1 + s.B * 0.02;
  const stripeH = Math.max(0.12, s.free * 0.14);
  const sec = (a, sg) => [
    [0, a.keel, a.z],
    [sg * a.hb * 0.68, a.keel * 0.55, a.z + a.rake * 0.15],
    [sg * a.hb * 0.96, 0.1, a.z + a.rake * 0.5],
    [sg * a.hb, a.sheer - stripeH, a.z + a.rake * 0.92],
    [sg * a.hb, a.sheer, a.z + a.rake],
  ];
  const nPl = s.planks || 1;
  for (let i = 0; i < N_ST; i++) {
    b.surf(K.hull, K.hullS);
    for (const sg of [1, -1]) {
      const A = sec(st[i], sg), B = sec(st[i + 1], sg);
      const q = (a0, b0, b1, a1, col) => (sg > 0 ? b.quad(a0, b0, b1, a1, col) : b.quad(b0, a0, a1, b1, col));
      q(A[0], B[0], B[1], A[1], shade(c.bottom, 0.8));
      q(A[1], B[1], B[2], A[2], c.bottom);
      for (let p = 0; p < nPl; p++) {
        const f0 = p / nPl, f1 = (p + 1) / nPl;
        const mix = (P, Q, f) => [lerp(P[0], Q[0], f), lerp(P[1], Q[1], f), lerp(P[2], Q[2], f)];
        const col = s.planks ? shade(c.hull, p % 2 ? 0.9 : 1.04) : c.hull;
        q(mix(A[2], A[3], f0), mix(B[2], B[3], f0), mix(B[2], B[3], f1), mix(A[2], A[3], f1), col);
      }
      q(A[3], B[3], B[4], A[4], c.stripe);
      // bulwark inner face + cap rail
      const ia = Math.max(st[i].hb - wall, 0.01), ib = Math.max(st[i + 1].hb - wall, 0.01);
      const za = st[i].z + st[i].rake * (st[i].hb < wall * 1.5 ? 0.3 : 1), zb = st[i + 1].z + st[i + 1].rake * (st[i + 1].hb < wall * 1.5 ? 0.3 : 1);
      const iA0 = [sg * ia, deckY, st[i].z], iB0 = [sg * ib, deckY, st[i + 1].z];
      const iA1 = [sg * ia, st[i].sheer, za], iB1 = [sg * ib, st[i + 1].sheer, zb];
      q(iB0, iA0, iA1, iB1, shade(c.hull, 0.78));
      b.with(rail, () => q(iA1, A[4], B[4], iB1, c.trim));
    }
    // deck planking
    b.surf(K.deck, K.deckS);
    const ia = Math.max(st[i].hb - wall, 0.01), ib = Math.max(st[i + 1].hb - wall, 0.01);
    const np = Math.max(3, Math.round(s.B / 0.42));
    for (let p = 0; p < np; p++) {
      const f0 = (p / np) * 2 - 1, f1 = ((p + 1) / np) * 2 - 1;
      // steel decks get their variation from the plate pattern; keep the painted strips faint there
      const col = shade(c.deck, K.deck === METAL ? (p % 2 ? 0.98 : 1.01) : p % 2 ? 0.93 : 1.03);
      b.quad([f0 * ia, deckY, st[i].z], [f1 * ia, deckY, st[i].z], [f1 * ib, deckY, st[i + 1].z], [f0 * ib, deckY, st[i + 1].z], col);
    }
  }
  // transom
  b.surf(K.hull, K.hullS);
  const L = sec(st[0], -1), R = sec(st[0], 1);
  for (let k = 0; k < 4; k++) b.quad(L[k], R[k], R[k + 1], L[k + 1], k < 2 ? c.bottom : k === 2 ? shade(c.hull, 0.92) : c.stripe);
  b.quad([-(st[0].hb - wall), deckY, st[0].z + wall], [st[0].hb - wall, deckY, st[0].z + wall], [st[0].hb - wall, st[0].sheer, st[0].z + wall], [-(st[0].hb - wall), st[0].sheer, st[0].z + wall], shade(c.hull, 0.78));
  b.surf(rail);
  b.quad([-st[0].hb, st[0].sheer, st[0].z], [st[0].hb, st[0].sheer, st[0].z], [st[0].hb - wall, st[0].sheer, st[0].z + wall], [-(st[0].hb - wall), st[0].sheer, st[0].z + wall], c.trim);
  // stem post
  const bw = st[N_ST];
  b.beam([0, bw.keel, bw.z], [0, bw.sheer + 0.12, bw.z + bw.rake + 0.03], 0.06 + s.B * 0.012, c.trim, 4);
  b.surf(0);
}

// ---------------------------------------------------------------------------
// Shared detail helpers
// ---------------------------------------------------------------------------
function winBand(b, x, y, z, w, l, h, nx, nz, faces = 'xXzZ') {
  b.layer('window');
  const strip = (n, len, fn) => {
    const cell = len / n, ww = cell * 0.68;
    for (let i = 0; i < n; i++) fn(-len / 2 + cell * (i + 0.5), ww / 2);
  };
  const e = 0.025;
  if (faces.includes('X')) strip(nz, l, (c, hw) => b.quad([x + w / 2 + e, y, z + c - hw], [x + w / 2 + e, y, z + c + hw], [x + w / 2 + e, y + h, z + c + hw], [x + w / 2 + e, y + h, z + c - hw], 0xffffff));
  if (faces.includes('x')) strip(nz, l, (c, hw) => b.quad([x - w / 2 - e, y, z + c - hw], [x - w / 2 - e, y, z + c + hw], [x - w / 2 - e, y + h, z + c + hw], [x - w / 2 - e, y + h, z + c - hw], 0xffffff));
  if (faces.includes('Z')) strip(nx, w, (c, hw) => b.quad([x + c - hw, y, z + l / 2 + e], [x + c + hw, y, z + l / 2 + e], [x + c + hw, y + h, z + l / 2 + e], [x + c - hw, y + h, z + l / 2 + e], 0xffffff));
  if (faces.includes('z')) strip(nx, w, (c, hw) => b.quad([x + c - hw, y, z - l / 2 - e], [x + c + hw, y, z - l / 2 - e], [x + c + hw, y + h, z - l / 2 - e], [x + c - hw, y + h, z - l / 2 - e], 0xffffff));
  b.layer('main');
}

function house(b, o) {
  const ov = o.over ?? 0.14;
  const K = o.skin ?? {};
  b.with(K.wall ?? 0, () => b.box(o.x, o.y, o.z, o.w, o.h, o.l, o.col), K.wallS);
  b.box(o.x, o.y, o.z, o.w + 0.08, 0.14, o.l + 0.08, o.trim);
  winBand(b, o.x, o.y + o.h * (o.winY ?? 0.5), o.z, o.w, o.l, o.h * (o.winH ?? 0.3), o.nx ?? 2, o.nz ?? 3, o.faces);
  b.with(K.roof ?? 0, () => b.box(o.x, o.y + o.h, o.z, o.w + ov * 2, 0.13, o.l + ov * 2, o.roof), K.roofS);
  if (o.door) { // door on the aft face
    b.with(K.wood ? PLANK_V : 0, () => b.box(o.x + (o.doorX ?? 0), o.y + 0.14, o.z - o.l / 2 - 0.03, 0.62, Math.min(1.7, o.h - 0.3), 0.06, o.trim));
    b.box(o.x + (o.doorX ?? 0) + 0.2, o.y + 0.85, o.z - o.l / 2 - 0.07, 0.07, 0.07, 0.05, 0xe8c15a);
  }
  return { x: o.x, y: o.y + o.h + 0.13, z: o.z, w: o.w, l: o.l };
}

function lifeRing(b, x, y, z, ry = 0) {
  b.push().move(x, y, z).rotY(ry);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, a2 = ((i + 1) / 8) * Math.PI * 2;
    b.beam([Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0], [Math.cos(a2) * 0.26, Math.sin(a2) * 0.26, 0], 0.075, i % 2 ? 0xf2f2ee : 0xe8502e, 4);
  }
  b.pop();
}

function wheel(b, x, y, z, col = 0x6e4a2e) {
  b.box(x, y, z, 0.32, 0.85, 0.3, col, { top: 0.75 });
  b.push().move(x, y + 1.0, z - 0.2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    b.beam([Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0], [-Math.cos(a) * 0.3, -Math.sin(a) * 0.3, 0], 0.03, 0x8c6a3c, 4);
  }
  b.cyl(0, 0, -0.03, 0.09, 0.09, 0.06, 0xe8c15a, 6);
  b.pop();
}

function cleat(b, x, y, z) { b.box(x, y, z, 0.1, 0.1, 0.1, 0x3b3f45); b.box(x, y + 0.1, z, 0.1, 0.05, 0.32, 0x3b3f45); }
function crate(b, x, y, z, s = 0.5, col = 0xb5844c) { b.with(PLANK_H, () => { b.box(x, y, z, s, s * 0.8, s, col); b.box(x, y + s * 0.8, z, s * 1.04, 0.04, s * 1.04, shade(col, 0.8)); }); }
function ropeCoil(b, x, y, z, r = 0.2) { b.cyl(x, y, z, r, r, 0.07, 0xd9c79a, 8); b.cyl(x, y + 0.07, z, r * 0.65, r * 0.65, 0.06, 0xc9b684, 8); }
function fender(b, st, t, sg, col = 0x2a2a2e) {
  const p = hullPt(st, t, sg, 0.55, 0.12);
  b.push().move(p[0], p[1], p[2]).rotZ(Math.PI / 2 * 0).rotY(Math.PI / 2);
  b.cyl(0, -0.22, 0, 0.2, 0.2, 0.44, col, 7);
  b.pop();
}
// sf: PLANK_H for a wooden hatch cover (boards athwartships), METAL for a steel one
function hatch(b, x, y, z, w, l, col = 0x5a6670, sf = METAL) {
  b.with(sf, () => {
    b.box(x, y, z, w, 0.16, l, shade(col, 0.85));
    b.box(x, y + 0.16, z, w * 0.92, 0.05, l * 0.92, col);
  });
  b.box(x, y + 0.2, z, w * 0.2, 0.04, 0.08, 0x2a2a2e);
}
// The main hatch is the fish hold. Only its coaming is part of the hull mesh: the cover is a part of its own
// (hatchCover), so it can come off when there is a catch to show.
let HOLD_HATCH = null;
function holdHatch(b, x, y, z, w, l, col = 0x5a6670, sf = METAL) {
  HOLD_HATCH = { x, y, z, w, l, col, sf };
  const t = 0.08, h = 0.16, c2 = shade(col, 0.85);
  b.with(sf, () => {
    for (const sg of [1, -1]) { b.box(x, y, z + sg * (l - t) / 2, w, h, t, c2); b.box(x + sg * (w - t) / 2, y, z, t, h, l - t * 2, c2); }
  });
  b.box(x, y, z, w - t * 2, 0.02, l - t * 2, 0x10171f); // the dark of the hold
}
function hatchCover(hh) {
  const b = new Builder(), { x, y, z, w, l, col, sf } = hh;
  b.with(sf, () => {
    b.box(x, y + 0.02, z, w - 0.16, 0.14, l - 0.16, shade(col, 0.85));
    b.box(x, y + 0.16, z, w * 0.92, 0.05, l * 0.92, col);
  });
  b.box(x, y + 0.2, z, w * 0.2, 0.04, 0.08, 0x2a2a2e);
  const m = b.mesh();
  m.name = 'hatch-cover';
  return m;
}
function mast(b, x, y, z, h, col = 0xe8e4d8, r = 0.09, sf = 0) {
  b.with(sf, () => {
    b.cyl(x, y, z, r * 1.25, r, h, col, 6);
    b.box(x, y + h * 0.72, z, 1.1 * (h / 4), 0.06, 0.06, col);
  });
  b.layer('glow').sphere(x, y + h + 0.08, z, 0.09, 0xfff2b0, 5).layer('main');
  return { x, y: y + h, z };
}
function railing(b, st, t0, t1, h, col = 0xe8e4d8, n = 8) {
  for (const sg of [1, -1]) {
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const a = stationAt(st, lerp(t0, t1, i / n));
      const base = [sg * (a.hb - 0.06), a.sheer, a.z + a.rake];
      const top = [base[0], base[1] + h, base[2]];
      b.beam(base, top, 0.035, col, 4);
      if (prev) { b.beam(prev, top, 0.03, col, 4); b.beam([prev[0], prev[1] - h * 0.5, prev[2]], [top[0], top[1] - h * 0.5, top[2]], 0.022, col, 4); }
      prev = top;
    }
  }
}
function anchor(b, st, s) {
  const p = hullPt(st, 0.9, 1, 0.75, 0.08);
  b.beam(p, [p[0], p[1] - 0.5, p[2]], 0.04, 0x3b3f45, 4);
  b.box(p[0], p[1] - 0.62, p[2], 0.08, 0.12, 0.42, 0x3b3f45);
}

// ---------------------------------------------------------------------------
// Superstructures. Each returns the deck layout used by gameplay + upgrades.
// ---------------------------------------------------------------------------
const STRUCT = {
  dinghy(b, s, st, y) {
    const c = s.col;
    b.surf(WOOD); // thwarts and bow seat
    for (const z of [-0.75, 0.55]) b.box(0, y + 0.2, z, deckW(s, st, z) * 2 + 0.2, 0.07, 0.34, shade(c.deck, 0.82));
    b.box(0, y + 0.22, 1.5, 0.7, 0.06, 0.5, shade(c.deck, 0.82));
    b.surf(0);
    ropeCoil(b, -0.35, y, 1.05, 0.17);
    b.with(WOOD, () => {
      b.box(0.55, y + 0.02, -1.6, 0.5, 0.03, 0.3, 0x7a5a3a); // patch
      b.box(-0.2, y + 0.01, 0.0, 0.3, 0.03, 0.22, 0x8a6a46);
    });
    return {
      obstacles: [], helm: { x: 0, z: -1.25, face: 0 }, roof: null, top: null,
      stack: { x: 0, y: y, z: -1.6 }, bow: { x: 0, y: y + 0.25, z: 1.45 }, stern: { x: 0, y, z: -1.75 },
      holdPos: { x: -0.45, y, z: -0.2 }, rodPos: { x: 0.55, z: 0.1, side: 1 }, lightPos: { x: -0.6, y: s.free, z: -1.7 },
      sonarPos: { x: 0.77, y: stationAt(st, (-1.2 + s.L / 2) / s.L).sheer, z: -1.2 }, pole: { x: 0, y, z: 1.2 }, crew: [], seated: true,
      bucket2: { x: 0.5, z: -0.15 },                     // a second fish bucket across the boat
      floor: [{ x: 0.14, z: 0.98, w: 0.56, l: 0.5 }],   // where the catch lies once the buckets are full
    };
  },

  skiff(b, s, st, y) {
    const c = s.col;
    // centre console with windscreen
    b.box(0, y, -0.2, 0.9, 0.95, 0.6, c.cabin, { top: 0.9 });
    b.box(0, y + 0.95, -0.1, 0.81, 0.5, 0.05, 0x9fd4e8, { shiftZ: -0.15 });
    b.box(0, y + 0.88, -0.44, 0.48, 0.06, 0.14, c.trim);
    b.box(0, y, -1.25, 1.3, 0.42, 0.45, c.stripe); // bench
    b.with(WOOD, () => b.box(0, y + 0.42, -1.25, 1.34, 0.06, 0.49, shade(c.stripe, 0.8)));
    b.with(PLANK_H, () => b.box(0, y, 1.7, 0.9, 0.3, 0.7, shade(c.deck, 0.85))); // bow locker
    cleat(b, 0, y + 0.3, 1.92);
    ropeCoil(b, 0.5, y, 1.0);
    railing(b, st, 0.62, 0.96, 0.4, 0xc9d2d8, 5);
    return {
      obstacles: [{ x0: -0.45, x1: 0.45, z0: -0.46, z1: 0.1 }, { x0: -0.68, x1: 0.68, z0: -1.48, z1: -1.06 }],
      helm: { x: 0, z: -0.75, face: 0 }, roof: null, top: null,
      stack: { x: 0, y, z: -2.2 }, bow: { x: 0, y: y + 0.3, z: 1.75 }, stern: { x: 0, y, z: -2.35 },
      holdPos: { x: -0.65, y, z: 0.7 }, rodPos: { x: 0.75, z: 0.5, side: 1 }, lightPos: { x: -0.85, y: s.free, z: -2.4 },
      sonarPos: { x: 0.3, y: y + 0.95, z: -0.35 }, pole: { x: 0, y: y + 0.95, z: -0.2 }, crew: [{ x: -0.6, z: 1.1, face: -1.57 }],
      floor: [{ x: 0.05, z: 0.62, w: 0.6, l: 0.55 }],
    };
  },

  cutter(b, s, st, y) {
    const c = s.col;
    const r = cutterHouse(b, y, c);
    cutterRails(b, st);
    cutterNet(b, st);
    railing(b, st, 0.69, 0.99, 0.36, 0xffedc9, 5);
    wheel(b, 0, y, -0.39, c.trim);
    lifeRing(b, 0.83, y + 0.63, 0.54, Math.PI / 2);
    lifeRing(b, -0.83, y + 0.63, 0.54, Math.PI / 2);
    const m = mast(b, 0, r.y, 1.04, 2.57, 0xb97338, 0.075, WOOD);
    for (const side of [-1, 1]) {
      b.beam([0, m.y - 0.29, m.z], [side * 0.88, r.y, 1.65], 0.017, 0x453834, 4);
      cleat(b, side * 1.31, st[1].sheer + 0.06, st[1].z);
    }
    const stem = st[N_ST];
    b.beam([0, m.y - 0.15, m.z], [0, stem.sheer + 0.08, stem.z + stem.rake], 0.022, 0x493933, 4);
    holdHatch(b, 0, y, -2.04, 1.08, 0.94, 0xb07543, PLANK_H);
    ropeCoil(b, -0.52, y, 2.78, 0.24);
    b.with(PLANK_H, () => {
      b.box(0, y, 3.6, 0.87, 0.48, 0.58, c.trim);
      b.box(0, y + 0.48, 3.6, 0.92, 0.085, 0.62, c.deck);
    });
    cleat(b, 0, y + 0.565, 3.65);
    anchor(b, st, s);
    return {
      obstacles: [{ x0: -0.75, x1: 0.75, z0: -0.08, z1: 1.5 }, { x0: -0.54, x1: 0.54, z0: -2.51, z1: -1.57 },
        { x0: -0.46, x1: 0.46, z0: 3.29, z1: 3.91 }],
      helm: { x: 0, z: -0.95, face: 0 }, roof: r, top: m,
      stack: { x: -0.7, y: r.y, z: 0.25 }, bow: { x: 0, y, z: 2.9 }, stern: { x: 0, y, z: -4.24 },
      holdPos: { x: 0.98, y, z: -2.25 }, rodPos: { x: 1.15, z: -0.49, side: 1 }, lightPos: { x: -1.1, y: s.free, z: -3.7 },
      sonarPos: { x: 0.5, y: r.y, z: 1.25 }, pole: m,
      crew: [{ x: -1.15, z: -0.67, face: -1.57 }, { x: 0.58, z: 2.36, face: 0.6 }],
    };
  },

  trawler(b, s, st, y) {
    const c = s.col, K = skinOf(s);
    const r1 = house(b, { x: 0, y, z: 2.3, w: 2.6, l: 3.0, h: 2.1, col: c.cabin, roof: c.trim, trim: c.trim, door: true, doorX: -0.6, nx: 3, nz: 3, skin: K });
    const r = house(b, { x: 0, y: r1.y, z: 2.6, w: 2.0, l: 1.9, h: 1.5, col: c.cabin, roof: c.roof, trim: c.roof, nx: 3, nz: 2, winY: 0.35, winH: 0.42, skin: K });
    wheel(b, 0.6, y, 0.45, c.trim);
    lifeRing(b, 1.34, y + 1.1, 2.0, Math.PI / 2); lifeRing(b, -1.34, y + 1.1, 2.0, Math.PI / 2);
    const m = mast(b, 0, r.y, 2.2, 2.6, 0xe8e4d8, 0.09, WOOD);
    const m2 = mast(b, 0, y, -1.2, 4.6, 0xd9822b, 0.11, WOOD);
    b.with(WOOD, () => b.beam([0, y + 2.4, -1.2], [0, y + 3.6, -4.4], 0.07, 0xd9822b, 5));
    b.beam([0, y + 4.5, -1.2], [0, y + 3.6, -4.4], 0.025, 0x2a2a2e, 3);
    holdHatch(b, 0, y, -3.0, 1.9, 1.5);
    crate(b, -1.3, y, -0.2, 0.55); crate(b, -1.25, y, 0.4, 0.45, 0x9a7a4a); crate(b, -1.28, y + 0.44, -0.18, 0.4, 0xc49a5a);
    ropeCoil(b, 0.5, y, 4.6, 0.26); cleat(b, -0.5, y, 5.0);
    anchor(b, st, s);
    for (const t of [0.22, 0.4, 0.58, 0.72]) fender(b, st, t, 1), fender(b, st, t, -1);
    railing(b, st, 0.74, 0.98, 0.45, 0xe8e4d8, 5);
    return {
      obstacles: [{ x0: -1.4, x1: 1.4, z0: 0.7, z1: 3.9 }, { x0: -1.0, x1: 1.0, z0: -3.8, z1: -2.2 }, { x0: -0.25, x1: 0.25, z0: -1.45, z1: -0.95 }, { x0: -1.7, x1: -0.95, z0: -0.55, z1: 0.7 }],
      helm: { x: 0.6, z: -0.05, face: 0 }, roof: r, top: m, aftMast: m2,
      stack: { x: -0.6, y: r1.y, z: 1.2 }, bow: { x: 0, y, z: 4.4 }, stern: { x: 0, y, z: -5.1 },
      holdPos: { x: 1.3, y, z: -1.6 }, rodPos: { x: 1.6, z: -0.6, side: 1 }, lightPos: { x: -1.5, y: s.free, z: -5.3 },
      sonarPos: { x: 0.5, y: r.y, z: 3.0 }, pole: m,
      crew: [{ x: -1.3, z: -1.9, face: -1.57 }, { x: 1.2, z: -4.4, face: 2.6 }, { x: -0.8, z: 4.5, face: -0.5 }],
    };
  },

  longliner(b, s, st, y) {
    const c = s.col, K = skinOf(s);
    // whaleback foredeck
    b.with(K.hull, () => b.box(0, y, 5.9, 3.0, 0.85, 2.6, shade(c.hull, 1.1), { top: 0.8, topColor: c.deck }), K.hullS);
    const r1 = house(b, { x: 0, y, z: -3.6, w: 3.4, l: 4.2, h: 2.2, col: c.cabin, roof: c.trim, trim: c.trim, nx: 3, nz: 4, faces: 'xXZ', skin: K });
    const r = house(b, { x: 0, y: r1.y, z: -3.2, w: 2.8, l: 2.6, h: 1.7, col: c.cabin, roof: c.roof, trim: c.roof, nx: 4, nz: 3, winY: 0.35, winH: 0.42, skin: K });
    wheel(b, -0.8, y, -0.9, c.trim);
    b.box(0.9, y + 0.14, -1.47, 0.62, 1.7, 0.06, c.trim); // door fwd face
    lifeRing(b, 1.74, y + 1.2, -3.0, Math.PI / 2); lifeRing(b, -1.74, y + 1.2, -3.0, Math.PI / 2);
    const m = mast(b, 0, r.y, -3.6, 2.6);
    const m2 = mast(b, 0, y, 3.4, 5.2, 0xe8e4d8, 0.12);
    b.beam([0, y + 2.6, 3.4], [0, y + 3.4, 0.4], 0.07, 0xe8e4d8, 5);
    holdHatch(b, 0, y, 1.6, 2.4, 2.0); hatch(b, 0, y, -6.6, 1.6, 1.1);
    // line hauler drum on starboard rail
    b.cyl(-1.75, y, 0.3, 0.3, 0.3, 0.7, 0xd9822b, 8); b.cyl(-1.75, y + 0.7, 0.3, 0.42, 0.42, 0.08, 0x3b3f45, 8);
    for (let i = 0; i < 4; i++) b.cyl(1.6, y, 2.2 + i * 0.55 - 0.8, 0.22, 0.25, 0.55, [0x2f7fb8, 0xe8502e, 0xf2c14e, 0x2f7fb8][i], 7); // buoy tubs
    anchor(b, st, s);
    railing(b, st, 0.04, 0.3, 0.5, 0xe8e4d8, 5); railing(b, st, 0.72, 0.99, 0.5, 0xe8e4d8, 6);
    b.box(1.2, r1.y, -4.6, 0.9, 0.55, 1.6, 0xe8782e, { top: 0.8 }); // life raft
    return {
      obstacles: [{ x0: -1.8, x1: 1.8, z0: -5.8, z1: -1.4 }, { x0: -1.25, x1: 1.25, z0: 0.55, z1: 2.65 }, { x0: -1.6, x1: 1.6, z0: 4.6, z1: 7.3 }, { x0: -0.3, x1: 0.3, z0: 3.1, z1: 3.7 }, { x0: -2.1, x1: -1.4, z0: -0.1, z1: 0.7 }],
      helm: { x: -0.8, z: -0.35, face: Math.PI }, roof: r, top: m, aftMast: m2,
      stack: { x: -0.8, y: r1.y, z: -5.0 }, bow: { x: 0, y: y + 0.85, z: 6.1 }, stern: { x: 0, y, z: -6.9 },
      holdPos: { x: 1.7, y, z: -0.3 }, rodPos: { x: 2.0, z: 3.4, side: 1 }, lightPos: { x: -1.9, y: s.free, z: -7.2 },
      sonarPos: { x: 0.7, y: r.y, z: -2.6 }, pole: m,
      crew: [{ x: -1.5, z: 2.9, face: -1.57 }, { x: 1.0, z: -0.6, face: 1.2 }, { x: 0.6, z: -6.7, face: 3.14 }, { x: -1.0, z: 3.6, face: 0.3 }],
    };
  },

  seiner(b, s, st, y) {
    const c = s.col, K = skinOf(s);
    b.with(K.hull, () => b.box(0, y, 7.6, 3.8, 0.9, 3.4, shade(c.hull, 1.12), { top: 0.72, topColor: c.deck }), K.hullS);
    const r1 = house(b, { x: 0, y, z: 3.6, w: 4.4, l: 4.6, h: 2.3, col: c.cabin, roof: c.trim, trim: c.trim, door: true, doorX: -1.2, nx: 4, nz: 4, skin: K });
    const r2 = house(b, { x: 0, y: r1.y, z: 3.9, w: 3.8, l: 3.4, h: 2.0, col: c.cabin, roof: c.trim, trim: c.roof, nx: 4, nz: 3, skin: K });
    const r = house(b, { x: 0, y: r2.y, z: 4.3, w: 3.2, l: 2.2, h: 1.6, col: c.cabin, roof: c.roof, trim: c.roof, nx: 5, nz: 3, winY: 0.3, winH: 0.48, skin: K });
    b.box(2.0, r2.y, 4.3, 0.9, 0.12, 1.6, c.trim); b.box(-2.0, r2.y, 4.3, 0.9, 0.12, 1.6, c.trim); // bridge wings
    wheel(b, 1.0, y, 0.7, c.trim);
    lifeRing(b, 2.24, y + 1.2, 3.0, Math.PI / 2); lifeRing(b, -2.24, y + 1.2, 3.0, Math.PI / 2);
    const m = mast(b, 0, r.y, 4.0, 3.2, 0xe8e4d8, 0.12);
    // crane post + jib over the working deck
    const m2 = mast(b, 0, y, -1.6, 6.4, c.stripe, 0.16);
    b.beam([0, y + 3.2, -1.6], [0.2, y + 5.2, -6.6], 0.1, c.stripe, 5);
    b.beam([0, y + 6.3, -1.6], [0.2, y + 5.2, -6.6], 0.03, 0x2a2a2e, 3);
    b.beam([0.2, y + 5.2, -6.6], [0.2, y + 3.9, -6.6], 0.025, 0x2a2a2e, 3); b.box(0.2, y + 3.7, -6.6, 0.22, 0.24, 0.22, 0x3b3f45);
    holdHatch(b, 0, y, -4.2, 2.8, 2.4); hatch(b, -1.6, y, -7.6, 1.3, 1.1);
    b.with(HULL, () => b.box(-1.9, y, -0.4, 1.0, 0.9, 1.6, 0xe8782e, { top: 0.85 })); // workboat / raft
    crate(b, 2.0, y, -0.2, 0.6); crate(b, 2.05, y, 0.5, 0.5, 0x9a7a4a);
    anchor(b, st, s);
    railing(b, st, 0.03, 0.34, 0.55, 0xe8e4d8, 6); railing(b, st, 0.7, 0.99, 0.55, 0xe8e4d8, 7);
    return {
      obstacles: [{ x0: -2.3, x1: 2.3, z0: 1.2, z1: 6.0 }, { x0: -1.5, x1: 1.5, z0: -5.5, z1: -2.9 }, { x0: -2.0, x1: 2.0, z0: 5.9, z1: 9.4 }, { x0: -0.35, x1: 0.35, z0: -1.95, z1: -1.25 }, { x0: -2.5, x1: -1.3, z0: -1.3, z1: 0.5 }],
      helm: { x: 1.0, z: 0.2, face: 0 }, roof: r, top: m, aftMast: m2,
      stack: { x: 0, y: r2.y, z: 2.6 }, bow: { x: 0, y: y + 0.9, z: 7.9 }, stern: { x: 0, y, z: -8.9 },
      holdPos: { x: 2.0, y, z: -2.2 }, rodPos: { x: 2.5, z: -1.2, side: 1 }, lightPos: { x: -2.4, y: s.free, z: -9.3 },
      sonarPos: { x: 0.9, y: r.y, z: 4.6 }, pole: m,
      crew: [{ x: -2.2, z: -3.0, face: -1.57 }, { x: 2.3, z: -6.6, face: 1.57 }, { x: 0.8, z: -8.4, face: 3.14 }, { x: -0.9, z: 8.0, face: -0.4 }, { x: -0.6, z: -0.3, face: 2.4 }],
    };
  },

  icebreaker(b, s, st, y) {
    const c = s.col, K = skinOf(s);
    b.with(K.hull, () => b.box(0, y, 9.2, 5.2, 1.0, 5.0, shade(c.hull, 1.1), { top: 0.7, topColor: c.deck }), K.hullS);
    const r1 = house(b, { x: 0, y, z: 2.6, w: 5.6, l: 7.0, h: 2.4, col: c.cabin, roof: c.trim, trim: c.trim, door: true, doorX: -1.6, nx: 5, nz: 6, skin: K });
    const r2 = house(b, { x: 0, y: r1.y, z: 3.2, w: 5.0, l: 5.2, h: 2.1, col: c.cabin, roof: c.trim, trim: c.hull, nx: 5, nz: 5, skin: K });
    const r3 = house(b, { x: 0, y: r2.y, z: 3.8, w: 4.4, l: 3.6, h: 2.0, col: c.cabin, roof: c.trim, trim: c.hull, nx: 5, nz: 4, skin: K });
    const r = house(b, { x: 0, y: r3.y, z: 4.4, w: 5.4, l: 2.2, h: 1.6, col: c.cabin, roof: c.roof, trim: c.roof, nx: 7, nz: 3, winY: 0.3, winH: 0.5, skin: K });
    wheel(b, 1.4, y, -1.7, c.trim);
    // lifeboats
    for (const sg of [1, -1]) {
      b.with(HULL, () => b.box(sg * 3.0, r1.y + 0.2, 1.2, 0.9, 0.7, 2.4, 0xe8782e, { top: 0.8 }));
      b.beam([sg * 2.6, r1.y, 0.2], [sg * 3.1, r1.y + 1.3, 0.2], 0.05, 0x3b3f45, 4); b.beam([sg * 2.6, r1.y, 2.2], [sg * 3.1, r1.y + 1.3, 2.2], 0.05, 0x3b3f45, 4);
      lifeRing(b, sg * 2.84, y + 1.3, 4.6, Math.PI / 2);
    }
    const m = mast(b, 0, r.y, 4.2, 3.6, 0xe8e4d8, 0.14);
    const m2 = mast(b, 0, y, -5.2, 6.0, c.roof, 0.18);
    b.beam([0, y + 2.8, -5.2], [0, y + 4.8, -10.4], 0.11, c.roof, 5); b.beam([0, y + 5.9, -5.2], [0, y + 4.8, -10.4], 0.03, 0x2a2a2e, 3);
    holdHatch(b, 0, y, -7.6, 3.4, 2.8); hatch(b, 0, y, -3.2, 2.2, 1.6);
    for (let i = 0; i < 3; i++) crate(b, -2.6, y, -3.4 - i * 0.8, 0.7, [0x2f7fb8, 0xb5844c, 0x5a8f4a][i]);
    b.with(METAL, () => { b.cyl(2.6, y, -4.2, 0.5, 0.5, 1.1, 0xd0d6da, 8); b.cyl(2.6, y, -5.4, 0.5, 0.5, 1.1, 0xd0d6da, 8); }, 0.7); // tanks
    anchor(b, st, s);
    railing(b, st, 0.03, 0.4, 0.6, 0xf5f5f0, 8); railing(b, st, 0.68, 0.99, 0.6, 0xf5f5f0, 8);
    return {
      obstacles: [{ x0: -2.9, x1: 2.9, z0: -1.0, z1: 6.2 }, { x0: -1.8, x1: 1.8, z0: -9.1, z1: -6.1 }, { x0: -1.2, x1: 1.2, z0: -4.1, z1: -2.3 }, { x0: -2.7, x1: 2.7, z0: 6.6, z1: 12 }, { x0: -0.4, x1: 0.4, z0: -5.6, z1: -4.8 }, { x0: -3.1, x1: -2.2, z0: -5.6, z1: -2.9 }, { x0: 2.0, x1: 3.2, z0: -6.1, z1: -3.6 }],
      helm: { x: 1.4, z: -2.2, face: 0 }, roof: r, top: m, aftMast: m2,
      stack: { x: 0, y: r2.y, z: 0.9 }, bow: { x: 0, y: y + 1.0, z: 10.0 }, stern: { x: 0, y, z: -11.3 },
      holdPos: { x: -2.4, y, z: -8.0 }, rodPos: { x: 3.2, z: -2.4, side: 1 }, lightPos: { x: -3.0, y: s.free, z: -11.7 },
      sonarPos: { x: 1.6, y: r.y, z: 4.6 }, pole: m,
      crew: [{ x: -2.9, z: -1.8, face: -1.57 }, { x: 2.9, z: -8.0, face: 1.57 }, { x: 1.0, z: -10.6, face: 3.14 }, { x: -1.2, z: 10.2, face: -0.4 }, { x: -0.6, z: -1.8, face: 2.4 }, { x: 2.4, z: -10.2, face: 2.2 }],
    };
  },

  explorer(b, s, st, y) {
    const c = s.col, K = skinOf(s);
    b.with(K.hull, () => b.box(0, y, 11.0, 5.6, 1.1, 6.0, c.cabin, { top: 0.66, topColor: c.deck }), K.hullS);
    const r1 = house(b, { x: 0, y, z: 3.4, w: 6.4, l: 9.0, h: 2.5, col: c.cabin, roof: c.trim, trim: c.roof, door: true, doorX: -1.8, nx: 6, nz: 8, skin: K });
    const r2 = house(b, { x: 0, y: r1.y, z: 4.2, w: 5.6, l: 6.6, h: 2.2, col: c.cabin, roof: c.trim, trim: c.roof, nx: 6, nz: 6, skin: K });
    const r = house(b, { x: 0, y: r2.y, z: 5.4, w: 6.2, l: 3.0, h: 1.9, col: c.cabin, roof: c.roof, trim: c.roof, nx: 8, nz: 3, winY: 0.28, winH: 0.52, skin: K });
    b.box(0, r2.y, 2.2, 3.0, 1.2, 2.4, c.cabin); // lab block
    b.sphere(0, r2.y + 2.0, 2.2, 0.95, 0xf5f7f8, 8); b.cyl(0, r2.y + 1.2, 2.2, 0.5, 0.4, 0.4, 0xcfd6da, 8); // radome
    wheel(b, 1.6, y, -1.9, c.trim);
    const m = mast(b, 0, r.y, 5.6, 3.8, 0xf0f3f5, 0.14);
    // stern A-frame with submersible
    for (const sg of [1, -1]) b.beam([sg * 2.6, y, -12.6], [sg * 1.9, y + 5.0, -13.6], 0.16, c.roof, 5);
    b.beam([-1.9, y + 5.0, -13.6], [1.9, y + 5.0, -13.6], 0.16, c.roof, 5);
    b.sphere(0, y + 1.1, -9.4, 0.95, 0xf2c230, 8, 0.85, 1.7); b.box(0, y, -9.4, 1.4, 0.35, 2.4, 0x3b3f45);
    b.layer('window').sphere(0, y + 1.2, -8.0, 0.5, 0xffffff, 6).layer('main');
    b.cyl(0, y + 1.85, -9.6, 0.25, 0.2, 0.35, 0xf2c230, 6);
    holdHatch(b, 0, y, -5.4, 3.6, 2.6);
    // helipad
    b.cyl(0, r1.y + 0.02, -0.2, 2.3, 2.3, 0.1, 0x3f5560, 12); b.cyl(0, r1.y + 0.13, -0.2, 1.7, 1.7, 0.02, c.roof, 12); b.cyl(0, r1.y + 0.16, -0.2, 1.45, 1.45, 0.02, 0x3f5560, 12);
    b.box(0, r1.y + 0.18, -0.2, 0.25, 0.02, 1.4, 0xf5f5f0); b.box(0, r1.y + 0.19, -0.2, 1.0, 0.02, 0.25, 0xf5f5f0);
    for (const sg of [1, -1]) { b.with(HULL, () => b.box(sg * 3.3, r1.y + 0.2, 4.0, 0.9, 0.7, 2.6, 0xe8782e, { top: 0.8 })); lifeRing(b, sg * 3.24, y + 1.3, 6.4, Math.PI / 2); }
    for (let i = 0; i < 3; i++) crate(b, -2.9, y, -3.0 - i * 0.9, 0.75, [0x19a7a0, 0xf2c230, 0xcfd6da][i]);
    anchor(b, st, s);
    railing(b, st, 0.03, 0.42, 0.6, 0xf5f7f8, 9); railing(b, st, 0.7, 0.99, 0.6, 0xf5f7f8, 8);
    return {
      obstacles: [{ x0: -3.3, x1: 3.3, z0: -1.2, z1: 8.0 }, { x0: -1.9, x1: 1.9, z0: -6.8, z1: -4.0 }, { x0: -2.9, x1: 2.9, z0: 7.9, z1: 14.2 }, { x0: -1.1, x1: 1.1, z0: -10.9, z1: -7.8 }, { x0: -3.4, x1: -2.4, z0: -5.4, z1: -2.5 }],
      helm: { x: 1.6, z: -2.4, face: 0 }, roof: r, top: m,
      stack: { x: 0, y: r2.y, z: -0.2 + 0.0 }, stackOnRoof: { x: 2.0, y: r2.y, z: 2.2 }, bow: { x: 0, y: y + 1.1, z: 11.6 }, stern: { x: 0, y, z: -12.4 },
      holdPos: { x: 2.8, y, z: -5.4 }, rodPos: { x: 3.6, z: -2.6, side: 1 }, lightPos: { x: -3.4, y: s.free, z: -14.2 },
      sonarPos: { x: 2.0, y: r.y, z: 5.6 }, pole: m,
      crew: [{ x: -3.2, z: -2.0, face: -1.57 }, { x: 3.2, z: -8.4, face: 1.57 }, { x: 1.4, z: -12.0, face: 3.14 }, { x: -1.4, z: 12.2, face: -0.4 }, { x: -0.8, z: -2.2, face: 2.4 }, { x: -2.6, z: -11.4, face: 2.6 }, { x: 2.4, z: -3.4, face: 0.9 }],
    };
  },

  bane(b, s, st, y) {
    const c = s.col, K = skinOf(s);
    const gold = c.trim, iron = 0x34343f, dark = 0x1b1b23;
    b.with(K.hull, () => b.box(0, y, 13.0, 6.2, 1.3, 7.6, iron, { top: 0.6, topColor: c.deck }), K.hullS);
    // armoured citadel
    const r1 = house(b, { x: 0, y, z: 3.0, w: 7.4, l: 10.0, h: 2.7, col: c.cabin, roof: dark, trim: gold, door: true, doorX: -2.2, nx: 6, nz: 9, winH: 0.2, skin: K });
    const r2 = house(b, { x: 0, y: r1.y, z: 4.0, w: 6.2, l: 7.0, h: 2.4, col: c.cabin, roof: dark, trim: gold, nx: 6, nz: 6, winH: 0.22, skin: K });
    const r3 = house(b, { x: 0, y: r2.y, z: 5.0, w: 5.0, l: 4.4, h: 2.2, col: c.cabin, roof: dark, trim: gold, nx: 5, nz: 4, winH: 0.24, skin: K });
    const r = house(b, { x: 0, y: r3.y, z: 5.6, w: 6.6, l: 2.4, h: 1.7, col: c.cabin, roof: gold, trim: gold, nx: 8, nz: 3, winY: 0.3, winH: 0.45, skin: { ...K, roof: 0 } });
    wheel(b, 1.9, y, -2.9, 0x4a3a2a);
    // twin funnels with gold bands
    for (const sg of [1, -1]) {
      b.with(METAL, () => b.cyl(sg * 1.5, r2.y, 1.6, 0.75, 0.62, 3.0, iron, 8)); b.cyl(sg * 1.5, r2.y + 2.2, 1.6, 0.68, 0.66, 0.4, gold, 8); b.cyl(sg * 1.5, r2.y + 3.0, 1.6, 0.7, 0.7, 0.14, dark, 8);
    }
    // ram bow + spikes
    const bw = st[N_ST];
    b.push().move(0, 0.5, bw.z + bw.rake * 0.6).rotX(Math.PI / 2 - 0.25); b.cyl(0, 0, 0, 0.55, 0, 3.2, gold, 6); b.pop();
    for (let i = 0; i < 9; i++) for (const sg of [1, -1]) {
      const p = hullPt(st, 0.5 + i * 0.055, sg, 1.0, -0.05);
      b.push().move(p[0], p[1], p[2]).rotZ(-sg * 0.7); b.cyl(0, 0, 0, 0.13, 0, 0.7, gold, 4); b.pop();
    }
    // decorative deck turrets
    for (const z of [-6.4]) for (const sg of [1, -1]) { b.with(METAL, () => b.cyl(sg * 3.0, y, z, 0.8, 0.7, 0.6, iron, 8)); b.sphere(sg * 3.0, y + 0.75, z, 0.6, dark, 7); b.beam([sg * 3.0, y + 0.8, z], [sg * 4.6, y + 1.2, z - 0.6], 0.09, gold, 5); }
    const m = mast(b, 0, r.y, 5.4, 4.6, iron, 0.18);
    b.box(0, r.y + 2.2, 5.4, 3.0, 0.1, 0.1, iron);
    holdHatch(b, 0, y, -7.6, 4.4, 3.4, 0x2a2a32); hatch(b, 0, y, -12.4, 3.0, 2.2, 0x2a2a32);
    for (const sg of [1, -1]) { b.with(HULL, () => b.box(sg * 3.9, r1.y + 0.2, 5.2, 1.0, 0.8, 3.0, 0x5a1f2a, { top: 0.8 })); }
    // banners
    for (const sg of [1, -1]) { b.beam([sg * 3.75, y, -1.9], [sg * 3.75, y + 3.6, -1.9], 0.07, gold, 4); b.with(SURF.CLOTH, () => b.box(sg * 3.75, y + 2.0, -2.5, 0.05, 1.5, 1.1, 0x8c1f2e)); b.box(sg * 3.75, y + 2.55, -2.5, 0.07, 0.4, 0.4, gold); }
    anchor(b, st, s);
    railing(b, st, 0.03, 0.44, 0.6, gold, 10);
    return {
      obstacles: [{ x0: -3.8, x1: 3.8, z0: -2.1, z1: 8.1 }, { x0: -2.3, x1: 2.3, z0: -9.4, z1: -5.8 }, { x0: -1.6, x1: 1.6, z0: -13.6, z1: -11.2 }, { x0: -3.2, x1: 3.2, z0: 9.1, z1: 17 }, { x0: 2.2, x1: 3.9, z0: -7.2, z1: -5.6 }, { x0: -3.9, x1: -2.2, z0: -7.2, z1: -5.6 }],
      helm: { x: 1.9, z: -3.4, face: 0 }, roof: r, top: m,
      stack: { x: 0, y: r1.y, z: -1.2 }, noStack: true, bow: { x: 0, y: y + 1.3, z: 13.4 }, stern: { x: 0, y, z: -15.6 },
      holdPos: { x: -3.2, y, z: -10.0 }, rodPos: { x: 4.3, z: -3.6, side: 1 }, lightPos: { x: -4.0, y: s.free, z: -17.0 },
      sonarPos: { x: 2.2, y: r.y, z: 5.8 }, pole: m,
      crew: [{ x: -3.9, z: -3.4, face: -1.57 }, { x: 3.6, z: -10.4, face: 1.57 }, { x: 1.6, z: -15.0, face: 3.14 }, { x: -1.6, z: 14.4, face: -0.4 }, { x: -1.0, z: -3.2, face: 2.4 }, { x: -3.2, z: -14.2, face: 2.6 }, { x: 3.0, z: -4.4, face: 0.9 }, { x: 0.4, z: -10.4, face: 0.2 }],
    };
  },
};

// A lid over the hull at the height of its rail that draws nothing but still hides what is behind it. It is drawn
// after everything aboard and before the sea, so a wave that stands higher than the deck is not seen inside the
// boat: the hull keeps the water out. Water that tops the rail itself still shows.
const MASK_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
function waterMask(s, st) {
  const wall = (0.1 + s.B * 0.02) * 0.5, pos = [], idx = [];
  for (let i = 0; i <= N_ST; i++) {
    const a = st[i], hw = Math.max(a.hb - wall, 0.005), z = a.z + a.rake + (i === 0 ? wall : 0);
    pos.push(-hw, a.sheer - 0.02, z, hw, a.sheer - 0.02, z);
    if (i < N_ST) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, MASK_MAT);
  m.name = 'water-mask'; m.renderOrder = 1;
  return m;
}

function deckW(s, st, z) { return deckHalfWidth(s, st, z); }

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------
export function buildBoat(ship, up = {}) {
  const b = new Builder();
  const st = hullStations(ship);
  const deckY = ship.free - ship.bulwark;
  buildHull(b, ship, st, deckY);
  HOLD_HATCH = null;
  const lay = STRUCT[ship.id](b, ship, st, deckY);
  lay.hatch = HOLD_HATCH;
  const k = Math.pow(ship.L / 8.6, 0.55); // gear scale
  const ctx = { b, ship, st, deckY, lay, k, kk: Math.max(k, (ship.L / 8.6) * 0.8), up, hullPt: (t, sg, v, out) => hullPt(st, t, sg, v, out), stationAt: (t) => stationAt(st, t), parts: { smoke: [], lights: [] } };
  // Classic maritime port (red, +X) & starboard (green, -X) navigation lanterns on cabin vessels
  if (lay.roof) {
    const rf = lay.roof, ny = rf.y - 0.16, nz = rf.z + rf.l * 0.26;
    for (const [sg, col] of [[1, 0xff4646], [-1, 0x3dff7a]]) {
      const nx = rf.x + sg * (rf.w / 2 + 0.12);
      b.box(nx, ny - 0.04, nz, 0.12, 0.16, 0.14, 0x2a2d32);
      b.layer('glow').sphere(nx + sg * 0.04, ny + 0.03, nz + 0.04, 0.065, col, 5).layer('main');
      ctx.parts.lights.push({ x: nx + sg * 0.35, y: ny + 0.05, z: nz + 0.2, color: col, range: 6.0, power: 0.62, steady: true });
    }
  }
  addUpgradeModels(ctx);

  const group = b.build();
  group.name = 'boat:' + ship.id;
  // Waves are depressed beneath open hulls in water.js VERT so we keep tDepth true to the real deck & fittings.
  const parts = ctx.parts;

  // --- animated parts ---
  if (parts.spotAt) {
    const sp = parts.spotAt, wide = 2.6 + Math.max(0, sp.tier - 3) * 0.9, len = 17 + Math.max(0, sp.tier - 3) * 4.5;
    const sMat = new THREE.ShaderMaterial({
      uniforms: { uOp: { value: 0 }, uCol: { value: new THREE.Color(sp.tier >= 5 ? 0xd4f0ff : 0xfff3c4) } },
      vertexShader: `varying vec2 vUv; varying vec3 vVN;
        void main() { vUv = uv; vVN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `precision highp float;
        uniform float uOp; uniform vec3 uCol; varying vec2 vUv; varying vec3 vVN;
        void main() {
          float edge = pow(abs(normalize(vVN).z), 1.55);
          float along = smoothstep(0.0, 0.08, vUv.y) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.55);
          gl_FragColor = vec4(uCol * (0.9 + 0.55 * (1.0 - vUv.y)), edge * along * uOp);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const sGeo = new THREE.CylinderGeometry(wide, 0.2, len, 14, 1, true);
    sGeo.rotateX(Math.PI / 2); sGeo.translate(0, 0, len / 2 + 0.15);
    const sMesh = new THREE.Mesh(sGeo, sMat);
    sMesh.position.set(sp.x, sp.y, sp.z);
    sMesh.rotation.x = 0.11; // angled gently down onto the water ahead
    sMesh.visible = false;
    sMesh.renderOrder = 3;
    group.add(sMesh);
    parts.searchlight = sMesh;
  }
  if ((up.engine ?? 0) === 0) {
    parts.oars = addOars(group, ship, st, deckY);
    // whoever rows sits on the thwart just forward of the rowlocks, back to the bow, hands on the looms
    const oz = parts.oars[0].position.z;
    lay.helm = { x: 0, z: oz + 0.5, face: Math.PI };
    lay.rowing = true;
  }
  if (parts.radarAt) {
    const rb = new Builder();
    rb.box(0, 0, 0, 1.5 * k, 0.12 * k, 0.22 * k, 0xf2f2ee); rb.box(0, 0.12 * k, 0, 1.5 * k, 0.03, 0.05, 0xe8502e);
    parts.radar = rb.mesh();
    parts.radar.position.set(parts.radarAt.x, parts.radarAt.y, parts.radarAt.z);
    group.add(parts.radar);
  }
  if ((up.harpoon ?? 0) > 0) {
    parts.harpoon = buildHarpoonGun(up.harpoon, k);
    parts.harpoon.position.set(lay.bow.x, lay.bow.y, lay.bow.z);
    group.add(parts.harpoon);
  }
  if (lay.hatch) { parts.hatchCover = hatchCover(lay.hatch); group.add(parts.hatchCover); }
  // rod resting in its holder
  parts.rodRest = buildRod(up.rod ?? 0, up.line ?? 0);
  parts.rodRest.position.set(lay.rodPos.x + 0.25 * lay.rodPos.side, deckY + 0.1, lay.rodPos.z - 0.9);
  parts.rodRest.rotation.set(-0.5, 0, -0.5 * lay.rodPos.side);
  group.add(parts.rodRest);
  // pennant
  const fp = lay.top ?? { x: lay.stern.x, y: ship.free + 1.5, z: lay.stern.z + 0.15 };
  if (!lay.top) {
    const fb = new Builder();
    fb.cyl(fp.x, deckY, fp.z, 0.075, 0.055, 0.12, 0x3b3f45, 6);
    fb.beam([fp.x, deckY, fp.z], [fp.x, fp.y + 0.35, fp.z], 0.03, 0xe8e4d8, 4);
    group.add(fb.mesh());
  }
  parts.flag = makeFlag(0.9 * Math.max(0.8, k), 0.5 * Math.max(0.8, k), ship.col.stripe === 0xf5f5f0 ? ship.col.hull : ship.col.roof, 0xf5f0e0);
  parts.flag.position.set(fp.x, fp.y + 0.05, fp.z);
  group.add(parts.flag);
  if (ship.id === 'cutter') parts.flag.userData.trimSail = cutterRig(group, lay.top, lay.roof.y);

  const deck = {
    y: deckY,
    zMin: -ship.L / 2 + 0.35, zMax: ship.L / 2 - Math.max(0.6, ship.L * 0.09),
    halfWidth: (z) => deckHalfWidth(ship, st, z),
    obstacles: lay.obstacles.concat(ctx.obstacles ?? []),
  };
  deck.inside = (x, z, pad = 0.22) => {
    if (z < deck.zMin || z > deck.zMax) return false;
    if (Math.abs(x) > deck.halfWidth(z) - pad) return false;
    const op = Math.min(pad, 0.14);
    for (const o of deck.obstacles) if (x > o.x0 - op && x < o.x1 + op && z > o.z0 - op && z < o.z1 + op) return false;
    return true;
  };
  return { group, ship, st, deck, lay, parts, k };
}

function addOars(group, ship, st, deckY) {
  const oars = [];
  for (const sg of [1, -1]) {
    const a = stationAt(st, 0.48);
    const pivot = new THREE.Group();
    pivot.position.set(sg * a.hb, a.sheer + 0.04, a.z);
    const ob = new Builder();
    ob.surf(WOOD);
    ob.beam([-sg * 0.7, 0.1, 0], [sg * 1.9, -0.35, 0], 0.035, 0xc9a35a, 5);
    ob.box(sg * 2.05, -0.5, 0, 0.5, 0.2, 0.05, 0xb5844c);
    const m = ob.mesh();
    pivot.add(m);
    pivot.userData.side = sg;
    group.add(pivot);
    oars.push(pivot);
    group.add(new Builder().box(sg * a.hb, a.sheer, a.z, 0.1, 0.12, 0.1, 0x3b3f45).mesh());
  }
  return oars;
}

// One stroke of the oars. ph runs 0..2π: the blades take the water forward (the catch), are pulled aft through
// it, lift out, and swing forward again in the air. `on` fades the stroke in and out; `turn` (+ = to port)
// makes the oar on the inside of the turn do less.
export function strokeOars(oars, ph, on = 1, turn = 0) {
  const sweep = Math.cos(ph), dip = Math.sin(ph);
  for (const o of oars) {
    const sg = o.userData.side, k = on * Math.min(1, Math.max(0.25, 1 - Math.max(0, turn * sg) * 0.75));
    o.rotation.y = -sg * 0.6 * sweep * k;
    o.rotation.z = sg * (0.05 - 0.2 * dip * k);
  }
}

export function makeFlag(w, h, col, col2) {
  const seg = 5;
  const geo = new THREE.PlaneGeometry(w, h, seg, 1);
  geo.translate(w / 2, h / 2, 0);
  const colors = [];
  const c1 = new THREE.Color(col), c2 = new THREE.Color(col2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const c = pos.getY(i) > h * 0.5 ? c1 : c2; colors.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('surf', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 4), 4));
  const m = new THREE.Mesh(geo, MAT.main);
  m.userData.base = pos.array.slice();
  m.userData.w = w;
  m.castShadow = true;
  return m;
}

// wind: world wind angle relative to the flag's parent heading; strength 0..1
export function waveFlag(flag, t, relAngle, strength) {
  const pos = flag.geometry.attributes.position, base = flag.userData.base, w = flag.userData.w;
  for (let i = 0; i < pos.count; i++) {
    const x = base[i * 3];
    const f = x / w;
    pos.setZ(i, Math.sin(t * (5 + strength * 6) - f * 5) * 0.12 * f * (0.4 + strength));
    pos.setY(i, base[i * 3 + 1] - f * f * (1 - strength) * 0.35 * w);
  }
  pos.needsUpdate = true;
  flag.userData.trimSail?.(t, relAngle, strength);
  flag.rotation.y = relAngle - Math.PI / 2;
}

export { hullPt, stationAt, mixHex };
