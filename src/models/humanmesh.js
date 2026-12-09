// One whole person as a single smooth, skinned mesh. Every part is lofted from shaped
// rings (a cross-section that changes along its length: thigh into knee into calf, chest
// into shoulder, jaw into cheek into crown), so the body reads as one figure and bends at
// the shoulders and hips instead of being a stack of blocks.
//
// Bones (indices): 0 root, 1 body, 2 head, 3 armL, 4 armR, 5 legL, 6 legR.
// Pivots match the old blocky figure, so every pose and held item still fits:
// body 0.72, head 1.36, arms (±0.27, 1.3), legs (±0.1, 0.72). Feet at y = 0, facing +Z.

import * as THREE from 'three';
import { shade } from '../util.js';

export const BONES = [
  { name: 'root', p: [0, 0, 0], parent: -1 },
  { name: 'body', p: [0, 0.72, 0], parent: 0 },
  { name: 'head', p: [0, 1.36, 0], parent: 0 },
  { name: 'armL', p: [0.27, 1.3, 0], parent: 0 },
  { name: 'armR', p: [-0.27, 1.3, 0], parent: 0 },
  { name: 'legL', p: [0.1, 0.72, 0], parent: 0 },
  { name: 'legR', p: [-0.1, 0.72, 0], parent: 0 },
];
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
  const coat = o.coat, dark = shade(coat, 0.72), light = shade(coat, 1.12), skin = o.skin;
  const belt = shade(o.pants, 0.55);

  // ---- legs: thigh, knee, calf, ankle, then the boot shaft ----
  for (const [sx, bone] of [[1, LEGL], [-1, LEGR]]) {
    const x = 0.1 * sx;
    const w = (px, y) => mix2(BODY, bone, smooth(0.86, 0.7, y));
    const inner = (t, ct) => 1 - 0.08 * Math.max(0, -ct * sx);           // a touch flatter on the inside of the thigh
    const L = [
      [0.9, 0.105, 0.11, o.pants], [0.78, 0.104, 0.112, o.pants], [0.66, 0.092, 0.1, o.pants], [0.55, 0.08, 0.086, o.pants],
      [0.47, 0.068, 0.074, o.pants], [0.41, 0.07, 0.078, o.pants], [0.33, 0.074, 0.084, o.pants], [0.25, 0.064, 0.07, o.pants],
      [0.22, 0.074, 0.08, shade(o.boots, 1.15)], [0.2, 0.074, 0.08, o.boots], [0.12, 0.068, 0.072, o.boots], [0.06, 0.07, 0.076, o.boots],
    ].map(([y, a, b, col], k) => ({ c: [x + (k > 7 ? 0 : 0.004 * sx), y, k >= 5 && k <= 7 ? -0.008 : 0], a, b, col, sh: inner }));
    M.loft(L, { n: 12, w: (px, y) => w(px, y), cap0: false });
    // the foot: heel to toe along +Z, flat sole
    const sole = shade(o.boots, 0.6);
    const F = [[-0.075, 0.045, 0.05], [-0.06, 0.068, 0.062], [-0.02, 0.074, 0.066], [0.04, 0.074, 0.058], [0.1, 0.068, 0.046], [0.15, 0.055, 0.036], [0.175, 0.03, 0.024]]
      .map(([z, a, h]) => ({ c: [x, h, z], a, b: h, col: (t, ct, st) => (st < -0.55 ? sole : o.boots) }));   // ring height = centre height: the sole sits on y = 0
    M.loft(F, { axis: 'z', n: 12, w: () => one(bone) });
  }

  // ---- torso: coat hem, hips, waist, belt, chest, shoulders, collar ----
  const chestFwd = (y) => 0.012 * smooth(0.95, 1.12, y) - 0.01 * smooth(1.22, 1.36, y);
  const torsoSh = (sq) => (t, ct, st) => {
    // superellipse: sq > 1 squares the outline off a little (shoulders), < 1 rounds it
    const e = 2 / sq; return 1 / Math.pow(Math.pow(Math.abs(ct), e) + Math.pow(Math.abs(st), e), 1 / e) * (st < 0 ? 0.97 : 1);
  };
  const T = [
    [0.6, 0.232, 0.192, dark, 1.0], [0.64, 0.226, 0.186, dark, 1.0], [0.67, 0.214, 0.172, coat, 1.0], [0.76, 0.196, 0.152, coat, 1.05],
    [0.86, 0.182, 0.14, coat, 1.05], [0.9, 0.186, 0.142, belt, 1.05], [0.95, 0.186, 0.142, belt, 1.05], [0.99, 0.186, 0.142, coat, 1.05],
    [1.08, 0.2, 0.152, coat, 1.1], [1.17, 0.214, 0.152, coat, 1.2], [1.25, 0.222, 0.142, coat, 1.35], [1.31, 0.2, 0.12, coat, 1.3],
    [1.36, 0.14, 0.1, light, 1.1], [1.39, 0.09, 0.085, light, 1.0], [1.4, 0.064, 0.062, skin, 1.0], [1.47, 0.06, 0.06, skin, 1.0],
  ].map(([y, a, b, col, sq]) => ({ c: [0, y, chestFwd(y)], a, b, col, sh: torsoSh(sq) }));
  M.loft(T, { n: 16, w: (x, y) => mix2(BODY, HEAD, smooth(1.41, 1.47, y)), cap0: false, cap1: false });
  // hem underside (so you never see into the coat from a low angle)
  M.loft([{ c: [0, 0.6, 0], a: 0.232, b: 0.192, sh: torsoSh(1) }, { c: [0, 0.62, 0], a: 0.1, b: 0.08, sh: torsoSh(1) }], { n: 16, col: shade(dark, 0.7), w: () => one(BODY), cap0: false });
  // buttons down the front, pocket flaps
  for (const y of [1.0, 1.1, 1.2]) M.lump(0, y, 0.152 + chestFwd(y) + 0.004, 0.014, 0.014, 0.008, 0xd9c48a, one(BODY), 6, 3);
  for (const sx of [1, -1]) M.loft([{ c: [sx * 0.1, 0.8, 0.148], a: 0.055, b: 0.008 }, { c: [sx * 0.1, 0.83, 0.152], a: 0.058, b: 0.012 }], { axis: 'y', n: 8, col: dark, w: () => one(BODY) });
  // collar flaps
  for (const sx of [1, -1]) M.loft([{ c: [sx * 0.055, 1.355, 0.085], a: 0.05, b: 0.012 }, { c: [sx * 0.07, 1.4, 0.07], a: 0.045, b: 0.012 }], { n: 8, col: light, w: () => one(BODY) });

  // ---- arms: deltoid, upper arm, elbow, forearm, cuff, then a hand with a thumb ----
  for (const [sx, bone] of [[1, ARML], [-1, ARMR]]) {
    const x = 0.27 * sx;
    const w = (px, y) => mix2(BODY, bone, smooth(1.36, 1.25, y));
    const A = [
      [1.36, 0.06, 0.07, coat, -0.03], [1.31, 0.08, 0.085, coat, -0.005], [1.24, 0.074, 0.08, coat, 0], [1.14, 0.064, 0.068, coat, 0.004],
      [1.05, 0.056, 0.06, coat, 0.004], [0.97, 0.058, 0.062, coat, 0.006], [0.88, 0.052, 0.054, coat, 0.006], [0.84, 0.056, 0.058, dark, 0.006],
      [0.8, 0.056, 0.058, dark, 0.006], [0.79, 0.04, 0.042, skin, 0.006],
    ].map(([y, a, b, col, dx]) => ({ c: [x + dx * sx, y, 0], a, b, col }));
    M.loft(A, { n: 10, w, cap0: false, cap1: false });
    // hand: palm flat to the body, fingers curled a little forward
    const H = [[0.79, 0.026, 0.038, 0.0], [0.75, 0.03, 0.05, 0.006], [0.71, 0.03, 0.052, 0.012], [0.68, 0.027, 0.046, 0.02], [0.655, 0.02, 0.034, 0.026]]
      .map(([y, a, b, dz]) => ({ c: [x + 0.006 * sx, y, dz], a, b }));
    M.loft(H, { n: 10, col: skin, w: () => one(bone), cap0: false });
    M.loft([{ c: [x - 0.02 * sx, 0.76, 0.035], a: 0.016, b: 0.016 }, { c: [x - 0.026 * sx, 0.725, 0.058], a: 0.014, b: 0.014 }, { c: [x - 0.026 * sx, 0.705, 0.064], a: 0.009, b: 0.009 }], { n: 6, col: skin, w: () => one(bone) });
  }

  // ---- head: chin, jaw, cheeks, brow, crown ----
  const hair = o.hair ?? (o.hat === 'none' ? 0x3a2a1e : shade(skin, 0.7));
  const hasHair = !!o.hair || o.hat === 'none';
  const faceSh = (y) => (t, ct, st) => {
    // fuller at the back of the skull, narrower toward the jaw at the front
    const jaw = smooth(1.58, 1.46, y);
    return 1 - 0.1 * jaw * Math.max(0, st) * Math.abs(ct) + 0.04 * Math.max(0, -st) * smooth(1.52, 1.66, y);
  };
  const headCol = (y) => (t, ct, st) => {
    if (!hasHair) return skin;
    if (y > 1.705) return hair;
    if (y > 1.55 && st < -0.15) return hair;                              // back of the head
    if (y > 1.6 && st < 0.25 && Math.abs(ct) > 0.75) return hair;          // over the ears
    return skin;
  };
  const Hd = [
    [1.45, 0.06, 0.06, 0.01], [1.47, 0.088, 0.09, 0.03], [1.5, 0.118, 0.122, 0.028], [1.55, 0.14, 0.142, 0.018], [1.6, 0.152, 0.156, 0.01],
    [1.65, 0.156, 0.162, 0.0], [1.7, 0.148, 0.158, -0.008], [1.745, 0.12, 0.134, -0.014], [1.775, 0.08, 0.09, -0.016], [1.79, 0.03, 0.035, -0.016],
  ].map(([y, a, b, dz]) => ({ c: [0, y, dz], a, b, sh: faceSh(y), col: headCol(y) }));
  M.loft(Hd, { n: 16, w: () => one(HEAD), cap0: false });
  // nose: a little wedge, wider at the base
  M.loft([{ c: [0, 1.585, 0.15], a: 0.022, b: 0.02 }, { c: [0, 1.575, 0.175], a: 0.02, b: 0.018 }, { c: [0, 1.565, 0.188], a: 0.012, b: 0.011 }], { axis: 'z', n: 8, col: shade(skin, 0.94), w: () => one(HEAD), cap0: false });
  // eyes and brows
  for (const sx of [1, -1]) {
    M.lump(sx * 0.055, 1.615, 0.148, 0.017, 0.022, 0.009, 0x24242c, one(HEAD), 7, 4);
    M.lump(sx * 0.058, 1.655, 0.15, 0.03, 0.008, 0.01, o.beard || hair, one(HEAD), 7, 3);
    // ears
    M.loft([{ c: [sx * 0.15, 1.6, -0.005], a: 0.03, b: 0.042 }, { c: [sx * 0.168, 1.6, -0.012], a: 0.026, b: 0.038 }, { c: [sx * 0.175, 1.6, -0.016], a: 0.014, b: 0.024 }], { axis: 'x', n: 8, col: shade(skin, 0.95), w: () => one(HEAD), cap0: false });
  }
  // mouth
  M.lump(0, 1.52, 0.142, 0.026, 0.006, 0.006, shade(skin, 0.62), one(HEAD), 6, 3);
  if (o.beard) {
    const B = [[1.445, 0.07, 0.07, 0.035], [1.48, 0.112, 0.11, 0.04], [1.53, 0.146, 0.14, 0.026], [1.58, 0.156, 0.15, 0.016]]
      .map(([y, a, b, dz]) => ({ c: [0, y, dz], a, b, sh: (t, ct, st) => (st > -0.2 ? 1 : 0.9) }));
    M.loft(B, { n: 14, col: o.beard, w: () => one(HEAD), cap0: true, cap1: false });
    M.lump(0, 1.545, 0.15, 0.05, 0.012, 0.014, o.beard, one(HEAD), 7, 3);   // moustache
  }

  // ---- hats ----
  const hw = () => one(HEAD), h = o.hatCol;
  const shell = (y0, top, a, b, dz, col, sq = 1) => {
    const R = [];
    for (let k = 0; k <= 6; k++) { const f = k / 6, s = Math.sqrt(Math.max(0, 1 - f * f)); R.push({ c: [0, y0 + f * top, dz], a: Math.max(a * s, 0.004), b: Math.max(b * s, 0.004) }); }
    M.loft(R, { n: 16, col, w: hw, cap0: false });
  };
  if (o.hat === 'souwester') {
    // a wide brim that dips at the back, and a low crown
    const brim = (t, ct, st) => 1 + 0.25 * Math.max(0, -st);
    M.loft([{ c: [0, 1.7, -0.02], a: 0.255, b: 0.25, sh: brim }, { c: [0, 1.718, -0.02], a: 0.26, b: 0.255, sh: brim }, { c: [0, 1.73, -0.02], a: 0.17, b: 0.17 }], { n: 16, col: h, w: hw, cap0: true, cap1: false });
    shell(1.72, 0.13, 0.165, 0.172, -0.012, h);
    M.loft([{ c: [0, 1.735, -0.012], a: 0.168, b: 0.175 }, { c: [0, 1.755, -0.012], a: 0.168, b: 0.175 }], { n: 16, col: shade(h, 0.8), w: hw, cap0: false, cap1: false });
  } else if (o.hat === 'beanie') {
    shell(1.66, 0.19, 0.165, 0.172, -0.01, h);
    M.loft([{ c: [0, 1.655, -0.01], a: 0.17, b: 0.178 }, { c: [0, 1.71, -0.01], a: 0.172, b: 0.18 }], { n: 16, col: shade(h, 0.82), w: hw, cap0: false, cap1: false });
    M.lump(0, 1.87, -0.01, 0.045, 0.04, 0.045, 0xf5f5f0, one(HEAD), 8, 5);
  } else if (o.hat === 'bucket') {
    M.loft([{ c: [0, 1.69, -0.01], a: 0.24, b: 0.245 }, { c: [0, 1.705, -0.01], a: 0.24, b: 0.245 }, { c: [0, 1.72, -0.01], a: 0.17, b: 0.175 }], { n: 16, col: h, w: hw, cap0: true, cap1: false });
    M.loft([{ c: [0, 1.715, -0.01], a: 0.168, b: 0.174 }, { c: [0, 1.82, -0.01], a: 0.15, b: 0.155 }, { c: [0, 1.84, -0.01], a: 0.1, b: 0.1 }, { c: [0, 1.845, -0.01], a: 0.02, b: 0.02 }], { n: 16, col: h, w: hw, cap0: false });
    M.loft([{ c: [0, 1.725, -0.01], a: 0.171, b: 0.177 }, { c: [0, 1.75, -0.01], a: 0.165, b: 0.171 }], { n: 16, col: shade(h, 0.75), w: hw, cap0: false, cap1: false });
  } else if (o.hat === 'bandana') {
    shell(1.665, 0.135, 0.163, 0.17, -0.012, h);
    M.lump(0.04, 1.66, -0.175, 0.04, 0.035, 0.03, h, one(HEAD), 7, 4);
    M.loft([{ c: [0.05, 1.64, -0.18], a: 0.022, b: 0.01 }, { c: [0.08, 1.56, -0.19], a: 0.03, b: 0.008 }], { n: 6, col: h, w: hw });
  } else if (o.hat === 'cap') {
    shell(1.675, 0.125, 0.162, 0.17, -0.01, h);
    M.loft([{ c: [0, 1.682, 0.13], a: 0.13, b: 0.008, sh: (t, ct, st) => 1 }, { c: [0, 1.672, 0.21], a: 0.11, b: 0.008 }, { c: [0, 1.668, 0.24], a: 0.06, b: 0.006 }], { axis: 'z', n: 10, col: shade(h, 0.78), w: hw });
  } else if (o.hat === 'captain') {
    M.loft([{ c: [0, 1.67, -0.005], a: 0.168, b: 0.172 }, { c: [0, 1.73, -0.005], a: 0.17, b: 0.174 }], { n: 16, col: 0x22323f, w: hw, cap0: false, cap1: false });
    M.loft([{ c: [0, 1.73, -0.01], a: 0.17, b: 0.174 }, { c: [0, 1.79, -0.02], a: 0.21, b: 0.215 }, { c: [0, 1.8, -0.02], a: 0.19, b: 0.195 }, { c: [0, 1.81, -0.02], a: 0.02, b: 0.02 }], { n: 16, col: h, w: hw, cap0: false });
    M.loft([{ c: [0, 1.685, 0.14], a: 0.12, b: 0.008 }, { c: [0, 1.67, 0.22], a: 0.1, b: 0.008 }], { axis: 'z', n: 10, col: 0x1a2430, w: hw });
    M.lump(0, 1.71, 0.17, 0.028, 0.02, 0.01, 0xe8c15a, one(HEAD), 6, 3);
  } else if (o.hat === 'chef') {
    M.loft([{ c: [0, 1.67, -0.01], a: 0.165, b: 0.17 }, { c: [0, 1.79, -0.01], a: 0.17, b: 0.175 }], { n: 16, col: h, w: hw, cap0: false, cap1: false });
    const puff = (t, ct, st) => 1 + 0.06 * Math.cos(t * 5);
    M.loft([{ c: [0, 1.78, -0.01], a: 0.17, b: 0.175, sh: puff }, { c: [0, 1.86, -0.01], a: 0.22, b: 0.22, sh: puff }, { c: [0, 1.92, -0.01], a: 0.2, b: 0.2, sh: puff }, { c: [0, 1.95, -0.01], a: 0.1, b: 0.1, sh: puff }], { n: 20, col: h, w: hw, cap0: false });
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
