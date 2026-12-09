// The people: the player, crew and harbour folk. One smooth skinned mesh each (humanmesh.js).
// Local frame: +Z is the way they face, feet at y = 0, about 1.8 m tall (hips 0.9: sitting lowers them 0.56 onto a seat).

import * as THREE from 'three';
import { MAT } from '../render/materials.js';
import { buildHumanGeometry, buildBones, HAND_AT } from './humanmesh.js';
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
  // one smooth skinned body (see humanmesh.js); the bones are the parts the poses turn
  const { root: rootBone, list: bones } = buildBones();
  const mesh = new THREE.SkinnedMesh(buildHumanGeometry(o), MAT.main);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'body';
  mesh.add(rootBone);
  root.add(mesh);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  const [, body, head, armL, armR, legL, legR] = bones;
  const hand = new THREE.Group(); // attach held items here
  hand.position.set(...HAND_AT);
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
        aL = aR = -0.95 - 0.45 * sw; lean = 0.05 + 0.3 * sw; lL = lR = -1.35 + 0.12 * sw; bob = -0.56; break;
      }
      case 'sit': lL = lR = -1.35; bob = -0.56; aL = aR = -0.3; break;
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
