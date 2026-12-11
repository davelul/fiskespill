// Phase G: the islands of the wide sea. One template for every island you can step ashore on, dressed for the
// sea it stands in (sand and palms near home, shingle and pines in the kelp, heather in Storm Reach, snow up
// north, black basalt and glowing caps in the Trench, pale stone and old bones round the Maw). Bird rocks you
// only look at. And the few special islands: a hermit's knoll, two traders' stalls, two ruins, an old light.
// Every island has a flat top at the quay height QY, so people stand and treasure lies at a height we know.

import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { rockInto, palm, pine } from './props.js';
import { settle, cormorant, penguins } from './critters.js';
import { townhouse, stall, crate, barrel, sack, bush, ropeCoil, lampPost, QY } from './harbor.js';
import { shade, TAU, makeRng } from '../util.js';

// How each sea dresses its islands. shore/top: colours; ss/ts: surface of the beach and the top (all walkable).
const LOOK = {
  1: { shore: 0xe8d49a, top: 0x6fbf5a, ss: SURF.SAND, ts: SURF.GRASS, tree: 'palm', rock: 0x8a8f93 },
  2: { shore: 0xe8d49a, top: 0x78b85a, ss: SURF.SAND, ts: SURF.GRASS, tree: 'palm', rock: 0x8a8f93 },
  3: { shore: 0xf0dcaa, top: 0x6cc25e, ss: SURF.SAND, ts: SURF.GRASS, tree: 'palm', rock: 0x9a948a },
  4: { shore: 0x9a9a8a, top: 0x4f7a5a, ss: SURF.DIRT, ts: SURF.GRASS, tree: 'pine', rock: 0x5a6658 },
  5: { shore: 0xeadcb0, top: 0x8cbf6a, ss: SURF.SAND, ts: SURF.GRASS, tree: 'palm', rock: 0x9a9a92, sparse: true },
  6: { shore: 0x5a5e5c, top: 0x6a5a62, ss: SURF.DIRT, ts: SURF.GRASS, tree: 'dead', rock: 0x4a5258 },
  7: { shore: 0x6a7078, top: 0xf2f7fa, ss: SURF.DIRT, ts: SURF.SNOW, tree: 'snowpine', rock: 0x3a3e44 },
  8: { shore: 0x34384a, top: 0x2e4250, ss: SURF.DIRT, ts: SURF.DIRT, tree: 'cap', rock: 0x1c1e28 },
  9: { shore: 0x8a8090, top: 0x4a3a52, ss: SURF.DIRT, ts: SURF.GRASS, tree: 'bone', rock: 0x2a2440 },
};
export const isleLook = (zid) => LOOK[zid] ?? LOOK[1];

// A ragged ring of n points.
function ring(rnd, n, rad, y, wob) {
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const rr = rad * (1 + Math.sin(a * 3 + 0.7) * wob * 0.4 + (rnd() - 0.5) * wob * 0.5); return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
}

// The ground: beach from the waterline up to a flat top at QY.
function ground(b, rnd, L, R, n = 18) {
  const r0 = ring(rnd, n, R, -0.9, 0.16), r1 = ring(rnd, n, R * 0.82, 0.55, 0.12), r2 = ring(rnd, n, R * 0.62, QY - 0.06, 0.08), r3 = ring(rnd, n, R * 0.3, QY, 0.02);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.surf(L.ss).quad(r0[i], r0[j], r1[j], r1[i], shade(L.shore, 0.9 + rnd() * 0.12));
    b.surf(i % 4 ? L.ts : L.ss).quad(r1[i], r1[j], r2[j], r2[i], i % 4 ? shade(L.top, 0.88 + rnd() * 0.12) : shade(L.shore, 1.04));
    b.surf(L.ts).quad(r2[i], r2[j], r3[j], r3[i], shade(L.top, 0.96 + rnd() * 0.1));
  }
  b.surf(L.ts).poly(r3, shade(L.top, 1.04));
  b.surf(0);
}

