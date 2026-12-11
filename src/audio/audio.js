// Fiskespill – WebAudio sound engine.
// Ambience, music and a full set of one-shots are procedural: oscillators, noise buffers, filters, envelopes,
// a generated-impulse convolver reverb and a compressor + soft clipper on the master. On top of that come
// recorded-style clips, which take over as they load: every one-shot (assets/sfx), the ambience (assets/amb) and
// the music (assets/music).
//
//   voice -> per-sound gain -> bus (sfx | music | ambience) -> master -> compressor -> soft clip -> out
//                           -> wet send (mirrors bus volume) -> reverb ----^
//
// Public API: audio.init / setVolumes / setSoundSet / play / setAmbience / setMood / update / suspend / resume.

const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
const MAX_SOUNDS = 24;      // simultaneous one-shots before new ones are dropped
const MIN_GAP = 0.015;      // identical sounds closer than this (seconds) are merged

let ctx = null, injected = false;
let master, sfxBus, musBus, ambBus, sfxSend, musSend, ambSend, musFade, musDry, whiteBuf, brownBuf;
let A = null;               // ambience node graph
const waves = {};           // custom PeriodicWaves: soft, warm, choir
const vol = { master: 0.8, sfx: 0.9, music: 0.5, ambience: 0.7 };
const amb = { sea: 0, wind: 0, rain: 0, engine: 0, engineType: 0, harbor: 0, deep: 0, night: 0, work: 0, gust: 0 };
// work: how hard the boat is working in the sea (0..1, phase I) lifts the rough sea under her; gust: the wind's gusts
let ambDirty = true, ambTimer = 0;
const lastT = {};           // name -> last scheduled start time (rate limiting)
let active = [];            // end times of sounding one-shots
const ev = { gull: 4, bell: 14, clink: 2, creak: 7, ping: 5, buoy: 9 };   // random-event timers (s)

// ───────────────────────────── small helpers ─────────────────────────────
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const lerp = (r, k) => r[0] + (r[1] - r[0]) * k;
const step = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };   // smoothstep
const quiet = (p) => { if (p && p.catch) p.catch(() => {}); };
let warned = false;         // audio must never break the game loop: report the first failure once, then stay quiet
const fail = (e) => { if (!warned && typeof console !== 'undefined') { warned = true; console.warn('[audio]', e); } };
const G = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const BQ = (type, f, q = 0.7) => {
  const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b;
};
const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
const setWave = (osc, w) => { if (waves[w]) osc.setPeriodicWave(waves[w]); else osc.type = w; };

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noiseBuffer(sec, brown) {
  const sr = ctx.sampleRate, len = (sr * sec) | 0, X = 2048;
  const raw = new Float32Array(len + X);
  let last = 0, peak = 1e-6;
  for (let i = 0; i < raw.length; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; raw[i] = last; } else raw[i] = w;
    peak = Math.max(peak, Math.abs(raw[i]));
  }
  const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = raw[i] / peak;
  for (let i = 0; i < X; i++) d[i] = (raw[i] * (i / X) + raw[len + i] * (1 - i / X)) / peak;   // seamless loop
  return buf;
}

function impulse(sec) {     // warm, darkening exponential-ish tail
  const sr = ctx.sampleRate, len = (sr * sec) | 0, buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      lp += (Math.random() * 2 - 1 - lp) * (0.6 - 0.45 * x);
      d[i] = lp * Math.pow(1 - x, 2.8) * Math.min(1, i / 300);
    }
  }
  return buf;
}

function mkWave(h) {
  const re = new Float32Array(h.length + 1), im = new Float32Array(h.length + 1);
  h.forEach((a, i) => { im[i + 1] = a; });
  return ctx.createPeriodicWave(re, im);
}

// Schedule a parameter: a number holds, an array glides through its points over d.
function sweep(param, f, t, d, mul) {
  if (!Array.isArray(f)) { param.setValueAtTime(Math.max(1, f * mul), t); return; }
  param.setValueAtTime(Math.max(1, f[0] * mul), t);
  for (let i = 1; i < f.length; i++) {
    param.exponentialRampToValueAtTime(Math.max(1, f[i] * mul), t + (d * i) / (f.length - 1));
  }
}

// Click-free envelope. Without r: plucked (exponential decay over d). With r: attack / hold / release.
function env(p, t, d, v, a = 0.005, r) {
  a = Math.min(a, d * 0.5);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(v, t + a);
  if (r == null) {
    p.exponentialRampToValueAtTime(v * 0.001, t + d);
    p.linearRampToValueAtTime(0, t + d + 0.02);
  } else {
    r = Math.min(r, d - a);
    p.setValueAtTime(v, t + d - r);
    p.linearRampToValueAtTime(0, t + d);
  }
}

// Start/stop a source and tear its node chain down when it ends.
function finish(S, src, nodes, t, d, offset) {
  if (offset === undefined) src.start(t); else src.start(t, offset);
  src.stop(t + d + 0.03);
  S.n++;
  if (t + d > S.end) S.end = t + d;
  if (S.live) S.live.add(src);
  src.onended = () => {
    for (const n of nodes) { try { n.disconnect(); } catch (e) { /* already gone */ } }
    if (S.live) S.live.delete(src);
    if (--S.n <= 0 && S.done) S.done();
  };
}

// Oscillator voice. o: { f (Hz | [points]), w (wave), t, d, v, a, r, det, lp | bp (+q), vib:[Hz, frac], trem:[Hz, depth] }
function tone(S, o) {
  const d = o.d || 0.1, t = S.t + (o.t || 0), v = o.v == null ? 0.15 : o.v;
  if (!(v > 0)) return;
  const osc = ctx.createOscillator(), g = G(0), nodes = [osc, g], lfos = [];
  setWave(osc, o.w || 'sine');
  sweep(osc.frequency, o.f, t, d, S.p);
  if (o.det) osc.detune.value = o.det;
  let head = osc;
  if (o.lp || o.bp) {
    const f = BQ(o.bp ? 'bandpass' : 'lowpass', 1000, o.q || 0.7);
    sweep(f.frequency, o.bp || o.lp, t, d, S.p);
    head = chain(head, f); nodes.push(f);
  }
  const addLfo = (rate, depth, param) => {
    const l = ctx.createOscillator(), lg = G(depth);
    l.frequency.value = rate; chain(l, lg).connect(param);
    lfos.push(l); nodes.push(l, lg);
  };
  if (o.vib) addLfo(o.vib[0], (Array.isArray(o.f) ? o.f[0] : o.f) * S.p * o.vib[1], osc.frequency);
  if (o.trem) {
    const am = G(1 - o.trem[1] / 2);
    addLfo(o.trem[0], o.trem[1] / 2, am.gain);
    head = chain(head, am); nodes.push(am);
  }
  chain(head, g, S.out);
  env(g.gain, t, d, v, o.a, o.r);
  for (const l of lfos) { l.start(t); l.stop(t + d + 0.03); }
  finish(S, osc, nodes, t, d);
}

// Filtered noise voice. o: { f (cutoff | [points]), ft (filter type), q, brown, t, d, v, a, r }
function noise(S, o) {
  const d = o.d || 0.1, t = S.t + (o.t || 0), v = o.v == null ? 0.15 : o.v;
  if (!(v > 0)) return;
  const src = ctx.createBufferSource(), f = BQ(o.ft || 'lowpass', 1000, o.q || 0.7), g = G(0);
  src.buffer = o.brown ? brownBuf : whiteBuf; src.loop = true;
  sweep(f.frequency, o.f || 1000, t, d, S.p);
  chain(src, f, g, S.out);
  env(g.gain, t, d, v, o.a, o.r);
  finish(S, src, [src, f, g], t, d, Math.random() * (src.buffer.duration - 0.1));
}

