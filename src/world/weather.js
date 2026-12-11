// Time of day + weather. Owns a set of smoothed parameters that drive the sea
// state, the lights, the post-process and the audio; gameplay reads them too
// (wave height, wind push, which fish bite).

import * as THREE from 'three';
import { clamp, lerp, damp, rand, weightedPick, angDiff, TAU, smoothstep } from '../util.js';
import { setNightLevel, WORLD_U } from '../render/materials.js';

export const WEATHER_TYPES = ['clear', 'cloudy', 'fog', 'rain', 'storm', 'snow'];
// Each kind of weather has a character of its own (phase I). wave scales the sea state; swell is how much of it
// runs in long swells, crest how sharp the crests stand, foam how readily they break white, gusty how hard the
// wind comes in gusts (cat's-paws on the water), spray how much is torn off the crests, dark how much the sea
// darkens under it, glass how glassy the surface goes between the swells.
export const WEATHER_INFO = {
  clear: { name: 'Clear', icon: 'sun', wave: 0.75, wind: 0.22, fog: 0, rain: 0, snow: 0, cloud: 0.08, rays: 0.12, bolt: 0, dim: 1, swell: 0.55, crest: 0.15, foam: 0.25, gusty: 0.2, spray: 0, dark: 0, glass: 0.25 },
  cloudy: { name: 'Sun & Cloud', icon: 'cloudsun', wave: 1.0, wind: 0.42, fog: 0, rain: 0, snow: 0, cloud: 0.8, rays: 0.6, bolt: 0, dim: 0.93, swell: 0.6, crest: 0.35, foam: 0.45, gusty: 0.45, spray: 0.1, dark: 0.05, glass: 0 },
  fog: { name: 'Fog', icon: 'fog', wave: 0.6, wind: 0.08, fog: 0.8, rain: 0, snow: 0, cloud: 0.4, rays: 0.1, bolt: 0, dim: 0.82, swell: 0.85, crest: 0, foam: 0.05, gusty: 0.05, spray: 0, dark: 0.1, glass: 1 },
  rain: { name: 'Rain', icon: 'rain', wave: 1.25, wind: 0.6, fog: 0.16, rain: 0.6, snow: 0, cloud: 0.9, rays: 0, bolt: 0, dim: 0.72, swell: 0.6, crest: 0.4, foam: 0.5, gusty: 0.7, spray: 0.3, dark: 0.35, glass: 0 },
  storm: { name: 'Thunderstorm', icon: 'storm', wave: 1.75, wind: 1.0, fog: 0.22, rain: 1.0, snow: 0, cloud: 1.0, rays: 0, bolt: 1, dim: 0.55, swell: 1, crest: 1, foam: 1, gusty: 1, spray: 1, dark: 0.45, glass: 0 },
  snow: { name: 'Snow', icon: 'snow', wave: 0.9, wind: 0.4, fog: 0.28, rain: 0, snow: 0.9, cloud: 0.7, rays: 0, bolt: 0, dim: 0.85, swell: 0.5, crest: 0.3, foam: 0.35, gusty: 0.5, spray: 0.2, dark: 0.2, glass: 0 },
};
const KEYS = ['wave', 'wind', 'fog', 'rain', 'snow', 'cloud', 'rays', 'bolt', 'dim', 'swell', 'crest', 'foam', 'gusty', 'spray', 'dark', 'glass'];
// A change of weather comes in like a front, not all at once: the sky goes first, then the wind and the white
// horses it raises, and the sea builds slowly behind them. Rain waits for the clouds, lightning for the rain.
// Clearing goes the other way round: the rain stops first and the swell is the last to go down.
// Rates per second (damp): [building up, dying down].
const RATE = {
  cloud: [0.11, 0.05], dim: [0.1, 0.05], rays: [0.1, 0.06], fog: [0.05, 0.07],
  wind: [0.07, 0.05], gusty: [0.07, 0.05], foam: [0.06, 0.05], spray: [0.08, 0.1], crest: [0.05, 0.04],
  wave: [0.035, 0.025], swell: [0.025, 0.02], dark: [0.06, 0.05], glass: [0.04, 0.06],
  rain: [0.1, 0.16], snow: [0.08, 0.1], bolt: [0.3, 0.3],
};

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
    this.squall = 0; this.sq = { phase: 0 }; this.squallT = 40; this.remoteSquall = false;
    this.veil = { x: 0, y: 0, t: 0 };   // rain veils: how far they have drifted (post scroll frame), and their slow change
    this.flick = [];  // lightning: the flickers still to come, [delay, strength]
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

  // Straight to the weather there is now, with no front coming in (a Continue at sea, a sail-to in the dev panel).
  snap() { Object.assign(this.p, WEATHER_INFO[this.forced ?? this.type]); this.wet = clamp(this.p.rain * 1.6, 0, 1); this._airSnap = true; }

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
    const tgt = WEATHER_INFO[this.forced ?? this.type], p = this.p;
    for (const k of KEYS) {
      let want = tgt[k];
      if (k === 'rain' || k === 'snow') want *= smoothstep(0.45, 0.8, p.cloud);           // no rain from a clear sky
      else if (k === 'bolt') want *= smoothstep(0.55, 0.85, p.rain) * smoothstep(0.8, 0.95, p.cloud);
      const r = RATE[k];
      p[k] = damp(p[k], want, want > p[k] ? r[0] : r[1], dt);
    }
    this.clock = (this.clock ?? 0) + dt;
    this.windDir += clamp(angDiff(this.windDir, this.windTarget), -0.02, 0.02) * dt * 4;
    // Gusts: a slow swell of the wind always, sharper and deeper the gustier the weather. In rain and storm a
    // squall comes through now and then: harder wind and heavier rain for half a minute.
    const c = this.clock;
    this.gust = (Math.sin(c * 0.7) * 0.45 + Math.sin(c * 1.9 + 1.3) * 0.3 + Math.sin(c * 0.23 + 4.1) * 0.25) * (0.35 + 0.65 * p.gusty);
    if (!this.remoteSquall) {
      this.squallT -= dt;
      if (this.squallT <= 0) {
        if (this.sq.phase === 0 && p.gusty > 0.55 && Math.random() < p.gusty * 0.8) { this.sq.phase = 1; this.squallT = rand(14, 26); }
        else { this.sq.phase = 0; this.squallT = rand(35, 80); }
      }
    }
    this.squall = damp(this.squall, this.sq.phase ? p.gusty : 0, this.sq.phase ? 0.35 : 0.18, dt);
    // the veils drift with the wind at about its speed (same frame as the post pass's uScroll: 0.01 per metre)
    { const v = this.veil, sp = (3 + this.wind * 11) * 0.01 * dt, sx = Math.sin(this.windDir), sz = Math.cos(this.windDir);
      v.x = (v.x + (sx - sz) * sp) % 1000; v.y = (v.y + (sx + sz) * sp) % 1000; v.t = (v.t + dt * 0.02) % 1000; }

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
    // A strike is a bright flash and one to three after-flickers; far ones light the clouds with no bolt.
    this.flash = Math.max(0, this.flash - dt * 3.2);
    for (let i = this.flick.length - 1; i >= 0; i--) {
      const f = this.flick[i];
      f[0] -= dt;
      if (f[0] <= 0) { this.flash = Math.max(this.flash, f[1]); this.flick.splice(i, 1); }
    }
    if (this.p.bolt > 0.5 && !this.remoteBolts) {
      this.boltTimer -= dt;
      if (this.boltTimer <= 0) {
        this.boltTimer = rand(3.5, 11) / (0.6 + 0.4 * this.p.bolt) * (this.squall > 0.4 ? 0.6 : 1);
        this.strike(Math.random(), rand(TAU));
      }
    }
  }

  // One lightning strike: near 0 (far, only the clouds light up) .. 1 (right overhead); a is its bearing.
  strike(near, a) {
    this.flash = Math.max(this.flash, 0.3 + near * 0.7);
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) this.flick.push([0.08 + i * rand(0.07, 0.16), (0.25 + near * 0.5) * rand(0.5, 1)]);
    this.onBolt?.(near, a);
  }

  // the wind now, gusts and squalls included (0 calm .. 1 a gale, a little more in a squall)
  get wind() { return clamp(this.p.wind * (1 + this.gust * 0.3 + this.squall * 0.3), 0, 1.4); }
  // the rain now: a squall makes it heavier
  get rainNow() { return clamp(this.p.rain * (1 + this.squall * 0.5), 0, 1.3); }
  // how hard the gust is blowing right now, 0..1 (drives the cat's-paws on the water and the wind's roar)
  get gust01() { return clamp((0.5 + this.gust * 0.5) * this.p.gusty + this.squall * 0.5, 0, 1); }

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
    { const sx = Math.sin(this.windDir), sz = Math.cos(this.windDir), l = Math.hypot(sx - sz, sx + sz) || 1;
      u.uVeil.value.set(clamp((this.rainNow - 0.55) * 0.5 + this.squall * 0.3, 0, 0.36) * (1 - this.night * 0.7), this.veil.x, this.veil.y, this.veil.t);
      u.uVeilDir.value.set((sx - sz) / l, (sx + sz) / l); }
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
    const rainNow = this.rainNow;
    s.uRain.value = rainNow;
    // phase I: the weather's own look on the water, and what shapes the waves themselves (read by Sea._refresh)
    sea.look.swell = p.swell; sea.look.crest = p.crest; sea.wind = this.wind;
    // (at night the dark is already there: the weather darkens less, so a storm sea can still be read by its foam)
    s.uLook.value.set(sea.big, clamp(p.foam + this.squall * 0.2, 0, 1.2), this.gust01, clamp(p.dark + this.squall * 0.15, 0, 1) * (1 - this.night * 0.6));
    s.uLook2.value.set(p.glass, p.spray, this.squall, rainNow);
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
