// The strange edge (phase D, 11 Dec 2026): out past 18.5 km, in every direction, the sea stops making sense.
// Now and then a light drifts under the water with nothing to make it, and in the fog a fish hangs in the air,
// swimming slowly through nothing. Both are rare, and both fade if you come close, so they stay a mystery.

import * as THREE from 'three';
import { FISH } from '../data/fish.js';
import { buildFish, animateFish, fishLength } from '../models/fishmodel.js';
import { disposeObject } from '../render/builder.js';
import { WORLD_EDGE } from '../data/zones.js';
import { clamp, rand, smoothstep, TAU } from '../util.js';

export const EDGE_R = 18500;

export function glowDisc() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class StrangeEdge {
  constructor(game) {
    this.g = game;
    this.things = [];
    this.t = 8;
    this.tex = null;
  }

  update(dt) {
    const g = this.g, ship = g.ship;
    const d = Math.hypot(ship.x, ship.z), on = g.mode === 'sea' && d > EDGE_R;
    for (const o of this.things) this._step(o, dt);
    this.things = this.things.filter((o) => { if (o.dead) { disposeObject(o.mesh); return false; } return true; });
    if (!on) { for (const o of this.things) o.leaving = true; return; }
    this.t -= dt;
    if (this.t > 0 || this.things.length >= 2) return;
    this.t = rand(16, 30);
    const deep = smoothstep(EDGE_R, WORLD_EDGE, d);
    if (Math.random() > 0.3 + deep * 0.4) return;               // rare, a little less rare right at the edge
    const fog = g.weather.type === 'fog' || g.weather.p?.fog > 0.4;
    if (fog && Math.random() < 0.6) this._fish(); else this._light();
  }

  // somewhere ahead and to the side, out of reach but in view
  _spot(min = 26, max = 46) {
    const ship = this.g.ship, a = ship.heading + rand(-1.1, 1.1), r = rand(min, max);
    return { x: ship.x + Math.sin(a) * r, z: ship.z + Math.cos(a) * r };
  }

  _light() {
    this.tex ??= glowDisc();
    const col = [0x9fe8ff, 0xc8a8ff, 0x9fffd8][Math.floor(Math.random() * 3)];
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, fog: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 2;
    const p = this._spot(), size = rand(9, 16);
    mesh.scale.set(size, size, 1);
    mesh.position.set(p.x, -0.15, p.z);
    this.g.scene.add(mesh);
    this.things.push({ kind: 'light', mesh, mat, t: 0, life: rand(14, 22), size, vx: rand(-0.6, 0.6), vz: rand(-0.6, 0.6), a: 0 });
  }

  _fish() {
    const pool = FISH.filter((f) => f.zone >= 6 && f.rarity <= 3 && !f.hostile && ['fish', 'slim', 'deep', 'flat', 'eel', 'ray', 'bill', 'horse'].includes(f.shape));
    const sp = pool[Math.floor(Math.random() * pool.length)];
    if (!sp) return;
    const mesh = buildFish(sp), p = this._spot(18, 34);
    mesh.scale.setScalar(clamp(fishLength(sp, sp.kg[1]) * 1.6, 1.8, 5));
    mesh.position.set(p.x, rand(3, 6), p.z);
    mesh.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0; } });
    this.g.scene.add(mesh);
    this.things.push({ kind: 'fish', mesh, t: 0, life: rand(16, 26), head: rand(TAU), y0: mesh.position.y, a: 0 });
  }

  _step(o, dt) {
    const ship = this.g.ship;
    o.t += dt;
    const near = Math.hypot(o.mesh.position.x - ship.x, o.mesh.position.z - ship.z) < 14;   // come close and it is gone
    if (near || o.t > o.life) o.leaving = true;
    o.a = o.leaving ? Math.max(0, o.a - dt * (near ? 1.2 : 0.35)) : Math.min(1, o.a + dt * 0.3);
    if (o.leaving && o.a <= 0) { o.dead = true; return; }
    if (o.kind === 'light') {
      o.mesh.position.x += o.vx * dt; o.mesh.position.z += o.vz * dt;
      const pulse = 0.75 + 0.25 * Math.sin(o.t * 1.7);
      o.mat.opacity = o.a * 0.85 * pulse;
      o.mesh.scale.setScalar(o.size * (0.9 + 0.15 * Math.sin(o.t * 0.9))); o.mesh.scale.z = 1;
    } else {
      o.head += dt * 0.12;
      const sp = 0.9;
      o.mesh.position.x += Math.sin(o.head) * sp * dt; o.mesh.position.z += Math.cos(o.head) * sp * dt;
      o.mesh.position.y = o.y0 + Math.sin(o.t * 0.6) * 0.4;
      o.mesh.rotation.y = o.head;
      animateFish(o.mesh, o.t * 2.2, 0.7);
      o.mesh.traverse((m) => { if (m.material) m.material.opacity = o.a * 0.85; });
    }
  }
}
