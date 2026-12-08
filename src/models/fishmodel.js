// Procedural low-poly models for every catchable species in data/fish.js.
//
// Local frame: nose toward +Z, up +Y, centred on the origin, the longest
// horizontal dimension normalised to 1 (callers scale the group).
//
// Every creature is put together from the same small kit:
//   Body   - a loft of cross-section rings along a (possibly curved) path. Bodies,
//            tentacles, legs and shells are all Bodies with different profiles.
//   skin   - the species' pattern painted through per-face vertex colours.
//   fins   - thin double-sided sheets; eyes, spines and teeth are tiny cones.
// Shape variation inside an archetype comes from the species id hash, its
// weight and rarity, plus a few hints read from its name (a "tuna" gets a
// lunate tail and finlets, a "cod" three dorsal fins and a chin barbel...).

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { hashStr, makeRng, hash2, shade, mixHex, lerp, clamp, TAU } from '../util.js';

const PI = Math.PI;
const WHITE = 0xf4f2e8, PUPIL = 0x14141c, MOUTH = 0x2a1016, GUM = 0x7a2430, TOOTH = 0xf2eede;

// --- tiny vector helpers (plain arrays) --------------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const mad = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vlen = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lum = (h) => (0.3 * ((h >> 16) & 255) + 0.59 * ((h >> 8) & 255) + 0.11 * (h & 255)) / 255;
const linspace = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
const hash1 = (i, seed) => hash2(i, 7, seed);

function tri(b, p0, p1, p2, col) {
  if (vlen(cross(sub(p1, p0), sub(p2, p0))) < 1e-9) return;
  b.tri(p0, p1, p2, col);
}
function quad(b, p0, p1, p2, p3, col) {
  const d1 = vlen(cross(sub(p1, p0), sub(p2, p0))) < 1e-9, d2 = vlen(cross(sub(p2, p0), sub(p3, p0))) < 1e-9;
  if (!d1 && !d2) b.quad(p0, p1, p2, p3, col);
  else if (!d1) b.tri(p0, p1, p2, col);
  else if (!d2) b.tri(p0, p2, p3, col);
}
// Two perpendicular unit vectors for a normal.
function basis(n) {
  const ref = Math.abs(n[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
  const t1 = norm(cross(ref, n));
  return [t1, cross(n, t1)];
}

// Teardrop profile: `nose` and `ped` are fractions of the maximum `m`, reached at u = peak.
const tear = (m, nose, peak, ped, ef = 0.75, er = 1.35) => (u) => (u < peak
  ? m * (nose + (1 - nose) * Math.pow(Math.sin((PI / 2) * (u / peak)), ef))
  : m * (ped + (1 - ped) * Math.pow(Math.cos((PI / 2) * ((u - peak) / (1 - peak))), er)));

// Smooth curve through [u, v] control points.
function curve(pts) {
  return (u) => {
    const n = pts.length;
    if (u <= pts[0][0]) return pts[0][1];
    if (u >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0;
    while (u > pts[i + 1][0]) i++;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const d = p2[0] - p1[0], t = (u - p1[0]) / d;
    const m1 = ((p2[1] - p0[1]) / (p2[0] - p0[0])) * d, m2 = ((p3[1] - p1[1]) / (p3[0] - p1[0])) * d;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
}
// Path through 3D points (Catmull-Rom per component), u in 0..1.
function spline(pts) {
  const n = pts.length - 1;
  const f = [0, 1, 2].map((k) => curve(pts.map((p, i) => [i / n, p[k]])));
  return (u) => [f[0](u), f[1](u), f[2](u)];
}
// Straight segments between points, u in 0..1 (for jointed legs).
function polyline(pts) {
  const n = pts.length - 1;
  return (u) => {
    const f = clamp(u, 0, 1) * n, i = Math.min(n - 1, Math.floor(f));
    return mix3(pts[i], pts[i + 1], f - i);
  };
}

// ---------------------------------------------------------------------------
// Body: a loft of rings along a path.
//   path(u) -> [x, y, z] for u in 0 (nose) .. 1 (tail)
//   w/ht/hb(u): half width, height above and below the centreline
//   angs: cross-section angles in degrees from the top (0) to the bottom (180),
//         mirrored to the other side. Leaving out 0 or 180 gives a flat top/bottom.
//   ref: fixed side vector for paths that leave the horizontal (default: rings stay upright).
class Body {
  constructor(o) {
    this.path = o.path ?? ((u) => [0, 0, -u]);
    this.ref = o.ref ?? null;
    this.straight = !!o.straight;
    const r = o.r;
    this.w = o.w ?? r; this.ht = o.ht ?? r; this.hb = o.hb ?? this.ht;
    this.angs = (o.angs ?? [0, 40, 80, 125, 180]).map((d) => (d * PI) / 180);
    this.sqx = o.sqx ?? 1; this.sqy = o.sqy ?? 1;
    this.warp = o.warp ?? null;
    const m = (this.m = this.angs.length);
    this.sharedTop = this.angs[0] < 1e-4; this.sharedBot = this.angs[m - 1] > PI - 1e-4;
    // ring point k -> [j, side]
    this.idx = [];
    for (let j = 0; j < m; j++) this.idx.push([j, 1]);
    for (let j = this.sharedBot ? m - 2 : m - 1; j >= (this.sharedTop ? 1 : 0); j--) this.idx.push([j, -1]);
    this.n = this.idx.length;
    this.us = o.us;
    this.rings = this.us.map((u) => this.ring(u));
  }

  frame(u) {
    const p = this.path(u);
    if (this.straight) return { p, F: [0, 0, 1], R: [1, 0, 0], U: [0, 1, 0] };
    const e = 2e-3, a = this.path(Math.max(0, u - e)), b = this.path(Math.min(1, u + e));
    const F = norm(sub(a, b));
    let R;
    if (this.ref) R = norm(mad(this.ref, F, -dot(this.ref, F)));
    else R = norm(cross([0, 1, 0], F));
    return { p, F, R, U: cross(F, R) };
  }

  ring(u) {
    const f = this.frame(u), w = this.w(u), ht = this.ht(u), hb = this.hb(u);
    const pts = this.idx.map(([j, side]) => {
      const a = this.angs[j];
      let sx = Math.sin(a), sy = Math.cos(a);
      if (this.sqx !== 1) sx = Math.pow(sx, this.sqx);
      if (this.sqy !== 1) sy = Math.sign(sy) * Math.pow(Math.abs(sy), this.sqy);
      let p = add(mad(f.p, f.R, side * w * sx), mul(f.U, (sy >= 0 ? ht : hb) * sy));
      if (this.warp) p = this.warp(p, u, side * sx, sy, f) ?? p;
      return p;
    });
    return { u, c: f.p, f, pts };
  }

  // Emit ring segments i0..i1 into builder b. colFn(i, j, side, u, half) -> colour;
  // returning different colours for half 0/1 splits the face along its diagonal.
  emit(b, i0, i1, colFn) {
    const { n, m } = this;
    for (let i = i0; i < i1; i++) {
      const A = this.rings[i], B = this.rings[i + 1], u = (A.u + B.u) / 2;
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n, [ja, sa] = this.idx[k], [jb, sb] = this.idx[k1];
        let j, side;
        if (sa === sb) { side = sa; j = Math.min(ja, jb); }
        else if (ja === 0 || jb === 0) {
          if (this.sharedTop) { side = sb === 1 && jb === 0 ? -1 : 1; j = 0; } else { side = 1; j = -1; }
        } else if (this.sharedBot) { side = -1; j = m - 2; } else { side = 1; j = m - 1; }
        const c0 = colFn(i, j, side, u, 0), c1 = colFn(i, j, side, u, 1);
        const a0 = A.pts[k], a1 = A.pts[k1], b0 = B.pts[k], b1 = B.pts[k1];
        if (c0 === c1) quad(b, a0, a1, b1, b0, c0);
        else if (side > 0) { tri(b, a0, a1, b0, c0); tri(b, a1, b1, b0, c1); }
        else { tri(b, a1, a0, b1, c0); tri(b, a0, b0, b1, c1); }
      }
    }
    return this;
  }

  cap(b, i, col) {
    const R = this.rings[i];
    for (let k = 0; k < this.n; k++) tri(b, R.c, R.pts[k], R.pts[(k + 1) % this.n], col);
    return this;
  }

  _seg(u) {
    const us = this.us;
    u = clamp(u, us[0], us[us.length - 1]);
    let i = 0;
    while (i < us.length - 2 && u > us[i + 1]) i++;
    return [i, (u - us[i]) / (us[i + 1] - us[i] || 1)];
  }
  ctr(u) { const [i, t] = this._seg(u); return mix3(this.rings[i].c, this.rings[i + 1].c, t); }

  // Point on the lofted skin. a: 0 = top .. 1 = bottom, out: offset along the radial direction.
  pt(u, a, side = 1, out = 0) {
    const [i, t] = this._seg(u), { angs, m, n } = this;
    const th = clamp(a * PI, angs[0], angs[m - 1]);
    let j = 0;
    while (j < m - 2 && th > angs[j + 1]) j++;
    const s = (th - angs[j]) / (angs[j + 1] - angs[j]);
    const kOf = (jj) => (side > 0 ? jj : this.idx.findIndex(([q, sd]) => q === jj && (sd === -1 || (q === 0 && this.sharedTop) || (q === m - 1 && this.sharedBot))));
    const k0 = kOf(j), k1 = kOf(j + 1);
    const A = this.rings[i], B = this.rings[i + 1];
    const p = mix3(mix3(A.pts[k0], A.pts[k1], s), mix3(B.pts[k0], B.pts[k1], s), t);
    if (!out) return p;
    const d = sub(p, mix3(A.c, B.c, t)), l = vlen(d);
    return l > 1e-6 ? mad(p, d, out / l) : mad(p, A.f.U, out);
  }
  nrm(u, a, side = 1) { return norm(sub(this.pt(u, a, side), this.ctr(u))); }
  top(u, out = 0) {
    if (this.sharedTop) return this.pt(u, 0, 1, out);
    return mad(mix3(this.pt(u, 0, 1), this.pt(u, 0, -1), 0.5), this.frame(u).U, out);
  }
  bot(u, out = 0) {
    if (this.sharedBot) return this.pt(u, 1, 1, out);
    return mad(mix3(this.pt(u, 1, 1), this.pt(u, 1, -1), 0.5), this.frame(u).U, -out);
  }
  girth(u) { return (this.w(u) + (this.ht(u) + this.hb(u)) / 2) * 0.5 * PI; } // ~half perimeter

  // Colour patch hugging the surface (split at ring and angle boundaries).
  paint(b, u0, u1, a0, a1, side, col, out = 0.004) {
    const uc = [u0, ...this.us.filter((u) => u > u0 + 1e-3 && u < u1 - 1e-3), u1];
    const ac = [a0, ...this.angs.map((x) => x / PI).filter((a) => a > a0 + 1e-3 && a < a1 - 1e-3), a1];
    for (let i = 0; i < uc.length - 1; i++) for (let j = 0; j < ac.length - 1; j++) {
      quad(b, this.pt(uc[i], ac[j], side, out), this.pt(uc[i + 1], ac[j], side, out), this.pt(uc[i + 1], ac[j + 1], side, out), this.pt(uc[i], ac[j + 1], side, out), col);
    }
  }
  // Small diamond decal of world size `size` centred on (u, a).
  dot(b, u, a, side, size, col, out = 0.005, len = 1) {
    const L = vlen(sub(this.path(1), this.path(0))) || 1;
    const du = (size * len) / L, da = Math.min(0.2, size / Math.max(this.girth(u), 1e-3));
    quad(b, this.pt(u - du, a, side, out), this.pt(u, a + da, side, out), this.pt(u + du, a, side, out), this.pt(u, a - da, side, out), col);
  }
}

// --- small parts -----------------------------------------------------------
// Cone from p0 (base radius r) to the point p1.
function spike(b, p0, p1, r, col, seg = 3, col2 = col) {
  const n = norm(sub(p1, p0)), [t1, t2] = basis(n);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU, c = ((i + 1) / seg) * TAU;
    tri(b, add(mad(p0, t1, Math.cos(a) * r), mul(t2, Math.sin(a) * r)), add(mad(p0, t1, Math.cos(c) * r), mul(t2, Math.sin(c) * r)), p1, i % 2 ? col2 : col);
  }
}
// Frustum bump along normal n: side colour + cap colour (eyes, lumps, suckers).
function bump(b, P, n, r, h, r2, colSide, colCap, seg = 6) {
  const [t1, t2] = basis(n), top = mad(P, n, h), ring = [], ring2 = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU + 0.4, d = add(mul(t1, Math.cos(a)), mul(t2, Math.sin(a)));
    ring.push(mad(P, d, r)); ring2.push(mad(top, d, r2));
  }
  for (let i = 0; i < seg; i++) {
    const k = (i + 1) % seg;
    quad(b, ring[i], ring[k], ring2[k], ring2[i], colSide);
    if (r2 > 0) tri(b, top, ring2[i], ring2[k], colCap);
  }
}
// Fan of triangles from a root point, swinging from dirA to dirB.
function fanFin(b, root, dirA, dirB, len, n, colFn, lenFn = () => 1, root2 = root) {
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n, d = norm(mix3(dirA, dirB, t));
    const p = mad(mix3(root, root2, t), d, len * lenFn(t));
    if (prev) {
      if (root2 === root) tri(b, root, prev, p, colFn(i - 1));
      else quad(b, mix3(root, root2, (i - 1) / n), prev, p, mix3(root, root2, t), colFn(i - 1));
    }
    prev = p;
  }
}
// Flat ribbon along points with half-width function (antennae, tentacle ribbons).
function ribbon(b, pts, side, wFn, colFn) {
  for (let i = 0; i < pts.length - 1; i++) {
    const w0 = wFn(i / (pts.length - 1)), w1 = wFn((i + 1) / (pts.length - 1));
    quad(b, mad(pts[i], side, -w0), mad(pts[i], side, w0), mad(pts[i + 1], side, w1), mad(pts[i + 1], side, -w1), colFn(i));
  }
}
// Tube through points with radii (legs, arms, stalks).
function tube(b, pts, rad, colFn, o = {}) {
  const n = pts.length - 1;
  const rf = typeof rad === 'function' ? rad : curve(rad.map((r, i) => [i / (rad.length - 1), r]));
  const body = new Body({ path: (o.smooth ? spline : polyline)(pts), us: linspace(0, 1, o.segs ?? n), r: rf, angs: o.angs ?? [0, 120], ref: o.ref });
  body.emit(b, 0, body.us.length - 1, typeof colFn === 'function' ? colFn : () => colFn);
  if (o.cap) body.cap(b, body.us.length - 1, typeof colFn === 'function' ? colFn(n, 0, 1, 1, 0) : colFn);
  return body;
}

const FIN = {
  lobe: (t) => Math.pow(Math.sin(PI * t), 0.55),
  spiny: (t) => Math.min(1, t * 4 + 0.2) * (1 - 0.6 * t),
  back: (t) => Math.pow(Math.sin(PI * Math.pow(t, 1.6)), 0.6),
  long: (t) => Math.min(1, t * 6) * Math.min(1, (1 - t) * 5),
  sail: (t) => Math.min(1, t * 7 + 0.25) * (0.72 + 0.28 * Math.sin(PI * t)) * Math.min(1, (1 - t) * 3.5),
  sickle: (t) => Math.pow(1 - t, 1.5),
  tri: (t) => (t < 0.3 ? 0.35 + 0.65 * (t / 0.3) : 1 - ((t - 0.3) / 0.7)),
  marlin: (t) => (t < 0.12 ? 0.5 + t * 4.2 : Math.max(0.16, 1 - (t - 0.12) * 3.2)) * Math.min(1, (1 - t) * 6),
};

