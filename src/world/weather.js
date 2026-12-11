// Time of day + weather. Owns a set of smoothed parameters that drive the sea
// state, the lights, the post-process and the audio; gameplay reads them too
// (wave height, wind push, which fish bite).

import * as THREE from 'three';
import { clamp, lerp, damp, rand, weightedPick, angDiff, TAU } from '../util.js';
import { setNightLevel, WORLD_U } from '../render/materials.js';

export const WEATHER_TYPES = ['clear', 'cloudy', 'fog', 'rain', 'storm', 'snow'];
export const WEATHER_INFO = {
  clear: { name: 'Clear', icon: 'sun', wave: 0.75, wind: 0.22, fog: 0, rain: 0, snow: 0, cloud: 0.08, rays: 0.12, bolt: 0, dim: 1 },
  cloudy: { name: 'Sun & Cloud', icon: 'cloudsun', wave: 1.0, wind: 0.42, fog: 0, rain: 0, snow: 0, cloud: 0.8, rays: 0.6, bolt: 0, dim: 0.93 },
  fog: { name: 'Fog', icon: 'fog', wave: 0.6, wind: 0.08, fog: 0.8, rain: 0, snow: 0, cloud: 0.4, rays: 0.1, bolt: 0, dim: 0.82 },
  rain: { name: 'Rain', icon: 'rain', wave: 1.25, wind: 0.6, fog: 0.16, rain: 0.6, snow: 0, cloud: 0.9, rays: 0, bolt: 0, dim: 0.72 },
  storm: { name: 'Thunderstorm', icon: 'storm', wave: 1.75, wind: 1.0, fog: 0.22, rain: 1.0, snow: 0, cloud: 1.0, rays: 0, bolt: 1, dim: 0.55 },
  snow: { name: 'Snow', icon: 'snow', wave: 0.9, wind: 0.4, fog: 0.28, rain: 0, snow: 0.9, cloud: 0.7, rays: 0, bolt: 0, dim: 0.85 },
};
const KEYS = ['wave', 'wind', 'fog', 'rain', 'snow', 'cloud', 'rays', 'bolt', 'dim'];

// hour, sun colour, sun intensity, sky, ground, hemi intensity, tint rgb, night
const DAY_KEYS = [
  [0, 0x8eaaff, 0.58, 0x30457a, 0x0a1022, 0.62, [0.62, 0.72, 1.0], 1],
  [4.6, 0x8eaaff, 0.58, 0x30457a, 0x0a1022, 0.62, [0.62, 0.72, 1.0], 1],
  [6.1, 0xffaa6e, 1.35, 0x9ec0e8, 0x2c3c60, 0.85, [1.04, 0.96, 0.94], 0.45],
  [7.3, 0xffe4b8, 1.95, 0xbfe0ff, 0x324d6c, 1.02, [1.02, 0.99, 0.97], 0.08],
  [9.0, 0xfff3dc, 2.25, 0xcfe8ff, 0x345270, 1.1, [1, 1, 1], 0],
  [16.0, 0xfff3dc, 2.25, 0xcfe8ff, 0x345270, 1.1, [1, 1, 1], 0],
  [17.8, 0xffb470, 1.85, 0xa8c8f0, 0x2d3f66, 0.96, [1.04, 0.97, 0.95], 0.14],
  [18.8, 0xff8c4e, 1.45, 0x8ca8de, 0x262e56, 0.86, [1.05, 0.93, 0.93], 0.42],
  [19.7, 0xc094c8, 0.78, 0x5468a2, 0x182040, 0.72, [0.8, 0.82, 1.0], 0.78],
  [20.8, 0x8eaaff, 0.58, 0x30457a, 0x0a1022, 0.62, [0.62, 0.72, 1.0], 1],
  [24, 0x8eaaff, 0.58, 0x30457a, 0x0a1022, 0.62, [0.62, 0.72, 1.0], 1],
];
const _c1 = new THREE.Color(), _c2 = new THREE.Color(), _c3 = new THREE.Color();

