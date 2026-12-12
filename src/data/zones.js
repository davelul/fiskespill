// The sea is a set of rings around Saltwhistle Harbour. Each ring has its own
// water palette, swell, weather mix, hazards and fish (see data/fish.js).

import * as THREE from 'three';
import { clamp, lerp, noise2, bearing } from '../util.js';

const pal = (deep, mid, light, shallow, foam = 0xf4fbff) => ({
  deep: new THREE.Color(deep), mid: new THREE.Color(mid), light: new THREE.Color(light), shallow: new THREE.Color(shallow), foam: new THREE.Color(foam),
  tide: new THREE.Color(deep), tideK: 0, shelf: [8, 30, 11],
});
// Phase I: each sea's own colour, which comes up in broad drifting patches in its open water (see the sea shader's
// uTide), and how strongly. Sunny Cove keeps the harbour's look; the further out, the stranger the water.
const TIDE = {   // a hue, not a shade: the shader matches its brightness to the water's
  1: [0x20b0a8, 0.3], 2: [0x6fae8e, 0.45], 3: [0x20d0e0, 0.5], 4: [0x6a7a3a, 0.5], 5: [0x3a3ad0, 0.45],
  6: [0x7a8a8a, 0.45], 7: [0xa0d0e8, 0.4], 8: [0x1a6a8a, 0.35], 9: [0x8a2a6a, 0.4],
};

// Each sea's shelf (the sea's coast map, render/water.js): how far out from rock and from a beach the water stays
// shallow, in metres, and how much deeper its open water runs. Wide pale shelves at home, sheer drops far out.
const SHELF = {
  1: [8, 17, 11], 2: [9, 20, 10], 3: [10, 18, 11], 4: [9, 18, 12], 5: [6, 12, 14],
  6: [7, 12, 13], 7: [5, 14, 12], 8: [5, 8, 16], 9: [5, 8, 16],
};

