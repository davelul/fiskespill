// The sea: a mesh moved by Gerstner waves, so crests pinch and rise and troughs
// widen, and painted like a cel: a few flat bands of colour with hard edges,
// thin lines of froth on the sharpest crests, small glints on the sunlit faces.
// One wave model is evaluated three times: on the GPU to shape the mesh, on the
// GPU again per pixel to shade it, and in JS (Sea.height / Sea.sample /
// Sea.drift) so that boats, buoys, foam and fish ride the swell the player sees.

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
  rideHigh: 0.6,          // 0 = a hull sits at the mean of the water under it, 1 = on the highest of it
};

// The sea is a sum of travelling waves, longest first. Lengths and headings share no common measure, so the
// pattern does not come round again. Each has a share of the sea state's amplitude and an amplitude of its own
// that it keeps in any weather: even a calm sea rolls.
const WAVE_DEFS = [   // wavelength (m), share of the sea state, amplitude it always has (m), heading off the wind (rad)
  { len: 37.3, share: 0.3, floor: 0.1, off: 0.0 },
  { len: 22.7, share: 0.24, floor: 0.07, off: 0.58 },
  { len: 13.9, share: 0.18, floor: 0.05, off: -0.76 },
  { len: 8.9, share: 0.13, floor: 0.035, off: 1.21 },
  { len: 5.9, share: 0.09, floor: 0.022, off: -0.37 },
  { len: 4.1, share: 0.06, floor: 0.013, off: -1.52 },
];
// Two slow fields, the same here and in the shader, keep the sea from looking ruled: one bends the crest lines,
// one makes the waves run higher in some patches than in others.
const WARP = 2.4;
const warpX = (x, z) => x + WARP * (Math.sin(z * 0.047 + 1.3) + 0.6 * Math.sin(x * 0.031 - z * 0.019 + 4.1));
const warpZ = (x, z) => z + WARP * (Math.sin(x * 0.041 + 2.7) + 0.6 * Math.sin(z * 0.029 + x * 0.023 + 0.6));
const GAIN = 0.34;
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
${WAVES_GLSL}
varying vec3 vWorld;
varying vec2 vP0;

