// Coral Quay: Marlow's little trading port out in Coral Gardens (chapter 3), and the boat aground on
// Pike Reef that Marlow sends you to tow in (quest 20).
// The island is a fixed prop like the landmarks (world/landmarks.js), so the world gathers it into its
// collision and island lists. Come in slow alongside the jetty and E ties you up: the port's counter
// opens (ui/panels.js, tab 'coral') with the people there, Marlow's fish trade and his timber and stone.

import * as THREE from 'three';
import { Builder, SURF, disposeObject } from '../render/builder.js';
import { PROPS } from '../models/props.js';
import { settle, flamingo } from '../models/critters.js';
import { buildCharacter } from '../models/character.js';
import { buildBoat } from '../models/boat.js';
import { townhouse, shopSign, signMesh, stall, crate, barrel, sack, bollard, piling, lampPost, roundTree, bush, ropeCoil, HARBOR_COLORS as C, QY, flowers } from '../models/harbor.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { ZONES } from '../data/zones.js';
import { NPCS, npcAt } from '../data/story.js';
import { PLACES } from './landmarks.js';
import { glyph } from './town.js';
import { G, saveGame } from '../game/state.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { makeRng, TAU, shade, clamp, damp, angDiff, lerp } from '../util.js';

const R = 17;                     // the island, out to the waterline
const JETTY = { x: 0, z0: 11.5, z1: 29, hw: 1.3 };
const ROPE = 7.5;                  // tow line, stern to bow
const GOLD = 0xffcf5c;
const DORY_COL = { hull: 0x3f8f8a, bottom: 0x7a2b24, stripe: 0xf4efe2, deck: 0xc49a66, cabin: 0xf4efe2, roof: 0xd9402e, trim: 0x22323f };