// weather weights: clear, cloudy, fog, rain, storm, snow
export const ZONES = [
  null,
  { id: 1, name: 'Sunny Cove', r0: 0, wave: 0.2, value: 6, pal: pal(0x1a7aa0, 0x28a0bc, 0x58cfd6, 0x7fe6d2), weather: [60, 26, 6, 8, 0, 0], danger: 0, mood: 'calm', tag: 'Warm, shallow and friendly.', props: { rock: 0.25, islet: 0.12, buoy: 0.25 } },
  { id: 2, name: 'Gull Shallows', r0: 1000, wave: 0.36, value: 16, pal: pal(0x176e98, 0x2596b8, 0x56c4d6, 0x8fe3d0), weather: [50, 28, 8, 12, 2, 0], danger: 0, mood: 'calm', tag: 'Sandbars, seabirds and bigger appetites.', props: { rock: 0.3, islet: 0.2, buoy: 0.15, sandbar: 0.3 } },
  { id: 3, name: 'Coral Gardens', r0: 2500, wave: 0.5, value: 42, pal: pal(0x0f6f9c, 0x18a2b8, 0x4fdccb, 0x8ff2cf), weather: [52, 26, 6, 12, 4, 0], danger: 1, mood: 'calm', tag: 'A riot of colour over the reef.', props: { rock: 0.2, islet: 0.25, coral: 0.6, buoy: 0.08 } },
  { id: 4, name: 'Kelp Deeps', r0: 4500, wave: 0.74, value: 110, pal: pal(0x0f4f58, 0x1a7a70, 0x4fb596, 0x7fd6a8), weather: [30, 30, 20, 16, 4, 0], danger: 2, mood: 'open', tag: 'Cold green water and swaying forests.', props: { rock: 0.35, kelp: 0.7, wreck: 0.08 } },
  { id: 5, name: 'The Open Blue', r0: 7000, wave: 1.05, value: 290, pal: pal(0x0b2f6e, 0x154f9c, 0x3a86c8, 0x5fb0d8), weather: [40, 30, 6, 16, 8, 0], danger: 3, mood: 'open', tag: 'No land in sight. Big fish, bigger swell.', props: { rock: 0.05, wreck: 0.06, buoy: 0.04 } },
  { id: 6, name: 'Storm Reach', r0: 10000, dir: 90, wave: 1.6, value: 760, pal: pal(0x1b3440, 0x2f5560, 0x5f8f8c, 0x86b5a8, 0xe6efe9), weather: [0, 6, 6, 40, 48, 0], danger: 4, mood: 'storm', tag: 'The sky never clears here.', props: { rock: 0.3, wreck: 0.2, spire: 0.25 } },
  { id: 7, name: 'Frostfang Sea', r0: 10000, dir: 0, wave: 1.35, value: 2000, pal: pal(0x12405e, 0x2a6f8f, 0x7fc0d6, 0xbfe9f2, 0xffffff), weather: [26, 22, 16, 0, 6, 30], danger: 5, mood: 'ice', tag: 'Icebergs, auroras and things with tusks.', props: { iceberg: 0.75, floe: 0.7 }, ice: 1 },
  { id: 8, name: 'Midnight Trench', r0: 10000, dir: 270, wave: 1.85, value: 5200, pal: pal(0x060b24, 0x0e1a44, 0x243a78, 0x3a5a9a, 0xbfd0ff), weather: [22, 24, 26, 18, 10, 0], danger: 6, mood: 'deep', tag: 'The water is black and it glows back at you.', props: { spire: 0.3, vent: 0.3, wreck: 0.1 }, glow: 1 },
  { id: 9, name: 'The Abyssal Maw', r0: 10000, dir: 180, wave: 2.3, value: 13500, pal: pal(0x12061f, 0x2a0f3f, 0x5a2a7a, 0x7a3f9a, 0xe6c8ff), weather: [12, 18, 24, 18, 28, 0], danger: 7, mood: 'abyss', tag: 'Here be monsters. All of them.', props: { spire: 0.5, vent: 0.4, wreck: 0.15, bone: 0.35 }, glow: 1 },
];
export const ZONE_COUNT = 9;
// Each sea has its own air (phase D): a light grade over the whole picture. tint multiplies the colour grade,
// sat shifts saturation, haze is a floor of mist even in clear weather, fog is the colour of that mist by day,
// dim darkens sun and sky. Sunny Cove is the neutral reference, so the harbour looks as it always has.
const AIR = {
  1: { tint: [1, 1, 1], sat: 0, haze: 0, fog: 0xcdd8de, dim: 1 },
  2: { tint: [1.01, 1.0, 0.98], sat: 0.03, haze: 0, fog: 0xdfe6e4, dim: 1 },
  3: { tint: [1.02, 1.0, 0.97], sat: 0.1, haze: 0, fog: 0xd4ece6, dim: 1 },
  4: { tint: [0.95, 1.01, 0.95], sat: -0.05, haze: 0.07, fog: 0xb4c6b6, dim: 0.95 },
  5: { tint: [0.95, 0.99, 1.05], sat: 0.04, haze: 0.02, fog: 0xc0d6ee, dim: 1 },
  6: { tint: [0.9, 0.95, 0.94], sat: -0.14, haze: 0.12, fog: 0x7c8a86, dim: 0.88 },
  7: { tint: [0.95, 1.0, 1.08], sat: -0.08, haze: 0.06, fog: 0xe6f0f8, dim: 1.02 },
  8: { tint: [0.84, 0.88, 1.06], sat: -0.04, haze: 0.1, fog: 0x34406c, dim: 0.8 },
  9: { tint: [0.97, 0.83, 0.97], sat: -0.06, haze: 0.14, fog: 0x55305a, dim: 0.74 },
};
for (const z of ZONES) if (z) z.air = { ...AIR[z.id], fogCol: new THREE.Color(AIR[z.id].fog) };
for (const z of ZONES) if (z && TIDE[z.id]) { z.pal.tide.setHex(TIDE[z.id][0]); z.pal.tideK = TIDE[z.id][1]; }
for (const z of ZONES) if (z && SHELF[z.id]) z.pal.shelf = SHELF[z.id];
const _air = { tint: [1, 1, 1], sat: 0, haze: 0, fogCol: new THREE.Color(), dim: 1 };
export function zoneAir(info) {
  const a = info.zone.air, b = info.k > 0 ? info.next.air : info.prev.air, k = info.k > 0 ? info.k : info.kPrev;
  for (let i = 0; i < 3; i++) _air.tint[i] = lerp(a.tint[i], b.tint[i], k);
  _air.sat = lerp(a.sat, b.sat, k); _air.haze = lerp(a.haze, b.haze, k); _air.dim = lerp(a.dim, b.dim, k);
  _air.fogCol.copy(a.fogCol).lerp(b.fogCol, k);
  return _air;
}
// The new world (phase D, 11 Dec 2026, Petter's map): five seas ring the island out to 10 km, then the world
// splits four ways out to the edge at 20 km: Frostfang north, Storm Reach east, the Maw south, the Trench west.
// Distance is how hard it is, direction is what kind of sea it is. North is straight up the screen.
export const RINGS = 5;
export const OUTER_R = 10000;
export const WORLD_EDGE = 20000;
// Inside this distance from home you are in the harbour, where only the small fish are left (see HARBOUR_FISH).
export const HARBOUR_R = 100;
const BLEND = 260; // metres over which zones mix
const QUARTER = { 0: 7, 1: 6, 2: 9, 3: 8 }; // by compass quarter: N, E, S, W

