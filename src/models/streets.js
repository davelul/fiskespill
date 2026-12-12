// The same masons and sailmakers work on both arms of the quay. Bake details
// into the existing stage meshes so the walk grid and shadows change together.
import { SURF } from '../render/builder.js';

const dark = 0x254353, pine = 0x176666, gold = 0xeab452, peach = 0xffe2ae;
const oak = 0x8d542c, timber = 0x5b3b2b, red = 0xc53e2d;
const petals = [0xf36541, 0xffca35, 0xffe8de, 0xe96795];
const hp = Math.PI / 2;

// A short length of trailing foliage. Seeded by position, also fits the small
// boxes on the high street. Local +Z points out over the lip.
function flowers(b, x, y, z, count, seed, trail = false) {
  b.with(SURF.LEAF, () => {
    for (let i = 0; i < count; i++) {
      const a = x + (i - (count - 1) / 2) * 0.43, k = i + seed;
      const h = y + 0.1 * Math.cos(k * 2.2);
      b.sphere(a, h, z, 0.4, k % 2 ? 0x549245 : 0x7dba45, 5, 0.31, 0.37, { rings: 3, botColor: 0x285946 });
      if (trail) for (let j = 0; j < (k * 7 % 5) + 1; j++) {
        b.sphere(a + 0.06 * Math.sin(j), h - 0.22 * j - 0.2, z + 0.15, 0.26 - j * 0.034, j % 2 ? 0x487938 : 0x3a6d3b, 4, 0.27, 0.17, { rings: 2 });
      }
      for (let j = 0; j < 2; j++) b.sphere(a + (j ? 0.13 : -0.1), h + (j ? 0.25 : 0.06), z + (j ? 0.13 : 0.32), 0.116, petals[(seed + Math.floor(i / 3) + j) % 4], 5, 0.135, 0.12, { rings: 2 });
    }
  });
}

export function villageGreen(b, H) {
  for (const [x, z, s, k] of [
    [-9.6, 1, 1.48, 1], [-10.9, 4.4, 1.04, 3], [-15.8, -3.4, 1.28, 0],
    [-19, -5, 0.95, 4], [-24, 2.8, 1.4, 3], [-21.5, 5, 0.98, 1],
    [1.5, -14.6, 1.38, 3], [5.7, -15.8, 1, 0], [11.7, -11.8, 1.12, 4],
    [17.6, -21.4, 1.2, 0], [21.5, -19.6, 1.5, 1], [-19, 23, 1.35, 4],
  ]) H.roundTree(b, x, H.terrainH(x, z), z, s, k);
  // Windbreaks behind the last of the old cottages.
  for (const west of [false, true]) {
    for (let i = 0; i < 8; i++) {
      const u = 16.4 + 0.28 * Math.sin(i), v = -17.4 - i * 0.68;
      const x = west ? v : u, z = west ? u : v;
      b.sphere(x, H.terrainH(x, z), z, 0.61, i % 2 ? 0x718e2f : 0x48813f, 5, 0.78, 0.62, { rings: 3 });
    }
  }
}

// Frames occupy the very foundations the new houses will rise on.
export function raiseFrames(b, H, x, w) {
  for (const west of [false, true]) {
    b.push().move(west ? -12 : x, H.T2 + 0.25, west ? x : -12).rotY(west ? hp : 0);
    const r = w / 2 - 0.21;
    b.with(SURF.WOOD, () => {
      for (const z of [-3.24, 0, 3.24]) {
        for (const side of [-1, 1]) {
          b.box(side * r, 0, z, 0.18, 2.8, 0.18, oak);
          b.beam([side * (r + 0.26), 2.55, z], [0, 4.28, z], 0.145, 0xc28a4c, 4);
          b.beam([side * r, 1.78, z], [side * (r - 0.87), 2.64, z], 0.1, timber, 4);
        }
        b.box(0, 2.6, z, w, 0.16, 0.2, timber);
      }
      for (const side of [-1, 1]) b.box(side * r, 2.76, 0, 0.22, 0.15, 7, oak);
      b.box(0, 4.14, 0, 0.16, 0.18, 7, timber);
      for (let i = 0; i < 4; i++) b.box(0, 0.24 + i * 0.25, -3.39, w - 0.26, 0.24, 0.09, i % 2 ? 0xb6804b : 0xa47241);
    });
    b.pop();
  }
}

// Symmetric flights, old lamps retained. Local x is distance along the wall.
function flight(b, west, y, draw) {
  b.push().move(0, y, 0).rotY(west ? hp : 0);
  draw(west ? -1 : 1);
  b.pop();
}

export function gardenStairs(b, H, stairs) {
  const { a0, a1, lo, hi, rise, run } = stairs, n = Math.round((lo - hi) / run);
  for (const west of [false, true]) flight(b, west, H.QY, s => {
    for (const x of [s * (a0 - 0.22), s * (a1 + 0.22)]) {
      for (let i = 0; i < n; i++) {
        const h = (i + 1) * rise, z = lo - (i + 0.5) * run;
        b.box(x, h + 0.5, z, 0.46, 0.087, run, pine);
        b.box(x + (Math.abs(x) < a0 ? s : -s) * 0.42, h, z, 0.12, 0.019, run, dark);
        if (i % 3 === 0) {
          b.cyl(x, h + 0.58, z, 0.062, 0.052, 0.42, dark, 6);
          b.sphere(x, h + 1, z, 0.101, gold, 6);
        }
      }
      b.beam([x, rise + 0.97, lo - run / 2], [x, rise * n + 0.97, hi + run / 2], 0.069, gold, 6);
    }
    for (const [u, l] of [[-1.15, 11], [9.7, 12], [14.3, 6]]) {
      b.box(s * u, 3.38, -3.56, l * 0.43, 0.34, 0.52, 0x994f33);
      flowers(b, s * u, 3.79, -3.39, l, west ? 2 : 1, true);
    }
    b.cyl(s * 8.08, 0.04, -2.3, 1.04, 1.18, 0.48, dark, 10);
    b.cyl(s * 8.08, 0.5, -2.3, 1.2, 1.2, 0.12, peach, 10, { topColor: 0x614229 });
    H.roundTree(b, s * 8.08, 0.59, -2.3, 1.18, west ? 4 : 2);
    flowers(b, s * 8.08, 0.67, -1.61, 4, 0);
  });
}

