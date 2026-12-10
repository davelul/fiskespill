// The sea: a mesh moved by Gerstner waves that all run with the wind, so crests
// pinch, rise and roll across the screen. The look the owner chose (December 2026,
// uStyle 5, "mellomting"): the crisp lit and shaded bands of the original look over
// broad brighter and darker fields, slow sun glints that swell and fade in place, and
// scattered whitecaps fixed in the sea that grow and shrink slowly, so that you can
// see yourself move over it without anything flickering. One wave model is
// evaluated three times: on the GPU to shape the mesh, on the GPU again per pixel to
// light it, and in JS (Sea.height / Sea.sample / Sea.drift) so that boats, buoys,
// foam and fish ride the swell the player sees. ?water=0|1|3 and ?tune=glitter,
// whitecaps,deep blue,ripples (default 0.5,0.5,0,0) bring back the trials.

import * as THREE from 'three';
import { TAU, clamp, lerp, angDiff } from '../util.js';
import { WORLD_U, NOISE_GLSL, LAMP_GLSL } from './materials.js';

const NW = 6; // wave components
const NP = 4; // travelling wave packets ("rogue" breakers)
const NI = 8; // nearby land circles for shallows / shore foam
const NH = 6; // hulls that part the water
const NQ = 8; // straight quay walls / piers the water laps against

// Tuning in one place. The weather drives Sea.amp (the sea state, in metres); these scale what comes of it.
export const WATER = {
  waveAmplitude: 1,       // height of every wave (1 = as designed)
  waveFrequency: 1,       // above 1 packs the waves closer together
  waveSpeed: 0.72,        // 1 = the true deep-water speed for each wavelength
  calmWaves: 1,           // the swell that is there even in flat calm
  crestSharpness: 0.62,   // 0 = round sine waves, towards 1 = crests pinched thin over wide troughs
  buoyancyStiffness: 36,  // how hard a hull is pushed back to its water line
  buoyancyDamping: 6.5,   // how quickly its bobbing settles: lower is livelier, higher is heavier
  sway: 1,                // how much a hull is carried to and fro by each passing wave (1 = as the water moves)
  rideHigh: 0.15,         // 0 = a hull sits at the mean of the water under it, 1 = on the highest of it
};

// The sea is a sum of travelling waves, longest first, all running within a few degrees of the wind so that a
// crest can be followed by eye as it rolls in and passes under the boat. Lengths share no common measure, so the
// pattern does not come round again. Each has a share of the sea state's amplitude and an amplitude of its own
// that it keeps in any weather: even a calm sea rolls. The 14 m and 9 m waves are the ridges the eye follows.
const WAVE_DEFS = [   // wavelength (m), share of the sea state, amplitude it always has (m), heading off the wind (rad)
  { len: 37.3, share: 0.26, floor: 0.09, off: 0.0 },
  { len: 22.7, share: 0.26, floor: 0.075, off: 0.19 },
  { len: 13.9, share: 0.25, floor: 0.07, off: -0.16 },
  { len: 8.9, share: 0.14, floor: 0.035, off: 0.31 },
  { len: 5.9, share: 0.06, floor: 0.014, off: -0.27 },
  { len: 4.1, share: 0.03, floor: 0.006, off: 0.44 },
];
// Two slow fields, the same here and in the shader, keep the sea from looking ruled: one bends the crest lines,
// one makes the waves run higher in some patches than in others.
const WARP = 2.4;
const warpX = (x, z) => x + WARP * (Math.sin(z * 0.047 + 1.3) + 0.6 * Math.sin(x * 0.031 - z * 0.019 + 4.1));
const warpZ = (x, z) => z + WARP * (Math.sin(x * 0.041 + 2.7) + 0.6 * Math.sin(z * 0.029 + x * 0.023 + 0.6));
const GAIN = 0.25;
const swellGain = (x, z, t) => 1 + GAIN * Math.sin(x * 0.021 + z * 0.013 + t * 0.07) * Math.sin(-x * 0.011 + z * 0.017 + 1.7);

// The wave model in GLSL.
const WAVES_GLSL = /* glsl */ `
uniform vec4 uWaveA[${NW}]; // dir.x, dir.z, k, phase
uniform vec4 uWaveB[${NW}]; // amp, _, _, _
uniform vec4 uPk[${NP}];    // x, z, dir.x, dir.z
uniform vec4 uPkB[${NP}];   // amp, width, halfLen, _
uniform float uPinch;
uniform float uTime;
// Where the water that rests at p0 is now (Gerstner: it circles as each wave passes). tx and tz are how that
// point moves when p0 moves a metre along x or z: their cross product is the normal, and where they close
// up the water is being pinched into a crest. pk is how near the crest of a breaker this is (0..1).
vec3 seaPoint(vec2 p0, out vec3 tx, out vec3 tz, out float pk) {
  vec2 q = p0 + ${WARP.toFixed(1)} * vec2(sin(p0.y * 0.047 + 1.3) + 0.6 * sin(p0.x * 0.031 - p0.y * 0.019 + 4.1),
                         sin(p0.x * 0.041 + 2.7) + 0.6 * sin(p0.y * 0.029 + p0.x * 0.023 + 0.6));
  float m = 1.0 + ${GAIN.toFixed(2)} * sin(p0.x * 0.021 + p0.y * 0.013 + uTime * 0.07) * sin(-p0.x * 0.011 + p0.y * 0.017 + 1.7);
  float y = 0.0; vec2 d = vec2(0.0); vec2 g = vec2(0.0); vec3 f = vec3(0.0); pk = 0.0;
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uWaveA[i];
    float A = uWaveB[i].x * m;
    float ph = dot(a.xy, q) * a.z + a.w;
    float s = sin(ph), c = cos(ph), ak = A * a.z;
    y += A * s;
    d += a.xy * (A * c);
    g += a.xy * (ak * c);
    f += vec3(a.x * a.x, a.x * a.y, a.y * a.y) * (ak * s);
  }
  for (int i = 0; i < ${NP}; i++) {
    vec4 a = uPk[i]; vec4 b = uPkB[i];
    vec2 r = p0 - a.xy;
    float s = dot(r, a.zw);
    float l = dot(r, vec2(-a.w, a.z));
    float e = exp(-s * s / (b.y * b.y)) * (1.0 - smoothstep(b.z * 0.55, b.z, abs(l)));
    y += b.x * e;
    g += a.zw * (b.x * e * -2.0 * s / (b.y * b.y));
    pk = max(pk, e * step(0.3, b.x));
  }
  f *= uPinch;
  tx = vec3(1.0 - f.x, g.x, -f.y);
  tz = vec3(-f.y, g.y, 1.0 - f.z);
  return vec3(p0.x + d.x * uPinch, y, p0.y + d.y * uPinch);
}
`;

const VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
uniform vec4 uHull[${NH}];
uniform vec4 uHullB[${NH}];
${WAVES_GLSL}
varying vec3 vWorld;
varying vec2 vP0;

