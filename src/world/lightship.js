// The Last Lantern: a red lightship chained to the last rock above water over the Midnight Trench (chapter 7).
// A port at sea like Frostfang Station (world/outpost.js does the common part). The rock has a stone landing
// and a jetty on its +z side; a gangway crosses to the lightship moored along its -x side, where the Keeper
// lives under the lantern mast. You trade on her deck (ui/panels.js, tab 'lantern'): the Keeper buys fish and,
// once you have kept the light burning (quest 45), patches your hull.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { shopSign, signMesh, crate, barrel, bollard, piling, lampPost, ropeCoil, QY } from '../models/harbor.js';
import { Outpost } from './outpost.js';
import { makeRng, TAU, shade } from '../util.js';

const R = 10;
const JETTY = { x: 0, z0: 7.5, z1: 22, hw: 1.3 };
const HULL = { x: -13.2, z0: -12, z1: 13, beam: 7, deck: QY - 0.1 };
const MAST = { x: -13.2, z: 2.6, h: 11.5 };
const STALL = { x: -12.2, z: -1.2 };

function buildRock(b, rnd, ctx) {
  const rock = 0x2a2d36, top = 0x4a4a52, n = 24;
  const ring = (rad, y, wob) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = rad * (1 + Math.sin(a * 3 + 0.7) * wob * 0.5 + (rnd() - 0.5) * wob * 0.5); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
  const r0 = ring(R, -0.9, 0.16), r1 = ring(R * 0.88, 0.9, 0.12), r2 = ring(R * 0.76, QY - 0.05, 0.05), r3 = ring(R * 0.3, QY, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.surf(SURF.ROCK).quad(r0[i], r0[j], r1[j], r1[i], shade(rock, 0.85 + rnd() * 0.25));
    b.surf(SURF.STONE).quad(r1[i], r1[j], r2[j], r2[i], shade(top, 0.9 + rnd() * 0.12));
    b.surf(SURF.STONE).quad(r2[i], r2[j], r3[j], r3[i], shade(top, 0.98 + rnd() * 0.08));
  }
  b.surf(SURF.STONE).poly(r3, top);
  b.surf(0);
  // a couple of black teeth on the far side
  for (let i = 0; i < 4; i++) {
    const a = (i / 3 - 0.5) * 1.6 + (rnd() - 0.5) * 0.2, d = R * 0.7, hgt = 1.5 + rnd() * 2.5;
    b.with(SURF.ROCK, () => b.cyl(Math.cos(a) * d, QY - 0.6, Math.sin(a) * d, 1.2 + rnd() * 0.6, 0.4, hgt, shade(rock, 0.9 + rnd() * 0.2), 5), 0.8);
  }
  // the landing and the jetty
  b.with(SURF.STONE, () => b.box(0, QY - 0.04, 5.8, 7, 0.08, 3.4, 0x6a6e74), 0.8);
  for (let z = JETTY.z0 + 1; z <= JETTY.z1; z += 2.5) for (const s of [-1, 1]) piling(b, s * (JETTY.hw - 0.1), z, QY + 0.15);
  b.with(SURF.PLANK_H, () => b.box(0, QY - 0.18, (JETTY.z0 + JETTY.z1) / 2, JETTY.hw * 2, 0.18, JETTY.z1 - JETTY.z0, 0x5e4a3a), 0.6);
  for (const z of [12, 17, 21.4]) { bollard(b, JETTY.hw - 0.25, QY, z); bollard(b, -JETTY.hw + 0.25, QY, z); }
  // the chains that hold her, from rings in the rock
  for (const z of [-7, 7]) { b.box(-6.6, QY, z, 0.5, 0.35, 0.5, 0x3b3f45); b.beam([-6.6, QY + 0.25, z], [HULL.x + HULL.beam / 2 - 0.2, QY + 0.1, z * 1.1], 0.06, 0x3b3f45, 4); }
  // the gangway across to her deck
  b.with(SURF.PLANK_H, () => b.box(-7.7, QY - 0.12, -1.2, 4.0, 0.12, 1.4, 0x7a5a3a), 0.6);
  for (const s of [-1, 1]) b.box(-7.7, QY, -1.2 + s * 0.68, 4.0, 0.9, 0.05, 0x3b3f45);
  // stores waiting on the rock
  crate(b, 2.6, QY, 4.4, 0.6, 0x6a5a42); crate(b, 3.2, QY, 3.6, 0.5, 0x7a6a52);
  for (let i = 0; i < 3; i++) barrel(b, -2.8 + i * 0.75, QY, 4.6, 0.32, 0.85, 0x3a4a3a);
  ropeCoil(b, 0.5, QY, 20);
  lampPost(b, ctx, 3.4, QY, 7.0); lampPost(b, ctx, JETTY.hw - 0.2, QY, JETTY.z1 - 0.6, 2.8);
}