// ───────────────────────────── sound building blocks ─────────────────────────────
function notes(S, arr, o) {       // sequence of midi notes; entries may be chords ([..]) or null rests
  const step = o.step || 0.1;
  arr.forEach((m, i) => {
    if (m == null) return;
    const d = (o.d || 0.15) * (i === arr.length - 1 ? o.last || 1 : 1);
    for (const x of [].concat(m)) {
      tone(S, { w: o.w || 'soft', f: mtof(x), t: (o.t || 0) + i * step, d, v: o.v || 0.12, a: o.a, r: o.r, lp: o.lp });
    }
  });
}
function bell(S, f, t, d, v) {
  tone(S, { f, t, d, v });
  tone(S, { f: f * 2, t, d: d * 0.6, v: v * 0.3 });
  tone(S, { f: f * 3.01, t, d: d * 0.3, v: v * 0.12 });
}
function sparkle(S, t, d, n, v = 0.025, lo = 84) {   // random high pentatonic twinkles (C major)
  const pent = [0, 2, 4, 7, 9];
  for (let i = 0; i < n; i++) {
    const m = lo + 12 * (rand(2) | 0) + pent[rand(5) | 0];
    tone(S, { f: mtof(m), t: t + rand(d), d: rand(0.15, 0.4), v: v * rand(0.5, 1) });
  }
}
function creak(S, t, d, v, f, res) {      // stick-slip: slow saw pulses exciting a resonance
  tone(S, { w: 'sawtooth', f: [f, f * rand(1.3, 1.9), f * rand(0.8, 1.2)], t, d, v,
    a: d * 0.2, r: d * 0.4, bp: [res, res * rand(1.1, 1.5)], q: 7 });
}
function thump(S, t, v, f = 90, d = 0.22) {
  tone(S, { f: [f, f * 0.5], t, d, v: v * 0.6 });
  noise(S, { brown: 1, f: [f * 4.5, f * 1.5], t, d: d * 1.2, v, a: 0.006 });
}
function splash(S, k) {
  tone(S, { f: [260 / k, 70], d: 0.14 * k, v: 0.14 });
  noise(S, { f: [3200, 500 / k], d: 0.3 * k, v: 0.2, a: 0.008 });
  noise(S, { ft: 'highpass', f: 2800, t: 0.04, d: 0.28 * k, v: 0.06, a: 0.05, r: 0.2 * k });
  if (k > 1.5) {
    noise(S, { brown: 1, f: 240, d: 0.5, v: 0.4, a: 0.01 });
    for (let i = 0; i < 6; i++) { const f = rand(700, 1400); tone(S, { f: [f, f * 1.6], t: rand(0.3, 0.9), d: 0.05, v: 0.03 }); }
  }
}

// ───────────────────────────── one-shot definitions ─────────────────────────────
const SFX = {};
const def = (name, v, wet, fn, x) => { SFX[name] = Object.assign({ v, wet, fn }, x); };
const PRIO = { prio: true };      // never dropped by the voice cap

// UI
def('click', 0.7, 0, (S) => { tone(S, { w: 'soft', f: [720, 540], d: 0.07, v: 0.16 }); noise(S, { ft: 'highpass', f: 3500, d: 0.02, v: 0.04 }); });
def('hover', 0.6, 0, (S) => tone(S, { f: 1320, d: 0.035, v: 0.045 }));
def('open', 0.7, 0.12, (S) => notes(S, [72, 79], { step: 0.06, d: 0.16 }));
def('close', 0.7, 0.12, (S) => notes(S, [79, 72], { step: 0.06, d: 0.16, v: 0.11 }));
def('buy', 0.85, 0.25, (S) => {
  noise(S, { ft: 'bandpass', f: 1800, q: 2, d: 0.04, v: 0.14 });            // drawer click
  tone(S, { w: 'soft', f: [180, 120], d: 0.06, v: 0.1 });
  bell(S, mtof(88), 0.05, 0.5, 0.11); bell(S, mtof(91), 0.12, 0.6, 0.1); bell(S, mtof(96), 0.19, 1.0, 0.12);
  sparkle(S, 0.2, 0.4, 4, 0.02);
});
def('coin', 0.75, 0.15, (S) => {
  tone(S, { w: 'soft', f: 988, d: 0.08, v: 0.12 });
  tone(S, { w: 'soft', f: 1319, t: 0.07, d: 0.32, v: 0.12 });
  tone(S, { f: 2637, t: 0.07, d: 0.2, v: 0.025 });
});
def('sell', 0.85, 0.25, (S) => {
  [76, 79, 84, 81, 86, 88, 91].forEach((m, i) => {
    const t = i * 0.065 + rand(0.012);
    tone(S, { w: 'soft', f: mtof(m), t, d: 0.2, v: 0.1 });
    tone(S, { f: mtof(m + 12), t, d: 0.12, v: 0.025 });
  });
  bell(S, mtof(96), 0.5, 1.0, 0.1); bell(S, mtof(88), 0.5, 0.8, 0.05);
});
def('error', 0.8, 0, (S) => { for (const [t, f] of [[0, 196], [0.13, 156]]) tone(S, { w: 'soft', f, t, d: 0.12, v: 0.17, r: 0.05, lp: 900 }); });
def('equip', 0.8, 0.1, (S) => {
  noise(S, { ft: 'bandpass', f: 2200, q: 3, d: 0.035, v: 0.14 });
  tone(S, { w: 'soft', f: [330, 660], d: 0.09, v: 0.12 });
  tone(S, { w: 'soft', f: 880, t: 0.08, d: 0.16, v: 0.11 });
});
def('quest', 0.65, 0.3, (S) => {
  notes(S, [[67, 60], [72, 64], [76, 67], [79, 72]], { step: 0.13, d: 0.2, v: 0.09 });
  notes(S, [[84, 79, 76]], { t: 0.56, d: 0.8, v: 0.09 });
  tone(S, { w: 'warm', f: mtof(48), t: 0.56, d: 0.7, v: 0.12, lp: 600 });
  sparkle(S, 0.6, 0.5, 5, 0.02);
}, PRIO);
def('levelup', 0.6, 0.35, (S) => {
  notes(S, [60, 64, 67, 72, 76, 79, 84], { step: 0.075, d: 0.2, v: 0.1 });
  notes(S, [[72, 76, 79, 84]], { t: 0.56, d: 0.95, v: 0.08 });
  bell(S, mtof(96), 0.56, 1.0, 0.07);
  tone(S, { w: 'warm', f: mtof(48), t: 0.56, d: 0.9, v: 0.12, lp: 600 });
  sparkle(S, 0.55, 0.7, 8);
}, PRIO);
def('unlock', 0.9, 0.5, (S) => {
  [60, 67, 74, 76, 83, 86].forEach((m, i) => tone(S, { w: 'warm', f: mtof(m), t: i * 0.12, d: 1.9 - i * 0.12,
    v: 0.05, a: 0.35, r: 0.8, lp: [700, 2400], det: i % 2 ? 6 : -6 }));       // rising Cmaj9
  noise(S, { ft: 'bandpass', f: [500, 3500], q: 1.5, d: 1.4, v: 0.05, a: 0.6, r: 0.6 });
  sparkle(S, 0.7, 0.9, 6, 0.02);
}, PRIO);

// Fishing
def('cast', 0.8, 0.05, (S) => {
  noise(S, { ft: 'bandpass', f: [500, 3200], q: 2.5, d: 0.3, v: 0.3, a: 0.12, r: 0.12 });
  tone(S, { f: [300, 900], d: 0.25, v: 0.03, a: 0.1, r: 0.1 });
});
def('plop', 0.8, 0.1, (S) => {
  tone(S, { f: [620, 180], d: 0.12, v: 0.2 });
  tone(S, { f: [300, 800], t: 0.07, d: 0.07, v: 0.07 });
  noise(S, { f: [2500, 600], d: 0.14, v: 0.06 });
});
def('nibble', 0.7, 0, (S) => tone(S, { f: [900, 1150], d: 0.05, v: 0.1 }));
def('bite', 0.7, 0.12, (S) => {
  for (const [t, m] of [[0, 81], [0.12, 86]]) {
    tone(S, { w: 'soft', f: mtof(m), t, d: 0.16, v: 0.2, r: 0.05 });
    tone(S, { f: mtof(m + 12), t, d: 0.12, v: 0.05 });
  }
}, PRIO);
def('hook', 0.9, 0.1, (S) => {
  noise(S, { ft: 'highpass', f: 2500, d: 0.03, v: 0.1 });
  tone(S, { w: 'soft', f: [520, 1040], d: 0.07, v: 0.15 });
  tone(S, { w: 'soft', f: 1319, t: 0.06, d: 0.18, v: 0.13 });
});
def('reel', 0.6, 0, (S) => { noise(S, { ft: 'bandpass', f: 2600, q: 4, d: 0.02, v: 0.25 }); tone(S, { w: 'soft', f: 1500, d: 0.015, v: 0.04 }); });
def('strain', 1.1, 0.05, (S) => creak(S, 0, rand(0.22, 0.34), 0.5, rand(60, 85), rand(1300, 1900)));
def('snap', 0.9, 0.1, (S) => {
  noise(S, { ft: 'highpass', f: 3000, d: 0.03, v: 0.16 });
  tone(S, { w: 'triangle', f: [1300, 180], d: 0.22, v: 0.2, vib: [38, 0.06] });
});
def('escape', 0.8, 0.15, (S) => {
  tone(S, { w: 'soft', f: [587, 392], d: 0.22, v: 0.12, r: 0.06 });
  tone(S, { w: 'soft', f: [440, 233], t: 0.2, d: 0.4, v: 0.12, r: 0.15, vib: [6, 0.01] });
});
def('splash', 0.9, 0.12, (S) => splash(S, 1));
def('bigsplash', 0.9, 0.2, (S) => splash(S, 2.2));
def('qte_ok', 0.8, 0.08, (S) => notes(S, [79, 84], { step: 0.05, d: 0.12, v: 0.13 }));
def('qte_fail', 0.8, 0, (S) => tone(S, { w: 'soft', f: [170, 120], d: 0.2, v: 0.2, r: 0.08, lp: 700 }));
def('winch', 0.7, 0, (S) => { noise(S, { ft: 'bandpass', f: 900, q: 2.5, d: 0.035, v: 0.25 }); tone(S, { w: 'soft', f: [150, 110], d: 0.04, v: 0.12 }); });
def('net', 0.65, 0.1, (S) => {
  thump(S, 0, 0.45, 110);
  noise(S, { ft: 'bandpass', f: [1200, 2800], q: 1.2, t: 0.1, d: 0.9, v: 0.09, a: 0.1, r: 0.6 });   // draining water
  for (let i = 0; i < 6; i++) { const f = rand(800, 1500); tone(S, { f: [f, f * 1.7], t: rand(0.2, 0.95), d: 0.05, v: 0.035 }); }
});

