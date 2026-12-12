// Sea surface. The Gerstner waves driving buoyancy in JS also displace the
// mesh and shade the crests in GLSL. Short wind waves supply finer slopes
// for the reflections, without changing water height or ship handling.
// Default 6. Earlier looks remain available via ?water=0..5.
// ?tune=glitter,whitecaps,deep blue,ripples (default 0.5,0.5,0,0).

import * as THREE from 'three';
import { TAU, clamp, lerp, angDiff, smoothstep } from '../util.js';
import { WORLD_U, NOISE_GLSL, LAMP_GLSL, SEA_HOOK, NWAVE } from './materials.js';

const NW = NWAVE; // wave components: two long swells that only rise in heavy weather, then wind waves and a crossing sea
const NP = 4; // travelling wave packets ("rogue" breakers)
const NI = 8; // nearby land circles for shallows / shore foam
const NH = 6; // hulls that part the water
const NQ = 12; // straight quay walls / piers the water laps against
const NR = 16; // interactive 2D wave-equation ripple impulses per frame
const NS = 8; // swimming animals (ducks, swan, turtle) continuously parting the water

// Tuning in one place. The weather drives Sea.amp (the sea state, in metres); these scale what comes of it.
export const WATER = {
  waveAmplitude: 1,       // height of every wave (1 = as designed)
  waveFrequency: 1,       // above 1 packs the waves closer together
  waveSpeed: 0.72,        // 1 = the true deep-water speed for each wavelength
  calmWaves: 1,           // the swell that is there even in flat calm
  crestSharpness: 0.62,   // 0 = round sine waves, towards 1 = crests pinched thin over wide troughs
  windSat: 0.3,           // the steepest (amplitude x wavenumber) a wind wave is given: past it a rising sea goes into the long waves
  swell: 1,               // height of the long swells a big sea brings (0 = none)
  buoyancyStiffness: 36,  // how hard a hull is pushed back to its water line
  buoyancyDamping: 6.5,   // how quickly its bobbing settles: lower is livelier, higher is heavier
  sway: 1,                // how much a hull is carried to and fro by each passing wave (1 = as the water moves)
  rideHigh: 0.15,         // 0 = a hull sits at the mean of the water under it, 1 = on the highest of it
};

// Long swells and wind waves carry the hull, with a smaller crossing sea.
// Unequal wavelengths and headings break up parallel ridges. Each wind
// wave keeps a little height even in a sheltered harbour.
const WAVE_DEFS = [   // wavelength (m), share of the sea state, amplitude it always has (m), heading off the wind (rad)
  // Phase I: the long swells. A calm sea has none of them; they rise with the sea state (Sea.big), so a gale in the
  // outer seas rolls in hills seventy and a hundred metres long under the wind waves. They never change length while
  // they live (that would make the sea race); only their height eases up and down, slowly, with the weather.
  { len: 112.7, share: 0.42, floor: 0, off: 0.1, swell: true, ph0: 0.4 },
  { len: 71.3, share: 0.34, floor: 0, off: -0.17, swell: true, ph0: 2.9 },
  { len: 51.7, share: 0.25, floor: 0.095, off: 0.0 },
  { len: 29.3, share: 0.25, floor: 0.075, off: 0.43 },
  { len: 17.1, share: 0.23, floor: 0.062, off: -0.38 },
  { len: 10.7, share: 0.15, floor: 0.036, off: 0.69 },
  { len: 6.7,  share: 0.08, floor: 0.016, off: -0.61 },
  { len: 4.3,  share: 0.04, floor: 0.007, off: 0.68 },
  // Remnants of earlier wind. Unequal periods and oblique headings break
  // up the long parallel ridges and give the beam of the boat a lift.
  { len: 20.9, share: 0.083, floor: 0.056, off: -1.14 },
  { len: 12.6, share: 0.058, floor: 0.032, off: 1.27 },
  { len: 5.65, share: 0.027, floor: 0.011, off: -0.91 },
];
// Two multi-frequency non-harmonic fields, identical in JS and GLSL, break up zoomed-out repetition:
// one curves crest lines organically across 40..200m, the other forms irregular ocean wave-group sets.
const SWELL_PINCH = 0.3;   // how much a swell carries the water sideways into its crests, beside a wind wave's 1
const WARP = 6.5;
const warpX = (x, z) => x + WARP * (
  0.58 * Math.sin(z * 0.031 + x * 0.011 + 1.3) +
  0.42 * Math.sin(x * 0.019 - z * 0.023 + 4.1) +
  0.24 * Math.sin(z * 0.067 - x * 0.041 + 2.2) +
  0.105 * Math.sin(z * 0.217 - x * 0.122)
);
const warpZ = (x, z) => z + WARP * (
  0.58 * Math.sin(x * 0.029 - z * 0.013 + 2.7) +
  0.42 * Math.sin(z * 0.021 + x * 0.017 + 0.6) +
  0.24 * Math.sin(x * 0.061 + z * 0.043 + 5.1) +
  0.097 * Math.sin(x * 0.231 + z * 0.153 + 0.87)
);
const GAIN = 0.42;
const swellGain = (x, z, t) => 1 + GAIN * (
  0.60 * Math.sin(x * 0.014 + z * 0.009 + t * 0.05) * Math.sin(-x * 0.008 + z * 0.013 + 1.7) +
  0.40 * Math.sin(x * 0.027 - z * 0.019 - t * 0.035 + 2.4) * Math.sin(x * 0.011 + z * 0.024 + 0.9)
);

// The surge on stone samples the very same bends and wave groups.
const WAVE_COORDS = /* glsl */ `
vec2 waveCoords(vec2 p0) {
  return p0 + ${WARP.toFixed(1)} * vec2(
    0.58 * sin(p0.y * 0.031 + p0.x * 0.011 + 1.3) + 0.42 * sin(p0.x * 0.019 - p0.y * 0.023 + 4.1) + 0.24 * sin(p0.y * 0.067 - p0.x * 0.041 + 2.2) + 0.105 * sin(p0.y * 0.217 - p0.x * 0.122),
    0.58 * sin(p0.x * 0.029 - p0.y * 0.013 + 2.7) + 0.42 * sin(p0.y * 0.021 + p0.x * 0.017 + 0.6) + 0.24 * sin(p0.x * 0.061 + p0.y * 0.043 + 5.1) + 0.097 * sin(p0.x * 0.231 + p0.y * 0.153 + 0.87)
  );
}
float waveGain(vec2 p0, float t) {
  return 1.0 + ${GAIN.toFixed(2)} * (
    0.60 * sin(p0.x * 0.014 + p0.y * 0.009 + t * 0.05) * sin(-p0.x * 0.008 + p0.y * 0.013 + 1.7) +
    0.40 * sin(p0.x * 0.027 - p0.y * 0.019 - t * 0.035 + 2.4) * sin(p0.x * 0.011 + p0.y * 0.024 + 0.9)
  );
}
`;

const WALL_LAG = 0.42;
SEA_HOOK.glsl = /* glsl */ `
${WAVE_COORDS}
vec2 wallSea(vec2 p0) {
  vec2 q = waveCoords(p0);
  vec2 gain = vec2(waveGain(p0, uSwash.x), waveGain(p0, uSwash.x - ${WALL_LAG}));
  vec2 y = vec2(0.0);
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uWaveA[i];
    float ph = dot(a.xy, q) * a.z + a.w;
    y += uWaveB[i].x * vec2(sin(ph), sin(ph + uWaveB[i].z));
  }
  return y * gain;
}
`;

