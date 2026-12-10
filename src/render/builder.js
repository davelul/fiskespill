// Procedural low-poly model builder.
// Accumulates flat-shaded, vertex-coloured triangles into a few material layers
// so that a whole detailed model (a ship, a building) is one or two draw calls.

import * as THREE from 'three';
import { MAT } from './materials.js';

const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const TRI = [0, 1, 2], QUAD = [0, 1, 2, 0, 2, 3];
const _n = new THREE.Vector3(), _t = new THREE.Vector3(), _bt = new THREE.Vector3(), _e = new THREE.Vector3();
const _tm = new THREE.Matrix4(), _tq = new THREE.Quaternion(), _tu = new THREE.Vector3(0, 1, 0), _t1 = new THREE.Vector3(1, 1, 1);

// Surface types. Every face can carry one; the toon material paints a crisp
// procedural pattern for it (see SURF_GLSL in materials.js). Pattern
// coordinates are baked per face, in metres, so nothing ever swims.
export const SURF = {
  NONE: 0,
  WOOD: 1,      // one timber: grain runs along the longest edge of the face
  PLANK_H: 2,   // boards running along the wall / along local X on flat faces
  PLANK_V: 3,   // boards running up the wall / along local Z on flat faces
  TILE: 4,      // clay roof tiles
  BRICK: 5,
  STONE: 6,     // coursed ashlar blocks
  COBBLE: 7,    // rounded setts (ground)
  PLASTER: 8,
  GRASS: 9,     // (ground)
  SAND: 10,     // (ground)
  ROCK: 11,
  METAL: 12,    // riveted plates
  DIRT: 13,     // (ground)
  FLAG: 14,     // flagstones (ground)
  CLOTH: 15,
  LEAF: 16,     // foliage dabs
  SLATE: 17,    // slate / shingle roof
  MASON: 18,    // a single dressed stone: speckle and chips only
  HULL: 19,     // painted strakes
  THATCH: 20,
  SNOW: 21,     // (ground)
  SCALE: 22,    // fish scales
  PLATE: 23,    // clean riveted plates (no rust)
  ICE: 24,      // banded ice with cracks
  // Creature skins (fish models). These are only meant for faces emitted with
  // vtri/vquad: their pattern coordinates are given per vertex, and the fourth
  // surf component is the pattern strength (0..1) and not a scale. A strength
  // sent as -(1 + strength) marks a patch painted on top of the skin (a stripe,
  // a spot): the material draws it slightly nearer the camera.
  FSCALE: 25,   // overlapping fish scales; u along the body, v round it, both in scale rows
  FSKIN: 26,    // smooth wet skin with a faint mottle (sharks, eels, squid)
  FIN: 27,      // fin membrane: u root (0) .. edge (1), v counts the rays
  EYE: 28,      // an eye drawn on a disc: uv -1..1, strength = pupil size
  SHELL: 29,    // granulated carapace
  RIDGE: 30,    // fine growth lines, one per unit of u
};
// Ground types are mapped straight from world X/Z so they tile across faces.
const PLANAR = new Set([SURF.COBBLE, SURF.GRASS, SURF.SAND, SURF.DIRT, SURF.FLAG, SURF.SNOW]);
const LONG = new Set([SURF.WOOD]);

export class Builder {
  constructor() {
    this.layers = { main: { p: [], c: [], s: [], n: null } }; // n: explicit normals, only once vtri has used them
    this.cur = this.layers.main;
    this.m = new THREE.Matrix4();
    this.stack = [];
    this._pool = [];
    this.jit = 0.035; // per-face brightness jitter for a painted feel
    this._seed = 1;
    this.sid = 0;      // current surface type (SURF.*)
    this.sscale = 1;   // pattern scale: 2 = pattern twice as large
    this._winGroup = null; // optional [cx, cy, cz, minY, spanY] to unify multi-face window primitives
    this._tree = null;     // optional [cx, baseY, cz, height, seed] for cohesive, varied per-tree wind sway
  }

  layer(name) {
    if (!this.layers[name]) this.layers[name] = { p: [], c: [], s: [], n: null };
    this.cur = this.layers[name];
    return this;
  }

