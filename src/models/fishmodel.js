// Procedural models for every catchable species in data/fish.js.
//
// Local frame: nose toward +Z, up +Y, centred on the origin, the longest
// horizontal dimension normalised to 1 (callers scale the group).
//
// Every creature is put together from the same small kit:
//   Body   - a loft of cross-section rings along a (possibly curved) path. Bodies,
//            tentacles, legs and shells are all Bodies with different profiles.
//            Lofts are smooth-shaded: every ring point carries its own normal,
//            colour and skin coordinates (scales, wet skin, shell: SURF.F* in builder.js).
//   skin   - countershaded base colour per vertex; bars, bands, spots, mouth and
//            gill lines are soft-edged patches laid on the loft (Body.V / paint / dot).
//   fins   - thin double-sided sheets with fin rays; spines and horns are smooth
//            cones, teeth stay flat. Eyes are little domes drawn by the EYE skin.
// Shape variation inside an archetype comes from the species id hash, its
// weight and rarity, plus a few hints read from its name (a "tuna" gets a
// lunate tail and finlets, a "cod" three dorsal fins and a chin barbel...).

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { hashStr, makeRng, hash2, shade, mixHex, lerp, clamp, smoothstep, TAU } from '../util.js';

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

// Flat-shaded faces (teeth, plates, caps): one colour, the builder's brightness jitter.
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

// Smooth faces are made of vertices { p, c, n, s, sid }: position, colour (hex or
// linear rgb), normal, skin coordinates [u, v, strength] and the SURF id they belong to.
const _lc = new THREE.Color();
const lin = (c) => (typeof c === 'number' ? (_lc.setHex(c), [_lc.r, _lc.g, _lc.b]) : c);
const lmix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const VX = (p, c, n = null, s = null, sid = 0) => ({ p, c, n, s, sid });
function vt(b, A, B, C) {
  const fn = cross(sub(B.p, A.p), sub(C.p, A.p));
  if (vlen(fn) < 1e-10) return;
  // the material lights the side a face is wound toward, so wind it toward its normals
  if (A.n && dot(fn, add(add(A.n, B.n), C.n)) < 0) { const q = B; B = C; C = q; }
  const main = b.cur === b.layers.main, k = b.sid;
  b.sid = A.sid || 0;
  if (main) b.vtri(A.p, B.p, C.p, A.c, B.c, C.c, A.n, B.n, C.n, A.s, B.s, C.s);
  else if (b.cur === b.layers.ghost) b.vtri(A.p, B.p, C.p, A.c, B.c, C.c, A.n, B.n, C.n); // smooth, for the fresnel rim
  else b.vtri(A.p, B.p, C.p, A.c, B.c, C.c);
  b.sid = k;
}
function vq(b, A, B, C, D) { vt(b, A, B, C); vt(b, A, C, D); }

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

// Cross-section angles (degrees from the top) for round bodies and for limbs.
const ANG_BODY = [0, 26, 52, 78, 104, 130, 156, 180];
const ANG_LIMB = [0, 60, 120, 180];

// ---------------------------------------------------------------------------
// Body: a loft of rings along a path.
//   path(u) -> [x, y, z] for u in 0 (nose) .. 1 (tail)
//   w/ht/hb(u): half width, height above and below the centreline
//   angs: cross-section angles in degrees from the top (0) to the bottom (180),
//         mirrored to the other side. Leaving out 0 or 180 gives a flat top/bottom;
//         an angle listed twice makes a crease (a hard edge along the body).
//   ref: fixed side vector for paths that leave the horizontal (default: rings stay upright).
//   nose: length (in u) over which the front end is rounded off to a point.
//   col(u, a, side): skin colour; a = 0 (top) .. 1 (bottom), as in pt().
//   sid, rows, v0, str: skin type, how many pattern rows fit between the top and the
//         bottom line, which of them is row 0 (the lateral line) and str(u, a) strength.
class Body {
  constructor(o) {
    this.path = o.path ?? ((u) => [0, 0, -u]);
    this.ref = o.ref ?? null;
    this.straight = !!o.straight;
    const r = o.r;
    this.w = o.w ?? r; this.ht = o.ht ?? r; this.hb = o.hb ?? this.ht;
    this.angs = (o.angs ?? ANG_BODY).map((d) => (d * PI) / 180);
    this.sqx = o.sqx ?? 1; this.sqy = o.sqy ?? 1;
    this.warp = o.warp ?? null;
    this.nose = o.nose ?? 0;
    this.col = o.col ?? null;
    this.sid = o.sid ?? 0; this.rows = o.rows ?? 16; this.v0 = o.v0 ?? 0.44; this.str = o.str ?? null;
    const m = (this.m = this.angs.length);
    this.sharedTop = this.angs[0] < 1e-4; this.sharedBot = this.angs[m - 1] > PI - 1e-4;
    // ring point k -> [j, side]
    this.idx = [];
    for (let j = 0; j < m; j++) this.idx.push([j, 1]);
    const jb = this.sharedBot ? m - 2 : m - 1;
    for (let j = jb; j >= (this.sharedTop ? 1 : 0); j--) this.idx.push([j, -1]);
    this.n = this.idx.length;
    // angle index -> ring point on the far side
    this.kNeg = this.angs.map((_, j) => (j === 0 && this.sharedTop ? 0 : j === m - 1 && this.sharedBot ? m - 1 : m + jb - j));
    this.us = o.us;
    this.rings = this.us.map((u) => this.ring(u));
    this.len = 0;
    for (let i = 1; i < this.rings.length; i++) this.len += vlen(sub(this.rings[i].c, this.rings[i - 1].c));
    this._g = null; this._vv = null; this._vf = null;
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
    const f = this.frame(u);
    let w = this.w(u), ht = this.ht(u), hb = this.hb(u);
    if (u < this.nose) { const q = 1 - u / this.nose, k = Math.sqrt(Math.max(0, 1 - q * q)); w *= k; ht *= k; hb *= k; }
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

  // Per ring: how far round each point lies (0 top .. 1 bottom, by arc length), the
  // half girth, the running pattern coordinate along the body and smooth normals.
  grid() {
    if (this._g) return this._g;
    const { rings, n, m } = this, nr = rings.length, AF = [], G = [];
    for (const R of rings) {
      let tot = this.sharedTop ? 0 : vlen(sub(R.pts[0], R.pts[n - 1])) / 2;
      const cum = [tot];
      for (let j = 1; j < m; j++) { tot += vlen(sub(R.pts[j], R.pts[j - 1])); cum.push(tot); }
      if (!this.sharedBot) tot += vlen(sub(R.pts[m - 1], R.pts[m])) / 2;
      G.push(tot);
      AF.push(cum.map((c, j) => (tot > 1e-7 ? c / tot : this.angs[j] / PI)));
    }
    const gmin = Math.max(...G) * 0.3, U = [0];
    for (let i = 1; i < nr; i++) {
      let ds = 0;
      for (let k = 0; k < n; k++) ds += vlen(sub(rings[i].pts[k], rings[i - 1].pts[k]));
      U.push(U[i - 1] + ((ds / n) * this.rows) / Math.max((G[i] + G[i - 1]) / 2, gmin));
    }
    const N = rings.map((R, i) => {
      const A = rings[Math.max(0, i - 1)], B = rings[Math.min(nr - 1, i + 1)];
      return R.pts.map((p, k) => {
        const pa = R.pts[(k + n - 1) % n], pb = R.pts[(k + 1) % n];
        const da = sub(p, pa), db = sub(pb, p), la = vlen(da), lb = vlen(db);
        const ta = la < 1e-7 ? db : lb < 1e-7 ? da : add(da, db);   // one-sided at a crease
        let nn = cross(ta, sub(B.pts[k], A.pts[k]));
        if (vlen(nn) < 1e-12) { nn = sub(p, R.c); if (vlen(nn) < 1e-9) nn = mul(R.f.F, i < nr / 2 ? 1 : -1); }
        return norm(nn);
      });
    });
    return (this._g = { AF, G, U, N });
  }

  // The ring points as vertices with colour from colFn(u, a, side).
  verts(colFn = this.col) {
    if (this._vv && this._vf === colFn) return this._vv;
    const g = this.grid(), fn = colFn ?? (() => WHITE);
    this._vf = colFn;
    return (this._vv = this.rings.map((R, i) => R.pts.map((p, k) => {
      const [j, side] = this.idx[k], af = g.AF[i][j];
      return VX(p, lin(fn(R.u, this.angs[j] / PI, side)), g.N[i][k], this.sid ? [g.U[i], (af - this.v0) * this.rows, this.str ? this.str(R.u, af, side) : 1] : null, this.sid);
    })));
  }

  // Smooth loft of ring segments i0..i1 into builder b.
  emitS(b, i0, i1, colFn = this.col) {
    const vv = this.verts(colFn), n = this.n;
    for (let i = i0; i < i1; i++) {
      const A = vv[i], B = vv[i + 1];
      for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; vq(b, A[k], A[k1], B[k1], B[k]); }
    }
    return this;
  }

  // Smooth-shaded loft with one colour per face (crisp blocks of colour: plates, body rings).
  // colFn(i, a, side, u) -> colour; a: 0 (top) .. 1 (bottom) at the middle of the face.
  emitF(b, i0, i1, colFn) {
    const vv = this.verts(this.col), { n, m, angs } = this;
    for (let i = i0; i < i1; i++) {
      const A = vv[i], B = vv[i + 1], u = (this.us[i] + this.us[i + 1]) / 2;
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n, [ja, sa] = this.idx[k], [jb, sb] = this.idx[k1];
        const side = sa === sb ? sa : (ja === 0 && this.sharedTop) || (ja === m - 1 && this.sharedBot) ? sb : sa;
        const c = lin(colFn(i, (angs[ja] + angs[jb]) / 2 / PI, side, u));
        vq(b, { ...A[k], c }, { ...A[k1], c }, { ...B[k1], c }, { ...B[k], c });
      }
    }
    return this;
  }

  cap(b, i, col, inset = 0.04) {
    const R = this.rings[i], pts = R.pts.map((p) => mix3(p, R.c, inset)); // a little smaller than the ring, so its rim never shows
    for (let k = 0; k < this.n; k++) tri(b, R.c, pts[k], pts[(k + 1) % this.n], col);
    return this;
  }

  _seg(u) {
    const us = this.us;
    u = clamp(u, us[0], us[us.length - 1]);
    let i = 0;
    while (i < us.length - 2 && u > us[i + 1]) i++;
    return [i, (u - us[i]) / (us[i + 1] - us[i] || 1)];
  }
  _ang(a) {
    const { angs, m } = this, th = clamp(a * PI, angs[0], angs[m - 1]);
    let j = 0;
    while (j < m - 2 && th >= angs[j + 1]) j++;
    return [j, clamp((th - angs[j]) / (angs[j + 1] - angs[j] || 1), 0, 1)];
  }
  ctr(u) { const [i, t] = this._seg(u); return mix3(this.rings[i].c, this.rings[i + 1].c, t); }

  // Point on the lofted skin. a: 0 = top .. 1 = bottom, out: offset along the radial direction.
  pt(u, a, side = 1, out = 0) {
    const [i, t] = this._seg(u), [j, s] = this._ang(a);
    const k0 = side > 0 ? j : this.kNeg[j], k1 = side > 0 ? j + 1 : this.kNeg[j + 1];
    const A = this.rings[i], B = this.rings[i + 1];
    const p = mix3(mix3(A.pts[k0], A.pts[k1], s), mix3(B.pts[k0], B.pts[k1], s), t);
    if (!out) return p;
    const d = sub(p, mix3(A.c, B.c, t)), l = vlen(d);
    return l > 1e-6 ? mad(p, d, out / l) : mad(p, A.f.U, out);
  }
  // Full vertex on the skin (position lifted `out` along the normal, the skin's own
  // colour unless `col` is given), for patches that have to blend into the loft.
  V(u, a, side = 1, out = 0, col = null) {
    const vv = this.verts(), [i, t] = this._seg(u), [j, s] = this._ang(a);
    const k0 = side > 0 ? j : this.kNeg[j], k1 = side > 0 ? j + 1 : this.kNeg[j + 1];
    const q = [vv[i][k0], vv[i][k1], vv[i + 1][k0], vv[i + 1][k1]], w = [(1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t];
    const bl = (key, len) => { const r = new Array(len).fill(0); for (let e = 0; e < 4; e++) for (let d = 0; d < len; d++) r[d] += q[e][key][d] * w[e]; return r; };
    const n = norm(bl('n', 3)), sf = this.sid ? bl('s', 3) : [0, 0, 0];
    if (out > 0) sf[2] = -1 - sf[2]; // a patch on the skin: see SURF in builder.js
    return VX(mad(bl('p', 3), n, out), col != null ? lin(col) : bl('c', 3), n, sf, this.sid);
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
  // soft: width (in u) of a rim that fades into the skin.
  paint(b, u0, u1, a0, a1, side, col, out = 0.004, soft = 0) {
    if (b.cur === b.layers.main) out *= 0.4; // the material keeps patches on top; glow layers rely on the offset alone
    const uc = [u0, ...this.us.filter((u) => u > u0 + 1e-3 && u < u1 - 1e-3), u1];
    const ac = [a0, ...this.angs.map((x) => x / PI).filter((a) => a > a0 + 1e-3 && a < a1 - 1e-3), a1];
    if (soft) {
      const sa = Math.min(0.08, (soft * (this.len || 1)) / Math.max(this.girth((u0 + u1) / 2), 1e-3));
      uc.unshift(u0 - soft); uc.push(u1 + soft); ac.unshift(a0 - sa); ac.push(a1 + sa);
    }
    const nu = uc.length, na = ac.length;
    const g = uc.map((u, i) => ac.map((a, j) => this.V(u, clamp(a, 0, 1), side, out, soft && (i === 0 || j === 0 || i === nu - 1 || j === na - 1) ? null : col)));
    for (let i = 0; i < nu - 1; i++) for (let j = 0; j < na - 1; j++) vq(b, g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]);
  }
  // Round spot of world size `size` centred on (u, a). mode: 'hard' (a crisp disc, the centre in
  // o.core), 'soft' (a disc with a rim fading into the skin) or 'blur' (all fade).
  dot(b, u, a, side, size, col, out = 0.005, len = 1, o = {}) {
    const L = this.len || 1, main = b.cur === b.layers.main, mode = o.mode ?? (main ? 'soft' : 'hard'), seg = o.seg ?? 6;
    if (main) out *= 0.4;
    const du = (size * len) / L, da = Math.min(0.2, size / Math.max(this.girth(u), 1e-3));
    const ring = (rho, c) => Array.from({ length: seg }, (_, i) => { const ph = (i / seg) * TAU + 0.5; return this.V(u + du * rho * Math.cos(ph), clamp(a + da * rho * Math.sin(ph), 0, 1), side, out, c); });
    const C = this.V(u, a, side, out, o.core ?? col);
    const r0 = ring(mode === 'soft' ? 0.52 : mode === 'blur' ? 1.25 : 1, mode === 'blur' ? null : col);
    for (let i = 0; i < seg; i++) vt(b, C, r0[i], r0[(i + 1) % seg]);
    if (mode === 'soft') { const r1 = ring(1.3, null); for (let i = 0; i < seg; i++) { const k = (i + 1) % seg; vq(b, r0[i], r1[i], r1[k], r0[k]); } }
  }
}

// --- small parts -----------------------------------------------------------
// Smooth cone from p0 (base radius r, colour col) to the point p1 (colour col2).
function spike(b, p0, p1, r, col, seg = 5, col2 = col) {
  seg = Math.max(5, seg + 1);
  const ax = sub(p1, p0), H = vlen(ax), n = norm(ax), [t1, t2] = basis(n), ring = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU, d = add(mul(t1, Math.cos(a)), mul(t2, Math.sin(a)));
    ring.push(VX(mad(p0, d, r), col, norm(add(mul(d, H), mul(n, r)))));
  }
  for (let i = 0; i < seg; i++) { const A = ring[i], B = ring[(i + 1) % seg]; vt(b, A, B, VX(p1, col2, norm(add(A.n, B.n)))); }
}
// Rounded bump along normal n: side colour + cap colour (lumps, suckers, glowing eyes).
function bump(b, P, n, r, h, r2, colSide, colCap, seg = 6) {
  seg = Math.max(6, seg);
  n = norm(n);
  const [t1, t2] = basis(n), top = mad(P, n, h), lo = [], hi = [], cap = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU + 0.4, d = add(mul(t1, Math.cos(a)), mul(t2, Math.sin(a)));
    lo.push(VX(mad(P, d, r), colSide, norm(mad(d, n, 0.3))));
    hi.push(VX(mad(top, d, r2), colSide, norm(mad(d, n, 0.9))));
    cap.push(VX(mad(top, d, r2), colCap, norm(mad(n, d, 0.5))));
  }
  const C = VX(mad(top, n, r2 * 0.18), colCap, n);
  for (let i = 0; i < seg; i++) {
    const k = (i + 1) % seg;
    vq(b, lo[i], lo[k], hi[k], hi[i]);
    if (r2 > 0) vt(b, C, cap[i], cap[k]);
  }
}
// Smooth ellipsoid centred on c, shading from col (top) to o.bot.
function ball(b, c, rx, col, o = {}) {
  const ry = o.ry ?? rx, rz = o.rz ?? rx, seg = o.seg ?? 8, rings = o.rings ?? 5, bot = lin(o.bot ?? col), top = lin(col);
  const P = (j, i) => {
    const t = (j / rings) * PI, ph = (i / seg) * TAU, d = [Math.sin(t) * Math.cos(ph), Math.cos(t), Math.sin(t) * Math.sin(ph)];
    return VX([c[0] + d[0] * rx, c[1] + d[1] * ry, c[2] + d[2] * rz], lmix(top, bot, smoothstep(0.35, 0.7, j / rings)), norm([d[0] / rx, d[1] / ry, d[2] / rz]));
  };
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) vq(b, P(j, i), P(j, i + 1), P(j + 1, i + 1), P(j + 1, i));
}

// Smooth surface of revolution round Y. prof: [[r, y], ...] from the top down,
// colFn(k, i) -> colour of profile point k at segment i. o.flip: seen from inside.
function revolve(b, prof, seg, colFn, o = {}) {
  const np = prof.length, sg = o.flip ? -1 : 1, sid = o.sid ?? 0, rows = o.rows ?? 10, at = o.at ?? [0, 0, 0];
  const pn = prof.map((p, k) => {
    const a = prof[Math.max(0, k - 1)], c = prof[Math.min(np - 1, k + 1)], dr = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dr, dy) || 1;
    return [(-dy / l) * sg, (dr / l) * sg];
  });
  const cum = [0];
  for (let k = 1; k < np; k++) cum.push(cum[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));
  const tot = cum[np - 1] || 1;
  const V = (k, i) => {
    const a = ((i + (o.phase ?? 0)) / seg) * TAU, [r, y0] = prof[k], cs = Math.cos(a), sn = Math.sin(a);
    const y = y0 + (o.scallop && k === np - 1 ? o.scallop(i / seg) : 0);
    return VX([at[0] + cs * r, at[1] + y, at[2] + sn * r], colFn(k, i % seg), norm([cs * pn[k][0], pn[k][1], sn * pn[k][0]]), sid ? [(cum[k] / tot) * rows, (i / seg) * rows * 2, o.str ?? 1] : null, sid);
  };
  for (let k = 0; k < np - 1; k++) for (let i = 0; i < seg; i++) vq(b, V(k, i), V(k, i + 1), V(k + 1, i + 1), V(k + 1, i));
}

// Colours of a fin from its root to its edge: a darker root (melting into the body colour
// when given), the fin colour, and a paler, thinner-looking trailing edge.
function finCols(col, col2 = col, rootCol = null) {
  const c = lin(col), root = lin(shade(col2, 0.86));
  return { root: rootCol ? lmix(root, lin(rootCol), 0.5) : root, mid: c, tip: lin(mixHex(col, 0xffffff, 0.24)) };
}
// One strip of fin membrane between a root line and an edge line (arrays of points).
// vs: ray coordinate per point. colAt(i) -> finCols for that point.
function finStrip(b, roots, tips, vs, colAt, o = {}) {
  const sid = o.sid ?? SURF.FIN, k = o.str ?? 1, mids = o.mids;
  let pr = null;
  for (let i = 0; i < roots.length; i++) {
    const c = colAt(i), v = vs[i];
    const row = [VX(roots[i], c.root, null, [0, v, k], sid)];
    if (mids) row.push(VX(mids[i], lmix(c.root, c.mid, 0.8), null, [0.5, v, k], sid));
    row.push(VX(tips[i], mids ? c.tip : lmix(c.mid, c.tip, 0.7), null, [1, v, k], sid));
    if (pr) for (let q = 0; q < row.length - 1; q++) vq(b, pr[q], row[q], row[q + 1], pr[q + 1]);
    pr = row;
  }
}
// Fan of fin rays from a root point (or a root line root -> root2), swinging from dirA to dirB.
// colFn(i) gives the colour of the i-th of n panels.
function fanFin(b, root, dirA, dirB, len, n, colFn, lenFn = () => 1, root2 = root, o = {}) {
  const N = o.sub ?? Math.max(6, n * 4), roots = [], tips = [], vs = [], rays = o.rays ?? Math.max(5, N);
  for (let i = 0; i <= N; i++) {
    const t = i / N, d = norm(mix3(dirA, dirB, t)), r = mix3(root, root2, t);
    roots.push(r); tips.push(mad(r, d, len * lenFn(t))); vs.push(t * rays);
  }
  const cs = Array.from({ length: n }, (_, i) => finCols(colFn(i), colFn(i), o.rootCol));
  finStrip(b, roots, tips, vs, (i) => cs[Math.min(n - 1, Math.floor((i / N) * n))], o);
}
// Flat ribbon along points with half-width function (antennae, tentacle ribbons).
function ribbon(b, pts, side, wFn, colFn) {
  const n = pts.length - 1;
  let pr = null;
  for (let i = 0; i <= n; i++) {
    const w = wFn(i / n), c = lin(colFn(Math.min(i, n - 1)));
    const row = [VX(mad(pts[i], side, -w), c), VX(mad(pts[i], side, w), c)];
    if (pr) vq(b, pr[0], pr[1], row[1], row[0]);
    pr = row;
  }
}
// Smooth tube through points with radii (legs, arms, stalks). col: colour or (u, a, side) => colour.
function tube(b, pts, rad, col, o = {}) {
  const n = pts.length - 1;
  const rf = typeof rad === 'function' ? rad : curve(rad.map((r, i) => [i / (rad.length - 1), r]));
  const body = new Body({
    path: (o.smooth ? spline : polyline)(pts), us: linspace(0, 1, o.segs ?? n), r: rf, angs: o.angs ?? ANG_LIMB, ref: o.ref,
    col: typeof col === 'function' ? col : () => col, sid: o.sid ?? 0, rows: o.rows ?? 6, v0: o.v0 ?? 0.5, str: o.str,
  });
  body.emitS(b, 0, body.us.length - 1);
  if (o.cap) body.cap(b, body.us.length - 1, typeof col === 'function' ? col(1, 0.5, 1) : col);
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
  shark: (t) => (t < 0.55 ? Math.pow(t / 0.55, 0.85) : lerp(1, 0.14, Math.pow((t - 0.55) / 0.45, 0.7))),
};

// Fin along the dorsal (sign 1) or ventral (sign -1) midline of a body. n: number of
// spines when the edge is jagged (jag > 0), otherwise how finely the outline is sampled.
function ridgeFin(b, body, o) {
  const { u0, u1, h, n = 4, shape = FIN.lobe, sweep = 0.4, sign = 1, col, col2 = col, jag = 0, sink = 0.006 } = o;
  const sub4 = o.sub ?? 4;
  let ts;
  if (o.ts) { ts = [o.ts[0]]; for (let i = 1; i < o.ts.length; i++) for (let q = 1; q <= 3; q++) ts.push(lerp(o.ts[i - 1], o.ts[i], q / 3)); }
  else ts = linspace(0, 1, jag ? n * sub4 : clamp(n * 3, 8, 16));
  const rays = o.rays ?? (jag ? n : Math.max(5, Math.round((u1 - u0) * (body.len || 1) * 75)));
  const roots = [], tips = [], vs = [], cs = [];
  ts.forEach((tt, i) => {
    const u = lerp(u0, u1, tt), f = body.frame(u);
    const base = sign > 0 ? body.top(u, -sink) : body.bot(u, -sink);
    let hh = h * shape(tt) * (o.hScale ? o.hScale(u) : 1);
    if (jag) hh *= 1 - jag * Math.pow(Math.abs(Math.sin((PI * i) / sub4)), 0.6);
    roots.push(base); tips.push(add(mad(base, f.U, sign * hh), mul(f.F, -sweep * hh))); vs.push(tt * rays);
    cs.push(finCols(col, col2, body.col ? body.V(u, sign > 0 ? 0 : 1).c : null));
  });
  finStrip(b, roots, tips, vs, (i) => cs[i], o);
}