// The lightship: a flat-bottomed red hull with a white deckhouse aft and the lantern on a mast amidships.
function buildShip(b, ctx) {
  const red = 0xb8322a, x = HULL.x, w = HULL.beam / 2, y0 = -1.3, y1 = HULL.deck;
  const plan = [[-w, HULL.z0], [w, HULL.z0], [w, HULL.z1 - 6], [w * 0.55, HULL.z1 - 2], [0, HULL.z1], [-w * 0.55, HULL.z1 - 2], [-w, HULL.z1 - 6]];
  const top = plan.map(([px, pz]) => [x + px, y1, pz]), bot = plan.map(([px, pz]) => [x + px * 0.8, y0, pz - Math.sign(pz) * 0.6]);
  b.surf(SURF.METAL, 0.8);
  for (let i = 0; i < plan.length; i++) { const j = (i + 1) % plan.length; b.quad(bot[i], bot[j], top[j], top[i], i === 0 ? shade(red, 0.85) : red); }
  b.surf(0);
  // a white band and the name along her side
  for (let i = 0; i < plan.length; i++) { const j = (i + 1) % plan.length; const a = top[i], c = top[j]; b.quad([a[0], y1 - 0.5, a[2]], [c[0], y1 - 0.5, c[2]], [c[0], y1 - 0.3, c[2]], [a[0], y1 - 0.3, a[2]], 0xf0ece2); }
  b.with(SURF.PLANK_H, () => b.poly(top, 0x8a6a4a), 0.6);
  // bulwarks round the deck, open where the gangway comes aboard
  const rail = (ax, az, cx, cz) => b.beam([ax, y1 + 0.35, az], [cx, y1 + 0.35, cz], 0.07, 0xf0ece2, 4);
  for (let i = 0; i < plan.length; i++) {
    const j = (i + 1) % plan.length, a = top[i], c = top[j];
    if (i === 1) { rail(a[0], a[2], c[0], -2.2); rail(c[0], -0.2, c[0], c[2]); continue; }   // starboard side: the gap for the gangway
    rail(a[0], a[2], c[0], c[2]);
    for (let k = 0; k <= 4; k++) { const t = k / 4; b.box(a[0] + (c[0] - a[0]) * t, y1, a[2] + (c[2] - a[2]) * t, 0.08, 0.4, 0.08, 0xf0ece2); }
  }
  // the deckhouse aft, with the Keeper's door
  b.with(SURF.PLASTER, () => b.box(x, y1, -8.4, 5.0, 2.4, 5.0, 0xe8e0cc, { noBottom: true }), 0.8);
  b.box(x, y1 + 2.4, -8.4, 5.4, 0.18, 5.4, 0x2a3a4a);
  b.box(x + 0.9, y1, -5.88, 1.0, 1.9, 0.06, 0x2a3a4a);
  for (const s of [-1, 1]) b.box(x + s * 2.52, y1 + 1.3, -8.4, 0.04, 0.6, 1.2, 0xffd98a);
  b.box(x - 1.4, y1 + 2.58, -9.6, 0.4, 1.2, 0.4, 0x3b3f45);
  // the lantern mast: a red tube with a gallery and the great lamp
  b.cyl(MAST.x, y1, MAST.z, 0.32, 0.24, MAST.h - 1, red, 8);
  b.cyl(MAST.x, y1 + MAST.h - 1.1, MAST.z, 1.3, 1.3, 0.14, 0x2a2e33, 10);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; b.box(MAST.x + Math.cos(a) * 1.22, y1 + MAST.h - 1, MAST.z + Math.sin(a) * 1.22, 0.05, 0.6, 0.05, 0x2a2e33); }
  b.cyl(MAST.x, y1 + MAST.h + 0.9, MAST.z, 1.0, 0.15, 0.8, 0x2a2e33, 8);
  // a little stern mast with a flag line, and her bell
  b.box(x, y1 + 2.6, -10.6, 0.14, 3.2, 0.14, 0x3b3f45);
  b.box(x + 1.8, y1, 6.8, 0.14, 1.4, 0.14, 0x3b3f45); b.cyl(x + 1.8, y1 + 1.0, 6.8, 0.3, 0.15, 0.4, 0xc9a24a, 7);
  // the table she trades from, by the deckhouse
  b.box(STALL.x, y1, STALL.z, 1.6, 0.85, 0.9, 0x6a4a32); b.box(STALL.x, y1 + 0.85, STALL.z, 1.8, 0.08, 1.1, 0x8a6a4a);
  for (let i = 0; i < 3; i++) b.box(STALL.x - 0.5 + i * 0.5, y1 + 0.93, STALL.z, 0.3, 0.12, 0.5, [0x9fb2bf, 0x6a8a9a, 0xc9a24a][i]);
  barrel(b, x - 2.4, y1, -4.2, 0.32, 0.85, 0x2a3a4a); barrel(b, x - 2.4, y1, -3.4, 0.32, 0.85, 0x2a3a4a);
  b.push().move(x, 0, -8.4 + 2.52);
  shopSign(b, ctx, 'THE LAST LANTERN', 0, y1 + 2.65, 0.02, 4.4, 0.42, { bg: 0x2a3a4a });
  b.pop();
}

