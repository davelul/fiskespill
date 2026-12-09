// Animals that live on the things scattered across the sea: seals hauled out on sandbars, penguins and the odd
// bear on ice floes, cormorants drying their wings on rocks, flamingos wading off the warm islets.
// Each builder returns { group, anim(t) }; settle() hangs a list of them on a prop.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { shade, clamp, smooth, TAU } from '../util.js';

const mk = (fn, jit = 0.008) => { const b = new Builder(); b.jit = jit; fn(b); return b.mesh(); };
// 0..1: mostly 0, rising to 1 for a while every so often
const now = (t, rate, ph, sharp = 3, bias = 1.4) => smooth(clamp(Math.sin(t * rate + ph) * sharp - bias, 0, 1));

export function settle(prop, list) {
  if (!list.length) return prop;
  for (const c of list) prop.group.add(c.group);
  prop.anim = (t) => { for (const c of list) c.anim(t); };
  return prop;
}

export function baskingSeal(rng, pale = false) {
  const col = pale ? 0xd9ddd8 : rng.pick([0x6b6258, 0x7d7468, 0x57524c]), belly = shade(col, 1.25), dark = shade(col, 0.78);
  const g = new THREE.Group();
  const body = mk((b) => {
    b.sphere(0, 0.2, 0, 0.27, col, 6, 0.21, 0.62, { rings: 4, botColor: belly });
    for (const s of [-1, 1]) { b.box(s * 0.1, 0.05, -0.68, 0.15, 0.05, 0.24, dark); b.box(s * 0.3, 0.03, 0.2, 0.22, 0.05, 0.14, dark); }
  });
  const head = new THREE.Group(); head.position.set(0, 0.24, 0.48);
  head.add(mk((b) => {
    b.sphere(0, 0.06, 0.1, 0.15, col, 5, 0.14, 0.17, { rings: 3 });
    b.box(0, -0.02, 0.22, 0.13, 0.09, 0.08, belly); b.box(0, 0.04, 0.29, 0.05, 0.04, 0.03, 0x1a1a1a);
    for (const s of [-1, 1]) b.box(s * 0.09, 0.09, 0.2, 0.035, 0.04, 0.035, 0x111111);
  }));
  g.add(body, head);
  const ph = rng() * 10;
  return { group: g, anim(t) {
    const up = now(t, 0.23, ph);
    head.rotation.x = 0.3 - up * 0.8; head.rotation.y = up * Math.sin(t * 0.9 + ph) * 0.7;
    body.scale.y = 1 + Math.sin(t * 1.1 + ph) * 0.035;
  } };
}

export function penguin(rng, chick = false) {
  const k = chick ? 0x8a8f96 : 0x1f232b, w = 0xf6f6f2;
  const g = new THREE.Group(), m = mk((b) => {
    b.box(0, 0.06, 0, 0.26, 0.36, 0.22, k, { top: 0.8 });
    b.box(0, 0.09, 0.1, 0.19, 0.29, 0.04, w, { top: 0.8 });
    b.box(0, 0.41, 0, 0.2, 0.17, 0.2, chick ? 0x2a2e36 : k, { top: 0.85 });
    b.box(0, 0.46, 0.09, 0.06, 0.04, 0.1, 0xf2a020);
    for (const s of [-1, 1]) { b.box(s * 0.07, 0, 0.04, 0.09, 0.06, 0.16, 0xf2a020); b.box(s * 0.155, 0.13, 0, 0.04, 0.25, 0.12, k, { shiftX: s * 0.04, bot: 0.7 }); b.box(s * 0.07, 0.5, 0.09, 0.03, 0.03, 0.03, w); }
  });
  if (chick) m.scale.setScalar(0.6);
  g.add(m);
  return { group: g, m, ph: rng() * 10 };
}

// A little colony walking its rounds on a floe of radius R (top at y).
export function penguins(rng, R, y) {
  const n = 2 + Math.floor(rng() * 3), g = new THREE.Group(), list = [];
  const rad = clamp(R * 0.42, 0.7, 1.7), dir = rng() < 0.5 ? 1 : -1, a0 = rng() * TAU;
  for (let i = 0; i < n; i++) { const p = penguin(rng, i === n - 1 && n > 2); p.lag = i * 0.55 + rng() * 0.15; g.add(p.group); list.push(p); }
  return { group: g, anim(t) {
    for (const p of list) {
      // walk a bit, stand a bit
      const cyc = t * 0.11 + p.ph * 0.02, walk = smooth(clamp(Math.sin(cyc * TAU) * 2 + 0.4, 0, 1));
      const a = a0 + dir * (Math.floor(cyc) * 1.9 + (1 - Math.cos(Math.min(1, (cyc % 1) * 1.6) * Math.PI)) * 0.95 - p.lag / rad);
      p.group.position.set(Math.cos(a) * rad, y + Math.abs(Math.sin(t * 7 + p.ph)) * 0.03 * walk, Math.sin(a) * rad);
      p.group.rotation.y = -a + (dir > 0 ? 0 : Math.PI) + Math.sin(t * 0.5 + p.ph) * 0.5 * (1 - walk);
      p.m.rotation.z = Math.sin(t * 7 + p.ph) * 0.16 * walk;
      p.m.rotation.x = now(t, 0.31, p.ph * 3) * (1 - walk) * -0.25;
    }
  } };
}