function deadTree(b, x, y, z, h, rnd) {
  b.with(SURF.WOOD, () => {
    b.beam([x, y, z], [x + 0.2, y + h, z - 0.1], 0.16, 0x4a4038, 5, 0.06);
    for (let k = 0; k < 3; k++) { const a = rnd() * TAU, yy = y + h * (0.5 + k * 0.15); b.beam([x + 0.1, yy, z], [x + Math.cos(a) * h * 0.35, yy + h * 0.2, z + Math.sin(a) * h * 0.35], 0.05, 0x4a4038, 4, 0.02); }
  });
}
function glowCap(b, x, y, z, s, col) {
  b.cyl(x, y, z, 0.07 * s, 0.05 * s, 0.5 * s, 0x2a3a3a, 5);
  b.layer('glow').sphere(x, y + 0.5 * s, z, 0.32 * s, col, 6, 0.14 * s, 0.32 * s, { rings: 3 }).layer('main');
}
function rib(b, x, y, z, a, h) {
  const dx = Math.cos(a), dz = Math.sin(a);
  for (let k = -2; k <= 2; k++) {
    const ox = -dz * k * 0.9, oz = dx * k * 0.9, hh = h * (1 - Math.abs(k) * 0.12);
    b.beam([x + ox - dx * 1.3, y - 0.2, z + oz - dz * 1.3], [x + ox - dx * 0.4, y + hh, z + oz - dz * 0.4], 0.1, 0xe8e0cc, 4, 0.07);
    b.beam([x + ox - dx * 0.4, y + hh, z + oz - dz * 0.4], [x + ox + dx * 0.8, y + hh * 0.6, z + oz + dz * 0.8], 0.07, 0xe0d8c2, 4, 0.04);
  }
}

// Trees, bushes and stones round the edge of the top. The middle (inside keep * R) stays clear for treasure.
function dress(b, rnd, L, zid, R, keep = 0.36, count = null) {
  const n = count ?? (L.sparse ? 2 + Math.floor(rnd() * 2) : 4 + Math.floor(rnd() * 3));
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, d = R * (keep + 0.04 + rnd() * 0.18), x = Math.cos(a) * d, z = Math.sin(a) * d, h = 3 + rnd() * 2.4;
    if (L.tree === 'palm') palm(b, x, QY - 0.1, z, h, rnd);
    else if (L.tree === 'pine') pine(b, x, QY - 0.1, z, h + 0.6);
    else if (L.tree === 'snowpine') { pine(b, x, QY - 0.1, z, h, 0x2f5a4a); b.with(SURF.SNOW, () => b.cyl(x, QY - 0.1 + h * 0.62, z, h * 0.16, 0.05, h * 0.26, 0xf4f8fa, 5)); }
    else if (L.tree === 'dead') deadTree(b, x, QY - 0.1, z, h * 0.8, rnd);
    else if (L.tree === 'cap') for (let k = 0; k < 3; k++) glowCap(b, x + (rnd() - 0.5) * 1.6, QY - 0.05, z + (rnd() - 0.5) * 1.6, 0.8 + rnd() * 1.1, k % 2 ? 0x5affd9 : 0x7aa8ff);
    else if (L.tree === 'bone') rib(b, x, QY, z, rnd() * TAU, 2.2 + rnd() * 1.2);
  }
  // low growth: bushes in the warm seas, heather in the storm, nothing in the snow
  const tufts = zid === 7 ? 2 : 7 + Math.floor(rnd() * 5);
  for (let i = 0; i < tufts; i++) {
    const a = rnd() * TAU, d = R * (keep + 0.08 + rnd() * 0.2), x = Math.cos(a) * d, z = Math.sin(a) * d;
    const col = zid === 6 ? [0x7a4a6a, 0x8a6a3a, 0x5a6a4a][i % 3] : zid >= 8 ? 0x2a3a4a : shade(L.top, 0.8);
    bush(b, x, QY - 0.15, z, 0.45 + rnd() * 0.4, col);
  }
  for (let i = 0; i < 4; i++) { const a = rnd() * TAU, d = R * (0.66 + rnd() * 0.18); rockInto(b, Math.cos(a) * d, 0.3, Math.sin(a) * d, 0.5 + rnd() * 0.7, 0.6 + rnd() * 0.7, L.rock, rnd); }
}