export class Weather {
  constructor() {
    this.type = 'clear';
    this.timer = 120;
    this.p = { ...WEATHER_INFO.clear };
    this.windDir = 0.6;
    this.windTarget = 0.6;
    this.gust = 0;
    this.hour = 8;
    this.night = 0;
    this.flash = 0;
    this.boltTimer = 6;
    this.onBolt = null; // (distanceFactor) => void
    this.sunCol = new THREE.Color(); this.sky = new THREE.Color(); this.ground = new THREE.Color();
    this.tint = new THREE.Color(1, 1, 1);
    this.sunInt = 2.2; this.hemiInt = 1.1;
    this.sunDir = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();
    this.sunFade = 1;
    this.lowSun = 0;
    this.forced = null;
    this.remote = null; // co-op: weather type dictated by the host
    this.wet = 0; // how soaked the world is: rises in rain, dries slowly
  }

  pick(zone) {
    const w = zone.weather;
    return weightedPick(WEATHER_TYPES, (t) => w[WEATHER_TYPES.indexOf(t)] * (t === this.type ? 0.5 : 1));
  }

  set(type, instant = false) {
    this.type = type;
    this.timer = rand(100, 220);
    this.windTarget = this.windDir + rand(-1.3, 1.3);
    if (instant) { Object.assign(this.p, WEATHER_INFO[type]); this.wet = clamp(this.p.rain * 1.6, 0, 1); this._airSnap = true; }
  }