  // Group multiple faces emitted on the 'window' layer under one shared centroid & vertical gradient.
  withWindowGroup(cx, cy, cz, minY, maxY, fn) {
    const prev = this._winGroup;
    const c = _v.set(cx, cy, cz).applyMatrix4(this.m).clone();
    const p0 = _a.set(cx, minY, cz).applyMatrix4(this.m).y;
    const p1 = _b.set(cx, maxY, cz).applyMatrix4(this.m).y;
    const yLo = Math.min(p0, p1), ySpan = Math.max(Math.abs(p1 - p0), 0.05);
    this._winGroup = [c.x, c.y, c.z, yLo, ySpan];
    fn(this);
    this._winGroup = prev;
    return this;
  }

  // Tag foliage emitted inside fn with a shared tree trunk pivot & unique phase seed so each tree sways
  // cohesively and independently in the wind instead of vibrating uniformly.
  withTree(cx, baseY, cz, height, fn) {
    const prev = this._tree;
    _v.set(cx, baseY, cz).applyMatrix4(this.m);
    const tx = _v.x, ty = _v.y, tz = _v.z;
    const h = Math.abs(Math.sin(tx * 12.9898 + tz * 78.233 + ty * 3.17) * 43758.5453);
    const seed = 1 + (h - Math.floor(h)) * 63;
    this._tree = [tx, ty, tz, Math.max(height, 1), seed];
    fn(this);
    this._tree = prev;
    return this;
  }

  // Set the surface type for the faces that follow. b.surf(SURF.TILE) ... b.surf(0)
  surf(id = 0, scale = 1) { this.sid = id; this.sscale = scale; return this; }
  // Run fn with a surface type, then restore whatever was set before.
  with(id, fn, scale = 1) {
    const a = this.sid, b = this.sscale;
    this.sid = id; this.sscale = scale;
    fn(this);
    this.sid = a; this.sscale = b;
    return this;
  }

  // --- transform stack -------------------------------------------------
  push() { const m = this._pool.length ? this._pool.pop() : new THREE.Matrix4(); m.copy(this.m); this.stack.push(m); return this; }
  pop() { const m = this.stack.pop(); this.m.copy(m); this._pool.push(m); return this; }
  move(x, y, z) { this.m.multiply(_tm.makeTranslation(x, y, z)); return this; }
  rotY(a) { this.m.multiply(_tm.makeRotationY(a)); return this; }
  rotX(a) { this.m.multiply(_tm.makeRotationX(a)); return this; }
  rotZ(a) { this.m.multiply(_tm.makeRotationZ(a)); return this; }
  scale(x, y = x, z = x) { this.m.multiply(_tm.makeScale(x, y, z)); return this; }
  at(x, y, z, fn, ry = 0) { this.push().move(x, y, z); if (ry) this.rotY(ry); fn(this); return this.pop(); }

  _rand() {
    this._seed = (Math.imul(this._seed, 1664525) + 1013904223) >>> 0;
    return this._seed / 4294967296;
  }