void main() {
  vec2 p0 = (modelMatrix * vec4(position, 1.0)).xz;
  vec3 tx, tz; float pk;
  vec3 P = seaPoint(p0, tx, tz, pk);
  // Keep wave crests from clipping up through the floorboards of open hulls
  for (int i = 0; i < ${NH}; i++) {
    vec4 hb = uHullB[i];
    if (hb.w <= 0.0) continue;
    vec4 ha = uHull[i];
    vec2 q = P.xz - ha.xy;
    float lz = dot(q, ha.zw);
    float lx = dot(q, vec2(ha.w, -ha.z));
    float nz = lz / max(hb.x, 0.2);
    if (abs(nz) < 1.05 && abs(lx) < hb.y * 1.15) {
      float wid = hb.y * (1.0 - 0.55 * smoothstep(0.1, 1.0, nz) - 0.12 * smoothstep(0.3, 1.0, -nz));
      float inside = 1.0 - smoothstep(0.62, 0.90, length(vec2(lx / max(wid, 0.05), nz)));
      P.y -= inside * (1.35 + hb.y * 0.35) * hb.w;
    }
  }
  vP0 = p0; vWorld = P;
  vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);
  vec4 worldPosition = vec4(P, 1.0);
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
uniform float uAmp;
uniform float uHrms;
uniform float uSteep;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uSkyCol;
uniform vec3 uViewDir;
uniform float uNight;
uniform vec2 uWind;
// Patterns that run with the wind (ripples, whitecaps, cloud shadows) are drawn in the wind's own frame:
// uWF.xy is the wind, uWF.zw an offset kept so that turning the wind turns them about the view, not about the
// world's origin far away (which made them race). uDrift is how far the wind has carried things so far.
uniform vec4 uWF;
uniform vec2 uDrift;
uniform float uRain;
uniform float uCloud;
uniform float uGlow;
uniform float uSparkle;
uniform float uIce;
uniform float uPix;
uniform vec4 uTune;        // trial knobs: x more glitter, y more whitecaps, z deeper blue, w stronger ripples
uniform float uStyle;      // 5 = the chosen look (crisp bands on bright fields, slow glitter and whitecaps). Trials kept for ?water=: 0 old bands, 1 open ocean, 2 bright glitter, 3 bands + whitecaps, 4 old bands + calm glitter
uniform vec4 uIsles[${NI}]; // x, z, radius, beach(0..1)
uniform vec4 uHull[${NH}];  // x, z, sin(heading), cos(heading)
uniform vec4 uHullB[${NH}]; // half length, half beam, speed, on
uniform sampler2D uWake;    // the wake map: r breaking crests, g churned water, b crest lift, a hollow
uniform vec3 uWakeC;        // its centre x, z and width in metres
uniform vec4 uQuay[${NQ}];  // straight walls / piers: centre x, z, half x, half z
uniform vec4 uCalm;         // x0, z0, x1, z1: sheltered box with no shore breakers (the harbour basin)
varying vec3 vWorld;
varying vec2 vP0;
${WAVES_GLSL}
${NOISE_GLSL}
${LAMP_GLSL}

float fbm(vec2 p) {
  return sN(p) * 0.6 + sN(p * 2.1 + 7.3) * 0.3 + sN(p * 4.3 + 1.7) * 0.1;
}
// Lacy foam: 1 where there is froth, with holes that drift.
float lace(vec2 p, float t) {
  float a = sN(p * 1.9 + vec2(t * 0.21, -t * 0.13));
  float b = sN(p * 4.3 - vec2(t * 0.17, t * 0.1) + 5.0);
  return step(0.44, a * 0.65 + b * 0.35);
}

// A hard edge at th, one pixel wide whatever the zoom: the bands of colour meet in a line, never in a blur.
float edge(float th, float v) { float w = max(fwidth(v), 1e-5) * 0.7; return smoothstep(th - w, th + w, v); }

// Patterns made of random cells (glitter, the bars of a lamp's reflection) must not be cut on the pixel grid
// itself: the pixel's size in metres changes on every frame of a zoom, and every cell would draw new dice each
// frame, which is the snow seen while zooming. Instead they use cells of fixed sizes in metres, in steps of two,
// and blend the two steps nearest the pixel size: zooming fades from one to the next and nothing jumps.
// x, y: the two cell sizes; z: how much of the larger one.
vec3 cellSteps(float want, float base) {
  float lv = log2(max(want, base) / base);
  float n = floor(lv);
  float a = base * exp2(n);
  return vec3(a, a * 2.0, smoothstep(0.3, 0.7, lv - n));   // mostly one size or the other: the blend stays short
}
float glitterAt(vec2 p, float cell, float fl, float storm, float sMid, float sLook2) {
  vec2 gc = floor(p / cell);
  float gate;
  if (sMid > 0.5) {   // each glint sits still and swells and fades over about a second
    float ph = sH(gc + 7.1);
    float pulse = sin(uTime * (1.6 + ph * 1.4) + ph * 40.0);
    gate = step(0.93 - 0.05 * uTune.x + 0.04 * storm, sH(gc)) * step(0.35, pulse);
  } else {
    gate = step(mix(0.94, 0.9, sLook2) - 0.07 * uTune.x + 0.12 * storm, sH(gc + floor(uTime * 6.0 + sH(gc) * 9.0)));
  }
  return edge(mix(2.4, 2.0, sLook2) - 0.4 * uTune.x + 1.2 * storm, fl + (sH(gc + 3.3) - 0.5) * 1.2) * gate;
}
// A lamp's reflection broken into short bright bars by the ripples, rows of height rowH (metres) across the view.
// Each bar drifts sideways and goes dark now and then, smoothly, never on a fixed tick.
vec3 lampRows(vec2 r, float rowH) {
  float rowId = floor(r.y / rowH);
  float wob = (sN(vec2(rowId * 3.7, uTime * 2.2)) - 0.5) * 1.6 * (0.7 + uAmp * 0.8);
  float broken = smoothstep(0.3, 0.42, sN(vec2(rowId * 2.3 + 3.0, uTime * 1.7 + rowId * 0.37)));
  vec2 rs = vec2(r.x, (rowId + 0.5) * rowH);
  vec3 rp = vec3((rs.x + rs.y) * 0.7071, 0.0, (rs.y - rs.x) * 0.7071);
  return lampStreak(rp, 0.34 + uAmp * 0.25, wob) * broken;
}

// Distance to the nearest edge of a web of drifting cells (0 on the lines).
float caust(vec2 q, float t) {
  vec2 ip = floor(q), fp = fract(q);
  float d1 = 9.0, d2 = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j));
    vec2 hh = vec2(sH(ip + o), sH(ip + o + 31.7));
    vec2 c = o + 0.5 + 0.36 * sin(t + 6.2831 * hh) - fp;
    float d = dot(c, c);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}

