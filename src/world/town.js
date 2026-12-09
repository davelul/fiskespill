// Saltwhistle on foot: the player walking the quays, the people with something
// to say, shop doors, things to pick up, lamps to light, and fishing from the
// pier. The static town is one merged mesh, so where you can walk is worked
// out once from that mesh: anything standing knee-to-head high is in the way.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { buildCharacter, OUTFITS } from '../models/character.js';
import { buildRod } from '../models/boatparts.js';
import { G } from '../game/state.js';
import { NPCS, PICKUPS, SHOPS, npcAt } from '../data/story.js';
import { audio } from '../audio/audio.js';
import { clamp, damp, angDiff, shade } from '../util.js';

const CELL = 0.4, X0 = -62, Z0 = -62, N = 340;           // the walk grid covers the whole island and its piers
const STEP = 0.55;                                        // tallest step a person takes without a stair
const LOW = 0.45, HIGH = 1.9;                             // geometry between these heights above the ground blocks the way
const SPEED = 4.6, RADIUS = 0.27;
const SCREEN_UP = [-Math.SQRT1_2, -Math.SQRT1_2], SCREEN_RIGHT = [Math.SQRT1_2, -Math.SQRT1_2];
const BERTH = { x: 41.5, z: 56 };                         // where you step on and off a ship too wide for the landing stage
const ARRIVE = { x: 38.9, z: 11.4, face: -2.4 };           // where the mail boat leaves you
const GOLD = 0xffcf5c;
const MARK_Y = 1.35;                                       // how high the marker floats over a thing to pick up
const MARK_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });

const ci = (v, o) => Math.floor((v - o) / CELL);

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
  return g;
}