// Tail fin in the vertical plane, growing toward -Z from the peduncle end c (half height hp).
function caudal(b, c, hp, o) {
  const { type = 'fork', len = 0.2, span = 0.14, col, col2 = col, fork = 0.5, low = 1 } = o;
  const P = (q) => [c[0], c[1] + q[1], c[2] - q[0]];
  const bez = (A, C, B, s) => [(1 - s) * (1 - s) * A[0] + 2 * s * (1 - s) * C[0] + s * s * B[0], (1 - s) * (1 - s) * A[1] + 2 * s * (1 - s) * C[1] + s * s * B[1]];
  // the outline as [distance back, height] for t = 0 (top) .. 1 (bottom); bow: how far the leading edges bulge
  let edge, N = 12, bow = 0.12;
  switch (type) {
    case 'round': edge = (t) => { const a = lerp(1.15, -1.15, t); return [len * Math.pow(Math.cos(a), 0.55), (span * Math.sin(a)) / Math.sin(1.15)]; }; bow = 0.2; break;
    case 'trunc': edge = (t) => [len * (1 - 0.1 * Math.sin(PI * t) - 0.05 * Math.pow(Math.abs(2 * t - 1), 6)), lerp(span, -span * low, t) * (1 - 0.06 * Math.pow(Math.abs(2 * t - 1), 8))]; bow = 0.08; break;
    case 'point': edge = (t) => [len * (1 - Math.pow(Math.abs(2 * t - 1), 1.4)), lerp(hp, -hp, t) * 1.2]; bow = 0; N = 6; break;
    case 'hetero': { // long upper lobe, short lower one (sharks, sturgeons)
      const U = [len, span], Nn = [len * 0.3, 0], D = [len * 0.5 * low, -span * 0.62 * low];
      edge = (t) => (t < 0.56 ? bez(U, [len * 0.84, span * 0.5], Nn, Math.pow(t / 0.56, 0.9)) : bez(Nn, [len * 0.46 * low + 0.01, -span * 0.22 * low], D, (t - 0.56) / 0.44));
      bow = 0.1; N = 14;
      break;
    }
    default: { // fork / lunate: two lobes round a notch
      const U = [len, span], D = [len * (0.92 + 0.08 * low), -span * low], Nn = [len * (1 - fork), 0], k = (o.thin ?? 0.5) - 0.5;
      const cu = [lerp(Nn[0], U[0], 0.5) - len * (0.06 + k * 0.9), span * (0.42 - k)], cd = [lerp(Nn[0], D[0], 0.5) - len * (0.06 + k * 0.9), -span * low * (0.42 - k)];
      edge = (t) => (t < 0.5 ? bez(U, cu, Nn, t * 2) : bez(Nn, cd, D, t * 2 - 1));
      bow = 0.16 + k * 0.5;
    }
  }
  const roots = [], mids = [], tips = [], vs = [], cs = finCols(col, col2, o.rootCol);
  for (let i = 0; i <= N; i++) {
    const t = i / N, r = [-0.012, lerp(hp, -hp, t)], e = edge(t);
    const d = [e[0] - r[0], e[1] - r[1]], out = Math.pow(Math.abs(2 * t - 1), 3) * bow * Math.sign(0.5 - t); // edge rays bow outward
    roots.push(P(r)); tips.push(P(e)); mids.push(P([r[0] + d[0] * 0.5, r[1] + d[1] * 0.5 + Math.hypot(d[0], d[1]) * out]));
    vs.push(t * (o.rays ?? 15));
  }
  finStrip(b, roots, tips, vs, () => cs, { ...o, mids });
}

