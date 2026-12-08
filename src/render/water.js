// The sea. One wave model is evaluated twice: on the GPU to displace and shade
// the water surface, and in JS (Sea.height / Sea.sample) so that boats, buoys,
// foam and fish ride exactly the same swell the player sees.

import * as THREE from 'three';
import { TAU, clamp, lerp, angDiff } from '../util.js';

const NW = 6; // sine components
const NP = 4; // travelling wave packets ("rogue" breakers)
const NI = 8; // nearby land circles for shallows / shore foam

const WAVE_DEFS = [
  // wavelength, amplitude share, direction offset, crest sharpness
  { len: 52, share: 0.34, off: 0.0, sharp: 1.7 },
  { len: 33, share: 0.24, off: 0.42, sharp: 1.6 },
  { len: 21, share: 0.17, off: -0.5, sharp: 1.45 },
  { len: 13, share: 0.12, off: 0.95, sharp: 1.3 },
  { len: 8.5, share: 0.08, off: -1.1, sharp: 1.15 },
  { len: 6, share: 0.05, off: 1.6, sharp: 1.0 },
];

const VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
uniform vec4 uWaveA[${NW}]; // dir.x, dir.z, k, _
uniform vec4 uWaveB[${NW}]; // amp, sharp, phase, _
uniform vec4 uPk[${NP}];    // x, z, dir.x, dir.z
uniform vec4 uPkB[${NP}];   // amp, width, halfLen, _
varying vec3 vWorld;
varying vec3 vN;
varying float vH;
varying float vCrest;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;
  float h = 0.0;
  vec2 grad = vec2(0.0);
  float crest = 0.0;
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uWaveA[i]; vec4 b = uWaveB[i];
    float ph = dot(a.xy, p) * a.z + b.z;
    float s = sin(ph), c = cos(ph);
    float u = 0.5 + 0.5 * s;
    float pw = pow(u, b.y);
    h += b.x * (2.0 * pw - 1.0);
    float dh = b.x * b.y * pow(max(u, 1e-4), b.y - 1.0) * c * a.z;
    grad += a.xy * dh;
    crest += b.x * pw;
  }
  for (int i = 0; i < ${NP}; i++) {
    vec4 a = uPk[i]; vec4 b = uPkB[i];
    vec2 r = p - a.xy;
    float s = dot(r, a.zw);
    float l = dot(r, vec2(-a.w, a.z));
    float e = exp(-s * s / (b.y * b.y)) * (1.0 - smoothstep(b.z * 0.55, b.z, abs(l)));
    h += b.x * e;
    grad += a.zw * (-2.0 * s / (b.y * b.y)) * b.x * e;
    crest += b.x * e * 1.6;
  }
  vec3 transformed = vec3(position.x, h, position.z);
  vec3 objectNormal = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec3 transformedNormal = normalMatrix * objectNormal;
  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  vWorld = worldPosition.xyz;
  vN = objectNormal;
  vH = h;
  vCrest = crest;
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform float uTime;
uniform float uAmp;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec2 uWind;
uniform float uRain;
uniform float uCloud;
uniform float uGlow;
uniform float uSparkle;
uniform float uIce;
uniform float uPix;
uniform vec4 uIsles[${NI}]; // x, z, radius, beach(0..1)
uniform vec4 uLamps[4];  // x, z, range, intensity
uniform vec3 uLampCol[4];
varying vec3 vWorld;
varying vec3 vN;
varying float vH;
varying float vCrest;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return vnoise(p) * 0.6 + vnoise(p * 2.1 + 7.3) * 0.3 + vnoise(p * 4.3 + 1.7) * 0.1;
}

