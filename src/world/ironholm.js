// Ironholm: Hattie Flint's smelter on a black rock at the edge of the open blue (chapter 4).
// Built like Coral Quay (world/ports.js): a fixed prop the world gathers into its collision and island lists,
// a stone quay with a jetty on the +z side, and the people who stand on it. You step ashore from the jetty
// (town.landingNear) and trade at Hattie's counter (ui/panels.js, tab 'iron'): she buys fish, sells iron and
// lamp oil, and once the salt run is done (quest 27) she buys timber and stone too, dearer than Marlow sells them.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { buildCharacter } from '../models/character.js';
import { townhouse, shopSign, signMesh, stall, crate, barrel, bollard, piling, lampPost, ropeCoil, HARBOR_COLORS as C, QY } from '../models/harbor.js';
import { NPCS, npcAt } from '../data/story.js';
import { PLACES } from './landmarks.js';
import { glyph } from './town.js';
import { G, saveGame } from '../game/state.js';
import { audio } from '../audio/audio.js';
import { makeRng, TAU, shade, angDiff } from '../util.js';

const R = 19;                      // the island, out to the waterline
const JETTY = { x: 0, z0: 12.5, z1: 30, hw: 1.3 };
const GOLD = 0xffcf5c;
const STALL = { x: -3.6, z: 9.6 }; // Hattie's counter on the quay, from the island's centre
const CHIMNEY = { x: 5.4, y: QY + 11.2, z: -4.6 };