// Catch jingles (all in C so the 'newspecies' / 'record' tags layer cleanly)
def('catch0', 0.85, 0.1, (S) => notes(S, [72, 79], { step: 0.08, d: 0.14 }), PRIO);
def('catch1', 0.95, 0.15, (S) => notes(S, [72, 76, 79], { step: 0.09, d: 0.16, last: 2.2 }), PRIO);
def('catch2', 0.9, 0.3, (S) => {
  notes(S, [72, 76, 79, 84], { step: 0.09, d: 0.2, v: 0.11, last: 2.5 });
  [72, 76, 79, 84].forEach((m, i) => tone(S, { f: mtof(m + 12), t: i * 0.09, d: 0.25, v: 0.04 }));
  bell(S, mtof(96), 0.27, 0.8, 0.07);
  sparkle(S, 0.3, 0.5, 6);
}, PRIO);
def('catch3', 0.62, 0.35, (S) => {
  notes(S, [[67, 64], [72, 67], [76, 72], [79, 76]], { step: 0.11, d: 0.2, v: 0.09 });
  notes(S, [[84, 79, 76]], { t: 0.45, d: 0.22, v: 0.09 });
  notes(S, [[88, 84, 79]], { t: 0.61, d: 0.85, v: 0.09, a: 0.01, r: 0.4 });
  for (const m of [48, 55, 64]) tone(S, { w: 'warm', f: mtof(m), t: 0.45, d: 1.0, v: 0.07, a: 0.05, r: 0.5, lp: 900 });
  bell(S, mtof(100), 0.61, 0.9, 0.05);
  sparkle(S, 0.6, 0.7, 8);
}, PRIO);
def('catch4', 0.78, 0.4, (S) => {
  notes(S, [[67, 60], [67, 60], [67, 60]], { step: 0.09, d: 0.1, v: 0.09 });                    // pickup
  notes(S, [[72, 64], [76, 67], [79, 72]], { t: 0.3, step: 0.12, d: 0.18, v: 0.09 });
  notes(S, [[84, 79, 76], [86, 83, 79]], { t: 0.68, step: 0.16, d: 0.2, v: 0.085 });
  notes(S, [[88, 84, 79, 76]], { t: 1.0, d: 1.15, v: 0.08, a: 0.01, r: 0.6 });
  const pad = (ms, t, d) => ms.forEach((m) => tone(S, { w: 'warm', f: mtof(m), t, d, v: 0.06, a: 0.06, r: d * 0.4, lp: 1000 }));
  pad([41, 53, 57, 60], 0.3, 0.45); pad([43, 55, 59, 62], 0.68, 0.4); pad([36, 48, 55, 60, 64], 1.0, 1.2);
  [84, 88, 91, 96, 100].forEach((m, i) => bell(S, mtof(m), 1.0 + i * 0.07, 0.9, 0.05));
  for (const m of [91, 96]) tone(S, { f: mtof(m), t: 1.0, d: 1.2, v: 0.025, a: 0.3, r: 0.6, trem: [9, 0.9] });   // shimmer
  sparkle(S, 1.0, 1.1, 14, 0.03);
}, PRIO);
def('catch5', 0.92, 0.55, (S) => {
  const hit = (t) => { tone(S, { f: [64, 34], t, d: 1.5, v: 0.4, a: 0.01 }); noise(S, { brown: 1, f: [320, 60], t, d: 1.1, v: 0.35 }); };
  hit(0); hit(1.8);                                                                               // deep sub hits
  const chords = [[56, 60, 63, 68], [58, 62, 65, 70], [48, 60, 64, 67, 72, 76]];                  // Ab – Bb – C
  const at = [0, 0.95, 1.8], len = [1.2, 1.1, 1.7];
  chords.forEach((c, i) => c.forEach((m) => {                                                     // choir swell
    for (const det of [-8, 8]) tone(S, { w: 'choir', f: mtof(m), det, t: at[i], d: len[i], v: 0.03,
      a: i ? 0.25 : 0.5, r: i === 2 ? 1.0 : 0.35, vib: [5, 0.004], lp: [900, 2200, 1400] });
  }));
  [68, 72, 75, 80, 84, 70, 74, 77, 82, 86, 72, 76, 79, 84, 88, 91, 96].forEach((m, i) => {        // bell arpeggio
    bell(S, mtof(m + 12), 0.2 + i * 0.105 + (i > 9 ? 0.05 : 0), 1.0, 0.045 + i * 0.002);
  });
  for (const m of [91, 96, 100]) tone(S, { f: mtof(m), t: 1.8, d: 1.7, v: 0.02, a: 0.4, r: 1.0, trem: [8, 0.9] });
  sparkle(S, 1.8, 1.5, 16, 0.03);
}, PRIO);
def('newspecies', 0.8, 0.35, (S) => {
  [88, 91, 96, 100].forEach((m, i) => bell(S, mtof(m), i * 0.055, 0.5, 0.07));
  sparkle(S, 0.2, 0.4, 6);
}, PRIO);
def('record', 0.85, 0.3, (S) => {
  notes(S, [[79, 76], [79, 76], [84, 79]], { step: 0.085, d: 0.11, v: 0.09, last: 4 });
  bell(S, mtof(96), 0.17, 0.7, 0.06);
}, PRIO);