// A continuous blue kerb with brass studs leads from the pier to the stalls.
export function quayWalk(b, H) {
  for (const west of [false, true]) flight(b, west, H.QY, s => {
    for (let i = 0; i < (west ? 42 : 34); i++) {
      const x = s * (12.5 + i);
      b.box(x, 0.04, 11.68, 0.98, 0.034, 0.32, i % 3 ? pine : dark);
      if (i % 3 === 0) b.cyl(x, 0.074, 11.68, 0.11, 0.11, 0.014, gold, 6);
    }
    for (const d of [11.43, 11.91]) b.box(s * (west ? 33 : 29), 0.044, d, west ? 42 : 34, 0.023, 0.1, peach);
  });
}

export function innGarden(b, H) {
  // Leave the entrance and its sign open between the two table awnings.
  for (const z of [19.56, 26]) {
    b.push().move(9.23, H.QY, z).rotY(hp);
    const w = z < 22 ? 2.04 : 1.38;
    H.awning(b, -w, w, 3.94, -1.62, 3.35, 1.71, 0xbe592d, peach, 0.57, 0.22);
    for (const side of [-1, 1]) b.beam([side * w, 3.08, -1.49], [side * w, 3.94, -1.49], 0.07, timber, 5);
    flowers(b, 0, 3.23, 1.61, z < 22 ? 9 : 6, 1, true);
    b.pop();
  }
  for (const [x, z, yaw] of [[22.5, 6.43, 0], [6.44, 45.5, hp]]) {
    b.push().move(x, H.QY, z).rotY(yaw);
    for (const side of [-1, 1]) {
      const u = side * (yaw ? 3.66 : 5);
      b.box(u, 4.07, 0.04, 1.72, 0.3, 0.41, oak);
      flowers(b, u, 4.45, 0.08, 4, 2);
    }
    b.pop();
  }
}

// Glass lights set into the compass and the arcade of the working pier.
export function harbourLights(b, bg, H) {
  bg.layer('glow');
  for (let i = 0; i < 16; i++) {
    const a = (i + 0.5) * Math.PI / 8, x = 7 + 4.72 * Math.sin(a), z = 7 + 4.72 * Math.cos(a);
    b.cyl(x, H.QY + 0.059, z, 0.18, 0.154, 0.045, dark, 8);
    bg.cyl(x, H.QY + 0.102, z, 0.124, 0.124, 0.016, 0xffd26e, 8);
    bg.sphere(7 + 2.06 * Math.sin(a), H.QY + 0.73, 7 + 2.06 * Math.cos(a), 0.09, 0x82fff5, 5, 0.04, 0.09);
  }
  for (const z of [22, 33, 44, 54]) {
    for (const s of [-1, 1]) {
      const x = 39.95 + s * 1.61;
      b.beam([x + s * 0.52, H.QY + 2.55, z], [x - s * 0.63, H.QY + 3.95, z], 0.12, gold, 4);
      b.cyl(x, H.QY + 3.1, z, 0.23, 0.23, 0.49, dark, 6);
      bg.cyl(x, H.QY + 3.18, z, 0.243, 0.243, 0.33, 0xffdf91, 6);
    }
  }
  bg.layer('main');
}

// Suspended paper lanterns over the vendors, held up by real flagstaffs.
export function lanternFair(b, bg, H) {
  bg.layer('glow');
  for (const west of [false, true]) {
    const point = (x, y, z) => west ? [z, H.QY + y, x] : [x, H.QY + y, z];
    const start = west ? 7.09 : 9.38;
    for (const x of [start, 14.23]) {
      b.cyl(...point(x, 0, 1.5), 0.112, 0.077, 5.63, pine, 8);
      for (const h of [0, 0.49, 4.9, 5.48]) b.cyl(...point(x, h, 1.5), 0.16, 0.16, 0.14, gold, 8);
      b.sphere(...point(x, 5.72, 1.5), 0.186, gold, 7);
    }
    const at = t => point(start + t * (14.23 - start), 5.4 - 3.2 * t * (1 - t), 1.5);
    for (let i = 1; i <= 12; i++) {
      b.beam(at((i - 1) / 12), at(i / 12), 0.033, timber, 4);
      if (i % 2 === 0) continue;
      const [x, y, z] = at(i / 12);
      const c = i % 4 === 1 ? red : gold;
      b.cyl(x, y - 0.87, z, 0.047, 0.03, 0.86, gold, 5);
      b.sphere(x, y - 0.4, z, 0.28, c, 8, 0.34, 0.28);
      bg.sphere(x, y - 0.4, z, 0.287, c === red ? 0xff6232 : 0xffd36c, 8, 0.346, 0.287);
      for (const d of [0.12, 0.7]) b.cyl(x, y - d - 0.04, z, 0.163, 0.163, 0.08, dark, 8);
    }
  }
  bg.layer('main');
}
