// Things that are alive and have nothing to do with the rules of the game: gulls that trail the boat, geese
// crossing overhead, dolphins on the bow wave, a whale blowing in the distance, turtles, seals, flying fish,
// jellyfish that glow at night, other boats going about their day, and the ducks, cat, crabs, butterflies and
// fireflies of the harbour. Everything here is decoration: nothing can be caught, nothing does damage.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { buildBoat, waveFlag, strokeOars } from '../models/boat.js';
import { buildRod } from '../models/boatparts.js';
import { buildCharacter, OUTFITS } from '../models/character.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { holdUsed } from '../game/state.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, damp, smooth, rand, pick, angDiff, shade, TAU } from '../util.js';

const PI = Math.PI;
const _v = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------
function birdKit(body = 0xf8f8f4, wing = 0xdfe3e6, tip = 0x5a626a, beak = 0xf2b830) {
  const gb = new Builder(); gb.jit = 0.01;
  gb.sphere(0, 0, 0, 0.13, body, 5, 0.11, 0.3, { rings: 3 }); gb.box(0, -0.02, 0.28, 0.05, 0.05, 0.12, beak); gb.box(0, -0.02, -0.4, 0.14, 0.03, 0.16, wing);
  const wb = new Builder(); wb.jit = 0.01;
  wb.quad([0, 0, -0.12], [0, 0, 0.14], [0.55, 0, 0.12], [0.55, 0, -0.06], wing); wb.tri([0.55, 0, 0.12], [0.55, 0, -0.06], [1.0, 0, -0.08], tip);
  const wingR = wb.geometry(), wingL = wingR.clone(); wingL.scale(-1, 1, 1);
  return { body: gb.geometry(), wingR, wingL };
}
function makeBird(kit, scale = 1.5) {
  const g = new THREE.Group(); g.scale.setScalar(scale);
  const wr = new THREE.Mesh(kit.wingR, MAT.main), wl = new THREE.Mesh(kit.wingL, MAT.main);
  const body = new THREE.Mesh(kit.body, MAT.main);
  for (const m of [body, wr, wl]) m.castShadow = true;
  g.add(body, wr, wl); g.visible = false;
  return { g, wr, wl };
}
function perchedGull() {
  const b = new Builder(); b.jit = 0.01;
  b.sphere(0, 0.2, 0, 0.13, 0xf8f8f4, 5, 0.12, 0.24, { rings: 3 });
  b.sphere(0, 0.36, 0.17, 0.09, 0xf8f8f4, 4, 0.09, 0.1, { rings: 3 });
  b.box(0, 0.33, 0.27, 0.04, 0.04, 0.1, 0xf2b830);
  for (const s of [-1, 1]) b.box(s * 0.12, 0.17, -0.05, 0.04, 0.11, 0.3, 0x9aa4ac);
  b.box(0, 0.16, -0.27, 0.1, 0.03, 0.12, 0x3a3f45);
  for (const s of [-1, 1]) b.box(s * 0.05, 0.03, 0.02, 0.025, 0.1, 0.025, 0xf2a020);
  return b.mesh();
}
function dolphinMesh() {
  const b = new Builder(); b.jit = 0.012;
  const top = 0x5f7d93, belly = 0xdfe8ee;
  b.sphere(0, 0, 0.1, 0.24, top, 7, 0.25, 0.8, { rings: 4, botColor: belly });
  b.sphere(0, 0.01, -0.75, 0.12, top, 5, 0.13, 0.5, { rings: 3, botColor: belly });
  b.sphere(0, -0.05, 0.98, 0.07, top, 4, 0.06, 0.2, { rings: 2, botColor: belly });       // beak
  b.tri([0, 0.2, 0.05], [0, 0.2, -0.38], [0, 0.52, -0.3], 0x4f6b80);                       // dorsal fin
  for (const s of [-1, 1]) {
    b.tri([s * 0.16, -0.12, 0.42], [s * 0.2, -0.14, 0.12], [s * 0.52, -0.3, 0.1], 0x4f6b80); // flippers
    b.tri([0, 0.02, -1.14], [s * 0.36, 0.02, -1.42], [0, 0.02, -1.3], 0x4f6b80);           // flukes
  }
  b.box(0.13, 0.08, 0.62, 0.03, 0.04, 0.04, 0x14202a); b.box(-0.13, 0.08, 0.62, 0.03, 0.04, 0.04, 0x14202a);
  return b.mesh();
}
function whaleParts(pale) {
  const top = pale ? 0xdfe6ea : 0x2f4354, belly = pale ? 0xf6f8f8 : 0x8fa3b0, fin = pale ? 0xc9d3d9 : 0x263846;
  const b = new Builder(); b.jit = 0.02;
  b.sphere(0, 0, 0, 1.7, top, 9, 1.35, 5.2, { rings: 5, botColor: belly });
  b.tri([0, 1.28, -1.6], [0, 1.28, -2.5], [0, 1.72, -2.4], fin);
  for (let i = 0; i < 7; i++) b.box(rand(-0.9, 0.9), 1.18 + rand(-0.05, 0.02), rand(-1.5, 3), 0.16, 0.06, 0.16, pale ? 0xbfc9d0 : 0x9fb0ba); // barnacles
  const back = b.mesh();
  const f = new Builder(); f.jit = 0.02;
  f.cyl(0, -2.6, 0, 0.55, 0.22, 3.4, top, 6);                                              // tail stock, standing
  for (const s of [-1, 1]) {
    f.quad([0, 0.75, 0.12], [s * 1.5, 1.2, 0.05], [s * 1.75, 0.92, 0], [0, 0.55, -0.1], fin);
    f.tri([s * 1.5, 1.2, 0.05], [s * 1.75, 0.92, 0], [s * 1.95, 1.3, 0], fin);
  }
  const fluke = f.mesh();
  return { back, fluke };
}
function turtleParts() {
  const b = new Builder(); b.jit = 0.012;
  b.sphere(0, 0, 0, 0.36, 0x5b7a3a, 7, 0.17, 0.44, { rings: 3, botColor: 0xcdbf7a });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; b.box(Math.cos(a) * 0.2, 0.13, Math.sin(a) * 0.25, 0.14, 0.04, 0.16, 0x7a9a4a); }
  b.box(0, 0.16, 0, 0.16, 0.04, 0.2, 0x86a652);
  b.sphere(0, 0.05, 0.52, 0.09, 0x8fae5a, 5, 0.08, 0.12, { rings: 2 });
  b.box(0.06, 0.09, 0.58, 0.025, 0.03, 0.03, 0x14202a); b.box(-0.06, 0.09, 0.58, 0.025, 0.03, 0.03, 0x14202a);
  for (const s of [-1, 1]) b.tri([s * 0.2, -0.03, -0.32], [s * 0.12, -0.03, -0.42], [s * 0.34, -0.05, -0.56], 0x7a9a4a);
  const body = b.mesh();
  const flip = (s) => { const f = new Builder(); f.quad([0, 0, 0.07], [s * 0.36, -0.02, 0.2], [s * 0.5, -0.03, 0.02], [0, 0, -0.07], 0x8fae5a); const m = f.mesh(); m.position.set(s * 0.26, -0.02, 0.24); return m; };
  const fl = flip(-1), fr = flip(1);
  const g = new THREE.Group(); g.add(body, fl, fr); g.visible = false;
  return { g, fl, fr };
}
function sealHead(pale) {
  const col = pale ? 0xb9c0c4 : 0x5a5650, muzzle = pale ? 0xdde2e4 : 0x8a847a;
  const b = new Builder(); b.jit = 0.012;
  b.sphere(0, 0.06, 0, 0.26, col, 7, 0.27, 0.28, { rings: 4 });
  b.sphere(0, -0.02, 0.2, 0.15, muzzle, 5, 0.12, 0.14, { rings: 2 });
  b.box(0, 0.02, 0.33, 0.07, 0.05, 0.04, 0x1a1a1c);
  for (const s of [-1, 1]) {
    b.box(s * 0.11, 0.14, 0.2, 0.05, 0.06, 0.04, 0x0e0e10);
    for (let i = 0; i < 2; i++) b.beam([s * 0.08, -0.03 - i * 0.03, 0.3], [s * 0.34, -0.02 - i * 0.07, 0.3], 0.008, 0xf2f2ee, 3);
  }
  const m = b.mesh(); m.visible = false;
  return m;
}
function flyingFishParts() {
  const b = new Builder();
  b.sphere(0, 0, 0, 0.06, 0x3a6fd9, 5, 0.06, 0.24, { rings: 2, botColor: 0xe0f0ff });
  b.tri([0, 0.03, -0.22], [0, 0.1, -0.36], [0, -0.1, -0.34], 0x2f5fc0);
  const body = b.mesh(undefined, false);
  const wing = (s) => { const w = new Builder(); w.quad([0, 0, 0.1], [s * 0.34, 0.02, 0.02], [s * 0.3, 0.02, -0.14], [0, 0, -0.04], 0xcfe6ff); return w.mesh(undefined, false); };
  const wl = wing(-1), wr = wing(1);
  const g = new THREE.Group(); g.add(body, wl, wr); g.visible = false;
  return { g, wl, wr };
}
function jellyGroup(col) {
  const b = new Builder();
  b.layer('glow');
  b.sphere(0, 0.03, 0, 0.34, col, 7, 0.2, 0.34, { rings: 3 });
  b.cyl(0, 0.0, 0, 0.5, 0.5, 0.015, col, 9);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; b.box(Math.cos(a) * 0.14, 0.2, Math.sin(a) * 0.14, 0.09, 0.03, 0.09, 0xffffff); }
  b.layer('main');
  const g = b.build({ castShadow: false }); g.visible = false;
  return g;
}
function duckParts(kind) { // 0 drake, 1 hen, 2 duckling, 3 swan
  const b = new Builder(); b.jit = 0.008;
  if (kind === 3) {
    b.sphere(0, 0.14, 0, 0.26, 0xfafaf6, 7, 0.2, 0.42, { rings: 3 });
    b.tri([0, 0.2, -0.36], [0.12, 0.26, -0.56], [-0.12, 0.26, -0.56], 0xfafaf6);
    b.beam([0, 0.2, 0.3], [0, 0.62, 0.36], 0.055, 0xfafaf6, 5); b.beam([0, 0.62, 0.36], [0, 0.66, 0.5], 0.05, 0xfafaf6, 5);
    b.sphere(0, 0.64, 0.52, 0.07, 0xfafaf6, 5, 0.065, 0.085, { rings: 2 }); b.box(0, 0.62, 0.63, 0.04, 0.035, 0.1, 0xf08a2a); b.box(0, 0.655, 0.585, 0.045, 0.03, 0.03, 0x1a1a1c);
  } else {
    const body = kind === 0 ? 0x9a8f86 : kind === 1 ? 0x8a6a48 : 0xf2d14a, head = kind === 0 ? 0x1f6a4a : kind === 1 ? 0x7a5a3a : 0xf2d14a;
    b.sphere(0, 0.1, 0, 0.15, body, 6, 0.12, 0.24, { rings: 3, botColor: kind === 0 ? 0xdcd6cc : undefined });
    b.tri([0, 0.14, -0.2], [0.07, 0.2, -0.32], [-0.07, 0.2, -0.32], kind === 0 ? 0x2a2a2e : body);
    b.sphere(0, 0.27, 0.17, 0.085, head, 5, 0.085, 0.095, { rings: 2 });
    b.box(0, 0.25, 0.28, 0.06, 0.03, 0.09, kind === 2 ? 0xe08a2a : 0xe8b32a);
    if (kind === 0) b.cyl(0, 0.2, 0.16, 0.075, 0.075, 0.025, 0xf4f4f0, 6);
  }
  const m = b.mesh(); m.visible = false;
  if (kind === 2) m.scale.setScalar(0.55);
  return m;
}
function catParts() {
  const fur = 0xd98a3a, dark = 0xb86a24, white = 0xf6efe2;
  const b = new Builder(); b.jit = 0.008;
  b.sphere(0, 0.2, 0, 0.14, fur, 6, 0.2, 0.2, { rings: 3 });                 // sitting body
  b.sphere(0, 0.14, 0.12, 0.1, white, 5, 0.12, 0.08, { rings: 2 });         // chest
  for (const s of [-1, 1]) b.box(s * 0.07, 0.06, 0.16, 0.055, 0.12, 0.07, white);
  for (let i = 0; i < 3; i++) b.box(0, 0.3 - i * 0.07, -0.12 - i * 0.02, 0.2, 0.025, 0.05, dark);
  const body = b.mesh();
  const h = new Builder(); h.jit = 0.008;
  h.sphere(0, 0, 0, 0.115, fur, 6, 0.1, 0.11, { rings: 3 });
  for (const s of [-1, 1]) { h.tri([s * 0.04, 0.08, 0], [s * 0.11, 0.08, 0], [s * 0.085, 0.19, 0], dark); h.box(s * 0.05, 0.02, 0.1, 0.03, 0.035, 0.02, 0x2a3a1a); }
  h.box(0, -0.03, 0.1, 0.07, 0.05, 0.04, white); h.box(0, -0.01, 0.125, 0.025, 0.02, 0.015, 0xe07a8a);
  const head = h.mesh(); head.position.set(0, 0.42, 0.1);
  const t = new Builder();
  t.beam([0, 0, 0], [0.02, 0.05, -0.2], 0.03, fur, 4); t.beam([0.02, 0.05, -0.2], [0.1, 0.16, -0.3], 0.028, dark, 4);
  const tail = t.mesh(); tail.position.set(0, 0.06, -0.16);
  const g = new THREE.Group(); g.add(body, head, tail);
  return { g, head, tail };
}
function crabMesh() {
  const b = new Builder(); b.jit = 0.006;
  b.sphere(0, 0.07, 0, 0.13, 0xd9482e, 6, 0.06, 0.1, { rings: 2, botColor: 0xf0c9a0 });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) b.beam([s * 0.1, 0.07, -0.06 + i * 0.06], [s * 0.22, 0.0, -0.09 + i * 0.09], 0.015, 0xc23b2e, 3);
    b.beam([s * 0.09, 0.08, 0.08], [s * 0.17, 0.11, 0.17], 0.02, 0xc23b2e, 3); b.box(s * 0.18, 0.12, 0.2, 0.06, 0.04, 0.07, 0xe85a3a);
    b.box(s * 0.04, 0.14, 0.09, 0.02, 0.04, 0.02, 0x14141a);
  }
  return b.mesh();
}
function butterfly(col) {
  const mk = (s) => { const w = new Builder(); w.layer('flat'); w.tri([0, 0, 0.06], [s * 0.14, 0, 0.12], [s * 0.12, 0, -0.02], col); w.tri([0, 0, 0], [s * 0.1, 0, -0.03], [s * 0.07, 0, -0.11], col); w.layer('main'); const g = w.build({ castShadow: false }); return g; };
  const g = new THREE.Group(), wl = mk(-1), wr = mk(1);
  g.add(wl, wr); g.visible = false;
  return { g, wl, wr };
}

