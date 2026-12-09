// The catch you can see on board. Fish lie in the bucket, the baskets and the
// crates, on the bottom boards of the small boats, and in the open fish hatch
// of the bigger ones. The heap grows with the share of the hold that is used,
// and the fish on top are the species you actually caught.
//
// The whole heap is one mesh, rebuilt only when the hold changes.
import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { buildFish, fishLength } from './fishmodel.js';
import { FISH_BY_ID } from '../data/fish.js';
import { clamp, lerp, makeRng, mixHex, shade } from '../util.js';

const MAX_REAL = 26;          // full fish models in one heap; the rest are simple fish shapes
const CACHE_MAX = 48;

// Shapes that lie on their side when landed. The others (flatfish, rays,
// crabs, shells, squid ...) already show their best side from above.
const SIDE = new Set(['fish', 'slim', 'deep', 'eel', 'shark', 'bill', 'angler', 'horse', 'shrimp', 'puffer', 'serpent', 'levi']);
const CACHE = new Map();

// One species as flat arrays: length 1 along Z, resting on y = 0.
function lying(sp) {
  let g = CACHE.get(sp.id);
  if (g) { CACHE.delete(sp.id); CACHE.set(sp.id, g); return g; }
  const model = buildFish(sp), side = SIDE.has(sp.shape);
  const P = [], C = [], S = [], N = [];
  const take = (mesh, ox, oy, oz) => {
    if (mesh.name !== 'main') return;
    const a = mesh.geometry.attributes, p = a.position.array, n = a.normal.array, c = a.color.array, s = a.surf?.array;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] + ox, y = p[i + 1] + oy, z = p[i + 2] + oz;
      if (side) { P.push(y, -x, z); N.push(n[i + 1], -n[i], n[i + 2]); } else { P.push(x, y, z); N.push(n[i], n[i + 1], n[i + 2]); }
      C.push(c[i], c[i + 1], c[i + 2]);
    }
    for (let i = 0, k = p.length / 3; i < k; i++) { if (s) S.push(s[i * 4], s[i * 4 + 1], s[i * 4 + 2], s[i * 4 + 3]); else S.push(0, 0, 0, 1); }
  };
  const body = model.getObjectByName('body'), tail = model.getObjectByName('tail');
  for (const m of body.children) take(m, 0, 0, 0);
  for (const m of tail.children) take(m, tail.position.x, tail.position.y, tail.position.z);
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < P.length; i += 3) { y0 = Math.min(y0, P[i]); y1 = Math.max(y1, P[i]); }
  for (let i = 1; i < P.length; i += 3) P[i] -= y0;
  model.traverse((o) => o.geometry?.dispose());
  g = { p: new Float32Array(P), c: new Float32Array(C), s: new Float32Array(S), n: new Float32Array(N), h: y1 - y0 };
  CACHE.set(sp.id, g);
  if (CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
  return g;
}

