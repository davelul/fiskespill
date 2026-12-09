// One whole person as a single smooth, skinned mesh. Every part is lofted from shaped
// rings (a cross-section that changes along its length: thigh into knee into calf, chest
// into shoulder, jaw into cheek into crown), so the body reads as one figure and bends at
// the shoulders and hips instead of being a stack of blocks.
//
// Bones (indices): 0 root, 1 body, 2 head, 3 armL, 4 armR, 5 legL, 6 legR.
// Human proportions, about 1.8 m tall and seven heads high: hips at 0.9, shoulders at
// 1.44, the hands reach mid-thigh. Feet at y = 0, facing +Z.

import * as THREE from 'three';
import { shade } from '../util.js';

export const BONES = [
  { name: 'root', p: [0, 0, 0], parent: -1 },
  { name: 'body', p: [0, 0.9, 0], parent: 0 },
  { name: 'head', p: [0, 1.55, 0], parent: 0 },
  { name: 'armL', p: [0.19, 1.44, 0], parent: 0 },
  { name: 'armR', p: [-0.19, 1.44, 0], parent: 0 },
  { name: 'legL', p: [0.095, 0.9, 0], parent: 0 },
  { name: 'legR', p: [-0.095, 0.9, 0], parent: 0 },
];
// where a held item sits below the shoulder (in the hand)
export const HAND_AT = [0, -0.69, 0.04];
const ROOT = 0, BODY = 1, HEAD = 2, ARML = 3, ARMR = 4, LEGL = 5, LEGR = 6;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _c = new THREE.Color();

