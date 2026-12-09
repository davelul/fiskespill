// Little blocky sailors: the player, crew and harbour folk.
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
  const skin = o.skin, coat = o.coat;
  const body = part((b) => {
    b.box(0, 0, 0, 0.5, 0.62, 0.3, coat, { top: 0.92 });
    b.box(0, 0, 0, 0.52, 0.1, 0.32, shade(coat, 0.8));
    b.box(0, 0.2, 0.155, 0.06, 0.4, 0.01, shade(coat, 0.75)); // zip
  }, 0, 0.72, 0);
  const head = part((b) => {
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
  }, 0, 1.36, 0);
  const limb = (x, y, len, w, col, endCol) => part((b) => {
    b.box(0, -len, 0, w, len, w, col);
    b.box(0, -len - 0.01, 0, w + 0.02, 0.14, w + 0.04, endCol);
  }, x, y, 0);
  const armL = limb(0.32, 1.3, 0.52, 0.14, coat, skin);
  const armR = limb(-0.32, 1.3, 0.52, 0.14, coat, skin);
  // legs run the full 0.72 m from hip to ground, so the boot soles sit at y = 0
  const legL = limb(0.13, 0.72, 0.71, 0.17, o.pants, o.boots);
  const legR = limb(-0.13, 0.72, 0.71, 0.17, o.pants, o.boots);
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
