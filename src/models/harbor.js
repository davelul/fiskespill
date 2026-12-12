// Saltwhistle Harbour: the home port. A cosy northern fishing town built as a
// stage set for the fixed isometric camera (which looks toward -X/-Z): the
// harbour basin opens toward +X/+Z, two quay legs with the landmark buildings
// face it, and the town steps up a terrace to the hill, chapel and windmill.
//
// Everything static is merged into two Builder groups (ground + town); people,
// gulls, moored boats, flags, smoke and the lighthouse beam are small extras.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { MAT, toon } from '../render/materials.js';
import { markCoast } from '../render/water.js';
import { shade, mixHex, lerp, clamp, smoothstep, noise2, makeRng, angDiff } from '../util.js';
import { buildBoat, makeFlag, waveFlag } from './boat.js';
import { buildCharacter, OUTFITS } from './character.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { villageGreen, raiseFrames, gardenStairs, quayWalk, innGarden, harbourLights, lanternFair } from './streets.js';
import { townSquare } from './square.js';
import { buildNorthRoadsStage2, buildNorthRoadsStage3, buildRenovatedShops, buildRenovatedHarbour, buildNorthStage3, buildGrandHotel, buildNorthStage5 } from './renovation.js';

const PI = Math.PI, HP = Math.PI / 2;

// ---------------------------------------------------------------------------
// Layout constants (world metres)
// ---------------------------------------------------------------------------
const Q = 14;      // the basin is the quadrant x > Q && z > Q; quay walls run along x = Q and z = Q
const QY = 1.6;    // quay / promenade level
const T2 = 4.6;    // upper terrace level
const T2Q = 18;    // distance from the quay line at which the terrace wall stands
const HILL = { x: -27, z: -27 };
const LH = { x: -18, z: 60 }; // lighthouse rock
const PIER = { x0: 38, x1: 42.4, z0: Q, z1: 66, hx0: 33.4, hz0: 57 }; // main pier along +Z, widened head
const J1 = { x0: Q, x1: 28, z: 36, hw: 1.1, y: 1.0 };  // side jetty along +X
const J2 = { z0: Q, z1: 27, x: 26, hw: 1.1, y: 1.0 };  // side jetty along +Z
const SLIP = { x0: 46, x1: 54, z0: 8, z1: 27 };         // shipyard slipway
const STAIRS = { a0: 2, a1: 6, lo: 1.5, hi: -4, run: 0.55, rise: 0.3 }; // two flights up to the terrace
const DOCK = { x: 48.3, z: 57, heading: 0, r: 14 };

// land circles (also handed to the water shader)
const ISLES = [
  { x: -13, z: -13, r: 41, beach: 1 },
  { x: 40, z: -7, r: 23, beach: 0.85 },
  { x: -7, z: 40, r: 23, beach: 0.85 },
];

const GARDENS = [[-28.5, 14.3, 5, 4], [14.3, -28.5, 4, 5]];

const PATHS = [
  [[-6.5, -6.5], [-15.5, -8], [-19, -16], [-25.5, -24.5]],
  [[-27, -27], [-32, -13], [-32.5, 2], [-31, 9]],
  [[-27, -27], [-13, -32], [2, -32.5], [9, -31]],
  [[9, 55], [1, 57.5], [-8, 59.5], [-14, 60.5]],
];

const C = {
  stoneA: 0x8f8c86, stoneB: 0x7d7a76, stoneC: 0x9d998e, cap: 0xb9b4a6, algae: 0x55664e,
  warmA: 0xa89c88, warmB: 0x988c7a, warmC: 0xb4a892,
  woodA: 0x9a7450, woodB: 0x86623f, woodC: 0xab8560, woodD: 0x8f6c49, dark: 0x4e3a2a, tar: 0x3a2e26, pale: 0xd9b77a,
  white: 0xf4efe2, iron: 0x3b3f45, lampIron: 0x2f4a44, brass: 0xe8c15a, lamp: 0xffe2a0,
  red: 0xd8402e, rope: 0xd9c79a, net: 0x3f8f8a, net2: 0x357a76, rust: 0xa8562e,
  ice: 0xdff1f6, silver: 0xb8c8d4, salmon: 0xf08a70, crab: 0xd9482e, mackerel: 0x4f7fa8,
};
const FLOWERS = [0xf2c230, 0xe8502e, 0xf08ab0, 0xf5f5f0, 0xb56bd9, 0xff9a3a];
const PENNANTS = [0xe8502e, 0xf2c230, 0x2f7fb8, 0xf4efe2, 0x4fa85a, 0xf08ab0];

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------
function landDist(x, z) { // > 0 inside land (metres from the natural coast)
  const n = (noise2(x * 0.09 + 7, z * 0.09 + 3, 11) - 0.5) * 2.2;
  let d = -99;
  for (let i = 0; i < 3; i++) { const c = ISLES[i]; d = Math.max(d, c.r - Math.hypot(x - c.x, z - c.z) + n); }
  // made ground behind the quay legs
  d = Math.max(d, Math.min(x - 6, 63 - x, z + 26, 40 - z), Math.min(z - 6, 63 - z, x + 26, 40 - x));
  d = Math.max(d, 11 - Math.hypot(x - LH.x, z - LH.z) + n * 0.5);
  return d;
}

function inlandH(x, z) {
  const dq = Math.max(Q - x, Q - z);
  if (dq < T2Q) return QY;
  if (dq < 30) return T2;
  const g = Math.exp(-((x - HILL.x) ** 2 + (z - HILL.z) ** 2) / (2 * 15 * 15));
  const e = Q - 30, dh = x < e && z < e ? Math.hypot(e - x, e - z) : dq - 30; // rounded around the terrace corner
  const k = smoothstep(0, 15, dh);
  return T2 + k * (8.6 * g + (noise2(x * 0.13, z * 0.13, 5) - 0.5) * 1.6 * (1 - g));
}

const slipY = (z) => lerp(QY, -1.0, clamp((z - SLIP.z0) / (SLIP.z1 - SLIP.z0), 0, 1));

function terrainH(x, z) {
  if (x > Q && z > Q) return -3;
  const d = landDist(x, z);
  const c = d < 0 ? Math.max(-3, d * 0.4) : d < 5 ? d * 0.2 : 1 + (d - 5) * 0.62;
  let h = Math.min(inlandH(x, z), c);
  const rl = Math.hypot(x - LH.x, z - LH.z);
  if (rl < 12) h = Math.max(h, 4.4 - 5.6 * smoothstep(6, 11.5, rl) + (rl > 6 ? (noise2(x * 0.4, z * 0.4, 2) - 0.5) * 1.2 : 0));
  if (x > SLIP.x0 && x < SLIP.x1 && z > SLIP.z0) h = Math.min(h, slipY(z) - 0.04);
  return h;
}

function pathDist(x, z) {
  let best = 99;
  for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) {
    const ax = p[i][0], az = p[i][1], bx = p[i + 1][0] - ax, bz = p[i + 1][1] - az;
    const t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - bx * t, z - az - bz * t));
  }
  return best;
}

// The floating landing stage at the berth, as people walk it: a bracket on the pier side, the gangway down, the float.
// (w is the float's width, 0 while it is put away; lift is how far the swell has raised it; rev counts changes of w)
const STAGE = { x: PIER.x1 + 0.6, z: DOCK.z, w: 0, top: 0.38, lift: 0, rev: 0 };
function stageY(x, z) {
  if (STAGE.w < 1.3) return null;
  const lx = x - STAGE.x, lz = z - STAGE.z;
  if (lz < -8.25 || lz > 4.5) return null;
  if (lz < -6.95) return lx >= -0.65 && lx <= 1.05 ? QY : null;
  if (lz < -3.7) return lx >= 0.15 && lx <= 1.0 ? lerp(QY, 0.42, clamp((lz + 7) / 3.4, 0, 1)) : null;
  return lx >= 0.15 && lx <= STAGE.w - 0.15 ? STAGE.top : null;
}

// Town stage 3: the loading quay east of the shipyard, with the warehouse and the crane (Warehouse Row, quest 22).
const ROW = { x0: 56.8, x1: 71, z0: -4.4, z1: 13, on: false };

// Town stage 2: a third jetty off the quay along x = Q (the "new jetty"). Town stage 4: the long breakwater, a
// stone mole running out from the end of the loading quay with a big quay along its inner side and a harbour
// light at its head. Both are given to the sea as quay boxes while they stand, like the old piers.
const J3 = { x0: Q, x1: 27, z: 53.5, hw: 1.1, y: 1.0, on: false };
const MOLE = { x0: 64, x1: 68.5, z0: 12.5, z1: 44, on: false };

// Height people stand at (terrain, piers, jetties, stairs, the landing stage).
function groundY(x, z) {
  const sy = stageY(x, z);
  if (sy != null) return sy;
  if (ROW.on && x >= ROW.x0 && x <= ROW.x1 && z >= ROW.z0 && z <= ROW.z1) return QY;
  if (z > Q - 0.2) {
    const px0 = ROW.on ? 37.5 : PIER.x0;
    const phx0 = ROW.on ? 31.8 : PIER.hx0, phz0 = ROW.on ? 56.5 : PIER.hz0;
    if (x >= px0 && x <= PIER.x1 && z <= PIER.z1) return QY;
    if (x >= phx0 && x <= PIER.x1 && z >= phz0 && z <= PIER.z1) return QY;
    const j2hw = ROW.on && z >= J2.z1 - 1.9 ? 2.25 : (ROW.on ? 1.25 : J2.hw);
    if (Math.abs(x - J2.x) <= j2hw && z <= J2.z1 + 0.25 && z > Q) return lerp(QY, ROW.on ? 1.05 : J2.y, clamp((z - Q) / 3, 0, 1));
  }
  const j1hw = ROW.on && x >= J1.x1 - 1.9 ? 2.25 : (ROW.on ? 1.25 : J1.hw);
  if (x > Q && Math.abs(z - J1.z) <= j1hw && x <= J1.x1 + 0.25) return lerp(QY, ROW.on ? 1.05 : J1.y, clamp((x - Q) / 3, 0, 1));
  const j3hw = ROW.on && x >= J3.x1 - 1.9 ? 2.25 : (ROW.on ? 1.25 : J3.hw);
  if (J3.on && x > Q && Math.abs(z - J3.z) <= j3hw && x <= J3.x1 + 0.25) return lerp(QY, ROW.on ? 1.05 : J3.y, clamp((x - Q) / 3, 0, 1));
  if (MOLE.on && x >= MOLE.x0 && x <= MOLE.x1 - 0.7 && z >= MOLE.z0 && z <= MOLE.z1) return QY;
  const s = STAIRS;
  if (x >= s.a0 && x <= s.a1 && z <= s.lo && z >= s.hi) return Math.min(T2, QY + s.rise * Math.ceil((s.lo - z) / s.run));
  if (z >= s.a0 && z <= s.a1 && x <= s.lo && x >= s.hi) return Math.min(T2, QY + s.rise * Math.ceil((s.lo - x) / s.run));
  return terrainH(x, z) + 0.03;
}

// Colour of a terrain triangle; also reports its surface type in _gs.
let _gs = 0;
function groundCol(x, z, h, ny) {
  const dq = Math.max(Q - x, Q - z);
  const n = noise2(x * 0.14, z * 0.14, 3), n2 = noise2(x * 0.45, z * 0.45, 9);
  const d = landDist(x, z);
  const rl = Math.hypot(x - LH.x, z - LH.z);
  _gs = SURF.ROCK;
  if (rl < 11.5 && h > 0.5) return n2 > 0.55 ? 0x8a8c8a : n2 > 0.3 ? 0x7a7d7c : 0x6c7072;
  _gs = SURF.SAND;
  if (h < 0.3) return mixHex(0xbfa874, 0xa5916a, n2);
  if (h < 0.62 && !(x > SLIP.x0 && x < SLIP.x1 && z > SLIP.z0 && z < Q)) return mixHex(0xd6c28c, 0xc4ae7c, n2); // damp band above the waterline
  _gs = SURF.COBBLE;
  if (x > SLIP.x0 && x < SLIP.x1 && z > SLIP.z0 && z < Q) return 0x8a8478;
  if (dq < T2Q && h > QY - 0.03) {
    if (x > 43 && z < Q && z > -4) { _gs = SURF.DIRT; return mixHex(0xbba678, 0xa8946a, n2); } // shipyard yard
    return n2 > 0.5 ? 0x827e76 : 0x77736c;
  }
  _gs = SURF.SAND;
  if (d < 5.6 + n * 2.5 || h < 1.15) return mixHex(0xe9d7a0, 0xd8c184, n2);
  _gs = SURF.COBBLE;
  if (dq < 22 && h > T2 - 0.2) return n2 > 0.5 ? 0x9a958a : 0x8e897f;
  _gs = SURF.DIRT;
  if (pathDist(x, z) < 1.25) return n2 > 0.5 ? 0xc9ad7c : 0xbb9f70;
  _gs = SURF.ROCK;
  if (ny < 0.74) return n2 > 0.5 ? 0x8d8a82 : 0x7c7a74;
  _gs = SURF.GRASS; // the pattern carries the detail, so the per-triangle patches stay gentle
  if (ny < 0.84) return n2 > 0.5 ? 0x5f9a48 : 0x548c42;
  if (n2 > 0.82) return mixHex(0xa5c462, 0x6fae4a, 0.4);
  return n > 0.62 ? mixHex(0x86bd55, 0x6fae4a, 0.4) : n > 0.4 ? 0x6fae4a : mixHex(0x5d9c44, 0x6fae4a, 0.4);
}

function buildTerrain(g) {
  const S = 2, X0 = -74, N = 74, e = 0.02;
  const H = new Float32Array(N * N * 4).fill(-1.6), ok = new Uint8Array(N * N);
  // sample exactly on the grid where the ground is continuous (no cracks), just inside the cell at steps
  const hs = (x, z, ox, oz) => { const a = terrainH(x + ox, z + oz), c = terrainH(x, z); return Math.abs(a - c) < 0.12 ? c : a; };
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const x0 = X0 + ix * S, z0 = X0 + iz * S, x1 = x0 + S, z1 = z0 + S;
    const h00 = hs(x0, z0, e, e), h10 = hs(x1, z0, -e, e), h11 = hs(x1, z1, -e, -e), h01 = hs(x0, z1, e, -e);
    if (Math.max(h00, h10, h11, h01) < -1.3) continue;
    const i = (iz * N + ix) * 4;
    ok[iz * N + ix] = 1; H[i] = h00; H[i + 1] = h10; H[i + 2] = h11; H[i + 3] = h01;
    const P = [[x0, h00, z0], [x1, h10, z0], [x1, h11, z1], [x0, h01, z1]];
    const tris = (ix + iz) & 1 ? [[0, 2, 1], [0, 3, 2]] : [[0, 3, 1], [1, 3, 2]];
    for (const t of tris) {
      const a = P[t[0]], b = P[t[1]], c = P[t[2]];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
      const col = groundCol(cx, cz, cy, Math.abs(ny) / Math.hypot(nx, ny, nz));
      g.surf(_gs).tri(a, b, c, col);
    }
  }
  // vertical skirts wherever neighbouring cells do not meet (quay edges, terrace, slipway)
  g.surf(SURF.STONE);
  const skirt = (a, b, c, d) => { if (Math.abs(a[1] - d[1]) > 0.04 || Math.abs(b[1] - c[1]) > 0.04) g.quad(a, b, c, d, Math.max(a[1], b[1]) < 1 ? 0x8c7d62 : 0x7d7a76); };
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const a = iz * N + ix, x1 = X0 + (ix + 1) * S, z0 = X0 + iz * S, z1 = z0 + S, x0 = x1 - S;
    if (ix < N - 1) { const b = a + 1; if (ok[a] || ok[b]) skirt([x1, H[a * 4 + 1], z0], [x1, H[a * 4 + 2], z1], [x1, H[b * 4 + 3], z1], [x1, H[b * 4], z0]); }
    if (iz < N - 1) { const b = a + N; if (ok[a] || ok[b]) skirt([x0, H[a * 4 + 3], z1], [x1, H[a * 4 + 2], z1], [x1, H[b * 4 + 1], z1], [x0, H[b * 4], z1]); }
  }
  g.surf(0);
}

function inStairs(x, z) {
  const s = STAIRS;
  return (x > s.a0 - 0.6 && x < s.a1 + 0.6 && z < s.lo + 0.2) || (z > s.a0 - 0.6 && z < s.a1 + 0.6 && x < s.lo + 0.2);
}

// The slabs only carry broad, soft colour drift; the FLAG / COBBLE patterns
// draw the actual stones, so slabs butt together without gaps.
function buildPaving(g) {
  const jit = g.jit; g.jit = 0.012;
  const tone = (x, z) => mixHex(0x9d988c, 0xaea999, clamp(noise2(x * 0.11 + 3, z * 0.11 + 8, 21) * 1.5 - 0.25, 0, 1));
  const emitSlab = (xa, xb, z0) => {
    if (xb - xa < 0.25) return;
    const cx = (xa + xb) / 2, cz = z0 + 0.5;
    if (cx > Q - 0.3 && cz > Q - 0.3) return;
    const dq = Math.max(Q - cx, Q - cz);
    const plaza = cx < Q && cz < Q;
    if (!plaza && dq > 8) return;
    if (cx > 43 && cz < Q) return; // shipyard yard is bare earth
    if (plaza && inStairs(cx, cz)) return;
    if (terrainH(cx, cz) < QY - 0.01) return;
    let col = tone(cx, cz);
    if (plaza) col = mixHex(col, 0xd2bd98, 0.55);
    const y = QY + 0.03;
    g.surf(plaza ? SURF.FLAG : SURF.COBBLE).quad([xa, y, z0], [xa, y, z0 + 1], [xb, y, z0 + 1], [xb, y, z0], col);
  };
  for (let iz = -4; iz < 57; iz++) {
    const off = iz & 1 ? 1 : 0;
    for (let x0 = -4 - off; x0 < 57; x0 += 2) {
      const xa = Math.max(x0, -4), xb = Math.min(x0 + 2, 57);
      // Clip cleanly at the plaza edge (x = Q) and shipyard earth edge (x = 43) so no staggered teeth overhang.
      if (xa < Q && xb > Q) { emitSlab(xa, Q, iz); emitSlab(Q, xb, iz); }
      else if (xa < 43 && xb > 43) { emitSlab(xa, 43, iz); emitSlab(43, xb, iz); }
      else emitSlab(xa, xb, iz);
    }
  }
  // Dressed-stone curb framing the plaza where flagstones meet the quay cobblestones
  const cy = QY + 0.042, cw = 0.17;
  g.surf(SURF.MASON);
  for (let i = -4; i < Q; i++) {
    const c = i + 0.5, col = i % 2 ? C.cap : shade(C.cap, 0.94);
    if (terrainH(Q, c) >= QY - 0.01) g.quad([Q - cw, cy, i], [Q - cw, cy, i + 1], [Q + cw, cy, i + 1], [Q + cw, cy, i], col);
    if (terrainH(c, Q) >= QY - 0.01) g.quad([i, cy, Q - cw], [i, cy, Q + cw], [i + 1, cy, Q + cw], [i + 1, cy, Q - cw], col);
  }
  // terrace street
  for (let i = -18; i < 56; i += 2) for (let j = 0; j < 2; j++) {
    const a = i + (j ? 1 : 0), c0 = Q - T2Q - 0.6 - j * 1.6, c1 = c0 - 1.5;
    const y = T2 + 0.03;
    const cA = a + 1, mid = (c0 + c1) / 2;
    g.surf(SURF.COBBLE);
    if (cA > Q - T2Q - 0.4) {
      if (terrainH(cA, mid) > T2 - 0.01) g.quad([a, y, c1], [a, y, c0], [a + 2, y, c0], [a + 2, y, c1], mixHex(tone(cA, mid), 0xcbb898, 0.3));
      if (terrainH(mid, cA) > T2 - 0.01) g.quad([c1, y, a], [c0, y, a], [c0, y, a + 2], [c1, y, a + 2], mixHex(tone(mid, cA), 0xcbb898, 0.3));
    }
  }
  g.surf(0); g.jit = jit;
}

// ---------------------------------------------------------------------------
// Small prop helpers (all draw in the Builder's current local frame)
// ---------------------------------------------------------------------------
const wp = (b, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(b.m);

// Stone wall along local +X from 0..len, centred on local z = 0.
function stoneWall(b, len, y0, y1, o = {}) {
  const ch = o.course ?? 0.55, th = o.thick ?? 0.7, cols = o.cols ?? [C.stoneA, C.stoneB, C.stoneC];
  const s0 = b.sid, k0 = b.sscale;
  b.surf(SURF.MASON);
  let row = 0;
  for (let y = y1 - ch; y > y0 - ch + 0.01; y -= ch, row++) {
    const yb = Math.max(y, y0);
    let x = row % 2 ? -0.9 : 0, k = row * 7 + Math.abs(Math.round(o.seed ?? 0));
    while (x < len) {
      const l = 1.5 + ((k * 37) % 5) * 0.14; k++;
      const xa = Math.max(0, x), xb = Math.min(len, x + l);
      if (xb - xa > 0.05) {
        let col = cols[k % cols.length];
        if (o.algae && yb < 0.5) col = mixHex(col, C.algae, yb < -0.1 ? 0.85 : 0.5);
        b.box((xa + xb) / 2, yb, -((k * 13) % 4) * 0.02, xb - xa - 0.03, y + ch - yb - 0.03, th, col, { noBottom: true });
      }
      x += l;
    }
  }
  if (o.cap) for (let x = 0, i = 0; x < len; x += 1.8, i++) {
    const l = Math.min(1.8, len - x);
    b.box(x + l / 2, y1, 0, l - 0.03, o.capH ?? 0.14, th + 0.18, i % 2 ? C.cap : shade(C.cap, 0.93), { noBottom: true });
  }
  b.surf(s0, k0);
}

function crate(b, x, y, z, s = 0.6, col = 0xb5844c, h = s * 0.8) {
  b.with(SURF.PLANK_H, () => b.box(x, y, z, s, h, s, col, { noBottom: true }), 0.75);
  b.box(x, y + h, z, s * 1.05, 0.05, s * 1.05, shade(col, 0.8), { noBottom: true });
  b.box(x, y + h * 0.45, z, s * 1.03, 0.07, s * 1.03, shade(col, 0.72), { noBottom: true });
}
function fishCrate(b, x, y, z, kind = 0, s = 0.7) {
  b.box(x, y, z, s, 0.3, s * 0.75, [0x4f8fc0, 0xe8a23a, 0xb5844c, 0x4fa85a][kind % 4], { noBottom: true });
  b.box(x, y + 0.3, z, s * 0.88, 0.05, s * 0.62, C.ice, { noBottom: true });
  const fc = [C.silver, C.salmon, C.mackerel, C.crab][kind % 4];
  for (let i = 0; i < 3; i++) b.box(x + (i - 1) * s * 0.26, y + 0.35, z + ((i % 2) - 0.5) * 0.08, s * 0.2, 0.06, s * 0.5, i === 1 ? shade(fc, 0.85) : fc, { noBottom: true });
}
function barrel(b, x, y, z, r = 0.34, h = 0.9, col = 0x9a6b42) {
  b.with(SURF.PLANK_V, () => {
    b.cyl(x, y, z, r * 0.84, r, h * 0.5, col, 8, { noTop: true, noBottom: true });
    b.cyl(x, y + h * 0.5, z, r, r * 0.84, h * 0.5, col, 8, { noBottom: true, topColor: shade(col, 0.72) });
  }, 0.6);
  b.cyl(x, y + h * 0.16, z, r * 0.92, r * 0.95, 0.07, C.iron, 8, { noTop: true, noBottom: true });
  b.cyl(x, y + h * 0.78, z, r * 0.95, r * 0.92, 0.07, C.iron, 8, { noTop: true, noBottom: true });
}
function lobsterPot(b, x, y, z, ry = 0, s = 1) {
  b.push().move(x, y, z).rotY(ry).scale(s);
  b.prism([[-0.32, 0], [0.32, 0], [0.32, 0.22], [0.17, 0.42], [-0.17, 0.42], [-0.32, 0.22]], 0, 0.8, C.net, 0x8a6a46);
  for (const zz of [-0.41, 0, 0.41]) b.box(0, 0, zz, 0.68, 0.05, 0.05, 0x6e5236);
  b.box(0, 0.42, 0, 0.36, 0.03, 0.84, 0x6e5236);
  b.pop();
}
function crabPots(b, x, y, z, ry = 0) {
  b.push().move(x, y, z).rotY(ry);
  const pot = (px, py, pz, c) => { b.box(px, py, pz, 0.8, 0.36, 0.6, c, { noBottom: true }); b.box(px, py + 0.36, pz, 0.84, 0.04, 0.64, 0x2c3e50, { noBottom: true }); b.box(px, py + 0.14, pz + 0.31, 0.24, 0.14, 0.02, 0xf2c230); };
  pot(-0.85, 0, 0, 0x4a6a5a); pot(0, 0, 0, 0x3f6f8c); pot(0.85, 0, 0, 0x4a6a5a);
  pot(-0.42, 0.4, 0, 0x3f6f8c); pot(0.42, 0.4, 0, 0x5a7a52); pot(0, 0.8, 0, 0x4a6a5a);
  b.pop();
}
function ropeCoil(b, x, y, z, r = 0.3) { b.cyl(x, y, z, r, r, 0.08, C.rope, 8, { noBottom: true }); b.cyl(x, y + 0.08, z, r * 0.66, r * 0.66, 0.07, shade(C.rope, 0.88), 8, { noBottom: true }); }
function sack(b, x, y, z, col = 0xcbb48a) { b.sphere(x, y + 0.26, z, 0.3, col, 5, 0.28, 0.36, { rings: 3 }); b.box(x, y + 0.5, z, 0.12, 0.1, 0.12, shade(col, 0.8)); }
function bollard(b, x, y, z) { b.cyl(x, y, z, 0.17, 0.14, 0.42, C.iron, 6, { noBottom: true }); b.cyl(x, y + 0.42, z, 0.23, 0.2, 0.12, 0x2a2d32, 6); }
function piling(b, x, z, top, r = 0.23) {
  b.with(SURF.WOOD, () => b.cyl(x, -2.2, z, r + 0.02, r, top + 2.2, C.tar, 6, { noBottom: true, topColor: 0x8a7458 }));
  b.cyl(x, -0.5, z, r + 0.035, r + 0.035, 0.85, 0x4c5c46, 6, { noTop: true, noBottom: true });
}
function tyre(b, x, y, z, ry = 0) { b.push().move(x, y, z).rotY(ry).rotX(HP); b.cyl(0, -0.1, 0, 0.36, 0.36, 0.2, 0x24262a, 8); b.cyl(0, 0.1, 0, 0.16, 0.16, 0.02, 0x4a4d52, 6); b.pop(); }
function ladder(b, x, y0, y1, z, ry = 0) {
  b.push().move(x, 0, z).rotY(ry);
  for (const s of [-0.22, 0.22]) b.box(s, y0, 0, 0.06, y1 - y0, 0.06, C.iron);
  for (let y = y0 + 0.25; y < y1; y += 0.32) b.box(0, y, 0, 0.44, 0.05, 0.05, 0x5a626a);
  b.pop();
}
function lampPost(b, ctx, x, y, z, h = 3.3, quest = false) {
  b.cyl(x, y, z, 0.17, 0.12, 0.36, C.lampIron, 6, { noBottom: true });
  b.cyl(x, y + 0.36, z, 0.065, 0.05, h - 0.36, C.lampIron, 5, { noBottom: true });
  b.box(x, y + h, z, 0.36, 0.06, 0.36, C.lampIron);
  b.box(x, y + h + 0.06, z, 0.26, 0.36, 0.26, 0x4c5550);   // dark glass; the lit panes are their own mesh, so a lamp can be out
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(x + dx * 0.135, y + h + 0.06, z + dz * 0.135, 0.04, 0.36, 0.04, C.lampIron); // the frame round the glass
  b.cyl(x, y + h + 0.44, z, 0.3, 0, 0.24, C.lampIron, 4, { phase: PI / 4 });
  const p = wp(b, x, y + h + 0.2, z); p.quest = quest; // quest lamps are the ones Amos asks you to light
  ctx.lamps.push(p);
}
// A painted name board on a shop front, centred on local (x, y), its face at local z, facing local +Z.
// The board is part of the merged mesh; the lettering is a textured plane laid on it after the build.
function shopSign(b, ctx, text, x, y, z, w, h, o = {}) {
  const bg = o.bg ?? 0x2f5f8a, frame = o.frame ?? C.dark;
  if (!o.bare) { b.box(x, y - h / 2 - 0.06, z - 0.06, w + 0.16, h + 0.12, 0.12, frame); b.box(x, y - h / 2, z - 0.01, w, h, 0.04, bg); }
  const p = wp(b, x, y, z + 0.035), dir = new THREE.Vector3(0, 0, 1).transformDirection(b.m);
  ctx.signs.push({ text, p, ry: Math.atan2(dir.x, dir.z), w, h, bg: o.bare ? null : bg, ink: o.ink ?? 0xf6ecd2 });
}
function signMesh(sg) {
  const W = 512, H = Math.max(64, Math.round(W * sg.h / sg.w)), cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), hex = (v) => '#' + v.toString(16).padStart(6, '0');
  if (sg.bg != null) {
    c.fillStyle = hex(sg.bg); c.fillRect(0, 0, W, H);
    c.strokeStyle = hex(sg.ink); c.globalAlpha = 0.55; c.lineWidth = Math.max(3, H * 0.045); const m = H * 0.12; c.strokeRect(m, m, W - m * 2, H - m * 2); c.globalAlpha = 1;
  }
  let fs = H * 0.7;
  c.font = `bold ${fs}px Georgia, 'Times New Roman', serif`;
  const tw = c.measureText(sg.text).width, maxW = W * 0.86;
  if (tw > maxW) { fs *= maxW / tw; c.font = `bold ${fs}px Georgia, 'Times New Roman', serif`; }
  c.fillStyle = hex(sg.ink); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(sg.text, W / 2, H / 2 + fs * 0.06);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(sg.w, sg.h);
  geo.setAttribute('surf', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4));
  const m = new THREE.Mesh(geo, toon(0xffffff, { map: tex, transparent: sg.bg == null, side: THREE.FrontSide }));
  m.position.copy(sg.p); m.rotation.y = sg.ry; m.castShadow = false; m.receiveShadow = true;
  return m;
}
// Glowing neon-tube shop/landmark signboard: dark enamel cabinet + bloomed neon-tube lettering.
function neonSign(b, ctx, text, x, y, z, w, h, o = {}) {
  const frame = o.frame ?? 0x1a222b, bg = o.bg ?? 0x0c141d;
  b.box(x, y - h / 2 - 0.08, z - 0.09, w + 0.22, h + 0.16, 0.16, frame);
  b.box(x, y - h / 2, z - 0.02, w + 0.04, h + 0.04, 0.06, bg);
  const p = wp(b, x, y, z + 0.03), dir = new THREE.Vector3(0, 0, 1).transformDirection(b.m);
  (ctx.neonSigns ??= []).push({ text, p, ry: Math.atan2(dir.x, dir.z), w, h, glow: o.glow ?? '#5ef2ff', accent: o.accent ?? null, sub: o.sub ?? null });
}
function neonSignMesh(sg) {
  const W = 512, H = Math.max(88, Math.round(W * sg.h / sg.w)), cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#0b131c'; c.fillRect(0, 0, W, H);
  // outer glowing neon tube border
  const m = Math.max(8, H * 0.11);
  c.save();
  c.strokeStyle = sg.accent ?? sg.glow;
  c.shadowColor = sg.accent ?? sg.glow;
  c.shadowBlur = 16;
  c.lineWidth = Math.max(4, H * 0.055);
  c.strokeRect(m, m, W - m * 2, H - m * 2);
  c.strokeStyle = '#ffffff';
  c.globalAlpha = 0.65;
  c.lineWidth = Math.max(1.5, H * 0.02);
  c.strokeRect(m, m, W - m * 2, H - m * 2);
  c.restore();
  // neon lettering: colored bloom halo + bright hot white-tinted core
  let fs = sg.sub ? H * 0.46 : H * 0.58;
  c.font = `900 ${fs}px system-ui, 'Trebuchet MS', sans-serif`;
  const tw = c.measureText(sg.text).width, maxW = W * 0.84;
  if (tw > maxW) { fs *= maxW / tw; c.font = `900 ${fs}px system-ui, 'Trebuchet MS', sans-serif`; }
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const cy = sg.sub ? H * 0.41 : H * 0.53;
  c.save();
  c.shadowColor = sg.glow; c.shadowBlur = 22;
  c.fillStyle = sg.glow;
  c.fillText(sg.text, W / 2, cy);
  c.shadowBlur = 10;
  c.fillText(sg.text, W / 2, cy);
  c.fillStyle = '#ffffff'; c.globalAlpha = 0.72;
  c.fillText(sg.text, W / 2, cy);
  if (sg.sub) {
    const sfs = Math.max(14, H * 0.2);
    c.font = `700 ${sfs}px system-ui, sans-serif`;
    c.globalAlpha = 0.92;
    c.shadowColor = sg.accent ?? sg.glow; c.shadowBlur = 10;
    c.fillStyle = sg.accent ?? sg.glow;
    c.fillText(sg.sub, W / 2, H * 0.76);
  }
  c.restore();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(sg.w, sg.h);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(sg.p); mesh.rotation.y = sg.ry; mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.userData.isNeon = true;
  return mesh;
}
function bench(b, x, y, z, ry = 0, col = 0x3f8f8a) {
  b.push().move(x, y, z).rotY(ry);
  for (const s of [-0.62, 0.62]) { b.box(s, 0, 0, 0.08, 0.34, 0.4, C.iron); b.box(s, 0.34, -0.2, 0.08, 0.46, 0.07, C.iron); }
  b.with(SURF.PLANK_H, () => { b.box(0, 0.3, 0.02, 1.5, 0.07, 0.44, col); b.box(0, 0.52, -0.21, 1.5, 0.12, 0.06, col); b.box(0, 0.7, -0.21, 1.5, 0.12, 0.06, shade(col, 0.9)); }, 0.6);
  b.pop();
}
function flowers(b, x, y, z, n = 4, r = 0.4, seed = 0) {
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + seed, rr = r * (0.3 + 0.7 * ((i * 7 + seed * 3) % 5) / 5);
    b.box(x + Math.cos(a) * rr, y, z + Math.sin(a) * rr, 0.2, 0.2 + (i % 2) * 0.08, 0.2, FLOWERS[(i + seed) % FLOWERS.length], { noBottom: true });
  }
}
function planter(b, x, y, z, seed = 0, tub = 0x7a5236) {
  b.with(SURF.PLANK_V, () => b.cyl(x, y, z, 0.38, 0.46, 0.46, tub, 7, { noBottom: true, topColor: 0x4a3a2a }), 0.6);
  b.with(SURF.LEAF, () => b.sphere(x, y + 0.6, z, 0.42, 0x4c9442, 6, 0.3, 0.42, { rings: 3 }));
  flowers(b, x, y + 0.72, z, 4, 0.36, seed);
}
function pine(b, x, y, z, s = 1, tint = 0) {
  const tr = makeRng(Math.abs(Math.round(x * 91 + z * 57 + tint * 13)) + 1);
  const cols = tint ? [0x2c6646, 0x377852, 0x458e5e] : [0x275b3c, 0x326e48, 0x3e8453];
  const darkCol = shade(cols[0], 0.78);
  const leanX = (tr() - 0.5) * 0.14 * s, leanZ = (tr() - 0.5) * 0.14 * s;
  const topY = y + 5.6 * s;
  // Tapered trunk with visible wooden limbs poking out beneath the lowest boughs
  b.with(SURF.WOOD, () => {
    b.beam([x, y - 0.4, z], [x + leanX, y + 4.3 * s, z + leanZ], 0.21 * s, 0x6e4a2e, 5, 0.06 * s);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * PI * 2 + tr() * 0.6;
      const by = y + (1.15 + k * 0.26) * s;
      const len = (0.72 + tr() * 0.25) * s;
      b.beam([x + leanX * 0.25, by, z + leanZ * 0.25], [x + Math.cos(a) * len, by - 0.18 * s, z + Math.sin(a) * len], 0.065 * s, 0x5c3e26, 4, 0.03 * s);
    }
  });
  // Sculpted conifer tiers with radiating drooping needle boughs & per-tree wind metadata
  b.withTree(x, y, z, 5.8 * s, () => b.with(SURF.LEAF, () => {
    const a0 = tr() * PI * 2;
    for (let tier = 0; tier < 4; tier++) {
      const f = tier / 3;
      const ty = y + (1.2 + tier * 1.05) * s;
      const cx = x + leanX * (0.25 + f * 0.65), cz = z + leanZ * (0.25 + f * 0.65);
      const rad = (1.68 - tier * 0.34) * s;
      const col = cols[tier % 3];
      // Core needle volume
      b.cyl(cx, ty - 0.1 * s, cz, rad * 0.62, 0.06 * s, (1.45 - tier * 0.12) * s, shade(col, 0.92), 5, { phase: a0 + tier * 0.6 });
      // Radiating drooping bough fronds with layered upper/under needles
      const nB = tier < 3 ? 5 : 4;
      for (let k = 0; k < nB; k++) {
        const a = a0 + tier * 0.78 + (k / nB) * PI * 2 + (tr() - 0.5) * 0.28;
        const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
        const L = rad * (0.94 + tr() * 0.24);
        const w = (0.40 - tier * 0.06) * s;
        const root = [cx + dx * rad * 0.14, ty + 0.52 * s, cz + dz * rad * 0.14];
        const mid = [cx + dx * L * 0.56, ty + 0.18 * s, cz + dz * L * 0.56];
        const tip = [cx + dx * L, ty - 0.24 * s, cz + dz * L];
        const mL = [mid[0] + px * w, mid[1] - 0.08 * s, mid[2] + pz * w];
        const mR = [mid[0] - px * w, mid[1] - 0.08 * s, mid[2] - pz * w];
        const ridge = [mid[0], mid[1] + 0.15 * s, mid[2]];
        const cTop = shade(col, 0.96 + (k % 2) * 0.10);
        b.tri(root, mL, ridge, cTop);
        b.tri(root, ridge, mR, shade(cTop, 0.92));
        b.tri(ridge, mL, tip, shade(cTop, 1.06));
        b.tri(ridge, tip, mR, shade(cTop, 0.88));
        b.tri(root, mR, mL, darkCol);
      }
    }
    // Slender pointed needle leader at the crown
    b.cyl(x + leanX, topY - 0.95 * s, z + leanZ, 0.42 * s, 0, 1.15 * s, shade(cols[2], 1.1), 5, { phase: a0 });
  }));
}