// Fin along the dorsal (sign 1) or ventral (sign -1) midline of a body.
function ridgeFin(b, body, o) {
  const { u0, u1, h, n = 4, shape = FIN.lobe, sweep = 0.4, sign = 1, col, col2 = col, jag = 0, sink = 0.006 } = o;
  const ts = o.ts ?? linspace(0, 1, n);
  let pb = null, pt = null;
  ts.forEach((tt, i) => {
    const u = lerp(u0, u1, tt), f = body.frame(u);
    const base = sign > 0 ? body.top(u, -sink) : body.bot(u, -sink);
    let hh = h * shape(tt) * (o.hScale ? o.hScale(u) : 1);
    if (jag && i % 2) hh *= 1 - jag;
    const tip = add(mad(base, f.U, sign * hh), mul(f.F, -sweep * hh));
    if (pb) quad(b, pb, base, tip, pt, i % 2 ? col : col2);
    pb = base; pt = tip;
  });
}

// Tail fin in the vertical plane, growing toward -Z from the peduncle end c (half height hp).
function caudal(b, c, hp, o) {
  const { type = 'fork', len = 0.2, span = 0.14, col, col2 = col, fork = 0.5, low = 1 } = o;
  const P = (dz, dy) => [c[0], c[1] + dy, c[2] - dz];
  const T = P(-0.012, hp), B = P(-0.012, -hp);
  switch (type) {
    case 'round': {
      const pts = [T];
      for (let i = 0; i <= 4; i++) { const a = lerp(-1.15, 1.15, i / 4); pts.push(P(len * Math.pow(Math.cos(a), 0.55), -span * Math.sin(a) / Math.sin(1.15))); }
      pts.push(B);
      const mid = P(len * 0.3, 0);
      for (let i = 0; i < pts.length - 1; i++) tri(b, mid, pts[i], pts[i + 1], i % 2 ? col : col2);
      tri(b, mid, B, T, col2);
      break;
    }
    case 'trunc': {
      const N = P(len * 0.9, 0), M = P(len * 0.25, 0);
      quad(b, T, P(len, span), N, M, col); quad(b, B, M, N, P(len, -span * low), col2); tri(b, T, M, B, col2);
      break;
    }
    case 'point': {
      tri(b, T, P(len, 0), B, col);
      break;
    }
    case 'hetero': {
      const N = P(len * 0.3, 0);
      quad(b, T, P(len * 0.62, span * 0.72), P(len, span), P(len * 0.9, span * 0.68), col);
      tri(b, T, P(len * 0.9, span * 0.68), N, col);
      tri(b, T, N, B, col2);
      quad(b, B, N, P(len * 0.42 * low + 0.02, -span * 0.4 * low), P(len * 0.5 * low, -span * 0.62 * low), col2);
      break;
    }
    default: { // fork / lunate: two lobes around a notch
      const N = P(len * (1 - fork), 0);
      const k = o.thin ?? 0.5;
      quad(b, T, P(len * k, lerp(hp, span, 0.72)), P(len, span), N, col);
      quad(b, B, N, P(len * (0.92 + 0.08 * low), -span * low), P(len * k, -lerp(hp, span, 0.72) * low), col2);
      tri(b, T, N, B, col2);
    }
  }
}

// ---------------------------------------------------------------------------
// Species kit: builders, palette, seeded rng and the shared decorations.
function makeKit(sp) {
  const seed = hashStr(sp.id);
  const b = new Builder(), t = new Builder();
  b.jit = t.jit = 0.025;
  b._seed = (seed | 1) >>> 0; t._seed = ((seed >>> 3) | 1) >>> 0;
  const A = sp.colA, B = sp.colB, C = sp.colC, pat = sp.pattern, lumA = lum(A);
  const light = mixHex(A, 0xffffff, 0.3);
  const fin0 = lumA > 0.5 ? shade(A, 0.74) : mixHex(A, 0xffffff, 0.26);
  const P = {
    A, B, C, pat, light,
    back: shade(A, 0.9),
    belly: pat === 'belly' ? B : pat === 'plain' && lum(B) > lumA ? mixHex(A, B, 0.75) : light,
    fin: pat === 'tips' ? B : C ?? (pat === 'plain' ? mixHex(A, B, 0.65) : fin0),
    fin2: pat === 'tips' ? C ?? B : C ?? (pat === 'plain' ? mixHex(A, B, 0.65) : fin0),
    accent: C ?? B,
    dark: shade(A, 0.62),
  };
  P.finD = shade(P.fin, 0.84);
  const kgMax = sp.kg[1];
  const K = {
    sp, seed, rng: makeRng(seed), b, t, P, nm: sp.name.toLowerCase(),
    big: clamp((Math.log10(Math.max(kgMax, 0.005)) + 2.3) / 6, 0, 1), // 0 = a few grams .. 1 = many tonnes
    menace: sp.hostile || (sp.big && sp.rarity >= 3),
    glow: pat === 'glow',
    glowEyes: pat === 'glow' && (sp.hostile || sp.zone >= 8),
    pivot: [0, 0, 0], mouth: [0, 0, 0], tailU: 0.75, anim: {},
  };
  K.is = (re) => re.test(K.nm);
  K.setPivot = (p) => { K.pivot = p.slice(); t.m.makeTranslation(-p[0], -p[1], -p[2]); };
  K.at = (u) => (u >= K.tailU - 1e-6 ? t : b); // builder for a part at body position u
  return K;
}

// Pattern as a per-face colour function for a lofted body.
function skinFn(K, body, o = {}) {
  const { A, B, back, belly, pat } = K.P, { angs, m } = body;
  const mid = (j) => (j < 0 ? 0 : j >= m - 1 ? PI : (angs[j] + angs[j + 1]) / 2);
  const u0 = o.u0 ?? 0.19, u1 = o.u1 ?? 0.97;
  let jBand = 0;
  for (let j = 1; j < m - 1; j++) if (Math.abs(mid(j) - 1.13) < Math.abs(mid(jBand) - 1.13)) jBand = j;
  const off = K.seed % 3, bellyB = mixHex(B, 0xffffff, 0.25);
  const stripes = o.stripes, halfU = o.halfU ?? 0.5;
  return (i, j, side, u, half) => {
    const am = mid(j), low = am > 2.4, top = am < 0.6;
    let c = low ? belly : top ? back : A;
    switch (pat) {
      case 'belly': if (am > 1.6) c = B; break;
      case 'bands': if (j === jBand && u > u0 && u < u1) c = B; break;
      case 'stripes': if (stripes && stripes.some(([a, z]) => u > a && u < z)) c = low && !o.wrap ? mixHex(B, belly, 0.4) : B; break;
      case 'half': if (u > halfU) c = low ? bellyB : top ? shade(B, 0.92) : B; break;
      case 'tiger': if (am < (o.tigerA ?? 2.0) && u > u0 && u < u1) { const s = i + j + half; if ((s + off) % 3 === 0 && hash1(s, K.seed) > 0.1) c = B; } break;
    }
    return o.tint ? o.tint(c, i, j, side, u) : c;
  };
}

const mergeUs = (base, extra, eps) => [...extra, ...base.filter((u) => extra.every((e) => Math.abs(e - u) > eps))].sort((x, y) => x - y);
function stripeBands(n, s0, s1, duty = 0.42) {
  const per = (s1 - s0) / n;
  return Array.from({ length: n }, (_, k) => [s0 + (k + 0.5 - duty / 2) * per, s0 + (k + 0.5 + duty / 2) * per]);
}

// Lofts the main body of a fish-like creature: pattern-aware ring layout, split
// between the body and tail builders, capped at both ends.
function stdBody(K, o) {
  const { b, t, P } = K;
  const Lb = o.Lb ?? 0.78;
  let us = (o.us ?? [0, 0.045, 0.12, 0.23, 0.36, 0.5, 0.63, 0.75, 0.86, 0.94, 1]).slice();
  let stripes = null, halfU = null;
  if (P.pat === 'stripes') {
    stripes = stripeBands(o.stripeN ?? 3 + ((K.seed >>> 4) % 3), o.s0 ?? 0.2, o.s1 ?? 0.95, o.duty);
    us = mergeUs(us, [...new Set(stripes.flat())], 0.03);
  } else if (P.pat === 'half') {
    halfU = o.halfU ?? 0.4 + ((K.seed >>> 5) % 10) * 0.012;
    us = mergeUs(us, [halfU], 0.04);
  } else if (P.pat === 'tiger') us = mergeUs(us.filter((u) => u < 0.15), linspace(0.19, 1, o.tigerN ?? 11), 0.01);
  const path = o.path ?? ((u) => [0, o.cy ? o.cy(u) : 0, -u * Lb]);
  const body = new Body({ ...o, us, path, straight: !o.path });
  body.Lb = Lb;
  const want = o.tailU ?? 0.75;
  let iS = 1;
  for (let i = 1; i < us.length - 1; i++) if (Math.abs(us[i] - want) < Math.abs(us[iS] - want)) iS = i;
  K.tailU = us[iS]; K.tailI = iS;
  const col = (K.skin = skinFn(K, body, { stripes, halfU, ...o.skin }));
  body.emit(b, 0, iS, col);
  K.setPivot(body.rings[iS].c);
  body.emit(t, iS, us.length - 1, col);
  if (!o.open) body.cap(b, 0, o.noseCol ?? shade(P.A, 0.8));
  body.cap(b, iS, P.dark); body.cap(t, iS, P.dark);
  body.cap(t, us.length - 1, P.fin);
  K.mouth = mad(body.rings[0].c, [0, 0, 1], 0.01);
  return body;
}

// Eyes on both sides: white ring + dark pupil on a little raised cone (glowing for deep horrors).
function eyes(K, body, u, a, r, o = {}) {
  const b = o.b ?? K.b;
  for (const s of o.sides ?? [1, -1]) {
    const P = body.pt(u, a, s, -r * 0.15);
    const n = norm(add(mul(body.nrm(u, a, s), 1 - (o.side ?? 0.5)), mul(add(mul(body.frame(u).R, s), [0, o.up ?? 0.15, o.fwd ?? 0.1]), o.side ?? 0.5)));
    eyeAt(K, b, P, n, r, o);
  }
}
function eyeAt(K, b, P, n, r, o = {}) {
  const glow = o.glow ?? K.glowEyes;
  if (glow) {
    b.layer('glow');
    bump(b, P, n, r, r * 0.4, r * 0.55, o.glowCol ?? K.P.B, K.sp.hostile ? PUPIL : mixHex(o.glowCol ?? K.P.B, 0xffffff, 0.7), o.seg ?? 6);
    b.layer('main');
  } else bump(b, P, n, r, r * (o.bulge ?? 0.42), r * (o.pupil ?? 0.58), o.white ?? WHITE, o.pupilCol ?? PUPIL, o.seg ?? 6);
}

// Scattered raised dots (pattern 'spots'), or photophores on the glow layer.
function spots(K, body, o = {}) {
  const { b, t, rng } = K;
  const n = o.n ?? 9, u0 = o.u0 ?? 0.22, u1 = o.u1 ?? 0.92, a0 = o.a0 ?? 0.06, a1 = o.a1 ?? 0.6;
  const size = o.size ?? 0.022, col = o.col ?? K.P.B;
  for (let i = 0; i < n; i++) {
    const u = lerp(u0, u1, (i + rng.range(0.15, 0.85)) / n), a = rng.range(a0, a1), s = size * rng.range(0.7, 1.3);
    for (const sd of [1, -1]) {
      const bb = u >= K.tailU ? t : b;
      if (o.layer) bb.layer(o.layer);
      if (o.eye) { // eye-spot: pale dot with a dark centre
        body.dot(bb, u, a, sd, s * 1.3, WHITE, 0.006); body.dot(bb, u, a, sd, s * 0.6, PUPIL, 0.009);
      } else body.dot(bb, u, a, sd, s, col, o.out ?? 0.006, o.len ?? 1);
      if (o.layer) bb.layer('main');
    }
  }
}
// Evenly spaced row of dots along the body (lateral photophores, scutes, portholes of light).
function dotRow(K, body, o) {
  const { b, t } = K;
  const n = o.n ?? 7;
  for (let i = 0; i < n; i++) {
    const u = lerp(o.u0 ?? 0.2, o.u1 ?? 0.9, n === 1 ? 0.5 : i / (n - 1));
    for (const sd of o.sides ?? [1, -1]) {
      const bb = u >= K.tailU ? t : b;
      bb.layer(o.layer ?? 'main');
      body.dot(bb, u, typeof o.a === 'function' ? o.a(u) : o.a, sd, o.size ?? 0.02, typeof o.col === 'function' ? o.col(i) : o.col, o.out ?? 0.006, o.len ?? 1);
      bb.layer('main');
    }
  }
}

// Pectoral / pelvic style fins fanning out of the flank.
function sideFins(K, body, o) {
  const b = o.b ?? K.at(o.u);
  const f = body.frame(o.u);
  for (const s of o.sides ?? [1, -1]) {
    const r0 = body.pt(o.u, o.a, s, -0.004), r1 = body.pt(o.u + (o.root ?? 0.04), o.a + (o.da ?? 0.07), s, -0.004);
    const dir = (out, down, back) => norm(add(add(mul(f.R, s * out), mul(f.U, -down)), mul(f.F, -back)));
    const dA = dir(...(o.dirA ?? [0.75, 0.1, 0.6])), dB = dir(...(o.dirB ?? [0.3, 0.75, 0.75]));
    if (o.layer) b.layer(o.layer);
    fanFin(b, r0, dA, dB, o.len, o.n ?? 2, (i) => (o.cols ? o.cols[i % o.cols.length] : i % 2 ? K.P.finD : K.P.fin2), o.lenFn ?? ((t) => 0.78 + 0.22 * Math.sin(PI * t)), r1);
    if (o.layer) b.layer('main');
  }
}

// Dark mouth slit along the snout (+ teeth for the menacing ones) and a gill-cover arc.
function face(K, body, o = {}) {
  const { b, P } = K;
  const mu = o.mouthU ?? 0.085, ma = o.mouthA ?? 0.6;
  for (const s of [1, -1]) {
    if (!o.noMouth) body.paint(b, 0.002, mu, ma, ma + (o.mouthW ?? 0.09), s, o.mouthCol ?? shade(P.A, 0.45), 0.004);
    if (o.teeth) {
      const n = o.teeth;
      for (let i = 0; i < n; i++) {
        const ua = lerp(0.006, mu, i / n), ub = lerp(0.006, mu, (i + 1) / n);
        const p0 = body.pt(ua, ma, s, 0.006), p1 = body.pt(ub, ma, s, 0.006);
        const tip = body.pt((ua + ub) / 2, ma + (o.toothLen ?? 0.12) * (i % 2 ? 0.7 : 1), s, 0.008);
        tri(b, p0, p1, tip, TOOTH);
      }
    }
    if (o.gill !== false) body.paint(b, o.gillU ?? 0.225, (o.gillU ?? 0.225) + 0.016, 0.24, 0.72, s, o.gillCol ?? shade(P.A, 0.68), 0.004);
  }
}

