// Small things adrift on the open sea: a clump of weed, a stick, now and then a feather.
// They lie still in the world (a slow wind drift aside), so when the boat moves they slide
// past and the eye can tell how fast you are going, even far from any rock or buoy.
// Kept sparse on purpose: about one per 400 m², none inside the harbour.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { hash2, TAU } from '../util.js';

const CELL = 20, R = 48, KEEP = 0.45;   // one chance per 20 m cell, a 45% chance it holds something
const HOME_R = 125;                      // nothing in the harbour or close in around the island

function weed(seed) {
  const b = new Builder(), r = (k) => hash2(seed, k, 9);
  const n = 5 + Math.floor(r(1) * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r(i + 2) * 0.8, len = 0.55 + r(i + 20) * 0.6, w = 0.09 + r(i + 40) * 0.06;
    const ca = Math.cos(a), sa = Math.sin(a), px = -sa * w, pz = ca * w;
    const col = r(i + 60) < 0.5 ? 0x5b5a24 : 0x6f5e26;
    const mx = ca * len * 0.55, mz = sa * len * 0.55, ex = ca * len, ez = sa * len;
    b.tri([px, 0.02, pz], [mx + px * 1.3, 0.02, mz + pz * 1.3], [-px, 0.02, -pz], col);
    b.tri([-px, 0.02, -pz], [mx + px * 1.3, 0.02, mz + pz * 1.3], [mx - px * 1.3, 0.02, mz - pz * 1.3], col);
    b.tri([mx + px * 1.3, 0.02, mz + pz * 1.3], [ex, 0.02, ez], [mx - px * 1.3, 0.02, mz - pz * 1.3], col);
  }
  for (let i = 0; i < 4; i++) { const a = r(i + 80) * TAU, d = r(i + 90) * 0.4; b.box(Math.cos(a) * d, 0, Math.sin(a) * d, 0.09, 0.06, 0.09, 0x8a7a30); } // floats
  return b;
}

function stick(seed) {
  const b = new Builder(), r = (k) => hash2(seed, k, 11);
  const len = 0.9 + r(1) * 0.7;
  b.box(0, -0.02, 0, len, 0.08, 0.08, 0x7a5a3a);
  b.box(len * 0.18, -0.02, 0.12, 0.42, 0.05, 0.05, 0x6a4c30);
  return b;
}

function feather() {
  const b = new Builder();
  b.tri([-0.16, 0.02, 0], [0.16, 0.02, -0.03], [0, 0.02, 0.06], 0xe8e2d4);
  b.tri([-0.16, 0.02, 0], [0.16, 0.02, -0.03], [0, 0.02, -0.06], 0xd8d0c0);
  return b;
}

export class Drift {
  constructor(scene, sea) {
    this.scene = scene; this.sea = sea;
    this.kinds = [0, 1, 2, 3].map((i) => weed(i + 1).geometry('main'));
    this.kinds.push(stick(5).geometry('main'), stick(6).geometry('main'), feather().geometry('main'));
    this.live = new Map();   // cell key -> mesh
    this.free = [];
    this.ox = 0; this.oz = 0; // slow wind drift shared by all
    this.t = 0;
  }

  _mesh(kind) {
    const m = this.free.pop() ?? new THREE.Mesh(this.kinds[0], MAT.main);
    m.geometry = this.kinds[kind]; m.receiveShadow = true; m.castShadow = false;
    this.scene.add(m);
    return m;
  }

  update(dt, bx, bz, windDir, blocked) {
    this.t += dt;
    this.ox += Math.sin(windDir) * 0.12 * dt; this.oz += Math.cos(windDir) * 0.12 * dt;
    const lx = bx - this.ox, lz = bz - this.oz;   // boat in the drifting frame
    const c0 = Math.floor((lx - R) / CELL), c1 = Math.floor((lx + R) / CELL);
    const d0 = Math.floor((lz - R) / CELL), d1 = Math.floor((lz + R) / CELL);
    const seen = this._seen ??= new Set();
    seen.clear();
    for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) {
      if (hash2(i, j, 401) > KEEP) continue;
      const x = (i + 0.15 + hash2(i, j, 402) * 0.7) * CELL, z = (j + 0.15 + hash2(i, j, 403) * 0.7) * CELL;
      const dist = Math.hypot(x - lx, z - lz);
      if (dist > R) continue;
      const wx = x + this.ox, wz = z + this.oz;
      const key = i + ',' + j;
      let m = this.live.get(key);
      if (!m) {
        if (Math.hypot(wx, wz) < HOME_R || blocked(wx, wz)) continue;
        const h = hash2(i, j, 404);
        const kind = h < 0.62 ? Math.floor(h / 0.155) : h < 0.94 ? 4 + (h < 0.78 ? 0 : 1) : 6;
        m = this._mesh(kind);
        m.userData.rot = hash2(i, j, 405) * TAU; m.userData.ph = hash2(i, j, 406) * 10;
        this.live.set(key, m);
      }
      seen.add(key);
      if (dist < 40) {
        const s = this.sea.sample(wx, wz, _smp);
        m.position.set(wx, s.h, wz);
        m.rotation.set(s.sz * 0.6, m.userData.rot + Math.sin(this.t * 0.2 + m.userData.ph) * 0.15, -s.sx * 0.6);
      } else {
        m.position.set(wx, this.sea.height(wx, wz), wz);
      }
    }
    for (const [key, m] of this.live) if (!seen.has(key)) { this.scene.remove(m); this.free.push(m); this.live.delete(key); }
  }

  clear() { for (const m of this.live.values()) { this.scene.remove(m); this.free.push(m); } this.live.clear(); }
}

const _smp = {};