// The wave model in GLSL.
const WAVES_GLSL = /* glsl */ `
${WAVE_COORDS}
uniform vec4 uWaveA[${NW}]; // dir.x, dir.z, k, phase
uniform vec4 uWaveB[${NW}]; // amp, share of the pinch, phase lag for draining stone, _
uniform vec4 uPk[${NP}];    // x, z, dir.x, dir.z
uniform vec4 uPkB[${NP}];   // amp, width, halfLen, _
uniform float uPinch;
uniform float uTime;
// The long swells' own height and slope at the last point seaPoint was asked about (the shading lights them apart).
float seaSwH; vec2 seaSwG;
// Where the water that rests at p0 is now (Gerstner: it circles as each wave passes). tx and tz are how that
// point moves when p0 moves a metre along x or z: their cross product is the normal, and where they close
// up the water is being pinched into a crest. pk is how near the crest of a breaker this is (0..1).
vec3 seaPoint(vec2 p0, out vec3 tx, out vec3 tz, out float pk) {
  vec2 q = waveCoords(p0);
  float m = waveGain(p0, uTime);
  float y = 0.0; vec2 d = vec2(0.0); vec2 g = vec2(0.0); vec3 f = vec3(0.0); pk = 0.0;
  seaSwH = 0.0; seaSwG = vec2(0.0);
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uWaveA[i];
    float A = uWaveB[i].x * m;
    float ph = dot(a.xy, q) * a.z + a.w;
    float s = sin(ph), c = cos(ph), ak = A * a.z, pm = uWaveB[i].y;   // pm: this wave's share of the pinch
    y += A * s;
    d += a.xy * (A * c * pm);
    g += a.xy * (ak * c);
    f += vec3(a.x * a.x, a.x * a.y, a.y * a.y) * (ak * s * pm);
    if (i < 2) { seaSwH += A * s; seaSwG += a.xy * (ak * c); }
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
${NOISE_GLSL}
uniform vec4 uSwash;
uniform sampler2D uCoast;
uniform vec4 uCoastC, uCalm;
varying vec3 vWorld;
varying vec2 vP0;
varying float vWash;

void main() {
  vec2 p0 = (modelMatrix * vec4(position, 1.0)).xz;
  vec3 tx, tz; float pk;
  vec3 P = seaPoint(p0, tx, tz, pk);
  // A shallow bore travels shoreward along the distance field. Lift the
  // mesh on the sand itself so the intersection with the beach advances.
  vWash = 0.0;
  if (uCoastC.w > 0.5) {
    vec2 uv = vec2(P.x - uCoastC.x, uCoastC.y - P.z) / uCoastC.z + 0.5;
    vec2 dc = max(uCalm.xy - P.xz, P.xz - uCalm.zw);
    float exposed = smoothstep(-1.0, 4.0, max(dc.x, dc.y));
    if (exposed > 0.0 && all(lessThan(abs(uv - 0.5), vec2(0.47)))) {
      vec4 c = texture2D(uCoast, uv);
      float d = c.r * 48.0;
      float beach = (1.0 - c.b) * smoothstep(0.04, 0.56, c.a) * exposed;
      // Use the incoming front and draining film's phase on the sand.
      float phase = fract(swashPh(P.xz, uTime) + d * 0.085);
      float pulse = swashUp(phase);
      vWash = beach * (1.0 - smoothstep(0.2, 4.8, d)) * pulse;
    }
  }
  // Keep wave crests from clipping up through the floorboards of open hulls
  for (int i = 0; i < ${NH}; i++) {
    vec4 hb = uHullB[i];
    if (hb.w <= 0.0) continue;
    vec4 ha = uHull[i];
    vec2 q = P.xz - ha.xy;
    float lz = dot(q, ha.zw);
    float lx = dot(q, vec2(ha.w, -ha.z));
    float nz = lz / max(hb.x, 0.2);
    vWash *= smoothstep(0.98, 1.42, length(vec2(lx / max(hb.y, 0.2), nz)));
    if (abs(nz) < 1.05 && abs(lx) < hb.y * 1.15) {
      float wid = hb.y * (1.0 - 0.55 * smoothstep(0.1, 1.0, nz) - 0.12 * smoothstep(0.3, 1.0, -nz));
      float inside = 1.0 - smoothstep(0.62, 0.90, length(vec2(lx / max(wid, 0.05), nz)));
      P.y -= inside * (1.35 + hb.y * 0.35) * hb.w;
    }
  }
  P.y += vWash * uSwash.y * 0.75;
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
uniform vec4 uTide;        // each sea's own colour, in broad drifting patches (rgb), and how strongly they show (a)
uniform vec3 uFoam;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uSkyCol;
uniform vec3 uViewDir;
uniform float uNight;
// The eye the lighthouse beam's glints are seen from: xz the middle of the view, y its height.
uniform vec4 uEye;
uniform vec4 uBeam;        // Saltwhistle Light's sweep: x, z of the lamp, the beam's bearing, how bright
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
uniform vec4 uLook;        // phase I weather look (see Sea): x big sea, y whitecaps, z gust now, w darkening
uniform vec4 uLook2;       // x glassy calm, y spray, z squall, w rain veil
uniform float uWindRun;    // metres the wind has blown: spume streaks run downwind in the wind's own frame
uniform float uPix;
uniform vec4 uTune;        // trial knobs: x more glitter, y more whitecaps, z deeper blue, w stronger ripples
uniform float uStyle;      // 6 = HD sea, 0..5 = earlier looks
uniform vec4 uIsles[${NI}]; // x, z, radius, beach(0..1)
uniform vec4 uHull[${NH}];  // x, z, sin(heading), cos(heading)
uniform vec4 uHullB[${NH}]; // half length, half beam, speed, on
uniform vec4 uSwimA[${NS}]; // swimming animals (ducks, swan, turtle): x, z, sin(heading), cos(heading)
uniform vec4 uSwimB[${NS}]; // radius (m), wake length (m), strength, active
uniform sampler2D uWake;    // the wake map: r breaking crests, g churned water, b crest lift, a hollow
uniform vec3 uWakeC;        // its centre x, z and width in metres
uniform sampler2D uCoast;   // distance to land, bulk, floating fraction and sand
uniform sampler2D uBed;     // alpha stores ground elevation / 2 m
uniform vec4 uCoastC;       // its centre x, z, width in metres, and 1 once it has been drawn
uniform vec4 uShelf;        // this sea's shelf: x width off rock (m), y width off a beach (m), z how much deeper the open water is (m)
uniform sampler2D uSim;     // 2D GPU wave-equation physics heightfield: r current height, g previous height
uniform vec4 uSimC;         // its centre x, z, width (m), one texel in uv
uniform sampler2D uReflTex; // half-res planar mirror reflection render target (premultiplied RGB, alpha = 1 on reflected geometry)
uniform mat4 uReflMat;      // reflCam.projectionMatrix * reflCam.matrixWorldInverse
uniform float uReflStr;     // reflection visibility (weather-modulated)
uniform float uReflOn;      // 1 when planar reflection target is populated
uniform vec4 uQuay[${NQ}];  // centre x, z, half x, signed half z (negative for timber on piles)
uniform vec4 uCalm;         // x0, z0, x1, z1: sheltered box with no shore breakers (the harbour basin)
varying vec3 vWorld;
varying vec2 vP0;
varying float vWash;
${WAVES_GLSL}
${NOISE_GLSL}
${LAMP_GLSL}

// Isotropic unit-gradient hash (no sin() overflow on large world coordinates)
vec2 gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  vec2 h = fract((p3.xx + p3.yz) * p3.zy);
  float a = h.x * 6.2831853;
  return vec2(cos(a), sin(a));
}

// C2-continuous quintic 2D gradient noise returning vec3(value in [-1, 1], dVal/dx, dVal/dy)
vec3 gNoiseD(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = gHash(i);
  vec2 gb = gHash(i + vec2(1.0, 0.0));
  vec2 gc = gHash(i + vec2(0.0, 1.0));
  vec2 gd = gHash(i + vec2(1.0, 1.0));
  float va = dot(ga, f);
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));
  float k0 = va;
  float k1 = vb - va;
  float k2 = vc - va;
  float k3 = va - vb - vc + vd;
  float val = k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
  vec2 grad = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
            + du * (u.yx * k3 + vec2(k1, k2));
  return vec3(val, grad);
}

// Short waves travel in the continuous wind frame (metres). Each band has
// its own heading, wavelength and phase velocity. Let long waves carry and
// compress the little ones, then bend their fronts with the local current.
uniform sampler2D uShortWaves;
uniform vec4 uShortPhase;
uniform vec4 uShortFrame;
uniform vec3 uLineEnd;     // x, z and glare suppression around the fishing float
vec2 band(vec2 p, vec2 axis, float span, float phase) {
  mat2 basis = mat2(axis, vec2(-axis.y, axis.x));
  vec2 uv = (p * basis) / span - vec2(phase, 0.0);
  vec2 slopes = texture2D(uShortWaves, uv).rg * (255.0 / 32.0) - 4.0;
  return basis * slopes;
}

vec2 shortWaves(vec2 p, vec2 wind, vec2 offset) {
  mat2 frame = mat2(wind, vec2(-wind.y, wind.x));
  vec2 q = p + (offset * frame) * 0.63;
  // Currents stretch the wave trains into travelling patches. The
  // detuning is in metres, so zooming never re-seeds the waves.
  vec3 bend = gNoiseD(q * 0.16 + uDrift * 0.038);
  vec3 eddy = gNoiseD(q * 0.051 - uDrift * 0.016 + 8.5);
  q += vec2(eddy.x, eddy.z * 0.36) * 2.35;
  q += vec2(bend.x, 0.32 * bend.y) * 1.04;
  vec2 a = band(q, vec2(0.988, 0.154), 31.7, uShortPhase.x);
  vec2 b = band(q + 0.072 * a, vec2(0.924, -0.382), 15.3, uShortPhase.y);
  vec2 c = band(q + 0.041 * b, vec2(0.966, 0.259), 7.2, uShortPhase.z);
  vec2 d = band(q + 0.028 * b, vec2(0.819, -0.574), 3.6, uShortPhase.w);
  float chop = smoothstep(-0.42, 0.45, eddy.x + 0.3 * bend.x);
  return frame * (0.075 * a + 0.061 * b + (0.046 * c + 0.028 * d) * (0.57 + 0.72 * chop));
}

float fbm(vec2 p) {
  return sN(p) * 0.6 + sN(p * 2.1 + 7.3) * 0.3 + sN(p * 4.3 + 1.7) * 0.1;
}
// Lacy foam (legacy styles): 1 where there is froth, with holes that drift.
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
// One cell of the glitter: a small facet on the water that rocks about slowly (each at its own rate and phase), and
// flashes for the moment it throws the light at the eye (H). Nothing is re-rolled and nothing sits on the pixel grid:
// cells are fixed sizes in metres (cellSteps), and the flash comes and goes smoothly as the facet turns through.
// Facets rock more along the light's bearing (az) than across it, so the glitter runs out in a path, not a disc.
float facetGlint(vec2 p, float cell, vec3 N, vec3 H, vec2 az, float pxc) {
  vec2 q = p / cell, gc = floor(q), f = fract(q) - 0.5;
  float h1 = sH(gc), h2 = sH(gc + 5.3), h3 = sH(gc + 9.1), h4 = sH(gc + 2.7);
  float a = uTime * (0.6 + 1.4 * h1) * (h2 > 0.5 ? 1.0 : -1.0) + h2 * 37.0 + h4 * 11.0;
  vec2 t = vec2(cos(a), sin(a)) * (0.04 + 0.2 * h3);
  vec2 tw = az * (t.x * 1.7) + vec2(-az.y, az.x) * (t.y * 0.5);
  vec3 Nf = normalize(N + vec3(tw.x, 0.0, tw.y));
  float hit = smoothstep(0.9955, 0.9995, dot(Nf, H));
  vec2 c = (vec2(h3, h4) - 0.5) * 0.45;
  float rad = 0.1 + 0.08 * h4;
  float spot = 1.0 - smoothstep(rad, rad + max(0.05, pxc * 1.3), length(f - c));
  return hit * spot;
}
// A random arrival time per patch and a new centre for every impact.
// The complete wavelet dies inside its patch before the next drop falls.
vec2 rainSlope(vec2 p, float span, float rate, float amount) {
  vec2 cell = floor(p / span);
  float clock = uTime * rate + sH(cell + 73.9);
  float age = fract(clock);
  vec2 id = cell + mod(floor(clock), 256.0) * vec2(4.79, 8.27);
  vec2 q = fract(p / span) - 0.5 - (vec2(sH(id), sH(id + 31.3)) - 0.5) * 0.51;
  float d = length(q);
  float front = d - 0.238 * age;
  float a = smoothstep(0.0, 0.09, age) * (1.0 - smoothstep(0.2, 0.91, age));
  float width = 0.022 + 0.38 * uPix / span;
  float r = front / width;
  return (q / max(d, 0.025)) * (0.19 * r * exp(-r*r) * a * amount);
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

// Sea foam: solid where it is thick, thinning into a lace of curving streaks with small holes eaten out of it. No
// cells: the streaks are the zero lines of drifting noise. dens 0 (none) .. 1 (solid).
float foamLace(vec2 p, float t, float dens, float pix) {
  vec2 d1 = vec2(t * 0.11, -t * 0.07);
  float a = gNoiseD(p * 0.83 + d1).x;
  float b = gNoiseD(p * 1.97 - d1 * 1.3 + 7.3).x;
  float c = pix < 0.16 ? gNoiseD(p * 4.9 + d1 * 2.1 + 3.1).x * (1.0 - smoothstep(0.08, 0.16, pix)) : 0.0;
  float veins = 1.0 - abs(a * 1.25 + b * 0.5) * 1.9;
  float v = veins * 0.6 + b * 0.34 + c * 0.3 + 0.2;
  float th = 1.02 - clamp(dens, 0.0, 1.0) * 1.3;
  float w = max(0.09, fwidth(v) * 0.9);
  return smoothstep(th - w, th + w, v);
}

// High-resolution organic webbed sea foam (fine frothy cellular lace with smooth anti-aliased edges)
float webFoam(vec2 p, float t, float dens) {
  float n1 = gNoiseD(p * 1.35 + vec2(t * 0.16, -t * 0.11)).x * 0.5 + 0.5;
  float n2 = gNoiseD(p * 3.15 - vec2(t * 0.13, t * 0.09) + 7.3).x * 0.5 + 0.5;
  float cell = smoothstep(0.015, 0.22, caust(p * 1.95 + (n1 - 0.5) * 0.65, t * 0.42));
  float v = mix(n1 * 0.56 + n2 * 0.44, 1.0 - cell * 0.72, 0.36);
  float thr = 0.74 - clamp(dens, 0.0, 1.0) * 0.48;
  return smoothstep(thr - 0.095, thr + 0.095, v);
}

void main() {
  float sPaint = step(5.5, uStyle);                        // 6: HD physically reactive sea
  // Continuous world coordinates for HD style (zero pixel-grid noise blocking); legacy styles snap to uPix.
  vec2 wp = vWorld.xz;
  vec2 p = mix(floor(wp / uPix) * uPix, wp, sPaint);
  // screen-aligned coordinates: r.x runs right, r.y runs toward the camera
  vec2 r = vec2((p.x - p.y) * 0.7071, (p.x + p.y) * 0.7071);
  // World-anchored 4x4 dither (for legacy styles 0..5)
  float dth = bayer4(floor(vec2(r.x, r.y * 0.6157) / uPix));

  // --- the surface under this pixel, worked out exactly: height, lean, and how hard it is pinched ---
  vec3 tx, tz; float pkE;
  vec3 P = seaPoint(vP0, tx, tz, pkE);
  vec3 N = normalize(cross(tz, tx));
  // Include the local bend and wave-group envelope in the reflection.
  // Take the derivative of the analytic surface, not the triangles.
  vec3 actual = cross(dFdx(P), dFdy(P));
  if (sPaint > 0.5 && abs(actual.y) > 1e-9) N = normalize(actual * sign(actual.y));
  float fold = 1.0 - (tx.x * tz.z - tx.z * tz.x);                    // 0 on open water, towards 1 where a crest is drawn thin
  // height, in the sea's own measure: troughs -, crests +. Measured on the wind waves alone: the long swells under them
  // are shaded apart (below), so a gale's hills never wash out the crests riding on them.
  float hS = (P.y - seaSwH) / max(uHrms, 0.02);
  // The light that models the waves comes from the sun/moon side (HD stays decoupled from rotating windDir so wave shading never turns with the wind).
  vec2 Lsun = normalize(uSunDir.xz + vec2(1e-4));
  vec2 L = sPaint > 0.5 ? Lsun : normalize(Lsun * 0.6 - uWind);
  // lean to the light, in the sea's own measure: the wind waves' lean only (the swells' broad slope is added back as
  // a shading of its own, so it never floods whole hillsides into one lit or one shaded tone)
  float fS = clamp(dot(N.xz / max(N.y, 0.3) + seaSwG, L) / max(uSteep, 0.003), -3.0, 3.0);

  // --- one calm colour; a shade brighter on the slope facing the light, a shade darker on the slope behind ---
  float lit = edge(0.6, fS), shade = 1.0 - edge(-0.6, fS);
  float toneQ = (1.0 - shade + lit) * 0.5;
  float storm = clamp((uAmp - 0.15) / 1.7, 0.0, 1.0);
  float glint = edge(1.05, fS) * edge(mix(0.33, 0.24, storm), fold);   // pinched hard, and leaning to the light: the lit lip of a crest

  // --- shelter / quay distance / island shallows (evaluated upfront so HD Beer-Lambert depth uses exact bathymetry) ---
  float open = 1.0 - step(uCalm.x, p.x) * step(uCalm.y, p.y) * step(p.x, uCalm.z) * step(p.y, uCalm.w);
  float dQ = 1e3, dWall = 1e3;
  for (int i = 0; i < ${NQ}; i++) {
    vec4 qb = uQuay[i];
    if (qb.z <= 0.0) continue;
    // A deck casts a shadow, but the wave travels underneath it.
    vec2 dq = abs(p - qb.xy) - abs(qb.zw);
    float dist = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0);
    dQ = min(dQ, dist);
    if (qb.w > 0.0) dWall = min(dWall, dist);
  }
  float shallow = 0.0;
  float shore = 0.0, beachWave = 0.0, beachHump = 0.0;
  float shoreRim = 0.0;
  // --- the coast (default look): how far the land is, which way, and whether it is a beach, from the coast map ---
  float cD = 48.0, sandK = 0.0, bulkK = 1.0, floK = 0.0, shelfX = 9.0, depthC = 14.0;
  bool coastMap = sPaint > 0.5 && uCoastC.w > 0.5;
  // The harbour basin's water blends out into the sea's over ~30 m past its box, so the box never shows as an edge.
  vec2 dCalm = max(uCalm.xy - p, p - uCalm.zw);
  float openC = coastMap ? smoothstep(-4.0, 30.0, max(dCalm.x, dCalm.y)) : open;
  if (coastMap) {
    vec2 cuv = vec2(wp.x - uCoastC.x, uCoastC.y - wp.y) / uCoastC.z + 0.5;
    float inMap = smoothstep(0.0, 0.03, min(min(cuv.x, 1.0 - cuv.x), min(cuv.y, 1.0 - cuv.y)));
    if (inMap > 0.0) {
      vec4 cs = texture2D(uCoast, cuv);
      cD = mix(48.0, cs.r * 48.0, inMap);
      sandK = cs.a * inMap;
      bulkK = mix(1.0, cs.g * 0.5, inMap);
      floK = cs.b * inMap;
    }
    // The shelf: a beach shoals out wide and pale, a rock or an ice wall drops off close in (widths per sea, uShelf).
    float shelfW = mix(uShelf.x, uShelf.y, sandK) * mix(0.3, 1.0, smoothstep(0.04, 0.42, bulkK)) * (1.0 - floK);
    shelfX = cD / max(shelfW, 1.0);
    depthC = 0.12 + 2.6 * smoothstep(0.0, 1.0, shelfX) + uShelf.z * smoothstep(0.6, 1.5, shelfX);
    depthC = mix(depthC, 2.72 + uShelf.z, smoothstep(34.0, 47.0, cD));   // the map's far edge is always open water
    shallow = 1.0 - smoothstep(0.0, 1.45, shelfX);
    // The surf. Where the water meets the land it froths: a wash that runs up as each crest arrives (the wind waves
    // passing this very spot) and falls back as the trough comes, leaving a lace that drains away behind it. The line
    // is ragged, and it follows the real coastline, round rocks, floes and quay toes alike.
    float cw = cD + gNoiseD(wp * 0.21 + 5.0).x * 0.85 + gNoiseD(wp * 0.62 + 1.7).x * 0.3;
    float rise = clamp(hS * 0.42 + 0.5, 0.0, 1.0);
    float reach = 0.75 + (1.0 + 1.6 * min(uAmp, 2.0)) * rise * rise;
    vec2 gH = -N.xz / max(N.y, 0.3);
    float fall = smoothstep(0.0, 1.2, dot(gH, uWind) / max(uSteep, 0.003));   // the crest has just gone by: the water drains
    float wash = 1.0 - smoothstep(reach * 0.5, reach, cw);
    float lace2 = (1.0 - smoothstep(reach, reach * 2.0 + 2.0, cw)) * (0.45 + 0.55 * fall);
    shore = max(wash, lace2 * 0.7);
    // and out on the shoal the crests themselves break as they come in: froth along each arriving crest where the
    // water has grown shallow (wide off a beach, a narrow band round a rock), more of it the bigger the sea
    float shoal = (1.0 - smoothstep(0.22, 0.6, shelfX)) * smoothstep(0.2, 1.2, cw);
    float brk = shoal * smoothstep(0.3, 1.05, hS) * (0.55 + 0.45 * smoothstep(-0.4, 0.5, gNoiseD(wp * 0.13 + 9.0).x)) * smoothstep(0.04, 0.45, uAmp);
    shore = max(shore, brk * 0.82);
    // A beach keeps a surf beat of its own (swashPh, the beat its sand is washed by): a low wave gathers a few metres
    // out, runs in with a white front that grows as the water shoals, and falls on the sand as the sheet of water
    // starts up it. It always runs toward the land, whatever the wind does.
    if (sandK > 0.04 && cw < 11.5) {
      float psi = fract(swashPh(wp, uTime) + cw * 0.085);           // 1 -> 0 across a front; the land side is just under 1
      float nearK = 1.0 - smoothstep(2.5, 11.0, cw);
      float frontK = max(smoothstep(0.95, 0.998, psi), 1.0 - smoothstep(0.0, 0.16 + 0.14 * nearK, psi));
      beachWave = frontK * nearK * smoothstep(0.04, 0.5, sandK);
      beachHump = smoothstep(0.62, 0.96, psi) * nearK * smoothstep(0.04, 0.5, sandK);
      shore = max(shore, beachWave * (0.5 + 0.45 * nearK));
    }
    // A wall or a rock does not let the water run up: a crest that reaches it stops dead and goes white against it
    // (and throws its spray: world/surf.js).
    float hardK = (1.0 - smoothstep(0.1, 0.5, sandK)) * (1.0 - floK);
    float slam = hardK * smoothstep(0.52, 0.95, rise) * (1.0 - smoothstep(0.2, 1.7 + 2.0 * min(uAmp, 1.6), cw)) * smoothstep(0.02, 0.18, uAmp);
    shore = max(shore, slam);
    shoreRim = (1.0 - smoothstep(0.0, reach + 1.6, cw)) * 0.8;
  } else {
    for (int i = 0; i < ${NI}; i++) {
      vec4 isl = uIsles[i];
      if (isl.z <= 0.0) continue;
      float d = length(p - isl.xy) - isl.z;
      float shoreWarp = sPaint > 0.5 ? gNoiseD(p * 0.095 + isl.xy * 0.13).x * 4.8 : (sN(p * 0.11 + isl.xy) - 0.5) * 9.0;
      d += shoreWarp;
      float sh = 1.0 - smoothstep(0.0, 14.0 + isl.z * 0.35, d);
      shallow = max(shallow, sh * isl.w);
      float dn = d + (sPaint > 0.5 ? gNoiseD(p * 0.28 + isl.yx * 0.19).x * 1.55 : (sN(p * 0.33 + isl.yx) - 0.5) * 3.2);
      float wash = sin(uTime * 0.8 + isl.x + (sPaint > 0.5 ? gNoiseD(p * 0.065).x * 2.5 : sN(p * 0.07) * 5.0));
      float ring = dn - 1.3 - wash * 1.05;
      float ring2 = dn - 5.8 - sin(uTime * 0.6 + isl.z + 2.0) * 1.4;
      float rW = mix(1.5, 0.85, sPaint);
      float brkMask = sPaint > 0.5 ? smoothstep(-0.1, 0.35, gNoiseD(p * 0.32 + vec2(uTime * 0.16, 0.0)).x) : step(0.45, sN(p * 0.4 + vec2(uTime * 0.2, 0.0)));
      float f = (1.0 - smoothstep(rW * 0.28, rW, abs(ring))) + 0.65 * (1.0 - smoothstep(0.15, 0.55, abs(ring2))) * brkMask;
      float inside = step(-2.5, d);
      shoreRim = max(shoreRim, (1.0 - smoothstep(0.5, 2.0, abs(ring))) * inside);
      shore = max(shore, f * inside);
    }
  }
  float exposed = coastMap ? smoothstep(-1.0, 4.0, max(dCalm.x, dCalm.y)) : open;
  shore *= mix(0.36, 1.0, exposed); shoreRim *= exposed;

  // --- 2D GPU wave-equation physics heightfield sampling ---
  vec2 simGrad = vec2(0.0);
  float hSim = 0.0;
  if (sPaint > 0.5) {
    vec2 suv = (wp - uSimC.xy) / uSimC.z + 0.5;
    if (suv.x > 0.015 && suv.y > 0.015 && suv.x < 0.985 && suv.y < 0.985) {
      float se = uSimC.w;
      float sFade = smoothstep(0.015, 0.09, min(min(suv.x, 1.0 - suv.x), min(suv.y, 1.0 - suv.y)));
      float hC = texture2D(uSim, suv).r;
      float hL = texture2D(uSim, suv - vec2(se, 0.0)).r;
      float hR = texture2D(uSim, suv + vec2(se, 0.0)).r;
      float hD = texture2D(uSim, suv - vec2(0.0, se)).r;
      float hU = texture2D(uSim, suv + vec2(0.0, se)).r;
      hSim = hC * sFade;
      simGrad = vec2(hR - hL, hU - hD) * (0.92 * sFade);
    }
  }

  // --- high-res capillary wavelets & wind-frame fields ---
  float sOcean = step(0.5, uStyle) * step(uStyle, 2.5);   // 1, 2: smooth shading
  float sAny = step(0.5, uStyle);
  float sMid = step(3.5, uStyle);                          // 4, 5, 6
  float sLook2 = step(1.5, uStyle) * step(uStyle, 2.5) + sMid;
  vec2 shortDir = uShortFrame.xy;
  vec2 wd = uWF.xy;
  vec2 pw = vec2(dot(p, wd), dot(p, vec2(-wd.y, wd.x))) + uWF.zw;    // along the wind, across it
  vec3 Nd = N;
  vec3 Nhi = N;
  vec3 Nmac = N;
  float patchy = 0.5, spark = 0.0, cap = 0.0, windWisp = 0.0, macroHue = 0.5, windGust = 0.5, gustF = 0.0, spume = 0.0;
  float swimWake = 0.0, swimTrough = 0.0, swimShade = 0.0;

  if (sPaint > 0.5) {
    // Continuous water-parting V-wake & chest collar for swimming animals (ducks, swan, sea turtle)
    vec2 swimGrad = vec2(0.0);
    for (int i = 0; i < ${NS}; i++) {
      vec4 sb = uSwimB[i];
      if (sb.w <= 0.0) continue;
      vec4 sa = uSwimA[i];
      vec2 q = wp - sa.xy;
      float maxR = sb.y + sb.x * 2.0 + 0.6;
      if (dot(q, q) > maxR * maxR) continue;
      float lz = dot(q, sa.zw);
      float lx = dot(q, vec2(sa.w, -sa.z));
      float side = abs(lx);
      float back = max(0.0, sb.x * 0.55 - lz);
      // Soft contact shadow right beneath the animal's body so it sits naturally in the water
      float bodyDist = length(vec2(lx, lz * 0.78)) - sb.x * 0.48;
      swimShade = max(swimShade, (1.0 - smoothstep(0.0, sb.x * 1.25, bodyDist)) * 0.34 * sb.z);
      // Snug breast parting collar right along the front & flanks
      float rd = length(vec2(lx / max(sb.x * 0.96, 0.05), (lz - sb.x * 0.05) / max(sb.x * 1.18, 0.06))) - 1.0;
      float collar = (1.0 - smoothstep(0.0, 0.42, abs(rd))) * smoothstep(-0.50, 0.35, lz / max(sb.x, 0.05));
      if (collar > 0.005) {
        vec2 radDir = normalize(q + vec2(1e-4));
        swimGrad += radDir * (collar * clamp(-rd, -0.6, 0.6) * 0.58 * sb.z);
        swimWake = max(swimWake, collar * 0.48 * sb.z);
      }
      // Miniature Kelvin V-wake arms with subtle organic water ripple modulation trailing smoothly behind the swimmer
      float fade = (1.0 - smoothstep(0.0, sb.y, back)) * smoothstep(0.0, sb.x * 0.85, back);
      if (fade > 0.005) {
        float cusp = sb.x * 0.66 + back * 0.38;
        float armW = max(0.065 + back * 0.052, uPix * 1.0);
        float wob = gNoiseD(wp * 2.4 - sa.zw * (uTime * 0.55)).x * (0.025 + back * 0.018);
        float c = side - cusp + wob;
        float invW = 1.0 / max(armW, 0.04);
        float pulse = 0.80 + 0.20 * sin(back * 6.8 - uTime * 3.8 + side * 3.2);
        float u1 = c * invW;
        float vCrest = exp(-u1 * u1) * fade * pulse;
        float u2 = (c + armW * 2.1) * (invW * 0.85);
        float vInner = exp(-u2 * u2) * fade * 0.44 * smoothstep(sb.x * 1.0, sb.x * 2.5, back);
        float uT = (c + armW * 1.05) * invW;
        float vTrough = exp(-uT * uT) * fade * 0.34;
        vec2 perp = vec2(sa.w, -sa.z) * (lx >= 0.0 ? 1.0 : -1.0);
        vec2 vDir = normalize(perp - sa.zw * 0.38);
        swimGrad += vDir * ((-2.0 * u1 * vCrest * 0.26 - 2.0 * u2 * vInner * 0.14) * sb.z);
        swimWake = max(swimWake, clamp(vCrest * 0.56 + vInner * 0.24, 0.0, 1.0) * sb.z);
        swimTrough = max(swimTrough, vTrough * sb.z);
      }
    }

    // Multi-scale macro currents & cat's-paw wind-gust fields (30m..180m) so zoomed-out open sea never looks repeating
    float macroA = gNoiseD(wp * 0.0056 + uDrift * 0.0022 + 2.1).x;
    float macroB = gNoiseD(wp * 0.0155 - uDrift * 0.0042 + 11.4).x;
    float macroC = gNoiseD(wp * 0.036  + uDrift * 0.0065 + 23.7).x;
    patchy = clamp(0.5 + macroA * 0.34 + macroB * 0.22 + macroC * 0.10, 0.0, 1.0);
    macroHue = clamp(0.5 + macroA * 0.42 - macroB * 0.18, 0.0, 1.0);
    windGust = smoothstep(-0.35, 0.65, gNoiseD(wp * 0.017 - uDrift * 0.011 + 37.0).x * 0.62 + gNoiseD(wp * 0.044 + uDrift * 0.008 + 5.2).x * 0.38);

    // Calm harbour water stays glassy for crisp reflections; open sea modulates texture gently across wind-gust patches
    float windCalm = mix(0.73, mix(0.80, 1.18, windGust), openC);
    // Cat's-paws: where a gust comes down on the water it roughens and darkens, and the patch runs downwind at
    // the speed of the gust (carried by uDrift, never by the wind direction times time).
    if (uLook.z > 0.01) {
      float gp = gNoiseD(wp * 0.028 - uDrift * 0.19 + 61.0).x * 0.6 + gNoiseD(wp * 0.071 - uDrift * 0.41 + 17.0).x * 0.4;
      gustF = smoothstep(0.02, 0.5, gp) * uLook.z * open;
    }
    vec2 along = vec2(dot(p, shortDir), dot(p, vec2(-shortDir.y, shortDir.x))) + uShortFrame.zw;
    vec2 capWorld = shortWaves(along, shortDir, vP0 - wp);
    capWorld *= mix(1.0, 1.4, storm) * windCalm * (1.0 + uTune.w * 0.6) * (1.0 + 0.55 * gustF) * mix(1.0, 0.58, uLook2.x);
    // Fine rain dimples refract the sky. The larger impacts come from
    // the falling streaks themselves (Fx), not a second set of white dots.
    vec2 stipple = vec2(0.0);
    if (uRain > 0.01) {
      vec2 drop = rainSlope(wp, 1.63, 1.25, uRain);
      drop += rainSlope(wp + vec2(7.1, 3.8), 1.12, 1.52, uRain * uRain);
      stipple = drop * (1.0 - smoothstep(0.054, 0.17, uPix));
    }
    vec2 totGrad = capWorld + simGrad + swimGrad + stipple;
    Nhi = normalize(N + vec3(-totGrad.x, 0.0, -totGrad.y));
    Nmac = normalize(N + vec3(-(capWorld.x * 0.084 + simGrad.x * 0.72 + swimGrad.x * 0.55), 0.0, -(capWorld.y * 0.084 + simGrad.y * 0.72 + swimGrad.y * 0.55)));
    Nd = Nhi;

    // Organic crest whitecaps: only on genuinely steep/pinched breaking crests (fixed world coordinates advected by uDrift)
    float crestBreak = smoothstep(mix(0.31, 0.20, storm), mix(0.52, 0.38, storm), fold) * smoothstep(0.28, 1.28, hS);
    float capNoise = gNoiseD(wp * 0.32 - uDrift * 0.05 + 4.1).x * 0.5 + 0.5;
    float capMask = crestBreak * smoothstep(mix(0.64, 0.34, storm) - 0.12 * uTune.y, mix(0.85, 0.60, storm) - 0.10 * uTune.y, capNoise + storm * 0.22 + (uLook.y - 0.4) * 0.3 + gustF * 0.12);
    // and the foam a breaking crest leaves behind it: it stays with the water (the same drifting field) on the crest's
    // back as the wave runs on, thinning out down the slope, so each whitecap trails a short lacy tail upwind
    vec2 gHc = -N.xz / max(N.y, 0.3);
    float backF = smoothstep(0.05, 0.9, dot(gHc, uWind) / max(uSteep, 0.003));
    float tailM = backF * smoothstep(-0.35, 0.75, hS) * (1.0 - smoothstep(0.75, 1.3, hS)) * smoothstep(0.12, 0.6, storm + uLook.y * 0.25)
                * smoothstep(mix(0.76, 0.5, storm) - 0.12 * uTune.y, mix(0.94, 0.74, storm) - 0.10 * uTune.y, capNoise + storm * 0.22 + (uLook.y - 0.4) * 0.3);
    // A pinched ripple in calm water catches light but does not break into foam.
    capMask = max(capMask, tailM * 0.4) * smoothstep(0.18, 0.60, uAmp);
    if (capMask > 0.01) {
      cap = capMask * foamLace(vec2((pw.x - uWindRun * 0.07) * 0.62, pw.y * 1.3), uTime * 0.5, 0.32 + 0.54 * capMask, uPix);
    }
    // Stormy wind-driven foam wisps (advected smoothly by uDrift without coordinate-plane rotation)
    if (storm > 0.22 && open > 0.5) {
      float streakA = gNoiseD(wp * 0.18 - uDrift * 0.06).x * 0.5 + 0.5;
      float streakB = gNoiseD(wp * 0.46 - uDrift * 0.12 + 9.2).x * 0.5 + 0.5;
      windWisp = smoothstep(0.72, 0.91, streakA * 0.62 + streakB * 0.38) * smoothstep(0.22, 0.85, storm) * (0.35 + 0.65 * smoothstep(-0.2, 1.0, hS));
    }
    // Spume: in a gale the foam blown off the crests lies in long streaks down the wind. Drawn in the wind's frame
    // (pw), carried along it by how far the wind has blown, so a turning wind turns them about the view.
    // Only in patches (a field that drifts with the water), thin, broken along their length, and strongest on the
    // backs of the crests that shed them, so they read as foam torn off the sea, not as stripes laid over it.
    if (uLook.y * storm > 0.1 && open > 0.5) {
      vec2 sq = vec2((pw.x - uWindRun) * 0.07, pw.y * 1.3);
      float field = gNoiseD(wp * 0.045 - uDrift * 0.5 + 23.0).x * 0.65 + gNoiseD(wp * 0.11 - uDrift * 0.8 + 7.0).x * 0.35;
      float patchS = smoothstep(0.05, 0.55, field);
      if (patchS > 0.01) {
        float sA = gNoiseD(sq + 3.7).x * 0.6 + gNoiseD(sq * vec2(2.3, 1.7) + 11.0).x * 0.4;
        float line = smoothstep(0.62, 0.86, sA * 0.5 + 0.5);
        float brk = smoothstep(0.35, 0.75, gNoiseD(vec2((pw.x - uWindRun) * 0.42, pw.y * 2.6) + 41.0).x * 0.5 + 0.5);
        float onBack = smoothstep(-0.2, 0.9, hS) * (0.55 + 0.45 * clamp(fold * 2.5, 0.0, 1.0));
        spume = line * brk * patchS * onBack * smoothstep(0.3, 0.95, storm) * uLook.y;
      }
    }
  } else if (sAny > 0.5) {
    patchy = fbm(p * 0.016 + uDrift * 0.008 + 3.0);
    if (sOcean > 0.5 || uSparkle > 0.001) {
      float rs = mix(1.0, 0.3, sMid);
      vec2 ra = vec2((pw.x + uTime * 0.7 * rs) * 0.7, pw.y * 1.2);
      float e = max(0.18, uPix * 1.45);
      float r0 = fbm(ra), rx = fbm(ra + vec2(e, 0.0)), rz = fbm(ra + vec2(0.0, e));
      vec2 g1 = vec2(rx - r0, rz - r0) / e;
      vec2 rb = pw * 2.3 + vec2(uTime * 0.71 * rs, 0.0) + 11.0;
      float e2 = max(0.08, uPix * 0.85);
      float q0 = sN(rb), qx = sN(rb + vec2(e2, 0.0)), qz = sN(rb + vec2(0.0, e2));
      vec2 g2 = vec2(qx - q0, qz - q0) / e2;
      vec2 gw = g1 * 0.07 + g2 * 0.02 * (1.0 - smoothstep(0.06, 0.18, uPix));
      vec2 gl = vec2(gw.x * wd.x - gw.y * wd.y, gw.x * wd.y + gw.y * wd.x);
      vec2 gr = gl * (1.0 + uTune.w);
      Nd = normalize(N + vec3(-gr.x, 0.0, -gr.y));
      if (uSparkle > 0.001) {
        float fl = dot(Nd.xz / max(Nd.y, 0.3), L) / max(uSteep, 0.003);
        vec3 gs = cellSteps(uPix * 1.5, 0.05);
        spark = glitterAt(p, gs.x, fl, storm, sMid, sLook2);
        if (gs.z > 0.001) spark = mix(spark, glitterAt(p, gs.y, fl, storm, sMid, sLook2), gs.z);
      }
    }
    vec2 cq = vec2(pw.x * 0.3, pw.y * 0.8) - vec2(uTime * mix(0.07, 0.025, sMid), 0.0);
    float cn = fbm(cq) * 0.65 + fbm(cq * 2.7 + 5.0) * 0.35;
    float th = mix(mix(0.76, 0.6, storm), mix(0.84, 0.7, storm), sLook2) - 0.08 * uTune.y + 0.07 * sMid * (1.0 - storm);
    float lift = mix(smoothstep(-0.3, 1.6, hS) * 0.16 + fold * 0.25, 0.09 + 0.05 * sin(uTime * 0.45 + sH(floor(cq * 0.7)) * 6.283), sMid);
    float capA = step(th, cn + lift);
    if (capA > 0.0) {
      float capB = step(th + 0.035, cn + lift);
      cap = capA * mix(0.55, 1.0, capB) * lace(pw * 1.4 + vec2(uTime * mix(0.2, 0.06, sMid), 0.0), uTime * mix(0.5, 0.12, sMid));
    }
  }

  vec3 col;
  vec3 V = normalize(uViewDir);
  vec3 sDir = normalize(uSunDir);
  float depthM = 14.0;

  if (sPaint > 0.5) {
    // --- Stylized painterly HD water: Beer-Lambert depth + silky soft-terraced swell shading ---
    // Harbour basin is dredged deeper in the middle (rich emerald-teal so planar reflections & ripples pop)
    // while shoaling naturally to bright sunlit turquoise along quay steps & outer sandy beaches.
    // Depth: out at sea from the coast map (the shelf off each beach, rock or floe), in the harbour basin from the quays.
    float quayShoal = 1.0 - smoothstep(0.0, 5.5, max(min(dQ, cD), 0.0));
    float basinDepth = mix(4.8, 1.35, quayShoal);
    float hdShallow = mix(quayShoal * 0.55, shallow, openC);
    depthM = mix(basinDepth, coastMap ? depthC : 14.0, openC);
    if (!coastMap && hdShallow > 0.001) depthM = min(depthM, mix(9.5, 0.25, pow(clamp(hdShallow, 0.0, 1.0), 0.88)));
    vec3 trans = exp(-depthM * vec3(0.42, 0.16, 0.072));

    // Keep the broad faces legible beneath the short-wave reflections.
    float fR = clamp(dot(Nmac.xz / max(Nmac.y, 0.3) + seaSwG, L) / max(uSteep, 0.003), -2.6, 2.6);   // wind waves' lean (swells shaded apart)
    float shadeBand = 1.0 - smoothstep(-1.15, -0.22, fR);
    float litBand   = smoothstep(0.28, 1.18, fR);
    // Distinguish the short ripples from the slope of the swell underneath.
    // Light the facets within each face without washing out the troughs.
    float ripple = clamp(dot(Nhi.xz - Nmac.xz, L) * 5.0, -1.0, 1.0);
    float trough = mix(0.42, 1.17, smoothstep(-1.2, 1.2, hS));

    vec3 deepTint = mix(uDeep * vec3(0.78, 0.84, 0.92), uDeep * vec3(0.84, 0.94, 0.90), macroHue);
    // Phase I: each sea's own colour comes up in broad patches that drift with the water (kelp-brown in the Kelp
    // Deeps, ultramarine in the Open Blue, slate in Storm Reach...), so a sea can be known by its colour alone.
    float tideP = 0.0;
    if (uTide.a > 0.001 && open > 0.01) {
      float tf = gNoiseD(wp * 0.011 + uDrift * 0.003 + 71.0).x * 0.65 + gNoiseD(wp * 0.029 - uDrift * 0.005 + 13.0).x * 0.35;
      tideP = smoothstep(-0.1, 0.4, tf) * uTide.a * open;
    }
    // The water itself, by depth: the sea's own deep colour offshore, a band of green-blue over the shelf's edge, and
    // (below) the bed showing through near the land. Open water keeps its broad lighter and darker fields.
    float deepK = coastMap ? mix(1.0, smoothstep(1.8, 9.5, depthM), openC) : 1.0;
    vec3 shelfCol = mix(uLight, uMid, 0.42);
    vec3 pelagic = mix(deepTint, uMid, 0.16 + 0.5 * smoothstep(0.12, 0.88, patchy));
    pelagic = mix(shelfCol * vec3(0.38, 0.90, 0.63), pelagic * vec3(0.20, 0.42, 0.42), deepK) * trough;
    col = mix(pelagic, mix(shelfCol * 0.72, deepTint * vec3(0.22, 0.34, 0.29), deepK), shadeBand * 0.60);
    col = mix(col, mix(uMid, uLight, 0.30) * vec3(0.68, 1.0, 0.80), litBand * mix(0.055, 0.115, windGust));
    col *= 1.0 + ripple * mix(0.08, 0.32, openC) * (1.0 - 0.55 * storm);
    // Phase I: the long swells read as broad hills, lit on the face toward the light and shaded behind, with deeper
    // blue in their troughs and a paler, greener sheen near their tops. Nothing of this in a sea without swell.
    float bigS = uLook.x * open;
    if (bigS > 0.001) {
      float swL = clamp(-dot(seaSwG, L) * 7.0, -1.0, 1.0);                      // the face toward the light +
      float swN = clamp(seaSwH / max(0.35, 1.8 * uLook.x), -1.0, 1.0);          // crest +, trough -
      col *= 1.0 + 0.26 * swL * smoothstep(0.0, 0.3, bigS);
      col = mix(col, deepTint * 0.8, smoothstep(0.1, 1.0, -swN) * 0.22 * bigS);
      col = mix(col, mix(uMid, uLight, 0.5), smoothstep(0.1, 1.0, swN) * 0.2 * bigS);
    }
    col *= 1.0 - 0.08 * gustF;
    // the sea's own colour in its patches: the hue changes, the light and shade of the waves stay as they are
    if (tideP > 0.001) {
      float lc = dot(col, vec3(0.299, 0.587, 0.114)), lt = max(dot(uTide.rgb, vec3(0.299, 0.587, 0.114)), 0.02);
      col = mix(col, uTide.rgb * min(lc / lt, 3.0), tideP * deepK);
    }

    // The bed through the water. In the harbour basin the old translucent emerald-teal; off a beach pale sand with
    // small ripples, off rock and ice a darker bed with stones and weed; and it fades into the blue with depth.
    float bedVis = clamp((trans.g * 0.62 + trans.r * 0.38) * mix(0.46, 0.92, hdShallow), 0.0, 0.88);
    vec2 refrP = wp - Nhi.xz * (0.30 + 0.22 * clamp(depthM * 0.25, 0.0, 1.0));
    vec3 harbourBed = mix(uMid * vec3(0.70, 0.96, 1.00), uShallow * vec3(1.02, 1.08, 1.00), clamp(hdShallow * 1.15 + trans.r * 0.42, 0.0, 1.0));
    float bedTex = gNoiseD(refrP * 0.22 + 3.0).x * 0.35 + gNoiseD(refrP * 0.60 + 14.0).x * 0.15 + 0.5;
    harbourBed *= mix(0.92, 1.04, smoothstep(0.25, 0.78, bedTex));
    vec3 bed = harbourBed;
    if (coastMap && openC > 0.01) {
      float ripl = gNoiseD(vec2(refrP.x + refrP.y, refrP.y - refrP.x) * vec2(0.9, 0.35) + 31.0).x;   // sand ripples
      vec3 sandBed = mix(uShallow, uLight, 0.25) * vec3(1.0, 1.04, 1.0) * (0.93 + 0.07 * ripl * (1.0 - smoothstep(0.08, 0.3, uPix)));
      vec3 rockBed = mix(uMid * vec3(0.66, 0.80, 0.72), uShallow * 0.7, 0.3);
      float reef = gNoiseD(refrP * 0.089 + 12.4).x;
      float stones = smoothstep(0.52, 0.72, bedTex + reef * 0.45) * (1.0 - sandK * 0.6);
      vec3 coastBed = mix(rockBed, sandBed, clamp(sandK * 1.25, 0.0, 1.0));
      coastBed *= vec3(0.60, 0.90, 0.70);
      coastBed = mix(coastBed, rockBed * vec3(0.32, 0.56, 0.49), stones * 0.85);
      bed = mix(harbourBed, coastBed, openC);
    }
    col = mix(col, bed * (0.86 + 0.18 * (litBand - shadeBand * 0.5)), bedVis);

    // Caustics: thin curving lines of sunlight focused by the waves, on the bed wherever it shows, strongest in the
    // shallows and gone under cloud, at night and in deep water. Drawn from the zero lines of two warped noise
    // fields (they never close into tiles), no thinner than a pixel, fading out as you zoom away.
    float sunVis = (1.0 - uNight * 0.92) * (1.0 - uCloud * 0.55) * (1.0 - uIce * 0.4);
    float caustK = clamp(bedVis * 0.92, 0.0, 0.68) * sunVis * mix(0.6, 1.0, openC);
    if (caustK > 0.02) {
      vec2 cq = refrP / 1.35;
      float px = uPix / 1.35;
      vec2 cw2 = cq + vec2(gNoiseD(cq * 0.45 + vec2(uTime * 0.05, 1.3)).x, gNoiseD(cq * 0.45 + vec2(7.9, -uTime * 0.045)).x) * 0.75;
      float ca = gNoiseD(cw2 + vec2(uTime * 0.13, -uTime * 0.08)).x;
      float cb = gNoiseD(cw2 * 1.63 + vec2(-uTime * 0.1, uTime * 0.14) + 3.7).x;
      float la = 1.0 - smoothstep(0.0, max(0.075, px * 1.7), abs(ca));
      float lb = 1.0 - smoothstep(0.0, max(0.065, px * 2.3), abs(cb));
      float net = (la * 0.46 + lb * 0.34 + la * lb * 0.8) * (1.0 - smoothstep(0.14, 0.45, px));
      vec3 cCol = mix(uLight, uShallow, 0.45) * mix(vec3(dot(uSunCol, vec3(0.333))), uSunCol, 0.35) * 1.3;
      col += cCol * (net * caustK * 0.4);
    }

    // Only the thin, sun-facing folds transmit extra light. A broad
    // height-based glow would follow the swell like a moving mist bank.
    float ridge = smoothstep(0.08, 0.32, fold) * smoothstep(0.35, 1.1, hS);
    float sunFace = smoothstep(-0.08, 0.27, dot(Nhi.xz, L));
    float transmit = ridge * sunFace * sunVis * smoothstep(-0.06, 0.22, sDir.y);
    vec3 through = mix(uLight, uShallow, 0.62) * vec3(0.40, 1.12, 0.98);
    float backLight = smoothstep(-0.06, 0.19, dot(Nmac.xz - Nhi.xz, V.xz));
    col += through * transmit * (0.19 + 0.25 * backLight) * (1.0 - 0.72 * storm);

    col = mix(col, uLight * 1.06, beachHump * 0.2);

    // Crisp stylized sunlit lip along the sharpest pinched wave ridges
    float crestEdge = smoothstep(0.82, 1.38, fR) * smoothstep(mix(0.31, 0.21, storm), mix(0.50, 0.38, storm), fold);
    col = mix(col, mix(uLight, uFoam, 0.52), crestEdge * mix(0.10, 0.54, storm));

    // Subtle, natural 2D physics wave-ring shading (graceful rings without blown-out glow)
    float ripLit = dot(simGrad, L) * 0.50 + hSim * 0.26;
    col *= (1.0 + clamp(ripLit * 0.16, -0.10, 0.16));
    col += mix(uLight, uFoam, 0.52) * smoothstep(0.24, 0.78, abs(hSim) * 0.55 + length(simGrad) * 0.35) * 0.06;
  } else if (uStyle > 4.5) {
    float pq = floor(patchy * 4.0 + dth) / 4.0;
    vec3 base = mix(uDeep, uMid, 0.4 + 0.45 * pq) * vec3(0.95, 1.0, 1.04);
    col = mix(mix(base, uLight, 0.36 * lit), uDeep * 0.95, 0.38 * shade);
    col = mix(col, mix(uLight, uFoam, 0.5), glint);
  } else if (sOcean > 0.5) {
    float fres = pow(1.0 - clamp(dot(Nd, V), 0.0, 1.0), 3.0);
    float bright = step(1.5, uStyle);
    float dif = clamp(dot(Nd.xz / max(Nd.y, 0.3), L) / max(uSteep, 0.003), -2.5, 2.5);
    vec3 base = mix(uDeep, uMid, 0.25 + 0.55 * patchy + 0.15 * bright);
    base = mix(base, uLight, smoothstep(0.4, 1.8, hS) * 0.3);
    base *= mix(vec3(0.78, 0.9, 1.08), vec3(0.95, 1.0, 1.04), bright);
    base *= mix(vec3(1.0), vec3(0.62, 0.8, 1.12), uTune.z);
    col = base * (1.0 + 0.11 * dif) + mix(vec3(0.35, 0.5, 0.65), vec3(0.6, 0.78, 0.95), bright) * fres * 0.55 * (1.0 - 0.6 * uTune.z);
  } else {
    col = mix(mix(uMid, uLight, 0.42 * lit), uDeep, 0.4 * shade);
    col = mix(col, mix(uLight, uFoam, mix(0.3, 0.75, max(storm, 0.6 * min(1.0, uSparkle)))), glint);
    if (sAny > 0.5) col *= 0.92 + 0.16 * floor(patchy * 3.0 + dth) / 3.0;
  }

  // Legacy style shallows & caustics (uStyle 0..5)
  if (sPaint < 0.5) {
    float shBand = floor(clamp(shallow, 0.0, 0.999) * 5.0 + dth) / 5.0;
    vec3 shCol = uShallow * (0.78 + 0.32 * toneQ);
    col = mix(col, shCol, shBand * 0.86);
    if (shallow > 0.3) {
      float bed = step(0.62, sN(p * 0.23 + 3.0) * 0.7 + sN(p * 0.9) * 0.3);
      col = mix(col, uMid * 0.88, bed * 0.3 * smoothstep(0.3, 0.75, shallow));
    }
    float k = 0.52 * shallow * (1.0 - uIce * 0.6);
    if (k > 0.01) {
      vec2 wq = p + (vec2(sN(p * 0.35 + uTime * 0.05), sN(p * 0.35 + 19.0 - uTime * 0.04)) - 0.5) * 2.4;
      float c1 = caust(wq / 2.6, uTime * 0.55);
      float line = step(c1, max(0.045, uPix * 0.32));
      if (shallow > 0.15) line = max(line, step(caust(wq / 1.55 + 7.0, uTime * 0.7), max(0.05, uPix * 0.5)) * smoothstep(0.15, 0.5, shallow));
      col = mix(col, uLight * 1.25, line * k);
    }
  }

  // --- foam: organic cellular webbing on breakers, shores, wakes and steep crests ---
  float rim = 0.0;
  float foam = edge(0.95, pkE);
  rim = max(rim, shoreRim * 0.68);
  if (shore > 0.12) {
    float shoreBreak = 0.52 + 0.48 * (gNoiseD(p * 0.18 + vec2(uTime * 0.07, -uTime * 0.05)).x * 0.5 + 0.5);
    float sf = sPaint > 0.5 ? foamLace(wp * 1.5 + 5.0, uTime * 0.8, shore * shoreBreak * 0.76, uPix) * smoothstep(0.14, 0.6, shore) : step(0.5, shore) * lace(p * 1.3, uTime * 1.4);
    if (coastMap) {
      // A white lip at the moving contact line, with torn foam in its wake.
      vec2 uv = vec2(wp.x - uCoastC.x, uCoastC.y - wp.y) / uCoastC.z + 0.5;
      float bed = textureLod(uBed, uv, 0.0).a * 2.0;
      float grain = gNoiseD(wp * 2.4 + uTime * 0.37).x;
      float lip = (1.0 - smoothstep(0.005, 0.14, vWorld.y - bed + grain * 0.048)) * smoothstep(0.02, 0.12, bed);
      float streak = gNoiseD(wp * 0.96 - uDrift * 0.13).x;
      float froth = smoothstep(0.35, 0.8, vWash + grain * 0.22 + streak * 0.26);
      sf = max(sf * (0.72 + 0.28 * vWash), max(froth * 0.84, lip * shore));
      rim = max(rim, 0.75 * vWash);
    }
    foam = max(foam, sf);
  }
  foam = max(foam, cap * open * (1.0 - shallow));
  if (windWisp > 0.01) foam = max(foam, windWisp * 0.42 * (1.0 - shallow));
  if (spume > 0.01) foam = max(foam, spume * 0.34 * (1.0 - shallow));
  // Only major impacts (whales, rogue waves, lightning) foam on the heightfield
  if (sPaint > 0.5) foam = max(foam, smoothstep(0.58, 1.05, abs(hSim)) * 0.32 * webFoam(wp * 2.2, uTime * 1.2, 0.65));

  // --- hulls: contact shadow, froth line along moving hulls, and dynamic wake ---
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
    float fwd = step(0.0, hb.z) * step(0.08, sp);
    if (abs(lz) > hb.x * 2.6 + 6.0 || abs(lx) > hb.y * 3.0 + 6.0) continue;
    float nz = lz / hb.x;
    float wid = hb.y * (1.0 - 0.55 * smoothstep(0.1, 1.0, nz) - 0.12 * smoothstep(0.3, 1.0, -nz));
    float d = (length(vec2(lx / max(wid, 0.05), nz)) - 1.0) * min(hb.y, hb.x) * 1.15;
    float wob = sPaint > 0.5 ? gNoiseD(p * 1.2 + uTime * 0.45).x * 0.22 : (sN(p * 1.4 + uTime * 0.5) - 0.5) * 0.5;
    hullShade = max(hullShade, (1.0 - smoothstep(0.0, 0.5 + hb.y * 0.5, d)) * hb.w);
    float hs = clamp(hb.y * 0.55, 0.22, 1.0);
    wob *= hs;
    float moveK = smoothstep(0.06, 0.42, sp);
    float chopLap = smoothstep(0.8, 1.45, uAmp) * 0.25;
    float hullAct = clamp(moveK + chopLap, 0.0, 1.0);
    float bowPile = smoothstep(0.2, 1.0, nz) * sp * fwd;
    float ringW = hs * (0.14 * hullAct + 0.48 * sp + 0.9 * bowPile) + uAmp * 0.08 * hullAct;
    d += max(nz - 1.0, 0.0) * hb.x * 0.7 * fwd;
    if (sPaint > 0.5) {
      float fr = (1.0 - smoothstep(ringW * 0.45, ringW + 0.16, d + wob)) * smoothstep(-0.35, -0.05, d) * hullAct;
      rim = max(rim, (1.0 - smoothstep(ringW, ringW + 0.38 * hs, d + wob)) * smoothstep(-0.35, -0.05, d) * hb.w * 0.58 * moveK);
      foam = max(foam, fr * webFoam(p * 1.5, uTime * 1.5, 0.62 + 0.3 * sp) * hb.w);
      foam = max(foam, (1.0 - smoothstep(ringW * 0.25, ringW * 0.65, d + wob)) * smoothstep(-0.35, -0.05, d) * bowPile * hb.w);
      float ridge = ringW + hs * (0.25 + 0.5 * sp);
      hullLift = max(hullLift, (1.0 - smoothstep(ridge * 0.85, ridge + 0.18, d + wob)) * smoothstep(ringW * 0.65, ringW * 1.0, d + wob) * smoothstep(-0.3, 0.4, nz) * sp * fwd * hb.w);
      hullTrough = max(hullTrough, (1.0 - smoothstep(ringW + hs * 0.45, ringW + hs * 0.82, d + wob)) * smoothstep(ringW * 0.65, ringW * 1.0, d + wob) * (1.0 - smoothstep(-0.6, 0.0, abs(nz + 0.2) - 0.35)) * sp * fwd * hb.w);
    } else {
      float fr = step(d + wob, ringW) * step(-0.35, d) * hullAct;
      rim = max(rim, step(d + wob, ringW + 0.36 * hs) * step(-0.35, d) * hb.w * 0.65 * moveK);
      foam = max(foam, fr * lace(p * 1.6, uTime * 1.7) * hb.w);
      foam = max(foam, step(d + wob, ringW * 0.6) * step(-0.35, d) * bowPile * hb.w);
      float ridge = ringW + hs * (0.25 + 0.5 * sp);
      hullLift = max(hullLift, step(d + wob, ridge) * step(ringW * 0.8, d + wob) * smoothstep(-0.3, 0.4, nz) * sp * fwd * hb.w);
      hullTrough = max(hullTrough, step(d + wob, ringW + hs * 0.7) * step(ringW * 0.8, d + wob) * (1.0 - smoothstep(-0.6, 0.0, abs(nz + 0.2) - 0.35)) * sp * fwd * hb.w);
    }
  }
  // Persistent wake map
  {
    vec2 wuv = (p - uWakeC.xy) / uWakeC.z + 0.5;
    if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0) {
      vec4 wm = texture2D(uWake, wuv);
      float rimF = 1.0 - smoothstep(0.42, 0.5, max(abs(wuv.x - 0.5), abs(wuv.y - 0.5)));
      wm *= rimF;
      if (sPaint > 0.5) {
        hullLift = max(hullLift, wm.b);
        hullTrough = max(hullTrough, wm.a);
        float wBreak = smoothstep(0.08, 0.48, wm.r);
        if (wBreak > 0.01) foam = max(foam, wBreak * webFoam(p * 1.35, uTime * 1.15, 0.35 + 0.6 * wBreak));
        float gNoise = gNoiseD(p * 0.72 + uTime * 0.08).x * 0.14;
        aer = max(aer, clamp(wm.g + gNoise * smoothstep(0.02, 0.15, wm.g), 0.0, 1.0));
        float sternF = smoothstep(0.28, 0.78, wm.g + gNoise * 1.6);
        if (sternF > 0.01) foam = max(foam, sternF * webFoam(p * 1.6 + 3.0, uTime * 0.85, 0.4 + 0.5 * sternF));
      } else {
        hullLift = max(hullLift, floor(wm.b * 4.0 + dth) / 4.0);
        hullTrough = max(hullTrough, floor(wm.a * 4.0 + dth) / 4.0);
        foam = max(foam, step(0.12 + 0.3 * sN(p * 0.6 + 4.0), wm.r) * lace(p * 1.5, uTime * 1.3));
        aer = max(aer, wm.g + (sN(p * 0.8 + uTime * 0.1) - 0.5) * 0.25 * step(0.02, wm.g));
        foam = max(foam, lace(p * 1.8 + 3.0, uTime * 0.9) * step(0.5, wm.g + (sN(p * 0.55 + uTime * 0.05) - 0.5) * 0.7));
      }
    }
  }
  col = mix(col, mix(uLight, uFoam, 0.3), clamp(hullLift, 0.0, 1.0) * 0.55);
  col = mix(col, uDeep * 0.82, clamp(hullTrough, 0.0, 1.0) * 0.42);
  float hullFoam = clamp(foam - foam0, 0.0, 1.0);
  if (sPaint > 0.5) {
    col = mix(col, mix(mix(uLight, uShallow, 0.52), uFoam, 0.42), smoothstep(0.05, 0.72, aer) * 0.52);
  } else {
    col = mix(col, mix(uLight, uFoam, 0.42), (step(0.1, aer) * 0.34 + step(0.45, aer) * 0.24));
  }

  // --- quay walls and piers: natural shadow & delicate cellular lapping ---
  if (dQ < 4.0) {
    float wob = sPaint > 0.5 ? gNoiseD(p * 0.95 + uTime * 0.35).x * 0.32 : (sN(p * 1.1 + uTime * 0.4) - 0.5) * 0.7;
    float lap = 0.28 + 0.18 * sin(uTime * 1.1 + p.x * 0.4 + p.y * 0.3) + uAmp * 0.22;
    hullShade = max(hullShade, (1.0 - smoothstep(0.0, 2.4, dQ)) * 0.78);
    if (sPaint > 0.5) {
      // Widen the foam at the same crest that sets off the spray on the wall.
      float strike = smoothstep(-0.15, 1.3, hS);
      lap = 0.13 + strike * (0.88 + 0.42 * min(1.0, uAmp));
      float under = (gNoiseD(p * 0.65 + vec2(uTime * 0.12, -uTime * 0.09)).x * 0.5 + 0.5) * 0.95 + 0.35;
      float band = (1.0 - smoothstep(lap * 0.35, lap + 0.22, dWall + wob)) * smoothstep(-under - 0.35, -under * 0.35, dWall + wob);
      float thin = mix(0.45, 1.0, smoothstep(-0.35, 0.25, dWall));
      rim = max(rim, (1.0 - smoothstep(lap, lap + 0.42, dWall + wob)) * smoothstep(-under - 0.4, -0.1, dWall + wob) * 0.52);
      if (band > 0.02) foam = max(foam, band * thin * max(strike * 0.58, foamLace(p * 1.55, uTime * 0.95, 0.22 + strike * 0.19, uPix)));
    } else {
      float under = sN(p * 0.7 + vec2(uTime * 0.15, -uTime * 0.1)) * 1.1 + 0.4;
      rim = max(rim, step(dQ + wob, lap + 0.5) * step(-under - 0.6, dQ + wob));
      float thin = mix(1.0, step(0.6, sN(p * 0.9 + vec2(-uTime * 0.12, uTime * 0.08))), step(dQ, 0.0));
      if (dQ + wob <= lap && dQ + wob >= -under) foam = max(foam, lace(p * 1.4, uTime * 1.2) * thin);
    }
  }
  hullShade = max(hullShade, swimShade);
  col *= 1.0 - (sPaint > 0.5 ? 0.32 * smoothstep(0.0, 1.0, hullShade) : 0.3 * floor(hullShade * 3.0 + dth) / 3.0);
  col = mix(col, uDeep * 0.84, swimTrough * 0.22 * (1.0 - foam));
  col = mix(col, mix(uLight, uFoam, 0.35), clamp(rim, 0.0, 1.0) * 0.45 * (1.0 - foam));
  col = mix(col, mix(uLight, uFoam, 0.48), swimWake * 0.32 * (1.0 - foam));

  // --- bioluminescence (deep zones at night) ---
  if (uGlow > 0.01) {
    float fn = sPaint > 0.5 ? gNoiseD(wp * 0.30 + uDrift * 0.14).x * 0.5 + 0.5 : fbm(p * 0.33 + uDrift * 0.15);
    float g = smoothstep(0.76, 0.92, sN(p * 0.5 + uTime * 0.2)) * smoothstep(0.4, 0.7, 0.3 + hS * 0.12 + fn * 0.5);
    float g2 = smoothstep(0.86, 0.96, sN(p * 0.21 - uTime * 0.05));
    col += vec3(0.1, 0.9, 0.85) * (g * 0.8 + g2 * 0.35) * uGlow;
  }

  // --- lighting ---
  float shadow = getShadowMask();
  float cloud = uCloud > 0.001 ? smoothstep(0.42, 0.62, fbm(p * 0.011 + uDrift * 0.012 + 40.0)) * uCloud : 0.0;
  vec3 wpos = vec3(vWorld.x, 0.0, vWorld.z);
  vec3 lamp = uLampN > 0 ? lampLight(wpos, vec3(0.0, 1.0, 0.0), 0.35) * 0.8 : vec3(0.0);
  float ndl = clamp(sDir.y, 0.0, 1.0);
  vec3 light = uAmbient + uSunCol * (0.55 + 0.45 * ndl) * mix(0.55, 1.0, shadow) * (1.0 - cloud * 0.38) + lamp;
  col *= light;
  // Heavy weather darkens the sea and takes the colour out of it: slate under rain, near black-green in a storm.
  if (uLook.w > 0.001) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(lum) * vec3(0.84, 0.97, 1.06), 0.26 * uLook.w) * (1.0 - 0.1 * uLook.w);
  }

  // --- True Planar Reflections + Procedural Sky Gradient + Schlick Fresnel (uStyle 6) ---
  if (sPaint > 0.5) {
    vec3 R = reflect(-V, Nhi);
    float rHoriz = clamp(1.0 - max(R.y, 0.0), 0.0, 1.0);
    // Procedural sky gradient (richer zenith -> luminous horizon -> warm sun/moon glow)
    vec3 skyZen = uSkyCol * mix(0.72, 0.52, uNight);
    vec3 skyHor = mix(uSkyCol * 1.12, uSunCol * 0.85 + uSkyCol * 0.45, (1.0 - smoothstep(0.18, 0.62, sDir.y)) * (1.0 - uNight * 0.7));
    vec3 skyRefl = mix(skyZen, skyHor, pow(rHoriz, 1.6)) * mix(1.0, 0.58, uNight) * (1.0 - cloud * 0.28);
    float sunHalo = pow(max(dot(R, sDir), 0.0), 10.0) * (1.0 - uCloud * 0.65);
    skyRefl += mix(uSunCol * 0.52, vec3(0.45, 0.62, 0.95) * 0.32, uNight) * sunHalo;

    vec3 envRefl = skyRefl;
    float geomMask = 0.0;
    if (uReflOn > 0.5 && uReflStr > 0.01) {
      vec4 rClip = uReflMat * vec4(wp.x, 0.0, wp.y, 1.0);
      vec2 rUv = rClip.xy / max(rClip.w, 1e-5) * 0.5 + 0.5;
      // World-space wave normal projected directly into reflection UV space (consistent across all zoom levels!)
      vec2 distUv = (uReflMat * vec4(Nhi.x, 0.0, Nhi.z, 0.0)).xy;
      float distAmt = mix(0.95, 1.75, openC) + clamp(length(simGrad) * 1.9 + swimWake * 1.35, 0.0, 2.2);
      vec2 sUv = rUv + distUv * distAmt;
      float rEdge = smoothstep(0.0, 0.045, min(min(sUv.x, 1.0 - sUv.x), min(sUv.y, 1.0 - sUv.y)));
      if (rEdge > 0.001) {
        vec4 rSamp = texture2D(uReflTex, clamp(sUv, vec2(0.002), vec2(0.998)));
        geomMask = clamp(rSamp.a * rEdge, 0.0, 1.0);
        // rSamp is premultiplied against clear(0,0,0,0), so silhouettes blend with zero dark halo!
        vec3 sceneRefl = rSamp.rgb * vec3(0.90, 0.96, 1.02);
        envRefl = sceneRefl * rEdge + skyRefl * (1.0 - geomMask);
      }
    }

    // Open water reflects sky on small tilted facets. Keep it independent
    // of crest height, so the entire wave never carries a pale overlay.
    float grazing = 1.0 - clamp(dot(Nhi, V), 0.0, 1.0);
    float facet = smoothstep(0.035, 0.19, dot(Nmac - Nhi, V));
    float skyK = (0.008 + facet * grazing * 0.30) * (1.0 - 0.56 * uNight);
    // Boost real geometry reflection clarity in sheltered harbour & night-time lit windows/lamps
    float geomK = clamp(max(skyK, mix(0.38, 0.64, (1.0 - open) * 0.65 + uNight * 0.45)) * uReflStr, 0.0, 0.78);
    float reflAmt = mix(skyK, geomK, geomMask) * (1.0 - clamp(foam * 1.15, 0.0, 1.0));
    col = mix(col, envRefl, reflAmt);
  }

  // --- foam sits crisply on top of water & reflections (stays luminous cream-white at sunset instead of dull pink) ---
  vec3 foamSun = sPaint > 0.5 ? mix(uSunCol, vec3(length(uSunCol) * 0.58) * vec3(1.02, 0.99, 0.95), 0.36) : uSunCol;
  col = mix(col, uFoam * max(uAmbient + foamSun * 0.80 * mix(0.7, 1.0, shadow) + lamp, vec3(0.5, 0.58, 0.72) * hullFoam), clamp(foam, 0.0, 1.0));
  if (spark > 0.0) col = mix(col, uFoam * (uAmbient + uSunCol) * 1.1, spark * (1.0 - foam) * mix(0.25, 1.0, shadow) * (1.0 - cloud * 0.5) * ndl);

  // --- Sun and moon reflections on short waves (uStyle 6) ---
  if (sPaint > 0.5) {
    // A parallel camera sees the same half-vector across the whole ocean.
    // Compress that direction into the range of slopes we can actually see,
    // then reflect a small bright disc and its softer halo off individual
    // facets. No lane tied to the camera or the boat.
    vec2 az = normalize(V.xz + sDir.xz * 0.74);
    vec2 slope = Nhi.xz / max(Nhi.y, 0.25);
    float scale = mix(0.73, 1.0, openC) * mix(1.0, 0.58, uLook2.x);
    // Crosswind slopes are narrower. Keep a glancing reflection even
    // when the wind blows across the camera.
    vec2 crossWind = vec2(-shortDir.y, shortDir.x);
    slope += 0.60 * crossWind * dot(slope, crossWind);
    vec2 tilt = slope / (0.117 * scale + 0.62 * uSteep);
    float facing = dot(tilt, az);
    float across = dot(tilt, vec2(-az.y, az.x));
    vec2 delta = vec2((facing - 2.23) * 1.72, across * 0.82);
    float d2 = dot(delta, delta);
    float blur = smoothstep(0.03, 0.15, uPix);
    float core = exp2(-d2 * mix(6.7, 3.4, blur));
    float halo = exp2(-d2 * 1.28);
    float glints = (core * 2.30 + halo * 0.09) * (0.7 + 0.6 * uTune.x);
    float vis = shadow * (1.0 - clamp(foam + hullShade * 0.88, 0.0, 1.0));
    vis *= (1.0 - 0.94 * uCloud) * (1.0 - 0.75 * clamp(uRain, 0.0, 1.0));
    vis *= mix(0.40, 1.0, openC) * (1.0 - uLook2.x * 0.4);
    if (uLineEnd.z > 0.001) {
      vis *= 1.0 - uLineEnd.z * (1.0 - smoothstep(0.52, 2.9, distance(wp, uLineEnd.xy)));
    }
    vec3 specCol = mix(uSunCol * vec3(1.82, 1.64, 1.33), vec3(0.14, 0.25, 0.46), uNight);
    col += specCol * (glints * vis);
  }

  // --- Saltwhistle Light's beam sweeping the water: a pale lane under each shaft, glittering where it passes ---
  if (sPaint > 0.5 && uBeam.w > 0.001) {
    vec2 bv = wp - uBeam.xy, bd = vec2(sin(uBeam.z), cos(uBeam.z));
    float al = dot(bv, bd), ac = abs(bv.x * bd.y - bv.y * bd.x), aa = abs(al);
    float lane = (1.0 - smoothstep(0.25, 1.0, ac / (0.6 + 0.056 * aa))) * smoothstep(3.0, 16.0, aa) * (1.0 - smoothstep(120.0, 400.0, aa));
    if (lane > 0.001) {
      vec3 Lb = normalize(vec3(-bv.x, 9.0, -bv.y));
      vec3 Ve = normalize(vec3(uEye.x - wp.x, max(uEye.y, 6.0), uEye.z - wp.y));
      vec3 Hb = normalize(Lb + Ve);
      vec3 gs = cellSteps(uPix * 4.0, 0.07);
      float bg = facetGlint(wp + 1.7, gs.x, normalize(mix(Nmac, Nhi, 0.5)), Hb, normalize(-bv), uPix / gs.x) * (1.0 - smoothstep(0.07, 0.2, uPix));
      float near = 1.0 - smoothstep(20.0, 300.0, aa);
      vec3 bc = vec3(1.0, 0.93, 0.7);
      col += bc * lane * uBeam.w * ((0.05 + 0.1 * near) * (0.6 + 0.4 * smoothstep(-0.5, 1.0, hS)) + bg * 1.6 * (0.4 + 0.6 * near)) * (1.0 - clamp(foam, 0.0, 1.0) * 0.6);
    }
  }

  // --- lantern shimmer streaks on rippled water (subtle complement to true planar reflections in uStyle 6) ---
  if (uLampN > 0) {
    if (sPaint > 0.5) {
      float wob = (Nhi.x - Nhi.z) * 1.5 + gNoiseD(wp * 1.4 + vec2(0.0, uTime * 1.2)).x * 0.25;
      float ripSpark = smoothstep(-0.15, 0.65, dot(Nhi.xz, vec2(0.7071, 0.7071)) * 3.0 + 0.4);
      vec3 rl = lampStreak(wpos, 0.26 + uAmp * 0.20, wob) * (0.35 + 0.65 * ripSpark);
      col += rl * 0.20 * (1.0 - clamp(foam * 1.1, 0.0, 1.0));
    } else {
      vec3 rh = cellSteps(uPix * 2.0, 0.02);
      vec3 rl = lampRows(r, rh.x);
      if (rh.z > 0.001) rl = mix(rl, lampRows(r, rh.y), rh.z);
      col += rl * 0.5 * (1.0 - foam);
    }
  }

  // Alpha 0 identifies HD water for smooth shading. Older looks encode their reflection strength.
  float reflCalm = clamp((1.0 - open) * 0.9 + smoothstep(14.0, 0.0, dQ) * 0.9 + shallow * 0.45 + hullShade * 0.55, 0.0, 0.95) * (1.0 - clamp(foam * 1.5, 0.0, 1.0));
  gl_FragColor = vec4(col, sPaint > 0.5 ? 0.0 : (0.84 - reflCalm * 0.66));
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
    float env = smoothstep(-0.2, 0.45, back) * (1.0 - smoothstep(armW * 0.45, armW * 1.15, c)) * smoothstep(-armW * 2.4, -armW * 1.2, c);
    float lam = max(2.6, hb.x * 0.9);
    float fv = fract((uHullC[i].x - back + side * 1.35) / lam + (sN(p * 0.45) - 0.5) * 0.28);
    float crest = (1.0 - smoothstep(0.16, 0.36, fv)) * smoothstep(0.0, 0.06, fv) * env;
    float hollow = smoothstep(0.28, 0.40, fv) * (1.0 - smoothstep(0.52, 0.66, fv)) * env;
    s.b = max(s.b, crest * fade * sp);
    s.a = max(s.a, hollow * fade * sp * 0.8);
    // near the boat the crests break white; further back only their outer tips still break
    float breakLen = hb.x * (1.2 + 2.8 * sp);
    float tip = smoothstep(-armW * 0.9, -armW * 0.2, c);
    float brk = crest * (1.0 - smoothstep(breakLen * mix(0.45, 0.85, tip), breakLen * mix(0.7, 1.1, tip), back)) * smoothstep(0.20, 0.40, fade) * smoothstep(0.22, 0.42, sp);
    s.r = max(s.r, brk * (1.0 - smoothstep(0.06, 0.22 + 0.14 * (1.0 - back / max(breakLen, 0.01)), fv)) * (0.45 + 0.55 * sp));
    // churned water just astern of her stern; it stays behind as she runs on
    float sb = back - hb.x * 1.8;
    float wob = (sN(p * 1.4 + uTime * 0.5) - 0.5) * 0.5 * hs;
    float wk = sp * step(-hb.x * 0.25, sb) * step(sb, 1.0 + hb.x * 0.3) * step(side + wob, wid * 0.9) * mix(0.55, 1.0, hs);
    s.g = max(s.g, wk);
  }
  gl_FragColor = max(v, s);
}
`;