// ---------------------------------------------------------------------------
// Archetype: fish / slim / deep  (the classic fin-fish in three proportions)
function buildFinfish(K) {
  const { sp, rng: r, P, nm, b, t, big } = K;
  const kind = sp.shape;
  const is = K.is;
  const cod = is(/cod|pollack|whiting|saithe|haddock|toothfish|pouting/);
  const tuna = is(/tuna|bonito|albacore|amberjack|trevally|skipjack|bluefish|mackerel|wahoo|runner|pilot/);
  const robust = is(/grouper|bass|wrasse|snapper|sheephead|cabezon|rockfish|redfish|parrot|coelacanth|harbourmaster|lingcod|sculpin|stargazer|mawling|meagre/);
  const longfin = is(/wolffish|blenny|goby|shanny|weever|greenling|mahi/);
  const winged = is(/gurnard|sculpin|lionfish|stargazer|flying/);
  const sturgeon = is(/sturgeon/), salmon = is(/salmon|char|smelt|capelin|shad|herring|sprat|dace/);
  const beak = is(/gar|needle|saury/), pike = is(/pike|barracuda|viper|gar|needle|saury/);
  const rattail = is(/rattail/), mola = is(/sunfish/), idol = is(/idol|angelfish|butterfly|empress/), hatchet = is(/hatchet/);
  const toothy = K.menace || is(/barracuda|viper|pike|fang|wolffish|lingcod|bluefish|tooth|mawling|gapejaw/);

  // --- proportions ---------------------------------------------------------
  let Lb = 0.78, hm, wm, nose, peak, ped, hbK = 0.92, tail, tailLen, tailSpan, fork = 0.5;
  if (kind === 'slim') {
    hm = r.range(0.056, 0.074); wm = hm * r.range(0.72, 0.9); nose = r.range(0.1, 0.2); peak = r.range(0.28, 0.4); ped = r.range(0.22, 0.3);
    Lb = 0.82; tail = 'fork'; tailLen = r.range(0.15, 0.19); tailSpan = r.range(0.1, 0.14); fork = r.range(0.5, 0.7);
  } else if (kind === 'deep') {
    hm = r.range(0.2, 0.27); wm = r.range(0.062, 0.078); nose = r.range(0.14, 0.24); peak = r.range(0.4, 0.5); ped = r.range(0.14, 0.2);
    Lb = 0.76; tail = r.pick(['fork', 'trunc', 'round', 'fork']); tailLen = r.range(0.17, 0.22); tailSpan = r.range(0.14, 0.2); hbK = r.range(0.85, 1.05);
  } else {
    hm = r.range(0.112, 0.145) + big * 0.012; wm = hm * r.range(0.52, 0.62); nose = r.range(0.16, 0.3); peak = r.range(0.32, 0.42); ped = r.range(0.2, 0.27);
    tail = r.pick(['fork', 'fork', 'round', 'trunc']); tailLen = r.range(0.17, 0.22); tailSpan = r.range(0.12, 0.17); fork = r.range(0.35, 0.6);
  }
  if (cod) { tail = 'trunc'; hm *= 0.95; nose = 0.22; }
  if (tuna) { tail = 'fork'; fork = 0.78; tailSpan *= 1.55; tailLen *= 0.95; ped = 0.09; nose = 0.14; if (kind !== 'slim') { hm = r.range(0.13, 0.15); wm = hm * 0.66; } }
  if (robust) { hm = r.range(0.15, 0.18); wm = hm * r.range(0.6, 0.7); nose = r.range(0.3, 0.4); tail = r.pick(['round', 'trunc']); ped = 0.3; }
  if (longfin) { hm *= 0.86; nose = r.range(0.34, 0.44); peak = 0.26; tail = 'round'; ped = 0.3; tailSpan *= 0.85; }
  if (sturgeon) { hm = 0.085; wm = 0.07; nose = 0.08; peak = 0.36; tail = 'hetero'; tailSpan = 0.2; tailLen = 0.26; hbK = 0.7; }
  if (salmon && kind === 'fish') { tail = 'fork'; fork = 0.3; nose = 0.2; }
  if (rattail) { tail = 'point'; ped = 0.04; peak = 0.2; hm = 0.085; wm = 0.07; nose = 0.4; tailLen = 0.05; Lb = 0.95; }
  if (mola) { Lb = 0.86; ped = 0.78; hm = 0.27; peak = 0.5; tail = 'round'; tailLen = 0.1; tailSpan = hm * 0.72; nose = 0.3; }
  if (hatchet) { peak = 0.34; ped = 0.1; hbK = 1.25; nose = 0.4; }
  if (is(/fangtooth|cabezon|sculpin|stargazer|mawling/)) { nose = 0.5; peak = 0.26; }
  if (is(/remora/)) { nose = 0.3; }
  const er = mola ? 0.5 : kind === 'deep' ? 1.1 : tuna ? 1.7 : 1.35;
  const ht = tear(hm, nose, peak, ped, 0.75, er), hb = tear(hm * hbK, nose * 1.15, peak * (hatchet ? 0.9 : 1.08), ped, 0.75, hatchet ? 2.6 : er);
  const w = tear(wm, nose * 1.3, peak * 0.85, mola ? 0.4 : 0.14, 0.75, 1.1);
  const body = stdBody(K, {
    Lb, ht, hb, w, tailU: mola ? 0.88 : 0.75,
    angs: kind === 'deep' ? [0, 28, 75, 122, 180] : undefined,
    sqy: kind === 'deep' ? 0.85 : 1,
    cy: is(/hump/) ? undefined : undefined,
    stripeN: kind === 'deep' ? 2 + ((K.seed >>> 4) % 3) : undefined,
  });
  const end = body.rings[body.rings.length - 1].c, hp = ht(1);

  // --- tail ------------------------------------------------------------------
  const finGlow = K.glow && is(/fin|wish|aurora|opal|cathedral/);
  if (finGlow) t.layer('glow');
  const fc = finGlow ? P.B : P.fin, fcD = finGlow ? shade(P.B, 0.85) : P.finD;
  caudal(t, end, hp * 0.95, { type: tail, len: tailLen, span: tailSpan, fork, col: fc, col2: fcD, thin: tuna ? 0.62 : 0.5 });
  if (is(/coelacanth/)) tri(t, [end[0], end[1] + 0.03, end[2] - tailLen * 0.8], [end[0], end[1], end[2] - tailLen * 1.35], [end[0], end[1] - 0.03, end[2] - tailLen * 0.8], P.A);
  t.layer('main');

  // --- median fins -----------------------------------------------------------
  const dh = (kind === 'deep' ? r.range(0.09, 0.14) : kind === 'slim' ? r.range(0.05, 0.07) : r.range(0.075, 0.105));
  const dorsal = (u0, u1, h, shape, extra = {}) => {
    const bb = K.at((u0 + u1) / 2);
    if (finGlow) bb.layer('glow');
    ridgeFin(bb, body, { u0, u1, h, shape, col: fc, col2: fcD, n: 4, ...extra });
    bb.layer('main');
  };
  const anal = (u0, u1, h, shape, extra = {}) => dorsal(u0, u1, h, shape, { sign: -1, ...extra });
  if (cod) {
    dorsal(0.28, 0.44, dh, FIN.lobe, { n: 3 }); dorsal(0.47, 0.65, dh * 0.95, FIN.lobe, { n: 3 }); dorsal(0.69, 0.86, dh * 0.75, FIN.lobe, { n: 3 });
    anal(0.5, 0.66, dh * 0.8, FIN.lobe, { n: 3 }); anal(0.7, 0.86, dh * 0.65, FIN.lobe, { n: 3 });
  } else if (tuna) {
    dorsal(0.28, 0.5, dh * 0.8, FIN.spiny, { n: 4, jag: 0.25 });
    dorsal(0.54, 0.62, dh * 1.7, FIN.sickle, { n: 2, sweep: 1.1 });
    anal(0.58, 0.66, dh * 1.5, FIN.sickle, { n: 2, sweep: 1.1 });
    const fl = P.C ?? P.fin;
    for (let i = 0; i < 4; i++) for (const sg of [1, -1]) {
      const u = 0.68 + i * 0.07, bb = K.at(u);
      const p0 = sg > 0 ? body.top(u, -0.003) : body.bot(u, -0.003), p1 = sg > 0 ? body.top(u + 0.045, -0.003) : body.bot(u + 0.045, -0.003);
      tri(bb, p0, p1, add(p1, [0, sg * 0.03, -0.012]), fl);
    }
  } else if (mola) {
    dorsal(0.62, 0.86, 0.36, FIN.tri, { n: 3, ts: [0, 0.3, 1], sweep: 0.55 });
    anal(0.62, 0.86, 0.34, FIN.tri, { n: 3, ts: [0, 0.3, 1], sweep: 0.55 });
  } else if (kind === 'deep') {
    const tall = idol || r.chance(0.25);
    dorsal(0.2, 0.9, dh * (tall ? 1.3 : 0.9), tall ? FIN.back : FIN.sail, { n: 6, jag: tall ? 0 : 0.18, sweep: tall ? 0.9 : 0.3 });
    anal(0.5, 0.9, dh * (tall ? 1.3 : 0.85), tall ? FIN.back : FIN.lobe, { n: 4, sweep: tall ? 0.9 : 0.3 });
    if (is(/idol/)) dorsal(0.36, 0.5, 0.42, FIN.sickle, { n: 2, sweep: 1.5, col: WHITE, col2: WHITE });
    if (is(/dory/)) for (let i = 0; i < 4; i++) { const u = 0.26 + i * 0.07, p = body.top(u); spike(b, p, add(p, [0, 0.2 - i * 0.02, -0.1]), 0.006, P.fin, 3); }
  } else if (longfin || rattail) {
    dorsal(rattail ? 0.3 : 0.2, 0.97, dh * (is(/mahi/) ? 1.25 : 0.85), FIN.long, { n: 7, jag: 0.15, sweep: 0.25, shape: is(/mahi/) ? FIN.spiny : FIN.long });
    anal(0.45, 0.97, dh * 0.7, FIN.long, { n: 5, sweep: 0.25 });
  } else if (robust || is(/lionfish/)) {
    dorsal(0.25, 0.6, dh * (is(/lionfish/) ? 1.9 : 1), FIN.spiny, { n: 6, jag: is(/lionfish/) ? 0.75 : 0.4, sweep: 0.2 });
    dorsal(0.6, 0.86, dh * 1.1, FIN.lobe, { n: 3, sweep: 0.5 });
    anal(0.6, 0.84, dh * 0.9, FIN.lobe, { n: 3, sweep: 0.5 });
  } else if (pike) {
    dorsal(0.72, 0.9, dh * 1.2, FIN.tri, { n: 3, sweep: 0.6 }); anal(0.72, 0.9, dh * 1.1, FIN.tri, { n: 3, sweep: 0.6 });
    if (is(/barracuda/)) dorsal(0.36, 0.46, dh * 1.1, FIN.tri, { n: 2, sweep: 0.5 });
  } else if (sturgeon) {
    dorsal(0.76, 0.92, 0.07, FIN.tri, { n: 3, sweep: 0.7 }); anal(0.8, 0.92, 0.05, FIN.tri, { n: 2, sweep: 0.7 });
  } else {
    const two = (K.seed >>> 7) % 3;
    if (kind === 'slim') {
      const u0 = r.range(0.4, 0.5);
      dorsal(u0, u0 + 0.16, dh * 1.2, FIN.tri, { n: 3, sweep: 0.6 });
      if (two === 0) dorsal(u0 + 0.22, u0 + 0.32, dh * 0.8, FIN.tri, { n: 2, sweep: 0.6 });
      anal(0.66, 0.82, dh, FIN.tri, { n: 3, sweep: 0.6 });
    } else if (two) {
      dorsal(0.27, 0.5, dh, FIN.spiny, { n: 4, jag: 0.3, sweep: 0.3 });
      dorsal(0.55, 0.8, dh * 0.95, FIN.lobe, { n: 3, sweep: 0.5 });
      anal(0.58, 0.8, dh * 0.85, FIN.lobe, { n: 3, sweep: 0.5 });
    } else {
      dorsal(0.36, 0.62, dh * 1.25, FIN.tri, { n: 3, ts: [0, 0.3, 0.65, 1], sweep: 0.55 });
      anal(0.6, 0.78, dh * 0.9, FIN.tri, { n: 3, sweep: 0.6 });
    }
    if (salmon && kind === 'fish') dorsal(0.82, 0.87, 0.03, FIN.lobe, { n: 2, sweep: 1 });
  }

  // --- paired fins -----------------------------------------------------------
  const pl = kind === 'slim' ? r.range(0.09, 0.12) : kind === 'deep' ? r.range(0.12, 0.16) : r.range(0.13, 0.18);
  if (winged) {
    const cols = P.pat === 'tips' || P.pat === 'tiger' || P.pat === 'spots' ? [P.B, P.fin2] : [P.fin2, P.finD];
    sideFins(K, body, { u: 0.27, a: 0.5, len: is(/flying/) ? 0.4 : 0.3, n: 4, root: 0.06, dirA: [0.95, -0.25, 0.1], dirB: [0.35, 0.3, 0.95], cols, layer: finGlow ? 'glow' : null });
  } else {
    sideFins(K, body, { u: mola ? 0.36 : 0.26, a: kind === 'deep' ? 0.55 : 0.6, len: tuna ? pl * 1.25 : pl, n: 2, dirA: tuna ? [0.6, 0.0, 0.8] : [0.5, -0.25, 0.85], dirB: tuna ? [0.5, 0.35, 0.9] : [0.4, 0.55, 0.75], layer: finGlow ? 'glow' : null });
  }
  if (!mola && !rattail) sideFins(K, body, { u: kind === 'slim' ? 0.45 : 0.36, a: 0.9, da: 0.04, len: pl * 0.7, n: 1, dirA: [0.25, 0.8, 0.35], dirB: [0.1, 0.5, 0.9], root: 0.05 });

  // --- head ------------------------------------------------------------------
  let er0 = lerp(0.044, 0.025, big) * (kind === 'slim' ? 0.8 : 1);
  if (is(/squirrel|barreleye|hollow|gloom|hatchet|lantern|rattail/)) er0 *= 1.35;
  if (is(/barreleye/)) {
    // see-through dome with green eyes looking straight up
    bump(b, body.top(0.13, -0.01), [0, 1, 0.2], 0.075, 0.05, 0.04, mixHex(P.A, 0xbfe8ff, 0.55), mixHex(P.A, 0xdff4ff, 0.7), 6);
    for (const s of [1, -1]) eyeAt(K, b, add(body.top(0.13), [s * 0.025, 0.035, 0]), [0, 1, 0], 0.022, { glow: true });
  } else eyes(K, body, lerp(0.1, 0.14, nose), kind === 'deep' ? 0.3 : 0.36, er0);
  face(K, body, { teeth: toothy ? 4 : 0, mouthU: toothy ? 0.11 : 0.085, toothLen: is(/viper|fang|thousand/) ? 0.26 : 0.12, mouthA: kind === 'deep' ? 0.52 : 0.6, mouthW: kind === 'deep' ? 0.06 : 0.09 });
  if (beak) { const n0 = body.rings[0].c; spike(b, add(n0, [0, 0, -0.03]), add(n0, [0, -0.005, r.range(0.16, 0.22)]), 0.016, shade(P.A, 0.85), 4, P.belly); }
  if (cod || sturgeon || is(/mullet|gurnard|ling|goat/)) { const c = body.pt(0.07, 1, 1); for (const s of sturgeon || is(/mullet/) ? [1, -1] : [0]) tri(b, add(c, [s * 0.012, 0.004, 0.008]), add(c, [s * 0.012, 0.004, -0.008]), add(c, [s * 0.02, -0.05, -0.02]), P.belly); }
  if (is(/hump|sheephead|parrot|mahi/)) bump(b, body.top(0.14, -0.02), norm([0, 1, 0.5]), wm * 0.8, 0.04, wm * 0.5, P.A, P.back, 5);
  if (is(/remora/)) body.paint(b, 0.04, 0.24, 0, 0.16, 1, P.belly, 0.005), body.paint(b, 0.04, 0.24, 0, 0.16, -1, P.belly, 0.005);
  if (is(/blenny/)) for (const s of [1, -1]) spike(b, body.pt(0.1, 0.12, s), add(body.pt(0.1, 0.12, s), [s * 0.02, 0.05, 0]), 0.008, P.B, 3);
  if (is(/gilthead|wishfish/)) body.paint(b, 0.06, 0.09, 0, 0.3, 1, P.B, 0.005), body.paint(b, 0.06, 0.09, 0, 0.3, -1, P.B, 0.005);

  // --- pattern extras --------------------------------------------------------
  if (sturgeon) {
    dotRow(K, body, { a: 0.02, n: 7, u0: 0.2, u1: 0.72, size: 0.022, col: P.B, sides: [1] });
    dotRow(K, body, { a: 0.5, n: 8, u0: 0.24, u1: 0.9, size: 0.018, col: P.B });
  }
  if (P.pat === 'spots') {
    if (is(/dory/)) { for (const s of [1, -1]) { body.dot(b, 0.45, 0.5, s, 0.06, P.B, 0.006); body.dot(b, 0.45, 0.5, s, 0.075, mixHex(P.A, 0xffffff, 0.5), 0.004); } } else spots(K, body, { n: kind === 'deep' ? 8 : 9, a1: kind === 'deep' ? 0.7 : 0.6, size: kind === 'slim' ? 0.016 : 0.022 });
  }
  if (K.glow) {
    dotRow(K, body, { a: kind === 'deep' ? 0.72 : 0.62, n: kind === 'deep' ? 6 : 8, u0: 0.18, u1: 0.92, size: kind === 'slim' ? 0.016 : 0.022, col: P.B, layer: 'glow' });
    if (P.C || (K.seed & 1)) dotRow(K, body, { a: 0.22, n: 5, u0: 0.28, u1: 0.85, size: 0.018, col: P.C ?? P.B, layer: 'glow' });
  }
  if (is(/lamp|glowbelly/)) dotRow(K, body, { a: 0.85, n: 5, u0: 0.25, u1: 0.8, size: 0.03, col: P.B, layer: 'glow' });
  if (is(/bonefin/)) for (let i = 0; i < 6; i++) for (const s of [1, -1]) body.paint(K.at(0.3 + i * 0.09), 0.3 + i * 0.09, 0.32 + i * 0.09, 0.15, 0.7, s, P.B, 0.005);
  if (K.menace && sp.shape === 'fish') for (let i = 0; i < 3; i++) body.paint(b, 0.3 + i * 0.12, 0.36 + i * 0.12, 0.2 + i * 0.05, 0.23 + i * 0.05, i % 2 ? 1 : -1, P.light, 0.005);
  K.anim = { amp: mola ? 0.2 : 0.42, yaw: 0.07, freq: lerp(9, 3.2, big) };
}