void main() {
  vec2 p0 = (modelMatrix * vec4(position, 1.0)).xz;
  vec3 tx, tz; float pk;
  vec3 P = seaPoint(p0, tx, tz, pk);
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
uniform vec2 uWind;
uniform float uRain;
uniform float uCloud;
uniform float uGlow;
uniform float uSparkle;
uniform float uIce;
uniform float uPix;
uniform vec4 uIsles[${NI}]; // x, z, radius, beach(0..1)
uniform vec4 uHull[${NH}];  // x, z, sin(heading), cos(heading)
uniform vec4 uHullB[${NH}]; // half length, half beam, speed, on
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
  float dth = bayer4(gl_FragCoord.xy);
  // screen-aligned coordinates: r.x runs right, r.y runs toward the camera
  vec2 r = vec2((p.x - p.y) * 0.7071, (p.x + p.y) * 0.7071);

  // --- the surface under this pixel, worked out exactly: height, lean, and how hard it is pinched ---
  vec3 tx, tz; float pkE;
  vec3 P = seaPoint(vP0, tx, tz, pkE);
  vec3 N = normalize(cross(tz, tx));
  float fold = 1.0 - (tx.x * tz.z - tx.z * tz.x);                    // 0 on open water, towards 1 where a crest is drawn thin
  float hS = P.y / max(uHrms, 0.02);                                 // height, in the sea's own measure: troughs -, crests +
  float fS = clamp(dot(N.xz / max(N.y, 0.3), normalize(uSunDir.xz + vec2(1e-4))) / max(uSteep, 0.003), -2.6, 2.6);   // faces leaning to the sun +

  // --- ripples: drifting, swirling patches that ride on the water and tear the wave bands into pieces ---
  vec2 rq = vP0 + uWind * uTime * 0.3;
  rq = vec2(dot(rq, vec2(uWind.y, -uWind.x)) * 0.6, dot(rq, uWind));   // drawn out along the crests, as wave faces are
  vec2 sw = vec2(sN(rq * 0.11 + vec2(uTime * 0.05, 3.0)), sN(rq * 0.11 + vec2(11.0, -uTime * 0.04))) - 0.5;
  float rip = sN(rq * 0.21 + sw * 2.6) * 0.5 + sN(rq * 0.53 - sw * 1.7 + vec2(-uTime * 0.1, uTime * 0.07)) * 0.32
            + sN(rq * 1.37 + sw * 1.1 + vec2(uTime * 0.16, uTime * 0.12)) * 0.18 - 0.5;

  // --- cel shading: three flat bands. Dark in the troughs, the sea's own blue, bright on the sunlit rising faces ---
  float tone = 0.5 + 0.15 * hS + 0.2 * fS + 0.42 * rip;
  float b1 = edge(0.39, tone), b2 = edge(0.64, tone);
  float toneQ = (b1 + b2) * 0.5;
  vec3 col = mix(mix(uDeep, uMid, b1), uLight, b2);
  // the top of a crest is a line: where the water stops rising along the wind. It is drawn a few centimetres wide,
  // and only where the crest is pinched sharp, so the sea carries short bright strokes and never a blob.
  float tear = sN(p * 0.7 + vec2(uTime * 0.13, -uTime * 0.09));
  float gw = dot(vec2(tx.y, tz.y), uWind);
  float ridgePx = abs(gw) / max(length(vec2(dFdx(gw), dFdy(gw))), 1e-6);
  float lineW = max(1.0, 0.06 / uPix);
  float ridge = 1.0 - smoothstep(lineW - 0.6, lineW + 0.6, ridgePx);
  float ridgeWide = 1.0 - smoothstep(lineW * 1.8 - 0.6, lineW * 1.8 + 0.6, ridgePx);
  float pinch = fold + (tear - 0.5) * 0.1;
  col = mix(col, mix(uLight, uFoam, 0.45), ridge * edge(0.27, pinch));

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
    // breakers: a broad lacy band that washes in and out, and a thinner broken line farther off
    float dn = d + (sN(p * 0.33 + isl.yx) - 0.5) * 3.2;
    float wash = sin(uTime * 0.8 + isl.x + sN(p * 0.07) * 5.0);
    float ring = dn - 1.4 - wash * 1.1;
    float ring2 = dn - 6.0 - sin(uTime * 0.6 + isl.z + 2.0) * 1.5;
    float f = (1.0 - smoothstep(0.5, 1.5, abs(ring))) + 0.75 * (1.0 - smoothstep(0.15, 0.6, abs(ring2))) * step(0.42, sN(p * 0.4 + vec2(uTime * 0.2, 0.0)));
    float inside = step(-2.5, d);
    shoreRim = max(shoreRim, (1.0 - smoothstep(0.8, 2.6, abs(ring))) * inside);
    shore = max(shore, f * inside);
  }
  float open = 1.0 - step(uCalm.x, p.x) * step(uCalm.y, p.y) * step(p.x, uCalm.z) * step(p.y, uCalm.w);
  shore *= open; shoreRim *= open;
  // dithered edge between open water and the pale shallows
  float shBand = floor(clamp(shallow, 0.0, 0.999) * 5.0 + dth) / 5.0;
  col = mix(col, uShallow * (0.78 + 0.32 * toneQ), shBand * 0.85);    // the bands still show over the pale shallows
  // the sea bed showing through: weed and stones as soft darker shapes
  if (shallow > 0.3) {
    float bed = step(0.62, sN(p * 0.23 + 3.0) * 0.7 + sN(p * 0.9) * 0.3);
    col = mix(col, uMid * 0.9, bed * 0.3 * smoothstep(0.3, 0.75, shallow));
  }

  // --- caustic net: a wobbling web of light over the sand of the shallows ---
  {
    float k = 0.5 * shallow * (1.0 - uIce * 0.6);
    if (k > 0.01) {
      vec2 wq = p + (vec2(sN(p * 0.35 + uTime * 0.05), sN(p * 0.35 + 19.0 - uTime * 0.04)) - 0.5) * 2.4;
      float c1 = caust(wq / 2.6, uTime * 0.55);
      float line = step(c1, max(0.045, uPix * 0.32));
      if (shallow > 0.15) line = max(line, step(caust(wq / 1.55 + 7.0, uTime * 0.7), max(0.05, uPix * 0.5)) * smoothstep(0.15, 0.5, shallow));
      col = mix(col, uLight * 1.25, line * k);
    }
  }

  // --- whitecaps: thin torn lines of froth where a crest is pinched hardest; none in a calm ---
  float fn = fbm(p * 0.33 + uWind * uTime * 0.15);
  float storm = clamp((uAmp - 0.15) / 1.7, 0.0, 1.0);
  float rim = 0.0;
  float foam = ridgeWide * edge(mix(0.4, 0.27, storm), pinch) * step(0.3, tear + storm * 0.2) * smoothstep(0.1, 0.24, uAmp);
  // a breaker carries one long line of it along its top
  foam = max(foam, edge(0.95, pkE) * step(0.3, tear));
  // spindrift: thin torn streaks of foam lying along the wind in a gale
  vec2 wr = vec2(dot(p, vec2(uWind.y, -uWind.x)), dot(p, uWind));
  float gale = smoothstep(0.9, 2.4, uAmp);
  float sline = sN(vec2(wr.x * 2.3, wr.y * 0.11 - uTime * 0.3));
  float patchy = step(0.52, sN(wr * vec2(0.16, 0.07) + uTime * 0.03));
  float streak = step(0.72 - 0.06 * gale, sline) * patchy * step(0.38, sN(wr * vec2(1.2, 0.9) - uTime * 0.2));
  rim = max(rim, streak * gale * 0.9);
  foam = max(foam, step(0.8 - 0.05 * gale, sline) * patchy * gale * lace(p * 1.7, uTime) * step(-0.3, hS));
  rim = max(rim, shoreRim * 0.8);
  foam = max(foam, step(0.5, shore) * lace(p * 1.3, uTime * 1.4));

  // --- hulls: a dark contact shadow, a froth line along the planking, a bow wave ---
  float hullShade = 0.0;
  for (int i = 0; i < ${NH}; i++) {
    vec4 hb = uHullB[i];
    if (hb.w <= 0.0) continue;
    vec4 ha = uHull[i];
    vec2 q = p - ha.xy;
    float lz = dot(q, ha.zw);
    float lx = dot(q, vec2(ha.w, -ha.z));
    if (abs(lz) > hb.x * 2.6 + 6.0 || abs(lx) > hb.y * 3.0 + 6.0) continue;
    // pointed-oval footprint, distance in metres (approximate)
    float nz = lz / hb.x;
    float wid = hb.y * (1.0 - 0.55 * smoothstep(0.1, 1.0, nz) - 0.12 * smoothstep(0.3, 1.0, -nz));
    float d = (length(vec2(lx / max(wid, 0.05), nz)) - 1.0) * min(hb.y, hb.x) * 1.15;
    float wob = (sN(p * 1.4 + uTime * 0.5) - 0.5) * 0.5;
    float sp = clamp(abs(hb.z) / 6.0, 0.0, 1.0);
    hullShade = max(hullShade, (1.0 - smoothstep(0.0, 0.5 + hb.y * 0.5, d)) * hb.w);
    float hs = clamp(hb.y * 0.55, 0.22, 1.0);                       // small boats make a small fuss
    wob *= hs;
    float ringW = hs * (0.2 + 0.45 * sp) + uAmp * 0.1;
    float fr = step(d + wob, ringW) * step(-0.35, d);
    rim = max(rim, step(d + wob, ringW + 0.4 * hs) * step(-0.35, d) * hb.w * 0.7);
    foam = max(foam, fr * lace(p * 1.6, uTime * 1.7) * hb.w);
    // bow wave: two lines peeling back from the stem
    if (sp > 0.08) {
      float back = hb.x * 0.9 - lz;
      float arm = abs(abs(lx) - (wid * 0.2 + back * 0.42));
      float vw = step(arm + wob * 0.6, 0.16 + 0.28 * sp) * step(0.0, back) * step(back, hb.x * (0.8 + 1.6 * sp)) * step(0.0, d);
      foam = max(foam, vw * sp * lace(p * 1.5, uTime * 2.0));
      rim = max(rim, step(arm + wob * 0.6, 0.5 + 0.3 * sp) * step(0.0, back) * step(back, hb.x * (0.8 + 1.6 * sp)) * step(0.0, d) * sp);
    }
  }
  // --- quay walls and piers: water darkens and laps along the stone ---
  for (int i = 0; i < ${NQ}; i++) {
    vec4 qb = uQuay[i];
    if (qb.z <= 0.0) continue;
    vec2 dq = abs(p - qb.xy) - qb.zw;
    float d = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0);
    if (d > 4.0) continue;
    float wob = (sN(p * 1.1 + uTime * 0.4) - 0.5) * 0.7;
    float lap = 0.35 + 0.25 * sin(uTime * 1.1 + p.x * 0.4 + p.y * 0.3) + uAmp * 0.25;
    hullShade = max(hullShade, (1.0 - smoothstep(0.0, 2.2, d)) * 0.8);
    rim = max(rim, step(d + wob, lap + 0.5) * step(0.0, d));
    foam = max(foam, step(d + wob, lap) * step(0.0, d) * lace(p * 1.4, uTime * 1.2));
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

  // --- sunlight: small hard glints that wink on the brightest faces and ride along with the water ---
  if (uSparkle > 0.01) {
    vec2 gp = vec2(vP0.x - vP0.y, (vP0.x + vP0.y) * 0.62) * 0.7071 / 1.15;   // cells square on the screen
    vec2 gc = floor(gp), gf = fract(gp) - 0.5;
    float gh = sH(gc);
    float wink = 1.0 - abs(fract(uTime * 0.55 + gh * 13.0) * 2.0 - 1.0);       // each swells and shrinks in its own time
    vec2 gd = abs(gf - (vec2(sH(gc + 3.3), sH(gc + 7.1)) - 0.5) * 0.55) * 1.15;
    float sz = (0.1 + 0.16 * sH(gc + 1.9)) * smoothstep(0.25, 0.8, wink);
    float star = step(sqrt(gd.x) + sqrt(gd.y), sqrt(max(sz, 1e-4)));          // a four-pointed spark
    col = mix(col, uFoam, star * step(0.7, tone) * step(0.45, gh) * min(1.0, uSparkle) * (1.0 - clamp(foam, 0.0, 1.0)));
  }

  // --- bioluminescence (deep zones at night) ---
  if (uGlow > 0.01) {
    float g = step(0.86, sN(p * 0.5 + uTime * 0.2)) * step(0.5, 0.3 + hS * 0.12 + fn * 0.5);
    float g2 = step(0.93, sN(p * 0.21 - uTime * 0.05));
    col += vec3(0.1, 0.9, 0.85) * (g * 0.8 + g2 * 0.35) * uGlow;
  }

  // --- lighting ---
  float shadow = getShadowMask();
  float cloud = smoothstep(0.5, 0.53, fbm(p * 0.011 + uWind * uTime * 0.012 + 40.0)) * uCloud;   // cloud shadows have an edge too
  vec3 wpos = vec3(vWorld.x, 0.0, vWorld.z);
  vec3 lamp = lampLight(wpos, vec3(0.0, 1.0, 0.0), 0.35) * 0.8;
  float ndl = clamp(normalize(uSunDir).y, 0.0, 1.0);                // one light for the whole sea: the bands stay flat
  vec3 lit = uAmbient + uSunCol * (0.55 + 0.45 * ndl) * mix(0.55, 1.0, shadow) * (1.0 - cloud * 0.38) + lamp;
  col *= lit;
  col = mix(col, uFoam * (uAmbient + uSunCol * 0.75 * mix(0.7, 1.0, shadow) + lamp), clamp(foam, 0.0, 1.0));

  // --- lantern reflections: a stack of short bright bars running toward the camera ---
  {
    float rowH = uPix * 2.0;
    float rowId = floor(r.y / rowH);
    float tick = floor(uTime * 3.0);
    float wob = (sH(vec2(rowId, tick)) - 0.5) * (0.7 + uAmp * 0.8);
    float broken = step(0.3, sH(vec2(rowId * 1.7 + 3.0, floor(uTime * 2.0 + rowId * 0.37))));
    vec2 rs = vec2(r.x, (rowId + 0.5) * rowH);
    vec3 rp = vec3((rs.x + rs.y) * 0.7071, 0.0, (rs.y - rs.x) * 0.7071);
    col += lampStreak(rp, 0.34 + uAmp * 0.25, wob) * broken * 0.5 * (1.0 - foam);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

const _o = { y: 0, dx: 0, dz: 0 };

export class Sea {
  constructor(size = 300, cell = 0.7, fine = 70) {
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
        uWind: { value: new THREE.Vector2(1, 0) },
        uRain: { value: 0 }, uCloud: { value: 0 }, uGlow: { value: 0 },
        uSparkle: { value: 1 }, uIce: { value: 0 }, uPix: { value: 0.1 },
      },
    ]);
    // lantern uniforms are shared with every lit material
    this.uniforms.uLampPos = WORLD_U.uLampPos;
    this.uniforms.uLampCol = WORLD_U.uLampCol;
    this.uniforms.uLampN = WORLD_U.uLampN;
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
    for (const w of this.waves) {             // each wave keeps its own phase, so tuning never makes the sea jump
      w.k = (TAU / w.len) * WATER.waveFrequency;
      w.phase -= Math.sqrt(9.81 * w.k) * WATER.waveSpeed * dt;
      if (w.phase < -TAU) w.phase += TAU;
    }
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
    let hsq = 0, steep = 0, steepSum = 0;
    this.waves.forEach((w, i) => {
      w.dx = Math.sin(w.angle); w.dz = Math.cos(w.angle);
      const full = (this.amp * w.share + w.floor * this.chop * WATER.calmWaves) * WATER.waveAmplitude;
      w.a = full * w.fade;
      hsq += full * full;
      steep += (w.a * w.k) ** 2; steepSum += w.a * w.k;
      w.ph = w.phase;
      u.uWaveA.value[i].set(w.dx, w.dz, w.k, w.ph);
      u.uWaveB.value[i].set(w.a, 0, 0, 0);
    });
    u.uHrms.value = Math.sqrt(hsq / 2);          // how high the sea stands, and how steep, so shading reads the same in any weather
    u.uSteep.value = Math.sqrt(steep / 4);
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
    const step = this.cell;                   // a square at a time: the vertices in view never swim
    this.mesh.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step);
    // nearest hulls and quay boxes to the view
    const ha = this.uniforms.uHull.value, hb = this.uniforms.uHullB.value;
    const near = (a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2);
    if (this.hulls.length > NH) this.hulls.sort(near);
    for (let i = 0; i < NH; i++) {
      const h = this.hulls[i];
      if (h) { ha[i].set(h.x, h.z, Math.sin(h.heading), Math.cos(h.heading)); hb[i].set(h.L / 2, h.B / 2, h.speed || 0, h.on ?? 1); }
      else hb[i].set(1, 1, 0, 0);
    }
    const qa = this.uniforms.uQuay.value;
    if (this.quays.length > NQ) this.quays.sort(near);
    for (let i = 0; i < NQ; i++) {
      const q = this.quays[i];
      if (q && Math.abs(q.x - x) - q.hx < 160 && Math.abs(q.z - z) - q.hz < 160) qa[i].set(q.x, q.z, q.hx, q.hz);
      else qa[i].set(0, 0, 0, 0);
    }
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
