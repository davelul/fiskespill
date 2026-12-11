// Fixed places at sea that the story sends you to: Pip's island with the chest, two sandbars where the
// seals haul out, and the Teeth, a cluster of rocks off the west side where Amos wants marker buoys.
// They are props like the random ones the world scatters (rocks, islets, sandbars), only always in the
// same spot, so the world gathers them into its collision and island lists the same way.
// Also: the things you do there with E (dig up a chest, lay a buoy), with a gold marker over each.

import * as THREE from 'three';
import { Builder, SURF, disposeObject } from '../render/builder.js';
import { PROPS } from '../models/props.js';
import { settle, baskingSeal } from '../models/critters.js';
import { ZONES } from '../data/zones.js';
import { G } from '../game/state.js';
import { makeRng, TAU, atBearing, shade } from '../util.js';

// The new world (phase D, 11 Dec 2026): every fixed place stands where Petter's map puts it, by compass
// bearing and distance from Saltwhistle (north is straight up the screen).
const FROST = atBearing(5, 12600), LANTERN = atBearing(245, 12400), MAW = atBearing(190, 17600), CORAL = atBearing(140, 3400);
const near = (p, deg, m) => { const o = atBearing(deg, m); return { x: p.x + o.x, z: p.z + o.z }; };   // m metres from p, on bearing deg
const REEF = near(CORAL, 180, 700);

