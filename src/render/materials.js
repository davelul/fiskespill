// Shared materials. Almost everything in the world is drawn with MAT.main:
// a banded toon material using vertex colours. On top of the plain toon
// shading it paints crisp procedural surface detail (roof tiles, cobbles,
// planks, brick, grass ...) from a per-face surface type baked by the Builder,
// adds dithered pools of lantern light, and makes things wet when it rains.

import * as THREE from 'three';

function gradient(steps) {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(v * 255);
    data[i * 4 + 3] = 255;
  });
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const toonRamp = gradient([0.38, 0.38, 0.6, 0.82, 1.0, 1.0]);

// ---------------------------------------------------------------------------
// World lighting shared by every lit material and the sea
// ---------------------------------------------------------------------------
export const NLAMP = 28;
export const NWAVE = 11;   // the sea's wave components (render/water.js)
export const WORLD_U = {
  uTexel: { value: 0.06 },                                                              // world size of one screen texel
  uLampPos: { value: Array.from({ length: NLAMP }, () => new THREE.Vector4(0, 0, 0, 0)) }, // xyz, range (0 = off)
  uLampCol: { value: Array.from({ length: NLAMP }, () => new THREE.Color(0, 0, 0)) },      // colour * intensity
  uLampN: { value: 0 },                                                                 // lamps in use this frame
  uWet: { value: 0 },                                                                    // 0 dry .. 1 soaked
  uSkyRef: { value: new THREE.Color(0x9fb4c4) },                                         // what puddles reflect
  uWTime: { value: 0 },
  uNight: { value: 0 },                                                                  // 0 day .. 1 deep night
  uHour: { value: 12 },                                                                  // 0..24 hour of day
  uSunDir: { value: new THREE.Vector3(-0.45, 0.8, 0.35).normalize() },                   // world sun / moon dir
  uCloud: { value: 0 },                                                                  // cloud shadow cover (matches sea)
  uCloudDrift: { value: new THREE.Vector2() },                                           // sea.uniforms.uDrift for seamless cloud shadows
  uShadowTint: { value: new THREE.Color(0x88a8dc) },                                     // cool shadow colour shift
  uBounceCol: { value: new THREE.Color(0x42a8b0) },                                      // subtle sea-to-quay bounce
  uRimCol: { value: new THREE.Color(0xffbe72) },                                         // golden-hour / moonlight rim colour
  uRimStr: { value: 0 },                                                                 // rim light intensity
  uWindVec: { value: new THREE.Vector2(0.18, 0.14) },                                    // wind direction * strength for foliage sway
  uWarmBounce: { value: new THREE.Color(0xdca878) },                                     // warm indirect ground-bounce (fake GI)
  // the surf on the land: x the sea's clock (s), y how high the water runs up the sand (m), z how far a big crest
  // climbs a wall or a rock above the sea (m), w the height the sea runs at (rms, m)
  uSwash: { value: new THREE.Vector4(0, 0.24, 0, 0.05) },
  // the sea's own waves and its coast map (render/water.js fills them, and reads them here): the surge on walls
  uWaveA: { value: Array.from({ length: NWAVE }, () => new THREE.Vector4()) },
  uWaveB: { value: Array.from({ length: NWAVE }, () => new THREE.Vector4()) },
  uCoast: { value: null },
  uCoastC: { value: new THREE.Vector4(0, 0, 1, 0) },
};
// How high the sea stands at a spot, for the surface shader: vec2 wallSea(vec2 xz), now and a moment ago. The sea
// (render/water.js) puts its own wave model here when it loads; without a sea there is no surge.
export const SEA_HOOK = { glsl: 'vec2 wallSea(vec2 p0) { return vec2(0.0); }' };

// Hash / noise / dither helpers shared by the surface shader and the sea.
export const NOISE_GLSL = /* glsl */ `
float sH(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float sN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sH(i), sH(i + vec2(1.0, 0.0)), f.x), mix(sH(i + vec2(0.0, 1.0)), sH(i + vec2(1.0, 1.0)), f.x), f.y);
}
// The beat of the surf on a beach: 0 as a wave reaches the sand, running to 1 as the next one comes in. Each stretch
// of shore keeps its own time, so the waves fall along a beach one part after another. The sea draws the wave coming
// in by it (render/water.js) and the sand the water running up it (below), so the two keep step.
float swashPh(vec2 wp, float t) { return fract(t * 0.2 + sN(wp * 0.021 + 3.7) * 1.7 + sN(wp * 0.0063 + 11.0) * 2.1); }
// How far up the sand the water stands through that beat, 0..1: a quick rush up, a slow drain back.
float swashUp(float ph) { float u = 1.0 - ph / 0.2, d = 1.0 - (ph - 0.2) / 0.8; return ph < 0.2 ? 1.0 - u * u : d * d; }
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
`;

// Lantern light: dithered falloff bands, and the long reflection a lamp
// throws toward the camera on wet ground and water.
export const LAMP_GLSL = /* glsl */ `
uniform vec4 uLampPos[${NLAMP}];
uniform vec3 uLampCol[${NLAMP}];
uniform int uLampN;
vec3 lampLight(vec3 wp, vec3 wN, float wrap) {
  vec3 sum = vec3(0.0);
  float dth = bayer4(gl_FragCoord.xy);
  for (int i = 0; i < ${NLAMP}; i++) {
    if (i >= uLampN) break;
    vec4 L = uLampPos[i];
    if (L.w <= 0.0) continue;
    vec3 d = L.xyz - wp;
    float dist = length(d);
    float a = clamp(1.0 - dist / L.w, 0.0, 1.0);
    if (a <= 0.0) continue;
    float ndl = dot(wN, d) / max(dist, 0.001);
    float k = a * a * mix(clamp(ndl * 1.3 + 0.25, 0.0, 1.0), 1.0, wrap);
    k = floor(k * 6.0 + dth) / 6.0;
    sum += uLampCol[i] * k;
  }
  return sum;
}
// spread: half width of the streak in metres; wob: sideways wobble in metres
vec3 lampStreak(vec3 wp, float spread, float wob) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${NLAMP}; i++) {
    if (i >= uLampN) break;
    vec4 L = uLampPos[i];
    if (L.w <= 0.0) continue;
    vec2 q = wp.xz - L.xz;
    float h = max(L.y - wp.y, 0.4);
    float al = (q.x + q.y) * 0.7071 / (h * 1.28);   // 1 = the mirror image of the lamp
    if (al < 0.05 || al > 3.2) continue;
    float ac = (q.x - q.y) * 0.7071 + wob * (0.4 + al);
    float w = spread * (0.5 + 0.5 * al);
    float mk = (1.0 - smoothstep(w * 0.45, w, abs(ac))) * smoothstep(0.1, 0.55, al) * (1.0 - smoothstep(1.2, 3.0, al));
    sum += uLampCol[i] * mk * clamp(L.w / 14.0, 0.3, 1.2);
  }
  return sum;
}
`;