// 2D GPU shallow-water wave-equation simulation (ping-pong HalfFloat heightfield).
// Channels: r = h(t), g = h(t - dt). Waves propagate at CFL-safe speed, absorb at the box edge,
// and reflect physically (Neumann zero-flux boundary condition) off quay walls, piers, and shores.
const SIM_RES = 256, SIM_W = 88;
const SIM_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uShift;
uniform float uFresh;
uniform vec4 uMap;        // centre x, z, width (m), one texel in uv
uniform float uInject;    // 1.0 on substep 0 (inject discrete impulses & hull), 0.0 on extra substeps
uniform vec4 uHull[${NH}];
uniform vec4 uHullB[${NH}];
uniform vec4 uQuay[${NQ}];
uniform vec4 uIsles[${NI}];
uniform vec4 uRip[${NR}]; // x, z, radius (m), strength
uniform int uRipN;
varying vec2 vUv;
${NOISE_GLSL}

vec2 prevAt(vec2 uv) {
  return (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec2(0.0) : texture2D(uPrev, uv).rg;
}

bool isWall(vec2 wp) {
  for (int i = 0; i < ${NQ}; i++) {
    vec4 qb = uQuay[i];
    if (qb.z <= 0.0 || qb.w < 0.0) continue;
    vec2 dq = abs(wp - qb.xy) - qb.zw;
    if (max(dq.x, dq.y) < 0.0) return true;
  }
  for (int i = 0; i < ${NI}; i++) {
    vec4 isl = uIsles[i];
    if (isl.z <= 0.0) continue;
    vec2 d = wp - isl.xy;
    if (dot(d, d) < isl.z * isl.z * 0.85) return true;
  }
  return false;
}

void main() {
  vec2 p = uMap.xy + (vUv - 0.5) * uMap.z;
  if (uFresh > 0.5 || isWall(p)) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 suv = vUv + uShift;
  vec2 cur = prevAt(suv);
  float h = cur.r;
  float hp = cur.g;

  float e = uMap.w;
  float em = uMap.z * e;
  // Neumann boundary condition: mirror height across solid quay walls & shores so waves bounce cleanly
  float hL = isWall(p - vec2(em, 0.0)) ? h : prevAt(suv - vec2(e, 0.0)).r;
  float hR = isWall(p + vec2(em, 0.0)) ? h : prevAt(suv + vec2(e, 0.0)).r;
  float hD = isWall(p - vec2(0.0, em)) ? h : prevAt(suv - vec2(0.0, e)).r;
  float hU = isWall(p + vec2(0.0, em)) ? h : prevAt(suv + vec2(0.0, e)).r;

  float lap = (hL + hR + hD + hU) - 4.0 * h;
  // Verlet 2D wave integration (c^2 = 0.19 < 0.25 CFL stability ceiling) with natural viscous decay
  float hn = (2.0 * h - hp + 0.19 * lap) * 0.968;

  if (uInject > 0.5) {
    // Discrete splashes, bobber casts, fish jumps, oars, ducks, harpoons, lightning
    for (int i = 0; i < ${NR}; i++) {
      if (i >= uRipN) break;
      vec4 rp = uRip[i];
      vec2 d = p - rp.xy;
      float r2 = max(rp.z * rp.z, 0.12);
      float d2 = dot(d, d);
      if (d2 < r2 * 6.5) {
        hn += rp.w * exp(-d2 / r2);
      }
    }
    // Moving hulls radiate natural physical bow waves & stern troughs (stationary hulls stay completely calm!)
    for (int i = 0; i < ${NH}; i++) {
      vec4 hb = uHullB[i];
      if (hb.w <= 0.0) continue;
      float sp = clamp(abs(hb.z) / 6.0, 0.0, 1.0);
      if (sp < 0.06) continue;
      vec4 ha = uHull[i];
      float sgn = hb.z >= 0.0 ? 1.0 : -1.0;
      vec2 bow = ha.xy + ha.zw * (hb.x * 0.78 * sgn);
      vec2 stn = ha.xy - ha.zw * (hb.x * 0.70 * sgn);
      float rB = max(0.55, hb.y * 0.72);
      float dB2 = dot(p - bow, p - bow);
      if (dB2 < rB * rB * 6.0) {
        hn += 0.15 * sp * hb.w * exp(-dB2 / (rB * rB));
      }
      float dS2 = dot(p - stn, p - stn);
      if (dS2 < rB * rB * 6.0) {
        hn -= 0.10 * sp * hb.w * exp(-dS2 / (rB * rB));
      }
    }
  }

  // Absorbing sponge border so waves never reflect off the simulation box edge
  float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  hn *= smoothstep(0.0, 0.085, edge);
  hn = clamp(hn, -1.6, 1.6);
  gl_FragColor = vec4(hn, h, 0.0, 1.0);
}
`;

// --- The coast map: how far each patch of sea is from land, and which way the land lies. ---
// Everything that stands out of the water near the view (islands, skerries, rocks, icebergs, floes, wrecks, quays
// and piers: the meshes markCoast tagged) is drawn once from straight above into a mask; a jump flood then finds,
// for every texel, the nearest bit of land. The sea reads it for its shallows, its colour by depth and its surf, so
// they hug the real coastline instead of a circle round each island. Redrawn only when the view has moved a good
// way or a couple of seconds have passed (props stream in, floes drift), on a grid fixed in the world: static land
// gives the same map every time, so nothing on the coast ever jumps.
export const COAST_LAYER = 4;
// Only solid things count: glows, beams and light cones (see-through, additive or not writing depth) never make a coast.
const solidMat = (m) => m && !m.transparent && m.depthWrite !== false && m.blending === THREE.NormalBlending && m.visible !== false;
// float: it rides the swell (a floe, a buoy): it is measured from its own origin, as it sits in calm water.
export const COAST_FLOAT_LAYER = 5;
export function markCoast(obj, float = false) {
  obj?.traverse((o) => { if (o.isMesh && !o.userData.noCoast && (Array.isArray(o.material) ? o.material.some(solidMat) : solidMat(o.material))) o.layers.enable(float ? COAST_FLOAT_LAYER : COAST_LAYER); });
  return obj;
}
const COAST_RES = 512, COAST_W = 400, COAST_MAX = 48;   // texels, metres across, the farthest distance kept (m)
const COAST_MASK_VERT = /* glsl */ `
varying float vY;
varying vec3 vCol;
void main() {
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  #endif
  vec4 w = modelMatrix * p;
  vY = w.y;
  // Things that bob on the swell (pack ice, floes) are measured from their own origin, so they count as they sit
  // in calm water and never drop out of the coast map when a trough passes under them at the moment it is drawn.
  #ifdef USE_INSTANCING
  vY = w.y - (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;
  #elif defined(COAST_FLOAT)
  vY = w.y - (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;
  #endif
  vCol = vec3(0.5);
  #ifdef USE_COLOR
  vCol = color.rgb;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const COAST_MASK_FRAG = /* glsl */ `
varying float vY;
varying vec3 vCol;
void main() {
  if (vY < 0.05) discard;                       // under the water: not coast (the sea shows the bed there)
  // sand, by its colour: warm and pale (the beach) against grey rock, green turf or white ice
  float sand = smoothstep(0.06, 0.2, (vCol.r + vCol.g) * 0.5 - vCol.b) * step(vCol.g, vCol.r * 1.25);
  #ifdef COAST_FLOAT
  gl_FragColor = vec4(1.0, sand, 1.0, 1.0);    // b: it floats (no shelf under it, only the wash round it)
  #else
  gl_FragColor = vec4(1.0, sand, 0.0, clamp(vY * 0.5, 0.0, 1.0));
  #endif
}
`;
const COAST_QUAD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COAST_INIT_FRAG = /* glsl */ `
uniform sampler2D uMask;
uniform vec2 uRes;
void main() {
  float land = textureLod(uMask, gl_FragCoord.xy / uRes, 0.0).r;
  gl_FragColor = land > 0.5 ? vec4(gl_FragCoord.xy, 1.0, 1.0) : vec4(0.0);
}
`;
const COAST_STEP_FRAG = /* glsl */ `
uniform sampler2D uPrev;
uniform vec2 uRes;
uniform float uStep;
void main() {
  vec2 p = gl_FragCoord.xy;
  vec4 best = texture2D(uPrev, p / uRes);
  float bd = best.z > 0.5 ? dot(best.xy - p, best.xy - p) : 1e12;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    vec2 q = p + vec2(float(i), float(j)) * uStep;
    if (q.x < 0.0 || q.y < 0.0 || q.x > uRes.x || q.y > uRes.y) continue;
    vec4 s = texture2D(uPrev, q / uRes);
    if (s.z > 0.5) { float d = dot(s.xy - p, s.xy - p); if (d < bd) { bd = d; best = s; } }
  }
  gl_FragColor = best;
}
`;
// How much land stands within ~12 m of each spot (a quarter-res map, read at the shore by the final pass): rings of
// taps on the mask's mips, so a lone rock scores near 0, a point of a big island near 0.5, a bay deep inside it more.
const COAST_BULK_FRAG = /* glsl */ `
uniform sampler2D uMask;
uniform vec2 uRes;
uniform float uTexM;
varying vec2 vUv;
void main() {
  float b = 0.0;
  for (int r = 1; r <= 3; r++) for (int k = 0; k < 8; k++) {
    float a = (float(k) + float(r) * 0.37) * 0.7854;
    b += textureLod(uMask, vUv + vec2(cos(a), sin(a)) * (float(r) * 4.0 / uTexM) / uRes, 1.0).r;
  }
  gl_FragColor = vec4(b / 24.0, 0.0, 0.0, 1.0);
}
`;
const COAST_FINAL_FRAG = /* glsl */ `
uniform sampler2D uSeeds;
uniform sampler2D uBulk;
uniform sampler2D uMask;
uniform vec2 uRes;
uniform float uTexM;     // metres per texel
void main() {
  vec2 p = gl_FragCoord.xy;
  vec4 s = texture2D(uSeeds, p / uRes);
  vec4 m = textureLod(uMask, p / uRes, 0.0);
  float dT = s.z > 0.5 ? length(s.xy - p) : 1e4;
  float dM = m.r > 0.5 ? 0.0 : max(dT - 0.5, 0.0) * uTexM;
  // sand: how much of the nearby shore is beach, averaged over a disc that grows with the distance, so a rock that
  // is partly beach shades its shelf smoothly instead of in wedges
  // bulk: how much land stands round that shore (a lone rock has little, an island a lot; see COAST_BULK_FRAG)
  float sand = 0.0, bulk = 0.0, flo = 0.0, sw = 0.0, rad = clamp(dT * 0.7, 3.0, 90.0);
  for (int k = 0; k < 16; k++) {
    float a = float(k) * 2.39996, rr = rad * sqrt((float(k) + 0.5) / 16.0);
    vec4 sq = texture2D(uSeeds, (p + vec2(cos(a), sin(a)) * rr) / uRes);
    if (sq.z > 0.5) { vec4 mq = textureLod(uMask, sq.xy / uRes, 0.0); sand += mq.g; flo += mq.b; bulk += texture2D(uBulk, sq.xy / uRes).r; sw += 1.0; }
  }
  sand = sw > 0.0 ? sand / sw : 0.0;
  bulk = sw > 0.0 ? bulk / sw : 0.0;
  flo = sw > 0.0 ? flo / sw : 0.0;
  // r: distance to land (0..${COAST_MAX} m), g: the land's bulk there, b: how much of it floats, a: sand there
  gl_FragColor = vec4(clamp(dM / ${COAST_MAX.toFixed(1)}, 0.0, 1.0), clamp(bulk * 2.0, 0.0, 1.0), flo, sand);
}
`;

const _o = { y: 0, dx: 0, dz: 0 };
const _cc = new THREE.Color();

// Short waves below the hull simulation's resolution. Sum a small directional
// spectrum once, not once per fragment. Integer frequencies make the slopes
// seamless, and filtering *slopes* before lighting hides subpixel wavelets.
function shortWaveMap() {
  const size = 256;
  const sx = new Float32Array(size * size), sz = new Float32Array(size * size);
  const wave = Float32Array.from({ length: size }, (_, i) => Math.cos(TAU * i / size));
  let seed = 19271;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let n = 0; n < 64; n++) {
    const k = 5 + Math.floor(random() * 14);
    const l = Math.round((random() + random() - 1) * k * 0.72);
    const phase = Math.floor(random() * size);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const a = wave[(phase + i * k + j * l) & (size - 1)];
        sx[j * size + i] += a;
        sz[j * size + i] += a * (l / k);
      }
    }
  }
  const data = new Uint8ClampedArray(size * size * 2);
  for (let i = 0; i < sx.length; i++) {
    data[i * 2] = 128 + sx[i] * 5.6;
    data[i * 2 + 1] = 128 + sz[i] * 5.6;
  }
  const tex = new THREE.DataTexture(new Uint8Array(data.buffer), size, size, THREE.RGFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

export class Sea {
  constructor(size = 340, cell = 0.72, fine = 84) {
    this.size = size;
    this.cell = cell;
    this.time = 0;
    this.amp = 0.3; // significant amplitude in metres
    this.chop = 1;  // how much of the ever-present swell there is (0..1)
    this.windDir = 0.6; // radians, direction the wind blows TOWARD
    this.look = { swell: 0.55, crest: 0.15 };   // set by the weather (Weather.apply): how much swell, how sharp the crests
    this.big = 0;          // 0 = a sea with no swell running .. 1 = a full gale: what the shading and the swells follow
    this.wind = 0.3;       // the wind's strength now (0..1.4), from the weather
    this.windRun = 0;      // how far the wind has blown, in metres: carries the spume streaks downwind
    let nWind = 0;
    this.waves = WAVE_DEFS.map((d, i) => ({
      ...d,
      k: TAU / d.len, phase: d.ph0 ?? (nWind++) * 1.7,
      angle: this.windDir + d.off,
      target: this.windDir + d.off,
      fade: 1,
      dx: 0, dz: 0, a: 0, ph: 0, pm: d.swell ? SWELL_PINCH : 1,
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
        // phase I weather look: x how big the sea runs (Sea.big), y how readily crests break white, z the gust on the
        // water now, w how dark the weather makes the sea; uLook2: x glassy calm, y spray torn off, z squall, w rain veil
        uLook: { value: new THREE.Vector4(0, 0.3, 0, 0) }, uLook2: { value: new THREE.Vector4(0, 0, 0, 0) },
        uWindRun: { value: 0 },
        uPk: { value: Array.from({ length: NP }, () => new THREE.Vector4()) },
        uPkB: { value: Array.from({ length: NP }, () => new THREE.Vector4(0, 1, 1, 0)) },
        uIsles: { value: Array.from({ length: NI }, () => new THREE.Vector4()) },
        uHull: { value: Array.from({ length: NH }, () => new THREE.Vector4()) },
        uHullB: { value: Array.from({ length: NH }, () => new THREE.Vector4()) },
        uSwimA: { value: Array.from({ length: NS }, () => new THREE.Vector4()) },
        uSwimB: { value: Array.from({ length: NS }, () => new THREE.Vector4()) },
        uWake: { value: null }, uWakeC: { value: new THREE.Vector3(0, 0, 1) },
        uBed: { value: null }, uShelf: { value: new THREE.Vector4(8, 30, 11, 0) },
        uSim: { value: null }, uSimC: { value: new THREE.Vector4(0, 0, SIM_W, 1 / SIM_RES) },
        uReflTex: { value: null }, uReflMat: { value: new THREE.Matrix4() },
        uReflStr: { value: 0.8 }, uReflOn: { value: 0 },
        uQuay: { value: Array.from({ length: NQ }, () => new THREE.Vector4()) },
        uCalm: { value: new THREE.Vector4(0, 0, -1, -1) },
        uEye: { value: new THREE.Vector4(0, 0, 10, 0) },
        uBeam: { value: new THREE.Vector4(0, 0, 0, 0) },
        uDeep: { value: new THREE.Color(0x14507a) },
        uMid: { value: new THREE.Color(0x1f7fa8) },
        uLight: { value: new THREE.Color(0x4fb8d0) },
        uShallow: { value: new THREE.Color(0x58d6c8) },
        uTide: { value: new THREE.Vector4(0.1, 0.5, 0.55, 0) },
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
    this.uniforms.uShortWaves = { value: shortWaveMap() };
    this.uniforms.uShortPhase = { value: new THREE.Vector4(0, 0, 0, 0) };
    this.uniforms.uShortFrame = { value: new THREE.Vector4(1, 0, 0, 0) };
    this.uniforms.uLineEnd = { value: new THREE.Vector3() };
    // Keep the stone, sand and surface on one clock and one set of waves.
    for (const k of ['uWaveA', 'uWaveB', 'uCoast', 'uCoastC', 'uSwash']) this.uniforms[k] = WORLD_U[k];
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
    this._simU = {
      uPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uFresh: { value: 1 },
      uMap: { value: new THREE.Vector4(0, 0, SIM_W, 1 / SIM_RES) },
      uInject: { value: 1 },
      uHull: this.uniforms.uHull, uHullB: this.uniforms.uHullB,
      uQuay: this.uniforms.uQuay, uIsles: this.uniforms.uIsles,
      uRip: { value: Array.from({ length: NR }, () => new THREE.Vector4()) },
      uRipN: { value: 0 },
    };
    this._ripQ = [];
    this._simAcc = 0;
    this.hulls = [];    // {x, z, heading, L, B, speed} — filled by the game each frame
    this.quays = [];    // {x, z, hx, hz}
    this.swimmers = []; // {x, z, heading, r, wakeLen, strength} — ducks, swan, turtle parting the water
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

  // Queue a physical 2D wave-equation ripple impulse at world (x, z).
  ripple(x, z, strength = 0.65, radius = 0.85) {
    if (this._ripQ.length < NR * 4) this._ripQ.push(x, z, radius, strength);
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
    // A small chop takes time to turn. Limit its angular speed near
    // the edges of a wide view, independently of the wind-blown foam.
    const turn = angDiff(this.shortDir ?? this.windDir, this.windDir);
    this.shortDir = (this.shortDir ?? this.windDir) + clamp(turn, -dt * 0.015, dt * 0.015);
    // Phase is in turns of the repeating map. Wrap each band independently
    // so neither a long session nor a wind change can reset its motion.
    const ph = this.uniforms.uShortPhase.value;
    const run = dt * (0.78 + 0.75 * this.wind);
    ph.x = (ph.x + run * 1.08 / 31.7) % 1;
    ph.y = (ph.y + run * 0.74 / 15.3) % 1;
    ph.z = (ph.z + run * 0.49 / 7.2) % 1;
    ph.w = (ph.w + run * 0.32 / 3.6) % 1;
    this.windRun = (this.windRun + dt * (0.6 + this.wind * 3.4)) % 100000;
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

  // Pivot the texture about the view, never about the world origin.
  _windFrame(frame, dir) {
    const x = this.cx ?? 0, z = this.cz ?? 0;
    const nx = Math.sin(dir), nz = Math.cos(dir);
    const dx = frame.x - nx, dz = frame.y - nz;
    frame.set(nx, nz, frame.z + x * dx + z * dz, frame.w - x * dz + z * dx);
  }

  _refresh() {
    const u = this.uniforms;
    u.uTime.value = this.time % 3600;
    u.uSwash.value.x = u.uTime.value;
    u.uSwash.value.y = clamp(0.2 + 0.26 * this.amp, 0.2, 0.62);
    u.uAmp.value = this.amp;
    u.uWind.value.set(Math.sin(this.windDir), Math.cos(this.windDir));
    this._windFrame(u.uWF.value, this.windDir);
    this._windFrame(u.uShortFrame.value, this.shortDir ?? this.windDir);
    let hsq = 0, steep = 0, steepSum = 0;   // hsq and steep on the wind waves: the shading's measure (the swells are shaded apart)
    // How big the sea runs: nothing below a moderate sea, a full gale by 2.2 m. The swells take their height from it,
    // and the wind waves give up what they cannot carry without breaking (WATER.windSat), so a big sea is long and heavy, not
    // the small sea made taller.
    const A = this.amp, big = this.big = clamp((A - 0.35) / 1.85, 0, 1) ** 1.2;
    u.uLook.value.x = big;
    u.uWindRun.value = this.windRun;
    // More relief in the home waters. Keep the weather's amplitude for
    // damage, with the extra lift fading out before heavy seas.
    const lift = 1 + 0.64 * (1 - smoothstep(0.18, 0.89, A));
    this.waves.forEach((w, i) => {
      w.dx = Math.sin(w.angle); w.dz = Math.cos(w.angle);
      let full;
      // A wind wave can only stand so steep before it breaks: past that, a rising sea puts its height into the
      // longer waves and the swells, not into ever steeper short ones (WATER.windSat).
      if (w.swell) full = A * w.share * big * (0.45 + 0.55 * this.look.swell) * WATER.swell;
      else { const raw = A * w.share, cap = WATER.windSat / w.k; full = raw / Math.sqrt(1 + (raw / cap) ** 2) + w.floor * this.chop * WATER.calmWaves; }
      full *= WATER.waveAmplitude * lift;
      w.a = full * w.fade;
      // measured on the full sea, not the faded one: a wave turning with the wind must not change how the rest is drawn
      if (!w.swell) { hsq += full * full; steep += (full * w.k) ** 2; }
      steepSum += full * w.k * w.pm;
      w.ph = w.phase;
      u.uWaveA.value[i].set(w.dx, w.dz, w.k, w.ph);
      u.uWaveB.value[i].set(w.a, w.pm, Math.sqrt(9.81 * w.k) * WATER.waveSpeed * WALL_LAG, 0);
    });
    u.uHrms.value = Math.sqrt(hsq / 2);          // how high the sea stands, and how steep, so shading reads the same in any weather
    this.runUp = clamp(0.6 + 5.0 * u.uHrms.value + 0.5 * Math.max(0, this.wind - 0.4), 0.7, 1.7);
    u.uSwash.value.z = this.runUp;
    u.uSwash.value.w = u.uHrms.value;
    u.uSteep.value = Math.sqrt(steep / 2);
    // Water moves sideways into each crest. A gentle sea is given far more of that than it would have, so its
    // crests still stand up to be seen; the sharpness stays below 1, where the surface would fold over itself.
    // Heavy weather stands the crests up sharper (look.crest from the weather), never to the fold at 0.9.
    const sharp = WATER.crestSharpness + 0.2 * this.look.crest * clamp((A - 0.4) / 1.2, 0, 1);
    // The swells take only a little of it (SWELL_PINCH): they are long low hills that heave, and the crests the eye
    // follows stay as sharp as in any other sea.
    this.pinch = clamp(sharp, 0, 0.85) / Math.max(0.01, steepSum);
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
    const nearHull = (a, b) => ((a.on ?? 1) > 0.5 ? (a.x - x) ** 2 + (a.z - z) ** 2 : 1e12) - ((b.on ?? 1) > 0.5 ? (b.x - x) ** 2 + (b.z - z) ** 2 : 1e12);
    if (this.hulls.length > NH) this.hulls.sort(nearHull);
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
      if (q && Math.abs(q.x - x) - q.hx < 160 && Math.abs(q.z - z) - q.hz < 160) qa[i].set(q.x, q.z, q.hx, q.noSurf ? -q.hz : q.hz);
      else qa[i].set(0, 0, 0, 0);
    }
    const sa = this.uniforms.uSwimA.value, sb = this.uniforms.uSwimB.value;
    if (this.swimmers.length > NS) this.swimmers.sort(near);
    for (let i = 0; i < NS; i++) {
      const s = this.swimmers[i];
      if (s && Math.abs(s.x - x) < 110 && Math.abs(s.z - z) < 110) {
        sa[i].set(s.x, s.z, Math.sin(s.heading), Math.cos(s.heading));
        sb[i].set(s.r ?? 0.22, s.wakeLen ?? 2.2, s.strength ?? 0.8, 1);
      } else {
        sb[i].set(0.2, 1.0, 0, 0);
      }
    }
  }

  // The wake map + 2D GPU wave-equation heightfield simulation:
  // Both scroll with the view so boat wakes and propagating ripples stay pinned in world space.
  // Call once per drawn frame, before the scene (and reflection pass) is drawn.
  updateWake(renderer) {
    const res = WAKE_RES, W = WAKE_W, tx = W / res;
    if (!this._wakeRT) {
      const mk = () => new THREE.WebGLRenderTarget(res, res, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
      this._wakeRT = [mk(), mk()];
      this._wakeScene = new THREE.Scene();
      this._wakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this._wakeMat = new THREE.ShaderMaterial({ uniforms: this._wakeU, vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG, depthTest: false, depthWrite: false });
      this._simMat = new THREE.ShaderMaterial({ uniforms: this._simU, vertexShader: WAKE_VERT, fragmentShader: SIM_FRAG, depthTest: false, depthWrite: false });
      this._wakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._wakeMat);
      this._wakeQuad.frustumCulled = false;
      this._wakeScene.add(this._wakeQuad);
      this._wakeC = null;
      const mkSim = () => new THREE.WebGLRenderTarget(SIM_RES, SIM_RES, {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        type: THREE.HalfFloatType, depthBuffer: false,
      });
      this._simRT = [mkSim(), mkSim()];
      this._simC = null;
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
    this._wakeQuad.material = this._wakeMat;
    renderer.setRenderTarget(next);
    renderer.render(this._wakeScene, this._wakeCam);
    this._wakeRT = [next, prev];
    this._wakeC = { x: cx, z: cz };
    this.uniforms.uWake.value = next.texture;
    this.uniforms.uWakeC.value.set(cx, cz, W);

    // --- 2D GPU wave-equation physics heightfield (fixed CFL-safe substeps) ---
    if (this.uniforms.uStyle.value >= 5.5) {
      const sTx = SIM_W / SIM_RES;
      const scx = Math.round((this._fx ?? 0) / sTx) * sTx;
      const scz = Math.round((this._fz ?? 0) / sTx) * sTx;
      const ssx = this._simC ? (scx - this._simC.x) / SIM_W : 9;
      const ssz = this._simC ? (scz - this._simC.z) / SIM_W : 9;
      const fresh = Math.abs(ssx) >= 1 || Math.abs(ssz) >= 1 ? 1 : 0;

      // Upload queued discrete impulses (splashes, bobber casts, fish jumps, oars, ducks...)
      const su = this._simU;
      const nRip = Math.min(NR, this._ripQ.length >> 2);
      su.uRipN.value = nRip;
      for (let i = 0; i < nRip; i++) {
        const k = i * 4;
        su.uRip.value[i].set(this._ripQ[k], this._ripQ[k + 1], this._ripQ[k + 2], this._ripQ[k + 3]);
      }
      this._ripQ.length = 0;

      // Fixed substep cadence (~42 Hz) so wave propagation speed is independent of frame rate
      const subDt = 1 / 42;
      this._simAcc = Math.min(this._simAcc + dt, subDt * 3.5);
      let steps = fresh ? 1 : Math.floor(this._simAcc / subDt);
      if (steps > 0) this._simAcc = Math.max(0, this._simAcc - steps * subDt);
      // Always step at least once when fresh, shifted, or discrete impulses arrived
      if (steps === 0 && (fresh || nRip > 0 || ssx !== 0 || ssz !== 0)) steps = 1;
      steps = Math.min(steps, 3);

      su.uMap.value.set(scx, scz, SIM_W, 1 / SIM_RES);
      this._wakeQuad.material = this._simMat;
      for (let s = 0; s < steps; s++) {
        const sp = this._simRT[0], sn = this._simRT[1];
        su.uPrev.value = sp.texture;
        su.uShift.value.set(s === 0 ? ssx : 0, s === 0 ? ssz : 0);
        su.uFresh.value = s === 0 ? fresh : 0;
        su.uInject.value = s === 0 ? 1 : 0;
        renderer.setRenderTarget(sn);
        renderer.render(this._wakeScene, this._wakeCam);
        this._simRT = [sn, sp];
      }
      this._simC = { x: scx, z: scz };
      this.uniforms.uSim.value = this._simRT[0].texture;
      this.uniforms.uSimC.value.set(scx, scz, SIM_W, 1 / SIM_RES);
    }
    renderer.setRenderTarget(keep);
  }

  // The coast map (see COAST_MASK_FRAG). Call before the scene is drawn; most frames it does nothing.
  updateCoast(renderer, scene, force = false) {
    const u = this.uniforms;
    if (u.uStyle.value < 5.5) { u.uCoastC.value.w = 0; return; }
    const res = COAST_RES, W = COAST_W, tx = W / res, snap = tx * 16;
    const fx = this._fx ?? 0, fz = this._fz ?? 0, c = this._coastC;
    const age = this.time - (this._coastAt ?? -1e9);
    // redrawn when the view has moved, every 5 s, or soon after the land changed (coastDirty: at most every 0.4 s)
    if (!force && c && (!this.coastDirty || age < 0.4) && Math.abs(fx - c.x) < 28 && Math.abs(fz - c.z) < 28 && age >= 0 && age < 5) return;
    if (!this._coastRT) {
      const rt = (type, filter) => new THREE.WebGLRenderTarget(res, res, { type, minFilter: filter, magFilter: filter, depthBuffer: false, generateMipmaps: false });
      this._coastMaskRT = new THREE.WebGLRenderTarget(res, res, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, generateMipmaps: true });
      this._coastJfa = [rt(THREE.HalfFloatType, THREE.NearestFilter), rt(THREE.HalfFloatType, THREE.NearestFilter)];
      this._coastRT = rt(THREE.UnsignedByteType, THREE.LinearFilter);
      this._coastCam = new THREE.OrthographicCamera(-W / 2, W / 2, W / 2, -W / 2, 1, 400);
      this._coastCam.up.set(0, 0, -1);
      this._coastCam.layers.set(COAST_LAYER);
      this._coastMaskMat = new THREE.ShaderMaterial({ vertexShader: COAST_MASK_VERT, fragmentShader: COAST_MASK_FRAG, side: THREE.DoubleSide, vertexColors: true });
      this._coastMaskMatF = new THREE.ShaderMaterial({ vertexShader: COAST_MASK_VERT, fragmentShader: COAST_MASK_FRAG, side: THREE.DoubleSide, vertexColors: true, defines: { COAST_FLOAT: '' } });
      const resV = new THREE.Vector2(res, res);
      this._coastBulkRT = new THREE.WebGLRenderTarget(res / 4, res / 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
      this._coastU = { uMask: { value: this._coastMaskRT.texture }, uBulk: { value: this._coastBulkRT.texture }, uPrev: { value: null }, uSeeds: { value: null }, uRes: { value: resV }, uStep: { value: 1 }, uTexM: { value: tx } };
      const quad = (frag) => new THREE.ShaderMaterial({ uniforms: this._coastU, vertexShader: COAST_QUAD_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
      this._coastInit = quad(COAST_INIT_FRAG); this._coastStep = quad(COAST_STEP_FRAG); this._coastFinal = quad(COAST_FINAL_FRAG); this._coastBulk = quad(COAST_BULK_FRAG);
      this._coastQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._coastInit);
      this._coastQuad.frustumCulled = false;
      this._coastScene = new THREE.Scene();
      this._coastScene.add(this._coastQuad);
      this._coastQCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    const cx = Math.round(fx / snap) * snap, cz = Math.round(fz / snap) * snap;
    const cc = (this._coastC ??= { x: 0, z: 0 }); cc.x = cx; cc.z = cz; this._coastAt = this.time; this.coastDirty = false;
    const cam = this._coastCam;
    cam.position.set(cx, 200, cz); cam.lookAt(cx, 0, cz); cam.updateMatrixWorld();
    // the land, from above
    const keep = renderer.getRenderTarget(), prevOv = scene.overrideMaterial, prevBg = scene.background, prevFog = scene.fog;
    const prevShadow = renderer.shadowMap.autoUpdate, prevClip = renderer.clippingPlanes;
    renderer.getClearColor(_cc); const prevA = renderer.getClearAlpha();
    scene.overrideMaterial = this._coastMaskMat; scene.background = null; scene.fog = null;
    renderer.shadowMap.autoUpdate = false; renderer.clippingPlanes = [];
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this._coastMaskRT);
    renderer.clear(true, true, false);
    renderer.render(scene, cam);
    // then what floats, on top
    const prevAuto = renderer.autoClear;
    renderer.autoClear = false; cam.layers.set(COAST_FLOAT_LAYER); scene.overrideMaterial = this._coastMaskMatF;
    renderer.render(scene, cam);
    renderer.autoClear = prevAuto; cam.layers.set(COAST_LAYER);
    scene.overrideMaterial = prevOv; scene.background = prevBg; scene.fog = prevFog;
    renderer.shadowMap.autoUpdate = prevShadow; renderer.clippingPlanes = prevClip;
    // jump flood: every texel learns its nearest land texel, out to COAST_MAX metres
    const U = this._coastU, q = this._coastQuad;
    let a = this._coastJfa[0], b = this._coastJfa[1];
    q.material = this._coastInit; renderer.setRenderTarget(a); renderer.render(this._coastScene, this._coastQCam);
    q.material = this._coastStep;
    for (let step = 2 ** Math.ceil(Math.log2(COAST_MAX / tx)); step >= 1; step /= 2) {
      U.uPrev.value = a.texture; U.uStep.value = step;
      renderer.setRenderTarget(b); renderer.render(this._coastScene, this._coastQCam);
      const t = a; a = b; b = t;
    }
    U.uSeeds.value = a.texture;
    q.material = this._coastBulk; renderer.setRenderTarget(this._coastBulkRT); renderer.render(this._coastScene, this._coastQCam);
    q.material = this._coastFinal; renderer.setRenderTarget(this._coastRT); renderer.render(this._coastScene, this._coastQCam);
    renderer.setClearColor(_cc, prevA);
    renderer.setRenderTarget(keep);
    u.uCoast.value = this._coastRT.texture;
    u.uBed.value = this._coastMaskRT.texture;
    u.uCoastC.value.set(cx, cz, W, 1);
  }

  // The eye the lighthouse beam's glints are seen from: above the middle of the view (x, z), at a height that
  // grows with the view. Called every frame.
  setEye(x, z, viewH) {
    this.uniforms.uEye.value.set(x, Math.max(1.5, viewH * 0.42 * Math.tan(0.4)), z, 0);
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
      const ph = (w.dx * qx + w.dz * qz) * w.k + w.ph, A = w.a * m, c = A * Math.cos(ph) * w.pm;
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
  // The height sampled by the sheet on the wall, before horizontal displacement.
  rest(x, z) { return this._at(x, z).y; }

  // The same, for the water that is at (x, z) right now: found by stepping back along its own displacement.
  _here(x, z) {
    let px = x, pz = z;
    for (let i = 0; i < 3; i++) { const o = this._at(px, pz); px = x - o.dx; pz = z - o.dz; }
    this._rx = px; this._rz = pz;
    return this._at(px, pz);
  }

  // How hard the sea is breaking at (x, z), 0..1: the same crest test the shading draws its whitecaps with (how
  // pinched the surface is there, and how high on its crest the point stands), so a crest that breaks on a hull is
  // one the player sees break. Heavy weather breaks more readily (the whitecap look, uLook.y).
  breaking(x, z) {
    const h = this._here(x, z).y, x0 = this._rx, z0 = this._rz;
    const qx = warpX(x0, z0), qz = warpZ(x0, z0), m = swellGain(x0, z0, this.time % 3600);
    let f0 = 0, f1 = 0, f2 = 0, sw = 0;
    for (let i = 0; i < NW; i++) {
      const w = this.waves[i];
      if (w.a === 0) continue;
      const ph = (w.dx * qx + w.dz * qz) * w.k + w.ph, sn = Math.sin(ph), aks = w.a * m * w.k * sn * w.pm;
      if (w.swell) sw += w.a * m * sn;
      f0 += w.dx * w.dx * aks; f1 += w.dx * w.dz * aks; f2 += w.dz * w.dz * aks;
    }
    const p = this.pinch, fold = 1 - ((1 - f0 * p) * (1 - f2 * p) - (f1 * p) ** 2);
    const u = this.uniforms, storm = clamp((this.amp - 0.15) / 1.7, 0, 1), hS = (h - sw) / Math.max(u.uHrms.value, 0.02);
    return smoothstep(lerp(0.31, 0.2, storm), lerp(0.52, 0.38, storm), fold) * smoothstep(0.28, 1.28, hS) * clamp(0.35 + u.uLook.value.y * 0.75, 0, 1);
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
    if (!best) return null;
    const o = this._pkOut ??= { packet: null, strength: 0 };   // reused: asked every frame
    o.packet = best; o.strength = bv;
    return o;
  }

  setPalette(pal, k = 1) {
    const u = this.uniforms;
    u.uDeep.value.lerp(pal.deep, k);
    u.uMid.value.lerp(pal.mid, k);
    u.uLight.value.lerp(pal.light, k);
    u.uShallow.value.lerp(pal.shallow, k);
    u.uFoam.value.lerp(pal.foam, k);
    if (pal.tide) { const t = u.uTide.value; t.set(lerp(t.x, pal.tide.r, k), lerp(t.y, pal.tide.g, k), lerp(t.z, pal.tide.b, k), lerp(t.w, pal.tideK, k)); }
    if (pal.shelf) { const v = u.uShelf.value; v.set(lerp(v.x, pal.shelf[0], k), lerp(v.y, pal.shelf[1], k), lerp(v.z, pal.shelf[2], k), 0); }
  }
}

export { lerp };
