// The sea is a set of rings around Saltwhistle Harbour. Each ring has its own
// water palette, swell, weather mix, hazards and fish (see data/fish.js).

import * as THREE from 'three';
import { clamp, lerp, noise2 } from '../util.js';

const pal = (deep, mid, light, shallow, foam = 0xf4fbff) => ({
  deep: new THREE.Color(deep), mid: new THREE.Color(mid), light: new THREE.Color(light), shallow: new THREE.Color(shallow), foam: new THREE.Color(foam),
});

// weather weights: clear, cloudy, fog, rain, storm, snow
export const ZONES = [
  null,
  { id: 1, name: 'Sunny Cove', r0: 0, wave: 0.2, value: 6, pal: pal(0x1a7aa0, 0x28a0bc, 0x58cfd6, 0x7fe6d2), weather: [60, 26, 6, 8, 0, 0], danger: 0, mood: 'calm', tag: 'Warm, shallow and friendly.', props: { rock: 0.25, islet: 0.12, buoy: 0.25 } },
  { id: 2, name: 'Gull Shallows', r0: 210, wave: 0.36, value: 16, pal: pal(0x176e98, 0x2596b8, 0x56c4d6, 0x8fe3d0), weather: [50, 28, 8, 12, 2, 0], danger: 0, mood: 'calm', tag: 'Sandbars, seabirds and bigger appetites.', props: { rock: 0.3, islet: 0.2, buoy: 0.15, sandbar: 0.3 } },
  { id: 3, name: 'Coral Gardens', r0: 460, wave: 0.5, value: 42, pal: pal(0x0f6f9c, 0x18a2b8, 0x4fdccb, 0x8ff2cf), weather: [52, 26, 6, 12, 4, 0], danger: 1, mood: 'calm', tag: 'A riot of colour over the reef.', props: { rock: 0.2, islet: 0.25, coral: 0.6, buoy: 0.08 } },
  { id: 4, name: 'Kelp Deeps', r0: 790, wave: 0.74, value: 110, pal: pal(0x0f4f58, 0x1a7a70, 0x4fb596, 0x7fd6a8), weather: [30, 30, 20, 16, 4, 0], danger: 2, mood: 'open', tag: 'Cold green water and swaying forests.', props: { rock: 0.35, kelp: 0.7, wreck: 0.08 } },
  { id: 5, name: 'The Open Blue', r0: 1190, wave: 1.05, value: 290, pal: pal(0x0b2f6e, 0x154f9c, 0x3a86c8, 0x5fb0d8), weather: [40, 30, 6, 16, 8, 0], danger: 3, mood: 'open', tag: 'No land in sight. Big fish, bigger swell.', props: { rock: 0.05, wreck: 0.06, buoy: 0.04 } },
  { id: 6, name: 'Storm Reach', r0: 1660, wave: 1.6, value: 760, pal: pal(0x1b3440, 0x2f5560, 0x5f8f8c, 0x86b5a8, 0xe6efe9), weather: [0, 6, 6, 40, 48, 0], danger: 4, mood: 'storm', tag: 'The sky never clears here.', props: { rock: 0.3, wreck: 0.2, spire: 0.25 } },
  { id: 7, name: 'Frostfang Sea', r0: 2210, wave: 1.35, value: 2000, pal: pal(0x12405e, 0x2a6f8f, 0x7fc0d6, 0xbfe9f2, 0xffffff), weather: [26, 22, 16, 0, 6, 30], danger: 5, mood: 'ice', tag: 'Icebergs, auroras and things with tusks.', props: { iceberg: 0.75, floe: 0.7 }, ice: 1 },
  { id: 8, name: 'Midnight Trench', r0: 2860, wave: 1.85, value: 5200, pal: pal(0x060b24, 0x0e1a44, 0x243a78, 0x3a5a9a, 0xbfd0ff), weather: [22, 24, 26, 18, 10, 0], danger: 6, mood: 'deep', tag: 'The water is black and it glows back at you.', props: { spire: 0.3, vent: 0.3, wreck: 0.1 }, glow: 1 },
  { id: 9, name: 'The Abyssal Maw', r0: 3610, wave: 2.3, value: 13500, pal: pal(0x12061f, 0x2a0f3f, 0x5a2a7a, 0x7a3f9a, 0xe6c8ff), weather: [12, 18, 24, 18, 28, 0], danger: 7, mood: 'abyss', tag: 'Here be monsters. All of them.', props: { spire: 0.5, vent: 0.4, wreck: 0.15, bone: 0.35 }, glow: 1 },
];
export const ZONE_COUNT = 9;
export const WORLD_EDGE = 4600;
// Inside this distance from home you are in the harbour, where only the small fish are left (see HARBOUR_FISH).
export const HARBOUR_R = 100;
const BLEND = 70; // metres over which zones mix

function wobbleDist(x, z) {
  const d = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  // coastlines of the zones are not perfect circles
  const w = (noise2(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2 + 5, 11) - 0.5) * 0.16 + (noise2(Math.cos(a) * 6 + 9, Math.sin(a) * 6 + 9, 23) - 0.5) * 0.06;
  return d * (1 - w * clamp(d / 400, 0, 1));
}

// Returns { zone, next, k } where k (0..1) blends toward `next` near the outer border.
export function zoneInfo(x, z, out = {}) {
  const d = wobbleDist(x, z);
  let i = 1;
  while (i < ZONE_COUNT && d >= ZONES[i + 1].r0) i++;
  out.zone = ZONES[i];
  out.dist = d;
  out.next = ZONES[Math.min(ZONE_COUNT, i + 1)];
  out.k = i < ZONE_COUNT ? clamp((d - (ZONES[i + 1].r0 - BLEND)) / BLEND, 0, 1) * 0.5 : 0;
  const prev = ZONES[Math.max(1, i - 1)];
  out.prev = prev;
  out.kPrev = i > 1 ? clamp((ZONES[i].r0 + BLEND - d) / BLEND, 0, 1) * 0.5 : 0;
  return out;
}

export function zoneBlend(info, key) {
  const a = info.zone[key] ?? 0;
  if (info.k > 0) return lerp(a, info.next[key] ?? 0, info.k);
  if (info.kPrev > 0) return lerp(a, info.prev[key] ?? 0, info.kPrev);
  return a;
}

const _p = pal(0, 0, 0, 0);
export function zonePalette(info) {
  const a = info.zone.pal;
  const b = info.k > 0 ? info.next.pal : info.prev.pal;
  const k = info.k > 0 ? info.k : info.kPrev;
  for (const key of ['deep', 'mid', 'light', 'shallow', 'foam']) _p[key].copy(a[key]).lerp(b[key], k);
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