// Procedural surface patterns. sf = (u, v, id): u/v in metres along the face.
const SURF_GLSL = /* glsl */ `
uniform float uTexel;
uniform float uWet;
uniform vec3 uSkyRef;
uniform float uWTime;
uniform float uNight;
uniform vec3 uSunDir;
uniform float uCloud;
uniform vec2 uCloudDrift;
uniform vec3 uShadowTint;
uniform vec3 uBounceCol;
uniform vec3 uRimCol;
uniform float uRimStr;
uniform vec3 uWarmBounce;
uniform vec4 uSwash;
uniform vec4 uWaveA[${NWAVE}];
uniform vec4 uWaveB[${NWAVE}];
uniform sampler2D uCoast;   // r: how far this patch of sea is from land (/ 48 m), 0 on land
uniform vec4 uCoastC;       // its centre x, z, width in metres, and 1 once it has been drawn
float seaFrom(vec2 p) { return textureLod(uCoast, vec2(p.x - uCoastC.x, uCoastC.y - p.y) / uCoastC.z + 0.5, 0.0).r * 48.0; }
varying vec4 vSurf;
float sTx; // size of one screen texel in pattern units
varying vec3 vWPos;

// 1 inside a line of width w metres (never thinner than a texel) at the start of a cell
float sLine(float f, float cell, float w) { return step(f * cell, max(w, sTx * 1.05)); }
// 0 when a cell of this size is too small on screen to draw, 1 when comfortable
float sVis(float cell) { return clamp(cell / (sTx * 2.6) - 0.55, 0.0, 1.0); }

// Jittered cells: x = distance to the border, y = cell id, z = lit side (+) / shaded side (-)
vec3 sVoro(vec2 p) {
  vec2 ip = floor(p), fp = fract(p);
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  vec2 c1 = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j));
    vec2 hh = vec2(sH(ip + o), sH(ip + o + 31.7));
    vec2 r = o + 0.18 + 0.64 * hh - fp;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = hh.x; c1 = r; } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d2) - sqrt(d1), id, c1.x + c1.y);
}

// Creature skins (ids 25+). Their coordinates are given per vertex in pattern
// cells, sf.w is the strength, and detail fades out by its size on screen
// (derivatives), so the same model reads at any scale.
vec2 sFw;     // screen-space change of the pattern coordinates, set before surfColor runs
float sGloss; // wet highlight for this fragment (0 = matt)
float sGlint; // light of its own: the spark in an eye
vec3 skinColor(vec3 c, vec4 sf, int id) {
  vec2 uv = sf.xy;
  float k = clamp(sf.w < 0.0 ? -1.0 - sf.w : sf.w, 0.0, 1.0);   // painted patches carry -(1 + strength)
  vec2 fwv = sFw;
  float fw = max(fwv.x, fwv.y);
  float m = 1.0;
  if (id == 25) { // FSCALE: overlapping scales, free edge toward the tail (+u)
    vec2 q = uv * 0.5;
    float aa = fw * 0.75;
    float vis = clamp(1.5 - fw * 3.0, 0.0, 1.0) * k;
    const float R = 0.6;
    float k0 = floor(q.x * 2.0);
    float e = -1.0, sh = 9.0, tint = 0.5, rise = 0.0;
    for (int i = -1; i <= 2; i++) {            // columns from the head side: the first one covering q lies on top
      float kk = k0 + float(i);
      float off = 0.5 * mod(kk, 2.0);
      vec2 cc = vec2(kk * 0.5, floor(q.y - off + 0.5) + off);
      vec2 dd = (q - cc) * vec2(1.0, 1.25);
      float d = length(dd);
      if (d < R) { e = R - d; tint = sH(cc * 7.0 + 3.0); rise = dd.x / R; break; }
      sh = min(sh, d - R);
    }
    float rim = 1.0 - smoothstep(0.03, 0.09 + aa, e);          // the free edge catches the light
    float under = 1.0 - smoothstep(0.0, 0.16 + aa, sh);        // and shades the scale beneath it
    m = 1.0 + vis * (0.15 * rim - 0.3 * under * (1.0 - rim) + 0.09 * rise + 0.1 * (tint - 0.5) + 0.16 * step(0.9, tint));
    m *= 1.0 - 0.16 * k * (1.0 - smoothstep(0.1, 0.2 + fwv.y, abs(uv.y)));   // lateral line
    sGloss = 0.6 + 0.4 * vis * rim;
  } else if (id == 26) { // FSKIN: smooth skin, a faint mottle and scattered pores
    float vis = clamp(1.4 - fw * 2.2, 0.0, 1.0) * k;
    m = 1.0 + k * 0.1 * (sN(uv * 0.33) - 0.5) + vis * 0.09 * (sN(uv * 1.7 + 7.3) - 0.5);
    vec2 cl = floor(uv * 0.9), f = fract(uv * 0.9) - 0.5;
    float hh = sH(cl);
    float d = length(f - (vec2(sH(cl + 3.1), sH(cl + 7.7)) - 0.5) * 0.6);
    m *= 1.0 - 0.14 * vis * step(0.62, hh) * (1.0 - smoothstep(0.1, 0.16 + fw, d));
    m *= 1.0 - 0.12 * k * (1.0 - smoothstep(0.08, 0.16 + fwv.y, abs(uv.y)));  // lateral line
    sGloss = 1.0;
  } else if (id == 27) { // FIN: rays fanning from the root, forking toward the edge
    float fy = fwv.y;
    float vis = clamp(1.5 - fy * 3.2, 0.0, 1.0) * k;
    float d1 = abs(fract(uv.y + 0.5) - 0.5);                   // distance to the nearest ray
    float d2 = abs(fract(uv.y) - 0.5);                         // ... and to the fork between two rays
    float fork = smoothstep(0.5, 0.72, uv.x);
    float w = 0.07 + 0.05 * (1.0 - uv.x);
    float ray = max(1.0 - smoothstep(w, w + fy * 1.5 + 0.02, d1), fork * (1.0 - smoothstep(w * 0.8, w * 0.8 + fy * 1.5 + 0.02, d2)));
    float joint = step(0.5, fract(uv.x * 9.0 + 0.5 * floor(uv.y + 0.5))) * smoothstep(0.3, 0.5, uv.x);
    m = 1.0 + vis * (-0.2 * ray * (1.0 - 0.3 * joint) + 0.07 * (1.0 - ray) * uv.x);
    m *= 1.0 + 0.05 * k * (sN(vec2(uv.y * 0.7, uv.x * 3.0)) - 0.5);
    sGloss = 0.25;
  } else if (id == 28) { // EYE: iris, pupil (radius sf.w), dark rim and two sparks
    float r = length(uv);
    float aa = fw * 0.9 + 0.002;
    float pr = sf.w;
    vec3 iris = c * mix(1.1, 0.7, smoothstep(pr, 0.9, r));
    iris *= 0.9 + 0.2 * sN(uv / max(r, 0.001) * 3.5 + 11.0);
    iris *= 1.0 - 0.3 * (1.0 - smoothstep(pr, pr + 0.1, r));       // shadow round the pupil
    c = mix(vec3(0.02, 0.022, 0.035), iris, smoothstep(pr - aa, pr + aa, r));
    c = mix(c, vec3(0.03, 0.03, 0.045), smoothstep(0.89 - aa, 0.89 + aa, r));
    float g = 1.0 - smoothstep(0.2 - aa, 0.2 + aa, length(uv - vec2(0.3, 0.36)));
    g = max(g, 0.55 * (1.0 - smoothstep(0.09 - aa, 0.09 + aa, length(uv - vec2(-0.26, -0.32)))));
    c = mix(c, vec3(1.0), g);
    sGlint = g;
    sGloss = 0.0;
    return c;
  } else if (id == 29) { // SHELL: granulated carapace
    float vis = clamp(1.4 - fw * 2.6, 0.0, 1.0) * k;
    vec2 cl = floor(uv), f = fract(uv) - 0.5;
    float hh = sH(cl);
    vec2 o = (vec2(sH(cl + 3.1), sH(cl + 7.7)) - 0.5) * 0.5;
    float rad = 0.13 + 0.15 * hh;
    float bead = (1.0 - smoothstep(rad - fw, rad + fw, length(f - o))) * step(0.3, hh);
    float shd = (1.0 - smoothstep(rad, rad + 0.14 + fw, length(f - o - vec2(0.07, -0.09)))) * step(0.3, hh);
    m = 1.0 + vis * (0.16 * bead - 0.15 * shd * (1.0 - bead));
    m *= 1.0 + k * 0.1 * (sN(uv * 0.3 + 4.0) - 0.5);
    sGloss = 0.8;
  } else if (id == 30) { // RIDGE: growth lines, one per unit of u
    float vis = clamp(1.5 - fwv.x * 3.2, 0.0, 1.0) * k;
    float f = fract(uv.x);
    float groove = 1.0 - smoothstep(0.05, 0.1 + fwv.x * 1.5, min(f, 1.0 - f));
    m = 1.0 + vis * (0.14 * (f - 0.5) - 0.2 * groove + 0.07 * (sH(vec2(floor(uv.x), 5.0)) - 0.5));
    m *= 1.0 + k * 0.06 * (sN(uv * vec2(0.4, 0.9)) - 0.5);
    sGloss = 0.7;
  }
  return c * m;
}

vec3 surfColor(vec3 c, vec4 sf, vec3 wp) {
  int id = int(sf.z + 0.5);
  sGloss = 0.0; sGlint = 0.0;
  if (id == 0) return c;
  bool planar = id == 7 || id == 9 || id == 10 || id == 13 || id == 14 || id == 16 || id == 21;
  sTx = planar ? uTexel : uTexel / max(sf.w, 0.05);
  vec2 uv = sf.xy;
  float m = 1.0;
  if (id == 1) { // WOOD: a single timber, grain along u
    float g = sN(vec2(uv.x * 1.1, uv.y * 17.0));
    m = 1.0 + 0.07 * step(0.6, g) - 0.1 * step(g, 0.27);
    float kn = sH(floor(vec2(uv.x * 0.55, uv.y * 4.0)));
    m *= 1.0 - 0.14 * step(0.94, kn) * step(length(fract(vec2(uv.x * 0.55, uv.y * 4.0)) - 0.5), 0.3);
  } else if (id == 2 || id == 3) { // PLANKS
    if (id == 3) uv = uv.yx;
    const float bw = 0.25;
    float row = floor(uv.y / bw), fy = fract(uv.y / bw);
    float bl = 2.0 + sH(vec2(row, 7.0)) * 1.6;
    float ux = (uv.x + sH(vec2(row, 1.0)) * 5.0) / bl;
    float bid = sH(vec2(row, floor(ux)));
    float vis = sVis(bw);
    float g = sN(vec2(uv.x * 1.2 + bid * 9.0, uv.y * 19.0));
    m = 0.93 + 0.14 * floor(bid * 4.0) / 3.0;
    m *= 1.0 + 0.06 * step(0.62, g) - 0.07 * step(g, 0.25);
    float seam = max(sLine(fy, bw, 0.03), sLine(fract(ux), bl, 0.03));
    m = mix(1.0, m, 0.35 + 0.65 * vis) * (1.0 - 0.3 * seam * vis);
    // nail heads at board ends
    float nail = step(abs(fract(ux) * bl - 0.14), max(0.03, sTx * 0.55)) * step(abs(fy - 0.5) * bw, max(0.03, sTx * 0.55));
    m *= 1.0 - 0.25 * nail * vis;
  } else if (id == 4) { // TILE: clay roof tiles in half-offset rows
    const float th = 0.34, tw = 0.3;
    float row = floor(uv.y / th), fy = fract(uv.y / th);
    float ux = uv.x / tw + 0.5 * mod(row, 2.0);
    float fx = fract(ux);
    float tid = sH(vec2(floor(ux), row));
    float vis = sVis(tw);
    m = 0.86 + 0.26 * floor(tid * 5.0) / 4.0;
    m *= 1.0 - 0.16 * step(0.93, sH(vec2(floor(ux) + 3.0, row + 7.0)));                 // the odd weathered tile
    float rnd = 0.16 + 0.2 * abs(fx - 0.5);                                              // scalloped lower edge
    float lip = step(fy * th, max(rnd * th, sTx * 1.05));
    float gap = sLine(fx, tw, 0.028) * (1.0 - lip);
    float hi = step(1.0 - max(0.14, sTx * 1.05 / th), fy);
    m = mix(1.0, m, 0.4 + 0.6 * vis) * (1.0 - (0.4 * lip + 0.24 * gap) * vis) * (1.0 + 0.13 * hi * vis);
    // moss creeping in from the eaves on some roofs
    float moss = step(0.78, sN(uv * 0.55 + 3.0)) * step(0.6, sN(uv * 2.3));
    c = mix(c, c * vec3(0.72, 0.95, 0.6), moss * 0.5);
  } else if (id == 5) { // BRICK
    const vec2 cs = vec2(0.52, 0.21);
    float row = floor(uv.y / cs.y);
    float ux = uv.x / cs.x + 0.5 * mod(row, 2.0);
    float bid = sH(vec2(floor(ux), row));
    float vis = sVis(cs.y);
    float mort = max(sLine(fract(ux), cs.x, 0.03), sLine(fract(uv.y / cs.y), cs.y, 0.03));
    m = 0.84 + 0.3 * floor(bid * 4.0) / 3.0;
    m = mix(1.0, m, 0.4 + 0.6 * vis);
    c = mix(c * m, mix(c, vec3(0.78, 0.74, 0.68), 0.55), mort * vis);
    m = 1.0;
  } else if (id == 6) { // STONE: coursed blocks of uneven length
    const float ch = 0.48;
    float row = floor(uv.y / ch), fy = fract(uv.y / ch);
    float bl = 0.75 + sH(vec2(row, 4.0)) * 0.5;
    float ux = (uv.x + sH(vec2(row, 9.0)) * 3.0) / bl;
    float bid = sH(vec2(floor(ux), row));
    float vis = sVis(ch);
    float mort = max(sLine(fract(ux), bl, 0.035), sLine(fy, ch, 0.035));
    float hi = step(1.0 - max(0.09, sTx * 1.05 / ch), fy) * (1.0 - sLine(fract(ux), bl, 0.035));
    m = 0.88 + 0.24 * floor(bid * 4.0) / 3.0;
    m *= 1.0 + 0.05 * (step(0.9, sH(floor(uv / 0.08))) - step(sH(floor(uv / 0.08) + 9.0), 0.1));
    m = mix(1.0, m, 0.4 + 0.6 * vis) * (1.0 - 0.32 * mort * vis) * (1.0 + 0.08 * hi * vis);
  } else if (id == 7 || id == 14) { // COBBLE / FLAG: rounded setts or big flagstones, aligned to the screen
    vec2 rr = vec2(wp.x - wp.z, (wp.x + wp.z) * 0.82) * 0.7071;
    float cell = id == 7 ? 0.5 : 1.15;
    vec3 v = sVoro(rr / cell);
    float vis = sVis(cell * 0.8);
    float seam = step(v.x * cell, max(id == 7 ? 0.045 : 0.05, sTx * 0.75));
    m = 0.88 + 0.24 * floor(v.y * 5.0) / 4.0;
    if (id == 7) m *= 1.0 + 0.09 * step(0.16, v.z) - 0.08 * step(v.z, -0.2);
    else m *= 1.0 + 0.05 * (step(0.9, sH(floor(rr / 0.09))) - step(sH(floor(rr / 0.09) + 9.0), 0.1));
    m = mix(1.0, m, 0.35 + 0.65 * vis) * (1.0 - 0.3 * seam * vis);
    // moss and weeds in the joints here and there
    float moss = step(0.7, sN(rr * 0.35 + 5.0)) * seam * vis;
    c = mix(c, vec3(0.36, 0.5, 0.26), moss * 0.6);
  } else if (id == 8) { // PLASTER
    m = 0.97 + 0.06 * step(0.5, sN(uv * 0.9));
    m *= 1.0 - 0.07 * step(0.72, sN(vec2(uv.x * 2.6, uv.y * 0.35 + 2.0)));               // rain streaks
    m *= 1.0 - 0.05 * step(sH(floor(uv / 0.09)), 0.05);
  } else if (id == 9) { // GRASS
    vec2 rr = vec2(wp.x - wp.z, wp.x + wp.z) * 0.7071;
    m = 0.95 + 0.1 * step(0.5, sN(rr * 0.3)) + 0.05 * step(0.7, sN(rr * 0.9 + 4.0));
    vec2 cs = vec2(0.33, 0.3);
    vec2 cl = floor(rr / cs), f = fract(rr / cs);
    float hh = sH(cl);
    float vis = sVis(0.26);
    float bx = 0.2 + 0.6 * sH(cl + 5.3);
    float blade = step(abs(f.x - bx) * cs.x, sTx * 0.6) * step(0.2, f.y) * step(f.y, 0.45 + 0.35 * hh);
    m *= 1.0 + (hh > 0.55 ? 0.2 : -0.16) * blade * step(0.22, hh) * vis;
    float fl = sH(cl + 11.0);
    if (fl > 0.972) {
      float dot_ = step(length((f - 0.5) * cs), max(0.065, sTx * 0.8)) * vis;
      vec3 fc = fl > 0.99 ? vec3(0.98, 0.55, 0.62) : fl > 0.981 ? vec3(1.0, 0.86, 0.3) : vec3(0.97, 0.97, 0.92);
      c = mix(c, fc, dot_);
      m = mix(m, 1.0, dot_);
    }
  } else if (id == 10 || id == 13 || id == 21) { // SAND / DIRT / SNOW
    vec2 rr = vec2(wp.x - wp.z, wp.x + wp.z) * 0.7071;
    float hh = sH(floor(rr / 0.075));
    if (id == 10) {
      m = 1.0 + 0.07 * step(0.93, hh) - 0.09 * step(hh, 0.05);
      float w = sin(rr.y * 4.6 + sN(rr * 0.55) * 6.0);
      m *= 1.0 - 0.06 * step(0.78, w) * sVis(0.5);
      m *= 0.97 + 0.06 * step(0.5, sN(rr * 0.25));
    } else if (id == 13) {
      m = 0.96 + 0.08 * step(0.5, sN(rr * 0.4));
      m *= 1.0 + 0.1 * step(0.95, hh) - 0.12 * step(hh, 0.07);
      vec3 v = sVoro(rr / 0.6);
      m *= 1.0 + 0.1 * step(0.93, v.y) * step(0.12, v.x);                                   // a few pebbles
    } else {
      m = 0.97 + 0.05 * step(0.55, sN(rr * 0.22 + vec2(0.0, rr.y * 0.1)));
      c = mix(c, c * vec3(0.86, 0.92, 1.0), step(sN(rr * 0.5 + 9.0), 0.36) * 0.6);
      m *= 1.0 + 0.1 * step(0.965, hh);
    }
  } else if (id == 11) { // ROCK: tilted strata with cracks
    float s = uv.y * 2.3 + sN(uv * vec2(0.5, 1.2)) * 2.4 + uv.x * 0.25;
    float lay = sH(vec2(floor(s), 3.0));
    float vis = sVis(0.3);
    m = 0.9 + 0.2 * floor(lay * 3.0) / 2.0;
    m *= 1.0 - 0.22 * step(fract(s), 0.13) * vis;
    m *= 1.0 + 0.06 * (step(0.9, sH(floor(uv / 0.08))) - step(sH(floor(uv / 0.08) + 9.0), 0.1));
  } else if (id == 12 || id == 23) { // METAL: riveted plates with rust weeping from the seams; PLATE: the same, kept clean
    const vec2 cs = vec2(1.3, 0.78);
    float row = floor(uv.y / cs.y);
    float ux = uv.x / cs.x + 0.5 * mod(row, 2.0);
    vec2 f = vec2(fract(ux), fract(uv.y / cs.y));
    float vis = sVis(cs.y * 0.5);
    float seam = max(sLine(f.x, cs.x, 0.028), sLine(f.y, cs.y, 0.028));
    m = 0.95 + 0.1 * sH(vec2(floor(ux), row));
    float rv = step(abs(f.y * cs.y - 0.1), max(0.028, sTx * 0.55)) * step(abs(fract(uv.x / 0.2) - 0.5) * 0.2, max(0.028, sTx * 0.55));
    m *= (1.0 - 0.22 * seam * vis) * (1.0 + 0.16 * rv * vis * (1.0 - seam));
    if (id == 12) {
      float rust = step(0.74, sN(vec2(uv.x * 2.4, uv.y * 0.4))) * step(0.35, sN(uv * 3.0));
      c = mix(c, c * vec3(1.1, 0.78, 0.55), rust * 0.45);
    }
  } else if (id == 15) { // CLOTH
    m = 1.0 + 0.05 * (step(0.5, fract(uv.y / 0.17)) - 0.5) + 0.04 * (step(0.6, sN(uv * 1.4)) - 0.5);
  } else if (id == 16) { // LEAF: dabs of light and dark
    vec2 rr = vec2(wp.x - wp.z, (wp.x + wp.z) * 0.6 + wp.y * 1.1) * 0.7071;
    vec2 cs = vec2(0.34, 0.26);
    vec2 cl = floor(rr / cs + vec2(0.5 * mod(floor(rr.y / cs.y), 2.0), 0.0));
    vec2 f = fract(rr / cs + vec2(0.5 * mod(floor(rr.y / cs.y), 2.0), 0.0)) - 0.5;
    float hh = sH(cl);
    float dab = step(length(f * vec2(1.0, 1.5)), 0.36);
    m = 1.0 + (hh > 0.6 ? 0.16 : hh < 0.28 ? -0.15 : 0.0) * dab * sVis(0.26);
    m *= 0.97 + 0.07 * step(0.5, sN(rr * 0.6));
  } else if (id == 17) { // SLATE
    const float th = 0.3, tw = 0.42;
    float row = floor(uv.y / th), fy = fract(uv.y / th);
    float ux = uv.x / tw + 0.5 * mod(row, 2.0) + sH(vec2(row, 2.0)) * 0.2;
    float tid = sH(vec2(floor(ux), row));
    float vis = sVis(th);
    m = 0.9 + 0.2 * floor(tid * 4.0) / 3.0;
    float lip = sLine(fy, th, 0.04), gap = sLine(fract(ux), tw, 0.026) * (1.0 - lip);
    m = mix(1.0, m, 0.4 + 0.6 * vis) * (1.0 - (0.4 * lip + 0.24 * gap) * vis);
  } else if (id == 18) { // MASON: one dressed stone
    float hh = sH(floor(uv / 0.08));
    m = 1.0 + 0.06 * step(0.9, hh) - 0.08 * step(hh, 0.08);
    m *= 0.97 + 0.06 * step(0.55, sN(uv * 1.7));
  } else if (id == 19) { // HULL: painted strakes, scuffed
    const float sw = 0.3;
    float fy = fract(uv.y / sw);
    float vis = sVis(sw);
    m = 1.0 - 0.2 * sLine(fy, sw, 0.03) * vis + 0.06 * step(1.0 - max(0.12, sTx * 1.05 / sw), fy) * vis;
    m *= 1.0 - 0.07 * step(0.7, sN(vec2(uv.x * 0.7, uv.y * 5.0)));
    m *= 1.0 - 0.06 * step(sH(floor(uv / 0.09)), 0.04);
  } else if (id == 20) { // THATCH
    float row = floor(uv.y / 0.55), fy = fract(uv.y / 0.55);
    float g = sN(vec2(uv.x * 9.0, uv.y * 1.3 + row * 3.0));
    m = 1.0 + 0.1 * step(0.62, g) - 0.12 * step(g, 0.3);
    m *= 1.0 - 0.25 * sLine(fy, 0.55, 0.06) * sVis(0.4);
  } else if (id == 22) { // SCALE
    const float th = 0.07, tw = 0.09;
    float row = floor(uv.y / th);
    float ux = uv.x / tw + 0.5 * mod(row, 2.0);
    vec2 f = vec2(fract(ux) - 0.5, fract(uv.y / th));
    float d = length(f * vec2(1.0, 0.9));
    float vis = sVis(th);
    // each scale: a lit dome, a dark scalloped rim, a few pale ones
    m = 1.0 + (0.16 * step(d, 0.3) - 0.2 * step(0.44, d) - 0.04) * vis;
    m *= 1.0 + 0.14 * step(0.86, sH(vec2(floor(ux), row))) * vis;
  } else if (id == 24) { // ICE: faint blue banding and long cracks
    float s = uv.y * 1.5 + sN(uv * vec2(0.35, 0.9)) * 1.6 + uv.x * 0.12;
    float lay = sH(vec2(floor(s), 5.0));
    float vis = sVis(0.3);
    m = 0.95 + 0.08 * floor(lay * 3.0) / 2.0;
    c = mix(c, c * vec3(0.8, 0.93, 1.06), step(0.6, lay) * 0.6);
    float cr = sVoro(uv * vec2(0.5, 0.28)).x;
    m *= 1.0 - 0.16 * step(cr, 0.035) * vis;
    m *= 1.0 + 0.07 * step(0.93, sH(floor(uv / 0.08)));
  } else if (id >= 25) {
    return skinColor(c, sf, id);
  }
  return c * m;
}
`;