// ---------------------------------------------------------------------------
// Species kit: builders, palette, seeded rng and the shared decorations.
function makeKit(sp) {
  const seed = hashStr(sp.id);
  const b = new Builder(), t = new Builder();
  b.jit = t.jit = 0.025;
  b._seed = (seed | 1) >>> 0; t._seed = ((seed >>> 3) | 1) >>> 0;
  const A = sp.colA, B = sp.colB, C = sp.colC, pat = sp.pattern, lumA = lum(A);
  const light = mixHex(A, 0xffffff, 0.36);
  const fin0 = lumA > 0.5 ? shade(A, 0.74) : mixHex(A, 0xffffff, 0.26);
  const P = {
    A, B, C, pat, light,
    back: shade(A, 0.76),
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
  // iris: silver to pale gold, amber for the dangerous ones
  K.iris = K.menace ? 0xf2c04a : mixHex(0xf4f2e8, 0xecd27c, 0.15 + 0.55 * hash1(3, seed));
  K.is = (re) => re.test(K.nm);
  K.base = new THREE.Matrix4();
  K.tilt = (ax) => { K.base.makeRotationX(ax); b.m.copy(K.base); t.m.copy(K.base); };
  K.setPivot = (p) => {
    const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(K.base);
    K.pivot = [v.x, v.y, v.z];
    t.m.makeTranslation(-v.x, -v.y, -v.z).multiply(K.base);
  };
  K.at = (u) => (u >= K.tailU - 1e-6 ? t : b); // builder for a part at body position u
  return K;
}

// Base skin colour for a lofted body: darker back, paler belly, blended round the body.
// a: 0 (top) .. 1 (bottom). The two-tone patterns that need crisp shapes (bars, bands,
// tiger stripes, spots) are laid on top by skinMarks().
function skinFn(K, o = {}) {
  const { A, B, back, belly, pat } = K.P;
  const halfU = o.halfU ?? 0.5, bellyB = mixHex(B, 0xffffff, 0.3), backB = shade(B, 0.8), ba = o.bellyA ?? 0.44, bk = o.bellyK ?? 0.85;
  return (u, a, side) => {
    const tb = 1 - smoothstep(0.02, 0.42, a), tl = smoothstep(0.56, 0.92, a);
    let c = mixHex(A, back, tb);
    if (pat === 'belly') c = mixHex(c, B, smoothstep(ba, ba + 0.15, a));
    else c = mixHex(c, belly, tl * bk);
    if (pat === 'half') c = mixHex(c, mixHex(mixHex(B, backB, tb), bellyB, tl * bk), smoothstep(halfU - 0.045, halfU + 0.045, u));
    return o.tint ? o.tint(c, u, a, side) : c;
  };
}

// Where the rear edge of the gill cover runs: u for a given a (it bows back at mid height).
const gillArc = (gu, bulge = 0.045) => (a) => gu + (a > 0.14 && a < 0.8 ? bulge * Math.pow(Math.sin((PI * (a - 0.14)) / 0.66), 0.8) : 0);

const mergeUs = (base, extra, eps) => [...extra, ...base.filter((u) => extra.every((e) => Math.abs(e - u) > eps))].sort((x, y) => x - y);
function stripeBands(n, s0, s1, duty = 0.42) {
  const per = (s1 - s0) / n;
  return Array.from({ length: n }, (_, k) => [s0 + (k + 0.5 - duty / 2) * per, s0 + (k + 0.5 + duty / 2) * per]);
}

// Rows of soft-edged quads between cross-sections (arrays of vertices) of a mark on a body.
function markStrip(b, rows) {
  for (let i = 1; i < rows.length; i++) for (let q = 0; q < rows[i].length - 1; q++) vq(b, rows[i - 1][q], rows[i - 1][q + 1], rows[i][q + 1], rows[i][q]);
}
// Vertical bars (pattern 'stripes'): list of [u0, u1]. They narrow and fade toward the belly unless o.wrap.
function bars(K, body, list, o = {}) {
  const col = lin(o.col ?? K.P.B), aMax = o.wrap ? 1 : 0.9, f = o.feather ?? 0.011;
  const as = [0, ...body.angs.map((x) => x / PI).filter((a) => a > 0.02 && a < aMax - 0.02), aMax];
  // how much of a bar covers (u, a): lets other marks laid over the bars (the gill line) take their colour
  K.markCol = col;
  K.markAt = (u, a) => {
    let k = 0;
    for (const [u0, u1] of list) { const mid = (u0 + u1) / 2, hw = ((u1 - u0) / 2) * (o.wrap ? 1 : 1 - 0.3 * a); k = Math.max(k, 1 - smoothstep(hw - f * 0.3, hw + f, Math.abs(u - mid))); }
    return k * (o.wrap ? 1 : 1 - smoothstep(0.52, 0.9, a)) * (a <= aMax ? 1 : 0);
  };
  for (const [u0, u1] of list) for (const s of [1, -1]) {
    const mid = (u0 + u1) / 2;
    markStrip(K.at(mid), as.map((a) => {
      const hw = ((u1 - u0) / 2) * (o.wrap ? 1 : 1 - 0.3 * a), fade = o.wrap ? 0 : smoothstep(0.52, 0.9, a);
      return [mid - hw - f, mid - hw + f * 0.3, mid + hw - f * 0.3, mid + hw + f].map((u, q) => { const v = body.V(u, a, s, 0.001); if (q === 1 || q === 2) v.c = lmix(col, v.c, fade); return v; });
    }));
  }
}
// Band along the flank (pattern 'bands').
function flankBand(K, body, o = {}) {
  const col = lin(o.col ?? K.P.B), u0 = o.u0 ?? 0.19, u1 = o.u1 ?? 0.97, ac = o.a ?? 0.36, h = o.h ?? 0.05, f = 0.022;
  const us = [u0, ...body.us.filter((u) => u > u0 + 0.01 && u < u1 - 0.01), u1];
  for (const s of [1, -1]) {
    const rows = us.map((u) => {
      const e = clamp(Math.min((u - u0) / 0.05, (u1 - u) / 0.07), 0, 1), k = 0.55 + 0.45 * e;
      return [ac - h * k - f, ac - h * k, ac + h * k, ac + h * k + f].map((a, q) => { const v = body.V(u, a, s, 0.001); if (q === 1 || q === 2) v.c = lmix(v.c, col, e); return v; });
    });
    for (let i = 1; i < rows.length; i++) markStrip(K.at((us[i] + us[i - 1]) / 2), [rows[i - 1], rows[i]]);
  }
}
// Tiger stripes: tapering, leaning bars that start on the back and end in a point on the flank.
function tigerStripes(K, body, o = {}) {
  const col = lin(o.col ?? K.P.B), u0 = o.u0 ?? 0.3, u1 = o.u1 ?? 0.97, aMax = (o.tigerA ?? 2.0) / PI, n = o.tigerN ?? 9;
  const per = (u1 - u0) / n, f = Math.min(0.012, per * 0.16), lean = o.lean ?? -0.55;
  const angs = body.angs.map((x) => x / PI);
  for (let k = 0; k < n; k++) {
    const h = hash1(k, K.seed), h2 = hash1(k + 40, K.seed);
    const uc = u0 + (k + 0.5 + (h - 0.5) * 0.3) * per, a1 = aMax * (h2 < 0.28 ? 0.55 : 0.82 + 0.18 * h), w0 = per * (0.2 + 0.1 * h2);
    const as = [0, ...angs.filter((a) => a > 0.02 && a < a1 - 0.03), a1];
    for (const s of [1, -1]) {
      markStrip(K.at(uc), as.map((a) => {
        const q = a / a1, w = w0 * (1 - Math.pow(q, 1.6)), c = uc + lean * per * q + per * 0.12 * Math.sin(q * 5 + k * 1.7);
        return [c - w - f, c - w, c + w, c + w + f].map((u, e) => body.V(u, a, s, 0.001, e === 1 || e === 2 ? col : null));
      }));
    }
  }
}
// The species' two-tone pattern on a body lofted with skinFn.
function skinMarks(K, body, o = {}) {
  const pat = K.P.pat;
  if (o.marks === false) return;
  if (pat === 'stripes' && o.stripes) bars(K, body, o.stripes, o);
  else if (pat === 'bands') flankBand(K, body, o);
  else if (pat === 'tiger') tigerStripes(K, body, o);
}

// Lofts the main body of a fish-like creature: rounded snout, skin and pattern, split
// between the body and tail builders.
const US_FISH = [0, 0.085, 0.13, 0.18, 0.225, 0.26, 0.31, 0.37, 0.44, 0.51, 0.59, 0.67, 0.75, 0.81, 0.87, 0.93, 1];
function stdBody(K, o) {
  const { b, t, P } = K;
  const Lb = o.Lb ?? 0.78;
  let us = (o.us ?? US_FISH).slice();
  // a snout rounded over about its own height
  const h0 = (o.ht ?? o.r)(0), w0 = (o.w ?? o.r)(0);
  const nose = o.open ? 0 : o.nose ?? clamp((1.15 * Math.max(h0, Math.min(w0, h0 * 2))) / Lb, 0.012, 0.075);
  if (nose) us = [0, nose * 0.1, nose * 0.36, nose * 0.7, nose, ...us.filter((u) => u > nose + 0.014)];
  let stripes = null, halfU = null;
  if (P.pat === 'stripes') stripes = stripeBands(o.stripeN ?? 3 + ((K.seed >>> 4) % 3), o.s0 ?? 0.24, o.s1 ?? 0.95, o.duty);
  else if (P.pat === 'half') halfU = o.halfU ?? 0.4 + ((K.seed >>> 5) % 10) * 0.012;
  const path = o.path ?? ((u) => [0, o.cy ? o.cy(u) : 0, -u * Lb]);
  const gillU = o.gillU ?? 0.225, sid = o.sid ?? SURF.FSCALE, ga = gillArc(gillU);
  // scales start behind the gill cover (the head is bare) and thin out on the belly
  const str = o.str ?? (sid === SURF.FSCALE
    ? (u, a) => smoothstep(ga(a) - 0.005, ga(a) + 0.03, u) * (1 - 0.55 * smoothstep(0.6, 0.95, a)) * (1 - 0.4 * smoothstep(0.9, 1, u))
    : (u, a) => 1 - 0.4 * smoothstep(0.6, 0.95, a));
  const col = (K.skin = skinFn(K, { halfU, ...o.skin }));
  const body = new Body({ ...o, us, path, straight: !o.path, nose, col, sid, str, rows: o.rows ?? 16 });
  body.Lb = Lb;
  const want = o.tailU ?? 0.75;
  let iS = 1;
  for (let i = 1; i < us.length - 1; i++) if (Math.abs(us[i] - want) < Math.abs(us[iS] - want)) iS = i;
  K.tailU = us[iS]; K.tailI = iS;
  body.emitS(b, 0, iS);
  K.setPivot(body.rings[iS].c);
  body.emitS(t, iS, us.length - 1);
  { // a sleeve on the tail reaching forward inside the body: it fills the gap that opens on the outside of the bend
    const A = body.verts()[iS], R = body.rings[iS], Rp = body.rings[iS - 1], c0 = mix3(R.c, Rp.c, 0.7);
    const F = A.map((v, k) => ({ ...v, p: mix3(mix3(R.pts[k], Rp.pts[k], 0.7), c0, 0.14) }));
    for (let k = 0; k < body.n; k++) { const k1 = (k + 1) % body.n; vq(t, F[k], F[k1], A[k1], A[k]); }
  }
  body.cap(b, iS, P.dark); body.cap(t, iS, P.dark);
  body.cap(t, us.length - 1, P.fin);
  K.mouth = mad(body.rings[0].c, [0, 0, 1], 0.01);
  skinMarks(K, body, { stripes, ...o.skin, wrap: o.skin?.wrap });
  return body;
}

// Eyes on both sides of a body.
function eyes(K, body, u, a, r, o = {}) {
  const b = o.b ?? K.b;
  for (const s of o.sides ?? [1, -1]) {
    const P = body.pt(u, a, s, -r * 0.12);
    const n = norm(add(mul(body.nrm(u, a, s), 1 - (o.side ?? 0.5)), mul(add(mul(body.frame(u).R, s), [0, o.up ?? 0.15, o.fwd ?? 0.1]), o.side ?? 0.5)));
    eyeAt(K, b, P, n, r, o);
  }
}
// One eye: a low dome carrying the EYE skin (iris ring, pupil, a white spark), or a
// glowing bead for the deep horrors. o.white: iris colour, o.pupil: pupil size 0..1.
function eyeAt(K, b, P, n, r, o = {}) {
  const glow = o.glow ?? K.glowEyes;
  n = norm(n);
  if (glow) {
    b.layer('glow');
    bump(b, P, n, r, r * 0.4, r * 0.55, o.glowCol ?? K.P.B, K.sp.hostile ? PUPIL : mixHex(o.glowCol ?? K.P.B, 0xffffff, 0.7), 10);
    b.layer('main');
    return;
  }
  let up = mad([0, 1, 0], n, -n[1]);
  if (vlen(up) < 0.4) up = mad([0, 0, 1], n, -n[2]);
  up = norm(up);
  let fw = cross(up, n);
  if (fw[2] < 0 || (Math.abs(fw[2]) < 1e-6 && fw[0] < 0)) fw = mul(fw, -1); // the spark sits up and forward on either side
  const seg = o.seg ?? 10, h = r * (o.bulge ?? 0.42), iris = lin(o.white ?? K.iris), pupil = (o.pupil ?? 0.58) * 0.92;
  const ring = (rho, z, nz) => Array.from({ length: seg }, (_, i) => {
    const ph = (i / seg) * TAU, cx = Math.cos(ph), cy = Math.sin(ph), d = add(mul(fw, cx), mul(up, cy));
    return VX(add(mad(P, d, r * rho), mul(n, z)), iris, norm(mad(mul(d, 1 - nz), n, nz)), [cx * rho, cy * rho, pupil], SURF.EYE);
  });
  const C = VX(mad(P, n, h), iris, n, [0, 0, pupil], SURF.EYE), r0 = ring(0.62, h * 0.8, 0.75), r1 = ring(1, 0, 0.35);
  for (let i = 0; i < seg; i++) { const k = (i + 1) % seg; vt(b, C, r0[i], r0[k]); vq(b, r0[i], r1[i], r1[k], r0[k]); }
}

// Scattered round spots (pattern 'spots'), or photophores on the glow layer.
// The species hash picks a style: fine speckles, round dots, big blotches or saddles over the back.
function spots(K, body, o = {}) {
  const { b, t, rng } = K;
  const style = o.style ?? (o.eye || o.layer ? 1 : (K.seed >>> 11) % 4);
  const k = [1.7, 1, 0.6, 0.6][style], sz = [0.62, 1, 1.75, 1.5][style];
  const n = Math.round((o.n ?? 9) * k), u0 = o.u0 ?? 0.3, u1 = o.u1 ?? 0.92, a0 = o.a0 ?? 0.06, a1 = style === 3 ? lerp(o.a0 ?? 0.06, o.a1 ?? 0.6, 0.45) : o.a1 ?? 0.6;
  const size = (o.size ?? 0.022) * sz, col = o.col ?? K.P.B;
  for (let i = 0; i < n; i++) {
    const u = lerp(u0, u1, (i + rng.range(0.15, 0.85)) / n), a = rng.range(a0, a1), s = size * rng.range(0.7, 1.3);
    for (const sd of [1, -1]) {
      const bb = u >= K.tailU ? t : b;
      if (o.layer) bb.layer(o.layer);
      if (o.eye) { // eye-spot: pale ring round a dark centre
        body.dot(bb, u, a, sd, s * 1.3, WHITE, 0.006, 1, { mode: 'hard', seg: 8 }); body.dot(bb, u, a, sd, s * 0.62, PUPIL, 0.009, 1, { mode: 'hard', seg: 8 });
      } else if (o.layer) body.dot(bb, u, a, sd, s, col, o.out ?? 0.006, o.len ?? 1, { core: mixHex(col, 0xffffff, 0.55) });
      else body.dot(bb, u, a, sd, s * (style === 0 ? 1.15 : 1), col, o.out ?? 0.005, style === 3 ? 0.7 : o.len ?? 1, { mode: style === 0 ? 'blur' : 'soft', core: style === 2 ? mixHex(col, K.P.A, 0.35) : col, seg: style >= 2 ? 8 : 7 });
      if (o.layer) bb.layer('main');
    }
  }
}
// An old scar: a thin pale slash across the skin, tapering at both ends.
function scar(K, bb, body, u0, u1, a0, a1, side, col = K.P.light) {
  const n = 4, rows = [], c = lin(col);
  for (let i = 0; i <= n; i++) {
    const q = i / n, u = lerp(u0, u1, q), a = lerp(a0, a1, q), w = 0.003 + 0.014 * Math.sin(PI * q);
    const mid = body.V(u, a, side, 0.002);
    mid.c = lmix(mid.c, c, 0.8);
    rows.push([body.V(u, a - w, side, 0.002), mid, body.V(u, a + w, side, 0.002)]);
  }
  markStrip(bb, rows);
}
// Evenly spaced row of dots along the body (lateral photophores, scutes, portholes of light).
function dotRow(K, body, o) {
  const { b, t } = K;
  const n = o.n ?? 7;
  for (let i = 0; i < n; i++) {
    const u = lerp(o.u0 ?? 0.2, o.u1 ?? 0.9, n === 1 ? 0.5 : i / (n - 1));
    for (const sd of o.sides ?? [1, -1]) {
      const bb = u >= K.tailU ? t : b, c = typeof o.col === 'function' ? o.col(i) : o.col;
      bb.layer(o.layer ?? 'main');
      body.dot(bb, u, typeof o.a === 'function' ? o.a(u) : o.a, sd, o.size ?? 0.02, c, o.out ?? 0.006, o.len ?? 1, o.layer === 'glow' ? { core: mixHex(c, 0xffffff, 0.6) } : { mode: o.mode ?? 'soft' });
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
    fanFin(b, r0, dA, dB, o.len, o.n ?? 2, (i) => (o.cols ? o.cols[i % o.cols.length] : K.P.fin2), o.lenFn ?? ((t) => 0.78 + 0.22 * Math.sin(PI * t)), r1,
      { rootCol: body.col ? body.V(o.u, o.a, s).c : null, sid: o.sid, str: o.str, rays: o.rays, sub: o.sub });
    if (o.layer) b.layer('main');
  }
}

// The face: a mouth line with a paler lip running back from the snout (+ teeth for the
// menacing ones), a nostril, and the rear edge of the gill cover with its shadow.
function face(K, body, o = {}) {
  const { b, P } = K;
  const mu = o.mouthU ?? 0.085, ma = o.mouthA ?? 0.6, dark = lin(o.mouthCol ?? shade(P.A, 0.3)), gu = o.gillU ?? 0.225;
  for (const s of [1, -1]) {
    if (!o.noMouth) {
      const n = 5, w = o.mouthW ?? 0.09, rows = [];
      for (let i = 0; i <= n; i++) {
        const q = i / n, u = lerp(0.0015, mu, q), a = ma + (o.smile ?? 0.02) * Math.sin(PI * q) + 0.035 * q * q, k = w * (0.26 + 0.26 * Math.sin(PI * Math.min(1, q * 1.25)));
        const row = [body.V(u, a - k * 2.2, s, 0.002), body.V(u, a - k * 0.9, s, 0.002), body.V(u, a, s, 0.002, dark), body.V(u, a + k * 0.5, s, 0.002, dark), body.V(u, a + k * 1.7, s, 0.002)];
        row[1].c = lmix(row[1].c, [1, 1, 1], 0.16 * Math.sin(PI * q));
        rows.push(row);
      }
      markStrip(b, rows);
      body.dot(b, mu * 0.5 + 0.012, ma - 0.26, s, 0.0042, shade(P.A, 0.4), 0.004, 1.5, { mode: 'hard', seg: 8 }); // nostril
    }
    if (o.teeth) {
      const n = o.teeth * 2;
      for (let i = 0; i < n; i++) {
        const ua = lerp(0.006, mu, i / n), ub = lerp(0.006, mu, (i + 1) / n);
        const p0 = body.pt(ua, ma, s, 0.006), p1 = body.pt(ub, ma, s, 0.006);
        const tip = body.pt((ua + ub) / 2, ma + (o.toothLen ?? 0.12) * (i % 2 ? 0.7 : 1), s, 0.008);
        tri(b, p0, p1, tip, TOOTH);
      }
    }
    if (o.gill !== false) { // a pale rim, a dark crease behind it and its shadow on the flank
      const a0 = 0.14, a1 = 0.8, n = 6, rows = [], gc = lin(o.gillCol ?? shade(P.A, 0.42)), ga = gillArc(gu, o.gillBulge), out = 0.0045;
      for (let i = 0; i <= n; i++) {
        const q = i / n, a = lerp(a0, a1, q), u = ga(a), e = Math.pow(Math.sin(PI * q), 0.4);
        const row = [u - 0.02, u - 0.005, u - 0.001, u + 0.006, u + 0.028].map((uu) => { const v = body.V(uu, a, s, out), k = K.markAt ? K.markAt(uu, a) : 0; if (k > 0) v.c = lmix(v.c, K.markCol, k); return v; });
        row[1].c = lmix(row[1].c, [1, 1, 1], 0.2 * e); row[2].c = lmix(row[2].c, gc, e); row[3].c = lmix(row[3].c, gc, 0.8 * e);
        rows.push(row);
      }
      markStrip(b, rows);
    }
  }
}

// ---------------------------------------------------------------------------
// Archetype: fish / slim / deep  (the classic fin-fish in three proportions)
function buildFinfish(K) {
  const { sp, rng: r, P, nm, b, t, big } = K;
  const kind = sp.shape;
  const is = K.is;
  const cod = is(/cod|pollack|pollock|whiting|saithe|haddock|toothfish|pouting/);
  const tuna = is(/tuna|bonito|albacore|amberjack|trevally|skipjack|bluefish|mackerel|wahoo|runner|pilot/);
  const robust = is(/grouper|bass|wrasse|snapper|sheephead|cabezon|rockfish|redfish|parrot|coelacanth|harbourmaster|lingcod|sculpin|stargazer|mawling|meagre/);
  const longfin = is(/wolffish|blenny|goby|shanny|weever|greenling|mahi|grayling/);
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
    hm = r.range(0.1, 0.155) + big * 0.012; wm = hm * r.range(0.5, 0.64); nose = r.range(0.14, 0.36); peak = r.range(0.28, 0.44); ped = r.range(0.18, 0.28);
    tail = r.pick(['fork', 'fork', 'round', 'trunc']); tailLen = r.range(0.16, 0.24); tailSpan = r.range(0.11, 0.18); fork = r.range(0.3, 0.7);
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
  // look-alike pass: give common neighbours their own silhouette
  const mullet = is(/thicklip|grey mullet/), sprat = is(/sprat/), tang = is(/tang|surgeon/), trigger = is(/trigger/), butterfly = is(/butterfly/), angel = is(/angelfish/);
  if (mullet) { nose = 0.42; peak = 0.34; ped = 0.26; wm = hm * 0.78; tail = 'fork'; fork = 0.42; }
  if (sprat) { hm = 0.088; wm = hm * 0.6; peak = 0.44; nose = 0.16; ped = 0.18; }
  if (tang) { nose = 0.1; tail = 'fork'; fork = 0.28; tailSpan *= 1.15; }
  if (trigger) { nose = 0.07; peak = 0.5; tail = 'trunc'; hbK = 0.9; }
  if (butterfly) { tail = 'trunc'; hm *= 1.06; }
  if (angel) { tail = 'round'; hm *= 1.08; }
  const er = mola ? 0.5 : kind === 'deep' ? 1.1 : tuna ? 1.7 : 1.35;
  const ht = tear(hm, nose, peak, ped, 0.75, er), hb = tear(hm * hbK, nose * 1.15, peak * (hatchet ? 0.9 : 1.08), ped, 0.75, hatchet ? 2.6 : er);
  const w = tear(wm, nose * 1.3, peak * 0.85, mola ? 0.4 : 0.14, 0.75, 1.1);
  // scales: big plates on wrasses and snappers, fine on cod, next to none on tunas and deep-sea oddities
  const smoothSkin = tuna || mola || rattail || is(/remora|wolffish|blenny|goby|shanny|clown|sculpin|stargazer|lump|viper|fang|barreleye|hatchet|gapejaw|mawling/);
  const rows = robust || idol ? 15 : cod ? 26 : salmon ? 22 : kind === 'slim' ? 22 : 19;
  const body = stdBody(K, {
    Lb, ht, hb, w, tailU: mola ? 0.88 : 0.75,
    angs: kind === 'deep' ? [0, 22, 46, 72, 98, 124, 152, 180] : undefined,
    sqy: kind === 'deep' ? 0.85 : 1,
    stripeN: kind === 'deep' ? 2 + ((K.seed >>> 4) % 3) : undefined,
    sid: smoothSkin ? SURF.FSKIN : SURF.FSCALE, rows: smoothSkin ? 22 : rows + Math.round(big * 8),
  });
  const end = body.rings[body.rings.length - 1].c, hp = ht(1);
  const pedCol = body.V(1, 0.5).c;

  // --- tail ------------------------------------------------------------------
  const finGlow = K.glow && is(/fin|wish|aurora|opal|cathedral/);
  if (finGlow) t.layer('glow');
  const fc = finGlow ? P.B : P.fin, fcD = finGlow ? shade(P.B, 0.85) : P.finD;
  caudal(t, end, hp * 0.95, { type: tail, len: tailLen, span: tailSpan, fork, col: fc, col2: fcD, thin: tuna ? 0.62 : 0.5, rootCol: pedCol });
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
    const tall = (idol || r.chance(0.25)) && !tang && !trigger;
    if (trigger) {
      // a single upright trigger spine, then mirrored soft fins set far back
      const p = body.top(0.3); spike(b, p, add(p, [0, 0.13, -0.03]), 0.01, P.finD, 4);
      dorsal(0.34, 0.42, dh * 0.5, FIN.tri, { n: 2, sweep: 0.4 });
      dorsal(0.56, 0.86, dh * 1.1, FIN.sickle, { n: 4, sweep: 0.7 });
      anal(0.56, 0.86, dh * 1.1, FIN.sickle, { n: 4, sweep: 0.7 });
    } else {
    dorsal(0.2, 0.9, dh * (tall ? 1.3 : 0.9), tall ? FIN.back : FIN.sail, { n: 6, jag: tall ? 0 : 0.18, sweep: tall ? 0.9 : 0.3 });
    anal(0.5, 0.9, dh * (tall ? 1.3 : 0.85), tall ? FIN.back : FIN.lobe, { n: 4, sweep: tall ? 0.9 : 0.3 });
    if (is(/idol/)) dorsal(0.36, 0.5, 0.42, FIN.sickle, { n: 2, sweep: 1.5, col: WHITE, col2: WHITE });
    if (is(/dory/)) for (let i = 0; i < 4; i++) { const u = 0.26 + i * 0.07, p = body.top(u); spike(b, p, add(p, [0, 0.2 - i * 0.02, -0.1]), 0.006, P.fin, 3); }
    }
    // angelfish trail long streamers off the back of both fins; butterflyfish trail one thread
    if (angel) for (const sg of [1, -1]) { const p = sg > 0 ? body.top(0.84, -0.004) : body.bot(0.84, -0.004); spike(b, p, add(p, [0, sg * 0.1, -0.24]), 0.012, P.fin, 4, P.finD); }
    if (butterfly) { const p = body.top(0.7, -0.004); spike(b, p, add(p, [0, 0.12, -0.26]), 0.005, P.fin, 5); }
  } else if (longfin || rattail) {
    dorsal(rattail ? 0.3 : 0.2, 0.97, dh * (is(/mahi/) ? 1.25 : is(/grayling/) ? 1.7 : 0.85), FIN.long, { n: 7, jag: 0.15, sweep: 0.25, shape: is(/mahi|grayling/) ? FIN.spiny : FIN.long });
    anal(0.45, 0.97, dh * 0.7, FIN.long, { n: 5, sweep: 0.25 });
  } else if (robust || is(/lionfish/)) {
    dorsal(0.25, 0.6, dh * (is(/lionfish/) ? 1.9 : 1), FIN.spiny, { n: 6, jag: is(/lionfish/) ? 0.75 : 0.4, sweep: 0.2 });
    dorsal(0.6, 0.86, dh * 1.1, FIN.lobe, { n: 3, sweep: 0.5 });
    anal(0.6, 0.84, dh * 0.9, FIN.lobe, { n: 3, sweep: 0.5 });
  } else if (pike) {
    dorsal(0.72, 0.9, dh * 1.2, FIN.tri, { n: 3, sweep: 0.6 }); anal(0.72, 0.9, dh * 1.1, FIN.tri, { n: 3, sweep: 0.6 });
    if (is(/barracuda/)) dorsal(0.36, 0.46, dh * 1.1, FIN.tri, { n: 2, sweep: 0.5 });
  } else if (mullet) {
    dorsal(0.34, 0.44, dh * 1.05, FIN.spiny, { n: 4, jag: 0.5, sweep: 0.3 });
    dorsal(0.64, 0.76, dh * 0.95, FIN.tri, { n: 3, sweep: 0.6 });
    anal(0.64, 0.78, dh * 0.85, FIN.tri, { n: 3, sweep: 0.6 });
  } else if (sprat) {
    dorsal(0.4, 0.54, dh * 1.25, FIN.tri, { n: 3, sweep: 0.5 });
    anal(0.7, 0.84, dh * 0.7, FIN.tri, { n: 3, sweep: 0.6 });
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
  // phase D species: a tripodfish stands on three long fin rays; the Bonecrown wears an old skull as a helmet
  if (is(/tripod/)) { for (const s of [1, -1]) { const p = body.pt(0.36, 1, s); spike(b, p, add(p, [s * 0.04, -0.42, -0.04]), 0.008, P.fin, 4); } const q = body.pt(0.9, 1, 1); spike(b, q, add(q, [0, -0.36, -0.2]), 0.008, P.fin, 4); }
  if (is(/bonecrown/)) { bump(b, body.top(0.12, -0.01), norm([0, 1, 0.35]), wm * 0.95, 0.06, wm * 0.6, 0xd8cfb8, 0xefe8d8, 6); for (const s of [1, -1]) { const p = body.top(0.1); spike(b, p, add(p, [s * 0.07, 0.1, -0.05]), 0.012, 0xefe8d8, 4); } }
  if (mullet) { const n0 = body.rings[0].c; bump(b, add(n0, [0, -0.012, -0.012]), norm([0, -0.2, 1]), wm * 0.55, 0.022, wm * 0.4, mixHex(P.A, 0xd8a090, 0.4), mixHex(P.A, 0xe8b8a8, 0.5), 6); }
  if (is(/young pollack/)) { const n0 = body.rings[0].c; tri(b, add(n0, [0.03, -0.03, -0.02]), add(n0, [-0.03, -0.03, -0.02]), add(n0, [0, -0.03, 0.04]), P.belly); for (const s of [1, -1]) body.paint(b, 0.24, 0.92, 0.3, 0.33, s, shade(P.A, 0.5), 0.005); }
  if (sprat) for (let i = 0; i < 7; i++) { const u = 0.2 + i * 0.07, p = body.bot(u, -0.002); tri(b, add(p, [0, 0, 0.02]), add(p, [0, 0, -0.02]), add(p, [0, -0.014, -0.012]), P.belly); }
  if (tang) for (const s of [1, -1]) { const p = body.pt(0.86, 0.5, s); spike(b, add(p, [s * 0.004, 0, 0.02]), add(p, [s * 0.01, 0, -0.03]), 0.01, P.C ?? WHITE, 3, WHITE); }
  if (butterfly) { const n0 = body.rings[0].c; spike(b, add(n0, [0, 0, -0.02]), add(n0, [0, -0.01, 0.09]), 0.022, P.A, 5, P.B); }
  if (trigger) { const n0 = body.rings[0].c; bump(b, add(n0, [0, 0, -0.01]), [0, 0, 1], 0.03, 0.03, 0.02, P.A, P.C ?? P.B, 5); }
  if (is(/blenny/)) for (const s of [1, -1]) spike(b, body.pt(0.1, 0.12, s), add(body.pt(0.1, 0.12, s), [s * 0.02, 0.05, 0]), 0.008, P.B, 3);
  if (is(/gilthead|wishfish/)) body.paint(b, 0.06, 0.09, 0, 0.3, 1, P.B, 0.005), body.paint(b, 0.06, 0.09, 0, 0.3, -1, P.B, 0.005);

  // --- pattern extras --------------------------------------------------------
  if (sturgeon) {
    dotRow(K, body, { a: 0.02, n: 7, u0: 0.2, u1: 0.72, size: 0.022, col: P.B, sides: [1], mode: 'hard' });
    dotRow(K, body, { a: 0.5, n: 8, u0: 0.24, u1: 0.9, size: 0.018, col: P.B, mode: 'hard' });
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
  if (K.menace && sp.shape === 'fish') for (let i = 0; i < 3; i++) scar(K, b, body, 0.3 + i * 0.12, 0.37 + i * 0.12, 0.18 + i * 0.05, 0.25 + i * 0.05, i % 2 ? 1 : -1);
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
    const nT = Math.max(1, Math.round(((o.teeth ?? 2) * 8) / n)), len = (upper ? o.lenUp ?? 0.05 : o.lenDn ?? 0.06);
    if (!(o.teeth ?? 2)) continue;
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
    tailU: 0.74, stripeN: 6, duty: 0.36, skin: { u0: 0.2, tigerA: 1.7, tigerN: 7, bellyA: 0.5 }, sid: SURF.FSKIN, rows: 26, gillU: 0.19,
  });
  const sk = { sid: SURF.FSKIN, str: 0.5, rootCol: body.V(1, 0.5).c }; // sharks have no fin rays
  const end = body.rings[body.rings.length - 1].c;
  const fin = P.pat === 'tips' ? P.B : shade(P.A, 0.86), finD = shade(fin, 0.86);
  const shark = FIN.shark;
  if (ghost) {
    caudal(t, end, 0.004, { type: 'point', len: 0.02, span: 0.01, col: fin, ...sk });
    ridgeFin(t, body, { u0: 0.74, u1: 0.99, h: 0.035, shape: FIN.long, n: 4, col: fin, col2: finD, ...sk });
    ridgeFin(b, body, { u0: 0.42, u1: 0.74, h: 0.045, shape: FIN.long, n: 4, col: fin, col2: finD, ...sk });
    ridgeFin(b, body, { u0: 0.2, u1: 0.33, h: 0.17, shape: shark, n: 5, ...sk, sweep: 0.5, col: fin, col2: finD });
    const sp0 = body.top(0.2); spike(b, sp0, add(sp0, [0, 0.19, -0.05]), 0.008, P.light, 3);
    sideFins(K, body, { u: 0.2, a: 0.66, len: 0.32, n: 3, root: 0.08, dirA: [0.95, 0.05, 0.3], dirB: [0.3, 0.25, 0.95], cols: [fin], ...sk });
    sideFins(K, body, { u: 0.44, a: 0.85, len: 0.12, n: 1, dirA: [0.6, 0.4, 0.6], dirB: [0.2, 0.4, 0.9], cols: [fin], ...sk });
  } else {
    caudal(t, end, hm * ped, { type: 'hetero', len: thresher ? 0.82 : cat ? 0.25 : r.range(0.25, 0.29), span: thresher ? 0.3 : cat ? 0.11 : r.range(0.2, 0.25), low: thresher ? 0.45 : fat ? 1.15 : 1, col: fin, col2: finD, ...sk });
    const d0 = cat ? 0.5 : slow ? 0.44 : r.range(0.32, 0.38), dh = cat ? 0.085 : slow ? 0.07 : r.range(0.15, 0.185) * (fat ? 1.08 : 1);
    ridgeFin(b, body, { u0: d0, u1: d0 + (cat ? 0.11 : 0.15), h: dh, shape: shark, n: 5, ...sk, sweep: 0.75, col: fin, col2: finD });
    ridgeFin(K.at(0.75), body, { u0: cat ? 0.72 : 0.7, u1: cat ? 0.81 : 0.77, h: cat ? 0.065 : 0.045, shape: shark, n: 5, ...sk, sweep: 0.8, col: fin, col2: finD });
    ridgeFin(K.at(0.75), body, { u0: 0.72, u1: 0.79, h: 0.04, shape: shark, n: 5, ...sk, sweep: 0.8, sign: -1, col: finD, col2: finD });
    const pl = (cat ? 0.15 : is(/blue|thresher/) ? 0.3 : r.range(0.21, 0.26)) * (slow ? 0.7 : 1);
    sideFins(K, body, { u: 0.27, a: 0.72, len: pl, n: 2, root: 0.1, da: 0.03, dirA: [0.85, 0.3, 0.45], dirB: [0.35, 0.3, 0.95], cols: [fin], lenFn: (tt) => 1 - 0.62 * Math.pow(tt, 0.8), ...sk });
    sideFins(K, body, { u: 0.6, a: 0.88, len: 0.08, n: 1, root: 0.05, da: 0.02, dirA: [0.6, 0.5, 0.5], dirB: [0.2, 0.4, 0.9], cols: [finD], ...sk });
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
  if (is(/scar/) || sp.hostile) for (let i = 0; i < 4; i++) { const u = 0.3 + i * 0.11, s = i % 2 ? 1 : -1; scar(K, K.at(u + 0.03), body, u, u + 0.08, 0.1 + (i % 3) * 0.08, 0.17 + (i % 3) * 0.08, s); }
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
    tailU: 0.76, stripeN: 7, duty: 0.28, skin: { tigerA: 1.5, u0: 0.26 }, sid: SURF.FSKIN, rows: 26, gillU: 0.2,
  });
  const end = body.rings[body.rings.length - 1].c, n0 = body.rings[0].c;
  // bill
  const bl = sword ? r.range(0.34, 0.4) : r.range(0.24, 0.3), glow = K.glow;
  const tip = add(n0, [0, 0.012, bl]);
  if (glow) b.layer('glow');
  if (is(/horn/)) { // spiral horn in alternating bands
    for (let i = 0; i < 5; i++) { const p0 = mix3(add(n0, [0, 0.005, -0.03]), tip, i / 5), p1 = mix3(add(n0, [0, 0.005, -0.03]), tip, (i + 1) / 5); tube(b, [p0, p1], [0.024 * (1 - i / 5.5), 0.024 * (1 - (i + 1) / 5.5)], i % 2 ? P.B : WHITE, { angs: [0, 60, 120, 180] }); }
  } else spike(b, add(n0, [0, 0.005, -0.03]), tip, 0.024, glow ? P.B : shade(P.A, 0.8), 4, glow ? (P.C ?? P.B) : shade(P.A, 0.62));
  b.layer('main');
  spike(b, add(n0, [0, -0.018, -0.03]), add(n0, [0, -0.02, 0.07]), 0.016, P.belly, 3);
  // fins
  const fin = P.fin, finD = P.finD;
  caudal(t, end, hm * 0.1, { len: r.range(0.15, 0.18), span: r.range(0.24, 0.3), fork: 0.82, thin: 0.66, col: fin, col2: finD, rootCol: body.V(1, 0.5).c });
  for (const s of [1, -1]) tri(t, mad(end, [s, 0, 0], 0.004), add(end, [s * 0.035, 0, 0.03]), add(end, [0, 0, 0.07]), finD); // peduncle keels
  if (sail) ridgeFin(b, body, { u0: 0.13, u1: 0.74, h: r.range(0.27, 0.32), shape: FIN.sail, n: 14, jag: 0.1, sweep: 0.2, col: fin, col2: finD });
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
    Lb, us: [0, 0.05, 0.1, 0.15, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.76, 0.82, 0.87, 0.91, 0.95, 1],
    ht: tear(hm, 0.24, 0.42, 0.13, ef, box ? 0.45 : 1.3), hb: tear(hm * (lump ? 0.8 : 1), 0.24, 0.44, 0.13, ef, box ? 0.45 : 1.3), w: tear(wm, 0.3, 0.4, 0.1, ef, box ? 0.45 : 1.2),
    angs: box ? [0, 22, 45, 68, 90, 112, 135, 158, 180] : ANG_BODY, sqx: box ? 0.45 : 1, sqy: box ? 0.45 : 1, tailU: 0.87, stripeN: 4,
    sid: box ? SURF.SHELL : SURF.FSKIN, rows: box ? 26 : 20, gillU: 0.3, skin: { u0: 0.26 },
  });
  const rootCol = body.V(1, 0.5).c;
  const end = body.rings[body.rings.length - 1].c;
  const gl = K.glow;
  caudal(t, end, hm * 0.12, { type: 'round', len: 0.15, span: 0.1, col: P.fin, col2: P.finD, rootCol });
  ridgeFin(b, body, { u0: 0.7, u1: 0.85, h: 0.1, shape: FIN.lobe, n: 3, sweep: 0.7, col: P.fin, col2: P.finD });
  ridgeFin(b, body, { u0: 0.72, u1: 0.85, h: 0.08, shape: FIN.lobe, n: 3, sweep: 0.7, sign: -1, col: P.fin, col2: P.finD });
  sideFins(K, body, { u: 0.4, a: 0.52, len: 0.14, n: 3, root: 0.05, dirA: [0.9, -0.5, 0.3], dirB: [0.8, 0.6, 0.5] });
  if (lump) ridgeFin(b, body, { u0: 0.2, u1: 0.62, h: 0.09, shape: FIN.lobe, n: 4, sweep: 0.1, col: P.A, col2: P.back });
  eyes(K, body, 0.13, 0.32, lerp(0.07, 0.05, K.big), { side: 0.35, pupil: 0.5 });
  // beak: two pale tooth plates with the mouth slit between them
  const n0 = add(body.rings[0].c, [0, -hm * 0.06, -0.012]), br = hm * 0.16;
  bump(b, n0, [0, 0, 1], br * 1.25, 0.016, br, mixHex(P.A, 0xffffff, 0.3), WHITE, 10);
  quad(b, add(n0, [-br * 0.85, 0.003, 0.0215]), add(n0, [br * 0.85, 0.003, 0.0215]), add(n0, [br * 0.85, -0.003, 0.0215]), add(n0, [-br * 0.85, -0.003, 0.0215]), MOUTH);
  for (const s of [1, -1]) body.paint(b, 0.012, 0.05, 0.5, 0.56, s, shade(P.A, 0.35), 0.004, 0.008);
  if (spiny) {
    const sc = gl ? (star ? P.C ?? P.B : P.B) : mixHex(P.A, 0xffffff, 0.7), sl = star ? 0.14 : r.range(0.05, 0.08);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) for (const s of [1, -1]) {
      if (j === 0 && s < 0) continue;
      const u = 0.24 + i * 0.13 + (j % 2) * 0.05, a = j === 0 ? 0 : 0.06 + j * 0.2 + (i % 2) * 0.04;
      if (u > 0.82 || (Math.abs(u - 0.4) < 0.08 && Math.abs(a - 0.55) < 0.12)) continue;
      const bb = K.at(u), p = body.pt(u, a, s, -0.004), nn = norm(add(body.nrm(u, a, s), [0, 0, -0.35]));
      if (gl) bb.layer('glow');
      spike(bb, p, mad(p, nn, sl * (star && (i + j) % 2 ? 0.55 : 1)), star ? 0.022 : 0.016, gl ? sc : mixHex(sc, P.A, 0.5), 3, sc);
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
    Lb, us: [0, jaw, 0.235, 0.3, 0.375, 0.45, 0.525, 0.6, 0.665, 0.73, 0.785, 0.84, 0.885, 0.93, 0.965, 1], ht, hb, w, angs: [0, 30, 60, 90, 120, 150, 180], open: true, tailU: 0.73,
    warp: jawWarp(jaw * Lb * 0.92, 0.07, 0.02), skin: { u0: 0.26 }, sid: SURF.FSKIN, rows: 18, gillU: 0.3,
  });
  const rootCol = body.V(1, 0.5).c;
  const tl = K.menace ? 1.3 : 1;
  maw(K, b, body, { teeth: 2, lenUp: 0.075 * tl, lenDn: 0.1 * tl, glowTeeth: false, lip: 0.14 });
  const end = body.rings[body.rings.length - 1].c;
  if (gulper) caudal(t, end, 0.01, { type: 'point', len: 0.06, span: 0.01, col: P.fin });
  else caudal(t, end, hm * 0.2, { type: 'round', len: 0.2, span: 0.13, col: P.fin, col2: P.finD, rootCol });
  ridgeFin(K.at(0.8), body, { u0: 0.66, u1: gulper ? 0.98 : 0.88, h: 0.08, shape: gulper ? FIN.long : FIN.lobe, n: 3, sweep: 0.6, col: P.fin, col2: P.finD });
  ridgeFin(K.at(0.8), body, { u0: 0.7, u1: gulper ? 0.98 : 0.88, h: 0.06, shape: gulper ? FIN.long : FIN.lobe, n: 3, sweep: 0.6, sign: -1, col: P.fin, col2: P.finD });
  sideFins(K, body, { u: 0.5, a: 0.55, len: 0.13, n: 2, root: 0.05, dirA: [0.9, -0.2, 0.4], dirB: [0.6, 0.5, 0.7] });
  eyes(K, body, jaw + 0.03, 0.2, lerp(0.034, 0.024, K.big), { side: 0.3, glow: K.glow });
  // lure(s)
  const lureCol = K.glow ? P.B : P.C ?? 0xfff2a8;
  const lure = (u, hgt, fwd, rr, col) => {
    const p0 = body.top(u, -0.01), p3 = add(p0, [0, hgt * 0.62, fwd]);
    tube(b, [p0, add(p0, [0, hgt * 0.8, fwd * 0.2]), add(p0, [0, hgt, fwd * 0.62]), p3], [0.012, 0.009, 0.007, 0.006], P.dark, { smooth: true, segs: 6, ref: [1, 0, 0] });
    b.layer('glow'); ball(b, [p3[0], p3[1] - rr * 0.5, p3[2]], rr, mixHex(col, 0xffffff, 0.45), { bot: col, seg: 9, rings: 6 }); b.layer('main');
  };
  lure(jaw + 0.06, r.range(0.2, 0.26), r.range(0.26, 0.34), K.menace ? 0.05 : 0.042, lureCol);
  if (many) { lure(0.42, 0.2, 0.1, 0.03, P.C ?? lureCol); lure(0.56, 0.17, -0.02, 0.026, lureCol); for (const s of [1, -1]) { const p = body.pt(0.34, 0.3, s); tube(b, [p, add(p, [s * 0.1, 0.1, 0.03])], [0.008, 0.005], P.dark); b.layer('glow'); ball(b, [p[0] + s * 0.1, p[1] + 0.1, p[2] + 0.03], 0.024, P.C ?? lureCol, { seg: 7, rings: 4 }); b.layer('main'); } }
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
  const sole = is(/sole/), round = is(/turbot|brill|dab|mirage/), hal = is(/halibut/), turbot = is(/turbot/), brill = is(/brill/);
  const wm = sole ? r.range(0.17, 0.2) : turbot ? r.range(0.36, 0.39) : brill ? r.range(0.27, 0.29) : round ? r.range(0.3, 0.35) : hal ? r.range(0.2, 0.23) : r.range(0.23, 0.28);
  const Lb = 0.8, under = P.pat === 'belly' ? P.B : mixHex(P.A, 0xf4f0e4, 0.75);
  const body = stdBody(K, {
    Lb, us: [0, 0.04, 0.075, 0.11, 0.155, 0.2, 0.26, 0.32, 0.385, 0.45, 0.515, 0.58, 0.64, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1],
    w: tear(wm, sole ? 0.5 : 0.16, sole ? 0.3 : hal ? 0.36 : 0.42, 0.15, sole ? 0.6 : 0.85, hal ? 1.5 : 1.15),
    ht: tear(0.045, 0.35, 0.34, 0.3), hb: tear(0.024, 0.4, 0.34, 0.3), angs: [0, 24, 48, 70, 90, 112, 146, 180], sqy: 0.6, tailU: 0.8,
    skin: { tint: (c, u, a) => mixHex(c, under, smoothstep(0.5, 0.6, a)), bellyK: 0 }, rows: 46, v0: 0.02, gillU: 0.2,
  });
  const end = body.rings[body.rings.length - 1].c;
  // fringe of fins round the body, horizontal tail fan
  const fw = r.range(0.05, 0.075);
  const fus = mergeUs(linspace(0.07, 0.9, 20), [K.tailU], 0.015), fc = finCols(P.fin, P.finD, P.A);
  for (const s of [1, -1]) for (const [bb, lo, hi] of [[b, 0, K.tailU], [t, K.tailU, 1]]) {
    const roots = [], tips = [], vs = [];
    for (const u of fus) {
      if (u < lo - 1e-6 || u > hi + 1e-6) continue;
      const tt = (u - 0.07) / 0.83, e = body.pt(u, 0.5, s, -0.005);
      roots.push(e); tips.push(add(e, [s * fw * Math.pow(Math.sin(PI * Math.min(1, tt * 1.1 + 0.03)), 0.5), -0.004, -fw * 0.5 * tt])); vs.push(tt * 34);
    }
    finStrip(bb, roots, tips, vs, () => fc);
  }
  const tl = r.range(0.19, 0.23), ts = r.range(0.13, 0.17);
  fanFin(t, end, [-ts / tl * 1.1, 0, -1], [ts / tl * 1.1, 0, -1], tl, 1, () => P.fin, (tt) => (hal ? 1.05 - 0.2 * Math.sin(PI * tt) : 0.85 + 0.15 * Math.sin(PI * tt)), end, { sub: 12, rays: 13, rootCol: body.V(1, 0.1).c });
  // both eyes on the +X half
  const er = lerp(0.034, 0.024, K.big);
  for (const [u, a] of [[0.12, 0.1], [0.17, 0.36]]) {
    const p = body.pt(u, a, 1, -0.004);
    bump(b, p, [0, 1, 0], er * 1.3, er * 0.7, er * 1.05, P.back, P.back, 8);
    eyeAt(K, b, add(p, [0, er * 0.65, 0]), norm([0.25, 1, 0.25]), er, { bulge: 0.5 });
  }
  body.paint(b, 0.0, 0.06, 0.2, 0.3, 1, shade(P.A, 0.45), 0.005);
  for (const s of [1, -1]) body.paint(b, 0.215, 0.228, 0.04, 0.34, s, shade(P.A, 0.7), 0.004);
  // turbot: bony knobs scattered over the top; brill: free fin rays fringing the head; sole: dark pectoral spot
  if (turbot) for (let i = 0; i < 18; i++) { const u = r.range(0.22, 0.85), a = r.range(0.06, 0.4); bump(b, body.pt(u, a, 1, -0.004), [0, 1, 0], 0.012, 0.012, 0.007, shade(P.A, 0.8), mixHex(P.A, 0xffffff, 0.3), 5); }
  if (brill) for (let i = 0; i < 5; i++) { const u = 0.08 + i * 0.03, e = body.pt(u, 0.5, 1, -0.005); spike(b, e, add(e, [0.05 + i * 0.004, 0.008, 0.02]), 0.004, P.fin, 3); }
  if (sole) body.dot(b, 0.25, 0.3, 1, 0.022, shade(P.A, 0.3), 0.006);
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
    Lb: Ld, us: [0, 0.03, 0.06, 0.11, 0.16, 0.23, 0.3, 0.36, 0.42, 0.48, 0.54, 0.6, 0.66, 0.72, 0.78, 0.84, 0.9, 0.95, 1],
    w, ht: curve([[0, 0.016], [0.2, th], [0.5, th * 1.1], [1, th * 0.5]]), hb: curve([[0, 0.012], [0.3, th * 0.5], [1, th * 0.35]]),
    angs: [0, 14, 28, 44, 60, 76, 90, 112, 146, 180], sqy: 2.2, tailU: 1.5, nose: manta ? 0.02 : undefined,
    warp: (p, u, sx) => [p[0], p[1] + dih * w(u) * sx * sx, p[2] - sweep * w(u) * sx * sx],
    skin: { tint: (c, u, a) => mixHex(P.pat === 'tips' ? mixHex(c, P.B, smoothstep(0.3, 0.42, a)) : c, under, smoothstep(0.5, 0.6, a)), bellyK: 0 },
    sid: SURF.FSKIN, rows: 34, v0: 0.02,
  });
  const end = body.rings[body.rings.length - 1].c;
  K.tailU = 2; K.setPivot(end);
  // tail
  const fin = P.pat === 'tips' ? P.B : shade(P.A, 0.8);
  if (torpedo || angel) {
    const tb = tube(t, [end, add(end, [0, 0, -0.2]), add(end, [0, 0, -0.34])], [0.05, 0.03, 0.014], (u, a) => mixHex(P.A, under, smoothstep(0.5, 0.7, a)), { segs: 6, sid: SURF.FSKIN });
    caudal(t, add(end, [0, 0, -0.33]), 0.014, { type: torpedo ? 'round' : 'hetero', len: 0.14, span: 0.09, col: fin, col2: shade(fin, 0.85) });
    ridgeFin(t, tb, { u0: 0.3, u1: 0.55, h: 0.06, shape: FIN.tri, n: 2, sweep: 0.6, col: fin }); ridgeFin(t, tb, { u0: 0.62, u1: 0.84, h: 0.05, shape: FIN.tri, n: 2, sweep: 0.6, col: fin });
  } else {
    const tlen = manta ? 0.5 : r.range(0.36, 0.46);
    const tb = tube(t, [end, add(end, [0, 0, -tlen * 0.5]), add(end, [0, -0.005, -tlen])], [manta ? 0.016 : 0.026, 0.012, 0.003], (u, a) => mixHex(P.back, under, smoothstep(0.5, 0.7, a)), { segs: 7, sid: SURF.FSKIN });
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
      const p0 = body.pt(0.02, 0.42, s), p1 = body.pt(0.08, 0.48, s);
      quad(b, p0, add(p0, [s * 0.01, -0.01, 0.11]), add(p1, [s * 0.03, -0.015, 0.1]), p1, P.A);
      eyeAt(K, b, body.pt(0.09, 0.47, s, -0.004), norm([s, 0.35, 0.2]), er);
    }
    for (const s of [1, -1]) body.paint(b, 0.0, 0.02, 0.0, 0.4, s, MOUTH, 0.004);
  } else {
    const eu = angel ? 0.12 : torpedo ? 0.16 : 0.24;
    for (const s of [1, -1]) {
      const p = add(body.top(eu, -0.006), [s * 0.05, -0.008, 0]);
      bump(b, p, [0, 1, 0], er * 1.25, er * 0.6, er, P.back, P.back, 8);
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
    Lb: L, path, us: [0, jaw, 0.09, 0.14, ...linspace(0.2, 1, 17)], w: wC, ht: hC, hb: hC,
    angs: [0, 36, 72, 108, 144, 180], tailU: 0.66, open, nose: lamprey ? 0 : undefined, stripeN: 9, s0: 0.14, duty: 0.4,
    warp: open ? jawWarp(jaw * L * 0.9, gulper ? 0.03 : 0.012, gulper ? 0.05 : 0.01) : null, skin: { u0: 0.2, u1: 1, tigerN: 14 },
    sid: SURF.FSKIN, rows: 12, gillU: 0.13,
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
  if (is(/narwhal/)) { const c = body.rings[0].c; spike(b, add(c, [0.01, 0, -0.01]), add(c, [0.02, 0.01, 0.55]), rad * 0.22, 0xefe8d8, 5, 0xd8d0c0); }   // one spiralled tusk
  if (codish) { const c = body.pt(0.03, 1, 1); tri(b, add(c, [0, 0.004, 0.006]), add(c, [0, 0.004, -0.006]), add(c, [0, -0.04, -0.015]), P.belly); }
  if (P.pat === 'spots') spots(K, body, { n: 14, u0: 0.14, u1: 0.95, a0: 0.05, a1: 0.6, size: rad * 0.5 });
  if (K.glow) { // lightning zigzag down the flank
    dotRow(K, body, { a: (u) => 0.4 + 0.22 * Math.sin(u * 60), n: 16, u0: 0.12, u1: 0.96, size: rad * 0.55, col: P.B, layer: 'glow', len: 1.8 });
    dotRow(K, body, { a: 0.02, n: 8, u0: 0.2, u1: 0.9, size: rad * 0.4, col: P.B, layer: 'glow', sides: [1] });
  }
  if (P.pat === 'tips') { // glowing / coloured tail tip
    if (sp.zone >= 8) t.layer('glow');
    ball(t, end, rad * 0.75, P.B, { seg: 7, rings: 4 }); spike(t, end, add(end, [0, rad * 1.6, -rad * 1.4]), rad * 0.5, P.B, 3);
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
  const palm = new Body({
    us: [0, 0.18, 0.35, 0.55, 0.75, 0.9, 1], path: (u) => [0, 0, s * 0.6 * (1 - u)], straight: true,
    w: curve([[0, s * 0.14], [0.35, s * 0.24], [0.75, s * 0.2], [1, s * 0.09]]), ht: curve([[0, s * 0.13], [0.35, s * 0.2], [0.75, s * 0.16], [1, s * 0.08]]),
    angs: [0, 45, 90, 135, 180], col: (u, a) => mixHex(colTop, colLow, smoothstep(0.55, 0.78, a)), sid: SURF.SHELL, rows: 9, str: () => 0.6,
  });
  palm.emitS(b, 0, 6);
  palm.cap(b, 6, colLow);
  spike(b, [0, -s * 0.05, s * 0.52], [0, -s * 0.02, s], s * 0.11, colTip, 6, shade(colTip, 0.85));
  spike(b, [0, s * 0.07, s * 0.5], [0, s * (0.05 + open * 0.3), s * 0.97], s * 0.09, colTip, 6, shade(colTip, 0.85));
  b.pop();
}

// ---------------------------------------------------------------------------
// Archetype: squid  (mantle first, arms trailing)
function buildSquid(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const vamp = is(/vampire/), giant = is(/giant|colossal/);
  const Lm = vamp ? 0.4 : 0.52, rm = vamp ? 0.12 : r.range(0.072, 0.09) * (giant ? 1.1 : 1);
  const prof = curve([[0, 0.008], [0.1, rm * 0.5], [0.45, rm * 0.92], [0.8, rm], [1, rm * 0.82]]);
  const angs = [0, 30, 60, 90, 120, 150, 180];
  K.tailU = 2;
  const body = new Body({
    us: [0, 0.04, 0.1, 0.19, 0.28, 0.39, 0.5, 0.62, 0.75, 0.86, 0.94, 1], path: (u) => [0, 0, -u * Lm], straight: true, r: prof, angs,
    col: (K.skin = skinFn(K)), sid: SURF.FSKIN, rows: 14,
  });
  body.emitS(b, 0, 11);
  body.cap(b, 11, P.dark);
  // head
  const hz = -Lm + 0.015, hl = 0.11, hr = rm * 0.66;
  const head = new Body({
    us: [0, 0.25, 0.5, 0.75, 1], path: (u) => [0, 0, hz - u * hl], straight: true, r: curve([[0, hr * 0.9], [0.5, hr * 1.1], [1, hr * 0.8]]), angs,
    col: (u, a) => mixHex(P.A, P.belly, 0.7 * smoothstep(0.55, 0.92, a)), sid: SURF.FSKIN, rows: 10,
  });
  head.emitS(b, 0, 4); head.cap(b, 4, P.dark);
  for (const s of [1, -1]) eyeAt(K, b, head.pt(0.5, 0.45, s, -0.004), norm([s, 0.15, 0.05]), giant ? 0.05 : 0.042, { pupil: 0.55, glow: K.glow && vamp, glowCol: 0xff4a4a });
  // fins at the mantle tip
  const fw = vamp ? 0.1 : r.range(0.14, 0.19), fu = vamp ? 0.4 : r.range(0.36, 0.5);
  const soft = { sid: SURF.FSKIN, str: 0.5 };
  for (const s of [1, -1]) {
    if (vamp) { const p = body.pt(0.3, 0.3, s); fanFin(b, p, [s * 0.9, 0.5, 0.3], [s * 0.7, 0.3, -0.7], 0.11, 2, () => P.fin, undefined, p, { ...soft, rootCol: P.A }); continue; }
    const roots = [], tips = [], vs = [], fc = finCols(P.fin, P.finD, P.A);
    for (let i = 0; i <= 10; i++) {
      const tt = i / 10, e = body.pt(lerp(0.02, fu, tt), 0.5, s, -0.003), hgt = Math.pow(Math.sin(PI * Math.pow(tt, 1.3)), 0.75);
      roots.push(e); tips.push(add(e, [s * fw * hgt, 0, (0.62 - tt) * fu * Lm * 0.3 * hgt])); vs.push(tt * 8);
    }
    finStrip(b, roots, tips, vs, () => fc, soft);
  }
  // arms + two long tentacles
  const H = [0, 0, hz - hl];
  K.setPivot(H);
  const al = vamp ? 0.34 : r.range(0.3, 0.38), arms = [];
  const armCol = (u, a) => mixHex(P.A, P.belly, smoothstep(0.4, 0.8, a));
  for (let k = 0; k < 8; k++) {
    const ph = ((k + 0.5) / 8) * TAU, c = Math.cos(ph), sn = Math.sin(ph), S = add(H, [c * hr * 0.55, sn * hr * 0.55, 0.01]);
    const sp = vamp ? 0.2 : 0.07 + 0.04 * hash1(k, K.seed), wv = 0.03 * (hash1(k + 9, K.seed) - 0.5);
    const pts = [S, add(S, [c * sp * 0.5 + wv, sn * sp * 0.5, -al * 0.35]), add(S, [c * sp * 0.9 - wv, sn * sp * 0.8, -al * 0.7]), add(S, [c * sp, sn * sp * 0.8 + wv, -al])];
    arms.push(tube(t, pts, [0.02, 0.015, 0.009, 0.003], armCol, { smooth: true, segs: 6, angs: [0, 90, 180], sid: SURF.FSKIN }));
    if (K.glow) { t.layer('glow'); const e = pts[3]; spike(t, add(e, [0, 0, 0.03]), add(e, [0, 0, -0.02]), 0.012, P.B, 3); t.layer('main'); }
  }
  if (vamp) for (let k = 0; k < 8; k++) { const a = arms[k], c = arms[(k + 1) % 8]; quad(t, a.ctr(0), a.ctr(0.5), c.ctr(0.5), c.ctr(0), shade(P.A, 0.7)); quad(t, a.ctr(0.5), a.ctr(0.85), c.ctr(0.85), c.ctr(0.5), shade(P.A, 0.55)); }
  else for (const s of [1, -1]) {
    const tl = giant ? 0.78 : r.range(0.52, 0.66), S = add(H, [s * hr * 0.4, -0.01, 0]);
    const pts = [S, add(S, [s * 0.05, 0.02, -tl * 0.35]), add(S, [s * 0.11, -0.01, -tl * 0.72]), add(S, [s * 0.07, 0.01, -tl])];
    tube(t, pts, [0.012, 0.008, 0.007, 0.007], () => P.A, { smooth: true, segs: 8, angs: [0, 90, 180] });
    const e = pts[3], cc = P.pat === 'belly' ? P.B : P.belly; // club
    const club = [add(e, [0, 0, 0.03]), add(e, [s * 0.03, 0, -0.01]), add(e, [s * 0.035, 0, -0.05]), add(e, [0, 0, -0.13]), add(e, [-s * 0.035, 0, -0.05]), add(e, [-s * 0.03, 0, -0.01])];
    const cv = club.map((p, i) => VX(p, i === 3 ? mixHex(cc, 0xffffff, 0.2) : cc)), mid = VX(add(e, [0, 0.006, -0.04]), shade(cc, 0.85));
    for (let i = 0; i < 6; i++) vt(t, mid, cv[i], cv[(i + 1) % 6]);
  }
  if (P.pat === 'spots') spots(K, body, { n: 7, u0: 0.15, u1: 0.95, a0: 0.05, a1: 0.7, size: 0.02 });
  if (K.glow) { dotRow(K, body, { a: 0.4, n: 6, u0: 0.18, u1: 0.92, size: 0.024, col: P.B, layer: 'glow' }); dotRow(K, body, { a: 0.02, n: 4, u0: 0.25, u1: 0.85, size: 0.02, col: P.B, layer: 'glow', sides: [1] }); }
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
  return tube(bld, pts, [r0, r0 * 0.8, r0 * 0.55, r0 * 0.3, r0 * 0.1], (u, a) => mixHex(K.P.A, K.P.B, smoothstep(0.56, 0.8, a)), { smooth: true, segs: o.segs ?? 11, sid: SURF.FSKIN, rows: 6 });
}
// Arm rearing up out of the plane and hooking over at the tip.
function rearArm(K, bld, O, ang, len, r0, o = {}) {
  const d = [Math.sin(ang), 0, Math.cos(ang)], side = cross([0, 1, 0], d);
  const pts = crawl(O, len, 14, (s) => {
    const p = lerp(o.p0 ?? 1.2, o.p1 ?? -0.2, s) - Math.pow(Math.max(0, s - 0.55), 2) * (o.tight ?? 11);
    return add(add(mul(d, Math.cos(p)), [0, Math.sin(p), 0]), mul(side, 0.2 * Math.sin(s * 5 + (o.ph ?? 0))));
  });
  return tube(bld, pts, [r0, r0 * 0.85, r0 * 0.6, r0 * 0.34, r0 * 0.1], (u, a) => mixHex(K.P.A, K.P.B, smoothstep(0.56, 0.8, a)), { smooth: true, segs: o.segs ?? 11, ref: side, sid: SURF.FSKIN, rows: 6 });
}

// ---------------------------------------------------------------------------
// Archetype: octo
function buildOcto(K) {
  const { rng: r, P, b, t } = K;
  const mr = r.range(0.15, 0.18);
  K.tailU = 2;
  const mant = new Body({
    us: [0, 0.06, 0.12, 0.2, 0.3, 0.4, 0.5, 0.61, 0.72, 0.82, 0.9, 0.96, 1], path: (u) => [0, 0.07 + 0.11 * Math.sin(u * 2.2), 0.1 - u * 0.44],
    w: curve([[0, mr * 0.5], [0.15, mr * 0.62], [0.3, mr * 0.6], [0.6, mr], [0.85, mr * 0.75], [1, mr * 0.1]]),
    ht: curve([[0, mr * 0.4], [0.15, mr * 0.55], [0.3, mr * 0.55], [0.6, mr * 0.95], [0.85, mr * 0.7], [1, mr * 0.1]]),
    col: (K.skin = skinFn(K)), sid: SURF.FSKIN, rows: 16,
  });
  mant.emitS(b, 0, 12);
  mant.cap(b, 0, P.A); mant.cap(b, 12, P.back, 0);
  for (const s of [1, -1]) {
    const p = mant.pt(0.14, 0.2, s, -0.01);
    bump(b, p, norm([s * 0.5, 1, 0.1]), 0.04, 0.035, 0.03, P.A, P.A, 8);
    eyeAt(K, b, add(p, [s * 0.016, 0.03, 0.004]), norm([s * 0.8, 0.5, 0.35]), 0.032, { pupil: 0.5 });
  }
  if (P.pat === 'spots') spots(K, mant, { n: 7, u0: 0.3, u1: 0.95, a0: 0.05, a1: 0.7, size: 0.03 });
  const O = [0, 0.02, 0.04];
  K.setPivot(O);
  for (let k = 0; k < 8; k++) {
    const ang = ((k + 0.5) / 8) * TAU, back = Math.cos(ang) < 0;
    curlArm(K, back ? t : b, O, ang, r.range(0.44, 0.54), 0.05, { curl: k % 2 ? 1 : -1, ph: k * 1.7 });
  }
  ball(b, [O[0], O[1] + 0.01, O[2]], 0.09, P.A, { ry: 0.05, bot: P.B, seg: 10, rings: 5 });
  K.mouth = [0, 0.03, 0.14];
  K.anim = { amp: 0.14, yaw: 0.03, freq: 2.2 };
}

// ---------------------------------------------------------------------------
// Archetype: kraken
function buildKraken(K) {
  const { rng: r, P, b, t } = K;
  const mr = r.range(0.13, 0.16), ML = 0.6, eyeCol = P.C ?? P.B;
  K.tailU = 2;
  const mant = new Body({
    us: [0, 0.04, 0.08, 0.14, 0.2, 0.27, 0.34, 0.42, 0.5, 0.58, 0.66, 0.73, 0.8, 0.86, 0.92, 0.97, 1], path: (u) => [0, 0.07 + 0.22 * Math.pow(u, 1.3), 0.08 - u * ML],
    w: curve([[0, mr * 0.55], [0.1, mr * 0.9], [0.22, mr * 0.82], [0.5, mr * 1.05], [0.8, mr * 0.7], [1, mr * 0.04]]),
    ht: curve([[0, mr * 0.45], [0.1, mr * 0.8], [0.22, mr * 0.75], [0.5, mr], [0.8, mr * 0.66], [1, mr * 0.04]]),
    angs: [0, 30, 60, 90, 120, 150, 180], col: (K.skin = skinFn(K)), sid: SURF.FSKIN, rows: 14,
  });
  mant.emitS(b, 0, 16);
  mant.cap(b, 0, P.dark);
  // crown fins + spines on the mantle
  for (const s of [1, -1]) {
    const roots = [], tips = [], vs = [], fc = finCols(P.fin, P.finD, P.A);
    for (let i = 0; i <= 8; i++) {
      const tt = i / 8, e = mant.pt(lerp(0.6, 0.98, tt), 0.5, s, -0.004), hgt = Math.pow(Math.sin(PI * Math.pow(tt, 0.8)), 0.7);
      roots.push(e); tips.push(add(e, [s * 0.16 * hgt, 0.02 * hgt, (0.6 - tt) * 0.09 * hgt])); vs.push(tt * 7);
    }
    finStrip(b, roots, tips, vs, () => fc, { sid: SURF.FSKIN, str: 0.5 });
  }
  ridgeFin(b, mant, { u0: 0.2, u1: 0.98, h: 0.07, n: 10, shape: FIN.long, jag: 0.7, sweep: 0.6, col: P.accent, col2: shade(P.accent, 0.8), sub: 3 });
  // brow ridges and burning eyes
  for (const s of [1, -1]) {
    const p = mant.pt(0.1, 0.33, s, -0.006), n = norm([s * 0.8, 0.35, 0.5]);
    b.layer('glow'); bump(b, p, n, 0.056, 0.02, 0.03, eyeCol, PUPIL, 10); b.layer('main');
    const q = mant.pt(0.1, 0.16, s, 0.0);
    tri(b, add(q, [s * 0.05, -0.004, 0.05]), add(q, [-s * 0.01, 0.02, 0.03]), add(q, [s * 0.05, 0.02, -0.07]), P.dark);
    spike(b, mant.pt(0.16, 0.12, s), add(mant.pt(0.16, 0.12, s), [s * 0.05, 0.11, -0.08]), 0.02, P.A, 5, P.light);
  }
  if (P.pat === 'spots') spots(K, mant, { n: 9, u0: 0.24, u1: 0.95, a0: 0.1, a1: 0.7, size: 0.028 });
  if (P.C) dotRow(K, mant, { a: 0.55, n: 6, u0: 0.26, u1: 0.9, size: 0.022, col: P.C, layer: 'glow' });
  // beak
  const O = [0, 0.03, 0.06];
  K.setPivot(O);
  spike(b, add(O, [0, 0.03, 0.0]), add(O, [0, -0.02, 0.1]), 0.04, 0x2a2420, 5, 0x3a3028);
  // ten arms: six sprawling on the surface, four rearing up
  const N = 10;
  for (let k = 0; k < N; k++) {
    const ang = lerp(-2.5, 2.5, k / (N - 1)), rear = k === 1 || k === 3 || k === 6 || k === 8;
    const back = Math.abs(ang) > 1.9, bld = back ? t : b;
    const S = add(O, [Math.sin(ang) * 0.06, 0, Math.cos(ang) * 0.06]);
    let arm;
    if (rear) arm = rearArm(K, bld, S, ang, r.range(0.5, 0.6), 0.05, { ph: k, p0: r.range(1.0, 1.25), tight: r.range(9, 13), segs: 9 });
    else arm = curlArm(K, bld, S, ang, r.range(0.56, 0.68), 0.052, { curl: k % 2 ? 1 : -1, ph: k * 2.1, segs: 9, tight: 16, dy: -0.12 });
    for (let i = 1; i < 6; i++) { const u = i / 6.5; spike(bld, arm.top(u, -0.004), mad(arm.top(u), arm.frame(u).U, 0.03 * (1 - u * 0.6)), 0.009, P.A, 3, P.light); }
    if (P.C) { bld.layer('glow'); for (let i = 1; i < 5; i++) arm.dot(bld, i / 5.2, 0.35, k % 2 ? 1 : -1, 0.014, P.C, 0.004); bld.layer('main'); }
  }
  ball(b, [O[0], O[1] + 0.02, O[2]], 0.11, P.A, { ry: 0.06, bot: P.B, seg: 10, rings: 5 });
  K.mouth = [0, 0.02, 0.14];
  K.anim = { amp: 0.1, yaw: 0.02, freq: 1.4 };
}

// ---------------------------------------------------------------------------
// Archetype: crab
function buildCrab(K) {
  const { sp, rng: r, P, b } = K, is = K.is;
  const spider = is(/spider|king|snow|kelp|bonethorn/), hermit = is(/hermit/), titan = sp.hostile, lob = is(/pelagic/);
  const cl = spider ? 0.44 : lob ? 0.46 : r.range(0.38, 0.46), cw = spider ? r.range(0.2, 0.24) : lob ? 0.13 : r.range(0.3, 0.37);
  const under = P.pat === 'belly' ? P.B : P.belly;
  const w = spider ? curve([[0, cw * 0.18], [0.3, cw * 0.6], [0.65, cw], [1, cw * 0.55]]) : curve([[0, cw * 0.6], [0.14, cw * 0.92], [0.32, cw], [0.7, cw * 0.82], [1, cw * 0.42]]);
  const hh = r.range(0.1, 0.13);
  K.tailU = 2;
  // carapace: a smooth dome with a hard rim where it meets the flat underside
  const body = new Body({
    us: [0, 0.05, 0.12, 0.2, 0.3, 0.41, 0.52, 0.64, 0.76, 0.89, 1], path: (u) => [0, 0, cl * (0.5 - u)], straight: true, w,
    ht: curve([[0, hh * 0.35], [0.3, hh], [0.7, hh * 0.9], [1, hh * 0.3]]), hb: () => 0.045, angs: [0, 20, 40, 58, 74, 88, 104, 104, 142, 180],
    col: (K.skin = skinFn(K, { halfU: 2, bellyK: 0, tint: (c, u, a) => (a > 0.6 ? under : mixHex(c, shade(c, 0.8), smoothstep(0.4, 0.56, a))) })),
    sid: SURF.SHELL, rows: 22, v0: 0, str: (u, a) => 1 - smoothstep(0.5, 0.6, a),
  });
  body.emitS(b, 0, 10);
  body.cap(b, 0, P.A, 0); body.cap(b, 10, shade(P.A, 0.8), 0);
  const tipCol = P.pat === 'tips' ? P.B : P.dark;
  // eye stalks
  for (const s of [1, -1]) {
    const p = add(body.pt(0.02, 0.3, s), [spider ? 0 : -s * w(0) * 0.3, 0, 0]);
    tube(b, [p, add(p, [s * 0.01, 0.065, 0.02])], [0.018, 0.016], P.A);
    eyeAt(K, b, add(p, [s * 0.01, 0.058, 0.02]), norm([s * 0.55, 0.45, 0.7]), 0.034, { bulge: 0.9, pupil: 0.66 });
  }
  // legs
  const ll = (spider ? r.range(0.46, 0.56) : lob ? 0.28 : r.range(0.25, 0.31)) * (titan ? 1.1 : 1), lr = spider ? 0.027 : 0.036;
  const legCol = (u) => (u > 0.72 ? tipCol : u > 0.4 ? shade(P.A, 0.86) : P.A);
  for (const s of [1, -1]) for (let k = 0; k < 4; k++) {
    const u = 0.3 + k * 0.19, root = body.pt(u, 0.52, s, -0.03), th = lerp(-0.3, 0.95, k / 3) + (hash1(k * 2 + (s > 0 ? 1 : 0), K.seed) - 0.5) * 0.2;
    const d = [s * Math.cos(th), 0, -Math.sin(th)], len = ll * (k === 0 || k === 3 ? 0.88 : 1);
    const pts = [root, add(mad(root, d, len * 0.45), [0, 0.07 + len * 0.1, 0]), add(mad(root, d, len * 0.84), [0, 0.0, 0]), add(mad(root, d, len), [0, -0.1, 0])];
    tube(b, pts, [lr, lr * 0.85, lr * 0.6, 0.004], legCol, { ref: [0, 1, 0], segs: 6, angs: [0, 90, 180], sid: SURF.SHELL, rows: 5, str: () => 0.5 });
  }
  // claws
  const cs = (spider ? 0.2 : r.range(0.26, 0.32)) * (titan ? 1.25 : 1), asym = (K.seed >>> 9) % 3 === 0 ? 1.35 : 1;
  for (const s of [1, -1]) {
    const k = cs * (s > 0 ? asym : 1), root = body.pt(0.1, 0.55, s, -0.03);
    const el = add(root, [s * (spider ? 0.14 : 0.1), 0.04, 0.1]), wr = add(el, [-s * 0.04, 0.02, spider ? 0.16 : 0.09]);
    tube(b, [root, el, wr], [0.045, 0.042, 0.038], P.A, { ref: [0, 1, 0], segs: 4, sid: SURF.SHELL, rows: 6, str: () => 0.5 });
    claw(b, wr, [-s * 0.45, 0.1, 1], k, P.A, under, tipCol, 0.5);
  }
  // carapace dressing
  const thorn = tipCol === P.dark ? P.light : tipCol;
  if (spider || titan || is(/breakwater|bonethorn|berg/)) {
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) { const u = 0.1 + i * 0.22, p = body.pt(u, 0.48, s); spike(b, p, add(p, [s * 0.05, 0.02, 0.01]), 0.014, P.A, 3, thorn); }
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const p = body.pt(0.3 + i * 0.22, 0.2, s); spike(b, p, add(p, [s * 0.01, titan ? 0.09 : 0.04, -0.01]), titan ? 0.03 : 0.014, P.A, 3, thorn); }
  }
  if (is(/coral/)) for (let i = 0; i < 5; i++) { // a little reef on its back
    const p = body.pt(0.25 + (i % 3) * 0.25, 0.1 + (i % 2) * 0.15, i % 2 ? 1 : -1), c = i % 2 ? P.B : P.C ?? P.B;
    tube(b, [p, add(p, [0.02, 0.09, 0]), add(p, [0.06, 0.15, 0.02])], [0.02, 0.016, 0.008], c); tube(b, [add(p, [0.02, 0.08, 0]), add(p, [-0.04, 0.14, -0.03])], [0.014, 0.006], c);
  }
  if (hermit) { // borrowed spiral shell
    const base = [0, 0.05, -cl * 0.2], sh = [[0, 0.44], [0.05, 0.36], [0.105, 0.29], [0.1, 0.26], [0.16, 0.18], [0.15, 0.14], [0.2, 0.06], [0.19, 0]];
    orient(b, base, [0, 0.75, -0.65]);
    revolve(b, sh, 14, (k) => (k % 2 ? P.B : shade(P.B, 0.8)), { sid: SURF.RIDGE, rows: 9, str: 0.8 });
    b.pop();
  }
  if (P.pat === 'spots') spots(K, body, { n: 6, u0: 0.15, u1: 0.9, a0: 0.05, a1: 0.42, size: 0.03, col: is(/coral/) ? P.C : P.B });
  K.setPivot([0, 0, -cl / 2]);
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
  const plate = { sid: SURF.SHELL, rows: 16, str: (u, a) => 0.6 * (1 - smoothstep(0.55, 0.7, a)) };
  if (isopod) {
    const N = 9, wm = 0.21;
    const us = [0]; for (let k = 1; k <= N; k++) us.push((k - 0.5) / N, k / N - 0.004, k / N + 0.004); us.pop();
    const stepv = (u) => { const f = u * N, k = Math.min(N - 1, Math.floor(f + 1e-6)); return 1 - 0.1 * (f - k); };
    const body = new Body({
      us, path: (u) => [0, 0, 0.4 - u * 0.8], straight: true, w: (u) => wm * Math.pow(Math.sin(PI * (0.08 + u * 0.86)), 0.55) * stepv(u),
      ht: (u) => 0.1 * Math.pow(Math.sin(PI * (0.1 + u * 0.82)), 0.6) * stepv(u), hb: () => 0.025, angs: [0, 22, 45, 64, 80, 100, 100, 180], ...plate, v0: 0,
    });
    const iS = 20; K.tailU = us[iS]; // the joint behind the seventh plate
    const col = (i, a) => (a > 0.58 ? P.belly : segCol(Math.floor(i / 3)));
    body.emitF(b, 0, iS, col); K.setPivot(body.rings[iS].c); body.emitF(t, iS, us.length - 1, col);
    body.cap(b, 0, P.A, 0); body.cap(t, us.length - 1, P.A, 0);
    for (const s of [1, -1]) {
      for (let k = 0; k < 7; k++) { const u = 0.16 + k * 0.1, p = body.pt(u, 0.55, s, -0.01); tri(K.at(u), p, add(p, [0, 0, -0.03]), add(p, [s * 0.07, -0.05, -0.02]), P.belly); }
      eyeAt(K, b, body.pt(0.04, 0.34, s, -0.003), norm([s * 0.6, 0.6, 0.5]), 0.03, { pupil: 0.8, white: 0x9aa0a8 });
      const a0 = body.pt(0.01, 0.4, s); ribbon(b, [a0, add(a0, [s * 0.08, 0.02, 0.08]), add(a0, [s * 0.2, 0, 0.04])], [0, 1, 0], (tt) => 0.008 * (1 - tt * 0.7), () => P.belly);
      fanFin(t, body.rings[us.length - 1].c, [s * 0.2, 0, -1], [s * 1, 0, -0.6], 0.09, 2, (i) => (i ? P.A : shade(P.A, 0.85)), undefined, undefined, { sid: SURF.SHELL, str: 0.4 });
    }
    K.mouth = [0, 0, 0.41]; K.anim = { amp: 0.2, yaw: 0.04, freq: 4 };
    return;
  }
  // side profile: straight carapace, abdomen curling down
  const rC = krill ? 0.062 : lobster ? 0.095 : mantis ? 0.085 : r.range(0.082, 0.094);
  const curl = lobster ? 0.6 : krill ? 0.7 : mantis ? 0.45 : r.range(1.5, 2.0), cu = 0.4, N = 6;
  const pts = crawl([0, 0, 0], 0.78, 40, (s) => { const a = s < cu ? -0.12 * (1 - s / cu) : curl * Math.pow((s - cu) / (1 - cu), 1.2); return [0, -Math.sin(a), -Math.cos(a)]; });
  const path = (u) => { const f = clamp(u, 0, 1) * 40, i = Math.min(39, Math.floor(f)); return mix3(pts[i], pts[i + 1], f - i); };
  const us = [0, 0.02, 0.04, 0.09, 0.14, 0.21, 0.28, 0.34, cu - 0.004], nC = us.length; // carapace rings, then three per tail segment
  for (let k = 0; k < N; k++) us.push(cu + ((1 - cu) * k) / N + 0.004, cu + ((1 - cu) * (k + 0.5)) / N, cu + ((1 - cu) * (k + 1)) / N - 0.004);
  const rad = (u) => {
    if (u < cu) return rC * curve([[0, 0.42], [0.1, 0.8], [0.5, 1], [1, 0.95]])(u / cu);
    const f = ((u - cu) / (1 - cu)) * N, k = Math.min(N - 1, Math.floor(f + 1e-6));
    return rC * lerp(0.9, 0.42, k / (N - 1)) * (1 - 0.1 * (f - k));
  };
  const body = new Body({
    us, path, ref: [1, 0, 0], w: (u) => rad(u) * (lobster || mantis ? 1.05 : 0.82), ht: rad, hb: (u) => rad(u) * 0.75, angs: [0, 30, 60, 90, 122, 155], ...plate,
    col: (u, a) => mixHex(mixHex(P.back, P.A, smoothstep(0.08, 0.3, a)), P.belly, smoothstep(0.66, 0.82, a)),
  });
  const iS = nC + 3 * 3; K.tailU = us[iS];
  const col = (i, a) => (a > 0.74 ? P.belly : segCol(Math.floor((i - nC) / 3) + 1));
  body.emitS(b, 0, nC - 1); body.emitF(b, nC - 1, iS, col); K.setPivot(body.rings[iS].c); body.emitF(t, iS, us.length - 1, col);
  body.cap(b, 0, P.A, 0);
  const last = body.rings[us.length - 1], f1 = last.f;
  // tail fan
  const fanCol = mantis ? P.C ?? P.B : tipCol;
  for (const s of [1, -1]) fanFin(t, last.c, add(mul(f1.F, -1), mul(f1.R, s * 0.15)), add(mul(f1.F, -0.45), mul(f1.R, s)), rC * (lobster ? 2.1 : 1.8), 2, (i) => (i ? shade(fanCol, 0.85) : fanCol), undefined, undefined, { rootCol: P.A });
  tri(t, mad(last.c, f1.R, rC * 0.3), mad(last.c, f1.R, -rC * 0.3), mad(last.c, f1.F, -rC * 2), P.A);
  // head: rostrum, stalked eyes, antennae
  const n0 = body.rings[0].c, top0 = body.top(0.04);
  spike(b, add(top0, [0, -0.01, -0.02]), add(top0, [0, 0.02, krill ? 0.04 : lobster ? 0.06 : 0.1]), 0.016, P.A, 3);
  for (const s of [1, -1]) {
    const e = body.pt(0.03, 0.3, s);
    tube(b, [e, add(e, [s * 0.025, 0.012, 0.02])], [0.01, 0.01], P.A);
    eyeAt(K, b, add(e, [s * 0.025, 0.012, 0.02]), norm([s, 0.2, 0.3]), krill ? 0.03 : mantis ? 0.032 : 0.024, { pupil: 0.72, bulge: 0.7 });
    const a0 = add(n0, [s * 0.02, 0.0, 0]), al = lobster ? 0.6 : krill ? 0.3 : 0.5;
    const ant = spline([a0, add(a0, [s * 0.06, 0.06, 0.08]), add(a0, [s * 0.15, 0.1, 0.0]), add(a0, [s * 0.22, 0.09, -al * 0.5]), add(a0, [s * 0.26, 0.04, -al])]);
    ribbon(b, linspace(0, 1, 10).map(ant), norm([s * 0.3, 1, 0]), (tt) => 0.012 * (1 - tt * 0.7), () => tipCol);
    ribbon(b, [add(a0, [0, 0.01, 0]), add(a0, [s * 0.03, 0.04, 0.12])], [1, 0, 0], (tt) => 0.006 * (1 - tt * 0.6), () => tipCol);
    // walking legs and swimmerets
    for (let k = 0; k < (lobster ? 4 : 5); k++) { const u = 0.12 + k * 0.06, p = body.pt(u, 0.86, s); tri(b, p, add(p, [0, 0, -0.022]), add(p, [s * (lobster ? 0.09 : 0.03), -rC * (lobster ? 1.1 : 1.5), 0.03 - k * 0.012]), tipCol); }
    for (let k = 0; k < 4; k++) { const u = cu + ((1 - cu) * (k + 0.5)) / N, p = body.pt(u, 0.9, s), f = body.frame(u); tri(K.at(u), p, mad(p, f.F, -0.03), add(mad(p, f.U, -rC * 0.8), mul(f.F, -0.035)), P.belly); }
    if (lobster) {
      const root = body.pt(0.1, 0.78, s), el = add(root, [s * 0.1, -0.01, 0.1]), wr = add(el, [s * 0.02, 0.02, 0.14]);
      tube(b, [root, el, wr], [0.03, 0.028, 0.026], P.A, { ref: [0, 1, 0], segs: 4, sid: SURF.SHELL, rows: 6, str: () => 0.5 });
      claw(b, wr, [-s * 0.12, 0.06, 1], (s > 0 ? 0.3 : 0.25) * (K.menace || is(/thunder/) ? 1.2 : 1), P.A, P.belly, P.pat === 'tips' ? P.B : P.A, 0.5);
    }
    if (mantis) { const root = body.pt(0.1, 0.7, s), el = add(root, [s * 0.05, -0.02, 0.12]); tube(b, [root, el, add(el, [s * 0.01, 0.05, -0.06])], [0.03, 0.036, 0.02], P.B, { ref: [0, 1, 0], cap: true, segs: 4 }); }
  }
  if (P.pat === 'spots') spots(K, body, { n: 7, u0: 0.08, u1: 0.9, a0: 0.05, a1: 0.5, size: rC * 0.3, eye: is(/eyed/) });
  if (K.glow) dotRow(K, body, { a: 0.6, n: 7, u0: 0.1, u1: 0.92, size: rC * 0.36, col: P.B, layer: 'glow' });
  K.mouth = add(n0, [0, -0.01, 0.01]);
  K.anim = { amp: 0.3, yaw: 0.04, freq: lobster ? 3 : 7 };
}