// Boat / world
def('thud', 0.7, 0.1, (S) => { thump(S, 0, 0.6, 85, 0.26); noise(S, { ft: 'highpass', f: 2000, t: 0.03, d: 0.25, v: 0.03, a: 0.06, r: 0.15 }); });
def('crunch', 0.8, 0.12, (S) => {
  thump(S, 0, 0.5, 105);
  for (let i = 0; i < 7; i++) noise(S, { ft: 'bandpass', f: rand(500, 2200), q: 2, t: rand(0.3), d: rand(0.03, 0.08), v: rand(0.12, 0.25) });
  creak(S, 0.08, 0.3, 0.4, 70, 1000);
});
def('creak', 1.1, 0.12, (S) => {
  creak(S, 0, rand(0.3, 0.6), 0.5, rand(38, 60), rand(600, 1100));
  if (rand() < 0.5) creak(S, rand(0.35, 0.6), rand(0.15, 0.3), 0.35, rand(50, 75), rand(700, 1200));
});
def('spray', 0.8, 0.1, (S) => {
  noise(S, { ft: 'highpass', f: [1800, 3500], d: rand(0.4, 0.6), v: 0.12, a: 0.1, r: 0.3 });
  noise(S, { ft: 'bandpass', f: [900, 1800], q: 0.8, d: 0.35, v: 0.09, a: 0.08, r: 0.2 });
});
def('horn', 0.55, 0.35, (S) => {
  for (const [f, v] of [[147, 0.2], [185, 0.13], [220.5, 0.1]]) tone(S, { w: 'warm', f, d: 1.5, v, a: 0.12, r: 0.35, lp: [500, 900, 600], vib: [4.5, 0.004] });
});
def('bell', 0.8, 0.45, (S) => {
  for (const [r, v, d] of [[0.5, 0.06, 2.8], [1, 0.14, 2.4], [1.19, 0.05, 1.6], [1.5, 0.04, 1.3], [2, 0.07, 1.6], [2.51, 0.03, 0.9], [3.01, 0.025, 0.6]]) {
    tone(S, { f: 523 * r, d, v, a: 0.003 });
  }
  noise(S, { ft: 'bandpass', f: 2500, q: 2, d: 0.03, v: 0.06 });
});
def('gull', 1.2, 0.3, (S) => {
  const n = 1 + (rand(4) | 0), base = rand(1250, 1800);
  let t = 0;
  for (let i = 0; i < n; i++) {
    const d = i === 0 ? rand(0.25, 0.42) : rand(0.12, 0.2), f = base * rand(0.95, 1.05) * (1 - i * 0.02);
    tone(S, { w: 'warm', f: [f * 0.72, f * 1.15, f, f * 0.78], t, d, v: 0.12, a: 0.025, r: d * 0.5, bp: f * 1.6, q: 1.5, vib: [22, 0.012] });
    t += d + rand(0.03, 0.1);
  }
}, { pan: 0.7 });
def('thunder', 1, 0.35, (S) => {
  const h = clamp(1 / S.p, 0.5, 2.2), d = 2.6 * h + 0.6;         // h: heaviness (low pitch = close)
  noise(S, { ft: 'bandpass', f: [2600 * h, 500 * h], q: 0.6, d: 0.2, v: 0.22 * h, a: 0.002 });   // crack
  noise(S, { brown: 1, f: [520, 70], d, v: 0.6, a: 0.03 });                                       // main roll
  for (let i = 0; i < 5; i++) noise(S, { brown: 1, f: rand(90, 260), t: rand(0.15, d * 0.65), d: rand(0.5, 1.3), v: rand(0.15, 0.35), a: 0.15, r: 0.4 });
  tone(S, { f: [58, 32], d: 1.3, v: 0.22 * h, a: 0.01 });
}, { pan: 0.5 });
def('harpoon', 0.85, 0.1, (S) => {
  tone(S, { f: [170, 50], d: 0.14, v: 0.3 });
  noise(S, { f: [1500, 300], d: 0.07, v: 0.3, a: 0.002 });
  noise(S, { ft: 'bandpass', f: [700, 2800, 900], q: 2, t: 0.03, d: 0.4, v: 0.2, a: 0.04, r: 0.25 });  // whoosh
  noise(S, { ft: 'highpass', f: 4000, d: 0.18, v: 0.05, a: 0.01 });                                    // air hiss
});
def('hit', 0.8, 0.1, (S) => {
  tone(S, { f: [130, 48], d: 0.18, v: 0.3 });
  noise(S, { ft: 'bandpass', f: [900, 300], q: 1, d: 0.1, v: 0.35 });
  noise(S, { f: [1800, 400], t: 0.03, d: 0.2, v: 0.08 });
});
def('roar', 0.85, 0.3, (S) => {
  tone(S, { w: 'sawtooth', f: [70, 48, 58, 40], d: 1.7, v: 0.3, a: 0.15, r: 0.6, lp: [300, 700, 250], trem: [27, 0.7] });
  tone(S, { w: 'sawtooth', f: [105, 73, 86, 61], d: 1.6, v: 0.12, a: 0.2, r: 0.6, lp: 500, trem: [19, 0.6] });
  noise(S, { ft: 'bandpass', f: [180, 420, 150], q: 1.2, d: 1.7, v: 0.3, a: 0.2, r: 0.7 });
  tone(S, { f: [45, 30], d: 1.8, v: 0.3, a: 0.1, r: 0.8 });
}, PRIO);
def('warning', 0.7, 0.05, (S) => {
  for (const t of [0, 0.26]) {
    tone(S, { w: 'soft', f: 233, t, d: 0.18, v: 0.2, r: 0.04, lp: 1200 });
    tone(S, { w: 'soft', f: 116.5, t, d: 0.18, v: 0.1, r: 0.04 });
  }
}, PRIO);
def('repair', 0.8, 0.1, (S) => {
  let t = 0;
  for (let i = 0; i < 3; i++) {
    noise(S, { ft: 'bandpass', f: rand(1500, 2100), q: 4, t, d: 0.04, v: 0.3 });
    tone(S, { f: [rand(230, 280), 150], t, d: 0.07, v: 0.15 });
    t += rand(0.15, 0.21);
  }
});
def('sink', 1, 0.2, (S) => {
  tone(S, { f: [280, 55], d: 1.7, v: 0.16, a: 0.05, r: 0.6, trem: [11, 0.8] });
  noise(S, { f: [900, 150], d: 1.6, v: 0.15, a: 0.1, r: 0.8 });
  for (let i = 0; i < 12; i++) { const t = rand(1.5), f = rand(350, 900) * (1 - t * 0.4); tone(S, { f: [f, f * 1.8], t, d: rand(0.05, 0.1), v: 0.07 }); }
});
def('step', 0.5, 0.03, (S) => { const k = rand(0.85, 1.15); noise(S, { f: 600 * k, d: 0.06, v: 0.18, a: 0.003 }); tone(S, { f: [120 * k, 70], d: 0.07, v: 0.14 }); });
def('dock', 0.9, 0.1, (S) => { thump(S, 0, 0.4, 95, 0.18); creak(S, 0.18, 0.45, 0.35, 45, 800); });

// Internal ambience events (fired from update())
def('_clink', 0.4, 0.3, (S) => {
  const f = rand(2200, 3800);
  tone(S, { f, d: 0.25, v: 0.05 }); tone(S, { f: f * 1.48, d: 0.12, v: 0.02 });
  if (rand() < 0.4) tone(S, { f: f * 1.01, t: rand(0.08, 0.15), d: 0.2, v: 0.03 });
}, { pan: 0.8 });
def('_ping', 0.6, 0.8, (S) => { tone(S, { f: [1180, 1160], d: 1.6, v: 0.06, a: 0.01 }); tone(S, { f: 2360, d: 0.4, v: 0.008 }); }, { pan: 0.5 });
def('_buoy', 0.5, 0.6, (S) => { const f = rand(300, 340); tone(S, { f, d: 2.2, v: 0.08 }); tone(S, { f: f * 2.4, d: 1.0, v: 0.025 }); tone(S, { f: f * 3.9, d: 0.5, v: 0.012 }); }, { pan: 0.6 });

// ───────────────────────────── recorded one-shots ─────────────────────────────
// assets/sfx/<name>.mp3 holds a recorded-style take of every one-shot above (made with Higgsfield's sound-effect
// model, then trimmed and levelled). Once a file has loaded it replaces the synth voice of the same name; until
// then, or with the "Synth" sound set chosen, the synth plays. Each number is the playback gain that puts the
// take at the loudness of the synth voice it replaces.
const REC = {
  click: 0.55, hover: 0.1, open: 0.18, close: 0.17, buy: 0.42, coin: 0.32, sell: 0.3, error: 0.24, equip: 0.14,
  quest: 0.12, levelup: 0.24, unlock: 0.24, cast: 0.14, plop: 0.3, nibble: 0.09, bite: 0.34, hook: 0.22, reel: 0.06,
  strain: 0.15, snap: 0.54, escape: 0.61, splash: 0.22, bigsplash: 0.25, qte_ok: 0.12, qte_fail: 0.62, winch: 0.11, net: 0.17,
  catch0: 0.32, catch1: 0.13, catch2: 0.35, catch3: 0.36, catch4: 0.48, catch5: 0.82, newspecies: 0.1, record: 0.15, thud: 0.42,
  crunch: 0.22, creak: 0.07, spray: 0.16, horn: 0.31, bell: 0.3, gull: 0.23, thunder: 0.47, harpoon: 0.24, hit: 0.2,
  roar: 0.61, warning: 0.4, repair: 0.13, sink: 0.24, step: 0.06, dock: 0.24, _clink: 0.08, _ping: 0.06, _buoy: 0.17,
};
const bank = {};            // name -> AudioBuffer
let recOn = true, recAsked = null;
// Recorded ambience beds: seamless loops in assets/amb for the sea (calm lapping, open-sea swell, rough water), rain,
// wind (soft, strong), the three engines, the night insects and the deep. They take over from the synthesised
// ambience once all have loaded. Each file carries a little of the loop repeated at both ends, so the loop points
// sit inside the audio whatever a decoder trims off. Per bed: the loop length in seconds, and how many copies play.
// Two copies run at two speeds and are panned apart, so the water never lines up with itself and the loop is not
// heard as one; an engine is a single copy whose speed follows the throttle.
const BEDS = {
  sea_calm: [7.9, 2], sea_open: [7.9, 2], sea_rough: [7.9, 2], rain: [7.9, 2], wind_soft: [7.9, 2], wind_strong: [7.9, 2],
  eng1: [4.8, 1], eng2: [4.4, 1], eng3: [7.9, 1], night: [7.9, 2], deep: [7.9, 2],
};
const beds = {};            // name -> AudioBuffer
function startBeds() {
  if (!ctx || !A) return;
  A.bed ??= {}; A.bedSrc ??= {};
  let added = false;
  for (const n in BEDS) {
    if (!beds[n] || A.bed[n]) continue;
    const g = G(0), [len, copies] = BEDS[n]; g.connect(ambBus); A.bed[n] = g; A.bedSrc[n] = [];
    for (const [rate, pan] of copies > 1 ? [[1, -0.55], [0.88, 0.55]] : [[1, 0]]) {
      const src = ctx.createBufferSource(), v = G(copies > 1 ? 0.7 : 1);
      src.buffer = beds[n]; src.loop = true; src.loopStart = 0.15; src.loopEnd = 0.15 + len;
      src.playbackRate.value = rate;
      let tail = chain(src, v);
      if (pan && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = pan; tail = chain(v, pn); }
      tail.connect(g);
      src.start(0, 0.15 + rand(len));
      A.bedSrc[n].push(src);
    }
    added = true;
  }
  if (added) ambDirty = true;
}
function fetchAudio(path) {       // assets/<path>.mp3 -> AudioBuffer. Assets are not in the versioned folder.
  if (!ctx || typeof fetch !== 'function' || typeof document === 'undefined') return Promise.reject(new Error('no audio files here'));
  const c = ctx, meta = document.querySelector('meta[name="build"]'), v = meta && meta.content ? '?v=' + meta.content : '';
  return fetch(new URL('assets/' + path + '.mp3' + v, document.baseURI))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('audio ' + r.status))))
    .then((b) => new Promise((ok, no) => { c.decodeAudioData(b, ok, no); }));
}
function loadBank() {
  if (recAsked) return recAsked;
  if (!ctx || typeof fetch !== 'function' || typeof document === 'undefined') return Promise.resolve();
  const jobs = [];                                                                               // the beds first: they are heard at once
  for (const n in BEDS) jobs.push(['amb/' + n, (buf) => { beds[n] = buf; startBeds(); }]);
  for (const n in REC) jobs.push(['sfx/' + n, (buf) => { bank[n] = buf; }]);
  let i = 0;
  const one = () => {
    if (i >= jobs.length) return Promise.resolve();
    const [path, keep] = jobs[i++];
    return fetchAudio(path).then(keep, () => { /* keep the synth voice for this one */ }).then(one);
  };
  return (recAsked = Promise.all([one(), one(), one()]));
}
function recorded(S, buf) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = S.p * rand(0.97, 1.03);      // a little variation keeps repeated ticks from sounding stamped
  src.connect(S.out);
  finish(S, src, [src], S.t, buf.duration / src.playbackRate.value);
}

