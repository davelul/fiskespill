// Renders portraits of fish (and ships) with a second WebGL renderer and caches
// them as data URLs for the HTML UI. They are drawn several times larger than
// they are shown, and antialiased, so they stay sharp on any screen.

import * as THREE from 'three';
import { buildCharacter } from '../models/character.js';
import { buildFish } from '../models/fishmodel.js';
import { buildBoat } from '../models/boat.js';
import { FISH_BY_ID } from '../data/fish.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';

let renderer = null, scene, cam, curW = 0, curH = 0, mime = null;
const cache = new Map();

function setup() {
  const canvas = document.createElement('canvas');
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdff0ff, 0x4a6a8a, 1.5));
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.0);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  // WebP encoding is ~4-5x faster than PNG in Chromium/Firefox and produces much smaller data URLs
  mime = canvas.toDataURL('image/webp', 0.9).startsWith('data:image/webp') ? 'image/webp' : 'image/png';
}

// Pre-warm the offscreen thumbnail WebGL context & fish shader programs during idle/title so the first catch never freezes.
export function warmThumbs() {
  if (renderer) return;
  setup();
  const first = Object.values(FISH_BY_ID)[0];
  if (!first) return;
  const m = buildFish(first);
  renderer.setSize(220, 148, false); curW = 220; curH = 148;
  cam.position.set(0, 0, 10); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
  scene.add(m);
  renderer.render(scene, cam);
  scene.remove(m);
  disposeObject(m);
}

function shoot(obj, w, h, span, dir, look = [0, 0, 0]) {
  if (!renderer) setup();
  if (w !== curW || h !== curH) { renderer.setSize(w, h, false); curW = w; curH = h; }
  const aspect = w / h;
  cam.left = -span * aspect / 2; cam.right = span * aspect / 2; cam.top = span / 2; cam.bottom = -span / 2;
  cam.position.set(look[0] + dir[0] * 30, look[1] + dir[1] * 30, look[2] + dir[2] * 30);
  cam.lookAt(look[0], look[1], look[2]);
  cam.updateProjectionMatrix();
  scene.add(obj);
  // thumbnails are always "day"
  const gk = MAT.glow.color.clone(), wk = MAT.window.color.clone();
  MAT.glow.color.setScalar(1.1); MAT.window.color.setHex(0x3f6f8c);
  renderer.render(scene, cam);
  MAT.glow.color.copy(gk); MAT.window.color.copy(wk);
  const url = renderer.domElement.toDataURL(mime, 0.92);
  scene.remove(obj);
  disposeObject(obj);
  return url;
}

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const MAX_SHIP_CACHE = 24;
const shipKeys = [];
const queue = [];
let draining = false;
let observer = null;
const pending = new WeakMap();

function drain() {
  draining = false;
  const start = performance.now();
  while (queue.length) {
    const job = queue.shift();
    if (!job.img.isConnected) continue;
    job.img.src = job.render();
    // stay under ~14ms per frame so the UI never freezes
    if (performance.now() - start > 14) break;
  }
  if (queue.length && !draining) {
    draining = true;
    requestAnimationFrame(drain);
  }
}

function enqueue(img, render) {
  queue.push({ img, render });
  if (!draining) {
    draining = true;
    requestAnimationFrame(drain);
  }
}

function observe(img, render) {
  if (typeof IntersectionObserver !== 'function') { enqueue(img, render); return; }
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const fn = pending.get(e.target);
        if (!fn) continue;
        pending.delete(e.target);
        observer.unobserve(e.target);
        enqueue(e.target, fn);
      }
    }, { rootMargin: '120px' });
  }
  pending.set(img, render);
  observer.observe(img);
}

export function fishThumb(id, big = false) {
  const key = id + (big ? ':b' : '');
  if (cache.has(key)) return cache.get(key);
  const sp = FISH_BY_ID[id];
  const m = buildFish(sp);
  m.rotation.y = -Math.PI / 2 - 0.5; // nose to the right, turned a little toward the viewer
  const ud = m.userData;
  const tall = Math.max(ud.height ?? 0.4, (ud.width ?? 0.3) * 0.8);
  const span = Math.max(0.72, tall * 1.5);
  const url = shoot(m, big ? 640 : 220, big ? 426 : 148, span, [0.15, 0.42, 1]);
  cache.set(key, url);
  return url;
}

// Portraits come from the live wardrobe so a new hat or coat only needs modelling once.
export function portraitThumb(id, outfit) {
  const key = 'portrait:' + id;
  if (!cache.has(key)) {
    const c = buildCharacter(outfit);
    c.group.rotation.y = id === 'you' ? -0.34 : 0.34;
    const span = outfit.trade === 'nell' ? 1.04 : 0.96;
    cache.set(key, shoot(c.group, 220, 220, span, [0, 0.12, 1], [0, 1.55, 0]));
  }
  return cache.get(key);
}

export function shipThumb(id, up = {}) {
  const key = 'ship:' + id + JSON.stringify(up);
  if (cache.has(key)) return cache.get(key);
  const ship = SHIP_BY_ID[id];
  const b = buildBoat(ship, up);
  const url = shoot(b.group, 520, 340, ship.L * 0.7 + 2.1, [1, 0.8, 1], [0, ship.free + ship.L * 0.07, 0]);
  cache.set(key, url);
  shipKeys.push(key);
  if (shipKeys.length > MAX_SHIP_CACHE) cache.delete(shipKeys.shift());
  return url;
}

export function loadFishThumb(img, id, big = false) {
  const key = id + (big ? ':b' : '');
  if (cache.has(key)) { img.src = cache.get(key); return img; }
  img.src = BLANK;
  observe(img, () => fishThumb(id, big));
  return img;
}

export function loadShipThumb(img, id, up = {}) {
  const key = 'ship:' + id + JSON.stringify(up);
  if (cache.has(key)) { img.src = cache.get(key); return img; }
  img.src = BLANK;
  observe(img, () => shipThumb(id, up));
  return img;
}