function wobbleDist(x, z) {
  const d = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  // coastlines of the zones are not perfect circles
  const w = (noise2(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2 + 5, 11) - 0.5) * 0.16 + (noise2(Math.cos(a) * 6 + 9, Math.sin(a) * 6 + 9, 23) - 0.5) * 0.06;
  return d * (1 - w * clamp(d / 1800, 0, 1));
}
// the borders between the four outer seas wander a little too
const quarterBearing = (x, z, d) => bearing(x, z) + (noise2(d / 2600 + 3, 7.1, 41) - 0.5) * 16;

// Returns { zone, next, k, prev, kPrev, dist }: k (0..0.5) blends toward `next`, kPrev toward `prev`.
export function zoneInfo(x, z, out = {}) {
  const d = wobbleDist(x, z);
  out.dist = d;
  if (d < OUTER_R) {
    let i = 1;
    while (i < RINGS && d >= ZONES[i + 1].r0) i++;
    out.zone = ZONES[i];
    out.prev = ZONES[Math.max(1, i - 1)];
    out.kPrev = i > 1 ? clamp((ZONES[i].r0 + BLEND - d) / BLEND, 0, 1) * 0.5 : 0;
    if (i < RINGS) { out.next = ZONES[i + 1]; out.k = clamp((d - (ZONES[i + 1].r0 - BLEND)) / BLEND, 0, 1) * 0.5; }
    else { const q = Math.floor(((quarterBearing(x, z, d) + 45) % 360 + 360) % 360 / 90); out.next = ZONES[QUARTER[q]]; out.k = clamp((d - (OUTER_R - BLEND)) / BLEND, 0, 1) * 0.5; }
    return out;
  }
  const b = ((quarterBearing(x, z, d) + 45) % 360 + 360) % 360, q = Math.floor(b / 90);
  out.zone = ZONES[QUARTER[q]];
  out.prev = ZONES[RINGS];
  out.kPrev = clamp((OUTER_R + BLEND - d) / BLEND, 0, 1) * 0.5;
  // toward the neighbouring quarter, by how far you are from the border along the arc
  const f = b - q * 90, side = f < 45 ? (q + 3) % 4 : (q + 1) % 4, arc = Math.min(f, 90 - f) * Math.PI / 180 * d;
  out.next = ZONES[QUARTER[side]];
  out.k = out.kPrev > 0 ? 0 : clamp((BLEND - arc) / BLEND, 0, 1) * 0.5;
  return out;
}

export function zoneBlend(info, key) {
  const a = info.zone[key] ?? 0;
  if (info.k > 0) return lerp(a, info.next[key] ?? 0, info.k);
  if (info.kPrev > 0) return lerp(a, info.prev[key] ?? 0, info.kPrev);
  return a;
}

const _p = pal(0, 0, 0, 0); _p.shelf = [8, 30, 11];
export function zonePalette(info) {
  const a = info.zone.pal;
  const b = info.k > 0 ? info.next.pal : info.prev.pal;
  const k = info.k > 0 ? info.k : info.kPrev;
  for (const key of ['deep', 'mid', 'light', 'shallow', 'foam', 'tide']) _p[key].copy(a[key]).lerp(b[key], k);
  _p.tideK = lerp(a.tideK, b.tideK, k);
  for (let i = 0; i < 3; i++) _p.shelf[i] = lerp(a.shelf[i], b.shelf[i], k);
  return _p;
}

export const RARITY = [
  { name: 'Common', color: '#d7dee6', hex: 0xd7dee6, mult: 1, weight: 100 },
  { name: 'Uncommon', color: '#6fe36a', hex: 0x6fe36a, mult: 2.2, weight: 38 },
  { name: 'Rare', color: '#4fb4ff', hex: 0x4fb4ff, mult: 5, weight: 13 },
  { name: 'Epic', color: '#c06bff', hex: 0xc06bff, mult: 13, weight: 4 },
  { name: 'Legendary', color: '#ffb52e', hex: 0xffb52e, mult: 40, weight: 1 },
  { name: 'Mythic', color: '#ff4f7b', hex: 0xff4f7b, mult: 150, weight: 0.12 },
];