function buildIsland(rnd) {
  const b = new Builder(), ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  const rock = 0x3a3d42, cinder = 0x5a554e, n = 30;
  const ring = (rad, y, wob) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = rad * (1 + Math.sin(a * 4 + 0.3) * wob * 0.5 + Math.cos(a * 7 - 1.4) * wob * 0.3 + (rnd() - 0.5) * wob * 0.4); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
  const r0 = ring(R, -0.9, 0.14), r1 = ring(R * 0.9, 0.9, 0.12), r2 = ring(R * 0.78, QY - 0.05, 0.07), r3 = ring(R * 0.32, QY, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.surf(SURF.ROCK).quad(r0[i], r0[j], r1[j], r1[i], shade(rock, 0.85 + rnd() * 0.2));
    b.surf(SURF.DIRT).quad(r1[i], r1[j], r2[j], r2[i], shade(cinder, 0.88 + rnd() * 0.14));
    b.surf(SURF.DIRT).quad(r2[i], r2[j], r3[j], r3[i], shade(cinder, 0.98 + rnd() * 0.1));
  }
  b.surf(SURF.DIRT).poly(r3, shade(cinder, 1.02));
  b.surf(0);
  // black basalt crags round the back of the rock: you cannot walk through them
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8 - 0.5) * 2.4 + (rnd() - 0.5) * 0.2, d = R * (0.74 + rnd() * 0.12), hgt = 2 + rnd() * 3.5;
    b.with(SURF.ROCK, () => b.cyl(Math.cos(a) * d, QY - 0.6, Math.sin(a) * d, 1.6 + rnd() * 0.9, 0.6 + rnd() * 0.5, hgt, shade(rock, 0.8 + rnd() * 0.25), 6, { phase: rnd() * 3 }), 0.8);
  }
  // the stone quay on the jetty side, and its yard
  b.with(SURF.STONE, () => b.box(0, -1.2, 10.2, 16, QY + 1.2, 4.4, 0x6a6e74, { noBottom: true }), 0.8);
  b.with(SURF.STONE, () => b.box(0, QY, 10.2, 16.2, 0.06, 4.6, 0x8a8e94), 0.8);
  b.with(SURF.STONE, () => b.box(0, QY - 0.04, 3.6, 14, 0.08, 9, 0x7a766e), 0.8);
  for (const x of [-7.2, -2.6, 2.6, 7.2]) bollard(b, x, QY, 12.1);
  // the jetty
  for (let z = JETTY.z0 + 1; z <= JETTY.z1; z += 2.5) for (const s of [-1, 1]) piling(b, s * (JETTY.hw - 0.1), z, QY + 0.15);
  b.with(SURF.PLANK_H, () => b.box(0, QY - 0.18, (JETTY.z0 + JETTY.z1) / 2, JETTY.hw * 2, 0.18, JETTY.z1 - JETTY.z0, 0x6e5a48), 0.6);
  for (const z of [17, 23, 28.5]) { bollard(b, JETTY.hw - 0.25, QY, z); bollard(b, -JETTY.hw + 0.25, QY, z); }
  ropeCoil(b, 0.5, QY, 26);
  // the smelter: a squat stone shed with a tall brick chimney and a furnace glowing in its open door
  b.push().move(4.6, QY, -2.6);
  b.with(SURF.STONE, () => b.box(0, 0, 0, 7.4, 4.2, 6.2, 0x5e5a56, { noBottom: true }), 0.8);
  b.with(SURF.METAL, () => { b.push().move(0, 4.2, 0).rotZ(0.32); b.box(-1.9, 0, 0, 4.6, 0.16, 6.8, 0x4a4f57); b.pop(); b.push().move(0, 4.2, 0).rotZ(-0.32); b.box(1.9, 0, 0, 4.6, 0.16, 6.8, 0x4a4f57); b.pop(); }, 0.9);
  b.with(SURF.BRICK, () => b.box(0.8, 3.4, -2, 1.5, 6.6, 1.5, 0x7a3f30), 1);
  b.box(0.8, 10, -2, 1.8, 0.3, 1.8, 0x3a2a24);
  b.box(-1.2, 0, 3.12, 2.2, 2.6, 0.08, 0x1a1210);
  b.pop();
  // the furnace's glow: its own mesh, so it can be lit
  const glowB = new Builder();
  glowB.box(4.6 - 1.2, QY + 0.1, -2.6 + 3.18, 1.9, 1.5, 0.04, 0xff8a2a);
  glowB.box(4.6 - 1.2, QY + 1.6, -2.6 + 3.18, 1.4, 0.6, 0.04, 0xffb84a);
  // Hattie's cottage, and the sign over the smelter door
  townhouse(b, ctx, { x: -6.0, y: QY, z: -0.4, w: 4.6, d: 4.8, floors: 1, fh: 2.6, wall: 0x9aa0a6, roof: 0x3b3f45, door: 0x7a3f30, shut: 0x7a3f30, boxes: false, seed: 3, gable: 'front', rh: 2.0, dormers: false, smoke: false });
  b.push().move(4.6, 0, -2.6 + 3.2);
  shopSign(b, ctx, 'FLINT IRONWORKS', 0, QY + 3.25, 0.02, 4.2, 0.46, { bg: 0x3b2a22 });
  b.pop();
  // Hattie's counter, the iron she sells and the barrels of oil
  b.push().move(STALL.x, 0, STALL.z).rotY(0.15); stall(b, 0, 0, 0, 0x3b3f45, 0xc0392b, 2); b.pop();
  for (let i = 0; i < 6; i++) for (let k = 0; k < 3 - (i % 2); k++) b.with(SURF.METAL, () => b.box(1.6 + (i % 3) * 0.5, QY + Math.floor(i / 3) * 0.2, 8.6 + k * 0.32, 0.42, 0.18, 0.26, shade(0x6a7078, 0.9 + ((i + k) % 3) * 0.06)), 1.2);
  for (let i = 0; i < 6; i++) barrel(b, 5.4 + (i % 3) * 0.75, QY, 8.4 + Math.floor(i / 3) * 0.8, 0.32, 0.85, i % 2 ? 0x2a3a4a : 0x3a4a3a);
  // ore and coal heaps by the smelter
  for (let i = 0; i < 14; i++) b.sphere(-0.4 + (rnd() - 0.5) * 2.6, QY + 0.1, -4.4 + (rnd() - 0.5) * 1.6, 0.4 + rnd() * 0.3, i % 2 ? 0x8a4a2a : 0x6a3a22, 5, 0.3 + rnd() * 0.2);
  for (let i = 0; i < 10; i++) b.sphere(9.2 + (rnd() - 0.5) * 2, QY + 0.1, -0.8 + (rnd() - 0.5) * 1.6, 0.35 + rnd() * 0.3, 0x1f2024, 5, 0.25 + rnd() * 0.2);
  // tough little tufts of grass and heather where the cinders let them
  for (let i = 0; i < 26; i++) {
    const a = rnd() * TAU, d = 6 + rnd() * (R * 0.72 - 6), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (z > 5 && Math.abs(x) < 9) continue;                         // not on the quay
    if (x > 0.5 && x < 9 && z > -6.5 && z < 1) continue;             // not in the smelter
    const col = [0x5a6a3a, 0x6a7a42, 0x6e5a5e, 0x4f5f36][i % 4];
    for (let k = 0; k < 3; k++) {
      const r = 0.22 + rnd() * 0.18;
      b.surf(SURF.LEAF).sphere(x + (rnd() - 0.5) * 0.6, QY + r * 0.5, z + (rnd() - 0.5) * 0.6, r, shade(col, 0.9 + rnd() * 0.2), 5, r * 1.1, r, { rings: 3 });
    }
    b.surf(0);
  }
  crate(b, 0.6, QY, 7.6, 0.6, 0x7a6a52); crate(b, 0.1, QY, 7.1, 0.5, 0x6a5a42);
  // a hand crane at the head of the quay, for the heavy loads
  b.push().move(-7.6, QY, 9.8);
  b.with(SURF.METAL, () => b.box(0, 0, 0, 0.9, 0.5, 0.9, 0x3b3f45), 1); b.box(0, 0.5, 0, 0.25, 3.6, 0.25, 0x4a4f57);
  b.push().move(0, 3.9, 0).rotY(0.6); b.box(0, 0, 1.1, 0.18, 0.18, 2.8, 0x4a4f57); b.box(0, -0.7, 2.4, 0.03, 1.4, 0.03, 0x2a2a2e); b.box(0, -1.45, 2.4, 0.18, 0.18, 0.12, 0x2a2a2e); b.pop();
  b.pop();
  lampPost(b, ctx, -7.6, QY, 12.0); lampPost(b, ctx, 7.6, QY, 12.0); lampPost(b, ctx, JETTY.hw - 0.2, QY, JETTY.z1 - 0.6, 2.8);
  const group = b.build();
  for (const sg of ctx.signs) if (typeof document !== 'undefined') group.add(signMesh(sg));
  const glow = new THREE.Mesh(glowB.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  glow.name = 'glow'; glow.userData.noWalkBlock = true;
  group.add(glow);
  return { group, lamps: ctx.lamps };
}