function roundTree(b, x, y, z, s = 1, kind = 0) {
  const tr = makeRng(Math.abs(Math.round(x * 73 + z * 131 + kind * 17)) + 1);
  const lc = [[0x5aa84a, 0x3e7b36], [0x6cb84f, 0x488a38], [0xf0a8c0, 0xc87898], [0xa8c850, 0x7b9a36], [0xe0a040, 0xb06e26]][kind];
  const trunk = kind === 3 ? 0xe4dfd2 : 0x754e32;
  const barkDark = shade(trunk, 0.82);
  const leanX = (tr() - 0.5) * 0.28 * s, leanZ = (tr() - 0.5) * 0.28 * s;
  const forkX = x + leanX, forkY = y + 1.55 * s, forkZ = z + leanZ;
  const a0 = tr() * PI * 2;
  const branches = [];
  // Tapered slightly bent trunk + root flare + 4 visible forked wooden limbs reaching into the crown
  b.with(SURF.WOOD, () => {
    b.cyl(x, y - 0.35, z, 0.28 * s, 0.21 * s, 0.65 * s + 0.35, barkDark, 5, { noBottom: true, noTop: true });
    b.beam([x, y - 0.1, z], [forkX, forkY, forkZ], 0.21 * s, trunk, 5, 0.14 * s);
    // Central upper leader limb
    const topX = forkX + (tr() - 0.5) * 0.35 * s, topZ = forkZ + (tr() - 0.5) * 0.35 * s, topY = y + (2.95 + tr() * 0.25) * s;
    b.beam([forkX, forkY - 0.1 * s, forkZ], [topX, topY, topZ], 0.11 * s, trunk, 4, 0.055 * s);
    branches.push({ x: topX, y: topY + 0.35 * s, z: topZ, r: 1.05 * s, top: true });
    // 4 main forked limbs with visible bark beneath & between the foliage clusters
    for (let i = 0; i < 4; i++) {
      const a = a0 + (i / 4) * PI * 2 + (tr() - 0.5) * 0.42;
      const reach = (0.85 + tr() * 0.42) * s;
      const bh = y + (2.25 + tr() * 0.58) * s;
      const bx = forkX + Math.cos(a) * reach, bz = forkZ + Math.sin(a) * reach;
      b.beam([forkX, forkY - 0.18 * s, forkZ], [bx, bh, bz], 0.105 * s, i % 2 ? trunk : barkDark, 4, 0.048 * s);
      // Secondary twig forking off two of the limbs
      if (i % 2 === 0) {
        const ta = a + (i === 0 ? 0.65 : -0.65);
        const tx = bx + Math.cos(ta) * 0.48 * s, tz = bz + Math.sin(ta) * 0.48 * s, ty = bh + 0.28 * s;
        b.beam([lerp(forkX, bx, 0.58), lerp(forkY, bh, 0.58), lerp(forkZ, bz, 0.58)], [tx, ty, tz], 0.055 * s, barkDark, 4, 0.03 * s);
      }
      branches.push({ x: bx, y: bh + 0.25 * s, z: bz, r: (0.76 + tr() * 0.24) * s, a });
    }
  });
  // Sculpted branch-tip foliage clusters + distinct protruding low-poly leaf tufts
  b.withTree(x, y, z, 4.4 * s, () => b.with(SURF.LEAF, () => {
    for (let i = 0; i < branches.length; i++) {
      const br = branches[i];
      const topC = shade(lc[0], br.top ? 1.12 : 0.94 + (i % 3) * 0.07);
      const botC = shade(lc[1], br.top ? 1.04 : 0.90 + (i % 2) * 0.08);
      b.sphere(br.x, br.y, br.z, br.r, topC, 5, br.r * (0.78 + tr() * 0.14), br.r * (0.9 + tr() * 0.16), { rings: 3, botColor: botC });
      // Add a smaller secondary sub-tuft on each outer limb so the crown has real leafy lobes
      if (!br.top) {
        const sa = br.a + (i % 2 ? 0.52 : -0.52);
        const sx = br.x + Math.cos(sa) * br.r * 0.55, sz = br.z + Math.sin(sa) * br.r * 0.55, sy = br.y + (0.18 + tr() * 0.24) * s;
        b.sphere(sx, sy, sz, br.r * 0.62, shade(lc[0], 1.06), 5, br.r * 0.5, br.r * 0.6, { rings: 2, botColor: botC });
      }
    }
    // Distinct angled leaf-sprig blades around the outer crown & top so individual leaves catch the light
    for (let k = 0; k < 10; k++) {
      const a = a0 + (k / 10) * PI * 2 + (tr() - 0.5) * 0.3;
      const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
      const hi = k % 3 === 0;
      const baseR = (hi ? 0.72 : 1.05 + tr() * 0.28) * s;
      const ly = y + (hi ? 3.55 + tr() * 0.45 : 2.35 + tr() * 0.95) * s;
      const L = (0.58 + tr() * 0.24) * s, W = (0.28 + tr() * 0.08) * s;
      const p0 = [forkX + dx * baseR, ly, forkZ + dz * baseR];
      const pMid = [p0[0] + dx * L * 0.55, ly + (hi ? 0.22 : 0.06) * s, p0[2] + dz * L * 0.55];
      const pTip = [p0[0] + dx * L, ly - (hi ? -0.05 : 0.18) * s, p0[2] + dz * L];
      const cLeaf = shade(lc[0], hi ? 1.16 : 0.96 + (k % 2) * 0.12);
      b.tri(p0, [pMid[0] + px * W, pMid[1] + 0.08 * s, pMid[2] + pz * W], pTip, cLeaf);
      b.tri(p0, pTip, [pMid[0] - px * W, pMid[1] - 0.04 * s, pMid[2] - pz * W], shade(cLeaf, 0.88));
    }
  }));
}
function bush(b, x, y, z, s = 1, col = 0x4c9442) { const s0 = b.sid, k0 = b.sscale; b.surf(SURF.LEAF).sphere(x, y + 0.3 * s, z, 0.7 * s, col, 5, 0.5 * s, 0.6 * s, { rings: 3, botColor: shade(col, 0.8) }); b.surf(s0, k0); }
function rock(b, x, y, z, s, rng, col) {
  const c = col ?? [0x8a8c8a, 0x7a7d7c, 0x9a9890, 0x6c7072][Math.floor(rng() * 4)];
  b.push().move(x, y, z).rotY(rng() * 6.28).rotZ((rng() - 0.5) * 0.5);
  const ry = s * (0.55 + rng() * 0.3), rz = s * (0.7 + rng() * 0.4);
  b.with(SURF.ROCK, () => b.sphere(0, 0, 0, s, c, 5, ry, rz, { rings: 3, botColor: shade(c, 0.8) }));
  b.pop();
}
// Striped canvas sloping from (yB, zB) at the back to (yF, zF) at the front, x0..x1.
function awning(b, x0, x1, yB, zB, yF, zF, colA, colB, sw = 0.7, val = 0.26) {
  const n = Math.max(1, Math.round((x1 - x0) / sw)), w = (x1 - x0) / n;
  const s0 = b.sid, k0 = b.sscale;
  b.surf(SURF.CLOTH);
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, c = a + w, col = i % 2 ? colB : colA;
    b.quad([a, yF, zF], [c, yF, zF], [c, yB, zB], [a, yB, zB], col);
    if (val) b.tri([a, yF, zF], [c, yF, zF], [(a + c) / 2, yF - val, zF + 0.03], col), b.quad([a, yF - val * 0.45, zF + 0.01], [c, yF - val * 0.45, zF + 0.01], [c, yF, zF], [a, yF, zF], col);
  }
  b.surf(s0, k0);
}
function bunting(b, p0, p1, sag = 0.5, sp = 0.62) {
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), n = Math.max(2, Math.round(len / sp));
  const at = (t) => [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t) - 4 * sag * t * (1 - t), lerp(p0[2], p1[2], t)];
  for (let i = 0; i < n; i++) {
    const a = at(i / n), c = at((i + 1) / n);
    b.beam(a, c, 0.022, 0x4a4038, 3);
    const midD = ((i + 0.5) / n) * len;
    if (midD > 0.48 && len - midD > 0.48) { const q = at((i + 0.15) / n), r = at((i + 0.85) / n), m = at((i + 0.5) / n); b.tri(q, r, [m[0], m[1] - 0.5, m[2]], PENNANTS[i % PENNANTS.length]); }
  }
}
// Side-view fish silhouette in the local XY plane, nose toward +X.
function fishShape(b, s, col, d = 0.12, tail) {
  b.prism([[-0.42 * s, 0], [-0.15 * s, -0.2 * s], [0.25 * s, -0.17 * s], [0.5 * s, 0], [0.25 * s, 0.17 * s], [-0.15 * s, 0.2 * s]], 0, d, col, shade(col, 0.8));
  b.prism([[-0.36 * s, 0], [-0.62 * s, 0.2 * s], [-0.62 * s, -0.2 * s]], 0, d * 0.8, tail ?? shade(col, 0.78));
  for (const z of [d / 2 + 0.012, -d / 2 - 0.012]) b.box(0.3 * s, 0.02 * s, z, 0.08 * s, 0.08 * s, 0.02, 0xfffbe8);
}
function anchorIcon(b, s, col, d = 0.06) { // in XY plane centred, pointing down
  b.box(0, -0.42 * s, 0, 0.09 * s, 0.84 * s, d, col); b.box(0, 0.22 * s, 0, 0.42 * s, 0.08 * s, d, col);
  b.box(0, -0.44 * s, 0, 0.6 * s, 0.09 * s, d, col);
  for (const sg of [-1, 1]) b.box(sg * 0.3 * s, -0.4 * s, 0, 0.09 * s, 0.22 * s, d, col);
  b.cyl(0, 0.42 * s, 0, 0.1 * s, 0.1 * s, d, col, 6);
}
function gull(b, x, y, z, ry = 0) {
  b.push().move(x, y, z).rotY(ry);
  b.sphere(0, 0.2, 0, 0.13, 0xf8f8f4, 5, 0.12, 0.24, { rings: 3 });
  b.sphere(0, 0.36, 0.17, 0.09, 0xf8f8f4, 4, 0.09, 0.1, { rings: 3 });
  b.box(0, 0.33, 0.27, 0.04, 0.04, 0.1, 0xf2b830);
  for (const s of [-1, 1]) b.box(s * 0.12, 0.17, -0.05, 0.04, 0.11, 0.3, 0x9aa4ac);
  b.box(0, 0.16, -0.27, 0.1, 0.03, 0.12, 0x3a3f45);
  b.pop();
}

// ---------------------------------------------------------------------------
// Building parts. Local frame: footprint centred on the origin, front = +Z.
// ---------------------------------------------------------------------------
// Roof covering from its colour: warm clay colours get tiles, grey / blue / green ones slate.
function roofSurf(col) { return ((col >> 16) & 255) > (col & 255) * 1.25 ? SURF.TILE : SURF.SLATE; }
// Wall finish of a townhouse from its paint colour (and seed, so the street stays mixed).
function wallSurf(col, seed = 0) {
  if (col === 0xb5443a) return SURF.BRICK;
  if (col === 0xe08a6a) return seed % 2 ? SURF.PLASTER : SURF.BRICK;
  if (col === 0xe0a83a) return seed % 2 ? SURF.PLASTER : SURF.PLANK_H;
  return Math.min((col >> 16) & 255, (col >> 8) & 255, col & 255) > 150 ? SURF.PLASTER : SURF.PLANK_H; // whites and creams
}
// Pattern scale that reads well at the game's zoom for each wall / roof finish.
const PSCALE = { [SURF.PLANK_H]: 1.4, [SURF.PLANK_V]: 1.4, [SURF.BRICK]: 1.3, [SURF.PLASTER]: 1, [SURF.STONE]: 1, [SURF.TILE]: 1.2, [SURF.SLATE]: 1.2, [SURF.METAL]: 1 };
const psc = (id) => PSCALE[id] ?? 1;

function win(b, x, y, z, w, h, o = {}) {
  const t = o.trim ?? C.white;
  b.box(x, y - h / 2 - 0.08, z + 0.03, w + 0.2, h + 0.16, 0.06, t);
  b.layer('window').quad([x - w / 2, y - h / 2, z + 0.07], [x + w / 2, y - h / 2, z + 0.07], [x + w / 2, y + h / 2, z + 0.07], [x - w / 2, y + h / 2, z + 0.07], 0xffffff).layer('main');
  if (!o.plain) { b.box(x, y - h / 2, z + 0.085, 0.07, h, 0.02, t); b.box(x, y - 0.035 + h * 0.08, z + 0.085, w, 0.07, 0.02, t); }
  b.box(x, y - h / 2 - 0.15, z + 0.08, w + 0.34, 0.08, 0.16, t);
  if (o.shut) for (const s of [-1, 1]) b.box(x + s * (w / 2 + 0.25), y - h / 2 - 0.04, z + 0.035, 0.3, h + 0.08, 0.07, o.shut);
  if (o.box) {
    b.box(x, y - h / 2 - 0.4, z + 0.2, w + 0.3, 0.22, 0.28, 0x7a5236);
    b.box(x, y - h / 2 - 0.18, z + 0.2, w + 0.26, 0.1, 0.26, 0x4c9442);
    for (let i = 0; i < 4; i++) b.box(x + (i - 1.5) * (w + 0.1) / 4, y - h / 2 - 0.1, z + 0.2 + (i % 2) * 0.05, 0.19, 0.17, 0.19, FLOWERS[(i + (o.seed ?? 0)) % FLOWERS.length]);
  }
}
function side(b, sg, halfW, fn) { b.push().rotY(sg * HP).move(0, 0, halfW); fn(); b.pop(); } // then local x = -sg * building z
function door(b, x, y, z, o = {}) {
  const t = o.trim ?? C.white, col = o.col ?? 0x3a5a7c, w = o.w ?? 0.95;
  b.box(x, y, z + 0.03, w + 0.24, 2.18, 0.06, t);
  b.with(SURF.PLANK_V, () => b.box(x, y, z + 0.06, w, 2.04, 0.05, col), 0.8);
  b.box(x, y + 0.15, z + 0.09, w * 0.7, 0.75, 0.02, shade(col, 0.85));
  b.layer('window').quad([x - w * 0.3, y + 1.3, z + 0.1], [x + w * 0.3, y + 1.3, z + 0.1], [x + w * 0.3, y + 1.8, z + 0.1], [x - w * 0.3, y + 1.8, z + 0.1], 0xffffff).layer('main');
  b.box(x + w * 0.34, y + 1.0, z + 0.1, 0.08, 0.08, 0.05, C.brass);
  b.with(SURF.MASON, () => {
    b.box(x, y - 0.3, z + 0.5, w + 0.7, 0.3, 0.9, C.cap, { noBottom: true });
    b.box(x, y - 0.3, z + 1.05, w + 1.0, 0.15, 0.4, shade(C.cap, 0.92), { noBottom: true });
  });
  if (o.lamp !== false) {
    const lx = x + (o.lampSide ?? 1) * (w / 2 + 0.42);
    if (o.ctx) o.ctx.doorLamps.push(wp(b, lx, y + 1.76, z + 0.3));
    b.box(lx, y + 1.95, z + 0.12, 0.08, 0.06, 0.26, C.iron);
    b.layer('glow').box(lx, y + 1.62, z + 0.22, 0.2, 0.28, 0.2, C.lamp).layer('main');
    b.box(lx, y + 1.9, z + 0.22, 0.26, 0.06, 0.26, C.iron);
  }
  if (o.porch) { b.push().move(x, y + 2.3, z + 0.5); gable(b, w + 0.9, 0.5, 0.9, o.porch, 0.08, 2, t); b.pop(); }
}
// Gabled roof, ridge along local Z, eaves at y = 0.
// endSurf: surface of the gable-end walls; rs: roof covering (default from the colour).
function gable(b, w, h, d, col, over = 0.35, rows = 4, endCol = col, trim = C.white, endSurf = 0, rs = roofSurf(col)) {
  const hw = w / 2 + over, hd = d / 2 + over, sl = h / (w / 2), ye = -over * sl;
  const s0 = b.sid, k0 = b.sscale;
  for (const s of [-1, 1]) {
    b.surf(rs, psc(rs));
    for (let i = 0; i < rows; i++) { // the covering pattern draws the courses; the bands only add a soft drift
      const xa = s * hw * (1 - i / rows), xb = s * hw * (1 - (i + 1) / rows);
      const ya = h - Math.abs(xa) * sl, yb = h - Math.abs(xb) * sl;
      b.quad([xa, ya, -hd], [xa, ya, hd], [xb, yb, hd], [xb, yb, -hd], shade(col, i % 2 ? 0.96 : 1.01));
    }
    b.surf(0);
    for (const z of [hd + 0.01, -hd - 0.01]) b.quad([s * hw, ye, z], [0, h, z], [0, h - 0.28, z], [s * (hw - 0.02), ye - 0.26, z], trim);
  }
  b.surf(endSurf, psc(endSurf));
  b.tri([-w / 2, 0, d / 2], [w / 2, 0, d / 2], [0, h, d / 2], endCol);
  b.tri([w / 2, 0, -d / 2], [-w / 2, 0, -d / 2], [0, h, -d / 2], endCol);
  b.surf(0);
  b.box(0, h - 0.07, 0, 0.3, 0.16, hd * 2 + 0.06, shade(col, 0.72));
  b.surf(s0, k0);
}
function chimney(b, ctx, x, y0, z, h, col = 0x9a5a48, smoke = false) {
  b.with(((col >> 16) & 255) > (col & 255) * 1.25 ? SURF.BRICK : SURF.STONE, () => b.box(x, y0, z, 0.66, h, 0.66, col), 0.8);
  b.box(x, y0 + h * 0.5, z, 0.68, 0.08, 0.68, shade(col, 0.85));
  b.box(x, y0 + h, z, 0.84, 0.15, 0.84, shade(col, 0.78));
  b.cyl(x, y0 + h + 0.15, z, 0.17, 0.14, 0.32, 0x4a4a4a, 6);
  if (smoke) ctx.smoke.push(wp(b, x, y0 + h + 0.6, z));
}
function dormer(b, x, y, z, roofCol, wall, trim = C.white, ws = 0) {
  b.with(ws, () => b.box(x, y, z - 0.75, 1.3, 1.4, 1.5, wall), psc(ws));
  win(b, x, y + 0.75, z, 0.7, 0.8, { trim });
  b.push().move(x, y + 1.4, z - 0.75); gable(b, 1.3, 0.62, 1.5, roofCol, 0.16, 2, wall, trim, ws); b.pop();
}

// Generic colourful townhouse. o: {x,y,z,rot,w,d,floors,fh,wall,trim,roof,rh,gable,door,shut,boxes,chim,smoke,cols,seed,sign}
function townhouse(b, ctx, o) {
  const w = o.w, d = o.d, fl = o.floors ?? 2, fh = o.fh ?? 2.6, H = fl * fh + 0.3, rh = o.rh ?? w * 0.55;
  const trim = o.trim ?? C.white, wall = o.wall, seed = o.seed ?? 0, ws = o.ws ?? wallSurf(wall, seed);
  b.push().move(o.x, o.y, o.z).rotY(o.rot ?? 0);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.26, 3.3, d + 0.26, seed % 2 ? C.stoneB : C.stoneA, { noBottom: true }));
  b.with(ws, () => b.box(0, 0.3, 0, w, H - 0.3, d, wall, { noBottom: true }), psc(ws));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.3, sz * d / 2, 0.2, H - 0.3, 0.2, trim, { noBottom: true });
  for (let f = 1; f < fl; f++) b.box(0, 0.3 + f * fh - 0.07, 0, w + 0.1, 0.14, d + 0.1, trim);
  b.box(0, H - 0.12, 0, w + 0.14, 0.14, d + 0.14, trim);
  const n = o.cols ?? Math.max(2, Math.round(w / 1.9));
  const di = o.doorAt ?? (n > 2 ? Math.floor(n / 2) : seed % 2);
  const ww = Math.min(0.95, w / n - 0.85), wh = 1.25;
  for (let f = 0; f < fl; f++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 - n / 2) * (w / n), y = 0.3 + f * fh + fh * 0.56;
    if (f === 0 && i === di) { door(b, x, 0.3, d / 2, { col: o.door, trim, lampSide: i === 0 ? 1 : -1, porch: o.porch, ctx }); continue; }
    win(b, x, y, d / 2, ww, wh, { trim, shut: o.shut, box: o.boxes && (f + i + seed) % 2 === 0, seed: seed + i + f });
  }
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => {
    for (let f = 0; f < fl; f++) for (const zx of d > 6.5 ? [-d * 0.22, d * 0.22] : [0]) win(b, zx, 0.3 + f * fh + fh * 0.56, 0, 0.8, 1.15, { trim, shut: f > 0 ? o.shut : null });
  });
  b.push().move(0, H, 0);
  if (o.gable === 'side') { b.rotY(HP); gable(b, d, rh, w, o.roof, 0.35, 4, wall, trim, ws); } else gable(b, w, rh, d, o.roof, 0.35, 4, wall, trim, ws);
  b.pop();
  if (o.gable !== 'side') { // attic window + hoist beam in the street gable
    if (rh > 2) win(b, 0, H + rh * 0.36, d / 2, 0.6, 0.7, { trim });
    if (seed % 3 === 0) { b.box(0, H + rh * 0.72, d / 2 + 0.4, 0.12, 0.12, 0.9, C.dark); b.box(0, H + rh * 0.72 - 0.3, d / 2 + 0.78, 0.1, 0.3, 0.1, C.iron); }
  } else if (o.dormers !== false) {
    for (const x of w > 6 ? [-w * 0.24, w * 0.24] : [0]) dormer(b, x, H + rh * 0.12, d / 2 - 0.55, o.roof, wall, trim, ws);
  }
  if (o.chim !== false) {
    const cx = o.gable === 'side' ? (seed % 2 ? -1 : 1) * (w / 2 - 0.7) : (seed % 2 ? -1 : 1) * w * 0.22, cz = o.gable === 'side' ? -0.3 : -d * 0.2;
    const yr = o.gable === 'side' ? H + rh * (1 - Math.abs(cz) / (d / 2)) : H + rh * (1 - Math.abs(cx) / (w / 2));
    chimney(b, ctx, cx, yr - 0.7, cz, (o.gable === 'side' ? 1.5 : rh * Math.abs(cx) / (w / 2) + 1.3), 0x9a5a48, o.smoke);
  }
  if (o.sign) { // small hanging shop sign
    b.box(-w / 2 + 0.9, 0.3 + fh + 0.1, d / 2 + 0.5, 0.07, 0.07, 1.0, C.iron);
    b.box(-w / 2 + 0.9, 0.3 + fh - 0.75, d / 2 + 0.75, 0.07, 0.75, 0.9, o.sign);
    b.box(-w / 2 + 0.9, 0.3 + fh - 0.55, d / 2 + 0.75, 0.09, 0.35, 0.5, 0xf4efe2);
  }
  b.pop();
}

// ---------------------------------------------------------------------------
// Landmarks
// ---------------------------------------------------------------------------
function fishMarket(b, ctx) {
  const w = 13, d = 8, H = 3.65, wall = 0x3f8f8a, roofC = 0xc4573a;
  b.push().move(22.5, QY, 2);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.3, 3.25, d + 0.3, C.stoneA, { noBottom: true, topColor: 0x6c6862 }));
  b.with(SURF.PLANK_H, () => b.box(0, 0.25, -d / 2 + 0.15, w, H - 0.25, 0.3, wall), 1.4); // back wall
  b.with(SURF.PLASTER, () => b.box(0, 0.25, -d / 2 + 0.32, w - 0.4, H - 0.4, 0.04, 0xe9dfc8));
  for (const s of [-1, 1]) {
    b.with(SURF.PLANK_H, () => b.box(s * (w / 2 - 0.15), 0.25, -0.6, 0.3, H - 0.25, d - 1.2, wall), 1.4);
    side(b, s, w / 2, () => { win(b, s * 0.8, 2.1, 0, 1.3, 1.2, {}); });
  }
  const px = [-6.3, -3.15, 0, 3.15, 6.3];
  for (const x of px) {
    b.with(SURF.WOOD, () => b.box(x, 0.25, d / 2 - 0.2, 0.3, H - 0.25, 0.3, C.white));
    for (const s of [-1, 1]) if (Math.abs(x + s * 0.5) < 6.4) b.beam([x, H - 0.9, d / 2 - 0.2], [x + s * 0.7, H - 0.15, d / 2 - 0.2], 0.06, C.white, 4);
  }
  b.with(SURF.WOOD, () => b.box(0, H - 0.15, d / 2 - 0.2, w, 0.32, 0.36, C.white));
  // interior: ice chest, stacked crates, barrels, shelves, hanging fish
  b.box(-3.6, 0.25, -2.6, 3.4, 0.9, 1.3, 0xe9f4f7); b.box(-3.6, 1.15, -2.6, 3.5, 0.1, 1.4, 0x4f8fc0);
  for (let i = 0; i < 5; i++) fishCrate(b, -4.9 + i * 0.66, 1.25, -2.6, i, 0.6);
  for (let i = 0; i < 4; i++) crate(b, 2.2 + (i % 2) * 0.8, 0.25 + Math.floor(i / 2) * 0.6, -2.9, 0.72, i % 2 ? 0xb5844c : 0x9a7a4a);
  crate(b, 4.3, 0.25, -2.8, 0.8, 0x4f8fc0);
  barrel(b, 5.3, 0.25, -1.6); barrel(b, 5.5, 0.25, -0.7, 0.32, 0.85, 0x7a5a3a);
  b.box(0.2, 2.3, -3.6, 5.5, 0.08, 0.4, C.woodB);
  for (let i = 0; i < 7; i++) b.box(-2.2 + i * 0.8, 2.38, -3.6, 0.3, 0.3 + (i % 3) * 0.08, 0.26, [0xd9822b, 0x4f8fc0, 0xf2c230, 0x8a5a86][i % 4]);
  for (let i = 0; i < 9; i++) { const x = -5.4 + i * 1.35 + (i % 2) * 0.2; b.box(x, H - 0.95, d / 2 - 0.55, 0.14, 0.62, 0.28, i % 3 ? C.silver : 0x8fa8ba); b.box(x, H - 0.34, d / 2 - 0.55, 0.03, 0.2, 0.03, C.iron); }
  // roof (ridge along the street) + cupola + fish weathervane
  b.push().move(0, H, -0.2).rotY(HP); gable(b, d + 0.4, 2.7, w, roofC, 0.4, 5, wall, C.white, SURF.PLANK_H); b.pop();
  b.box(0, H + 2.5, -0.2, 1.3, 0.9, 1.3, C.white);
  for (const s of [-1, 1]) b.box(s * 0.66, H + 2.75, -0.2, 0.02, 0.45, 0.8, 0x34506b), b.box(0, H + 2.75, -0.2 + s * 0.66, 0.8, 0.45, 0.02, 0x34506b);
  b.with(SURF.TILE, () => b.cyl(0, H + 3.4, -0.2, 1.15, 0, 0.9, roofC, 4, { phase: PI / 4 }));
  b.box(0, H + 4.3, -0.2, 0.05, 0.9, 0.05, C.iron);
  b.push().move(0, H + 5.2, -0.2).rotY(0.5); fishShape(b, 1.0, C.brass, 0.05); b.pop();
  // sign board above the awning
  b.box(0, H + 0.15, d / 2 + 0.25, 5.6, 1.35, 0.14, 0x2f5f8a);
  b.box(0, H + 0.25, d / 2 + 0.3, 5.3, 1.15, 0.1, C.white);
  b.push().move(-2.05, H + 0.82, d / 2 + 0.38); fishShape(b, 1.05, 0x2f7fb8, 0.08, 0x2a5f8a); b.pop();
  shopSign(b, ctx, 'FISH MARKET', 0.6, H + 0.82, d / 2 + 0.36, 3.7, 0.9, { bare: true, ink: 0x163858 });
  for (const x of [-2.3, 2.3]) b.box(x, H - 0.2, d / 2 + 0.2, 0.1, 0.5, 0.1, C.iron);
  // striped awning over the stalls
  awning(b, -w / 2 - 0.2, w / 2 + 0.2, H - 0.3, d / 2 + 0.05, 2.5, d / 2 + 2.7, C.red, C.white, 0.74);
  for (const x of [-6.5, -2.2, 2.2, 6.5]) b.box(x, -0.05, d / 2 + 2.6, 0.1, 2.56, 0.1, C.white, { noBottom: true });
  b.box(0, 2.46, d / 2 + 2.6, w + 0.4, 0.07, 0.07, C.white);
  // counters with the day's catch
  for (let k = 0; k < 3; k++) {
    const x = -4.3 + k * 4.3, z = d / 2 + 1.25;
    b.with(SURF.PLANK_H, () => { b.box(x, 0, z, 3.3, 0.8, 1.15, C.woodB, { noBottom: true }); b.box(x, 0.8, z, 3.5, 0.08, 1.3, C.woodC); });
    b.box(x, 0.1, z + 0.59, 3.3, 0.6, 0.03, k === 1 ? 0x2f7fb8 : C.red);
    b.box(x, 0.88, z - 0.1, 3.1, 0.16, 0.95, C.ice, { noBottom: true });
    for (let i = 0; i < 4; i++) {
      const fx = x - 1.15 + i * 0.77, col = [C.silver, C.salmon, C.mackerel, C.crab, 0x8fa8ba][(i + k * 2) % 5];
      for (let j = 0; j < 3; j++) b.box(fx, 1.04, z - 0.4 + j * 0.3, 0.52, 0.07, 0.17, j === 1 ? shade(col, 0.86) : col, { noBottom: true });
    }
  }
  // hanging scales
  b.beam([3.15, 2.5, d / 2 + 0.1], [3.15, 2.5, d / 2 + 0.9], 0.04, C.iron, 4);
  b.box(3.15, 2.05, d / 2 + 0.85, 0.05, 0.45, 0.05, C.brass); b.box(3.15, 2.02, d / 2 + 0.85, 0.9, 0.05, 0.05, C.brass);
  for (const s of [-1, 1]) { b.box(3.15 + s * 0.42, 1.55, d / 2 + 0.85, 0.02, 0.48, 0.02, C.iron); b.cyl(3.15 + s * 0.42, 1.48, d / 2 + 0.85, 0.2, 0.24, 0.07, C.brass, 6); }
  b.box(3.4 + 0.2, 1.57, d / 2 + 0.85, 0.3, 0.06, 0.12, C.silver);
  // crates, barrels and ice on the quay in front
  for (let i = 0; i < 5; i++) fishCrate(b, -6.4 + (i % 3) * 0.8, Math.floor(i / 3) * 0.36, d / 2 + 3.6 + (i % 2) * 0.1, i + 1);
  crate(b, 5.7, 0, d / 2 + 3.5, 0.75); crate(b, 6.5, 0, d / 2 + 3.7, 0.65, 0x9a7a4a); crate(b, 6.0, 0.62, d / 2 + 3.6, 0.6, 0xc49a5a);
  barrel(b, 4.7, 0, d / 2 + 3.6, 0.36, 0.95, 0x4f8fc0);
  ctx.gullSpots.push(wp(b, 3, H + 2.75, -0.2));
  b.pop();
}

// A single set of hands moves up to the new tower when the office is rebuilt.
function harbourClock(parent) {
  const b = new Builder();
  b.box(0, -0.16, 0, 0.145, 1, 0.04, 0x172937);
  const hands = new THREE.InstancedMesh(b.geometry('main'), MAT.main, 8);
  hands.frustumCulled = false;
  parent.add(hands);
  const frame = new THREE.Matrix4(), hand = new THREE.Matrix4(), length = new THREE.Vector3();
  let lastMinute = -1, wasGrand;
  return (hour, grand) => {
    const minute = Math.floor(hour * 60);
    if (minute === lastMinute && grand === wasGrand) return;
    lastMinute = minute;
    wasGrand = grand;
    hands.count = grand ? 8 : 6;
    const r = grand ? 1.11 : 0.82, d = grand ? 2.28 : 2.49;
    for (let i = 0; i < hands.count; i++) {
      const a = (Math.floor(i / 2) - 1) * HP;
      frame.makeRotationY(a).setPosition(33.5 + d * Math.sin(a), QY + (grand ? 10.35 : 6.85), 3.5 + d * Math.cos(a));
      const angle = -2 * PI * (minute % (i % 2 ? 60 : 720)) / (i % 2 ? 60 : 720);
      hand.makeRotationZ(angle).scale(length.set(r * (i % 2 ? 0.75 : 1), r * (i % 2 ? 0.94 : 0.65), 1));
      hands.setMatrixAt(i, frame.multiply(hand));
    }
    hands.instanceMatrix.needsUpdate = true;
  };
}

function clockFace(b, x, y, z, r = 0.8) {
  b.push().move(x, y, z).rotX(HP);
  b.cyl(0, 0, 0, r + 0.12, r + 0.12, 0.08, 0x34506b, 10); b.cyl(0, 0.08, 0, r, r, 0.04, 0xfbf7ea, 10);
  b.pop();
  for (let i = 0; i < 12; i++) {
    b.push().move(x, y, z).rotZ(i * PI / 6);
    b.box(0, r * 0.8, 0.15, i % 3 ? 0.05 : 0.1, r * 0.14, 0.026, 0x264456);
    b.pop();
  }
  b.sphere(x, y, z + 0.22, r * 0.095, C.brass, 6);
}

function harbourOffice(b, ctx) {
  const navy = 0x34506b, white = 0xf4efe2;
  b.push().move(33.5, QY, 3.5);
  b.with(SURF.STONE, () => { b.box(0, -3, 0, 5.4, 3, 5.4, C.stoneB, { noBottom: true }); b.box(0, 0, 0, 5.1, 3.0, 5.1, C.warmB, { noBottom: true }); });
  b.push().move(-2.6, 0, 2.6); stoneWall(b, 5.2, 0, 3.0, { cols: [C.warmA, C.warmB, C.warmC], thick: 0.2, course: 0.6 }); b.pop();
  b.push().move(2.6, 0, 2.6).rotY(HP); stoneWall(b, 5.2, 0, 3.0, { cols: [C.warmA, C.warmB, C.warmC], thick: 0.2, course: 0.6, seed: 3 }); b.pop();
  b.box(0, 3.0, 0, 5.5, 0.2, 5.5, navy);
  b.with(SURF.PLANK_H, () => b.box(0, 3.2, 0, 4.6, 5.0, 4.6, white, { noBottom: true }), 1.4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 2.3, 3.2, sz * 2.3, 0.24, 5.0, 0.24, navy, { noBottom: true });
  b.box(0, 8.2, 0, 5.6, 0.26, 5.6, navy);
  door(b, -0.9, 0, 2.6 + 0.1, { col: navy, trim: white, lampSide: -1, porch: navy, ctx });
  shopSign(b, ctx, 'HARBOUR OFFICE', 0, 3.9, 2.3 + 0.1, 4.2, 0.72, { bg: navy });
  win(b, 1.2, 1.75, 2.7, 0.95, 1.3, { trim: white, shut: navy });
  win(b, 0, 5.05, 2.3, 1.0, 1.3, { trim: navy, seed: 2 }); // above the name board
  clockFace(b, 0, 6.85, 2.3, 0.82);
  for (const sg of [-1, 1]) side(b, sg, 2.3, () => { win(b, 0, 4.6, 0, 1.0, 1.3, { trim: navy }); clockFace(b, 0, 6.85, 0, 0.82); });
  side(b, 1, 2.7, () => win(b, 0, 1.75, 0, 0.95, 1.3, { trim: white, shut: navy }));
  // lookout room with a ring of windows and a balcony
  b.with(SURF.PLANK_H, () => b.box(0, 8.46, 0, 3.5, 2.1, 3.5, white, { noBottom: true }), 1.4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 1.75, 8.46, sz * 1.75, 0.2, 2.1, 0.2, navy, { noBottom: true });
  b.layer('window');
  for (const s of [-1, 1]) for (const k of [-0.75, 0.75]) {
    b.quad([k - 0.6, 9.1, s * 1.77], [k + 0.6, 9.1, s * 1.77], [k + 0.6, 10.2, s * 1.77], [k - 0.6, 10.2, s * 1.77], 0xffffff);
    b.quad([s * 1.77, 9.1, k - 0.6], [s * 1.77, 9.1, k + 0.6], [s * 1.77, 10.2, k + 0.6], [s * 1.77, 10.2, k - 0.6], 0xffffff);
  }
  b.layer('main');
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (sx || sz) b.box(sx * 2.65, 8.46, sz * 2.65, 0.09, 0.95, 0.09, white);
  for (const s of [-1, 1]) { b.box(0, 9.36, s * 2.65, 5.4, 0.08, 0.1, white); b.box(s * 2.65, 9.36, 0, 0.1, 0.08, 5.4, white); b.box(0, 8.9, s * 2.65, 5.3, 0.05, 0.05, white); b.box(s * 2.65, 8.9, 0, 0.05, 0.05, 5.3, white); }
  b.box(0, 10.56, 0, 4.0, 0.16, 4.0, navy);
  b.with(SURF.SLATE, () => b.cyl(0, 10.72, 0, 2.95, 0, 2.3, 0x3f6485, 4, { phase: PI / 4 }), 1.2);
  b.cyl(0, 12.8, 0, 0.16, 0.16, 0.2, C.brass, 6);
  b.cyl(0, 13.0, 0, 0.09, 0.06, 3.4, white, 5);
  b.sphere(0, 16.45, 0, 0.11, C.brass, 5);
  ctx.flagAt.push({ p: wp(b, 0, 15.2, 0), w: 1.7, h: 1.0, c1: C.red, c2: 0xf4efe2 });
  // life ring + barometer on the wall, notice board (clear of the neighbouring townhouse & hanging sign)
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, a2 = (i + 1) / 8 * 6.283; b.beam([2.72, 1.9 + Math.sin(a) * 0.3, -1.2 + Math.cos(a) * 0.3], [2.72, 1.9 + Math.sin(a2) * 0.3, -1.2 + Math.cos(a2) * 0.3], 0.08, i % 2 ? 0xf2f2ee : 0xe8502e, 4); }
  b.push().move(1.45, 0, 3.35);
  for (const s of [-1, 1]) b.box(s * 0.85, 0, 0, 0.12, 2.3, 0.12, C.dark);
  b.box(0, 0.9, 0, 1.72, 1.2, 0.08, 0x6e5236); b.box(0, 0.98, 0.03, 1.54, 1.04, 0.06, 0xcbb48a);
  const notes = [0xfbf7ea, 0xf2c230, 0xfbf7ea, 0xf08ab0, 0xa8d8f0, 0xfbf7ea];
  for (let i = 0; i < 6; i++) b.box(-0.5 + (i % 3) * 0.5, 1.1 + Math.floor(i / 3) * 0.48, 0.07, 0.34 + (i % 2) * 0.06, 0.36, 0.02, notes[i]);
  b.push().move(0, 2.2, 0).rotY(HP); gable(b, 0.48, 0.28, 2.0, 0x8c3a30, 0.1, 1, 0x8c3a30, 0x8c3a30); b.pop();
  b.pop();
  ctx.gullSpots.push(wp(b, 2.65, 9.4, 2.65));
  b.pop();
}

