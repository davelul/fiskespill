// Things scattered across the sea: rocks, islets, buoys, reefs, wrecks, ice...
// Each builder returns { group, r (collision radius, 0 = none), isle (beach amount or null), float (bob with waves) }.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { shade, mixHex, TAU, makeRng } from '../util.js';
import { settle, baskingSeal, penguins, polarBear, cormorant, flamingo } from './critters.js';

// The animals get their own dice, seeded from the prop itself, so adding them moves nothing else in the sea.
const dice = (v) => makeRng(Math.floor(v * 99991) + 7);

// sf: surface type of the stone (ROCK strata by default)
function rockInto(b, x, y, z, r, h, col, rnd, glow, sf = SURF.ROCK, sfScale = 1) {
  const n = 6;
  const s0 = b.sid, s1 = b.sscale;
  b.surf(sf, sfScale);
  const ring = (rad, yy) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + rnd() * 0.5; const rr = rad * (0.75 + rnd() * 0.5); return [x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr]; });
  const r0 = ring(r, y - 1.2), r1 = ring(r * 0.85, y + h * 0.45), r2 = ring(r * 0.4, y + h);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.quad(r0[i], r0[j], r1[j], r1[i], shade(col, 0.8 + rnd() * 0.25));
    b.quad(r1[i], r1[j], r2[j], r2[i], shade(col, 0.95 + rnd() * 0.25));
    if (glow && rnd() < 0.5) b.with(0, () => b.layer('glow').quad(r1[i].map((v, k) => v * 1.0 + (k === 1 ? 0.02 : 0)), r1[j], r2[j].map((v, k) => (k === 1 ? v - h * 0.3 : v)), r2[i].map((v, k) => (k === 1 ? v - h * 0.3 : v)), glow).layer('main'));
  }
  b.poly(r2, shade(col, 1.2));
  b.surf(s0, s1);
}