// Open jaws on the first ring of a body: gums, dark throat and teeth along the rim.
// The body should be lofted with `open: true` and a warp that pulls the mouth corners back.
function maw(K, b, body, o = {}) {
  const R0 = body.rings[0], n = body.n, U = R0.f.U;
  const throat = o.throat ?? mix3(body.rings[1].c, body.rings[2].c, 0.4);
  const inner = R0.pts.map((p) => mix3(p, throat, o.lip ?? 0.16));
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    quad(b, R0.pts[k], R0.pts[k1], inner[k1], inner[k], o.gum ?? GUM);
    tri(b, inner[k], inner[k1], throat, MOUTH);
    const [ja] = body.idx[k], [jb] = body.idx[k1];
    const am = (body.angs[ja] + body.angs[jb]) / 2, upper = am < PI / 2;
    const nT = o.teeth ?? 2, len = (upper ? o.lenUp ?? 0.05 : o.lenDn ?? 0.06);
    if (!nT) continue;
    const corner = Math.sin(am); // teeth shrink toward the mouth corners
    if (o.glowTeeth) b.layer('glow');
    for (let i = 0; i < nT; i++) {
      const p0 = mix3(R0.pts[k], R0.pts[k1], (i + 0.08) / nT), p1 = mix3(R0.pts[k], R0.pts[k1], (i + 0.92) / nT), mid = mix3(p0, p1, 0.5);
      const l = len * (1.1 - 0.75 * corner) * (i % 2 ? 0.75 : 1);
      const tip = add(mad(mid, U, upper ? -l : l), mul(sub(throat, mid), 0.06));
      tri(b, p0, p1, tip, o.toothCol ?? TOOTH);
    }
    b.layer('main');
  }
  K.mouth = mix3(R0.c, throat, 0.3);
}
// Ring warp for a maw: mouth corners pulled back by `back`, lower jaw pushed forward by `under`.
const jawWarp = (back, under = 0, drop = 0) => (p, u, sx, sy) => {
  if (u > 1e-6) return p;
  const c = Math.abs(sx);
  return [p[0], p[1] - (sy < 0 ? drop * (1 - c) : 0), p[2] - back * Math.pow(c, 0.8) + (sy < 0 ? under * (1 - c) : 0)];
};

// ---------------------------------------------------------------------------
// Archetype: shark
function buildShark(K) {
  const { sp, rng: r, P, b, t } = K, is = K.is;
  const cat = is(/catshark|hound|leopard/), thresher = is(/thresher/), goblin = is(/goblin/), ghost = is(/ghost/);
  const fat = is(/megalodon|white|tiger|salmon|shocktooth/), slow = is(/greenland/);
  let hm = r.range(0.084, 0.098), wm = hm * r.range(0.95, 1.08), nose = r.range(0.07, 0.13), peak = r.range(0.28, 0.35), ped = 0.13;
  if (cat) { hm *= 0.8; wm *= 0.86; }
  if (fat || slow) { hm *= 1.2; wm *= 1.15; }
  if (ghost) { nose = 0.45; peak = 0.17; ped = 0.03; hm *= 1.15; }
  if (slow) nose = 0.28;
  const Lb = thresher ? 0.58 : ghost ? 0.96 : 0.78;
  const body = stdBody(K, {
    Lb, ht: tear(hm, nose, peak, ped, 0.8, 1.5), hb: tear(hm * 0.74, nose * 0.7, peak * 1.05, ped, 0.8, 1.5), w: tear(wm, nose * 1.7, peak * 0.9, 0.1, 0.7, 1.25),
    angs: [0, 42, 82, 128, 180], tailU: 0.74, stripeN: 6, duty: 0.36, skin: { u0: 0.14, tigerA: 1.7 },
  });
  const end = body.rings[body.rings.length - 1].c;
  const fin = P.pat === 'tips' ? P.B : shade(P.A, 0.86), finD = shade(fin, 0.86);
  const shark = (tt) => (tt < 0.55 ? tt / 0.55 : lerp(1, 0.14, (tt - 0.55) / 0.45));
  const tsh = [0, 0.55, 0.8, 1];
  if (ghost) {
    caudal(t, end, 0.004, { type: 'point', len: 0.02, span: 0.01, col: fin });
    ridgeFin(t, body, { u0: 0.74, u1: 0.99, h: 0.035, shape: FIN.long, n: 4, col: fin, col2: finD });
    ridgeFin(b, body, { u0: 0.42, u1: 0.74, h: 0.045, shape: FIN.long, n: 4, col: fin, col2: finD });
    ridgeFin(b, body, { u0: 0.2, u1: 0.33, h: 0.17, shape: shark, ts: tsh, sweep: 0.5, col: fin, col2: finD });
    const sp0 = body.top(0.2); spike(b, sp0, add(sp0, [0, 0.19, -0.05]), 0.008, P.light, 3);
    sideFins(K, body, { u: 0.2, a: 0.66, len: 0.32, n: 3, root: 0.08, dirA: [0.95, 0.05, 0.3], dirB: [0.3, 0.25, 0.95], cols: [fin, finD] });
    sideFins(K, body, { u: 0.44, a: 0.85, len: 0.12, n: 1, dirA: [0.6, 0.4, 0.6], dirB: [0.2, 0.4, 0.9], cols: [fin] });
  } else {
    caudal(t, end, hm * ped, { type: 'hetero', len: thresher ? 0.82 : cat ? 0.25 : r.range(0.25, 0.29), span: thresher ? 0.3 : cat ? 0.11 : r.range(0.2, 0.25), low: thresher ? 0.45 : fat ? 1.15 : 1, col: fin, col2: finD });
    const d0 = cat ? 0.5 : slow ? 0.44 : r.range(0.32, 0.38), dh = cat ? 0.085 : slow ? 0.07 : r.range(0.15, 0.185) * (fat ? 1.08 : 1);
    ridgeFin(b, body, { u0: d0, u1: d0 + (cat ? 0.11 : 0.15), h: dh, shape: shark, ts: tsh, sweep: 0.75, col: fin, col2: finD });
    ridgeFin(K.at(0.75), body, { u0: cat ? 0.72 : 0.7, u1: cat ? 0.81 : 0.77, h: cat ? 0.065 : 0.045, shape: shark, ts: tsh, sweep: 0.8, col: fin, col2: finD });
    ridgeFin(K.at(0.75), body, { u0: 0.72, u1: 0.79, h: 0.04, shape: shark, ts: tsh, sweep: 0.8, sign: -1, col: finD, col2: finD });
    const pl = (cat ? 0.15 : is(/blue|thresher/) ? 0.3 : r.range(0.21, 0.26)) * (slow ? 0.7 : 1);
    sideFins(K, body, { u: 0.27, a: 0.72, len: pl, n: 2, root: 0.1, da: 0.03, dirA: [0.85, 0.3, 0.45], dirB: [0.35, 0.3, 0.95], cols: [fin, finD], lenFn: (tt) => 1 - 0.55 * tt });
    sideFins(K, body, { u: 0.6, a: 0.88, len: 0.08, n: 1, root: 0.05, da: 0.02, dirA: [0.6, 0.5, 0.5], dirB: [0.2, 0.4, 0.9], cols: [finD] });
  }
  // head: small dark eye, gill slits, underslung mouth
  const er = lerp(0.03, 0.017, K.big) * (ghost ? 2 : 1);
  eyes(K, body, ghost ? 0.09 : 0.1, 0.42, er, { pupil: ghost ? 0.6 : 0.78, bulge: 0.3 });
  const teeth = K.menace || fat || is(/shock|goblin/);
  for (const s of [1, -1]) {
    if (!ghost) for (let i = 0; i < (cat ? 4 : 5); i++) body.paint(b, 0.185 + i * 0.019, 0.192 + i * 0.019, 0.42, 0.7, s, shade(P.A, 0.55), 0.004);
    body.paint(b, 0.045, 0.15, 0.74, 0.82, s, MOUTH, 0.004);
    if (teeth) {
      if (K.glow) b.layer('glow');
      for (let i = 0; i < 5; i++) { const ua = 0.05 + i * 0.02; tri(b, body.pt(ua, 0.74, s, 0.006), body.pt(ua + 0.02, 0.74, s, 0.006), body.pt(ua + 0.01, 0.86, s, 0.012), K.glow ? P.B : TOOTH); }
      b.layer('main');
    }
  }
  if (goblin) { // blade snout over a protruding jaw
    const n0 = body.rings[0].c, a0 = body.pt(0.06, 0.25, 1), a1 = body.pt(0.06, 0.25, -1), tip = add(n0, [0, 0.03, 0.2]);
    tri(b, a0, a1, tip, P.A); tri(b, a0, add(n0, [0, -0.01, 0]), tip, shade(P.A, 0.85)); tri(b, a1, add(n0, [0, -0.01, 0]), tip, shade(P.A, 0.85));
  }
  if (P.pat === 'spots') spots(K, body, { n: 10, a1: 0.55, size: 0.02 });
  if (K.glow) {
    dotRow(K, body, { a: 0.5, n: 9, u0: 0.3, u1: 0.95, size: 0.02, col: P.B, layer: 'glow' });
    for (const s of [1, -1]) for (let i = 0; i < 5; i++) body.paint(b.layer('glow'), 0.186 + i * 0.019, 0.191 + i * 0.019, 0.42, 0.7, s, P.B, 0.006), b.layer('main');
  }
  if (is(/scar/) || sp.hostile) for (let i = 0; i < 4; i++) { const u = 0.3 + i * 0.11, s = i % 2 ? 1 : -1; body.paint(K.at(u + 0.03), u, u + 0.07, 0.12 + (i % 3) * 0.08, 0.15 + (i % 3) * 0.08, s, P.light, 0.005); }
  K.anim = { amp: 0.36, yaw: 0.08, freq: lerp(6, 2.4, K.big) };
}

// ---------------------------------------------------------------------------
// Archetype: bill  (marlin, sailfish, swordfish)
function buildBill(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const sail = is(/sail/), sword = is(/sword|spear|horn/);
  const hm = r.range(0.086, 0.1) + K.big * 0.012, wm = hm * 0.62, Lb = 0.62;
  const body = stdBody(K, {
    Lb, ht: tear(hm, 0.2, 0.32, 0.09, 0.75, 1.6), hb: tear(hm * 0.9, 0.22, 0.34, 0.09, 0.75, 1.6), w: tear(wm, 0.26, 0.28, 0.1, 0.75, 1.2),
    tailU: 0.76, stripeN: 7, duty: 0.28, skin: { tigerA: 1.5 },
  });
  const end = body.rings[body.rings.length - 1].c, n0 = body.rings[0].c;
  // bill
  const bl = sword ? r.range(0.34, 0.4) : r.range(0.24, 0.3), glow = K.glow;
  const tip = add(n0, [0, 0.012, bl]);
  if (glow) b.layer('glow');
  if (is(/horn/)) { // spiral horn in alternating bands
    for (let i = 0; i < 5; i++) { const p0 = mix3(add(n0, [0, 0.005, -0.03]), tip, i / 5), p1 = mix3(add(n0, [0, 0.005, -0.03]), tip, (i + 1) / 5); tube(b, [p0, p1], [0.024 * (1 - i / 5.5), 0.024 * (1 - (i + 1) / 5.5)], i % 2 ? P.B : WHITE, { angs: [0, 90, 180] }); }
  } else spike(b, add(n0, [0, 0.005, -0.03]), tip, 0.024, glow ? P.B : shade(P.A, 0.8), 4, glow ? (P.C ?? P.B) : shade(P.A, 0.62));
  b.layer('main');
  spike(b, add(n0, [0, -0.018, -0.03]), add(n0, [0, -0.02, 0.07]), 0.016, P.belly, 3);
  // fins
  const fin = P.fin, finD = P.finD;
  caudal(t, end, hm * 0.1, { len: r.range(0.15, 0.18), span: r.range(0.24, 0.3), fork: 0.82, thin: 0.66, col: fin, col2: finD });
  for (const s of [1, -1]) tri(t, mad(end, [s, 0, 0], 0.004), add(end, [s * 0.035, 0, 0.03]), add(end, [0, 0, 0.07]), finD); // peduncle keels
  if (sail) ridgeFin(b, body, { u0: 0.13, u1: 0.74, h: r.range(0.27, 0.32), shape: FIN.sail, n: 9, jag: 0.12, sweep: 0.2, col: fin, col2: finD });
  else if (sword) ridgeFin(b, body, { u0: 0.16, u1: 0.3, h: r.range(0.19, 0.23), shape: (tt) => (tt < 0.4 ? tt / 0.4 : lerp(1, 0.1, (tt - 0.4) / 0.6)), ts: [0, 0.4, 0.75, 1], sweep: 1.0, col: fin, col2: finD });
  else ridgeFin(b, body, { u0: 0.13, u1: 0.74, h: r.range(0.16, 0.2), shape: FIN.marlin, ts: [0, 0.06, 0.12, 0.24, 0.4, 0.6, 0.8, 1], jag: 0, sweep: 0.5, col: fin, col2: finD });
  ridgeFin(K.at(0.85), body, { u0: 0.8, u1: 0.88, h: 0.05, shape: FIN.sickle, n: 2, sweep: 1, col: fin, col2: finD });
  ridgeFin(b, body, { u0: 0.56, u1: 0.68, h: 0.1, shape: FIN.sickle, n: 2, sweep: 1, sign: -1, col: fin, col2: finD });
  ridgeFin(K.at(0.85), body, { u0: 0.8, u1: 0.88, h: 0.045, shape: FIN.sickle, n: 2, sweep: 1, sign: -1, col: fin, col2: finD });
  sideFins(K, body, { u: 0.24, a: 0.66, len: r.range(0.2, 0.25), n: 1, root: 0.06, da: 0.03, dirA: [0.55, 0.45, 0.7], dirB: [0.3, 0.4, 0.95], cols: [P.fin2] });
  for (const s of [1, -1]) { const p = body.pt(0.3, 0.96, s); tri(b, p, add(p, [0, 0, -0.03]), add(p, [s * 0.03, -0.1, -0.2]), P.fin2); }
  eyes(K, body, 0.075, 0.4, lerp(0.032, 0.022, K.big));
  face(K, body, { noMouth: true, gillU: 0.2 });
  if (P.pat === 'spots') spots(K, body, { n: 9, a1: 0.5, size: 0.02 });
  if (glow) {
    dotRow(K, body, { a: 0.5, n: 8, u0: 0.2, u1: 0.95, size: 0.022, col: P.B, layer: 'glow' });
    dotRow(K, body, { a: 0.2, n: 5, u0: 0.3, u1: 0.8, size: 0.018, col: P.C ?? P.B, layer: 'glow' });
  }
  if (P.pat === 'bands') for (const s of [1, -1]) ; // flank band is drawn by the skin
  K.mouth = add(n0, [0, -0.02, 0.02]);
  K.anim = { amp: 0.36, yaw: 0.06, freq: lerp(6, 3, K.big) };
}