// ---------------------------------------------------------------------------
// Archetype: jelly  (bells, floats and other drifters)
function buildJelly(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const pale = (f) => mixHex(P.A, 0xffffff, f);
  const tipCol = P.pat === 'tips' || K.glow ? P.B : mixHex(P.A, P.B, 0.6);
  const hang = (S, len, w0, col, wave = 0.05, n = 7, side = null) => {
    const ph = hash1(Math.round(S[0] * 97 + S[2] * 31), K.seed) * TAU, pts = [];
    for (let i = 0; i <= n; i++) { const tt = i / n; pts.push(add(S, [Math.sin(tt * 5 + ph) * wave * tt, -len * tt, Math.cos(tt * 4 + ph) * wave * tt])); }
    ribbon(t, pts, side ?? norm([-S[2], 0, S[0] || 1e-3]), (tt) => w0 * (1 - tt * 0.6), (i) => (i >= n - 1 ? tipCol : col));
    ribbon(t, pts, [0, 0, 1], (tt) => w0 * 0.6 * (1 - tt * 0.6), (i) => (i >= n - 1 ? tipCol : shade(col, 0.85)));
    return pts;
  };
  const wet = { sid: SURF.FSKIN, rows: 10, str: () => 0.3 };
  K.tailU = 2;
  if (is(/man-of-war/)) { // gas float with a crest, long stinging strings
    const body = new Body({
      us: [0, 0.008, 0.025, 0.05, 0.1, 0.2, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 0.96, 1], path: (u) => [0, 0.03 * Math.sin(u * PI), 0.45 - u * 0.9], straight: true, nose: 0.05,
      w: tear(0.13, 0.1, 0.45, 0.1), ht: tear(0.15, 0.1, 0.45, 0.1), hb: tear(0.06, 0.1, 0.45, 0.1), col: (u, a) => mixHex(pale(0.6), P.A, smoothstep(0.08, 0.7, a)), ...wet,
    });
    body.emitS(b, 0, 13); body.cap(b, 13, pale(0.3), 0);
    ridgeFin(b, body, { u0: 0.06, u1: 0.94, h: 0.13, n: 7, shape: FIN.lobe, jag: 0.2, sweep: 0, col: mixHex(P.B, 0xffffff, 0.25), col2: P.B });
    K.setPivot([0, -0.03, 0]);
    for (let i = 0; i < 9; i++) hang([0.05 * Math.sin(i * 2.4), -0.04, 0.3 - i * 0.07], r.range(0.6, 1.2), 0.024, i % 3 ? shade(P.A, 0.75) : P.B, 0.07, 8, [0, 0, 1]);
    K.mouth = [0, -0.05, 0.1]; K.anim = { amp: 0.2, yaw: 0.03, freq: 1.5 };
    return;
  }
  if (is(/sailor/)) { // blue raft with a stiff little sail
    const body = new Body({
      us: [0, 0.06, 0.12, 0.23, 0.35, 0.5, 0.65, 0.77, 0.88, 0.94, 1], path: (u) => [0, 0, 0.5 - u], straight: true, w: (u) => 0.3 * Math.pow(Math.sin(PI * (0.06 + u * 0.88)), 0.6), ht: () => 0.035, hb: () => 0.025,
      angs: [0, 30, 60, 90, 180], ...wet,
      col: (u, a) => mixHex(mixHex(P.B, P.A, Math.max(smoothstep(0.2, 0.42, a), smoothstep(0.3, 0.46, Math.abs(u - 0.5)))), shade(P.A, 0.7), smoothstep(0.5, 0.7, a)),
    });
    body.emitS(b, 0, 10);
    const s0 = [-0.12, 0.03, 0.3], s1 = [0.12, 0.03, -0.3], top = [0, 0.3, 0.06], sc = finCols(P.B, P.B, P.A), roots = [], tips = [], vs = [];
    for (let i = 0; i <= 10; i++) { const q = i / 10, e = mix3(s0, s1, q); roots.push(e); tips.push(mix3(e, [e[0] * 0.3, top[1], lerp(e[2], top[2], 0.75)], Math.pow(Math.sin(PI * q), 0.6))); vs.push(q * 12); }
    finStrip(b, roots, tips, vs, () => sc);
    K.setPivot([0, 0, 0]);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, p = [Math.cos(a) * 0.24, -0.02, Math.sin(a) * 0.42]; tri(t, add(p, [0.02, 0, 0.02]), add(p, [-0.02, 0, -0.02]), add(p, [Math.cos(a) * 0.03, -0.1, Math.sin(a) * 0.03]), i % 2 ? P.A : shade(P.A, 0.75)); }
    K.mouth = [0, -0.03, 0]; K.anim = { amp: 0.1, yaw: 0.03, freq: 1.5 };
    return;
  }
  if (is(/angel/)) { // see-through swimming slug with wings
    K.tilt(0.35);
    const body = new Body({
      us: [0, 0.04, 0.08, 0.14, 0.2, 0.28, 0.36, 0.45, 0.55, 0.66, 0.78, 0.9, 1], path: (u) => [0, 0, 0.45 - u * 0.9], straight: true,
      r: curve([[0, 0.05], [0.1, 0.1], [0.2, 0.085], [0.4, 0.11], [0.7, 0.07], [1, 0.008]]), angs: [0, 36, 72, 108, 144, 180],
      col: (u, a) => mixHex(mixHex(pale(0.45), P.A, smoothstep(0.1, 0.5, a)), shade(P.A, 0.86), smoothstep(0.55, 0.9, a)), ...wet,
    });
    K.tailI = 8; K.tailU = body.us[8];
    body.emitS(b, 0, 8); K.setPivot(body.rings[8].c); body.emitS(t, 8, 12);
    body.cap(b, 0, P.A, 0);
    for (const s of [1, -1]) {
      spike(b, body.pt(0.03, 0.2, s), add(body.pt(0.03, 0.2, s), [s * 0.03, 0.06, 0.04]), 0.016, P.A, 3);
      fanFin(b, body.pt(0.26, 0.4, s, -0.01), [s, 0.7, 0.5], [s, 0.2, -0.6], 0.3, 1, () => pale(0.3), (tt) => 0.8 + 0.2 * Math.sin(PI * tt), undefined, { sub: 10, rays: 9, rootCol: P.A, str: 0.6 });
      b.layer('glow'); body.paint(b, 0.3, 0.58, 0.0, 0.3, s, P.B, 0.005); body.dot(b, 0.1, 0.2, s, 0.035, P.B, 0.005); b.layer('main');
      eyeAt(K, b, body.pt(0.1, 0.5, s, -0.004), [s, 0.1, 0.2], 0.022, { glow: false });
    }
    K.mouth = [0, 0, 0.46]; K.anim = { amp: 0.3, yaw: 0.05, freq: 6 };
    return;
  }
  const upside = is(/upside/), moon = is(/moon/), atolla = is(/atolla/), veil = is(/mourning/);
  const R = 0.5, H = upside ? 0.16 : moon ? 0.24 : r.range(0.32, 0.44), seg = 8, SG = 24, sg = upside ? -1 : 1;
  if (!upside) K.tilt(0.4);
  // the bell: a smooth dome, eight lobes scalloping its rim
  const NP = 9, prof = Array.from({ length: NP }, (_, k) => { const q = (k / (NP - 1)) * (PI / 2); return [R * Math.pow(Math.sin(q), 0.9), H * Math.pow(Math.cos(q), 0.75) * sg]; });
  const lobe = (i) => Math.floor(i / 3) % 2;
  revolve(b, upside ? prof.slice().reverse() : prof, SG, (k0, i) => {
    const q = (upside ? NP - 1 - k0 : k0) / (NP - 1);
    let c = mixHex(pale(0.6), P.A, Math.pow(q, 1.4));
    if (P.pat === 'stripes' && lobe(i)) c = mixHex(c, q > 0.8 ? shade(P.B, 0.9) : P.B, smoothstep(0.1, 0.24, q));
    if (P.pat === 'tips') c = mixHex(c, P.B, smoothstep(0.72, 0.9, q));
    return c;
  }, { scallop: upside ? null : (f) => -0.03 * (0.5 - 0.5 * Math.cos(f * TAU * seg)), phase: 1.5, flip: upside, ...wet, str: 0.3 });
  // inside of the bell
  const inner = [[0, H * 0.35 * sg], [R * 0.3, H * 0.3 * sg], [R * 0.6, H * 0.16 * sg], [R * 0.95, 0.004 * sg]];
  revolve(b, upside ? inner.slice().reverse() : inner, SG, () => shade(P.A, upside ? 0.9 : 0.66), { phase: 1.5, flip: !upside });
  const onDome = (a, rr, lift = 0.012) => { // point on the bell surface at radius rr
    let k = 0; while (k < prof.length - 2 && rr > prof[k + 1][0]) k++;
    const f = clamp((rr - prof[k][0]) / (prof[k + 1][0] - prof[k][0]), 0, 1);
    return [Math.cos(a) * rr, lerp(prof[k][1], prof[k + 1][1], f) + lift * sg, Math.sin(a) * rr];
  };
  // petal-shaped marks lying on the bell
  const mark = (a, r0, r1, da, col, layer) => {
    b.layer(layer);
    const n = 5, rows = [], c = lin(col), cm = lin(mixHex(col, 0xffffff, 0.3));
    for (let i = 0; i <= n; i++) { const q = i / n, rr = lerp(r0, r1, q), w = da * Math.pow(Math.sin(PI * q), 0.7) * ((r0 + r1) / 2 / Math.max(rr, 0.02)); rows.push([VX(onDome(a - w, rr), c), VX(onDome(a, rr, 0.016), cm), VX(onDome(a + w, rr), c)]); }
    markStrip(b, rows);
    b.layer('main');
  };
  if (K.glow || moon) for (let q = 0; q < 4; q++) mark(q * (TAU / 4) + 0.4, R * 0.14, R * 0.5, 0.3, P.B, 'glow');
  if (K.glow) for (let i = 0; i < seg; i++) mark(((i + 0.5) / seg) * TAU + 0.39, R * 0.8, R * 0.95, 0.12, P.B, 'glow');
  if (atolla) for (let i = 0; i < seg; i++) mark((i / seg) * TAU + 0.39, R * 0.52, R * 0.74, 0.2, i % 2 ? P.B : mixHex(P.B, 0xffffff, 0.5), 'glow');
  if (P.pat === 'spots') for (let i = 0; i < seg * 2; i++) mark((i / (seg * 2)) * TAU, R * (i % 2 ? 0.3 : 0.6), R * (i % 2 ? 0.46 : 0.8), 0.14, P.B, 'main');
  if (P.pat === 'stripes') for (let q = 0; q < 4; q++) mark(q * (TAU / 4), 0.02, R * 0.3, 0.5, P.B, 'main');
  K.setPivot([0, upside ? 0.02 : 0.03, 0]);
  if (upside) { // frilly arms reaching up for the sun
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * TAU, c = Math.cos(a), sn = Math.sin(a), S = [c * 0.1, 0.0, sn * 0.1], e = [c * 0.36, 0.14 + 0.05 * (k % 2), sn * 0.36];
      tube(b, [S, [c * 0.24, 0.12, sn * 0.24], e], [0.06, 0.05, 0.03], mixHex(P.A, P.B, 0.45), { smooth: true, segs: 4, ...wet });
      for (let q = 0; q < 3; q++) spike(b, add(e, [0, -0.02, 0]), add(e, [c * 0.07 + Math.cos(a + q * 2.1) * 0.06, 0.07 + 0.03 * q, sn * 0.07 + Math.sin(a + q * 2.1) * 0.06]), 0.03, mixHex(P.A, P.B, 0.6), 3, P.B);
    }
    K.mouth = [0, 0.05, 0]; K.anim = { amp: 0, yaw: 0.02, freq: 1.5, pulse: 0.03 };
    return;
  }
  // oral arms + rim tentacles trail in the tail group
  const armCol = mixHex(P.A, P.B, 0.55), ol = r.range(0.55, 0.85);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.8, S = [Math.cos(a) * 0.08, 0.05, Math.sin(a) * 0.08];
    const pts = [0, 0.3, 0.6, 1].map((tt) => add(S, [Math.sin(tt * 4 + k) * 0.06 * tt, -ol * tt, Math.cos(tt * 5 + k) * 0.06 * tt]));
    tube(t, pts, [0.085, 0.05, 0.065, 0.012], (u) => mixHex(armCol, shade(armCol, 0.78), 0.5 + 0.5 * Math.sin(u * 16)), { smooth: true, segs: 9, ...wet });
  }
  const tl = veil ? 1.0 : r.range(0.6, 1.0), strands = [];
  for (let i = 0; i < seg; i++) { const a = ((i + 0.5) / seg) * TAU + 0.39; strands.push(hang([Math.cos(a) * R * 0.93, 0, Math.sin(a) * R * 0.93], tl * r.range(0.8, 1.1), veil ? 0.016 : 0.032, P.pat === 'stripes' ? P.B : mixHex(P.A, 0xffffff, 0.15), 0.07)); }
  if (veil) for (let i = 0; i < seg; i++) { const s0 = strands[i], s1 = strands[(i + 1) % seg]; for (let q = 0; q < 6; q++) quad(t, s0[q], s1[q], s1[q + 1], s0[q + 1], (q >> 1) % 2 ? shade(P.A, 0.8) : P.A); }
  K.mouth = [0, 0.02, 0];
  K.anim = { amp: 0.25, yaw: 0.02, freq: 1.8, pulse: 0.045 };
}