  // --- primitives --------------------------------------------------------
  // Emit n (3 or 4) already-transformed points in _P as one flat face.
  _face(n, color) {
    const L = this.cur;
    _c.setHex(color);
    const j = 1 + (this._rand() - 0.5) * 2 * this.jit;
    const r = _c.r * j, g = _c.g * j, bl = _c.b * j;
    const isWin = this.layers.window && L === this.layers.window;
    let wcx = 0, wcy = 0, wcz = 0, wMinY = 0, wSpanY = 1;
    if (isWin) {
      if (this._winGroup) {
        [wcx, wcy, wcz, wMinY, wSpanY] = this._winGroup;
      } else {
        let minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < n; i++) {
          const p = _P[i];
          wcx += p.x; wcy += p.y; wcz += p.z;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        wcx /= n; wcy /= n; wcz /= n;
        wMinY = minY; wSpanY = Math.max(maxY - minY, 0.05);
      }
    }
    const id = this.sid;
    let tx = 1, ty = 0, tz = 0, bx = 0, by = 0, bz = 1;
    if (!isWin && id && !PLANAR.has(id)) {
      _n.subVectors(_P[1], _P[0]); _e.subVectors(_P[2], _P[0]); _n.cross(_e);
      const nl = _n.length();
      if (nl > 1e-9) {
        _n.multiplyScalar(1 / nl);
        if (LONG.has(id)) {
          // along the longest edge
          _t.subVectors(_P[1], _P[0]); _e.subVectors(_P[2], _P[1]);
          if (_e.lengthSq() > _t.lengthSq()) _t.copy(_e);
          if (n === 3) { _e.subVectors(_P[0], _P[2]); if (_e.lengthSq() > _t.lengthSq()) _t.copy(_e); }
        } else if (Math.abs(_n.y) > 0.985) {
          const m = this.m.elements; _t.set(m[0], m[1], m[2]);
        } else _t.set(_n.z, 0, -_n.x);
        _t.addScaledVector(_n, -_t.dot(_n));
        if (_t.lengthSq() < 1e-8) { const m = this.m.elements; _t.set(m[8], m[9], m[10]).addScaledVector(_n, -(m[8] * _n.x + m[9] * _n.y + m[10] * _n.z)); }
        _t.normalize();
        _bt.crossVectors(_n, _t);
        // keep "up the wall / up the slope" positive whichever way the face is wound
        if (_bt.y < -1e-4) _bt.negate();
        tx = _t.x; ty = _t.y; tz = _t.z; bx = _bt.x; by = _bt.y; bz = _bt.z;
      }
    }
    const k = 1 / this.sscale;
    const order = n === 3 ? TRI : QUAD;
    const tree = !isWin && id === SURF.LEAF ? this._tree : null;
    for (let i = 0; i < order.length; i++) {
      const p = _P[order[i]];
      L.p.push(p.x, p.y, p.z);
      L.c.push(r, g, bl);
      if (isWin) L.s.push(wcx, wcy, wcz, (p.y - wMinY) / wSpanY);
      else if (tree) {
        const hf = Math.max(0, Math.min(1.5, (p.y - tree[1]) / tree[3]));
        L.s.push(tree[4], hf, id, Math.hypot(p.x - tree[0], p.z - tree[2]));
      }
      else L.s.push((p.x * tx + p.y * ty + p.z * tz) * k, (p.x * bx + p.y * by + p.z * bz) * k, id, this.sscale);
      if (L.n) L.n.push(NaN, NaN, NaN);
    }
  }

  // One vertex with its own colour (hex, or linear [r, g, b]), optional normal
  // and optional pattern coordinates [u, v, strength].
  _vert(p, c, n, s) {
    const L = this.cur;
    _v.set(p[0], p[1], p[2]).applyMatrix4(this.m);
    L.p.push(_v.x, _v.y, _v.z);
    if (typeof c === 'number') { _c.setHex(c); L.c.push(_c.r, _c.g, _c.b); } else L.c.push(c[0], c[1], c[2]);
    if (s) L.s.push(s[0], s[1], this.sid, s[2] ?? this.sscale); else L.s.push(0, 0, 0, 1);
    if (n) {
      if (!L.n) L.n = new Array(L.p.length - 3).fill(NaN);
      _n.set(n[0], n[1], n[2]).transformDirection(this.m);
      L.n.push(_n.x, _n.y, _n.z);
    } else if (L.n) L.n.push(NaN, NaN, NaN);
  }

  // Triangle / quad with per-vertex colours c*, and optionally normals n* (smooth
  // shading across faces that share them) and pattern coordinates s*. For organic
  // models; no brightness jitter. Faces without normals stay flat-shaded.
  vtri(p0, p1, p2, c0, c1, c2, n0, n1, n2, s0, s1, s2) {
    this._vert(p0, c0, n0, s0); this._vert(p1, c1, n1, s1); this._vert(p2, c2, n2, s2);
    return this;
  }
  vquad(p0, p1, p2, p3, c0, c1, c2, c3, n0, n1, n2, n3, s0, s1, s2, s3) {
    this._vert(p0, c0, n0, s0); this._vert(p1, c1, n1, s1); this._vert(p2, c2, n2, s2);
    this._vert(p0, c0, n0, s0); this._vert(p2, c2, n2, s2); this._vert(p3, c3, n3, s3);
    return this;
  }

  tri(a, b, c, color) {
    _P[0].set(a[0], a[1], a[2]).applyMatrix4(this.m);
    _P[1].set(b[0], b[1], b[2]).applyMatrix4(this.m);
    _P[2].set(c[0], c[1], c[2]).applyMatrix4(this.m);
    this._face(3, color);
    return this;
  }

  quad(a, b, c, d, color) {
    _P[0].set(a[0], a[1], a[2]).applyMatrix4(this.m);
    _P[1].set(b[0], b[1], b[2]).applyMatrix4(this.m);
    _P[2].set(c[0], c[1], c[2]).applyMatrix4(this.m);
    _P[3].set(d[0], d[1], d[2]).applyMatrix4(this.m);
    this._face(4, color);
    return this;
  }