function palm(b, x, y, z, h, rnd) {
  const lean = rnd() * 0.6 - 0.3, lz = rnd() * 0.6 - 0.3;
  let px = x, pz = z;
  const s0 = b.sid, s1 = b.sscale;
  b.surf(SURF.WOOD);
  for (let i = 0; i < 4; i++) {
    const nx = px + lean * h * 0.12 * (i + 1) * 0.5, nz = pz + lz * h * 0.12 * (i + 1) * 0.5;
    b.beam([px, y + (h * i) / 4, pz], [nx, y + (h * (i + 1)) / 4, nz], 0.17 - i * 0.022, i % 2 ? 0x8c6a3c : 0x7a5a30, 5, 0.15 - i * 0.022);
    px = nx; pz = nz;
  }
  b.withTree(x, y, z, h + 0.6, () => {
    b.surf(SURF.LEAF);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rnd() * 0.35;
      const dx = Math.cos(a), dz = Math.sin(a), rx = -dz, rz = dx;
      const L = 1.65 + rnd() * 0.65, w1 = 0.34, w2 = 0.24;
      const p0 = [px, y + h, pz];
      const p1 = [px + dx * L * 0.45, y + h + 0.38, pz + dz * L * 0.45];
      const p2 = [px + dx * L * 0.82, y + h + 0.04, pz + dz * L * 0.82];
      const tip = [px + dx * L, y + h - 0.58, pz + dz * L];
      const cA = i % 2 ? 0x45a34e : 0x338e42, cB = shade(cA, 0.86);
      // Two-segment arched frond with a raised central midrib so each leaf catches sunlight naturally
      b.tri(p0, [p1[0] + rx * w1, p1[1] - 0.09, p1[2] + rz * w1], p1, cA);
      b.tri(p0, p1, [p1[0] - rx * w1, p1[1] - 0.09, p1[2] - rz * w1], cB);
      b.quad(p1, [p1[0] + rx * w1, p1[1] - 0.09, p1[2] + rz * w1], [p2[0] + rx * w2, p2[1] - 0.12, p2[2] + rz * w2], p2, shade(cA, 1.06));
      b.quad(p1, p2, [p2[0] - rx * w2, p2[1] - 0.12, p2[2] - rz * w2], [p1[0] - rx * w1, p1[1] - 0.09, p1[2] - rz * w1], shade(cB, 1.04));
      b.tri(p2, [p2[0] + rx * w2, p2[1] - 0.12, p2[2] + rz * w2], tip, shade(cA, 1.1));
      b.tri(p2, tip, [p2[0] - rx * w2, p2[1] - 0.12, p2[2] - rz * w2], shade(cB, 0.96));
    }
  });
  b.surf(s0, s1);
  b.sphere(px + 0.14, y + h - 0.16, pz + 0.06, 0.14, 0x6e4a2e, 4);
  b.sphere(px - 0.12, y + h - 0.18, pz - 0.08, 0.13, 0x5c3e24, 4);
}
function pine(b, x, y, z, h, col = 0x2f6f4f) {
  b.with(SURF.WOOD, () => {
    b.cyl(x, y, z, 0.16, 0.07, h * 0.72, 0x6e4a2e, 5);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.4;
      b.beam([x, y + h * 0.26, z], [x + Math.cos(a) * h * 0.22, y + h * 0.22, z + Math.sin(a) * h * 0.22], 0.05, 0x5c3e26, 4, 0.025);
    }
  });
  b.withTree(x, y, z, h, () => b.with(SURF.LEAF, () => {
    for (let i = 0; i < 3; i++) {
      const ty = y + h * (0.24 + i * 0.24), rad = h * (0.31 - i * 0.07), c = shade(col, 0.9 + i * 0.12);
      b.cyl(x, ty, z, rad * 0.65, 0.04, h * 0.36, shade(c, 0.92), 5, { phase: i * 0.6 });
      for (let k = 0; k < 5; k++) {
        const a = i * 0.7 + (k / 5) * TAU, dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
        const root = [x + dx * rad * 0.15, ty + h * 0.12, z + dz * rad * 0.15];
        const mid = [x + dx * rad * 0.62, ty + h * 0.03, z + dz * rad * 0.62];
        const tip = [x + dx * rad * 1.05, ty - h * 0.07, z + dz * rad * 1.05];
        const w = rad * 0.26;
        b.tri(root, [mid[0] + px * w, mid[1], mid[2] + pz * w], tip, c);
        b.tri(root, tip, [mid[0] - px * w, mid[1], mid[2] - pz * w], shade(c, 0.86));
      }
    }
  }));
}

