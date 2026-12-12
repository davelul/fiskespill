// Pixel-art render pipeline:
//   scene -> HDR target (colour + depth), one art pixel per screen pixel by
//            default, coarser when a bigger pixel size is chosen
//         -> bloom (bright pass, two blurred mips)
//         -> post pass (depth outlines, fog, light shafts, lightning, grading,
//            bloom, ordered-dither palette reduction)
//         -> canvas at full device resolution with a sharp-bilinear upscale, so
//            the art pixels stay crisp even at non-integer scales.
// The orthographic camera is snapped to the texel grid so nothing shimmers.

import * as THREE from 'three';
import { clamp, damp } from '../util.js';
import { WORLD_U, MAT } from './materials.js';

const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// Bright pass + 2x downsample.
const BRIGHT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform vec2 uPx;      // source texel
uniform float uThr;
varying vec2 vUv;
vec3 pick(vec2 uv) {
  vec3 c = min(texture2D(tColor, uv).rgb, vec3(6.0));
  float l = max(c.r, max(c.g, c.b));
  return c * smoothstep(uThr, uThr + 0.6, l);
}
void main() {
  vec3 c = pick(vUv + uPx * vec2(-0.5, -0.5)) + pick(vUv + uPx * vec2(0.5, -0.5)) + pick(vUv + uPx * vec2(-0.5, 0.5)) + pick(vUv + uPx * vec2(0.5, 0.5));
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;

// Separable 9-tap gaussian (linear taps).
const BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform vec2 uDir;     // texel * direction
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tColor, vUv).rgb * 0.2270270270;
  c += (texture2D(tColor, vUv + uDir * 1.3846153846).rgb + texture2D(tColor, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture2D(tColor, vUv + uDir * 3.2307692308).rgb + texture2D(tColor, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`;

// Sharp-bilinear upscale: nearest-neighbour look, but edges blend over exactly
// one output pixel so non-integer scales do not wobble.
const UP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform vec2 uSrc;
uniform vec2 uScale;
varying vec2 vUv;
void main() {
  vec2 tx = vUv * uSrc;
  vec2 i = floor(tx - 0.5) + 0.5;
  vec2 f = clamp((tx - i - 0.5) * uScale + 0.5, 0.0, 1.0);
  vec4 sharp = texture2D(tColor, (i + f) / uSrc);
  // Smooth enlargement only on the sea. Keep pixel art and UI edges crisp.
  gl_FragColor = vec4(sharp.a < 0.1 ? texture2D(tColor, vUv).rgb : sharp.rgb, 1.0);
}
`;

const POST_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform float uRange;      // far - near in world units
uniform float uTime;
uniform vec3 uTint;
uniform float uSat;
uniform float uFog;
uniform vec3 uFogCol;
uniform float uFlash;
uniform float uRays;
uniform vec3 uRayCol;
uniform float uVig;
uniform float uHurt;
uniform float uOutline;
uniform vec2 uScroll;      // world-anchored scroll for fog / rays
uniform vec4 uVeil;        // rain veils: x how thick, yz how far they have drifted with the wind, w their slow change
uniform vec2 uVeilDir;     // the wind's direction in the same (scroll) frame
uniform sampler2D tBloomA;
uniform sampler2D tBloomB;
uniform float uBloom;
uniform bool uUpscale;
uniform float uLevels;     // colour steps per channel (ordered dither), 0 = off
uniform float uAoStr;      // contact ambient occlusion strength
uniform vec3 uAoTint;      // cool tint applied inside contact creases
uniform float uReflStr;    // calm harbour/shore water reflection strength
varying vec2 vUv;

float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// Khronos PBR Neutral tone mapper: preserves vibrant stylized colours below 0.78
// while rolling off bright HDR highlights (lamps, windows, sunset, bloom) smoothly.
vec3 toneMapNeutral(vec3 color) {
  const float startCompression = 0.78;
  const float desaturation = 0.14;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return max(color, vec3(0.0));
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(vec3(newPeak), color, g);
}

void main() {
  vec2 px = 1.0 / uRes;
  vec4 baseTex = texture2D(tColor, vUv);
  // The HD sea reserves zero alpha in the opaque HDR target. Keep the
  // palette, screen-door shading and outlines on solid silhouettes only.
  bool water = baseTex.a < 0.16;
  vec3 col = baseTex.rgb;
  if (water) {
    // Filter isolated subpixel glints in linear light, never across a hull.
    vec3 sum = vec3(0.0);
    float weight = 0.0;
    for (int j = 0; j < 4; j++) {
      vec2 offset = j == 0 ? vec2(px.x, 0.0) : j == 1 ? vec2(-px.x, 0.0)
                  : j == 2 ? vec2(0.0, px.y) : vec2(0.0, -px.y);
      vec4 n = texture2D(tColor, vUv + offset);
      float w = n.a < 0.16 ? 1.0 : 0.0;
      sum += n.rgb * w;
      weight += w;
    }
    col = (col * 4.0 + sum) / (4.0 + weight);
  }
  float d = texture2D(tDepth, vUv).r;

  // Depth outlines: darken pixels that sit in front of something much farther away.
  float dl = texture2D(tDepth, vUv + vec2(-px.x, 0.0)).r;
  float dr = texture2D(tDepth, vUv + vec2(px.x, 0.0)).r;
  float du = texture2D(tDepth, vUv + vec2(0.0, px.y)).r;
  float dd = texture2D(tDepth, vUv + vec2(0.0, -px.y)).r;
  float far = max(max(dl, dr), max(du, dd));
  float edge = water ? 0.0 : step(0.55, (far - d) * uRange);
  col *= mix(1.0, 0.42, edge * uOutline);
  // Soft inner highlight on the opposite side for a hand-pixelled rim.
  float near = min(min(dl, dr), min(du, dd));
  float rim = water ? 0.0 : step(0.55, (d - near) * uRange) * (1.0 - edge);
  col *= 1.0 - rim * 0.12 * uOutline;

  // Symmetric 4-pair orthographic contact AO: cancels flat tilted planes (water,
  // cobbles, roofs) and grounds crates, walls, piers and characters in cool shade.
  if (!water && uAoStr > 0.005) {
    float ang = bayer4(gl_FragCoord.xy) * 1.570796;
    float ao = 0.0;
    for (int i = 0; i < 4; i++) {
      float a = ang + float(i) * 0.785398;
      float rad = (i == 0 || i == 2) ? 2.2 : 4.6;
      vec2 off = vec2(cos(a), sin(a)) * rad * px;
      float dA = texture2D(tDepth, vUv + off).r;
      float dB = texture2D(tDepth, vUv - off).r;
      float diffA = (d - dA) * uRange;
      float diffB = (d - dB) * uRange;
      float wA = 1.0 - smoothstep(1.1, 2.6, abs(diffA));
      float wB = 1.0 - smoothstep(1.1, 2.6, abs(diffB));
      float avg = 0.5 * (diffA * wA + diffB * wB);
      ao += smoothstep(0.05, 0.68, avg);
    }
    ao = clamp(ao * 0.34, 0.0, 1.0);
    col *= mix(vec3(1.0), uAoTint, ao * uAoStr);
  }

  // Rippled screen-space reflections in calm harbour & near-quay water (tagged via alpha < 0.85)
  if (!water && baseTex.a < 0.82 && uReflStr > 0.005) {
    float calm = clamp((0.84 - baseTex.a) / 0.66, 0.0, 1.0);
    float edgeY = -1.0;
    float prevY = vUv.y;
    for (int i = 1; i <= 7; i++) {
      float sy = vUv.y + float(i) * 0.022;
      if (sy > 0.99) break;
      if (texture2D(tColor, vec2(vUv.x, sy)).a > 0.92) {
        // Refine shoreline edge halfway back for a crisp mirror pivot
        float midY = 0.5 * (prevY + sy);
        edgeY = texture2D(tColor, vec2(vUv.x, midY)).a > 0.92 ? midY : sy;
        break;
      }
      prevY = sy;
    }
    if (edgeY > 0.0) {
      float dist = edgeY - vUv.y;
      float mirY = clamp(edgeY + dist * 0.82, 0.0, 0.995);
      float row = floor(vUv.y * uRes.y * 0.5);
      float rip = (sin(row * 0.85 + uTime * 2.8 + vUv.x * 22.0) * 0.6 + sin(row * 1.9 - uTime * 2.1) * 0.4) * 0.0028 * (0.35 + dist * 4.5);
      vec2 suv = vec2(clamp(vUv.x + rip, 0.002, 0.998), mirY);
      vec4 ref = texture2D(tColor, suv);
      float dRef = texture2D(tDepth, suv).r;
      if (ref.a > 0.92 && (d - dRef) * uRange > -26.0) {
        float fade = (1.0 - smoothstep(0.015, 0.16, dist)) * smoothstep(0.002, 0.012, dist);
        float bars = 0.72 + 0.28 * step(0.35, fract(row * 0.5 + bayer4(gl_FragCoord.xy) * 0.4));
        col = mix(col, ref.rgb * vec3(0.86, 0.94, 1.02), calm * fade * bars * uReflStr);
      }
    }
  }

  // Bloom: lanterns, lit windows, sun glitter and lightning spill light.
  vec3 bloom = texture2D(tBloomA, vUv).rgb * 0.55 + texture2D(tBloomB, vUv).rgb * 0.75;
  col += bloom * uBloom;

  // Grade
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat) * uTint;

  // Light shafts (pixel-quantised diagonal bands drifting with the clouds)
  if (uRays > 0.01) {
    vec2 w = vUv * vec2(uRes.x / uRes.y, 1.0) + uScroll * 0.6;
    float band = vnoise(vec2((w.x + w.y * 0.55) * 3.2, uTime * 0.03));
    band = smoothstep(0.5, 0.82, band) * (0.65 + 0.35 * vnoise(w * 1.5 + uTime * 0.05));
    // they brighten what they fall on instead of laying a pale slab over dark water
    col += uRayCol * band * uRays * (0.35 + 0.65 * vUv.y) * (0.25 + 1.5 * clamp(l, 0.0, 1.0));
  }

  // Fog: banks of it, anchored to the world and drifting slowly, that close in thicker with distance (up the view is
  // farther off than down it). The clear water round the boat is ragged and changes as the banks roll by, so it never
  // reads as a ring; warm lanterns scatter through it.
  if (uFog > 0.01) {
    vec2 c = (vUv - vec2(0.5, 0.5)) * vec2(uRes.x / uRes.y, 1.0);
    float r = length(vec2(c.x, c.y * (c.y > 0.0 ? 1.35 : 1.05)));
    vec2 w = vUv * vec2(uRes.x / uRes.y, 1.0) * 1.6 + uScroll * 1.45;
    float bank = vnoise(w + vec2(uTime * 0.03, 0.0)) * 0.55 + vnoise(w * 2.1 - vec2(uTime * 0.02, uTime * 0.015)) * 0.3 + vnoise(w * 4.7 + vec2(0.0, uTime * 0.04)) * 0.15;
    float big = vnoise(w * 0.45 - vec2(uTime * 0.012, -uTime * 0.008) + 7.0);
    float rr = r + (bank - 0.5) * 0.42 * smoothstep(0.04, 0.2, r) + (big - 0.5) * 0.2;   // the boat itself stays clear
    float f = uFog * (0.14 + 0.86 * smoothstep(0.12, 0.64 - uFog * 0.22, rr)) + uFog * (bank - 0.45) * 0.4;
    f = clamp(f, 0.0, 0.97);
    col = mix(col, uFogCol, f);
    // Warm lanterns and windows scatter softly through mist instead of vanishing into flat grey
    col += bloom * uBloom * (0.32 + 0.58 * f) * uFog;
  }

  // Rain veils: in heavy rain and squalls, curtains of thicker rain drift across with the wind, long across its
  // run and narrow along it. World-anchored (uScroll) and carried by how far the wind has blown (uVeil.yz).
  if (uVeil.x > 0.004) {
    vec2 w = vUv * vec2(uRes.x / uRes.y, 1.0) * 1.1 + uScroll - uVeil.yz;
    vec2 n = vec2(-uVeilDir.y, uVeilDir.x);
    float a = dot(w, uVeilDir), b = dot(w, n);
    float v = vnoise(vec2(a * 1.5, b * 0.38 + uVeil.w) + 11.0) * 0.65 + vnoise(vec2(a * 3.4, b * 0.9 - uVeil.w) + 3.0) * 0.35;
    float veil = smoothstep(0.4, 0.82, v) * uVeil.x;
    col = mix(col, uFogCol * 0.9, veil);
  }

  col += vec3(0.75, 0.82, 1.0) * uFlash;

  vec2 v = vUv - 0.5;
  float vig = smoothstep(0.35, 0.95, length(v * vec2(1.15, 1.0)));
  col *= 1.0 - vig * uVig;
  col = mix(col, vec3(0.75, 0.05, 0.05), vig * uHurt);

  // Filmic highlight rolloff, then sRGB encode and ordered dither.
  col = toneMapNeutral(max(col, vec3(0.0)));
  col = clamp(col, 0.0, 1.0);
  col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  if (!water && uLevels > 0.5) col = floor(col * uLevels + bayer4(gl_FragCoord.xy)) / uLevels;
  gl_FragColor = vec4(col, water && uUpscale ? 0.0 : 1.0);
}
`;

export class Gfx {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = true;

    this.pixelScale = 2;
    this.dpr = 1;
    this.w = 2; this.h = 2;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b2233);

    // Isometric camera: yaw 45 deg, looking down.
    this.yaw = Math.PI / 4;
    this.pitch = THREE.MathUtils.degToRad(38);
    this.viewDir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    this.viewH = 34;
    this.viewHTarget = 34;
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 700);
    this.camera.layers.enable(2);
    this.reflCam = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 700);
    this._reflClip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02)];
    this._reflMat = new THREE.Matrix4();
    this.rtRefl = null;
    this.target = new THREE.Vector3();
    this.shake = 0;
    this._shakeV = new THREE.Vector3();

    // Lights
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x35506b, 1.1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.05;
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 400;
    this.scene.add(this.sun, this.sun.target);
    this.sunDir = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();
    this.shadowSpan = 32;

    // Post
    this.rt = null;
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.post = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null }, tDepth: { value: null },
        uRes: { value: new THREE.Vector2(2, 2) }, uRange: { value: 699 }, uTime: { value: 0 },
        uTint: { value: new THREE.Color(1, 1, 1) }, uSat: { value: 1 },
        uFog: { value: 0 }, uFogCol: { value: new THREE.Color(0xc8d4dc) },
        uFlash: { value: 0 }, uRays: { value: 0 }, uRayCol: { value: new THREE.Color(0xfff0c0) },
        uVig: { value: 0.35 }, uHurt: { value: 0 }, uOutline: { value: 1 },
        uScroll: { value: new THREE.Vector2() },
        uVeil: { value: new THREE.Vector4() }, uVeilDir: { value: new THREE.Vector2(1, 0) },
        tBloomA: { value: null }, tBloomB: { value: null }, uBloom: { value: 0.5 }, uUpscale: { value: false }, uLevels: { value: 0 },
        uAoStr: { value: 0.52 }, uAoTint: { value: new THREE.Color(0x3a4d78) },
        uReflStr: { value: 0.28 },
      },
      vertexShader: FS_VERT,
      fragmentShader: POST_FRAG,
      depthTest: false, depthWrite: false,
    });
    const pass = (frag, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: FS_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.bright = pass(BRIGHT_FRAG, { tColor: { value: null }, uPx: { value: new THREE.Vector2() }, uThr: { value: 1.0 } });
    this.blur = pass(BLUR_FRAG, { tColor: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.up = pass(UP_FRAG, { tColor: { value: null }, uSrc: { value: new THREE.Vector2(2, 2) }, uScale: { value: new THREE.Vector2(1, 1) } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post);
    this.quad.frustumCulled = false;
    this.postScene.add(this.quad);
    this.bloomOn = true;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const W = window.innerWidth, H = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Auto: one art pixel for every pixel the screen has (capped at 2x DPR). A forced scale makes
    // the art pixels that many screen pixels big (chunkier, and faster).
    this.pixelScale = this.forceScale > 0 ? this.forceScale : 1 / this.dpr;
    this.w = Math.max(2, Math.ceil(W / this.pixelScale));
    this.h = Math.max(2, Math.ceil(H / this.pixelScale));
    const cw = this.w * this.pixelScale, ch = this.h * this.pixelScale;
    const dw = Math.round(cw * this.dpr), dh = Math.round(ch * this.dpr);
    this.dw = dw; this.dh = dh;
    this.directOut = dw === this.w && dh === this.h;
    this.renderer.setSize(dw, dh, false);
    this.canvas.style.width = cw + 'px';
    this.canvas.style.height = ch + 'px';
    this._rect = { left: 0, top: 0, width: cw, height: ch };
    // finer art pixels want finer shadows
    const sm = this.h > 1400 ? 4096 : 2048;
    if (this.sun.shadow.mapSize.x !== sm) {
      this.sun.shadow.mapSize.set(sm, sm);
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    }
    for (const t of [this.rt, this.rtOut, this.rtRefl, ...(this.rtBloom || [])]) if (t) { t.depthTexture?.dispose(); t.dispose(); }
    this.rt = new THREE.WebGLRenderTarget(this.w, this.h, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType, depthBuffer: true,
    });
    this.rt.depthTexture = new THREE.DepthTexture(this.w, this.h);
    this.rt.depthTexture.type = THREE.UnsignedIntType;
    const lin = (w, h, type) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type, depthBuffer: false });
    this.rtOut = this.directOut ? null : lin(this.w, this.h, THREE.UnsignedByteType);
    const w2 = Math.ceil(this.w / 2), h2 = Math.ceil(this.h / 2), w4 = Math.ceil(this.w / 4), h4 = Math.ceil(this.h / 4);
    this.rtRefl = new THREE.WebGLRenderTarget(Math.max(2, w2), Math.max(2, h2), {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType, depthBuffer: true,
    });
    this.rtBloom = [lin(w2, h2, THREE.HalfFloatType), lin(w2, h2, THREE.HalfFloatType), lin(w4, h4, THREE.HalfFloatType), lin(w4, h4, THREE.HalfFloatType)];
    const u = this.post.uniforms;
    u.tColor.value = this.rt.texture;
    u.uUpscale.value = !this.directOut;
    u.tDepth.value = this.rt.depthTexture;
    u.uRes.value.set(this.w, this.h);
    u.tBloomA.value = this.rtBloom[0].texture;
    u.tBloomB.value = this.rtBloom[2].texture;
    if (this.rtOut) {
      this.up.uniforms.tColor.value = this.rtOut.texture;
      this.up.uniforms.uSrc.value.set(this.w, this.h);
      this.up.uniforms.uScale.value.set(dw / this.w, dh / this.h);
    }
    this._applyCamera();
  }

  get texel() { return this.viewH / this.h; }

  _applyCamera() {
    const aspect = this.w / this.h;
    const c = this.camera;
    c.top = this.viewH / 2; c.bottom = -this.viewH / 2;
    c.right = (this.viewH * aspect) / 2; c.left = -c.right;
    c.updateProjectionMatrix();
    this.post.uniforms.uRange.value = c.far - c.near;
  }

  // Smoothly follow a world point; dt-based.
  follow(x, y, z, dt, snap = false) {
    if (snap) this.target.set(x, y, z);
    else {
      this.target.x = damp(this.target.x, x, 5, dt);
      this.target.y = damp(this.target.y, y, 2, dt);
      this.target.z = damp(this.target.z, z, 5, dt);
    }
    this.viewH = snap ? this.viewHTarget : damp(this.viewH, this.viewHTarget, 2.5, dt);
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  updateCamera() {
    this._applyCamera();
    const c = this.camera;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = _v0.set(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    this.viewDir.copy(dir);
    const t = _v1.copy(this.target);
    if (this.shake > 0) {
      const s = this.shake * this.shake;
      t.x += (Math.random() - 0.5) * s; t.y += (Math.random() - 0.5) * s * 0.6; t.z += (Math.random() - 0.5) * s;
    }
    c.position.copy(t).addScaledVector(dir, 300);
    c.up.set(0, 1, 0);
    c.lookAt(t);
    c.updateMatrixWorld();
    // Snap to texel grid in camera space.
    const right = _v2.setFromMatrixColumn(c.matrixWorld, 0);
    const up = _v3.setFromMatrixColumn(c.matrixWorld, 1);
    const tx = this.texel;
    const pr = c.position.dot(right), pu = c.position.dot(up);
    c.position.addScaledVector(right, Math.round(pr / tx) * tx - pr);
    c.position.addScaledVector(up, Math.round(pu / tx) * tx - pu);
    c.updateMatrixWorld();

    // Sun + shadow frustum follow the view, snapped to shadow texels.
    // (as tight around the view as it can be, in steps so that zooming does
    // not re-fit it every frame: the tighter the box, the crisper the shadows)
    const span = Math.max(this.shadowSpan, Math.ceil((this.viewH * 1.15 + 6) / 8) * 8);
    const sc = this.sun.shadow.camera;
    if (sc.right !== span) {
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
      sc.updateProjectionMatrix();
    }
    const st = (span * 2) / this.sun.shadow.mapSize.x;
    // push the lookup out cleanly for PCF so grazing faces never shadow themselves in comb stripes
    this.sun.shadow.normalBias = st * 1.65;
    const sx = Math.round(this.target.x / st) * st, sz = Math.round(this.target.z / st) * st;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx, 0, sz).addScaledVector(this.sunDir, 180);
    this.sun.target.updateMatrixWorld();
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.postScene, this.postCam);
  }

  // True orthographic planar reflection pass across y = 0 into half-res HDR target.
  // Clears to (0,0,0,0) so reflected geometry carries premultiplied RGB with alpha=1 while sky stays alpha=0.
  renderReflection(sea, time = 0) {
    if (!this.rtRefl || !sea) return;
    const c = this.camera, rc = this.reflCam, r = this.renderer;
    const pad = 1.08;
    rc.left = c.left * pad; rc.right = c.right * pad;
    rc.top = c.top * pad; rc.bottom = c.bottom * pad;
    rc.near = c.near; rc.far = c.far;
    rc.updateProjectionMatrix();

    // Mirror camera position & forward direction across y = 0; up=(0,1,0) keeps right-handed front-face winding!
    rc.position.set(c.position.x, -c.position.y, c.position.z);
    _v0.set(0, 0, -1).transformDirection(c.matrixWorld);
    _v1.set(rc.position.x + _v0.x * 100, rc.position.y - _v0.y * 100, rc.position.z + _v0.z * 100);
    rc.up.set(0, 1, 0);
    rc.lookAt(_v1);
    rc.updateMatrixWorld();

    this._reflMat.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);
    sea.uniforms.uReflMat.value.copy(this._reflMat);
    sea.uniforms.uReflTex.value = this.rtRefl.texture;
    sea.uniforms.uReflOn.value = 1;

    const prevVis = sea.mesh.visible;
    const prevBg = this.scene.background;
    const prevClip = r.clippingPlanes;
    const prevShadowAuto = r.shadowMap.autoUpdate;
    const prevTexel = WORLD_U.uTexel.value;
    const prevMainSide = MAT.main.side;
    const prevFlatSide = MAT.flat.side;
    r.getClearColor(_cTmp);
    const prevClearAlpha = r.getClearAlpha();

    sea.mesh.visible = false;
    this.scene.background = null;
    r.clippingPlanes = this._reflClip;
    // Piers, jetties, quays and island terrain are single-sided upward surfaces; rendering DoubleSide
    // in the mirrored underside pass ensures solid decks & quays properly occlude anything standing on them.
    MAT.main.side = THREE.DoubleSide;
    MAT.flat.side = THREE.DoubleSide;
    // Reuse the existing shadow map once populated so the reflection pass incurs zero shadow-pass overhead
    if (this.sun.shadow.map) r.shadowMap.autoUpdate = false;
    WORLD_U.uTexel.value = this.texel * 2;
    WORLD_U.uWTime.value = time % 3600;
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.rtRefl);
    r.clear(true, true, false);
    r.render(this.scene, rc);

    r.setRenderTarget(null);
    r.setClearColor(_cTmp, prevClearAlpha);
    MAT.main.side = prevMainSide;
    MAT.flat.side = prevFlatSide;
    r.clippingPlanes = prevClip;
    r.shadowMap.autoUpdate = prevShadowAuto;
    WORLD_U.uTexel.value = prevTexel;
    this.scene.background = prevBg;
    sea.mesh.visible = prevVis;
  }

  render(time) {
    const u = this.post.uniforms, r = this.renderer;
    u.uTime.value = time % 3600;
    u.uScroll.value.set((this.target.x - this.target.z) * 0.01, (this.target.x + this.target.z) * 0.01);
    WORLD_U.uTexel.value = this.texel;
    WORLD_U.uWTime.value = time % 3600;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);

    const B = this.rtBloom;
    if (this.bloomOn && u.uBloom.value > 0.001) {
      const bl = this.blur.uniforms;
      this.bright.uniforms.tColor.value = this.rt.texture;
      this.bright.uniforms.uPx.value.set(1 / this.w, 1 / this.h);
      this._pass(this.bright, B[0]);
      bl.tColor.value = B[0].texture; bl.uDir.value.set(1 / B[0].width, 0); this._pass(this.blur, B[1]);
      bl.tColor.value = B[1].texture; bl.uDir.value.set(0, 1 / B[0].height); this._pass(this.blur, B[0]);
      // second, wider level: blur the half-res result again at quarter res
      bl.tColor.value = B[0].texture; bl.uDir.value.set(1.2 / B[2].width, 0); this._pass(this.blur, B[3]);
      bl.tColor.value = B[3].texture; bl.uDir.value.set(0, 1.2 / B[2].height); this._pass(this.blur, B[2]);
      bl.tColor.value = B[2].texture; bl.uDir.value.set(2.4 / B[2].width, 0); this._pass(this.blur, B[3]);
      bl.tColor.value = B[3].texture; bl.uDir.value.set(0, 2.4 / B[2].height); this._pass(this.blur, B[2]);
    }
    if (this.directOut) {
      this._pass(this.post, null);
    } else {
      this._pass(this.post, this.rtOut);
      this._pass(this.up, null);
    }
  }

  // CSS pixel -> point on the y=0 water plane.
  screenToWater(cx, cy, out = new THREE.Vector3()) {
    const rect = this._rect;
    const nx = ((cx - rect.left) / rect.width) * 2 - 1;
    const ny = -(((cy - rect.top) / rect.height) * 2 - 1);
    const o = _v0.set(nx, ny, -1).unproject(this.camera);
    const d = _v1.set(0, 0, -1).transformDirection(this.camera.matrixWorld);
    const t = -o.y / d.y;
    return out.copy(o).addScaledVector(d, t);
  }

  // World point -> CSS pixel
  worldToScreen(v, out = { x: 0, y: 0 }) {
    const p = _v0.copy(v).project(this.camera);
    const rect = this._rect;
    out.x = rect.left + (p.x * 0.5 + 0.5) * rect.width;
    out.y = rect.top + (-p.y * 0.5 + 0.5) * rect.height;
    return out;
  }

  addShake(a) { this.shake = clamp(this.shake + a, 0, 2.2); }
}

const _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _cTmp = new THREE.Color();