// The hull on the slip, local +Z = bow, keel on y = 0. `p` (0..1) is how much of her is planked:
// the bottom strakes go on first, far side before near, then the topsides.
function boatHull(b, p = 0.75) {
  const L = 9, B = 3.2, Hs = 2.3, wood = C.pale, n = 9;
  const hb = (t) => (B / 2) * Math.max(0.06, t < 0.4 ? lerp(0.72, 1, t / 0.4) : 1 - Math.pow((t - 0.4) / 0.6, 2.2));
  const sheer = (t) => Hs * (1 + 0.35 * Math.pow(t, 2.4));
  const rib = (t, s) => { const h = hb(t), y = sheer(t), z = -L / 2 + L * t; return [[0, 0.1, z], [s * h * 0.62, 0.28, z], [s * h * 0.95, y * 0.5, z], [s * h, y, z]]; };
  b.with(SURF.WOOD, () => b.box(0, -0.12, 0, 0.22, 0.26, L, C.woodB));
  b.beam([0, 0, L / 2 - 0.1], [0, sheer(1) + 0.5, L / 2 + 0.75], 0.12, C.woodB, 4);
  b.beam([0, 0, -L / 2], [0, sheer(0) + 0.1, -L / 2 - 0.15], 0.1, C.woodB, 4);
  const left = { n: Math.round(p * n * 4) }, row = (s, lo) => (s < 0 ? 0 : 1) + (lo ? 0 : 2); // fill order: far bottom, near bottom, far top, near top
  const planked = (i, s, lo) => row(s, lo) * n + i < left.n;
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) {
    const r = rib(i / n, s);
    for (let k = 0; k < 3; k++) b.beam(r[k], r[k + 1], 0.07, wood, 4);
    if (i < n) {
      const r2 = rib((i + 1) / n, s);
      b.surf(SURF.HULL, 0.8);
      if (planked(i, s, true)) b.quad(r[0], r2[0], r2[1], r[1], i % 2 ? 0xc49a5a : 0xb98d52);
      if (planked(i, s, false)) b.quad(r[1], r2[1], r2[2], r[2], i % 2 ? 0xcfa665 : 0xc49a5a);
      b.surf(0);
      if (p > 0) b.beam(r[3], r2[3], 0.06, C.woodA, 4);
    }
  }
  for (let i = 1; i < n; i += 2) { const t = i / n, z = -L / 2 + L * t; b.box(0, sheer(t) - 0.12, z, hb(t) * 2, 0.1, 0.14, wood); }
  // cradle blocks + shores
  for (const z of [-3, 0, 3]) { b.box(0, -0.5, z, 2.4, 0.38, 0.4, C.dark); for (const s of [-1, 1]) b.beam([s * 2.3, -0.5, z], [s * hb((z + L / 2) / L) * 0.98, sheer(0.5) * 0.7, z], 0.07, C.woodA, 4); }
}

function shipyardShed(b, ctx) {
  const w = 12, d = 10, H = 5.2, wall = 0xd9a441, trim = C.white, teal = 0x2f7f86, rh = 3.0;
  b.push().move(50, QY, 2);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.3, 3.3, d + 0.3, C.stoneB, { noBottom: true }));
  b.with(SURF.PLANK_V, () => b.box(0, 0.3, 0, w, H - 0.3, d, wall, { noBottom: true }), 1.4);
  // board-and-batten
  for (let x = -w / 2 + 0.5; x < w / 2; x += 0.75) { if (Math.abs(x) < 3.6) continue; b.box(x, 0.3, d / 2 + 0.02, 0.1, H - 0.3, 0.04, shade(wall, 0.86)); }
  for (const s of [-1, 1]) for (let z = -d / 2 + 0.5; z < d / 2; z += 0.75) b.box(s * (w / 2 + 0.02), 0.3, z, 0.04, H - 0.3, 0.1, shade(wall, 0.86));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.3, sz * d / 2, 0.24, H - 0.3, 0.24, trim, { noBottom: true });
  // big doorway: dark interior, sliding doors pushed aside
  b.box(0, 0.05, d / 2 + 0.01, 7.0, 4.5, 0.04, 0x2a2420);
  b.box(-1.6, 0.05, d / 2 + 0.03, 1.8, 1.0, 0.03, 0x4a3a2a); b.box(1.9, 0.05, d / 2 + 0.03, 1.2, 1.8, 0.03, 0x3e3026); b.box(0.5, 1.2, d / 2 + 0.03, 2.6, 0.12, 0.03, 0x5a4634);
  b.box(0, 4.55, d / 2 + 0.06, 7.5, 0.3, 0.14, trim);
  for (const s of [-1, 1]) {
    b.box(s * 3.6, 0.05, d / 2 + 0.06, 0.28, 4.5, 0.14, trim);
    b.with(SURF.PLANK_V, () => b.box(s * 4.75, 0.25, d / 2 + 0.09, 2.2, 4.1, 0.1, teal), 1.4);
    b.beam([s * 3.75, 0.4, d / 2 + 0.16], [s * 5.75, 4.2, d / 2 + 0.16], 0.07, trim, 4); b.beam([s * 5.75, 0.4, d / 2 + 0.16], [s * 3.75, 4.2, d / 2 + 0.16], 0.07, trim, 4);
    b.box(s * 4.75, 4.3, d / 2 + 0.15, 2.3, 0.12, 0.06, trim); b.box(s * 4.75, 0.25, d / 2 + 0.15, 2.3, 0.12, 0.06, trim);
  }
  b.box(0, 4.86, d / 2 + 0.12, 11.6, 0.1, 0.1, C.iron);
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => { for (const x of [-2.8, 0, 2.8]) win(b, x, 3.3, 0, 1.1, 1.3, { trim }); });
  b.push().move(0, H, 0); gable(b, w, rh, d, 0x5f7a78, 0.45, 6, wall, trim, SURF.PLANK_V, SURF.METAL); b.pop();
  // round sign in the gable: white disc + anchor
  b.push().move(0, H + 1.25, d / 2 + 0.03).rotX(HP); b.cyl(0, 0, 0, 1.05, 1.05, 0.08, teal, 10); b.cyl(0, 0.08, 0, 0.9, 0.9, 0.04, 0xfbf7ea, 10); b.pop();
  b.push().move(0, H + 1.33, d / 2 + 0.17); anchorIcon(b, 1.15, teal, 0.04); b.pop();
  // skylights + forge chimney
  for (const z of [-2.2, 1.4]) { const y = H + rh * 0.5; b.layer('window').quad([3.0 + 0.02, y - 0.5, z - 0.9], [3.0 + 0.02, y - 0.5, z + 0.9], [1.6 + 0.02, y + 0.22, z + 0.9], [1.6 + 0.02, y + 0.22, z - 0.9], 0xffffff).layer('main'); }
  chimney(b, ctx, -4.2, H + 0.3, -3.2, 2.6, 0x8a8a86, true);
  shopSign(b, ctx, 'SHIPYARD', 0, 4.55, d / 2 + 0.14, 4.6, 0.8, { bg: teal });
  ctx.places.shipyard = wp(b, 0, 0, d / 2 + 1.2);
  b.pop();
}

function shipyardSlipway(b, ctx) {
  // slipway: stone ramp with timber rails running into the water
  const { x0, x1, z0, z1 } = SLIP, xc = (x0 + x1) / 2;
  for (let z = z0, i = 0; z < z1; z += 1, i++) {
    const ya = slipY(z), yb = slipY(z + 1);
    b.surf(SURF.COBBLE).quad([x0, ya, z], [x0, yb, z + 1], [x1, yb, z + 1], [x1, ya, z], [0x9a958a, 0x969186, 0x9d988c][i % 3]);
    b.surf(SURF.STONE);
    if (z >= Q) for (const x of [x0, x1]) b.quad([x, ya, z], [x, yb, z + 1], [x, -1.6, z + 1], [x, -1.6, z], ya < 0.4 ? mixHex(C.stoneB, C.algae, 0.6) : C.stoneB);
    b.surf(SURF.WOOD);
    if (i % 2 === 0) b.box(xc, (ya + yb) / 2 - 0.02, z + 0.5, 6.4, 0.12, 0.22, yb < 0.25 ? 0x4c5c46 : C.dark);
  }
  b.surf(0);
  for (const x of [xc - 1.6, xc + 1.6]) b.beam([x, slipY(z0 + 0.5) + 0.12, z0 + 0.5], [x, slipY(z1) + 0.12, z1], 0.09, C.woodA, 4);
  b.push().move(xc, slipY(13.5) + 0.75, 13.5).rotX(Math.atan2(QY + 1, SLIP.z1 - SLIP.z0)); ctx.hullAt = b.m.clone(); b.pop(); // the hull itself is its own mesh (setHull)
  // scaffold + ladder beside the hull
  b.surf(SURF.WOOD);
  for (const z of [10.5, 13.5, 16.5]) { b.box(x1 - 1.0, slipY(z), z, 0.12, 2.6, 0.12, C.woodB); }
  b.box(x1 - 1.0, slipY(13.5) + 1.9, 13.5, 0.7, 0.08, 6.6, C.woodC);
  b.surf(0);
  b.beam([x1 - 0.4, slipY(17.5), 17.8], [x1 - 0.9, slipY(16.5) + 2.0, 16.4], 0.05, C.woodA, 4); b.beam([x1 - 0.4, slipY(17.5), 17.3], [x1 - 0.9, slipY(16.5) + 2.0, 15.9], 0.05, C.woodA, 4);
  // harbour crane on the east side of the slip
  b.push().move(55.7, QY, 11.7);
  b.with(SURF.STONE, () => b.box(0, 0, 0, 2.6, 0.9, 2.6, C.stoneA, { noBottom: true, topColor: C.cap })); b.cyl(0, 0.9, 0, 0.95, 0.8, 0.5, C.iron, 8);
  b.rotY(-1.25);
  const cy = 1.4, yel = 0xf2c230;
  b.with(SURF.METAL, () => b.box(0, cy, -0.3, 2.0, 2.0, 2.5, yel), 0.7); b.box(0, cy + 2.0, -0.3, 2.3, 0.14, 2.8, 0x34506b);
  b.box(0, cy, -0.3, 2.06, 0.3, 2.56, 0x2a2d32);
  b.layer('window').quad([-0.7, cy + 0.95, 0.96], [0.7, cy + 0.95, 0.96], [0.7, cy + 1.75, 0.96], [-0.7, cy + 1.75, 0.96], 0xffffff).quad([1.01, cy + 0.95, -1.1], [1.01, cy + 0.95, 0.5], [1.01, cy + 1.75, 0.5], [1.01, cy + 1.75, -1.1], 0xffffff).layer('main');
  b.with(SURF.METAL, () => b.box(0, cy, -1.85, 1.7, 1.2, 0.6, 0x4a545c), 0.7);
  const tip = [0, 10.4, 6.4];
  for (const s of [-1, 1]) b.beam([s * 0.7, cy + 1.2, 0.95], [s * 0.14, tip[1], tip[2]], 0.11, yel, 4);
  for (let i = 0; i < 7; i++) { const t = i / 7, t2 = (i + 1) / 7, sg = i % 2 ? 1 : -1; b.beam([sg * lerp(0.7, 0.14, t), lerp(cy + 1.2, tip[1], t), lerp(0.95, tip[2], t)], [-sg * lerp(0.7, 0.14, t2), lerp(cy + 1.2, tip[1], t2), lerp(0.95, tip[2], t2)], 0.05, 0xd9a82a, 3); }
  b.beam([0, cy + 2.1, -0.9], [0, cy + 4.6, -1.3], 0.09, yel, 4); b.beam([0, cy + 4.6, -1.3], tip, 0.03, C.iron, 3); b.beam([0, cy + 4.6, -1.3], [0, cy + 2.0, -1.5], 0.03, C.iron, 3);
  b.beam(tip, [0, 7.0, tip[2]], 0.03, C.iron, 3); b.box(0, 6.6, tip[2], 0.3, 0.4, 0.3, C.iron);
  b.with(SURF.WOOD, () => b.box(0, 5.95, tip[2], 0.6, 0.4, 3.0, C.pale)); b.box(0, 5.95, tip[2] - 0.9, 0.66, 0.44, 0.1, C.iron); b.box(0, 5.95, tip[2] + 0.9, 0.66, 0.44, 0.1, C.iron);
  b.beam([0, 6.6, tip[2]], [0, 6.38, tip[2] - 0.9], 0.02, C.iron, 3); b.beam([0, 6.6, tip[2]], [0, 6.38, tip[2] + 0.9], 0.02, C.iron, 3);
  b.pop();
  // timber stacks, sawhorse, tar barrels, anchor
  b.surf(SURF.WOOD);
  // (the stack lies along the quay edge and the logs against the shed, so the way from the quay to the slip stays open)
  for (let l = 0; l < 4; l++) for (let i = 0; i < 4 - (l > 2 ? 1 : 0); i++) b.box(44.6, QY + l * 0.22, 10.95 + i * 0.43, 2.8 - l * 0.24, 0.2, 0.4, (i + l) % 2 ? C.pale : 0xcba868, { noBottom: true });
  for (let i = 0; i < 3; i++) { b.push().move(47.9, QY + 0.24 + (i > 1 ? 0.42 : 0), i > 1 ? 7.6 : 7.35 + i * 0.5).rotZ(HP); b.cyl(0, -1.0, 0, 0.24, 0.22, 2.0, 0x8a6a46, 6, { topColor: 0xd9b77a }); b.pop(); }
  b.push().move(56.45, QY, 8.2).rotY(1.48);
  for (const s of [-1, 1]) { b.beam([s * 0.72, 0, -0.3], [s * 0.72, 0.8, 0], 0.05, C.woodB, 4); b.beam([s * 0.72, 0, 0.3], [s * 0.72, 0.8, 0], 0.05, C.woodB, 4); }
  b.box(0, 0.8, 0, 1.8, 0.1, 0.14, C.woodB); b.box(0.05, 0.9, 0, 2.1, 0.06, 0.28, C.pale);
  b.pop();
  b.surf(0);
  barrel(b, 45.0, QY, 4.6, 0.36, 0.95, 0x2a2a2e); barrel(b, 45.3, QY, 3.7, 0.36, 0.95, 0x3a2e26);
  crate(b, 56.3, QY, 4.2, 0.8, 0x9a7a4a); ropeCoil(b, 55.4, QY, 5.6, 0.4);
  ctx.gullSpots.push(new THREE.Vector3(55.6, QY + 0.02, 13.6));
}

function tackleShop(b, ctx) {
  const w = 8, d = 8, fh = 2.9, H = fh * 2 + 0.3, wall = 0x5aa468, trim = 0xf7efd8, rh = 2.9, roofC = 0x8c3a30;
  b.push().move(2, QY, 45.5).rotY(HP);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.26, 3.3, d + 0.26, C.stoneA, { noBottom: true }));
  b.with(SURF.PLANK_H, () => b.box(0, 0.3, 0, w, H - 0.3, d, wall, { noBottom: true }), 1.4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.3, sz * d / 2, 0.22, H - 0.3, 0.22, trim, { noBottom: true });
  b.box(0, 0.3 + fh - 0.1, 0, w + 0.12, 0.2, d + 0.12, trim); b.box(0, H - 0.12, 0, w + 0.14, 0.14, d + 0.14, trim);
  // shop front: two big display windows around the door
  door(b, 0, 0.3, d / 2, { col: 0xd9822b, trim, w: 1.05, lamp: false });
  for (const s of [-1, 1]) {
    const x = s * 2.45;
    b.box(x, 0.85, d / 2 + 0.03, 2.5, 1.85, 0.07, trim);
    b.layer('window').quad([x - 1.12, 0.97, d / 2 + 0.08], [x + 1.12, 0.97, d / 2 + 0.08], [x + 1.12, 2.58, d / 2 + 0.08], [x - 1.12, 2.58, d / 2 + 0.08], 0xffffff).layer('main');
    b.box(x, 0.97, d / 2 + 0.09, 0.07, 1.61, 0.02, trim);
    b.box(x, 0.3, d / 2 + 0.04, 2.5, 0.55, 0.08, shade(wall, 0.8));
    // goods in the window: reels + lures
    for (let i = 0; i < 4; i++) b.box(x - 0.8 + i * 0.52, 1.0 + (i % 2) * 0.5, d / 2 + 0.1, 0.22, 0.22, 0.03, [0xf2c230, 0xe8502e, 0x2f7fb8, 0xf08ab0][(i + (s > 0 ? 1 : 0)) % 4]);
  }
  for (let i = 0; i < 3; i++) win(b, (i - 1) * 2.5, 0.3 + fh + 1.65, d / 2, 0.95, 1.25, { trim, shut: 0x2f6f4a, seed: i });
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => { for (const x of [-1.9, 1.9]) { win(b, x, 1.9, 0, 0.9, 1.2, { trim }); win(b, x, 0.3 + fh + 1.55, 0, 0.9, 1.2, { trim, shut: 0x2f6f4a }); } });
  awning(b, -w / 2 + 0.1, w / 2 - 0.1, 3.05, d / 2 + 0.05, 2.5, d / 2 + 1.7, 0x2f8f5a, 0xf7efd8, 0.65);
  // roof with the big wooden fish
  b.push().move(0, H, 0).rotY(HP); gable(b, d, rh, w, roofC, 0.4, 5, wall, trim, SURF.PLANK_H); b.pop();
  chimney(b, ctx, w / 2 - 0.8, H + rh * 0.5, -0.4, 2.2);
  for (const x of [-1.6, 1.6]) b.box(x, H - 0.2, d / 2 + 0.3, 0.12, 1.0, 0.12, C.iron);
  b.push().move(0, H + 1.75, d / 2 + 0.3); b.with(SURF.SCALE, () => fishShape(b, 5.4, 0x3f9fc8, 0.26, 0xe8782e), 3.5);
  b.box(-0.2, -0.75, 0, 0.9, 0.3, 0.2, 0xe8782e, { top: 0.5 }); b.box(0.1, 0.72, 0, 1.3, 0.34, 0.2, 0xe8782e, { top: 0.4 });
  for (let i = 0; i < 3; i++) b.box(-0.9 + i * 0.75, -0.55, 0.12, 0.09, 1.1, 0.02, 0x2f7fa8);
  b.pop();
  // rods on display, landing nets, buoys, pots, life ring
  b.box(-2.6, 0, d / 2 + 1.15, 2.4, 0.9, 0.12, C.woodB); b.box(-2.6, 0.9, d / 2 + 1.15, 2.5, 0.08, 0.22, C.woodC);
  for (let i = 0; i < 6; i++) { const x = -3.6 + i * 0.4, col = [0xc9a35a, 0x3a3f4a, 0xc0392b, 0xe9e3cf, 0x8c6a3c, 0x2f7fb8][i]; b.beam([x, 0.1, d / 2 + 1.35], [x, 3.3 + (i % 2) * 0.3, d / 2 + 0.25], 0.035, col, 4, 0.015); b.box(x, 0.75, d / 2 + 1.14, 0.12, 0.14, 0.12, C.brass); }
  barrel(b, 2.3, 0, d / 2 + 1.1, 0.36, 0.85, 0x2f7fb8);
  for (let i = 0; i < 3; i++) { const a = i * 2.1; b.beam([2.3, 0.6, d / 2 + 1.1], [2.3 + Math.cos(a) * 0.3, 2.3, d / 2 + 1.1 + Math.sin(a) * 0.25], 0.03, C.woodA, 4); b.cyl(2.3 + Math.cos(a) * 0.3, 2.3, d / 2 + 1.1 + Math.sin(a) * 0.25, 0.22, 0.05, 0.4, C.net, 6); }
  for (let i = 0; i < 5; i++) b.sphere(w / 2 - 0.25 + (i % 2) * 0.2, 2.3 - Math.floor(i / 2) * 0.36, d / 2 + 0.28 + (i % 3) * 0.05, 0.2, [0xe8502e, 0xf2c230, 0x2f7fb8, 0xf2f2ee, 0xe8782e][i], 5);
  b.box(w / 2 - 0.15, 2.55, d / 2 + 0.3, 0.06, 0.06, 0.4, C.iron);
  crabPots(b, 3.4, 0, d / 2 + 2.4, 0.2);
  lobsterPot(b, -1.1, 0, d / 2 + 1.9, 0.5); crate(b, 1.15, 0, d / 2 + 0.75, 0.55, 0x4f8fc0, 0.4);
  // net draped over the side wall (the side the camera sees)
  side(b, -1, w / 2, () => {
    for (let i = 0; i < 7; i++) for (let j = 0; j < 4; j++) { const x = -3.2 + i * 0.6, y = 3.2 - j * 0.6 - Math.sin(i * 0.5) * 0.25; b.quad([x, y - 0.56, 0.09], [x + 0.56, y - 0.56 - (Math.sin((i + 1) * 0.5) - Math.sin(i * 0.5)) * 0.25, 0.09], [x + 0.56, y - (Math.sin((i + 1) * 0.5) - Math.sin(i * 0.5)) * 0.25, 0.09], [x, y, 0.09], (i + j) % 2 ? C.net : C.net2); }
    for (let i = 0; i < 8; i++) b.box(-3.2 + i * 0.6, 3.1 - Math.sin(i * 0.5) * 0.25, 0.12, 0.16, 0.2, 0.12, 0xe8782e);
  });
  shopSign(b, ctx, 'TACKLE SHOP', 0, 3.72, d / 2 + 0.14, 5.4, 0.78, { bg: 0x2f6f4a });
  ctx.places.tackle = wp(b, 0, 0, d / 2 + 1.2);
  b.pop();
}

function tavern(b, ctx) {
  const w = 11, d = 8, g = 2.9, u = 2.6, H = 0.3 + g + u, plaster = 0xeadfc4, timber = 0x4e3a2a, roofC = 0x9a4034, rh = 3.5;
  b.push().move(2, QY, 22.5).rotY(HP);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.3, 3.3, d + 0.3, C.stoneB, { noBottom: true }));
  // stone ground floor
  b.with(SURF.STONE, () => b.box(0, 0.3, 0, w - 0.1, g, d - 0.1, C.warmB, { noBottom: true }));
  b.push().move(-w / 2, 0, d / 2); stoneWall(b, w, 0.3, 0.3 + g, { cols: [C.warmA, C.warmB, C.warmC, 0xa3927a], thick: 0.2, course: 0.58 }); b.pop();
  for (const sg of [-1, 1]) { b.push().move(sg * w / 2, 0, sg * d / 2).rotY(sg * HP); stoneWall(b, d, 0.3, 0.3 + g, { cols: [C.warmA, C.warmB, C.warmC, 0xa3927a], thick: 0.2, course: 0.58, seed: 5 }); b.pop(); }
  // jettied half-timbered upper floor
  const y1 = 0.3 + g, o = 0.3;
  b.with(SURF.WOOD, () => b.box(0, y1, 0, w + 0.2, 0.22, d + o * 2, timber));
  b.with(SURF.PLASTER, () => b.box(0, y1 + 0.22, 0, w, u - 0.22, d + o * 2 - 0.2, plaster, { noBottom: true }));
  const zf = d / 2 + o - 0.1 + 0.02;
  for (let i = 0; i <= 6; i++) { const x = -w / 2 + 0.1 + i * (w - 0.2) / 6; b.box(x, y1 + 0.2, zf, 0.18, u - 0.2, 0.06, timber); if (i < 6 && i % 2 === 0) b.beam([x + 0.1, y1 + 0.3, zf + 0.02], [x + (w - 0.2) / 6 - 0.1, y1 + 1.0, zf + 0.02], 0.07, timber, 4); if (i > 0 && i % 2 === 0) b.beam([x - 0.1, y1 + 0.3, zf + 0.02], [x - (w - 0.2) / 6 + 0.1, y1 + 1.0, zf + 0.02], 0.07, timber, 4); }
  b.box(0, y1 + 1.0, zf, w - 0.2, 0.14, 0.05, timber); b.box(0, H - 0.16, zf, w, 0.18, 0.08, timber);
  for (const sg of [-1, 1]) side(b, sg, w / 2 + 0.01, () => {
    for (let i = 0; i <= 4; i++) b.box(-d / 2 - o + 0.2 + i * (d + o * 2 - 0.4) / 4, y1 + 0.2, 0, 0.18, u - 0.2, 0.06, timber);
    b.box(0, y1 + 1.0, 0, d + o * 2 - 0.3, 0.14, 0.05, timber); b.box(0, H - 0.16, 0, d + o * 2 - 0.2, 0.18, 0.06, timber);
    for (const x of [-2, 2]) win(b, x, y1 + 1.6, 0.02, 0.8, 0.9, { trim: timber });
    win(b, sg * 1.2, 1.85, -0.02, 1.1, 1.2, { trim: timber, box: true, seed: 3 });
  });
  for (const i of [0, 2, 3, 5]) win(b, -w / 2 + 0.1 + (i + 0.5) * (w - 0.2) / 6, y1 + 1.72, zf - 0.03, 0.95, 0.85, { trim: timber, box: i % 2 === 0, seed: i });
  // ground floor: door, lit windows
  door(b, -1.2, 0.3, d / 2 + 0.1, { col: 0x7a2f2a, trim: timber, w: 1.1, porch: roofC, lampSide: 1, ctx });
  for (const x of [-4.0, 1.6, 4.0]) win(b, x, 1.9, d / 2 + 0.1, 1.25, 1.25, { trim: timber, box: x > 3 || x < -3, seed: 1 });
  // roof, dormers, big stone chimney
  b.push().move(0, H, 0).rotY(HP); gable(b, d + o * 2, rh, w, roofC, 0.4, 6, plaster, timber, SURF.PLASTER); b.pop();
  for (const x of [-2.9, 2.9]) dormer(b, x, H + rh * 0.1, d / 2 - 0.2, roofC, plaster, timber, SURF.PLASTER);
  b.with(SURF.STONE, () => b.box(w / 2 - 0.2, 0.3, -1.6, 1.3, H + 1.2, 1.5, C.warmA), 0.8); chimney(b, ctx, w / 2 - 0.2, H + 1.5, -1.6, rh + 0.2, C.warmB, true);
  // hanging sign: The Rusty Anchor
  b.box(-3.6, y1 + 0.75, d / 2 + o + 0.75, 0.08, 0.08, 1.5, C.iron); b.beam([-3.6, y1 + 1.5, d / 2 + o], [-3.6, y1 + 0.8, d / 2 + o + 1.3], 0.03, C.iron, 3);
  b.push().move(-3.6, y1 - 0.72, d / 2 + o + 0.95).rotY(HP);
  b.box(0, 0, 0, 1.3, 1.4, 0.1, 0x2a2420); b.box(0, 0.08, 0, 1.14, 1.24, 0.12, 0xe9dfc8);
  b.push().move(0, 0.74, 0); anchorIcon(b, 1.0, C.rust, 0.16); b.pop();
  b.pop();
  // outside: barrel tables with stools, barrels, old anchor, planters
  const tz = d / 2 + 3.0;
  for (const [x, z] of [[-3.4, tz], [0.3, tz + 0.7], [3.6, tz]]) {
    barrel(b, x, 0, z, 0.36, 0.82); b.with(SURF.PLANK_H, () => b.cyl(x, 0.82, z, 0.62, 0.62, 0.07, C.woodC, 8), 0.8);
    b.box(x + 0.2, 0.89, z + 0.1, 0.13, 0.17, 0.13, C.brass); b.box(x - 0.22, 0.89, z - 0.12, 0.13, 0.17, 0.13, 0xcfd6da);
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + x; b.cyl(x + Math.cos(a) * 0.98, 0, z + Math.sin(a) * 0.98, 0.2, 0.22, 0.36, C.woodB, 6, { noBottom: true, topColor: C.woodC }); }
  }
  ctx.seats.push(wp(b, -3.4 + Math.cos(-3.4) * 0.98, 0.36, tz + Math.sin(-3.4) * 0.98), wp(b, -3.4, 0, tz));
  barrel(b, -5.0, 0, d / 2 + 0.6); barrel(b, -4.3, 0, d / 2 + 0.75, 0.33, 0.85, 0x7a5a3a); barrel(b, -4.7, 0.9, d / 2 + 0.6, 0.3, 0.7, 0x8a6a46);
  planter(b, 0.2, 0, d / 2 + 0.6, 1); planter(b, -2.6, 0, d / 2 + 0.6, 4);
  b.push().move(5.0, 0, d / 2 + 0.9).rotZ(0.22); b.box(0, 0, 0, 0.14, 2.3, 0.14, C.rust); b.box(0, 1.95, 0, 1.3, 0.12, 0.12, C.rust); b.box(0, 0.05, 0, 0.12, 0.12, 1.5, C.rust);
  for (const s of [-1, 1]) b.beam([0, 0.1, s * 0.7], [0, 0.65, s * 0.95], 0.08, C.rust, 4);
  b.cyl(0, 2.3, 0, 0.16, 0.16, 0.08, C.rust, 6); b.pop();
  shopSign(b, ctx, 'THE RUSTY ANCHOR', 2.35, y1 + 0.6, d / 2 + o + 0.14, 4.1, 0.78, { bg: 0x7a2f2a });
  ctx.places.tavern = wp(b, -1.2, 0, d / 2 + 1.3);
  b.pop();
}

function lighthouse(b, ctx) {
  const y0 = 4.4;
  b.push().move(LH.x, y0, LH.z);
  b.with(SURF.STONE, () => b.cyl(0, -1.2, 0, 3.3, 3.0, 1.7, C.stoneA, 10, { noBottom: true, topColor: C.cap }));
  const bands = 6, bh = 2.0;
  b.surf(SURF.PLASTER);
  for (let i = 0; i < bands; i++) b.cyl(0, 0.5 + i * bh, 0, lerp(2.35, 1.5, i / bands), lerp(2.35, 1.5, (i + 1) / bands), bh, i % 2 ? C.white : C.red, 10, { noTop: true, noBottom: true });
  b.surf(0);
  const yg = 0.5 + bands * bh;
  b.cyl(0, yg, 0, 1.7, 2.35, 0.3, 0x2a2d32, 10); b.cyl(0, yg + 0.3, 0, 2.35, 2.35, 0.12, 0x3b3f45, 10);
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283, a2 = (i + 1) / 10 * 6.283, r = 2.22; b.box(Math.cos(a) * r, yg + 0.4, Math.sin(a) * r, 0.07, 0.9, 0.07, C.white); b.beam([Math.cos(a) * r, yg + 1.3, Math.sin(a) * r], [Math.cos(a2) * r, yg + 1.3, Math.sin(a2) * r], 0.04, C.white, 3); b.beam([Math.cos(a) * r, yg + 0.85, Math.sin(a) * r], [Math.cos(a2) * r, yg + 0.85, Math.sin(a2) * r], 0.025, C.white, 3); }
  // lamp room
  b.cyl(0, yg + 0.42, 0, 1.3, 1.3, 0.4, C.white, 10, { noBottom: true });
  b.layer('glow').cyl(0, yg + 0.82, 0, 1.2, 1.2, 1.7, 0xffe9a0, 10, { noTop: true, noBottom: true }).layer('main');
  for (let i = 0; i < 10; i++) { const a = PI / 10 + i / 10 * 6.283; b.box(Math.cos(a) * 1.22, yg + 0.82, Math.sin(a) * 1.22, 0.09, 1.7, 0.09, 0x2a2d32); }
  b.cyl(0, yg + 2.52, 0, 1.45, 1.45, 0.16, 0x2a2d32, 10);
  b.with(SURF.METAL, () => b.cyl(0, yg + 2.68, 0, 1.6, 0, 1.5, C.red, 10), 0.6); b.sphere(0, yg + 4.25, 0, 0.2, C.brass, 5); b.box(0, yg + 4.4, 0, 0.04, 0.9, 0.04, C.iron);
  ctx.beamAt = wp(b, 0, yg + 1.65, 0);
  // door (+X side) and little windows spiralling up
  b.push().rotY(HP).move(0, 0.5, 2.3); door(b, 0, 0, 0, { col: 0x2f5f8a, trim: C.white, lamp: false, porch: C.red }); b.pop();
  for (let i = 0; i < 4; i++) { const a = 0.4 + i * 0.5, y = 3.4 + i * 2.2, r = lerp(2.35, 1.5, (y - 0.5) / 12) + 0.01; b.push().rotY(a).move(0, 0, r - 0.04); win(b, 0, y, 0, 0.5, 0.8, { plain: true }); b.pop(); }
  // keeper's cottage
  b.pop();
  townhouse(b, ctx, { x: LH.x + 4.4, y: y0, z: LH.z - 3.6, w: 4.2, d: 3.6, floors: 1, fh: 2.5, wall: 0xf4efe2, roof: 0xc4573a, rh: 1.7, gable: 'side', door: 0x2f5f8a, shut: 0x2f5f8a, dormers: false, seed: 1, cols: 2 });
  ctx.places.lighthouse = new THREE.Vector3(LH.x + 3.6, y0, LH.z + 0.4);
}

function chapel(b, ctx) {
  const w = 5.4, d = 8.4, H = 3.9, wall = 0xf7f2e6, roofC = 0x4a5868, rh = 3.6;
  b.push().move(-10.5, T2, -11.6);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.3, 3.3, d + 0.3, C.stoneA, { noBottom: true }));
  b.with(SURF.PLASTER, () => b.box(0, 0.3, 0, w, H - 0.3, d, wall, { noBottom: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.3, sz * d / 2, 0.2, H - 0.3, 0.2, 0xdcd4c0, { noBottom: true });
  b.push().move(0, H, 0); gable(b, w, rh, d, roofC, 0.35, 5, wall, C.white, SURF.PLASTER); b.pop();
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => {
    for (const x of [-2.4, 0, 2.4]) {
      b.withWindowGroup(x, 2.3, 0.07, 1.15, 3.5, () => {
        win(b, x, 2.1, 0, 0.7, 1.9, { plain: true });
        b.layer('window').tri([x - 0.35, 3.05, 0.07], [x + 0.35, 3.05, 0.07], [x, 3.5, 0.07], 0xffffff).layer('main');
      });
    }
  });
  // tower + spire at the front
  const tz = d / 2 + 0.7, tw = 2.9, th = 8.6;
  b.with(SURF.PLASTER, () => b.box(0, -0.5, tz, tw, th + 0.5, tw, wall, { noBottom: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * tw / 2, 0.3, tz + sz * tw / 2, 0.18, th - 0.3, 0.18, 0xdcd4c0, { noBottom: true });
  b.box(0, 5.6, tz, tw + 0.2, 0.18, tw + 0.2, 0xdcd4c0); b.box(0, th, tz, tw + 0.4, 0.22, tw + 0.4, 0xdcd4c0);
  door(b, 0, 0.3, tz + tw / 2, { col: 0x8c3a30, trim: 0xdcd4c0, w: 1.1, lamp: false });
  b.push().move(0, 4.1, tz + tw / 2 + 0.04).rotX(HP); b.cyl(0, 0, 0, 0.55, 0.55, 0.05, 0xdcd4c0, 8); b.pop();
  b.layer('window').push().move(0, 4.1, tz + tw / 2 + 0.1).rotX(HP).cyl(0, 0, 0, 0.42, 0.42, 0.01, 0xffffff, 8).pop().layer('main');
  for (const s of [-1, 1]) { b.box(0, 6.3, tz + s * (tw / 2 + 0.02), 1.0, 1.5, 0.04, 0x3a3f4a); for (let i = 0; i < 4; i++) b.box(0, 6.4 + i * 0.36, tz + s * (tw / 2 + 0.05), 1.0, 0.1, 0.06, 0x6a727a); b.box(s * (tw / 2 + 0.02), 6.3, tz, 0.04, 1.5, 1.0, 0x3a3f4a); for (let i = 0; i < 4; i++) b.box(s * (tw / 2 + 0.05), 6.4 + i * 0.36, tz, 0.06, 0.1, 1.0, 0x6a727a); }
  b.with(SURF.SLATE, () => b.cyl(0, th + 0.22, tz, (tw / 2 + 0.25) * 1.414, 0, 4.4, roofC, 4, { phase: PI / 4 }), 1.2);
  b.box(0, th + 4.5, tz, 0.08, 1.3, 0.08, C.brass); b.box(0, th + 5.25, tz, 0.6, 0.08, 0.08, C.brass); b.sphere(0, th + 4.6, tz, 0.16, C.brass, 5);
  b.pop();
}

function windmill(b, ctx) {
  const y0 = terrainH(HILL.x, HILL.z) - 0.2;
  b.push().move(HILL.x, y0, HILL.z);
  b.with(SURF.STONE, () => b.cyl(0, -1, 0, 3.3, 3.1, 1.6, C.stoneA, 8, { noBottom: true }));
  b.with(SURF.PLASTER, () => b.cyl(0, 0.6, 0, 2.9, 1.9, 7.2, 0xf4efe2, 8, { noBottom: true, noTop: true }));
  b.cyl(0, 2.9, 0, 2.62, 2.56, 0.2, 0xdcd4c0, 8, { noTop: true, noBottom: true }); b.cyl(0, 5.3, 0, 2.26, 2.2, 0.2, 0xdcd4c0, 8, { noTop: true, noBottom: true });
  b.cyl(0, 7.8, 0, 2.15, 2.15, 0.25, C.dark, 8);
  b.push().rotY(PI / 4);
  b.with(SURF.PLANK_H, () => { b.box(0, 8.05, 0, 3.0, 1.1, 3.6, 0x7a5236, { top: 0.78 }); b.box(0, 9.15, 0, 2.4, 0.5, 2.9, 0x6a4630, { top: 0.6 }); });
  b.box(0, 8.3, 2.1, 0.4, 0.4, 1.2, C.dark);
  b.beam([0, 8.6, -1.8], [0, 5.2, -4.4], 0.08, C.dark, 4);
  ctx.sailAt = wp(b, 0, 8.5, 2.75);
  door(b, 0, 0.6, 2.82, { col: 0x3f8f8a, trim: 0xdcd4c0, lamp: false });
  b.pop();
  for (let i = 0; i < 3; i++) { b.push().rotY(HP * 0.5 + (i % 2 ? -0.9 : 0.9)).move(0, 0, lerp(2.9, 1.9, (2.6 + i * 1.6) / 7.2) - 0.05); win(b, 0, 3.2 + i * 1.6, 0, 0.6, 0.8, { plain: i > 0 }); b.pop(); }
  b.pop();
}

// The fisher on the plaza (town stage 5): bronze gone green, on a granite plinth, a great fish held over her head.
const STATUE = { x: 7.97, z: 1.1 };
function statue(b, x, z) {
  const br = 0x5f8f7a, br2 = 0x4a7564, gr = 0x8a8a84;
  b.push().move(x, QY, z).rotY(PI * 0.25);
  b.with(SURF.MASON, () => { b.box(0, 0, 0, 1.5, 0.3, 1.5, gr); b.box(0, 0.3, 0, 1.2, 1.3, 1.2, shade(gr, 1.08)); b.box(0, 1.6, 0, 1.36, 0.14, 1.36, gr); });
  b.box(0, 0.75, 0.61, 0.8, 0.28, 0.02, 0xc9a24a);                                   // a brass plate
  const y = 1.74;
  b.box(-0.17, y, 0, 0.22, 0.9, 0.26, br2); b.box(0.17, y, 0, 0.22, 0.9, 0.26, br2);   // legs, boots
  b.cyl(0, y + 0.76, 0, 0.45, 0.34, 0.87, br, 8);
  b.cyl(0, y + 1.08, 0, 0.44, 0.43, 0.12, br2, 8);
  b.cyl(0, y + 1.63, 0, 0.34, 0.23, 0.17, br2, 8);
  b.sphere(0, y + 1.94, 0, 0.24, br, 7, 0.29, 0.23);
  b.cyl(0, y + 2.1, 0, 0.38, 0.23, 0.14, br2, 8); b.cyl(0, y + 2.22, -0.04, 0.24, 0.19, 0.13, br, 8);
  for (const s of [-1, 1]) b.beam([s * 0.34, y + 1.62, 0], [s * 0.5, y + 2.6, 0.05], 0.09, br, 5);   // arms up
  b.push().move(0, y + 2.78, 0.05).rotZ(0.12);
  b.with(SURF.SCALE, () => fishShape(b, 1.9, C.brass, 0.42, 0xcd8432), 2.5);
  b.pop();
  b.pop();
}

function stall(b, x, z, ry, colA, colB, goods = 0) {
  b.push().move(x, QY, z).rotY(ry);
  for (const s of [-1, 1]) { b.box(s * 1.45, 0, 0.85, 0.1, 2.25, 0.1, C.woodA, { noBottom: true }); b.box(s * 1.45, 0, -0.85, 0.1, 2.75, 0.1, C.woodA, { noBottom: true }); }
  awning(b, -1.75, 1.75, 2.8, -1.05, 2.2, 1.2, colA, colB, 0.5);
  b.with(SURF.PLANK_H, () => { b.box(0, 0, 0.3, 2.9, 0.8, 1.0, C.woodB, { noBottom: true }); b.box(0, 0.8, 0.3, 3.1, 0.07, 1.15, C.woodC); });
  b.box(0, 0.08, 0.81, 2.9, 0.66, 0.03, colA);
  const pal = [[0xe8502e, 0xf2c230, 0x4fa85a, 0xff9a3a, 0xb56bd9], [C.silver, C.salmon, C.mackerel, C.crab, 0x8fa8ba], [0xcbb48a, 0xf4efe2, 0xe0a040, 0x9a6b42, 0xf2c230]][goods];
  for (let i = 0; i < 5; i++) {
    const gx = -1.2 + i * 0.6;
    b.box(gx, 0.87, 0.3, 0.52, 0.16, 0.8, 0x8a6a46, { noBottom: true });
    for (let j = 0; j < 3; j++) goods === 1 ? b.box(gx, 1.03, 0.05 + j * 0.25, 0.42, 0.07, 0.16, pal[(i + j) % 5]) : b.sphere(gx + (j - 1) * 0.12, 1.1, 0.08 + j * 0.22, 0.13, pal[(i + (j === 1 ? 1 : 0)) % 5], 4, 0.11, 0.13, { rings: 3 });
  }
  crate(b, 1.9, 0, -0.4, 0.6); sack(b, -1.95, 0, 0.6); sack(b, -2.1, 0, -0.1, 0xb8a078);
  b.pop();
}

function nettingRack(b, x, y, z, ry, len = 5) {
  b.push().move(x, y, z).rotY(ry);
  b.with(SURF.WOOD, () => {
    for (let i = 0; i <= 2; i++) b.box(-len / 2 + i * len / 2, -0.3, 0, 0.12, 2.7, 0.12, C.woodB, { noBottom: true });
    b.box(0, 2.3, 0, len + 0.3, 0.1, 0.1, C.woodB);
  });
  const n = Math.round(len / 0.55);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
    const xa = -len / 2 + 0.1 + i * (len - 0.2) / n, xb = xa + (len - 0.2) / n, sag = (t) => Math.sin(t * 2.2) * 0.14;
    const ya = 2.3 - j * 0.6 - sag(i), yb = 2.3 - j * 0.6 - sag(i + 1), zo = 0.07 + j * 0.1;
    b.quad([xa, ya - 0.6, zo + 0.1], [xb, yb - 0.6, zo + 0.1], [xb, yb, zo], [xa, ya, zo], (i + j) % 2 ? C.net : C.net2);
    if (j === 2 && i % 2 === 0) b.box(xa + 0.25, ya - 0.7, zo + 0.1, 0.15, 0.15, 0.15, 0xe8782e);
  }
  b.pop();
}
function dryingRack(b, x, y, z, ry, len = 5.5) {
  b.push().move(x, y, z).rotY(ry);
  for (const s of [-1, 1]) { b.beam([s * len / 2, -0.3, -1.1], [s * len / 2, 3.0, 0], 0.07, C.woodA, 4); b.beam([s * len / 2, -0.3, 1.1], [s * len / 2, 3.0, 0], 0.07, C.woodA, 4); }
  const rails = [[2.95, 0], [2.0, -0.37], [2.0, 0.37], [1.1, -0.7], [1.1, 0.7]];
  for (const [yy, zz] of rails) {
    b.box(0, yy, zz, len + 0.4, 0.08, 0.08, C.woodB);
    for (let x2 = -len / 2 + 0.3, i = 0; x2 < len / 2 - 0.1; x2 += 0.38, i++) b.box(x2, yy - 0.62, zz, 0.1, 0.6, 0.2, i % 3 ? 0xe2d2a8 : 0xd0bd8e, { top: 0.5 });
  }
  b.pop();
}
function upturnedBoat(b, x, y, z, ry, col = 0x2f6f8f) {
  b.push().move(x, y, z).rotY(ry);
  const L = 3.8, n = 6;
  b.surf(SURF.HULL, 0.6);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const t0 = i / n, t1 = (i + 1) / n, hb = (t) => 0.8 * Math.max(0.05, Math.sin(Math.min(1, t * 1.25 + 0.1) * PI * 0.85)), z0 = -L / 2 + t0 * L, z1 = -L / 2 + t1 * L;
    b.quad([s * hb(t0), 0, z0], [s * hb(t1), 0, z1], [s * hb(t1) * 0.55, 0.45, z1], [s * hb(t0) * 0.55, 0.45, z0], i % 2 ? col : shade(col, 0.9));
    b.quad([s * hb(t0) * 0.55, 0.45, z0], [s * hb(t1) * 0.55, 0.45, z1], [0, 0.62, z1], [0, 0.62, z0], shade(col, 1.1));
  }
  b.surf(0);
  b.box(0, 0.6, 0, 0.08, 0.08, L, C.dark);
  b.pop();
}