// ---------------------------------------------------------------------------
// Archetype: horse  (seahorses, pipefish, seadragons)
function buildHorse(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const pipe = is(/pipefish/), dragon = is(/dragon/);
  const keys = pipe ? [[0, 180], [0.3, 184], [0.6, 175], [1, 186]]
    : dragon ? [[0, 150], [0.09, 150], [0.16, 222], [0.26, 205], [0.42, 176], [0.6, 186], [0.75, 205], [0.88, 170], [1, 130]]
      : [[0, 152], [0.1, 152], [0.17, 240], [0.27, 226], [0.4, 204], [0.52, 222], [0.62, 262], [0.72, 322], [0.8, 392], [0.88, 474], [0.95, 566], [1, 650]];
  const hd = curve(keys), total = pipe ? 1 : dragon ? 1.45 : 1.8;
  const pts = crawl([0, 0, 0], total, 80, (s) => { const a = (hd(s) * PI) / 180; return [0, Math.sin(a), Math.cos(a)]; });
  const path = (u) => { const f = clamp(u, 0, 1) * 80, i = Math.min(79, Math.floor(f)); return mix3(pts[i], pts[i + 1], f - i); };
  const k = pipe ? 0.5 : dragon ? 1.05 : 1;
  const rad = pipe ? curve([[0, 0.022], [0.16, 0.019], [0.2, 0.04], [0.26, 0.036], [0.5, 0.042], [0.85, 0.024], [1, 0.012]])
    : curve([[0, 0.024 * k], [0.08, 0.02 * k], [0.125, 0.056 * k], [0.165, 0.05 * k], [0.21, 0.04 * k], [0.31, 0.072 * k], [0.45, 0.078 * k], [0.58, 0.046 * k], [0.7, 0.03 * k], [0.85, 0.018 * k], [1, 0.006]]);
  // two loft steps per bony ring
  const nR = pipe ? 16 : 24, us = linspace(0, 1, nR * 2);
  const body = new Body({
    us, path, ref: [1, 0, 0], w: (u) => rad(u) * 0.78, ht: (u) => rad(u) * 0.92, hb: (u) => rad(u) * (u > 0.22 && u < 0.6 ? 1.2 : 1), angs: [0, 45, 90, 135, 180],
    col: () => P.A, sid: SURF.SHELL, rows: 9, str: () => 0.45,
  });
  const iS = Math.round(nR * (pipe ? 0.7 : 0.6)) * 2; K.tailU = us[iS];
  const col = (i2, a, s, u) => {
    const i = i2 >> 1, low = a > 0.7;
    if (u < (pipe ? 0.2 : 0.13)) return low ? P.belly : P.A;
    if (P.pat === 'stripes' && i % 2) return P.B;
    return low ? (i % 2 ? P.belly : shade(P.belly, 0.9)) : i % 2 ? P.A : shade(P.A, 0.86);
  };
  body.emitF(b, 0, iS, col); K.setPivot(body.rings[iS].c); body.emitF(t, iS, us.length - 1, col);
  body.cap(b, 0, shade(P.A, 0.7), 0);
  const eu = pipe ? 0.215 : 0.125;
  eyes(K, body, eu, 0.36, pipe ? 0.02 : 0.026 * k, { side: 0.6 });
  const leaf = (bb, p, dir, len, c1, c2) => { // leafy frond on a stalk
    const [s1] = basis(dir), w = len * 0.34, stem = lin(shade(c2, 0.8)), n = 6, rows = [];
    for (let i = 0; i <= n; i++) {
      const q = i / n, hw = w * Math.pow(Math.sin(PI * Math.pow(q, 0.8)), 0.8) + 0.003, c = mad(p, dir, len * q);
      rows.push([VX(mad(c, s1, hw), lin(mixHex(c1, 0xffffff, 0.15 * q))), VX(c, stem), VX(mad(c, s1, -hw), lin(c2))]);
    }
    markStrip(bb, rows);
  };
  if (pipe) {
    ridgeFin(b, body, { u0: 0.5, u1: 0.62, h: 0.03, n: 3, shape: FIN.lobe, sweep: 0.3, col: P.fin, col2: P.finD });
    const end = body.rings[us.length - 1].c; fanFin(t, end, [0, 0.6, -1], [0, -0.6, -1], 0.05, 1, () => P.fin, undefined, undefined, { sub: 8, rays: 7 });
  } else {
    const fc = P.pat === 'spots' ? P.B : P.fin;
    ridgeFin(b, body, { u0: 0.36, u1: 0.5, h: 0.07 * k, n: 4, shape: FIN.lobe, sweep: 0.1, col: fc, col2: shade(fc, 0.85), rays: 10 }); // dorsal fan
    spike(b, body.top(0.14, -0.01), mad(body.top(0.14), body.frame(0.14).U, 0.05 * k), 0.016 * k, P.A, 4, P.B); // coronet
    for (const s of [1, -1]) fanFin(b, body.pt(0.18, 0.4, s, -0.005), [s, 0.5, -0.3], [s, -0.4, -0.6], 0.045 * k, 1, () => fc);
    for (let i = 10; i < us.length - 4; i += 2) { const u = us[i], f = body.frame(u), p = body.top(u, -0.003); tri(K.at(u), mad(p, f.F, 0.012), mad(p, f.F, -0.012), mad(p, f.U, 0.02 * k * (1 - u * 0.5)), P.dark); } // bony ridge
    if (dragon) {
      const c1 = P.B, c2 = P.C ?? shade(P.B, 0.85);
      [[0.13, 1, 0.14], [0.24, 1, 0.2], [0.36, 1, 0.23], [0.52, 1, 0.21], [0.68, 1, 0.18], [0.84, 1, 0.15], [0.97, 1, 0.17], [0.3, -1, 0.18], [0.48, -1, 0.2], [0.7, -1, 0.14], [0.9, -1, 0.12]].forEach(([u, sg, len], i) => {
        const f = body.frame(u), p = sg > 0 ? body.top(u, -0.004) : body.bot(u, -0.004), bb = K.at(u);
        if (K.glow && i % 2) bb.layer('glow');
        leaf(bb, p, norm(add(mul(f.U, sg), mul(f.F, -0.5))), len, i % 2 ? c2 : c1, i % 2 ? c1 : c2);
        bb.layer('main');
      });
    }
  }
  if (P.pat === 'spots') spots(K, body, { n: 9, u0: 0.2, u1: 0.8, a0: 0.1, a1: 0.8, size: 0.014 });
  if (K.glow) dotRow(K, body, { a: 0.5, n: 9, u0: 0.2, u1: 0.95, size: 0.018, col: P.C ?? P.B, layer: 'glow' });
  K.mouth = [0, 0, 0.005];
  K.anim = { amp: 0.25, yaw: 0.05, freq: 3 };
}

