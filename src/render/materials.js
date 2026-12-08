// Shared materials. Almost everything in the world is drawn with MAT.main:
// a banded toon material using vertex colours, which is what gives the
// chunky-but-smooth "HD pixel art" shading once it is rendered at low
// resolution and outlined by the post pass.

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

export const MAT = {
  main: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp, side: THREE.DoubleSide }),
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
  return new THREE.MeshToonMaterial({ color, gradientMap: toonRamp, side: THREE.DoubleSide, ...extra });
}

const _day = new THREE.Color(0x3f6f8c), _night = new THREE.Color(0xffd27a);
// night: 0 (noon) .. 1 (deep night)
export function setNightLevel(night) {
  MAT.glow.color.setScalar(0.75 + 0.6 * night);
  MAT.window.color.copy(_day).lerp(_night, Math.min(1, night * 1.4));
}