function play(name, opts, bus, send) {
  if (!ctx) return;
  const d = Object.prototype.hasOwnProperty.call(SFX, name) ? SFX[name] : null;
  if (!d) return;
  const o = opts || {}, now = ctx.currentTime;
  const t = now + Math.max(0, num(o.delay, 0)) + 0.005;
  if (Math.abs(t - (lastT[name] === undefined ? -9 : lastT[name])) < MIN_GAP) return;   // rate limit
  let k = 0;
  for (let i = 0; i < active.length; i++) if (active[i] > now) active[k++] = active[i];
  active.length = k;
  if (k >= MAX_SOUNDS && !d.prio) return;                                              // voice cap
  lastT[name] = t;
  const buf = recOn ? bank[name] : undefined;        // recorded take if it has loaded, else the synth voice
  const out = G(clamp(num(o.volume, 1), 0, 2) * (buf ? REC[name] : d.v)), nodes = [out];
  let tail = out;
  if (d.pan && ctx.createStereoPanner) {
    const pn = ctx.createStereoPanner();
    pn.pan.value = rand(-d.pan, d.pan); tail = chain(out, pn); nodes.push(pn);
  }
  tail.connect(bus || sfxBus);
  if (d.wet > 0) { const w = G(d.wet); chain(tail, w, send || sfxSend); nodes.push(w); }
  const S = { t, p: clamp(num(o.pitch, 1), 0.25, 4), out, n: 0, end: t,
    done: () => { for (const n of nodes) n.disconnect(); } };
  if (buf) recorded(S, buf); else d.fn(S);
  if (S.n === 0) S.done(); else active.push(S.end);
}
const fire = (name, volume, pitch = 1) => play(name, { volume, pitch }, ambBus, ambSend);

// ───────────────────────────── ambience ─────────────────────────────
const ENG = [null,          // per engine type: firing rate (Hz), tone mix, filter range, chug noise, whine, level
  { f: [15, 44], saw: 0.5, sq: 0, lp: [380, 900], chug: 0.5, cf: 500, wh: 0, lvl: 0.17 },        // small outboard putter
  { f: [11, 27], saw: 0.5, sq: 0.35, lp: [170, 420], chug: 0.35, cf: 220, wh: 0, lvl: 0.17 },    // diesel thrum
  { f: [55, 105], saw: 0.3, sq: 0.08, lp: [300, 650], chug: 0.2, cf: 2600, wh: 0.06, lvl: 0.22 }, // turbine hum
];

function loopSrc(buf, rate) {
  const s = ctx.createBufferSource();
  s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
  s.start(0, Math.random() * (buf.duration - 0.1));
  return s;
}
function osc(type, f) { const o = ctx.createOscillator(); setWave(o, type); o.frequency.value = f; o.start(); return o; }

function buildAmbience() {
  const w1 = loopSrc(whiteBuf, 1), w2 = loopSrc(whiteBuf, 0.73), br = loopSrc(brownBuf, 1), br2 = loopSrc(brownBuf, 0.61);
  A = {};
  // sea: brown body + white wash, both breathing with two slow swell LFOs
  A.seaLP = BQ('lowpass', 400, 0.5); A.seaBody = G(0); A.washBP = BQ('bandpass', 1400, 0.5); A.wash = G(0);
  A.swell = G(0.6); A.sw1 = osc('sine', 0.1); A.sw2 = osc('sine', 0.16); A.washMod = G(400);
  chain(br, A.seaLP, A.seaBody, A.swell, ambBus); chain(w1, A.washBP, A.wash, A.swell);
  chain(A.sw1, G(0.3), A.swell.gain); chain(A.sw2, G(0.2), A.swell.gain); chain(A.sw1, A.washMod, A.washBP.frequency);
  // wind: band-passed body + narrow whistle, gusting
  A.windBP = BQ('bandpass', 400, 1.5); A.wind = G(0); A.whisBP = BQ('bandpass', 900, 12); A.whis = G(0);
  chain(w2, A.windBP, A.wind, ambBus); chain(w1, A.whisBP, A.whis, ambBus);
  A.g1 = osc('sine', 0.13); A.g2 = osc('sine', 0.29);
  const gust = G(0.5); A.g1.connect(gust); A.g2.connect(gust);
  A.gustA = G(0); A.gustW = G(0); A.gustF = G(0);
  chain(gust, A.gustA, A.wind.gain); chain(gust, A.gustW, A.whis.gain);
  chain(gust, A.gustF, A.windBP.frequency); A.gustF.connect(A.whisBP.frequency);
  // rain: hiss + patter (noise with random amplitude modulation)
  A.rainHP = BQ('highpass', 5000, 0.5); A.rainHiss = G(0); A.rainPat = G(0);
  const patAM = G(0.35);
  chain(w2, A.rainHP, A.rainHiss, ambBus); chain(w1, BQ('bandpass', 2400, 0.9), patAM, A.rainPat, ambBus);
  chain(br2, BQ('lowpass', 20), G(8), patAM.gain);
  // engine: low saw/square pulses through a low-pass + pulse-modulated chug noise + turbine whine
  A.eSaw = osc('sawtooth', 20); A.eSq = osc('square', 40); A.eWh = osc('sine', 700);
  A.eLP = BQ('lowpass', 300, 1.2); A.eSawG = G(0); A.eSqG = G(0); A.eWhG = G(0);
  A.eChugBP = BQ('bandpass', 300, 1); A.eChugG = G(0); A.eng = G(0);
  const chugAM = G(0.5);
  chain(A.eSaw, A.eSawG, A.eLP, A.eng, ambBus); chain(A.eSq, A.eSqG, A.eLP);
  chain(w2, A.eChugBP, chugAM, A.eChugG, A.eng); chain(A.eSaw, G(0.5), chugAM.gain);
  chain(A.eWh, A.eWhG, A.eng);
  // harbour: distant murmur
  A.harb = G(0);
  const murAM = G(0.5);
  chain(w1, BQ('bandpass', 520, 0.8), murAM, A.harb, ambBus); chain(br2, BQ('lowpass', 5), G(10), murAM.gain);
  // deep: eerie beating drone with a faint tritone
  A.deep = G(0);
  const dLP = BQ('lowpass', 260, 0.5), dTrem = G(0.75);
  for (const [f, v, w] of [[49, 0.5, 'sine'], [49.35, 0.5, 'sine'], [73.4, 0.25, 'sine'], [69.3, 0.1, 'sine'], [98.3, 0.1, 'warm']]) chain(osc(w, f), G(v), dLP);
  chain(dLP, dTrem, A.deep, ambBus); chain(A.deep, G(0.3), ambSend); chain(osc('sine', 0.06), G(0.25), dTrem.gain);
  // night: two soft cricket trills
  A.night = G(0); A.night.connect(ambBus);
  for (const [f, trill, rate] of [[4300, 31, 0.8], [3850, 27, 0.53]]) {
    const am = G(0.5), gate = G(0.5);
    chain(osc('sine', f), am, gate, A.night);
    chain(osc('square', trill), G(0.5), am.gain); chain(osc('sine', rate), G(0.5), gate.gain);
  }
}