// ---------------------------------------------------------------------------
// Archetype: shell  (clams, scallops, snails, nautiluses, urchins, starfish)
export function shellForm(sp) {
  const nm = sp.name.toLowerCase();
  if (/star/.test(nm)) return 'star';
  if (/urchin/.test(nm)) return 'urchin';
  if (/nautilus/.test(nm)) return 'nautilus';
  if (/snail|whelk|conch|winkle|cowrie|limpet/.test(nm)) return 'snail';
  if (/mussel|oyster|abalone/.test(nm)) return 'mussel';
  if (/scallop|cockle|clam/.test(nm)) return 'fan';
  return ['fan', 'snail', 'star', 'urchin', 'mussel', 'nautilus'][hashStr(sp.id) % 6];
}
function buildShell(K) {
  const { sp, rng: r, P, b } = K, is = K.is, form = shellForm(sp);
  K.tailU = 2; K.setPivot([0, 0, -0.3]);
  K.anim = { amp: 0, yaw: 0.03, freq: 1.5 };
  if (form === 'star') { // five plump arms, each a half-round loft lying on the sand
    const R = 0.52, rin = r.range(0.15, 0.2), h = 0.1, knob = mixHex(P.B, 0xffffff, 0.3);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + PI / 2, dir = [Math.cos(a), 0, Math.sin(a)], lift = 0.02 + 0.05 * hash1(k, K.seed), bend = (hash1(k + 7, K.seed) - 0.5) * 0.16, sd = [-dir[2], 0, dir[0]];
      const arm = new Body({
        us: [0, 0.12, 0.26, 0.42, 0.58, 0.74, 0.88, 0.96, 1], path: (u) => add(add(mul(dir, R * u), mul(sd, bend * u * u)), [0, lift * u * u, 0]),
        w: curve([[0, rin * 0.95], [0.3, rin * 0.62], [0.7, rin * 0.36], [1, rin * 0.12]]), ht: curve([[0, h], [0.3, h * 0.82], [0.7, h * 0.5], [1, h * 0.14]]), hb: () => 0.004,
        angs: [0, 30, 58, 80, 92, 92, 180], col: (u, aa) => (aa > 0.6 ? P.belly : mixHex(P.A, shade(P.A, 0.78), smoothstep(0.15, 0.5, aa))), sid: SURF.SHELL, rows: 14, v0: 0, str: (u, aa) => 1 - smoothstep(0.5, 0.6, aa),
      });
      arm.emitS(b, 0, 8); arm.cap(b, 8, P.A, 0);
      if (K.glow) b.layer('glow');
      for (let i = 1; i <= 4; i++) { const u = i / 4.6; bump(b, arm.top(u, -0.004), [0, 1, 0], 0.022 * (1 - u * 0.35), 0.016, 0.012, P.B, knob, 6); }
      b.layer('main');
    }
    bump(b, [0, h - 0.012, 0], [0, 1, 0], 0.05, 0.03, 0.03, P.B, knob, 8);
    K.mouth = [0, 0, 0.3];
    return;
  }
  if (form === 'urchin') {
    const R = 0.3, sc = P.pat === 'tips' || K.glow ? P.B : mixHex(P.A, P.B, 0.5);
    ball(b, [0, 0, 0], R, P.A, { ry: R * 0.8, seg: 12, rings: 7, bot: shade(P.A, 0.7) });
    const N = 46, g = PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 1.7, rr = Math.sqrt(Math.max(0, 1 - y * y)), a = i * g, n = [Math.cos(a) * rr, y, Math.sin(a) * rr];
      const p = [n[0] * R * 0.95, n[1] * R * 0.76, n[2] * R * 0.95], len = 0.2 * (0.75 + 0.5 * hash1(i, K.seed));
      const glow = K.glow && i % 3 === 0;
      if (glow) b.layer('glow');
      spike(b, p, mad(p, n, len), 0.02, glow ? sc : shade(P.A, 0.9), 3, i % 2 ? sc : mixHex(sc, 0xffffff, 0.25));
      b.layer('main');
    }
    K.mouth = [0, 0, 0.3];
    return;
  }
  if (form === 'nautilus' || form === 'snail') {
    const plan = form === 'nautilus', turret = !plan && is(/whelk|conch/);
    const turns = plan ? 2.1 : turret ? 3.6 : r.range(2.6, 3.1), n = Math.round(turns * (plan ? 9 : 8)), g = plan ? 0.155 : turret ? 0.075 : 0.1;
    const th1 = plan ? -0.5 : turret ? -1.2 : -0.2, th0 = th1 - turns * TAU, c = plan ? 0.52 : turret ? 0.66 : 0.6, rho1 = turret ? 0.2 : 0.3;
    const adv = turret ? r.range(3.0, 3.6) : r.range(0.5, 0.8); // spire height for snails
    const rho = (th) => rho1 * Math.exp(g * (th - th1));
    // u runs from the opening inward. Nautilus: flat spiral in the YZ plane. Snail: the same with a
    // low spire to one side. Whelk: a tall turret along -Z.
    const path = (u) => {
      const th = lerp(th1, th0, u), q = rho(th);
      if (turret) return [Math.cos(th) * q, Math.sin(th) * q, 0.25 - adv * (rho1 - q)];
      return [plan ? 0 : adv * (rho1 - q), Math.sin(th) * q, Math.cos(th) * q];
    };
    const n2 = n * 2, us = linspace(0, 1, n2); // two loft steps per growth band
    const body = new Body({
      us, path, ref: turret ? [0, 0, 1] : [1, 0, 0], r: (u) => c * rho(lerp(th1, th0, u)), w: (u) => c * rho(lerp(th1, th0, u)) * (plan ? 0.78 : 1), angs: [0, 45, 90, 135, 180],
      col: () => P.A, sid: SURF.RIDGE, rows: 7, str: () => 0.8,
    });
    const off = K.seed % 3;
    const col = (i2, a) => {
      const i = i2 >> 1, j = a < 0.34 ? 0 : a < 0.67 ? 1 : 2, base = j === 0 ? P.A : shade(P.A, 0.9);
      if (P.pat === 'stripes') return i % 2 ? P.B : base;
      if (P.pat === 'bands') return j === 1 ? P.B : base;
      if (P.pat === 'tiger') return (i + j + off) % 3 === 0 ? P.B : base;
      return i % 4 === 3 ? shade(base, 0.84) : base;
    };
    b.push();
    if (turret) b.rotX(0.32); else if (!plan) b.rotZ(-0.5).rotY(0.25);
    body.emitF(b, 0, n2, col);
    const R0 = body.rings[0], Rn = body.rings[n2];
    body.cap(b, n2, P.A, 0);
    if (!turret) ball(b, [Rn.c[0] * 0.6, 0, 0], rho(th0) * 1.9, P.A, { seg: 8, rings: 5 }); // close the middle of the coil
    // opening: the animal peeking out
    body.cap(b, 0, plan ? mixHex(P.A, 0xffffff, 0.5) : shade(P.belly, 0.55));
    if (K.glow) { b.layer('glow'); for (let i = 2; i < n2 - 10; i += 4) for (const s of [1, -1]) { const sz = 0.03 * (1 - us[i]) + 0.008; body.dot(b, us[i], 0.5, s, sz, i % 8 === 2 ? P.B : P.C ?? P.B, 0.006, 0.7); body.dot(b, us[i] + 0.02, 0.28, s, sz * 0.6, P.B, 0.006, 0.7); } b.layer('main'); }
    if (plan) {
      const f = R0.f, o = R0.c, rr = c * rho1, fwd = mul(f.F, 1);
      const hood = mad(o, f.U, rr * 0.55);
      tri(b, mad(hood, f.R, rr * 0.6), mad(hood, f.R, -rr * 0.6), add(mad(o, f.U, rr * 0.75), mul(fwd, rr * 0.9)), mixHex(P.B, P.A, 0.3));
      for (let i = 0; i < 7; i++) { const sx = (i - 3) / 3, p = add(mad(o, f.R, sx * rr * 0.5), mul(f.U, -rr * 0.25 + Math.abs(sx) * 0.03)); spike(b, p, add(mad(p, fwd, rr * (1.3 - Math.abs(sx) * 0.4)), mul(f.R, sx * rr * 0.5)), rr * 0.16, P.belly, 3, mixHex(P.A, 0xffffff, 0.6)); }
      for (const s of [1, -1]) eyeAt(K, b, add(mad(o, f.R, s * rr * 0.72), mul(f.U, rr * 0.1)), norm(add(mul(f.R, s), mul(fwd, 0.3))), rr * 0.3, { pupil: 0.5 });
      K.mouth = add(o, mul(fwd, rr));
    }
    b.pop();
    if (!plan) { // snail foot + feelers
      const fy = turret ? -0.2 : -0.31, fx = turret ? 0 : 0.08, fz = turret ? 0.42 : 0.46;
      const fc = mixHex(P.A, 0xe8dcc8, 0.6);
      const foot = new Body({
        us: [0, 0.015, 0.05, 0.1, 0.2, 0.4, 0.6, 0.8, 0.93, 1], path: (u) => [fx, fy, fz - u * (turret ? 0.5 : 0.7)], straight: true, nose: 0.1,
        w: curve([[0, 0.05], [0.2, 0.11], [0.6, 0.13], [1, 0.04]]), ht: curve([[0, 0.03], [0.2, 0.07], [0.6, 0.07], [1, 0.02]]), hb: () => 0.02, angs: [0, 35, 70, 100, 180],
        col: (u, a) => mixHex(fc, shade(fc, 0.78), smoothstep(0.25, 0.6, a)), sid: SURF.FSKIN, rows: 12,
      });
      foot.emitS(b, 0, 9);
      for (const s of [1, -1]) { const p = foot.pt(0.12, 0.2, s); tube(b, [p, add(p, [s * 0.03, 0.08, 0.06])], [0.014, 0.008], fc); eyeAt(K, b, add(p, [s * 0.03, 0.08, 0.06]), [s * 0.3, 0.5, 0.8], 0.02, {}); }
      K.mouth = [fx, fy + 0.01, fz + 0.01];
    }
    return;
  }
  if (form === 'mussel') { // smooth lens-shaped pair of valves with growth bands
    const ab = is(/abalone/), wm = ab ? 0.34 : r.range(0.2, 0.25), hm = ab ? 0.1 : r.range(0.13, 0.16);
    const us = [0, 0.012, 0.04, 0.08, ...linspace(0.14, 1, 12)];
    const body = new Body({
      us, path: (u) => [0, 0, 0.5 - u], straight: true, nose: 0.08, w: tear(wm, 0.25, ab ? 0.45 : 0.36, 0.04, 0.6, 0.9), ht: tear(hm, 0.2, 0.4, 0.05, 0.6, 0.9), hb: ab ? () => 0.02 : tear(hm * 0.8, 0.2, 0.4, 0.05, 0.6, 0.9),
      angs: [0, 28, 55, 74, 90, 90, 106, 125, 152, 180], sqy: 1.3, col: () => P.A, sid: SURF.RIDGE, rows: 12, v0: 0, str: () => 0.9,
    });
    body.emitF(b, 0, us.length - 1, (i, a, s, u) => {
      const band = Math.floor(u * 8) % 2, j = a < 0.31 ? 0 : a < 0.5 ? 1 : a < 0.69 ? 2 : 3;
      if (ab && j >= 2) return P.C ?? P.belly;
      if (ab && j === 1) return band ? P.B : mixHex(P.B, P.A, 0.5);
      const bc = P.pat === 'bands' || P.pat === 'stripes' ? mixHex(P.A, P.B, j === 1 || j === 2 ? 0.75 : 0.45) : shade(P.A, 0.84);
      return band ? bc : j === 0 || j === 3 ? P.A : mixHex(P.A, P.B, 0.25);
    });
    body.cap(b, us.length - 1, P.dark, 0);
    if (ab) for (let i = 0; i < 5; i++) body.dot(b, 0.3 + i * 0.12, 0.2, 1, 0.025, PUPIL, 0.004, 1, { mode: 'hard', seg: 8 });
    K.mouth = [0, 0, 0.5];
    return;
  }
  // ribbed fan: scallops, cockles, clams
  const N = 9 + ((K.seed >>> 6) % 2) * 2, R = 0.5, hinge = [0, 0, -0.36], dome0 = r.range(0.15, 0.2), spread = r.range(1.05, 1.3), gap = 0.16;
  const scallop = is(/scallop/) || (K.seed & 2) > 0;
  const FS = [0, 0.22, 0.45, 0.66, 0.85, 1];
  const valve = (sign, hgt, tiltA) => {
    b.push(); b.move(hinge[0], hinge[1], hinge[2]).rotX(-sign * tiltA);
    // every rib is a ridge with a furrow on either side: hard edges along the ribs, round along them
    const P3 = (x, f, up) => { const a = lerp(-spread, spread, x / N), rr = R * 1.72 * f * (0.82 + 0.18 * Math.cos(a)) * (f === 1 && scallop && !up ? 0.95 : 1); return [Math.sin(a) * rr, sign * hgt * Math.sin(PI * Math.min(1, f * 1.15)) * (0.6 + 0.4 * Math.cos(a)) * (up ? 1 : 0.84), Math.cos(a) * rr]; };
    for (let i = 0; i < N; i++) {
      const c = P.pat === 'stripes' || P.pat === 'bands' ? (i % 2 ? P.B : P.A) : i % 2 ? shade(P.A, 0.9) : P.A, cc = sign > 0 ? c : mixHex(c, P.belly, 0.5);
      for (const [x0, x1, up0, up1] of [[i, i + 0.5, 0, 1], [i + 0.5, i + 1, 1, 0]]) for (let q = 0; q < FS.length - 1; q++) {
        const f0 = FS[q], f1 = FS[q + 1];
        const V = (x, f, up) => VX(P3(x, f, up), lin(P.pat === 'tips' ? mixHex(cc, P.B, smoothstep(0.6, 0.9, f)) : shade(mixHex(cc, 0xffffff, up ? 0.1 : 0), up ? 1 : 0.86 - 0.06 * f)), null, [f * 9, x, 0.8], SURF.RIDGE);
        const A = V(x0, f0, up0), B = V(x1, f0, up1), C = V(x1, f1, up1), D = V(x0, f1, up0);
        if (sign * (x0 < x1 ? 1 : -1) > 0) vq(b, A, D, C, B); else vq(b, A, B, C, D);
      }
    }
    if (scallop && sign > 0) for (const s of [1, -1]) tri(b, [0, 0.005, 0.0], [s * 0.2, 0.005, -0.03], [s * 0.13, 0.03, 0.14], P.A);
    b.pop();
  };
  valve(1, dome0, gap); valve(-1, dome0 * 0.7, 0);
  // the soft part between the valves, with a row of tiny eyes
  for (let i = 0; i < 7; i++) {
    const a = lerp(-spread * 0.8, spread * 0.8, i / 6), rr = R * 1.5 * (0.82 + 0.18 * Math.cos(a)), p = [Math.sin(a) * rr, 0.03, hinge[2] + Math.cos(a) * rr];
    if (i < 6) { const a2 = lerp(-spread * 0.8, spread * 0.8, (i + 1) / 6), r2 = R * 1.5 * (0.82 + 0.18 * Math.cos(a2)), q = [Math.sin(a2) * r2, 0.03, hinge[2] + Math.cos(a2) * r2]; quad(b, add(p, [0, -0.035, 0]), add(q, [0, -0.035, 0]), add(q, [0, 0.05, 0]), add(p, [0, 0.05, 0]), MOUTH); }
    if (K.glow) b.layer('glow');
    ball(b, [p[0], p[1] + 0.012, p[2] + 0.004], 0.016, K.glow ? P.B : 0x9fe0ff, { seg: 6, rings: 3, bot: K.glow ? P.B : 0x2a7ac0 }); b.layer('main');
  }
  K.mouth = [0, 0.02, 0.5];
}