void main() {
  // Snap shading coordinates to the world-size of one screen pixel so that
  // patterns stay crisp instead of crawling.
  vec2 p = floor(vWorld.xz / uPix) * uPix;
  // screen-aligned coordinates: r.x runs right, r.y runs toward the camera
  vec2 r = vec2((p.x - p.y) * 0.7071, (p.x + p.y) * 0.7071);
  // World-anchored 4x4 dither (sin(38 deg) ≈ 0.6157) so dither bands stay glued to the sea while walking/sailing.
  float dth = bayer4(floor(vec2(r.x, r.y * 0.6157) / uPix));

  // --- the surface under this pixel, worked out exactly: height, lean, and how hard it is pinched ---
  vec3 tx, tz; float pkE;
  vec3 P = seaPoint(vP0, tx, tz, pkE);
  vec3 N = normalize(cross(tz, tx));
  float fold = 1.0 - (tx.x * tz.z - tx.z * tz.x);                    // 0 on open water, towards 1 where a crest is drawn thin
  float hS = P.y / max(uHrms, 0.02);                                 // height, in the sea's own measure: troughs -, crests +
  // The light that models the waves comes from the sun's side, turned part of the way to lie across the crests,
  // so every ridge has a lit slope and a shaded slope at any hour.
  vec2 L = normalize(normalize(uSunDir.xz + vec2(1e-4)) * 0.6 - uWind);
  float fS = clamp(dot(N.xz / max(N.y, 0.3), L) / max(uSteep, 0.003), -3.0, 3.0);   // lean to the light, in the sea's own measure

  // --- one calm colour; a shade brighter on the slope facing the light, a shade darker on the slope behind ---
  float lit = edge(0.6, fS), shade = 1.0 - edge(-0.6, fS);
  float toneQ = (1.0 - shade + lit) * 0.5;
  float storm = clamp((uAmp - 0.15) / 1.7, 0.0, 1.0);
  float glint = edge(1.05, fS) * edge(mix(0.33, 0.24, storm), fold);   // pinched hard, and leaning to the light: the lit lip of a crest

  // --- the newer looks (uStyle 1..5): ripples riding on the swell, sun glitter, whitecaps out on open water.
  // 4 and 5 are the calm middle ground: everything moves slowly, glints and whitecaps grow and fade in place
  // instead of popping, and the colour keeps the crisp bands of the original look (4 on the old colour,
  // 5 on the bright fields of look 2). ---
  float sOcean = step(0.5, uStyle) * step(uStyle, 2.5);   // 1, 2: smooth shading
  float sAny = step(0.5, uStyle);
  float sMid = step(3.5, uStyle);                          // 4, 5, 6
  float sPaint = step(5.5, uStyle);                        // 6: painterly living sea (SSS, sky Fresnel, rippled ridges, sun/moon shimmer)
  float sLook2 = step(1.5, uStyle) * step(uStyle, 2.5) + sMid;   // looks built on 2's glitter and foam counts
  vec2 wd = uWF.xy;
  vec2 pw = vec2(dot(p, wd), dot(p, vec2(-wd.y, wd.x))) + uWF.zw;    // along the wind, across it
  vec3 Nd = N; float patchy = 0.5, spark = 0.0, cap = 0.0;
  if (sAny > 0.5) {
    patchy = fbm(p * 0.016 + uDrift * 0.008 + 3.0);
    // ripples & sun glitter: uStyle 6 always computes wind ripples so ridges and moonlight shimmer stay organic
    if (sOcean > 0.5 || sPaint > 0.5 || uSparkle > 0.001) {
      float rs = mix(1.0, 0.3, sMid);                        // ripple speed
      vec2 ra = vec2((pw.x + uTime * 0.7 * rs) * 0.7, pw.y * 1.2);     // ripples run across the wind
      float e = max(0.18, uPix * 1.45);
      float r0 = fbm(ra), rx = fbm(ra + vec2(e, 0.0)), rz = fbm(ra + vec2(0.0, e));
      vec2 g1 = vec2(rx - r0, rz - r0) / e;
      vec2 rb = pw * 2.3 + vec2(uTime * 0.71 * rs, 0.0) + 11.0;
      float e2 = max(0.08, uPix * 0.85);
      float q0 = sN(rb), qx = sN(rb + vec2(e2, 0.0)), qz = sN(rb + vec2(0.0, e2));
      vec2 g2 = vec2(qx - q0, qz - q0) / e2;
      vec2 gw = g1 * 0.07 + g2 * 0.02 * (1.0 - smoothstep(0.06, 0.18, uPix));
      vec2 gl = vec2(gw.x * wd.x - gw.y * wd.y, gw.x * wd.y + gw.y * wd.x);      // back to world axes (roughly)
      vec2 gr = gl * (1.0 + uTune.w);
      Nd = normalize(N + vec3(-gr.x, 0.0, -gr.y));
      if (uSparkle > 0.001) {
        // glitter: tiny facets tipped hard toward the light flash white
        float fl = dot(Nd.xz / max(Nd.y, 0.3), L) / max(uSteep, 0.003);
        vec3 gs = cellSteps(uPix * 1.5, 0.05);
        spark = glitterAt(p, gs.x, fl, storm, sMid, sLook2);
        if (gs.z > 0.001) spark = mix(spark, glitterAt(p, gs.y, fl, storm, sMid, sLook2), gs.z);
      }
    }
    // whitecaps: patches of broken white, stretched downwind, fixed in the sea and slowly drifting
    vec2 cq = vec2(pw.x * 0.3, pw.y * 0.8) - vec2(uTime * mix(0.07, 0.025, sMid), 0.0);
    float cn = fbm(cq) * 0.65 + fbm(cq * 2.7 + 5.0) * 0.35;
    float th = mix(mix(0.76, 0.6, storm), mix(0.84, 0.7, storm), sLook2) - 0.08 * uTune.y + 0.07 * sMid * (1.0 - storm);   // look 5/6: far fewer patches in fair weather
    // looks 1-3 lift them on the passing crests (they flicker as the crests run); 4-6 let each patch breathe slowly
    float lift = mix(smoothstep(-0.3, 1.6, hS) * 0.16 + fold * 0.25, 0.09 + 0.05 * sin(uTime * 0.45 + sH(floor(cq * 0.7)) * 6.283), sMid);
    float capA = step(th, cn + lift);
    if (capA > 0.0) {
      float capB = step(th + 0.035, cn + lift);
      cap = capA * mix(0.55, 1.0, capB) * lace(pw * 1.4 + vec2(uTime * mix(0.2, 0.06, sMid), 0.0), uTime * mix(0.5, 0.12, sMid));
    }
  }
  vec3 col;
  vec3 V = normalize(uViewDir);
  if (sPaint > 0.5) {
    // uStyle 6: organic wind-rippled wave bands, translucent emerald subsurface glow on thin crests,
    // and true orthographic sky Fresnel so zoomed-out swells keep crisp 45-deg isometric 3D relief.
    float ripMix = mix(0.48, 0.14, smoothstep(0.05, 0.22, uPix));
    vec3 Nmix = normalize(mix(N, Nd, ripMix));
    float fR = clamp(dot(Nmix.xz / max(Nmix.y, 0.3), L) / max(uSteep, 0.003), -3.0, 3.0);
    float waveTone = floor(clamp(fR * 0.42 + 0.5, 0.0, 0.999) * 5.0 + dth) / 5.0;
    float pq = floor(patchy * 5.0 + dth) / 5.0;
    float trough = mix(0.82, 1.10, smoothstep(-1.15, 1.15, hS));
    vec3 base = mix(uDeep * 0.82, uMid, 0.26 + 0.54 * pq) * trough;
    col = mix(mix(uDeep * 0.74, base, smoothstep(0.0, 0.55, waveTone)), mix(base, uLight, 0.54), smoothstep(0.45, 1.0, waveTone));
    // Subsurface scattering: sunlit thin crests glow translucent turquoise-emerald from within
    float sss = smoothstep(0.2, 1.55, hS) * (0.4 + 0.6 * clamp(fold * 1.5, 0.0, 1.0)) * (1.0 - uNight * 0.85) * (1.0 - uCloud * 0.45);
    col += mix(uLight, uShallow, 0.58) * (sss * 0.34);
    // Sky Fresnel reflection: tilted wave faces pick up sunset amber, noon azure or silver-blue night sky
    float fres = pow(1.0 - clamp(dot(Nmix, V), 0.0, 1.0), 3.0);
    float fresQ = floor(fres * 6.0 + dth) / 6.0;
    col = mix(col, mix(uLight, uSkyCol, 0.72), fresQ * (0.28 + 0.22 * (1.0 - uNight * 0.3)));
    // Organic rippled crest highlight
    float rGlint = edge(1.08, fR) * edge(mix(0.33, 0.22, storm), fold);
    col = mix(col, mix(uLight, uFoam, 0.55), rGlint * 0.82);
  } else if (uStyle > 4.5) {
    // the old crisp bands, painted over the bright fields of look 2
    float pq = floor(patchy * 4.0 + dth) / 4.0;
    vec3 base = mix(uDeep, uMid, 0.4 + 0.45 * pq) * vec3(0.95, 1.0, 1.04);
    col = mix(mix(base, uLight, 0.36 * lit), uDeep * 0.95, 0.38 * shade);
    col = mix(col, mix(uLight, uFoam, 0.5), glint);
  } else if (sOcean > 0.5) {
    float fres = pow(1.0 - clamp(dot(Nd, V), 0.0, 1.0), 3.0);
    float bright = step(1.5, uStyle);
    float dif = clamp(dot(Nd.xz / max(Nd.y, 0.3), L) / max(uSteep, 0.003), -2.5, 2.5);
    vec3 base = mix(uDeep, uMid, 0.25 + 0.55 * patchy + 0.15 * bright);
    base = mix(base, uLight, smoothstep(0.4, 1.8, hS) * 0.3);                 // light through the thin water near a crest
    base *= mix(vec3(0.78, 0.9, 1.08), vec3(0.95, 1.0, 1.04), bright);       // a deeper, bluer open sea
    base *= mix(vec3(1.0), vec3(0.62, 0.8, 1.12), uTune.z);
    col = base * (1.0 + 0.11 * dif) + mix(vec3(0.35, 0.5, 0.65), vec3(0.6, 0.78, 0.95), bright) * fres * 0.55 * (1.0 - 0.6 * uTune.z);
  } else {
    col = mix(mix(uMid, uLight, 0.42 * lit), uDeep, 0.4 * shade);
    col = mix(col, mix(uLight, uFoam, mix(0.3, 0.75, max(storm, 0.6 * min(1.0, uSparkle)))), glint);
    if (sAny > 0.5) col *= 0.92 + 0.16 * floor(patchy * 3.0 + dth) / 3.0;     // broad darker and lighter fields
  }

  // --- shallows + shore foam around land ---
  float shallow = 0.0;
  float shore = 0.0;
  float shoreRim = 0.0;
  for (int i = 0; i < ${NI}; i++) {
    vec4 isl = uIsles[i];
    if (isl.z <= 0.0) continue;
    float d = length(p - isl.xy) - isl.z;
    d += (sN(p * 0.11 + isl.xy) - 0.5) * 9.0;
    float sh = 1.0 - smoothstep(0.0, 14.0 + isl.z * 0.35, d);
    shallow = max(shallow, sh * isl.w);
    // breakers: finer lacy surf line in uStyle 6, broad band in legacy styles
    float dn = d + (sN(p * 0.33 + isl.yx) - 0.5) * 3.2;
    float wash = sin(uTime * 0.8 + isl.x + sN(p * 0.07) * 5.0);
    float ring = dn - 1.3 - wash * 1.05;
    float ring2 = dn - 5.8 - sin(uTime * 0.6 + isl.z + 2.0) * 1.4;
    float rW = mix(1.5, 0.95, sPaint);
    float f = (1.0 - smoothstep(rW * 0.32, rW, abs(ring))) + 0.68 * (1.0 - smoothstep(0.15, 0.55, abs(ring2))) * step(0.45, sN(p * 0.4 + vec2(uTime * 0.2, 0.0)));
    float inside = step(-2.5, d);
    shoreRim = max(shoreRim, (1.0 - smoothstep(0.6, 2.2, abs(ring))) * inside);
    shore = max(shore, f * inside);
  }
  float open = 1.0 - step(uCalm.x, p.x) * step(uCalm.y, p.y) * step(p.x, uCalm.z) * step(p.y, uCalm.w);
  shore *= open; shoreRim *= open;
  // dithered edge between open water and the pale shallows (richer Beer-Lambert absorption in uStyle 6)
  float shBand = floor(clamp(shallow, 0.0, 0.999) * mix(5.0, 7.0, sPaint) + dth) / mix(5.0, 7.0, sPaint);
  vec3 shCol = mix(uShallow * (0.78 + 0.32 * toneQ), mix(uShallow * 0.88, uShallow * vec3(1.06, 1.12, 1.02), shBand) * (0.82 + 0.24 * toneQ), sPaint);
  col = mix(col, shCol, shBand * 0.86);
  // the sea bed showing through: weed and stones as soft darker shapes
  if (shallow > 0.3) {
    float bed = step(0.62, sN(p * 0.23 + 3.0) * 0.7 + sN(p * 0.9) * 0.3);
    col = mix(col, uMid * 0.88, bed * 0.3 * smoothstep(0.3, 0.75, shallow));
  }

  // --- caustic net: a wobbling web of light over the sand of the shallows (sun-driven in uStyle 6) ---
  {
    float sunVis = mix(1.0, (1.0 - uNight * 0.88) * (1.0 - uCloud * 0.45), sPaint);
    float k = 0.52 * shallow * (1.0 - uIce * 0.6) * sunVis;
    if (k > 0.01) {
      vec2 wq = p + (vec2(sN(p * 0.35 + uTime * 0.05), sN(p * 0.35 + 19.0 - uTime * 0.04)) - 0.5) * 2.4;
      float c1 = caust(wq / 2.6, uTime * 0.55);
      float line = step(c1, max(0.045, uPix * 0.32));
      if (shallow > 0.15) line = max(line, step(caust(wq / 1.55 + 7.0, uTime * 0.7), max(0.05, uPix * 0.5)) * smoothstep(0.15, 0.5, shallow));
      vec3 cCol = mix(uLight * 1.25, mix(uLight * 1.25, uShallow * 1.45 * max(uSunCol, vec3(0.6)), 0.55), sPaint);
      col = mix(col, cCol, line * k);
    }
  }

  // --- foam: only where water meets something. A breaker carries one clean line along its top ---
  float rim = 0.0;
  float foam = edge(0.95, pkE);
  rim = max(rim, shoreRim * 0.8);
  if (shore > 0.5) foam = max(foam, lace(p * 1.3, uTime * 1.4));
  foam = max(foam, cap * open * (1.0 - shallow));

  // --- hulls: a dark contact shadow, a froth line along the planking, and the water a moving hull breaks ---
  // White water piles up at the stem and breaks along both sides, two arms of short breaking crests peel off at
  // the classic 19 degrees and fade astern, and churned pale water trails from the stern. What she leaves behind is
  // painted into the wake map, in the sea, so it stays where it broke when she turns away and fades there.
  float hullShade = 0.0, hullLift = 0.0, hullTrough = 0.0, aer = 0.0;
  float foam0 = foam;
  for (int i = 0; i < ${NH}; i++) {
    vec4 hb = uHullB[i];
    if (hb.w <= 0.0) continue;
    vec4 ha = uHull[i];
    vec2 q = p - ha.xy;
    float lz = dot(q, ha.zw);
    float lx = dot(q, vec2(ha.w, -ha.z));
    float sp = clamp(abs(hb.z) / 6.0, 0.0, 1.0);
    float fwd = step(0.0, hb.z) * step(0.08, sp);                   // the wave pattern only when she makes way ahead
    if (abs(lz) > hb.x * 2.6 + 6.0 || abs(lx) > hb.y * 3.0 + 6.0) continue;
    // pointed-oval footprint, distance in metres (approximate)
    float nz = lz / hb.x;
    float wid = hb.y * (1.0 - 0.55 * smoothstep(0.1, 1.0, nz) - 0.12 * smoothstep(0.3, 1.0, -nz));
    float d = (length(vec2(lx / max(wid, 0.05), nz)) - 1.0) * min(hb.y, hb.x) * 1.15;
    float wob = (sN(p * 1.4 + uTime * 0.5) - 0.5) * 0.5;
    hullShade = max(hullShade, (1.0 - smoothstep(0.0, 0.5 + hb.y * 0.5, d)) * hb.w);
    float hs = clamp(hb.y * 0.55, 0.22, 1.0);                       // small boats make a small fuss
    wob *= hs;
    // breaking water along the hull only when moving (or lightly lapping in heavy storm chop)
    float moveK = smoothstep(0.06, 0.42, sp);
    float chopLap = smoothstep(0.8, 1.45, uAmp) * 0.25;
    float hullAct = clamp(moveK + chopLap, 0.0, 1.0);
    float bowPile = smoothstep(0.2, 1.0, nz) * sp * fwd;
    float ringW = hs * (0.14 * hullAct + 0.48 * sp + 0.9 * bowPile) + uAmp * 0.08 * hullAct;
    d += max(nz - 1.0, 0.0) * hb.x * 0.7 * fwd;                       // the piled water spreads to the sides more than ahead
    float fr = step(d + wob, ringW) * step(-0.35, d) * hullAct;
    rim = max(rim, step(d + wob, ringW + 0.36 * hs) * step(-0.35, d) * hb.w * 0.65 * moveK);
    foam = max(foam, fr * lace(p * 1.6, uTime * 1.7) * hb.w);
    foam = max(foam, step(d + wob, ringW * 0.6) * step(-0.35, d) * bowPile * hb.w);   // solid white right at the stem
    // the water pushed up ahead and beside the bow (a lit ridge), and drawn down along her middle (a dark trough)
    float ridge = ringW + hs * (0.25 + 0.5 * sp);
    hullLift = max(hullLift, step(d + wob, ridge) * step(ringW * 0.8, d + wob) * smoothstep(-0.3, 0.4, nz) * sp * fwd * hb.w);
    hullTrough = max(hullTrough, step(d + wob, ringW + hs * 0.7) * step(ringW * 0.8, d + wob) * (1.0 - smoothstep(-0.6, 0.0, abs(nz + 0.2) - 0.35)) * sp * fwd * hb.w);
  }
  // what moving hulls have left in the water: the wake map holds it where it broke, fading (see Sea.updateWake)
  {
    vec2 wuv = (p - uWakeC.xy) / uWakeC.z + 0.5;
    if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0) {
      vec4 wm = texture2D(uWake, wuv);
      float rimF = 1.0 - smoothstep(0.42, 0.5, max(abs(wuv.x - 0.5), abs(wuv.y - 0.5)));   // no hard edge where the map ends
      wm *= rimF;
      hullLift = max(hullLift, floor(wm.b * 4.0 + dth) / 4.0);
      hullTrough = max(hullTrough, floor(wm.a * 4.0 + dth) / 4.0);
      foam = max(foam, step(0.12 + 0.3 * sN(p * 0.6 + 4.0), wm.r) * lace(p * 1.5, uTime * 1.3));       // breaking crests, breaking up as they fade
      aer = max(aer, wm.g + (sN(p * 0.8 + uTime * 0.1) - 0.5) * 0.25 * step(0.02, wm.g));
      foam = max(foam, lace(p * 1.8 + 3.0, uTime * 0.9) * step(0.5, wm.g + (sN(p * 0.55 + uTime * 0.05) - 0.5) * 0.7));
    }
  }
  col = mix(col, mix(uLight, uFoam, 0.3), clamp(hullLift, 0.0, 1.0) * 0.6);   // the raised water catches the light
  col = mix(col, uDeep * 0.85, clamp(hullTrough, 0.0, 1.0) * 0.45);
  float hullFoam = clamp(foam - foam0, 0.0, 1.0);                           // white water a hull made: kept bright at night
  col = mix(col, mix(mix(uLight, uShallow, 0.45 * sPaint), uFoam, 0.42), (step(0.1, aer) * 0.34 + step(0.45, aer) * 0.24));   // churned, bubbly turquoise water
  // --- quay walls and piers: water darkens and laps along the stone ---
  // Overlapping boxes (the pier and its wider head) count as one shape: take the nearest edge of them all first,
  // so one box's froth never runs on into the water under another and stops there in a straight line.
  float dQ = 1e3;
  for (int i = 0; i < ${NQ}; i++) {
    vec4 qb = uQuay[i];
    if (qb.z <= 0.0) continue;
    vec2 dq = abs(p - qb.xy) - qb.zw;
    dQ = min(dQ, length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0));
  }
  if (dQ < 4.0) {
    float wob = (sN(p * 1.1 + uTime * 0.4) - 0.5) * 0.7;
    float lap = 0.35 + 0.25 * sin(uTime * 1.1 + p.x * 0.4 + p.y * 0.3) + uAmp * 0.25;
    hullShade = max(hullShade, (1.0 - smoothstep(0.0, 2.2, dQ)) * 0.8);
    // piers stand on posts: the froth runs on in under the deck and thins out there, with no hard edge at the planking
    float under = sN(p * 0.7 + vec2(uTime * 0.15, -uTime * 0.1)) * 1.1 + 0.4;   // how far in under the deck it reaches
    rim = max(rim, step(dQ + wob, lap + 0.5) * step(-under - 0.6, dQ + wob));
    float thin = mix(1.0, step(0.6, sN(p * 0.9 + vec2(-uTime * 0.12, uTime * 0.08))), step(dQ, 0.0));   // looser froth in the shade
    if (dQ + wob <= lap && dQ + wob >= -under) foam = max(foam, lace(p * 1.4, uTime * 1.2) * thin);
  }
  col *= 1.0 - 0.3 * floor(hullShade * 3.0 + dth) / 3.0;
  col = mix(col, mix(uLight, uFoam, 0.35), clamp(rim, 0.0, 1.0) * 0.5 * (1.0 - foam));

  // --- rain: small rings that open and fade, and pin-prick splashes ---
  if (uRain > 0.01) {
    vec2 rc = floor(p / 1.5);
    vec2 rf = fract(p / 1.5) - 0.5;
    float rh = sH(rc);
    float t = fract(uTime * 1.5 + rh * 7.0);
    vec2 off = (vec2(sH(rc + 3.1), sH(rc + 9.7)) - 0.5) * 0.55;
    float d = length(rf - off) * 1.5;
    float rad = t * (0.22 + 0.3 * sH(rc + 1.7));
    float rr = (1.0 - step(max(0.04, uPix * 0.55), abs(d - rad))) * step(t, 0.6) * step(1.0 - uRain * 0.55, rh);
    float sp = step(d, max(0.05, uPix * 0.6)) * step(t, 0.18) * step(1.0 - uRain * 0.9, sH(rc + 5.5));
    col = mix(col, uLight * 1.2, rr * (1.0 - t / 0.6) * 0.75);
    foam = max(foam, sp * 0.8);
  }

  // --- bioluminescence (deep zones at night) ---
  if (uGlow > 0.01) {
    float fn = fbm(p * 0.33 + uDrift * 0.15);
    float g = step(0.86, sN(p * 0.5 + uTime * 0.2)) * step(0.5, 0.3 + hS * 0.12 + fn * 0.5);
    float g2 = step(0.93, sN(p * 0.21 - uTime * 0.05));
    col += vec3(0.1, 0.9, 0.85) * (g * 0.8 + g2 * 0.35) * uGlow;
  }

  // --- lighting ---
  float shadow = getShadowMask();
  float cloud = uCloud > 0.001 ? smoothstep(0.42, 0.62, fbm(p * 0.011 + uDrift * 0.012 + 40.0)) * uCloud : 0.0;
  vec3 wpos = vec3(vWorld.x, 0.0, vWorld.z);
  vec3 lamp = uLampN > 0 ? lampLight(wpos, vec3(0.0, 1.0, 0.0), 0.35) * 0.8 : vec3(0.0);
  float ndl = clamp(normalize(uSunDir).y, 0.0, 1.0);                // one light for the whole sea: the bands stay flat
  vec3 light = uAmbient + uSunCol * (0.55 + 0.45 * ndl) * mix(0.55, 1.0, shadow) * (1.0 - cloud * 0.38) + lamp;
  col *= light;
  col = mix(col, uFoam * max(uAmbient + uSunCol * 0.75 * mix(0.7, 1.0, shadow) + lamp, vec3(0.5, 0.58, 0.72) * hullFoam), clamp(foam, 0.0, 1.0));
  if (spark > 0.0) col = mix(col, uFoam * (uAmbient + uSunCol) * 1.1, spark * (1.0 - foam) * mix(0.25, 1.0, shadow) * (1.0 - cloud * 0.5) * ndl);

  // --- golden sun & silver-blue moon shimmer along 3D wave crests (uStyle 6) ---
  if (sPaint > 0.5) {
    vec3 sDir = normalize(uSunDir);
    vec3 sHalf = normalize(sDir + V);
    vec3 sAim = normalize(mix(sHalf, vec3(sDir.x * 0.45, 0.9, sDir.z * 0.45), 0.45));
    float ndh = max(dot(normalize(mix(N, Nd, 0.55)), sAim), 0.0);
    // Align shimmer texture with the 3D wave field (pw) rather than flat screen scanlines
    float crestTex = smoothstep(0.48, 0.78, sN(vec2(pw.x * 0.55 + uTime * 0.35, pw.y * 0.32 - uTime * 0.12)));
    float spec = smoothstep(0.968, 0.996, ndh) * smoothstep(0.05, 1.15, hS) * (0.45 + 0.55 * crestTex);
    float lowF = 1.0 - smoothstep(0.26, 0.72, sDir.y);
    float shim = spec * mix(0.14, 1.05, lowF) * (1.0 - uCloud * 0.7) * (1.0 - foam);
    vec3 shimCol = mix(uSunCol * 1.4, vec3(0.75, 0.9, 1.25), uNight);
    col += shimCol * (shim * mix(0.58, 0.42, uNight)) * mix(0.35, 1.0, shadow);
  }

  // --- lantern reflections: a stack of short bright bars running toward the camera ---
  if (uLampN > 0) {
    vec3 rh = cellSteps(uPix * 2.0, 0.02);
    vec3 rl = lampRows(r, rh.x);
    if (rh.z > 0.001) rl = mix(rl, lampRows(r, rh.y), rh.z);
    col += rl * 0.5 * (1.0 - foam);
  }

  // Encode water reflection mask in alpha (solid geometry writes 1.0; calm harbour/near-quay water writes ~0.18..0.45)
  float reflCalm = clamp((1.0 - open) * 0.9 + smoothstep(14.0, 0.0, dQ) * 0.9 + shallow * 0.45 + hullShade * 0.55, 0.0, 0.95) * (1.0 - clamp(foam * 1.5, 0.0, 1.0));
  gl_FragColor = vec4(col, 0.84 - reflCalm * 0.66);
  #include <colorspace_fragment>
}
`;

// The wake map's painter. Each texel is a patch of sea: it fades a little (r breaking crests, g churned water,
// b crest lift, a hollow), and every hull making way ahead paints what she breaks right now on top. The crests
// are laid out along the distance she has run (uHullC.x), so in a straight run they sit still in the water.
const WAKE_RES = 512, WAKE_W = 128;
const WAKE_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const WAKE_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform vec2 uShift;
uniform float uFresh;
uniform vec4 uMap;   // centre x, z, width (m), one texel in uv
uniform float uDt;
uniform float uTime;
uniform vec4 uHull[${NH}];
uniform vec4 uHullB[${NH}];
uniform vec4 uHullC[${NH}]; // x: how far she has run, y: how fast she is turning (rad/s)
varying vec2 vUv;
${NOISE_GLSL}
vec4 prevAt(vec2 uv) { return (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture2D(uPrev, uv); }
void main() {
  vec2 suv = vUv + uShift;
  vec4 v = uFresh > 0.5 ? vec4(0.0) : prevAt(suv);
  if (uFresh < 0.5) {   // churned water spreads a little as it ages
    float e = uMap.w;
    float g4 = (prevAt(suv + vec2(e, 0.0)).g + prevAt(suv - vec2(e, 0.0)).g + prevAt(suv + vec2(0.0, e)).g + prevAt(suv - vec2(0.0, e)).g) * 0.25;
    v.g = mix(v.g, g4, 0.3);
  }
  v = max(v - uDt * vec4(1.0 / 1.5, 1.0 / 4.5, 1.0 / 1.4, 1.0 / 1.4), 0.0);
  vec2 p = uMap.xy + (vUv - 0.5) * uMap.z;
  vec4 s = vec4(0.0);
  for (int i = 0; i < ${NH}; i++) {
    vec4 hb = uHullB[i];
    if (hb.w <= 0.0) continue;
    float sp = clamp(abs(hb.z) / 6.0, 0.0, 1.0);
    if (hb.z < 0.0 || sp < 0.08) continue;                          // the wave pattern only when she makes way ahead
    vec4 ha = uHull[i];
    vec2 q = p - ha.xy;
    float lz = dot(q, ha.zw);
    float lx = dot(q, vec2(ha.w, -ha.z));
    float wakeLen = hb.x * 2.0 * (1.0 + 2.2 * sp) + 3.0;
    if (lz > hb.x * 1.2 || lz < -hb.x - wakeLen - 2.0 || abs(lx) > hb.y * 2.0 + 2.0 + max(0.0, -lz) * 0.5) continue;
    float nz = lz / hb.x;
    float wid = hb.y * (1.0 - 0.55 * smoothstep(0.1, 1.0, nz) - 0.12 * smoothstep(0.3, 1.0, -nz));
    float hs = clamp(hb.y * 0.55, 0.22, 1.0);
    float side = abs(lx);
    float back = hb.x * 0.9 - lz;                                   // metres astern of the stem
    // two arms of short breaking crests ("feathers") along the 19 degree lines
    float cusp = wid * 0.25 + back * 0.36;
    float c = side - cusp;
    float armW = (0.22 + 0.05 * back) * (0.5 + hs);
    float fade = 1.0 - smoothstep(0.0, wakeLen + hb.x, back);
    // in a turn the far end of an arm would sweep across the water faster than she moves: paint only the part
    // near her, and let what was painted before stay where it is and fade
    fade *= 1.0 - smoothstep(0.3, 0.8, abs(uHullC[i].y) * back / max(abs(hb.z), 0.5));
    float env = step(0.0, back) * step(c, armW) * step(-armW * 2.2, c);
    float lam = max(2.6, hb.x * 0.9);
    float fv = fract((uHullC[i].x - back + side * 1.35) / lam + (sN(p * 0.45) - 0.5) * 0.25);
    float crest = step(fv, 0.32) * env;
    float hollow = step(0.32, fv) * step(fv, 0.6) * env;
    s.b = max(s.b, crest * fade * sp);
    s.a = max(s.a, hollow * fade * sp * 0.8);
    // near the boat the crests break white; further back only their outer tips still break
    float breakLen = hb.x * (1.2 + 2.8 * sp);
    float tip = step(-armW * 0.6, c);
    float brk = crest * step(back, breakLen * mix(0.55, 1.0, tip)) * step(0.25, fade) * step(0.25, sp);
    s.r = max(s.r, brk * step(fv, 0.08 + 0.16 * (1.0 - back / max(breakLen, 0.01))) * (0.5 + 0.5 * sp));
    // churned water just astern of her stern; it stays behind as she runs on
    float sb = back - hb.x * 1.8;
    float wob = (sN(p * 1.4 + uTime * 0.5) - 0.5) * 0.5 * hs;
    float wk = sp * step(-hb.x * 0.25, sb) * step(sb, 1.0 + hb.x * 0.3) * step(side + wob, wid * 0.9) * mix(0.55, 1.0, hs);
    s.g = max(s.g, wk);
  }
  gl_FragColor = max(v, s);
}
`;