function applyAmbience() {
  const now = ctx.currentTime, set = (p, v, tc = 0.3) => p.setTargetAtTime(v, now, tc);
  const s = amb.sea, w = amb.wind, r = amb.rain, h = amb.harbor;
  const B = recOn ? A.bed : null;
  const hasSea = !!(B?.sea_calm && B?.sea_open && B?.sea_rough), synSea = hasSea ? 0 : 1;
  const hasRain = !!B?.rain, synRain = hasRain ? 0 : 1;
  const hasWind = !!(B?.wind_soft && B?.wind_strong), synWind = hasWind ? 0 : 1;
  const hasDeep = !!B?.deep, synDeep = hasDeep ? 0 : 1;
  const hasNight = !!B?.night, synNight = hasNight ? 0 : 1;
  const et = Math.round(clamp(amb.engineType, 0, 3));
  const hasEng = !!(et > 0 && B?.['eng' + et]);
  set(A.seaBody.gain, synSea * 0.45 * Math.pow(s, 0.85)); set(A.seaLP.frequency, 250 + 1100 * s);
  set(A.wash.gain, synSea * (0.09 * Math.pow(s, 0.85) + 0.08 * s * s)); set(A.washBP.frequency, 900 + 1300 * s); set(A.washMod.gain, 250 + 500 * s);
  if (A.bed) {
    // the game keeps the sea at 0.25 or more: 0.25 is flat calm at the quay, 1 a storm
    const t = clamp((s - 0.25) / 0.75, 0, 1), on = (hasSea ? 1 : 0) * clamp(s / 0.25, 0, 1);
    if (A.bed.sea_calm) set(A.bed.sea_calm.gain, on * 0.32 * (1 - step(0.1, 0.5, t)), 0.8);
    if (A.bed.sea_open) set(A.bed.sea_open.gain, on * 0.7 * step(0.05, 0.4, t) * (1 - 0.6 * step(0.6, 1, t)), 0.8);
    if (A.bed.sea_rough) set(A.bed.sea_rough.gain, on * clamp(step(0.45, 1, t) + amb.work * 0.45 * step(0.15, 0.6, t), 0, 1.15), 0.5);
    if (A.bed.rain) set(A.bed.rain.gain, (hasRain ? 1 : 0) * 0.8 * r, 0.6);
    if (A.bed.wind_soft) set(A.bed.wind_soft.gain, (hasWind ? 1 : 0) * 0.45 * step(0.1, 0.6, w) * (1 - 0.7 * step(0.6, 1, w)), 0.8);
    if (A.bed.wind_strong) set(A.bed.wind_strong.gain, (hasWind ? 1 : 0) * 0.9 * step(0.45, 1, w) * (0.75 + 0.4 * amb.gust), 0.5);
  }
  set(A.sw1.frequency, 0.09 + 0.08 * s); set(A.sw2.frequency, 0.14 + 0.12 * s);
  const wl = synWind * 0.2 * Math.pow(w, 0.85), hl = synWind * 0.5 * Math.pow(w, 2.5);
  set(A.wind.gain, wl); set(A.gustA.gain, wl * (0.3 + 0.4 * w)); set(A.windBP.frequency, 280 + 700 * w); set(A.windBP.Q, 1.2 + 2.5 * w);
  set(A.whis.gain, hl); set(A.gustW.gain, hl * 0.8); set(A.whisBP.frequency, 700 + 1500 * w); set(A.gustF.gain, 60 + 320 * w);
  set(A.g1.frequency, 0.1 + 0.2 * w); set(A.g2.frequency, 0.23 + 0.5 * w);
  set(A.rainHiss.gain, synRain * 0.08 * r); set(A.rainPat.gain, synRain * 0.2 * r); set(A.rainHP.frequency, 6000 - 2500 * r);
  const e = ENG[et], thr = amb.engine;
  if (!e || hasEng) set(A.eng.gain, 0);
  else {
    const f = lerp(e.f, thr);
    set(A.eSaw.frequency, f, 0.15); set(A.eSq.frequency, f * 2, 0.15); set(A.eLP.frequency, lerp(e.lp, thr));
    set(A.eSawG.gain, e.saw); set(A.eSqG.gain, e.sq); set(A.eChugG.gain, e.chug); set(A.eChugBP.frequency, e.cf * (1 + 0.5 * thr));
    set(A.eWhG.gain, e.wh * (0.3 + 0.7 * thr)); set(A.eWh.frequency, 500 + 800 * thr);
    set(A.eng.gain, e.lvl * (0.2 + 0.8 * thr));
  }
  set(A.harb.gain, (hasSea ? 0 : 1) * 0.12 * h); set(A.deep.gain, synDeep * 0.13 * amb.deep);
  set(A.night.gain, synNight * 0.012 * amb.night * Math.min(1, h * 2.5), 0.8);
  if (A.bed) {
    for (let i = 1; i <= 3; i++) {
      const k = 'eng' + i;
      if (!A.bed[k]) continue;
      const on = recOn && i === et ? 1 : 0;
      set(A.bed[k].gain, on * 0.5 * (0.2 + 0.8 * thr), 0.2);
      if (on) set(A.bedSrc[k][0].playbackRate, 0.8 + 0.5 * thr, 0.25);          // revs with the throttle
    }
    if (A.bed.deep) set(A.bed.deep.gain, (hasDeep ? 1 : 0) * 0.7 * amb.deep, 0.8);
    if (A.bed.night) set(A.bed.night.gain, (hasNight ? 1 : 0) * 0.07 * amb.night * Math.min(1, h * 2.5), 0.8);
  }
}

function ambienceEvents(dt) {
  const h = amb.harbor, day = 1 - amb.night;
  for (const k in ev) ev[k] -= dt;
  if (ev.gull <= 0) {
    if (h > 0.3 && day > 0.4) { fire('gull', 0.32 * day * (0.5 + 0.5 * h), rand(0.9, 1.12)); ev.gull = rand(3, 10); }
    else if (day > 0.5 && amb.sea > 0.03 && amb.deep < 0.4 && amb.rain < 0.5 && amb.wind < 0.7) { fire('gull', 0.12 * day, rand(0.85, 1)); ev.gull = rand(14, 34); }
    else ev.gull = 3;
  }
  if (ev.bell <= 0) { if (h > 0.3) fire('bell', 0.3 * h, rand() < 0.5 ? 1 : 0.891); ev.bell = rand(22, 50); }
  if (ev.clink <= 0) { if (h > 0.15) fire('_clink', h * (0.6 + amb.wind)); ev.clink = rand(1.2, 5) / (0.6 + amb.wind); }
  // (at sea the boat creaks for herself as she rolls, ship.js; this is the odd creak of moored boats and timbers)
  if (ev.creak <= 0) { if (amb.sea > 0.25 && h > 0.15 && h < 0.6) fire('creak', 0.12 + 0.15 * amb.sea, rand(0.8, 1.1)); ev.creak = rand(6, 16) / (0.5 + amb.sea); }
  if (ev.ping <= 0) { if (amb.deep > 0.3) fire('_ping', amb.deep, rand() < 0.3 ? 0.75 : 1); ev.ping = rand(7, 16); }
  if (ev.buoy <= 0) { if (amb.night > 0.3 && h > 0.1) fire('_buoy', amb.night * (0.4 + 0.6 * h)); ev.buoy = rand(9, 22); }
}