// Where fish can lie on this boat. `share` is how much of the hold a bed stands for.
function bedsFor(model, lvl) {
  const lay = model.lay, p = lay.holdPos, beds = [];
  if (lvl === 0) for (const q of [p, lay.bucket2]) { if (q) beds.push({ x: q.x, z: q.z, y: p.y + 0.2, w: 0.32, l: 0.32, cell: 0.16, T: 0.26, len: 0.34, real: 1, round: true, share: 1, f1: 0.6 }); }
  else if (lvl === 1) for (const [dx, dz] of [[0, 0], [0.1, 0.55]]) beds.push({ x: p.x + dx, z: p.z + dz, y: p.y + 0.2, w: 0.44, l: 0.44, cell: 0.2, T: 0.28, len: 0.36, real: 1, round: true, share: 1, f1: 0.6 });
  else if (lvl === 2) beds.push({ x: p.x, z: p.z + 0.3, y: p.y + 0.8, w: 0.44, l: 0.44, cell: 0.2, T: 0.3, len: 0.38, real: 1, share: 1.5, f1: 0.6 });
  const h = lay.hatch, fl = lay.floor;
  if (h) {
    const m = Math.min(h.w, h.l), cell = clamp(m / 6.2, 0.17, 0.55);   // closer together than they are long: a heap, not a display
    beds.push({ hatch: true, x: h.x, z: h.z, y: h.y + 0.03, w: h.w - 0.22, l: h.l - 0.22, cell, T: 0.16 + clamp(0.2 * m, 0.22, 0.7), len: cell * 2.3, real: 0.5, share: 12, f1: 0.3 });
  } else if (fl) {
    for (const f of fl) beds.push({ y: lay.holdPos.y + 0.02, cell: 0.26, T: 0.12, len: 0.48, real: 1, share: 2, f1: 0.85, flat: true, ...f });
  }
  return beds;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

export class CatchPile {
  constructor(model, holdLevel = 0) {
    this.model = model;
    this.beds = bedsFor(model, holdLevel);
    this.total = this.beds.reduce((a, b) => a + b.share, 0);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), MAT.main);
    this.mesh.name = 'catch'; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.visible = false;
    model.group.add(this.mesh);
    this.sig = null;
  }

  // hold: [{ id, kg, units }], cap: units the hold takes
  update(hold, cap) {
    let used = 0;
    for (const h of hold) used += h.units;
    const sig = hold.length + ':' + used.toFixed(2) + ':' + (hold.length ? hold[hold.length - 1].id : '') + ':' + cap;
    if (sig === this.sig) return;
    this.sig = sig;
    this._rebuild(hold, clamp(used / Math.max(1, cap), 0, 1));
  }

  _rebuild(hold, fill) {
    const cover = this.model.parts.hatchCover;
    this.mesh.geometry.dispose();
    if (!hold.length || !this.beds.length) { this.mesh.visible = false; this.mesh.geometry = new THREE.BufferGeometry(); if (cover) cover.visible = true; return; }
    const b = new Builder(), X = { p: [], c: [], s: [], n: [] }, st = { real: 0 };
    let start = 0, hatchOpen = false;
    this.beds.forEach((bed, i) => {
      let f = clamp((fill * this.total - start) / bed.share, 0, 1);
      start += bed.share;
      if (i === 0 && f <= 0) f = 0.001;                      // one fish is always one fish to look at
      if (f <= 0) return;
      if (bed.hatch) hatchOpen = true;
      this._lay(b, X, bed, f, hold, i, st);
    });
    if (cover) cover.visible = !hatchOpen;
    const base = b.layers.main.p.length ? b.geometry('main') : null;
    const cat = (name, size, own) => {
      const a = base ? base.attributes[name].array : null, n = (a ? a.length : 0) + own.length;
      const out = new Float32Array(n);
      if (a) out.set(a, 0);
      out.set(own, a ? a.length : 0);
      return new THREE.Float32BufferAttribute(out, size);
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', cat('position', 3, X.p));
    g.setAttribute('color', cat('color', 3, X.c));
    g.setAttribute('surf', cat('surf', 4, X.s));
    g.setAttribute('normal', cat('normal', 3, X.n));
    g.computeBoundingSphere();
    base?.dispose();
    this.mesh.geometry = g;
    this.mesh.visible = true;
  }

  // Fill one bed. Up to f1 the fish come one by one on the bottom; after that
  // every place is taken and the heap rises, highest in the middle.
  _lay(b, X, bed, f, hold, seed, st) {
    const { x, z, w, l, y, cell, T, len } = bed, f1 = bed.f1 ?? 0.3;
    const nx = Math.max(1, Math.round(w / cell)), nz = Math.max(1, Math.round(l / cell));
    const rng = makeRng(977 + seed * 131 + nx * 7 + nz);
    const cells = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const u = ((i + 0.5) / nx) * 2 - 1, v = ((j + 0.5) / nz) * 2 - 1;      // cell centres, -1..1 across the bed
      if (bed.round && u * u + v * v > 0.9) continue;
      cells.push({ u, v, k: rng(), yaw: rng() * Math.PI * 2, jx: rng() - 0.5, jz: rng() - 0.5, tilt: rng() - 0.5, roll: rng() - 0.5, sz: rng() });
    }
    cells.sort((a, c) => a.k - c.k);                         // a fixed, scattered order
    const N = cells.length;
    if (!N) return;
    const shown = f >= f1 ? N : Math.max(1, Math.round((f / f1) * N));
    const rise = f >= f1 ? (f - f1) / (1 - f1) : 0;
    const dome = (u, v) => 1 - 0.5 * Math.max(u * u, v * v);
    const palette = (i) => FISH_BY_ID[hold[Math.floor(((i + 0.5) / shown) * hold.length) % hold.length].id];
    // what the heap rests on once it is deeper than one fish
    if (rise > 0.04 && !bed.flat) {
      const sp = palette(0), col = shade(mixHex(sp?.colA ?? 0x9fb5c4, 0x8f9ea8, 0.7), 0.68);
      for (let i = 0; i < 3; i++) {
        const k = 1 - 0.22 * i, hgt = rise * T * dome(Math.min(1, k + 0.02), 0) - len * 0.05;
        if (hgt > 0.02) { if (bed.round) b.cyl(x, y, z, w * 0.5 * k, w * 0.5 * k, hgt, col, 7); else b.box(x, y, z, w * k, hgt, l * k, col); }
      }
    }
    const every = Math.max(1, Math.round(1 / (bed.real ?? 0.5)));
    for (let j = 0; j < shown; j++) {
      const c = cells[j], sp = palette(j);
      if (!sp) continue;
      const px = x + c.u * w * 0.5 + c.jx * cell * 0.4, pz = z + c.v * l * 0.5 + c.jz * cell * 0.4;
      const py = y + rise * T * dome(c.u, c.v);
      if (j % every === 0 && st.real < MAX_REAL) {
        st.real++;
        const it = hold[Math.floor(((j + 0.5) / shown) * hold.length) % hold.length];
        const g = lying(sp), k = len * clamp(0.95 + 0.35 * Math.log10(Math.max(0.05, fishLength(sp, it.kg)) / 0.35), 0.72, 1.4) * lerp(0.92, 1.08, c.sz);
        _e.set(c.tilt * 0.3, c.yaw, c.roll * 0.3, 'YXZ');
        _m.compose(_v.set(px, py, pz), _q.setFromEuler(_e), _s.set(k, k, k));
        const e = _m.elements, p = g.p, n = g.n;
        for (let i = 0; i < p.length; i += 3) {
          const ax = p[i], ay = p[i + 1], az = p[i + 2];
          X.p.push(e[0] * ax + e[4] * ay + e[8] * az + e[12], e[1] * ax + e[5] * ay + e[9] * az + e[13], e[2] * ax + e[6] * ay + e[10] * az + e[14]);
          const bx = n[i], by = n[i + 1], bz = n[i + 2];
          X.n.push((e[0] * bx + e[4] * by + e[8] * bz) / k, (e[1] * bx + e[5] * by + e[9] * bz) / k, (e[2] * bx + e[6] * by + e[10] * bz) / k);
        }
        for (let i = 0; i < g.c.length; i++) X.c.push(g.c[i]);
        for (let i = 0; i < g.s.length; i++) X.s.push(g.s[i]);
      } else {
        // a plain fish shape in the colours of the species
        const L = len * lerp(0.8, 1.05, c.sz), rx = L * 0.13, ry = L * 0.085, rz = L * 0.4;
        const col = shade(sp.colA, lerp(0.85, 1.05, c.k));
        b.push().move(px, py + ry, pz).rotY(c.yaw).rotX(c.tilt * 0.25);
        b.sphere(0, 0, 0, rx, col, 5, ry, rz, { botColor: sp.colB ?? col });
        b.box(0, -ry * 0.5, -rz * 1.25, rx * 1.7, ry * 0.6, rz * 0.32, shade(col, 0.78));
        b.pop();
      }
    }
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.removeFromParent(); }
}