// ---------------------------------------------------------------------------
// Waterfront: quay walls, piers, jetties
// ---------------------------------------------------------------------------
function quayWalls(b, ctx) {
  const wy0 = -1.7;
  // leg A (faces +Z), broken by the slipway
  b.push().move(Q - 0.1, 0, Q - 0.1); stoneWall(b, SLIP.x0 - Q + 0.1, wy0, QY, { algae: true, cap: true }); b.pop();
  b.push().move(SLIP.x1, 0, Q - 0.1); stoneWall(b, 57.2 - SLIP.x1, wy0, QY, { algae: true, cap: true, seed: 2 }); b.pop();
  // leg B (faces +X)
  b.push().move(Q - 0.1, 0, 57.2).rotY(HP); stoneWall(b, 57.2 - Q + 0.1, wy0, QY, { algae: true, cap: true, seed: 4 }); b.pop();
  // wall returns at the ends
  b.push().move(57.2, 0, Q - 0.1).rotY(HP); stoneWall(b, 3.6, wy0, QY, { algae: true, cap: true, seed: 6 }); b.pop();
  b.push().move(Q - 3.6, 0, 57.2); stoneWall(b, 3.6, wy0, QY, { algae: true, cap: true, seed: 7 }); b.pop();
  // bollards, rings, ladders, tyres
  for (let x = 17; x < 45; x += 5.5) if (Math.abs(x - 40.2) > 3 && Math.abs(x - J2.x) > 2) bollard(b, x, QY + 0.14, Q - 0.25);
  for (let z = 17; z < 56; z += 5.5) if (Math.abs(z - J1.z) > 2) bollard(b, Q - 0.25, QY + 0.14, z);
  ladder(b, 20.5, -0.6, QY + 0.5, Q + 0.3); ladder(b, 34, -0.6, QY + 0.5, Q + 0.3); ladder(b, Q + 0.3, -0.6, QY + 0.5, 29, HP); ladder(b, Q + 0.3, -0.6, QY + 0.5, 50.5, HP);
  for (const x of [17.5, 22.5, 30.5, 36]) tyre(b, x, 0.75, Q + 0.32);
  for (const z of [18.5, 24, 31.5, 41, 45.5, 53]) tyre(b, Q + 0.32, 0.75, z, HP);
  // terrace retaining walls with parapet
  const tw = Q - T2Q, cols = [C.warmA, C.warmB, C.warmC];
  const seg = (x0, x1, rot, ox, oz) => {
    // only build where the terrace is at full height
    b.push().move(ox, 0, oz).rotY(rot); stoneWall(b, x1 - x0, QY - 0.1, T2, { cols, thick: 0.5, cap: true, capH: 0.12, seed: x0 });
    b.surf(SURF.MASON);
    for (let x = 0.3; x < x1 - x0; x += 2.2) b.box(x, T2 + 0.12, -0.05, 0.3, 0.75, 0.3, C.warmC);
    b.box((x1 - x0) / 2, T2 + 0.55, -0.05, x1 - x0, 0.14, 0.22, C.cap); b.box((x1 - x0) / 2, T2 + 0.25, -0.05, x1 - x0, 0.08, 0.12, C.warmB);
    b.surf(0);
    b.pop();
  };
  const s = STAIRS;
  seg(tw, s.a0 - 0.45, 0, tw, tw + 0.2); seg(s.a1 + 0.45, 50, 0, s.a1 + 0.45, tw + 0.2);
  // the X-facing wall is built in a frame rotated by +90deg, so it runs from high z to low z
  const segB = (z0, z1) => { b.push().move(tw + 0.2, 0, z1).rotY(HP); stoneWall(b, z1 - z0, QY - 0.1, T2, { cols, thick: 0.5, cap: true, capH: 0.12, seed: z0 + 3 }); b.surf(SURF.MASON); for (let x = 0.3; x < z1 - z0; x += 2.2) b.box(x, T2 + 0.12, -0.05, 0.3, 0.75, 0.3, C.warmC); b.box((z1 - z0) / 2, T2 + 0.55, -0.05, z1 - z0, 0.14, 0.22, C.cap); b.box((z1 - z0) / 2, T2 + 0.25, -0.05, z1 - z0, 0.08, 0.12, C.warmB); b.surf(0); b.pop(); };
  segB(tw, s.a0 - 0.45); segB(s.a1 + 0.45, 50);
  // stairs (two flights flanking the terrace corner)
  const steps = Math.round((s.lo - s.hi) / s.run);
  b.surf(SURF.MASON);
  for (let i = 0; i < steps; i++) {
    const c = s.lo - (i + 0.5) * s.run, h = s.rise * (i + 1), col = i % 2 ? C.cap : shade(C.cap, 0.92), mid = (s.a0 + s.a1) / 2, wd = s.a1 - s.a0;
    b.box(mid, QY, c, wd, h, s.run, col, { noBottom: true }); b.box(c, QY, mid, s.run, h, wd, col, { noBottom: true });
    for (const e of [s.a0 - 0.22, s.a1 + 0.22]) { b.box(e, QY, c, 0.44, h + 0.5, s.run, C.warmA, { noBottom: true }); b.box(c, QY, e, s.run, h + 0.5, 0.44, C.warmB, { noBottom: true }); }
  }
  b.surf(0);
  for (const e of [s.a0 - 0.22, s.a1 + 0.22]) { lampPost(b, ctx, e, QY + s.rise + 0.5, s.lo - 0.3, 2.2); }
  lampPost(b, ctx, s.lo - 0.3, QY + s.rise + 0.5, s.a1 + 0.22, 2.2);
}

function mainPier(b, ctx) {
  const { x0, x1, z0, z1, hx0, hz0 } = PIER, y = QY;
  const pl = [C.woodA, C.woodB, C.woodC, C.woodD];
  b.surf(SURF.WOOD); // every deck board, stringer and cross-beam is its own timber
  for (let z = z0 + 0.2, i = 0; z < z1 - 0.2; z += 0.5, i++) {
    const xa = z >= hz0 ? hx0 : x0, e = (i * 7) % 3 === 0 ? 0.12 : 0;
    b.box((xa + x1) / 2, y - 0.14, z + 0.25, x1 - xa + e, 0.14, 0.46, pl[(i * 7 + (i >> 2)) % 4], { noBottom: true });
  }
  b.box(x0 + 0.12, y - 0.42, (z0 + hz0) / 2, 0.22, 0.28, hz0 - z0, C.dark); b.box(x1 - 0.12, y - 0.42, (z0 + z1) / 2, 0.22, 0.28, z1 - z0, C.dark);
  b.box(hx0 + 0.12, y - 0.42, (hz0 + z1) / 2, 0.22, 0.28, z1 - hz0, C.dark); b.box((hx0 + x1) / 2, y - 0.42, z1 - 0.12, x1 - hx0, 0.28, 0.22, C.dark); b.box((hx0 + x0) / 2, y - 0.42, hz0 + 0.12, x0 - hx0, 0.28, 0.22, C.dark);
  b.surf(0);
  for (let z = z0 + 3, i = 0; z <= z1; z += 4, i++) {
    const xa = z >= hz0 ? hx0 : x0;
    b.with(SURF.WOOD, () => b.box((xa + x1) / 2, y - 0.6, z, x1 - xa + 0.5, 0.2, 0.26, C.dark));
    const xs = z >= hz0 ? [xa - 0.05, (xa + x1) / 2 - 1.4, x1 + 0.05] : [xa - 0.05, x1 + 0.05];
    xs.forEach((x, k) => { const up = (i + k) % 2 === 0 || z > 60; piling(b, x, z, up ? y + 0.6 : y - 0.2); if (up && (i + k) % 3 === 0) b.cyl(x, y + 0.6, z, 0.27, 0.27, 0.07, 0xf4efe2, 6); });
    if (z + 4 <= z1) { b.beam([x1 + 0.05, y - 0.55, z], [x1 + 0.05, -0.2, z + 4], 0.06, C.tar, 4); b.beam([xa - 0.05, y - 0.55, z + 4], [xa - 0.05, -0.2, z], 0.06, C.tar, 4); }
  }
  for (const x of [hx0 - 0.05, hx0 + 3, x0 - 1]) piling(b, x, z1 + 0.05, y + 0.6);
  // fender piles + tyres along the berth (east face)
  for (let z = 45; z <= z1; z += 3) { piling(b, x1 + 0.28, z, y + 0.9, 0.2); b.cyl(x1 + 0.28, y + 0.55, z, 0.24, 0.24, 0.35, 0xf4efe2, 6, { noBottom: true, noTop: true }); if (z < z1 - 1) tyre(b, x1 + 0.42, 0.9, z + 1.5, HP); }
  ladder(b, x1 + 0.12, -0.5, y + 0.5, 54.2, HP);
  // lamp posts, bollards
  for (const [x, z] of [[x0 + 0.35, 20], [x1 - 0.35, 28], [x0 + 0.35, 36], [x1 - 0.35, 44], [x0 + 0.35, 52], [hx0 + 0.4, hz0 + 0.5], [x1 - 0.4, z1 - 0.5]]) lampPost(b, ctx, x, y, z, 2.9);
  for (const z of [48, 54, 60, 65]) bollard(b, x1 - 0.4, y, z);
  for (const z of [26, 34, 42]) bollard(b, x0 + 0.4, y, z);
  // rope railing on the west side
  for (let z = 22; z < 50; z += 4) if (Math.abs(z - 36) > 1 && Math.abs(z - 44) > 5) { b.box(x0 + 0.2, y, z, 0.1, 0.9, 0.1, C.woodB); if (z + 4 < 50 && Math.abs(z + 4 - 36) > 1 && Math.abs(z + 4 - 44) > 5) for (let k = 0; k < 4; k++) b.beam([x0 + 0.2, y + 0.85 - Math.sin(k / 4 * PI) * 0.22, z + k], [x0 + 0.2, y + 0.85 - Math.sin((k + 1) / 4 * PI) * 0.22, z + k + 1], 0.03, C.rope, 3); }
  // cargo and clutter
  crate(b, x0 + 0.7, y, 17.2, 0.7); crate(b, x0 + 0.75, y, 18.0, 0.6, 0x9a7a4a); crate(b, x0 + 0.7, y + 0.56, 17.5, 0.5, 0xc49a5a);
  barrel(b, x1 - 0.6, y, 18.5); barrel(b, x1 - 0.55, y, 19.3, 0.3, 0.8, 0x7a5a3a);
  lobsterPot(b, x1 - 0.65, y, 23.2, 0.1); lobsterPot(b, x1 - 0.6, y, 24.1, -0.15); lobsterPot(b, x1 - 0.62, y + 0.42, 23.6, 0.05);
  ropeCoil(b, x0 + 0.7, y, 24.5, 0.34); fishCrate(b, x0 + 0.65, y, 29.5, 0); fishCrate(b, x0 + 0.65, y, 30.4, 2); fishCrate(b, x0 + 0.68, y + 0.36, 29.9, 1);
  crabPots(b, x1 - 0.75, y, 32.5, HP); sack(b, x0 + 0.6, y, 39.5); sack(b, x0 + 0.7, y, 40.2, 0xb8a078);
  barrel(b, x1 - 0.6, y, 37.5, 0.34, 0.9, 0x2f7fb8); ropeCoil(b, x1 - 0.7, y, 47.3, 0.32); crate(b, x0 + 0.65, y, 47.5, 0.65, 0x4f8fc0);
  lobsterPot(b, x0 + 0.7, y, 54.5, HP); lobsterPot(b, x0 + 0.7, y, 55.4, HP + 0.2);
  // pier head: cargo, bench, net heap, beacon, flag
  // (set back from the edge, so the way round the bench to the corner lamp stays open)
  crate(b, hx0 + 1.0, y, hz0 + 2.5, 0.85); crate(b, hx0 + 1.95, y, hz0 + 2.4, 0.7, 0x9a7a4a); crate(b, hx0 + 1.3, y + 0.68, hz0 + 2.5, 0.6, 0xc49a5a); barrel(b, hx0 + 0.8, y, hz0 + 3.6);
  fishCrate(b, hx0 + 2.9, y, hz0 + 2.2, 3); fishCrate(b, hx0 + 2.95, y + 0.36, hz0 + 2.25, 0);
  bench(b, x0 - 1.3, y, hz0 + 0.75, 0, 0xc4573a);
  b.sphere(hx0 + 1.4, y + 0.2, z1 - 3.4, 0.9, C.net, 6, 0.32, 0.7, { rings: 3, botColor: C.net2 });
  for (let i = 0; i < 6; i++) b.sphere(hx0 + 0.9 + (i % 3) * 0.45, y + 0.42 + (i % 2) * 0.08, z1 - 3.7 + (i % 2) * 0.5, 0.12, i % 2 ? 0xe8782e : 0xf2c230, 4);
  ropeCoil(b, x1 - 1.6, y, z1 - 0.9, 0.36); bollard(b, hx0 + 0.45, y, z1 - 0.45); bollard(b, x0 - 0.6, y, z1 - 0.45);
  // green/white beacon on the head's west corner
  const bx = hx0 + 0.55, bz = z1 - 1.4;
  b.cyl(bx, y, bz, 0.42, 0.36, 0.3, C.iron, 8);
  for (let i = 0; i < 4; i++) b.cyl(bx, y + 0.3 + i * 0.55, bz, 0.3 - i * 0.02, 0.28 - i * 0.02, 0.55, i % 2 ? C.white : 0x2f8f5a, 8, { noBottom: true, noTop: true });
  b.cyl(bx, y + 2.5, bz, 0.36, 0.36, 0.08, C.iron, 8); b.layer('glow').cyl(bx, y + 2.58, bz, 0.2, 0.2, 0.34, 0x8dffb0, 6).layer('main'); b.cyl(bx, y + 2.92, bz, 0.28, 0, 0.24, 0x2f8f5a, 6);
  // flagpole
  b.cyl(x1 - 0.55, y, z1 - 2.2, 0.11, 0.07, 5.2, C.white, 5); b.sphere(x1 - 0.55, y + 5.26, z1 - 2.2, 0.1, C.brass, 4);
  ctx.flagAt.push({ p: new THREE.Vector3(x1 - 0.55, y + 4.3, z1 - 2.2), w: 1.5, h: 0.85, c1: 0x2f7fb8, c2: 0xf2c230 });
  ctx.gullSpots.push(new THREE.Vector3(hx0 - 0.05, y + 0.6, z1 + 0.05), new THREE.Vector3(x1 + 0.05, y + 0.6, 27), new THREE.Vector3(x0 - 0.05, y + 0.6, 39));
}

// Side jetty in a local frame: runs along local +Z from the quay edge.
function jetty(b, ctx, len, seed = 0) {
  const hw = 1.1, y = 1.0, pl = [C.woodC, C.woodA, C.woodD, C.woodB];
  b.surf(SURF.WOOD);
  for (let z = 0.25, i = 0; z < len; z += 0.5, i++) {
    const yy = lerp(QY, y, clamp((z - 0.1) / 3, 0, 1));
    b.box(0, yy - 0.12, z + 0.2, hw * 2 + ((i * 5) % 3 === 0 ? 0.1 : 0), 0.12, 0.46, pl[(i * 3 + seed) % 4], { noBottom: true });
  }
  for (const s of [-1, 1]) b.beam([s * (hw - 0.1), QY - 0.4, 0.2], [s * (hw - 0.1), y - 0.4, 3.2], 0.1, C.dark, 4), b.box(s * (hw - 0.1), y - 0.42, (len + 3.2) / 2, 0.18, 0.26, len - 3.2, C.dark);
  b.surf(0);
  for (let z = 3.2, i = 0; z <= len + 0.01; z += (len - 3.4) / 3, i++) {
    b.with(SURF.WOOD, () => b.box(0, y - 0.55, z, hw * 2 + 0.4, 0.16, 0.2, C.dark));
    for (const s of [-1, 1]) { const up = (i + (s > 0 ? 1 : 0) + seed) % 2 === 0 || z > len - 0.5; piling(b, s * (hw + 0.05), z, up ? y + 0.55 : y - 0.2, 0.18); }
  }
  ladder(b, hw + 0.1, -0.5, y + 0.4, len - 2, HP);
  lobsterPot(b, -0.55, y, len - 0.8, 0.3); ropeCoil(b, 0.5, y, len - 1.2, 0.26);
  crate(b, -0.6, y, 5.2 + seed, 0.5, 0x9a7a4a); fishCrate(b, 0.55, y, 7.4, seed + 1, 0.6);
  ctx.gullSpots.push(wp(b, hw + 0.05, y + 0.55, len));
}

// ---------------------------------------------------------------------------
// Scatter: trees, bushes, flowers, rocks
// ---------------------------------------------------------------------------
function scatter(b, g, rng) {
  const occupied = [];
  const free = (x, z, r) => { for (const o of occupied) if ((o[0] - x) ** 2 + (o[1] - z) ** 2 < (o[2] + r) ** 2) return false; return true; };
  const keep = [
    [HILL.x, HILL.z, 6.5], [LH.x, LH.z, 12], [-33, 9, 5.5], [9, -33, 5.5],
    [-23.5, 16.5, 5.5], [-10.5, -11.6, 8.2],
    [-12.0, -35.0, 9.6], [-0.2, -33.0, 6.6], [-36.5, -16.5, 6.8],
    [-35.0, -3.5, 5.8], [-21.5, 2.5, 5.8], [16.4, -21.0, 5.8],
    [36, -19, 5.5], [-19, 36, 5.5], [-7.5, -18.5, 5.2], [-20.5, -21.0, 6.0], [-11.4, -29.8, 4.6], [-2.5, -20.0, 4.2],
  ];
  const NORTH_ROADS = [
    [[-6.5, -6.5], [-14.2, -8.5], [-17.8, -14.5], [-20.5, -21.0], [-24.8, -24.8]],
    [[-2.0, -6.2], [-2.0, -13.5], [-2.5, -19.5], [-3.0, -25.0]],
    [[-20.5, -21.0], [-13.5, -24.5], [-6.5, -25.5], [1.5, -25.0], [9.5, -23.0], [14.0, -18.5], [14.4, -7.2]],
    [[-20.5, -21.0], [-27.2, -15.0], [-28.5, -5.0], [-27.2, 4.5], [-20.8, 9.2], [-14.2, 9.2]],
    [[-11.2, -25.5], [-11.6, -30.5]],
    [[-0.2, -25.2], [-0.2, -29.8]],
    [[-27.5, -14.2], [-33.0, -15.5]],
  ];
  const northRoadDist = (x, z) => {
    let best = 99;
    for (const p of NORTH_ROADS) for (let i = 0; i < p.length - 1; i++) {
      const ax = p[i][0], az = p[i][1], bx = p[i + 1][0] - ax, bz = p[i + 1][1] - az;
      const t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - bx * t, z - az - bz * t));
    }
    return best;
  };
  for (const k of keep) occupied.push(k);
  for (const [x, z] of GARDENS) occupied.push([x, z, 4.6]);
  const town = (x, z) => { const dq = Math.max(Q - x, Q - z); return dq < 31.5; };
  let trees = 0;
  for (let i = 0; i < 2600 && trees < 150; i++) {
    const x = rng.range(-58, 64), z = rng.range(-58, 64), h = terrainH(x, z);
    if (h < 1.5 || town(x, z) || pathDist(x, z) < 2.2 || northRoadDist(x, z) < 3.2 || landDist(x, z) < 6.5) continue;
    const s = rng.range(0.8, 1.25);
    if (!free(x, z, 1.5 * s)) continue;
    occupied.push([x, z, 1.5 * s]); trees++;
    const hillness = Math.exp(-((x - HILL.x) ** 2 + (z - HILL.z) ** 2) / 900);
    if (rng() < 0.35 + hillness * 0.45) pine(b, x, h, z, s * 1.05, rng() < 0.4 ? 1 : 0);
    else roundTree(b, x, h, z, s * 0.9, rng() < 0.12 ? 3 : rng() < 0.08 ? 4 : rng() < 0.5 ? 1 : 0);
  }
  for (let i = 0; i < 900; i++) {
    const x = rng.range(-60, 66), z = rng.range(-60, 66), h = terrainH(x, z), d = landDist(x, z);
    if (h < 0.9 || (town(x, z) && Math.max(Q - x, Q - z) < 30) || pathDist(x, z) < 1.4 || Math.hypot(x - LH.x, z - LH.z) < 11) continue;
    if (h > QY - 0.1 && h < QY + 0.1 && Math.max(Q - x, Q - z) < T2Q) continue;
    const k = rng();
    if (d < 6.5) { if (k < 0.5) for (let j = 0; j < 3; j++) { const a = rng() * 6.28; g.tri([x + Math.cos(a) * 0.25, h, z + Math.sin(a) * 0.25], [x - Math.cos(a) * 0.25, h, z - Math.sin(a) * 0.25], [x + rng.range(-0.2, 0.2), h + rng.range(0.5, 0.9), z + rng.range(-0.2, 0.2)], 0x9ab560); } continue; }
    if (!free(x, z, 0.5)) continue;
    if (k < 0.2) bush(b, x, h, z, rng.range(0.7, 1.3), rng() < 0.5 ? 0x4c9442 : 0x5aa84a);
    else if (k < 0.5) { flowers(b, x, h, z, 4, 0.5, Math.floor(rng() * 6)); g.with(SURF.GRASS, () => g.quad([x - 0.5, h + 0.04, z - 0.4], [x - 0.4, h + 0.04, z + 0.5], [x + 0.5, h + 0.04, z + 0.4], [x + 0.4, h + 0.04, z - 0.5], 0x4f9a40)); }
    else for (let j = 0; j < 3; j++) { const a = rng() * 6.28, ox = rng.range(-0.5, 0.5), oz = rng.range(-0.5, 0.5); g.tri([x + ox + Math.cos(a) * 0.22, h, z + oz + Math.sin(a) * 0.22], [x + ox - Math.cos(a) * 0.22, h, z + oz - Math.sin(a) * 0.22], [x + ox, h + rng.range(0.45, 0.8), z + oz], j % 2 ? 0x4c9442 : 0x7fc050); }
  }
  // rocks on the hill and along the shore
  for (let i = 0; i < 520; i++) {
    const x = rng.range(-66, 70), z = rng.range(-66, 70), h = terrainH(x, z), d = landDist(x, z);
    if (x > Q - 1 && z > Q - 1) continue;
    const nearLH = Math.hypot(x - LH.x, z - LH.z) < 13;
    if (nearLH ? (h > -1 && h < 3.6 && rng() < 0.7) : ((d > -3 && d < 2.5 && rng() < 0.22) || (h > 6 && rng() < 0.2 && pathDist(x, z) > 2 && Math.hypot(x - HILL.x, z - HILL.z) > 5))) {
      if (!nearLH && town(x, z) && Math.max(Q - x, Q - z) < 12) continue;
      rock(b, x, Math.max(h, -0.5) + 0.1, z, nearLH ? rng.range(0.7, 1.9) : rng.range(0.4, 1.3), rng);
    }
  }
}

// ---------------------------------------------------------------------------
// Town Evolution Parts (Stages 0..5)
// ---------------------------------------------------------------------------
// Empty weathered stone foundation plot shown before a terrace house is built on it.
function emptyPlot(b, x, y, z, rot, w, d, seed = 0) {
  b.push().move(x, y, z).rotY(rot);
  b.with(SURF.STONE, () => {
    b.box(0, -1.2, 0, w + 0.2, 1.44, d + 0.2, seed % 2 ? C.stoneB : C.stoneA, { noBottom: true, topColor: 0x7d8072 });
    // low crumbled perimeter footing walls
    b.box(0, 0.24, -d / 2 + 0.18, w, 0.42, 0.36, C.stoneC, { noBottom: true });
    b.box(-w / 2 + 0.18, 0.24, 0, 0.36, 0.34, d - 0.4, C.stoneA, { noBottom: true });
    b.box(w / 2 - 0.18, 0.24, -0.5, 0.36, 0.26, d * 0.65, C.stoneB, { noBottom: true });
  });
  // stacked salvaged beams & weeds waiting for the town to rebuild
  b.with(SURF.WOOD, () => {
    for (let i = 0; i < 3; i++) b.box(-0.7 + i * 0.42, 0.24, 0.7, 0.32, 0.18, 2.2, i % 2 ? C.woodA : C.woodB, { noBottom: true });
    if (seed % 2 === 0) b.box(-0.5, 0.42, 0.7, 0.32, 0.18, 2.0, C.woodC, { noBottom: true });
  });
  bush(b, w * 0.28, 0.22, d * 0.22, 0.62, 0x4c8a44);
  bush(b, -w * 0.3, 0.22, -d * 0.2, 0.52, 0x5c9648);
  b.pop();
}

// Creosote timber utility pole with cross-arm & porcelain insulators; returns twin wire attach points [L, R].
function utilityPole(b, x, y, z, rot = 0, h = 6.2) {
  b.push().move(x, y, z).rotY(rot);
  b.cyl(0, 0, 0, 0.17, 0.15, 0.45, C.iron, 6, { noBottom: true });
  b.with(SURF.WOOD, () => b.cyl(0, 0.4, 0, 0.125, 0.085, h - 0.4, 0x4b3b2c, 6, { noBottom: true }));
  b.box(0, h - 0.42, 0, 1.32, 0.1, 0.1, 0x3f3226);
  for (const s of [-1, 1]) {
    b.beam([0, h - 0.92, 0], [s * 0.46, h - 0.42, 0], 0.025, C.iron, 3);
    b.cyl(s * 0.52, h - 0.32, 0, 0.055, 0.045, 0.13, 0xdcf0f4, 6);
  }
  b.cyl(0, h - 0.32, 0, 0.055, 0.045, 0.13, 0xdcf0f4, 6);
  const pL = wp(b, -0.52, h - 0.22, 0), pR = wp(b, 0.52, h - 0.22, 0);
  b.pop();
  return [pL, pR];
}

// Sagging dark overhead power cable between two world points.
function powerWire(b, p0, p1, sag = 0.45, segs = 6) {
  const at = (t) => [
    lerp(p0.x, p1.x, t),
    lerp(p0.y, p1.y, t) - 4 * sag * t * (1 - t),
    lerp(p0.z, p1.z, t),
  ];
  for (let i = 0; i < segs; i++) b.beam(at(i / segs), at((i + 1) / segs), 0.02, 0x242830, 3);
}

// Overhead festoon light string: dark cord in `b`, glowing warm bulbs in `bg` (toggled at dusk).
function festoonLights(b, bg, p0, p1, sag = 0.42, sp = 0.78) {
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  const n = Math.max(2, Math.round(len / sp));
  const at = (t) => [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t) - 4 * sag * t * (1 - t), lerp(p0[2], p1[2], t)];
  const cols = [0xffdf88, 0xffc662, 0xfff0b2, 0xffb854];
  for (let i = 0; i < n; i++) {
    const a = at(i / n), c = at((i + 1) / n);
    b.beam(a, c, 0.016, 0x2c2a28, 3);
    if (i > 0) {
      b.box(a[0], a[1] - 0.06, a[2], 0.05, 0.06, 0.05, C.iron);
      bg.layer('glow').sphere(a[0], a[1] - 0.13, a[2], 0.085, cols[i % cols.length], 4, 0.1, 0.085, { rings: 2 }).layer('main');
    }
  }
}

// Tall galvanized steel harbour floodlight tower (Stage 4).
function floodMast(b, bg, ctx, x, y, z, rot = 0, h = 9.0) {
  b.push().move(x, y, z).rotY(rot);
  b.with(SURF.STONE, () => b.box(0, 0, 0, 0.88, 0.45, 0.88, C.stoneA, { noBottom: true, topColor: C.cap }));
  const steel = 0x5c6872, darkS = 0x333a42;
  b.surf(SURF.METAL);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.beam([sx * 0.28, 0.42, sz * 0.28], [sx * 0.14, h, sz * 0.14], 0.042, steel, 4);
  }
  const bays = 6;
  for (let i = 0; i < bays; i++) {
    const t0 = i / bays, t1 = (i + 1) / bays;
    const y0 = lerp(0.45, h, t0), y1 = lerp(0.45, h, t1);
    const w0 = lerp(0.28, 0.14, t0), w1 = lerp(0.28, 0.14, t1);
    b.beam([-w0, y0, w0], [w1, y1, w1], 0.022, darkS, 3);
    b.beam([w0, y0, -w0], [-w1, y1, -w1], 0.022, darkS, 3);
    b.beam([w0, y0, w0], [w1, y1, -w1], 0.022, darkS, 3);
    b.beam([-w0, y0, -w0], [-w1, y1, w1], 0.022, darkS, 3);
  }
  // top crossbar + twin angled halogen floodlight hoods
  b.box(0, h, 0, 1.35, 0.12, 0.36, darkS);
  for (const s of [-0.44, 0.44]) {
    b.push().move(s, h + 0.18, 0.14).rotX(0.38);
    b.box(0, 0, -0.06, 0.46, 0.28, 0.22, darkS);
    b.box(0, 0, 0.06, 0.42, 0.24, 0.03, 0x9aa6ae);
    b.pop();
  }
  b.surf(0);
  // glowing halogen lenses in night-toggle builder
  bg.push().move(x, y, z).rotY(rot);
  for (const s of [-0.44, 0.44]) {
    bg.push().move(s, h + 0.18, 0.14).rotX(0.38);
    bg.layer('glow').box(0, 0, 0.085, 0.4, 0.22, 0.03, 0xfff0c8).layer('main');
    bg.pop();
  }
  bg.pop();
  const lp = wp(b, 0, h - 0.4, 1.2);
  ctx.floodLights.push({ x: +lp.x.toFixed(2), y: +lp.y.toFixed(2), z: +lp.z.toFixed(2), color: 0xffe8be, range: 17, power: 1.05 });
  b.pop();
}

// Stage 2 shop upgrades: busier market, extra tackle displays, cozy tavern patio lantern posts.
function shopUpgradesStage2(b, ctx) {
  // Fish Market: extra iced crates & wooden awning display table on west side
  b.push().move(22.5, QY, 2);
  for (let i = 0; i < 3; i++) fishCrate(b, -7.2, i * 0.35, 5.2, i + 2, 0.68);
  barrel(b, -7.5, 0, 4.1, 0.33, 0.85, 0x2f7fb8);
  barrel(b, 7.2, 0, 4.4, 0.33, 0.85, 0x7a5236);
  crate(b, 7.2, 0, 5.4, 0.65, 0xb5844c);
  b.pop();
  // Tackle Shop: outdoor rod & glass-buoy display stand on south flank
  b.push().move(2, QY, 45.5).rotY(HP);
  b.box(-4.65, 0, 2.2, 0.9, 0.85, 1.6, C.woodB, { noBottom: true });
  for (let i = 0; i < 4; i++) b.beam([-4.65, 0.1, 1.6 + i * 0.4], [-4.45, 3.0, 1.6 + i * 0.4], 0.03, [0xe8782e, 0x2f7fb8, 0xc9a35a, 0x3f8f8a][i], 4, 0.014);
  for (let i = 0; i < 3; i++) b.sphere(-4.65, 1.02, 1.7 + i * 0.48, 0.18, [0x4fa89a, 0xf2c230, 0xe8502e][i], 5);
  crabPots(b, -4.8, 0, 0.1, 0.25);
  b.pop();
  // The Rusty Anchor: rustic wooden patio lantern posts flanking the barrel tables (clear of Stage 3 pergola corners)
  for (const z of [16.5, 28.6]) {
    lampPost(b, ctx, 10.6, QY, z, 2.75);
  }
}

// Stage 3: Saltwhistle Power House on the east terrace behind the shipyard (49.2, T2, -11.8).
function powerHouse(b, bg, ctx) {
  const w = 6.8, d = 5.6, H = 4.4, brick = 0xa64d38, trim = 0xd8cfc0, roofC = 0x3b4854;
  b.push().move(49.2, T2, -11.8);
  b.with(SURF.STONE, () => b.box(0, -3.2, 0, w + 0.35, 3.5, d + 0.35, C.stoneB, { noBottom: true }));
  b.with(SURF.BRICK, () => b.box(0, 0.3, 0, w, H - 0.3, d, brick, { noBottom: true }), 1.3);
  // concrete pilasters & cornice
  for (const x of [-w / 2, -w * 0.18, w * 0.18, w / 2]) b.box(x, 0.3, d / 2, 0.28, H - 0.3, 0.22, trim, { noBottom: true });
  for (const sx of [-1, 1]) b.box(sx * w / 2, 0.3, -d / 2, 0.28, H - 0.3, 0.28, trim, { noBottom: true });
  b.box(0, H - 0.16, 0, w + 0.22, 0.22, d + 0.22, trim);
  // steel double turbine door + tall industrial windows
  door(b, -2.0, 0.3, d / 2, { col: 0x34495a, trim, w: 1.2, lampSide: -1, ctx });
  for (const x of [0.2, 2.1]) win(b, x, 2.3, d / 2, 1.15, 2.1, { trim: 0x2c343d });
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => { win(b, -1.2, 2.4, 0, 1.1, 1.9, { trim: 0x2c343d }); win(b, 1.2, 2.4, 0, 1.1, 1.9, { trim: 0x2c343d }); });
  // metal gable roof + glazed clerestory monitor
  b.push().move(0, H, 0).rotY(HP); gable(b, d, 2.1, w, roofC, 0.35, 4, brick, trim, SURF.BRICK, SURF.METAL); b.pop();
  b.with(SURF.METAL, () => b.box(0, H + 1.5, 0, 4.2, 0.85, 1.6, 0x4a5560));
  b.layer('window').quad([-1.8, H + 1.62, 0.82], [1.8, H + 1.62, 0.82], [1.8, H + 2.22, 0.82], [-1.8, H + 2.22, 0.82], 0xffffff).layer('main');
  b.with(SURF.METAL, () => b.box(0, H + 2.35, 0, 4.5, 0.14, 1.9, roofC));
  // riveted iron exhaust stack + steam puff
  b.with(SURF.METAL, () => {
    b.cyl(-2.2, H + 0.4, -1.5, 0.56, 0.46, 1.4, C.stoneA, 8);
    b.cyl(-2.2, H + 1.8, -1.5, 0.42, 0.32, 4.0, 0x363c42, 8);
    b.cyl(-2.2, H + 3.4, -1.5, 0.46, 0.46, 0.14, 0xd8402e, 8);
    b.cyl(-2.2, H + 5.7, -1.5, 0.38, 0.38, 0.18, 0x22262a, 8);
  });
  ctx.smoke.push(wp(b, -2.2, H + 6.1, -1.5));
  // front-east transformer pad with steel cooling fins & ceramic bushings
  b.with(SURF.STONE, () => b.box(2.1, 0, d / 2 + 1.0, 2.2, 0.25, 1.5, C.cap, { noBottom: true }));
  b.with(SURF.METAL, () => {
    b.box(2.1, 0.25, d / 2 + 1.0, 1.4, 1.45, 1.0, 0x4b5c66);
    for (let i = -2; i <= 2; i++) b.box(2.1 + i * 0.28, 0.35, d / 2 + 1.52, 0.08, 1.2, 0.12, 0x35434c);
  });
  const bushPts = [];
  for (const s of [-0.42, 0.42]) {
    b.cyl(2.1 + s, 1.7, d / 2 + 1.0, 0.09, 0.06, 0.55, 0xdcf0f4, 6);
    bushPts.push(wp(b, 2.1 + s, 2.28, d / 2 + 1.0));
  }
  // yellow hazard guard rail around transformer
  for (const sx of [-1, 1]) b.box(2.1 + sx * 1.05, 0.25, d / 2 + 1.7, 0.06, 0.9, 0.06, 0xe0a83a);
  b.box(2.1, 1.08, d / 2 + 1.7, 2.15, 0.06, 0.06, 0xe0a83a);
  shopSign(b, ctx, 'SALTWHISTLE POWER', 0.4, 3.85, d / 2 + 0.14, 4.8, 0.62, { bg: 0x2c3e50 });
  // exterior industrial sconce light
  const lampW = wp(b, -0.8, 3.3, d / 2 + 0.35);
  b.box(-0.8, 3.4, d / 2 + 0.18, 0.08, 0.08, 0.36, C.iron);
  b.cyl(-0.8, 3.28, d / 2 + 0.34, 0.22, 0.08, 0.14, 0x2f5f6a, 6);
  bg.layer('glow').sphere(lampW.x, lampW.y - 0.08, lampW.z, 0.12, 0xffdf94, 5).layer('main');
  ctx.extraLights.push({ x: +lampW.x.toFixed(2), y: +lampW.y.toFixed(2), z: +(lampW.z + 0.6).toFixed(2), color: 0xffd28c, range: 11, power: 0.95 });
  b.pop();
  return bushPts;
}