  // Convex polygon fan (points in CCW order seen from the front).
  poly(pts, color) {
    for (let i = 1; i < pts.length - 1; i++) this.tri(pts[0], pts[i], pts[i + 1], color);
    return this;
  }

  // Axis-aligned box. (x, y, z) is the centre of the BOTTOM face.
  // opts.top / opts.bottom scale the top/bottom footprint for tapered shapes.
  box(x, y, z, w, h, d, color, opts = {}) {
    if (this.layers.window && this.cur === this.layers.window && !this._winGroup) {
      return this.withWindowGroup(x, y + h * 0.5, z, y, y + h, () => this.box(x, y, z, w, h, d, color, opts));
    }
    const tw = (opts.top ?? 1) * w / 2, td = (opts.topD ?? opts.top ?? 1) * d / 2;
    const bw = (opts.bot ?? 1) * w / 2, bd = (opts.botD ?? opts.bot ?? 1) * d / 2;
    const sx = opts.shiftX ?? 0, sz = opts.shiftZ ?? 0; // shear top
    const y1 = y + h;
    const p = [
      [x - bw, y, z - bd], [x + bw, y, z - bd], [x + bw, y, z + bd], [x - bw, y, z + bd],
      [x - tw + sx, y1, z - td + sz], [x + tw + sx, y1, z - td + sz], [x + tw + sx, y1, z + td + sz], [x - tw + sx, y1, z + td + sz],
    ];
    const cTop = opts.topColor ?? color;
    this.quad(p[7], p[6], p[5], p[4], cTop); // top
    if (!opts.noBottom) this.quad(p[0], p[1], p[2], p[3], color);
    this.quad(p[3], p[2], p[6], p[7], color); // +z
    this.quad(p[1], p[0], p[4], p[5], color); // -z
    this.quad(p[2], p[1], p[5], p[6], color); // +x
    this.quad(p[0], p[3], p[7], p[4], color); // -x
    return this;
  }