// ───────────────────────────── generative music ─────────────────────────────
const SC = { major: [0, 2, 4, 5, 7, 9, 11], pent: [0, 2, 4, 7, 9], lydian: [0, 2, 4, 6, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], locrian: [0, 1, 3, 5, 6, 8, 10] };
// Steps are 8th notes, 8 per bar. prog = scale-degree chord roots, cb = bars per chord,
// padDegs = chord tones as scale-degree offsets (default triad), bass = per-step pattern (1 root, 5 fifth,
// 8 octave), dens/long/tacet/span shape the lead melody.
const MOODS = {
  harbor: { seed: 16, bpm: 100, root: 60, sc: SC.major, prog: [0, 3, 4, 0, 5, 3, 4, 0], cb: 1, swing: 0.16,
    dens: 0.5, long: 0.2, tacet: 0.15, span: 9, lead: 'pluck', leadOct: 1, leadV: 0.09,
    padV: 0.021, padLo: 53, padLP: 1500, padA: 0.25, bass: [1, 0, 0, 8, 5, 0, 8, 0], bassV: 0.12, bassLo: 43, bassLen: 1.5, perc: 'shaker' },
  calm: { seed: 7, bpm: 66, root: 62, sc: SC.pent, prog: [0, 3, 1, 3], cb: 2, dens: 0.24, long: 0.5, tacet: 0.3, span: 7,
    lead: 'pluck', leadOct: 1, leadV: 0.06, echo: 1, padV: 0.018, padLo: 54, padLP: 1100, padA: 1.4,
    bass: [1, 0, 0, 0, 0, 0, 0, 0], bassV: 0.09, bassLen: 6, bassA: 0.08 },
  open: { seed: 6, bpm: 84, root: 65, sc: SC.lydian, prog: [0, 1, 0, 5], cb: 2, dens: 0.32, long: 0.35, tacet: 0.25, span: 10,
    lead: 'pluck', leadOct: 1, leadV: 0.075, echo: 1, padV: 0.021, padDegs: [0, 2, 4, 6], padLo: 55, padLP: 1600, padA: 1.0,
    bass: [1, 0, 0, 0, 5, 0, 0, 1], bassV: 0.11, bassLen: 3 },
  storm: { seed: 7, bpm: 112, root: 57, sc: SC.minor, prog: [0, 5, 3, 4], cb: 2, dens: 0.26, long: 0.4, tacet: 0.35, span: 8,
    lead: 'pluck', leadOct: 0, leadV: 0.085, padV: 0.021, padLo: 52, padLP: 900, padA: 0.6,
    bass: [1, 1, 1, 1, 1, 1, 8, 1], bassV: 0.11, bassLen: 0.9, perc: 'thump' },
  ice: { seed: 12, bpm: 58, root: 64, sc: SC.lydian, prog: [0, 4, 1, 0], cb: 2, dens: 0.2, long: 0.6, tacet: 0.3, span: 11,
    lead: 'bell', leadOct: 1, leadV: 0.056, echo: 1, padV: 0.017, padW: 'sine', padLo: 69, padLP: 3000, padA: 1.6,
    bass: [0, 0, 0, 0, 0, 0, 0, 0], bassV: 0 },
  deep: { seed: 7, bpm: 52, root: 50, sc: SC.phrygian, prog: [0, 1, 0, 6], cb: 2, dens: 0.12, long: 0.7, tacet: 0.4, span: 7,
    lead: 'sine', leadOct: 1, leadV: 0.045, echo: 1, padV: 0.015, padDegs: [0, 2, 4, 8], padLo: 48, padLP: 700, padA: 2.0,
    bass: [1, 0, 0, 0, 0, 0, 0, 0], bassV: 0.085, bassLo: 38, bassLen: 7, bassA: 0.5 },
  abyss: { seed: 19, bpm: 42, root: 45, sc: SC.locrian, prog: [0, 0, 4, 0], cb: 2, dens: 0.07, long: 0.8, tacet: 0.5, span: 6,
    lead: 'sine', leadOct: 1, leadV: 0.04, echo: 1, padV: 0.02, padDegs: [0, 4], padLo: 45, padLP: 480, padA: 2.5,
    bass: [1, 0, 0, 0, 0, 0, 0, 0], bassV: 0.095, bassLo: 33, bassLen: 7, bassA: 0.8 },
};
const MUS = { t: 0, p: 1, out: null, n: 0, end: 0, live: new Set() };   // persistent "sound" the music voices play into
const mus = { cur: null, next: null, fade: 0, step: 0, tNext: 0, phrase: 0, theme: null, alt: null, motif: null,
  tacet: false, rng: Math.random, visits: {}, session: (Date.now() & 0xffff) | 1 };

// Recorded music: one track per mood in assets/music, fetched when its mood first comes up; the number is its
// playback gain. A track plays through, the sea has a quiet spell to itself, and the track comes round again.
// Until a track has arrived, and for good if it cannot be fetched, the mood is silent or generated as before.
const TRACKS = { harbor: 0.34, calm: 0.35, open: 0.28, storm: 0.3, ice: 0.6, deep: 0.34, abyss: 0.34 };
const tracks = {};          // mood -> AudioBuffer, or a Promise while it loads, or null if it cannot be had
const trk = { src: null, g: null, end: 0, at: 0 };   // the playing track, when it ends, when the next play is due
function loadTrack(name) {
  const have = tracks[name];
  if (have !== undefined) return Promise.resolve(have);
  return (tracks[name] = fetchAudio('music/' + name).then((buf) => {
    for (const k in tracks) if (k !== name && k !== mus.cur && k !== mus.next && tracks[k] && tracks[k].duration) delete tracks[k];   // a decoded track is big
    return (tracks[name] = buf);
  }, () => (tracks[name] = null)));
}
function stopTrack(now) {
  if (!trk.src) return;
  const src = trk.src, g = trk.g;
  trk.src = trk.g = null;
  g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.08);
  try { src.stop(now + 0.6); } catch (e) { /* already stopped */ }
}
function tickTrack(name, now) {  // true while recorded music stands in for the generated mood
  if (!recOn || !TRACKS[name]) { stopTrack(now); return false; }
  const buf = tracks[name];
  if (buf === undefined) quiet(loadTrack(name));
  if (buf === null) return false;
  if (!buf || !buf.duration) return true;                                 // on its way
  if (trk.src && now >= trk.end) { trk.src = trk.g = null; trk.at = now + rand(8, 20); }
  if (!trk.src && now >= trk.at) {
    const src = ctx.createBufferSource(), g = G(TRACKS[name]);
    const from = mus.visits[name] > 1 && !trk.at ? rand(buf.duration * 0.5) : 0, len = buf.duration - from;
    src.buffer = buf; chain(src, g, musDry);
    g.gain.setValueAtTime(TRACKS[name], now + len - 2.5); g.gain.linearRampToValueAtTime(0, now + len - 0.05);
    src.start(now, from);
    trk.src = src; trk.g = g; trk.end = now + len;
  }
  return true;
}