class Mesher {
  constructor() { this.p = []; this.c = []; this.si = []; this.sw = []; this.idx = []; }
  vert(x, y, z, col, w) {
    this.p.push(x, y, z);
    _c.setHex(col); this.c.push(_c.r, _c.g, _c.b);
    // w: [[bone, weight], ...] (up to 2)
    const a = w[0], b = w[1] ?? [0, 0];
    this.si.push(a[0], b[0], 0, 0); this.sw.push(a[1], b[1], 0, 0);
    return this.p.length / 3 - 1;
  }
  // Loft a tube through rings. Each ring: { c:[x,y,z], a, b, col?, sh? }.
  // axis 'y': ring lies in XZ (a along x, b along z); 'z': ring in XY (a along x, b along y); 'x': ring in YZ (a along z, b along y).
  // sh(θ) shapes the outline (1 = ellipse); colour may also be col(θ, ring).
  loft(rings, { axis = 'y', n = 12, cap0 = true, cap1 = true, col = 0xffffff, w, phase = 0 }) {
    const base = this.p.length / 3;
    rings.forEach((r, k) => {
      for (let i = 0; i < n; i++) {
        const t = phase + (i / n) * Math.PI * 2, ct = Math.cos(t), st = Math.sin(t);
        const s = r.sh ? r.sh(t, ct, st) : 1;
        const u = ct * r.a * s, v = st * r.b * s;
        let x = r.c[0], y = r.c[1], z = r.c[2];
        if (axis === 'y') { x += u; z += v; } else if (axis === 'z') { x += u; y += v; } else { z += u; y += v; }
        const cc = typeof r.col === 'function' ? r.col(t, ct, st) : r.col ?? (typeof col === 'function' ? col(t, ct, st, k) : col);
        this.vert(x, y, z, cc, w(x, y, z));
      }
    });
    const N = rings.length;
    for (let k = 0; k < N - 1; k++) for (let i = 0; i < n; i++) {
      const a = base + k * n + i, b = base + k * n + (i + 1) % n, c = a + n, d = b + n;
      this.idx.push(a, c, b, b, c, d);
    }
    const cap = (k, flip) => {
      const r = rings[k]; let x = r.c[0], y = r.c[1], z = r.c[2];
      const cc = typeof r.col === 'function' ? r.col(-Math.PI / 2, 0, -1) : r.col ?? (typeof col === 'function' ? col(0, 1, 0, k) : col);
      const m = this.vert(x, y, z, cc, w(x, y, z));
      for (let i = 0; i < n; i++) {
        const a = base + k * n + i, b = base + k * n + (i + 1) % n;
        if (flip) this.idx.push(m, a, b); else this.idx.push(m, b, a);
      }
    };
    if (cap0) cap(0, true);
    if (cap1) cap(N - 1, false);
    return this;
  }
  // a rounded lump lofted from rings (eyes, buttons, knots, a nose tip)
  lump(cx, cy, cz, rx, ry, rz, col, w, n = 8, m = 5) {
    const rings = [];
    for (let k = 0; k <= m; k++) {
      const f = -1 + (2 * k) / m, s = Math.sqrt(Math.max(0, 1 - f * f));
      rings.push({ c: [cx, cy + f * ry, cz], a: Math.max(rx * s, 1e-4), b: Math.max(rz * s, 1e-4) });
    }
    return this.loft(rings, { n, col, w: typeof w === 'function' ? w : () => w, cap0: false, cap1: false });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    const nv = this.p.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('surf', new THREE.Float32BufferAttribute(new Float32Array(nv * 4), 4));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const one = (b) => [[b, 1]];
const mix2 = (a, b, k) => (k <= 0.001 ? [[a, 1]] : k >= 0.999 ? [[b, 1]] : [[a, 1 - k], [b, k]]);

export function buildHumanGeometry(o) {
  const M = new Mesher();
  const coat = o.coat, dark = shade(coat, 0.7), light = shade(coat, 1.12), skin = o.skin;
  const shirt = o.shirt ?? 0xe6e0d2;

  // ---- legs: hip, thigh, knee, calf, ankle, then the boot ----
  for (const [sx, bone] of [[1, LEGL], [-1, LEGR]]) {
    const w = (px, y) => mix2(BODY, bone, smooth(1.0, 0.86, y));
    const inner = (t, ct) => 1 - 0.1 * Math.max(0, -ct * sx);              // flatter on the inside of the thigh
    const calf = (t, ct, st) => 1 + 0.12 * Math.max(0, -st);                 // the calf swells at the back
    const L = [
      // y, half width, half depth, x, z, colour, shape
      [1.02, 0.1, 0.11, 0.09, 0, o.pants, inner], [0.92, 0.098, 0.106, 0.095, 0.004, o.pants, inner], [0.8, 0.086, 0.094, 0.094, 0.008, o.pants, inner],
      [0.68, 0.072, 0.08, 0.09, 0.008, o.pants, inner], [0.57, 0.058, 0.064, 0.087, 0.006, o.pants, null], [0.5, 0.055, 0.06, 0.086, 0.01, o.pants, null],
      [0.43, 0.056, 0.06, 0.087, -0.004, o.pants, calf], [0.35, 0.056, 0.06, 0.088, -0.008, o.pants, calf], [0.27, 0.048, 0.052, 0.089, -0.004, o.pants, null],
      [0.23, 0.06, 0.064, 0.09, 0, shade(o.boots, 1.18), null], [0.21, 0.06, 0.064, 0.09, 0, o.boots, null], [0.12, 0.056, 0.06, 0.09, 0, o.boots, null],
      [0.06, 0.058, 0.062, 0.09, 0, o.boots, null],
    ].map(([y, a, b, x, z, col, sh]) => ({ c: [x * sx, y, z], a, b, col, sh }));
    M.loft(L, { n: 12, w, cap0: false });
    const sole = shade(o.boots, 0.6);
    const F = [[-0.07, 0.04, 0.044], [-0.055, 0.056, 0.056], [-0.02, 0.06, 0.06], [0.04, 0.06, 0.052], [0.095, 0.055, 0.04], [0.14, 0.044, 0.03], [0.165, 0.026, 0.02]]
      .map(([z, a, h]) => ({ c: [0.09 * sx, h, z], a, b: h, col: (t, ct, st) => (st < -0.55 ? sole : o.boots) }));   // ring height = centre height: the sole sits on y = 0
    M.loft(F, { axis: 'z', n: 12, w: () => one(bone) });
  }

  // ---- torso: a jacket to the hips, narrow at the waist, full in the chest, sloping shoulders ----
  const fwd = (y) => 0.014 * smooth(1.1, 1.24, y) - 0.012 * smooth(1.34, 1.46, y);
  const sup = (sq) => (t, ct, st) => { const e = 2 / sq; return 1 / Math.pow(Math.pow(Math.abs(ct), e) + Math.pow(Math.abs(st), e), 1 / e) * (st < 0 ? 0.95 : 1); };
  const T = [
    [0.83, 0.192, 0.14, dark, 1.0], [0.86, 0.19, 0.138, dark, 1.0], [0.88, 0.184, 0.132, coat, 1.0], [0.96, 0.17, 0.122, coat, 1.0],
    [1.04, 0.155, 0.108, coat, 1.05], [1.12, 0.164, 0.114, coat, 1.1], [1.2, 0.18, 0.124, coat, 1.15], [1.28, 0.19, 0.126, coat, 1.2],
    [1.35, 0.196, 0.118, coat, 1.35], [1.41, 0.186, 0.106, coat, 1.4], [1.45, 0.15, 0.09, coat, 1.25], [1.475, 0.075, 0.068, light, 1.0],
    [1.49, 0.052, 0.05, skin, 1.0], [1.56, 0.05, 0.05, skin, 1.0],
  ].map(([y, a, b, col, sq]) => ({ c: [0, y, fwd(y)], a, b, col, sh: sup(sq) }));
  M.loft(T, { n: 16, w: (x, y) => mix2(BODY, HEAD, smooth(1.5, 1.56, y)), cap0: false, cap1: false });
  M.loft([{ c: [0, 0.83, 0], a: 0.192, b: 0.14, sh: sup(1) }, { c: [0, 0.85, 0], a: 0.09, b: 0.07 }], { n: 16, col: shade(dark, 0.7), w: () => one(BODY), cap0: false });
  // the shirt showing in the open neck, and the lapels either side of it
  M.loft([{ c: [0, 1.3, 0.128], a: 0.006, b: 0.006 }, { c: [0, 1.38, 0.118], a: 0.04, b: 0.012 }, { c: [0, 1.45, 0.09], a: 0.05, b: 0.014 }], { n: 8, col: shirt, w: () => one(BODY), cap0: false });
  for (const sx of [1, -1]) M.loft([{ c: [sx * 0.012, 1.24, 0.137], a: 0.012, b: 0.008 }, { c: [sx * 0.05, 1.37, 0.124], a: 0.03, b: 0.01 }, { c: [sx * 0.06, 1.46, 0.08], a: 0.03, b: 0.01 }], { n: 8, col: light, w: () => one(BODY) });
  for (const y of [1.0, 1.08, 1.16]) M.lump(0.004, y, 0.114 + (y - 1.04) * 0.12 + fwd(y), 0.011, 0.011, 0.007, 0xd9c48a, one(BODY), 6, 3);
  for (const sx of [1, -1]) M.loft([{ c: [sx * 0.1, 0.95, 0.118], a: 0.045, b: 0.008 }, { c: [sx * 0.1, 0.975, 0.122], a: 0.047, b: 0.01 }], { n: 8, col: dark, w: () => one(BODY) });

  // ---- arms: shoulder cap, upper arm, elbow, forearm, cuff, then a hand with a thumb ----
  for (const [sx, bone] of [[1, ARML], [-1, ARMR]]) {
    const w = (px, y) => mix2(BODY, bone, smooth(1.47, 1.4, y));
    const A = [
      // y, half width, half depth, x out from the pivot, colour
      [1.47, 0.044, 0.05, -0.03, coat], [1.44, 0.054, 0.06, -0.004, coat], [1.39, 0.056, 0.062, 0.01, coat], [1.31, 0.05, 0.056, 0.016, coat],
      [1.22, 0.045, 0.05, 0.018, coat], [1.15, 0.042, 0.046, 0.018, coat], [1.1, 0.044, 0.048, 0.018, coat], [1.0, 0.041, 0.044, 0.017, coat],
      [0.92, 0.036, 0.038, 0.017, coat], [0.9, 0.041, 0.043, 0.017, dark], [0.87, 0.041, 0.043, 0.017, dark], [0.865, 0.028, 0.03, 0.017, skin],
    ].map(([y, a, b, dx, col]) => ({ c: [(0.19 + dx) * sx, y, 0], a, b, col }));
    M.loft(A, { n: 10, w, cap0: false, cap1: false });
    const hx = 0.207 * sx;
    const H = [[0.865, 0.02, 0.03, 0.0], [0.82, 0.024, 0.042, 0.006], [0.78, 0.024, 0.044, 0.012], [0.745, 0.021, 0.038, 0.02], [0.72, 0.016, 0.028, 0.026]]
      .map(([y, a, b, dz]) => ({ c: [hx, y, dz], a, b }));
    M.loft(H, { n: 10, col: skin, w: () => one(bone), cap0: false });
    M.loft([{ c: [hx - 0.016 * sx, 0.83, 0.026], a: 0.012, b: 0.012 }, { c: [hx - 0.02 * sx, 0.8, 0.046], a: 0.01, b: 0.011 }, { c: [hx - 0.02 * sx, 0.785, 0.052], a: 0.007, b: 0.007 }], { n: 6, col: skin, w: () => one(bone) });
  }

  // ---- head: a little egg, seven to the body: chin, jaw, cheeks, brow, crown ----
  const hair = o.hair ?? shade(skin, 0.55);
  const hasHair = !!o.hair || o.hat === 'none';
  const faceSh = (y) => (t, ct, st) => 1 - 0.12 * smooth(1.66, 1.57, y) * Math.max(0, st) * Math.abs(ct) + 0.05 * Math.max(0, -st) * smooth(1.6, 1.7, y);
  const headCol = (y) => (t, ct, st) => {
    if (!hasHair) return skin;
    if (y > 1.735) return hair;
    if (y > 1.6 && st < -0.15) return hair;
    if (y > 1.66 && st < 0.3 && Math.abs(ct) > 0.75) return hair;
    return skin;
  };
  const Hd = [
    [1.545, 0.05, 0.05, 0.01], [1.565, 0.066, 0.07, 0.036], [1.59, 0.084, 0.09, 0.03], [1.625, 0.098, 0.104, 0.02], [1.665, 0.105, 0.114, 0.008],
    [1.705, 0.106, 0.118, -0.002], [1.745, 0.096, 0.11, -0.01], [1.775, 0.068, 0.082, -0.014], [1.792, 0.024, 0.03, -0.016],
  ].map(([y, a, b, dz]) => ({ c: [0, y, dz], a, b, sh: faceSh(y), col: headCol(y) }));
  M.loft(Hd, { n: 16, w: () => one(HEAD), cap0: false });
  // nose: bridge to tip
  M.loft([{ c: [0, 1.672, 0.112], a: 0.012, b: 0.008 }, { c: [0, 1.648, 0.128], a: 0.016, b: 0.014 }, { c: [0, 1.632, 0.138], a: 0.017, b: 0.012 }, { c: [0, 1.626, 0.142], a: 0.008, b: 0.006 }], { axis: 'y', n: 8, col: shade(skin, 0.95), w: () => one(HEAD), cap0: false });
  for (const sx of [1, -1]) {
    M.lump(sx * 0.038, 1.672, 0.104, 0.012, 0.014, 0.006, 0x24242c, one(HEAD), 7, 4);                     // eyes
    M.lump(sx * 0.04, 1.696, 0.106, 0.022, 0.006, 0.008, o.beard || hair, one(HEAD), 7, 3);               // brows
    M.loft([{ c: [sx * 0.102, 1.655, -0.006], a: 0.02, b: 0.03 }, { c: [sx * 0.114, 1.655, -0.012], a: 0.018, b: 0.028 }, { c: [sx * 0.12, 1.655, -0.016], a: 0.01, b: 0.016 }], { axis: 'x', n: 8, col: shade(skin, 0.95), w: () => one(HEAD), cap0: false });
  }
  M.lump(0, 1.6, 0.112, 0.02, 0.004, 0.005, shade(skin, 0.6), one(HEAD), 6, 3);                             // mouth
  if (o.beard) {
    const B = [[1.548, 0.05, 0.05, 0.04], [1.575, 0.08, 0.08, 0.044], [1.61, 0.102, 0.104, 0.03], [1.645, 0.108, 0.11, 0.018]]
      .map(([y, a, b, dz]) => ({ c: [0, y, dz], a, b, sh: (t, ct, st) => (st > -0.2 ? 1 : 0.9) }));
    M.loft(B, { n: 14, col: o.beard, w: () => one(HEAD), cap0: true, cap1: false });
    M.lump(0, 1.617, 0.118, 0.036, 0.009, 0.01, o.beard, one(HEAD), 7, 3);                                  // moustache
  }

  // ---- hats, fitted to the head (brow at about 1.7, half width 0.11) ----
  const hw = () => one(HEAD), h = o.hatCol;
  const shell = (y0, top, a, b, dz, col) => {
    const R = [];
    for (let k = 0; k <= 6; k++) { const f = k / 6, s = Math.sqrt(Math.max(0, 1 - f * f)); R.push({ c: [0, y0 + f * top, dz], a: Math.max(a * s, 0.003), b: Math.max(b * s, 0.003) }); }
    M.loft(R, { n: 16, col, w: hw, cap0: false });
  };
  if (o.hat === 'souwester') {
    const brim = (t, ct, st) => 1 + 0.3 * Math.max(0, -st);                  // long at the back, to shed the rain
    M.loft([{ c: [0, 1.715, -0.012], a: 0.19, b: 0.19, sh: brim }, { c: [0, 1.728, -0.012], a: 0.195, b: 0.195, sh: brim }, { c: [0, 1.738, -0.012], a: 0.122, b: 0.137 }], { n: 16, col: h, w: hw, cap0: true, cap1: false });
    shell(1.73, 0.09, 0.12, 0.135, -0.008, h);
    M.loft([{ c: [0, 1.74, -0.008], a: 0.123, b: 0.138 }, { c: [0, 1.755, -0.008], a: 0.122, b: 0.137 }], { n: 16, col: shade(h, 0.8), w: hw, cap0: false, cap1: false });
  } else if (o.hat === 'beanie') {
    shell(1.69, 0.14, 0.12, 0.135, -0.006, h);
    M.loft([{ c: [0, 1.688, -0.006], a: 0.124, b: 0.139 }, { c: [0, 1.73, -0.006], a: 0.126, b: 0.141 }], { n: 16, col: shade(h, 0.82), w: hw, cap0: false, cap1: false });
    M.lump(0, 1.84, -0.006, 0.032, 0.028, 0.032, 0xf5f5f0, one(HEAD), 8, 5);
  } else if (o.hat === 'bucket') {
    M.loft([{ c: [0, 1.71, -0.008], a: 0.17, b: 0.178 }, { c: [0, 1.72, -0.008], a: 0.17, b: 0.178 }, { c: [0, 1.73, -0.008], a: 0.124, b: 0.138 }], { n: 16, col: h, w: hw, cap0: true, cap1: false });
    M.loft([{ c: [0, 1.725, -0.008], a: 0.122, b: 0.136 }, { c: [0, 1.8, -0.008], a: 0.104, b: 0.112 }, { c: [0, 1.815, -0.008], a: 0.07, b: 0.075 }, { c: [0, 1.82, -0.008], a: 0.01, b: 0.01 }], { n: 16, col: h, w: hw, cap0: false });
    M.loft([{ c: [0, 1.735, -0.008], a: 0.125, b: 0.139 }, { c: [0, 1.752, -0.008], a: 0.121, b: 0.135 }], { n: 16, col: shade(h, 0.75), w: hw, cap0: false, cap1: false });
  } else if (o.hat === 'bandana') {
    shell(1.69, 0.13, 0.118, 0.134, -0.008, h);
    M.lump(0.03, 1.69, -0.128, 0.03, 0.026, 0.022, h, one(HEAD), 7, 4);
    M.loft([{ c: [0.04, 1.675, -0.13], a: 0.016, b: 0.007 }, { c: [0.06, 1.61, -0.14], a: 0.022, b: 0.006 }], { n: 6, col: h, w: hw });
  } else if (o.hat === 'cap') {
    shell(1.695, 0.125, 0.118, 0.134, -0.006, h);
    M.loft([{ c: [0, 1.705, 0.09], a: 0.09, b: 0.006 }, { c: [0, 1.697, 0.15], a: 0.08, b: 0.006 }, { c: [0, 1.694, 0.172], a: 0.045, b: 0.005 }], { axis: 'z', n: 10, col: shade(h, 0.78), w: hw });
  } else if (o.hat === 'captain') {
    M.loft([{ c: [0, 1.695, -0.004], a: 0.121, b: 0.136 }, { c: [0, 1.74, -0.004], a: 0.123, b: 0.138 }], { n: 16, col: 0x22323f, w: hw, cap0: false, cap1: false });
    M.loft([{ c: [0, 1.74, -0.008], a: 0.123, b: 0.138 }, { c: [0, 1.785, -0.014], a: 0.15, b: 0.158 }, { c: [0, 1.795, -0.014], a: 0.136, b: 0.144 }, { c: [0, 1.8, -0.014], a: 0.014, b: 0.014 }], { n: 16, col: h, w: hw, cap0: false });
    M.loft([{ c: [0, 1.705, 0.1], a: 0.085, b: 0.006 }, { c: [0, 1.694, 0.16], a: 0.072, b: 0.006 }], { axis: 'z', n: 10, col: 0x1a2430, w: hw });
    M.lump(0, 1.722, 0.124, 0.02, 0.015, 0.007, 0xe8c15a, one(HEAD), 6, 3);
  } else if (o.hat === 'chef') {
    M.loft([{ c: [0, 1.695, -0.006], a: 0.121, b: 0.136 }, { c: [0, 1.78, -0.006], a: 0.124, b: 0.138 }], { n: 16, col: h, w: hw, cap0: false, cap1: false });
    const puff = (t) => 1 + 0.06 * Math.cos(t * 5);
    M.loft([{ c: [0, 1.775, -0.006], a: 0.12, b: 0.13, sh: puff }, { c: [0, 1.83, -0.006], a: 0.155, b: 0.16, sh: puff }, { c: [0, 1.875, -0.006], a: 0.142, b: 0.146, sh: puff }, { c: [0, 1.895, -0.006], a: 0.07, b: 0.07, sh: puff }], { n: 20, col: h, w: hw, cap0: false });
  }
  return M.geometry();
}

// Bones for one person, laid out as BONES says. Returns { root, list }.
export function buildBones() {
  const list = BONES.map((d) => { const b = new THREE.Bone(); b.name = d.name; return b; });
  BONES.forEach((d, i) => {
    const par = d.parent >= 0 ? BONES[d.parent].p : [0, 0, 0];
    list[i].position.set(d.p[0] - par[0], d.p[1] - par[1], d.p[2] - par[2]);
    if (d.parent >= 0) list[d.parent].add(list[i]);
  });
  return { root: list[0], list };
}
