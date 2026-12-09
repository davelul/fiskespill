// Little rounded sailors: the player, crew and harbour folk.
// Local frame: +Z is the way they face, feet at y = 0, about 1.7 m tall.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { shade } from '../util.js';

export const OUTFITS = {
  player: { coat: 0xf2c230, pants: 0x34506b, skin: 0xf0c8a0, hat: 'souwester', hatCol: 0xf2c230, boots: 0x2a2a2e, beard: 0 },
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

export function buildCharacter(o = OUTFITS.player, scale = 1) {
  const group = new THREE.Group();
  const root = new THREE.Group(); // bobs / leans
  group.add(root);
  group.scale.setScalar(scale);
  // a soft dark patch under the feet, so people read as standing on the ground and not hovering over it
  const foot = new THREE.Mesh(new THREE.CircleGeometry(0.36, 14).rotateX(-Math.PI / 2), FOOT_MAT);
  foot.scale.set(1, 1, 0.8); foot.position.y = 0.025; foot.renderOrder = 1; foot.name = 'shadow';
  group.add(foot);
  const part = (fn, x, y, z) => {
    const b = new Builder();
    b.jit = 0.02;
    fn(b);
    const m = b.build();
    const g = new THREE.Group();
    g.add(m);
    g.position.set(x, y, z);
    root.add(g);
    return g;
  };
  const skin = o.skin, coat = o.coat, dark = shade(coat, 0.78);
  // Rounded, low-poly people: tapered limbs, a coat that flares a little at the hem, a round head.
  // Pivots are where the old blocky figure had them, so every pose and held item still fits.
  const body = part((b) => {
    b.push().scale(1, 1, 0.8);                                                   // a little flatter front to back
    b.lathe(0, 0, 0, [[0.21, -0.05], [0.235, 0.0], [0.2, 0.2], [0.215, 0.42], [0.22, 0.52], [0.15, 0.62], [0.07, 0.66]], coat, 10);
    b.cyl(0, -0.05, 0, 0.24, 0.24, 0.07, dark, 10);                             // hem band
    b.cyl(0, 0.2, 0, 0.205, 0.205, 0.06, shade(o.pants, 0.7), 10);               // belt
    b.pop();
    b.box(0, 0.2, 0.162, 0.07, 0.06, 0.02, 0xd9b35a);                            // buckle
    b.box(0, 0.27, 0.16, 0.03, 0.3, 0.02, dark);                                 // placket
    for (const sg of [1, -1]) b.box(sg * 0.07, 0.55, 0.12, 0.1, 0.06, 0.08, shade(coat, 0.9), { top: 0.6 }); // collar
    b.cyl(0, 0.6, 0, 0.075, 0.07, 0.12, skin, 7);                               // neck
  }, 0, 0.72, 0);
  const head = part((b) => {
    b.sphere(0, 0.18, 0, 0.18, skin, 10, 0.2, 0.175);
    b.sphere(0, 0.15, 0.17, 0.035, shade(skin, 0.92), 6, 0.04, 0.03);           // nose
    for (const sg of [1, -1]) {
      b.sphere(sg * 0.07, 0.21, 0.158, 0.03, 0x23232b, 6, 0.036, 0.014);         // eyes
      b.sphere(sg * 0.168, 0.17, -0.01, 0.035, shade(skin, 0.95), 5, 0.045, 0.025); // ears
    }
    if (o.beard) { b.sphere(0, 0.07, 0.07, 0.15, o.beard, 8, 0.11, 0.12); b.sphere(0, 0.13, 0.14, 0.07, o.beard, 6, 0.03, 0.03); }
    if (o.hair) { b.sphere(0, 0.25, -0.025, 0.18, o.hair, 9, 0.15, 0.18); b.sphere(0, 0.16, -0.08, 0.165, o.hair, 8, 0.14, 0.13); }
    const h = o.hatCol;
    if (o.hat === 'souwester') {
      b.lathe(0, 0.27, -0.03, [[0.0, 0.0], [0.3, 0.0], [0.27, 0.035], [0.2, 0.04], [0.19, 0.12], [0.12, 0.18], [0.0, 0.19]], h, 12);
      b.at(0, 0.27, -0.2, (c) => c.box(0, -0.06, 0, 0.42, 0.04, 0.14, shade(h, 0.85), { top: 1.05 }));
    } else if (o.hat === 'beanie') {
      b.sphere(0, 0.24, 0, 0.19, h, 10, 0.16, 0.19);
      b.cyl(0, 0.2, 0, 0.195, 0.195, 0.07, shade(h, 0.85), 10);
      b.sphere(0, 0.42, 0, 0.055, 0xf5f5f0, 6);
    } else if (o.hat === 'bucket') {
      b.lathe(0, 0.26, 0, [[0.0, 0.0], [0.28, -0.03], [0.27, 0.0], [0.19, 0.02], [0.17, 0.14], [0.0, 0.15]], h, 12);
    } else if (o.hat === 'bandana') {
      b.sphere(0, 0.25, -0.01, 0.185, h, 10, 0.13, 0.185);
      b.sphere(0.06, 0.2, -0.19, 0.05, h, 6); b.sphere(0.1, 0.14, -0.21, 0.04, h, 5, 0.07, 0.03);
    } else if (o.hat === 'cap') {
      b.sphere(0, 0.26, -0.01, 0.185, h, 10, 0.12, 0.185);
      b.cyl(0, 0.24, 0.17, 0.12, 0.12, 0.025, shade(h, 0.8), 8);
    } else if (o.hat === 'captain') {
      b.cyl(0, 0.27, 0, 0.19, 0.22, 0.12, h, 12);
      b.cyl(0, 0.27, 0, 0.195, 0.195, 0.045, 0x22323f, 12);
      b.cyl(0, 0.255, 0.15, 0.11, 0.11, 0.025, 0x22323f, 8);
      b.sphere(0, 0.33, 0.2, 0.035, 0xe8c15a, 6, 0.03, 0.015);
    } else if (o.hat === 'chef') {
      b.cyl(0, 0.27, 0, 0.18, 0.19, 0.15, h, 12);
      b.sphere(0, 0.47, 0, 0.22, h, 10, 0.12, 0.22);
    }
  }, 0, 1.36, 0);
  // arms hang from the shoulder: a sleeve that narrows to the cuff, and a hand
  const arm = (x) => part((b) => {
    b.sphere(0, -0.02, 0, 0.085, coat, 7);
    b.cyl(0, -0.46, 0, 0.065, 0.085, 0.46, coat, 7);
    b.cyl(0, -0.48, 0, 0.07, 0.07, 0.05, dark, 7);
    b.sphere(0, -0.54, 0.0, 0.058, skin, 7, 0.07, 0.06);
  }, x, 1.3, 0);
  const armL = arm(0.27);
  const armR = arm(-0.27);
  // legs run the full 0.72 m from hip to ground, so the boot soles sit at y = 0
  const leg = (x) => part((b) => {
    b.cyl(0, -0.5, 0, 0.075, 0.1, 0.52, o.pants, 7);
    b.cyl(0, -0.68, 0, 0.085, 0.08, 0.2, o.boots, 7);                         // boot shaft
    b.sphere(0, -0.67, 0.05, 0.09, o.boots, 7, 0.05, 0.13);                    // toe
    b.box(0, -0.72, 0.03, 0.17, 0.03, 0.26, shade(o.boots, 0.7));               // sole
  }, x, 0.72, 0);
  const legL = leg(0.1);
  const legR = leg(-0.1);
  const hand = new THREE.Group(); // attach held items here
  hand.position.set(0, -0.55, 0.05);
  armR.add(hand);

  const ch = { group, root, body, head, armL, armR, legL, legR, hand, pose: 'idle', phase: Math.random() * 10, moving: 0 };

  // pose: idle | walk | row | steer | cast | fish | reel | haul | cheer | sit
  ch.animate = (dt, pose = ch.pose, speed = 1) => {
    ch.pose = pose;
    ch.phase += dt * (pose === 'walk' ? 9 * speed : pose === 'row' ? 3.2 * speed : pose === 'reel' ? 14 : pose === 'haul' ? 6 : 2);
    const p = ch.phase, s = Math.sin(p), c = Math.cos(p);
    let aL = 0, aR = 0, lL = 0, lR = 0, bob = 0, lean = 0, aLz = 0, aRz = 0, hy = 0;
    switch (pose) {
      case 'walk': aL = s * 0.7; aR = -s * 0.7; lL = -s * 0.75; lR = s * 0.75; bob = Math.abs(c) * 0.05; break;
      case 'row': {   // ch.stroke is the oars' own phase when someone drives them: reach at the catch, lean back through the pull
        const sw = Math.cos(ch.stroke ?? p) * (ch.strokeAmp ?? 1);
        aL = aR = -0.95 - 0.45 * sw; lean = 0.05 + 0.3 * sw; lL = lR = -1.35 + 0.12 * sw; bob = -0.38; break;
      }
      case 'sit': lL = lR = -1.35; bob = -0.38; aL = aR = -0.3; break;
      case 'steer': aL = -1.15 + s * 0.08; aR = -1.15 - s * 0.08; break;
      case 'cast': aR = -2.6; aL = -0.4; lean = -0.12; break;
      case 'fish': aR = -1.0 + s * 0.03; aL = -0.75; bob = Math.sin(p * 0.5) * 0.01; break;
      case 'reel': aR = -1.2; aL = -0.9 + s * 0.2; lean = -0.2 + c * 0.03; break;
      case 'haul': aL = -1.3 + s * 0.5; aR = -1.3 - s * 0.5; lean = 0.15 + s * 0.08; break;
      case 'cheer': aL = aR = -2.9 + s * 0.2; bob = Math.abs(Math.sin(p * 3)) * 0.12; aLz = 0.3; aRz = -0.3; break;
      default: aL = s * 0.04; aR = -s * 0.04; bob = s * 0.008; hy = Math.sin(p * 0.3) * 0.25;
    }
    const k = Math.min(1, dt * 14);
    armL.rotation.x += (aL - armL.rotation.x) * k; armR.rotation.x += (aR - armR.rotation.x) * k;
    armL.rotation.z += (aLz - armL.rotation.z) * k; armR.rotation.z += (aRz - armR.rotation.z) * k;
    legL.rotation.x += (lL - legL.rotation.x) * k; legR.rotation.x += (lR - legR.rotation.x) * k;
    root.position.y += (bob - root.position.y) * k;
    root.rotation.x += (lean - root.rotation.x) * k;
    head.rotation.y += (hy - head.rotation.y) * k;
  };
  return ch;
}