// Stage 3: Modernized shops — Cold Storage annex + electric fascia, Tavern pergola + festoon lights,
// Tackle Shop canopy lamps + neon hook emblem, Harbour Office lit clock dials + signal yardarm, Shipyard floods.
function shopUpgradesStage3(b, bg, ctx) {
  // 1) Fish Market: insulated white/steel Cold-Storage Annex on west flank + rooftop condenser + illuminated fascia
  b.push().move(14.65, QY, -0.2);
  b.with(SURF.STONE, () => b.box(0, -3, 0, 2.7, 3.2, 4.6, C.stoneA, { noBottom: true }));
  b.with(SURF.METAL, () => b.box(0, 0.2, 0, 2.5, 3.55, 4.4, 0xf2f7fa, { noBottom: true }), 0.9);
  b.box(0, 3.22, 0, 2.58, 0.36, 4.48, 0x2f7fb8); // blue marine cold-store stripe
  b.box(0, 3.75, 0, 2.68, 0.16, 4.58, 0x4a5560);
  // heavy stainless insulated freezer door facing +Z
  b.with(SURF.METAL, () => b.box(0, 0.28, 2.24, 1.25, 2.1, 0.12, 0xcad6dc), 0.7);
  b.box(0.42, 1.15, 2.34, 0.08, 0.42, 0.08, C.iron);
  // rooftop chiller / condenser unit with louvered grille
  b.with(SURF.METAL, () => {
    b.box(0, 3.91, -0.2, 1.55, 0.88, 1.5, 0xadb9c2);
    b.box(0, 4.04, 0.56, 1.22, 0.6, 0.06, 0x3b444c);
    b.cyl(0, 4.79, -0.2, 0.5, 0.5, 0.14, 0x5c6872, 8);
  });
  shopSign(b, ctx, 'ICE & COLD STORE', 0, 3.12, 2.26, 2.2, 0.42, { bg: 0x1d4f7a });
  b.pop();
  // Fish Market electrified front canopy bar + glowing warm-white fascia tube
  b.box(22.5, QY + 3.42, 6.26, 12.6, 0.18, 0.16, 0x244c6e);
  bg.layer('glow').box(22.5, QY + 3.36, 6.32, 12.2, 0.09, 0.06, 0xfff0c8).layer('main');
  for (const x of [17.8, 22.5, 27.2]) {
    b.cyl(x, QY + 2.52, 8.2, 0.22, 0.08, 0.14, 0x244c6e, 6);
    bg.layer('glow').sphere(x, QY + 2.46, 8.2, 0.1, 0xffe4a0, 4).layer('main');
  }
  ctx.extraLights.push({ x: 14.7, y: QY + 2.6, z: 3.0, color: 0xbce6ff, range: 8, power: 0.72 });

  // 2) The Rusty Anchor: Overhead Timber Pergola & Warm Patio String Lights over barrel tables
  const px0 = 7.75, px1 = 10.55, pz0 = 17.8, pz1 = 27.2, py = QY + 2.95;
  b.surf(SURF.WOOD);
  for (const x of [px0, px1]) for (const z of [pz0, pz1]) b.box(x, QY, z, 0.16, 2.95, 0.16, C.dark, { noBottom: true });
  for (const x of [px0, px1]) b.box(x, py, (pz0 + pz1) / 2, 0.16, 0.16, pz1 - pz0 + 0.4, C.dark);
  for (let z = pz0; z <= pz1 + 0.01; z += 1.56) b.box((px0 + px1) / 2, py + 0.14, z, px1 - px0 + 0.55, 0.12, 0.12, C.woodB);
  b.surf(0);
  // crisscrossing warm festoon string-lights under the pergola
  festoonLights(b, bg, [px0, py, pz0], [px1, py, pz0 + 3.1], 0.22, 0.65);
  festoonLights(b, bg, [px1, py, pz0 + 3.1], [px0, py, pz0 + 6.2], 0.22, 0.65);
  festoonLights(b, bg, [px0, py, pz0 + 6.2], [px1, py, pz1], 0.22, 0.65);
  festoonLights(b, bg, [px1, py, pz0], [px0, py, pz0 + 3.1], 0.22, 0.65);
  festoonLights(b, bg, [px0, py, pz0 + 3.1], [px1, py, pz0 + 6.2], 0.22, 0.65);
  festoonLights(b, bg, [px1, py, pz0 + 6.2], [px0, py, pz1], 0.22, 0.65);
  ctx.extraLights.push({ x: 9.2, y: QY + 2.7, z: 22.5, color: 0xffc06a, range: 11, power: 0.95 });

  // 3) Tackle Shop: gooseneck electric canopy lamps + glowing fish-hook emblem on south gable + steel locker
  for (const z of [43.0, 45.5, 48.0]) {
    b.box(6.25, QY + 4.35, z, 0.55, 0.06, 0.06, C.iron);
    b.cyl(6.52, QY + 4.2, z, 0.2, 0.07, 0.14, 0x2f6f4a, 6);
    bg.layer('glow').sphere(6.52, QY + 4.14, z, 0.09, 0xffe6a6, 4).layer('main');
  }
  // glowing amber hook emblem on Tackle Shop south wall (facing camera +Z at z = 49.55)
  b.box(2.0, QY + 3.6, 49.55, 1.35, 1.45, 0.08, 0x234c38);
  bg.layer('glow');
  bg.box(2.0, QY + 4.15, 49.62, 0.1, 0.72, 0.05, 0xffd268);
  bg.box(2.18, QY + 3.74, 49.62, 0.44, 0.1, 0.05, 0xffd268);
  bg.box(2.36, QY + 3.84, 49.62, 0.1, 0.34, 0.05, 0xffd268);
  bg.box(2.0, QY + 4.92, 49.62, 0.22, 0.22, 0.05, 0x62e2c8);
  bg.layer('main');
  // modern blue-steel tackle locker beside north wall
  b.with(SURF.METAL, () => b.box(4.4, QY, 40.9, 1.6, 1.8, 0.9, 0x3b687c, { noBottom: true }), 0.8);
  ctx.extraLights.push({ x: 7.4, y: QY + 3.9, z: 45.5, color: 0xffd896, range: 9, power: 0.85 });

  // 4) Harbour Office: backlit glowing clock dials at night + maritime signal yardarm on flagpole
  const cy = QY + 6.85;
  bg.layer('glow');
  bg.push().move(33.5, cy, 5.89).rotX(HP); bg.cyl(0, 0, 0, 0.76, 0.76, 0.03, 0xfff0b8, 10); bg.pop();
  bg.push().move(35.89, cy, 3.5).rotZ(-HP); bg.cyl(0, 0, 0, 0.76, 0.76, 0.03, 0xfff0b8, 10); bg.pop();
  bg.push().move(31.11, cy, 3.5).rotZ(HP); bg.cyl(0, 0, 0, 0.76, 0.76, 0.03, 0xfff0b8, 10); bg.pop();
  bg.layer('main');
  // crisp dark clock hands slightly proud of the glowing dial so it reads sharply day & night
  b.box(33.5, cy - 0.03, 5.93, 0.08, 0.56, 0.02, C.iron); b.box(33.7, cy - 0.03, 5.93, 0.4, 0.08, 0.02, C.iron);
  b.box(35.93, cy - 0.03, 3.5, 0.02, 0.56, 0.08, C.iron); b.box(35.93, cy - 0.03, 3.3, 0.02, 0.08, 0.4, C.iron);
  // maritime signal yardarm on the roof mast
  b.box(33.5, QY + 14.35, 3.5, 2.8, 0.07, 0.07, C.white);
  const sigC = [0xe8502e, 0xf2c230, 0x2f7fb8, 0xf4efe2];
  for (let i = 0; i < 4; i++) {
    const sx = 33.5 + (i < 2 ? -1.15 : 1.15), sy = QY + 13.7 - (i % 2) * 0.52;
    b.box(sx, sy, 3.5, 0.03, 0.42, 0.42, sigC[i]);
  }
  ctx.extraLights.push({ x: 33.5, y: QY + 7.2, z: 6.8, color: 0xffe4a0, range: 11, power: 0.75 });

  // 5) Shipyard: twin overhead industrial work floodlamps above the wide doorway
  for (const x of [47.2, 52.8]) {
    b.box(x, QY + 5.1, 7.25, 0.1, 0.1, 0.48, C.iron);
    b.box(x, QY + 4.96, 7.45, 0.48, 0.24, 0.22, 0x2c343d);
    bg.layer('glow').box(x, QY + 4.94, 7.57, 0.4, 0.18, 0.04, 0xfff0c4).layer('main');
  }
  ctx.extraLights.push({ x: 50.0, y: QY + 5.0, z: 8.4, color: 0xffe4aa, range: 13, power: 0.9 });
}

// Stage 3: Utility poles & overhead sagging power distribution cables across Saltwhistle.
function powerGrid(b, bushPts) {
  const pT_E = utilityPole(b, 45.2, T2, -5.0, 0, 5.8);
  const pT_M = utilityPole(b, 28.0, T2, -5.0, 0, 5.8);
  const pT_C = utilityPole(b, 10.0, T2, -5.0, PI * 0.25, 5.8);
  const pT_W = utilityPole(b, -5.0, T2, 11.0, HP, 5.8);
  const pT_S = utilityPole(b, -5.0, T2, 29.0, HP, 5.8);
  const pRow = utilityPole(b, 57.6, QY, -3.4, 0, 6.4);
  const pMkt = utilityPole(b, 29.8, QY, -1.8, 0, 6.4);
  const pIce = utilityPole(b, 14.5, QY, -2.5, PI * 0.25, 6.2);
  const pTav = utilityPole(b, 7.2, QY, 15.8, HP, 6.0);
  const pTak = utilityPole(b, 7.2, QY, 40.4, HP, 6.0);

  const link = (a, c, sag = 0.48) => { powerWire(b, a[0], c[0], sag); powerWire(b, a[1], c[1], sag); };
  link(bushPts, pT_E, 0.35);
  link(pT_E, pT_M, 0.55);
  link(pT_M, pT_C, 0.55);
  const corner = utilityPole(b, -5, T2, -5, PI * 0.25, 5.8);
  link(pT_C, corner, 0.46);
  link(corner, pT_W, 0.46);
  link(pT_W, pT_S, 0.55);
  // lower quay feeders
  link(pT_E, pRow, 0.5);
  link(pT_M, pMkt, 0.35);
  link(pMkt, pIce, 0.48);
  link(pT_W, pTav, 0.4);
  link(pTav, pTak, 0.65);
}

// Stage 4: Reclaimed stone wharf + 2-story Saltwhistle Cannery behind Warehouse Row (63.5, QY, -7.6).
function cannery(b, bg, ctx) {
  const cx = 63.5, cz = -7.6, wfW = 11.2, wfD = 6.4;
  // stone wharf reclaimed from shallow shore, flush with ROW (z0 = -4.4)
  b.with(SURF.STONE, () => {
    b.box(cx, -3, cz, wfW, QY + 3, wfD, C.stoneA, { noBottom: true });
    b.box(cx, QY - 0.02, cz, wfW + 0.1, 0.06, wfD + 0.1, 0xb4ab98);
  }, 0.8);
  b.box(cx, QY, cz - wfD / 2 + 0.25, wfW, 0.12, 0.5, C.cap);
  b.box(cx + wfW / 2 - 0.25, QY, cz, 0.5, 0.12, wfD, C.cap);
  for (const x of [58.8, 63.5, 68.2]) piling(b, x, cz - wfD / 2 - 0.18, QY + 0.55, 0.19);
  for (const z of [-9.6, -6.2]) piling(b, cx + wfW / 2 + 0.18, z, QY + 0.55, 0.19);

  // 2-story brick & steel industrial cannery
  const w = 9.2, d = 5.0, H = 5.6, brick = 0x8f4334, steel = 0x3b4854, trim = 0xdcd4c0;
  b.push().move(cx, QY, cz);
  b.with(SURF.STONE, () => b.box(0, -0.2, 0, w + 0.28, 0.55, d + 0.28, C.stoneB, { noBottom: true }));
  b.with(SURF.BRICK, () => b.box(0, 0.35, 0, w, H - 0.35, d, brick, { noBottom: true }), 1.3);
  for (const x of [-w / 2, -w / 6, w / 6, w / 2]) for (const sz of [-1, 1]) b.box(x, 0.35, sz * d / 2, 0.26, H - 0.35, 0.2, steel, { noBottom: true });
  b.box(0, H - 0.14, 0, w + 0.2, 0.18, d + 0.2, steel);
  // wide industrial factory windows
  for (const x of [-3.0, 0, 3.0]) {
    win(b, x, 3.85, d / 2, 1.8, 1.55, { trim: steel });
    win(b, x, 1.65, d / 2, 1.5, 1.3, { trim: steel });
  }
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => { win(b, 0, 3.85, 0, 2.2, 1.5, { trim: steel }); win(b, 0, 1.65, 0, 1.8, 1.25, { trim: steel }); });
  // 3-bay sawtooth industrial roof with glazed skylight faces oriented toward the harbour (+X)
  for (let i = 0; i < 3; i++) {
    const x0 = -w / 2 + i * (w / 3), x1 = x0 + w / 3, xm = x0 + (w / 3) * 0.74, rTop = H + 1.65;
    b.surf(SURF.METAL);
    b.quad([x0, H, -d / 2 - 0.15], [x0, H, d / 2 + 0.15], [xm, rTop, d / 2 + 0.15], [xm, rTop, -d / 2 - 0.15], 0x5c6c78);
    b.surf(0);
    b.layer('window').quad([xm, rTop - 0.08, d / 2 - 0.12], [xm, rTop - 0.08, -d / 2 + 0.12], [x1, H + 0.12, -d / 2 + 0.12], [x1, H + 0.12, d / 2 - 0.12], 0xffffff).layer('main');
    for (const sz of [-1, 1]) b.tri([x0, H, sz * d / 2], [x1, H, sz * d / 2], [xm, rTop, sz * d / 2], brick);
  }
  // 4-story steel-and-brick cold-storage silo tower rising on east corner of the Cannery
  b.with(SURF.BRICK, () => b.box(3.3, 0.35, -0.4, 2.8, 10.2, 2.8, shade(brick, 0.85), { noBottom: true }), 1.3);
  b.with(SURF.METAL, () => {
    b.box(3.3, 10.55, -0.4, 3.0, 0.25, 3.0, steel);
    b.cyl(3.3, 10.8, -0.4, 1.1, 0.95, 1.6, 0x62727e, 8);
  }, 0.8);
  win(b, 3.3, 8.6, 1.0, 1.3, 1.2, { trim: steel });
  win(b, 3.3, 6.4, 1.0, 1.3, 1.2, { trim: steel });
  // tall brick industrial chimney stack + smoke puff
  b.with(SURF.BRICK, () => {
    b.box(-3.6, 0.35, -1.6, 1.35, H + 1.4, 1.35, shade(brick, 0.88), { noBottom: true });
    b.cyl(-3.6, H + 1.75, -1.6, 0.64, 0.44, 5.2, shade(brick, 0.92), 8);
  }, 1.2);
  b.cyl(-3.6, H + 6.75, -1.6, 0.54, 0.54, 0.22, trim, 8);
  ctx.smoke.push(wp(b, -3.6, H + 7.25, -1.6));
  // overhead enclosed steel conveyor bridge connecting Cannery to Warehouse Row (z = -4.2)
  b.with(SURF.METAL, () => b.box(0.5, 3.35, d / 2 + 0.85, 1.8, 1.45, 1.8, 0x5c6872));
  neonSign(b, ctx, 'SALTWHISTLE CANNERY', -0.2, 5.2, d / 2 + 0.16, 6.2, 0.72, { glow: '#ff6c48', accent: '#ffd268' });
  // exterior work floodlamp
  const fw = wp(b, 0, 5.2, d / 2 + 0.4);
  bg.layer('glow').box(fw.x, fw.y, fw.z, 0.52, 0.18, 0.06, 0xfff0c4).layer('main');
  ctx.floodLights.push({ x: +fw.x.toFixed(2), y: +fw.y.toFixed(2), z: +(fw.z + 1.4).toFixed(2), color: 0xffdfaa, range: 12, power: 0.85 });
  b.pop();
}

// Stage 4: Grand 3-story Maritime Exchange / Seamen's Hall with clock cupola spire on West Terrace (-12, T2, 48.2).
function seamensHall(b, bg, ctx) {
  const w = 8.4, d = 6.6, H = 9.0, stone = 0xd8ceb8, brick = 0x9c463c, navy = 0x2b455e, trim = C.white;
  b.push().move(-12, T2, 48.2).rotY(HP);
  b.with(SURF.STONE, () => {
    b.box(0, -3.2, 0, w + 0.35, 3.5, d + 0.35, C.stoneB, { noBottom: true });
    b.box(0, 0.3, 0, w, 2.9, d, stone, { noBottom: true });
  });
  b.with(SURF.BRICK, () => b.box(0, 3.2, 0, w - 0.08, H - 3.2, d - 0.08, brick, { noBottom: true }), 1.3);
  b.box(0, 3.16, 0, w + 0.2, 0.2, d + 0.2, trim);
  b.box(0, 6.1, 0, w + 0.16, 0.16, d + 0.16, trim);
  b.box(0, H - 0.14, 0, w + 0.26, 0.22, d + 0.26, trim);
  // grand portico + columns
  b.with(SURF.MASON, () => b.box(0, 0, d / 2 + 0.85, 3.4, 0.32, 1.7, C.cap, { noBottom: true }));
  for (const s of [-1.25, 1.25]) b.cyl(s, 0.32, d / 2 + 1.45, 0.16, 0.14, 2.75, trim, 8);
  b.push().move(0, 3.08, d / 2 + 0.85); gable(b, 3.5, 0.95, 1.75, navy, 0.15, 2, trim, trim); b.pop();
  door(b, 0, 0.32, d / 2, { col: navy, trim, w: 1.2, lamp: false });
  // 3 stories of front & side windows
  for (const s of [-1, 1]) {
    win(b, s * 2.7, 1.75, d / 2, 1.05, 1.45, { trim, shut: navy });
    win(b, s * 2.7, 4.65, d / 2, 1.05, 1.45, { trim, shut: navy });
    win(b, s * 2.7, 7.55, d / 2, 1.0, 1.35, { trim, shut: navy });
  }
  win(b, 0, 4.65, d / 2, 1.15, 1.45, { trim });
  win(b, 0, 7.55, d / 2, 1.15, 1.35, { trim });
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => {
    for (const x of [-1.5, 1.5]) {
      win(b, x, 1.75, 0, 0.95, 1.35, { trim });
      win(b, x, 4.65, 0, 0.95, 1.35, { trim, shut: navy });
      win(b, x, 7.55, 0, 0.95, 1.25, { trim, shut: navy });
    }
  });
  // slate gable roof + tall octagonal clock-bell cupola spire
  b.push().move(0, H, 0).rotY(HP); gable(b, d, 2.75, w, 0x3b4d5e, 0.4, 5, brick, trim, SURF.BRICK, SURF.SLATE); b.pop();
  b.cyl(0, H + 2.4, 0, 1.25, 1.25, 0.7, trim, 8);
  b.layer('window').cyl(0, H + 3.1, 0, 1.05, 1.05, 1.2, 0xffffff, 8).layer('main');
  for (let i = 0; i < 8; i++) { const a = i * PI / 4; b.box(Math.cos(a) * 1.08, H + 3.1, Math.sin(a) * 1.08, 0.08, 1.2, 0.08, trim); }
  b.cyl(0, H + 4.3, 0, 1.28, 0, 1.55, navy, 8);
  b.sphere(0, H + 5.95, 0, 0.18, C.brass, 5);
  neonSign(b, ctx, 'MARITIME EXCHANGE', 0, 3.68, d / 2 + 0.15, 5.6, 0.72, { glow: '#ffe278', accent: '#62e0ff' });
  // warm portico globe lamps
  for (const s of [-1.25, 1.25]) {
    const gp = wp(b, s, 2.7, d / 2 + 1.58);
    bg.layer('glow').sphere(gp.x, gp.y, gp.z, 0.13, 0xffe096, 5).layer('main');
  }
  const lp = wp(b, 0, 2.8, d / 2 + 2.4);
  ctx.floodLights.push({ x: +lp.x.toFixed(2), y: +lp.y.toFixed(2), z: +lp.z.toFixed(2), color: 0xffd28c, range: 11, power: 0.85 });
  b.pop();
}

// Stage 4: Maritime Radio Mast atop Harbour Office spire with blinking red beacon.
function radioMast(b, ctx) {
  const x = 33.5, z = 3.5, y0 = QY + 15.6;
  b.surf(SURF.METAL);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.beam([x + sx * 0.34, y0, z + sz * 0.34], [x + sx * 0.08, y0 + 5.2, z + sz * 0.08], 0.032, 0xc8d2da, 4);
  for (let i = 1; i <= 5; i++) {
    const yy = y0 + i * 0.88, r = lerp(0.34, 0.08, i / 5.2);
    b.box(x, yy, z, r * 2.1, 0.04, r * 2.1, 0xd8402e);
  }
  b.box(x, y0 + 4.1, z, 2.1, 0.045, 0.045, 0xdfe6ec);
  b.box(x, y0 + 4.65, z, 0.045, 0.045, 1.5, 0xdfe6ec);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.beam([x + sx * 0.14, y0 + 3.6, z + sz * 0.14], [x + sx * 2.2, QY + 12.6, z + sz * 2.2], 0.014, C.iron, 3);
  b.surf(0);
  ctx.radioTop = new THREE.Vector3(x, y0 + 5.35, z);
}

// Stage 3: Glowing neon signs mounted on all core shops & Power House.
function neonUpgradesStage3(b, ctx) {
  // Fish Market electric-cyan neon mounted cleanly over the original wooden sign board
  b.push().move(22.5, QY, 2);
  neonSign(b, ctx, 'FISH MARKET', 0, 4.66, 4.36, 5.85, 1.4, { glow: '#5ef2ff', accent: '#ffe078', sub: 'FRESH COASTAL CATCH' });
  b.pop();
  // The Rusty Anchor warm amber-coral neon above the pergola
  b.push().move(2, QY, 22.5).rotY(HP);
  neonSign(b, ctx, 'THE RUSTY ANCHOR', 2.2, 4.2, 4.55, 4.6, 0.85, { glow: '#ff9e44', accent: '#ff5e5e', sub: 'TAVERN & INN' });
  b.pop();
  // Tackle Shop emerald-mint neon
  b.push().move(2, QY, 45.5).rotY(HP);
  neonSign(b, ctx, 'TACKLE SHOP', 0, 3.92, 4.26, 5.4, 0.86, { glow: '#58ff9a', accent: '#62e2ff' });
  b.pop();
  // Shipyard industrial golden-yellow neon
  b.push().move(50, QY, 2);
  neonSign(b, ctx, 'SHIPYARD', 0, 4.7, 5.22, 4.8, 0.86, { glow: '#ffe258', accent: '#58d4ff' });
  b.pop();
  // Harbour Office warm ivory-gold backlit architectural neon
  b.push().move(33.5, QY, 3.5);
  neonSign(b, ctx, 'HARBOUR OFFICE', 0, 4.05, 2.48, 4.3, 0.72, { glow: '#fff0b2', accent: '#78c8ff' });
  b.pop();
  // Saltwhistle Power electric-blue neon
  b.push().move(49.2, T2, -11.8);
  neonSign(b, ctx, 'SALTWHISTLE POWER', 0.4, 4.05, 3.0, 5.0, 0.72, { glow: '#6ad8ff', accent: '#ffe268' });
  b.pop();
}

// Stage 3: North Ridge Promenade — Bandstand Park, 2 tall hillside villas & hilltop street lamps.
function northRidgeStage3(b, bg, ctx) {
  // 1) Octagonal Bandstand Gazebo & Park at (-3.5, T2, -12.0) between Chapel & Sushi Bar
  b.push().move(-3.5, T2, -12.0);
  b.with(SURF.MASON, () => {
    b.cyl(0, -0.2, 0, 2.65, 2.65, 0.52, C.cap, 8, { noBottom: true, topColor: 0xd6ccb6 });
    b.cyl(0, 0.32, 0, 2.35, 2.35, 0.2, C.stoneC, 8, { noBottom: true });
  });
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4, px = Math.cos(a) * 2.08, pz = Math.sin(a) * 2.08;
    b.box(px, 0.52, pz, 0.14, 2.55, 0.14, C.white, { noBottom: true });
    if (i !== 2) { // open entrance toward +Z
      const a2 = (i + 1) * PI / 4;
      b.beam([px, 1.35, pz], [Math.cos(a2) * 2.08, 1.35, Math.sin(a2) * 2.08], 0.05, C.white, 3);
    }
  }
  b.with(SURF.SLATE, () => b.cyl(0, 3.05, 0, 2.6, 0, 1.65, 0x2f536e, 8), 1.2);
  b.sphere(0, 4.78, 0, 0.16, C.brass, 5);
  const gp = wp(b, 0, 2.9, 0);
  bg.layer('glow').sphere(gp.x, gp.y, gp.z, 0.18, 0xffe094, 5).layer('main');
  ctx.extraLights.push({ x: +gp.x.toFixed(2), y: +gp.y.toFixed(2), z: +gp.z.toFixed(2), color: 0xffd284, range: 11, power: 0.85 });
  planter(b, -2.6, 0, 2.6, 1); planter(b, 2.6, 0, 2.6, 4);
  b.pop();

  // 2) Two tall 3-story Nordic Villas rising on the Northern Ridge
  townhouse(b, ctx, { x: -22, y: terrainH(-22, -9.5) + 0.85, z: -9.5, rot: HP, w: 6.2, d: 5.4, floors: 3, fh: 2.55, wall: 0xd9b984, roof: 0x3b4d5e, door: 0x2f6f4a, shut: 0x2f6f4a, boxes: true, seed: 19, gable: 'side', rh: 2.5 });
  townhouse(b, ctx, { x: 17, y: terrainH(17, -21) + 0.85, z: -21, w: 6.2, d: 5.4, floors: 3, fh: 2.55, wall: 0x629ec0, roof: 0x8c3a30, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 23, gable: 'front', rh: 2.7 });

  // 3) Warm hilltop street lamps lining the northern hill path toward the Windmill
  for (const [lx, lz] of [[-13.5, -7.8], [-18.2, -14.5], [-23.5, -22.2], [-8.5, -18.5], [1.5, -18.2]]) {
    lampPost(b, ctx, lx, terrainH(lx, lz), lz, 3.0);
  }
}

// Stage 3: Main Pier Upgrade — overhead galvanized light gantries, shore power cabinets, pier-head weighing kiosk.
function pierUpgrade3(b, bg, ctx) {
  const { x0, x1, hx0, hz0 } = PIER, xc = (x0 + x1) / 2;
  // 4 tall steel overhead light gantries spanning the Main Pier (3.5m high clearance)
  b.surf(SURF.METAL);
  for (const z of [22, 34, 46, 56]) {
    for (const x of [x0 + 0.18, x1 - 0.18]) b.box(x, QY, z, 0.14, 3.65, 0.14, 0x4b5864, { noBottom: true });
    b.box(xc, QY + 3.6, z, x1 - x0 - 0.1, 0.16, 0.16, 0x35404a);
    for (const dx of [-1.05, 1.05]) {
      b.cyl(xc + dx, QY + 3.42, z, 0.22, 0.08, 0.16, 0x243442, 6);
      bg.layer('glow').sphere(xc + dx, QY + 3.36, z, 0.1, 0xffe8a8, 4).layer('main');
    }
    ctx.extraLights.push({ x: +xc.toFixed(2), y: +(QY + 3.3).toFixed(2), z, color: 0xffd896, range: 11, power: 0.78 });
  }
  // electric shore-power pedestals along the east berth
  for (const z of [47, 53, 59]) {
    b.box(x1 - 0.36, QY, z, 0.32, 0.92, 0.28, 0x34506b, { noBottom: true });
    bg.layer('glow').box(x1 - 0.36, QY + 0.72, z, 0.18, 0.12, 0.3, 0x6effa8).layer('main');
  }
  b.surf(0);
  // Pier Head Covered Weighing & Ice Kiosk on the widened west head (clear of Tobias at 36.2, 65.3)
  b.push().move(hx0 + 1.5, QY, hz0 + 4.4);
  for (const sx of [-1.1, 1.1]) for (const sz of [-0.95, 0.95]) b.box(sx, 0, sz, 0.12, 2.55, 0.12, C.white, { noBottom: true });
  b.with(SURF.PLANK_H, () => b.box(0, 0, -0.45, 2.1, 0.88, 0.82, 0x2f5f8a, { noBottom: true }));
  b.box(0, 0.88, -0.45, 2.24, 0.08, 0.94, C.white);
  b.box(0, 0.96, -0.45, 1.85, 0.14, 0.68, C.ice);
  b.push().move(0, 2.55, 0); gable(b, 2.5, 0.75, 2.2, 0x2f6f8f, 0.2, 2, C.white, C.white); b.pop();
  bg.layer('glow').sphere(hx0 + 1.5, QY + 2.42, hz0 + 4.4, 0.11, 0xffe4a0, 4).layer('main');
  b.pop();
}

// Stage 4: Towering 5-Story Grand Saltwhistle Hotel on the Northern Ridge (-11, 7.6, -24.0)!
function grandHotel(b, bg, ctx) {
  const x = -11, y0 = 7.6, z = -24.0;
  const w = 12.2, d = 7.6, fl = 5, fh = 2.65, H = 0.6 + fl * fh;
  const stone = 0xd8ceb8, cream = 0xf3ead4, terra = 0xc96b4b, copper = 0x3b7a72, navy = 0x243b4f, trim = C.white;
  b.push().move(x, y0, z);
  // deep stepped stone foundation terrace gripping the hill slope securely
  b.with(SURF.STONE, () => {
    b.box(0, -5.8, 0, w + 1.4, 6.4, d + 1.8, C.stoneB, { noBottom: true, topColor: C.cap });
    b.box(0, 0.6, 0, w + 0.3, 2.75, d + 0.3, stone, { noBottom: true });
  });
  // upper 4 hotel stories (cream plaster + terracotta corner quoins + trim bands)
  b.with(SURF.PLASTER, () => b.box(0, 3.35, 0, w, H - 3.35, d, cream, { noBottom: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 3.35, sz * d / 2, 0.55, H - 3.35, 0.55, terra, { noBottom: true });
  for (let f = 1; f < fl; f++) b.box(0, 0.6 + f * fh, 0, w + 0.24, 0.18, d + 0.24, trim);
  b.box(0, H - 0.14, 0, w + 0.34, 0.26, d + 0.34, trim);
  // grand arched hotel entrance portico + red awning
  b.with(SURF.MASON, () => b.box(0, 0.2, d / 2 + 1.0, 4.2, 0.45, 2.0, C.cap, { noBottom: true }));
  for (const s of [-1.65, 1.65]) b.cyl(s, 0.65, d / 2 + 1.75, 0.18, 0.15, 2.75, trim, 8);
  awning(b, -1.9, 1.9, 3.45, d / 2 + 0.1, 2.85, d / 2 + 2.05, 0xb53c34, cream, 0.64);
  door(b, 0, 0.65, d / 2 + 0.1, { col: 0x7a2f2a, trim, w: 1.5, lamp: false });
  // 5 floors × 5 columns of lit hotel windows + wrought-iron Juliet balconies
  for (let f = 0; f < fl; f++) {
    const wy = 0.6 + f * fh + fh * 0.55;
    for (let i = 0; i < 5; i++) {
      if (f === 0 && i === 2) continue;
      const wx = (i - 2) * 2.25;
      win(b, wx, wy, d / 2 + 0.1, 1.08, 1.48, { trim, shut: f > 0 ? navy : null, seed: f * 7 + i });
      if (f >= 1 && (i === 1 || i === 2 || i === 3)) {
        b.box(wx, wy - 0.84, d / 2 + 0.42, 1.45, 0.08, 0.55, C.iron);
        b.box(wx, wy - 0.35, d / 2 + 0.66, 1.45, 0.06, 0.06, C.iron);
        for (const bx of [-0.66, -0.22, 0.22, 0.66]) b.box(wx + bx, wy - 0.8, d / 2 + 0.66, 0.04, 0.46, 0.04, C.iron);
      }
    }
  }
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => {
    for (let f = 1; f < fl; f++) for (const sx of [-1.8, 1.8]) win(b, sx, 0.6 + f * fh + fh * 0.55, 0, 1.0, 1.38, { trim, shut: navy });
  });
  // copper-patina mansard roof + dormer windows + central penthouse pavilion
  b.with(SURF.METAL, () => b.box(0, H, 0, w + 0.15, 2.35, d + 0.15, copper, { top: 0.78 }), 0.9);
  b.box(0, H + 2.35, 0, w * 0.78, 0.22, d * 0.78, trim);
  for (const dx of [-3.4, 0, 3.4]) dormer(b, dx, H + 0.15, d / 2 - 0.25, copper, cream, trim, SURF.PLASTER);
  // towering rooftop neon marquee: GRAND HOTEL
  for (const sx of [-3.2, 3.2]) b.box(sx, H + 2.45, 1.4, 0.16, 2.1, 0.16, C.iron);
  neonSign(b, ctx, 'GRAND HOTEL', 0, H + 3.65, 1.65, 7.6, 1.35, { glow: '#ffd66b', accent: '#ff7d6b', sub: 'SALTWHISTLE BAY' });
  // courtyard lantern globes + night point lights
  for (const s of [-2.4, 2.4]) {
    const lp = wp(b, s, 3.1, d / 2 + 2.1);
    bg.layer('glow').sphere(lp.x, lp.y, lp.z, 0.16, 0xffe49e, 5).layer('main');
  }
  const hl = wp(b, 0, 4.5, d / 2 + 3.0);
  ctx.floodLights.push({ x: +hl.x.toFixed(2), y: +hl.y.toFixed(2), z: +hl.z.toFixed(2), color: 0xffd68e, range: 18, power: 1.0 });
  b.pop();
}

// Stage 4: Main Pier & Jetty Upgrade — Pier 1 Neon Gatehouse, Heavy Davit Hoist, J1/J2 shelters & runway guide beacons.
function pierUpgrade4(b, bg, ctx) {
  const { x0, x1, z1, hx0, hz0 } = PIER;
  // 1) Illuminated Pier 1 Control Gatehouse on widened pier head (34.8, QY, 58.6)
  b.push().move(hx0 + 1.5, QY, hz0 + 1.5);
  b.with(SURF.METAL, () => b.box(0, 0, 0, 2.3, 2.7, 2.1, 0x26445e, { noBottom: true }), 0.8);
  b.layer('window');
  b.quad([-0.9, 1.15, 1.07], [0.9, 1.15, 1.07], [0.9, 2.3, 1.07], [-0.9, 2.3, 1.07], 0xffffff);
  b.quad([1.17, 1.15, -0.8], [1.17, 1.15, 0.8], [1.17, 2.3, 0.8], [1.17, 2.3, -0.8], 0xffffff);
  b.layer('main');
  b.box(0, 2.7, 0, 2.7, 0.22, 2.5, C.white);
  neonSign(b, ctx, 'PIER 1', 0, 3.35, 1.05, 2.2, 0.56, { glow: '#6effa8', accent: '#62e0ff' });
  b.pop();

  // 2) Heavy-Duty Trophy Catch Davit Hoist Crane at pier head west corner (hx0 + 0.9, QY, z1 - 2.6)
  b.push().move(hx0 + 0.9, QY, z1 - 2.6).rotY(-0.55);
  b.with(SURF.METAL, () => {
    b.cyl(0, 0, 0, 0.34, 0.26, 0.45, C.iron, 8);
    b.cyl(0, 0.45, 0, 0.16, 0.14, 3.6, 0xe0a83a, 8);
    b.beam([0, 3.9, 0], [0, 4.9, 2.2], 0.12, 0xe0a83a, 5);
    b.beam([0, 2.4, 0], [0, 4.5, 1.4], 0.06, 0x34506b, 4);
  });
  b.beam([0, 4.85, 2.15], [0, 2.55, 2.15], 0.025, C.iron, 3);
  b.cyl(0, 2.35, 2.15, 0.22, 0.22, 0.14, C.brass, 8);
  b.pop();

  // 3) Covered timber passenger/angler canopies over J1 and J2 (full 2.6m overhead clearance)
  const canopy = (x, y, z, ry) => {
    b.push().move(x, y, z).rotY(ry);
    for (const sx of [-0.98, 0.98]) for (const sz of [-1.45, 1.45]) b.box(sx, 0, sz, 0.09, 2.55, 0.09, C.white, { noBottom: true });
    b.push().move(0, 2.55, 0); gable(b, 2.2, 0.65, 3.2, 0x2f5f8a, 0.18, 2, C.white, C.white); b.pop();
    const gp = wp(b, 0, 2.45, 0);
    bg.layer('glow').sphere(gp.x, gp.y, gp.z, 0.1, 0xffe4a0, 4).layer('main');
    b.pop();
  };
  canopy(19.5, J1.y, J1.z, HP);
  canopy(J2.x, J2.y, 19.5, 0);

  // 4) Synchronized Runway Approach Beacons lining the Main Pier pilings at night
  bg.layer('glow');
  for (let z = 19; z <= 63; z += 4) {
    bg.sphere(x1 + 0.3, QY + 0.88, z, 0.11, z % 8 === 3 ? 0x62ff9e : 0xffdf7a, 4);
    bg.sphere(x0 - 0.12, QY + 0.78, z, 0.09, 0x62d8ff, 4);
  }
  bg.layer('main');
}

// Stage 5: Saltwhistle Coastal Observatory on the western summit (-36, 8.6, -18.0) + Hilltop Manor (-24, 8.2, -36.0).
function observatory(b, bg, ctx) {
  const x = -36, y0 = 8.6, z = -18.0;
  b.push().move(x, y0, z).rotY(0.75);
  // stepped stone podium gripping the hill crest
  b.with(SURF.STONE, () => b.cyl(0, -5.0, 0, 5.2, 4.8, 5.5, C.stoneA, 12, { noBottom: true, topColor: C.cap }));
  // cylindrical white dressed-stone rotunda
  b.with(SURF.PLASTER, () => b.cyl(0, 0.5, 0, 3.7, 3.55, 6.2, 0xf4efe2, 12, { noBottom: true }));
  b.cyl(0, 3.5, 0, 3.82, 3.82, 0.22, 0xd8ceb8, 12);
  b.cyl(0, 6.7, 0, 3.92, 3.92, 0.28, 0x3b4d5e, 12);
  // arched windows around the upper gallery
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3;
    b.push().rotY(a).move(0, 0, 3.6);
    win(b, 0, 4.9, 0, 0.9, 1.4, { trim: 0x3b4d5e });
    b.pop();
  }
  door(b, 0, 0.5, 3.62, { col: 0x26445e, trim: C.white, w: 1.2, porch: 0x3b7a72, ctx });
  // gleaming copper-bronze hemispherical observatory dome + glowing slit + brass telescope barrel
  b.with(SURF.METAL, () => b.sphere(0, 6.9, 0, 3.55, 0x45857c, 12, 3.4, 3.55, { rings: 6, botColor: 0x2e5e58 }));
  b.box(0, 8.2, 2.35, 0.9, 2.4, 1.5, 0x1e2b34);
  const sp = wp(b, 0, 8.5, 3.15);
  bg.layer('glow').sphere(sp.x, sp.y, sp.z, 0.36, 0x9eeeff, 6).layer('main');
  b.beam([0, 8.4, 2.2], [0, 10.6, 5.1], 0.24, C.brass, 8, 0.18);
  neonSign(b, ctx, 'OBSERVATORY', 0, 3.95, 3.85, 4.2, 0.68, { glow: '#8cf0ff', accent: '#ffe078' });
  const ol = wp(b, 0, 8.8, 3.6);
  ctx.extraLights.push({ x: +ol.x.toFixed(2), y: +ol.y.toFixed(2), z: +ol.z.toFixed(2), color: 0x9ceeff, range: 16, power: 0.95 });
  b.pop();

  // Grand 4-story Hilltop Manor on the open NE ridge (-4, -36.0), framing the Grand Hotel cleanly
  townhouse(b, ctx, { x: -4, y: terrainH(-4, -36) + 0.65, z: -36.0, rot: -0.22, w: 8.6, d: 6.4, floors: 4, fh: 2.55, wall: 0xb5483a, roof: 0x3b4d5e, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 31, gable: 'side', rh: 2.9 });
}