// ---------------------------------------------------------------------------
// Archetype: puffer  (puffers, boxfish, lumpsuckers and other swimming balls)
function buildPuffer(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const box = is(/box/), lump = is(/lump/), star = is(/star/);
  const spiny = is(/porcupine|spin|lightning|star|lantern/) || (!box && !lump && r.chance(0.5));
  const hm = r.range(0.27, 0.31) * (lump ? 0.9 : 1), wm = hm * r.range(0.9, 1.0), Lb = 0.82;
  const ef = box ? 0.28 : 0.6;
  const body = stdBody(K, {
    Lb, us: [0, 0.05, 0.15, 0.3, 0.46, 0.62, 0.76, 0.87, 0.95, 1],
    ht: tear(hm, 0.24, 0.42, 0.13, ef, box ? 0.45 : 1.3), hb: tear(hm * (lump ? 0.8 : 1), 0.24, 0.44, 0.13, ef, box ? 0.45 : 1.3), w: tear(wm, 0.3, 0.4, 0.1, ef, box ? 0.45 : 1.2),
    angs: box ? [0, 45, 90, 135, 180] : [0, 40, 80, 125, 180], sqx: box ? 0.45 : 1, sqy: box ? 0.45 : 1, tailU: 0.87, stripeN: 4,
  });
  const end = body.rings[body.rings.length - 1].c;
  const gl = K.glow;
  caudal(t, end, hm * 0.12, { type: 'round', len: 0.15, span: 0.1, col: P.fin, col2: P.finD });
  ridgeFin(b, body, { u0: 0.7, u1: 0.85, h: 0.1, shape: FIN.lobe, n: 3, sweep: 0.7, col: P.fin, col2: P.finD });
  ridgeFin(b, body, { u0: 0.72, u1: 0.85, h: 0.08, shape: FIN.lobe, n: 3, sweep: 0.7, sign: -1, col: P.fin, col2: P.finD });
  sideFins(K, body, { u: 0.4, a: 0.52, len: 0.14, n: 3, root: 0.05, dirA: [0.9, -0.5, 0.3], dirB: [0.8, 0.6, 0.5] });
  if (lump) ridgeFin(b, body, { u0: 0.2, u1: 0.62, h: 0.09, shape: FIN.lobe, n: 4, sweep: 0.1, col: P.A, col2: P.back });
  eyes(K, body, 0.13, 0.32, lerp(0.07, 0.05, K.big), { side: 0.35, pupil: 0.5 });
  // beak
  const n0 = body.rings[0];
  for (let k = 0; k < body.n; k++) tri(b, mad(n0.c, [0, 0, 1], 0.012), mad(n0.pts[k], [0, 0, 1], 0.006), mad(n0.pts[(k + 1) % body.n], [0, 0, 1], 0.006), WHITE);
  body.paint(b, 0.0, 0.05, 0.46, 0.54, 1, MOUTH, 0.008); body.paint(b, 0.0, 0.05, 0.46, 0.54, -1, MOUTH, 0.008);
  if (spiny) {
    const sc = gl ? (star ? P.C ?? P.B : P.B) : mixHex(P.A, 0xffffff, 0.7), sl = star ? 0.14 : r.range(0.05, 0.08);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) for (const s of [1, -1]) {
      if (j === 0 && s < 0) continue;
      const u = 0.24 + i * 0.13 + (j % 2) * 0.05, a = j === 0 ? 0 : 0.06 + j * 0.2 + (i % 2) * 0.04;
      if (u > 0.82 || (Math.abs(u - 0.4) < 0.08 && Math.abs(a - 0.55) < 0.12)) continue;
      const bb = K.at(u), p = body.pt(u, a, s, -0.004), nn = norm(add(body.nrm(u, a, s), [0, 0, -0.35]));
      if (gl) bb.layer('glow');
      spike(bb, p, mad(p, nn, sl * (star && (i + j) % 2 ? 0.55 : 1)), star ? 0.022 : 0.016, sc, 3);
      bb.layer('main');
    }
  }
  if (lump) for (let i = 0; i < 4; i++) for (const a of [0.25, 0.55]) for (const s of [1, -1]) { const u = 0.26 + i * 0.14; bump(K.at(u), body.pt(u, a, s, -0.003), body.nrm(u, a, s), 0.028, 0.02, 0.012, P.A, P.light, 4); }
  if (P.pat === 'spots') spots(K, body, { n: 8, u0: 0.2, u1: 0.82, a0: 0.05, a1: 0.7, size: 0.035, eye: is(/unblinking|eyed/) });
  if (gl) {
    dotRow(K, body, { a: 0.62, n: 5, u0: 0.22, u1: 0.8, size: 0.04, col: P.B, layer: 'glow' });
    dotRow(K, body, { a: 0.25, n: 4, u0: 0.28, u1: 0.74, size: 0.035, col: P.C ?? P.B, layer: 'glow' });
  }
  K.anim = { amp: 0.5, yaw: 0.1, freq: 7 };
}

// ---------------------------------------------------------------------------
// Archetype: angler  (a mouth with a fish loosely attached, and a lantern)
function buildAngler(K) {
  const { sp, rng: r, P, b, t } = K, is = K.is;
  const monk = is(/monk/), gulper = is(/gulper|gapejaw/), many = is(/thousand|mother/);
  const hm = monk ? 0.13 : r.range(0.2, 0.25), wm = monk ? 0.26 : hm * r.range(0.78, 0.92), Lb = gulper ? 0.9 : 0.76;
  const gape = (monk ? 0.07 : r.range(0.1, 0.13)) * (gulper || K.menace ? 1.35 : 1), jaw = 0.17;
  const ht = curve([[0, gape * 0.55], [jaw, hm * 0.95], [0.36, hm], [0.6, hm * 0.72], [0.82, hm * (gulper ? 0.16 : 0.3)], [1, hm * (gulper ? 0.04 : 0.2)]]);
  const hb = curve([[0, gape], [jaw, hm * 0.95], [0.36, hm * 0.95], [0.6, hm * 0.6], [0.82, hm * (gulper ? 0.14 : 0.26)], [1, hm * (gulper ? 0.04 : 0.2)]]);
  const w = curve([[0, wm * 0.8], [jaw, wm], [0.34, wm * 0.98], [0.6, wm * 0.55], [0.82, wm * 0.16], [1, wm * 0.08]]);
  const body = stdBody(K, {
    Lb, us: [0, jaw, 0.3, 0.45, 0.6, 0.73, 0.84, 0.93, 1], ht, hb, w, angs: [0, 45, 90, 135, 180], open: true, tailU: 0.73,
    warp: jawWarp(jaw * Lb * 0.92, 0.07, 0.02), skin: { u0: 0.2 },
  });
  const tl = K.menace ? 1.3 : 1;
  maw(K, b, body, { teeth: 2, lenUp: 0.075 * tl, lenDn: 0.1 * tl, glowTeeth: false, lip: 0.14 });
  const end = body.rings[body.rings.length - 1].c;
  if (gulper) caudal(t, end, 0.01, { type: 'point', len: 0.06, span: 0.01, col: P.fin });
  else caudal(t, end, hm * 0.2, { type: 'round', len: 0.2, span: 0.13, col: P.fin, col2: P.finD });
  ridgeFin(K.at(0.8), body, { u0: 0.66, u1: gulper ? 0.98 : 0.88, h: 0.08, shape: gulper ? FIN.long : FIN.lobe, n: 3, sweep: 0.6, col: P.fin, col2: P.finD });
  ridgeFin(K.at(0.8), body, { u0: 0.7, u1: gulper ? 0.98 : 0.88, h: 0.06, shape: gulper ? FIN.long : FIN.lobe, n: 3, sweep: 0.6, sign: -1, col: P.fin, col2: P.finD });
  sideFins(K, body, { u: 0.5, a: 0.55, len: 0.13, n: 2, root: 0.05, dirA: [0.9, -0.2, 0.4], dirB: [0.6, 0.5, 0.7] });
  eyes(K, body, jaw + 0.03, 0.2, lerp(0.034, 0.024, K.big), { side: 0.3, glow: K.glow });
  // lure(s)
  const lureCol = K.glow ? P.B : P.C ?? 0xfff2a8;
  const lure = (u, hgt, fwd, rr, col) => {
    const p0 = body.top(u, -0.01), p3 = add(p0, [0, hgt * 0.62, fwd]);
    tube(b, [p0, add(p0, [0, hgt * 0.8, fwd * 0.2]), add(p0, [0, hgt, fwd * 0.62]), p3], [0.012, 0.009, 0.007, 0.006], P.dark, { smooth: true, segs: 4, angs: [0, 120], ref: [1, 0, 0] });
    b.layer('glow').sphere(p3[0], p3[1] - rr * 0.5, p3[2], rr, col, 5); b.layer('main');
  };
  lure(jaw + 0.06, r.range(0.2, 0.26), r.range(0.26, 0.34), K.menace ? 0.05 : 0.042, lureCol);
  if (many) { lure(0.42, 0.2, 0.1, 0.03, P.C ?? lureCol); lure(0.56, 0.17, -0.02, 0.026, lureCol); for (const s of [1, -1]) { const p = body.pt(0.34, 0.3, s); tube(b, [p, add(p, [s * 0.1, 0.1, 0.03])], [0.008, 0.005], P.dark); b.layer('glow').sphere(p[0] + s * 0.1, p[1] + 0.1, p[2] + 0.03, 0.024, P.C ?? lureCol, 4); b.layer('main'); } }
  if (P.pat === 'spots') spots(K, body, { n: 7, u0: 0.24, u1: 0.8, size: 0.028 });
  if (K.glow) {
    dotRow(K, body, { a: 0.6, n: many ? 8 : 5, u0: 0.26, u1: 0.86, size: 0.026, col: P.B, layer: 'glow' });
    if (many || sp.hostile) dotRow(K, body, { a: 0.3, n: 6, u0: 0.3, u1: 0.82, size: 0.022, col: P.C ?? P.B, layer: 'glow' });
  }
  if (monk) for (let i = 0; i < 5; i++) for (const s of [1, -1]) { const p = body.pt(0.14 + i * 0.08, 0.5, s); tri(b, p, add(p, [0, 0, -0.04]), add(p, [s * 0.04, -0.01, -0.03]), P.fin); }
  K.anim = { amp: 0.4, yaw: 0.08, freq: lerp(5, 2.5, K.big) };
}

// ---------------------------------------------------------------------------
// Archetype: flat  (flatfish lying on their side, both eyes on top)
function buildFlat(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const sole = is(/sole/), round = is(/turbot|brill|dab|mirage/), hal = is(/halibut/);
  const wm = sole ? r.range(0.17, 0.2) : round ? r.range(0.3, 0.35) : hal ? r.range(0.2, 0.23) : r.range(0.23, 0.28);
  const Lb = 0.8, under = P.pat === 'belly' ? P.B : mixHex(P.A, 0xf4f0e4, 0.75);
  const body = stdBody(K, {
    Lb, us: [0, 0.04, 0.11, 0.2, 0.32, 0.45, 0.58, 0.7, 0.8, 0.9, 1],
    w: tear(wm, sole ? 0.5 : 0.16, sole ? 0.3 : hal ? 0.36 : 0.42, 0.15, sole ? 0.6 : 0.85, hal ? 1.5 : 1.15),
    ht: tear(0.045, 0.35, 0.34, 0.3), hb: tear(0.024, 0.4, 0.34, 0.3), angs: [0, 55, 90, 180], sqy: 0.6, tailU: 0.8,
    skin: { tint: (c, i, j) => (j === 2 ? under : c) },
  });
  const end = body.rings[body.rings.length - 1].c;
  // fringe of fins round the body, horizontal tail fan
  const fw = r.range(0.05, 0.075);
  for (const s of [1, -1]) {
    let pe = null, po = null;
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const tt = i / n, u = lerp(0.07, 0.9, tt), e = body.pt(u, 0.5, s, -0.005);
      const o = add(e, [s * fw * Math.pow(Math.sin(PI * Math.min(1, tt * 1.1 + 0.03)), 0.5), -0.004, -fw * 0.5 * tt]);
      if (pe) quad(K.at(u - 0.04), pe, e, o, po, i % 2 ? P.fin : P.finD);
      pe = e; po = o;
    }
  }
  const tl = r.range(0.19, 0.23), ts = r.range(0.13, 0.17);
  fanFin(t, end, [-ts / tl * 1.1, 0, -1], [ts / tl * 1.1, 0, -1], tl, 4, (i) => (i % 2 ? P.fin : P.finD), (tt) => (hal ? 1.05 - 0.2 * Math.sin(PI * tt) : 0.85 + 0.15 * Math.sin(PI * tt)));
  // both eyes on the +X half
  const er = lerp(0.034, 0.024, K.big);
  for (const [u, a] of [[0.12, 0.1], [0.17, 0.36]]) {
    const p = body.pt(u, a, 1, -0.004);
    bump(b, p, [0, 1, 0], er * 1.3, er * 0.7, er * 1.05, P.back, P.back, 5);
    eyeAt(K, b, add(p, [0, er * 0.65, 0]), norm([0.25, 1, 0.25]), er, { bulge: 0.5 });
  }
  body.paint(b, 0.0, 0.06, 0.2, 0.3, 1, shade(P.A, 0.45), 0.005);
  for (const s of [1, -1]) body.paint(b, 0.215, 0.228, 0.04, 0.34, s, shade(P.A, 0.7), 0.004);
  if (P.pat === 'spots') spots(K, body, { n: 8, u0: 0.26, u1: 0.9, a0: 0.04, a1: 0.42, size: 0.026 });
  if (K.glow) {
    spots(K, body, { n: 7, u0: 0.26, u1: 0.9, a0: 0.04, a1: 0.42, size: 0.03, layer: 'glow' });
    dotRow(K, body, { a: 0.46, n: 6, u0: 0.2, u1: 0.85, size: 0.022, col: P.C ?? P.B, layer: 'glow' });
  }
  K.anim = { amp: 0.25, yaw: 0.05, freq: 4 };
}

