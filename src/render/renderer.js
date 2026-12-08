// Pixel-art render pipeline:
//   scene -> low-res render target (colour + depth) -> post pass (depth outlines,
//   fog, light shafts, lightning, grading) -> canvas, upscaled with nearest filter.
// The orthographic camera is snapped to the texel grid so nothing shimmers.

import * as THREE from 'three';
import { clamp, damp } from '../util.js';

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
varying vec2 vUv;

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

void main() {
  vec2 px = 1.0 / uRes;
  vec3 col = texture2D(tColor, vUv).rgb;
  float d = texture2D(tDepth, vUv).r;

  // Depth outlines: darken pixels that sit in front of something much farther away.
  float dl = texture2D(tDepth, vUv + vec2(-px.x, 0.0)).r;
  float dr = texture2D(tDepth, vUv + vec2(px.x, 0.0)).r;
  float du = texture2D(tDepth, vUv + vec2(0.0, px.y)).r;
  float dd = texture2D(tDepth, vUv + vec2(0.0, -px.y)).r;
  float far = max(max(dl, dr), max(du, dd));
  float edge = step(0.55, (far - d) * uRange);
  col *= mix(1.0, 0.42, edge * uOutline);
  // Soft inner highlight on the opposite side for a hand-pixelled rim.
  float near = min(min(dl, dr), min(du, dd));
  float rim = step(0.55, (d - near) * uRange) * (1.0 - edge);
  col *= 1.0 - rim * 0.12 * uOutline;

  // Grade
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat) * uTint;

  // Light shafts (pixel-quantised diagonal bands drifting with the clouds)
  if (uRays > 0.01) {
    vec2 w = vUv * vec2(uRes.x / uRes.y, 1.0) + uScroll * 0.6;
    float band = vnoise(vec2((w.x + w.y * 0.55) * 3.2, uTime * 0.03));
    band = smoothstep(0.5, 0.82, band) * (0.65 + 0.35 * vnoise(w * 1.5 + uTime * 0.05));
    band = floor(band * 4.0) / 4.0;
    col += uRayCol * band * uRays * (0.35 + 0.65 * vUv.y);
  }

  // Fog: thicker toward the screen edges, with slow rolling banks.
  if (uFog > 0.01) {
    vec2 c = (vUv - vec2(0.5, 0.46)) * vec2(uRes.x / uRes.y, 1.25);
    float r = length(c);
    vec2 w = vUv * vec2(uRes.x / uRes.y, 1.0) * 2.2 + uScroll * 2.0;
    float bank = vnoise(w + vec2(uTime * 0.03, 0.0)) * 0.6 + vnoise(w * 2.3 - vec2(uTime * 0.02, uTime * 0.015)) * 0.4;
    float f = uFog * (0.3 + 0.7 * smoothstep(0.12, 0.62 - uFog * 0.25, r)) + uFog * (bank - 0.45) * 0.7;
    f = clamp(f, 0.0, 0.97);
    f = floor(f * 14.0 + hash(gl_FragCoord.xy) * 0.999) / 14.0;
    col = mix(col, uFogCol, f);
  }

  col += vec3(0.75, 0.82, 1.0) * uFlash;

  vec2 v = vUv - 0.5;
  float vig = smoothstep(0.35, 0.95, length(v * vec2(1.15, 1.0)));
  col *= 1.0 - vig * uVig;
  col = mix(col, vec3(0.75, 0.05, 0.05), vig * uHurt);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export class Gfx {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.autoClear = true;

    this.targetHeight = 540; // internal vertical resolution aim
    this.pixelScale = 2;
    this.w = 2; this.h = 2;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b2233);

    // Isometric camera: yaw 45 deg, looking down.
    this.yaw = Math.PI / 4;
    this.pitch = THREE.MathUtils.degToRad(38);
    this.viewH = 34;
    this.viewHTarget = 34;
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 700);
    this.target = new THREE.Vector3();
    this.shake = 0;
    this._shakeV = new THREE.Vector3();

    // Lights
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x35506b, 1.1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0015;
    this.sun.shadow.normalBias = 0.05;
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 400;
    this.scene.add(this.sun, this.sun.target);
    this.sunDir = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();
    this.shadowSpan = 70;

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
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: POST_FRAG,
      depthTest: false, depthWrite: false,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const W = window.innerWidth, H = window.innerHeight;
    this.pixelScale = this.forceScale || Math.max(2, Math.round(H / this.targetHeight));
    this.w = Math.max(2, Math.ceil(W / this.pixelScale));
    this.h = Math.max(2, Math.ceil(H / this.pixelScale));
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = this.w * this.pixelScale + 'px';
    this.canvas.style.height = this.h * this.pixelScale + 'px';
    if (this.rt) { this.rt.depthTexture?.dispose(); this.rt.dispose(); }
    this.rt = new THREE.WebGLRenderTarget(this.w, this.h, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType, depthBuffer: true,
    });
    this.rt.depthTexture = new THREE.DepthTexture(this.w, this.h);
    this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.post.uniforms.tColor.value = this.rt.texture;
    this.post.uniforms.tDepth.value = this.rt.depthTexture;
    this.post.uniforms.uRes.value.set(this.w, this.h);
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
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    const t = this.target.clone();
    if (this.shake > 0) {
      const s = this.shake * this.shake;
      t.x += (Math.random() - 0.5) * s; t.y += (Math.random() - 0.5) * s * 0.6; t.z += (Math.random() - 0.5) * s;
    }
    c.position.copy(t).addScaledVector(dir, 300);
    c.up.set(0, 1, 0);
    c.lookAt(t);
    c.updateMatrixWorld();
    // Snap to texel grid in camera space.
    const right = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
    const tx = this.texel;
    const pr = c.position.dot(right), pu = c.position.dot(up);
    c.position.addScaledVector(right, Math.round(pr / tx) * tx - pr);
    c.position.addScaledVector(up, Math.round(pu / tx) * tx - pu);
    c.updateMatrixWorld();

    // Sun + shadow frustum follow the view, snapped to shadow texels.
    const span = Math.max(this.shadowSpan, this.viewH * 1.15);
    const sc = this.sun.shadow.camera;
    if (sc.right !== span) {
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
      sc.updateProjectionMatrix();
    }
    const st = (span * 2) / this.sun.shadow.mapSize.x;
    const sx = Math.round(this.target.x / st) * st, sz = Math.round(this.target.z / st) * st;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx, 0, sz).addScaledVector(this.sunDir, 180);
    this.sun.target.updateMatrixWorld();
  }

  render(time) {
    const u = this.post.uniforms;
    u.uTime.value = time % 3600;
    u.uScroll.value.set((this.target.x - this.target.z) * 0.01, (this.target.x + this.target.z) * 0.01);
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }

  // CSS pixel -> point on the y=0 water plane.
  screenToWater(cx, cy, out = new THREE.Vector3()) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((cx - rect.left) / rect.width) * 2 - 1;
    const ny = -(((cy - rect.top) / rect.height) * 2 - 1);
    const o = new THREE.Vector3(nx, ny, -1).unproject(this.camera);
    const d = new THREE.Vector3(0, 0, -1).transformDirection(this.camera.matrixWorld);
    const t = -o.y / d.y;
    return out.copy(o).addScaledVector(d, t);
  }

  // World point -> CSS pixel
  worldToScreen(v, out = { x: 0, y: 0 }) {
    const p = v.clone().project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    out.x = rect.left + (p.x * 0.5 + 0.5) * rect.width;
    out.y = rect.top + (-p.y * 0.5 + 0.5) * rect.height;
    return out;
  }

  addShake(a) { this.shake = clamp(this.shake + a, 0, 2.2); }
}