// The island with its quay, three houses, Marlow's stall, lemon trees and what is left of the old fort.
function buildIsland(rnd) {
  const b = new Builder(), ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  const sand = 0xe8d49a, grass = 0x7fc45a, n = 28;
  const ring = (rad, y, wob) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = rad * (1 + Math.sin(a * 3 + 0.7) * wob * 0.45 + Math.cos(a * 5 - 1.1) * wob * 0.25 + (rnd() - 0.5) * wob * 0.3); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
  const r0 = ring(R, -0.9, 0.12), r1 = ring(R * 0.86, 0.5, 0.1), r2 = ring(R * 0.74, QY - 0.05, 0.06), r3 = ring(R * 0.3, QY, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.surf(SURF.SAND).quad(r0[i], r0[j], r1[j], r1[i], shade(sand, 0.92 + rnd() * 0.1));
    b.surf(SURF.GRASS).quad(r1[i], r1[j], r2[j], r2[i], shade(grass, 0.9 + rnd() * 0.12));
    b.surf(SURF.GRASS).quad(r2[i], r2[j], r3[j], r3[i], shade(grass, 1.0 + rnd() * 0.1));
  }
  b.poly(r3, shade(grass, 1.05));
  b.surf(0);
  // the stone quay on the jetty side, and its paving
  b.with(SURF.STONE, () => b.box(0, -1.2, 9.6, 15, QY + 1.2, 4.2, C.stoneA, { noBottom: true }), 0.8);
  b.with(SURF.STONE, () => b.box(0, QY, 9.6, 15.2, 0.06, 4.4, C.cap), 0.8);
  b.with(SURF.STONE, () => b.box(0, QY - 0.04, 3.5, 13, 0.08, 8, 0xc9bfa8), 0.8);
  for (const x of [-6.8, -2.5, 2.5, 6.8]) bollard(b, x, QY, 11.4);
  // the jetty
  for (let z = JETTY.z0 + 1; z <= JETTY.z1; z += 2.5) for (const s of [-1, 1]) piling(b, s * (JETTY.hw - 0.1), z, QY + 0.15);
  b.with(SURF.PLANK_H, () => b.box(0, QY - 0.18, (JETTY.z0 + JETTY.z1) / 2, JETTY.hw * 2, 0.18, JETTY.z1 - JETTY.z0, C.woodA), 0.6);
  for (const z of [16, 22, 27.5]) { bollard(b, JETTY.hw - 0.25, QY, z); bollard(b, -JETTY.hw + 0.25, QY, z); }
  ropeCoil(b, 0.5, QY, 25); crate(b, -0.6, QY, 14.2, 0.55);
  // houses along the back of the quay, painted the colours of the fruit
  townhouse(b, ctx, { x: -5.6, y: QY, z: 1.2, w: 4.6, d: 5.2, floors: 2, fh: 2.4, wall: 0xf2c4a0, roof: 0xc4573a, door: 0x3f8f8a, shut: 0x3f8f8a, boxes: true, seed: 2, gable: 'front', rh: 2.3, dormers: false });
  townhouse(b, ctx, { x: 0.2, y: QY, z: 0.6, w: 5.4, d: 5.6, floors: 2, fh: 2.6, wall: 0xf5e6a0, roof: 0xc4573a, door: 0x34506b, shut: 0x34506b, boxes: true, seed: 4, gable: 'side', rh: 2.4, dormers: false, smoke: true });
  townhouse(b, ctx, { x: 6.0, y: QY, z: 1.4, w: 4.4, d: 5.0, floors: 2, fh: 2.4, wall: 0x9fd6c8, roof: 0x8c3a30, door: 0xf2c230, shut: 0xf4efe2, boxes: false, seed: 1, gable: 'front', rh: 2.2, dormers: false });
  b.push().move(0.2, 0, 3.45);
  shopSign(b, ctx, 'QUINCE & CO.', 0, QY + 2.64, 0.02, 3.4, 0.42, { bg: 0x2f6f4a });
  b.pop();
  // Marlow's stall of lemons, and the goods he trades
  b.push().move(-3.4, 0, 9.2).rotY(0.2); stall(b, 0, 0, 0, 0xf2c230, 0xf4efe2, 0); b.pop();
  for (let i = 0; i < 4; i++) b.with(SURF.PLANK_H, () => b.box(4.6, QY + i * 0.22, 8.2 + (i % 2) * 0.1, 2.6, 0.2, 1.2, shade(0xc9a66b, 0.92 + (i % 3) * 0.05)), 0.6);  // timber
  for (let i = 0; i < 5; i++) b.with(SURF.STONE, () => b.box(6.4 + (i % 2) * 0.7, QY + Math.floor(i / 2) * 0.45, 9.8 - (i % 3) * 0.5, 0.65, 0.45, 0.6, shade(C.stoneC, 0.9 + (i % 3) * 0.06)), 0.8);  // stone
  barrel(b, -6.9, QY, 9.1); barrel(b, -6.5, QY, 10.0, 0.3, 0.8, 0x7a5236); sack(b, -1.2, QY, 10.6, 0xe8d070); crate(b, 1.5, QY, 8.7, 0.6, 0xe0a83a);
  lampPost(b, ctx, -7.2, QY, 11.2); lampPost(b, ctx, 7.2, QY, 11.2); lampPost(b, ctx, JETTY.hw - 0.2, QY, JETTY.z1 - 0.6, 2.8);
  // lemon trees behind the houses, with the fruit on
  for (const [x, z, s] of [[-9.5, -4.5, 0.85], [-3, -7.5, 1], [4, -8, 0.9], [9.5, -3.5, 0.8], [-10.5, 3.5, 0.7]]) {
    roundTree(b, x, QY, z, s, 1);
    const lr = makeRng(Math.round(x * 31 + z * 7));
    for (let i = 0; i < 9; i++) { const a = lr() * TAU, h = 2.3 + lr() * 1.4; b.sphere(x + Math.cos(a) * 1.35 * s, QY + h * s, z + Math.sin(a) * 1.35 * s, 0.16, 0xf5d23a, 4, 0.13, 0.16, { rings: 3 }); }
  }
  bush(b, -8.4, QY, 6.5, 1, 0x5a9a48); bush(b, 9, QY, 6.2, 0.9); flowers(b, -2.8, QY, 4.4, 5, 0.5, 3); flowers(b, 3.4, QY, 4.4, 4, 0.5, 6);
  // the old fort on the seaward hump: broken walls Marlow sells off a cartload at a time
  b.push().move(-2, QY, -11.5).rotY(0.25);
  for (const [x, len, h] of [[-5, 3.2, 2.6], [-1.2, 2.2, 1.8], [2.4, 3.6, 3.1], [5.6, 1.6, 1.2]]) {
    b.with(SURF.MASON, () => b.box(x, -0.5, 0, len, h + 0.5, 1.2, shade(0xb8ad96, 0.95 + (x & 1) * 0.04)), 0.8);
    for (let k = 0; k < Math.floor(len / 0.8); k++) if (k % 2 === 0) b.with(SURF.MASON, () => b.box(x - len / 2 + 0.3 + k * 0.8, h, 0, 0.5, 0.4, 1.2, 0xb8ad96), 0.8);
  }
  for (let i = 0; i < 6; i++) b.with(SURF.MASON, () => b.box(-4 + i * 1.6, 0, 1.4 + (i % 2) * 0.6, 0.7, 0.45, 0.6, 0xa89c88), 0.8);
  b.pop();
  const group = b.build();
  for (const sg of ctx.signs) if (typeof document !== 'undefined') group.add(signMesh(sg));
  return { group, lamps: ctx.lamps };
}