// ---------------------------------------------------------------------------
// Archetype: serpent
function buildSerpent(K) {
  const { sp, rng: r, P, b, t } = K, is = K.is;
  const herald = !sp.hostile; // the oarfish-like omen: no fangs, long red plumes
  const rad = r.range(0.04, 0.048) * (herald ? 0.8 : 1), head = herald ? 1.25 : r.range(1.55, 1.8);
  const wx = r.range(1.2, 1.5), ax = r.range(0.11, 0.14), ph = r.range(0, TAU), wy = r.range(1.6, 2.2), ay = herald ? 0.02 : r.range(0.045, 0.065), L = 1.15;
  const env = (u) => Math.pow(Math.min(1, u * 2.4), 1.5);
  const path = (u) => [ax * Math.sin(u * wx * TAU + ph) * env(u), 0.16 * Math.pow(Math.max(0, 1 - u / 0.22), 1.6) + ay * Math.sin(u * wy * TAU + 1) * env(u), -u * L];
  const jaw = 0.045, open = !herald;
  const wC = curve([[0, rad * head * 0.75], [jaw, rad * head], [0.085, rad * head * 0.95], [0.13, rad * 0.86], [0.3, rad * 1.05], [0.6, rad], [0.86, rad * 0.55], [1, rad * 0.08]]);
  const tall = herald ? 1.9 : 1;
  const hC = curve([[0, rad * head * (open ? 0.62 : 0.5)], [jaw, rad * head * 0.82 * tall], [0.085, rad * head * 0.85 * tall], [0.13, rad * 0.9 * tall], [0.3, rad * 1.1 * tall], [0.6, rad * 1.05 * tall], [0.86, rad * 0.7 * tall], [1, rad * 0.12]]);
  const body = stdBody(K, {
    Lb: L, path, us: [0, jaw, 0.085, 0.13, ...linspace(0.18, 1, 24)], w: wC, ht: hC, hb: hC, angs: [0, 36, 72, 108, 144, 180], tailU: 0.66, open,
    stripeN: 12, s0: 0.14, sid: SURF.FSCALE, rows: 10, gillU: 0.1,
    // the tiger pattern is woven into the skin itself: soft saddles over the back, two loft rings apart
    skin: { u0: 0.13, u1: 1, marks: P.pat !== 'tiger', tint: (c, u, a) => (P.pat === 'tiger' && u > 0.16 ? mixHex(c, P.B, (0.5 - 0.5 * Math.cos(((u - 0.18) / 0.82) * 14 * TAU)) * (1 - smoothstep(0.42, 0.72, a)) * 0.92) : c) },
    warp: open ? jawWarp(jaw * L * 0.92, 0.012, 0.025) : null,
  });
  if (open) {
    maw(K, b, body, { teeth: 3, lenUp: rad * head * 0.55, lenDn: rad * head * 0.5, lip: 0.18, glowTeeth: false });
    const R0 = body.rings[0], tp = R0.pts[0]; // fangs + forked tongue
    for (const s of [1, -1]) spike(b, add(tp, [s * rad * 0.5, 0.002, -0.012]), add(tp, [s * rad * 0.55, -rad * head * 1.25, 0.012]), rad * 0.2, TOOTH, 4);
    const tg = mix3(body.rings[1].c, R0.c, 0.5);
    for (const s of [1, -1]) tri(b, add(tg, [0, -rad * 0.3, 0]), add(tg, [s * rad * 0.25, -rad * 0.3, 0.02]), add(R0.c, [s * rad * 0.6, -rad * 0.8, rad * 2.4]), 0xd9304a);
  } else face(K, body, { mouthU: 0.04, gillU: 0.075, mouthA: 0.56 });
  const end = body.rings[body.rings.length - 1].c;
  const crest = P.pat === 'tips' ? P.B : P.C ?? (K.glow ? P.B : shade(P.A, 0.6)), crest2 = shade(crest, 0.82);
  // head: eyes under brow horns, crest, frill
  eyes(K, body, 0.06, 0.26, rad * head * 0.3, { side: 0.4, pupil: 0.5, white: herald ? WHITE : 0xf2d94a });
  if (herald) {
    for (let i = 0; i < 5; i++) { const p = body.top(0.03 + i * 0.022, -0.004); spike(b, p, add(p, [(i % 2 ? 1 : -1) * 0.02, 0.3 - i * 0.035, -0.16 - i * 0.03]), 0.008, P.B, 3); }
    for (const s of [1, -1]) { const p = body.pt(0.12, 0.9, s); ribbon(b, [p, add(p, [s * 0.04, -0.08, -0.12]), add(p, [s * 0.05, -0.1, -0.34])], [1, 0, 0], (tt) => 0.008 * (1 - tt * 0.5), () => P.B); }
  } else {
    for (const s of [1, -1]) {
      const h0 = body.pt(0.075, 0.13, s, -0.004), hm = add(h0, [s * 0.03, 0.07, -0.05]);
      tube(b, [h0, hm, add(hm, [s * 0.01, 0.06, -0.09])], [rad * 0.42, rad * 0.3, 0.003], (u) => mixHex(P.A, P.light, smoothstep(0, 0.5, u)), { smooth: true, segs: 5, angs: [0, 90, 180] });
      spike(b, body.pt(0.11, 0.3, s), add(body.pt(0.11, 0.3, s), [s * 0.05, 0.03, -0.08]), rad * 0.26, P.light, 3);
      sideFins(K, body, { b, u: 0.1, a: 0.5, len: rad * 3.4, n: 3, root: 0.03, sides: [s], dirA: [0.7, -0.7, 0.4], dirB: [0.6, 0.6, 0.6], cols: [crest, crest2], layer: K.glow ? 'glow' : null });
    }
    sideFins(K, body, { u: 0.24, a: 0.62, len: rad * 4.2, n: 3, root: 0.04, dirA: [0.9, 0.0, 0.3], dirB: [0.4, 0.3, 0.9], cols: [crest, crest2] });
    sideFins(K, body, { u: 0.58, a: 0.62, len: rad * 2.8, n: 2, root: 0.03, dirA: [0.9, 0.0, 0.3], dirB: [0.4, 0.3, 0.9], cols: [crest, crest2] });
  }
  // spines down the whole back, tail fin
  for (const [u0, u1, bb, n] of [[0.09, 0.66, b, 26], [0.66, 0.97, t, 14]]) {
    if (K.glow) bb.layer('glow');
    ridgeFin(bb, body, { u0, u1, h: rad * (herald ? 1.5 : 1.9), n, shape: (tt) => (bb === b ? Math.min(1, tt * 8 + 0.3) : 1 - tt * 0.5), jag: herald ? 0.15 : 0.7, sweep: 0.7, col: crest, col2: crest2, sub: 2 });
    bb.layer('main');
  }
  caudal(t, end, rad * 0.1, { type: herald ? 'point' : 'fork', len: 0.09, span: rad * 2.4, fork: 0.5, col: crest, col2: crest2, rays: 9 });
  if (!herald) for (let i = 0; i < 6; i++) for (const s of [1, -1]) { const u = 0.72 + i * 0.045, p = body.pt(u, 0.5, s); spike(t, p, add(p, [s * rad * 1.1, 0.01, -rad * 0.8]), rad * 0.25, P.light, 3); }
  if (P.pat === 'spots') spots(K, body, { n: 16, u0: 0.14, u1: 0.95, size: rad * 0.5 });
  if (K.glow) {
    dotRow(K, body, { a: 0.5, n: 16, u0: 0.12, u1: 0.96, size: rad * 0.5, col: P.B, layer: 'glow' });
    dotRow(K, body, { a: 0.24, n: 10, u0: 0.16, u1: 0.9, size: rad * 0.36, col: P.C ?? P.B, layer: 'glow' });
  }
  if (sp.hostile) for (let i = 0; i < 5; i++) { const u = 0.22 + i * 0.13; scar(K, K.at(u + 0.02), body, u, u + 0.04, 0.12 + (i % 3) * 0.1, 0.2 + (i % 3) * 0.1, i % 2 ? 1 : -1); }
  K.anim = { amp: 0.4, yaw: 0.09, freq: lerp(3, 1.6, K.big) };
}

// ---------------------------------------------------------------------------
// Archetype: levi  (armoured leviathans: jaws, horns, flippers, back plates)
function buildLevi(K) {
  const { rng: r, P, b, t } = K, is = K.is;
  const mawy = is(/maw/), moss = is(/moss/), thunder = is(/thunder/), tusk = is(/tusk/);
  const hm = r.range(0.15, 0.175) * (moss ? 0.9 : 1), wm = hm * r.range(1.0, 1.12) * (moss ? 1.2 : 1), Lb = 0.78, jaw = mawy ? 0.2 : 0.17;
  const gape = r.range(0.085, 0.1) * (mawy ? 1.5 : 1);
  const ht = curve([[0, gape * 0.75], [jaw, hm * 0.92], [0.27, hm * 0.84], [0.45, hm * 1.08], [0.62, hm * 0.85], [0.8, hm * 0.38], [1, hm * 0.12]]);
  const hb = curve([[0, gape], [jaw, hm * 0.8], [0.27, hm * 0.8], [0.45, hm], [0.62, hm * 0.78], [0.8, hm * 0.32], [1, hm * 0.1]]);
  const w = curve([[0, wm * 0.72], [jaw, wm * 0.98], [0.27, wm * 0.82], [0.45, wm * 1.1], [0.62, wm * 0.85], [0.8, wm * 0.36], [1, wm * 0.12]]);
  const body = stdBody(K, {
    Lb, us: [0, jaw, 0.22, 0.26, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.61, 0.67, 0.73, 0.79, 0.85, 0.9, 0.95, 1], ht, hb, w, angs: [0, 30, 60, 90, 120, 150, 180], open: true, tailU: 0.7,
    warp: jawWarp(jaw * Lb * 0.95, 0.045, 0.03), skin: { u0: 0.2, bellyK: 1, tint: (c, u, a) => mixHex(c, P.belly, 0.5 * smoothstep(0.7, 0.86, a)) },
    sid: SURF.FSCALE, rows: 11, gillU: jaw + 0.03, // armour: scales the size of shields
  });
  const glowC = P.C ?? P.B;
  maw(K, b, body, { teeth: 3, lenUp: 0.075, lenDn: 0.085, lip: 0.12 });
  if (K.glow) { // furnace light in the throat
    const R0 = body.rings[0], th = mix3(body.rings[1].c, body.rings[2].c, 0.2);
    b.layer('glow'); for (let k = 0; k < body.n; k++) tri(b, mix3(R0.pts[k], th, 0.55), mix3(R0.pts[(k + 1) % body.n], th, 0.55), th, k % 2 ? P.B : shade(P.B, 0.7)); b.layer('main');
  }
  // a narwhal's lance out of the upper jaw, twisted like rope (Old Rimetusk)
  if (tusk) {
    const p = body.top(0.035, -0.012), ivory = 0xe8dcc0;
    tube(b, [p, add(p, [0.004, 0.022, 0.16]), add(p, [0.01, 0.04, 0.34]), add(p, [0.014, 0.052, 0.5])], [0.03, 0.022, 0.013, 0.002], (u) => (Math.floor(u * 16) % 2 ? ivory : shade(ivory, 0.8)), { smooth: true, segs: 10, angs: [0, 60, 120, 180, 240, 300] });
  }
  // horns, brow, eyes
  const horn = P.light, nh = mawy ? 3 : 2 + ((K.seed >>> 3) % 2);
  for (const s of [1, -1]) {
    for (let i = 0; i < nh; i++) {
      const p = body.pt(jaw + 0.02 + i * 0.045, 0.14 + i * 0.12, s, -0.01), l = 0.2 - i * 0.06;
      const m = add(p, [s * 0.04, l * 0.55, -l * 0.35]);
      tube(b, [p, m, add(m, [s * 0.01, l * 0.25, -l * 0.75])], [0.034 - i * 0.008, 0.024 - i * 0.006, 0.003], (u) => mixHex(P.A, horn, smoothstep(0, 0.45, u)), { smooth: true, segs: 4, angs: [0, 90, 180] });
    }
    const e = body.pt(jaw - 0.02, 0.3, s, -0.004);
    eyeAt(K, b, e, norm([s, 0.3, 0.35]), 0.032, { glow: true, glowCol: K.glow ? P.B : glowC, pupil: 0.5 });
    if (mawy) for (let i = 1; i < 4; i++) eyeAt(K, b, body.pt(jaw + i * 0.035, 0.36 + i * 0.03, s, -0.003), norm([s, 0.3, 0.2]), 0.02 - i * 0.003, { glow: true, glowCol: P.B });
    if (thunder) { const w0 = body.pt(0.04, 0.4, s); b.layer('glow'); ribbon(b, [w0, add(w0, [s * 0.12, 0.03, 0.02]), add(w0, [s * 0.2, -0.03, -0.12]), add(w0, [s * 0.22, -0.02, -0.3])], [0, 1, 0], (tt) => 0.012 * (1 - tt * 0.6), () => glowC); b.layer('main'); }
    tri(b, add(e, [s * 0.012, 0.03, 0.05]), add(e, [s * 0.03, 0.05, -0.05]), add(e, [-s * 0.02, 0.045, 0.0]), P.dark);
  }
  // back plates
  const plateCol = K.glow ? glowC : P.C ?? P.light, np = 9;
  for (let i = 0; i < np; i++) {
    const u = 0.26 + i * 0.075, f = body.frame(u), p = body.top(u, -0.01), hgt = (thunder ? 0.17 : moss ? 0.07 : 0.11) * Math.sin((PI * (i + 1)) / (np + 1)) + 0.03, bb = K.at(u);
    const pw = mawy ? 0.018 : 0.032, a = mad(p, f.F, pw), c = mad(p, f.F, -pw), tip = add(mad(p, f.U, hgt * (mawy ? 1.2 : 1)), mul(f.F, mawy ? -0.07 : -0.03));
    if (K.glow && i % 2 === 0) bb.layer('glow');
    for (const s of [1, -1]) { tri(bb, a, mad(p, f.R, s * 0.016), tip, i % 2 ? plateCol : shade(plateCol, 0.85)); tri(bb, mad(p, f.R, s * 0.016), c, tip, shade(plateCol, 0.7)); }
    bb.layer('main');
  }
  // armour scutes on the flanks
  dotRow(K, body, { a: 0.3, n: 8, u0: 0.26, u1: 0.86, size: 0.034, col: shade(P.A, 0.7), out: 0.01, mode: 'hard' });
  // flippers
  const fl = mixHex(P.A, 0xffffff, 0.2), fl2 = shade(fl, 0.8);
  const flip = { sid: SURF.FSKIN, str: 0.5, cols: [fl], lenFn: (tt) => 1 - 0.55 * Math.pow(tt, 0.8), sub: 8 };
  sideFins(K, body, { u: 0.34, a: 0.68, len: r.range(0.3, 0.36), n: 3, root: 0.1, da: 0.03, dirA: [0.9, 0.2, 0.2], dirB: [0.3, 0.3, 0.95], ...flip });
  sideFins(K, body, { b, u: 0.62, a: 0.7, len: r.range(0.18, 0.22), n: 2, root: 0.07, da: 0.03, dirA: [0.9, 0.2, 0.3], dirB: [0.3, 0.3, 0.95], ...flip });
  // fluke with spikes
  const end = body.rings[body.rings.length - 1].c, fk = r.range(0.2, 0.24);
  for (const s of [1, -1]) {
    const fr = [], ft = [], fv = [], fcol = finCols(fl, fl2, body.V(1, 0.3).c);
    for (let i = 0; i <= 8; i++) { // one fluke: broad at the root, swept back to a point
      const q = i / 8, e = add(end, [0, 0, lerp(0.04, -0.08, q)]), tipq = [s * fk * (0.7 + 0.3 * Math.sin(PI * 0.5 * Math.min(1, q * 1.6))), 0.01 + 0.01 * q, lerp(-0.02, -0.17, Math.pow(q, 0.7))];
      fr.push(e); ft.push(mix3(add(end, tipq), e, Math.pow(q, 3))); fv.push(q * 6);
    }
    finStrip(t, fr, ft, fv, () => fcol, { sid: SURF.FSKIN, str: 0.5 });
    spike(t, add(end, [s * 0.03, 0.01, 0.02]), add(end, [s * 0.07, 0.08, -0.04]), 0.014, P.A, 3, horn);
  }
  ridgeFin(t, body, { u0: 0.72, u1: 0.99, h: 0.05, n: 6, shape: () => 1, jag: 0.7, sweep: 0.6, col: plateCol, col2: shade(plateCol, 0.8), sub: 2 });
  // pattern
  if (moss) { // a forest on its back
    for (let i = 0; i < 12; i++) {
      const u = 0.24 + (i % 6) * 0.09, s = i % 2 ? 1 : -1, a = 0.08 + (i % 3) * 0.09, p = body.pt(u, a, s, -0.004), bb = K.at(u);
      const hgt = 0.06 + 0.07 * hash1(i, K.seed);
      ribbon(bb, [p, add(p, [s * 0.02, hgt * 0.6, -0.02]), add(p, [s * 0.01, hgt, -0.06])], [0, 0, 1], (tt) => 0.022 * (1 - tt * 0.7), (k) => (k ? P.B : shade(P.B, 0.75)));
    }
    spots(K, body, { n: 8, u0: 0.24, u1: 0.9, a0: 0.1, a1: 0.5, size: 0.022, col: P.C ?? P.B });
  } else if (P.pat === 'spots') spots(K, body, { n: 10, u0: 0.24, u1: 0.92, size: 0.03 });
  if (K.glow) {
    dotRow(K, body, { a: 0.55, n: 10, u0: 0.2, u1: 0.95, size: 0.026, col: P.B, layer: 'glow' });
    for (const s of [1, -1]) for (let i = 0; i < 5; i++) { const u = 0.3 + i * 0.11; body.paint(K.at(u).layer('glow'), u, u + 0.012, 0.36, 0.75, s, i % 2 ? glowC : P.B, 0.006); K.at(u).layer('main'); }
  }
  for (let i = 0; i < 4; i++) { const u = 0.24 + i * 0.13; scar(K, K.at(u + 0.03), body, u, u + 0.07, 0.14 + (i % 2) * 0.08, 0.21 + (i % 2) * 0.08, i % 2 ? 1 : -1); } // old scars
  K.anim = { amp: 0.3, yaw: 0.05, freq: 1.3 };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// The nine Mythics (one per sea). They should not look like fish that happen to glow:
// see-through skin (MAT.ghost) with lit organs inside, veils, crests and shapes no fish
// has, but each one whole (Petter, 11 Dec 2026: no loose floating parts).
// Most start from their archetype and are then hollowed out and dressed.

// Bounding box of everything built so far, in the body builder's frame.
function extent(K) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  const scan = (bld, off) => { for (const L of Object.values(bld.layers)) for (let i = 0; i < L.p.length; i += 3) for (let k = 0; k < 3; k++) { const v = L.p[i + k] + off[k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } };
  scan(K.b, [0, 0, 0]); scan(K.t, K.pivot);
  return { lo, hi, c: mix3(lo, hi, 0.5), L: hi[2] - lo[2], H: hi[1] - lo[1], W: hi[0] - lo[0] };
}
// The middle line of the main skin: vertices binned along z and averaged, so a spine
// follows an S-curved serpent or a humped back.
function centreLine(K, n = 10, f0 = 0.06, f1 = 0.94) {
  const E = extent(K), bins = Array.from({ length: n }, () => [0, 0, 0, 0]);
  const scan = (bld, off) => { const p = bld.layers.main.p; for (let i = 0; i < p.length; i += 3) { const z = p[i + 2] + off[2], q = clamp(Math.floor(((z - E.lo[2]) / (E.L || 1)) * n), 0, n - 1); const B = bins[q]; B[0] += p[i] + off[0]; B[1] += p[i + 1] + off[1]; B[2] += z; B[3]++; } };
  scan(K.b, [0, 0, 0]); scan(K.t, K.pivot);
  const pts = bins.filter((B) => B[3]).map((B) => [B[0] / B[3], B[1] / B[3], B[2] / B[3]]).sort((a, b) => b[2] - a[2]);
  const k0 = Math.round(f0 * (pts.length - 1)), k1 = Math.round(f1 * (pts.length - 1));
  return pts.slice(k0, k1 + 1);
}
// A lit spine with beads for vertebrae (and ribs when asked), on the glow layer.
function spineGlow(K, pts, r, col, o = {}) {
  const b = K.b;
  b.layer('glow');
  tube(b, pts, [r, r * 0.9, r * 0.5], col, { smooth: true, segs: pts.length * 2, angs: [0, 90, 180] });
  for (let i = 1; i < pts.length - 1; i++) {
    ball(b, pts[i], r * 1.9, mixHex(col, 0xffffff, 0.4), { seg: 6, rings: 3 });
    if (o.ribs && i % (o.every ?? 1) === 0) for (const s of [1, -1]) {
      const p = pts[i], d = o.ribs * (1 - Math.abs(i / (pts.length - 1) - 0.4));
      tube(b, [p, add(p, [s * d * 0.8, -d * 0.2, 0]), add(p, [s * d, -d * 0.9, -d * 0.1])], [r * 0.7, r * 0.5, r * 0.2], col, { smooth: true, segs: 4, angs: [0, 90, 180] });
    }
  }
  b.layer('main');
}
// A lit heart: a bright bead with rays.
function heartGlow(K, p, r, col, rays = 0, core = 0xfffbe8) {
  const b = K.b;
  b.layer('glow');
  ball(b, p, r, core, { bot: col, seg: 8, rings: 5 });
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU, e = (i % 2 ? 0.55 : 1) * r * 2.4;
    spike(b, p, add(p, [Math.cos(a) * e, Math.sin(a) * e, 0]), r * 0.35, col, 3);
    spike(b, p, add(p, [0, Math.sin(a) * e * 0.6, Math.cos(a) * e]), r * 0.3, col, 3);
  }
  b.layer('main');
}
// A flat ellipse in the horizontal plane (mirage echoes, haloes).
function disc(bld, c, rx, rz, col, seg = 16, y = 0) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    tri(bld, add(c, [0, y, 0]), add(c, [Math.cos(a0) * rx, y, Math.sin(a0) * rz]), add(c, [Math.cos(a1) * rx, y, Math.sin(a1) * rz]), col);
  }
}
// Long veils trailing from point p (on the tail builder they sway with the tail): n ribbons fanning back.
function veils(bld, p, n, len, w, cols, spread = 0.6) {
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : i / (n - 1) - 0.5, dy = f * spread * len, dx = Math.sin(i * 2.1) * len * 0.06, pts = [];
    for (let q = 0; q <= 6; q++) { const k = q / 6; pts.push(add(p, [dx * k + Math.sin(k * 5 + i) * len * 0.04 * k, dy * k + Math.sin(k * 4 + i) * len * 0.03 * k, -len * k])); }
    ribbon(bld, pts, [1, 0, 0], (k) => w * (1 - k * 0.85), (q) => cols[(i + q) % cols.length]);
    ribbon(bld, pts, [0, 1, 0], (k) => w * 0.6 * (1 - k * 0.85), (q) => cols[(i + q + 1) % cols.length]);
  }
}