export const PLACES = {
  bottleIsle: { ...atBearing(130, 1150), name: 'Bottle Isle', kind: 'islet' },
  northBar: { ...atBearing(0, 625), name: 'North Bar', kind: 'sandbar', wreck: 'logsNorth' },   // halved 11 Dec (Petter): too far for the dinghy
  gannetBar: { ...atBearing(45, 800), name: 'Gannet Bar', kind: 'sandbar', wreck: 'logsGannet' },
  teeth: { ...atBearing(285, 1250), name: 'the Teeth', kind: 'rocks' },
  // chapter 3, out in Coral Gardens (built by world/ports.js)
  coralQuay: { ...atBearing(140, 3400), name: 'Coral Quay', kind: 'port' },
  reef: { ...REEF, name: 'Pike Reef', kind: 'reef' },
  // chapter 4: Hattie's smelter at the edge of the open blue (built by world/ironholm.js), and Amos's outer light
  ironholm: { ...atBearing(315, 5600), name: 'Ironholm', kind: 'port' },
  outerLight: { ...atBearing(338, 5000), name: 'Marrow Rock', kind: 'tower' },
  // chapter 5: three wrecks in the open blue (quest 35), and where the two lifeboats drift in Storm Reach (quest 32)
  wreckA: { ...atBearing(100, 8000), name: 'a herring drifter', kind: 'wreck' },
  wreckB: { ...atBearing(240, 7800), name: 'the Marigold', kind: 'wreck' },
  wreckC: { ...atBearing(170, 8600), name: 'a torn-off wheelhouse', kind: 'wreck' },
  lifeA: { ...atBearing(72, 10800), name: 'the first lifeboat', kind: 'drift' },
  lifeB: { ...atBearing(84, 11500), name: 'the second lifeboat', kind: 'drift' },
  // chapter 6: Dr. Frost's station in the Frostfang Sea (world/frostfang.js), his supply boat frozen into the pack
  // ice south of it (quest 39, world/ice.js), the ice lantern east of it (quest 41) and where he wants ice cores (43)
  frostfang: { ...FROST, name: 'Frostfang Station', kind: 'port' },
  ptarmigan: {
    ...atBearing(12, 11300), h: 2.2, name: 'the Ptarmigan', kind: 'drift', ship: 'cutter', boat: 'Ptarmigan',
    col: { hull: 0x2f4a3a, bottom: 0x7a2b24, stripe: 0xe8e0cc, deck: 0xb08a5a, cabin: 0xe8e0cc, roof: 0x7a2b24, trim: 0x22323f },
    skipper: { name: 'Agnes', outfit: { coat: 0x7a2b24, pants: 0x2a2a2e, skin: 0xe6b58c, hat: 'beanie', hatCol: 0xe8e0cc, hair: 0x9a9a94, boots: 0x2a2a2e } },
  },
  iceLantern: { x: FROST.x + 60, z: FROST.z - 60, name: 'the ice lantern', kind: 'lantern' },
  coreA: { ...atBearing(352, 14600), name: 'the first core', kind: 'core' },
  coreB: { ...atBearing(25, 15000), name: 'the second core', kind: 'core' },
  coreC: { ...atBearing(348, 11200), name: 'the old pack ice', kind: 'core' },
  // chapter 7: the lightship anchored over the Midnight Trench (world/lightship.js), three heaps of old bones in
  // the abyss where Dr. Wren wants samples (quest 47), and the Maw itself (quest 49)
  lightship: { ...LANTERN, name: 'The Last Lantern', kind: 'port' },
  boneA: { ...atBearing(165, 14600), name: 'the rib field', kind: 'bones' },
  boneB: { ...atBearing(210, 15400), name: 'the great skull', kind: 'bones' },
  boneC: { ...atBearing(190, 13000), name: 'the spine', kind: 'bones' },
  maw: { ...MAW, name: 'the Maw', kind: 'maw' },
};
// where Mayor Brine wants soundings taken (quest 15)
export const SURVEY_SPOTS = {
  reefNorth: { ...near(REEF, 0, 300), name: 'the north edge of the reef' },
  reefEast: { ...near(CORAL, 90, 480), name: 'the eastern shoals' },
  reefSouth: { ...near(REEF, 180, 260), name: 'the southern bommies' },
  // the torn nets Nell sends you to look at (quest 23): they float there while she wants them found
  netA: { ...atBearing(355, 4900), name: 'the first net', net: true },
  netB: { ...atBearing(10, 5000), name: 'the second net', net: true },
  netC: { ...atBearing(345, 5200), name: 'the third net', net: true },
  // Dr. Wren's three great kelp forests (quest 25), which stay on the chart once found
  kelpWest: { ...atBearing(270, 5400), name: 'the Western Forest', kelp: true },
  kelpNorth: { ...atBearing(20, 5600), name: 'the Northern Forest', kelp: true },
  kelpEast: { ...atBearing(95, 5200), name: 'the Eastern Forest', kelp: true },
  // where Meg wants the edge of the open blue charted (quest 26)
  edgeNorth: { ...atBearing(0, 7400), name: 'the northern edge' },
  edgeWest: { ...atBearing(270, 7400), name: 'the western edge' },
  // where Molly wants the Frostfang Sea charted (quest 37)
  frostA: { ...atBearing(30, 12500), name: 'the eastern bergs' },
  frostB: { ...atBearing(330, 12800), name: 'the western floes' },
  frostC: { ...atBearing(10, 11200), name: 'the edge of the pack' },
  // the glow weed Meg wants for the Abyss Explorer's lamps (quest 44): it shows while she wants it
  weedA: { ...atBearing(260, 13500), name: 'a glow weed bed', weed: true },
  weedB: { ...atBearing(285, 14500), name: 'a glow weed bed', weed: true },
  weedC: { ...atBearing(300, 12500), name: 'a glow weed bed', weed: true },
};
// where the Keeper wants lamp buoys, a lit lane from the lightship toward the Maw (quest 46)
export const LANE_SPOTS = [0.16, 0.32, 0.48, 0.64, 0.8].map((f) => { const p = atBearing(245 - 55 * f, 12400 + 5200 * f); return [p.x, p.z]; });
// where Amos wants his four buoys: round the Teeth, one on each side
const TEETH = atBearing(285, 1250);
export const BUOY_SPOTS = [[0, -22], [22, 0], [0, 22], [-22, 0]].map(([dx, dz]) => [TEETH.x + dx, TEETH.z + dz]);

