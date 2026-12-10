// Frostfang Station: Dr. Silas Frost's weather station on a snowy rock in the Frostfang Sea (chapter 6).
// A port at sea like Ironholm (world/outpost.js does the common part): a stone quay with a jetty on the +z
// side, two huts roped down against the wind, a radio mast with a red light, a weather screen with a spinning
// anemometer, and the ice he cuts stacked on the quay. You trade at his counter (ui/panels.js, tab 'frost'):
// he buys fish and sells ice by the block.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { townhouse, shopSign, signMesh, stall, crate, barrel, bollard, piling, lampPost, ropeCoil, QY } from '../models/harbor.js';
import { Outpost } from './outpost.js';
import { makeRng, TAU, shade } from '../util.js';

const R = 18;
const JETTY = { x: 0, z0: 12, z1: 28, hw: 1.3 };
const STALL = { x: -3.4, z: 9.4 };
const CHIMNEY = { x: -6.6, y: QY + 5.6, z: -2.4 };
const MAST = { x: 2.4, z: -7.6, h: 15 };
const ANEMO = { x: 8.2, y: QY + 3.9, z: 3.6 };

function buildIsland(rnd) {
  const b = new Builder(), ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  const rock = 0x34383f, snow = 0xf2f7fa, n = 30;
  const ring = (rad, y, wob) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = rad * (1 + Math.sin(a * 4 + 1.1) * wob * 0.5 + Math.cos(a * 7 - 0.4) * wob * 0.3 + (rnd() - 0.5) * wob * 0.4); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
  const r0 = ring(R, -0.9, 0.14), r1 = ring(R * 0.9, 0.8, 0.12), r2 = ring(R * 0.78, QY - 0.05, 0.07), r3 = ring(R * 0.32, QY, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.surf(SURF.ROCK).quad(r0[i], r0[j], r1[j], r1[i], shade(rock, 0.85 + rnd() * 0.2));
    b.surf(SURF.SNOW).quad(r1[i], r1[j], r2[j], r2[i], shade(0xdfe9ef, 0.94 + rnd() * 0.08));
    b.surf(SURF.SNOW).quad(r2[i], r2[j], r3[j], r3[i], shade(snow, 0.97 + rnd() * 0.05));
  }
  b.surf(SURF.SNOW).poly(r3, snow);
  b.surf(0);
  // dark crags with snow on their heads round the back of the rock
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * 1.5 + (i / 7 - 0.5) * 2.6 + (rnd() - 0.5) * 0.2, d = R * (0.72 + rnd() * 0.12), hgt = 2 + rnd() * 3.5, rr = 1.5 + rnd() * 0.9;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    b.with(SURF.ROCK, () => b.cyl(x, QY - 0.6, z, rr, rr * 0.45, hgt, shade(rock, 0.8 + rnd() * 0.25), 6, { phase: rnd() * 3 }), 0.8);
    b.with(SURF.SNOW, () => b.cyl(x, QY - 0.6 + hgt * 0.72, z, rr * 0.62, rr * 0.3, hgt * 0.3, snow, 6), 0.8);
  }
  // the quay and its yard, swept clear of snow
  b.with(SURF.STONE, () => b.box(0, -1.2, 9.8, 16, QY + 1.2, 4.4, 0x5e6268, { noBottom: true }), 0.8);
  b.with(SURF.STONE, () => b.box(0, QY, 9.8, 16.2, 0.06, 4.6, 0x8a8e94), 0.8);
  b.with(SURF.STONE, () => b.box(0, QY - 0.04, 3.4, 14, 0.08, 9, 0x7f8388), 0.8);
  for (const x of [-7.2, -2.6, 2.6, 7.2]) bollard(b, x, QY, 11.7);
  // the jetty
  for (let z = JETTY.z0 + 1; z <= JETTY.z1; z += 2.5) for (const s of [-1, 1]) piling(b, s * (JETTY.hw - 0.1), z, QY + 0.15);
  b.with(SURF.PLANK_H, () => b.box(0, QY - 0.18, (JETTY.z0 + JETTY.z1) / 2, JETTY.hw * 2, 0.18, JETTY.z1 - JETTY.z0, 0x6e5a48), 0.6);
  for (const z of [16, 22, 27]) { bollard(b, JETTY.hw - 0.25, QY, z); bollard(b, -JETTY.hw + 0.25, QY, z); }
  ropeCoil(b, 0.5, QY, 25);
  // Silas's hut and laboratory, red, with a white roof of snow; the bunkhouse beside it
  townhouse(b, ctx, { x: -5.6, y: QY, z: -1.2, w: 5.2, d: 4.8, floors: 1, fh: 2.7, wall: 0x9a2f2a, roof: 0xeef4f7, door: 0x2a3a4a, shut: 0x2a3a4a, boxes: false, seed: 6, gable: 'front', rh: 2.1, dormers: false, smoke: false });
  townhouse(b, ctx, { x: 5.4, y: QY, z: -2.8, w: 4.6, d: 4.4, floors: 1, fh: 2.5, wall: 0xd9a03a, roof: 0xeef4f7, door: 0x7a2b24, shut: 0x7a2b24, boxes: false, seed: 8, gable: 'side', rh: 1.8, dormers: false, smoke: false });
  b.box(CHIMNEY.x, QY + 4.0, CHIMNEY.z, 0.6, 1.4, 0.6, 0x3b3f45);
  // guy ropes over the huts, pegged into the snow
  for (const [x, z, w] of [[-5.6, -1.2, 5.2], [5.4, -2.8, 4.6]]) for (const s of [-1, 1]) b.beam([x + s * (w / 2 + 0.9), QY, z + 1.2], [x + s * 0.4, QY + 4.4, z + 1.2], 0.025, 0x8a7a5a, 3);
  b.push().move(-5.6, 0, -1.2 + 2.45);
  shopSign(b, ctx, 'FROSTFANG STATION', 0, QY + 3.0, 0.02, 4.4, 0.46, { bg: 0x22323f });
  b.pop();
  // the radio mast: a lattice of four legs, braced, with a red lamp on top (its own mesh, so it can blink)
  b.push().move(MAST.x, QY, MAST.z);
  const leg = (k) => { const a = (k / 4) * TAU + Math.PI / 4; return [Math.cos(a), Math.sin(a)]; };
  for (let k = 0; k < 4; k++) {
    const [cx, cz] = leg(k);
    b.beam([cx * 1.1, 0, cz * 1.1], [cx * 0.18, MAST.h, cz * 0.18], 0.06, 0xc0392b, 4);
    const [nx, nz] = leg(k + 1);
    for (let y = 2; y < MAST.h - 1; y += 2.6) {
      const k0 = 1.1 - (y / MAST.h) * 0.92, k1 = 1.1 - ((y + 2.6) / MAST.h) * 0.92;
      b.beam([cx * k0, y, cz * k0], [nx * k1, y + 2.6, nz * k1], 0.03, y % 5.2 < 2.6 ? 0xf2f2ee : 0xc0392b, 3);
    }
  }
  b.box(0, MAST.h, 0, 0.5, 0.2, 0.5, 0x2a2e33);
  for (const [cx, cz] of [leg(0), leg(1), leg(2), leg(3)]) b.box(cx * 1.15, 0, cz * 1.15, 0.5, 0.3, 0.5, 0x5e6268);
  b.pop();
  for (const [x, z] of [[MAST.x - 5, MAST.z - 1], [MAST.x + 5, MAST.z + 1.5]]) b.beam([x, QY, z], [MAST.x, QY + MAST.h * 0.7, MAST.z], 0.02, 0x4a4a4a, 3);
  // the weather screen: a white louvred box on legs, and the anemometer's mast
  b.push().move(7.6, QY, 1.2);
  for (const [x, z] of [[-0.4, -0.3], [0.4, -0.3], [-0.4, 0.3], [0.4, 0.3]]) b.box(x, 0, z, 0.08, 1.1, 0.08, 0xeeeeea);
  b.box(0, 1.1, 0, 1.1, 0.8, 0.9, 0xf4f4f0); b.box(0, 1.92, 0, 1.25, 0.08, 1.05, 0xdcdcd6);
  for (let y = 1.2; y < 1.85; y += 0.16) b.box(0, y, 0.46, 1.0, 0.04, 0.02, 0xc9c9c4);
  b.pop();
  b.box(ANEMO.x, QY, ANEMO.z, 0.08, ANEMO.y - QY, 0.08, 0x5a5e64);
  // the ice he cuts: blocks stacked on the quay, and a sledge
  const ice = [0xd6eef7, 0xc4e4f2, 0xe2f3f9];
  for (let i = 0; i < 18; i++) {
    const row = Math.floor(i / 6), k = i % 6;
    if (row === 2 && k > 3) continue;
    b.with(SURF.ICE, () => b.box(3.0 + (k % 3) * 0.72 + row * 0.2, QY + row * 0.62, 8.4 + Math.floor(k / 3) * 0.72, 0.66, 0.6, 0.66, ice[(i * 7) % 3]), 1.2);
  }
  b.box(6.4, QY + 0.12, 9.6, 1.2, 0.12, 2.2, 0x7a5a3a);
  for (const s of [-1, 1]) b.box(6.4 + s * 0.55, QY, 9.6, 0.08, 0.12, 2.5, 0x3b3f45);
  b.with(SURF.ICE, () => { b.box(6.4, QY + 0.24, 9.2, 0.62, 0.58, 0.62, ice[0]); b.box(6.4, QY + 0.24, 10.0, 0.62, 0.58, 0.62, ice[1]); }, 1.2);
  // Silas's counter, with his thermometers
  b.push().move(STALL.x, 0, STALL.z).rotY(0.12); stall(b, 0, 0, 0, 0x22323f, 0x9a2f2a, 1); b.pop();
  // drifts of snow against the huts, and a few crates and barrels of stores
  for (let i = 0; i < 14; i++) {
    const a = rnd() * TAU, d = 6 + rnd() * (R * 0.7 - 6), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (z > 5 && Math.abs(x) < 9) continue;
    b.with(SURF.SNOW, () => b.sphere(x, QY - 0.1, z, 0.9 + rnd() * 0.9, shade(snow, 0.96 + rnd() * 0.05), 6, 0.35 + rnd() * 0.3, 0.9 + rnd() * 0.9));
  }
  crate(b, -0.4, QY, 7.4, 0.6, 0x7a6a52); crate(b, 0.3, QY, 7.0, 0.5, 0x6a5a42);
  for (let i = 0; i < 3; i++) barrel(b, -7.4 + i * 0.75, QY, 8.4, 0.32, 0.85, 0x2a3a4a);
  lampPost(b, ctx, -7.6, QY, 11.6); lampPost(b, ctx, 7.6, QY, 11.6); lampPost(b, ctx, JETTY.hw - 0.2, QY, JETTY.z1 - 0.6, 2.8);
  const group = b.build();
  for (const sg of ctx.signs) if (typeof document !== 'undefined') group.add(signMesh(sg));
  // the red lamp on the mast
  const lampB = new Builder();
  lampB.sphere(MAST.x, QY + MAST.h + 0.35, MAST.z, 0.28, 0xff3a2a, 6);
  const redLamp = new THREE.Mesh(lampB.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  redLamp.userData.noWalkBlock = true; group.add(redLamp);
  // the anemometer's cups, which spin with the wind
  const cupB = new Builder();
  for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU; cupB.box(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3, 0.6 * Math.abs(Math.cos(a)) + 0.04, 0.03, 0.6 * Math.abs(Math.sin(a)) + 0.04, 0x5a5e64); cupB.sphere(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6, 0.11, 0xf2f2ee, 5); }
  const cups = cupB.mesh(); cups.position.set(ANEMO.x, ANEMO.y + 0.05, ANEMO.z); cups.userData.noWalkBlock = true; group.add(cups);
  return { group, lamps: ctx.lamps, redLamp, cups };
}

