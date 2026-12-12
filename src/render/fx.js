// Particles and weather effects: foam, spray, smoke, ripples, rain, snow,
// wind streaks and lightning bolts. Everything is instanced and pooled.

import * as THREE from 'three';
import { MAT } from './materials.js';
import { rand, clamp, TAU } from '../util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
const _col = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0), _normal = new THREE.Vector3();
const _BOLT_OFF = [0, 0.18, -0.18];
const _poolGeo = new THREE.PlaneGeometry(1, 1); _poolGeo.rotateX(-Math.PI / 2);
// A soft round glow, white in the middle fading to nothing at the edge (lightning glow and its flash on the water).
function radialTexture() {
  const N = 64, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2), a = Math.max(0, 1 - r) ** 2;
    const i = (y * N + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(d, N, N); t.needsUpdate = true; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  return t;
}

class Pool {
  constructor(scene, geo, mat, max, colored = false) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.max = max;
    this.items = [];
    this.free = [];      // spent particles, handed out again by spawn() so a busy sea allocates nothing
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
  // A particle to fill in: a spent one if there is one (or, with the pool full, the oldest still flying).
  spawn() {
    let p;
    if (this.items.length >= this.max) { this._ov = ((this._ov ?? 0) + 1) % this.max; p = this.items[this._ov]; }
    else { p = this.free.pop() ?? {}; this.items.push(p); }
    p.age = 0;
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
      if (p.age >= p.life || step(p, dt) === false) { this.free.push(p); continue; }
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
    // A bright upturned lip, a darker inner arc and a brief central
    // bead at the point where a visible streak meets the moving surface.
    const dropMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `varying vec2 q;
        varying float age;
        void main() {
          q = uv * 2.0 - 1.0;
          age = length(instanceMatrix[1].xyz);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `varying vec2 q;
        varying float age;
        void main() {
          float d = length(q), w = max(0.038, fwidth(d) * 0.65);
          float r = d - 0.84 * sqrt(age);
          float lip = 1.0 - smoothstep(0.0, w, abs(r));
          float bowl = 1.0 - smoothstep(0.0, w, abs(r + w));
          float bead = (1.0 - smoothstep(0.0, 0.16, d)) * (1.0 - smoothstep(0.0, 0.3, age));
          float side = 0.62 + 0.38 * q.y;
          float light = lip * side + bead;
          float alpha = (light * 0.63 + bowl * 0.3) * (1.0 - age) / max(1.0, w * 6.0);
          gl_FragColor = vec4(mix(vec3(0.008, 0.035, 0.055), vec3(0.72, 0.91, 1.0), min(1.0, light * 1.6)), alpha);
        }`,
    });
    this.impacts = new Pool(scene, new THREE.PlaneGeometry().rotateX(-Math.PI / 2), dropMat, 360);
    this.impacts.mesh.layers.set(2);
    this.impacts.mesh.renderOrder = 3;
    this.spray = new Pool(scene, new THREE.IcosahedronGeometry(0.62, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 900, true);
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

    // Lightning: three reusable strikes (see bolt)
    this.boltMat = new THREE.LineBasicMaterial({ color: 0xf4f8ff, toneMapped: false, transparent: true });
    const glowTex = radialTexture();
    this._boltPts = new Float32Array(3 * 40);
    this.boltNext = 0;
    this.boltSlots = [0, 1, 2].map(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2 * (3 * 40 + 4)), 3));
      const line = new THREE.LineSegments(g, this.boltMat.clone()); line.frustumCulled = false; line.visible = false; line.layers.set(2);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xc8d8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      glow.visible = false; glow.layers.set(2); glow.renderOrder = 6;
      const pool = new THREE.Mesh(_poolGeo, new THREE.MeshBasicMaterial({ map: glowTex, color: 0xb8ccff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      pool.visible = false; pool.layers.set(2); pool.renderOrder = 3;
      scene.add(line, glow, pool);
      return { line, glow, pool, life: 0, max: 1 };
    });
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
    const p = this.foam.spawn();
    p.x = x; p.z = z; p.vx = vx; p.vz = vz; p.size = size; p.life = life; p.rot = rand(TAU);
  }
  ringAt(x, z, size = 1.5, life = 1.1, simStrength = 0) {
    this.rings.add({ x, z, size, life });
    if (simStrength > 0) this.sea?.ripple?.(x, z, -simStrength, clamp(0.36 + size * 0.14, 0.38, 1.05));
  }
  // one drop of spray: dr is how readily the wind takes it (0 none .. 3 spindrift that flies with the gale)
  _drop(x, y, z, vx, vy, vz, size, life, color, grav, dr = 0.5) {
    const p = this.spray.spawn();
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.size = size; p.life = life; p.color = color; p.grav = grav; p.dr = dr;
    return p;
  }
  splash(x, y, z, n = 10, power = 3, color = 0xeaf6ff, size = 0.14) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), sp = rand(0.3, 1) * power;
      this._drop(x, y, z, Math.cos(a) * sp * 0.6, rand(0.6, 1.3) * power, Math.sin(a) * sp * 0.6, size * rand(0.6, 1.4), rand(0.5, 1.2), color, 12);
    }
    this.ringAt(x, z, 1 + power * 0.5, 0.9, 0);
    this.sea?.ripple?.(x, z, -clamp(0.16 + power * 0.095, 0.16, 0.68), clamp(0.42 + power * 0.11, 0.42, 1.15));
    for (let i = 0; i < Math.min(6, n / 2); i++) this.foamAt(x + rand(-0.5, 0.5) * power * 0.3, z + rand(-0.5, 0.5) * power * 0.3, rand(0.4, 0.9) * (0.6 + power * 0.15), rand(1, 2));
  }
  // directional spray (bow slamming into a wave)
  sprayDir(x, y, z, dx, dz, n, power, spread = 0.6) {
    for (let i = 0; i < n; i++) {
      const sp = rand(0.4, 1) * power;
      this._drop(x + rand(-0.3, 0.3), y, z + rand(-0.3, 0.3), dx * sp + rand(-1, 1) * spread * power * 0.4, rand(0.5, 1.2) * power * 0.8, dz * sp + rand(-1, 1) * spread * power * 0.4, rand(0.08, 0.2), rand(0.5, 1.1), 0xeaf6ff, 12, 0.9);
    }
  }
  // The top of a surge coming off a wall (world/surf.js): (x, z) on the wall and y where the sheet of water on it
  // tops out, (nx, nz) the way out to sea, power 0..1.6 the size of the crest, width the stretch of wall. The lip of
  // the sheet breaks into a fringe of drops that go up a little and fall straight back; a little froth is left at
  // the foot. Fine drops and few of them: it is the water on the wall that shows the wave, not this.
  wallSpray(x, y, z, nx, nz, power, width = 2.3, color = 0xeef7ff) {
    const tx = -nz, tz = nx, half = width * 0.5, up = 1.0 + 2.1 * Math.sqrt(power);
    const n = Math.round(3 + power * 9);
    for (let i = 0; i < n; i++) {
      const al = rand(-1, 1), f = rand(0.35, 1), out = rand(0.05, 0.5) * (0.6 + power * 0.5);
      this._drop(x + tx * al * half + nx * 0.06, y - rand(0, 0.12), z + tz * al * half + nz * 0.06,
        nx * out + tx * al * 0.35, up * f, nz * out + tz * al * 0.35,
        rand(0.04, 0.085) * (0.9 + 0.35 * power), rand(0.3, 0.55) + 0.15 * power * f, color, 10.5, 0.4);
    }
    const o = rand(0.5, 1.2), al = rand(-1, 1) * half;
    this.foamAt(x + nx * o + tx * al, z + nz * o + tz * al, rand(0.6, 1.0) * (0.7 + 0.4 * power), rand(1.4, 2.2), nx * rand(0.2, 0.6), nz * rand(0.2, 0.6));
    this.sea?.ripple?.(x + nx * 0.7, z + nz * 0.7, -clamp(0.06 + power * 0.12, 0.06, 0.3), clamp(0.45 + power * 0.3, 0.45, 0.9));
  }
  spark(x, y, z, color = 0x7de8ff, n = 6, power = 2) {
    for (let i = 0; i < n; i++) this._drop(x, y, z, rand(-1, 1) * power, rand(0.2, 1.5) * power, rand(-1, 1) * power, rand(0.06, 0.13), rand(0.3, 0.8), color, 4, 0);
  }
  smokeAt(x, y, z, kind = 'smoke', wx = 0, wz = 0) {
    const c = kind === 'spark' ? 0x7de8ff : kind === 'heat' ? 0xd8dde0 : kind === 'puff' ? 0xc8ccd0 : kind === 'chimney' ? 0xe8e4dc : 0x5a5e64;
    this.smoke.add({ x, y, z, vx: wx + rand(-0.2, 0.2), vy: rand(0.9, 1.6), vz: wz + rand(-0.2, 0.2), size: kind === 'puff' ? 0.25 : kind === 'spark' ? 0.15 : 0.4, grow: kind === 'spark' ? 0 : 0.7, life: kind === 'spark' ? 0.8 : rand(1.6, 2.6), color: c });
  }
  // A lightning strike coming down on the water at (x, z): a jagged channel with a branch, a glow round it and a
  // flash on the sea beneath. near (0..1) is how close it is: a near one is brighter and lingers. Three strikes can
  // be in the air at once; their lines and glows are made once and redrawn, so a storm allocates nothing.
  bolt(x, z, height = 60, near = 0.5) {
    const b = this.boltSlots[this.boltNext]; this.boltNext = (this.boltNext + 1) % this.boltSlots.length;
    const pos = b.line.geometry.attributes.position.array;
    let n = 0;
    const seg = (ax, ay, az, bx, by, bz) => { pos[n++] = ax; pos[n++] = ay; pos[n++] = az; pos[n++] = bx; pos[n++] = by; pos[n++] = bz; };
    // the channel, walked down from the cloud, drawn three times side by side so it reads thick from far off
    const P = this._boltPts; let k = 0;
    let px = x + rand(-8, 8), pz = z + rand(-8, 8), y = height;
    P[k++] = px; P[k++] = y; P[k++] = pz;
    while (y > 0 && k < P.length - 3) {
      y -= rand(3, 7);
      px += (x - px) * 0.25 + rand(-3, 3); pz += (z - pz) * 0.25 + rand(-3, 3);
      P[k++] = px; P[k++] = Math.max(0, y); P[k++] = pz;
    }
    for (const off of _BOLT_OFF) for (let i = 3; i < k; i += 3) seg(P[i - 3] + off, P[i - 2], P[i - 1] - off, P[i] + off, P[i + 1], P[i + 2] - off);
    // a branch off the upper half
    const bi = Math.floor((k / 3) * rand(0.25, 0.55)) * 3;
    let bx = P[bi], by = P[bi + 1], bz = P[bi + 2];
    for (let i = 0; i < 4; i++) { const nx = bx + rand(-4, 4) + 3, ny = by - rand(2, 5), nz = bz + rand(-4, 4); seg(bx, by, bz, nx, ny, nz); bx = nx; by = ny; bz = nz; }
    b.line.geometry.setDrawRange(0, n / 3);
    b.line.geometry.attributes.position.needsUpdate = true;
    b.line.geometry.computeBoundingSphere();
    b.glow.position.set(x, height * 0.45, z); b.glow.scale.set(10 + near * 8, height * 1.15, 1);
    b.pool.position.set(x, this.sea.height(x, z) + 0.15, z); b.pool.scale.setScalar(22 + near * 26);
    b.life = b.max = 0.2 + near * 0.16;
    b.line.visible = b.glow.visible = b.pool.visible = true;
    this.splash(x, 0.2, z, 16, 5);
    this.ringAt(x, z, 6 + near * 4, 1.4, 0.6);
  }

  // --- per frame ------------------------------------------------------------
  update(dt, cam, weather, env = {}) {
    const sea = this.sea;
    const w = weather.wind, wx = Math.sin(weather.windDir), wz = Math.cos(weather.windDir);
    const wvx = wx * w * 9, wvz = wz * w * 9;   // the wind's own speed over the water (m/s), what spray is blown toward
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
      const dr = (p.dr ?? 0) * d;
      if (dr > 0) { p.vx += (wvx - p.vx) * dr; p.vz += (wvz - p.vz) * dr; }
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

    // Spindrift: in a gale the tops of the breaking crests are torn off and blown downwind in sheets of spray.
    // A few points near the camera are tried each frame; where the sea is breaking (Sea.breaking, the same test
    // the whitecaps are drawn by) spray lifts off it and flies with the wind.
    const tear = (weather.p.spray ?? 0) * clamp((w - 0.45) * 2, 0, 1);
    if (tear > 0.02) {
      this.driftT = (this.driftT ?? 0) + dt * tear * 26;
      while (this.driftT >= 1) {
        this.driftT -= 1;
        const x = cam.x + rand(-30, 30), z = cam.z + rand(-22, 22);
        const b = sea.breaking(x, z);
        if (b < 0.35) continue;
        const y = sea.height(x, z), m = Math.round(2 + b * 5);
        for (let i = 0; i < m; i++) {
          const f = rand(0.3, 1);
          this._drop(x + rand(-0.8, 0.8), y + 0.1, z + rand(-0.8, 0.8), wvx * f * 0.6, rand(0.8, 2.2) * (0.6 + b * 0.6), wvz * f * 0.6, rand(0.05, 0.12), rand(0.5, 1.1), 0xe2eef6, 3.5, 2.5);
        }
      }
    }

    // wind streaks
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

    // rain: heavier in a squall (rainNow), driven aslant by the wind as it gusts
    const rain = weather.rainNow ?? weather.p.rain;
    this.rain.visible = rain > 0.03;
    if (this.rain.visible && dt > 0) {
      const n = Math.floor(this.rainN * clamp(rain, 0, 1));
      const pos = this.rain.geometry.attributes.position.array;
      // Project the footprint onto the orthographic camera axes. Leave a
      // margin for waves, a moving camera and rings drifting into view.
      const camera = env.camera, axes = camera?.matrixWorld.elements;
      const margin = 5 + 3 * sea.amp;
      const R = 48, H = 27, fall = 30 + w * 10, sl = 0.14 + w * 0.38;
      for (let i = 0; i < n; i++) {
        const d = this.drops[i];
        if (d.wx == null || d.y === -1 || Math.abs(d.wx - cam.x) > 2 * R || Math.abs(d.wz - cam.z) > 2 * R) {
          if (d.y === -1) { d.y = 1; d.x = rand(-1, 1); d.z = rand(-1, 1); }
          d.wx = cam.x + d.x * R - wx * sl * d.y * H;
          d.wz = cam.z + d.z * R - wz * sl * d.y * H;
        }
        const step = fall * d.v * dt;
        d.wx += wx * sl * step; d.wz += wz * sl * step;
        d.y -= step / H;
        let y = d.y * H;
        if (y < 2 + 3 * sea.amp) {
          const dx = d.wx - cam.x, dz = d.wz - cam.z;
          const near = !axes || (Math.abs(dx * axes[0] + dz * axes[2]) < camera.right + margin
            && Math.abs(dx * axes[4] + dz * axes[6]) < camera.top + margin);
          const h = near ? sea.height(d.wx, d.wz) : 0;
          if (y <= h) {
            const overshoot = Math.min(step, h - y);
            d.wx -= wx * sl * overshoot; d.wz -= wz * sl * overshoot;
            if (near) {
              const hit = this.impacts.spawn();
              hit.x = d.wx; hit.z = d.wz; hit.life = 0.38 + d.v * 0.16;
              hit.size = 0.54 * d.v; hit.sx = null;
            }
            y = h; d.y = -1;
          }
        }
        const L = (0.62 + w * 0.42) * d.v;
        pos[i * 6] = d.wx; pos[i * 6 + 1] = y; pos[i * 6 + 2] = d.wz;
        pos[i * 6 + 3] = d.wx - wx * sl * L; pos[i * 6 + 4] = y + L; pos[i * 6 + 5] = d.wz - wz * sl * L;
      }
      this.rain.geometry.setDrawRange(0, n * 2);
      this.rain.geometry.attributes.position.needsUpdate = true;
      this.rain.material.opacity = clamp(0.20 + rain * 0.25, 0, 0.55);
      this.rain.material.color.setHex(0xbfd8ee).lerp(_col.setHex(0x52607a), (weather.night ?? 0) * 0.7);
    }
    this.clock = (this.clock ?? 0) + dt;
    this.impacts.update(dt, () => true, (p) => {
      // The plane has no local Y extent. Use that column to pass age.
      // Keep the initial impact angle for this short-lived ripple.
      if (p.sx == null) sea.sample(p.x, p.z, p);
      else p.h = sea.height(p.x, p.z);
      _p.set(p.x, p.h + 0.026, p.z);
      _q.setFromUnitVectors(_up, _normal.set(-p.sx, 1, -p.sz).normalize());
      _s.set(p.size, Math.max(0.001, p.age / p.life), p.size);
    });
    // snow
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
    // lightning: the channel flickers out (one blink), the glow and the flash on the water fade a little slower
    for (const b of this.boltSlots) {
      if (!b.line.visible && !b.glow.visible) continue;
      b.life -= dt;
      const k = clamp(b.life / b.max, 0, 1), age = b.max - b.life;
      b.line.visible = b.life > 0 && !(age > 0.08 && age < 0.13);
      b.line.material.opacity = 0.55 + 0.45 * k;
      const g = clamp((b.life + 0.25) / (b.max + 0.25), 0, 1);
      b.glow.material.opacity = g * g * 0.85; b.pool.material.opacity = g * g * 0.7;
      if (b.life < -0.25) b.line.visible = b.glow.visible = b.pool.visible = false;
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