// An island you can step ashore on. R: radius at the waterline (11 to 20 m).
export function buildIsle(rnd, zid, R) {
  const b = new Builder(), L = isleLook(zid);
  ground(b, rnd, L, R);
  // a crag or two off the middle (the middle stays flat for treasure)
  for (let i = 0, k = 1 + Math.floor(rnd() * 2); i < k; i++) {
    const a = rnd() * TAU, d = R * (0.4 + rnd() * 0.12), x = Math.cos(a) * d, z = Math.sin(a) * d, r = R * (0.08 + rnd() * 0.05);
    rockInto(b, x, QY - 0.4, z, r, 1.4 + rnd() * 1.6, L.rock, rnd);
    rockInto(b, x + r * 1.2, QY - 0.4, z + r * 0.5, r * 0.6, 0.8 + rnd() * 0.8, L.rock, rnd);
  }
  dress(b, rnd, L, zid, R);
  if (zid === 6 && rnd() < 0.5) { b.with(SURF.MASON, () => { b.box(R * 0.45, QY - 0.2, -R * 0.2, 0.8, 1.6, 0.8, 0x6a6e70); b.box(R * 0.45, QY + 1.4, -R * 0.2, 1.1, 0.25, 1.1, 0x5a5e60); }); }   // an old cairn
  return { group: b.build(), r: R * 0.8, isle: 1, isleR: R };
}

// A rock where the birds sit. Not one you can land on.
export function skerry(rnd, zid) {
  const b = new Builder(), L = isleLook(zid), n = 3 + Math.floor(rnd() * 3);
  let R = 0;
  const tops = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, d = i ? 2 + rnd() * 3.2 : 0, r = i ? 0.9 + rnd() * 1.3 : 2 + rnd() * 1.4, h = r * (0.9 + rnd() * 0.9);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    rockInto(b, x, 0, z, r, h, L.rock, rnd);
    tops.push([x, h, z, r]);
    R = Math.max(R, d + r * 0.85);
    // white streaks where the birds have been
    if (zid !== 7) b.sphere(x, h - 0.02, z, r * 0.32, 0xe8e6dc, 6, 0.06, r * 0.32, { rings: 2 });
  }
  const out = { group: b.build(), r: R, isle: 0.35 }, d6 = makeRng(Math.floor(R * 9973) + 11);
  if (zid === 7) { const p = penguins(d6, R, tops[0][1] - 0.2); settle(out, [p]); out.fauna = 'penguin'; return out; }
  const birds = [];
  for (const [x, h, z, r] of tops) {
    if (d6() < 0.35) continue;
    const c = cormorant(d6); c.group.position.set(x + (d6() - 0.5) * r * 0.4, h - 0.05, z + (d6() - 0.5) * r * 0.4); birds.push(c);
  }
  if (birds.length) { settle(out, birds); out.fauna = 'cormorant'; }
  return out;
}

// ---- the special islands -------------------------------------------------------------------------------
// Each returns the island plus spots in island space: { people: { id: [x, z, face, pose] }, stall, search, door }.

const SPECIAL_R = 19;