function genMotif(m, r) {        // 16 steps of { deg, len } or null; a random walk over scale degrees
  const out = new Array(16).fill(null);
  let deg = 2 + ((r() * 5) | 0);
  for (let i = 0; i < 16; i++) {
    if (r() >= m.dens * (i % 4 === 0 ? 1.6 : i % 2 === 0 ? 1 : 0.5)) continue;
    deg = clamp(deg + [-2, -1, -1, 1, 1, 2, 0, r() < 0.5 ? 3 : -3][(r() * 8) | 0], 0, m.span);
    out[i] = { deg, len: r() < m.long ? 3 : 1.4 };
  }
  if (!out.some(Boolean)) out[0] = { deg: 4, len: 3 };
  return out;
}
function mutate(src, m, r) {     // small variation: nudge, drop or add a few notes
  const out = src.slice();
  for (let k = 0; k < 3; k++) {
    const i = (r() * 16) | 0, e = out[i];
    if (e) out[i] = r() < 0.3 ? null : { deg: clamp(e.deg + (r() < 0.5 ? 1 : -1), 0, m.span), len: e.len };
    else if (r() < m.dens + 0.2) out[i] = { deg: 1 + ((r() * (m.span - 1)) | 0), len: 1.4 };
  }
  if (!out.some(Boolean)) out[0] = { deg: 4, len: 3 };
  return out;
}
function startMood(name) {
  const m = MOODS[name];
  mus.visits[name] = (mus.visits[name] || 0) + 1;
  mus.theme = genMotif(m, mulberry32(m.seed * 7919));            // the mood's recognisable theme
  mus.rng = mulberry32(m.seed * 7919 + mus.visits[name] * 104729 + mus.session);   // ...then it wanders
  mus.alt = mus.theme; mus.step = 0; mus.phrase = 0; mus.tNext = ctx.currentTime + 0.1;
}
function nextPhrase(m) {         // 2-bar phrases in an A A' B A/B' form; the theme itself drifts slowly
  const k = mus.phrase++, r = mus.rng, form = k % 4;
  if (k && k % 8 === 0) mus.theme = mutate(mus.theme, m, r);
  if (form === 0) mus.motif = mus.theme;
  else if (form === 1) mus.motif = mutate(mus.theme, m, r);
  else if (form === 2) mus.motif = mus.alt = genMotif(m, r);
  else mus.motif = r() < 0.5 ? mus.theme : mutate(mus.alt, m, r);
  mus.tacet = k > 0 && r() < m.tacet;
}
function leadNote(m, f, t, d, v) {
  if (m.lead === 'bell') { tone(MUS, { f, t, d: 2.4, v }); tone(MUS, { f: f * 2, t, d: 1.0, v: v * 0.25 }); tone(MUS, { f: f * 3.01, t, d: 0.5, v: v * 0.1 }); }
  else if (m.lead === 'sine') tone(MUS, { f, t, d: d * 2.2, v, a: 0.12, r: d * 1.2, vib: [4.5, 0.004] });
  else { tone(MUS, { w: 'soft', f, t, d: d * 1.3, v, a: 0.008, lp: [2800, 900] }); tone(MUS, { f: f * 2, t, d: d * 0.6, v: v * 0.15 }); }
}
function musicStep(m, n, t) {
  const sd = 30 / m.bpm, s = n & 7, bar = n >> 3, L = m.sc.length, r = mus.rng;
  const ch = m.prog[((bar / m.cb) | 0) % m.prog.length];
  const midi = (deg, lo) => {       // scale degree -> midi, optionally folded into the octave starting at lo
    let x = m.root + 12 * Math.floor(deg / L) + m.sc[((deg % L) + L) % L];
    if (lo != null) { while (x < lo) x += 12; while (x >= lo + 12) x -= 12; }
    return x;
  };
  if ((n & 15) === 0) nextPhrase(m);
  if (s & 1) t += (m.swing || 0) * sd;
  if (s === 0 && bar % m.cb === 0) {                                   // pad chord
    const d = m.cb * 8 * sd + 0.6;
    (m.padDegs || [0, 2, 4]).forEach((dg, i) => {
      const f = mtof(midi(ch + dg, m.padLo));
      for (const det of [-6, 6]) tone(MUS, { w: m.padW || 'warm', f, det, t, d, v: m.padV * (i === 3 ? 0.6 : 1), a: m.padA, r: Math.min(1.8, d * 0.4), lp: m.padLP });
    });
  }
  const b = m.bass[s];
  if (b && m.bassV) {                                                  // bass
    const f = mtof(midi(ch + (b === 5 ? 4 : 0), m.bassLo || 36) + (b === 8 ? 12 : 0)), d = sd * m.bassLen;
    tone(MUS, { w: 'warm', f, t, d, v: m.bassV * (s === 0 ? 1 : 0.75), a: m.bassA || 0.012, r: m.bassA ? d * 0.4 : undefined, lp: m.bassA ? 420 : [520, 200] });
  }
  const e = mus.motif[n & 15];
  if (e && !mus.tacet) {                                               // lead (strong beats snap to chord tones)
    let deg = e.deg;
    if ((n & 3) === 0) { const k = (((deg - ch) % L) + L) % L; if (k % 2 || k > 4) deg += k === 6 ? 1 : -1; }
    const f = mtof(midi(deg + m.leadOct * L)), v = m.leadV * (0.8 + 0.3 * r()) * ((n & 3) === 0 ? 1 : 0.85);
    leadNote(m, f, t, e.len * sd, v);
    if (m.echo) leadNote(m, f, t + sd * 1.5, e.len * sd, v * 0.3);
  }
  if (m.perc === 'shaker' && (s & 1)) noise(MUS, { ft: 'highpass', f: 6000, t, d: 0.05, v: s === 3 || s === 7 ? 0.016 : 0.01, a: 0.008 });
  if (m.perc === 'thump' && (s === 0 || s === 3 || s === 4)) tone(MUS, { f: [75, 42], t, d: 0.28, v: s === 0 ? 0.14 : 0.08 });
}
function tickMusic(dt) {
  const now = ctx.currentTime, switching = mus.next !== mus.cur;
  const fade = clamp(mus.fade + (switching || !mus.cur ? -dt / 1.5 : dt / 3), 0, 1);  // crossfade via the music bus
  if (fade !== mus.fade) { mus.fade = fade; musFade.gain.setTargetAtTime(fade * fade, now, 0.06); musDry.gain.setTargetAtTime(fade * fade, now, 0.06); }
  if (switching && mus.fade <= 0) {
    for (const src of MUS.live) { try { src.stop(); } catch (e) { /* not started */ } }  // bus is silent: safe to cut
    stopTrack(now); trk.at = 0;
    mus.cur = mus.next;
    if (mus.cur) startMood(mus.cur);
  }
  const m = mus.cur && MOODS[mus.cur];
  if (!m) return;
  if (tickTrack(mus.cur, now)) { mus.tNext = now + 0.1; return; }
  if (mus.tNext < now) mus.tNext = now + 0.06;                          // resync after a stall / hidden tab
  while (mus.tNext < now + 0.3) { musicStep(m, mus.step++, mus.tNext); mus.tNext += 30 / m.bpm; }
}

// ───────────────────────────── graph + public API ─────────────────────────────
function build() {
  whiteBuf = noiseBuffer(2.5, false); brownBuf = noiseBuffer(4, true);
  waves.soft = mkWave([1, 0, 0.28, 0, 0.1, 0, 0.04]);                  // rounded square
  waves.warm = mkWave([1, 0.45, 0.22, 0.12, 0.06, 0.03]);              // mellow saw
  waves.choir = mkWave([1, 0.6, 0.35, 0.5, 0.2, 0.08, 0.05, 0.03]);    // vowel-ish
  master = G(vol.master);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 8; comp.attack.value = 0.004; comp.release.value = 0.22;
  const clip = ctx.createWaveShaper(), curve = new Float32Array(1025);   // linear to 0.6, then tanh knee: |out| < 0.9
  for (let i = 0; i < 1025; i++) {
    const x = i / 512 - 1, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= 0.6 ? a : 0.6 + 0.38 * Math.tanh((a - 0.6) / 0.38));
  }
  clip.curve = curve;
  chain(master, comp, clip, ctx.destination);
  const conv = ctx.createConvolver(), revIn = G(1);
  conv.buffer = impulse(2.4);
  chain(revIn, conv, G(0.7), master);
  sfxBus = G(vol.sfx); musBus = G(vol.music); ambBus = G(vol.ambience);
  sfxSend = G(vol.sfx); musSend = G(vol.music); ambSend = G(vol.ambience);
  for (const n of [sfxBus, musBus, ambBus]) n.connect(master);
  for (const n of [sfxSend, musSend, ambSend]) n.connect(revIn);
  musFade = G(0); musFade.connect(musBus); chain(musFade, G(0.4), musSend);
  musDry = G(0); musDry.connect(musBus);                               // recorded music: it brings its own room
  MUS.out = musFade;
  buildAmbience();
  applyAmbience();
}

export const audio = {
  // Call from a user gesture. Safe to repeat. (An existing BaseAudioContext may be passed in for offline rendering/tests.)
  init(context) {
    try {
      if (!ctx) {
        injected = !!(context && context.createGain);
        const c = injected ? context : AC ? new AC() : null;
        if (!c) return;
        ctx = c;
        try { build(); } catch (e) { ctx = null; throw e; }
        if (!injected) quiet(loadBank());
      }
      if (!injected && ctx.state !== 'running' && ctx.state !== 'closed') quiet(ctx.resume());
    } catch (e) { fail(e); }
  },
  setVolumes(v) {
    if (!v) return;
    for (const k in vol) if (typeof v[k] === 'number' && isFinite(v[k])) vol[k] = clamp(v[k], 0, 1);
    if (!ctx) return;
    const set = (n, x) => n.gain.setTargetAtTime(x, ctx.currentTime, 0.05);
    set(master, vol.master);
    set(sfxBus, vol.sfx); set(sfxSend, vol.sfx);
    set(musBus, vol.music); set(musSend, vol.music);
    set(ambBus, vol.ambience); set(ambSend, vol.ambience);
  },
  // 'recorded' (default): the takes in assets/sfx. 'synth': the original synthesised voices.
  setSoundSet(name) { recOn = name !== 'synth'; ambDirty = true; },
  loadSamples() { try { return loadBank(); } catch (e) { fail(e); return Promise.resolve(); } },
  loadMusic(name) { try { return TRACKS[name] ? loadTrack(name) : Promise.resolve(null); } catch (e) { fail(e); return Promise.resolve(null); } },
  play(name, opts) { try { play(name, opts); } catch (e) { fail(e); } },
  setAmbience(p) {
    if (!p) return;
    for (const k in amb) {
      if (typeof p[k] !== 'number' || !isFinite(p[k])) continue;
      const v = clamp(p[k], 0, k === 'engineType' ? 3 : 1);
      if (Math.abs(v - amb[k]) > 0.002) { amb[k] = v; ambDirty = true; }
    }
  },
  setMood(name) {
    if (name === 'none' || name == null) mus.next = null;
    else if (Object.prototype.hasOwnProperty.call(MOODS, name)) mus.next = name;
  },
  update(dt) {
    if (!ctx || ctx.state === 'closed') return;
    dt = clamp(num(dt, 0.016), 0, 0.25);
    try {
      ambTimer -= dt;
      if (ambDirty && ambTimer <= 0) { applyAmbience(); ambDirty = false; ambTimer = 0.05; }
      ambienceEvents(dt);
      tickMusic(dt);
    } catch (e) { fail(e); }
  },
  suspend() { try { if (ctx && !injected && ctx.state === 'running') quiet(ctx.suspend()); } catch (e) { fail(e); } },
  resume() { try { if (ctx && !injected && ctx.state !== 'running' && ctx.state !== 'closed') quiet(ctx.resume()); } catch (e) { fail(e); } },
};