function buildIsland(rnd) {
  const b = new Builder(), ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  buildRock(b, rnd, ctx);
  buildShip(b, ctx);
  const group = b.build();
  for (const sg of ctx.signs) if (typeof document !== 'undefined') group.add(signMesh(sg));
  // the lamp itself: its own mesh, so it can pulse
  const lb = new Builder();
  lb.layer('glow').cyl(MAST.x, HULL.deck + MAST.h - 0.95, MAST.z, 0.85, 0.85, 1.6, 0xfff0b0, 10).layer('main');
  const lamp = lb.build({ castShadow: false }); lamp.userData.noWalkBlock = true; lamp.traverse((o) => { o.userData.noWalkBlock = true; });
  group.add(lamp);
  return { group, lamps: ctx.lamps, lamp };
}

export class Lightship extends Outpost {
  constructor(game) {
    super(game, 'lantern', 'lantern', 'The Keeper buys fish. Once the light is kept, she patches hulls too.');
  }

  build() {
    const isl = buildIsland(makeRng(5151));
    this.lamp = isl.lamp;
    return {
      group: isl.group, lamps: isl.lamps, jetty: JETTY, R, solidR: R * 0.8,
      boxes: [{ x: HULL.x, z: (HULL.z0 + HULL.z1) / 2, hx: HULL.beam / 2, hz: (HULL.z1 - HULL.z0) / 2, noSurf: true }],
      glows: [{ x: MAST.x, z: MAST.z, y: HULL.deck + MAST.h, color: 0xffe2a0, range: 46 }, { x: HULL.x + 2.6, z: -8.4, y: HULL.deck + 1.3, color: 0xffc27a, range: 7 }],
      spots: { keeper: [STALL.x + 1.1, STALL.z - 1.1, -0.6, 'idle'] },
      stall: { x: STALL.x + 1.4, z: STALL.z + 0.6, label: 'Trade with the Keeper' },
      y: HULL.deck,
    };
  }

  // the great lamp breathes slowly, never blinks (no flicker at sea)
  animate(dt, t) {
    const k = 1 + Math.sin(t * 1.3) * 0.06;
    this.lamp.scale.set(k, 1, k);
  }
}