// Stage 5: Grand Harbour Welcome Arch (with glowing gold neon) + Breakwater Mole Lookout Gazebo.
function harborArch(b, bg, ctx) {
  const x0 = PIER.x0 + 0.24, x1 = PIER.x1 - 0.24, xc = (x0 + x1) / 2, z = 14.8, top = QY + 3.6;
  const navy = 0x26445e, gold = 0xe8b84a;
  for (const x of [x0, x1]) {
    b.with(SURF.MASON, () => b.box(x, QY, z, 0.44, 0.65, 0.44, C.cap, { noBottom: true }));
    b.with(SURF.WOOD, () => b.box(x, QY + 0.65, z, 0.26, 3.15, 0.26, C.white, { noBottom: true }));
    b.box(x, top + 0.15, z, 0.38, 0.14, 0.38, gold);
  }
  b.box(xc, top, z, x1 - x0 + 0.4, 0.22, 0.28, navy);
  b.box(xc, top + 0.22, z, x1 - x0 + 0.1, 0.85, 0.18, navy);
  b.box(xc, top + 1.07, z, x1 - x0 + 0.5, 0.14, 0.26, gold);
  neonSign(b, ctx, 'SALTWHISTLE HARBOUR', xc, top + 0.65, z + 0.12, 3.85, 0.72, { glow: '#ffdf6b', accent: '#62e2ff' });
  for (let i = 0; i < 7; i++) {
    const bx = lerp(x0 + 0.25, x1 - 0.25, i / 6);
    bg.layer('glow').sphere(bx, top - 0.06, z + 0.12, 0.085, i % 2 ? 0xffdf88 : 0xffb854, 4).layer('main');
  }
  // glowing festive lantern columns on the Stage 3 pier gantries
  bg.layer('glow');
  for (const gz of [22, 34, 46, 56]) {
    for (const dx of [-1.7, 0, 1.7]) bg.sphere(xc + dx, QY + 3.76, gz, 0.1, dx === 0 ? 0xffdf6b : 0xff7ea8, 4);
  }
  bg.layer('main');
}

// ---------------------------------------------------------------------------
// Player-owned Business: Saltwhistle Sushi (Upper Terrace at 9.5, T2, -12.0)
// 4 live-swappable visual tiers: 0 = Vacant Lot For Sale, 1 = Nori Counter,
// 2 = 2-Story Omakase Hall, 3 = 3-Story Grand Sushi Pavilion!
// ---------------------------------------------------------------------------
const SUSHI_AT = { x: 9.5, y: T2, z: -12.0 };
const sushiDepth = tier => tier === 3 ? 6.2 : tier === 2 ? 5.8 : 5.2;
const stools = [-2, -1.13, -2.87];
const stoolZ = tier => sushiDepth(tier) / 2 + 1.56;
function chochinLantern(b, bg, x, y, z, col = 0xff4c58) {
  b.cyl(x, y + 0.26, z, 0.04, 0.04, 0.16, C.iron, 5);
  b.cyl(x, y + 0.21, z, 0.12, 0.12, 0.05, 0x1a1e24, 6);
  b.cyl(x, y - 0.24, z, 0.1, 0.1, 0.05, 0x1a1e24, 6);
  b.sphere(x, y, z, 0.17, shade(col, 0.85), 6, 0.23, 0.17, { rings: 3 });
  bg.layer('glow').sphere(x, y, z, 0.185, col, 6, 0.235, 0.185, { rings: 3 }).layer('main');
}
function pagodaRoof(b, w, d, h, y, col = 0x26323e, trim = 0xc83a48) {
  const hw = w / 2 + 0.55, hd = d / 2 + 0.55;
  b.with(SURF.SLATE, () => {
    b.box(0, y, 0, hw * 2, 0.18, hd * 2, col);
    b.box(0, y + 0.18, 0, hw * 1.85, h, hd * 1.85, col, { top: 0.42 });
  }, 1.2);
  b.box(0, y - 0.04, hd - 0.06, hw * 2.04, 0.12, 0.12, trim);
  b.box(0, y + 0.18 + h, 0, hw * 0.82, 0.14, hd * 0.82, 0xe8b84a);
}
function buildSushiLot(b, ctx) {
  b.push().move(SUSHI_AT.x, SUSHI_AT.y, SUSHI_AT.z);
  b.with(SURF.STONE, () => b.box(0, -1.2, 0, 7.2, 1.42, 6.2, C.stoneA, { noBottom: true, topColor: 0x9b9484 }));
  for (const sx of [-3.3, -1.1, 1.1, 3.3]) b.box(sx, 0.22, 2.9, 0.1, 0.85, 0.1, C.woodB);
  b.box(0, 0.92, 2.9, 6.7, 0.08, 0.08, C.woodA);
  // wooden "FOR SALE" real-estate post sign facing the plaza
  b.box(0, 0.22, 2.55, 0.14, 2.1, 0.14, C.dark);
  shopSign(b, ctx, 'FOR SALE · WATERFRONT LOT', 0, 2.05, 2.66, 3.6, 0.72, { bg: 0x7a2f2a, ink: 0xffe6a8 });
  b.pop();
}
function buildSushiTier(tier, b, bg, ctx) {
  const w = tier === 3 ? 7.6 : tier === 2 ? 7.2 : 6.6;
  const d = sushiDepth(tier);
  const cedar = 0xb57c4c, plaster = 0xf4ece0, darkW = 0x2b2420, crimson = 0xc83846, slate = 0x25323e;
  const H1 = 3.25, H2 = 2.95, H3 = 2.85;
  b.push().move(SUSHI_AT.x, SUSHI_AT.y, SUSHI_AT.z);
  b.with(SURF.STONE, () => b.box(0, -3.0, 0, w + 0.5, 3.3, d + 0.5, C.stoneB, { noBottom: true, topColor: C.cap }));
  // Ground floor: warm cedar + shoji screen windows + crimson noren doorway
  b.with(SURF.PLANK_H, () => b.box(0, 0.3, 0, w, H1 - 0.3, d, cedar, { noBottom: true }), 1.3);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.3, sz * d / 2, 0.26, H1 - 0.3, 0.26, darkW, { noBottom: true });
  // wide shoji windows on front & sides
  for (const sx of [-2.05, 2.05]) {
    win(b, sx, 1.85, d / 2, 1.55, 1.55, { trim: darkW });
  }
  door(b, 0, 0.3, d / 2, { col: darkW, trim: cedar, w: 1.25, lamp: false });
  // crimson noren split-curtains over the entrance
  for (let i = -1; i <= 1; i++) b.box(i * 0.48, 2.05, d / 2 + 0.22, 0.42, 0.68, 0.04, crimson);
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => { win(b, 0, 1.85, 0, 1.8, 1.45, { trim: darkW }); });
  // outdoor cedar sushi bar counter + 3 stools on the terrace front
  b.with(SURF.WOOD, () => {
    b.box(-2.0, 0.25, d / 2 + 0.85, 2.2, 0.95, 0.55, cedar, { noBottom: true });
    b.box(-2.0, 1.2, d / 2 + 0.85, 2.35, 0.08, 0.68, 0xe8d0a8);
  });
  for (const x of stools) b.cyl(x, 0.25, stoolZ(tier), 0.18, 0.2, 0.58, darkW, 6, { topColor: crimson });
  // bamboo & cherry-blossom planters flanking the doorway
  planter(b, 2.55, 0.25, d / 2 + 0.9, 2, darkW);
  if (tier >= 2) roundTree(b, 3.85, 0.25, d / 2 + 0.75, 0.72, 2); // blooming sakura tree!

  // Tier 1 roof + glowing sakura neon + red chochin paper lanterns
  if (tier === 1) {
    pagodaRoof(b, w, d, 1.65, H1, slate, crimson);
    neonSign(b, ctx, 'SALTWHISTLE SUSHI', 0, H1 + 1.45, d / 2 + 0.18, 4.8, 0.82, { glow: '#ff6e9c', accent: '#ffe078', sub: 'NORI COUNTER' });
  } else {
    // Ground-floor flared eaves + 2nd floor Omakase Hall with crimson balcony
    pagodaRoof(b, w + 0.4, d + 0.4, 0.55, H1 - 0.15, slate, crimson);
    b.with(SURF.PLASTER, () => b.box(0, H1 + 0.35, 0, w - 0.4, H2, d - 0.4, plaster, { noBottom: true }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * (w - 0.4) / 2, H1 + 0.35, sz * (d - 0.4) / 2, 0.24, H2, 0.24, darkW, { noBottom: true });
    // crimson balcony railing across front of floor 2
    b.box(0, H1 + 0.4, d / 2 + 0.28, w + 0.1, 0.12, 0.8, darkW);
    b.box(0, H1 + 1.15, d / 2 + 0.62, w + 0.1, 0.08, 0.08, crimson);
    for (let rx = -w / 2; rx <= w / 2 + 0.01; rx += 1.2) b.box(rx, H1 + 0.48, d / 2 + 0.62, 0.08, 0.7, 0.08, crimson);
    for (const wx of [-2.1, 0, 2.1]) win(b, wx, H1 + 1.85, (d - 0.4) / 2, 1.25, 1.45, { trim: darkW });
    for (const sg of [-1, 1]) side(b, sg, (w - 0.4) / 2, () => { win(b, 0, H1 + 1.85, 0, 1.8, 1.35, { trim: darkW }); });

    const y2Top = H1 + 0.35 + H2;
    if (tier === 2) {
      pagodaRoof(b, w - 0.2, d - 0.2, 1.8, y2Top, slate, crimson);
      neonSign(b, ctx, 'SALTWHISTLE SUSHI', 0, y2Top + 1.55, d / 2 + 0.05, 5.4, 0.96, { glow: '#ff6e9c', accent: '#ffe078', sub: 'OMAKASE HALL' });
    } else {
      // Tier 3: 3-Story Grand Sushi Pavilion with sweeping 3rd pagoda tier & golden finial spire!
      pagodaRoof(b, w, d, 0.55, y2Top - 0.1, slate, crimson);
      b.with(SURF.PLANK_H, () => b.box(0, y2Top + 0.4, 0, w - 1.4, H3, d - 1.2, 0x3a2a24, { noBottom: true }), 1.2);
      for (const wx of [-1.6, 0, 1.6]) win(b, wx, y2Top + 1.8, (d - 1.2) / 2, 1.15, 1.4, { trim: 0xe8b84a });
      for (const sg of [-1, 1]) side(b, sg, (w - 1.4) / 2, () => { win(b, 0, y2Top + 1.8, 0, 1.6, 1.35, { trim: 0xe8b84a }); });
      const y3Top = y2Top + 0.4 + H3;
      pagodaRoof(b, w - 1.1, d - 0.9, 2.05, y3Top, slate, 0xe8b84a);
      b.cyl(0, y3Top + 2.2, 0, 0.14, 0.06, 1.6, C.brass, 6);
      b.sphere(0, y3Top + 3.85, 0, 0.22, C.brass, 6);
      neonSign(b, ctx, 'SALTWHISTLE SUSHI', 0, y3Top + 1.75, (d - 0.9) / 2 + 0.35, 6.2, 1.15, { glow: '#ff5e98', accent: '#ffe272', sub: '★★★★★ GRAND PAVILION' });
    }
  }
  // swaying red chochin paper lanterns under front eaves (glowing warmly at dusk!)
  for (const lx of [-2.4, -0.95, 0.95, 2.4]) {
    const lp = wp(b, lx, 2.75, d / 2 + 0.48);
    b.pop();
    chochinLantern(b, bg, lp.x, lp.y, lp.z, Math.abs(lx) > 1.5 ? 0xff4f5e : 0xffaa52);
    b.push().move(SUSHI_AT.x, SUSHI_AT.y, SUSHI_AT.z);
  }
  b.pop();
}

