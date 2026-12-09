// Particles and weather effects: foam, spray, smoke, ripples, rain, snow,
// wind streaks and lightning bolts. Everything is instanced and pooled.

import * as THREE from 'three';
import { MAT } from './materials.js';
import { rand, clamp, TAU } from '../util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
const _col = new THREE.Color();

class Pool {
  constructor(scene, geo, mat, max, colored = false) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.max = max;
    this.items = [];
    this.colored = colored;
    if (colored) this.mesh.setColorAt(0, _col.set(0xffffff));
    scene.add(this.mesh);
  }
  add(p) {
    p.age = 0;
    if (this.items.length >= this.max) {
      this._ov = ((this._ov ?? 0) + 1) % this.max;
      this.items[this._ov] = p;
    } else this.items.push(p);
    return p;
  }
  // step(p, dt) returns false to kill; write(p) fills _p/_q/_s
  update(dt, step, write) {
    const it = this.items;
    if (!it.length && this.mesh.count === 0) return;
    let n = 0;
    for (let i = 0; i < it.length; i++) {
      const p = it[i];
      p.age += dt;
      if (p.age >= p.life || step(p, dt) === false) continue;
      it[n] = p;
      write(p);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n, _m);
      if (this.colored) this.mesh.setColorAt(n, _col.setHex(p.color ?? 0xffffff));
      n++;
    }
    it.length = n;
    this.mesh.count = n;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.colored && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