export class Town {
  constructor(game) {
    this.g = game;
    this.harbor = game.harbor;
    this.group = new THREE.Group();
    this.group.name = 'town';
    game.scene.add(this.group);
    this._grid();

    // ---- you ----
    this.pl = { x: ARRIVE.x, z: ARRIVE.z, y: 1.6, face: ARRIVE.face, mode: 'walk', poseOverride: null };
    this.me = buildCharacter(OUTFITS.player);
    this.group.add(this.me.group);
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
      this.boards[id] = { m, x: bx, z: bz };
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
  // Where you step on and off your boat: down on the float beside it, or up on the pier when the float is put away.
  berth() {
    const st = this.harbor.stage;
    return st.w >= 1.3 ? { x: st.x + st.w - 0.6, z: st.z, float: true } : BERTH;
  }
  cell(x, z) { const i = ci(x, X0), j = ci(z, Z0); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; }
  gy(x, z) { return this.harbor.groundY(x, z); }
  // The same, with the float riding the swell.
  gyNow(x, z) {
    const st = this.harbor.stage, lz = z - st.z;
    return this.gy(x, z) + (st.w >= 1.3 && lz >= -3.7 && lz <= 4.5 && x >= st.x && x <= st.x + st.w ? st.lift : 0);
  }
  free(x, z) { const c = this.cell(x, z); return c >= 0 && this.ok[c] === 1; }
  // Can you stand here (with a little room around you), coming from height y0?
  canStand(x, z, y0) {
    if (!this.free(x, z) || !this.free(x + RADIUS, z) || !this.free(x - RADIUS, z) || !this.free(x, z + RADIUS) || !this.free(x, z - RADIUS)) return false;
    if (Math.abs(this.gyA[this.cell(x, z)] - y0) > STEP + 0.15) return false;
    for (const id in this.boards) { const b = this.boards[id]; if (b.m.visible && Math.hypot(x - b.x, z - b.z) < 0.95) return false; }
    for (const id in this.npcs) { const n = this.npcs[id]; if (n.here !== false && Math.hypot(x - n.x, z - n.z) < 0.6) return false; }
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
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  // Put you ashore. With no place given: where your boat lies, or where the mail boat left you.
  enter(x, z, face) {
    const s = G.s, pl = this.pl;
    this._syncStage();
    if (x == null) { const at = s.boat ? this.berth() : ARRIVE; x = at.x; z = at.z; face = s.boat ? Math.PI / 2 : ARRIVE.face; }
    const p = this.snap(x, z);
    pl.x = p.x; pl.z = p.z; pl.y = this.gyNow(p.x, p.z); pl.face = face ?? pl.face; pl.mode = 'walk'; pl.poseOverride = null;
    this.me.group.visible = true;
    this.me.group.position.set(pl.x, pl.y, pl.z); this.me.group.rotation.y = pl.face;
    this.refresh();
  }
  leave() { this.me.group.visible = false; this.near = null; }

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
    for (const id in this.boards) this.boards[id].m.visible = !s.open[id];
    this.harbor.setStage(s.stage, s.stage >= 1 ? null : (i) => !!s.lamps[i]);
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
    if (id && this.npcs[id]?.here) this.talkTo = id;
    else if (!this.g.dialogue.open) this.talkTo = null;
  }

  // ---------------------------------------------------------------------------
  // Things you can do with E
  // ---------------------------------------------------------------------------
  _spots() {
    const s = G.s, g = this.g, q = g.quests, out = [];
    for (const id in this.npcs) { const n = this.npcs[id]; if (!n.here) continue; out.push({ x: n.x, z: n.z, r: 2.3, label: `Talk to ${n.d.short}`, act: () => { this.talkTo = id; q.talk(id); } }); }
    for (const id in SHOPS) {
      const p = this.harbor.places[id], open = !!s.open[id];
      out.push({ x: p.x, z: p.z, r: 2.1, pri: 0.5, label: open ? (id === 'market' ? 'Sell your catch at the fish market' : `Enter ${SHOPS[id].name}`) : `Look at ${SHOPS[id].name}`,
        act: () => { if (open) g.openShop(id); else { audio.play('error', { volume: 0.5 }); g.hud.showHint(SHOPS[id].closed, 6); } } });
    }
    if (s.boat) {
      const bt = this.berth(), board = { pri: 0.5, label: `Board the ${g.ship.stats.ship.name}`, act: () => g.setSail() };
      // down on the float you step aboard from its outer edge; the pier above is out of reach of the boat
      if (bt.float) out.push({ ...board, x: bt.x + 0.6, z: bt.z, r: 2.8, when: () => this.pl.y < 1.0 });
      else out.push({ ...board, x: bt.x + 0.6, z: bt.z, r: 3.4 });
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
    this._syncStage();
    if (g.quests.rev !== this.rev) this.refresh();
    const nearTown = ashore || Math.hypot(g.ship.x, g.ship.z) < 200;
    this.group.visible = nearTown || Math.hypot(g.ship.x, g.ship.z) < 420;
    if (!nearTown) return;

    // ---- the people ----
    for (const id in this.npcs) {
      const n = this.npcs[id], talking = ashore && this.talkTo === id;
      const want = talking ? Math.atan2(pl.x - n.x, pl.z - n.z) : n.home;
      n.face += angDiff(n.face, want) * Math.min(1, dt * 6);
      n.ch.group.rotation.y = n.face;
      n.ch.animate(dt, talking ? 'idle' : n.pose);
      if (n.mark) {
        n.mark.visible = !g.dialogue.open;
        n.mark.position.y = n.y + 2.35 + Math.sin(t * 2.6 + n.x) * 0.1;
        n.mark.scale.setScalar(1 + Math.sin(t * 5.2 + n.x) * 0.05);
      }
    }
    for (const id in this.pickups) { const p = this.pickups[id]; if (p.m.visible && p.spark) { p.spark.position.y = MARK_Y + Math.sin(t * 3 + p.x) * 0.12; p.spark.rotation.y = t * 2; } }
    this.lampMarks.forEach((m, i) => { if (m.visible) m.position.y = this.harbor.lamps[i].y + 1.1 + Math.sin(t * 2.6 + i) * 0.1; });
    if (!ashore) return;

    // ---- you ----
    let moving = false;
    const busy = input.locked || g.dialogue.open;
    if (pl.mode === 'walk' && !busy) {
      const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0), iy = (input.up ? 1 : 0) - (input.down ? 1 : 0);
      if (ix || iy) {
        let wx = SCREEN_RIGHT[0] * ix + SCREEN_UP[0] * iy, wz = SCREEN_RIGHT[1] * ix + SCREEN_UP[1] * iy;
        const len = Math.hypot(wx, wz); wx /= len; wz /= len;
        const v = SPEED * dt, y0 = this.gyA[this.cell(pl.x, pl.z)] ?? pl.y;
        // straight on if you can; otherwise slip round whatever is in the way
        for (const a of [0, 0.7, -0.7, 1.25, -1.25]) {
          const c = Math.cos(a), sn = Math.sin(a), dx = wx * c - wz * sn, dz = wx * sn + wz * c, k = a ? 0.75 : 1;
          if (!this.canStand(pl.x + dx * v * k, pl.z + dz * v * k, y0)) continue;
          pl.x += dx * v * k; pl.z += dz * v * k; moving = true;
          break;
        }
        // a crate or a bollard dead ahead: step sideways if there is a way past within a pace or two
        if (!moving) for (const sg of [1, -1]) {
          const sx = -wz * sg, sz = wx * sg;
          let past = false;
          for (let k = 0.3; k <= 1.5 && !past; k += 0.3) {
            if (!this.canStand(pl.x + sx * k, pl.z + sz * k, y0)) break;
            past = this.canStand(pl.x + sx * k + wx * 0.5, pl.z + sz * k + wz * 0.5, y0);
          }
          if (past) { pl.x += sx * v * 0.8; pl.z += sz * v * 0.8; moving = true; break; }
        }
        pl.face += angDiff(pl.face, Math.atan2(wx, wz)) * Math.min(1, dt * 14);
      }
    }
    if (g.dialogue.open && this.talkTo) { const n = this.npcs[this.talkTo]; pl.face += angDiff(pl.face, Math.atan2(n.x - pl.x, n.z - pl.z)) * Math.min(1, dt * 8); }
    pl.y = damp(pl.y, this.gyNow(pl.x, pl.z), 16, dt);
    me.group.position.set(pl.x, pl.y, pl.z);
    me.group.rotation.y = pl.face;
    const pose = pl.mode === 'busy' ? pl.poseOverride ?? 'idle' : moving ? 'walk' : 'idle';
    pl.curPose = pose;
    me.animate(dt, pose, 1.15);
    if (moving) { this.stepT -= dt; if (this.stepT <= 0) { this.stepT = 0.3; audio.play('step', { volume: 0.22 }); } }
    this.basket.visible = G.s.hold.some((h) => h.bk) && !this.handRod.visible;

    // ---- what is within reach ----
    this.near = null;
    if (!busy && pl.mode === 'walk' && (!g.fishing.active || g.fishing.state === 'ready')) {
      let best = 9;
      for (const sp of this.spots) {
        const d = Math.hypot(sp.x - pl.x, sp.z - pl.z);
        if (sp.when && !sp.when()) continue;
        if (d < sp.r && d + (sp.pri ?? 0) < best) { best = d + (sp.pri ?? 0); this.near = sp; }
      }
    }
  }

  // Where the camera should look, and how closely.
  view(out) {
    const pl = this.pl;
    out.x = pl.x; out.y = pl.y; out.z = pl.z; out.vh = 23;
    if (this.g.dialogue.open && this.talkTo) { const n = this.npcs[this.talkTo]; out.x = (pl.x + n.x) / 2; out.z = (pl.z + n.z) / 2; out.vh = 15; }
    return out;
  }
}

export { BERTH, ARRIVE };