function hermitKnoll(rnd, zid) {
  const b = new Builder(), L = isleLook(zid), ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  ground(b, rnd, L, SPECIAL_R);
  // a low stone cottage with a turf roof, a vegetable patch and a fire ring
  townhouse(b, ctx, { x: -2, y: QY, z: -5.5, w: 4.6, d: 4, floors: 1, fh: 2.3, wall: 0xb8ad96, roof: 0x6a8a4a, door: 0x5a3a24, shut: 0x5a3a24, boxes: false, seed: 3, gable: 'front', rh: 1.9, dormers: false, smoke: true });
  for (let i = 0; i < 4; i++) b.with(SURF.DIRT, () => b.box(4.5, QY - 0.02, -6 + i * 1.1, 3, 0.12, 0.7, 0x6a4a30));
  for (let i = 0; i < 9; i++) bush(b, 3.4 + (i % 3) * 1.1, QY, -6 + Math.floor(i / 3) * 1.1, 0.28, 0x5aa04a);
  for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; b.with(SURF.MASON, () => b.box(-4 + Math.cos(a) * 0.8, QY - 0.05, 2.5 + Math.sin(a) * 0.8, 0.35, 0.3, 0.35, 0x7a7670)); }
  b.beam([-4.4, QY, 2.3], [-3.6, QY + 0.2, 2.7], 0.06, 0x5a3a24, 4); b.beam([-4.3, QY, 2.8], [-3.7, QY + 0.2, 2.2], 0.06, 0x5a3a24, 4);
  // his rowing boat, turned over on the beach
  b.push().move(6, 0.75, 9).rotY(0.6);
  b.with(SURF.HULL, () => b.sphere(0, 0, 0, 0.9, 0x3f6f8a, 6, 0.45, 2.1, { rings: 3 }));
  b.pop();
  dress(b, rnd, L, zid, SPECIAL_R, 0.52, 3);
  return { group: b.build(), r: SPECIAL_R * 0.8, isle: 1, isleR: SPECIAL_R, spots: { people: { ambrose: [-2.6, -2.4, 0.3, 'idle'] } } };
}

function traderRest(rnd, zid, who) {
  const b = new Builder(), L = isleLook(zid), ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  ground(b, rnd, L, SPECIAL_R);
  const [ca, cb] = who === 'orla' ? [0x6a2a5a, 0xe8c15a] : [0x2f6f4a, 0xf4efe2];
  // the stall and the goods stacked round it, a tent behind, a lamp on a post
  b.push().move(0, 0, -1).rotY(0); stall(b, 0, 0, 0, ca, cb, 2); b.pop();
  b.push().move(-1.5, QY, -6.5);
  b.with(SURF.CLOTH, () => { b.quad([-2.6, 0, 2.2], [2.6, 0, 2.2], [2.6, 2.6, 0], [-2.6, 2.6, 0], ca); b.quad([2.6, 0, -2.2], [-2.6, 0, -2.2], [-2.6, 2.6, 0], [2.6, 2.6, 0], shade(ca, 0.85)); });
  b.with(SURF.CLOTH, () => { b.tri([-2.6, 0, 2.2], [-2.6, 2.6, 0], [-2.6, 0, -2.2], cb); b.tri([2.6, 0, -2.2], [2.6, 2.6, 0], [2.6, 0, 2.2], cb); });
  b.pop();
  for (let i = 0; i < 4; i++) crate(b, 3.2 + (i % 2) * 0.7, QY + Math.floor(i / 2) * 0.55, -1.5 + (i % 2) * 0.2, 0.6);
  barrel(b, -3.3, QY, -1.2); barrel(b, -3.0, QY, -0.4, 0.3, 0.8, 0x7a5236); sack(b, -2.4, QY, 0.6); sack(b, 2.4, QY, 0.8, 0xd9c07a);
  ropeCoil(b, 1.6, QY, 1.6);
  lampPost(b, ctx, 3.8, QY, 1.6, 2.8);
  // a bright flag on a pole, so you see the stall from the water
  b.box(-4.6, QY, 2.6, 0.1, 6.5, 0.1, 0x5a3a24);
  b.with(SURF.CLOTH, () => b.quad([-4.55, QY + 6.4, 2.6], [-2.6, QY + 6.1, 2.6], [-2.6, QY + 5.2, 2.6], [-4.55, QY + 5.4, 2.6], cb));
  dress(b, rnd, L, zid, SPECIAL_R, 0.5, 3);
  return { group: b.build(), r: SPECIAL_R * 0.8, isle: 1, isleR: SPECIAL_R, lamps: ctx.lamps, spots: { people: { [who]: [0, -2.1, 0, 'idle'] }, stall: [0, 0.6] } };
}