// The loading quay, the warehouse and the crane (town stage 3). World coordinates.
function warehouseRow(b, ctx) {
  const { x0, x1, z0, z1 } = ROW, xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
  // the quay: dressed stone down into the water, a coping, and the paving on top
  b.with(SURF.STONE, () => b.box(xc, -3, zc, x1 - x0, QY + 3, z1 - z0, C.stoneA, { noBottom: true }), 0.8);
  b.with(SURF.STONE, () => b.box(xc, QY - 0.02, zc, x1 - x0 + 0.1, 0.06, z1 - z0 + 0.1, 0xb4ab98), 0.8);
  b.box(x1 - 0.25, QY, zc + 2, 0.5, 0.12, z1 - z0 - 4, C.cap); b.box(xc + 1, QY, z1 - 0.25, x1 - x0 - 2, 0.12, 0.5, C.cap);
  for (let z = z0 + 5; z < z1 - 1; z += 3.2) { bollard(b, x1 - 0.45, QY + 0.12, z); tyre(b, x1 + 0.05, QY - 0.7, z + 1.5, HP); }
  for (let x = x0 + 3; x < x1 - 1; x += 3.4) { bollard(b, x, QY + 0.12, z1 - 0.45); tyre(b, x + 1.6, QY - 0.7, z1 + 0.05, 0); }
  for (let z = z0 + 6; z < z1; z += 2.6) b.box(x1 + 0.02, -0.6, z, 0.06, 0.55, 2.4, C.algae);
  ladder(b, x1 + 0.1, -0.5, QY, z1 - 3.3, HP);
  // the warehouse: brick, two big doors on the quay side and a hoist over the loft door
  const w = 10, d = 6.6, H = 5.4, wall = 0xa8563e, trim = C.white, door = 0x2f5f6a;
  b.push().move(64, QY, -0.9);
  b.with(SURF.STONE, () => b.box(0, -3, 0, w + 0.3, 3.3, d + 0.3, C.stoneB, { noBottom: true }));
  b.with(wallSurf(wall, 3), () => b.box(0, 0.3, 0, w, H - 0.3, d, wall, { noBottom: true }), psc(wallSurf(wall, 3)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.3, sz * d / 2, 0.26, H - 0.3, 0.26, 0x8c4632, { noBottom: true });
  b.box(0, H - 0.14, 0, w + 0.16, 0.16, d + 0.16, trim);
  for (const s of [-1, 1]) {
    b.box(s * 2.4, 0.05, d / 2 + 0.01, 3.0, 3.6, 0.04, 0x2a2420);
    b.with(SURF.PLANK_V, () => b.box(s * 2.4 + s * 0.4, 0.15, d / 2 + 0.06, 2.0, 3.4, 0.1, door), 1.4);
    b.beam([s * 2.4 - 0.6, 0.3, d / 2 + 0.13], [s * 2.4 + 1.2, 3.4, d / 2 + 0.13], 0.07, trim, 4);
    b.box(s * 2.4, 3.65, d / 2 + 0.08, 3.3, 0.18, 0.1, trim);
    b.box(s * 2.4, 3.95, d / 2 + 0.05, 3.4, 0.08, 0.2, C.iron);   // the door rail
  }
  b.box(0, 4.0, d / 2 + 0.01, 1.3, 1.25, 0.04, 0x2a2420); b.with(SURF.PLANK_V, () => b.box(-0.35, 4.05, d / 2 + 0.05, 0.6, 1.15, 0.06, door), 1.4);
  b.box(0, H + 1.6, d / 2 - 0.2, 0.16, 0.16, 1.6, C.dark); b.beam([0, H + 1.6, d / 2 + 0.55], [0, 4.3, d / 2 + 0.55], 0.015, C.rope, 3); b.box(0, 4.05, d / 2 + 0.45, 0.32, 0.12, 0.2, C.iron);
  for (const sg of [-1, 1]) side(b, sg, w / 2, () => { for (const x of [-1.6, 1.6]) win(b, x, 3.2, 0, 0.9, 1.1, { trim }); });
  b.push().move(0, H, 0); gable(b, w, 2.4, d, 0x4a5560, 0.4, 5, wall, trim, wallSurf(wall, 3)); b.pop();
  shopSign(b, ctx, 'SALTWHISTLE STORES', 0, 4.95, d / 2 + 0.12, 5.4, 0.55, { bg: 0x2f5f6a });
  b.pop();
  // goods on the quay: timber in, stone in, fish out
  for (let i = 0; i < 4; i++) b.with(SURF.PLANK_H, () => b.box(60.2, QY + i * 0.24, 5.2 + (i % 2) * 0.12, 3.2, 0.22, 1.3, shade(0xc9a66b, 0.9 + (i % 3) * 0.05)), 0.6);
  for (let i = 0; i < 3; i++) b.with(SURF.PLANK_H, () => b.box(60.2, QY + i * 0.24, 7.0, 3.0, 0.22, 1.2, shade(0xb5925a, 0.92 + (i % 2) * 0.06)), 0.6);
  for (let i = 0; i < 7; i++) b.with(SURF.STONE, () => b.box(63.6 + (i % 3) * 0.75, QY + Math.floor(i / 3) * 0.46, 6.2 + (i % 2) * 0.1, 0.68, 0.45, 0.62, shade(0xb8ad96, 0.9 + (i % 3) * 0.05)), 0.8);
  barrel(b, 58.4, QY, 3.6); barrel(b, 59.1, QY, 3.4, 0.3, 0.8, 0x7a5236); barrel(b, 58.7, QY, 4.3, 0.32, 0.86);
  crate(b, 67.4, QY, 4.4, 0.75); crate(b, 67.5, QY + 0.6, 4.4, 0.6, 0xe0a83a); crate(b, 66.6, QY, 4.8, 0.6, 0x9a7450);
  fishCrate(b, 62.4, QY, 11.6, 0); fishCrate(b, 63.2, QY, 11.6, 1); fishCrate(b, 62.8, QY + 0.3, 11.6, 2);
  ropeCoil(b, 70.2, QY, 3.6, 0.4); sack(b, 66.4, QY, 10.6); sack(b, 66.9, QY, 10.2, 0xb8a078);
  // a handcart for the short trips
  b.push().move(61.2, QY, 9.4).rotY(0.5);
  b.with(SURF.PLANK_H, () => b.box(0, 0.42, 0, 1.1, 0.1, 1.6, C.woodB), 0.6); for (const s of [-1, 1]) { b.box(s * 0.58, 0.52, 0, 0.06, 0.32, 1.6, C.woodA); b.beam([s * 0.4, 0.5, 0.8], [s * 0.4, 0.9, 1.7], 0.04, C.woodA, 4); }
  for (const s of [-1, 1]) { b.push().move(s * 0.62, 0.3, -0.3).rotZ(HP); b.cyl(0, -0.04, 0, 0.3, 0.3, 0.08, C.dark, 8); b.pop(); }
  for (let i = 0; i < 3; i++) b.box(-0.2 + i * 0.22, 0.47, -0.2 + i * 0.3, 0.5, 0.36, 0.5, 0xb5844c);
  b.pop();
  lampPost(b, ctx, 58.0, QY, 12.2); lampPost(b, ctx, 70.2, QY, -2.6);
  // the crane at the quay edge, swung out over the water with a sling of timber
  const cx = 68.8, cz = 9.2, Y = QY, yel = 0xe0a83a;
  b.with(SURF.STONE, () => b.cyl(cx, Y, cz, 1.25, 1.1, 0.6, C.stoneC, 10), 0.8);
  b.with(SURF.METAL, () => b.cyl(cx, Y + 0.6, cz, 0.7, 0.62, 1.6, C.iron, 10), 0.7);
  b.push().move(cx, Y + 2.2, cz).rotY(1.35);
  b.with(SURF.PLANK_V, () => b.box(0, 0, -0.3, 2.0, 1.9, 2.2, yel), 1.2);
  b.roof(0, 1.9, -0.3, 2.3, 0.55, 2.5, 0x4a5560);
  b.layer('window').box(0, 0.9, 0.81, 1.2, 0.7, 0.02, 0xffffff).layer('main'); b.box(0, 0.82, 0.82, 1.35, 0.08, 0.04, C.white);
  b.box(0, 0.25, -1.75, 1.6, 0.9, 0.8, 0x5a5e62);                          // counterweight
  for (const s of [-1, 1]) b.beam([s * 0.55, 1.1, 0.7], [s * 0.12, 6.4, 6.2], 0.12, yel, 4);   // the jib
  for (let i = 1; i < 7; i++) { const k = i / 7; b.beam([-0.55 + 0.43 * k, 1.1 + 5.3 * k, 0.7 + 5.5 * k], [0.55 - 0.43 * k, 1.1 + 5.3 * (k + 0.07), 0.7 + 5.5 * (k + 0.07)], 0.04, yel, 3); }
  b.beam([0, 2.5, -0.9], [0, 6.5, 6.2], 0.03, C.iron, 3);                // stay wire
  b.beam([0, 6.3, 6.2], [0, 1.6, 6.2], 0.022, C.rope, 3);                // hoist line
  b.box(0, 1.35, 6.2, 0.3, 0.26, 0.3, C.iron);
  for (const s of [-1, 1]) b.beam([0, 1.4, 6.2], [s * 0.7, 0.5, 6.2], 0.015, C.rope, 3);
  for (let i = 0; i < 3; i++) b.with(SURF.PLANK_H, () => b.box(0, -0.05 + i * 0.2, 6.2, 2.0, 0.18, 1.0, shade(0xc9a66b, 0.92 + i * 0.04)), 0.6);
  b.pop();
}

// Town stage 4: the slipway becomes a dry dock (A Proper Port, quest 36). A steel gantry straddles the top of the
// slip with a travelling hoist, keel blocks and a stack of plate. Land only: nothing here touches the water.
const DRY = { x0: 44.6, x1: 55.4, z: 9.0, top: QY + 8.6 };
function dryDock(b, ctx) {
  const { x0, x1, z, top } = DRY, yel = 0xe0a83a, xc = (x0 + x1) / 2;
  b.surf(SURF.METAL);
  for (const x of [x0, x1]) {
    b.with(SURF.STONE, () => b.box(x, QY - 0.1, z, 1.3, 0.5, 3.2, C.stoneA, { noBottom: true, topColor: C.cap }));
    for (const dz of [-1.1, 1.1]) b.beam([x, QY + 0.4, z + dz], [x, top, z + dz * 0.35], 0.16, yel, 4);
    for (let k = 1; k < 5; k++) { const y = QY + 0.4 + (top - QY - 0.4) * k / 5, w = 1.1 - 0.75 * k / 5; b.beam([x, y, z - w], [x, y + 1.2, z + w], 0.05, yel, 3); }
    b.box(x, top - 0.1, z, 0.9, 0.4, 1.4, yel);
  }
  // the girder: two plate beams and a walkway
  for (const dz of [-0.45, 0.45]) b.box(xc, top, z + dz, x1 - x0 + 1.0, 0.9, 0.12, yel);
  b.box(xc, top + 0.9, z, x1 - x0 + 1.0, 0.08, 1.1, 0x5a5e62);
  for (let x = x0; x <= x1 + 0.01; x += 0.9) for (const dz of [-0.55, 0.55]) b.box(x, top + 0.98, z + dz, 0.05, 0.7, 0.05, C.iron);
  for (const dz of [-0.55, 0.55]) b.box(xc, top + 1.62, z + dz, x1 - x0 + 0.1, 0.06, 0.06, C.iron);
  // the travelling hoist and its hook, over the head of the slip
  const hx = xc - 0.6;
  b.box(hx, top - 0.55, z, 1.6, 0.55, 1.5, 0x34506b);
  for (const dx of [-0.25, 0.25]) b.beam([hx + dx, top - 0.55, z], [hx + dx, QY + 3.4, z + 0.1], 0.025, C.iron, 3);
  b.box(hx, QY + 3.0, z + 0.1, 0.7, 0.45, 0.45, 0xd8402e);
  b.beam([hx, QY + 3.0, z + 0.1], [hx, QY + 2.6, z + 0.25], 0.06, C.iron, 4);
  b.surf(0);
  // keel blocks and a stack of plate waiting for the next hull
  for (let i = 0; i < 3; i++) b.with(SURF.WOOD, () => b.box(44.0, QY + i * 0.3, 11.4 + (i % 2) * 0.1, 1.2, 0.28, 1.6, i % 2 ? C.woodB : C.dark), 0.6);
  for (let i = 0; i < 5; i++) b.with(SURF.METAL, () => b.box(56.6, QY + i * 0.12, 6.8 + (i % 2) * 0.06, 2.2, 0.1, 1.4, shade(0x6a6e74, 0.9 + (i % 3) * 0.05)), 0.7);
  shopSign(b, ctx, 'SALTWHISTLE DRY DOCK', xc, top + 0.45, z + 0.52, 7.6, 0.66, { bg: 0x2f5f6a });
}

// The breakwater (town stage 4): dressed stone like the loading quay, a parapet and armour rock on the sea side,
// bollards and tyres along the inner quay, lamps, and a green harbour light on a little tower at the head.
function mole(b, ctx, rng) {
  const { x0, x1, z0, z1 } = MOLE, xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
  b.with(SURF.STONE, () => b.box(xc, -3, zc, x1 - x0, QY + 3, z1 - z0, C.stoneA, { noBottom: true }), 0.8);
  b.with(SURF.STONE, () => b.box(xc, QY - 0.02, zc, x1 - x0 + 0.1, 0.06, z1 - z0 + 0.1, 0xb4ab98), 0.8);
  b.box(x0 + 0.25, QY, zc, 0.5, 0.12, z1 - z0, C.cap); b.box(xc, QY, z1 - 0.25, x1 - x0, 0.12, 0.5, C.cap);
  // the parapet on the sea side
  b.with(SURF.STONE, () => b.box(x1 - 0.35, QY, zc, 0.7, 1.05, z1 - z0, C.stoneB, { topColor: C.cap }), 0.8);
  for (let z = z0 + 4; z < z1 - 1; z += 3.4) { bollard(b, x0 + 0.45, QY + 0.12, z); tyre(b, x0 - 0.05, QY - 0.7, z + 1.5, HP); }
  for (let z = z0 + 5; z < z1; z += 2.6) b.box(x0 - 0.02, -0.6, z, 0.06, 0.55, 2.4, C.algae);
  ladder(b, x0 - 0.1, -0.5, QY, 30, -HP);
  // armour rock heaped against the sea side and round the head
  for (let z = z0 + 1; z < z1 + 2; z += 1.6) rock(b, x1 + rng.range(0.4, 1.6), rng.range(-0.6, 0.2), z + rng.range(-0.5, 0.5), rng.range(0.8, 1.5), rng);
  for (let x = x0 + 0.5; x < x1 + 1.5; x += 1.6) rock(b, x + rng.range(-0.4, 0.4), rng.range(-0.6, 0.1), z1 + rng.range(0.5, 1.4), rng.range(0.7, 1.3), rng);
  // goods on the big quay
  crate(b, x0 + 1.6, QY, 21.5, 0.75); crate(b, x0 + 1.5, QY + 0.6, 21.6, 0.6, 0xe0a83a); barrel(b, x0 + 2.4, QY, 22.4); barrel(b, x0 + 2.0, QY, 30.6, 0.3, 0.8, 0x7a5236);
  ropeCoil(b, x0 + 1.4, QY, 27.2, 0.4); fishCrate(b, x0 + 1.5, QY, 36.2, 0); fishCrate(b, x0 + 1.5, QY + 0.3, 36.2, 1);
  for (const z of [18, 28, 38]) lampPost(b, ctx, x1 - 1.3, QY, z, 3.2);
  // the harbour light at the head
  const hz = z1 - 1.6, hx = xc - 0.2;
  b.with(SURF.STONE, () => b.cyl(hx, QY, hz, 1.05, 1.2, 0.5, C.stoneC, 10), 0.8);
  b.cyl(hx, QY + 0.5, hz, 0.62, 0.78, 3.1, C.white, 10);
  for (const y of [1.3, 2.5]) b.cyl(hx, QY + 0.5 + y, hz, 0.7, 0.7, 0.28, 0x2f8f5a, 10);
  b.cyl(hx, QY + 3.6, hz, 0.85, 0.85, 0.12, C.iron, 10);
  b.layer('window').cyl(hx, QY + 3.72, hz, 0.42, 0.42, 0.62, 0xffffff, 8).layer('main');
  b.cyl(hx, QY + 4.34, hz, 0.06, 0.6, 0.48, 0x2f8f5a, 8);
  ctx.moleLight = { x: hx, y: QY + 4.0, z: hz };
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------
export function buildHarbor() {
  const rng = makeRng(90210);
  const g = new Builder(); g.jit = 0.05;
  const b = new Builder();
  const ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {}, beamAt: null, sailAt: null };
  const group = new THREE.Group();
  group.name = 'harbor';

  buildTerrain(g);
  buildPaving(g);
  quayWalls(b, ctx);
  shipyardSlipway(b, ctx);

  // --- permanent landmarks ---
  ctx.places.market = new THREE.Vector3(22.5, QY, 10.6);
  ctx.places.office = new THREE.Vector3(32.6, QY, 7.6);
  lighthouse(b, ctx);
  chapel(b, ctx);
  windmill(b, ctx);

  // --- townhouses ---
  const WALLS = [0xb5443a, 0xe0a83a, 0xf2ede0, 0x5f9ec4, 0xe08a6a, 0x7fae6e, 0xd9a441, 0x8a6a9a, 0x3f8f8a, 0xf0d9a8];
  const ROOFS = [0x4a5560, 0xc4573a, 0x8c3a30, 0x5f7a6a, 0x7a5236, 0x3f6485];
  const DOORS = [0x3a5a7c, 0x2f6f4a, 0x8c3a30, 0xf2c230, 0x7a5236, 0x34506b];
  // quay row (core old village)
  townhouse(b, ctx, { x: 40, y: QY, z: 2.25, w: 5.2, d: 7.5, floors: 3, fh: 2.5, wall: 0xb5443a, roof: 0x4a5560, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 3, sign: 0x34506b, rh: 2.9 });
  townhouse(b, ctx, { x: 2.25, y: QY, z: 32, rot: HP, w: 5.0, d: 7.5, floors: 3, fh: 2.5, wall: 0xe0a83a, roof: 0x8c3a30, door: 0x2f6f4a, shut: 0x2f6f4a, boxes: true, seed: 0, rh: 2.8 });
  townhouse(b, ctx, { x: 2.25, y: QY, z: 37.75, rot: HP, w: 5.5, d: 7.5, floors: 2, fh: 2.8, wall: 0x5f9ec4, roof: 0x4a5560, door: 0xf4efe2, shut: 0xf4efe2, boxes: true, seed: 1, gable: 'side', rh: 3.0, sign: 0x8c3a30 });
  // terrace rows: first 2 plots on each terrace stand at Stage 0; plots 2-3 rise at Stage 2, plot 4 rises at Stage 3
  const xs = [18.4, 24.1, 29.8, 35.5, 41.2];
  const ws = [5.0, 5.4, 4.8, 5.4, 5.0];
  const buildTerracePair = (tb, tctx, i) => {
    const c = xs[i], w = ws[i];
    const flA = i === 4 ? 4 : (i % 2 ? 2 : 3);
    const flB = i === 4 ? 4 : (i % 2 ? 3 : 2);
    townhouse(tb, tctx, { x: c, y: T2, z: -12, w, d: 7.4, floors: flA, fh: 2.55, wall: WALLS[(i * 3 + 1) % 10], roof: ROOFS[(i * 2 + 1) % 6], door: DOORS[i % 6], shut: i % 3 === 1 ? null : (i % 2 ? 0xf4efe2 : 0x34506b), boxes: i % 2 === 0, seed: i + 4, gable: i === 3 ? 'side' : 'front', rh: i === 3 ? 2.6 : 2.7, smoke: i === 1 });
    townhouse(tb, tctx, { x: -12, y: T2, z: c, rot: HP, w, d: 7.4, floors: flB, fh: 2.55, wall: WALLS[(i * 3 + 5) % 10], roof: ROOFS[(i * 2 + 2) % 6], door: DOORS[(i + 3) % 6], shut: i % 3 === 0 ? null : (i % 2 ? 0x2f6f4a : 0xf4efe2), boxes: i % 2 === 1, seed: i + 11, gable: i === 1 ? 'side' : 'front', rh: i === 1 ? 2.6 : 2.7 });
  };
  for (let i = 0; i < 2; i++) buildTerracePair(b, ctx, i);
  // hill cottages (old village core)
  townhouse(b, ctx, { x: -33, y: terrainH(-33, 9) + 0.9, z: 9, rot: HP, w: 5.6, d: 4.6, floors: 1, fh: 2.6, wall: 0xf2ede0, roof: 0xc4573a, door: 0x3a5a7c, shut: 0x3a5a7c, boxes: true, seed: 2, gable: 'side', rh: 2.2, dormers: false, smoke: false });
  townhouse(b, ctx, { x: 9, y: terrainH(9, -33) + 0.9, z: -33, w: 5.6, d: 4.6, floors: 1, fh: 2.6, wall: 0xe08a6a, roof: 0x4a5560, door: 0xf4efe2, shut: 0xf4efe2, boxes: true, seed: 5, gable: 'side', rh: 2.2, dormers: false });

  // --- plaza ---
  roundTree(b, -1.2, QY, -1.2, 1.15, 2);
  b.with(SURF.MASON, () => b.cyl(-1.2, QY, -1.2, 1.5, 1.5, 0.34, C.cap, 8, { noBottom: true, topColor: 0x6e5a40 }));
  bench(b, 12.6, QY, 5.6, -HP); bench(b, 5.6, QY, 12.6, PI); bench(b, 9.8, QY, 12.8, PI, 0xc4573a); bench(b, 34.2, QY, 12.15, PI, 0x34506b);
  planter(b, 12.9, QY, 12.9, 2); planter(b, 15, QY, 4.6, 1); planter(b, 4.6, QY, 15.2, 3);
  roundTree(b, 3.6, T2, -10.2, 0.82, 2);
  // street lamps
  // the ten along the edge of the basin are the quay lamps of "Lamps Before Dark"
  for (const [x, z] of [[13.2, 13.2], [20, 12.9], [31, 12.9], [36.5, 12.9], [42.8, 12.9], [12.9, 20], [12.9, 28], [12.9, 33], [12.9, 44], [12.9, 54]]) lampPost(b, ctx, x, QY, z, 3.3, true);
  for (const [x, z] of [[-2.8, 13], [13, -2.8]]) lampPost(b, ctx, x, QY, z);
  for (const c of [12, 22, 32.5, 43]) { lampPost(b, ctx, c, T2, -5, 3.0); lampPost(b, ctx, -5, T2, c, 3.0); }
  // --- working waterfront clutter ---
  nettingRack(b, 9.5, QY, 52.6, HP, 5.5);
  dryingRack(b, 2.5, terrainH(2.5, 54.5), 54.5, 0, 5.5);
  dryingRack(b, -5.2, terrainH(-5.2, 55.8), 55.8, 0.18, 4.8);
  crabPots(b, 12.3, QY, 48.6, HP); crabPots(b, 18.5, QY, 12.6, 0); lobsterPot(b, 12.4, QY, 39.5, 0.4); lobsterPot(b, 12.5, QY, 40.6, 0.1);
  for (let i = 0; i < 4; i++) fishCrate(b, 28.2 + (i % 2) * 0.8, QY + Math.floor(i / 2) * 0.36, 12.6, i);
  barrel(b, 37.3, QY, 12.7); barrel(b, 43.4, QY, 13.0, 0.33, 0.85, 0x7a5a3a); crate(b, 12.6, QY, 23.5, 0.7); crate(b, 12.7, QY, 24.3, 0.55, 0x9a7a4a);
  ropeCoil(b, 12.7, QY, 36.6, 0.36); ropeCoil(b, 33.5, QY, 12.9, 0.36); sack(b, 12.5, QY, 16.5);
  upturnedBoat(b, 6.5, terrainH(6.5, 59.2) + 0.02, 59.2, 0.5, 0xc4573a); upturnedBoat(b, 59.5, terrainH(59.5, 1) + 0.02, 1, -0.3);
  upturnedBoat(b, 9.6, QY + 0.03, 55.2, HP + 0.12, 0x2f8f5a);
  // boulders hiding the ends of the quay walls
  for (let i = 0; i < 9; i++) { rock(b, 58 + rng.range(-0.6, 3.5), rng.range(-0.3, 0.6), Q + rng.range(-2.5, 0.8), rng.range(0.7, 1.4), rng); rock(b, Q + rng.range(-2.5, 0.8), rng.range(-0.3, 0.6), 58 + rng.range(-0.6, 3.5), rng.range(0.7, 1.4), rng); }
  // rocks in the water (also colliders)
  const seaRocks = [[-34, 66, 2.2], [-27, 71, 1.5], [-6, 70, 1.7], [66, -22, 2.0], [70, -12, 1.4], [-58, -22, 2.2], [-52, -38, 1.6], [-24, -58, 2.0], [22, -44, 1.8], [-44, 30, 1.7], [-9.5, 68.5, 1.2]];
  for (const [x, z, s] of seaRocks) { rock(b, x, 0.1, z, s, rng); rock(b, x + s * 0.9, -0.1, z + s * 0.5, s * 0.6, rng); rock(b, x - s * 0.6, -0.1, z + s * 0.8, s * 0.5, rng); }
  // cottage gardens with picket fences, clothes lines
  const garden = (x, z, w, d) => {
    const y = terrainH(x, z);
    b.with(SURF.DIRT, () => b.box(x, y - 0.6, z, w - 0.4, 0.7, d - 0.4, 0x7a5a3a, { noBottom: true }));
    for (let i = 0; i < 4; i++) for (let k = 0; k < Math.floor(w - 1); k++) b.box(x - w / 2 + 0.8 + k, y + 0.1, z - d / 2 + 0.8 + i * (d - 1.6) / 3, 0.5, 0.24 + ((i + k) % 2) * 0.1, 0.4, [0x4c9442, 0x6cb84f, 0x8fc04f, 0xd9822b][i], { noBottom: true });
    for (let k = 0; k <= Math.round(w / 0.5); k++) for (const s of [-1, 1]) b.box(x - w / 2 + k * 0.5, y - 0.4, z + s * d / 2, 0.14, 1.15, 0.07, C.white, { noBottom: true });
    for (let k = 1; k < Math.round(d / 0.5); k++) for (const s of [-1, 1]) b.box(x + s * w / 2, y - 0.4, z - d / 2 + k * 0.5, 0.07, 1.15, 0.14, C.white, { noBottom: true });
  };
  for (const [x, z, w, d] of GARDENS) garden(x, z, w, d);
  const washing = (x0, z0, x1, z1) => {
    const y0 = terrainH(x0, z0), y1 = terrainH(x1, z1), top = Math.max(y0, y1) + 2.1;
    b.box(x0, y0 - 0.3, z0, 0.1, top - y0 + 0.3, 0.1, C.woodB); b.box(x1, y1 - 0.3, z1, 0.1, top - y1 + 0.3, 0.1, C.woodB);
    b.beam([x0, top, z0], [x1, top, z1], 0.02, 0x4a4038, 3);
    const cols = [0xf4efe2, 0xe8502e, 0x5f9ec4, 0xf2c230, 0xf4efe2, 0xf08ab0];
    for (let i = 0; i < 6; i++) { const t0 = 0.08 + i * 0.145, t1 = t0 + 0.1, hgt = 0.6 + (i % 3) * 0.25; b.quad([lerp(x0, x1, t0), top, lerp(z0, z1, t0)], [lerp(x0, x1, t1), top, lerp(z0, z1, t1)], [lerp(x0, x1, t1), top - hgt, lerp(z0, z1, t1)], [lerp(x0, x1, t0), top - hgt, lerp(z0, z1, t0)], cols[i]); }
  };
  washing(-31.5, 17.7, -26.5, 17.9); washing(17.7, -31.5, 17.9, -26.5); washing(LH.x + 4.4, LH.z - 7.2, LH.x - 0.4, LH.z - 7.4);
  // driftwood on the beaches
  for (let i = 0; i < 26; i++) { const a = rng() * 6.283, c = ISLES[i % 3], r = c.r - rng.range(1.5, 4), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, h = terrainH(x, z); if (h < 0.3 || h > 1.2 || (x > 0 && z > 0 && Math.max(Q - x, Q - z) < 10)) continue; const l = rng.range(0.8, 1.8), ang = rng() * 3.14; b.surf(SURF.WOOD).beam([x - Math.cos(ang) * l, h + 0.1, z - Math.sin(ang) * l], [x + Math.cos(ang) * l, h + 0.16, z + Math.sin(ang) * l], rng.range(0.09, 0.15), rng() < 0.5 ? 0xc9b99a : 0xa89474, 5, 0.06); b.surf(0); }
  // crags around the lighthouse
  for (let i = 0; i < 46; i++) { const a = rng() * 6.283, r = rng.range(5.2, 11.5), x = LH.x + Math.cos(a) * r, z = LH.z + Math.sin(a) * r, h = terrainH(x, z); if (h < -0.8 || Math.hypot(x - LH.x - 4.4, z - LH.z + 3.6) < 3.4 || (x > LH.x + 2 && Math.abs(z - LH.z) < 2)) continue; rock(b, x, h + 0.1, z, rng.range(0.5, 1.5), rng); }
  // perched gulls
  ctx.gullSpots.forEach((p, i) => { if (i % 3 !== 2) gull(b, p.x, p.y, p.z, i * 1.7); });
  scatter(b, g, rng);
  villageGreen(b, { roundTree, terrainH });

  const ground = g.build({ castShadow: false });
  const town = b.build();
  group.add(ground, town);
  markCoast(ground); markCoast(town);   // the sea's coast map (render/water.js): quays, breakwater, beaches, rocks

  // Helper to emit night-lit lantern panes into a stage's glow builder for newly added lampPosts.
  const emitLampGlows = (bg, lampList) => {
    bg.layer('glow');
    for (const p of lampList) {
      bg.box(p.x, p.y - 0.135, p.z, 0.264, 0.2, 0.264, 0xffd98a);
      bg.box(p.x, p.y + 0.065, p.z, 0.264, 0.15, 0.264, 0xffbf5e);
    }
    bg.layer('main');
  };

  // Shared primitive bundle passed cleanly into src/models/renovation.js
  const H = { C, Q, QY, T2, clockFace, PIER, J1, J2, J3, terrainH, stoneWall, win, door, gable, dormer, chimney, awning, lampPost, bollard, piling, crate, barrel, planter, bench, fishCrate, fishShape, anchorIcon, neonSign, festoonLights, townhouse, roundTree, wp, side, shade, mixHex, clamp, lerp };

  const square = townSquare(town, group, H);
  const clock = harbourClock(group);

  // --- Stage 0–2 Rustic Waterfront Core (COMPLETELY REPLACED at Stage 3+ by brand-new flagship buildings & modern marina!) ---
  const bOld = new Builder(), bOldG = new Builder();
  const ctxOld = { ...ctx, signs: [], lamps: [], smoke: ctx.smoke, doorLamps: [], gullSpots: [], seats: ctx.seats, places: ctx.places, flagAt: [] };
  mainPier(bOld, ctxOld);
  bOld.push().move(J1.x0, 0, J1.z).rotY(HP); jetty(bOld, ctxOld, J1.x1 - J1.x0, 0); bOld.pop();
  bOld.push().move(J2.x, 0, J2.z0); jetty(bOld, ctxOld, J2.z1 - J2.z0, 1); bOld.pop();
  fishMarket(bOld, ctxOld);
  harbourOffice(bOld, ctxOld);
  shipyardShed(bOld, ctxOld);
  tackleShop(bOld, ctxOld);
  tavern(bOld, ctxOld);
  const oldCore = bOld.build(); oldCore.visible = true; town.add(oldCore);
  if (typeof document !== 'undefined') for (const sg of ctxOld.signs) oldCore.add(signMesh(sg));
  emitLampGlows(bOldG, ctxOld.lamps);
  const oldCoreGlow = bOldG.build({ castShadow: false }); oldCoreGlow.visible = false; group.add(oldCoreGlow);
  const oldCoreLights = [
    ...ctxOld.lamps.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffcb88, range: 9, power: 0.95 })),
    ...ctxOld.doorLamps.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffd294, range: 5, power: 0.68 })),
  ];

  // --- Stage 0–1 empty/ruined terrace foundations + old rustic windmill log steps (hidden once stone roads & houses rise at Stage 2+) ---
  const bP2 = new Builder();
  for (const i of [2, 3]) {
    emptyPlot(bP2, xs[i], T2, -12, 0, ws[i], 7.4, i);
    emptyPlot(bP2, -12, T2, xs[i], HP, ws[i], 7.4, i + 5);
  }
  { const pth = PATHS[0];
    for (let i = 1; i < pth.length - 1; i++) { const ax = pth[i][0], az = pth[i][1], dx = pth[i + 1][0] - ax, dz = pth[i + 1][1] - az, len = Math.hypot(dx, dz);
      for (let t = 0.6; t < len; t += 1.1) { const x = ax + dx * t / len, z = az + dz * t / len; bP2.push().move(x, terrainH(x, z) - 0.05, z).rotY(Math.atan2(dx, dz)); bP2.with(SURF.WOOD, () => bP2.box(0, 0, 0, 1.9, 0.2, 0.3, t % 2.2 < 1.1 ? C.woodB : C.woodA, { noBottom: true })); bP2.pop(); } } }
  const stage0Plots2 = bP2.build(); stage0Plots2.visible = false; town.add(stage0Plots2);

  const bP3 = new Builder();
  emptyPlot(bP3, xs[4], T2, -12, 0, ws[4], 7.4, 4);
  emptyPlot(bP3, -12, T2, xs[4], HP, ws[4], 7.4, 9);
  const stage0Plots3 = bP3.build(); stage0Plots3.visible = false; town.add(stage0Plots3);

  // --- Stage 1: Plaza & quay market stalls open up when the town wakes ---
  const frames = new Builder();
  for (const i of [2, 3]) raiseFrames(frames, H, xs[i], ws[i]);
  const stage1Frames = frames.build();
  town.add(stage1Frames);
  const b1 = new Builder();
  quayWalk(b1, H);
  stall(b1, 11.2, 0.2, 0, C.red, C.white, 0);
  stall(b1, 0.2, 11.2, HP, 0x2f7fb8, C.white, 1);
  stall(b1, 9.1, 30.5, HP, 0xf2c230, C.white, 2);
  // lively market crates & baskets appear on the quay
  fishCrate(b1, 15.6, QY, 12.6, 0, 0.72); fishCrate(b1, 16.4, QY, 12.6, 2, 0.72);
  barrel(b1, 25.0, QY, 12.7, 0.34, 0.88, 0x7a5a3a);
  const stage1 = b1.build(); stage1.visible = false; town.add(stage1);
  let stage1On = false;

  // --- Stage 2: Growing fishing town — 4 new terrace houses, west hillside cottage, stone-brick Chapel Avenue & Windmill Roundabout ---
  const b2b = new Builder(), b2g = new Builder(), ctx2 = { ...ctx, signs: [], lamps: [], smoke: [], doorLamps: [], gullSpots: [] };
  for (const i of [2, 3]) buildTerracePair(b2b, ctx2, i);
  townhouse(b2b, ctx2, { x: -23.5, y: terrainH(-23.5, 16.5) + 0.55, z: 16.5, rot: HP, w: 5.4, d: 4.5, floors: 1, fh: 2.6, wall: 0x7fae6e, roof: 0x8c3a30, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 8, gable: 'side', rh: 2.2, dormers: false });
  buildNorthRoadsStage2(b2b, ctx2, H);
  gardenStairs(b2b, H, STAIRS);
  const stage2j = b2b.build(); stage2j.visible = false; town.add(stage2j);
  emitLampGlows(b2g, ctx2.lamps);
  const stage2Glow = b2g.build({ castShadow: false }); stage2Glow.visible = false; group.add(stage2Glow);

  // Stage 2 ONLY rustic shop accents & rustic J3 (replaced at Stage 3+ by brand-new flagship shops & marina T-head jetties!)
  const b2Old = new Builder(), ctx2Old = { ...ctx, signs: [], lamps: [], smoke: [], doorLamps: [], gullSpots: [] };
  raiseFrames(b2Old, H, xs[4], ws[4]);
  shopUpgradesStage2(b2Old, ctx2Old);
  b2Old.push().move(J3.x0, 0, J3.z).rotY(HP); jetty(b2Old, ctx2Old, J3.x1 - J3.x0, 2); b2Old.pop();
  const stage2OldOnly = b2Old.build(); stage2OldOnly.visible = false; town.add(stage2OldOnly);

  const j3Colliders = []; for (let x = 15.5; x <= J3.x1 - 0.5; x += 3) j3Colliders.push({ x, z: J3.z, r: 1.7 });
  const stage2Lights = [
    ...ctx2.lamps.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffcb88, range: 9, power: 0.92 })),
    ...ctx2.doorLamps.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffd294, range: 5, power: 0.65 })),
  ];

  const neonMats = [];
  const addNeons = (parent, list) => {
    if (typeof document === 'undefined' || !list?.length) return;
    for (const sg of list) { const m = neonSignMesh(sg); parent.add(m); neonMats.push(m.material); }
  };

  // --- Stage 3: TOTAL WATERFRONT & NORTH RIDGE RENOVATION ---
  // Brand-new flagship shops, completely redesigned granite-and-teak Marina Pier & T-head jetties,
  // full Northern Ridge stone-brick boulevard loop, Bandstand Square, 3 Nordic Boulevard Villas, Power House & Warehouse Row!
  const b3 = new Builder(), b3g = new Builder(), ctx3 = { ...ctx, signs: [], neonSigns: [], lamps: [], smoke: [], doorLamps: [], extraLights: [] };
  warehouseRow(b3, ctx3);
  buildTerracePair(b3, ctx3, 4);
  const powerBush = powerHouse(b3, b3g, ctx3);
  powerGrid(b3, powerBush);
  b3.push().move(49.2, T2, -11.8);
  neonSign(b3, ctx3, 'SALTWHISTLE POWER', 0.4, 4.05, 3.0, 5.0, 0.72, { glow: '#6ad8ff', accent: '#ffe268' });
  b3.pop();
  buildRenovatedShops(b3, b3g, ctx3, H);
  buildRenovatedHarbour(b3, b3g, ctx3, H);
  buildNorthRoadsStage3(b3, ctx3, H);
  buildNorthStage3(b3, b3g, ctx3, H);
  innGarden(b3, H);
  const stage3 = b3.build(); stage3.visible = false; town.add(stage3);
  if (typeof document !== 'undefined') for (const sg of ctx3.signs) stage3.add(signMesh(sg));
  addNeons(stage3, ctx3.neonSigns);
  emitLampGlows(b3g, ctx3.lamps);
  const stage3Glow = b3g.build({ castShadow: false }); stage3Glow.visible = false; group.add(stage3Glow);
  const rowColliders = [{ x: 61, z: -1, r: 5.2 }, { x: 67, z: -1, r: 5.2 }, { x: 61.5, z: 7.5, r: 6.2 }, { x: 67.5, z: 7, r: 6.2 }, { x: 66, z: 11.5, r: 3.4 }, { x: 69.5, z: 11.5, r: 3.4 }];
  const rowLights = [
    ...ctx3.lamps.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffcb88, range: 9, power: 1 })),
    ...ctx3.doorLamps.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffd294, range: 5, power: 0.65 })),
    ...ctx3.extraLights,
  ];

  // --- Stage 4: Modern industrial metropolis — Dry Dock, Breakwater, Cannery+Silo, 3-story Maritime Exchange, 5-story Grand Hotel (facing Grand Boulevard!), Radio Mast & Floodlights ---
  const ctx4 = { ...ctx, signs: [], neonSigns: [], lamps: [], smoke: [], doorLamps: [], floodLights: [], radioTop: null };
  const b4 = new Builder(), b4g = new Builder();
  dryDock(b4, ctx4);
  mole(b4, ctx4, makeRng(4404));
  cannery(b4, b4g, ctx4);
  seamensHall(b4, b4g, ctx4);
  buildGrandHotel(b4, b4g, ctx4, H);
  radioMast(b4, ctx4);
  // 2 additional 3-story hillside townhouses completing the upper amphitheater
  townhouse(b4, ctx4, { x: 36, y: terrainH(36, -19) + 0.75, z: -19, w: 5.8, d: 5.0, floors: 3, fh: 2.55, wall: 0x3f8f8a, roof: 0x4a5560, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 27, gable: 'side', rh: 2.5 });
  townhouse(b4, ctx4, { x: -19, y: terrainH(-19, 36) + 0.75, z: 36, rot: HP, w: 5.8, d: 5.0, floors: 3, fh: 2.55, wall: 0xd9a441, roof: 0x8c3a30, door: 0x34506b, shut: 0xf4efe2, boxes: true, seed: 29, gable: 'side', rh: 2.5 });
  // 4 tall steel harbour floodlight masts illuminating the dry dock, loading quay, pier head & breakwater
  floodMast(b4, b4g, ctx4, 56.6, QY, 12.2, -0.5, 9.2);
  floodMast(b4, b4g, ctx4, 70.1, QY, 11.8, -0.9, 9.2);
  floodMast(b4, b4g, ctx4, 32.5, QY, 57.2, 0.7, 9.0);
  floodMast(b4, b4g, ctx4, 67.4, QY, 32.0, -HP, 9.2);
  harbourLights(b4, b4g, H);
  const stage4 = b4.build(); stage4.visible = false; town.add(stage4);
  if (typeof document !== 'undefined') for (const sg of ctx4.signs) stage4.add(signMesh(sg));
  addNeons(stage4, ctx4.neonSigns);
  emitLampGlows(b4g, ctx4.lamps);
  const stage4Glow = b4g.build({ castShadow: false }); stage4Glow.visible = false; group.add(stage4Glow);
  // blinking red aviation beacon atop the Harbour Authority radio mast
  const radioLamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff2c2c, toneMapped: false }));
  if (ctx4.radioTop) radioLamp.position.copy(ctx4.radioTop);
  radioLamp.visible = false; group.add(radioLamp);
  const dryColliders = [
    { x: DRY.x0, z: DRY.z, r: 1.2 }, { x: DRY.x1, z: DRY.z, r: 1.2 }, { x: 44.0, z: 11.4, r: 1.0 }, { x: 56.6, z: 6.8, r: 1.3 },
    { x: 60.5, z: -7.8, r: 4.8 }, { x: 66.5, z: -7.8, r: 4.8 }, // reclaimed Cannery wharf
    { x: 66.2, z: 18, r: 2.8 }, { x: 66.2, z: 26, r: 2.8 }, { x: 66.2, z: 34, r: 2.8 }, { x: 66.2, z: 42, r: 2.8 }, // breakwater mole
  ];
  const dryLights = [DRY.x0, DRY.x1].map((x) => ({ x, y: +(DRY.top + 0.5).toFixed(2), z: DRY.z + 0.7, color: 0xffd9a0, range: 12, power: 0.9 }));
  for (const p of ctx4.lamps) dryLights.push({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), color: 0xffcb88, range: 9, power: 1 });
  for (const fl of ctx4.floodLights) dryLights.push(fl);
  { const m = ctx4.moleLight; dryLights.push({ x: +m.x.toFixed(2), y: +m.y.toFixed(2), z: +m.z.toFixed(2), color: 0x6cff9a, range: 10, power: 1.2 }); }
  let dryOn = false;

  // --- Stage 5: Capital of the Coast — Observatory, 4-story Hilltop Manor (both facing stone-brick boulevards!), bronze statue & festival lights ---
  const b5 = new Builder(), b5g = new Builder(), ctx5 = { ...ctx, signs: [], neonSigns: [], lamps: [], smoke: [], doorLamps: [], extraLights: [] };
  {
    const along = (pts) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], c = pts[i + 1];
        if (Math.hypot(a.x - c.x, a.z - c.z) < 14) {
          festoonLights(b5, b5g, [a.x, a.y - 0.22, a.z], [c.x, c.y - 0.22, c.z], 0.42, 0.95);
        }
      }
    };
    along(ctx.lamps.filter((p) => Math.abs(p.z - Q) < 3.5 && p.x > Q - 2 && p.x < 46).sort((a, c) => a.x - c.x));
    along(ctx.lamps.filter((p) => Math.abs(p.x - Q) < 3.5 && p.z > Q - 2 && p.z < 60).sort((a, c) => a.z - c.z));
    const mLamps = ctx4.lamps.slice().sort((a, c) => a.z - c.z);
    for (let i = 0; i + 1 < mLamps.length; i++) festoonLights(b5, b5g, [mLamps[i].x, mLamps[i].y - 0.22, mLamps[i].z], [mLamps[i + 1].x, mLamps[i + 1].y - 0.22, mLamps[i + 1].z], 0.5, 1.0);
    // Festival lanterns along the redesigned pier arches
    b5g.layer('glow');
    for (const gz of [22, 33, 44, 54]) {
      for (const dx of [-1.7, 0, 1.7]) b5g.sphere(39.95 + dx, QY + 3.92, gz, 0.11, dx === 0 ? 0xffdf6b : 0xff7ea8, 4);
    }
    b5g.layer('main');
    statue(b5, STATUE.x, STATUE.z);
    buildNorthStage5(b5, b5g, ctx5, H);
  }
  lanternFair(b5, b5g, H);
  const stage5 = b5.build(); stage5.visible = false; town.add(stage5);
  if (typeof document !== 'undefined') for (const sg of ctx5.signs) stage5.add(signMesh(sg));
  addNeons(stage5, ctx5.neonSigns);
  const stage5Glow = b5g.build({ castShadow: false }); stage5Glow.visible = false; group.add(stage5Glow);
  const statueCollider = { x: STATUE.x, z: STATUE.z, r: 1.1 };
  const stage5Lights = [
    { x: 40.2, y: QY + 4.2, z: 15.2, color: 0xffd98a, range: 12, power: 0.95 },
    { x: 7.0, y: QY + 4.8, z: 7.0, color: 0xffcf78, range: 18, power: 0.8 },
    ...ctx5.extraLights,
  ];
  let festOn = false;

  // --- Player-Owned Business: Saltwhistle Sushi (4 live-swappable 3D tiers on the upper terrace at 9.5, T2, -12.0) ---
  const sushiMeshes = [], sushiGlows = [null];
  {
    const bs0 = new Builder(), ctxS0 = { ...ctx, signs: [], neonSigns: [] };
    buildSushiLot(bs0, ctxS0);
    const m0 = bs0.build(); m0.visible = false; town.add(m0);
    if (typeof document !== 'undefined') for (const sg of ctxS0.signs) m0.add(signMesh(sg));
    sushiMeshes.push(m0);
    for (let t = 1; t <= 3; t++) {
      const bsb = new Builder(), bsg = new Builder(), ctxS = { ...ctx, signs: [], neonSigns: [], lamps: [], smoke: [], doorLamps: [] };
      buildSushiTier(t, bsb, bsg, ctxS);
      const mt = bsb.build(); mt.visible = false; town.add(mt);
      addNeons(mt, ctxS.neonSigns);
      const mg = bsg.build({ castShadow: false }); mg.visible = false; group.add(mg);
      sushiMeshes.push(mt);
      sushiGlows.push(mg);
    }
  }
  const sushiLight = { x: 9.5, y: T2 + 3.4, z: -7.8, color: 0xff92a8, range: 13, power: 0.95 };
  ctx.places.sushi = new THREE.Vector3(9.5, T2, -7.4);
  let sushiTier = 0, curStage = 0;
  let townRev = 0;
  let tris = 0;
  group.traverse((o) => { if (o.geometry) tris += o.geometry.attributes.position.count / 3; });

  // ------------------------------------------------------------------------
  // Animated extras
  // ------------------------------------------------------------------------
  // flags
  if (typeof document !== 'undefined') for (const sg of ctx.signs) group.add(signMesh(sg));
  // the hull on the slip: rebuilt whenever the story moves her on
  let hullMesh = null, hullP = -1;
  function setHull(p) {
    if (p === hullP) return;
    hullP = p;
    if (hullMesh) { town.remove(hullMesh); hullMesh.geometry.dispose(); }
    const hb = new Builder(); hb.m.copy(ctx.hullAt); boatHull(hb, p);
    hullMesh = hb.mesh(); town.add(hullMesh);   // part of the town, so the walk grid steps round her
  }
  setHull(0.75);
  const flags = [
    ...ctx.flagAt.map((f) => { const m = makeFlag(f.w, f.h, f.c1, f.c2); m.position.copy(f.p); group.add(m); return m; }),
    ...ctxOld.flagAt.map((f) => { const m = makeFlag(f.w, f.h, f.c1, f.c2); m.position.copy(f.p); oldCore.add(m); return m; }),
  ];

  // windmill sails
  const sb = new Builder();
  for (let i = 0; i < 4; i++) {
    sb.push().rotZ(i * HP);
    sb.box(0, 0.2, 0, 0.14, 5.6, 0.12, C.dark);
    sb.box(0.55, 1.3, 0, 0.06, 4.4, 0.05, 0xe8dcc0); sb.box(1.05, 1.3, 0, 0.06, 4.4, 0.05, 0xe8dcc0);
    for (let k = 0; k < 6; k++) sb.box(0.55, 1.3 + k * 0.86, 0, 1.06, 0.07, 0.05, 0xe8dcc0);
    sb.with(SURF.CLOTH, () => sb.quad([0.1, 1.3, -0.02], [1.05, 1.3, -0.02], [1.05, 5.7, -0.02], [0.1, 5.7, -0.02], 0xf4efe2));
    sb.pop();
  }
  sb.cyl(0, -0.2, 0, 0.3, 0.3, 0.4, C.dark, 6);
  const sails = sb.mesh();
  const sailPivot = new THREE.Group();
  sailPivot.position.copy(ctx.sailAt); sailPivot.rotation.y = PI / 4; sailPivot.add(sails); group.add(sailPivot);

  // lighthouse beam: long 420m feathered volumetric additive cones (wide outer haze + bright inner core)
  // placed in its own `beacon` group so the sweeping shafts stay visible far out at sea past harbour culling.
  const mkBeamMat = (edgePow, fallPow, coreGain) => new THREE.ShaderMaterial({
    uniforms: { uOp: { value: 0 }, uCol: { value: new THREE.Color(0xfff0b2) } },
    vertexShader: `varying vec2 vUv; varying vec3 vVN;
      void main() { vUv = uv; vVN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `precision highp float;
      uniform float uOp; uniform vec3 uCol; varying vec2 vUv; varying vec3 vVN;
      void main() {
        float edge = pow(abs(normalize(vVN).z), ${edgePow.toFixed(2)});
        float along = smoothstep(0.0, 0.018, vUv.y) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), ${fallPow.toFixed(2)}) * smoothstep(1.0, 0.84, vUv.y);
        float a = edge * along * uOp;
        gl_FragColor = vec4(uCol * (${coreGain.toFixed(2)} + 0.65 * (1.0 - vUv.y)), a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const BEAM_LEN = 420;
  const beamMat = mkBeamMat(1.55, 0.72, 0.92);
  const beamCoreMat = mkBeamMat(2.2, 0.58, 1.35);
  const beamGeo = new THREE.CylinderGeometry(23.5, 0.52, BEAM_LEN, 20, 1, true);
  beamGeo.rotateX(HP); beamGeo.translate(0, 0, BEAM_LEN * 0.5);
  const beamCoreGeo = new THREE.CylinderGeometry(7.0, 0.32, BEAM_LEN, 14, 1, true);
  beamCoreGeo.rotateX(HP); beamCoreGeo.translate(0, 0, BEAM_LEN * 0.5);
  const beacon = new THREE.Group();
  const beam = new THREE.Group();
  const addShaft = (rotY) => {
    const outer = new THREE.Mesh(beamGeo, beamMat), inner = new THREE.Mesh(beamCoreGeo, beamCoreMat);
    outer.rotation.set(0.014, rotY, 0); inner.rotation.set(0.014, rotY, 0);
    outer.frustumCulled = inner.frustumCulled = false;
    beam.add(outer, inner);
  };
  addShaft(0); addShaft(PI);
  beam.position.copy(ctx.beamAt); beam.visible = false; beacon.add(beam);
  // Sweeping dynamic world lights that ride along the 420m twin beams and light up water/boats when passing
  const beamL1 = { x: ctx.beamAt.x, y: 5.5, z: ctx.beamAt.z, color: 0xfff0b2, range: 26, power: 0, steady: true };
  const beamL2 = { x: ctx.beamAt.x, y: 5.5, z: ctx.beamAt.z, color: 0xfff0b2, range: 26, power: 0, steady: true };

  // smoke (base village chimneys + Stage 3 Power House stack + Stage 4 Cannery stack)
  const smokeMat = toon(0xf1ede6), smokeGeo = new THREE.IcosahedronGeometry(0.5, 0);
  const puffs = [];
  const addSmoke = (p, ci, st = 0, scale = 1) => {
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(smokeGeo, smokeMat); m.castShadow = false; group.add(m);
      puffs.push({ m, p, off: i / 4 + ci * 0.13, sx: (0.6 + ((i * 7 + ci * 3) % 5) * 0.1) * scale, st });
    }
  };
  ctx.smoke.slice(0, 3).forEach((p, ci) => addSmoke(p, ci, ci === 0 ? 0 : 1, 1));
  ctx3.smoke.forEach((p, ci) => addSmoke(p, ci + 3, 3, 1.35));
  ctx4.smoke.forEach((p, ci) => addSmoke(p, ci + 6, 4, 1.45));

  // gulls
  const gb = new Builder(); gb.jit = 0.01;
  gb.sphere(0, 0, 0, 0.13, 0xf8f8f4, 5, 0.11, 0.3, { rings: 3 }); gb.box(0, -0.02, 0.28, 0.05, 0.05, 0.12, 0xf2b830); gb.box(0, -0.02, -0.4, 0.14, 0.03, 0.16, 0xdfe3e6);
  const gullBody = gb.geometry();
  const wgb = new Builder(); wgb.jit = 0.01;
  wgb.quad([0, 0, -0.12], [0, 0, 0.14], [0.55, 0, 0.12], [0.55, 0, -0.06], 0xdfe3e6); wgb.tri([0.55, 0, 0.12], [0.55, 0, -0.06], [1.0, 0, -0.08], 0x5a626a);
  const wingGeo = wgb.geometry();
  const wingGeoL = wingGeo.clone(); wingGeoL.scale(-1, 1, 1);
  const gulls = [];
  const gullDefs = [[30, 34, 13, 17, 0.5], [44, 52, 9, 13, -0.62], [8, 26, 11, 20, 0.42], [36, 14, 16, 23, -0.36], [-10, 52, 10, 21, 0.55], [50, 20, 7, 15, 0.7]];
  for (const [cx, cz, r, h, sp] of gullDefs) {
    const gg = new THREE.Group(); gg.scale.setScalar(1.5);
    const body = new THREE.Mesh(gullBody, MAT.main), wr = new THREE.Mesh(wingGeo, MAT.main), wl = new THREE.Mesh(wingGeoL, MAT.main);
    gg.add(body, wr, wl); group.add(gg);
    gulls.push({ g: gg, wr, wl, cx, cz, r, h, sp, ph: cx * 0.7 + cz });
  }

  // mooring buoys with subtle pulsing night beacons
  const buoyB = new Builder();
  buoyB.sphere(0, 0.1, 0, 0.42, 0xe8502e, 6, 0.4, 0.42, { botColor: 0xc23b2e }); buoyB.cyl(0, 0.05, 0, 0.44, 0.44, 0.12, 0xf4efe2, 6, { noTop: true, noBottom: true }); buoyB.cyl(0, 0.45, 0, 0.05, 0.05, 0.25, C.iron, 4);
  const buoyGeo = buoyB.geometry();
  const beaconGeo = new THREE.SphereGeometry(0.085, 5, 4);
  const beaconMats = [
    new THREE.MeshBasicMaterial({ color: 0xff5a4a, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x52ff98, toneMapped: false }),
  ];
  const buoys = [[30.5, 44], [21, 50.5], [31, 58], [56.5, 39], [24, 66]].map(([x, z], i) => {
    const m = new THREE.Mesh(buoyGeo, MAT.main); m.position.set(x, 0, z); m.castShadow = true; group.add(m);
    const bc = new THREE.Mesh(beaconGeo, beaconMats[i % 2]); bc.position.set(0, 0.73, 0); bc.visible = false; m.add(bc);
    return { m, bc, x, z, ph: i * 1.9 };
  });

  // moored boats (grow progressively from 2 dinghies at Stage 0 to a full working fleet by Stage 4)
  const S = SHIP_BY_ID;
  const r2 = (v) => +v.toFixed(2);
  const moorDefs = [
    { st: 0, ship: S.dinghy, up: { engine: 0 }, x: J2.x + 2.2, z: 22.3, h: 0, tie: [[J2.x + 1.15, 1.2, 23.8], [J2.x + 1.15, 1.2, 20.8]] },
    { st: 0, ship: S.dinghy, up: { engine: 1 }, x: Q + 1.5, z: 47.5, h: 0.06, tie: [[Q - 0.25, 2.0, 49.5], [Q - 0.25, 2.0, 44]] },
    { st: 1, ship: S.skiff, up: { engine: 1, hold: 1 }, x: 23.6, z: J1.z - 2.45, h: -HP, tie: [[25.5, 1.2, J1.z - 1.15], [21.5, 1.2, J1.z - 1.15]] },
    { st: 2, ship: S.cutter, up: { engine: 3, lights: 1, net: 1, hold: 2 }, x: 21.8, z: J1.z + 3.0, h: HP, tie: [[20, 1.2, J1.z + 1.15], [25, 1.2, J1.z + 1.15]] },
    { st: 2, ship: S.skiff, up: { engine: 2, hold: 1 }, x: 22.4, z: J3.z - 2.35, h: -HP, tie: [[24.5, 1.2, J3.z - 1.15], [20.2, 1.2, J3.z - 1.15]] },
    { st: 3, ship: S.cutter, up: { engine: 4, lights: 2, hold: 3, armor: 1 }, x: PIER.x0 - 2.1, z: 46, h: PI, tie: [[PIER.x0 - 0.05, 2.2, 43], [PIER.x0 - 0.05, 2.2, 51]] },
    { st: 3, ship: S.trawler, up: { engine: 3, lights: 2, net: 2, hold: 3 }, x: ROW.x1 + 2.5, z: 5.2, h: 0, tie: [[ROW.x1 - 0.2, 1.8, 8.8], [ROW.x1 - 0.2, 1.8, 1.6]] },
    { st: 4, ship: S.longliner, up: { engine: 4, lights: 2, net: 2, hold: 3, armor: 1 }, x: MOLE.x0 - 3.1, z: 29.5, h: 0, tie: [[MOLE.x0 + 0.3, 1.8, 34.5], [MOLE.x0 + 0.3, 1.8, 24.5]] },
  ];
  const moored = moorDefs.map((d, i) => {
    const bt = buildBoat(d.ship, d.up);
    bt.group.position.set(d.x, 0, d.z); bt.group.rotation.order = 'YXZ'; bt.group.rotation.y = d.h;
    group.add(bt.group);
    const sh = Math.sin(d.h), ch = Math.cos(d.h);
    const cols = [];
    const nCol = d.ship.L > 7 ? 2 : 1;
    for (let k = 0; k < nCol; k++) {
      const o = nCol > 1 ? (k ? -1 : 1) * d.ship.L * 0.22 : 0;
      cols.push({ x: d.x + sh * o, z: d.z + ch * o, r: nCol > 1 ? d.ship.L * 0.3 : d.ship.L * 0.42 });
    }
    const hull = { x: d.x, z: d.z, heading: d.h, L: r2(d.ship.L * 0.96), B: r2(d.ship.B * 0.92), speed: 0, on: 1 };
    return { ...d, group: bt.group, parts: bt.parts, L: d.ship.L, sh, ch, ph: i * 2.3, free: d.ship.free, colliders: cols, hull };
  });
  const ropePos = new Float32Array(moored.length * 12);
  const ropeGeo = new THREE.BufferGeometry();
  ropeGeo.setAttribute('position', new THREE.BufferAttribute(ropePos, 3));
  const ropes = new THREE.LineSegments(ropeGeo, MAT.rope); ropes.frustumCulled = false; group.add(ropes);

  // live harbour approach boat traffic (scales from 0 boats at Stage 0 up to 5 busy vessels at Stage 5)
  const navGeo = new THREE.SphereGeometry(0.11, 5, 4);
  const navRed = new THREE.MeshBasicMaterial({ color: 0xff4838, toneMapped: false });
  const navGrn = new THREE.MeshBasicMaterial({ color: 0x4cff8a, toneMapped: false });
  const navWrm = new THREE.MeshBasicMaterial({ color: 0xffe49e, toneMapped: false });
  const trafficDefs = [
    { st: 1, ship: S.skiff, up: { engine: 1, lights: 1 }, cx: 68, cz: 96, rx: 22, rz: 16, speed: 3.6, dir: 1, ph: 0.4 },
    { st: 2, ship: S.cutter, up: { engine: 2, lights: 1, net: 1 }, cx: 58, cz: 108, rx: 34, rz: 18, speed: 4.4, dir: -1, ph: 2.1 },
    { st: 3, ship: S.trawler, up: { engine: 3, lights: 2, net: 2 }, cx: 104, cz: 64, rx: 20, rz: 34, speed: 4.8, dir: 1, ph: 4.0 },
    { st: 4, ship: S.longliner, up: { engine: 4, lights: 2, net: 2, armor: 1 }, cx: 98, cz: 118, rx: 36, rz: 22, speed: 5.4, dir: -1, ph: 1.2 },
    { st: 5, ship: S.cutter, up: { engine: 3, lights: 2, hold: 2 }, cx: 36, cz: 98, rx: 24, rz: 14, speed: 4.6, dir: 1, ph: 5.1 },
  ];
  const traffic = trafficDefs.map((d) => {
    const bt = buildBoat(d.ship, d.up);
    bt.group.rotation.order = 'YXZ';
    bt.group.visible = false;
    const nav = new THREE.Group();
    const port = new THREE.Mesh(navGeo, navRed); port.position.set(-d.ship.B * 0.44, d.ship.free + 0.55, d.ship.L * 0.22);
    const stbd = new THREE.Mesh(navGeo, navGrn); stbd.position.set(d.ship.B * 0.44, d.ship.free + 0.55, d.ship.L * 0.22);
    const stern = new THREE.Mesh(navGeo, navWrm); stern.position.set(0, d.ship.free + 1.1, -d.ship.L * 0.36);
    nav.add(port, stbd, stern); nav.visible = false;
    bt.group.add(nav);
    group.add(bt.group);
    const omega = d.dir * d.speed / Math.max(12, Math.hypot(d.rx, d.rz) * 0.72);
    const hull = { x: d.cx + d.rx, z: d.cz, heading: 0, L: r2(d.ship.L * 0.96), B: r2(d.ship.B * 0.92), speed: 0, on: 0 };
    return { ...d, group: bt.group, parts: bt.parts, nav, omega, hull, active: false };
  });

  // floating landing stage at the berth; setDockBeam() sizes it to the docked hull (hidden for wide ships)
  const stage = new THREE.Group();
  const pb = new Builder();
  pb.surf(SURF.WOOD);
  for (let z = -4.5, i = 0; z < 4.5; z += 0.5, i++) pb.box(0.5, 0.24, z + 0.25, 1, 0.14, 0.46, [C.woodC, C.woodA, C.woodD, C.woodB][(i * 3) % 4], { noBottom: true });
  pb.surf(0);
  pb.box(0.5, -0.3, 0, 0.96, 0.54, 8.8, 0x3f5560, { noBottom: true });
  pb.box(0.985, 0.12, 0, 0.03, 0.2, 9.0, 0xf4efe2);
  for (const z of [-3.3, 0, 3.3]) pb.box(0.93, 0.38, z, 0.05, 0.12, 0.4, C.iron);
  const pontoon = pb.mesh();
  const gbd = new Builder();
  gbd.surf(SURF.PLANK_H);
  gbd.box(0.2, QY - 0.14, -7.6, 1.7, 0.14, 1.3, C.woodB); // bracket landing on the pier side
  for (let i = 0; i < 6; i++) { const t0 = i / 6, t1 = (i + 1) / 6; gbd.quad([0.1, lerp(QY, 0.42, t0), lerp(-7.0, -3.6, t0)], [0.95, lerp(QY, 0.42, t0), lerp(-7.0, -3.6, t0)], [0.95, lerp(QY, 0.42, t1), lerp(-7.0, -3.6, t1)], [0.1, lerp(QY, 0.42, t1), lerp(-7.0, -3.6, t1)], i % 2 ? C.woodC : C.woodA); }
  gbd.surf(0);
  for (const x of [0.1, 0.95]) { gbd.beam([x, QY + 0.8, -7.0], [x, 1.22, -3.6], 0.035, C.white, 4); gbd.box(x, QY, -7.0, 0.07, 0.8, 0.07, C.white); gbd.box(x, 0.42, -3.6, 0.07, 0.8, 0.07, C.white); gbd.beam([x, QY, -7.0], [x, 0.42, -3.6], 0.05, C.dark, 4); }
  const gangway = gbd.mesh();
  stage.add(pontoon, gangway); stage.position.set(PIER.x1 + 0.6, 0, DOCK.z); group.add(markCoast(stage));
  function setDockBeam(beam = 10) {
    const w = clamp(DOCK.x - beam / 2 - 0.45 - stage.position.x, 0, 4.2);
    stage.visible = w >= 1.3;
    pontoon.scale.x = Math.max(w, 0.01);
    const sw = stage.visible ? w : 0;
    if (sw !== STAGE.w) { STAGE.w = sw; STAGE.rev++; }
  }
  setDockBeam(10);

  // townsfolk (grows from 4 quiet souls at Stage 0 to ~40 bustling residents by Stage 5)
  const people = [];
  const person = (outfit, o) => {
    // Even children borrowing the skipper's oilskins get their own silhouette.
    const ch = buildCharacter({ ...outfit, trade: o.s < 1 ? 'child' : 'resident' }, o.s ?? 1);
    ch.group.position.set(o.x, o.y ?? groundY(o.x, o.z), o.z); ch.group.rotation.y = o.face ?? 0;
    group.add(ch.group);
    const p = { ch, pose: o.pose ?? 'idle', path: o.path ?? null, i: 0, t: 0, wait: 0, speed: o.speed ?? 1.2, alt: o.alt ?? null, clock: o.x, st: o.st ?? 0 };
    if (p.path) ch.group.position.set(p.path[0][0], groundY(p.path[0][0], p.path[0][1]), p.path[0][1]);
    people.push(p);
    return ch;
  };
  const O = OUTFITS;
  const mk = (base, over) => ({ ...base, ...over });
  // Stage 0 & 1 walkers and market folk
  person(mk(O.deckhand, { coat: 0xe8782e }), { x: 0, z: 0, st: 1, speed: 1.25, path: [[17, 11.8, 1.5], [30, 11.8, 0], [36.5, 10.6, 0], [40.2, 12.5, 0], [40.4, 30, 0], [40.2, 55.5, 3], [40.0, 30, 0], [40.2, 12.5, 0], [30, 11.6, 0]] });
  person(O.merchant, { x: 0, z: 0, speed: 1.05, path: [[11.2, 17, 2], [11.4, 29, 0], [11.0, 42, 3], [11.2, 51, 2], [11.5, 42, 0], [11.1, 29, 0]] });
  person(mk(O.angler, { coat: 0x3f8f8a, hatCol: 0xf4efe2 }), { x: 0, z: 0, st: 1, speed: 1.15, path: [[11, 9.5, 2], [10.6, 4.5, 0], [4, 2.8, 0], [4, -4.6, 0], [5, -6.2, 0], [30, -6.2, 2.5], [44, -6, 3], [30, -6.4, 0], [5, -6.2, 0], [4, -4.6, 0], [4, 2.8, 0], [10.6, 4.5, 0]] });
  person(mk(O.deckhand, { hatCol: 0x2f7fb8, coat: 0x34506b }), { x: 0, z: 0, speed: 1.3, path: [[11.5, 36.3, 1.5], [17.2, 35.95, 0], [19.2, 35.9, 0], [21.4, 36.15, 0], [26.2, 36.05, 4], [21.4, 36.15, 0], [19.2, 35.9, 0], [17.2, 35.95, 0], [11.5, 36.3, 0], [11.2, 46, 2.5]] });
  person(mk(O.engineer, { coat: 0x5a8f4a }), { x: 0, z: 0, st: 1, speed: 1.2, path: [[42.6, 10.6, 2], [36, 9.5, 0], [26, 12.0, 0], [26.02, 17.5, 0], [26.02, 24.8, 4], [26.02, 17.5, 0], [26, 12.0, 0], [36, 9.5, 0]] });
  person(O.cook, { x: 18.2, z: 6.3, face: 0, pose: 'idle', st: 1 });
  person(mk(O.merchant, { coat: 0xb5443a, hat: 'none', hair: 0x5a4030 }), { x: 26.3, z: 8.5, face: PI, st: 1 });
  person(mk(O.merchant, { coat: 0xe0a83a, hatCol: 0x8c3a30 }), { x: 11.2, z: -0.8, face: 0, st: 1 });
  // Stage 2: growing fishing town — Meg's slip hands, J3 angler, terrace & pier residents
  person(mk(O.engineer, { coat: 0xd9822b, hat: 'bandana', hatCol: 0x34506b }), { x: 45.2, z: 13.5, face: HP, pose: 'haul', st: 2 });
  person(mk(O.deckhand, { coat: 0x8c3a30 }), { x: 44.9, z: 18.5, face: HP, pose: 'haul', st: 2 });
  person(mk(O.merchant, { coat: 0x5f9ec4, hatCol: 0xf2c230 }), { x: 0, z: 0, st: 2, speed: 1.1, path: [[39, 14, 1], [39.4, 40, 2], [41.5, 62.5, 4], [39.4, 40, 0], [39, 14, 2]] });
  person(mk(O.cook, { coat: 0xf08ab0 }), { x: 0, z: 0, st: 2, speed: 1.0, path: [[16.5, 11.4, 2], [24, 11.8, 1.5], [33, 11.4, 2], [24, 11.8, 0]] });
  person(mk(O.angler, { coat: 0xb56bd9, hatCol: 0xf4efe2 }), { x: 26.1, z: 26.3, face: 0, pose: 'fish', st: 2 });
  person(mk(O.angler, { coat: 0x3f8f8a, hatCol: 0xd9c79a }), { x: 26.2, y: J3.y, z: J3.z, face: HP, pose: 'fish', st: 2 });
  person(mk(O.navigator, { coat: 0xc4573a, hat: 'bucket', hatCol: 0xf4efe2 }), { x: 0, z: 0, st: 2, speed: 1.05, path: [[-6.5, 14, 2], [-6.5, 28, 1.5], [-6.5, 37, 2.5], [-6.5, 22, 0]] });
  person(mk(O.merchant, { coat: 0x4fa85a, hat: 'none', hair: 0x3e2a1e }), { x: 0.4, z: 12.6, face: HP, pose: 'idle', st: 2 });
  // Stage 3: electrified trading port — loading quay crew, Power House engineer, modernized shops & tavern patrons
  person(mk(O.deckhand, { coat: 0x2f6f8f, hatCol: 0xf2c230 }), { x: 67.6, y: QY, z: 6.4, face: 0.8, pose: 'haul', st: 3 });
  person(mk(O.engineer, { coat: 0x7a3a3a }), { x: 62.2, y: QY, z: 3.6, face: PI * 0.1, pose: 'idle', st: 3 });
  person(mk(O.merchant, { coat: 0xe0a83a, hatCol: 0x34506b }), { x: 0, z: 0, st: 3, speed: 1.0, path: [[58.2, 10.5, 2], [62, 9.6, 1], [66.4, 8.2, 3], [62, 9.6, 0], [57.6, 11.2, 0], [56.3, 4.5, 2]] });
  person(mk(O.engineer, { coat: 0x2c3e50, hat: 'cap', hatCol: 0xe0a83a }), { x: 47.4, y: T2, z: -7.5, face: 0.4, pose: 'idle', st: 3 });
  person(mk(O.cook, { coat: 0x3f8f8a, hat: 'none', hair: 0x4a3525 }), { x: 14.8, y: QY, z: 3.1, face: 0.2, pose: 'idle', st: 3 });
  person(mk(O.harpooner, { coat: 0x8c3a30 }), { x: 8.6, y: QY, z: 22.8, face: -0.9, pose: 'idle', alt: 'cheer', st: 3 });
  person(mk(O.merchant, { coat: 0x7fae6e, hatCol: 0x2f5f6a }), { x: 0, z: 0, st: 3, speed: 1.15, path: [[14, -6.4, 1.5], [29, -6.4, 1], [44, -6.4, 2.5], [29, -6.4, 0]] });
  // Stage 4: modern industrial harbour — dry dock crew, breakwater strollers, mole angler, Maritime Exchange patrons
  person(mk(O.engineer, { coat: 0xe0a83a, hat: 'cap', hatCol: 0x2c3e50 }), { x: 43.28, y: QY, z: 9.15, face: HP, pose: 'haul', st: 4 });
  person(mk(O.deckhand, { coat: 0x34506b, hatCol: 0xe8502e }), { x: 0, z: 0, st: 4, speed: 1.1, path: [[65.4, 15, 1.5], [65.4, 26, 2], [65.4, 38, 3], [65.4, 26, 0]] });
  person(mk(O.angler, { coat: 0x2f7fb8, hatCol: 0xf4efe2 }), { x: 64.5, y: QY, z: 34.5, face: -HP, pose: 'fish', st: 4 });
  person(mk(O.merchant, { coat: 0x5c3a5e, hat: 'captain', hatCol: 0x22323f }), { x: 0, z: 0, st: 4, speed: 1.05, path: [[-6.5, 44, 2.5], [-6.5, 32, 1], [-6.5, 18, 2], [-6.5, 32, 0]] });
  person(mk(O.deckhand, { coat: 0xb5443a, hat: 'bandana', hatCol: 0xf4efe2 }), { x: 65.2, y: QY, z: 20.5, face: -HP, pose: 'haul', st: 4 });
  person(mk(O.cook, { coat: 0xe08a6a, hat: 'none', hair: 0x6a4428 }), { x: 0, z: 0, st: 4, speed: 1.05, path: [[4.45, 3.65, 2], [8, 2.95, 0], [10.9, 4.9, 1], [11.2, 8.4, 0], [8.7, 11.1, 1], [4.8, 10.9, 0], [2.9, 8, 1], [3, 5.8, 0]] });
  // Stage 5: capital of the coast — festival crowd cheering across the plaza, quays, pier, breakwater & north ridge
  person(mk(O.cook, { coat: 0xd94a6a, hat: 'none', hair: 0x8a5a30 }), { x: 10.4, z: 3.6, face: -0.6, pose: 'idle', alt: 'cheer', st: 5 });
  person(mk(O.deckhand, { coat: 0x3a8f5a }), { x: 3.4, z: 10.2, face: PI * 0.8, pose: 'cheer', st: 5 });
  person(mk(O.merchant, { coat: 0x6a4a9a, hatCol: 0xf2c230 }), { x: 27.2, z: 12.4, face: PI, pose: 'idle', alt: 'cheer', st: 5 });
  person(mk(O.angler, { coat: 0xe8a030 }), { x: 33.4, z: 12.6, face: PI, pose: 'cheer', st: 5 });
  person(mk(O.player, { coat: 0x2f7fb8, hatCol: 0xf2c230 }), { x: 12.46, z: 24.85, face: HP, pose: 'cheer', s: 0.72, st: 5 });
  person(mk(O.engineer, { coat: 0xb5443a, hat: 'bandana', hatCol: 0xf4efe2 }), { x: 12.2, z: 27.6, face: HP, pose: 'idle', alt: 'cheer', st: 5 });
  person(mk(O.navigator, { coat: 0x2f8f5a, hat: 'bucket', hatCol: 0xf2c230 }), { x: 65.4, y: QY, z: 40.5, face: -0.6, pose: 'idle', alt: 'cheer', st: 5 });
  person(mk(O.player, { coat: 0xf08ab0, hatCol: 0xf4efe2 }), { x: 39.2, z: 16.5, face: 0.2, pose: 'cheer', s: 0.72, st: 5 });
  // Northern ridge & bandstand strollers (Stages 3-5)
  person(mk(O.merchant, { coat: 0x3f8f8a, hatCol: 0xf4efe2 }), { x: 0, z: 0, st: 3, speed: 1.0, path: [[-6.5, -6.5, 2], [-14.2, -8.5, 1.5], [-20.5, -21.0, 2], [-13.5, -24.5, 1.5], [-3.0, -25.0, 2], [-2.0, -13.5, 1.5], [-2.0, -6.2, 2]] });
  person(mk(O.cook, { coat: 0xd9822b, hat: 'none', hair: 0x4a3020 }), { x: -7.5, y: terrainH(-7.5, -18.5) + 0.68, z: -18.5, face: 0.3, pose: 'idle', alt: 'cheer', st: 3 });
  person(mk(O.navigator, { coat: 0x7a2f3a, hat: 'captain', hatCol: 0x22323f }), { x: -11.4, y: terrainH(-11.4, -29.8) + 0.14, z: -29.8, face: 0.2, pose: 'idle', st: 4 });
  person(mk(O.merchant, { coat: 0xf2c230, hatCol: 0x2f5f8a }), { x: 0, z: 0, st: 4, speed: 1.05, path: [[14.4, -7.2, 1.5], [14.0, -18.5, 1.5], [6.0, -24.0, 2], [-6.5, -25.5, 2], [6.0, -24.0, 1], [14.0, -18.5, 1]] });
  // Each expansion seats one more diner. The counter moves with the facade.
  const sushiDiners = [
    mk(O.merchant, { coat: 0xe8506e, hat: 'none', hair: 0x222228 }),
    mk(O.deckhand, { coat: 0x2f7fb8, hatCol: 0xf4efe2 }),
    mk(O.cook, { coat: 0xf2c230, hat: 'none', hair: 0x5a3a24 }),
  ].map((outfit, i) => {
    const ch = person(outfit, { x: SUSHI_AT.x + stools[i], y: T2 + 0.55, z: SUSHI_AT.z, face: PI, pose: 'sit', st: 99 });
    ch.animate(0.1, 'sit');
    ch.group.getObjectByName('shadow').visible = false;
    return ch;
  });
  // Stage 0 regulars: kid on pier head, tavern regular (st 1), bench sitter
  person(mk(O.player, { coat: 0xe8502e, hatCol: 0xe8502e }), { x: 41.3, z: 61.6, face: HP * 0.8, pose: 'idle', alt: 'cheer', s: 0.72 });
  if (ctx.seats.length) { const s = ctx.seats[0], tbl = ctx.seats[1]; person(mk(O.harpooner, { coat: 0x34506b }), { x: s.x, z: s.z, y: QY, face: Math.atan2(tbl.x - s.x, tbl.z - s.z), pose: 'sit', st: 1 }); }
  person(mk(O.navigator, { coat: 0x8a5a86, hat: 'bucket', hatCol: 0xf4efe2, beard: 0 }), { x: 5.6, z: 12.55, y: QY - 0.02, face: PI, pose: 'sit' });

  // ------------------------------------------------------------------------
  function update(dt, t, env = {}) {
    const sea = env.sea, night = env.night ?? 0, windDir = env.windDir ?? 0.6, wind = env.wind ?? 0.3, fog = env.fog ?? 0;
    const dist = env.dist ?? 0, ashore = !!env.ashore, at = env.at;
    // The lighthouse beacon stays visible far out across the sea even after the harbour buildings cull out
    const fogBk = clamp((fog - 0.25) * 1.4, 0, 0.72);
    const bk = Math.max(clamp((night - 0.22) / 0.36, 0, 1), fogBk);
    beacon.visible = (ashore || dist < 760) && bk > 0;
    beam.visible = beacon.visible;
    if (beam.visible) {
      const a = t * 0.52, sx = Math.sin(a), cz = Math.cos(a);
      beam.rotation.y = a;
      const farFade = 1 - clamp((dist - 520) / 240, 0, 1);
      const farBoost = lerp(1.0, 1.55, clamp((dist - 80) / 240, 0, 1)) * (1 + fog * 0.4);
      const baseOp = (ashore ? 0.14 : 0.23) * bk * farFade * farBoost;
      beamMat.uniforms.uOp.value = baseOp;
      beamCoreMat.uniforms.uOp.value = baseOp * 0.78;
      // Slide each sweeping world light along its 420m shaft to match the viewer's distance so far-off boats catch the sweep
      const bx = ctx.beamAt.x, bz = ctx.beamAt.z;
      const proj = at ? (at.x - bx) * sx + (at.z - bz) * cz : 36;
      const d1 = clamp(proj > 0 ? proj : 36, 26, 370);
      const d2 = clamp(proj < 0 ? -proj : 36, 26, 370);
      beamL1.x = bx + sx * d1; beamL1.z = bz + cz * d1; beamL1.range = lerp(22, 42, clamp((d1 - 36) / 280, 0, 1)); beamL1.power = 0.85 * bk * farFade;
      beamL2.x = bx - sx * d2; beamL2.z = bz - cz * d2; beamL2.range = lerp(22, 42, clamp((d2 - 36) / 280, 0, 1)); beamL2.power = 0.85 * bk * farFade;
      sea?.uniforms.uBeam.value.set(bx, bz, a, bk * farFade);   // the sweep on the water (render/water.js)
    } else {
      beamL1.power = beamL2.power = 0;
      if (sea) sea.uniforms.uBeam.value.w = 0;
    }
    group.visible = ashore || dist < 420;
    if (!group.visible) return;
    if (!ashore && dist > 220) return;

    square.update(t);
    clock(env.hour ?? 12, ROW.on);
    const dusk = night > 0.2;
    for (let i = 0; i < flames.length; i++) flames[i].visible = flameOn[i] && dusk;
    oldCoreGlow.visible = !ROW.on && dusk;
    stage2Glow.visible = J3.on && dusk;
    stage3Glow.visible = ROW.on && dusk;
    stage4Glow.visible = dryOn && dusk;
    stage5Glow.visible = festOn && dusk;
    for (let i = 1; i <= 3; i++) if (sushiGlows[i]) sushiGlows[i].visible = sushiTier === i && dusk;
    radioLamp.visible = dryOn && dusk && Math.sin(t * 3.6) > -0.15;
    const neonGain = lerp(0.88, 1.55, clamp((night - 0.1) / 0.55, 0, 1));
    for (let i = 0; i < neonMats.length; i++) neonMats[i].color.setScalar(neonGain);
    const wx = Math.sin(windDir), wz = Math.cos(windDir);

    for (const p of people) {
      const g2 = p.ch.group;
      if (!g2.visible) continue;
      if (p.path) {
        if (p.wait > 0) { p.wait -= dt; p.ch.animate(dt, 'idle'); continue; }
        const n = p.path.length, a = p.path[p.i], c = p.path[(p.i + 1) % n];
        const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
        p.t += dt * p.speed;
        let x, z;
        if (p.t >= len) { p.t = 0; p.i = (p.i + 1) % n; p.wait = c[2] ?? 0; x = c[0]; z = c[1]; } else { x = a[0] + dx * p.t / len; z = a[1] + dz * p.t / len; }
        const gy = groundY(x, z);
        g2.position.set(x, g2.position.y + (gy - g2.position.y) * Math.min(1, dt * 12), z);
        g2.rotation.y += angDiff(g2.rotation.y, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
        p.ch.animate(dt, 'walk', p.speed / 1.3);
      } else if (p.alt) {
        p.ch.animate(dt, Math.sin(t * 0.45 + p.clock) > 0.55 ? p.alt : p.pose);
      } else p.ch.animate(dt, p.pose);
    }

    for (let i = 0; i < moored.length; i++) {
      const m = moored[i];
      if (!m.group.visible) {
        const o0 = i * 12;
        for (let j = 0; j < 12; j++) ropePos[o0 + j] = 0;
        continue;
      }
      const half = m.L * 0.4, hbw = m.ship.B * 0.42;
      let h0, hb, hs, hp, hst;
      if (sea) {
        h0 = sea.height(m.x, m.z);
        hb = sea.height(m.x + m.sh * half, m.z + m.ch * half);
        hs = sea.height(m.x - m.sh * half, m.z - m.ch * half);
        hp = sea.height(m.x + m.ch * hbw, m.z - m.sh * hbw);
        hst = sea.height(m.x - m.ch * hbw, m.z + m.sh * hbw);
      } else { h0 = Math.sin(t * 0.9 + m.ph) * 0.08; hb = hs = hp = hst = h0; }
      const y = (h0 * 2 + hb + hs + hp + hst) / 6;
      m.group.position.y = y;
      m.group.rotation.x = clamp(-Math.atan2(hb - hs, half * 2), -0.22, 0.22);
      m.group.rotation.z = clamp(Math.atan2(hp - hst, hbw * 2), -0.22, 0.22);
      if (m.parts.flag) waveFlag(m.parts.flag, t + m.ph, windDir - m.h, wind);
      for (let k = 0; k < 2; k++) {
        const lz = (k ? -1 : 1) * m.L * 0.36, o = i * 12 + k * 6, tie = m.tie[k];
        ropePos[o] = tie[0]; ropePos[o + 1] = tie[1]; ropePos[o + 2] = tie[2];
        ropePos[o + 3] = m.x + lz * m.sh; ropePos[o + 4] = y + m.free * 1.05; ropePos[o + 5] = m.z + lz * m.ch;
      }
    }
    ropeGeo.attributes.position.needsUpdate = true;

    // animate live harbour approach traffic boats on outer shipping lanes
    for (let i = 0; i < traffic.length; i++) {
      const tb = traffic[i];
      if (!tb.active) continue;
      const a = tb.ph + t * tb.omega;
      const ca = Math.cos(a), sa = Math.sin(a);
      const x = tb.cx + ca * tb.rx, z = tb.cz + sa * tb.rz;
      const vx = -sa * tb.rx * tb.omega, vz = ca * tb.rz * tb.omega;
      const h = Math.atan2(vx, vz), sh = Math.sin(h), ch = Math.cos(h);
      const half = tb.ship.L * 0.38, hbw = tb.ship.B * 0.4;
      let h0 = 0, hb = 0, hs = 0, hp = 0, hst = 0;
      if (sea) {
        h0 = sea.height(x, z);
        hb = sea.height(x + sh * half, z + ch * half);
        hs = sea.height(x - sh * half, z - ch * half);
        hp = sea.height(x + ch * hbw, z - sh * hbw);
        hst = sea.height(x - ch * hbw, z + sh * hbw);
      }
      tb.group.position.set(x, (h0 * 2 + hb + hs + hp + hst) / 6, z);
      tb.group.rotation.y = h;
      tb.group.rotation.x = clamp(-Math.atan2(hb - hs, half * 2), -0.18, 0.18);
      tb.group.rotation.z = clamp(Math.atan2(hp - hst, hbw * 2), -0.18, 0.18);
      tb.nav.visible = dusk;
      if (tb.parts.flag) waveFlag(tb.parts.flag, t + tb.ph, windDir - h, wind + 0.35);
      tb.hull.x = x; tb.hull.z = z; tb.hull.heading = h; tb.hull.speed = tb.speed;
    }

    for (const bu of buoys) { bu.m.position.y = (sea ? sea.height(bu.x, bu.z) : 0) + Math.sin(t * 1.7 + bu.ph) * 0.03; bu.m.rotation.x = Math.sin(t * 1.1 + bu.ph) * 0.14; bu.m.rotation.z = Math.cos(t * 0.9 + bu.ph) * 0.14; bu.bc.visible = dusk && Math.sin(t * 2.1 + bu.ph) > 0.25; }

    if (stage.visible) pontoon.position.y = (sea ? sea.height(DOCK.x - 3, DOCK.z) : 0) * 0.8;
    STAGE.lift = stage.visible ? pontoon.position.y : 0;

    for (const f of flags) waveFlag(f, t, windDir, wind);
    sails.rotation.z -= dt * (0.25 + wind * 1.1);

    for (const s of puffs) {
      if (!s.m.visible) continue;
      const a = (t * 0.2 + s.off) % 1;
      const sc = s.sx * (0.35 + a * 1.25) * (a > 0.72 ? (1 - a) / 0.28 : 1) * Math.min(1, a * 8);
      s.m.position.set(s.p.x + wx * a * a * (2 + wind * 7) + Math.sin(a * 9 + s.off * 20) * 0.15, s.p.y + a * 3.6, s.p.z + wz * a * a * (2 + wind * 7));
      s.m.scale.setScalar(Math.max(0.001, sc));
    }

    for (const q of gulls) {
      const a = q.ph + t * q.sp, r = q.r * (1 + 0.18 * Math.sin(t * 0.23 + q.ph));
      const x = q.cx + Math.cos(a) * r, z = q.cz + Math.sin(a) * r;
      q.g.position.set(x, q.h + Math.sin(t * 0.6 + q.ph) * 1.6, z);
      const sg = q.sp > 0 ? 1 : -1;
      q.g.rotation.y = Math.atan2(-Math.sin(a) * sg, Math.cos(a) * sg);
      q.g.rotation.z = -sg * 0.3;
      const glide = Math.sin(t * 0.7 + q.ph * 3) > 0.2 ? 0.25 : 1;
      const f = Math.sin(t * 9 + q.ph) * 0.6 * glide + 0.15;
      q.wr.rotation.z = f; q.wl.rotation.z = -f;
    }
  }

  // ------------------------------------------------------------------------
  // Gameplay data
  // ------------------------------------------------------------------------
  const colliders = [
    { x: -13, z: -13, r: 40.5 }, { x: 40, z: -7, r: 22.5 }, { x: -7, z: 40, r: 22.5 },
    { x: LH.x, z: LH.z, r: 10.5 }, { x: 57, z: 8, r: 6.5 }, { x: 8, z: 57, r: 6.5 },
    { x: 50, z: 19, r: 7.5 }, { x: 50, z: 11, r: 6 },
  ];
  for (const c of [18, 25.5, 33, 40.5, 48, 54]) { colliders.push({ x: c, z: 7.6, r: 7 }); colliders.push({ x: 7.6, z: c, r: 7 }); }
  for (let z = 16.5; z <= 64.5; z += 4) colliders.push({ x: 40.2, z, r: 2.75 });
  colliders.push({ x: 36.4, z: 61.5, r: 4.6 }, { x: 35.4, z: 64.4, r: 2.6 }, { x: 35.4, z: 58.6, r: 2.6 });
  for (let x = 15.5; x <= 27.5; x += 3) colliders.push({ x, z: J1.z, r: 1.7 });
  for (let z = 15.5; z <= 26.5; z += 2.75) colliders.push({ x: J2.x, z, r: 1.7 });
  for (const [x, z, s] of seaRocks) colliders.push({ x, z, r: s * 1.5 + 0.6 });
  for (const bu of buoys) colliders.push({ x: bu.x, z: bu.z, r: 0.6 });

  // Moored + traffic hulls handed to the water shader (`on: 0` hulls are ignored until their stage unlocks).
  const hulls = [...moored.map((m) => m.hull), ...traffic.map((tb) => tb.hull)];

  // Lantern lights: every lamp post and door lamp, plus the few things that
  // really glow. The renderer picks the nearest ones to the view each frame.
  const WARM = [0xffc27a, 0xffcb88, 0xffd294, 0xffd9a0];
  const lampLights = ctx.lamps.map((p, i) => ({ x: r2(p.x), y: r2(p.y), z: r2(p.z), color: WARM[(i * 7) % 4], range: 9 + ((i * 5) % 3), power: 1, quest: !!p.quest }));
  const otherLights = [];
  ctx.doorLamps.forEach((p, i) => otherLights.push({ x: r2(p.x), y: r2(p.y), z: r2(p.z), color: WARM[(i * 3 + 1) % 4], range: 5, power: 0.7 }));
  otherLights.push(
    { x: 7, y: QY + 5, z: 7, color: 0xffc27a, range: 26, power: 0.35, st: 1 },                   // soft fill over the plaza
    { x: 22.5, y: QY + 2.4, z: 7.6, color: 0xffd9a0, range: 9, power: 0.8, st: 1 },              // fish market, under the awning
    { x: 50, y: QY + 2.2, z: 7.8, color: 0xff9a4a, range: 9, power: 0.8 },                       // shipyard forge glowing in the doorway
    { x: 7.4, y: QY + 2.2, z: 45.5, color: 0xffd294, range: 7, power: 0.7, st: 1 },              // tackle shop windows
    { x: 7.6, y: QY + 2.0, z: 24.5, color: 0xffb866, range: 7, power: 0.7 },                     // tavern windows
    { x: PIER.hx0 + 0.55, y: QY + 2.75, z: PIER.z1 - 1.4, color: 0x8dffb0, range: 6, power: 0.6, steady: true }, // pier-head beacon
    { x: r2(ctx.beamAt.x), y: r2(ctx.beamAt.y), z: r2(ctx.beamAt.z), color: 0xffe9a0, range: 20, power: 1.1, steady: true }, // lighthouse lantern
    beamL1, beamL2,
  );
  // the lit panes of the street lamps: one small mesh each, so a lamp can stand dark (and they burn only after dusk)
  const fl = new Builder();
  fl.layer('glow');
  fl.box(0, -0.135, 0, 0.264, 0.2, 0.264, 0xffd98a);          // brightest low down, round the wick
  fl.box(0, 0.065, 0, 0.264, 0.15, 0.264, 0xffbf5e);
  const flameGeo = fl.build({ castShadow: false }).children[0].geometry;
  const flames = ctx.lamps.map((p) => { const m = new THREE.Mesh(flameGeo, MAT.glow); m.position.set(p.x, p.y, p.z); m.castShadow = false; group.add(m); return m; });
  const flameOn = flames.map(() => true);

  // town stage 2 bunting: quays, terrace & long pier pennants (unlocked once the town revives)
  const pierLamps = ctx.lamps.filter((p) => p.x > 37 && p.x < 43.5 && p.z > 15).sort((a, b) => a.z - b.z);
  const b2 = new Builder();
  for (let i = 0; i + 1 < pierLamps.length; i++) { const a = pierLamps[i], c = pierLamps[i + 1]; bunting(b2, [a.x, a.y - 0.36, a.z], [c.x, c.y - 0.36, c.z], 0.45); }
  bunting(b2, [13.2, QY + 3.16, 13.2], [20, QY + 3.16, 12.9]); bunting(b2, [13.2, QY + 3.16, 13.2], [12.9, QY + 3.16, 20]);
  bunting(b2, [12.9, QY + 3.16, 20], [6.4, QY + 5.6, 20], 0.5); bunting(b2, [12.9, QY + 3.16, 28], [6.4, QY + 5.6, 26.5], 0.5);
  bunting(b2, [31, QY + 3.16, 12.9], [36.5, QY + 3.16, 12.9], 0.4); bunting(b2, [36.5, QY + 3.16, 12.9], [36.1, QY + 8.5, 6.15], 0.6);
  bunting(b2, [12.9, QY + 3.16, 33], [12.9, QY + 3.16, 44], 0.7);
  bunting(b2, [12, T2 + 2.86, -5], [22, T2 + 2.86, -5], 0.6); bunting(b2, [-5, T2 + 2.86, 12], [-5, T2 + 2.86, 22], 0.6);
  const stage2 = b2.build({ castShadow: false }); group.add(markCoast(stage2));

  // Quay edges and pier decks as world XZ boxes (centre + half extents) for the sea to lap against.
  const box = (xa, xb, za, zb) => ({ x: r2((xa + xb) / 2), z: r2((za + zb) / 2), hx: r2((xb - xa) / 2), hz: r2((zb - za) / 2) });
  // timber on piles: the sea goes through under it and does not break on it (world/surf.js)
  const piled = (q) => { q.noSurf = true; return q; };
  const quays = [
    // the two quay legs: only their basin-side edge touches water, the other three lie inland
    box(-8, 57.5, -8, Q),                                        // land behind the quay leg along z = Q
    box(-8, Q, Q, 57.5),                                         // land behind the quay leg along x = Q
    piled(box(PIER.x0, PIER.x1, Q, PIER.z1)),                    // main pier
    piled(box(PIER.hx0, PIER.x1, PIER.hz0, PIER.z1)),            // pier head
    piled(box(J1.x0, J1.x1, J1.z - J1.hw, J1.z + J1.hw)),        // side jetty along +X
    piled(box(J2.x - J2.hw, J2.x + J2.hw, J2.z0, J2.z1)),        // side jetty along +Z
    box(SLIP.x0, SLIP.x1, Q, 19.6),                              // slipway, down to where it meets the water
  ];
  // the parts of later town stages, handed to the sea only while they stand
  const rowQuay = box(ROW.x0, ROW.x1, ROW.z0, ROW.z1), j3Quay = piled(box(J3.x0, J3.x1, J3.z - J3.hw, J3.z + J3.hw)), moleQuay = box(MOLE.x0, MOLE.x1, MOLE.z0, MOLE.z1);
  const setQuay = (q, on) => { const i = quays.indexOf(q); if (on && i < 0) quays.push(q); else if (!on && i >= 0) quays.splice(i, 1); };
  const setCols = (list, on) => { for (const c of list) { const i = colliders.indexOf(c); if (on && i < 0) colliders.push(c); else if (!on && i >= 0) colliders.splice(i, 1); } };

  const lights = [];
  function syncSushi() {
    for (let i = 0; i < sushiMeshes.length; i++) {
      const show = i === 0 ? (curStage >= 1 && sushiTier === 0) : (sushiTier === i);
      if (sushiMeshes[i].visible !== show) { sushiMeshes[i].visible = show; townRev++; }
      if (i > 0 && sushiGlows[i] && !show) sushiGlows[i].visible = false;
    }
    sushiDiners.forEach((ch, i) => {
      ch.group.visible = i < sushiTier;
      ch.group.position.z = SUSHI_AT.z + stoolZ(sushiTier);
    });
    const hasL = lights.includes(sushiLight);
    if (sushiTier >= 1 && !hasL) lights.push(sushiLight);
    else if (sushiTier < 1 && hasL) lights.splice(lights.indexOf(sushiLight), 1);
  }
  function setSushiTier(tier = 0) {
    const t = clamp(Math.floor(tier), 0, 3);
    if (t === sushiTier) { syncSushi(); return; }
    sushiTier = t;
    syncSushi();
  }

  // Which street lamps burn (lit(i, lamp) -> bool; all of them by default) and how lively the town is.
  function setStage(n = 9, lit = null) {
    curStage = n;
    square.setStage(Math.min(n, 5));
    lights.length = 0;
    if (stage1On !== n >= 1) { stage1On = stage1.visible = n >= 1; townRev++; }
    stage2.visible = n >= 2;
    stage0Plots2.visible = n < 2;
    stage1Frames.visible = n === 1;
    stage0Plots3.visible = n < 3;
    const showOld = n < 3;
    if (oldCore.visible !== showOld) { oldCore.visible = showOld; townRev++; }
    const showS2Old = n === 2;
    if (stage2OldOnly.visible !== showS2Old) { stage2OldOnly.visible = showS2Old; townRev++; }
    if (J3.on !== n >= 2) {
      J3.on = stage2j.visible = n >= 2; townRev++; setQuay(j3Quay, J3.on);
      setCols(j3Colliders, J3.on);
    }
    if (ROW.on !== n >= 3) {
      ROW.on = stage3.visible = n >= 3; townRev++; setQuay(rowQuay, ROW.on);
      setCols(rowColliders, ROW.on);
    }
    if (dryOn !== n >= 4) {
      dryOn = MOLE.on = stage4.visible = n >= 4; townRev++; setQuay(moleQuay, dryOn);
      setCols(dryColliders, dryOn);
    }
    if (festOn !== n >= 5) {
      festOn = stage5.visible = n >= 5; townRev++;
      setCols([statueCollider], festOn);
    }
    if (!showOld) oldCoreGlow.visible = false;
    if (!J3.on) stage2Glow.visible = false;
    if (!ROW.on) stage3Glow.visible = false;
    if (!dryOn) { stage4Glow.visible = false; radioLamp.visible = false; }
    if (!festOn) stage5Glow.visible = false;

    if (showOld) for (const l of oldCoreLights) lights.push(l);
    if (J3.on) for (const l of stage2Lights) lights.push(l);
    if (ROW.on) for (const l of rowLights) lights.push(l);
    if (dryOn) for (const l of dryLights) lights.push(l);
    if (festOn) for (const l of stage5Lights) lights.push(l);
    lampLights.forEach((l, i) => { const on = lit ? !!lit(i, l) : true; flameOn[i] = on; flames[i].visible = on; if (on) lights.push(l); });
    for (const l of otherLights) if ((l.st ?? 0) <= n) lights.push(l);

    for (const m of moored) {
      const on = m.st <= n;
      m.group.visible = on;
      m.hull.on = on ? 1 : 0;
      setCols(m.colliders, on);
    }
    for (const tb of traffic) {
      tb.active = tb.st <= n;
      tb.group.visible = tb.active;
      tb.hull.on = tb.active ? 1 : 0;
      if (!tb.active) tb.hull.speed = 0;
    }
    for (const p of people) if (p.st < 90) p.ch.group.visible = p.st <= n;
    for (const s of puffs) s.m.visible = s.st <= n;
    syncSushi();
  }
  setStage();

  const pl = ctx.places;
  const P2 = (v) => ({ x: +v.x.toFixed(2), z: +v.z.toFixed(2) });
  return {
    group,
    beacon,
    update,
    colliders,
    isles: ISLES.map((c) => ({ ...c })),
    dock: { ...DOCK },
    lights,           // [{ x, y, z, color, range, power }] lamp posts, door lamps and a few glows
    hulls,            // [{ x, z, heading, L, B, speed }] moored & traffic boats
    quays,            // [{ x, z, hx, hz }] quay edges, piers, jetties, slipway (world XZ boxes)
    places: { market: P2(pl.market), shipyard: P2(pl.shipyard), tackle: P2(pl.tackle), tavern: P2(pl.tavern), office: P2(pl.office), lighthouse: P2(pl.lighthouse), sushi: P2(pl.sushi) },
    groundY,          // (x, z) -> walkable height of quay / piers / terrain
    town,             // the merged static town mesh (the walk grid is cut from it)
    lamps: lampLights, // street lamps, in the order setStage()'s lit() sees them
    setStage,         // (stage, lit?) how far the town has recovered, and which street lamps burn
    setSushiTier,     // (tier 0..3) visual upgrade level of the player's own Saltwhistle Sushi restaurant
    setHull,          // (p) how much of the hull on the slip is planked, 0..1
    townRev: () => townRev, // bumped when a stage adds or takes away buildings (the walk grid is cut again)
    setDockBeam,      // optional: size the floating landing stage at the berth to the docked ship's beam
    stage: STAGE,     // the landing stage as people walk it: { x, z, w, top, lift, rev }
    row: ROW,         // stage 3 warehouse loading quay: { x0, x1, z0, z1, on }
    stats: { tris },
  };
}

// The same pieces, for the other ports out at sea (world/ports.js) and the town's later stages.
export { C as HARBOR_COLORS, QY, townhouse, shopSign, signMesh, stall, crate, barrel, sack, bollard, piling, lampPost, roundTree, bush, ropeCoil, stoneWall, awning, rock as harborRock, flowers, planter, bench, crabPots, fishCrate };