// Extend a MeshToonMaterial with surface patterns, lantern light and wetness.
export function extendToon(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WORLD_U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nuniform float uWTime;\nuniform vec2 uWindVec;\nvarying vec4 vSurf;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        if (abs(surf.z - 16.0) < 0.5 && surf.x > 0.5) {
          vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float wSp = length(uWindVec);
          vec2 wDir = wSp > 0.001 ? uWindVec / wSp : vec2(0.7071, 0.7071);
          vec2 wPerp = vec2(-wDir.y, wDir.x);
          float seed = surf.x;
          float h = clamp(surf.y, 0.0, 1.35);
          float bend = h * h;
          float rad = clamp(surf.w * 0.55, 0.0, 1.45);
          // Unique per-tree frequency & phase so neighbouring trees never sway in lockstep
          float freq = 0.70 + fract(seed * 0.317) * 0.65;
          float ph0 = seed * 3.71;
          // Slow travelling wind-gust wave sweeping across the landscape
          float gustWave = sin(dot(wp0.xz, wDir) * 0.19 - uWTime * (0.85 + wSp * 1.15) + sin(dot(wp0.xz, wPerp) * 0.13) * 1.6);
          float gust = 0.45 + 0.55 * gustWave;
          // Graceful whole-crown sway bending with the wind
          float swayMain = sin(uWTime * (0.95 + wSp * 0.85) * freq + ph0) * 0.68
                         + sin(uWTime * (0.42 + wSp * 0.38) * freq + ph0 * 1.93) * 0.32;
          float swayCross = sin(uWTime * (0.76 + wSp * 0.65) * freq + ph0 * 2.41 + 1.7);
          float treeAmp = (0.032 + wSp * 0.22) * bend * (0.62 + 0.58 * gust);
          vec2 disp = wDir * (wSp * 0.15 * bend + swayMain * treeAmp)
                    + wPerp * (swayCross * treeAmp * 0.42);
          // Gentle independent rustle on outer leaf tips & branch ends
          float rustlePh = uWTime * (2.3 + wSp * 2.6) * (0.82 + 0.36 * fract(seed * 0.73)) + wp0.x * 1.7 + wp0.z * 1.5 + wp0.y * 1.2;
          float rustleAmp = (0.010 + wSp * 0.036) * rad * h;
          disp += (wDir * sin(rustlePh) + wPerp * cos(rustlePh * 1.19)) * rustleAmp;
          transformed.xz += disp;
          transformed.y -= length(disp) * 0.16 * bend;
        }`)
      // (a negative surf.w marks a patch painted onto a creature's skin: it is pulled a
      // little toward the camera, so it never sinks into the surface it lies on)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSurf = surf;\nif (surf.w < 0.0) { mvPosition.z += 0.007 * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * mvPosition; }\n#ifdef USE_INSTANCING\nvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE_GLSL + LAMP_GLSL + SURF_GLSL + SEA_HOOK.glsl)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        vec3 wN = inverseTransformDirection(normal, viewMatrix);
        int gSid = int(vSurf.z + 0.5);
        {
          // soft ground (grass, sand, snow) is lit as if it were smoother than
          // its triangles, so hills shade in broad sweeps and not facet by facet
          if ((gSid == 9 || gSid == 10 || gSid == 21) && wN.y > 0.35) {
            wN = normalize(mix(wN, vec3(0.0, 1.0, 0.0), 0.62));
            normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
          }
        }
        sFw = fwidth(vSurf.xy);
        diffuseColor.rgb = surfColor(diffuseColor.rgb, vSurf, vWPos);
        // Automatic wet waterline darkening & sheen on pilings, quays, sea rocks and hulls
        float wlWet = smoothstep(0.46, 0.02, vWPos.y + sin(vWPos.x * 1.3 + vWPos.z * 1.1 + uWTime * 1.8) * 0.06);
        bool beachy = (gSid == 10 || gSid == 13) && wN.y > 0.25;
        diffuseColor.rgb *= mix(1.0, 0.72, wlWet * (beachy ? 0.35 : 1.0));
        // The swash: on a beach each wave runs up the sand and drains back (the beat the sea's own surf keeps): a
        // thin sheet of water with foam along its edge, lace left on it as it goes, and wet sand behind that dries
        // until the next one comes.
        if (beachy && uSwash.y > 0.001 && vWPos.y < 1.3 && vWPos.y > -0.5) {
          float ph = swashPh(vWPos.xz, uSwash.x);
          float top = uSwash.y * (0.62 + 0.38 * sN(vWPos.xz * 0.13 + 9.0));
          float up = swashUp(ph);
          float rag = (sN(vWPos.xz * 1.7 + 4.0) - 0.5) * 0.05 + (sN(vWPos.xz * 0.5 + 1.0) - 0.5) * 0.09;
          float y = vWPos.y;
          float lvl = 0.04 + top * up + rag * (0.4 + up);
          float fw = max(fwidth(y) * 1.2, 0.003);
          float under = 1.0 - smoothstep(lvl - fw, lvl + fw, y);
          float reach = 0.04 + top + rag * 1.4;                               // the highest the water came
          float damp = ph < 0.2 ? 0.42 : 1.0 - 0.58 * (ph - 0.2) / 0.8;        // drying since the last wave
          float wet = (1.0 - smoothstep(reach - fw, reach + fw * 2.0 + 0.02, y)) * damp;
          diffuseColor.rgb *= mix(1.0, 0.64, wet);
          if (under > 0.001) {
            float deep = clamp((lvl - y) / 0.24, 0.0, 1.0);                    // how much water stands over the sand here
            vec3 film = mix(diffuseColor.rgb * vec3(0.72, 1.0, 1.02) + uBounceCol * 0.2, uBounceCol * 1.35, deep * 0.6);
            float edge = 1.0 - smoothstep(0.0, fw * 3.5 + 0.022, lvl - y);     // the foam along its leading edge
            float lz = sN(vWPos.xz * 2.6 + vec2(uSwash.x * 0.3, 0.0)) * 0.6 + sN(vWPos.xz * 6.1 - vec2(0.0, uSwash.x * 0.25)) * 0.4;
            float lace = smoothstep(0.5, 0.6, lz) * (ph < 0.2 ? 0.9 : 0.8 * (1.0 - smoothstep(0.2, 0.8, ph)));
            float fo = clamp(max(edge * (ph < 0.2 ? 1.0 : 0.8), lace * (0.45 + 0.55 * (1.0 - deep))), 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, film, under * 0.8);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.99, 1.0), fo * under);
          }
        }
        // The surge on a wall. Where the sea stands against stone (a quay wall, a mole, armour rock, a skerry) each
        // crest that comes in climbs it: a sheet of broken water with a white lip runs up the face, hangs there and
        // drains back in threads. It is the sea's own height at the spot that lifts it (wallSea: the very waves that
        // are drawn), so the water climbs as the crest arrives and runs along the wall with it, a big crest high and
        // a small one hardly at all. Only stone that has open water before it (the coast map), and never timber: a
        // jetty stands on piles and lets the sea through.
        if ((gSid == 6 || gSid == 11 || gSid == 18) && !beachy && uSwash.z > 0.001 && vWPos.y > -0.8 && vWPos.y < uSwash.z * 1.45 + uSwash.w * 3.6 + 0.25) {
          vec2 hs = wallSea(vWPos.xz);
          vec2 upK = smoothstep(vec2(-0.5), vec2(2.0), hs / max(uSwash.w, 0.02));
          upK *= 0.35 + 0.65 * upK;                                     // (world/surf.js judges a crest by the same measure)
          float ragA = sN(vWPos.xz * 0.8 + vec2(uSwash.x * 0.3, 1.7)) - 0.5, ragB = sN(vWPos.xz * 2.9 + vec2(4.0, -uSwash.x * 0.45)) - 0.5;
          float steepK = 1.0 - smoothstep(0.12, 0.6, wN.y);              // 1 on a wall, 0 on the top and the shoulders of a rock
          float runK = uSwash.z * mix(0.45, 1.0, steepK);                // it is a wall that throws the water up: over a flat it only washes
          vec2 top = hs + runK * upK * (1.0 + ragA * 0.5) + ragB * 0.1 * upK;
          float y = vWPos.y, fw = max(fwidth(y) * 1.2, 0.004);
          float reach = runK * 0.8 + uSwash.w * 1.6 + ragA * 0.2;              // the stone stays wet as high as the big ones come
          if (y < max(max(top.x, top.y), reach) + fw * 2.0 + 0.06) {
            float gate = 1.0;
            if (uCoastC.w > 0.5) {
              vec2 hn = wN.xz; float hl = length(hn), cd;
              if (hl > 0.25) { hn /= hl; cd = max(seaFrom(vWPos.xz + hn * 1.3), seaFrom(vWPos.xz + hn * 2.6)); }
              else cd = max(max(seaFrom(vWPos.xz + vec2(2.0, 0.0)), seaFrom(vWPos.xz - vec2(2.0, 0.0))), max(seaFrom(vWPos.xz + vec2(0.0, 2.0)), seaFrom(vWPos.xz - vec2(0.0, 2.0))));
              gate = smoothstep(0.2, 0.8, cd);
            }
            if (gate > 0.01) {
              diffuseColor.rgb *= mix(1.0, 0.74, gate * (1.0 - smoothstep(reach - 0.08, reach + 0.06, y)) * (1.0 - wlWet));
              float along = vWPos.x + vWPos.z * 0.73;
              float run = sN(vec2(along * 5.5, y * 1.3 + uSwash.x * 1.7)) * 0.62 + sN(vec2(along * 13.0 + 7.0, y * 2.2 + uSwash.x * 2.6)) * 0.38;   // threads running down the face
              float under = 1.0 - smoothstep(top.x - fw, top.x + fw, y);
              if (under > 0.001) {
                float d = top.x - y, span = max(top.x - hs.x, 0.03);            // below the lip, and how high the sheet stands above the sea
                float lz = sN(vWPos.xz * 2.6 + vec2(uSwash.x * 0.3, 0.0)) * 0.6 + sN(vWPos.xz * 6.1 - vec2(0.0, uSwash.x * 0.25)) * 0.4;
                // the white along its top: unbroken on a dressed wall, torn into runs of froth on rough rock
                float torn = mix(1.0, smoothstep(0.34, 0.6, lz), gSid == 11 ? 0.85 : 0.2);
                float lip = (1.0 - smoothstep(0.0, 0.04 + 0.2 * span + fw * 2.0, d)) * torn;
                float air = clamp(1.0 - d / (span * 1.1 + 0.04), 0.0, 1.0);     // broken water high in the sheet, green water at its foot
                float rise = clamp((top.x - top.y) / (uSwash.z * 0.3 + 0.02), 0.0, 1.0);   // 1 while it climbs
                float white = lip + (0.4 + 0.45 * rise) * air * smoothstep(0.3, 0.62, run + air * 0.3);
                // over the top and the shoulders of a rock it is a thin wash with a fine edge and a little lace, not a
                // wall of white
                float wash = max(smoothstep(0.56, 0.7, lz) * 0.3, (1.0 - smoothstep(0.0, 0.02 + fw * 2.5, d)) * 0.8 * torn);
                white = clamp(mix(wash, white, steepK), 0.0, 1.0);
                vec3 body = mix(diffuseColor.rgb * vec3(0.55, 0.82, 0.86), uBounceCol * 1.3, 0.6);
                diffuseColor.rgb = mix(diffuseColor.rgb, body, under * gate * mix(0.42, 0.86, steepK));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.985, 1.0), white * under * gate);
                // broken water is bright with the whole sky's light: it shows on a wall that stands in shadow too
                totalEmissiveRadiance += uSkyRef * ((0.26 * white + 0.06) * under * gate * (1.0 - 0.75 * uNight));
              }
              // what it leaves as it drains: threads of white still running down where the water stood a moment ago
              float left = (1.0 - under) * (1.0 - smoothstep(top.y - fw, top.y + fw * 2.0, y));
              if (left > 0.001) {
                float k = clamp((top.y - y) / max(top.y - top.x, 0.02), 0.0, 1.0);          // 1 at the water, 0 where it reached
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.975, 1.0), smoothstep(0.5, 0.68, run + k * 0.22) * left * gate * (0.3 + 0.55 * k) * (0.3 + 0.7 * steepK));
              }
            }
          }
        }
        float sWet = uWet * smoothstep(0.5, 0.9, wN.y);
        float sPud = 0.0;
        if (sWet > 0.01) {
          bool ground = gSid == 7 || gSid == 13 || gSid == 14 || gSid == 2 || gSid == 3 || gSid == 1;
          float pn = sN(vWPos.xz * 0.33 + 17.0) * 0.7 + sN(vWPos.xz * 1.3) * 0.3;
          sPud = ground ? step(1.02 - 0.42 * sWet, pn + 0.1 * bayer4(gl_FragCoord.xy)) : 0.0;
          diffuseColor.rgb *= 1.0 - 0.3 * sWet;
          // puddles mirror the sky, with rain rings
          vec2 rc = floor(vWPos.xz / 0.9), rf = fract(vWPos.xz / 0.9) - 0.5;
          float rh = sH(rc), rt = fract(uWTime * 1.4 + rh * 7.0);
          float ring = (1.0 - smoothstep(0.0, 0.07, abs(length(rf) - rt * 0.42))) * (1.0 - rt) * step(0.45, rh);
          diffuseColor.rgb = mix(diffuseColor.rgb, uSkyRef * (0.5 + 0.35 * ring), sPud * 0.55);
        }`)
      // Faces that only graze the sun count as shaded. Otherwise the shadow map
      // decides texel by texel along the terminator and draws saw teeth there.
      // Drifting cloud shadows match the water shader's world coordinates seamlessly.
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        `getDirectionalLightInfo( directionalLight, directLight );
        if ( receiveShadow ) directLight.color *= step( 0.24, dot( geometryNormal, directLight.direction ) );
        if ( uCloud > 0.001 ) {
          vec2 cp = vWPos.xz * 0.011 + uCloudDrift * 0.012 + 40.0;
          float cf = sN( cp ) * 0.6 + sN( cp * 2.1 + 7.3 ) * 0.3 + sN( cp * 4.3 + 1.7 ) * 0.1;
          float cl = smoothstep( 0.42, 0.62, cf ) * uCloud;
          directLight.color *= ( 1.0 - cl * 0.38 );
        }`))
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        {
          // Cool shadow colour shift + warm indirect GI sun-bounce + turquoise sea bounce + water caustics
          float dLum = max(reflectedLight.directDiffuse.r, max(reflectedLight.directDiffuse.g, reflectedLight.directDiffuse.b));
          float cLum = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) + 0.001;
          float shAmt = clamp(1.0 - dLum / (cLum * 0.5), 0.0, 1.0);
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), uShadowTint, shAmt * 0.55);
          // Warm indirect ground-bounce (fake GI): shaded walls & eaves pick up sunlit warmth from cobbles/sand
          float backF = clamp(-dot(wN, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
          float giH = smoothstep(14.0, 0.5, vWPos.y) * (1.0 - uNight * 0.85);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * uWarmBounce * (shAmt * backF * giH * 0.22);
          // Sea bounce + sunlit dancing water caustics projected onto quay walls, pier pilings and hulls
          float seaB = smoothstep(5.5, 0.0, vWPos.y) * smoothstep(0.45, -0.35, wN.y) * (1.0 - uNight * 0.65);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounceCol * (seaB * 0.16);
          float cMask = smoothstep(2.6, 0.08, vWPos.y) * smoothstep(0.55, -0.35, wN.y) * (1.0 - uNight * 0.9) * (1.0 - uCloud * 0.55);
          if (cMask > 0.01) {
            vec2 cuv = (vWPos.xz + vec2(vWPos.y * 0.45, -vWPos.y * 0.35)) * 0.55;
            float cA = abs(sN(cuv + vec2(uWTime * 0.28, -uWTime * 0.22)) - 0.5);
            float cB = abs(sN(cuv * 1.65 - vec2(uWTime * 0.24, uWTime * 0.31) + 7.1) - 0.5);
            float caustWeb = 1.0 - smoothstep(0.02, 0.11, min(cA, cB));
            reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounceCol * (caustWeb * cMask * 0.48);
          }
        }
        reflectedLight.directDiffuse += lampLight(vWPos, wN, 0.0) * diffuseColor.rgb;
        if (sGloss > 0.0) { // creature skins: one soft wet highlight from the sun, a soft sheen at grazing angles
          vec3 sV = normalize(vViewPosition);
          #if NUM_DIR_LIGHTS > 0
          float sSp = pow(max(dot(normal, normalize(directionalLights[0].direction + sV)), 0.0), 20.0);
          reflectedLight.directDiffuse += directionalLights[0].color * (sGloss * 0.04 * smoothstep(0.1, 0.9, sSp));
          #endif
          reflectedLight.indirectDiffuse *= 1.0 + 0.35 * sGloss * pow(1.0 - abs(dot(normal, sV)), 3.0);
        } else {
          vec3 mV = normalize(vViewPosition);
          // Stylized crisp specular gleam on metal/copper plates, ice, painted hulls and wet surfaces
          float mSpec = (gSid == 12 || gSid == 23) ? 0.58 : (gSid == 24) ? 0.72 : (gSid == 19) ? 0.26 : 0.0;
          mSpec = max(mSpec, max(sWet * 0.45, wlWet * 0.58));
          if (mSpec > 0.01) {
            #if NUM_DIR_LIGHTS > 0
            vec3 mH = normalize(directionalLights[0].direction + mV);
            float mSp = pow(max(dot(normal, mH), 0.0), (gSid == 24 || gSid == 23) ? 36.0 : 22.0);
            reflectedLight.directDiffuse += directionalLights[0].color * (mSpec * 0.2 * smoothstep(0.18, 0.55, mSp));
            #endif
          }
          if (uRimStr > 0.01) { // subtle golden-hour & moonlight rim edge
            float fres = pow(1.0 - abs(dot(normal, mV)), 2.6);
            float sunSide = smoothstep(-0.2, 0.65, dot(wN, uSunDir));
            float upMask = smoothstep(-0.25, 0.35, wN.y);
            float rim = fres * (0.32 + 0.68 * sunSide) * upMask;
            rim = floor(rim * 5.0 + bayer4(gl_FragCoord.xy)) / 5.0;
            reflectedLight.directDiffuse += uRimCol * (rim * uRimStr) * (0.45 + 0.55 * diffuseColor.rgb);
          }
        }
        totalEmissiveRadiance += vec3(0.5 * sGlint);
        if (sWet > 0.01) {
          float gl = step(0.45, sN(vWPos.xz * 2.1)) * 0.5 + 0.5;
          totalEmissiveRadiance += lampStreak(vWPos, 0.55, (sN(vWPos.xz * 1.7) - 0.5) * 0.5) * (0.16 * sWet * gl + 0.5 * sPud);
        }`);
  };
  mat.customProgramCacheKey = () => 'saltwhistle-toon-10';
  return mat;
}

// Living window glass: subtle sky glint by day; varied warm hearth/oil-lamp
// tones, interior curtain shading, gentle flicker and dark upper rooms by night.
// Builder bakes each window's exact centroid (surf.xyz) and vertical fraction (surf.w)
// so lighting and dark/lit decisions never split a window pane across triangles.
function extendWindow(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WORLD_U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec3 vLPos;\nvarying vec4 vWin;\nvarying float vWinY;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvLPos = position;\nvWin = surf;\n#ifdef USE_INSTANCING\nvWinY = (modelMatrix * instanceMatrix * vec4(surf.xyz, 1.0)).y;\n#else\nvWinY = (modelMatrix * vec4(surf.xyz, 1.0)).y;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE_GLSL + '\nuniform float uNight;\nuniform float uHour;\nuniform float uWTime;\nuniform vec3 uSkyRef;\nvarying vec3 vLPos;\nvarying vec4 vWin;\nvarying float vWinY;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        {
          // Quantized pane centroid is identical across all vertices/triangles of a window.
          vec3 cell = floor(vWin.xyz * 8.0 + 0.5);
          float h1 = sH(cell.xz + cell.y * 19.3);
          float h2 = sH(cell.zx * 1.7 + cell.y * 37.1 + 11.0);
          float gy = clamp(vWin.w, 0.0, 1.0);
          // Daytime glass: deeper teal interior + crisp diagonal sky glint anchored to the pane
          vec3 loc = vLPos - vWin.xyz;
          float glint = smoothstep(0.45, 0.85, fract((loc.x + loc.z) * 0.75 - gy * 0.95 + h1));
          vec3 dayGlass = mix(vec3(0.11, 0.24, 0.34), mix(vec3(0.24, 0.44, 0.58), uSkyRef * 0.9, 0.55), 0.35 + 0.55 * glint);
          dayGlass *= mix(0.78, 1.08, gy);
          // Thumbnail renderer forces MAT.window.color to cool blue (r < b); respect that automatically.
          float nightAmt = clamp((diffuseColor.r - diffuseColor.b) * 2.5, 0.0, 1.0) * smoothstep(0.04, 0.7, uNight);
          if (nightAmt > 0.005) {
            // Ground-floor shops & boat cabins stay warmly lit; upper bedrooms turn off cleanly as whole panes
            float late = smoothstep(21.0, 23.5, uHour) + (1.0 - smoothstep(1.0, 4.5, uHour));
            float offChance = vWinY > 5.2 ? mix(0.26, 0.44, clamp(late, 0.0, 1.0)) : 0.0;
            float isLit = offChance > 0.001 ? step(offChance, h1) : 1.0;
            vec3 warm = h2 < 0.28 ? vec3(1.18, 0.62, 0.22)
                      : h2 < 0.62 ? vec3(1.14, 0.84, 0.38)
                      : h2 < 0.86 ? vec3(1.12, 0.95, 0.62)
                      : vec3(1.16, 0.74, 0.44);
            // Warmer & brighter lower down (lamp/table), softly shaded near top lintel/curtain
            float roomGrad = mix(1.15, 0.70, smoothstep(0.22, 0.95, gy));
            float flick = h1 > 0.62 ? (0.94 + 0.06 * sin(uWTime * (4.6 + h2 * 3.8) + h1 * 41.0)) : 1.0;
            float boost = 1.0 + 0.85 * nightAmt;
            vec3 darkNight = vec3(0.06, 0.10, 0.19) + uSkyRef * (0.08 * glint);
            vec3 litCol = warm * roomGrad * flick * boost;
            diffuseColor.rgb = mix(dayGlass, mix(darkNight, litCol, isLit), nightAmt);
          } else {
            diffuseColor.rgb = dayGlass;
          }
        }`);
  };
  mat.customProgramCacheKey = () => 'saltwhistle-window-2';
  return mat;
}