// ---------------------------------------------------------------------------
// Archetype: ray  (skates, mantas, torpedoes: a flat disc with a whip tail)
function buildRay(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const manta = is(/manta|gullwing|lacewing/), torpedo = is(/torpedo/), angel = is(/angelshark/);
  const wm = manta ? r.range(0.6, 0.68) : torpedo ? 0.3 : angel ? 0.3 : r.range(0.36, 0.43);
  const Ld = manta ? 0.5 : torpedo ? 0.56 : 0.6, pk = manta ? 0.42 : torpedo ? 0.48 : r.range(0.46, 0.54);
  const w = manta ? curve([[0, wm * 0.2], [0.12, wm * 0.3], [pk, wm], [0.72, wm * 0.3], [1, wm * 0.06]])
    : torpedo ? (u) => wm * Math.max(0.12, Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.47) / 0.5, 2))))
      : angel ? curve([[0, wm * 0.35], [0.1, wm * 0.5], [0.3, wm * 0.62], [pk, wm], [0.66, wm * 0.42], [0.8, wm * 0.5], [1, wm * 0.12]])
        : curve([[0, wm * 0.03], [pk * 0.5, wm * r.range(0.46, 0.6)], [pk, wm], [lerp(pk, 1, 0.5), wm * 0.52], [1, wm * 0.1]]);
  const th = manta ? 0.06 : 0.05;
  const sweep = manta ? 0.42 : torpedo ? 0 : r.range(0.08, 0.18), dih = manta ? 0.14 : -0.03;
  const under = P.pat === 'belly' ? P.B : mixHex(P.A, 0xf4f0e4, 0.72);
  const body = stdBody(K, {
    Lb: Ld, us: [0, 0.06, 0.16, 0.3, 0.42, 0.54, 0.66, 0.78, 0.9, 1],
    w, ht: curve([[0, 0.016], [0.2, th], [0.5, th * 1.1], [1, th * 0.5]]), hb: curve([[0, 0.012], [0.3, th * 0.5], [1, th * 0.35]]),
    angs: [0, 26, 62, 90, 180], sqy: 2.2, tailU: 1.5,
    warp: (p, u, sx) => [p[0], p[1] + dih * w(u) * sx * sx, p[2] - sweep * w(u) * sx * sx],
    skin: { tint: (c, i, j) => (j === 3 ? under : P.pat === 'tips' && j === 2 ? P.B : c) },
  });
  const end = body.rings[body.rings.length - 1].c;
  K.tailU = 2; K.setPivot(end);
  // tail
  const fin = P.pat === 'tips' ? P.B : shade(P.A, 0.8);
  if (torpedo || angel) {
    const tb = tube(t, [end, add(end, [0, 0, -0.2]), add(end, [0, 0, -0.34])], [0.05, 0.03, 0.014], (i, j) => (j === 1 ? under : P.A), { angs: [0, 90, 180] });
    caudal(t, add(end, [0, 0, -0.33]), 0.014, { type: torpedo ? 'round' : 'hetero', len: 0.14, span: 0.09, col: fin, col2: shade(fin, 0.85) });
    ridgeFin(t, tb, { u0: 0.3, u1: 0.55, h: 0.06, shape: FIN.tri, n: 2, sweep: 0.6, col: fin }); ridgeFin(t, tb, { u0: 0.62, u1: 0.84, h: 0.05, shape: FIN.tri, n: 2, sweep: 0.6, col: fin });
  } else {
    const tlen = manta ? 0.5 : r.range(0.36, 0.46);
    const tb = tube(t, [end, add(end, [0, 0, -tlen * 0.5]), add(end, [0, -0.005, -tlen])], [manta ? 0.016 : 0.026, 0.012, 0.003], (i, j) => (j === 1 ? under : P.back), { angs: [0, 90, 180], segs: 3 });
    if (!manta) {
      ridgeFin(t, tb, { u0: 0.62, u1: 0.76, h: 0.035, shape: FIN.tri, n: 2, sweep: 0.5, col: fin }); ridgeFin(t, tb, { u0: 0.8, u1: 0.93, h: 0.03, shape: FIN.tri, n: 2, sweep: 0.5, col: fin });
      if (is(/thorn|skate|oracle/)) for (let i = 0; i < 5; i++) { const p = tb.top(0.08 + i * 0.1); spike(t, p, add(p, [0, 0.022, -0.012]), 0.007, P.light, 3); }
    }
  }
  // pelvic lobes
  for (const s of [1, -1]) { const p0 = body.pt(0.9, 0.5, s, -0.01), p1 = body.pt(1, 0.5, s, -0.004); tri(b, p0, add(p1, [s * 0.05, -0.006, -0.075]), add(end, [0, -0.004, -0.05]), fin); tri(b, p0, add(end, [0, -0.004, -0.05]), end, fin); }
  // eyes on top (+ spiracles), manta gets head fins and side eyes
  const er = lerp(0.03, 0.022, K.big);
  if (manta) {
    for (const s of [1, -1]) {
      const p0 = body.pt(0.0, 0.42, s), p1 = body.pt(0.07, 0.48, s);
      quad(b, p0, add(p0, [s * 0.01, -0.01, 0.11]), add(p1, [s * 0.03, -0.015, 0.1]), p1, P.A);
      eyeAt(K, b, body.pt(0.09, 0.47, s, -0.004), norm([s, 0.35, 0.2]), er);
    }
    for (const s of [1, -1]) body.paint(b, 0.0, 0.02, 0.0, 0.4, s, MOUTH, 0.004);
  } else {
    const eu = angel ? 0.12 : torpedo ? 0.16 : 0.24;
    for (const s of [1, -1]) {
      const p = add(body.top(eu, -0.006), [s * 0.05, -0.008, 0]);
      bump(b, p, [0, 1, 0], er * 1.25, er * 0.6, er, P.back, P.back, 5);
      eyeAt(K, b, add(p, [0, er * 0.55, 0]), norm([s * 0.45, 1, 0.2]), er, { bulge: 0.45 });
      const q = add(body.top(eu + 0.07, 0.003), [s * 0.055, -0.006, 0]);
      tri(b, add(q, [-0.012, 0, 0]), add(q, [0.012, 0, 0]), add(q, [0, -0.002, -0.03]), shade(P.A, 0.5));
    }
  }
  if (is(/thorn/)) for (let i = 0; i < 4; i++) { const p = body.top(0.4 + i * 0.14); spike(b, p, add(p, [0, 0.025, -0.012]), 0.008, P.light, 3); }
  if (P.pat === 'spots') spots(K, body, { n: 9, u0: 0.2, u1: 0.88, a0: 0.05, a1: 0.44, size: 0.028, eye: is(/oracle/) });
  if (K.glow) {
    for (const s of [1, -1]) for (let i = 0; i < 7; i++) { const u = 0.3 + i * 0.09; b.layer('glow'); body.dot(b, u, 0.46, s, 0.026, i % 2 ? P.B : P.C ?? P.B, 0.006); body.dot(b, u + 0.04, 0.3, s, 0.018, P.B, 0.006); b.layer('main'); }
    t.layer('glow'); for (const s of [1, -1]) ribbon(t, [add(end, [s * 0.03, 0, 0]), add(end, [s * 0.07, -0.01, -0.2]), add(end, [s * 0.04, -0.02, -0.4])], [1, 0, 0], (tt) => 0.012 * (1 - tt), () => P.B); t.layer('main');
  }
  K.mouth = add(body.rings[0].c, [0, -0.01, -0.02]);
  K.anim = { amp: 0.3, yaw: 0.04, freq: 3 };
}

// ---------------------------------------------------------------------------
// Archetype: eel  (long sinuous bodies: eels, morays, lampreys, gulpers)
function buildEel(K) {
  const { sp, rng: r, P, b, t } = K, is = K.is;
  const gulper = is(/gulper/), lamprey = is(/lamprey/), hag = is(/hagfish/), moray = is(/moray|wolf/), codish = is(/ling|eelpout|sandeel/);
  let rad = r.range(0.034, 0.046) * (moray ? 1.25 : codish ? 0.95 : 1), head = moray ? 1.35 : gulper ? 2.6 : r.range(1.05, 1.25);
  if (is(/sandeel/)) rad *= 0.8;
  const waves = r.range(1.05, 1.45), amp = r.range(0.07, 0.1) * (codish ? 0.6 : 1), ph = r.range(0, TAU), L = 1;
  const env = (u) => Math.pow(Math.min(1, u * 2.2), 1.6);
  const x0 = (u) => amp * Math.sin(u * waves * TAU + ph) * env(u);
  const path = (u) => [x0(u), 0.012 * Math.sin(u * 9 + ph), -u * L];
  const open = moray || gulper || K.menace, jaw = gulper ? 0.09 : 0.05;
  const wC = curve([[0, rad * head * (open ? 0.8 : 0.45)], [0.045, rad * head * 0.95], [0.09, rad * head], [0.16, rad * (gulper ? 1.1 : 0.94)], [0.5, rad], [0.85, rad * 0.5], [1, rad * 0.1]]);
  const hC = curve([[0, rad * head * (open ? (gulper ? 1.0 : 0.6) : 0.4)], [0.045, rad * head * 0.9], [0.09, rad * head * 1.05], [0.16, rad * (gulper ? 1.1 : 1)], [0.5, rad * 1.05], [0.85, rad * 0.75], [1, rad * 0.2]]);
  const body = stdBody(K, {
    Lb: L, path, us: [0, jaw, 0.09, 0.14, ...linspace(0.2, 1, 12)], w: wC, ht: hC, hb: hC,
    angs: open ? [0, 45, 90, 135, 180] : [0, 60, 120, 180], tailU: 0.66, open, stripeN: 9, s0: 0.14, duty: 0.4, tigerN: 14,
    warp: open ? jawWarp(jaw * L * 0.9, gulper ? 0.03 : 0.012, gulper ? 0.05 : 0.01) : null, skin: { u0: 0.12, u1: 1 },
  });
  if (open) maw(K, b, body, { teeth: gulper ? 3 : 2, lenUp: rad * head * 0.5, lenDn: rad * head * 0.55, lip: 0.2 });
  const last = body.us.length - 1, end = body.rings[last].c;
  // fins: a long low fringe that runs round the tail
  if (!hag) {
    const fh = rad * r.range(0.9, 1.3);
    for (const [u0, u1, sign, bb] of [[moray ? 0.12 : 0.24, 0.66, 1, b], [0.66, 0.995, 1, t], [0.46, 0.66, -1, b], [0.66, 0.995, -1, t]]) {
      if (lamprey && u0 < 0.5) continue;
      ridgeFin(bb, body, { u0, u1, h: fh * (sign > 0 ? 1 : 0.75), shape: bb === b ? (tt) => Math.min(1, tt * 5) : (tt) => Math.min(1, (1 - tt) * 4 + 0.25), n: bb === b ? 6 : 5, sweep: 0.3, sign, col: P.fin, col2: P.finD });
    }
    if (!moray && !lamprey && !gulper) sideFins(K, body, { u: 0.15, a: 0.6, len: rad * 2, n: 1, root: 0.02, dirA: [0.6, 0.1, 0.7], dirB: [0.3, 0.6, 0.7] });
  }
  if (lamprey) { // sucker disc ringed with teeth, gill pores
    const R0 = body.rings[0];
    for (let k = 0; k < body.n; k++) { const p0 = R0.pts[k], p1 = R0.pts[(k + 1) % body.n]; tri(b, add(R0.c, [0, 0, -0.01]), p0, p1, MOUTH); tri(b, mix3(p0, p1, 0.2), mix3(p0, p1, 0.8), mix3(mix3(p0, p1, 0.5), R0.c, 0.6), TOOTH); }
    dotRow(K, body, { a: 0.42, n: 7, u0: 0.08, u1: 0.2, size: 0.01, col: P.B });
  }
  if (hag) for (const s of [1, -1]) for (const dy of [0.01, -0.012]) { const p = body.pt(0.005, 0.5, s); tri(b, p, add(p, [0, 0.008, -0.01]), add(p, [s * 0.03, dy, 0.035]), P.fin); }
  if (!hag) eyes(K, body, gulper ? 0.03 : 0.05, 0.3, rad * (gulper ? 0.5 : 0.46) * Math.min(head, 1.4), { side: 0.4 });
  if (!open && !lamprey) face(K, body, { mouthU: 0.06, gillU: 0.13, mouthA: 0.56, teeth: is(/wolf|ling/) ? 3 : 0 });
  if (codish) { const c = body.pt(0.03, 1, 1); tri(b, add(c, [0, 0.004, 0.006]), add(c, [0, 0.004, -0.006]), add(c, [0, -0.04, -0.015]), P.belly); }
  if (P.pat === 'spots') spots(K, body, { n: 14, u0: 0.14, u1: 0.95, a0: 0.05, a1: 0.6, size: rad * 0.5 });
  if (K.glow) { // lightning zigzag down the flank
    dotRow(K, body, { a: (u) => 0.4 + 0.22 * Math.sin(u * 60), n: 16, u0: 0.12, u1: 0.96, size: rad * 0.55, col: P.B, layer: 'glow', len: 1.8 });
    dotRow(K, body, { a: 0.02, n: 8, u0: 0.2, u1: 0.9, size: rad * 0.4, col: P.B, layer: 'glow', sides: [1] });
  }
  if (P.pat === 'tips') { // glowing / coloured tail tip
    if (sp.zone >= 8) t.layer('glow');
    t.sphere(end[0], end[1], end[2], rad * 0.75, P.B, 5); spike(t, end, add(end, [0, rad * 1.6, -rad * 1.4]), rad * 0.5, P.B, 3);
    t.layer('main');
  }
  K.anim = { amp: 0.45, yaw: 0.1, freq: lerp(5, 2.5, K.big) };
}


// --- helpers for the many-limbed ---------------------------------------------
// Walk a path from `start`: n steps of total length len along dirFn(s).
function crawl(start, len, n, dirFn) {
  const pts = [start];
  let p = start;
  for (let i = 0; i < n; i++) { p = mad(p, norm(dirFn((i + 0.5) / n)), len / n); pts.push(p); }
  return pts;
}
// Push a local frame at pos with +Z along fwd.
function orient(b, pos, fwd, up = [0, 1, 0]) {
  const z = norm(fwd), x = norm(cross(up, z)), y = cross(z, x);
  b.push();
  b.m.multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z)).setPosition(pos[0], pos[1], pos[2]));
}
// Pincer: palm + fixed finger + raised finger, pointing along fwd. s = overall length.
function claw(b, pos, fwd, s, colTop, colLow, colTip, open = 0.45, up = [0, 1, 0]) {
  orient(b, pos, fwd, up);
  const palm = new Body({ us: [0, 0.35, 0.75, 1], path: (u) => [0, 0, s * 0.6 * (1 - u)], straight: true, w: curve([[0, s * 0.14], [0.35, s * 0.24], [0.75, s * 0.2], [1, s * 0.09]]), ht: curve([[0, s * 0.13], [0.35, s * 0.2], [0.75, s * 0.16], [1, s * 0.08]]), angs: [0, 60, 120, 180] });
  palm.emit(b, 0, 3, (i, j) => (j === 2 ? colLow : colTop));
  palm.cap(b, 3, colLow);
  spike(b, [0, -s * 0.05, s * 0.52], [0, -s * 0.02, s], s * 0.11, colTip, 4, shade(colTip, 0.85));
  spike(b, [0, s * 0.07, s * 0.5], [0, s * (0.05 + open * 0.3), s * 0.97], s * 0.09, colTip, 4, shade(colTip, 0.85));
  b.pop();
}