export function polarBear(rng) {
  const col = 0xf2eee0, g = new THREE.Group();
  const body = mk((b) => {
    b.sphere(0, 0.3, 0, 0.42, col, 6, 0.3, 0.78, { rings: 4, botColor: shade(col, 0.88) });
    for (const s of [-1, 1]) { b.box(s * 0.36, 0, 0.5, 0.2, 0.14, 0.42, shade(col, 0.94)); b.box(s * 0.4, 0, -0.55, 0.22, 0.14, 0.36, shade(col, 0.94)); }
    b.box(0, 0.3, -0.8, 0.1, 0.1, 0.1, col);
  });
  const head = new THREE.Group(); head.position.set(0, 0.34, 0.7);
  head.add(mk((b) => {
    b.box(0, -0.08, 0, 0.32, 0.26, 0.3, col, { top: 0.85 }); b.box(0, -0.07, 0.2, 0.17, 0.13, 0.18, shade(col, 0.96)); b.box(0, 0.0, 0.37, 0.07, 0.05, 0.04, 0x15181c);
    for (const s of [-1, 1]) { b.box(s * 0.12, 0.16, -0.06, 0.07, 0.06, 0.05, col); b.box(s * 0.09, 0.07, 0.15, 0.035, 0.04, 0.02, 0x15181c); }
  }));
  g.add(body, head);
  const ph = rng() * 10;
  return { group: g, anim(t) {
    const up = now(t, 0.17, ph, 3, 1.1);
    head.position.y = 0.14 + up * 0.2; head.rotation.x = 0.1 - up * 0.3; head.rotation.y = up * Math.sin(t * 0.6 + ph) * 0.8;
    body.scale.y = 1 + Math.sin(t * 0.9 + ph) * 0.03;
  } };
}

export function cormorant(rng) {
  const k = 0x20262a, g = new THREE.Group();
  g.add(mk((b) => {
    b.sphere(0, 0.3, 0, 0.13, k, 5, 0.2, 0.15, { rings: 3 });
    b.beam([0, 0.42, 0.04], [0, 0.66, 0.1], 0.05, k, 4); b.box(0, 0.63, 0.08, 0.1, 0.09, 0.13, k); b.box(0, 0.66, 0.2, 0.035, 0.035, 0.13, 0xe0a020);
    b.box(0, 0.08, -0.16, 0.12, 0.03, 0.2, k); for (const s of [-1, 1]) b.box(s * 0.05, 0, 0.02, 0.03, 0.12, 0.03, 0x15181a);
  }));
  const wing = (s) => { const m = mk((b) => { b.quad([0, 0, -0.1], [0, 0, 0.1], [s * 0.42, 0, 0.12], [s * 0.42, 0, -0.14], k); b.tri([s * 0.42, 0, 0.12], [s * 0.42, 0, -0.14], [s * 0.66, 0, -0.16], 0x2c3438); }); m.position.set(s * 0.1, 0.4, -0.02); return m; };
  const wr = wing(1), wl = wing(-1); g.add(wr, wl);
  const ph = rng() * 10;
  return { group: g, anim(t) {
    const open = 1 - now(t, 0.13, ph, 3, 1.6);            // mostly held out to dry, folded now and then
    const a = -1.35 + open * (1.1 + Math.sin(t * 2.4 + ph) * 0.12);
    wr.rotation.z = a; wl.rotation.z = -a;
    g.rotation.y = ph + Math.sin(t * 0.2 + ph) * 0.4;
  } };
}

export function flamingo(rng) {
  const pk = rng.pick([0xff8fa8, 0xff7a96, 0xffa3b6]), g = new THREE.Group();
  g.add(mk((b) => {
    b.sphere(0, 0.92, 0, 0.15, pk, 5, 0.14, 0.26, { rings: 3, botColor: shade(pk, 1.12) });
    b.box(0.05, -0.6, 0, 0.03, 1.42, 0.03, shade(pk, 0.8)); b.box(-0.05, 0.3, -0.02, 0.03, 0.52, 0.03, shade(pk, 0.8));   // one leg down, one tucked
    b.box(0, 0.9, -0.3, 0.12, 0.05, 0.14, shade(pk, 0.85));
  }));
  const neck = new THREE.Group(); neck.position.set(0, 0.95, 0.2);
  neck.add(mk((b) => {
    b.beam([0, 0, 0], [0, 0.34, 0.1], 0.04, pk, 4); b.beam([0, 0.34, 0.1], [0, 0.52, 0.02], 0.035, pk, 4);
    b.box(0, 0.46, 0.0, 0.08, 0.08, 0.12, pk); b.box(0, 0.44, 0.1, 0.045, 0.05, 0.1, 0xf6efe6); b.box(0, 0.41, 0.17, 0.04, 0.05, 0.06, 0x1c1c1c);
  }));
  g.add(neck);
  const ph = rng() * 10;
  return { group: g, anim(t) {
    const dip = now(t, 0.21, ph, 2.5, 0.9);
    neck.rotation.x = dip * 2.15 + Math.sin(t * 5 + ph) * 0.06 * dip; neck.rotation.y = (1 - dip) * Math.sin(t * 0.4 + ph) * 0.6;
  } };
}