// See-through skin for the mythic fish: faint in the middle, brighter toward the outline (fresnel),
// so the glowing organs inside show and the silhouette still reads at any size.
function ghostMat() {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      float ghF = pow(1.0 - abs(dot(normalize(normal), geometryViewDir)), 1.6);
      diffuseColor.a = 0.26 + 0.64 * ghF;
      outgoingLight += diffuseColor.rgb * 0.45 * ghF;
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'saltwhistle-ghost-1';
  return m;
}

export const MAT = {
  main: extendToon(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp, side: THREE.DoubleSide })),
  // Lamps, windows, bioluminescence. Brightness is driven globally by time of day.
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }),
  // Glass: sky-glinted marine glass by day, varied warm hearth/lamp glow by night.
  window: extendWindow(new THREE.MeshBasicMaterial({ color: 0x3f6f8c, side: THREE.DoubleSide, toneMapped: false })),
  // Mythic fish skin (see ghostMat)
  ghost: ghostMat(),
  // Always fully lit (sparks, UI-ish world markers)
  flat: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }),
  // Under-water silhouettes
  shadow: new THREE.MeshBasicMaterial({ color: 0x06202e, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
  foam: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
  rope: new THREE.LineBasicMaterial({ color: 0xe8e2cf }),
};

export function toon(color, extra = {}) {
  return extendToon(new THREE.MeshToonMaterial({ color, gradientMap: toonRamp, side: THREE.DoubleSide, ...extra }));
}

const _day = new THREE.Color(0x3f6f8c), _night = new THREE.Color(0xffd27a);
// night: 0 (noon) .. 1 (deep night)
export function setNightLevel(night) {
  // values above 1 feed the bloom pass
  MAT.glow.color.setScalar(0.8 + 1.5 * night);
  MAT.window.color.copy(_day).lerp(_night, Math.min(1, night * 1.4)).multiplyScalar(1 + 0.9 * Math.min(1, night * 1.4));
}