// ---------------------------------------------------------------------------
// Archetype: squid  (mantle first, arms trailing)
function buildSquid(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const vamp = is(/vampire/), giant = is(/giant|colossal/);
  const Lm = vamp ? 0.4 : 0.52, rm = vamp ? 0.12 : r.range(0.072, 0.09) * (giant ? 1.1 : 1);
  const prof = curve([[0, 0.008], [0.1, rm * 0.5], [0.45, rm * 0.92], [0.8, rm], [1, rm * 0.82]]);
  const body = new Body({ us: [0, 0.1, 0.28, 0.5, 0.75, 0.92, 1], path: (u) => [0, 0, -u * Lm], straight: true, r: prof, angs: [0, 60, 120, 180] });
  body.emit(b, 0, 6, skinFn(K, body, { u0: 0.1 }));
  body.cap(b, 6, P.dark);
  // head
  const hz = -Lm + 0.015, hl = 0.11, hr = rm * 0.66;
  const head = new Body({ us: [0, 0.5, 1], path: (u) => [0, 0, hz - u * hl], straight: true, r: curve([[0, hr * 0.9], [0.5, hr * 1.1], [1, hr * 0.8]]), angs: [0, 60, 120, 180] });
  head.emit(b, 0, 2, () => P.A); head.cap(b, 2, P.dark);
  for (const s of [1, -1]) eyeAt(K, b, head.pt(0.5, 0.45, s, -0.004), norm([s, 0.15, 0.05]), giant ? 0.05 : 0.042, { pupil: 0.55, glow: K.glow && vamp, glowCol: 0xff4a4a });
  // fins at the mantle tip
  const fw = vamp ? 0.1 : r.range(0.1, 0.15), fu = vamp ? 0.4 : r.range(0.32, 0.45);
  for (const s of [1, -1]) {
    if (vamp) { const p = body.pt(0.3, 0.3, s); fanFin(b, p, [s * 0.9, 0.5, 0.3], [s * 0.7, 0.3, -0.7], 0.11, 2, (i) => (i ? P.finD : P.fin)); continue; }
    const p0 = body.pt(0.03, 0.5, s, -0.003), p1 = body.pt(fu, 0.5, s, -0.003), tip = add(body.pt(fu * 0.62, 0.5, s), [s * fw, 0, 0]);
    tri(b, p0, tip, body.pt(fu * 0.5, 0.5, s, -0.003), P.fin); tri(b, body.pt(fu * 0.5, 0.5, s, -0.003), tip, p1, P.finD);
  }
  // arms + two long tentacles
  const H = [0, 0, hz - hl];
  K.setPivot(H);
  const al = vamp ? 0.34 : r.range(0.3, 0.38), arms = [];
  for (let k = 0; k < 8; k++) {
    const ph = ((k + 0.5) / 8) * TAU, c = Math.cos(ph), sn = Math.sin(ph), S = add(H, [c * hr * 0.55, sn * hr * 0.55, 0.01]);
    const sp = vamp ? 0.2 : 0.07 + 0.04 * hash1(k, K.seed), wv = 0.03 * (hash1(k + 9, K.seed) - 0.5);
    const pts = [S, add(S, [c * sp * 0.5 + wv, sn * sp * 0.5, -al * 0.35]), add(S, [c * sp * 0.9 - wv, sn * sp * 0.8, -al * 0.7]), add(S, [c * sp, sn * sp * 0.8 + wv, -al])];
    arms.push(tube(t, pts, [0.02, 0.015, 0.009, 0.003], (i, j) => (j === 1 ? P.belly : P.A), { smooth: true, segs: 3, angs: [0, 120] }));
    if (K.glow) { t.layer('glow'); const e = pts[3]; spike(t, add(e, [0, 0, 0.03]), add(e, [0, 0, -0.02]), 0.012, P.B, 3); t.layer('main'); }
  }
  if (vamp) for (let k = 0; k < 8; k++) { const a = arms[k], c = arms[(k + 1) % 8]; quad(t, a.ctr(0), a.ctr(0.5), c.ctr(0.5), c.ctr(0), shade(P.A, 0.7)); quad(t, a.ctr(0.5), a.ctr(0.85), c.ctr(0.85), c.ctr(0.5), shade(P.A, 0.55)); }
  else for (const s of [1, -1]) {
    const tl = giant ? 0.78 : r.range(0.52, 0.66), S = add(H, [s * hr * 0.4, -0.01, 0]);
    const pts = [S, add(S, [s * 0.05, 0.02, -tl * 0.35]), add(S, [s * 0.11, -0.01, -tl * 0.72]), add(S, [s * 0.07, 0.01, -tl])];
    tube(t, pts, [0.012, 0.008, 0.007, 0.007], () => P.A, { smooth: true, segs: 4, angs: [0, 120] });
    const e = pts[3]; // club
    quad(t, add(e, [0, 0, 0.03]), add(e, [s * 0.035, 0, -0.04]), add(e, [0, 0, -0.13]), add(e, [-s * 0.035, 0, -0.04]), P.pat === 'belly' ? P.B : P.belly);
  }
  if (P.pat === 'spots') spots(K, body, { n: 7, u0: 0.15, u1: 0.95, a0: 0.05, a1: 0.7, size: 0.02 });
  if (K.glow) { dotRow(K, body, { a: 0.4, n: 6, u0: 0.18, u1: 0.92, size: 0.024, col: P.B, layer: 'glow' }); dotRow(K, body, { a: 0.02, n: 4, u0: 0.25, u1: 0.85, size: 0.02, col: P.B, layer: 'glow', sides: [1] }); }
  K.tailU = 2;
  K.mouth = H;
  K.anim = { amp: 0.16, yaw: 0.03, freq: 3, pulse: 0.02 };
}

// Curling arm lying roughly in the horizontal plane (octopus / kraken).
function curlArm(K, bld, O, ang, len, r0, o = {}) {
  const sgn = o.curl ?? 1, ph = o.ph ?? 0, tight = o.tight ?? 20;
  const pts = crawl(O, len, 14, (s) => {
    const h = ang + 0.35 * Math.sin(s * 4 + ph) * (o.wave ?? 1) + sgn * Math.pow(Math.max(0, s - 0.58), 2) * tight;
    return [Math.sin(h), (o.dy ?? -0.25) * Math.cos(s * 5 + 0.3) * (1 - s), Math.cos(h)];
  });
  return tube(bld, pts, [r0, r0 * 0.8, r0 * 0.55, r0 * 0.3, r0 * 0.1], (i, j) => (j >= (o.low ?? 2) ? K.P.B : i % 2 && o.ring ? shade(K.P.A, 0.88) : K.P.A), { smooth: true, segs: o.segs ?? 7, angs: o.angs ?? [0, 72, 144] });
}
// Arm rearing up out of the plane and hooking over at the tip.
function rearArm(K, bld, O, ang, len, r0, o = {}) {
  const d = [Math.sin(ang), 0, Math.cos(ang)], side = cross([0, 1, 0], d);
  const pts = crawl(O, len, 14, (s) => {
    const p = lerp(o.p0 ?? 1.2, o.p1 ?? -0.2, s) - Math.pow(Math.max(0, s - 0.55), 2) * (o.tight ?? 11);
    return add(add(mul(d, Math.cos(p)), [0, Math.sin(p), 0]), mul(side, 0.2 * Math.sin(s * 5 + (o.ph ?? 0))));
  });
  return tube(bld, pts, [r0, r0 * 0.85, r0 * 0.6, r0 * 0.34, r0 * 0.1], (i, j) => (j >= 2 ? K.P.B : K.P.A), { smooth: true, segs: o.segs ?? 8, angs: [0, 72, 144], ref: side });
}

// ---------------------------------------------------------------------------
// Archetype: octo
function buildOcto(K) {
  const { rng: r, P, b, t } = K;
  const mr = r.range(0.15, 0.18);
  const mant = new Body({
    us: [0, 0.12, 0.3, 0.5, 0.72, 0.9, 1], path: (u) => [0, 0.07 + 0.11 * Math.sin(u * 2.2), 0.1 - u * 0.44],
    w: curve([[0, mr * 0.5], [0.15, mr * 0.62], [0.3, mr * 0.6], [0.6, mr], [0.85, mr * 0.75], [1, mr * 0.1]]),
    ht: curve([[0, mr * 0.4], [0.15, mr * 0.55], [0.3, mr * 0.55], [0.6, mr * 0.95], [0.85, mr * 0.7], [1, mr * 0.1]]),
  });
  mant.emit(b, 0, 6, skinFn(K, mant, { u0: 0.3 }));
  mant.cap(b, 0, P.A);
  for (const s of [1, -1]) {
    const p = mant.pt(0.14, 0.2, s, -0.01);
    bump(b, p, norm([s * 0.5, 1, 0.1]), 0.04, 0.035, 0.03, P.A, P.A, 5);
    eyeAt(K, b, add(p, [s * 0.016, 0.03, 0.004]), norm([s * 0.8, 0.5, 0.35]), 0.032, { pupil: 0.5 });
  }
  if (P.pat === 'spots') spots(K, mant, { n: 7, u0: 0.3, u1: 0.95, a0: 0.05, a1: 0.7, size: 0.03 });
  const O = [0, 0.02, 0.04];
  K.setPivot(O); K.tailU = 2;
  for (let k = 0; k < 8; k++) {
    const ang = ((k + 0.5) / 8) * TAU, back = Math.cos(ang) < 0;
    curlArm(K, back ? t : b, O, ang, r.range(0.44, 0.54), 0.05, { curl: k % 2 ? 1 : -1, ph: k * 1.7, segs: 7, ring: true });
  }
  b.sphere(O[0], O[1] + 0.01, O[2], 0.09, P.A, 6, 0.05, 0.09, { botColor: P.B });
  K.mouth = [0, 0.03, 0.14];
  K.anim = { amp: 0.14, yaw: 0.03, freq: 2.2 };
}

// ---------------------------------------------------------------------------
// Archetype: kraken
function buildKraken(K) {
  const { rng: r, P, b, t } = K;
  const mr = r.range(0.13, 0.16), ML = 0.6, eyeCol = P.C ?? P.B;
  const mant = new Body({
    us: [0, 0.08, 0.2, 0.34, 0.5, 0.66, 0.8, 0.92, 1], path: (u) => [0, 0.07 + 0.22 * Math.pow(u, 1.3), 0.08 - u * ML],
    w: curve([[0, mr * 0.55], [0.1, mr * 0.9], [0.22, mr * 0.82], [0.5, mr * 1.05], [0.8, mr * 0.7], [1, mr * 0.04]]),
    ht: curve([[0, mr * 0.45], [0.1, mr * 0.8], [0.22, mr * 0.75], [0.5, mr], [0.8, mr * 0.66], [1, mr * 0.04]]),
    angs: [0, 45, 90, 135, 180],
  });
  mant.emit(b, 0, 8, skinFn(K, mant, { u0: 0.24 }));
  mant.cap(b, 0, P.dark);
  // crown fins + spines on the mantle
  for (const s of [1, -1]) {
    const p0 = mant.pt(0.62, 0.5, s, -0.004), p1 = mant.pt(0.97, 0.5, s, -0.004), tip = add(mant.pt(0.82, 0.5, s), [s * 0.16, 0.02, -0.03]);
    tri(b, p0, tip, p1, P.fin); tri(b, p0, add(tip, [0, 0.0, 0.06]), tip, P.finD);
  }
  ridgeFin(b, mant, { u0: 0.2, u1: 0.98, h: 0.07, n: 10, shape: FIN.long, jag: 0.7, sweep: 0.6, col: P.accent, col2: shade(P.accent, 0.8) });
  // brow ridges and burning eyes
  for (const s of [1, -1]) {
    const p = mant.pt(0.1, 0.33, s, -0.006), n = norm([s * 0.8, 0.35, 0.5]);
    b.layer('glow'); bump(b, p, n, 0.042, 0.016, 0.026, eyeCol, PUPIL, 6); b.layer('main');
    const q = mant.pt(0.1, 0.16, s, 0.0);
    tri(b, add(q, [s * 0.05, -0.004, 0.05]), add(q, [-s * 0.01, 0.02, 0.03]), add(q, [s * 0.05, 0.02, -0.07]), P.dark);
    spike(b, mant.pt(0.16, 0.12, s), add(mant.pt(0.16, 0.12, s), [s * 0.05, 0.11, -0.08]), 0.02, P.light, 4, P.A);
  }
  if (P.pat === 'spots') spots(K, mant, { n: 9, u0: 0.24, u1: 0.95, a0: 0.1, a1: 0.7, size: 0.028 });
  if (P.C) dotRow(K, mant, { a: 0.55, n: 6, u0: 0.26, u1: 0.9, size: 0.022, col: P.C, layer: 'glow' });
  // beak
  const O = [0, 0.03, 0.06];
  K.setPivot(O); K.tailU = 2;
  spike(b, add(O, [0, 0.03, 0.0]), add(O, [0, -0.02, 0.1]), 0.04, 0x2a2420, 4, 0x3a3028);
  // ten arms: six sprawling on the surface, four rearing up
  const N = 10;
  for (let k = 0; k < N; k++) {
    const ang = lerp(-2.5, 2.5, k / (N - 1)), rear = k === 1 || k === 3 || k === 6 || k === 8;
    const back = Math.abs(ang) > 1.9, bld = back ? t : b;
    const S = add(O, [Math.sin(ang) * 0.06, 0, Math.cos(ang) * 0.06]);
    let arm;
    if (rear) arm = rearArm(K, bld, S, ang, r.range(0.5, 0.6), 0.05, { ph: k, p0: r.range(1.0, 1.25), tight: r.range(9, 13) });
    else arm = curlArm(K, bld, S, ang, r.range(0.56, 0.68), 0.052, { curl: k % 2 ? 1 : -1, ph: k * 2.1, segs: 8, tight: 16, dy: -0.12 });
    for (let i = 1; i < 6; i++) { const u = i / 6.5; spike(bld, arm.top(u, -0.004), mad(arm.top(u), arm.frame(u).U, 0.03 * (1 - u * 0.6)), 0.009, P.light, 3); }
    if (P.C) { bld.layer('glow'); for (let i = 1; i < 5; i++) arm.dot(bld, i / 5.2, 0.35, k % 2 ? 1 : -1, 0.014, P.C, 0.004); bld.layer('main'); }
  }
  b.sphere(O[0], O[1] + 0.02, O[2], 0.11, P.A, 6, 0.06, 0.11, { botColor: P.B });
  K.mouth = [0, 0.02, 0.14];
  K.anim = { amp: 0.1, yaw: 0.02, freq: 1.4 };
}

// ---------------------------------------------------------------------------
// Archetype: crab
function buildCrab(K) {
  const { sp, rng: r, P, b } = K, is = K.is;
  const spider = is(/spider|king|snow|kelp|bonethorn/), hermit = is(/hermit/), titan = sp.hostile, lob = is(/pelagic/);
  const cl = spider ? 0.4 : lob ? 0.42 : r.range(0.32, 0.38), cw = spider ? r.range(0.17, 0.2) : lob ? 0.11 : r.range(0.25, 0.3);
  const under = P.pat === 'belly' ? P.B : P.belly;
  const w = spider ? curve([[0, cw * 0.18], [0.3, cw * 0.6], [0.65, cw], [1, cw * 0.55]]) : curve([[0, cw * 0.6], [0.14, cw * 0.92], [0.32, cw], [0.7, cw * 0.82], [1, cw * 0.42]]);
  const hh = r.range(0.085, 0.11);
  const body = new Body({ us: [0, 0.12, 0.3, 0.52, 0.76, 1], path: (u) => [0, 0, cl * (0.5 - u)], straight: true, w, ht: curve([[0, hh * 0.35], [0.3, hh], [0.7, hh * 0.9], [1, hh * 0.3]]), hb: () => 0.045, angs: [0, 48, 84, 104, 180] });
  body.emit(b, 0, 5, skinFn(K, body, { u0: 0, u1: 1.1, halfU: 2, tint: (c, i, j) => (j >= 3 ? under : j === 2 ? shade(c, 0.85) : c) }));
  body.cap(b, 0, P.A); body.cap(b, 5, shade(P.A, 0.8));
  const tipCol = P.pat === 'tips' ? P.B : P.dark;
  // eye stalks
  for (const s of [1, -1]) {
    const p = add(body.pt(0.02, 0.3, s), [spider ? 0 : -s * w(0) * 0.3, 0, 0]);
    tube(b, [p, add(p, [s * 0.01, 0.055, 0.02])], [0.014, 0.012], P.A);
    eyeAt(K, b, add(p, [s * 0.01, 0.05, 0.02]), norm([s * 0.3, 0.5, 0.8]), 0.026, { bulge: 0.6 });
  }
  // legs
  const ll = (spider ? r.range(0.5, 0.6) : lob ? 0.3 : r.range(0.3, 0.36)) * (titan ? 1.1 : 1), lr = spider ? 0.02 : 0.026;
  for (const s of [1, -1]) for (let k = 0; k < 4; k++) {
    const u = 0.3 + k * 0.19, root = body.pt(u, 0.52, s, -0.03), th = lerp(-0.3, 0.95, k / 3) + (hash1(k * 2 + (s > 0 ? 1 : 0), K.seed) - 0.5) * 0.2;
    const d = [s * Math.cos(th), 0, -Math.sin(th)], len = ll * (k === 0 || k === 3 ? 0.88 : 1);
    const pts = [root, add(mad(root, d, len * 0.42), [0, 0.1 + len * 0.1, 0]), add(mad(root, d, len * 0.82), [0, 0.0, 0]), add(mad(root, d, len), [0, -0.13, 0])];
    tube(b, pts, [lr, lr * 0.85, lr * 0.6, 0.004], (i) => (i === 2 ? tipCol : i === 1 ? shade(P.A, 0.88) : P.A), { angs: [0, 120], ref: [0, 1, 0] });
  }
  // claws
  const cs = (spider ? 0.16 : r.range(0.2, 0.26)) * (titan ? 1.25 : 1), asym = (K.seed >>> 9) % 3 === 0 ? 1.35 : 1;
  for (const s of [1, -1]) {
    const k = cs * (s > 0 ? asym : 1), root = body.pt(0.1, 0.55, s, -0.03);
    const el = add(root, [s * (spider ? 0.14 : 0.1), 0.04, 0.1]), wr = add(el, [-s * 0.04, 0.02, spider ? 0.16 : 0.09]);
    tube(b, [root, el, wr], [0.036, 0.034, 0.03], P.A, { angs: [0, 90, 180], ref: [0, 1, 0] });
    claw(b, wr, [-s * 0.45, 0.1, 1], k, P.A, under, tipCol, 0.5);
  }
  // carapace dressing
  if (spider || titan || is(/breakwater|bonethorn|berg/)) {
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) { const u = 0.1 + i * 0.22, p = body.pt(u, 0.48, s); spike(b, p, add(p, [s * 0.05, 0.02, 0.01]), 0.014, tipCol === P.dark ? P.light : tipCol, 3); }
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const p = body.pt(0.3 + i * 0.22, 0.2, s); spike(b, p, add(p, [s * 0.01, titan ? 0.09 : 0.04, -0.01]), titan ? 0.03 : 0.014, tipCol === P.dark ? P.light : tipCol, 3); }
  }
  if (is(/coral/)) for (let i = 0; i < 5; i++) { // a little reef on its back
    const p = body.pt(0.25 + (i % 3) * 0.25, 0.1 + (i % 2) * 0.15, i % 2 ? 1 : -1), c = i % 2 ? P.B : P.C ?? P.B;
    tube(b, [p, add(p, [0.02, 0.09, 0]), add(p, [0.06, 0.15, 0.02])], [0.02, 0.016, 0.008], c); tube(b, [add(p, [0.02, 0.08, 0]), add(p, [-0.04, 0.14, -0.03])], [0.014, 0.006], c);
  }
  if (hermit) { // borrowed spiral shell
    const base = [0, 0.05, -cl * 0.2];
    orient(b, base, [0, 0.75, -0.65]);
    b.lathe(0, 0, 0, [[0.19, 0, P.B], [0.2, 0.06, P.B], [0.15, 0.14, shade(P.B, 0.85)], [0.16, 0.18, P.B], [0.1, 0.26, shade(P.B, 0.85)], [0.105, 0.29, P.B], [0.05, 0.36, shade(P.B, 0.85)], [0, 0.44, P.B]], P.B, 7);
    b.pop();
  }
  if (P.pat === 'spots') spots(K, body, { n: 6, u0: 0.15, u1: 0.9, a0: 0.05, a1: 0.42, size: 0.03, col: is(/coral/) ? P.C : P.B });
  K.tailU = 2; K.setPivot([0, 0, -cl / 2]);
  K.mouth = [0, 0, cl / 2 + 0.02];
  K.anim = { amp: 0, yaw: 0.05, freq: 3 };
}

