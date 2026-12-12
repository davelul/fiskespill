// Articulated low-poly sailors: the player, crew and harbour folk.
// Local frame: +Z is the way they face, feet at y = 0, about 1.7 m tall.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { workwear } from './workwear.js';
import { shade } from '../util.js';

export const OUTFITS = {
  player: { trade: 'skipper', coat: 0xf2c230, pants: 0x34506b, skin: 0xf0c8a0, hat: 'souwester', hatCol: 0xf2c230, boots: 0x2a2a2e, beard: 0 },
  deckhand: { coat: 0x2f7fb8, pants: 0x3a3f4a, skin: 0xe6b58c, hat: 'beanie', hatCol: 0xc0392b, boots: 0x2a2a2e },
  angler: { coat: 0x5a8f4a, pants: 0x6e5a40, skin: 0xf0c8a0, hat: 'bucket', hatCol: 0xd9c79a, boots: 0x4a3a2a },
  harpooner: { coat: 0x8c2f2a, pants: 0x2a2a2e, skin: 0xc98f62, hat: 'bandana', hatCol: 0x23232d, boots: 0x2a2a2e, beard: 0x3a2a1e },
  engineer: { coat: 0xd9822b, pants: 0x34506b, skin: 0xe6b58c, hat: 'cap', hatCol: 0x34506b, boots: 0x2a2a2e },
  navigator: { coat: 0x22323f, pants: 0xe8e4d8, skin: 0xf0c8a0, hat: 'captain', hatCol: 0xf5f5f0, boots: 0x2a2a2e, beard: 0xd8d8d8 },
  cook: { coat: 0xf5f5f0, pants: 0x3a3f4a, skin: 0xd9a070, hat: 'chef', hatCol: 0xf5f5f0, boots: 0x2a2a2e },
  merchant: { coat: 0x7d3c98, pants: 0x4a3a2a, skin: 0xf0c8a0, hat: 'cap', hatCol: 0xe8c15a, boots: 0x4a3a2a },
  scientist: { coat: 0xe8f0f2, pants: 0x19a7a0, skin: 0xc98f62, hat: 'none', hair: 0x3a2a1e, boots: 0x2a2a2e },
};

const FOOT_MAT = new THREE.MeshBasicMaterial({ color: 0x1a1208, transparent: true, opacity: 0.32, depthWrite: false });
const FOOT_GEO = new THREE.CircleGeometry(0.36, 14).rotateX(-Math.PI / 2);
FOOT_GEO.userData.shared = true;