void main() {
  // Snap shading coordinates to the world-size of one screen pixel so that
  // patterns stay crisp instead of crawling.
  vec2 p = floor(vWorld.xz / uPix) * uPix;
  vec3 N = normalize(vN);
  float amp = max(uAmp, 0.05);

  // --- base colour bands by wave height + facing ---
  float hN = clamp(vH / (amp * 1.6) * 0.5 + 0.5, 0.0, 1.0);
  float ndl = clamp(dot(N, normalize(uSunDir)), 0.0, 1.0);
  float facing = clamp(dot(N.xz, normalize(uSunDir.xz)) * 5.0, -0.45, 0.45);
  float tone = hN * 0.62 + facing * 0.55 + 0.16;
  tone += (fbm(p * 0.07 + uWind * uTime * 0.02) - 0.5) * 0.16;
  float band = floor(clamp(tone, 0.0, 0.999) * 6.0) / 5.0;
  vec3 col = mix(uDeep, uMid, smoothstep(0.0, 0.55, band));
  col = mix(col, uLight, smoothstep(0.55, 1.0, band));

  // --- pixel-art wavelets: short screen-horizontal dashes that blink and drift ---
  vec2 r = vec2((p.x - p.y) * 0.7071, (p.x + p.y) * 0.7071);
  vec2 cs = vec2(3.6, uPix * 5.0);
  float row = floor(r.y / cs.y);
  float rx = r.x + hash(vec2(row, 3.0)) * 17.0 + uTime * (0.25 + hash(vec2(row, 9.0)) * 0.35);
  vec2 cell = vec2(floor(rx / cs.x), row);
  vec2 cf = vec2(fract(rx / cs.x), fract(r.y / cs.y));
  float hh = hash(cell);
  float blink = sin(uTime * (0.6 + hh * 0.9) + hh * 40.0) * 0.5 + 0.5;
  float len = 0.25 + hash(cell + 5.0) * 0.45;
  float dash = step(cf.x, len) * step(cf.y, 0.22) * step(0.62, hh) * step(0.35, blink);
  float dashDark = step(cf.x, len) * step(cf.y, 0.22) * step(hh, 0.16) * step(0.3, blink);
  col = mix(col, uLight * 1.15, dash * (0.25 + 0.5 * hN) * (1.0 - uIce * 0.6));
  col = mix(col, uDeep * 0.85, dashDark * 0.35 * (1.0 - hN));

  // --- shallows + shore foam around land ---
  float shallow = 0.0;
  float shore = 0.0;
  for (int i = 0; i < ${NI}; i++) {
    vec4 isl = uIsles[i];
    if (isl.z <= 0.0) continue;
    float d = length(p - isl.xy) - isl.z;
    d += (vnoise(p * 0.11 + isl.xy) - 0.5) * 9.0;
    float sh = 1.0 - smoothstep(0.0, 14.0 + isl.z * 0.35, d);
    shallow = max(shallow, sh * isl.w);
    float ring = d - 1.6 - sin(uTime * 0.9 + isl.x) * 1.0;
    float ring2 = d - 5.5 - sin(uTime * 0.7 + isl.z + 2.0) * 1.3;
    float f = (1.0 - smoothstep(0.0, 1.1, abs(ring))) + 0.6 * (1.0 - smoothstep(0.0, 0.7, abs(ring2)));
    f *= step(0.35, vnoise(p * 0.55 + vec2(uTime * 0.25, 0.0)));
    shore = max(shore, f * step(-2.0, d));
  }
  col = mix(col, uShallow, shallow * 0.85);

  // --- toon caustic net over sandy shallows ---
  if (shallow > 0.02) {
    vec2 q = p * 0.3;
    float n1 = vnoise(q + vec2(uTime * 0.11, uTime * 0.07));
    float n2 = vnoise(q * 1.7 - vec2(uTime * 0.09, -uTime * 0.05) + 11.0);
    float line = 1.0 - smoothstep(0.0, 0.05, abs(n1 - n2));
    col = mix(col, uLight * 1.25, line * 0.5 * shallow);
  }

  // --- whitecaps ---
  float crestN = vCrest / amp;
  float fn = fbm(p * 0.33 + uWind * uTime * 0.15);
  float capThresh = mix(1.02, 0.6, clamp((uAmp - 0.25) / 2.6, 0.0, 1.0));
  float cap = smoothstep(capThresh, capThresh + 0.18, crestN * 0.62 + fn * 0.55);
  float capBand = step(0.5, cap) + step(0.15, cap) * 0.45;
  float foam = clamp(capBand, 0.0, 1.0);
  foam = max(foam, clamp(shore, 0.0, 1.0));

  // --- rain rings ---
  if (uRain > 0.01) {
    vec2 cell = floor(p / 2.4);
    vec2 cf = fract(p / 2.4) - 0.5;
    float rh = hash(cell);
    float t = fract(uTime * 1.3 + rh * 7.0);
    vec2 off = (vec2(hash(cell + 3.1), hash(cell + 9.7)) - 0.5) * 0.5;
    float d = length(cf - off);
    float rr = 1.0 - smoothstep(0.0, 0.06, abs(d - t * 0.42));
    foam = max(foam, rr * (1.0 - t) * step(1.0 - uRain, rh) * 0.75);
  }

  // --- sun glitter ---
  vec3 V = normalize(vec3(1.0, 1.1, 1.0));
  vec3 Hh = normalize(normalize(uSunDir) + V);
  float spec = pow(clamp(dot(N, Hh), 0.0, 1.0), 90.0);
  float glint = step(0.5, spec + (hash(floor(p / (uPix * 2.0)) + floor(uTime * 6.0)) - 0.5) * 0.9) * step(0.12, spec);
  col += uSunCol * glint * uSparkle * 0.55;

  // --- bioluminescence (deep zones at night) ---
  if (uGlow > 0.01) {
    float g = step(0.86, vnoise(p * 0.5 + uTime * 0.2)) * step(0.5, crestN * 0.6 + fn * 0.5);
    float g2 = step(0.93, vnoise(p * 0.21 - uTime * 0.05));
    col += vec3(0.1, 0.9, 0.85) * (g * 0.8 + g2 * 0.35) * uGlow;
  }

  // --- lighting ---
  float shadow = getShadowMask();
  float cloud = smoothstep(0.42, 0.62, fbm(p * 0.011 + uWind * uTime * 0.012 + 40.0)) * uCloud;
  vec3 lamp = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float a = clamp(1.0 - length(vWorld.xz - uLamps[i].xy) / max(uLamps[i].z, 0.01), 0.0, 1.0);
    a = floor(a * a * 6.0 + 0.5) / 6.0;
    lamp += uLampCol[i] * a * uLamps[i].w;
  }
  vec3 lit = uAmbient + uSunCol * (0.55 + 0.45 * ndl) * mix(0.55, 1.0, shadow) * (1.0 - cloud * 0.38) + lamp;
  col *= lit;
  col = mix(col, uFoam * (uAmbient + uSunCol * 0.75 * mix(0.7, 1.0, shadow) + lamp), foam);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export class Sea {
  constructor(size = 300, cells = 210) {
    this.size = size;
    this.cell = size / cells;
    this.time = 0;
    this.amp = 0.3; // significant amplitude in metres
    this.windDir = 0.6; // radians, direction the wind blows TOWARD
    this.waves = WAVE_DEFS.map((d, i) => ({
      ...d,
      k: TAU / d.len,
      omega: Math.sqrt(9.81 * TAU / d.len) * 0.55,
      phase0: i * 1.7,
      angle: this.windDir + d.off,
      target: this.windDir + d.off,
      fade: 1,
      dx: 0, dz: 0, a: 0, ph: 0,
    }));
    this.packets = [];

    const geo = new THREE.PlaneGeometry(size, size, cells, cells);
    geo.rotateX(-Math.PI / 2);
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uTime: { value: 0 }, uAmp: { value: 0.3 },
        uWaveA: { value: Array.from({ length: NW }, () => new THREE.Vector4()) },
        uWaveB: { value: Array.from({ length: NW }, () => new THREE.Vector4()) },
        uPk: { value: Array.from({ length: NP }, () => new THREE.Vector4()) },
        uPkB: { value: Array.from({ length: NP }, () => new THREE.Vector4(0, 1, 1, 0)) },
        uIsles: { value: Array.from({ length: NI }, () => new THREE.Vector4()) },
        uLamps: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 1, 0)) },
        uLampCol: { value: Array.from({ length: 4 }, () => new THREE.Color(0xffd9a0)) },
        uDeep: { value: new THREE.Color(0x14507a) },
        uMid: { value: new THREE.Color(0x1f7fa8) },
        uLight: { value: new THREE.Color(0x4fb8d0) },
        uShallow: { value: new THREE.Color(0x58d6c8) },
        uFoam: { value: new THREE.Color(0xf4fbff) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
        uSunCol: { value: new THREE.Color(0xffffff) },
        uAmbient: { value: new THREE.Color(0x666666) },
        uWind: { value: new THREE.Vector2(1, 0) },
        uRain: { value: 0 }, uCloud: { value: 0 }, uGlow: { value: 0 },
        uSparkle: { value: 1 }, uIce: { value: 0 }, uPix: { value: 0.1 },
      },
    ]);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, lights: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'sea';
    this._refresh();
  }

  setWind(dir) {
    this.windDir = dir;
    for (const w of this.waves) w.target = dir + w.off;
  }

  // A long travelling breaker. Returns the packet so gameplay can track it.
  spawnPacket(x, z, dir, amp, width = 7, halfLen = 60, speed = 9, life = 40) {
    if (this.packets.length >= NP) return null;
    const p = { x, z, dx: Math.sin(dir), dz: Math.cos(dir), amp: 0, targetAmp: amp, width, halfLen, speed, life, age: 0, hit: false };
    this.packets.push(p);
    return p;
  }

  update(dt) {
    this.time += dt;
    for (const w of this.waves) {
      if (Math.abs(angDiff(w.angle, w.target)) > 0.08) {
        w.fade = Math.max(0, w.fade - dt * 0.22);
        if (w.fade === 0) w.angle = w.target;
      } else {
        w.fade = Math.min(1, w.fade + dt * 0.22);
      }
    }
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const p = this.packets[i];
      p.age += dt;
      p.x += p.dx * p.speed * dt;
      p.z += p.dz * p.speed * dt;
      const env = Math.min(1, p.age / 4) * clamp((p.life - p.age) / 5, 0, 1);
      p.amp = p.targetAmp * env;
      if (p.age >= p.life) this.packets.splice(i, 1);
    }
    this._refresh();
  }

  _refresh() {
    const u = this.uniforms;
    u.uTime.value = this.time % 3600;
    u.uAmp.value = this.amp;
    u.uWind.value.set(Math.sin(this.windDir), Math.cos(this.windDir));
    this.waves.forEach((w, i) => {
      w.dx = Math.sin(w.angle); w.dz = Math.cos(w.angle);
      w.a = this.amp * w.share * w.fade;
      w.ph = (w.phase0 - w.omega * this.time) % TAU;
      u.uWaveA.value[i].set(w.dx, w.dz, w.k, 0);
      u.uWaveB.value[i].set(w.a, w.sharp, w.ph, 0);
    });
    for (let i = 0; i < NP; i++) {
      const p = this.packets[i];
      if (p) {
        u.uPk.value[i].set(p.x, p.z, p.dx, p.dz);
        u.uPkB.value[i].set(p.amp, p.width, p.halfLen, 0);
      } else {
        u.uPkB.value[i].set(0, 1, 1, 0);
      }
    }
  }

  // Keep the mesh under the camera, snapped to its own grid so vertices never swim.
  follow(x, z) {
    this.mesh.position.set(Math.round(x / this.cell) * this.cell, 0, Math.round(z / this.cell) * this.cell);
  }

  setIsles(list) {
    const arr = this.uniforms.uIsles.value;
    for (let i = 0; i < NI; i++) {
      const it = list[i];
      if (it) arr[i].set(it.x, it.z, it.r, it.beach ?? 1);
      else arr[i].set(0, 0, 0, 0);
    }
  }

  height(x, z) {
    let h = 0;
    for (let i = 0; i < NW; i++) {
      const w = this.waves[i];
      if (w.a === 0) continue;
      const s = Math.sin((w.dx * x + w.dz * z) * w.k + w.ph);
      h += w.a * (2 * Math.pow(0.5 + 0.5 * s, w.sharp) - 1);
    }
    for (let i = 0; i < this.packets.length; i++) {
      const p = this.packets[i];
      const rx = x - p.x, rz = z - p.z;
      const s = rx * p.dx + rz * p.dz;
      const l = Math.abs(-rx * p.dz + rz * p.dx);
      if (l > p.halfLen || Math.abs(s) > p.width * 3) continue;
      const t = clamp((l - p.halfLen * 0.55) / (p.halfLen * 0.45), 0, 1);
      h += p.amp * Math.exp(-(s * s) / (p.width * p.width)) * (1 - t * t * (3 - 2 * t));
    }
    return h;
  }

  // Height + slope (finite difference); out = {h, sx, sz}
  sample(x, z, out = {}) {
    const e = 0.6;
    out.h = this.height(x, z);
    out.sx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    out.sz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return out;
  }

  // Strength (0..amp) of the nearest packet crest at this point, with its direction.
  packetAt(x, z) {
    let best = null, bv = 0;
    for (const p of this.packets) {
      const rx = x - p.x, rz = z - p.z;
      const s = rx * p.dx + rz * p.dz;
      const l = Math.abs(-rx * p.dz + rz * p.dx);
      if (l > p.halfLen) continue;
      const v = p.amp * Math.exp(-(s * s) / (p.width * p.width));
      if (v > bv) { bv = v; best = p; }
    }
    return best ? { packet: best, strength: bv } : null;
  }

  setPalette(pal, k = 1) {
    const u = this.uniforms;
    u.uDeep.value.lerp(pal.deep, k);
    u.uMid.value.lerp(pal.mid, k);
    u.uLight.value.lerp(pal.light, k);
    u.uShallow.value.lerp(pal.shallow, k);
    u.uFoam.value.lerp(pal.foam, k);
  }
}

export { lerp };