// ---------------------------------------------------------------------------
// Archetype: shrimp  (shrimp, prawns, krill, lobsters, isopods)
function buildShrimp(K) {
  const { sp, rng: r, P, b, t } = K, is = K.is;
  const isopod = is(/isopod/), krill = is(/krill/), mantis = is(/mantis/);
  const lobster = !isopod && !krill && !mantis && sp.kg[1] > 0.3;
  const tipCol = P.pat === 'tips' ? P.B : shade(P.A, 0.7);
  const segCol = (k) => (P.pat === 'stripes' || P.pat === 'bands' ? (k % 2 ? P.B : P.A) : k % 2 ? shade(P.A, 0.86) : P.A);
  if (isopod) {
    const N = 9, wm = 0.21;
    const us = [0]; for (let k = 1; k <= N; k++) us.push(k / N - 0.004, k / N + 0.004); us.pop();
    const stepv = (u) => { const f = u * N, k = Math.min(N - 1, Math.floor(f + 1e-6)); return 1 - 0.1 * (f - k); };
    const body = new Body({ us, path: (u) => [0, 0, 0.4 - u * 0.8], straight: true, w: (u) => wm * Math.pow(Math.sin(PI * (0.08 + u * 0.86)), 0.55) * stepv(u), ht: (u) => 0.1 * Math.pow(Math.sin(PI * (0.1 + u * 0.82)), 0.6) * stepv(u), hb: () => 0.025, angs: [0, 45, 80, 100, 180] });
    const iS = 13; K.tailU = us[iS];
    const col = (i, j) => (j >= 3 ? P.belly : segCol(Math.floor(i / 2)));
    body.emit(b, 0, iS, col); K.setPivot(body.rings[iS].c); body.emit(t, iS, us.length - 1, col);
    body.cap(b, 0, P.A); body.cap(t, us.length - 1, P.A);
    for (const s of [1, -1]) {
      for (let k = 0; k < 7; k++) { const u = 0.16 + k * 0.1, p = body.pt(u, 0.55, s, -0.01); tri(K.at(u), p, add(p, [0, 0, -0.03]), add(p, [s * 0.07, -0.05, -0.02]), P.belly); }
      eyeAt(K, b, body.pt(0.04, 0.34, s, -0.003), norm([s * 0.6, 0.6, 0.5]), 0.03, { pupil: 0.8, white: 0x9aa0a8 });
      const a0 = body.pt(0.01, 0.4, s); ribbon(b, [a0, add(a0, [s * 0.08, 0.02, 0.08]), add(a0, [s * 0.2, 0, 0.04])], [0, 1, 0], (tt) => 0.008 * (1 - tt * 0.7), () => P.belly);
      fanFin(t, body.rings[us.length - 1].c, [s * 0.2, 0, -1], [s * 1, 0, -0.6], 0.09, 2, (i) => (i ? P.A : shade(P.A, 0.85)));
    }
    K.mouth = [0, 0, 0.41]; K.anim = { amp: 0.2, yaw: 0.04, freq: 4 };
    return;
  }
  // side profile: straight carapace, abdomen curling down
  const rC = krill ? 0.05 : lobster ? 0.078 : mantis ? 0.07 : r.range(0.064, 0.074);
  const curl = lobster ? 0.5 : krill ? 0.55 : mantis ? 0.35 : r.range(1.0, 1.4), cu = 0.4, N = 6;
  const pts = crawl([0, 0, 0], 0.78, 40, (s) => { const a = s < cu ? -0.12 * (1 - s / cu) : curl * Math.pow((s - cu) / (1 - cu), 1.2); return [0, -Math.sin(a), -Math.cos(a)]; });
  const path = (u) => { const f = clamp(u, 0, 1) * 40, i = Math.min(39, Math.floor(f)); return mix3(pts[i], pts[i + 1], f - i); };
  const us = [0, 0.04, 0.14, 0.28, cu - 0.004];
  for (let k = 0; k < N; k++) us.push(cu + ((1 - cu) * k) / N + 0.004, cu + ((1 - cu) * (k + 1)) / N - 0.004);
  const rad = (u) => {
    if (u < cu) return rC * curve([[0, 0.42], [0.1, 0.8], [0.5, 1], [1, 0.95]])(u / cu);
    const f = ((u - cu) / (1 - cu)) * N, k = Math.min(N - 1, Math.floor(f + 1e-6));
    return rC * lerp(0.9, 0.42, k / (N - 1)) * (1 - 0.1 * (f - k));
  };
  const body = new Body({ us, path, ref: [1, 0, 0], w: (u) => rad(u) * (lobster || mantis ? 1.05 : 0.82), ht: rad, hb: (u) => rad(u) * 0.75, angs: [0, 50, 105, 155] });
  const iS = 5 + 2 * 3; K.tailU = us[iS];
  const col = (i, j, s, u) => (j >= 3 ? P.belly : u < cu ? (j === 0 ? P.back : P.A) : segCol(Math.floor((i - 5) / 2) + 1));
  body.emit(b, 0, iS, col); K.setPivot(body.rings[iS].c); body.emit(t, iS, us.length - 1, col);
  body.cap(b, 0, P.A);
  const last = body.rings[us.length - 1], f1 = last.f;
  // tail fan
  const fanCol = mantis ? P.C ?? P.B : tipCol;
  for (const s of [1, -1]) fanFin(t, last.c, add(mul(f1.F, -1), mul(f1.R, s * 0.15)), add(mul(f1.F, -0.45), mul(f1.R, s)), rC * (lobster ? 2.1 : 1.8), 2, (i) => (i ? shade(fanCol, 0.85) : fanCol));
  tri(t, mad(last.c, f1.R, rC * 0.3), mad(last.c, f1.R, -rC * 0.3), mad(last.c, f1.F, -rC * 2), P.A);
  // head: rostrum, stalked eyes, antennae
  const n0 = body.rings[0].c, top0 = body.top(0.04);
  spike(b, add(top0, [0, -0.01, -0.02]), add(top0, [0, 0.02, krill ? 0.05 : lobster ? 0.07 : 0.13]), 0.012, P.A, 3);
  for (const s of [1, -1]) {
    const e = body.pt(0.03, 0.3, s);
    tube(b, [e, add(e, [s * 0.025, 0.012, 0.02])], [0.01, 0.01], P.A);
    eyeAt(K, b, add(e, [s * 0.025, 0.012, 0.02]), norm([s, 0.2, 0.3]), krill ? 0.03 : mantis ? 0.032 : 0.024, { pupil: 0.72, bulge: 0.7 });
    const a0 = add(n0, [s * 0.02, 0.0, 0]), al = lobster ? 0.75 : krill ? 0.4 : 0.62;
    ribbon(b, [a0, add(a0, [s * 0.07, 0.07, 0.13]), add(a0, [s * 0.17, 0.11, 0.02]), add(a0, [s * 0.24, 0.09, -al * 0.45]), add(a0, [s * 0.27, 0.03, -al])], norm([s * 0.3, 1, 0]), (tt) => 0.009 * (1 - tt * 0.75), () => tipCol);
    ribbon(b, [add(a0, [0, 0.01, 0]), add(a0, [s * 0.03, 0.04, 0.12])], [1, 0, 0], (tt) => 0.006 * (1 - tt * 0.6), () => tipCol);
    // walking legs and swimmerets
    for (let k = 0; k < (lobster ? 4 : 5); k++) { const u = 0.12 + k * 0.06, p = body.pt(u, 0.86, s); tri(b, p, add(p, [0, 0, -0.022]), add(p, [s * (lobster ? 0.09 : 0.03), -rC * (lobster ? 1.1 : 1.5), 0.03 - k * 0.012]), tipCol); }
    for (let k = 0; k < 4; k++) { const u = cu + ((1 - cu) * (k + 0.5)) / N, p = body.pt(u, 0.9, s), f = body.frame(u); tri(K.at(u), p, mad(p, f.F, -0.03), add(mad(p, f.U, -rC * 0.8), mul(f.F, -0.035)), P.belly); }
    if (lobster) {
      const root = body.pt(0.1, 0.78, s), el = add(root, [s * 0.1, -0.01, 0.1]), wr = add(el, [s * 0.02, 0.02, 0.14]);
      tube(b, [root, el, wr], [0.03, 0.028, 0.026], P.A, { angs: [0, 90, 180], ref: [0, 1, 0] });
      claw(b, wr, [-s * 0.12, 0.06, 1], (s > 0 ? 0.3 : 0.25) * (K.menace || is(/thunder/) ? 1.2 : 1), P.A, P.belly, P.pat === 'tips' ? P.B : P.A, 0.5);
    }
    if (mantis) { const root = body.pt(0.1, 0.7, s), el = add(root, [s * 0.05, -0.02, 0.12]); tube(b, [root, el, add(el, [s * 0.01, 0.05, -0.06])], [0.03, 0.036, 0.02], P.B, { angs: [0, 90, 180], ref: [0, 1, 0], cap: true }); }
  }
  if (P.pat === 'spots') spots(K, body, { n: 7, u0: 0.08, u1: 0.9, a0: 0.05, a1: 0.5, size: rC * 0.3, eye: is(/eyed/) });
  if (K.glow) dotRow(K, body, { a: 0.6, n: 7, u0: 0.1, u1: 0.92, size: rC * 0.36, col: P.B, layer: 'glow' });
  K.mouth = add(n0, [0, -0.01, 0.01]);
  K.anim = { amp: 0.3, yaw: 0.04, freq: lobster ? 3 : 7 };
}

// ---------------------------------------------------------------------------
const ARCH = {
  fish: buildFinfish, slim: buildFinfish, deep: buildFinfish,
  shark: buildShark, bill: buildBill, puffer: buildPuffer, angler: buildAngler, flat: buildFlat, ray: buildRay, eel: buildEel,
  squid: buildSquid, octo: buildOcto, kraken: buildKraken, crab: buildCrab, shrimp: buildShrimp,
};

function finish(K) {
  const { sp } = K;
  const group = new THREE.Group();
  group.name = 'fish:' + sp.id;
  const body = K.b.build(); body.name = 'body';
  const tail = K.t.build(); tail.name = 'tail';
  const box = new THREE.Box3(), tmp = new THREE.Box3(), piv = new THREE.Vector3(...K.pivot);
  for (const m of body.children) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
  for (const m of tail.children) { m.geometry.computeBoundingBox(); box.union(tmp.copy(m.geometry.boundingBox).translate(piv)); }
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const s = 1 / Math.max(size.x, size.z, 1e-6);
  for (const m of body.children) { m.geometry.translate(-c.x, -c.y, -c.z); m.geometry.scale(s, s, s); }
  for (const m of tail.children) m.geometry.scale(s, s, s);
  tail.position.copy(piv).sub(c).multiplyScalar(s);
  group.add(body, tail);
  group.userData = {
    id: sp.id, length: 1, height: size.y * s, width: size.x * s, depth: size.z * s,
    mouth: new THREE.Vector3(...K.mouth).sub(c).multiplyScalar(s),
    tailPivot: tail.position.clone(),
    anim: { amp: 0.4, yaw: 0.06, freq: 5, phase: (K.seed % 628) / 100, pulse: 0, ...K.anim },
  };
  return group;
}

export function buildFish(sp) {
  let K = makeKit(sp);
  try {
    (ARCH[sp.shape] ?? buildFinfish)(K);
  } catch (e) {
    console.error('fishmodel: failed to build', sp.id, e);
    K = makeKit({ ...sp, shape: 'fish', pattern: 'plain' });
    buildFinfish(K);
  }
  return finish(K);
}

// ---------------------------------------------------------------------------
export function buildFishShadow(sp) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.5); shape.lineTo(0.12, 0.1); shape.lineTo(0.03, -0.3); shape.lineTo(0.1, -0.5); shape.lineTo(-0.1, -0.5); shape.lineTo(-0.03, -0.3); shape.lineTo(-0.12, 0.1);
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(PI / 2);
  const m = new THREE.Mesh(g, MAT.shadow);
  m.name = 'shadow:' + sp.id;
  return m;
}

// ---------------------------------------------------------------------------
// length = k * kg^p. Most things grow with the cube root of their weight; the
// monsters use a flatter exponent so they stay in the 6-32 m range.
const LEN = {
  fish: [0.43], slim: [0.58], deep: [0.34], flat: [0.4], eel: [0.75], ray: [0.48], puffer: [0.3], shark: [0.47], bill: [0.56],
  angler: [0.36], squid: [0.7], octo: [0.8], crab: [0.45], shrimp: [0.5], jelly: [0.45], horse: [0.75], shell: [0.27],
  serpent: [1.36, 0.28], kraken: [0.59, 0.363], levi: [2.86, 0.179],
};
export function fishLength(sp, kg) {
  const [k, p = 1 / 3] = LEN[sp.shape] ?? LEN.fish;
  return k * Math.pow(Math.max(kg, 1e-4), p);
}

export function animateFish(group, t, amount = 1) {
  const ud = group.userData, a = ud.anim;
  if (!a) return;
  const tail = ud._tail ?? (ud._tail = group.getObjectByName('tail')), body = ud._body ?? (ud._body = group.getObjectByName('body'));
  const ph = t * a.freq + a.phase;
  const yaw = -Math.sin(ph) * a.yaw * amount;
  if (body) body.rotation.y = yaw;
  if (tail) {
    const c = Math.cos(yaw), s = Math.sin(yaw), p = ud.tailPivot;
    tail.position.set(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
    tail.rotation.y = yaw + Math.sin(ph - 0.9) * a.amp * amount;
  }
  if (a.pulse && body) {
    const q = Math.sin(ph) * a.pulse * amount;
    body.scale.set(1 + q, 1 - q * 1.4, 1 + q);
  }
}