export function buildCharacter(o = OUTFITS.player, scale = 1, style = 'faceted') {
  const group = new THREE.Group();
  const root = new THREE.Group(); // bobs / leans
  group.add(root);
  group.scale.setScalar(scale);
  // a soft dark patch under the feet, so people read as standing on the ground and not hovering over it
  const foot = new THREE.Mesh(FOOT_GEO, FOOT_MAT);
  foot.scale.set(1, 1, 0.8); foot.position.y = 0.025; foot.renderOrder = 1; foot.name = 'shadow';
  group.add(foot);
  const part = (fn, x, y, z, parent = root) => {
    const b = new Builder();
    b.jit = 0.02;
    fn(b);
    const m = b.build();
    const g = new THREE.Group();
    g.add(m);
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const skin = o.skin, coat = o.coat;
  const suit = o.trade && style !== 'classic' ? workwear(o, style === 'angular') : null;
  const body = part(suit?.body ?? ((b) => {
    b.box(0, 0, 0, 0.5, 0.62, 0.3, coat, { top: 0.92 });
    b.box(0, 0, 0, 0.52, 0.1, 0.32, shade(coat, 0.8));
    b.box(0, 0.2, 0.155, 0.06, 0.4, 0.01, shade(coat, 0.75)); // zip
  }), 0, 0.72, 0);
  const head = part(suit?.head ?? ((b) => {
    b.box(0, 0, 0, 0.34, 0.34, 0.32, skin);
    b.box(-0.08, 0.17, 0.161, 0.05, 0.06, 0.01, 0x2a2a2e); b.box(0.08, 0.17, 0.161, 0.05, 0.06, 0.01, 0x2a2a2e); // eyes
    if (o.beard) { b.box(0, -0.02, 0.1, 0.36, 0.14, 0.16, o.beard); }
    if (o.hair) b.box(0, 0.26, -0.03, 0.37, 0.12, 0.34, o.hair);
    const h = o.hatCol;
    if (o.hat === 'souwester') { b.box(0, 0.3, -0.04, 0.5, 0.05, 0.56, h); b.box(0, 0.33, 0, 0.36, 0.14, 0.34, h, { top: 0.8 }); b.box(0, 0.28, -0.26, 0.4, 0.04, 0.2, shade(h, 0.85)); }
    else if (o.hat === 'beanie') { b.box(0, 0.26, 0, 0.37, 0.16, 0.35, h, { top: 0.8 }); b.box(0, 0.42, 0, 0.1, 0.08, 0.1, 0xf5f5f0); }
    else if (o.hat === 'bucket') { b.box(0, 0.3, 0, 0.5, 0.04, 0.48, h); b.box(0, 0.32, 0, 0.34, 0.14, 0.32, h, { top: 0.85 }); }
    else if (o.hat === 'bandana') { b.box(0, 0.26, 0, 0.37, 0.1, 0.35, h); b.box(0.12, 0.22, -0.2, 0.08, 0.08, 0.14, h); }
    else if (o.hat === 'cap') { b.box(0, 0.3, 0, 0.36, 0.1, 0.34, h); b.box(0, 0.3, 0.22, 0.3, 0.03, 0.16, shade(h, 0.8)); }
    else if (o.hat === 'captain') { b.box(0, 0.3, 0, 0.4, 0.1, 0.38, h); b.box(0, 0.4, 0, 0.44, 0.06, 0.42, h); b.box(0, 0.3, 0.22, 0.32, 0.03, 0.14, 0x22323f); b.box(0, 0.34, 0.2, 0.1, 0.07, 0.01, 0xe8c15a); }
    else if (o.hat === 'chef') { b.box(0, 0.3, 0, 0.36, 0.12, 0.34, h); b.box(0, 0.42, 0, 0.42, 0.2, 0.4, h); }
  }), 0, 1.36, 0);
  // Arms and legs bend in the middle (elbows, knees). Each half is its own block, with a small
  // block at the joint so a bent limb never opens a gap; the totals match the old straight limbs.
  const limb = (x, y, upper, lower, w, col, endCol) => {
    const arm = y > 1;
    const top = part((b) => suit ? suit.upper(b, arm, upper) : b.box(0, -upper, 0, w, upper, w, col), x, y, 0);
    const bot = part((b) => {
      if (suit) return suit.lower(b, arm, lower);
      b.box(0, -0.055, 0, w * 0.97, 0.11, w * 0.97, col);                   // the joint
      b.box(0, -lower, 0, w, lower, w, col);
      b.box(0, -lower - 0.01, 0, w + 0.02, 0.14, w + 0.04, endCol);
    }, 0, -upper, 0, top);
    return [top, bot];
  };
  const [armL, foreL] = limb(0.32, 1.3, 0.27, 0.25, 0.14, coat, skin);
  const [armR, foreR] = limb(-0.32, 1.3, 0.27, 0.25, 0.14, coat, skin);
  // legs run the full 0.72 m from hip to ground, so the boot soles sit at y = 0
  const [legL, shinL] = limb(0.13, 0.72, 0.36, 0.35, 0.17, o.pants, o.boots);
  const [legR, shinR] = limb(-0.13, 0.72, 0.36, 0.35, 0.17, o.pants, o.boots);
  if (suit?.prop) part(suit.prop, 0, 0, 0, foreL);
  const hand = new THREE.Group(); // attach held items here
  hand.position.set(0, -0.28, 0.05);
  foreR.add(hand);

  const ch = { group, root, body, head, armL, armR, legL, legR, foreL, foreR, shinL, shinR, hand, pose: 'idle', phase: Math.random() * 10, moving: 0 };

  // pose: idle | walk | run | row | steer | castback | flick | cast | fish | jig | alert | strike | proud | reel | haul | cheer | trophy | sit
  // Rotations: a negative x swings a limb forward; a positive knee folds the shin back, a negative
  // elbow lifts the forearm. On their feet the body is lowered each frame so the lower foot just
  // touches the ground: no floating mid-stride and no feet sinking through the floor.
  ch.animate = (dt, pose = ch.pose, speed = 1) => {
    ch.pose = pose;
    ch.phase += dt * (pose === 'run' ? 13.5 * Math.max(0.8, speed) : pose === 'walk' ? 8 * Math.max(0.6, speed) : pose === 'row' ? 3.2 * speed : pose === 'reel' ? 14 : pose === 'haul' ? 6 : 2);
    const p = ch.phase, s = Math.sin(p), c = Math.cos(p);
    let aL = 0, aR = 0, lL = 0, lR = 0, kL = 0.04, kR = 0.04, eL = -0.1, eR = -0.1, bob = 0, lean = 0, aLz = 0, aRz = 0, hy = 0, by = 0, onFeet = true;
    switch (pose) {
      case 'walk': {
        const st = Math.min(1, 0.6 + speed * 0.3);                            // stride grows with speed
        lL = -s * 0.55 * st; lR = s * 0.55 * st;
        kL = 0.06 + Math.max(0, c) * 0.95 * st; kR = 0.06 + Math.max(0, -c) * 0.95 * st;   // the swinging leg folds at the knee
        aL = s * 0.55 * st; aR = -s * 0.55 * st;
        eL = -0.22 - 0.35 * Math.max(0, -s) * st; eR = -0.22 - 0.35 * Math.max(0, s) * st;
        lean = 0.05 * st; bob = Math.abs(c) * 0.02; break;
      }
      case 'run': {
        lL = -s * 0.92; lR = s * 0.92;
        kL = 0.14 + Math.max(0, c) * 1.32 + Math.max(0, s) * 0.24;
        kR = 0.14 + Math.max(0, -c) * 1.32 + Math.max(0, -s) * 0.24;
        aL = s * 0.96; aR = -s * 0.96;
        eL = -1.02 - 0.34 * Math.max(0, -s); eR = -1.02 - 0.34 * Math.max(0, s);
        aLz = 0.08; aRz = -0.08;
        lean = 0.22; bob = Math.abs(c) * 0.065; by = s * 0.14; break;
      }
      case 'row': {   // ch.stroke is the oars' own phase when someone drives them: reach at the catch, lean back through the pull
        const sw = Math.cos(ch.stroke ?? p) * (ch.strokeAmp ?? 1);
        aL = aR = -1.05 - 0.3 * sw; eL = eR = -0.2 - 0.45 * (1 + sw) * 0.5;   // elbows draw back through the pull
        lean = 0.05 + 0.3 * sw; lL = lR = -1.4 + 0.12 * sw; kL = kR = 1.05 - 0.3 * sw; bob = -0.38; onFeet = false; break;
      }
      case 'sit': lL = lR = -1.45; kL = kR = 1.35; bob = -0.38; aL = aR = -0.35; eL = eR = -0.55; onFeet = false; break;
      case 'steer': aL = -0.95 + s * 0.08; aR = -0.95 - s * 0.08; eL = eR = -0.4; break;
      case 'cast': {
        const power = ch.castPower ?? 1;
        aR = -0.75 - 0.97 * power; eR = -0.08 * power;
        aL = -0.6 - 0.46 * power; eL = -0.42; aLz = -0.18 * power;
        lean = -0.34 * power; by = -0.18 * power;
        lL = -0.24 * power; kL = 0.05 + 0.21 * power; kR = 0.05 + 0.19 * power;
        break;
      }
      case 'castback': aR = -2.4; eR = -0.4; aL = -0.5; eL = -0.4; lean = -0.15; lR = 0.12; kR = 0.12; break;   // rod back over the shoulder
      case 'jig': aR = -1.25; eR = -0.15; aL = -0.75; eL = -0.5; break;                                          // a small lift of the rod
      case 'alert': aR = -0.85 + s * 0.04; eR = 0; aL = -0.8; eL = -0.55; lean = 0.18; kL = kR = 0.2; break;      // leaning in, watching the float
      case 'flick': aR = -0.55; eR = 0; aL = -0.6; eL = -0.4; lean = 0.15; lL = -0.2; kL = 0.2; break;                  // the forward flick of a cast
      case 'proud': { const j = Math.abs(Math.sin(p * 3)); aR = -1.05; eR = -0.1; aL = -2.9 + s * 0.2; eL = -0.15; aLz = 0.3; bob = j * 0.06; lean = -0.1; break; }   // rod up, fish on, other arm waving
      case 'strike': aR = -1.3; eR = -0.1; aL = -1.6; eL = -0.6; lean = -0.22; lR = -0.25; kR = 0.25; break;      // rod snapped up
      case 'fish': aR = -1.0 + s * 0.03; eR = 0; aL = -0.75; eL = -0.5; bob = Math.sin(p * 0.5) * 0.01; break;
      case 'scoop':
        aR = -1.54; eR = -0.32; aL = -0.77; eL = -0.14;
        lean = 0.27; lL = -0.24; kL = 0.34; kR = 0.23; break;
      case 'brace': // plant both feet, lean back, keep the off hand on the grip
        aR = -1.12; eR = -0.08; aL = -1.03; eL = -0.68; aLz = -0.28;
        lean = -0.27 + c * 0.02; lR = -0.26; kR = 0.32; kL = 0.19; break;
      case 'reel': aR = -1.2; eR = 0; aL = -0.9 + s * 0.2; eL = -0.7; lean = -0.2 + c * 0.03; lR = -0.2; kR = 0.2; break;
      case 'haul': aL = -1.3 + s * 0.5; aR = -1.3 - s * 0.5; eL = -0.3 - 0.3 * Math.max(0, s); eR = -0.3 - 0.3 * Math.max(0, -s); lean = 0.15 + s * 0.08; kL = kR = 0.25; break;
      case 'trophy': aL = aR = -2.95; eL = eR = -0.1; aLz = 0.22; aRz = -0.22; lean = -0.06; bob = Math.sin(p * 1.5) * 0.015; break;   // a catch held up over the head in both hands
      case 'cheer': { const j = Math.abs(Math.sin(p * 3)); aL = aR = -2.9 + s * 0.2; eL = eR = -0.15; bob = j * 0.12; kL = kR = 0.15 + (1 - j) * 0.35; aLz = 0.3; aRz = -0.3; break; }
      default: aL = s * 0.04; aR = -s * 0.04; eL = eR = -0.12; bob = s * 0.006; hy = Math.sin(p * 0.3) * 0.25; kL = 0.03; kR = 0.06 + Math.max(0, Math.sin(p * 0.21)) * 0.08;   // weight on one leg, now and then
    }
    if (suit?.prop && pose === 'idle') {
      aL = -0.25;
      eL = -1.14 + s * 0.07;
      if (ch.atWork) {
        const look = Math.max(0, Math.sin(p * 0.6));
        eL -= look * 0.41; hy = look * 0.37;
        lean = look * 0.08;
      }
    }
    if (ch.gesture > 0 && pose === 'idle') {
      // Short wave with the right hand, leaving the other free for the ledger.
      aR = -1.45; aRz = -0.58 + Math.sin(ch.gesture * 15) * 0.24;
      eR = -1.32; hy = 0;
    }
    const k = Math.min(1, dt * 14);
    armL.rotation.x += (aL - armL.rotation.x) * k; armR.rotation.x += (aR - armR.rotation.x) * k;
    armL.rotation.z += (aLz - armL.rotation.z) * k; armR.rotation.z += (aRz - armR.rotation.z) * k;
    foreL.rotation.x += (eL - foreL.rotation.x) * k; foreR.rotation.x += (eR - foreR.rotation.x) * k;
    legL.rotation.x += (lL - legL.rotation.x) * k; legR.rotation.x += (lR - legR.rotation.x) * k;
    shinL.rotation.x += (kL - shinL.rotation.x) * k; shinR.rotation.x += (kR - shinR.rotation.x) * k;
    // how far down each foot reaches from the hip, with the legs as they are now
    const reach = (t, kn) => 0.36 * Math.cos(t) + 0.36 * Math.cos(t + kn);
    const ground = Math.max(reach(legL.rotation.x, shinL.rotation.x), reach(legR.rotation.x, shinR.rotation.x)) - 0.72;
    ch.lift = (ch.lift ?? 0) + (bob - (ch.lift ?? 0)) * k;
    const want = onFeet ? ground + ch.lift : bob;
    // standing, the feet stay planted frame by frame; getting up from a seat is eased
    if (onFeet && Math.abs(want - root.position.y) < 0.08) root.position.y = want;
    else root.position.y += (want - root.position.y) * k;
    root.rotation.x += (lean - root.rotation.x) * k;
    body.rotation.y += (by - body.rotation.y) * k;
    head.rotation.x += ((ch.atWork && suit?.prop ? hy * 0.85 : 0) - head.rotation.x) * k;
    head.rotation.y += (hy - head.rotation.y) * k;
  };
  return ch;
}