const _o = { y: 0, dx: 0, dz: 0 };

export class Sea {
  constructor(size = 340, cell = 0.72, fine = 84) {
    this.size = size;
    this.cell = cell;
    this.time = 0;
    this.amp = 0.3; // significant amplitude in metres
    this.chop = 1;  // how much of the ever-present swell there is (0..1)
    this.windDir = 0.6; // radians, direction the wind blows TOWARD
    this.waves = WAVE_DEFS.map((d, i) => ({
      ...d,
      k: TAU / d.len, phase: i * 1.7,
      angle: this.windDir + d.off,
      target: this.windDir + d.off,
      fade: 1,
      dx: 0, dz: 0, a: 0, ph: 0,
    }));
    this.packets = [];

    // A square grid, fine where the camera can see (out to `fine` metres from its centre) and coarser beyond.
    const half = [0];
    while (half[half.length - 1] < fine) half.push(half[half.length - 1] + cell);
    for (let w = cell; half[half.length - 1] < size / 2; w *= 1.1) half.push(Math.min(size / 2, half[half.length - 1] + w));
    const xs = [...half.slice(1).reverse().map((v) => -v), ...half], n1 = xs.length;
    const pos = new Float32Array(n1 * n1 * 3), idx = [];
    for (let iz = 0; iz < n1; iz++) for (let ix = 0; ix < n1; ix++) pos.set([xs[ix], 0, xs[iz]], (iz * n1 + ix) * 3);
    for (let iz = 0; iz < n1 - 1; iz++) for (let ix = 0; ix < n1 - 1; ix++) {
      const a0 = ix + n1 * iz, b0 = ix + n1 * (iz + 1), c0 = ix + 1 + n1 * (iz + 1), d0 = ix + 1 + n1 * iz;
      idx.push(a0, b0, d0, b0, c0, d0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uTime: { value: 0 }, uAmp: { value: 0.3 }, uHrms: { value: 0.2 }, uSteep: { value: 0.05 }, uPinch: { value: 1 },
        uWaveA: { value: Array.from({ length: NW }, () => new THREE.Vector4()) },
        uWaveB: { value: Array.from({ length: NW }, () => new THREE.Vector4()) },
        uPk: { value: Array.from({ length: NP }, () => new THREE.Vector4()) },
        uPkB: { value: Array.from({ length: NP }, () => new THREE.Vector4(0, 1, 1, 0)) },
        uIsles: { value: Array.from({ length: NI }, () => new THREE.Vector4()) },
        uHull: { value: Array.from({ length: NH }, () => new THREE.Vector4()) },
        uHullB: { value: Array.from({ length: NH }, () => new THREE.Vector4()) },
        uWake: { value: null }, uWakeC: { value: new THREE.Vector3(0, 0, 1) },
        uQuay: { value: Array.from({ length: NQ }, () => new THREE.Vector4()) },
        uCalm: { value: new THREE.Vector4(0, 0, -1, -1) },
        uDeep: { value: new THREE.Color(0x14507a) },
        uMid: { value: new THREE.Color(0x1f7fa8) },
        uLight: { value: new THREE.Color(0x4fb8d0) },
        uShallow: { value: new THREE.Color(0x58d6c8) },
        uFoam: { value: new THREE.Color(0xf4fbff) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
        uSunCol: { value: new THREE.Color(0xffffff) },
        uAmbient: { value: new THREE.Color(0x666666) },
        uSkyCol: { value: new THREE.Color(0x9ed2f5) },
        uViewDir: { value: new THREE.Vector3(0.557, 0.616, 0.557) },
        uNight: { value: 0 },
        uWind: { value: new THREE.Vector2(1, 0) },
        uWF: { value: new THREE.Vector4(1, 0, 0, 0) }, uDrift: { value: new THREE.Vector2(0, 0) },
        uRain: { value: 0 }, uCloud: { value: 0 }, uGlow: { value: 0 },
        uSparkle: { value: 1 }, uIce: { value: 0 }, uPix: { value: 0.1 },
        uTune: { value: new THREE.Vector4(...((new URLSearchParams(globalThis.location?.search ?? '').get('tune') ?? '0.5,0.5,0,0').split(',').map(Number).concat([0, 0, 0, 0]).slice(0, 4).map((v) => v || 0))) },
        uStyle: { value: +(new URLSearchParams(globalThis.location?.search ?? '').get('water') ?? 6) },
      },
    ]);
    // lantern uniforms are shared with every lit material
    this.uniforms.uLampPos = WORLD_U.uLampPos;
    this.uniforms.uLampCol = WORLD_U.uLampCol;
    this.uniforms.uLampN = WORLD_U.uLampN;
    this._wakeU = {
      uPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uFresh: { value: 1 },
      uMap: { value: new THREE.Vector4(0, 0, WAKE_W, 1 / WAKE_RES) }, uDt: { value: 0 }, uTime: { value: 0 },
      uHull: this.uniforms.uHull, uHullB: this.uniforms.uHullB,
      uHullC: { value: Array.from({ length: NH }, () => new THREE.Vector4()) },
    };
    this.hulls = [];  // {x, z, heading, L, B, speed} — filled by the game each frame
    this.quays = [];  // {x, z, hx, hz}
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, lights: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'sea';
    this.mesh.renderOrder = 2;                // after the hulls' water masks (see buildBoat): no sea inside a boat
    this._refresh();
  }