  update(dt, zone, hour) {
    this.hour = hour;
    this.timer -= dt;
    // Leaving a zone whose weather cannot exist where we are now (e.g. snow) forces a change.
    const impossible = zone.weather[WEATHER_TYPES.indexOf(this.type)] === 0;
    if (this.remote) {
      // co-op: the host decides the weather; fall back when it cannot exist in these waters
      const ok = zone.weather[WEATHER_TYPES.indexOf(this.remote)] > 0;
      this.type = ok ? this.remote : this.remote === 'storm' ? 'rain' : 'cloudy';
      this.timer = 60;
    } else if (!this.forced && (this.timer <= 0 || (impossible && this.timer < 9999))) {
      this.set(this.pick(zone));
      if (impossible) this.timer = rand(60, 140);
    }
    const tgt = WEATHER_INFO[this.forced ?? this.type];
    for (const k of KEYS) this.p[k] = damp(this.p[k], tgt[k], 0.12, dt);
    this.clock = (this.clock ?? 0) + dt;
    this.windDir += clamp(angDiff(this.windDir, this.windTarget), -0.02, 0.02) * dt * 4;
    this.gust = Math.sin(this.clock * 0.7) * 0.5 + Math.sin(this.clock * 1.9) * 0.5;

    const wetTgt = clamp(this.p.rain * 1.6, 0, 1);
    this.wet = wetTgt > this.wet ? Math.min(wetTgt, this.wet + dt / 14) : Math.max(wetTgt, this.wet - dt / 70);

    // --- day cycle ---
    let i = 0;
    while (i < DAY_KEYS.length - 2 && hour >= DAY_KEYS[i + 1][0]) i++;
    const a = DAY_KEYS[i], b = DAY_KEYS[i + 1];
    const k = clamp((hour - a[0]) / (b[0] - a[0]), 0, 1);
    this.sunCol.setHex(a[1]).lerp(_c1.setHex(b[1]), k);
    this.sky.setHex(a[3]).lerp(_c1.setHex(b[3]), k);
    this.ground.setHex(a[4]).lerp(_c1.setHex(b[4]), k);
    this.sunInt = lerp(a[2], b[2], k);
    this.hemiInt = lerp(a[5], b[5], k);
    this.tint.setRGB(lerp(a[6][0], b[6][0], k), lerp(a[6][1], b[6][1], k), lerp(a[6][2], b[6][2], k));
    this.night = lerp(a[7], b[7], k);
    const isNight = hour < 5.4 || hour > 20.0;
    // Fade directional intensity cleanly across the 5:24 / 20:00 sun<->moon flip so shadows never pop.
    const cross = Math.min(Math.abs(hour - 5.4), Math.abs(hour - 20.0));
    this.sunFade = clamp(cross / 0.35, 0.12, 1);
    // Golden-hour factor: peaks near dawn (6:30) and sunset (18:20)
    const dawn = Math.max(0, 1 - Math.abs(hour - 6.5) / 1.4);
    const dusk = Math.max(0, 1 - Math.abs(hour - 18.35) / 1.5);
    this.lowSun = Math.max(dawn, dusk);
    // Smoothly blend between day sun arc and night moon position across dawn/dusk twilight so shading never flips abruptly
    const dayAng = clamp((hour - 5.4) / 14.6, 0, 1) * Math.PI;
    const dx = -Math.cos(dayAng) * 0.78, dy = Math.max(0.24, Math.sin(dayAng)) + 0.1, dz = 0.38;
    const dl = Math.hypot(dx, dy, dz);
    const nx = 0.35, ny = 0.85, nz = -0.25, nl = Math.hypot(nx, ny, nz);
    const dawnBlend = clamp((hour - 5.05) / 0.7, 0, 1);
    const duskBlend = clamp((20.35 - hour) / 0.7, 0, 1);
    const dayW = hour < 12 ? dawnBlend : duskBlend;
    const sw = dayW * dayW * (3 - 2 * dayW);
    this.sunDir.set(lerp(nx / nl, dx / dl, sw), lerp(ny / nl, dy / dl, sw), lerp(nz / nl, dz / dl, sw)).normalize();

    // --- lightning ---
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.p.bolt > 0.5) {
      this.boltTimer -= dt;
      if (this.boltTimer <= 0) {
        this.boltTimer = rand(3.5, 11);
        const near = Math.random();
        this.flash = 0.45 + near * 0.55;
        this.onBolt?.(near);
      }
    }
  }

  get wind() { return clamp(this.p.wind * (1 + this.gust * 0.25), 0, 1.3); }

  // Push everything into the renderer + sea.
  apply(gfx, sea, zoneGlow = 0, zoneIce = 0, air = null) {
    // the sea's own air eases in so a voyage or a border never snaps the picture
    const A = this.air ??= { tint: [1, 1, 1], sat: 0, haze: 0, fogCol: new THREE.Color(0xcdd8de), dim: 1 };
    if (air) {
      const k = this._airSnap ? 1 : 0.04; this._airSnap = false;
      for (let i = 0; i < 3; i++) A.tint[i] = lerp(A.tint[i], air.tint[i], k);
      A.sat = lerp(A.sat, air.sat, k); A.haze = lerp(A.haze, air.haze, k); A.dim = lerp(A.dim, air.dim, k); A.fogCol.lerp(air.fogCol, k);
    }
    const p = this.p, dim = p.dim * A.dim;
    const flick = this.flash > 0.3 ? 1 + this.flash * 2.5 : 1;
    gfx.sunDir.copy(this.sunDir);
    gfx.sun.color.copy(this.sunCol);
    gfx.sun.intensity = this.sunInt * dim * (1 - p.cloud * 0.25) * this.sunFade * flick;
    gfx.hemi.color.copy(this.sky);
    gfx.hemi.groundColor.copy(this.ground);
    gfx.hemi.intensity = this.hemiInt * (0.75 + dim * 0.25) * flick;
    const u = gfx.post.uniforms;
    u.uTint.value.copy(this.tint).multiplyScalar(0.8 + dim * 0.2);
    u.uTint.value.r *= A.tint[0]; u.uTint.value.g *= A.tint[1]; u.uTint.value.b *= A.tint[2];
    const fog = p.fog + A.haze * (1 - p.fog);
    u.uSat.value = 0.84 + p.dim * 0.24 - fog * 0.18 + A.sat;
    u.uFog.value = fog;
    // Cooler twilight mist colour at dusk/night so warm lantern scattering pops cleanly
    _c1.copy(A.fogCol)
      .lerp(_c2.setHex(0x55626c), clamp(p.rain * 0.8, 0, 1))
      .lerp(_c2.setHex(0x4a5b82), this.lowSun * 0.45)
      .lerp(_c2.setHex(0x101c30), this.night * 0.85);
    u.uFogCol.value.copy(_c1);
    u.uFlash.value = this.flash * 0.55;
    u.uRays.value = (p.rays + this.lowSun * 0.18 * (1 - p.fog)) * (1 - this.night) ** 2 * 0.22;
    u.uRayCol.value.copy(this.sunCol);
    u.uVig.value = 0.28 + (1 - dim) * 0.34 + this.night * 0.18;
    u.uAoStr.value = 0.48 + this.lowSun * 0.08 - p.fog * 0.18;
    u.uAoTint.value.setHex(0x3a527c).lerp(_c2.setHex(0x28305a), this.lowSun * 0.55).lerp(_c2.setHex(0x121b34), this.night * 0.7);
    const hdSea = sea.uniforms.uStyle.value >= 5.5;
    u.uReflStr.value = hdSea ? 0 : (0.24 + this.lowSun * 0.08 + this.night * 0.1) * (1 - p.fog * 0.65) * (1 - p.rain * 0.45);
    gfx.scene.background.copy(_c1.setHex(0x0b2233));

    const s = sea.uniforms;
    s.uReflStr.value = (0.78 + this.lowSun * 0.14 + this.night * 0.18) * (1 - p.fog * 0.65) * (1 - p.rain * 0.35);
    s.uSunDir.value.copy(this.sunDir);
    s.uSunCol.value.copy(this.sunCol).multiplyScalar((this.sunInt / 2.2) * dim * flick);
    s.uAmbient.value.copy(this.sky).multiplyScalar(this.hemiInt * 0.42 * (0.7 + dim * 0.3));
    // Sky Fresnel tint on waves: crisp azure by day, glowing amber-peach at sunset, cool silver-indigo at night
    s.uSkyCol.value.setHex(0x9ed4f8)
      .lerp(_c2.setHex(0xffb478), this.lowSun * 0.85)
      .lerp(_c2.setHex(0x4662a4), this.night * 0.9)
      .lerp(_c2.setHex(0x6e7f90), clamp((1 - dim) * 1.4 + p.fog * 0.6, 0, 0.75))
      .lerp(A.fogCol, A.haze * 2.5 * (1 - this.night));
    s.uNight.value = this.night;
    s.uRain.value = p.rain;
    s.uCloud.value = p.cloud * (1 - this.night * 0.6);
    s.uSparkle.value = (1 - p.cloud * 0.7) * (1 - this.night * 0.5) * dim;
    s.uGlow.value = zoneGlow * (0.35 + this.night * 0.65);
    s.uIce.value = zoneIce;
    const glow = clamp(this.night + (1 - dim) * 0.5, 0, 1);
    setNightLevel(glow);
    u.uBloom.value = 0.32 + 0.58 * glow + this.lowSun * 0.12 + this.flash * 0.6;
    WORLD_U.uWet.value = this.wet;
    WORLD_U.uNight.value = this.night;
    WORLD_U.uHour.value = this.hour;
    WORLD_U.uSunDir.value.copy(this.sunDir);
    WORLD_U.uCloud.value = s.uCloud.value;
    WORLD_U.uCloudDrift.value.copy(s.uDrift.value);
    WORLD_U.uWindVec.value.set(Math.sin(this.windDir) * this.wind, Math.cos(this.windDir) * this.wind);
    WORLD_U.uShadowTint.value.setHex(0x7ca2dc).lerp(_c2.setHex(0x6470c4), this.lowSun * 0.7).lerp(_c2.setHex(0x4c66aa), this.night * 0.65);
    WORLD_U.uBounceCol.value.setHex(0x42b4b8).lerp(_c2.setHex(0x2d688a), this.lowSun * 0.5).lerp(_c2.setHex(0x1b3358), this.night * 0.8);
    WORLD_U.uWarmBounce.value.setHex(0xe2bc8c).lerp(_c2.setHex(0xff9a58), this.lowSun * 0.75).multiplyScalar(dim * (1 - this.night * 0.85));
    // Warm amber rim during golden hour/dawn, cool silver-blue moonlight rim at night, whisper of sky rim at noon
    _c2.setHex(0xd8eeff).lerp(_c3.setHex(0xffb866), this.lowSun).lerp(_c3.setHex(0x90b4ff), clamp((this.night - 0.35) * 1.55, 0, 1));
    WORLD_U.uRimCol.value.copy(_c2);
    WORLD_U.uRimStr.value = (0.08 + this.lowSun * 0.34 + this.night * 0.22) * dim * (1 - p.fog * 0.55);
    WORLD_U.uSkyRef.value.copy(this.sky).multiplyScalar(this.hemiInt * 0.5 * (0.6 + dim * 0.4)).lerp(_c2.copy(u.uFogCol.value), 0.35);
  }
}