const GOLD = 0xffcf5c;
const MARK_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
function marker() {
  const b = new Builder();
  b.cyl(0, 0, 0, 0.03, 0.55, 0.7, 0xc9a24a, 4); b.cyl(0, 0.7, 0, 0.55, 0.03, 0.7, GOLD, 4);
  const m = b.mesh(MARK_MAT, false); m.renderOrder = 10; m.visible = false; m.scale.setScalar(1.8);
  m.layers.set(2);
  return m;
}
function digMarkMesh() {
  const b = new Builder();
  // Subtle sandy mound + two crossed weathered planks / crimson painted X on the ground
  b.sphere(0, -0.02, 0, 0.78, 0xd8be82, 7, 0.16, 0.78, { rings: 2 });
  b.push().rotY(Math.PI / 4);
  b.box(0, 0.06, 0, 1.25, 0.08, 0.22, 0xc43b2e);
  b.box(0, 0.06, 0, 0.22, 0.08, 1.25, 0xc43b2e);
  b.pop();
  const m = b.mesh();
  m.userData.noWalkBlock = true;
  return m;
}
function chestMesh() {
  const b = new Builder();
  b.box(0, 0, 0, 0.9, 0.5, 0.6, 0x7a4a26); b.box(0, 0.5, 0, 0.94, 0.16, 0.64, 0x8c5a2e);
  for (const x of [-0.3, 0.3]) b.box(x, 0, 0, 0.08, 0.68, 0.66, 0x3b3f45);
  b.box(0, 0.36, 0.31, 0.14, 0.16, 0.04, 0xe8c15a);
  const m = b.mesh();
  m.userData.noWalkBlock = true;
  return m;
}

// A torn net adrift: a ring of corks round a dark, ragged patch of mesh, and a little flag on a float.
function tornNet(rnd) {
  const b = new Builder();
  for (let i = 0; i < 11; i++) {
    if (rnd() < 0.25) continue;                         // a gap where the net was bitten through
    const a = (i / 11) * TAU, r = 3.2 + rnd() * 0.8;
    b.sphere(Math.cos(a) * r, 0.08, Math.sin(a) * r, 0.22, i % 2 ? 0xe8a030 : 0xd9d2c0, 5, 0.16, 0.22, { rings: 3 });
  }
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU, r = rnd() * 2.6, w = 0.9 + rnd() * 1.4, d = 0.5 + rnd() * 0.9;
    b.push().move(Math.cos(a) * r, 0.04, Math.sin(a) * r).rotY(rnd() * TAU);
    b.quad([-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, 0, d / 2], [-w / 2, 0, d / 2], [0x3a4a3a, 0x4a5a42, 0x2f3a30][i % 3]);
    b.pop();
  }
  b.cyl(2.6, -0.1, 1.4, 0.18, 0.18, 0.5, 0xc0392b, 6); b.box(2.6, 0.4, 1.4, 0.05, 1.3, 0.05, 0x3a2a1a); b.box(2.82, 1.45, 1.4, 0.42, 0.28, 0.03, 0xf2c230);
  const m = b.build({ castShadow: false });
  m.userData.noWalkBlock = true;
  return m;
}