  // dir: where the wind blows now; goal: where it is turning to (the waves turn there in one go)
  setWind(dir, goal = dir) {
    this.windDir = dir;
    for (const w of this.waves) w.target = goal + w.off;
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
    this.uniforms.uDrift.value.x += Math.sin(this.windDir) * dt;
    this.uniforms.uDrift.value.y += Math.cos(this.windDir) * dt;
    for (const w of this.waves) {             // each wave keeps its own phase, so tuning never makes the sea jump
      w.k = (TAU / w.len) * WATER.waveFrequency;
      w.phase -= Math.sqrt(9.81 * w.k) * WATER.waveSpeed * dt;
      if (w.phase < -TAU) w.phase += TAU;
    }
    // When the wind turns, a wave cannot simply be turned with it (far from the origin its crests would sweep
    // sideways), so it fades out, turns, and fades back in. One wave at a time, and only once the wind has moved
    // a good way from it: when every wave faded at once, the sea went flat over and over for as long as the wind
    // was turning, and the shading, which reads the sea in its own measure, raced to make up for it.
    let busy = this.waves.some((w) => w.turning);
    for (const w of this.waves) {
      if (w.turning) {
        w.fade = Math.max(0, w.fade - dt * 0.5);
        if (w.fade === 0) { w.angle = w.target; w.turning = false; }
      } else {
        w.fade = Math.min(1, w.fade + dt * 0.5);
        if (!busy && w.fade === 1 && Math.abs(angDiff(w.angle, w.target)) > 0.3) { w.turning = true; busy = true; }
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
    // wind frame: keep the pattern under the view where it was while the wind turns
    const wf = u.uWF.value, nx = Math.sin(this.windDir), nz = Math.cos(this.windDir), cx = this.cx ?? 0, cz = this.cz ?? 0;
    const ox = cx * wf.x + cz * wf.y + wf.z, oy = -cx * wf.y + cz * wf.x + wf.w;
    wf.set(nx, nz, ox - (cx * nx + cz * nz), oy - (-cx * nz + cz * nx));
    let hsq = 0, steep = 0, steepSum = 0;
    this.waves.forEach((w, i) => {
      w.dx = Math.sin(w.angle); w.dz = Math.cos(w.angle);
      const full = (this.amp * w.share + w.floor * this.chop * WATER.calmWaves) * WATER.waveAmplitude;
      w.a = full * w.fade;
      hsq += full * full;
      // measured on the full sea, not the faded one: a wave turning with the wind must not change how the rest is drawn
      steep += (full * w.k) ** 2; steepSum += full * w.k;
      w.ph = w.phase;
      u.uWaveA.value[i].set(w.dx, w.dz, w.k, w.ph);
      u.uWaveB.value[i].set(w.a, 0, 0, 0);
    });
    u.uHrms.value = Math.sqrt(hsq / 2);          // how high the sea stands, and how steep, so shading reads the same in any weather
    u.uSteep.value = Math.sqrt(steep / 2);
    // Water moves sideways into each crest. A gentle sea is given far more of that than it would have, so its
    // crests still stand up to be seen; the sharpness stays below 1, where the surface would fold over itself.
    this.pinch = clamp(WATER.crestSharpness, 0, 0.9) / Math.max(0.01, steepSum);
    u.uPinch.value = this.pinch;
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
    this.cx = x; this.cz = z;
    const step = this.cell;                   // a square at a time: the vertices in view never swim
    this.mesh.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step);
    // nearest hulls and quay boxes to the view
    const ha = this.uniforms.uHull.value, hb = this.uniforms.uHullB.value, hc = this._wakeU.uHullC.value;
    const near = (a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2);
    if (this.hulls.length > NH) this.hulls.sort(near);
    for (let i = 0; i < NH; i++) {
      const h = this.hulls[i];
      if (h) {
        // how far she has run: the crests she paints are laid out along it, so they stay put in the water
        const moved = h._wx == null ? 0 : Math.hypot(h.x - h._wx, h.z - h._wz);
        h._wx = h.x; h._wz = h.z;
        const dt = this.time - (h._wt ?? this.time);                  // how fast she is turning (rad/s, smoothed)
        if (dt > 0 && dt < 0.5) h._wr = (h._wr ?? 0) + (angDiff(h._wh, h.heading) / dt - (h._wr ?? 0)) * Math.min(1, dt * 6);
        else if (!(dt > 0)) h._wr ??= 0; else h._wr = 0;
        h._wt = this.time; h._wh = h.heading;
        const lam = Math.max(2.6, h.L / 2 * 0.9);
        h._odo = ((h._odo ?? 0) + (moved < 5 ? moved * Math.sign(h.speed || 0) : 0)) % (lam * 64);
        ha[i].set(h.x, h.z, Math.sin(h.heading), Math.cos(h.heading)); hb[i].set(h.L / 2, h.B / 2, h.speed || 0, h.on ?? 1); hc[i].set(h._odo, h._wr || 0, 0, 0);
      } else hb[i].set(1, 1, 0, 0);
    }
    this._fx = x; this._fz = z;
    const qa = this.uniforms.uQuay.value;
    if (this.quays.length > NQ) this.quays.sort(near);
    for (let i = 0; i < NQ; i++) {
      const q = this.quays[i];
      if (q && Math.abs(q.x - x) - q.hx < 160 && Math.abs(q.z - z) - q.hz < 160) qa[i].set(q.x, q.z, q.hx, q.hz);
      else qa[i].set(0, 0, 0, 0);
    }
  }

  // The wake map: a square of sea round the view, WAKE_W metres a side, that moving hulls paint their breaking
  // crests and churned water into each frame. It fades by itself and scrolls with the view, so what a boat
  // breaks stays in the water where she left it. Call once per drawn frame, before the scene is drawn.
  updateWake(renderer) {
    const res = WAKE_RES, W = WAKE_W, tx = W / res;
    if (!this._wakeRT) {
      const mk = () => new THREE.WebGLRenderTarget(res, res, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
      this._wakeRT = [mk(), mk()];
      this._wakeScene = new THREE.Scene();
      this._wakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this._wakeMat = new THREE.ShaderMaterial({ uniforms: this._wakeU, vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG, depthTest: false, depthWrite: false });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._wakeMat);
      quad.frustumCulled = false;
      this._wakeScene.add(quad);
      this._wakeC = null;
    }
    const cx = Math.round((this._fx ?? 0) / tx) * tx, cz = Math.round((this._fz ?? 0) / tx) * tx;
    const u = this._wakeU, prev = this._wakeRT[0], next = this._wakeRT[1];
    const dt = clamp(this.time - (this._wakeT ?? this.time), 0, 0.25);
    this._wakeT = this.time;
    const sx = this._wakeC ? (cx - this._wakeC.x) / W : 9, sz = this._wakeC ? (cz - this._wakeC.z) / W : 9;
    u.uShift.value.set(sx, sz);
    u.uFresh.value = Math.abs(sx) >= 1 || Math.abs(sz) >= 1 ? 1 : 0;     // first frame, or jumped far: start clean
    u.uMap.value.set(cx, cz, W, 1 / res);
    u.uPrev.value = prev.texture;
    u.uDt.value = dt; u.uTime.value = this.time % 3600;
    const keep = renderer.getRenderTarget();
    renderer.setRenderTarget(next);
    renderer.render(this._wakeScene, this._wakeCam);
    renderer.setRenderTarget(keep);
    this._wakeRT = [next, prev];
    this._wakeC = { x: cx, z: cz };
    this.uniforms.uWake.value = next.texture;
    this.uniforms.uWakeC.value.set(cx, cz, W);
  }

  setIsles(list) {
    const arr = this.uniforms.uIsles.value;
    for (let i = 0; i < NI; i++) {
      const it = list[i];
      if (it) arr[i].set(it.x, it.z, it.r, it.beach ?? 1);
      else arr[i].set(0, 0, 0, 0);
    }
  }

  // The water that rests at (x0, z0): how far it has been carried sideways (_o.dx, _o.dz) and how high it is (_o.y).
  _at(x0, z0) {
    const qx = warpX(x0, z0), qz = warpZ(x0, z0), m = swellGain(x0, z0, this.time % 3600);
    let y = 0, dx = 0, dz = 0;
    for (let i = 0; i < NW; i++) {
      const w = this.waves[i];
      if (w.a === 0) continue;
      const ph = (w.dx * qx + w.dz * qz) * w.k + w.ph, A = w.a * m, c = A * Math.cos(ph);
      y += A * Math.sin(ph); dx += w.dx * c; dz += w.dz * c;
    }
    for (let i = 0; i < this.packets.length; i++) {
      const p = this.packets[i];
      const rx = x0 - p.x, rz = z0 - p.z;
      const s = rx * p.dx + rz * p.dz;
      const l = Math.abs(-rx * p.dz + rz * p.dx);
      if (l > p.halfLen || Math.abs(s) > p.width * 3) continue;
      const t = clamp((l - p.halfLen * 0.55) / (p.halfLen * 0.45), 0, 1);
      y += p.amp * Math.exp(-(s * s) / (p.width * p.width)) * (1 - t * t * (3 - 2 * t));
    }
    _o.y = y; _o.dx = dx * this.pinch; _o.dz = dz * this.pinch;
    return _o;
  }
  // The same, for the water that is at (x, z) right now: found by stepping back along its own displacement.
  _here(x, z) {
    let px = x, pz = z;
    for (let i = 0; i < 3; i++) { const o = this._at(px, pz); px = x - o.dx; pz = z - o.dz; }
    return this._at(px, pz);
  }

  // Height of the surface above the point (x, z).
  height(x, z) { return this._here(x, z).y; }

  // How far the water at (x, z) has been carried from where it rests: what makes a floating thing surge and sway.
  drift(x, z, out = {}) { const o = this._here(x, z), k = Math.min(1, 1 / this.pinch); out.x = o.dx * k; out.z = o.dz * k; return out; }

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