// Closed paths the harbour's water birds paddle round (world metres, inside the basin, clear of jetties and moorings).
const KITE = [-2.5, -20];
const DUCK_LOOP = [[17, 18], [22, 18.5], [23.6, 24], [20, 28.5], [16.6, 27], [16, 21]];
const SWAN_LOOP = [[27, 42.5], [28, 48], [30.5, 52.5], [27.5, 56], [24, 53.5], [24.5, 46]];   // clear of the basin's buoys and moorings
function loopLen(P) { let L = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); } return L; }
function loopAt(P, s, out) {
  const L = loopLen(P); s = ((s % L) + L) % L;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= d) { out.x = a[0] + (b[0] - a[0]) * s / d; out.z = a[1] + (b[1] - a[1]) * s / d; out.h = Math.atan2(b[0] - a[0], b[1] - a[1]); return out; }
    s -= d;
  }
  return out;
}


// --- second helping: things adrift, things beneath, things ashore ---------------------------------
const UNDER = new THREE.MeshBasicMaterial({ color: 0x06202e, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
const UNDER_GLOW = new THREE.MeshBasicMaterial({ color: 0x35e8cf, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
const _d = new THREE.Object3D();
function shoalGeo() {
  const b = new Builder(); b.jit = 0;
  b.quad([0, 0, 0.28], [0.09, 0, 0.05], [0, 0, -0.16], [-0.09, 0, 0.05], 0); b.tri([0, 0, -0.12], [0.09, 0, -0.32], [-0.09, 0, -0.32], 0);
  return b.geometry();
}
function otterMesh() {
  const b = new Builder(); b.jit = 0.01;
  const c = 0x6e4c35, f = 0xd2bea0, k = 0x47301f;
  b.sphere(0, 0.02, 0, 0.17, c, 5, 0.12, 0.5, { rings: 3 }); b.box(0, 0.07, 0.02, 0.2, 0.06, 0.42, 0x8a6648);
  b.sphere(0, 0.1, 0.58, 0.14, c, 5, 0.13, 0.15, { rings: 3 }); b.box(0, 0.12, 0.6, 0.17, 0.1, 0.12, f);
  for (const sd of [-1, 1]) { b.box(sd * 0.06, 0.21, 0.63, 0.03, 0.03, 0.03, 0x111111); b.box(sd * 0.09, 0.12, 0.2, 0.06, 0.07, 0.1, k); b.box(sd * 0.1, 0.05, -0.5, 0.08, 0.09, 0.14, k); b.box(sd * 0.12, 0.2, 0.52, 0.05, 0.05, 0.04, c); }
  b.box(0, 0.21, 0.71, 0.04, 0.03, 0.03, 0x222222); b.box(0, 0.15, 0.2, 0.11, 0.05, 0.1, 0xdcd6c8); b.box(0, -0.03, -0.78, 0.1, 0.05, 0.44, c);
  const m = b.mesh(); m.scale.setScalar(1.5); return m;
}
const FLOTSAM = [
  (b) => { b.push().rotX(PI / 2); b.cyl(0, -0.45, 0, 0.3, 0.3, 0.9, 0x8c5a2e, 8); for (const y of [-0.34, 0.26]) b.cyl(0, y, 0, 0.32, 0.32, 0.07, 0x4a4d52, 8); b.pop(); return -0.06; },          // barrel
  (b) => { b.box(0, -0.3, 0, 0.72, 0.56, 0.72, 0xb0834a); b.box(0, 0.26, 0, 0.78, 0.05, 0.14, 0x8a6236); b.box(0, 0.26, 0.28, 0.78, 0.05, 0.1, 0x8a6236); b.box(0, 0.26, -0.28, 0.78, 0.05, 0.1, 0x8a6236); return 0.02; },   // crate
  (b) => { for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; b.push().move(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42).rotY(-a); b.box(0, -0.07, 0, 0.17, 0.15, 0.3, i % 2 ? 0xf4f4ee : 0xd8402e); b.pop(); } return 0.02; },   // life ring
  (b) => { b.beam([0, 0, -1.2], [0, 0, 1.2], 0.2, 0x6a4a30, 6, 0.17); b.beam([0, 0.1, 0.5], [0.35, 0.42, 0.7], 0.06, 0x5a3e28, 4, 0.03); b.box(0, 0.16, -0.5, 0.26, 0.04, 0.5, 0x4f8a4a); return -0.03; },   // log
  (b) => { for (let i = 0; i < 7; i++) { const a = i * 2.4, r = 0.25 + (i % 3) * 0.3; b.push().move(Math.cos(a) * r, 0.015 + i * 0.004, Math.sin(a) * r).rotY(a * 1.7); b.quad([-0.45, 0, -0.16], [0.45, 0, -0.1], [0.38, 0, 0.16], [-0.4, 0, 0.12], [0x4f8a4a, 0x6fa54a, 0x3f7a55][i % 3]); b.pop(); } b.box(0.1, 0.03, 0.05, 0.16, 0.05, 0.16, 0xf28a3a); return 0; },   // weed mat with a starfish
  (b) => { b.sphere(0, 0.05, 0, 0.26, 0xf2902a, 6, 0.24, 0.26, { rings: 3 }); b.box(0, 0.2, 0, 0.04, 0.95, 0.04, 0x3a3a3a); b.tri([0.02, 1.15, 0], [0.02, 0.9, 0], [0.34, 1.02, 0], 0xe8402e); return 0; },   // a lost marker float
  (b) => { b.push().rotX(PI / 2 - 0.25); b.cyl(0, -0.2, 0, 0.11, 0.11, 0.4, 0x4fae7c, 6); b.cyl(0, 0.2, 0, 0.11, 0.045, 0.12, 0x4fae7c, 6); b.cyl(0, 0.32, 0, 0.045, 0.045, 0.14, 0x4fae7c, 6); b.cyl(0, 0.46, 0, 0.05, 0.05, 0.05, 0xb88a52, 6); b.box(0, -0.14, 0, 0.07, 0.26, 0.07, 0xf2ead2); b.pop(); return 0; },   // a bottle with a letter in it
];
export function flotsamMesh(kind) {
  const b = new Builder(); b.jit = 0.012;
  const dy = FLOTSAM[kind](b), g = new THREE.Group();
  g.add(b.mesh()); g.userData.dy = dy;
  if (kind === 3) { const gl = perchedGull(); gl.position.set(0, 0.2, -0.75); gl.rotation.y = 1.2; g.add(gl); }
  return g;
}
function pigeonMesh(i) {
  const b = new Builder(); b.jit = 0.008;
  const c = [0x7d8a99, 0x8f8f96, 0xb9b6ae, 0x5f6b78][i % 4];
  b.sphere(0, 0.13, 0, 0.09, c, 5, 0.085, 0.16, { rings: 3 }); b.sphere(0, 0.24, 0.11, 0.06, shade(c, 0.8), 4, 0.06, 0.065, { rings: 3 });
  b.box(0, 0.22, 0.17, 0.025, 0.025, 0.05, 0xe8c070); b.box(0, 0.1, -0.2, 0.09, 0.025, 0.12, shade(c, 0.7));
  for (const sd of [-1, 1]) b.box(sd * 0.035, 0, 0.01, 0.02, 0.07, 0.02, 0xe07a7a);
  return b.mesh();
}
function kiteMesh() {
  const b = new Builder(); b.jit = 0; b.layer('flat');
  const T = [0, 0.75, 0], B = [0, -0.95, 0], Lf = [-0.6, 0.15, 0], R = [0.6, 0.15, 0], C = [0, 0.15, 0.08];
  b.tri(T, Lf, C, 0xe8402e); b.tri(T, C, R, 0xf2c230); b.tri(Lf, B, C, 0xf2c230); b.tri(C, B, R, 0xe8402e);
  for (let i = 0; i < 4; i++) { const y = -1.25 - i * 0.42, x = (i % 2 ? 0.1 : -0.1); b.tri([x - 0.14, y + 0.08, 0], [x - 0.14, y - 0.08, 0], [x, y, 0], [0x3f8fd0, 0xffffff, 0xe8402e, 0xf2c230][i]); b.tri([x + 0.14, y + 0.08, 0], [x + 0.14, y - 0.08, 0], [x, y, 0], [0x3f8fd0, 0xffffff, 0xe8402e, 0xf2c230][i]); }
  return b.build({ castShadow: false });
}
// a long body seen from above, as a strip of 2n vertices that is laid on the waves every frame
function leviathan(n) {
  const geo = new THREE.BufferGeometry(), idx = [];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
  for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, UNDER.clone()); m.frustumCulled = false; m.visible = false; m.renderOrder = 3;
  return m;
}
const leviWidth = (u) => (u < 0.86 ? Math.pow(Math.sin(Math.PI * Math.pow(u / 0.86, 0.7)), 0.8) * (1 - u * 0.35) + 0.04 : 0.05 + (u - 0.86) / 0.14 * 0.62);

// ---------------------------------------------------------------------------
export class Life {
  constructor(game) {
    this.g = game; this.scene = game.scene; this.sea = game.sea; this.fx = game.fx;
    this.lights = [];      // lanterns of passing boats, for the renderer's lamp list
    this.colliders = [];   // their hulls, for the world's collision list
    this.t = 0;
    const kit = birdKit();
    // --- gulls that keep the boat company ---
    this.gulls = Array.from({ length: 4 }, (_, i) => { const b = makeBird(kit); this.scene.add(b.g); return { ...b, a: i * 1.7, r: 7 + i * 2.2, h: 5 + i * 1.1, sp: (i % 2 ? -1 : 1) * (5 + i * 0.6), k: 0, dive: -1, wet: false, ph: i * 2.1 }; });
    this.gc = { x: 0, z: 0 }; this.diveT = 9; this.stillT = 0;
    this.perch = { mesh: perchedGull(), state: 'off', u: 0, from: new THREE.Vector3(), turnT: 2, face: 0 };
    this.perch.mesh.visible = false; game.ship.group.add(this.perch.mesh);
    // --- geese in a V, high up ---
    const gkit = birdKit(0x6a5a4a, 0x7a6a58, 0x2a2622, 0xe08a2a);
    this.flock = { birds: Array.from({ length: 9 }, () => { const b = makeBird(gkit, 1.9); this.scene.add(b.g); return b; }), on: false, t: rand(15, 35), x: 0, z: 0, dx: 0, dz: 0, n: 7, d: 0 };
    // --- dolphins ---
    this.pod = { list: Array.from({ length: 3 }, (_, i) => { const m = dolphinMesh(); m.visible = false; m.scale.setScalar(1.5 + (i === 0 ? 0.25 : 0)); m.rotation.order = 'YXZ'; this.scene.add(m); return { m, x: 0, z: 0, ph: i * 0.37, was: false }; }), on: false, t: 0, cd: rand(150, 300), fast: 0, side: 1, n: 2 };
    // --- the whale ---
    this.whale = { on: false, cd: rand(25, 50), t: 0, x: 0, z: 0, h: 0, pale: null, back: null, fluke: null, done: {} };
    // --- turtle, seal ---
    this.turtle = { ...turtleParts(), on: false, cd: rand(10, 25), t: 0, x: 0, z: 0, h: 0, sink: 0 }; this.scene.add(this.turtle.g);
    this.seal = { m: null, pale: null, on: false, cd: rand(20, 40), t: 0, life: 8, x: 0, z: 0, face: 0 };
    // --- flying fish ---
    this.ffish = { list: Array.from({ length: 6 }, () => { const p = flyingFishParts(); p.g.rotation.order = 'YXZ'; this.scene.add(p.g); return { ...p, t: 1, life: 1 }; }), cd: rand(5, 10) };
    // --- jellyfish ---
    const JC = [0x7de8ff, 0xff9ad6, 0xb9a0ff, 0x8dffc0];
    this.jellies = Array.from({ length: 8 }, (_, i) => { const g = jellyGroup(JC[i % 4]); this.scene.add(g); return { g, x: 0, z: 0, k: 0, ph: i * 1.3, s: rand(0.8, 1.5), placed: false }; });
    // --- other boats ---
    this.boats = []; this.boatCd = rand(8, 20);
    // --- a bait ball, things adrift, something very large underneath ---
    this.school = { im: new THREE.InstancedMesh(shoalGeo(), UNDER, 18), fish: Array.from({ length: 18 }, (_, i) => ({ r: 0.5 + (i % 6) * 0.3 + rand(0.2), a: rand(TAU), w: rand(0.8, 1.2), ph: rand(10), s: rand(0.8, 1.3) })), on: false, cd: rand(4, 10), x: 0, z: 0, h: 0, k: 0, scat: 0, n: 12, jump: 5, dir: 1, ph: rand(10) };
    this.school.im.frustumCulled = false; this.school.im.visible = false; this.school.im.renderOrder = 3; this.scene.add(this.school.im);
    this.flot = Array.from({ length: 2 }, (_, i) => ({ m: null, cd: rand(2, 10) + i * 3, x: 0, z: 0, h: 0, ph: rand(10), kind: 0 }));
    const lm = leviathan(16);
    this.levi = { m: lm, darkMat: lm.material, glowMat: UNDER_GLOW.clone(), n: 16, on: false, cd: rand(30, 70), s: 0, x: 0, z: 0, h: 0, len: 24, glow: false }; this.scene.add(this.levi.m);
    this.glowT = 0;
    // --- harbour ---
    this._harbour();
  }

  // ---------------------------------------------------------------------------
  update(dt, t) {
    if (dt <= 0) return;
    this.t = t;
    const g = this.g, ship = g.ship, w = g.weather, zone = g.world.info.zone;
    const c = this.c ??= {};
    c.ship = ship; c.zone = zone; c.night = w.night; c.storm = w.type === 'storm'; c.fog = w.type === 'fog'; c.wind = w.wind; c.windDir = w.windDir;
    c.sea = g.mode === 'sea'; c.home = Math.hypot(ship.x, ship.z); c.speed = Math.abs(ship.speed);
    c.fx = Math.sin(ship.heading); c.fz = Math.cos(ship.heading);
    c.day = w.night < 0.45;
    this.lights.length = 0;
    this.sea.swimmers.length = 0;
    this._gulls(dt, t, c);
    this._flock(dt, t, c);
    this._dolphins(dt, t, c);
    this._whale(dt, t, c);
    this._turtle(dt, t, c);
    this._seal(dt, t, c);
    this._flying(dt, t, c);
    this._jellies(dt, t, c);
    this._traffic(dt, t, c);
    this._school(dt, t, c);
    this._flotsam(dt, t, c);
    this._leviathan(dt, t, c);
    this._seaGlow(dt, t, c);
    this._harbourUpdate(dt, t, c);
  }

  // --- gulls -----------------------------------------------------------------
  _gulls(dt, t, c) {
    const ship = c.ship, z = c.zone.id;
    let want = 0;
    if (c.sea && !c.storm && c.night < 0.75 && (z <= 5 || z === 7)) want = (c.home > 80 ? 1 : 0) + (holdUsed() > 0 ? 2 : 0) + (z === 2 ? 1 : 0);
    this.gc.x = damp(this.gc.x, ship.x + c.fx * ship.speed * 0.8, 1.4, dt); this.gc.z = damp(this.gc.z, ship.z + c.fz * ship.speed * 0.8, 1.4, dt);
    if (Math.hypot(this.gc.x - ship.x, this.gc.z - ship.z) > 80) { this.gc.x = ship.x; this.gc.z = ship.z; }
    // now and then one stoops to the water for a scrap
    this.diveT -= dt;
    if (this.diveT <= 0) { this.diveT = rand(6, 16); const b = pick(this.gulls); if (b.k > 0.95 && b.dive < 0 && this.perch.bird !== b) { b.dive = 0; b.wet = false; } }
    const P = this.perch;
    for (let i = 0; i < this.gulls.length; i++) {
      const b = this.gulls[i];
      b.k = clamp(b.k + (i < want ? 1 : -1) * dt * 0.22, 0, 1);
      if (b.k <= 0) { b.g.visible = false; continue; }
      const r = lerp(55, b.r * (1 + 0.2 * Math.sin(t * 0.21 + b.ph)), smooth(b.k));
      b.a += (b.sp / r) * dt;
      let x = this.gc.x + Math.cos(b.a) * r, zz = this.gc.z + Math.sin(b.a) * r;
      let y = b.h + Math.sin(t * 0.6 + b.ph) * 1.2, fold = 0;
      if (b.dive >= 0) {
        b.dive += dt / 2.4;
        const u = b.dive, d = Math.sin(Math.min(1, u) * PI);
        y = lerp(y, this.sea.height(x, zz) + 0.25, d * d);
        fold = d;
        if (u >= 0.5 && !b.wet) { b.wet = true; this.fx.splash(x, this.sea.height(x, zz) + 0.1, zz, 5, 1.6); }
        if (u >= 1) b.dive = -1;
      }
      const sg = b.sp > 0 ? 1 : -1;
      let ry = Math.atan2(-Math.sin(b.a) * sg, Math.cos(b.a) * sg), rz = -sg * 0.3;
      if (P.bird === b && P.state !== 'off') {            // this one is coming in to land on the stern, or leaving it
        const pw = this._perchWorld(ship, _v), u = smooth(clamp(P.u, 0, 1));
        if (P.state === 'land') { x = lerp(P.from.x, pw.x, u); y = lerp(P.from.y, pw.y + 0.25, u) + Math.sin(u * PI) * 0.8; zz = lerp(P.from.z, pw.z, u); ry = Math.atan2(pw.x - P.from.x, pw.z - P.from.z); rz = 0; }
        else if (P.state === 'leave') { x = lerp(pw.x, x, u); y = lerp(pw.y + 0.25, y, u); zz = lerp(pw.z, zz, u); }
        else { b.g.visible = false; continue; }
      }
      b.g.visible = true;
      b.g.position.set(x, y, zz);
      b.g.rotation.set(fold * 0.5 * (b.dive < 0.5 ? 1 : -1), ry, rz);
      const glide = Math.sin(t * 0.7 + b.ph * 3) > 0.2 && P.bird !== b ? 0.25 : 1;
      const f = fold > 0.3 ? 0.9 : Math.sin(t * 9 + b.ph) * 0.6 * glide + 0.15;
      b.wr.rotation.z = f; b.wl.rotation.z = -f;
    }
    // one of them takes the stern rail when the boat lies still, and leaves when it gets under way
    this.stillT = c.sea && c.speed < 0.4 ? this.stillT + dt : 0;
    if (P.state === 'off') {
      const b = this.gulls[0];
      if (this.stillT > 7 && b.k > 0.95 && b.dive < 0) { P.state = 'land'; P.u = 0; P.bird = b; P.from.copy(b.g.position); }
    } else if (P.state === 'land') {
      P.u += dt / 1.8;
      if (c.speed > 1.2 || !c.sea) { P.state = 'leave'; P.u = 1 - P.u; }
      else if (P.u >= 1) { P.state = 'sit'; P.mesh.visible = true; P.face = rand(TAU); }
    } else if (P.state === 'sit') {
      const lp = this._perchLocal(ship);
      P.mesh.position.set(lp.x, lp.y, lp.z);
      P.turnT -= dt; if (P.turnT <= 0) { P.turnT = rand(1.5, 4); P.face += rand(-1.2, 1.2); }
      P.mesh.rotation.y += angDiff(P.mesh.rotation.y, P.face) * Math.min(1, dt * 6);
      if (c.speed > 1.2 || !c.sea || P.bird.k < 0.9) { P.state = 'leave'; P.u = 0; P.mesh.visible = false; }
    } else if (P.state === 'leave') {
      P.u += dt / 1.6;
      if (P.u >= 1) { P.state = 'off'; P.bird = null; }
    }
  }
  _perchLocal(ship) { const s = ship.ride ? (SHIP_BY_ID[ship.ride.ship] ?? ship.stats.ship) : ship.stats.ship; return _pl.set(s.B * 0.5 * s.sternW * 0.55, s.free * (1 + s.sternRise) + 0.01, -s.L / 2 + 0.1); }
  _perchWorld(ship, out) { const p = this._perchLocal(ship); return ship.toWorld(p.x, p.y, p.z, out); }

  // --- a skein of geese ------------------------------------------------------
  _flock(dt, t, c) {
    const F = this.flock;
    if (!F.on) {
      F.t -= dt;
      if (F.t <= 0 && c.day && !c.storm && !c.fog && c.zone.id <= 7) {
        F.on = true; F.n = 5 + 2 * Math.floor(rand(0, 3)); F.d = 0;
        const a = rand(TAU), off = rand(-14, 14);
        F.dx = -Math.cos(a); F.dz = -Math.sin(a);
        F.x = c.ship.x + Math.cos(a) * 70 - F.dz * off; F.z = c.ship.z + Math.sin(a) * 70 + F.dx * off;
      } else if (F.t <= 0) F.t = 20;
      return;
    }
    const sp = 9.5; F.x += F.dx * sp * dt; F.z += F.dz * sp * dt; F.d += sp * dt;
    const ry = Math.atan2(F.dx, F.dz);
    for (let i = 0; i < F.birds.length; i++) {
      const b = F.birds[i];
      if (i >= F.n) { b.g.visible = false; continue; }
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      const bx = F.x - F.dx * row * 1.9 + (-F.dz) * side * row * 1.5, bz = F.z - F.dz * row * 1.9 + F.dx * side * row * 1.5;
      b.g.visible = true;
      b.g.position.set(bx, 15 + Math.sin(t * 0.8 + i) * 0.4, bz);
      b.g.rotation.set(0, ry, 0);
      const f = Math.sin(t * 6.5 + i * 0.9) * 0.55 + 0.1;
      b.wr.rotation.z = f; b.wl.rotation.z = -f;
    }
    if (F.d > 150) { F.on = false; F.t = rand(45, 110); for (const b of F.birds) b.g.visible = false; }
  }

  // --- dolphins riding along ------------------------------------------------
  // A rare sight: now and then, when you have been making way for a while, one to three dolphins come in from
  // the side and ride along. Each swims for itself (its own heading, turning no faster than a dolphin can, its
  // own speed), so when you turn they swing wide and catch up instead of turning with the boat.
  _dolphins(dt, t, c) {
    const D = this.pod, ship = c.ship, z = c.zone.id;
    const ok = c.sea && z >= 2 && z <= 5 && !c.storm && c.night < 0.8 && this.sea.amp < 1.2;
    D.fast = c.speed > 2.4 && ok ? D.fast + dt : 0;
    if (!D.on) {
      D.cd -= dt;
      if (D.cd <= 0 && D.fast > 10) {
        D.on = true; D.t = rand(14, 22); D.side = Math.random() < 0.5 ? 1 : -1; D.cd = rand(300, 600);
        D.n = [1, 2, 2, 3][Math.floor(Math.random() * 4)];
        for (let i = 0; i < D.list.length; i++) {
          const d = D.list[i];
          const a = ship.heading + D.side * rand(0.9, 1.5), r = rand(26, 34) + i * 3;   // out to one side, a little ahead
          d.x = ship.x + Math.sin(a) * r; d.z = ship.z + Math.cos(a) * r;
          d.h = Math.atan2(ship.x - d.x, ship.z - d.z) - D.side * 0.6; d.sp = c.speed;
          d.was = false; d.gone = i >= D.n;
        }
      }
      return;
    }
    D.t -= dt;
    const leaving = D.t <= 0 || !ok || c.speed < 0.8;
    let any = false;
    for (let i = 0; i < D.list.length; i++) {
      const d = D.list[i];
      if (i >= D.n) { d.m.visible = false; continue; }
      // where she would like to be: a place by the bow; when leaving, straight on and away
      const lat = D.side * (ship.B / 2 + 2.6 + i * 1.7), along = ship.L * 0.25 - i * 2.4;
      const tx = ship.x + c.fx * along + c.fz * lat, tz = ship.z + c.fz * along - c.fx * lat;
      const dist = Math.hypot(tx - d.x, tz - d.z);
      let err = 0;
      if (!leaving && dist > 1.2) {
        err = angDiff(d.h, Math.atan2(tx - d.x, tz - d.z));
        if (dist < 4) err = angDiff(d.h, ship.heading) * 0.6 + err * 0.4;   // alongside: swim the way she goes
        d.h += clamp(err, -1.5 * dt, 1.5 * dt);
      } else if (leaving) d.h += D.side * 0.25 * dt;           // peel off in a slow curve
      // ease off while the place is off to the side, so she turns in tight instead of circling it
      const spT = leaving ? c.speed + 2 : clamp(c.speed * 0.95 + dist * 0.45, 1.5, c.speed + 3) * (0.35 + 0.65 * Math.max(0, Math.cos(err)));
      d.sp = damp(d.sp, spT, 1.2, dt);
      d.x += Math.sin(d.h) * d.sp * dt; d.z += Math.cos(d.h) * d.sp * dt;
      const u = (t / 2.7 + d.ph) % 1, up = u < 0.4;
      if (up && !d.was && leaving) { d.gone = true; }
      if (!up) d.gone = d.gone && leaving;
      const show = up && !d.gone;
      const h0 = this.sea.height(d.x, d.z);
      if (show !== d.was) { this.fx.splash(d.x, h0 + 0.1, d.z, 6, 2); if (show && i === 0) audio.play('splash', { volume: 0.22, pitch: rand(0.9, 1.2) }); }
      d.was = show; d.m.visible = show;
      if (show) {
        any = true;
        const v = u / 0.4;
        d.m.position.set(d.x, h0 - 0.35 + Math.sin(v * PI) * 1.5, d.z);
        d.m.rotation.set(Math.cos(v * PI) * -0.85, d.h, 0);
      } else if (!d.gone) any = true;
    }
    if (leaving && !any) { D.on = false; for (const d of D.list) { d.m.visible = false; d.gone = false; d.was = false; } }
  }

  // --- a whale comes up to breathe ------------------------------------------
  _whale(dt, t, c) {
    const W = this.whale, z = c.zone.id, ship = c.ship;
    if (!W.on) {
      W.cd -= dt;
      if (W.cd > 0) return;
      if (!(c.sea && (z === 4 || z === 5 || z === 7 || z === 8) && this.sea.amp < 1.7)) { W.cd = 12; return; }
      const pale = z === 7;
      if (W.pale !== pale) { if (W.back) { disposeObject(W.back); disposeObject(W.fluke); } const p = whaleParts(pale); W.back = p.back; W.fluke = p.fluke; W.pale = pale; W.back.rotation.order = W.fluke.rotation.order = 'YXZ'; this.scene.add(W.back, W.fluke); }
      const a = ship.heading + rand(-1.1, 1.1), d = rand(15, 22);
      W.x = ship.x + Math.sin(a) * d + c.fx * ship.speed * 2; W.z = ship.z + Math.cos(a) * d + c.fz * ship.speed * 2;
      W.h = a + (Math.random() < 0.5 ? 1 : -1) * rand(1.2, 1.9);
      W.on = true; W.t = 0; W.done = {};
      return;
    }
    W.t += dt;
    const T = W.t, fx = Math.sin(W.h), fz = Math.cos(W.h);
    W.x += fx * 1.5 * dt; W.z += fz * 1.5 * dt;
    const near = Math.hypot(W.x - ship.x, W.z - ship.z) < 8;
    if (near && T < 5) W.t = 5;                                     // it sounds early if the boat comes too close
    const h0 = this.sea.height(W.x, W.z);
    const once = (key, at, fn) => { if (T >= at && !W.done[key]) { W.done[key] = true; fn(); } };
    // the back rolls up, blows, and rolls under
    const rise = smooth(clamp(T / 1.6, 0, 1)) * (1 - smooth(clamp((T - 4.2) / 2, 0, 1)));
    W.back.visible = T < 6.4;
    W.back.position.set(W.x, h0 - 2.5 + rise * 1.75, W.z);
    W.back.rotation.set(smooth(clamp((T - 3.6) / 2.6, 0, 1)) * 0.5 - (1 - smooth(clamp(T / 1.6, 0, 1))) * 0.25, W.h, 0);
    if (W.back.visible && rise > 0.25) this.sea.swimmers.push({ x: W.x, z: W.z, heading: W.h, r: 1.65, wakeLen: 8.5, strength: 0.85 * rise });
    once('ring0', 0.5, () => { for (let i = 0; i < 6; i++) this.fx.foamAt(W.x + rand(-2, 2), W.z + rand(-2, 2), rand(1, 1.8), 2.5); this.fx.ringAt(W.x, W.z, 5, 2, 0.42); });
    const blow = (k) => once(k, k === 'b1' ? 1.5 : 1.75, () => {
      const bx = W.x + fx * 2.6, bz = W.z + fz * 2.6, by = h0 + 0.6;
      for (let i = 0; i < 16; i++) this.fx.spray.add({ x: bx + rand(-0.15, 0.15), y: by, z: bz + rand(-0.15, 0.15), vx: rand(-0.7, 0.7), vy: rand(5.5, 9), vz: rand(-0.7, 0.7), size: rand(0.12, 0.24), life: rand(0.7, 1.2), color: 0xf2fbff, grav: 11 });
      for (let i = 0; i < 3; i++) this.fx.smokeAt(bx, by + 1.2 + i * 0.5, bz, 'puff', Math.sin(c.windDir) * c.wind * 2, Math.cos(c.windDir) * c.wind * 2);
      if (k === 'b1') audio.play('spray', { volume: 0.4, pitch: 0.7 });
    });
    blow('b1'); blow('b2');
    // then the flukes stand up, tip over and slide in
    const tu = clamp((T - 5.4) / 4.2, 0, 1);
    W.fluke.visible = T > 5.4 && T < 9.6;
    if (W.fluke.visible) {
      const px = W.x - fx * 4, pz = W.z - fz * 4;
      const up = Math.sin(Math.min(1, tu * 1.6) * PI * 0.5) * (1 - smooth(clamp((tu - 0.55) / 0.45, 0, 1)));
      W.fluke.position.set(px, this.sea.height(px, pz) - 1.7 + up * 1.9, pz);
      W.fluke.rotation.set(0.25 + tu * 0.75, W.h, Math.sin(T * 1.3) * 0.05);
      once('ring1', 5.6, () => { this.fx.splash(px, h0 + 0.1, pz, 12, 3); });
      once('ring2', 8.6, () => { this.fx.splash(px + fx, h0 + 0.1, pz + fz, 16, 3.5); audio.play('splash', { volume: 0.35, pitch: 0.6 }); for (let i = 0; i < 6; i++) this.fx.foamAt(px + rand(-2, 2), pz + rand(-2, 2), rand(1, 2), 3); });
    }
    if (T > 9.8) { W.on = false; W.cd = rand(55, 130); W.back.visible = W.fluke.visible = false; }
  }

  // --- a turtle on the surface -------------------------------------------------
  _turtle(dt, t, c) {
    const T = this.turtle, ship = c.ship;
    if (!T.on) {
      T.cd -= dt;
      if (T.cd > 0) return;
      if (!(c.sea && c.zone.id <= 3 && c.day && !c.storm && this.sea.amp < 0.55 && c.home > 90)) { T.cd = 8; return; }
      const a = ship.heading + rand(-1.3, 1.3), d = rand(9, 15);
      T.x = ship.x + Math.sin(a) * d + c.fx * ship.speed * 1.5; T.z = ship.z + Math.cos(a) * d + c.fz * ship.speed * 1.5; T.h = rand(TAU);
      T.on = true; T.t = 0; T.sink = 0; T.g.visible = true;
      this.fx.ringAt(T.x, T.z, 1.6, 1.2, 0.18);
      return;
    }
    T.t += dt;
    if (T.sink === 0 && (T.t > 18 || Math.hypot(T.x - ship.x, T.z - ship.z) < 4.2)) { T.sink = 0.001; this.fx.ringAt(T.x, T.z, 1.8, 1.4, 0.18); this.fx.foamAt(T.x, T.z, 0.7, 1.5); }
    if (T.sink > 0) T.sink += dt / 1.1;
    T.h += Math.sin(t * 0.3) * 0.25 * dt;
    T.x += Math.sin(T.h) * 0.45 * dt; T.z += Math.cos(T.h) * 0.45 * dt;
    const s = this.sea.sample(T.x, T.z, _smp), up = smooth(clamp(T.t / 1.2, 0, 1)) - smooth(clamp(T.sink, 0, 1));
    T.g.position.set(T.x, s.h - 0.5 + up * 0.5, T.z);
    T.g.rotation.set(s.sz * 0.5 + T.sink * 0.6, T.h, -s.sx * 0.5, 'YXZ');
    const p = Math.sin(t * 2.2);
    T.fl.rotation.y = p * 0.5; T.fr.rotation.y = -p * 0.5; T.fl.rotation.z = -0.1 - p * 0.15; T.fr.rotation.z = 0.1 + p * 0.15;
    if (up > 0.25) this.sea.swimmers.push({ x: T.x, z: T.z, heading: T.h, r: 0.34, wakeLen: 2.5, strength: 0.85 * up });
    if (T.sink >= 1) { T.on = false; T.g.visible = false; T.cd = rand(35, 80); }
  }

  // --- a seal has a look at you ----------------------------------------------
  _seal(dt, t, c) {
    const S = this.seal, ship = c.ship, z = c.zone.id;
    if (!S.on) {
      S.cd -= dt;
      if (S.cd > 0) return;
      if (!(c.sea && (z === 2 || z === 4 || z === 7) && c.speed < 2.2 && !c.storm && this.sea.amp < 1.3)) { S.cd = 6; return; }
      const kind = z === 4 ? 'otter' : z === 7 ? 'pale' : 'seal';      // in the kelp it is an otter on its back
      if (S.kind !== kind || !S.m) { if (S.m) disposeObject(S.m); S.m = kind === 'otter' ? otterMesh() : sealHead(kind === 'pale'); S.kind = kind; this.scene.add(S.m); }
      const a = rand(TAU), d = rand(6.5, 11);
      S.x = ship.x + Math.sin(a) * d; S.z = ship.z + Math.cos(a) * d; S.face = Math.atan2(ship.x - S.x, ship.z - S.z) + rand(-1.5, 1.5);
      S.on = true; S.t = 0; S.life = rand(6, 11); S.m.visible = true;
      this.fx.ringAt(S.x, S.z, 1.3, 1.1, 0.16);
      return;
    }
    S.t += dt;
    const d = Math.hypot(S.x - ship.x, S.z - ship.z);
    if (d < 3.6 && S.t < S.life) S.t = S.life;
    const up = smooth(clamp(S.t / 0.7, 0, 1)) - smooth(clamp((S.t - S.life) / 0.6, 0, 1));
    if (S.kind === 'otter') {
      S.face += dt * 0.25;
      const sm = this.sea.sample(S.x, S.z, _smp);
      S.m.position.set(S.x, sm.h - 0.5 + up * 0.5, S.z);
      S.m.rotation.set(sm.sz * 0.6 + Math.sin(t * 1.3) * 0.07 + (1 - up) * 0.9, S.face, -sm.sx * 0.6 + Math.sin(t * 0.9) * 0.1, 'YXZ');
    } else {
      S.face += angDiff(S.face, Math.atan2(ship.x - S.x, ship.z - S.z)) * Math.min(1, dt * 1.6);
      S.m.position.set(S.x, this.sea.height(S.x, S.z) - 0.55 + up * 0.5 + Math.sin(t * 1.4) * 0.03, S.z);
      S.m.rotation.set(-0.25, S.face, 0, 'YXZ');
    }
    if (S.t > S.life + 0.6) { S.on = false; S.m.visible = false; S.cd = rand(30, 75); this.fx.ringAt(S.x, S.z, 1.5, 1.2, 0.16); }
  }

  // --- flying fish scatter from the bow -----------------------------------------
  _flying(dt, t, c) {
    const F = this.ffish, ship = c.ship, z = c.zone.id;
    F.cd -= dt;
    if (F.cd <= 0) {
      F.cd = rand(5, 13);
      if (c.sea && (z === 3 || z === 5) && c.day && c.speed > 2.5 && !c.storm) {
        const side = Math.random() < 0.5 ? 1 : -1, n = Math.floor(rand(3, 7));
        for (let i = 0; i < n; i++) {
          const f = F.list[i], a = ship.heading + side * rand(0.45, 1.0), sp = rand(8, 11);
          f.x = ship.x + c.fx * (ship.L * 0.5 + rand(0, 3)) + c.fz * side * (ship.B / 2 + rand(0.5, 3)); f.z = ship.z + c.fz * (ship.L * 0.5 + rand(0, 3)) - c.fx * side * (ship.B / 2 + rand(0.5, 3));
          f.vx = Math.sin(a) * sp; f.vz = Math.cos(a) * sp; f.h = a; f.t = -i * 0.07; f.life = rand(0.9, 1.5); f.wet = false;
        }
      }
    }
    for (const f of F.list) {
      if (f.t >= 1) { f.g.visible = false; continue; }
      const was = f.t;
      f.t += dt / f.life;
      if (f.t < 0) continue;
      f.x += f.vx * dt; f.z += f.vz * dt;
      const h0 = this.sea.height(f.x, f.z);
      if (was <= 0) this.fx.ringAt(f.x, f.z, 0.7, 0.7, 0.10);
      if (f.t >= 1) { f.g.visible = false; this.fx.ringAt(f.x, f.z, 0.8, 0.8, 0.18); this.fx.foamAt(f.x, f.z, 0.35, 1); continue; }
      f.g.visible = true;
      f.g.position.set(f.x, h0 + 0.2 + Math.sin(f.t * PI) * 0.55, f.z);
      f.g.rotation.set(Math.cos(f.t * PI) * -0.3, f.h, 0);
      const fl = 0.25 + Math.sin(t * 40 + f.life * 9) * 0.12;
      f.wl.rotation.z = -fl; f.wr.rotation.z = fl;
    }
  }

  // --- jellyfish drifting at the surface, lit from inside ----------------------------
  _jellies(dt, t, c) {
    const ship = c.ship, on = c.sea && c.home > 110 && (c.night > 0.5 || c.zone.glow) && !c.storm;
    const dx = Math.sin(c.windDir) * 0.12, dz = Math.cos(c.windDir) * 0.12;
    for (const j of this.jellies) {
      const d = Math.hypot(j.x - ship.x, j.z - ship.z);
      if (!j.placed || d > 36) {
        if (!on) { j.k = 0; j.g.visible = false; j.placed = false; continue; }
        const a = j.placed ? ship.heading + rand(-1.4, 1.4) : rand(TAU), r = j.placed ? rand(26, 34) : rand(7, 30);
        j.x = ship.x + Math.sin(a) * r; j.z = ship.z + Math.cos(a) * r; j.k = 0; j.placed = true;
      }
      j.k = clamp(j.k + (on && d > 2.5 ? 1 : -1.5) * dt * 0.5, 0, 1);
      if (j.k <= 0) { j.g.visible = false; if (!on) j.placed = false; continue; }
      j.x += dx * dt; j.z += dz * dt;
      const pulse = 1 + Math.sin(t * 1.7 + j.ph) * 0.13;
      j.g.visible = true;
      j.g.position.set(j.x, this.sea.height(j.x, j.z) + 0.02, j.z);
      j.g.scale.set(j.s * j.k * pulse, j.s * j.k * (2 - pulse), j.s * j.k * pulse);
      j.g.rotation.y = j.ph + t * 0.1;
    }
  }

  // --- other boats ---------------------------------------------------------------------
  _traffic(dt, t, c) {
    const ship = c.ship, z = c.zone.id, sea = this.sea;
    this.boatCd -= dt;
    if (this.boatCd <= 0) {
      this.boatCd = rand(18, 40);
      if (c.sea && z <= 5 && c.home > 150 && this.boats.length < 2 && !c.storm) this._spawnBoat(c);
    }
    this.colliders.length = 0;
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const b = this.boats[i];
      const dist = Math.hypot(b.x - ship.x, b.z - ship.z);
      if (dist > 135 || !c.sea) { this._dropBoat(b); this.boats.splice(i, 1); continue; }
      // steer: hold the course, but give the player and anything solid a wide berth
      let turn = angDiff(b.h, b.course) * 0.6;
      if (b.v > 0) {
        const ax = b.x + Math.sin(b.h) * b.L, az = b.z + Math.cos(b.h) * b.L;
        const hit = this.g.world.collide(ax, az, b.L * 0.9);
        if (hit && hit.c !== b.col) turn = (Math.sin(b.h) * hit.nz - Math.cos(b.h) * hit.nx > 0 ? -1 : 1) * 0.9;
        const pd = Math.hypot(ax - ship.x, az - ship.z);
        const hd = Math.hypot(ax, az);
        if (hd < 135) turn = (Math.sin(b.h) * az - Math.cos(b.h) * ax > 0 ? -1 : 1) * 0.9;
        if (pd < 12 + ship.L * 0.6) turn = (Math.sin(b.h) * (az - ship.z) - Math.cos(b.h) * (ax - ship.x) > 0 ? -1 : 1) * 0.9;
      }
      b.h += clamp(turn, -0.5, 0.5) * dt;
      const fx = Math.sin(b.h), fz = Math.cos(b.h), px = fz, pz = -fx;
      b.x += fx * b.v * dt; b.z += fz * b.v * dt;
      const hl = b.L * 0.38, hb = b.B * 0.42;
      const hBow = sea.height(b.x + fx * hl, b.z + fz * hl), hStern = sea.height(b.x - fx * hl, b.z - fz * hl);
      const hPort = sea.height(b.x + px * hb, b.z + pz * hb), hStbd = sea.height(b.x - px * hb, b.z - pz * hb), hMid = sea.height(b.x, b.z);
      b.y = damp(b.y, lerp((hBow + hStern + hPort + hStbd + hMid * 2) / 6, Math.max(hBow, hStern, hPort, hStbd, hMid), 0.6) + 0.03, 6, dt);
      b.pitch = damp(b.pitch, -Math.atan2(hBow - hStern, hl * 2), 5, dt);
      b.roll = damp(b.roll, Math.atan2(hPort - hStbd, hb * 2), 5, dt);
      b.group.position.set(b.x, b.y, b.z);
      b.group.rotation.set(b.pitch, b.h, b.roll);
      b.hull.x = b.x; b.hull.z = b.z; b.hull.heading = b.h; b.hull.speed = b.v; b.hull.on = dist < 110 ? 1 : 0;
      b.col.x = b.x; b.col.z = b.z; this.colliders.push(b.col);
      // crew, oars, flag, smoke, wake
      b.ch.animate(dt, b.pose, 1);
      const parts = b.model.parts;
      if (parts.oars) {
        const rowing = b.v > 0.1 && b.pose === 'row';
        if (rowing) b.oar += dt * (2.5 + b.v * 0.45);
        strokeOars(parts.oars, b.oar, rowing ? 1 : 0, 0);
        b.ch.stroke = b.oar;
      }
      if (parts.flag) waveFlag(parts.flag, t + b.ph, angDiff(b.h, c.windDir), clamp(c.wind + b.v * 0.03, 0.1, 1));
      if (parts.radar) parts.radar.rotation.y += dt * 2.4;
      b.fxT -= dt;
      if (b.fxT <= 0 && dist < 70) {
        b.fxT = 0.45;
        if (b.v > 0.5) {
          const sx = b.x - fx * b.L * 0.48, sz = b.z - fz * b.L * 0.48, k = clamp(b.v / 10, 0.25, 1.2), w = b.B * 0.3;
          for (const sg of [1, -1]) this.fx.foamAt(sx + px * w * sg, sz + pz * w * sg, (0.6 + k) * (0.6 + b.B * 0.12), 1.6 + k * 1.4, px * sg * 0.9 - fx * 0.3, pz * sg * 0.9 - fz * 0.3);
          for (const e of parts.smoke) { b.group.localToWorld(_v.set(e.x, e.y, e.z)); this.fx.smokeAt(_v.x, _v.y, _v.z, e.kind, -fx * b.v * 0.2 + Math.sin(c.windDir) * c.wind * 2, -fz * b.v * 0.2 + Math.cos(c.windDir) * c.wind * 2); }
        }
      }
      if (c.night > 0.2) this.lights.push({ x: b.x, y: b.y + b.model.deck.y + 2.2, z: b.z, color: 0xffc27a, range: 8 + b.L * 0.4, power: 0.9 });
    }
  }
  _spawnBoat(c) {
    const ship = c.ship, z = c.zone.id;
    const anchored = Math.random() < 0.4;
    const id = z <= 2 ? pick(['dinghy', 'skiff', 'skiff']) : z <= 4 ? pick(['skiff', 'cutter', 'cutter']) : pick(['cutter', 'trawler']);
    const def = SHIP_BY_ID[id];
    const up = { engine: id === 'dinghy' ? 0 : 2 + Math.floor(rand(0, 2)), lights: 1, hold: Math.floor(rand(0, 3)), net: id !== 'dinghy' && Math.random() < 0.5 ? 1 : 0 };
    const a = anchored ? ship.heading + rand(-0.9, 0.9) : rand(TAU), d = anchored ? rand(70, 95) : 95;
    const x = ship.x + Math.sin(a) * d, zz = ship.z + Math.cos(a) * d;
    if (Math.hypot(x, zz) < 130 || this.g.world.collide(x, zz, def.L)) return;
    const model = buildBoat(def, up);
    const group = new THREE.Group(); group.rotation.order = 'YXZ'; group.add(model.group);
    const outfit = { ...pick([OUTFITS.deckhand, OUTFITS.angler, OUTFITS.merchant, OUTFITS.engineer]), coat: pick([0xe8782e, 0x3f8f8a, 0x34506b, 0xb5443a, 0xe0a83a, 0x5a8f4a]) };
    const ch = buildCharacter(outfit);
    const helm = model.lay.helm;
    let pose = model.parts.oars ? 'row' : 'steer';
    ch.group.position.set(helm.x, model.deck.y, helm.z); ch.group.rotation.y = helm.face;
    if (anchored) {
      pose = 'fish';
      const side = Math.random() < 0.5 ? 1 : -1, zc = clamp(helm.z + 0.4, model.deck.zMin + 0.4, model.deck.zMax - 0.6);
      ch.group.position.set(side * Math.max(0, model.deck.halfWidth(zc) - 0.35), model.deck.y, zc); ch.group.rotation.y = side * PI / 2;
      const rod = buildRod(Math.floor(rand(0, 3))); rod.rotation.x = PI / 2 - 0.5; ch.hand.add(rod);
    }
    group.add(ch.group);
    this.scene.add(group);
    // a moving boat aims to pass the player at a neighbourly distance
    const off = (Math.random() < 0.5 ? 1 : -1) * rand(16, 34);
    const tx = ship.x + Math.cos(a) * off + c.fx * ship.speed * 12, tz = ship.z - Math.sin(a) * off + c.fz * ship.speed * 12;
    const h = anchored ? rand(TAU) : Math.atan2(tx - x, tz - zz);
    const b = { model, group, ch, pose, x, z: zz, y: this.sea.height(x, zz), h, course: h, v: anchored ? 0 : rand(2.2, 3.4) + def.L * 0.12, pitch: 0, roll: 0, L: def.L, B: def.B, oar: 0, fxT: 0, ph: rand(10),
      hull: { x, z: zz, heading: h, L: def.L * 0.96, B: def.B * 0.92, speed: 0, on: 1 }, col: { x, z: zz, r: def.L * 0.34, soft: true } };
    this.sea.hulls.push(b.hull);
    this.boats.push(b);
  }
  _dropBoat(b) {
    const i = this.sea.hulls.indexOf(b.hull); if (i >= 0) this.sea.hulls.splice(i, 1);
    disposeObject(b.group);
  }


  // --- a ball of small fish milling under the surface; it bursts apart when the hull comes over it ------
  _school(dt, t, c) {
    const S = this.school, ship = c.ship, sea = this.sea;
    const ok = c.sea && c.zone.id <= 6 && !c.storm && c.home > 60;
    if (!S.on) {
      S.cd -= dt;
      if (S.cd > 0 || !ok) return;
      S.cd = 3;
      const a = ship.heading + rand(-1.4, 1.4), d = rand(13, 24);
      const x = ship.x + Math.sin(a) * d + c.fx * ship.speed * 2.5, z = ship.z + Math.cos(a) * d + c.fz * ship.speed * 2.5;
      if (this.g.world.collide(x, z, 4) || Math.hypot(x, z) < 62) return;
      Object.assign(S, { x, z, h: rand(TAU), on: true, k: 0, scat: 0, n: 10 + Math.floor(rand(0, 9)), jump: rand(3, 8), dir: Math.random() < 0.5 ? 1 : -1 });
      S.im.visible = true;
    }
    const d = Math.hypot(S.x - ship.x, S.z - ship.z);
    if (S.scat === 0 && d < 3.5 + ship.L * 0.3) { S.scat = 0.001; this.fx.ringAt(S.x, S.z, 2.2, 1.2, 0.22); for (let i = 0; i < 3; i++) this.g.world._jump(S.x + rand(-1.5, 1.5), S.z + rand(-1.5, 1.5)); }
    if (S.scat > 0) S.scat += dt / 1.3;
    const leave = S.scat > 0 || d > 46 || !ok;
    S.k = clamp(S.k + (leave ? -0.9 : 0.7) * dt, 0, 1);
    if (leave && S.k <= 0) { S.on = false; S.im.visible = false; S.cd = rand(8, 20); return; }
    S.h += Math.sin(t * 0.13 + S.ph) * 0.3 * dt; S.x += Math.sin(S.h) * 0.45 * dt; S.z += Math.cos(S.h) * 0.45 * dt;
    const spread = 1 + smooth(clamp(S.scat, 0, 1)) * 3, hurry = 1 + S.scat * 4;
    for (let i = 0; i < S.fish.length; i++) {
      const f = S.fish[i];
      f.a += S.dir * f.w / (0.5 + f.r * 0.5) * hurry * dt;
      const r = f.r * spread * (1 + 0.22 * Math.sin(t * 0.7 + f.ph));
      const x = S.x + Math.cos(f.a) * r * 1.25, z = S.z + Math.sin(f.a) * r;
      _d.position.set(x, sea.height(x, z) + 0.05, z);
      _d.rotation.set(0, Math.atan2(-Math.sin(f.a) * 1.25 * S.dir, Math.cos(f.a) * S.dir) + Math.sin(t * 7 + f.ph) * 0.22, 0);
      _d.scale.setScalar(i < S.n ? Math.max(1e-4, S.k * f.s * 1.15) : 1e-4);
      _d.updateMatrix(); S.im.setMatrixAt(i, _d.matrix);
    }
    S.im.instanceMatrix.needsUpdate = true;
    S.jump -= dt;
    if (S.jump <= 0 && S.scat === 0) { S.jump = rand(5, 12); this.g.world._jump(S.x + rand(-1, 1), S.z + rand(-1, 1)); }
  }

  // --- barrels, crates, a life ring, a bottle with a letter: whatever the last gale left behind ---------
  _flotsam(dt, t, c) {
    const ship = c.ship, on = c.sea && c.zone.id >= 2 && c.zone.id <= 6 && c.home > 150;
    const dx = Math.sin(c.windDir) * 0.15, dz = Math.cos(c.windDir) * 0.15;
    for (const f of this.flot) {
      const d = Math.hypot(f.x - ship.x, f.z - ship.z);
      if (f.m && (d > 52 || !c.sea)) { this.scene.remove(f.m); disposeObject(f.m); f.m = null; }
      if (!f.m) {
        f.cd -= dt;
        if (!on || f.cd > 0) continue;
        f.cd = rand(5, 16);
        const a = ship.heading + rand(-1.2, 1.2), r = rand(30, 40);
        const x = ship.x + Math.sin(a) * r, z = ship.z + Math.cos(a) * r;
        if (this.g.world.collide(x, z, 2.5)) continue;
        // barrels, crates, logs, rings and bottles are salvage now (world/salvage.js): only weed and lost floats drift by here
        f.kind = this.flot.some((o) => o !== f && o.m && o.kind === 4) ? 5 : 4;
        f.m = flotsamMesh(f.kind); f.x = x; f.z = z; f.h = rand(TAU);
        this.scene.add(f.m);
      }
      f.x += dx * dt; f.z += dz * dt;
      // the hull shoulders it aside
      const rx = f.x - ship.x, rz = f.z - ship.z, along = rx * c.fx + rz * c.fz, lat = rx * c.fz - rz * c.fx, lim = ship.B / 2 + 0.7;
      if (Math.abs(along) < ship.L / 2 + 0.7 && Math.abs(lat) < lim) { const sg = lat >= 0 ? 1 : -1, push = Math.min(lim - Math.abs(lat), dt * 4 + 0.02); f.x += c.fz * sg * push; f.z -= c.fx * sg * push; f.h += sg * dt * 1.5; }
      const s = this.sea.sample(f.x, f.z, _smp);
      f.m.position.set(f.x, s.h + f.m.userData.dy, f.z);
      f.m.rotation.set(s.sz * 0.7 + Math.sin(t * 1.1 + f.ph) * 0.07, f.h + t * 0.04, -s.sx * 0.7 + Math.sin(t * 0.8 + f.ph) * 0.07, 'YXZ');
    }
  }

  // --- far out, now and then, something far too large slides by underneath ------------------------------
  _leviathan(dt, t, c) {
    const V = this.levi, ship = c.ship, z = c.zone.id;
    if (!V.on) {
      V.cd -= dt;
      const st = this.g.quests?.step;
      if (st?.type === 'observe' && st.animal === 'shadow' && z >= 5) V.cd = Math.min(V.cd, 14);   // Dr. Wren is waiting for it
      if (V.cd > 0) return;
      if (!(c.sea && z >= 5 && !c.storm)) { V.cd = 15; return; }
      V.key = {};
      V.glow = !!c.zone.glow || c.night > 0.6; V.m.material = V.glow ? V.glowMat : V.darkMat;
      V.len = z >= 8 ? rand(26, 36) : rand(13, 19);
      const a = rand(TAU), off = rand(-5, 5);
      V.h = a + PI; V.s = 0;
      V.x = ship.x + Math.sin(a) * 46 + Math.cos(a) * off + c.fx * ship.speed * 6; V.z = ship.z + Math.cos(a) * 46 - Math.sin(a) * off + c.fz * ship.speed * 6;
      V.on = true; V.m.visible = true;
      return;
    }
    const sp = 4.2, fx = Math.sin(V.h), fz = Math.cos(V.h), px = fz, pz = -fx;
    V.x += fx * sp * dt; V.z += fz * sp * dt; V.s += sp * dt;
    const pos = V.m.geometry.attributes.position, W = V.len * 0.13, fade = smooth(clamp(V.s / 8, 0, 1)) * smooth(clamp((92 + V.len - V.s) / 8, 0, 1));
    V.m.material.opacity = (V.glow ? 0.22 : 0.4) * fade;
    for (let i = 0; i < V.n; i++) {
      const u = i / (V.n - 1), back = u * V.len, sway = Math.sin(back * 0.33 - t * 2.1) * (0.25 + u * 1.3) * (V.len / 26);
      const cx = V.x - fx * back + px * sway, cz = V.z - fz * back + pz * sway, w = leviWidth(u) * W;
      for (const sd of [-1, 1]) { const x = cx + px * w * sd, zz = cz + pz * w * sd; pos.setXYZ(i * 2 + (sd > 0 ? 1 : 0), x, this.sea.height(x, zz) + 0.06, zz); }
    }
    pos.needsUpdate = true;
    if (V.s > 92 + V.len) { V.on = false; V.m.visible = false; V.cd = rand(70, 160); }
  }

  // --- at night the wake stirs up sea-sparkle -------------------------------------------------------------
  _seaGlow(dt, t, c) {
    if (!(c.sea && c.night > 0.6 && c.speed > 1.2 && !c.storm && c.home > 120)) return;
    this.glowT -= dt;
    if (this.glowT > 0) return;
    this.glowT = 0.06;
    const ship = c.ship, lat = rand(-1, 1) * ship.B * 0.45, back = ship.L * rand(0.35, 0.6);
    const x = ship.x - c.fx * back + c.fz * lat, z = ship.z - c.fz * back - c.fx * lat;
    this.fx.spray.add({ x, y: this.sea.height(x, z) + 0.06, z, vx: rand(-0.3, 0.3), vy: rand(0.05, 0.3), vz: rand(-0.3, 0.3), size: rand(0.07, 0.14), life: rand(1, 2.2), color: pick([0x7de8ff, 0x8dffc0, 0x5fd0ff]), grav: 0.25 });
  }

  // --- the harbour's own small lives ---------------------------------------------------
  _harbour() {
    const H = this.h = { group: new THREE.Group(), t: 0 };
    H.group.name = 'harbour-life';
    this.scene.add(H.group);
    const add = (m) => { H.group.add(m); return m; };
    // a duck family and a swan on the basin
    H.ducks = [0, 1, 2, 2, 2, 2].map((k, i) => ({ m: add(duckParts(k)), lag: i === 0 ? 0 : 0.55 + i * 0.42, ph: i * 1.9, y: 0 }));
    H.swan = { m: add(duckParts(3)), s: 0 };
    H.duckS = 0; H.rise = 2;
    // the quay cat
    H.cat = { ...catParts(), x: 27, z: 13.25, to: 27, wait: rand(8, 20), h: 0, walk: 0 }; add(H.cat.g);
    // crabs on the slipway
    H.crabs = Array.from({ length: 4 }, (_, i) => ({ m: add(crabMesh()), x: 47.6 + i * 1.5, z: 11.5 + (i % 2) * 1.6, tx: 0, tz: 0, t: rand(1, 4), go: false, h: rand(TAU) }));
    for (const cb of H.crabs) { cb.tx = cb.x; cb.tz = cb.z; }
    // pigeons around the fountain
    H.pigeons = Array.from({ length: 6 }, (_, i) => { const a = i * 1.05 + rand(0.4), r = rand(2.6, 4.4); return { m: add(pigeonMesh(i)), x: 7 + Math.cos(a) * r, z: 7 + Math.sin(a) * r, tx: 0, tz: 0, t: rand(1, 5), go: false, h: rand(TAU), ph: rand(10) }; });
    for (const pg of H.pigeons) { pg.tx = pg.x; pg.tz = pg.z; }
    // a child flying a kite on the green behind the church
    { const ch = buildCharacter({ ...OUTFITS.deckhand, coat: 0xe8782e }, 0.72);
      const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), MAT.rope); line.frustumCulled = false;
      H.kite = { ch, m: add(kiteMesh()), line, x: KITE[0], z: KITE[1], kx: 0, kz: 0, k: 0 };
      add(ch.group); add(line); }
    // butterflies by day, fireflies after dark
    const spots = [[12.9, 12.9], [-3.1, 8.5], [8.5, -3.1], [4.6, 15.2], [15, 4.6], [-1.2, -1.2], [30.2, 4.5]];
    const BC = [0xf2c230, 0xf08ab0, 0x8fd0ff, 0xffffff, 0xf0703a, 0xc9a0ff];
    H.flies = BC.map((col, i) => ({ ...butterfly(col), c: spots[i % spots.length], ph: i * 2.3, sp: rand(0.7, 1.2) }));
    for (const f of H.flies) add(f.g);
    const fb = new Builder(); fb.layer('glow').box(0, 0, 0, 0.07, 0.07, 0.07, 0xd9ff7a).layer('main');
    const fgeo = fb.build({ castShadow: false }).children[0].geometry;
    const fsp = [[-1.2, -1.2], [30.2, 4.5], [-3.1, 8.5], [8.5, -3.1], [-8, 20], [20, -8], [-14, 6], [6, -14], [-20, -4], [-4, -20], [2.5, 54.5], [-4.5, 52.5]];
    H.fire = Array.from({ length: 16 }, (_, i) => { const m = new THREE.Mesh(fgeo, MAT.glow); m.visible = false; add(m); return { m, c: fsp[i % fsp.length], ph: i * 1.7, sp: rand(0.25, 0.5) }; });
  }
  _harbourUpdate(dt, t, c) {
    const H = this.h, gY = this.g.harbor.groundY, sea = this.sea;
    const near = c.home < 190 || this.g.mode !== 'sea';
    H.group.visible = near;
    if (!near) return;
    // ducks: mother leads, the rest follow in her track — continuously parting the water as they glide
    H.duckS += dt * 0.5;
    for (let i = 0; i < H.ducks.length; i++) {
      const d = H.ducks[i], p = loopAt(DUCK_LOOP, H.duckS - d.lag, _lp);
      const y = sea.height(p.x, p.z);
      d.m.visible = true;
      d.m.position.set(p.x + Math.sin(t * 1.3 + d.ph) * 0.06, y - 0.04 + Math.sin(t * 2.6 + d.ph) * 0.012, p.z + Math.cos(t * 1.1 + d.ph) * 0.06);
      d.m.rotation.y += angDiff(d.m.rotation.y, p.h + Math.sin(t * 1.7 + d.ph) * 0.12) * Math.min(1, dt * 4);
      d.m.rotation.z = Math.sin(t * 2.2 + d.ph) * 0.05;
      sea.swimmers.push({
        x: d.m.position.x, z: d.m.position.z, heading: d.m.rotation.y,
        r: i === 0 ? 0.24 : i === 1 ? 0.20 : 0.11,
        wakeLen: i === 0 ? 2.6 : i === 1 ? 1.9 : 1.05,
        strength: i === 0 ? 0.88 : i === 1 ? 0.72 : 0.42,
      });
    }
    H.swan.s += dt * 0.38;
    {
      const p = loopAt(SWAN_LOOP, H.swan.s, _lp), m = H.swan.m;
      m.visible = true;
      m.position.set(p.x, sea.height(p.x, p.z) - 0.05, p.z);
      m.rotation.y += angDiff(m.rotation.y, p.h) * Math.min(1, dt * 2.5);
      sea.swimmers.push({ x: m.position.x, z: m.position.z, heading: m.rotation.y, r: 0.28, wakeLen: 2.8, strength: 0.82 });
    }
    // fish rising in the basin (visual ring only; jumping fish emit a real splash on takeoff & landing)
    H.rise -= dt;
    if (H.rise <= 0) {
      H.rise = rand(1.5, 4.5);
      const x = rand(16, 36), z = rand(16, 56);
      if (!this.g.world.collide(x, z, 1.5) && Math.abs(z - 36) > 2.5 && !(Math.abs(x - 26) < 2.5 && z < 28.5)) { this.fx.ringAt(x, z, rand(0.5, 1), 1); if (Math.random() < 0.25) this.g.world._jump(x, z); }
    }
    // the cat keeps watch over the fish crates, and now and then moves along the quay
    { const C = H.cat;
      if (C.x !== C.to) {
        const dir = Math.sign(C.to - C.x), step = 0.9 * dt;
        C.x = Math.abs(C.to - C.x) <= step ? C.to : C.x + dir * step;
        C.h += angDiff(C.h, dir * PI / 2) * Math.min(1, dt * 8); C.walk += dt * 10;
      } else {
        C.h += angDiff(C.h, 0) * Math.min(1, dt * 4); C.walk = 0;
        C.wait -= dt; if (C.wait <= 0) { C.wait = rand(14, 32); C.to = C.to > 28.5 ? 27 : 31.6; }
      }
      C.g.position.set(C.x, gY(C.x, C.z) + Math.abs(Math.sin(C.walk)) * 0.03, C.z); C.g.rotation.y = C.h;
      C.tail.rotation.y = Math.sin(t * 1.6) * 0.5; C.tail.rotation.x = Math.sin(t * 0.9) * 0.15;
      C.head.rotation.y = C.walk ? 0 : Math.sin(t * 0.35) * 0.7 * smooth(clamp(Math.sin(t * 0.13) * 2, 0, 1));
    }
    // crabs: stand, then a quick sidelong dash
    for (const cb of H.crabs) {
      cb.t -= dt;
      if (cb.t <= 0) { cb.t = rand(1.5, 5); cb.go = true; cb.tx = clamp(cb.x + rand(-2, 2), 47.3, 52.7); cb.tz = clamp(cb.z + rand(-1.2, 1.2), 10.6, 13.9); cb.h = Math.atan2(cb.tx - cb.x, cb.tz - cb.z) + PI / 2; }
      if (cb.go) { const dx = cb.tx - cb.x, dz = cb.tz - cb.z, d = Math.hypot(dx, dz), st = 1.5 * dt; if (d <= st) { cb.x = cb.tx; cb.z = cb.tz; cb.go = false; } else { cb.x += dx / d * st; cb.z += dz / d * st; } }
      cb.m.position.set(cb.x, gY(cb.x, cb.z) + (cb.go ? Math.abs(Math.sin(t * 22)) * 0.02 : 0), cb.z); cb.m.rotation.y = cb.h;
    }
    const dayK = c.day && !c.storm && this.g.weather.type !== 'rain' && this.g.weather.type !== 'snow';
    // pigeons: peck, look about, flutter a few steps on
    for (const pg of H.pigeons) {
      pg.m.visible = dayK;
      if (!dayK) continue;
      pg.t -= dt;
      if (pg.t <= 0) { pg.t = rand(2, 7); pg.go = true; const a = rand(TAU), r = rand(2.5, 4.6); pg.tx = 7 + Math.cos(a) * r; pg.tz = 7 + Math.sin(a) * r; pg.h = Math.atan2(pg.tx - pg.x, pg.tz - pg.z); }
      let hop = 0;
      if (pg.go) { const dx = pg.tx - pg.x, dz = pg.tz - pg.z, d = Math.hypot(dx, dz), st = 1.1 * dt; if (d <= st) { pg.x = pg.tx; pg.z = pg.tz; pg.go = false; } else { pg.x += dx / d * st; pg.z += dz / d * st; hop = Math.abs(Math.sin(t * 16 + pg.ph)) * 0.05; } }
      pg.m.position.set(pg.x, gY(pg.x, pg.z) + hop, pg.z);
      pg.m.rotation.set(pg.go ? 0 : smooth(clamp(Math.sin(t * 3.1 + pg.ph) * 2 - 0.6, 0, 1)) * 0.7, pg.h + (pg.go ? 0 : Math.sin(t * 0.7 + pg.ph) * 0.5), 0, 'YXZ');
    }
    // the kite rides downwind of the child, tugging at its line
    { const K = H.kite, fly = dayK && c.wind > 0.08 && !c.fog;
      // the kite is Pip's, once Pip is in town (the town places and turns Pip; we only hold the line)
      const pip = this.g.town?.npcs?.pip;
      if (pip && !K.npc) { disposeObject(K.ch.group); K.ch = pip.ch; K.npc = true; K.x = pip.x; K.z = pip.z; }
      K.k = clamp(K.k + (fly ? 0.5 : -0.8) * dt, 0, 1);
      const vis = K.k > 0; K.m.visible = K.line.visible = vis; if (!K.npc) K.ch.group.visible = vis;
      if (vis) {
        const wx = Math.sin(c.windDir), wz = Math.cos(c.windDir), gy = gY(K.x, K.z), up = smooth(K.k);
        const out = (5 + c.wind * 3) * up + Math.sin(t * 0.5) * 0.6, side = Math.sin(t * 0.83) * 1.6 + Math.sin(t * 2.1) * 0.3;
        K.kx = damp(K.kx, K.x + wx * out + wz * side, 3, dt); K.kz = damp(K.kz, K.z + wz * out - wx * side, 3, dt);
        const ky = gy + 1.2 + (6.5 + c.wind * 2 + Math.sin(t * 1.3) * 0.5) * up;
        if (!K.npc) { K.ch.group.position.set(K.x, gy, K.z); K.ch.group.rotation.y = Math.atan2(K.kx - K.x, K.kz - K.z); K.ch.animate(dt, 'cheer', 0.5); }
        K.m.position.set(K.kx, ky, K.kz); K.m.rotation.set(-0.7 + Math.sin(t * 2.3) * 0.08, Math.atan2(K.kx - K.x, K.kz - K.z), Math.sin(t * 1.7) * 0.25, 'YXZ');
        const hp = K.ch.hand.getWorldPosition(_v), lp = K.line.geometry.attributes.position;
        lp.setXYZ(0, hp.x, hp.y, hp.z); lp.setXYZ(1, K.kx, ky, K.kz); lp.needsUpdate = true;
      }
    }
    // butterflies and fireflies
    for (const f of H.flies) {
      f.g.visible = dayK;
      if (!dayK) continue;
      const a = t * f.sp + f.ph, x = f.c[0] + Math.sin(a * 0.9) * 1.6 + Math.sin(a * 2.3) * 0.5, z = f.c[1] + Math.cos(a * 0.7) * 1.6 + Math.cos(a * 1.9) * 0.5;
      f.g.position.set(x, gY(x, z) + 0.9 + Math.sin(a * 1.6) * 0.35 + Math.abs(Math.sin(a * 5)) * 0.1, z);
      f.g.rotation.y = Math.atan2(Math.cos(a * 0.9) * 0.9, -Math.sin(a * 0.7) * 0.7);
      const fl = Math.abs(Math.sin(t * 13 + f.ph)) * 1.2;
      f.wl.rotation.z = -fl; f.wr.rotation.z = fl;
    }
    const nk = c.night > 0.55 && !c.storm;
    for (const f of H.fire) {
      const a = t * f.sp + f.ph, on = nk && Math.sin(t * 1.9 + f.ph * 3) > -0.2;
      f.m.visible = on;
      if (!on) continue;
      const x = f.c[0] + Math.sin(a) * 2.2 + Math.sin(a * 2.7) * 0.6, z = f.c[1] + Math.cos(a * 0.8) * 2.2 + Math.cos(a * 2.1) * 0.6;
      f.m.position.set(x, gY(x, z) + 0.8 + Math.sin(a * 1.3) * 0.5, z);
    }
  }
}
const _pl = new THREE.Vector3(), _smp = {}, _lp = {};