// The Merrow: Haskell's timber barge, driven aground by the Howl (quests 8 and 9). part 'whole' is the barge
// stranded on North Bar, heeled over on the sand; part 'bow' is the bow that broke away on the rocks by Gannet Bar.
function merrow(part, rnd) {
  const b = new Builder(), hull = 0x2f4a3a, bottom = 0x7a2b24, stripe = 0xe8e0cc, deck = 0x9a7a52, dark = 0x3a2a1e;
  const L = part === 'whole' ? 13 : 4.5, W = 4.2, H = 1.9;
  b.push();
  if (part === 'whole') b.move(0, 0.9, 0).rotZ(0.32).rotX(-0.07);          // heeled over, bow up on the sand
  else b.move(0, 0.7, 0).rotZ(-0.5).rotX(0.35);                             // the bow, jammed nose-up in the rocks
  // the sides: painted planks, rust-red below the waterline, a white stripe, a hole stove in on one side
  b.with(SURF.HULL, () => {
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const z0 = -L / 2 + (k * L) / 6, z1 = z0 + L / 6;
        if (part === 'whole' && sd === 1 && k === 2) continue;                // the hole
        b.box(sd * W / 2, -H / 2, (z0 + z1) / 2, 0.14, H * 0.45, L / 6, bottom);
        b.box(sd * W / 2, -H / 2 + H * 0.45, (z0 + z1) / 2, 0.14, H * 0.55, L / 6, k % 2 ? hull : shade(hull, 0.9));
      }
      b.box(sd * W / 2, H / 2 - 0.35, 0, 0.16, 0.14, L, stripe);
    }
    b.box(0, -H / 2, 0, W, 0.14, L, bottom);
  }, 0.8);
  // the raked bow, and (on the whole barge) a square stern
  b.push().move(0, -H / 2, L / 2);
  b.with(SURF.HULL, () => { b.quad([-W / 2, 0, 0], [W / 2, 0, 0], [W / 2 * 0.7, H, 1.6], [-W / 2 * 0.7, H, 1.6], bottom); for (const sd of [-1, 1]) b.quad([sd * W / 2, 0, 0], [sd * W / 2, H, 0], [sd * W / 2 * 0.7, H, 1.6], [sd * W / 2, 0, 0], hull); }, 0.8);
  b.pop();
  if (part === 'whole') b.with(SURF.HULL, () => b.box(0, -H / 2, -L / 2, W, H, 0.14, hull), 0.8);
  else for (let i = 0; i < 6; i++) b.with(SURF.WOOD, () => b.beam([(-W / 2) + i * 0.8, -H / 2, -L / 2], [(-W / 2) + i * 0.8 + (rnd() - 0.5) * 0.5, -H / 2 + 0.6 + rnd() * 1.2, -L / 2 - 0.5 - rnd() * 0.6], 0.07, dark, 4));   // torn-off ribs
  // the deck, with a few boards gone
  b.with(SURF.PLANK_H, () => { for (let k = 0; k < 7; k++) if (rnd() > 0.15) b.box(-W / 2 + 0.3 + (k * (W - 0.6)) / 6.5, H / 2 - 0.1, 0, (W - 0.6) / 7, 0.08, L - 0.2, shade(deck, 0.9 + rnd() * 0.12)); }, 0.6);
  if (part === 'whole') {
    // the little wheelhouse aft, its door hanging; the stump of the mast; what is left of her deck load
    b.with(SURF.PLANK_V, () => b.box(0, H / 2, -L / 2 + 1.6, 2.2, 1.9, 2, 0xd9cfb8), 0.6);
    b.box(0, H / 2 + 1.9, -L / 2 + 1.6, 2.5, 0.14, 2.3, 0x5a3a2a);
    for (const sd of [-1, 1]) b.box(sd * 1.11, H / 2 + 1, -L / 2 + 1.6, 0.04, 0.6, 1, 0x23303a);
    b.with(SURF.WOOD, () => { b.beam([0, H / 2, 1], [0.2, H / 2 + 3.4, 0.9], 0.14, dark, 6, 0.1); b.beam([0.2, H / 2 + 3.4, 0.9], [1.8, H / 2 + 2.6, 2.6], 0.08, dark, 5, 0.06); });
    for (let i = 0; i < 3; i++) b.push().move(-1 + i * 0.9, H / 2 + 0.3, 3).rotX(Math.PI / 2).with(SURF.WOOD, () => b.cyl(0, -2.6, 0, 0.3, 0.28, 5.2, 0x7a5a36, 7)).pop();
  }
  b.pop();
  return b.build();
}

// The outer light on Marrow Rock: a white stone tower with a red band and an iron lantern, dark until quest 29.
const DARK_GLASS = new THREE.MeshBasicMaterial({ color: 0x23303a });
const LIT_GLASS = new THREE.MeshBasicMaterial({ color: 0xffe2a0, toneMapped: false });
function towerMesh() {
  const b = new Builder();
  b.cyl(0, 0.6, 0, 1.9, 2.3, 1.2, 0x8a8f94, 10);
  b.cyl(0, 1.8, 0, 1.35, 1.75, 6.4, 0xeeeae0, 10);
  b.cyl(0, 5.0, 0, 1.4, 1.55, 1.1, 0xc0392b, 10);
  b.cyl(0, 8.2, 0, 1.75, 1.75, 0.2, 0x3b3f45, 10);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; b.box(Math.cos(a) * 1.65, 8.4, Math.sin(a) * 1.65, 0.05, 0.6, 0.05, 0x3b3f45); }
  b.cyl(0, 9.9, 0, 0.9, 0.2, 0.8, 0x3b3f45, 8); b.sphere(0, 10.8, 0, 0.14, 0x3b3f45, 5);
  b.box(0, 2.0, 1.52, 0.7, 1.3, 0.12, 0x34506b);
  const group = b.build();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.5, 8), DARK_GLASS);
  glass.position.y = 9.1; group.add(glass);
  return { group, glass };
}

