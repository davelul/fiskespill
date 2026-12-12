// Saltwhistle on foot: the player walking the quays, the people with something
// to say, shop doors, things to pick up, lamps to light, and fishing from the
// pier. The static town is one merged mesh, so where you can walk is worked
// out once from that mesh: anything standing knee-to-head high is in the way.

import * as THREE from 'three';
import { Builder, SURF, disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { buildCharacter, OUTFITS } from '../models/character.js';
import { shopfront } from '../models/shopfront.js';
import { buildRod } from '../models/boatparts.js';
import { G } from '../game/state.js';
import { NPCS, PICKUPS, SHOPS, npcAt } from '../data/story.js';
import { PLACES } from './landmarks.js';
import { audio } from '../audio/audio.js';
import { clamp, damp, angDiff, shade } from '../util.js';

const CELL = 0.4, X0 = -62, Z0 = -62, N = 340;           // the walk grid covers the whole island and its piers
const STEP = 0.58;                                        // tallest step a person takes without a stair
const LOW = 0.52, HIGH = 1.48;                            // knee-to-chest obstacles block the way (overhead bunting & eaves stay clear)
const SPEED = 4.6, SPRINT_SPEED = 7.6, RADIUS = 0.21;
const SCREEN_UP = [-Math.SQRT1_2, -Math.SQRT1_2], SCREEN_RIGHT = [Math.SQRT1_2, -Math.SQRT1_2];
const BERTH = { x: 41.5, z: 56 };                         // default fallback berth
const ARRIVE = { x: 38.9, z: 11.4, face: -2.4 };          // where the mail boat leaves you
const GOLD = 0xffcf5c;
const MARK_Y = 1.35;                                      // how high the marker floats over a thing to pick up
const MARK_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
const GROUND_SURFS = new Set([SURF.GRASS, SURF.SAND, SURF.DIRT, SURF.COBBLE, SURF.FLAG, SURF.STONE, SURF.PLANK_H, SURF.SNOW]);
const _box = new THREE.Box3(), _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _pc = new THREE.Vector3();
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _fn = new THREE.Vector3();

const ci = (v, o) => Math.floor((v - o) / CELL);

// Build and cache a local walkability & ground-height grid for any outer island / sandbar / port.
function buildIslandGrid(prop) {
  if (prop._walkGrid) return prop._walkGrid;
  prop.group.updateMatrixWorld(true);
  _box.setFromObject(prop.group);
  const cell = 0.45;
  const x0 = Math.floor((_box.min.x - 1.5) / cell) * cell;
  const z0 = Math.floor((_box.min.z - 1.5) / cell) * cell;
  const nx = Math.min(140, Math.max(8, Math.ceil((_box.max.x + 1.5 - x0) / cell)));
  const nz = Math.min(140, Math.max(8, Math.ceil((_box.max.z + 1.5 - z0) / cell)));
  const n = nx * nz;
  const gy = new Float32Array(n).fill(-9);
  const block = new Uint8Array(n);
  const tris = [];
  const isPort = !!prop.port;

  // Pass 1: find ground / beach / quay / jetty surface elevation
  prop.group.traverseVisible((o) => {
    if (!o.isMesh || o.name === 'shadow' || o.name === 'foam' || o.name === 'glow' || o.userData.noWalkBlock) return;
    const pos = o.geometry?.attributes?.position;
    if (!pos) return;
    const surf = o.geometry.attributes.surf;
    const idx = o.geometry.index;
    const mat = o.matrixWorld;
    const count = idx ? idx.count : pos.count;
    for (let t = 0; t < count; t += 3) {
      const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
      const sid = surf ? Math.round(surf.getZ(i0)) : 0;
      if (sid === SURF.LEAF) continue;
      _pa.fromBufferAttribute(pos, i0).applyMatrix4(mat);
      _pb.fromBufferAttribute(pos, i1).applyMatrix4(mat);
      _pc.fromBufferAttribute(pos, i2).applyMatrix4(mat);
      const minY = Math.min(_pa.y, _pb.y, _pc.y);
      const maxY = Math.max(_pa.y, _pb.y, _pc.y);
      if (maxY < 0.04 || minY > 4.6) continue;
      _e1.subVectors(_pb, _pa); _e2.subVectors(_pc, _pa); _fn.crossVectors(_e1, _e2);
      const len = _fn.length();
      if (len < 1e-6) continue;
      const ny = _fn.y / len;
      const ax = _pa.x, ay = _pa.y, az = _pa.z, bx = _pb.x, by = _pb.y, bz = _pb.z, cx = _pc.x, cy = _pc.y, cz = _pc.z;
      const isGroundSurf = GROUND_SURFS.has(sid) || (sid === 0 && !isPort);
      const maxGroundH = sid === SURF.PLANK_H ? 1.72 : (isPort ? 1.74 : 3.25);
      // Only keep non-horizontal triangles in the walkable obstacle height band for Pass 2
      if (maxY >= 0.5 && minY <= 4.4 && Math.abs(ny) < 0.92) tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      if (Math.abs(ny) > 0.35 && isGroundSurf && maxY <= maxGroundH) {
        const span = Math.sqrt(Math.max(
          (bx - ax) ** 2 + (bz - az) ** 2,
          (cx - ax) ** 2 + (cz - az) ** 2,
          (cx - bx) ** 2 + (cz - bz) ** 2,
        ));
        const k = Math.max(1, Math.min(18, Math.ceil(span / 0.3)));
        const inv = 1 / k;
        for (let u = 0; u <= k; u++) {
          const fu = u * inv;
          for (let v = 0; v <= k - u; v++) {
            const fv = v * inv, fw = 1 - fu - fv;
            const px = ax * fw + bx * fu + cx * fv, pz = az * fw + bz * fu + cz * fv;
            const py = ay * fw + by * fu + cy * fv;
            const ci_ = ((px - x0) / cell) | 0, cj = ((pz - z0) / cell) | 0;
            if (ci_ < 0 || cj < 0 || ci_ >= nx || cj >= nz) continue;
            const c = cj * nx + ci_;
            if (py > gy[c]) gy[c] = py;
          }
        }
      }
    }
  });

  // Pass 2: mark solid obstacles (tree trunks, rocks, walls, stalls, barrels) standing between knee and chest height
  for (let t = 0; t < tris.length; t += 9) {
    const ax = tris[t], ay = tris[t + 1], az = tris[t + 2],
          bx = tris[t + 3], by = tris[t + 4], bz = tris[t + 5],
          cx = tris[t + 6], cy = tris[t + 7], cz = tris[t + 8];
    const span = Math.sqrt(Math.max(
      (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2,
      (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2,
      (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2,
    ));
    const k = Math.max(1, Math.min(16, Math.ceil(span / 0.3)));
    const inv = 1 / k;
    for (let u = 0; u <= k; u++) {
      const fu = u * inv;
      for (let v = 0; v <= k - u; v++) {
        const fv = v * inv, fw = 1 - fu - fv;
        const px = ax * fw + bx * fu + cx * fv, pz = az * fw + bz * fu + cz * fv;
        const py = ay * fw + by * fu + cy * fv;
        const ci_ = ((px - x0) / cell) | 0, cj = ((pz - z0) / cell) | 0;
        if (ci_ < 0 || cj < 0 || ci_ >= nx || cj >= nz) continue;
        const c = cj * nx + ci_;
        if (gy[c] < 0.05) continue;
        const hgt = py - gy[c];
        if (hgt > LOW && hgt < HIGH) block[c] = 1;
      }
    }
  }

  const ok = new Uint8Array(n);
  for (let c = 0; c < n; c++) if (gy[c] > 0.14 && !block[c]) ok[c] = 1;
  prop._walkGrid = { x0, z0, nx, nz, cell, gy, ok };
  return prop._walkGrid;
}

// A solid-colour copy of a figure that only shows where something stands in
// front of it, so you never lose yourself behind a house.
function addSilhouette(group, color = 0xfff1c9) {
  const mat = new THREE.MeshBasicMaterial({ color, depthFunc: THREE.GreaterDepth, depthWrite: false, toneMapped: false, fog: false });
  // every other pixel, so the wall still shows through and it reads on dark and light alike
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\n  if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard;');
  };
  const list = [];
  group.traverse((o) => { if (o.isMesh && o.name !== 'shadow') list.push(o); });
  for (const m of list) {
    let sil;
    if (m.isSkinnedMesh) { sil = new THREE.SkinnedMesh(m.geometry, mat); sil.bind(m.skeleton, m.bindMatrix); }   // follows the same bones
    else sil = new THREE.Mesh(m.geometry, mat);
    sil.renderOrder = 1; sil.castShadow = false; sil.receiveShadow = false; sil.userData.sil = true;
    sil.layers.set(2); // main camera only — never draw X-ray silhouettes into water reflections
    m.renderOrder = 2;
    m.parent.add(sil);
  }
  return mat;
}

export function glyph(ch, color) {
  const b = new Builder();
  b.layer('glow');
  if (ch === '!') { b.box(0, 0.26, 0, 0.17, 0.52, 0.12, color, { top: 1.25 }); b.box(0, 0, 0, 0.17, 0.16, 0.12, color); }
  else {
    b.box(0, 0, 0, 0.16, 0.15, 0.12, color); b.box(0, 0.24, 0, 0.16, 0.2, 0.12, color);
    b.box(0.1, 0.4, 0, 0.16, 0.16, 0.12, color); b.box(0.14, 0.54, 0, 0.16, 0.16, 0.12, color);
    b.box(0, 0.68, 0, 0.42, 0.14, 0.12, color); b.box(-0.16, 0.54, 0, 0.14, 0.16, 0.12, color);
  }
  const g = b.build();
  g.rotation.y = Math.PI / 4;      // square on to the fixed camera
  g.traverse((o) => { if (o.isMesh) o.layers.set(2); });
  return g;
}

export class Town {
  constructor(game) {
    this.g = game;
    this.harbor = game.harbor;
    this.group = new THREE.Group();
    this.group.name = 'town';
    game.scene.add(this.group);
    this.site = null; // null = Saltwhistle Harbour; otherwise outer island prop record
    this._grid();

    // ---- you ---- (attached directly to scene so outer-island walks stay visible far from Saltwhistle)
    this.pl = { x: ARRIVE.x, z: ARRIVE.z, y: 1.6, face: ARRIVE.face, mode: 'walk', poseOverride: null };
    this.me = buildCharacter(OUTFITS.player);
    game.scene.add(this.me.group);
    addSilhouette(this.me.group);
    this.me.group.visible = false;
    this.handRod = null; this._rodKey = '';
    const bb = new Builder();
    bb.cyl(0, 0, 0, 0.17, 0.23, 0.26, 0xb88a4a, 7, { noTop: true }); bb.cyl(0, 0.02, 0, 0.16, 0.21, 0.02, 0x8f6c49, 7);
    bb.sphere(0.03, 0.24, 0.02, 0.1, 0xb8c8d4, 5, 0.06, 0.18); bb.sphere(-0.06, 0.25, -0.03, 0.08, 0x8fa8ba, 5, 0.05, 0.15);
    bb.beam([-0.2, 0.26, 0], [0, 0.55, 0], 0.018, 0x8f6c49, 3); bb.beam([0.2, 0.26, 0], [0, 0.55, 0], 0.018, 0x8f6c49, 3);
    this.basket = bb.mesh();
    this.basket.position.set(0, -0.62, 0.05); this.basket.visible = false;
    this.me.armL.add(this.basket);
    const self = this, pl = this.pl;
    // what the fishing system needs of "the thing you fish from" (the boat has the same shape)
    this.rig = {
      speed: 0, heading: 0, pl,
      model: { parts: { rodRest: { visible: false } } },
      lay: { rodPos: { x: 0, z: 0, side: 1 } },
      get player() { return self.me; },
      get handRod() { return self.handRod; },
      get stats() { return game.ship.stats; },
      get x() { return pl.x; }, get z() { return pl.z; },
      walkTo() {},
      playerWorld: (out = new THREE.Vector3(), up = 1.2) => out.set(pl.x, pl.y + up, pl.z),
      rodTipWorld: (out = new THREE.Vector3()) => { this.handRod.updateWorldMatrix(true, false); return out.copy(this.handRod.userData.tip).applyMatrix4(this.handRod.matrixWorld); },
    };
    this.refreshRod();

    // ---- the people with something to say ----
    this.npcs = {};
    for (const [id, d] of Object.entries(NPCS)) {
      if (!d.at) continue;                                   // lives out at a port (world/ports.js)
      const at = this.snap(d.at[0], d.at[1]);
      const ch = buildCharacter(d.outfit, d.scale ?? 1);
      const y = this.gy(at.x, at.z);
      ch.group.position.set(at.x, y, at.z); ch.group.rotation.y = d.face;
      this.group.add(ch.group);
      if (d.rod) {   // the old angler's pole, float and bait tin (anchored to the pier so turning to talk does not swing the line through the planks)
        const rb = new Builder();
        rb.beam([-0.32, 0.95, 0.3], [-0.32, 2.25, 2.5], 0.03, 0xc9a35a, 4, 0.012); rb.beam([-0.32, 2.25, 2.5], [-0.32, -1.55, 3.1], 0.012, 0xf4efe2, 3);
        rb.sphere(-0.32, -1.5, 3.1, 0.1, 0xe8502e, 4); rb.cyl(-0.4, 0, 0.5, 0.17, 0.2, 0.32, 0x8c9aa3, 6, { topColor: 0x3f6f8c });
        const prop = rb.mesh();
        prop.position.set(at.x, y, at.z); prop.rotation.y = d.face;
        this.group.add(prop);
      }
      const marks = { '!': glyph('!', GOLD), '?': glyph('?', GOLD), '?w': glyph('?', 0x9fb2c4) };
      for (const m of Object.values(marks)) { m.visible = false; m.position.set(at.x, y + 0.35 + 2 * (d.scale ?? 1), at.z); this.group.add(m); }
      this.npcs[id] = { id, d, ch, x: at.x, z: at.z, y, face: d.face, home: d.face, pose: d.pose ?? 'idle', marks, mark: null };
    }

    // ---- things lying about, lamps, closed shops ----
    this.pickups = {};
    for (const [id, d] of Object.entries(PICKUPS)) {
      const at = this.snap(d.at[0], d.at[1]), b = new Builder();
      if (d.kind === 'plank') { b.push().rotY(id.charCodeAt(5) * 1.3); b.box(0, 0.02, 0, 1.7, 0.07, 0.24, 0xc9a66b); b.box(0.1, 0.09, 0.05, 1.5, 0.06, 0.22, 0xb5925a); b.pop(); }
      else { b.cyl(0, 0, 0, 0.2, 0.25, 0.36, 0x3a3f45, 7, { topColor: 0x14161a }); b.beam([-0.24, 0.34, 0], [0, 0.56, 0], 0.018, 0x8a8f96, 3); b.beam([0.24, 0.34, 0], [0, 0.56, 0], 0.018, 0x8a8f96, 3); }
      const m = b.build();
      m.position.set(at.x, this.gy(at.x, at.z), at.z); m.visible = false;
      // a gold marker that turns above it and shows through walls, so nothing is ever lost behind a house
      const mb = new Builder();
      mb.cyl(0, 0, 0, 0.012, 0.21, 0.27, shade(GOLD, 0.78), 4); mb.cyl(0, 0.27, 0, 0.21, 0.012, 0.27, GOLD, 4);
      const mark = mb.mesh(MARK_MAT, false);
      mark.renderOrder = 10; mark.position.y = MARK_Y;
      mark.layers.set(2);
      m.add(mark);
      this.group.add(m);
      this.pickups[id] = { id, d, m, x: at.x, z: at.z, spark: mark };
    }
    // each quest lamp is one of the harbour's street lamps
    this.lampMarks = this.harbor.lamps.map((l) => { const m = glyph('!', GOLD); m.scale.setScalar(0.7); m.position.set(l.x, l.y + 1.1, l.z); m.visible = false; this.group.add(m); return m; });
    this.boards = {};
    for (const id of Object.keys(SHOPS)) {
      const p = this.harbor.places[id], b = new Builder();
      b.box(-0.75, 0, 0, 0.1, 1.05, 0.1, 0x7a5a3a); b.box(0.75, 0, 0, 0.1, 1.05, 0.1, 0x7a5a3a);
      b.beam([-0.8, 0.25, 0.07], [0.8, 0.9, 0.07], 0.07, 0xb5925a, 4); b.beam([-0.8, 0.9, 0.09], [0.8, 0.25, 0.09], 0.07, 0xa07d4c, 4);
      b.box(0, 0.42, 0.14, 0.34, 0.3, 0.02, 0xf4efe2);
      const m = b.build();
      const faceX = p.x < 14;                                // the west quay's doors look out over the basin (+X)
      m.rotation.y = faceX ? Math.PI / 2 : 0;
      const bx = p.x - (faceX ? 0.75 : 0), bz = p.z - (faceX ? 0 : 0.75);
      m.position.set(bx, this.gy(p.x, p.z), bz);
      this.group.add(m);
      const front = id === 'market' || id === 'tackle' ? shopfront(id, p, m.position.y) : null;
      if (front) this.group.add(front.group);
      this.boards[id] = { m, x: bx, z: bz, front };
    }

    this.near = null; this.talkTo = null; this.speaker = null; this.stepT = 0; this.rev = -1;
    this.refresh();
  }

  // ---------------------------------------------------------------------------
  // Where you can walk
  // ---------------------------------------------------------------------------
  _grid() {
    const hb = this.harbor, n = N * N, X1 = X0 + N * CELL, Z1 = Z0 + N * CELL;
    this._stageRev = hb.stage.rev; this._townRev = hb.townRev?.();
    const gy = this.gyA = new Float32Array(n), block = new Uint8Array(n);
    let maxGy = 0;
    for (let j = 0; j < N; j++) {
      const z = Z0 + (j + 0.5) * CELL, row = j * N;
      for (let i = 0; i < N; i++) {
        const y = hb.groundY(X0 + (i + 0.5) * CELL, z);
        gy[row + i] = y;
        if (y > maxGy) maxGy = y;
      }
    }
    const maxY = maxGy + HIGH + 0.2;
    // everything in the merged town that stands between knee and head height is in the way
    hb.town.traverseVisible((o) => {
      if (!o.isMesh || o.name === 'shadow' || o.name === 'foam' || o.name === 'glow') return;
      const p = o.geometry.attributes.position.array;
      for (let t = 0; t < p.length; t += 9) {
        const ax = p[t], ay = p[t + 1], az = p[t + 2], bx = p[t + 3], by = p[t + 4], bz = p[t + 5], cx = p[t + 6], cy = p[t + 7], cz = p[t + 8];
        if (Math.max(ay, by, cy) < 0.3 || Math.min(ay, by, cy) > maxY) continue;
        if (Math.max(ax, bx, cx) < X0 || Math.min(ax, bx, cx) >= X1 || Math.max(az, bz, cz) < Z0 || Math.min(az, bz, cz) >= Z1) continue;
        const d1 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay) + (bz - az) * (bz - az);
        const d2 = (cx - ax) * (cx - ax) + (cy - ay) * (cy - ay) + (cz - az) * (cz - az);
        const d3 = (cx - bx) * (cx - bx) + (cy - by) * (cy - by) + (cz - bz) * (cz - bz);
        const span = Math.sqrt(Math.max(d1, d2, d3));
        const k = Math.max(1, Math.ceil(span / 0.28));
        const inv = 1 / k;
        for (let u = 0; u <= k; u++) {
          const fu = u * inv;
          for (let v = 0; v <= k - u; v++) {
            const fv = v * inv, fw = 1 - fu - fv;
            const x = ax * fw + bx * fu + cx * fv, z = az * fw + bz * fu + cz * fv;
            const i = ((x - X0) / CELL) | 0, j = ((z - Z0) / CELL) | 0;
            if (x < X0 || z < Z0 || i >= N || j >= N) continue;
            const c = j * N + i, hgt = (ay * fw + by * fu + cy * fv) - gy[c];
            if (hgt > LOW && hgt < HIGH) block[c] = 1;
          }
        }
      }
    });
    // flood out from the pier: what you can actually get to
    const ok = this.ok = new Uint8Array(n), stack = [];
    const start = ci(ARRIVE.z, Z0) * N + ci(ARRIVE.x, X0);
    ok[start] = 1; stack.push(start);
    while (stack.length) {
      const c = stack.pop(), i = c % N, j = (c - i) / N, h0 = gy[c];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b2 = j + dj;
        if (a < 0 || b2 < 0 || a >= N || b2 >= N) continue;
        const d = b2 * N + a;
        if (ok[d] || block[d] || gy[d] < 0.3 || Math.abs(gy[d] - h0) > STEP) continue;
        ok[d] = 1; stack.push(d);
      }
    }
    this.block = block;
  }
  // The landing stage is as wide as the docked ship leaves room for: cut the grid again when that changes.
  _syncStage() {
    if (this.harbor.stage.rev === this._stageRev && this.harbor.townRev?.() === this._townRev) return;
    this._grid();
    if (this.spots) this.spots = this._spots();
  }
  // Where you step on and off your boat by default (used on new game or after wreck).
  berth() {
    const st = this.harbor.stage;
    return st.w >= 1.3 ? { x: st.x + st.w - 0.6, z: st.z, float: true } : BERTH;
  }
  _gridCell(g, x, z) {
    const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((z - g.z0) / g.cell);
    return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? -1 : j * g.nx + i;
  }
  cell(x, z) {
    if (this.site) return this._gridCell(this.site._walkGrid, x, z);
    const i = ci(x, X0), j = ci(z, Z0);
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
  }
  gy(x, z) {
    if (this.site) {
      const gr = this.site._walkGrid, c = this._gridCell(gr, x, z);
      return c >= 0 && gr.gy[c] > -8 ? gr.gy[c] : 0.4;
    }
    return this.harbor.groundY(x, z);
  }
  // The same, with the Saltwhistle landing float riding the swell.
  gyNow(x, z) {
    if (this.site) return this.gy(x, z);
    const st = this.harbor.stage, lz = z - st.z;
    return this.gy(x, z) + (st.w >= 1.3 && lz >= -3.7 && lz <= 4.5 && x >= st.x && x <= st.x + st.w ? st.lift : 0);
  }
  isLand(x, z) {
    if (this.site) return this.free(x, z) || !!this.g.world.collide(x, z, 0.4);
    return this.harbor.groundY(x, z) > -0.25;
  }
  free(x, z) {
    if (this.site) {
      const gr = this.site._walkGrid, c = this._gridCell(gr, x, z);
      return c >= 0 && gr.ok[c] === 1;
    }
    const c = this.cell(x, z);
    return c >= 0 && this.ok[c] === 1;
  }
  // Can you stand here (with a little room around you), coming from height y0?
  canStand(x, z, y0) {
    if (!this.free(x, z) || !this.free(x + RADIUS, z) || !this.free(x - RADIUS, z) || !this.free(x, z + RADIUS) || !this.free(x, z - RADIUS)) return false;
    const hNow = this.site ? this.site._walkGrid.gy[this.cell(x, z)] : this.gyA[this.cell(x, z)];
    if (Math.abs(hNow - y0) > STEP + 0.18) return false;
    if (!this.site) {
      for (const id in this.boards) { const b = this.boards[id]; if (b.m.visible && Math.hypot(x - b.x, z - b.z) < 0.78) return false; }
      for (const id in this.npcs) { const n = this.npcs[id]; if (n.here !== false && Math.hypot(x - n.x, z - n.z) < 0.69) return false; }
    } else if (this._port()) {
      for (const id in this._port().people) { const p = this._port().people[id]; if (p.ch.group.visible && Math.hypot(x - p.x, z - p.z) < 0.46) return false; }
    }
    return true;
  }
  // The nearest spot to (x, z) where a person has room to stand.
  snap(x, z) {
    for (let r = 0; r < 6; r += 0.2) for (let a = 0; a < 6.283; a += 0.5) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (this.free(px, pz) && this.free(px + RADIUS, pz) && this.free(px - RADIUS, pz) && this.free(px, pz + RADIUS) && this.free(px, pz - RADIUS)) return { x: px, z: pz };
      if (r === 0) break;
    }
    return { x, z };
  }
  // Distance from world (x, z) to the outer edge of the player's boat hull.
  _hullDist(x, z, ship = this.g.ship) {
    const dx = x - ship.x, dz = z - ship.z;
    const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
    const lz = dx * fx + dz * fz, lx = dx * fz - dz * fx;
    return Math.hypot(Math.max(0, Math.abs(lx) - ship.B * 0.5), Math.max(0, Math.abs(lz) - ship.L * 0.5));
  }
  // Find the nearest walkable landing cell on a grid within `maxDist` of the boat hull.
  _nearestLandingOnGrid(ship, okArr, x0, z0, nx, nz, cell, maxDist) {
    const rad = maxDist + Math.max(ship.L, ship.B) * 0.55 + cell;
    const i0 = Math.max(1, Math.floor((ship.x - rad - x0) / cell));
    const i1 = Math.min(nx - 2, Math.ceil((ship.x + rad - x0) / cell));
    const j0 = Math.max(1, Math.floor((ship.z - rad - z0) / cell));
    const j1 = Math.min(nz - 2, Math.ceil((ship.z + rad - z0) / cell));
    let bestD = maxDist, bx = 0, bz = 0, found = false;
    for (let j = j0; j <= j1; j++) {
      const pz = z0 + (j + 0.5) * cell, row = j * nx;
      for (let i = i0; i <= i1; i++) {
        const c = row + i;
        if (okArr[c] !== 1) continue;
        // Require a breathable 3x3 neighbourhood or at least cardinal clearance so you never spawn wedged in a corner
        if (okArr[c - 1] !== 1 && okArr[c + 1] !== 1) continue;
        if (okArr[c - nx] !== 1 && okArr[c + nx] !== 1) continue;
        const px = x0 + (i + 0.5) * cell;
        const d = this._hullDist(px, pz, ship);
        if (d < bestD) { bestD = d; bx = px; bz = pz; found = true; }
      }
    }
    return found ? { x: bx, z: bz, dist: bestD } : null;
  }
  // Can the player step ashore from their boat right here (Saltwhistle piers/quays or any walkable island)?
  landingNear(ship) {
    if (!ship || Math.abs(ship.speed) > 3.0) return null;
    this._syncStage();
    // 1) Home harbour: any pier, jetty, landing float, quay, or walkable beach
    if (Math.hypot(ship.x, ship.z) < 95) {
      const hit = this._nearestLandingOnGrid(ship, this.ok, X0, Z0, N, N, CELL, 4.1);
      if (hit) return { site: null, x: hit.x, z: hit.z, face: Math.atan2(hit.x - ship.x, hit.z - ship.z), label: 'Step ashore at Saltwhistle' };
    }
    // 2) Outer islands, sandbars, and Coral Quay
    const w = this.g.world;
    if (!w) return null;
    let best = null, bestDist = 4.3;
    const checkProp = (p) => {
      if (!p || p.isle == null || p.isle < 0.8 || !p.group) return;
      const bound = p.port ? 42 : (p.isleR ?? p.r ?? 10) + 12;
      if (Math.hypot(ship.x - p.x, ship.z - p.z) > bound) return;
      const gr = buildIslandGrid(p);
      const hit = this._nearestLandingOnGrid(ship, gr.ok, gr.x0, gr.z0, gr.nx, gr.nz, gr.cell, bestDist);
      if (hit) {
        bestDist = hit.dist;
        const pname = p.name ?? (p.place && PLACES[p.place] ? PLACES[p.place].name : null);
        best = { site: p, x: hit.x, z: hit.z, face: Math.atan2(hit.x - ship.x, hit.z - ship.z), label: pname ? `Go ashore at ${pname}` : 'Go ashore' };
      }
    };
    for (const p of w.fixed) checkProp(p);
    for (const ch of w.chunks.values()) for (const p of ch.props) checkProp(p);
    return best;
  }
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  // Put you ashore. With no place given: where your boat lies, or where the mail boat left you.
  enter(x, z, face, site = null) {
    const s = G.s, pl = this.pl;
    this.site = site ?? null;
    if (this.site) buildIslandGrid(this.site);
    else this._syncStage();
    if (x == null) { const at = s.boat ? this.berth() : ARRIVE; x = at.x; z = at.z; face = s.boat ? Math.PI / 2 : ARRIVE.face; }
    const p = this.snap(x, z);
    pl.x = p.x; pl.z = p.z; pl.y = this.gyNow(p.x, p.z); pl.face = face ?? pl.face; pl.mode = 'walk'; pl.poseOverride = null;
    this.me.group.visible = true;
    this.me.group.position.set(pl.x, pl.y, pl.z); this.me.group.rotation.y = pl.face;
    this.refresh();
  }
  leave() { this.me.group.visible = false; this.near = null; this.site = null; }
  // The port you are standing on (Coral Quay, Ironholm), if any.
  _port() { return this.site ? this.g.portBy?.[this.site.place] ?? null : null; }

  refreshRod() {
    const key = G.s.up.rod + '/' + G.s.up.line;
    if (key === this._rodKey && this.handRod) return;
    this._rodKey = key;
    const vis = this.handRod?.visible ?? false;
    if (this.handRod) disposeObject(this.handRod);
    this.handRod = buildRod(G.s.up.rod, G.s.up.line);
    this.handRod.visible = vis;
    this.handRod.rotation.x = Math.PI / 2 - 0.5;
    this.me.hand.add(this.handRod);
  }

  // Bring boards, lamps, markers and townsfolk in line with the story so far.
  refresh() {
    const s = G.s, q = this.g.quests;
    this.rev = q?.rev ?? -1;
    for (const [id, board] of Object.entries(this.boards)) {
      board.m.visible = !s.open[id];
      board.front?.setOpen(!!s.open[id]);
    }
    this.harbor.setStage(s.stage, s.stage >= 1 ? null : (i) => !!s.lamps[i]);
    this.harbor.setSushiTier?.(s.sushi?.tier ?? 0);
    this.harbor.setHull(s.hull ?? 0.08);
    this.g.landmarks?.refresh();
    for (const id in this.pickups) this.pickups[id].m.visible = !!q?.wants(id);
    this.lampMarks.forEach((m, i) => { m.visible = !!q?.lighting && this.harbor.lamps[i].quest && !s.lamps[i]; });
    for (const id in this.npcs) {
      const n = this.npcs[id];
      n.here = npcAt(id, s) === 'town'; n.ch.group.visible = n.here;     // someone who has not moved to town yet
      const mk = n.here ? q?.marker(id) : null, key = mk ? (mk.ch === '?' && !mk.ready ? '?w' : mk.ch) : null;
      for (const k in n.marks) n.marks[k].visible = k === key;
      n.mark = key ? n.marks[key] : null;
    }
    this.refreshRod();
    this.spots = this._spots();
  }

  // The dialogue box tells us who is talking, so they can turn to you.
  speaking(id) {
    this.speaker = id;
    if (id && (this.npcs[id]?.here || this._port()?.people[id]?.ch.group.visible || this.g.isles?.person(id))) this.talkTo = id;
    else if (!this.g.dialogue.open) this.talkTo = null;
  }

  // ---------------------------------------------------------------------------
  // Things you can do with E
  // ---------------------------------------------------------------------------
  _spots() {
    const s = G.s, g = this.g, q = g.quests, out = [];
    for (const [id, n] of Object.entries(this.npcs)) {
      if (!n.here) continue;
      // Leave a small neutral strip between these two traders and their counters.
      const r = id === 'nell' || id === 'otis' ? 2 : 2.3;
      out.push({ x: n.x, z: n.z, r, person: n, label: `Talk to ${n.d.short}`,
        act: () => { this.talkTo = id; q.talk(id); } });
    }
    for (const id in SHOPS) {
      const p = this.harbor.places[id], open = !!s.open[id];
      const front = this.boards[id].front;
      const label = open ? (id === 'market' ? 'Sell catch' : id === 'tackle' ? 'Buy gear' : `Enter ${SHOPS[id].name}`)
        : front ? 'Read notice' : `Look at ${SHOPS[id].name}`;
      out.push({ x: p.x, z: p.z, r: 2.1, shop: id, front, pri: front ? 0 : 0.5, label,
        act: () => { if (open) g.openShop(id); else { audio.play('error', { volume: 0.5 }); g.hud.showHint(SHOPS[id].closed, 6); } } });
    }
    if ((s.stage ?? 0) >= 1 && this.harbor.places.sushi) {
      const p = this.harbor.places.sushi, su = s.sushi ?? { tier: 0, vault: 0 };
      const ready = Math.floor(su.vault ?? 0);
      const lbl = su.tier >= 1
        ? `Enter Saltwhistle Sushi${ready > 0 ? ` ($${ready.toLocaleString()} ready)` : ''}`
        : 'Inspect Waterfront Lot (For Sale)';
      out.push({ x: p.x, z: p.z, r: 2.4, pri: 0.6, label: lbl, act: () => g.openShop('sushi') });
    }
    for (const id in this.pickups) { const p = this.pickups[id]; if (p.m.visible) out.push({ x: p.x, z: p.z, r: 1.9, pri: -1, label: `Pick up the ${p.d.name}`, act: () => { if (q.pickup(id)) { g.hud.toast(`Picked up: <b>${p.d.name}</b>`, 3); this.refresh(); } } }); }
    if (q.lighting) this.harbor.lamps.forEach(({ x, y, z, quest }, i) => { if (quest && !s.lamps[i]) out.push({ x, z, r: 2.8, pri: -1, label: 'Light the lamp', act: () => { if (q.lamp(i)) { g.fx.spark?.(x, y, z); this.refresh(); } } }); });
    return out;
  }
  interact() {
    if (!this.near || this.pl.mode !== 'walk') return false;
    this.g.fishing.stop(true);        // the rod goes away when you turn to something else
    this.near.act();
    return true;
  }

  // ---------------------------------------------------------------------------
  update(dt, input, t) {
    const g = this.g, pl = this.pl, me = this.me, ashore = g.mode === 'town';
    const homeAshore = ashore && !this.site;
    this._syncStage();
    if (g.quests.rev !== this.rev) this.refresh();
    const nearTown = homeAshore || Math.hypot(g.ship.x, g.ship.z) < 200;
    this.group.visible = nearTown || Math.hypot(g.ship.x, g.ship.z) < 420;

    // ---- Saltwhistle townsfolk ----
    if (nearTown) {
      for (const id in this.npcs) {
        const n = this.npcs[id], talking = homeAshore && this.talkTo === id;
        const greet = homeAshore && !g.dialogue.open && !g.panels.open && !n.d.rod && Math.hypot(pl.x - n.x, pl.z - n.z) < 3.6;
        if (greet && !n.greeting && n.d.outfit.trade && !n.cooldown) {
          n.wave = 0.95;
          n.cooldown = 6;
        }
        n.greeting = greet;
        n.cooldown = Math.max(0, (n.cooldown ?? 0) - dt);
        n.wave = Math.max(0, (n.wave ?? 0) - dt);
        const want = talking || greet ? Math.atan2(pl.x - n.x, pl.z - n.z) : n.home;
        n.face += angDiff(n.face, want) * Math.min(1, dt * 6);
        n.ch.group.rotation.y = n.face;
        n.ch.atWork = !talking && !greet;
        n.ch.gesture = greet ? n.wave : 0;
        n.ch.animate(dt, talking || greet ? 'idle' : n.pose);
        if (n.mark) {
          n.mark.visible = !g.dialogue.open;
          n.mark.position.y = n.y + 2.35 + Math.sin(t * 2.6 + n.x) * 0.1;
          n.mark.scale.setScalar(1 + Math.sin(t * 5.2 + n.x) * 0.05);
        }
      }
      for (const id in this.pickups) { const p = this.pickups[id]; if (p.m.visible && p.spark) { p.spark.position.y = MARK_Y + Math.sin(t * 3 + p.x) * 0.12; p.spark.rotation.y = t * 2; } }
      this.lampMarks.forEach((m, i) => { if (m.visible) m.position.y = this.harbor.lamps[i].y + 1.1 + Math.sin(t * 2.6 + i) * 0.1; });
    }
    if (!ashore) return;

    // ---- you (Saltwhistle or outer island) ----
    let moving = false;
    const busy = input.locked || g.dialogue.open;
    const run = !!input.sprint && !g.fishing.active;
    if (pl.mode === 'walk' && !busy) {
      const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0), iy = (input.up ? 1 : 0) - (input.down ? 1 : 0);
      if (ix || iy) {
        let wx = SCREEN_RIGHT[0] * ix + SCREEN_UP[0] * iy, wz = SCREEN_RIGHT[1] * ix + SCREEN_UP[1] * iy;
        const len = Math.hypot(wx, wz); wx /= len; wz /= len;
        const v = (run ? SPRINT_SPEED : SPEED) * dt;
        const y0 = this.gy(pl.x, pl.z);
        // Straight on if clear; otherwise glide smoothly along obstacles at progressive angles
        for (const a of [0, 0.35, -0.35, 0.72, -0.72, 1.08, -1.08, 1.38, -1.38]) {
          const c = Math.cos(a), sn = Math.sin(a), dx = wx * c - wz * sn, dz = wx * sn + wz * c;
          const k = a === 0 ? 1 : Math.abs(a) < 0.8 ? 0.86 : 0.68;
          if (!this.canStand(pl.x + dx * v * k, pl.z + dz * v * k, y0)) continue;
          pl.x += dx * v * k; pl.z += dz * v * k; moving = true;
          break;
        }
        // Axis-separated wall slide fallback
        if (!moving) {
          if (Math.abs(wx) > 0.15 && this.canStand(pl.x + Math.sign(wx) * v * 0.72, pl.z, y0)) { pl.x += Math.sign(wx) * v * 0.72; moving = true; }
          else if (Math.abs(wz) > 0.15 && this.canStand(pl.x, pl.z + Math.sign(wz) * v * 0.72, y0)) { pl.z += Math.sign(wz) * v * 0.72; moving = true; }
        }
        // A crate or bollard dead ahead: step sideways smoothly if there is a clear gap nearby
        if (!moving) for (const sg of [1, -1]) {
          const sx = -wz * sg, sz = wx * sg;
          let past = false;
          for (let k = 0.25; k <= 1.5 && !past; k += 0.25) {
            if (!this.canStand(pl.x + sx * k, pl.z + sz * k, y0)) break;
            past = this.canStand(pl.x + sx * k + wx * 0.45, pl.z + sz * k + wz * 0.45, y0);
          }
          if (past) { pl.x += sx * v * 0.85; pl.z += sz * v * 0.85; moving = true; break; }
        }
        pl.face += angDiff(pl.face, Math.atan2(wx, wz)) * Math.min(1, dt * (run ? 16 : 14));
      }
    }
    if (g.dialogue.open && this.talkTo) {
      const n = this.g.isles?.person(this.talkTo) ?? (this._port() ? this._port().people[this.talkTo] : this.npcs[this.talkTo]);
      if (n) pl.face += angDiff(pl.face, Math.atan2(n.x - pl.x, n.z - pl.z)) * Math.min(1, dt * 8);
    }
    pl.y = damp(pl.y, this.gyNow(pl.x, pl.z), 16, dt);
    me.group.position.set(pl.x, pl.y, pl.z);
    me.group.rotation.y = pl.face;
    const pose = pl.mode === 'busy' ? pl.poseOverride ?? 'idle' : moving ? (run ? 'run' : 'walk') : 'idle';
    pl.curPose = pose;
    me.animate(dt, pose, 1.15);
    if (moving) { this.stepT -= dt; if (this.stepT <= 0) { this.stepT = run ? 0.20 : 0.30; audio.play('step', { volume: run ? 0.28 : 0.22 }); } }
    this.basket.visible = G.s.hold.some((h) => h.bk) && !this.handRod.visible;

    // ---- what is within reach ----
    const previous = this.near;
    this.near = null;
    if (!busy && pl.mode === 'walk' && (!g.fishing.active || g.fishing.state === 'ready')) {
      let best = 9;
      const pickBest = (sp, d) => {
        if (sp.when && !sp.when()) return;
        if (d >= sp.r) return;
        let score = d + (sp.pri ?? 0);
        // Favour the person/counter ahead in close calls. Preserve quest and cargo priorities.
        if (sp.person || sp.shop) {
          const forward = (sp.x - pl.x) * Math.sin(pl.face) + (sp.z - pl.z) * Math.cos(pl.face);
          score -= 0.22 * forward / Math.max(0.5, d);
          if (sp === previous) score -= 0.16;
        }
        if (score < best) { best = score; this.near = sp; }
      };
      if (!this.site) {
        for (const sp of this.spots) pickBest(sp, Math.hypot(sp.x - pl.x, sp.z - pl.z));
        // unloading the catch and carrying it up (phase J, game/landing.js)
        for (const sp of g.landing?.spots() ?? []) pickBest(sp, sp.hull ? this._hullDist(pl.x, pl.z, g.ship) : Math.hypot(sp.x - pl.x, sp.z - pl.z));
      } else {
        // On-foot quest spots on outer islands (e.g. digging where the X is on Bottle Isle)
        const sSpots = g.quests?.seaSpots?.() ?? [];
        for (const sp of sSpots) {
          if (sp.auto) continue;
          if (sp.onFoot && sp.place === this.site.place) {
            pickBest({ ...sp, pri: -1.5 }, Math.hypot(sp.x - pl.x, sp.z - pl.z));
          } else if (this._port() && sp.place === this.site.place) {
            pickBest({ ...sp, r: 22, pri: -1 }, Math.hypot(sp.x - pl.x, sp.z - pl.z));
          }
        }
        // treasure, folk, ruins and the old light on the islands of the wide sea (world/isles.js)
        for (const sp of g.isles?.footSpots(this.site) ?? []) pickBest(sp, Math.hypot(sp.x - pl.x, sp.z - pl.z));
        // the people on a port's quay, and its trade counter, while ashore there
        const port = this._port();
        if (port) {
          for (const id in port.people) {
            const pp = port.people[id];
            if (!pp.ch.group.visible) continue;
            pickBest({ x: pp.x, z: pp.z, r: 2.5, pri: -0.3, label: `Talk to ${NPCS[id].short}`, act: () => { this.talkTo = id; g.quests.talk(id); } }, Math.hypot(pp.x - pl.x, pp.z - pl.z));
          }
          if (port.open) {
            const { x: sx, z: sz, label } = port.stall;
            pickBest({ x: sx, z: sz, r: 2.8, pri: 0.2, label, act: () => port.openTrade() }, Math.hypot(sx - pl.x, sz - pl.z));
          }
        }
      }
      // Board your boat whenever you stand close enough to its actual moored hull
      if (G.s.boat) {
        const hd = this._hullDist(pl.x, pl.z, g.ship);
        pickBest({ r: 4.6, pri: 0.4, label: `Board the ${g.ship.stats.ship.name}`, act: () => g.setSail() }, hd);
      }
    }
  }

  // Where the camera should look, and how closely.
  view(out) {
    const pl = this.pl;
    out.x = pl.x; out.y = pl.y; out.z = pl.z; out.vh = 23;
    if (this.g.dialogue.open && this.talkTo) {
      const n = this.g.isles?.person(this.talkTo) ?? (this._port() ? this._port().people[this.talkTo] : this.npcs[this.talkTo]);
      if (n) { out.x = (pl.x + n.x) / 2; out.z = (pl.z + n.z) / 2; out.vh = 15; }
    }
    return out;
  }
}

export { BERTH, ARRIVE };
