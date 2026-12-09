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
export const WORLD_U = {
  uTexel: { value: 0.06 },                                                              // world size of one screen texel
  uLampPos: { value: Array.from({ length: NLAMP }, () => new THREE.Vector4(0, 0, 0, 0)) }, // xyz, range (0 = off)
  uLampCol: { value: Array.from({ length: NLAMP }, () => new THREE.Color(0, 0, 0)) },      // colour * intensity
  uLampN: { value: 0 },                                                                 // lamps in use this frame
  uWet: { value: 0 },                                                                    // 0 dry .. 1 soaked
  uSkyRef: { value: new THREE.Color(0x9fb4c4) },                                         // what puddles reflect
  uWTime: { value: 0 },
};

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

vec3 surfColor(vec3 c, vec4 sf, vec3 wp) {
  int id = int(sf.z + 0.5);
  if (id == 0) return c;
  bool planar = id == 7 || id == 9 || id == 10 || id == 13 || id == 14 || id == 21;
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
  }
  return c * m;
}
`;

// Extend a MeshToonMaterial with surface patterns, lantern light and wetness.
export function extendToon(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WORLD_U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSurf = surf;\n#ifdef USE_INSTANCING\nvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE_GLSL + LAMP_GLSL + SURF_GLSL)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        vec3 wN = inverseTransformDirection(normal, viewMatrix);
        {
          // soft ground (grass, sand, snow) is lit as if it were smoother than
          // its triangles, so hills shade in broad sweeps and not facet by facet
          int gid = int(vSurf.z + 0.5);
          if ((gid == 9 || gid == 10 || gid == 21) && wN.y > 0.35) {
            wN = normalize(mix(wN, vec3(0.0, 1.0, 0.0), 0.62));
            normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
          }
        }
        diffuseColor.rgb = surfColor(diffuseColor.rgb, vSurf, vWPos);
        float sWet = uWet * smoothstep(0.5, 0.9, wN.y);
        float sPud = 0.0;
        if (sWet > 0.01) {
          int sid = int(vSurf.z + 0.5);
          bool ground = sid == 7 || sid == 13 || sid == 14 || sid == 2 || sid == 3 || sid == 1;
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
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tif ( receiveShadow ) directLight.color *= step( 0.24, dot( geometryNormal, directLight.direction ) );'))
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        reflectedLight.directDiffuse += lampLight(vWPos, wN, 0.0) * diffuseColor.rgb;
        if (sWet > 0.01) {
          float gl = step(0.45, sN(vWPos.xz * 2.1)) * 0.5 + 0.5;
          totalEmissiveRadiance += lampStreak(vWPos, 0.55, (sN(vWPos.xz * 1.7) - 0.5) * 0.5) * (0.16 * sWet * gl + 0.5 * sPud);
        }`);
  };
  mat.customProgramCacheKey = () => 'saltwhistle-toon-5';
  return mat;
}

export const MAT = {
  main: extendToon(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp, side: THREE.DoubleSide })),
  // Lamps, windows, bioluminescence. Brightness is driven globally by time of day.
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }),
  // Glass: dark blue by day, warm and lit at night (colour driven by time of day).
  window: new THREE.MeshBasicMaterial({ color: 0x3f6f8c, side: THREE.DoubleSide, toneMapped: false }),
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