// A bed of glow weed in the trench: pale stalks with lit tips, nodding on the swell (quest 44).
function glowWeed(rnd) {
  const b = new Builder();
  for (let i = 0; i < 26; i++) {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * 7, x = Math.cos(a) * d, z = Math.sin(a) * d, hgt = 0.4 + rnd() * 0.9;
    b.beam([x, -0.4, z], [x + (rnd() - 0.5) * 0.5, hgt, z + (rnd() - 0.5) * 0.5], 0.05, 0x1f4a4a, 4, 0.02);
    b.layer('glow').sphere(x, hgt + 0.06, z, 0.1 + rnd() * 0.06, i % 3 ? 0x5affd9 : 0x9affa0, 4).layer('main');
  }
  const m = b.build({ castShadow: false });
  m.userData.noWalkBlock = true;
  return m;
}
// A lamp buoy of the lane to the Maw: a tall float with a caged yellow lamp (quest 46).
function laneBuoy() {
  const b = new Builder();
  b.with(SURF.METAL, () => b.cyl(0, -0.6, 0, 0.8, 1.0, 1.1, 0xe8b830, 8), 0.7);
  b.cyl(0, 0.5, 0, 0.85, 0.85, 0.14, 0x2a2e33, 8);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; b.beam([Math.cos(a) * 0.6, 0.6, Math.sin(a) * 0.6], [0, 2.8, 0], 0.05, 0x2a2e33, 4); }
  b.cyl(0, 2.8, 0, 0.3, 0.3, 0.12, 0x2a2e33, 6);
  b.layer('glow').box(0, 2.95, 0, 0.36, 0.45, 0.36, 0xffd98a).layer('main');
  b.cyl(0, 3.4, 0, 0.32, 0.05, 0.22, 0x2a2e33, 6);
  return { group: b.build(), r: 1.0, isle: null, float: 0.9, light: { y: 3.0, color: 0xffd98a, range: 16 } };
}

// The ice lantern (quest 41): an iron lantern on a post, frozen into an ice ridge, so boats can find Frostfang.
function iceLanternMesh(rnd) {
  const b = new Builder();
  b.jit = 0.02;
  // the ridge: a heap of old blue ice, snow on top
  const cols = [0xeaf6fb, 0xd6eef7, 0xbfe3f2];
  b.with(SURF.ICE, () => { for (let i = 0; i < 7; i++) { const a = rnd() * TAU, d = i ? 1.6 + rnd() * 1.8 : 0, r = i ? 1.2 + rnd() * 1 : 2.6; b.sphere(Math.cos(a) * d, -0.3, Math.sin(a) * d, r, cols[i % 3], 6, (i ? 0.7 : 1.3) + rnd() * 0.4, r); } }, 1.4);
  b.with(SURF.SNOW, () => b.sphere(0, 0.7, 0, 1.6, 0xffffff, 6, 0.5, 1.6));
  // the post and the lantern
  b.cyl(0, 0.9, 0, 0.16, 0.12, 4.4, 0x3b3f45, 6);
  b.box(0, 5.2, 0, 1.1, 0.12, 1.1, 0x2a2e33);
  for (const [x, z] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) b.box(x, 5.3, z, 0.07, 1.0, 0.07, 0x2a2e33);
  b.cyl(0, 6.3, 0, 0.75, 0.1, 0.6, 0x2a2e33, 4); b.sphere(0, 6.95, 0, 0.1, 0x2a2e33, 4);
  const group = b.build();
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.8), DARK_GLASS);
  glass.position.y = 5.8; group.add(glass);
  return { group, glass };
}