  // Cylinder / frustum along Y. (x,y,z) is the centre of the bottom cap.
  cyl(x, y, z, rBot, rTop, h, color, seg = 8, opts = {}) {
    if (this.layers.window && this.cur === this.layers.window && !this._winGroup) {
      const rMax = Math.max(rBot, rTop);
      return this.withWindowGroup(x, y + h * 0.5, z, y - rMax, y + h + rMax, () => this.cyl(x, y, z, rBot, rTop, h, color, seg, opts));
    }
    const cTop = opts.topColor ?? color;
    const a0 = opts.phase ?? Math.PI / seg;
    for (let i = 0; i < seg; i++) {
      const a = a0 + (i / seg) * Math.PI * 2, b = a0 + ((i + 1) / seg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      const p0 = [x + ca * rBot, y, z + sa * rBot], p1 = [x + cb * rBot, y, z + sb * rBot];
      const p2 = [x + cb * rTop, y + h, z + sb * rTop], p3 = [x + ca * rTop, y + h, z + sa * rTop];
      if (rTop > 0 && rBot > 0) this.quad(p1, p0, p3, p2, color);
      else if (rTop > 0) this.tri(p0, p3, p2, color);
      else this.tri(p1, p0, p3, color);
      if (rTop > 0 && !opts.noTop) this.tri([x, y + h, z], p2, p3, cTop);
      if (rBot > 0 && !opts.noBottom) this.tri([x, y, z], p0, p1, color);
    }
    return this;
  }

  // Cylinder between two arbitrary points (for masts, booms, ropes, rails).
  beam(a, b, r, color, seg = 5, r2 = r) {
    _a.set(a[0], a[1], a[2]); _b.set(b[0], b[1], b[2]);
    _d.subVectors(_b, _a);
    const len = _d.length();
    if (len < 1e-5) return this;
    _d.multiplyScalar(1 / len);
    _tq.setFromUnitVectors(_tu, _d);
    this.push();
    this.m.multiply(_tm.compose(_a, _tq, _t1));
    this.cyl(0, 0, 0, r, r2, len, color, seg);
    return this.pop();
  }

  // Low-poly sphere / ellipsoid centred at (x,y,z).
  sphere(x, y, z, rx, color, seg = 6, ry = rx, rz = rx, opts = {}) {
    if (this.layers.window && this.cur === this.layers.window && !this._winGroup) {
      return this.withWindowGroup(x, y, z, y - ry, y + ry, () => this.sphere(x, y, z, rx, color, seg, ry, rz, opts));
    }
    const rings = opts.rings ?? Math.max(3, Math.floor(seg * 0.7));
    const cBot = opts.botColor ?? color;
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI, t1 = ((j + 1) / rings) * Math.PI;
      const col = j >= rings / 2 ? cBot : color;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
        const P = (t, ph) => [x + Math.sin(t) * Math.cos(ph) * rx, y + Math.cos(t) * ry, z + Math.sin(t) * Math.sin(ph) * rz];
        const p0 = P(t0, a), p1 = P(t0, b), p2 = P(t1, b), p3 = P(t1, a);
        if (j === 0) this.tri(p0, p2, p3, col);
        else if (j === rings - 1) this.tri(p0, p1, p3, col);
        else this.quad(p0, p1, p2, p3, col);
      }
    }
    return this;
  }

  // Surface of revolution around Y. profile: [[radius, y, color?], ...] bottom -> top.
  lathe(x, y, z, profile, color, seg = 8) {
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, y0] = profile[k], [r1, y1, c1] = profile[k + 1];
      const col = c1 ?? color;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
        const p0 = [x + Math.cos(a) * r0, y + y0, z + Math.sin(a) * r0], p1 = [x + Math.cos(b) * r0, y + y0, z + Math.sin(b) * r0];
        const p2 = [x + Math.cos(b) * r1, y + y1, z + Math.sin(b) * r1], p3 = [x + Math.cos(a) * r1, y + y1, z + Math.sin(a) * r1];
        if (r0 < 1e-4) this.tri(p0, p3, p2, col);
        else if (r1 < 1e-4) this.tri(p1, p0, p3, col);
        else this.quad(p1, p0, p3, p2, col);
      }
    }
    return this;
  }

  // Extrude a convex 2D outline (in XY, CCW) along Z, centred on z.
  prism(pts, z, depth, color, sideColor = color) {
    const z0 = z - depth / 2, z1 = z + depth / 2;
    const n = pts.length;
    this.poly(pts.map((p) => [p[0], p[1], z1]), color);
    this.poly(pts.map((p) => [p[0], p[1], z0]).reverse(), color);
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      this.quad([a[0], a[1], z1], [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], sideColor);
    }
    return this;
  }

  // Gabled roof over a w x d footprint; ridge runs along Z.
  roof(x, y, z, w, h, d, color, over = 0.15, endColor = color) {
    const hw = w / 2 + over, hd = d / 2 + over;
    const A = [x - hw, y, z - hd], B = [x + hw, y, z - hd], C = [x + hw, y, z + hd], D = [x - hw, y, z + hd];
    const R0 = [x, y + h, z - hd], R1 = [x, y + h, z + hd];
    this.quad(D, R1, R0, A, color);
    this.quad(B, R0, R1, C, color);
    this.tri(A, R0, B, endColor);
    this.tri(C, R1, D, endColor);
    this.quad(A, B, C, D, endColor);
    return this;
  }

  // --- output --------------------------------------------------------------
  geometry(name = 'main') {
    const L = this.layers[name];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(L.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(L.c, 3));
    if (name === 'main' || name === 'window' || L.s.some((v, i) => i % 4 === 2 && v)) g.setAttribute('surf', new THREE.Float32BufferAttribute(L.s, 4)); // u, v, type, scale (or window centroid + fy)
    g.computeVertexNormals(); // non-indexed => flat normals
    if (L.n) { // explicit normals from vtri / vquad
      const na = g.attributes.normal.array, n = L.n;
      for (let i = 0; i < n.length; i++) if (n[i] === n[i]) na[i] = n[i];
    }
    g.computeBoundingSphere();
    return g;
  }

  // Returns a Group with one mesh per layer that has triangles.
  build(opts = {}) {
    const group = new THREE.Group();
    for (const name of Object.keys(this.layers)) {
      if (!this.layers[name].p.length) continue;
      const mesh = new THREE.Mesh(this.geometry(name), opts.materials?.[name] ?? MAT[name] ?? MAT.main);
      mesh.name = name;
      if (name === 'main') {
        mesh.castShadow = opts.castShadow ?? true;
        mesh.receiveShadow = opts.receiveShadow ?? true;
      }
      group.add(mesh);
    }
    return group;
  }

  // Single mesh from the main layer.
  mesh(material = MAT.main, shadows = true) {
    const mesh = new THREE.Mesh(this.geometry('main'), material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    return mesh;
  }
}

export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
  });
  if (obj.parent) obj.parent.remove(obj);
}