function ruins(rnd, zid) {
  const b = new Builder(), L = isleLook(zid), dark = zid >= 8, stone = dark ? 0x3a3a48 : 0xb8ad96;
  ground(b, rnd, L, SPECIAL_R);
  // the walls of a little chapel, roofless, the arch of its door still standing
  const wall = (x, z, len, h, rot) => b.push().move(x, QY - 0.3, z).rotY(rot).with(SURF.MASON, () => { b.box(0, 0, 0, len, h, 0.7, shade(stone, 0.92 + rnd() * 0.1)); for (let k = 0; k < Math.floor(len / 0.9); k++) if (rnd() < 0.6) b.box(-len / 2 + 0.45 + k * 0.9, h, 0, 0.6, 0.3 + rnd() * 0.4, 0.7, stone); }).pop();
  wall(0, -6, 9, 3.4, 0); wall(-4.5, -2.5, 7, 2.2, Math.PI / 2); wall(4.5, -3.5, 5, 1.4, Math.PI / 2); wall(-2.5, 1, 4, 1.1, 0);
  b.with(SURF.MASON, () => { b.box(2.2, QY - 0.3, 1, 0.7, 3.2, 0.7, stone); b.box(4.2, QY - 0.3, 1, 0.7, 3.2, 0.7, stone); b.box(3.2, QY + 2.9, 1, 2.7, 0.6, 0.7, stone); });
  // fallen columns and blocks in the grass
  for (let i = 0; i < 6; i++) b.with(SURF.MASON, () => b.box(-6 + rnd() * 12, QY - 0.1, -9 + rnd() * 6, 0.6 + rnd() * 0.6, 0.4 + rnd() * 0.3, 0.6 + rnd() * 0.5, shade(stone, 0.85 + rnd() * 0.1)));
  b.push().move(-1.5, QY + 0.35, -3.6).rotZ(Math.PI / 2); b.with(SURF.MASON, () => b.cyl(0, -1.6, 0, 0.35, 0.35, 3.2, stone, 8)); b.pop();
  if (dark) for (let i = 0; i < 6; i++) glowCap(b, -5 + rnd() * 10, QY - 0.05, -8 + rnd() * 8, 0.6 + rnd() * 0.6, i % 2 ? 0x5affd9 : 0x9a7aff);
  dress(b, rnd, L, zid, SPECIAL_R, 0.55, 2);
  return { group: b.build(), r: SPECIAL_R * 0.8, isle: 1, isleR: SPECIAL_R, spots: { search: [[-3.2, -4.6], [2.8, -4.8], [-3.6, 0]] } };
}