// 1 · Golden Wishfish: a glass bream with a small sun for a heart, a crown of light and
// golden veils trailing from its tail.
function mythWishfish(K) {
  buildFinfish(K);
  K.ghost = true;
  const E = extent(K), gold = 0xffc928, ember = K.P.C ?? 0xff7a1a;
  spineGlow(K, centreLine(K, 8, 0.12, 0.88), E.L * 0.012, gold);
  heartGlow(K, add(E.c, [0, E.H * 0.05, E.L * 0.1]), E.L * 0.05, ember, 8);
  K.t.layer('glow'); // long golden veils from the tail
  veils(K.t, [E.c[0], E.c[1], E.lo[2] + E.L * 0.06], 5, E.L * 0.55, E.L * 0.012, [gold, ember, 0xfff4b8], 0.9);
  K.t.layer('main');
  K.b.layer('glow'); // a crown of light on the head
  for (let i = 0; i < 5; i++) { const p = [E.c[0] + (i - 2) * E.W * 0.08, E.hi[1] - E.H * 0.18, E.hi[2] - E.L * (0.2 + Math.abs(i - 2) * 0.04)]; spike(K.b, p, add(p, [(i - 2) * E.W * 0.06, E.H * (0.32 - Math.abs(i - 2) * 0.06), -E.L * 0.08]), E.L * 0.012, ember, 4, 0xfff4b8); }
  K.b.layer('main');
  K.anim = { ...K.anim, freq: 2.2, amp: 0.25 };
}

// 2 · Mirage Flounder: a flatfish made of heat-haze with a wide frill of haze, eyes on
// stalks, and rings of light rippling across the sand-coloured glass.
function mythMirage(K) {
  buildFlat(K);
  K.ghost = true;
  const E = extent(K), sand = K.P.B, glow = K.P.C ?? 0x9af0ff, b = K.b;
  b.layer('glow');
  for (let k = 1; k <= 3; k++) {
    const rx = E.W * 0.13 * k, rz = E.L * 0.12 * k, y = E.c[1] + E.H * 0.18, seg = 18;
    for (let i = 0; i < seg; i += 2) { const a0 = (i / seg) * TAU, a1 = ((i + 1.2) / seg) * TAU; ribbon(b, [[E.c[0] + Math.cos(a0) * rx, y, E.c[2] + Math.sin(a0) * rz], [E.c[0] + Math.cos(a1) * rx, y, E.c[2] + Math.sin(a1) * rz]], [0, 1, 0], () => 0.004, () => (k === 2 ? glow : mixHex(sand, 0xffffff, 0.5))); }
  }
  for (const s of [1, -1]) { // eyes up on stalks
    const base = [E.c[0] + s * E.W * 0.08, E.hi[1] - E.H * 0.2, E.hi[2] - E.L * 0.18], top = add(base, [s * 0.01, E.L * 0.09, 0.01]);
    tube(b, [base, top], [0.008, 0.005], mixHex(glow, 0xffffff, 0.3), { angs: [0, 90, 180] });
    ball(b, top, E.L * 0.022, 0xffffff, { bot: glow, seg: 8, rings: 4 });
  }
  b.layer('main');
  b.layer('ghost'); // a wide frill of haze round the whole disc
  disc(b, E.c, E.W * 0.68, E.L * 0.58, mixHex(sand, glow, 0.35), 22);
  b.layer('main');
}

// 3 · Prism Seadragon: a glass seadragon whose leafy fronds are prisms of coloured light.
function mythPrism(K) {
  buildHorse(K);
  K.ghost = true;
  const E = extent(K), rainbow = [0xff5a5a, 0xffa94a, 0xfff07a, 0x6aff9a, 0x5ac8ff, 0x9a7aff, 0xff7ae0];
  const line = centreLine(K, 9, 0.05, 0.95);
  K.b.layer('glow');
  line.forEach((p, i) => ball(K.b, p, E.L * 0.022, rainbow[i % rainbow.length], { seg: 6, rings: 3 }));
  K.b.layer('main');
  K.b.layer('glow'); // prism fronds growing out of the body
  line.forEach((q, i) => { for (const sd of [1, -1]) { if ((i + (sd > 0 ? 0 : 1)) % 2) continue; const d = norm([sd * 0.8, Math.sin(i * 1.9) * 0.7, -0.3]); spike(K.b, q, mad(q, d, E.L * (0.16 + 0.06 * hash1(i, K.seed))), E.L * 0.02, rainbow[i % rainbow.length], 3, 0xffffff); } });
  K.b.layer('main');
}

// 4 · Old Mossback: so old a forest grows on its back. Little trees and stones on top,
// lit roots trailing from its belly.
function mythMossback(K) {
  buildLevi(K);
  const E = extent(K), b = K.b, moss = 0x4f7a3a, bark = 0x5a4430, stone = 0x8a8a7a, root = K.P.C ?? 0x7affc0;
  const tree = (bld, p, h) => {
    tube(bld, [p, add(p, [0, h * 0.4, 0])], [h * 0.06, h * 0.04], bark, { angs: [0, 90, 180] });
    spike(bld, add(p, [0, h * 0.25, 0]), add(p, [0, h * 1.1, 0]), h * 0.28, moss, 5, mixHex(moss, 0xdff0a0, 0.3));
  };
  const top = (u) => { // a point on the back, u from nose (0) to tail (1)
    const line = centreLine(K, 12, 0, 1), q = line[Math.min(line.length - 1, Math.round(u * (line.length - 1)))];
    return [q[0], q[1] + (E.hi[1] - q[1]) * 0.75, q[2]];
  };
  for (let i = 0; i < 9; i++) { const u = 0.25 + i * 0.055, p = add(top(u), [(hash1(i, K.seed) - 0.5) * E.W * 0.25, 0, 0]); tree(K.at(u), p, E.L * (0.05 + 0.04 * hash1(i + 9, K.seed))); }
  for (let i = 0; i < 5; i++) ball(b, add(top(0.3 + i * 0.09), [(i % 2 ? 1 : -1) * E.W * 0.12, 0, 0]), E.L * 0.018, stone, { seg: 5, rings: 3 });
  b.layer('glow');
  const line = centreLine(K, 8, 0.15, 0.7);
  line.forEach((q, i) => { const p = [q[0] + (i % 2 ? 1 : -1) * E.W * 0.1, E.lo[1] + E.H * 0.25, q[2]], l = E.H * (0.4 + 0.3 * hash1(i + 3, K.seed)); tube(b, [p, add(p, [0.01, -l * 0.5, -0.02]), add(p, [-0.01, -l, -0.05])], [0.006, 0.004, 0.0015], root, { smooth: true, segs: 5, angs: [0, 90, 180] }); });
  b.layer('main');

}

// 5 · Sunforged Marlin: a body of dark glass round a forge; the bill white-hot, flames
// streaming off its tail.
function mythSunforged(K) {
  buildBill(K);
  K.ghost = true;
  const E = extent(K), hot = 0xfff0b0, fire = K.P.C ?? 0xff7a1a, b = K.b;
  const line = centreLine(K, 10, 0.18, 0.9);
  spineGlow(K, line, E.L * 0.011, fire, { ribs: E.H * 0.35, every: 2 });
  heartGlow(K, line[1], E.L * 0.035, fire, 6, hot);
  b.layer('glow'); // the bill, white-hot
  const nose = [E.c[0], line[0][1] + E.H * 0.02, E.hi[2]], root = add(line[0], [0, 0, E.L * 0.05]);
  spike(b, root, nose, E.L * 0.016, fire, 5, hot);
  b.layer('main');
  K.t.layer('glow'); // flames streaming off the tail
  veils(K.t, [E.c[0], line[line.length - 1][1], E.lo[2] + E.L * 0.1], 4, E.L * 0.3, E.L * 0.01, [fire, hot], 0.7);
  K.t.layer('main');
}

// 6 · Thunderhead Leviathan: a whale of storm-cloud glass with lightning caught inside.
function mythThunderhead(K) {
  buildLevi(K);
  K.ghost = true;
  const E = extent(K), bolt = K.P.C ?? 0x9ae8ff, b = K.b, line = centreLine(K, 10, 0.12, 0.92);
  heartGlow(K, line[3], E.L * 0.04, bolt, 6, 0xffffff);
  b.layer('glow');
  for (let k = 0; k < 4; k++) { // forks of lightning along the body
    const i0 = 1 + k * 2, a = line[i0], c = line[Math.min(line.length - 1, i0 + 2)], pts = [];
    for (let q = 0; q <= 5; q++) { const m = mix3(a, c, q / 5); pts.push(add(m, [(q % 2 ? 1 : -1) * E.W * 0.045, (hash1(q + k * 7, K.seed) - 0.5) * E.H * 0.18, 0])); }
    for (let q = 0; q < pts.length - 1; q++) tube(b, [pts[q], pts[q + 1]], [E.L * 0.005, E.L * 0.004], q % 2 ? bolt : 0xffffff, { angs: [0, 90, 180] });
  }
  b.layer('main');

}

// 7 · Frostfang the White Jaw: a serpent of clear ice with its skeleton lit blue inside
// and a crest of ice along its back.
function mythFrostfang(K) {
  buildSerpent(K);
  K.ghost = true;
  const E = extent(K), ice = K.P.C ?? 0x9ae8ff, line = centreLine(K, 14, 0.04, 0.96);
  spineGlow(K, line, E.L * 0.006, ice, { ribs: E.H * 0.3, every: 1 });
  heartGlow(K, line[2], E.L * 0.02, ice, 0, 0xffffff);
  K.b.layer('glow'); // a crest of ice along the back
  line.forEach((q, i) => { if (i % 2) return; const p = add(q, [0, E.H * 0.08, 0]), bb = K.at(i / (line.length - 1)); bb.layer('glow'); spike(bb, p, add(p, [0, E.H * (0.4 - 0.25 * i / line.length), -E.L * 0.02]), E.L * 0.008, ice, 3, mixHex(ice, 0xffffff, 0.6)); bb.layer('main'); });
  K.b.layer('main');
}

// 8 · The Drowned Star: not a fish at all. A glass sphere with a star burning in it, five
// arms, and five eyes looking every way at once.
function mythStar(K) {
  const { P, b } = K, R = 0.17, deep = P.A, star = 0xfff4b8, ray = P.C ?? 0x7ad9ff;
  b.layer('ghost');
  ball(b, [0, 0, 0], R, mixHex(deep, 0xbfe8ff, 0.25), { bot: deep, seg: 14, rings: 9 });
  for (let i = 0; i < 5; i++) { // five arms grown out of the sphere: the shadow is a star
    const a = (i / 5) * TAU, d = [Math.sin(a), 0, Math.cos(a)], p0 = mad([0, 0, 0], d, R * 0.7), p1 = mad([0, 0, 0], d, 0.5);
    tube(b, [p0, mix3(p0, p1, 0.45), p1], [0.085, 0.05, 0.004], (u) => mixHex(deep, ray, u * 0.6), { smooth: true, segs: 6, angs: [0, 45, 90, 135, 180] });
  }
  b.layer('glow');
  heartGlow(K, [0, 0, 0], R * 0.38, ray, 10, star);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + TAU / 10, n = norm([Math.sin(a), 0.75, Math.cos(a)]);
    eyeAt(K, b, mad([0, 0, 0], n, R * 0.98), n, 0.028, { glow: true, glowCol: star });
    const tip = mad([0, 0, 0], [Math.sin(a - TAU / 10), 0, Math.cos(a - TAU / 10)], 0.5);
    ball(b, tip, 0.018, star, { bot: ray, seg: 6, rings: 3 });
  }
  b.layer('main');
  K.mouth = [0, 0, R];
  K.anim = { amp: 0, yaw: 0.02, freq: 1.2, pulse: 0.04 };
}

// 9 · The Maw Beneath: a mouth with a body behind it. A ring of bone spires round a red
// throat, eyes round the rim and down its flanks, and a long dark glass gut with lit ribs.
function mythMaw(K) {
  const { P, b, t } = K, Lb = 0.86, bone = 0xe8dcc0, throat = P.B, eye = P.C ?? 0x9a4aff;
  const r = curve([[0, 0.2], [0.08, 0.215], [0.2, 0.17], [0.45, 0.13], [0.7, 0.08], [0.9, 0.035], [1, 0.012]]);
  const body = new Body({
    path: (u) => [Math.sin(u * 2.4) * 0.03, -u * 0.05, -u * Lb], us: linspace(0, 1, 18), r, angs: [0, 30, 60, 90, 120, 150, 180],
    col: (u, a) => mixHex(mixHex(P.A, 0x2a1a3a, 0.4), P.A, smoothstep(0.1, 0.6, a)),
  });
  b.layer('ghost'); body.emitS(b, 0, 17); b.layer('main');
  const mouth = body.rings[0], n = 16;
  b.layer('glow'); // the throat
  for (let k = 0; k < body.n; k++) tri(b, mouth.pts[k], mouth.pts[(k + 1) % body.n], add(mouth.c, [0, 0, -0.12]), k % 2 ? throat : shade(throat, 0.6));
  for (let i = 2; i < 16; i += 2) { const R0 = body.rings[i]; for (const s of [1, -1]) tube(b, [R0.c, add(R0.c, [s * r(R0.u) * 0.7, r(R0.u) * 0.4, 0]), add(R0.c, [s * r(R0.u) * 0.85, -r(R0.u) * 0.5, 0])], [0.004, 0.003, 0.0015], throat, { smooth: true, segs: 4, angs: [0, 90, 180] }); }
  b.layer('main');
  for (let i = 0; i < n; i++) { // spires round the rim, leaning in
    const a = (i / n) * TAU, rim = add(mouth.c, [Math.cos(a) * 0.205, Math.sin(a) * 0.205, 0]), inward = [-Math.cos(a) * 0.4, -Math.sin(a) * 0.4, 1];
    spike(b, rim, mad(rim, norm(inward), 0.09 + (i % 2) * 0.05), 0.016, shade(bone, 0.7), 4, bone);
    if (i % 2 === 0) eyeAt(K, b, add(mouth.c, [Math.cos(a + 0.2) * 0.23, Math.sin(a + 0.2) * 0.23, -0.04]), [Math.cos(a), Math.sin(a), 0.6], 0.018, { glow: true, glowCol: eye });
  }
  for (let i = 0; i < 6; i++) for (const sd of [1, -1]) { const u = 0.18 + i * 0.09; eyeAt(K, b, body.pt(u, 0.32 + (i % 2) * 0.12, sd, 0.002), body.nrm(u, 0.4, sd), 0.022 - i * 0.002, { glow: true, glowCol: eye }); } // eyes down its flanks
  K.setPivot(body.rings[12].c);
  K.mouth = mouth.c;
  K.anim = { amp: 0, yaw: 0.03, freq: 0.8, pulse: 0.03 };
}

const MYTHIC = {
  golden_wishfish: mythWishfish, mirage_flounder: mythMirage, prism_seadragon: mythPrism, old_mossback: mythMossback,
  sunforged_marlin: mythSunforged, thunderhead_leviathan: mythThunderhead, frostfang_the_white_jaw: mythFrostfang,
  the_drowned_star: mythStar, the_maw_beneath: mythMaw,
};

const ARCH = {
  fish: buildFinfish, slim: buildFinfish, deep: buildFinfish,
  shark: buildShark, bill: buildBill, puffer: buildPuffer, angler: buildAngler, flat: buildFlat, ray: buildRay, eel: buildEel,
  squid: buildSquid, octo: buildOcto, kraken: buildKraken, crab: buildCrab, shrimp: buildShrimp,
  jelly: buildJelly, horse: buildHorse, shell: buildShell, serpent: buildSerpent, levi: buildLevi,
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
  if (K.ghost) for (const part of [body, tail]) for (const m of part.children) if (m.name === 'main') { m.material = MAT.ghost; m.castShadow = m.receiveShadow = false; }
  group.userData = {
    id: sp.id, length: 1, height: size.y * s, width: size.x * s, depth: size.z * s,
    mouth: new THREE.Vector3(...K.mouth).applyMatrix4(K.base).sub(c).multiplyScalar(s),
    tailPivot: tail.position.clone(),
    anim: { amp: 0.4, yaw: 0.06, freq: 5, phase: (K.seed % 628) / 100, pulse: 0, ...K.anim },
  };
  return group;
}

export function buildFish(sp) {
  let K = makeKit(sp);
  try {
    (MYTHIC[sp.id] ?? ARCH[sp.shape] ?? buildFinfish)(K);
  } catch (e) {
    console.error('fishmodel: failed to build', sp.id, e);
    K = makeKit({ ...sp, shape: 'fish', pattern: 'plain' });
    buildFinfish(K);
  }
  return finish(K);
}

// ---------------------------------------------------------------------------
// Under-water silhouettes are traced from the real model: its triangles are
// rasterised top-down into a small grid, the outline is followed and simplified,
// and the loops are triangulated. So every species' shadow has its own pectoral
// fins, wing tips, S-curve or spread of tentacles. Two cheats for readability:
// tail fins are laid flat (a vertical fin would be a line from above) and
// seahorses / spiral shells are shown in profile.
const SHADOWS = new Map();
const SHADOW_FLAT = new Set(['fish', 'slim', 'deep', 'shark', 'bill', 'puffer', 'angler']);
const SHADOW_WIDE = { deep: 1.7, fish: 1.15, slim: 1.2, bill: 1.2, angler: 1.1 };

function shadowGeometry(sp) {
  const model = buildFish(sp);
  const roll = sp.shape === 'horse' || (sp.shape === 'shell' && /nautilus|snail/.test(shellForm(sp)));
  const wide = SHADOW_WIDE[sp.shape] ?? 1;
  const tris = []; // flat list of [x, z] triples
  const body = model.getObjectByName('body'), tail = model.getObjectByName('tail'), tp = tail.position;
  const take = (mesh, ox, oy, oz) => {
    const a = mesh.geometry.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) tris.push([(roll ? a[i + 1] + oy : (a[i] + ox) * wide), a[i + 2] + oz]);
  };
  for (const m of body.children) take(m, 0, 0, 0);
  for (const m of tail.children) take(m, tp.x, tp.y, tp.z);
  if (SHADOW_FLAT.has(sp.shape)) { // lay the tail group on its side as well, so the tail fin shows
    for (const m of tail.children) { const a = m.geometry.attributes.position.array; for (let i = 0; i < a.length; i += 3) tris.push([a[i + 1] * 0.8, a[i + 2] + tp.z]); }
  }
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of tris) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const N = sp.shape === 'serpent' || sp.shape === 'kraken' || sp.shape === 'levi' ? 56 : 40;
  const cell = Math.max(x1 - x0, z1 - z0) / N, pad = 2;
  const W = Math.ceil((x1 - x0) / cell) + pad * 2 + 1, H = Math.ceil((z1 - z0) / cell) + pad * 2 + 1;
  const invCell = 1 / cell;
  const grid = new Uint8Array(W * H);
  const set = (i, j) => { if (i >= 0 && j >= 0 && i < W && j < H) grid[j * W + i] = 1; };
  const drawEdge = (px, py, qx, qy) => {
    const n = Math.ceil(Math.max(Math.abs(qx - px), Math.abs(qy - py)) * 2) + 1;
    const inv = 1 / n;
    for (let q = 0; q <= n; q++) {
      const f = q * inv;
      set(((px + (qx - px) * f) | 0), ((py + (qy - py) * f) | 0));
    }
  };
  for (let k = 0; k < tris.length; k += 3) {
    const ax = (tris[k][0] - x0) * invCell + pad, ay = (tris[k][1] - z0) * invCell + pad;
    const bx = (tris[k + 1][0] - x0) * invCell + pad, by = (tris[k + 1][1] - z0) * invCell + pad;
    const cx = (tris[k + 2][0] - x0) * invCell + pad, cy = (tris[k + 2][1] - z0) * invCell + pad;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) > 0.02) { // interior: cell centres inside the triangle
      const invA = 1 / area;
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), i1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
      const j0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), j1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let j = j0; j <= j1; j++) {
        const py = j + 0.5, row = j * W;
        for (let i = i0; i <= i1; i++) {
          const px = i + 0.5;
          const w0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * invA;
          if (w0 < -0.01) continue;
          const w1 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * invA;
          if (w1 < -0.01) continue;
          const w2 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * invA;
          if (w2 >= -0.01) grid[row + i] = 1;
        }
      }
    }
    // edges, so that thin legs and feelers survive
    drawEdge(ax, ay, bx, by);
    drawEdge(bx, by, cx, cy);
    drawEdge(cx, cy, ax, ay);
  }
  // fill holes: everything not reachable from the border is solid (flat Int32Array queue, zero allocs)
  const out = new Uint8Array(W * H), stack = new Int32Array(W * H);
  let sp_ = 0;
  out[0] = 1; stack[sp_++] = 0;
  while (sp_ > 0) {
    const c = stack[--sp_], i = c % W, j = (c / W) | 0;
    if (i + 1 < W) { const nc = c + 1; if (!out[nc] && !grid[nc]) { out[nc] = 1; stack[sp_++] = nc; } }
    if (i > 0)     { const nc = c - 1; if (!out[nc] && !grid[nc]) { out[nc] = 1; stack[sp_++] = nc; } }
    if (j + 1 < H) { const nc = c + W; if (!out[nc] && !grid[nc]) { out[nc] = 1; stack[sp_++] = nc; } }
    if (j > 0)     { const nc = c - W; if (!out[nc] && !grid[nc]) { out[nc] = 1; stack[sp_++] = nc; } }
  }
  const solid = (i, j) => i >= 0 && j >= 0 && i < W && j < H && !out[j * W + i];
  // boundary edges with the solid on their left, keyed by start corner
  const V = W + 1, edges = new Map();
  const addE = (i, j, i2, j2) => { const k = j * V + i; (edges.get(k) ?? edges.set(k, []).get(k)).push([i2, j2]); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!solid(i, j)) continue;
    if (!solid(i, j - 1)) addE(i, j, i + 1, j);
    if (!solid(i + 1, j)) addE(i + 1, j, i + 1, j + 1);
    if (!solid(i, j + 1)) addE(i + 1, j + 1, i, j + 1);
    if (!solid(i - 1, j)) addE(i, j + 1, i, j);
  }
  const loops = [];
  for (const [k0, list0] of edges) {
    while (list0.length) {
      const loop = [];
      let i = k0 % V, j = (k0 / V) | 0, di = 0, dj = 0;
      for (let guard = 0; guard < 50000; guard++) {
        const list = edges.get(j * V + i);
        if (!list || !list.length) break;
        let pick = 0;
        if (list.length > 1) { // at a pinch point keep turning left
          let best = -2;
          list.forEach(([i2, j2], q) => { const cr = di * (j2 - j) - dj * (i2 - i); if (cr > best) { best = cr; pick = q; } });
        }
        const [i2, j2] = list.splice(pick, 1)[0];
        loop.push([i, j]);
        di = i2 - i; dj = j2 - j; i = i2; j = j2;
        if (j * V + i === k0) break;
      }
      if (loop.length >= 6) loops.push(loop);
    }
  }
  // Douglas-Peucker on each closed loop
  const simplify = (pts, tol) => {
    const keep = new Uint8Array(pts.length), n = pts.length;
    let far = 0, fd = -1;
    for (let q = 1; q < n; q++) { const d = Math.hypot(pts[q][0] - pts[0][0], pts[q][1] - pts[0][1]); if (d > fd) { fd = d; far = q; } }
    keep[0] = keep[far] = 1;
    const rec = (a, b) => { // points strictly between a and b (indices modulo n, b after a)
      let worst = -1, wd = tol;
      const A = pts[a % n], B = pts[b % n], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
      for (let q = a + 1; q < b; q++) { const Pq = pts[q % n], d = Math.abs((Pq[0] - A[0]) * dy - (Pq[1] - A[1]) * dx) / L; if (d > wd) { wd = d; worst = q; } }
      if (worst >= 0) { keep[worst % n] = 1; rec(a, worst); rec(worst, b); }
    };
    rec(0, far); rec(far, n);
    return pts.filter((_, q) => keep[q]);
  };
  const shapes = [];
  let area = 0;
  for (const loop of loops) {
    const sm = simplify(loop, 0.55);
    if (sm.length < 3) continue;
    let ar = 0;
    for (let q = 0; q < sm.length; q++) { const a = sm[q], c = sm[(q + 1) % sm.length]; ar += a[0] * c[1] - c[0] * a[1]; }
    if (Math.abs(ar) < 3) continue; // specks
    area += Math.abs(ar);
    const sh = new THREE.Shape();
    sm.forEach(([i, j], q) => { const x = (i - pad) * cell + x0, z = (j - pad) * cell + z0; if (q) sh.lineTo(x, z); else sh.moveTo(x, z); });
    sh.closePath();
    shapes.push(sh);
  }
  let g;
  if (shapes.length && area > 0) g = new THREE.ShapeGeometry(shapes);
  else { g = new THREE.CircleGeometry(0.4, 8); g.scale(0.4, 1, 1); } // should not happen; a plain blob
  g.rotateX(PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox, c = bb.getCenter(new THREE.Vector3()), k = 1 / Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  g.translate(-c.x, 0, -c.z); g.scale(k, 1, k);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.computeBoundingSphere();
  model.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  return g;
}

// Flat top-down silhouette (y = 0 plane, nose +Z, length 1). The geometry is cached
// per species and shared between meshes.
export function buildFishShadow(sp) {
  let g = SHADOWS.get(sp.id);
  if (!g) SHADOWS.set(sp.id, (g = shadowGeometry(sp)));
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