// The reef the stranded boat sits on: two coral heads and a sandy spit.
function buildReef(rnd) {
  const out = PROPS.coral(rnd);
  const extra = PROPS.coral(rnd); extra.group.position.set(4.5, 0, -2.5); out.group.add(extra.group);
  const b = new Builder();
  b.push().scale(1.6, 1, 0.9).rotY(0.7);
  b.with(SURF.SAND, () => b.cyl(-1, -0.65, 2, 4.5, 3.4, 0.85, 0xe8d49a, 10, { topColor: 0xf2e2b0 }));
  b.pop();
  out.group.add(b.build());
  out.r = Math.max(out.r, 5.5); out.isleR = 9;
  return out;
}

export class Ports {
  constructor(game) {
    this.g = game;
    this.near = false;        // close enough to the jetty to tie up
    this.docked = false;      // tied up at Coral Quay with the counter open
    this.props = game.landmarks.props;
    this.place = 'coralQuay'; this.port = 'coral';
    const p = PLACES.coralQuay, rnd = makeRng(4242);
    this.at = p;
    // the island and its colliders (the jetty's piles too, so you cannot sail through it)
    const isl = buildIsland(rnd);
    isl.group.position.set(p.x, 0, p.z); isl.group.rotation.y = 0;
    game.scene.add(isl.group);
    const prop = { group: isl.group, x: p.x, z: p.z, r: R * 0.84, isle: 1, isleR: R, ph: 0, place: 'coralQuay', port: 'coral' };
    this.stall = { x: p.x - 3.4, z: p.z + 9.2, label: 'Trade at Marlow\'s stall' };
    // flamingos wading off the beach on the east side: Dr. Wren's problem
    const d6 = makeRng(99), birds = [];
    for (let i = 0; i < 4; i++) { const f = flamingo(d6), a = -0.45 + i * 0.16; f.group.position.set(Math.cos(a) * (R * 0.88), 0.12, Math.sin(a) * (R * 0.88)); f.group.rotation.y = d6() * TAU; birds.push(f); }
    settle(prop, birds); prop.fauna = 'flamingo';
    this.props.push(prop);
    for (let z = JETTY.z0 + 2; z <= JETTY.z1; z += 3) this.props.push({ group: new THREE.Group(), x: p.x, z: p.z + z, r: 1.6, isle: null, ph: 0, noSurf: true });
    this.props.push({ group: new THREE.Group(), x: p.x, z: p.z + (JETTY.z0 + JETTY.z1) / 2, r: 0, box: { x: p.x, z: p.z + (JETTY.z0 + JETTY.z1) / 2, hx: JETTY.hw, hz: (JETTY.z1 - JETTY.z0) / 2, noSurf: true }, isle: null, ph: 0 });
    p.r = R;
    // the lamps on the quay join the world's night lights
    for (const l of isl.lamps) this.props.push({ group: new THREE.Group(), x: l.x + p.x, z: l.z + p.z, r: 0, isle: null, ph: 0, light: { y: l.y, color: 0xffc27a, range: 9 } });
    // where the ship lies when tied up: along the east side of the jetty, bow out to sea
    this.berth = { x: p.x + JETTY.hw + 0.5, z: p.z + 22, heading: 0 };

    // the people who stand on the quay
    this.people = {};
    const spots = { marlow: [-1.4, 11.1, 0.25, 'idle'], wren: [-5.1, 10.9, 0.55, 'idle'], dory: [-0.5, 19.5, -1.4, 'idle'] };
    for (const [id, [x, z, face, pose]] of Object.entries(spots)) {
      const ch = buildCharacter(NPCS[id].outfit, NPCS[id].scale ?? 1);
      ch.group.position.set(p.x + x, QY, p.z + z); ch.group.rotation.y = face;
      game.scene.add(ch.group);
      const marks = { '!': glyph('!', GOLD), '?': glyph('?', GOLD), '?w': glyph('?', 0x9fb2c4) };
      for (const m of Object.values(marks)) { m.visible = false; m.position.set(p.x + x, QY + 2.35, p.z + z); game.scene.add(m); }
      this.people[id] = { id, ch, pose, marks, x: p.x + x, z: p.z + z };
    }

    // Dory's boat: aground on the reef while quest 20 wants her, then tied up at the quay for good
    const reefAt = PLACES.reef, reef = buildReef(makeRng(777));
    reef.group.position.set(reefAt.x, 0, reefAt.z); game.scene.add(reef.group);
    this.props.push({ ...reef, x: reefAt.x, z: reefAt.z, ph: 0, place: 'reef' });
    reefAt.r = 9;
    const def = { ...SHIP_BY_ID.skiff, col: DORY_COL };
    this.boat = buildBoat(def, { engine: 1, lights: 1 });
    this.boatG = new THREE.Group(); this.boatG.rotation.order = 'YXZ'; this.boatG.add(this.boat.group);
    this.dory = buildCharacter(NPCS.dory.outfit);
    const helm = this.boat.lay.helm;
    this.dory.group.position.set(helm.x, this.boat.deck.y, helm.z); this.dory.group.rotation.y = helm.face;
    this.boatG.add(this.dory.group);
    game.scene.add(this.boatG);
    this.def = def;
    this.stranded = { x: reefAt.x + 6.5, z: reefAt.z + 3.5, h: 2.2 };
    this.moored = { x: p.x - JETTY.hw - def.B / 2 - 0.35, z: p.z + 21, h: Math.PI };
    this.tb = { x: 0, z: 0, h: 0, y: 0, v: 0, pitch: 0, roll: 0 };
    this.hull = { x: 0, z: 0, heading: 0, L: def.L * 0.96, B: def.B * 0.92, speed: 0, on: 1 };
    this.col = { group: new THREE.Group(), x: 0, z: 0, r: 0, isle: null, ph: 0, soft: true };
    this.props.push(this.col);
    const lm = new THREE.LineBasicMaterial({ color: 0xd9c79a });
    this.rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 9 }, () => new THREE.Vector3())), lm);
    this.rope.frustumCulled = false; this.rope.visible = false;
    game.scene.add(this.rope);
    this.towing = false;
    this.refresh();
  }

  get open() { return !!G.s.flags.coralQuay; }
  // Who is standing on the quay right now.
  present() { return Object.keys(this.people).filter((id) => npcAt(id, G.s) === 'coral'); }

  // Bring the port in line with the story: who is on the quay, where Dory's boat is.
  refresh() {
    const s = G.s, q = this.g.quests;
    for (const id in this.people) {
      const pp = this.people[id], here = npcAt(id, s) === 'coral';
      pp.ch.group.visible = here;
      const mk = here ? q?.marker(id) : null, key = mk ? (mk.ch === '?' && !mk.ready ? '?w' : mk.ch) : null;
      for (const k in pp.marks) pp.marks[k].visible = k === key;
      pp.mark = key ? pp.marks[key] : null;
    }
    // where Dory's boat lies
    const q20 = s.quest?.id === 'q20' ? s.quest : null;
    const state = s.done.q20 || (q20 && q20.step > 0) ? 'moored' : q20 && q20.got.towed && this.towing ? 'towed' : q20 ? 'aground' : 'gone';
    if (q20 && q20.step === 0 && q20.got.towed && !this.towing) q20.got.towed = false;   // a tow does not survive a reload
    this.boatState = state;
    this.boatG.visible = state !== 'gone';
    this.dory.group.visible = state === 'aground' || state === 'towed';
    if (state === 'aground') this._putBoat(this.stranded.x, this.stranded.z, this.stranded.h, 0.45, 0.16);
    if (state === 'moored') this._putBoat(this.moored.x, this.moored.z, this.moored.h);
    this._rev = q?.rev;
  }
  _putBoat(x, z, h, lift = null, roll = 0) {
    const t = this.tb; t.x = x; t.z = z; t.h = h; t.v = 0; t.lift = lift; t.rollFix = roll;
    this.hull.on = lift == null ? 1 : 0;
  }

  // ---- tying up ------------------------------------------------------------------------------------
  tieUp() {
    const g = this.g, ship = g.ship, b = this.berth;
    b.x = this.at.x + JETTY.hw + ship.B / 2 + 0.35;
    g.fishing.stop(true); g.hunt.unequip(); g.hunt.clear();
    if (g.nets.state === 'hauling') g.nets._finish(1); else if (g.nets.state === 'out') g.nets.haul(true);
    ship.toHelm(true);
    ship.place(b.x, b.z, b.heading);
    ship.frozen = true; ship.anchored = true;
    this.docked = true; this.near = false;
    audio.play('dock'); audio.play('bell', { delay: 0.5, volume: 0.4 });
    if (!G.s.flags.tCoral) { G.s.flags.tCoral = true; g.hud.showHint('Tied up at Coral Quay. Marlow trades fish, timber and stone here. Your cargo rides in the hold.', 8); }
    this._counter();
    saveGame();
  }
  // Open Marlow's trade counter while standing ashore on Coral Quay.
  openTrade() {
    const g = this.g, p = g.panels;
    g.fishing.stop(true);
    if (!G.s.flags.tCoral) { G.s.flags.tCoral = true; g.hud.showHint('Marlow trades fish, timber and stone here. Your cargo rides in the hold.', 8); }
    p.onHarborClose = null;
    p.openHarbor('coral');
    saveGame();
  }
  _counter() {
    const p = this.g.panels;
    p.openHarbor('coral');
    p.onHarborClose = () => this.castOff();
  }
  castOff() {
    const ship = this.g.ship;
    if (!this.docked) return;
    this.docked = false;
    ship.frozen = false; ship.anchored = false;
    audio.play('horn', { volume: 0.4 });
  }
  // Talk to someone on the quay from the counter, then come back to it.
  async talk(id) {
    const g = this.g, p = g.panels;
    p.onHarborClose = null; p.closeHarbor();
    await g.quests.talk(id);
    if (this.docked && g.mode === 'sea' && !p.harbor) this._counter();
  }

  // ---- the tow (quest 20) --------------------------------------------------------------------------
  towStart() {
    const s = G.s, q = s.quest;
    if (q?.id !== 'q20' || q.got.towed) return;
    q.got.towed = true; this.towing = true; this.g.quests.rev++; G.dirty = true;
    this.tb.lift = null; this.tb.rollFix = 0; this.hull.on = 1;
    this.g.ship.towing = true;
    audio.play('equip'); audio.play('creak', { delay: 0.3, volume: 0.5 });
    this.g.hud.toast(`${ico('rope')} Tow line fast. Take her in to <b>Coral Quay</b>, slow and steady`, 5);
    this.refresh();
  }
  towArrived() {
    const s = G.s, q = s.quest;
    if (q?.id !== 'q20' || !q.got.towed || !this.towing) return;
    this.towing = false; this.g.ship.towing = false; this.rope.visible = false;
    audio.play('dock'); audio.play('bell', { delay: 0.4, volume: 0.4 });
    this.g.quests._advance();   // step 2: see how Dory is, on the quay
    this.refresh();
  }
  _dropTow(why) {
    const q = G.s.quest;
    this.towing = false; this.g.ship.towing = false; this.rope.visible = false;
    if (q?.id === 'q20') q.got.towed = false;
    this.g.quests.rev++;
    if (why) this.g.hud.toast(`${ico('warn')} ${why}`, 5);
    this.refresh();
  }

  // ---------------------------------------------------------------------------------------------------
  update(dt, t) {
    const g = this.g, ship = g.ship, sea = g.sea;
    if (g.quests.rev !== this._rev) this.refresh();
    const nearPort = Math.hypot(g.at.x - this.at.x, g.at.z - this.at.z) < 180;
    if (nearPort) {
      for (const id in this.people) {
        const pp = this.people[id];
        if (!pp.ch.group.visible) continue;
        const talking = g.mode === 'town' && g.town.site?.place === 'coralQuay' && g.town.talkTo === id;
        if (talking) pp.ch.group.rotation.y += angDiff(pp.ch.group.rotation.y, Math.atan2(g.town.pl.x - pp.x, g.town.pl.z - pp.z)) * Math.min(1, dt * 6);
        pp.ch.animate(dt, pp.pose);
        if (pp.mark) {
          pp.mark.visible = !g.dialogue.open;
          pp.mark.position.y = QY + 2.35 + Math.sin(t * 2.6 + pp.x) * 0.1;
          pp.mark.scale.setScalar(1 + Math.sin(t * 5.2) * 0.05);
        }
      }
    }
    // Stepping ashore at Coral Quay is handled uniformly by town.landingNear(ship)
    const atSea = g.mode === 'sea' && !g.sinking;
    if (this.docked && (!atSea || !ship.frozen)) this.docked = false;
    this.near = false;

    // Dory's boat
    if (!this.boatG.visible) { this.col.r = 0; return; }
    const tb = this.tb;
    if (this.towing) {
      if (!atSea) { this._dropTow(g.sinking ? 'The tow line parted. She is back on the reef.' : null); return; }
      const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
      const sx = ship.x - fx * ship.L * 0.5, sz = ship.z - fz * ship.L * 0.5;
      const reach = ROPE + this.def.L * 0.5;
      let dx = tb.x - sx, dz = tb.z - sz, d = Math.hypot(dx, dz) || 1;
      const ox = tb.x, oz = tb.z;
      if (d > reach) { tb.x = sx + (dx / d) * reach; tb.z = sz + (dz / d) * reach; d = reach; }
      tb.v = Math.hypot(tb.x - ox, tb.z - oz) / Math.max(dt, 1e-3);
      tb.h += angDiff(tb.h, Math.atan2(sx - tb.x, sz - tb.z)) * Math.min(1, dt * (0.6 + tb.v * 0.25));
      // the line: taut when she is pulling, slack when she is not
      const bx = tb.x + Math.sin(tb.h) * this.def.L * 0.46, bz = tb.z + Math.cos(tb.h) * this.def.L * 0.46;
      const sag = clamp((reach - d) / 2, 0, 1) * 1.1 + 0.15;
      const pos = this.rope.geometry.attributes.position, y0 = ship.y + ship.deck.y + 0.35, y1 = tb.y + this.boat.deck.y + 0.4;
      for (let i = 0; i < 9; i++) { const k = i / 8; pos.setXYZ(i, lerp(sx, bx, k), lerp(y0, y1, k) - Math.sin(k * Math.PI) * sag, lerp(sz, bz, k)); }
      pos.needsUpdate = true; this.rope.visible = true;
    }
    this.col.x = tb.x; this.col.z = tb.z;
    this.col.r = this.towing ? 0 : this.def.L * 0.34;
    const distBoat = Math.hypot(tb.x - ship.x, tb.z - ship.z);
    if (!this.towing && distBoat > 180) {
      const hulls = sea.hulls;
      if (hulls.includes(this.hull)) hulls.splice(hulls.indexOf(this.hull), 1);
      return;
    }
    const fx = Math.sin(tb.h), fz = Math.cos(tb.h), px = fz, pz = -fx, hl = this.def.L * 0.38, hb = this.def.B * 0.42;
    const hBow = sea.height(tb.x + fx * hl, tb.z + fz * hl), hStern = sea.height(tb.x - fx * hl, tb.z - fz * hl);
    const hPort = sea.height(tb.x + px * hb, tb.z + pz * hb), hStbd = sea.height(tb.x - px * hb, tb.z - pz * hb);
    const ground = tb.lift != null;
    tb.y = ground ? tb.lift : damp(tb.y, (hBow + hStern + hPort + hStbd) / 4 + 0.03, 6, dt);
    tb.pitch = ground ? -0.06 : damp(tb.pitch, -Math.atan2(hBow - hStern, hl * 2), 5, dt);
    tb.roll = ground ? tb.rollFix : damp(tb.roll, Math.atan2(hPort - hStbd, hb * 2), 5, dt);
    this.boatG.position.set(tb.x, tb.y, tb.z);
    this.boatG.rotation.set(tb.pitch, tb.h, tb.roll);
    this.dory.animate(dt, this.boatState === 'aground' ? 'cheer' : 'steer', 1);
    const h = this.hull; h.x = tb.x; h.z = tb.z; h.heading = tb.h; h.speed = this.towing ? tb.v : 0;
    const hulls = sea.hulls, on = !ground && distBoat < 110;
    if (on && !hulls.includes(h)) hulls.push(h); else if (!on && hulls.includes(h)) hulls.splice(hulls.indexOf(h), 1);
  }
}