export class FrostfangStation extends Outpost {
  constructor(game) {
    super(game, 'frost', 'frost', 'Dr. Frost buys fish and sells ice by the block. Ice melts in the hold once you leave the Frostfang Sea.');
    // smoke from the stove in his hut
    const smokeMat = new THREE.MeshLambertMaterial({ color: 0xb8b4ae }), geo = new THREE.IcosahedronGeometry(0.5, 0);
    this.puffs = Array.from({ length: 5 }, (_, i) => { const m = new THREE.Mesh(geo, smokeMat); m.castShadow = false; m.visible = false; game.scene.add(m); return { m, off: i / 5 }; });
  }

  build() {
    const isl = buildIsland(makeRng(7171));
    this.redLamp = isl.redLamp; this.cups = isl.cups;
    return {
      group: isl.group, lamps: isl.lamps, jetty: JETTY, R,
      glows: [{ x: MAST.x, z: MAST.z, y: QY + MAST.h, color: 0xff4a3a, range: 10 }, { x: -5.6, z: 1.6, y: QY + 1.4, color: 0xffc27a, range: 8 }],
      spots: { silas: [STALL.x + 2.1, STALL.z + 1.0, 0.3, 'idle'] },
      stall: { x: STALL.x, z: STALL.z + 1.4, label: 'Trade at Dr. Frost\'s counter' },
    };
  }

  update(dt, t) {
    if (!this.nearby) for (const s of this.puffs) s.m.visible = false;
    super.update(dt, t);
  }

  animate(dt, t) {
    const g = this.g, wind = g.weather?.wind ?? 0.3;
    this.cups.rotation.y -= dt * (2 + wind * 9);
    this.redLamp.visible = (t % 1.6) < 0.9;
    const wx = Math.sin(g.weather?.windDir ?? 0), wz = Math.cos(g.weather?.windDir ?? 0);
    for (const s of this.puffs) {
      const a = (t * 0.18 + s.off) % 1;
      const sc = (0.4 + a * 1.4) * (a > 0.7 ? (1 - a) / 0.3 : 1) * Math.min(1, a * 8);
      s.m.visible = true;
      s.m.position.set(this.at.x + CHIMNEY.x + wx * a * a * (3 + wind * 8), CHIMNEY.y + a * 4.5, this.at.z + CHIMNEY.z + wz * a * a * (3 + wind * 8));
      s.m.scale.setScalar(Math.max(0.001, sc));
    }
  }
}
