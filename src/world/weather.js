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
  [0, 0x8fa8ff, 0.55, 0x33467a, 0x0a1020, 0.62, [0.62, 0.72, 1.0], 1],
  [4.6, 0x8fa8ff, 0.55, 0x33467a, 0x0a1020, 0.62, [0.62, 0.72, 1.0], 1],
  [6.2, 0xffa870, 1.3, 0xffc0a0, 0x35506b, 0.85, [1.06, 0.94, 0.9], 0.4],
  [8.5, 0xfff2d8, 2.2, 0xcfe8ff, 0x35506b, 1.1, [1, 1, 1], 0],
  [16.5, 0xfff2d8, 2.2, 0xcfe8ff, 0x35506b, 1.1, [1, 1, 1], 0],
  [19, 0xff8452, 1.35, 0xffa98a, 0x3a3560, 0.85, [1.08, 0.9, 0.88], 0.4],
  [20.8, 0x8fa8ff, 0.55, 0x33467a, 0x0a1020, 0.62, [0.62, 0.72, 1.0], 1],
  [24, 0x8fa8ff, 0.55, 0x33467a, 0x0a1020, 0.62, [0.62, 0.72, 1.0], 1],
];
const _c1 = new THREE.Color(), _c2 = new THREE.Color();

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
    if (instant) { Object.assign(this.p, WEATHER_INFO[type]); this.wet = clamp(this.p.rain * 1.6, 0, 1); }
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
    const isNight = hour < 5.4 || hour > 20;
    if (isNight) this.sunDir.set(0.35, 0.85, -0.25).normalize();
    else {
      const ang = ((hour - 5.4) / 14.6) * Math.PI;
      this.sunDir.set(-Math.cos(ang) * 0.75, Math.max(0.28, Math.sin(ang)) + 0.12, 0.38).normalize();
    }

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
  apply(gfx, sea, zoneGlow = 0, zoneIce = 0) {
    const p = this.p, dim = p.dim;
    const flick = this.flash > 0.3 ? 1 + this.flash * 2.5 : 1;
    gfx.sunDir.copy(this.sunDir);
    gfx.sun.color.copy(this.sunCol);
    gfx.sun.intensity = this.sunInt * dim * (1 - p.cloud * 0.25) * flick;
    gfx.hemi.color.copy(this.sky);
    gfx.hemi.groundColor.copy(this.ground);
    gfx.hemi.intensity = this.hemiInt * (0.75 + dim * 0.25) * flick;
    const u = gfx.post.uniforms;
    u.uTint.value.copy(this.tint).multiplyScalar(0.8 + dim * 0.2);
    u.uSat.value = 0.82 + dim * 0.24 - p.fog * 0.2;
    u.uFog.value = p.fog;
    _c1.setHex(0xcdd8de).lerp(_c2.setHex(0x55626c), clamp(p.rain * 0.8, 0, 1)).lerp(_c2.setHex(0x101a2c), this.night * 0.85);
    u.uFogCol.value.copy(_c1);
    u.uFlash.value = this.flash * 0.55;
    u.uRays.value = p.rays * (1 - this.night) ** 2 * 0.2;
    u.uRayCol.value.copy(this.sunCol);
    u.uVig.value = 0.3 + (1 - dim) * 0.35 + this.night * 0.18;
    gfx.scene.background.copy(_c1.setHex(0x0b2233));

    const s = sea.uniforms;
    s.uSunDir.value.copy(this.sunDir);
    s.uSunCol.value.copy(this.sunCol).multiplyScalar((this.sunInt / 2.2) * dim * flick);
    s.uAmbient.value.copy(this.sky).multiplyScalar(this.hemiInt * 0.42 * (0.7 + dim * 0.3));
    s.uRain.value = p.rain;
    s.uCloud.value = p.cloud * (1 - this.night * 0.6);
    s.uSparkle.value = (1 - p.cloud * 0.7) * (1 - this.night * 0.5) * dim;
    s.uGlow.value = zoneGlow * (0.35 + this.night * 0.65);
    s.uIce.value = zoneIce;
    const glow = clamp(this.night + (1 - dim) * 0.5, 0, 1);
    setNightLevel(glow);
    u.uBloom.value = 0.3 + 0.55 * glow + this.flash * 0.6;
    WORLD_U.uWet.value = this.wet;
    WORLD_U.uSkyRef.value.copy(this.sky).multiplyScalar(this.hemiInt * 0.5 * (0.6 + dim * 0.4)).lerp(_c2.copy(u.uFogCol.value), 0.35);
  }
}
