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
    const foamGeo = new THREE.PlaneGeometry(1.15, 1.15); foamGeo.rotateX(-Math.PI / 2);
    const foamMat = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; vec4 mv = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          mv = instanceMatrix * mv;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * mv; }`,
      fragmentShader: `precision highp float;
        varying vec2 vUv;
        float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main() {
          vec2 q = vUv - 0.5;
          float r = length(q) * 2.0;
          float wob = n(vUv * 5.5) * 0.55 + n(vUv * 11.5 + 3.7) * 0.45;
          float ring = smoothstep(0.92, 0.18, r + (wob - 0.5) * 0.58);
          float holes = smoothstep(0.38, 0.66, wob + (0.38 - r * 0.55));
          float a = ring * holes * 0.36;
          if (a < 0.04) discard;
          gl_FragColor = vec4(0.88, 0.96, 1.0, a);
        }`,
      transparent: true, depthWrite: false, toneMapped: false,
    });
    this.foam = new Pool(scene, foamGeo, foamMat, 420);
    this.foam.mesh.renderOrder = 2; this.foam.mesh.layers.set(2);
    const ring = new THREE.RingGeometry(0.46, 0.5, 28); ring.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    this.rings = new Pool(scene, ring, ringMat, 40);
    this.rings.mesh.renderOrder = 2; this.rings.mesh.layers.set(2);
    this.spray = new Pool(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 420, true);
    this.spray.mesh.layers.set(2);
    this.smoke = new Pool(scene, new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }), 120, true);
    const streak = new THREE.PlaneGeometry(1, 1); streak.rotateX(-Math.PI / 2);
    this.streaks = new Pool(scene, streak, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 30);
    this.streaks.mesh.renderOrder = 3; this.streaks.mesh.layers.set(2);

    // Rain
    this.rainN = 700;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.rainN * 6), 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xbfd8ee, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 5; this.rain.layers.set(2);
    scene.add(this.rain);
    this.drops = Array.from({ length: this.rainN }, () => ({ x: rand(-1, 1), y: rand(0, 1), z: rand(-1, 1), v: rand(0.8, 1.2) }));
    // Snow
    this.snowN = 450;
    this.snow = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.13, 0.13), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), this.snowN);
    this.snow.frustumCulled = false; this.snow.count = 0; this.snow.renderOrder = 5; this.snow.layers.set(2);
    scene.add(this.snow);
    this.flakes = Array.from({ length: this.snowN }, () => ({ x: rand(-1, 1), y: rand(0, 1), z: rand(-1, 1), v: rand(0.6, 1.3), ph: rand(TAU) }));

    // Lightning
    this.bolts = [];
    this.boltMat = new THREE.LineBasicMaterial({ color: 0xf4f8ff, toneMapped: false });
    this.streakTimer = 0;

    // Quiet atmosphere motes: sunlit dust by day, warm moths round harbour lamps at night, biolum wisps in the deep
    this.moteN = 64;
    this.motes = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.065, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      this.moteN,
    );
    this.motes.frustumCulled = false;
    this.motes.count = 0;
    this.motes.renderOrder = 4; this.motes.layers.set(2);
    this.motes.setColorAt(0, _col.set(0xfff2c2));
    scene.add(this.motes);
    this.moteData = Array.from({ length: this.moteN }, () => ({ x: rand(-1, 1), y: rand(0, 1), z: rand(-1, 1), ph: rand(TAU), sp: rand(0.6, 1.4), sz: rand(0.6, 1.35) }));
  }

  // --- emitters -------------------------------------------------------------
  foamAt(x, z, size = 1, life = 2.2, vx = 0, vz = 0) {
    this.foam.add({ x, z, vx, vz, size, life, rot: rand(TAU) });
  }
  ringAt(x, z, size = 1.5, life = 1.1, simStrength = 0) {
    this.rings.add({ x, z, size, life });
    if (simStrength > 0) this.sea?.ripple?.(x, z, -simStrength, clamp(0.36 + size * 0.14, 0.38, 1.05));
  }
  splash(x, y, z, n = 10, power = 3, color = 0xeaf6ff, size = 0.14) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), sp = rand(0.3, 1) * power;
      this.spray.add({ x, y, z, vx: Math.cos(a) * sp * 0.6, vy: rand(0.6, 1.3) * power, vz: Math.sin(a) * sp * 0.6, size: size * rand(0.6, 1.4), life: rand(0.5, 1.2), color, grav: 12 });
    }
    this.ringAt(x, z, 1 + power * 0.5, 0.9, 0);
    this.sea?.ripple?.(x, z, -clamp(0.16 + power * 0.095, 0.16, 0.68), clamp(0.42 + power * 0.11, 0.42, 1.15));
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
  update(dt, cam, weather, env = {}) {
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

    // quiet atmosphere motes
    const calm = clamp(1 - rain * 1.4 - snow * 1.2, 0, 1);
    const night = weather.night ?? 0, lowSun = weather.lowSun ?? 0;
    const glow = env.glow ?? 0, lamps = env.lamps;
    const t = this.clock;
    let mn = 0;
    if (calm > 0.05) {
      _q.identity();
      if (night > 0.45 && lamps && lamps.length > 0) {
        // tiny warm golden moths / fireflies orbiting gently round nearby street & pier lamps
        const count = Math.min(44, lamps.length * 2);
        const fade = clamp((night - 0.45) / 0.35, 0, 1) * calm;
        for (let i = 0; i < count; i++) {
          const l = lamps[i % lamps.length];
          if (!l || l.steady || (l.power ?? 1) <= 0.2 || l.range > 18) continue;
          const m = this.moteData[i];
          const a = t * (1.2 + m.sp * 0.9) + m.ph;
          const r = 0.38 + (i & 1) * 0.32 + Math.sin(t * 0.9 + m.ph) * 0.16;
          const s = m.sz * fade * (0.45 + 0.55 * Math.max(0, Math.sin(t * 2.4 * m.sp + m.ph)));
          if (s < 0.08) continue;
          _p.set(l.x + Math.cos(a) * r, l.y + 0.1 + Math.sin(t * 1.7 + m.ph * 2) * 0.36, l.z + Math.sin(a) * r);
          _s.set(s, s, s);
          _m.compose(_p, _q, _s);
          this.motes.setMatrixAt(mn, _m);
          this.motes.setColorAt(mn, _col.setHex(i % 3 === 0 ? 0xffc86a : 0xffe8a0));
          mn++;
        }
      } else if (night > 0.35 && glow > 0.15) {
        // bioluminescent wisps drifting over deep dark water
        const count = Math.floor(36 * clamp(glow, 0, 1) * calm);
        for (let i = 0; i < count; i++) {
          const m = this.moteData[i];
          const x = cam.x + m.x * 26 + Math.sin(t * 0.35 * m.sp + m.ph) * 1.8;
          const z = cam.z + m.z * 26 + Math.cos(t * 0.3 * m.sp + m.ph) * 1.8;
          const y = sea.height(x, z) + 0.35 + m.y * 2.4 + Math.sin(t * 1.1 + m.ph) * 0.3;
          const s = m.sz * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.8 * m.sp + m.ph)));
          _p.set(x, y, z); _s.set(s, s, s);
          _m.compose(_p, _q, _s);
          this.motes.setMatrixAt(mn, _m);
          this.motes.setColorAt(mn, _col.setHex(i % 2 ? 0x56f5e8 : 0x92fff4));
          mn++;
        }
      } else if (night <= 0.45 && (lowSun > 0.05 || (weather.p.rays ?? 0) > 0.08)) {
        // sunlit dust / pollen drifting lazily on clear or golden-hour days
        const vis = clamp((lowSun * 0.9 + (weather.p.rays ?? 0) * 1.4) * (1 - night * 1.8) * calm, 0, 1);
        const count = Math.floor(34 * vis);
        const colHex = lowSun > 0.25 ? 0xffd082 : 0xfff4c8;
        for (let i = 0; i < count; i++) {
          const m = this.moteData[i];
          const x = cam.x + m.x * 24 + Math.sin(t * 0.28 * m.sp + m.ph) * 2.2;
          const z = cam.z + m.z * 24 + Math.cos(t * 0.24 * m.sp + m.ph) * 2.2;
          const y = 1.6 + m.y * 9.5 + Math.sin(t * 0.65 + m.ph) * 0.45;
          const s = m.sz * vis * (0.35 + 0.65 * Math.max(0, Math.sin(t * 1.2 * m.sp + m.ph)));
          if (s < 0.08) continue;
          _p.set(x, y, z); _s.set(s, s, s);
          _m.compose(_p, _q, _s);
          this.motes.setMatrixAt(mn, _m);
          this.motes.setColorAt(mn, _col.setHex(colHex));
          mn++;
        }
      }
    }
    this.motes.count = mn;
    if (mn > 0) {
      this.motes.instanceMatrix.needsUpdate = true;
      if (this.motes.instanceColor) this.motes.instanceColor.needsUpdate = true;
    }
  }
}