const DARK_GLASS = new THREE.MeshBasicMaterial({ color: 0x23303a });
export const LIT_GLASS = new THREE.MeshBasicMaterial({ color: 0xffe2a0, toneMapped: false });
export { DARK_GLASS };
function oldLight(rnd, zid) {
  const b = new Builder(), L = isleLook(zid);
  ground(b, rnd, L, SPECIAL_R);
  // a tall stone tower, weathered grey with a faded black band, its door on the landing side
  b.push().move(0, QY - 0.2, -4);
  b.with(SURF.MASON, () => b.cyl(0, 0, 0, 2.6, 2.9, 0.8, 0x7a7e82, 12));
  b.with(SURF.PLASTER, () => b.cyl(0, 0.8, 0, 1.75, 2.35, 11, 0xd6d0c2, 12));
  b.cyl(0, 6.2, 0, 1.95, 2.02, 1.4, 0x2a2e33, 12);
  b.cyl(0, 11.8, 0, 2.3, 2.3, 0.22, 0x3b3f45, 12);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; b.box(Math.cos(a) * 2.15, 12, Math.sin(a) * 2.15, 0.06, 0.7, 0.06, 0x3b3f45); }
  b.cyl(0, 13.8, 0, 1.2, 0.2, 1, 0x3b3f45, 10); b.sphere(0, 14.9, 0, 0.16, 0x3b3f45, 5);
  b.box(0, 0.8, 2.3, 1, 1.9, 0.2, 0x4a3424);
  for (const y of [4, 8]) b.box(0, 0.8 + y, 1.95, 0.5, 0.8, 0.12, 0x34506b);
  b.pop();
  // the keeper's cottage, long empty
  const ctx = { smoke: [], flagAt: [], lamps: [], signs: [], doorLamps: [], gullSpots: [], seats: [], places: {} };
  townhouse(b, ctx, { x: 6, y: QY, z: -5, w: 4, d: 3.6, floors: 1, fh: 2.3, wall: 0xc9c2b0, roof: 0x5a5e60, door: 0x4a3424, shut: 0x4a4a4a, boxes: false, seed: 5, gable: 'front', rh: 1.6, dormers: false, smoke: false });
  dress(b, rnd, L, zid, SPECIAL_R, 0.55, 2);
  const group = b.build();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.9, 10), DARK_GLASS);
  glass.position.set(0, QY - 0.2 + 12.9, -4); group.add(glass);
  return { group, glass, r: SPECIAL_R * 0.8, isle: 1, isleR: SPECIAL_R, spots: { door: [0, -1.2] }, lampY: QY + 12.7, lampZ: -4 };
}

export function buildSpecial(sp, rnd, zid) {
  if (sp.kind === 'hermit') return hermitKnoll(rnd, zid);
  if (sp.kind === 'trader') return traderRest(rnd, zid, sp.who);
  if (sp.kind === 'ruins') return ruins(rnd, zid);
  return oldLight(rnd, zid);
}

// The X on the ground where a map says to dig: two crossed red strokes on a little mound.
export function xMark() {
  const b = new Builder();
  b.sphere(0, -0.03, 0, 0.8, 0x8a6a46, 7, 0.14, 0.8, { rings: 2 });
  b.push().rotY(Math.PI / 4);
  b.box(0, 0.07, 0, 1.3, 0.06, 0.24, 0xc43b2e); b.box(0, 0.07, 0, 0.24, 0.06, 1.3, 0xc43b2e);
  b.pop();
  const m = b.build({ castShadow: false });
  m.userData.noWalkBlock = true;
  return m;
}
// An open chest of gold on a heap of dug earth.
export function openChest() {
  const b = new Builder();
  b.sphere(0, 0, 0, 1.1, 0x6a4a30, 7, 0.3, 1.1, { rings: 2 });
  b.box(0, 0.1, 0, 0.9, 0.5, 0.6, 0x7a4a26);
  for (const x of [-0.3, 0.3]) b.box(x, 0.1, 0, 0.08, 0.52, 0.64, 0x3b3f45);
  b.push().move(0, 0.6, -0.3).rotX(-1.1); b.box(0, 0, 0, 0.94, 0.08, 0.62, 0x8c5a2e); b.pop();
  for (let i = 0; i < 9; i++) b.sphere(-0.3 + (i % 3) * 0.3, 0.58 + (i % 2) * 0.03, -0.15 + Math.floor(i / 3) * 0.15, 0.12, 0xf2c230, 5, 0.05, 0.12, { rings: 2 });
  const m = b.build();
  m.userData.noWalkBlock = true;
  return m;
}