export class Ironholm {
  constructor(game) {
    this.g = game;
    this.near = false;
    this.place = 'ironholm';
    this.port = 'iron';
    this.props = game.landmarks.props;
    const p = PLACES.ironholm, rnd = makeRng(9191);
    this.at = p;
    const isl = buildIsland(rnd);
    isl.group.position.set(p.x, 0, p.z);
    game.scene.add(isl.group);
    this.group = isl.group;
    this.props.push({ group: isl.group, x: p.x, z: p.z, r: R * 0.84, isle: 1, isleR: R, ph: 0, place: 'ironholm', port: 'iron' });
    for (let z = JETTY.z0 + 2; z <= JETTY.z1; z += 3) this.props.push({ group: new THREE.Group(), x: p.x, z: p.z + z, r: 1.6, isle: null, ph: 0, noSurf: true });
    this.props.push({ group: new THREE.Group(), x: p.x, z: p.z + (JETTY.z0 + JETTY.z1) / 2, r: 0, box: { x: p.x, z: p.z + (JETTY.z0 + JETTY.z1) / 2, hx: JETTY.hw, hz: (JETTY.z1 - JETTY.z0) / 2, noSurf: true }, isle: null, ph: 0 });
    p.r = R;
    for (const l of isl.lamps) this.props.push({ group: new THREE.Group(), x: l.x + p.x, z: l.z + p.z, r: 0, isle: null, ph: 0, light: { y: l.y, color: 0xffc27a, range: 9 } });
    // the furnace throws a warm light across the yard
    this.props.push({ group: new THREE.Group(), x: p.x + 3.4, z: p.z + 1.2, r: 0, isle: null, ph: 0, light: { y: QY + 1.2, color: 0xff8a3a, range: 14 } });
    this.stall = { x: p.x + STALL.x, z: p.z + STALL.z + 1.4, label: 'Trade at Hattie\'s counter' };

    // smoke from the chimney
    const smokeMat = new THREE.MeshLambertMaterial({ color: 0x9a948c }), geo = new THREE.IcosahedronGeometry(0.6, 0);
    this.puffs = Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(geo, smokeMat); m.castShadow = false; game.scene.add(m); return { m, off: i / 6 }; });

    this.people = {};
    const spots = { hattie: [STALL.x + 2.2, STALL.z + 1.1, 0.35, 'idle'] };
    for (const [id, [x, z, face, pose]] of Object.entries(spots)) {
      const ch = buildCharacter(NPCS[id].outfit, NPCS[id].scale ?? 1);
      ch.group.position.set(p.x + x, QY, p.z + z); ch.group.rotation.y = face;
      game.scene.add(ch.group);
      const marks = { '!': glyph('!', GOLD), '?': glyph('?', GOLD), '?w': glyph('?', 0x9fb2c4) };
      for (const m of Object.values(marks)) { m.visible = false; m.position.set(p.x + x, QY + 2.35, p.z + z); game.scene.add(m); }
      this.people[id] = { id, ch, pose, marks, x: p.x + x, z: p.z + z };
    }
    this.refresh();
  }

  get open() { return !!G.s.flags.ironholm; }
  present() { return Object.keys(this.people).filter((id) => npcAt(id, G.s) === this.port); }

  refresh() {
    const s = G.s, q = this.g.quests;
    for (const id in this.people) {
      const pp = this.people[id], here = npcAt(id, s) === this.port;
      pp.ch.group.visible = here;
      const mk = here ? q?.marker(id) : null, key = mk ? (mk.ch === '?' && !mk.ready ? '?w' : mk.ch) : null;
      for (const k in pp.marks) pp.marks[k].visible = k === key;
      pp.mark = key ? pp.marks[key] : null;
    }
    this._rev = q?.rev;
  }

  openTrade() {
    const g = this.g, p = g.panels;
    g.fishing.stop(true);
    if (!G.s.flags.tIron) { G.s.flags.tIron = true; g.hud.showHint('Hattie sells iron and lamp oil by the load, and buys fish. Cargo rides in your hold.', 8); }
    p.onHarborClose = null;
    p.openHarbor('iron');
    saveGame();
  }
  async talk(id) {
    const g = this.g, p = g.panels;
    p.onHarborClose = null; p.closeHarbor();
    await g.quests.talk(id);
  }

  update(dt, t) {
    const g = this.g;
    if (g.quests.rev !== this._rev) this.refresh();
    if (Math.hypot(g.at.x - this.at.x, g.at.z - this.at.z) > 260) { for (const s of this.puffs) s.m.visible = false; return; }
    const wx = Math.sin(g.weather?.windDir ?? 0), wz = Math.cos(g.weather?.windDir ?? 0), wind = g.weather?.wind ?? 0.3;
    for (const s of this.puffs) {
      const a = (t * 0.16 + s.off) % 1;
      const sc = (0.4 + a * 1.6) * (a > 0.7 ? (1 - a) / 0.3 : 1) * Math.min(1, a * 8);
      s.m.visible = true;
      s.m.position.set(this.at.x + CHIMNEY.x + wx * a * a * (3 + wind * 8) + Math.sin(a * 9 + s.off * 20) * 0.2, CHIMNEY.y + a * 5, this.at.z + CHIMNEY.z + wz * a * a * (3 + wind * 8));
      s.m.scale.setScalar(Math.max(0.001, sc));
    }
    for (const id in this.people) {
      const pp = this.people[id];
      if (!pp.ch.group.visible) continue;
      const talking = g.mode === 'town' && g.town.site?.place === this.place && g.town.talkTo === id;
      if (talking) pp.ch.group.rotation.y += angDiff(pp.ch.group.rotation.y, Math.atan2(g.town.pl.x - pp.x, g.town.pl.z - pp.z)) * Math.min(1, dt * 6);
      pp.ch.animate(dt, pp.pose);
      if (pp.mark) {
        pp.mark.visible = !g.dialogue.open;
        pp.mark.position.y = QY + 2.35 + Math.sin(t * 2.6 + pp.x) * 0.1;
        pp.mark.scale.setScalar(1 + Math.sin(t * 5.2) * 0.05);
      }
    }
  }
}