export const PROPS = {
  rock(rnd, zone) {
    const b = new Builder();
    const col = zone.id >= 8 ? 0x2a2440 : zone.id === 6 ? 0x4a5258 : zone.id === 4 ? 0x5a6658 : 0x7d8388;
    const n = 2 + Math.floor(rnd() * 3);
    let R = 0, top = 2;
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, d = i === 0 ? 0 : 1.5 + rnd() * 2.5, r = i === 0 ? 1.6 + rnd() * 1.6 : 0.7 + rnd() * 1.2;
      const h = r * (0.7 + rnd() * 0.9);
      if (i === 0) top = h;
      rockInto(b, Math.cos(a) * d, 0, Math.sin(a) * d, r, h, col, rnd);
      R = Math.max(R, d + r * 0.8);
      if (rnd() < 0.4 && zone.id <= 5) b.box(Math.cos(a) * d, r * 0.4, Math.sin(a) * d + r * 0.6, r * 0.9, 0.12, 0.25, 0x4f8a4a); // moss
    }
    let gull = false;
    if (rnd() < 0.3 && zone.id <= 5) { gull = true; b.box(0.2, top, 0, 0.18, 0.16, 0.34, 0xf5f5f0); b.box(0.2, top + 0.16, 0.14, 0.12, 0.12, 0.14, 0xf5f5f0); b.box(0.2, top + 0.18, 0.26, 0.05, 0.04, 0.1, 0xf2a020); } // gull
    const out = { group: b.build(), r: R, isle: 0.35 }, d6 = dice(R);
    if (!gull && zone.id <= 6 && d6() < 0.4) { const c = cormorant(d6); c.group.position.set(-0.1, top, 0); settle(out, [c]); out.fauna = 'cormorant'; }
    return out;
  },
  islet(rnd, zone) {
    const b = new Builder();
    const R = 6 + rnd() * 6;
    const n = 10;
    const sand = zone.id >= 4 ? 0x9a9a8a : 0xe8d49a, grass = zone.id >= 4 ? 0x4f7a5a : 0x6fbf5a;
    const ring = (rad, y, wob) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = rad * (1 - wob / 2 + rnd() * wob); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
    const r0 = ring(R, -0.8, 0.25), r1 = ring(R * 0.8, 0.5, 0.2), r2 = ring(R * 0.55, 1.3, 0.25), r3 = ring(R * 0.25, 1.9 + rnd(), 0.3);
    // warm zones have sand beaches, the cold ones grey shingle
    const SHORE = zone.id >= 4 ? SURF.DIRT : SURF.SAND;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.surf(SHORE).quad(r0[i], r0[j], r1[j], r1[i], shade(sand, 0.92 + rnd() * 0.12));
      b.surf(i % 3 ? SURF.GRASS : SHORE).quad(r1[i], r1[j], r2[j], r2[i], i % 3 ? shade(grass, 0.9 + rnd() * 0.15) : shade(sand, 1.05));
      b.surf(SURF.GRASS).quad(r2[i], r2[j], r3[j], r3[i], shade(grass, 1.0 + rnd() * 0.15));
    }
    b.poly(r3, shade(grass, 1.15));
    b.surf(0);
    const trees = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < trees; i++) {
      const a = rnd() * TAU, d = rnd() * R * 0.4;
      if (zone.id <= 3) palm(b, Math.cos(a) * d, 1.4, Math.sin(a) * d, 3 + rnd() * 2, rnd); else pine(b, Math.cos(a) * d, 1.4, Math.sin(a) * d, 3 + rnd() * 2.5);
    }
    for (let i = 0; i < 3; i++) { const a = rnd() * TAU, d = R * (0.6 + rnd() * 0.3); rockInto(b, Math.cos(a) * d, 0.2, Math.sin(a) * d, 0.5 + rnd() * 0.6, 0.6 + rnd() * 0.6, 0x8a8f93, rnd); }
    if (rnd() < 0.3) { b.with(SURF.PLANK_H, () => b.box(R * 0.3, 1.2, R * 0.3, 0.7, 0.5, 0.5, 0x8c5a2e)); b.box(R * 0.3, 1.7, R * 0.3, 0.74, 0.12, 0.54, 0xe8c15a); } // treasure-ish chest
    const out = { group: b.build(), r: R * 0.82, isle: 1, isleR: R }, d6 = dice(R);
    if (zone.id <= 3 && d6() < 0.5) {
      const a0 = d6() * TAU, list = [];
      for (let i = 0, k = 2 + Math.floor(d6() * 3); i < k; i++) { const f = flamingo(d6), a = a0 + i * 0.16 + d6() * 0.06, rr = R * (0.84 + d6() * 0.05); f.group.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr); f.group.rotation.y = d6() * TAU; list.push(f); }
      settle(out, list); out.fauna = 'flamingo';
    }
    return out;
  },
  sandbar(rnd) {
    const b = new Builder();
    const R = 6 + rnd() * 4;
    b.push().scale(1.5, 1, 0.8).rotY(rnd() * 3);
    b.with(SURF.SAND, () => b.cyl(0, -0.6, 0, R, R * 0.7, 0.9, 0xe8d49a, 10, { topColor: 0xf2e2b0 }));
    b.pop();
    for (let i = 0; i < 4; i++) b.sphere((rnd() - 0.5) * R, 0.32, (rnd() - 0.5) * R * 0.6, 0.16, [0xf5c8c0, 0xffffff, 0xd9a070][i % 3], 4, 0.07);
    const out = { group: b.build(), r: R * 0.75, isle: 1, isleR: R * 1.2 }, d6 = dice(R);
    if (d6() < 0.65) {
      const list = [];
      for (let i = 0, k = 1 + Math.floor(d6() * 3); i < k; i++) { const sl = baskingSeal(d6), a = d6() * TAU, rr = R * 0.34 * Math.sqrt(d6()); sl.group.position.set(Math.cos(a) * rr + i * 0.3, 0.3, Math.sin(a) * rr); sl.group.rotation.y = d6() * TAU; list.push(sl); }
      settle(out, list); out.fauna = 'seal';
    }
    return out;
  },
  buoy(rnd) {
    const b = new Builder();
    const col = rnd() < 0.5 ? 0xd9402e : 0x2f9a4f;
    b.with(SURF.METAL, () => b.cyl(0, -0.5, 0, 0.7, 0.9, 0.9, col, 8), 0.7);
    b.cyl(0, 0.4, 0, 0.75, 0.75, 0.12, 0xf5f5f0, 8);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; b.beam([Math.cos(a) * 0.55, 0.5, Math.sin(a) * 0.55], [0, 2.1, 0], 0.045, col, 4); }
    b.cyl(0, 2.1, 0, 0.16, 0.16, 0.1, 0x3b3f45, 6);
    b.layer('glow').sphere(0, 2.35, 0, 0.15, col === 0xd9402e ? 0xff7a5a : 0x7dffa0, 5).layer('main');
    return { group: b.build(), r: 0.9, isle: null, float: 0.9, light: { y: 2.3, color: col === 0xd9402e ? 0xff7a5a : 0x7dffa0, range: 6 } };
  },
  coral(rnd) {
    const b = new Builder();
    const R = 3 + rnd() * 3;
    const cols = [0xff7a8a, 0xff9a4a, 0xb56bff, 0xffd24a, 0x4fd6c8, 0xff5aa0];
    rockInto(b, 0, 0, 0, R * 0.6, 0.5, 0xc8b89a, rnd, null, SURF.MASON); // pale reef limestone: speckle, no strata
    for (let i = 0; i < 7; i++) {
      const a = rnd() * TAU, d = rnd() * R * 0.8, c = cols[Math.floor(rnd() * cols.length)];
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (rnd() < 0.5) { for (let k = 0; k < 3; k++) b.beam([x, -0.3, z], [x + (rnd() - 0.5) * 0.9, 0.5 + rnd() * 0.7, z + (rnd() - 0.5) * 0.9], 0.13, c, 4, 0.06); }
      else b.sphere(x, 0.1, z, 0.5 + rnd() * 0.4, c, 6, 0.35, 0.5 + rnd() * 0.3, { botColor: shade(c, 0.7) });
    }
    return { group: b.build(), r: R * 0.6, isle: 1, isleR: R * 1.6 };
  },
  kelp(rnd) {
    const b = new Builder();
    const R = 4 + rnd() * 4;
    for (let i = 0; i < 16; i++) {
      const a = rnd() * TAU, d = rnd() * R, x = Math.cos(a) * d, z = Math.sin(a) * d, dir = rnd() * TAU, L = 1 + rnd() * 1.6;
      const col = [0x4a6a2a, 0x5a7a2f, 0x6a7a2a, 0x3f5f2f][i % 4];
      const e = [x + Math.cos(dir) * L, 0.05, z + Math.sin(dir) * L];
      b.quad([x, 0.06, z], [x + Math.sin(dir) * 0.25, 0.06, z - Math.cos(dir) * 0.25], [e[0] + Math.sin(dir) * 0.12, 0.05, e[2] - Math.cos(dir) * 0.12], e, col);
      b.sphere(x, 0.08, z, 0.16, 0x8a8a3a, 4);
    }
    return { group: b.build({ castShadow: false }), r: 0, isle: null, float: 1, drag: R };
  },
  wreck(rnd, zone) {
    const b = new Builder();
    const wood = zone.id >= 8 ? 0x3a3048 : 0x6a5238, dark = shade(wood, 0.7);
    b.push().rotY(rnd() * TAU).rotX(-0.5 - rnd() * 0.3).rotZ(rnd() * 0.5 - 0.25);
    b.surf(SURF.PLANK_H);
    // bow section sticking out
    for (let i = 0; i < 6; i++) {
      const t0 = i / 6, t1 = (i + 1) / 6, w0 = 2.2 * (1 - t0 * t0), w1 = 2.2 * (1 - t1 * t1);
      for (const sg of [1, -1]) {
        if (rnd() < 0.2) continue; // missing planks
        b.quad([sg * w0, 0, t0 * 7], [sg * w1, 0, t1 * 7], [sg * w1 * 0.4, -2.2, t1 * 6.4], [sg * w0 * 0.4, -2.2, t0 * 6.4], i % 2 ? wood : dark);
      }
      b.with(SURF.WOOD, () => b.beam([-w0, 0, t0 * 7], [w0, 0, t0 * 7], 0.1, dark, 4));
    }
    b.surf(SURF.WOOD);
    b.beam([0, 0, 2.5], [0.4, 5.5, 2.0], 0.16, dark, 5);
    b.beam([-1.6, 4.0, 2.1], [2.0, 4.4, 2.1], 0.08, dark, 4);
    b.surf(SURF.CLOTH);
    b.quad([-1.2, 4.0, 2.12], [0.6, 4.2, 2.12], [0.4, 2.6, 2.3], [-0.9, 2.9, 2.2], 0xb8b0a0); // torn sail
    b.surf(0);
    b.pop();
    rockInto(b, 2.5, 0, -1.5, 1.4, 1.0, 0x5a6268, rnd);
    return { group: b.build(), r: 4.2, isle: 0.3, loot: true };
  },
  spire(rnd, zone) {
    const b = new Builder();
    const col = zone.id === 9 ? 0x2a1640 : zone.id === 8 ? 0x1a1f3a : 0x3f484e;
    const glow = zone.id === 9 ? 0xc06bff : zone.id === 8 ? 0x4dfff0 : null;
    const n = 2 + Math.floor(rnd() * 3);
    let R = 0;
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, d = i === 0 ? 0 : 1.5 + rnd() * 3, r = 1.2 + rnd() * 1.4;
      rockInto(b, Math.cos(a) * d, 0, Math.sin(a) * d, r, 4 + rnd() * 8, col, rnd, glow);
      R = Math.max(R, d + r * 0.7);
    }
    return { group: b.build(), r: R, isle: 0.2, light: glow ? { y: 3, color: glow, range: 9 } : null };
  },
  iceberg(rnd) {
    const b = new Builder();
    b.jit = 0.02;
    const R = 4 + rnd() * 8, h = R * (0.5 + rnd() * 0.9), n = 7;
    const ring = (rad, y) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + rnd() * 0.4; const rr = rad * (0.7 + rnd() * 0.5); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
    const r0 = ring(R * 1.05, -1.5), r1 = ring(R, 0.6), r2 = ring(R * 0.7, h * 0.55), r3 = ring(R * 0.3, h);
    const cols = [0xeaf6fb, 0xd6eef7, 0xbfe3f2, 0xa8d6ee];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.surf(0).quad(r0[i], r0[j], r1[j], r1[i], 0x7fc6e0);
      b.surf(SURF.ICE, 1.6).quad(r1[i], r1[j], r2[j], r2[i], cols[(i * 3) % 4]); // layered ice cliff
      b.surf(SURF.SNOW).quad(r2[i], r2[j], r3[j], r3[i], cols[(i * 5 + 1) % 4]);
    }
    b.poly(r3, 0xffffff);
    b.surf(0);
    return { group: b.build(), r: R * 0.9, isle: 0.5, isleR: R * 1.1, ice: true };
  },
  floe(rnd) {
    const b = new Builder();
    b.jit = 0.02;
    const R = 2 + rnd() * 3.5, n = 7;
    const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = R * (0.7 + rnd() * 0.5); return [Math.cos(a) * rr, 0.28, Math.sin(a) * rr]; });
    b.with(SURF.SNOW, () => b.poly(pts, 0xf4fbff));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; b.quad(pts[i], pts[j], [pts[j][0], -0.4, pts[j][2]], [pts[i][0], -0.4, pts[i][2]], 0x9fd6ea); }
    const hump = rnd() < 0.3;
    if (hump) b.with(SURF.SNOW, () => b.box(0, 0.28, 0, R * 0.5, 0.3, R * 0.4, 0xeaf6fb, { top: 0.6 }));
    const out = { group: b.build(), r: R * 0.7, isle: null, float: 0.6, soft: true, ice: true }, d6 = dice(R), roll = d6();
    if (roll < 0.45) { settle(out, [penguins(d6, R, 0.28)]); out.fauna = 'penguin'; }
    else if (roll < 0.57 && !hump && R > 3.2) { const pb = polarBear(d6); pb.group.position.y = 0.28; pb.group.rotation.y = d6() * TAU; settle(out, [pb]); out.fauna = 'polarbear'; }
    else if (roll < 0.72) { const sl = baskingSeal(d6, true); sl.group.position.set(hump ? R * 0.42 : 0, 0.28, 0); sl.group.rotation.y = d6() * TAU; settle(out, [sl]); out.fauna = 'harpseal'; }
    return out;
  },
  vent(rnd, zone) {
    const b = new Builder();
    const glow = zone.id === 9 ? 0xc06bff : 0x4dfff0;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; rockInto(b, Math.cos(a) * 2.6, 0, Math.sin(a) * 2.6, 0.8, 0.5 + rnd() * 0.8, 0x1a1f3a, rnd, glow); }
    b.layer('glow').cyl(0, -0.1, 0, 1.8, 1.8, 0.14, glow, 10).layer('main');
    return { group: b.build(), r: 0, isle: null, bubbles: glow, light: { y: 1, color: glow, range: 12 } };
  },
  bone(rnd) {
    const b = new Builder();
    const col = 0xe6dfc8;
    b.push().rotY(rnd() * TAU);
    b.surf(SURF.MASON); // weathered, pitted bone
    for (let i = 0; i < 5; i++) {
      const z = (i - 2) * 2.2, h = 5 - Math.abs(i - 2) * 1.1;
      for (const sg of [1, -1]) {
        b.beam([sg * 0.3, -0.5, z], [sg * 2.6, h * 0.6, z], 0.26, col, 5, 0.2);
        b.beam([sg * 2.6, h * 0.6, z], [sg * 1.6, h, z], 0.2, shade(col, 0.9), 5, 0.08);
      }
      b.sphere(0, -0.1, z, 0.5, shade(col, 0.85), 5);
    }
    b.surf(0);
    b.pop();
    return { group: b.build(), r: 4.5, isle: 0.2 };
  },
};

// A fishing hotspot marker is drawn with particles; this is the little jumping fish.
export function jumperMesh() {
  const b = new Builder();
  b.sphere(0, 0, 0, 0.12, 0xb9c7d1, 5, 0.1, 0.3, { botColor: 0xe8eef2 });
  b.tri([0, 0.1, -0.28], [0, -0.1, -0.28], [0, 0, -0.45], 0x8fa5b4);
  return b.mesh(undefined, false);
}
export { pine, palm, rockInto, mixHex };