export class Fx {
  constructor(scene, sea) {
    this.scene = scene;
    this.sea = sea;
    const disc = new THREE.CircleGeometry(0.5, 7); disc.rotateX(-Math.PI / 2);
    this.foam = new Pool(scene, disc, MAT.foam, 420);
    this.foam.mesh.renderOrder = 2;
    const ring = new THREE.RingGeometry(0.42, 0.5, 12); ring.rotateX(-Math.PI / 2);
    this.rings = new Pool(scene, ring, MAT.foam, 40);
    this.rings.mesh.renderOrder = 2;
    this.spray = new Pool(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 420, true);
    this.smoke = new Pool(scene, new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }), 120, true);
    const streak = new THREE.PlaneGeometry(1, 1); streak.rotateX(-Math.PI / 2);
    this.streaks = new Pool(scene, streak, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 30);
    this.streaks.mesh.renderOrder = 3;

    // Rain
    this.rainN = 700;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.rainN * 6), 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xbfd8ee, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 5;
    scene.add(this.rain);
    this.drops = Array.from({ length: this.rainN }, () => ({ x: rand(-1, 1), y: rand(0, 1), z: rand(-1, 1), v: rand(0.8, 1.2) }));
    // Snow
    this.snowN = 450;
    this.snow = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.13, 0.13), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), this.snowN);
    this.snow.frustumCulled = false; this.snow.count = 0; this.snow.renderOrder = 5;
    scene.add(this.snow);
    this.flakes = Array.from({ length: this.snowN }, () => ({ x: rand(-1, 1), y: rand(0, 1), z: rand(-1, 1), v: rand(0.6, 1.3), ph: rand(TAU) }));

    // Lightning
    this.bolts = [];
    this.boltMat = new THREE.LineBasicMaterial({ color: 0xf4f8ff, toneMapped: false });
    this.streakTimer = 0;
  }

  // --- emitters -------------------------------------------------------------
  foamAt(x, z, size = 1, life = 2.2, vx = 0, vz = 0) {
    this.foam.add({ x, z, vx, vz, size, life, rot: rand(TAU) });
  }
  ringAt(x, z, size = 1.5, life = 1.1) { this.rings.add({ x, z, size, life }); }
  splash(x, y, z, n = 10, power = 3, color = 0xeaf6ff, size = 0.14) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), sp = rand(0.3, 1) * power;
      this.spray.add({ x, y, z, vx: Math.cos(a) * sp * 0.6, vy: rand(0.6, 1.3) * power, vz: Math.sin(a) * sp * 0.6, size: size * rand(0.6, 1.4), life: rand(0.5, 1.2), color, grav: 12 });
    }
    this.ringAt(x, z, 1 + power * 0.5);
    for (let i = 0; i < Math.min(6, n / 2); i++) this.foamAt(x + rand(-0.5, 0.5) * power * 0.3, z + rand(-0.5, 0.5) * power * 0.3, rand(0.4, 0.9) * (0.6 + power * 0.15), rand(1, 2));
  }
  // directional spray (bow slamming into a wave)
  sprayDir(x, y, z, dx, dz, n, power, spread = 0.6) {
    for (let i = 0; i < n; i++) {
      const sp = rand(0.4, 1) * power;
      this.spray.add({ x: x + rand(-0.3, 0.3), y, z: z + rand(-0.3, 0.3), vx: dx * sp + rand(-1, 1) * spread * power * 0.4, vy: rand(0.5, 1.2) * power * 0.8, vz: dz * sp + rand(-1, 1) * spread * power * 0.4, size: rand(0.08, 0.2), life: rand(0.5, 1.1), color: 0xeaf6ff, grav: 12 });
    }
  }
  spark(x, y, z, color = 0x7de8ff, n = 6, power = 2) {
    for (let i = 0; i < n; i++) this.spray.add({ x, y, z, vx: rand(-1, 1) * power, vy: rand(0.2, 1.5) * power, vz: rand(-1, 1) * power, size: rand(0.06, 0.13), life: rand(0.3, 0.8), color, grav: 4 });
  }
  smokeAt(x, y, z, kind = 'smoke', wx = 0, wz = 0) {
    const c = kind === 'spark' ? 0x7de8ff : kind === 'heat' ? 0xd8dde0 : kind === 'puff' ? 0xc8ccd0 : kind === 'chimney' ? 0xe8e4dc : 0x5a5e64;
    this.smoke.add({ x, y, z, vx: wx + rand(-0.2, 0.2), vy: rand(0.9, 1.6), vz: wz + rand(-0.2, 0.2), size: kind === 'puff' ? 0.25 : kind === 'spark' ? 0.15 : 0.4, grow: kind === 'spark' ? 0 : 0.7, life: kind === 'spark' ? 0.8 : rand(1.6, 2.6), color: c });
  }
  bolt(x, z, height = 60) {
    const pts = [];
    let px = x + rand(-8, 8), pz = z + rand(-8, 8), y = height;
    pts.push(new THREE.Vector3(px, y, pz));
    while (y > 0) {
      y -= rand(3, 7);
      px += (x - px) * 0.25 + rand(-3, 3); pz += (z - pz) * 0.25 + rand(-3, 3);
      pts.push(new THREE.Vector3(px, Math.max(0, y), pz));
    }
    const grp = new THREE.Group();
    for (const off of [0, 0.18, -0.18]) {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x + off, p.y, p.z - off)));
      const l = new THREE.Line(g, this.boltMat); l.frustumCulled = false; grp.add(l);
    }
    // a branch
    const bi = Math.floor(pts.length * rand(0.3, 0.6));
    const bp = [pts[bi].clone()];
    for (let i = 0; i < 4; i++) bp.push(bp[i].clone().add(new THREE.Vector3(rand(-4, 4) + 3, -rand(2, 5), rand(-4, 4))));
    const bl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(bp), this.boltMat); bl.frustumCulled = false; grp.add(bl);
    grp.userData.life = 0.22;
    this.scene.add(grp);
    this.bolts.push(grp);
    this.splash(x, 0.2, z, 16, 5);
  }

  // --- per frame ------------------------------------------------------------
  update(dt, cam, weather) {
    const sea = this.sea;
    this.foam.update(dt, (p, d) => { p.x += p.vx * d; p.z += p.vz * d; p.vx *= 1 - d * 1.5; p.vz *= 1 - d * 1.5; }, (p) => {
      const k = p.age / p.life;
      const s = p.size * (k < 0.15 ? 0.5 + k / 0.3 : 1 - Math.pow((k - 0.15) / 0.85, 2));
      _p.set(p.x, sea.height(p.x, p.z) + 0.06, p.z);
      _q.setFromEuler(_e.set(0, p.rot, 0));
      _s.set(s, 1, s);
    });
    this.rings.update(dt, () => true, (p) => {
      const k = p.age / p.life;
      const s = p.size * (0.2 + k * 1.2);
      _p.set(p.x, sea.height(p.x, p.z) + 0.07, p.z);
      _q.identity();
      _s.set(s, 1, s);
      if (k > 0.75) _s.multiplyScalar(1 + (k - 0.75));
    });
    this.spray.update(dt, (p, d) => {
      p.vy -= p.grav * d;
      p.x += p.vx * d; p.y += p.vy * d; p.z += p.vz * d;
      if (p.vy < 0 && p.y < sea.height(p.x, p.z) - 0.05) return false;
    }, (p) => {
      const s = p.size * (1 - (p.age / p.life) * 0.5);
      _p.set(p.x, p.y, p.z); _q.identity(); _s.set(s, s, s);
    });
    this.smoke.update(dt, (p, d) => { p.x += p.vx * d; p.y += p.vy * d; p.z += p.vz * d; p.vy *= 1 - d * 0.5; }, (p) => {
      const k = p.age / p.life;
      const s = (p.size + p.grow * k) * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
      _p.set(p.x, p.y, p.z); _q.identity(); _s.set(s, s, s);
    });

    // wind streaks
    const w = weather.wind;
    const wx = Math.sin(weather.windDir), wz = Math.cos(weather.windDir);
    this.streakTimer -= dt * (0.4 + w * 6);
    if (this.streakTimer <= 0 && w > 0.6) {
      this.streakTimer = rand(0.4, 1.2);
      this.streaks.add({ x: cam.x + rand(-45, 45), z: cam.z + rand(-45, 45), len: rand(4, 9) * (0.6 + w), life: rand(0.9, 1.6), sp: 14 + w * 22 });
    }
    this.streaks.update(dt, (p, d) => { p.x += wx * p.sp * d; p.z += wz * p.sp * d; }, (p) => {
      const k = Math.sin((p.age / p.life) * Math.PI);
      _p.set(p.x, sea.height(p.x, p.z) + 0.35, p.z);
      _q.setFromEuler(_e.set(0, weather.windDir, 0));
      _s.set(0.09, 1, p.len * k);
    });

    // rain
    const rain = weather.p.rain;
    this.rain.visible = rain > 0.03;
    if (this.rain.visible) {
      const n = Math.floor(this.rainN * clamp(rain, 0, 1));
      const pos = this.rain.geometry.attributes.position.array;
      const R = 55, H = 34, fall = 34 + w * 10, sl = 0.12 + w * 0.5;
      for (let i = 0; i < n; i++) {
        const d = this.drops[i];
        d.y -= (fall * d.v * dt) / H;
        if (d.y < 0) { d.y += 1; d.x = rand(-1, 1); d.z = rand(-1, 1); }
        const x = cam.x + d.x * R + wx * sl * d.y * H, y = d.y * H, z = cam.z + d.z * R + wz * sl * d.y * H;
        const L = 1.5 * d.v;
        pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
        pos[i * 6 + 3] = x + wx * sl * L; pos[i * 6 + 4] = y + L; pos[i * 6 + 5] = z + wz * sl * L;
      }
      this.rain.geometry.setDrawRange(0, n * 2);
      this.rain.geometry.attributes.position.needsUpdate = true;
      this.rain.material.opacity = 0.3 + rain * 0.35;
    }
    // snow
    this.clock = (this.clock ?? 0) + dt;
    const snow = weather.p.snow;
    const sn = Math.floor(this.snowN * clamp(snow, 0, 1));
    this.snow.count = sn;
    if (sn) {
      const R = 50, H = 30, t = this.clock;
      _q.identity(); _s.set(1, 1, 1);
      for (let i = 0; i < sn; i++) {
        const f = this.flakes[i];
        f.y -= ((2.6 + w * 3) * f.v * dt) / H;
        if (f.y < 0) { f.y += 1; f.x = rand(-1, 1); f.z = rand(-1, 1); }
        f.x += (wx * w * 9 * dt) / R; f.z += (wz * w * 9 * dt) / R;
        if (f.x > 1) f.x -= 2; if (f.x < -1) f.x += 2; if (f.z > 1) f.z -= 2; if (f.z < -1) f.z += 2;
        _p.set(cam.x + f.x * R + Math.sin(t * 1.3 + f.ph) * 0.6, f.y * H, cam.z + f.z * R + Math.cos(t + f.ph) * 0.6);
        _m.compose(_p, _q, _s);
        this.snow.setMatrixAt(i, _m);
      }
      this.snow.instanceMatrix.needsUpdate = true;
    }
    // lightning
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.userData.life -= dt;
      b.visible = b.userData.life > 0.12 || b.userData.life < 0.07;
      if (b.userData.life <= 0) {
        b.traverse((o) => o.geometry?.dispose());
        this.scene.remove(b);
        this.bolts.splice(i, 1);
      }
    }
  }
}