export class Landmarks {
  constructor(game) {
    this.g = game;
    this.props = [];          // prop records the world folds into its lists (x, z, r, isle, group, ...)
    this.buoys = [];          // laid buoys, by spot index
    this.lane = [];           // the lamp buoys of the lane to the Maw, by spot index
    this.near = null;         // the spot close enough for E
    const zone2 = ZONES[1];
    const put = (def, x, z, extra = {}) => {
      def.group.position.set(x, 0, z);
      game.scene.add(def.group);
      const p = { ...def, x, z, ph: (x * 0.37 + z * 0.11) % 10, ...extra };
      this.props.push(p);
      return p;
    };
    for (const [id, pl] of Object.entries(PLACES)) {
      const rnd = makeRng(1000 + Math.round(pl.x * 7 + pl.z * 13));
      if (pl.kind === 'islet') {
        const def = PROPS.islet(rnd, zone2);
        def.group.rotation.y = 0.6;
        pl.prop = put(def, pl.x, pl.z, { place: id });
        def.group.updateMatrixWorld(true);
        const wp0 = new THREE.Vector3(1.5, 6.0, 2.2).applyMatrix4(def.group.matrixWorld);
        const hits = new THREE.Raycaster(wp0, new THREE.Vector3(0, -1, 0)).intersectObject(def.group, true);
        const groundY = hits.length ? hits[0].point.y : 1.72;
        this.digMark = digMarkMesh(); this.digMark.position.set(1.5, groundY + 0.02, 2.2);
        this.chest = chestMesh(); this.chest.position.set(1.5, groundY, 2.2); this.chest.rotation.y = 0.4;
        def.group.add(this.digMark, this.chest);
        def.group.updateMatrixWorld(true);
        const wp = new THREE.Vector3();
        this.digMark.getWorldPosition(wp);
        this.chestPos = { x: wp.x, y: wp.y, z: wp.z };
        pl.r = def.isleR ?? def.r;
      } else if (pl.kind === 'sandbar') {
        const def = PROPS.sandbar(rnd, zone2);
        if (def.fauna !== 'seal') { // the story needs seals here: haul a few out on it
          const list = [0, 1, 2].map((i) => { const sl = baskingSeal(rnd); sl.group.position.set((i - 1) * 1.6, 0.3, (i % 2) * 1.2 - 0.6); sl.group.rotation.y = rnd() * TAU; return sl; });
          settle(def, list); def.fauna = 'seal';
        }
        // the Merrow, the timber barge the Howl drove aground (quests 8 and 9): her broken hull on North Bar,
        // and her deck load of oak logs on both bars until you take them home
        if (pl.wreck) {
          if (id === 'northBar') { const w = merrow('whole', rnd); w.position.set(-3.5, 0, -1); w.rotation.y = 0.9; def.group.add(w); def.r = Math.max(def.r, 8); def.isleR = Math.max(def.isleR ?? 0, 10); }
          else {
            // she lost her bow on the rocks off the bar, and the deck load washed up on the sand
            for (const [dx, dz] of [[-6, -3], [-8.5, 0.5], [-5, 2.5]]) { const rk = PROPS.rock(rnd, zone2); rk.group.position.set(dx, 0, dz); def.group.add(rk.group); }
            const bow = merrow('bow', rnd); bow.position.set(-6.5, 0, -0.5); bow.rotation.y = 2.2; def.group.add(bow);
            const bs = new Builder(); bs.with(SURF.PLANK_H, () => { for (let i = 0; i < 6; i++) bs.box(-2.5 + i * 0.7, 0.25, 2.4 - (i % 3) * 0.6, 0.4, 0.1, 1.6 + (i % 2), i % 2 ? 0x2f4a3a : 0x6a5238); });
            def.group.add(bs.build()); def.r = Math.max(def.r, 9); def.isleR = Math.max(def.isleR ?? 0, 11);
          }
          const lb = new Builder();
          for (let i = 0; i < 6; i++) lb.push().move(-1.2 + (i % 3) * 0.55, 0.42 + Math.floor(i / 3) * 0.46, 0.6 + (i % 2) * 0.2).rotZ(Math.PI / 2).with(SURF.WOOD, () => lb.cyl(0, -1.6, 0, 0.24, 0.22, 3.2, i % 2 ? 0x8a6a42 : 0x7a5a36, 7)).pop();
          const logs = lb.build(); logs.userData.noWalkBlock = true; def.group.add(logs);
          (this.logs ??= {})[pl.wreck] = logs;
        }
        pl.prop = put(def, pl.x, pl.z, { place: id });
        pl.r = def.isleR ?? def.r;
      } else if (pl.kind === 'tower') {
        const rock = PROPS.rock(rnd, ZONES[4]); put(rock, pl.x, pl.z, { place: id });
        const t = towerMesh(); t.group.position.set(pl.x, 0, pl.z); game.scene.add(t.group);
        this.tower = t; this.towerProp = { group: new THREE.Group(), x: pl.x, z: pl.z, r: 0, isle: null, ph: 0, light: null };
        this.props.push(this.towerProp);
        pl.r = Math.max(rock.r, 6);
      } else if (pl.kind === 'lantern') {
        // a ridge of old ice with an iron lantern on a post, dark until quest 41
        const t = iceLanternMesh(rnd);
        put({ group: t.group, r: 3.8, isle: 0.3, isleR: 5, ice: true }, pl.x, pl.z, { place: id });
        this.iceLamp = t; this.iceLampProp = { group: new THREE.Group(), x: pl.x, z: pl.z, r: 0, isle: null, ph: 0, light: null };
        this.props.push(this.iceLampProp);
        pl.r = 5;
      } else if (pl.kind === 'bones') {
        const def = PROPS.bone(rnd); def.group.rotation.y = rnd() * TAU; def.group.scale.setScalar(1.6);
        pl.prop = put(def, pl.x, pl.z, { place: id, r: def.r * 1.6, isleR: def.r * 1.9 });
        pl.r = def.r * 1.6;
      } else if (pl.kind === 'maw') {
        // the jaws of the Maw: a ring of black spires, open on the side the lit lane comes in from (quest 49)
        const L = LANE_SPOTS[LANE_SPOTS.length - 1], gap = Math.atan2(L[1] - pl.z, L[0] - pl.x), z9 = ZONES[8];
        for (let i = 0; i < 11; i++) {
          const a = gap + 0.62 + (i / 10) * (TAU - 1.24), d = 48 + (rnd() - 0.5) * 8;
          const def = PROPS.spire(rnd, z9), k = 1.25 + rnd() * 0.4; def.group.scale.set(k, k * (0.8 + rnd() * 0.3), k);
          put({ ...def, r: def.r * k, isleR: def.r * k * 1.2 }, pl.x + Math.cos(a) * d, pl.z + Math.sin(a) * d, { place: id });
        }
        this.props.push({ group: new THREE.Group(), x: pl.x, z: pl.z, r: 0, keep: 70, isle: null, ph: 0 });   // nothing else grows in the middle
        pl.r = 20;
      } else if (pl.kind === 'wreck') {
        const def = PROPS.wreck(rnd, ZONES[5]); def.group.rotation.y = rnd() * TAU;
        pl.prop = put(def, pl.x, pl.z, { place: id });
        pl.r = Math.max(def.r ?? 6, 6);
      } else if (pl.kind === 'rocks') {
        for (const [dx, dz] of [[0, 0], [5, -3], [-4, 4], [2, 6]]) { const def = PROPS.rock(rnd, zone2); def.group.rotation.y = rnd() * TAU; put(def, pl.x + dx, pl.z + dz, { place: id }); }
        pl.r = 10;
      }
    }
    // the torn nets (quest 23), the kelp forests (quest 25) and the glow weed beds (quest 44)
    this.nets = {}; this.weeds = {};
    for (const [id, sp] of Object.entries(SURVEY_SPOTS)) {
      if (sp.weed) { const m = glowWeed(makeRng(61 + Math.round(-sp.x))); m.position.set(sp.x, 0, sp.z); m.visible = false; game.scene.add(m); this.weeds[id] = m; }
      if (sp.net) { const m = tornNet(makeRng(31 + Math.round(sp.x))); m.position.set(sp.x, 0, sp.z); m.visible = false; game.scene.add(m); this.nets[id] = m; }
      if (sp.kelp) {
        const kr = makeRng(500 + Math.round(sp.x * 3 + sp.z));
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + kr() * 0.6, d = i ? 9 + kr() * 10 : 0, def = PROPS.kelp(kr);
          const x = sp.x + Math.cos(a) * d, z = sp.z + Math.sin(a) * d;
          def.group.position.set(x, 0, z); def.group.rotation.y = kr() * TAU; game.scene.add(def.group);
          this.props.push({ ...def, x, z, ph: kr() * 10 });
        }
      }
    }
    // gold markers for the things to do out here (moved onto whichever spots the story wants)
    this.marks = Array.from({ length: 4 }, () => { const m = marker(); game.scene.add(m); return m; });
    this.refresh();
  }

  // Lay the buoys the story has already placed (from the save).
  refresh() {
    const laid = G.s.buoys ?? {};
    BUOY_SPOTS.forEach(([x, z], i) => {
      if (!laid[i] && this.buoys[i]) { // a new game: take it up again
        const b = this.buoys[i]; disposeObject(b.group); this.props.splice(this.props.indexOf(b), 1); this.buoys[i] = null; return;
      }
      if (!laid[i] || this.buoys[i]) return;
      const rnd = makeRng(77 + i), def = PROPS.buoy(rnd);
      this.buoys[i] = { ...def, x, z, ph: i * 1.7, r: def.r };
      def.group.position.set(x, 0, z); this.g.scene.add(def.group);
      this.props.push(this.buoys[i]);
    });
    const q = G.s.quest;
    for (const id in this.nets) this.nets[id].visible = q?.id === 'q23' && q.step === 0 && !q.got[id];
    for (const id in this.weeds) this.weeds[id].visible = q?.id === 'q44' && q.step === 1 && !q.got[id];
    // the lamp buoys of the lane (quest 46), lit for good once laid
    const lane = G.s.lane ?? {};
    LANE_SPOTS.forEach(([x, z], i) => {
      if (!lane[i] && this.lane[i]) { const b = this.lane[i]; disposeObject(b.group); this.props.splice(this.props.indexOf(b), 1); this.lane[i] = null; return; }
      if (!lane[i] || this.lane[i]) return;
      const def = laneBuoy();
      this.lane[i] = { ...def, x, z, ph: i * 1.3 };
      def.group.position.set(x, 0, z); this.g.scene.add(def.group);
      this.props.push(this.lane[i]);
    });
    const lit = !!G.s.flags?.outerLight;
    if (this.tower) { this.tower.glass.material = lit ? LIT_GLASS : DARK_GLASS; this.towerProp.light = lit ? { y: 10.6, color: 0xffd98a, range: 34 } : null; }
    const ice = !!G.s.flags?.iceLantern;
    if (this.iceLamp) { this.iceLamp.glass.material = ice ? LIT_GLASS : DARK_GLASS; this.iceLampProp.light = ice ? { y: 5.9, color: 0xffd98a, range: 26 } : null; }
    for (const f in this.logs ?? {}) this.logs[f].visible = !G.s.flags?.[f];
    const dug = !!G.s.done?.q11 || !!G.s.flags?.chest;
    if (this.digMark) this.digMark.visible = !dug;
    if (this.chest) this.chest.visible = dug;
  }

  // The places the current quest step sends you at sea: [{ x, z, r, label, act }]
  spots() { return this.g.quests?.seaSpots?.() ?? []; }

  update(dt, t) {
    const g = this.g, ship = g.ship, sea = g.mode === 'sea' && !g.sinking;
    if (g.quests && g.quests.rev !== this.rev) { this.rev = g.quests.rev; this.refresh(); }   // nets, weed beds and buoys follow the story
    const onIsle = g.mode === 'town' && !!g.town?.site;
    const list = (sea || onIsle) ? this.spots() : [];
    this.marks.forEach((m, i) => {
      const sp = list[i];
      m.visible = !!sp;
      if (sp) {
        const y0 = sp.onFoot ? (sp.y ?? 1.6) + 2.2 : 4.5;
        m.position.set(sp.x, y0 + Math.sin(t * 2.4 + i) * 0.25, sp.z);
        m.scale.setScalar(sp.onFoot ? 1.15 : 1.8);
        m.rotation.y = t * 1.3;
      }
    });
    this.near = null;
    // some marks only need you to pass over them
    if (sea && ship.pl.mode !== 'auto') for (const sp of list) if (sp.auto && Math.hypot(sp.x - ship.x, sp.z - ship.z) < sp.r) { sp.act(); break; }
    if (!sea || Math.abs(ship.speed) > 2.4 || ship.pl.mode === 'auto') return;
    let best = 1e9;
    for (const sp of list) { if (sp.auto || sp.onFoot) continue; const d = Math.hypot(sp.x - ship.x, sp.z - ship.z); if (d < sp.r && d < best) { best = d; this.near = sp; } }
  }
}
