// A working village pump becomes a monument to the fishing fleet. The masonry
// is built in world space so that the walk grid sees the same steps as the player.
import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { shade } from '../util.js';

const turn = Math.PI * 2;
const gold = 0xeab450, cream = 0xffedc2, slate = 0x334857, rim = 0xe3cfac;
const enamel = 0x145863, bronze = 0x975c32, copper = 0x39887b, red = 0xc74830;
const sea = 0x27a5b0, sky = 0x68d9dc;
const radial = (r, a, y) => [r * Math.sin(a), y, r * Math.cos(a)];

// A course of individual radial voussoirs, complete with the inner face.
function course(b, n, inside, outside, base, height, color, gap = 0.012) {
  for (let i = 0; i < n; i++) {
    const a = turn * i / n + gap / outside, z = turn * (i + 1) / n - gap / outside;
    const f = (r, t) => radial(r, t, base + height);
    const c = typeof color === 'function' ? color(i) : color;
    b.quad(f(inside, a), f(inside, z), f(outside, z), f(outside, a), c);
    if (!height) continue;
    for (const r of [inside, outside]) {
      b.quad(radial(r, a, base), radial(r, z, base), f(r, z), f(r, a), shade(c, 0.87));
    }
  }
}

function compass(b, grand) {
  // The compass from Brine's first chapter is laid in stone around the pump.
  b.cyl(0, 0.038, 0, 4.94, 4.94, 0.014, slate, 48, { noBottom: true });
  course(b, 48, 4.55, 4.9, 0.055, 0, i => i % 3 ? 0xa49881 : rim);
  course(b, 48, 4.38, 4.5, 0.06, 0, grand ? gold : rim, 0);
  course(b, 32, 2.35, 4.31, 0.059, 0, i => i % 2 ? 0xcab994 : 0xd6c8a9);
  for (let i = 0; i < 16; i++) {
    const a = turn * i / 16, edge = i % 2 ? 3.58 : 4.24, len = i % 2 ? 0.105 : 0.16;
    for (const side of [-1, 1]) {
      b.tri(radial(2.63, a, 0.072), radial(2.85, a + side * len, 0.072), radial(edge, a, 0.072),
        side === 1 ? (i % 2 ? slate : enamel) : (i % 2 ? rim : grand ? gold : copper));
    }
    if (i % 2 === 0) b.cyl(...radial(4.73, a, 0.067), 0.095, 0.095, 0.02, gold, 6);
  }
}

function basin(b, grand, damaged) {
  const r = grand ? 2.62 : 2.18;
  b.with(SURF.MASON, () => {
    b.cyl(0, 0, 0, r + 0.44, r + 0.41, 0.17, slate, 24, { noBottom: true });
    course(b, 24, r - 0.05, r + 0.41, 0.16, 0.07, i => i % 2 ? 0xb3a58c : 0xc9b99d);
    course(b, 24, r - 0.35, r, 0.17, 0.54, damaged ? 0x847e70 : grand ? enamel : 0x979486, 0);
    course(b, 24, r - 0.42, r + 0.07, 0.7, 0.16, i => damaged ? (i % 5 ? 0xb1a68e : 0x817868) : (i % 2 ? rim : cream));
  });
  if (grand) {
    for (const y of [0.28, 0.6]) course(b, 24, r, r + 0.03, y, 0.045, gold, 0);
    for (let i = 0; i < 12; i++) b.sphere(...radial(r, (i + 0.25) * turn / 12, 0.46), 0.079, gold, 5);
  }
  b.cyl(0, 0.16, 0, r - 0.33, r - 0.33, damaged ? 0.025 : 0.55, damaged ? 0x937b60 : sea, 24);
  if (damaged) {
    // Broken capstones, the tap dry and a timber brace holding up the old pump.
    for (let i = 0; i < 9; i++) {
      b.push().rotY(i * 2.4).move(1 + 0.36 * Math.sin(i), 0.19, 0).rotY(i);
      b.box(0, 0, 0, 0.34, 0.13, 0.22, i % 2 ? 0x6d6658 : 0xaaa082);
      b.pop();
    }
    b.beam([-1.4, 0.22, 0.5], [0, 1.32, 0.25], 0.11, 0x886242, 4);
    b.beam([-1.3, 0.22, -0.54], [0, 1.32, -0.25], 0.11, 0x765238, 4);
  } else {
    course(b, 48, r - 0.58, r - 0.43, 0.717, 0, sky, 0.003);
    for (let i = 0; i < 12; i++) b.sphere(...radial(0.89 + (i % 3) * 0.31, 2.4 * i, 0.716), 0.13, 0x94ebe1, 5, 0.012, 0.04);
  }
  b.cyl(0, 0.16, 0, 0.73, 0.48, 1.31, damaged ? 0x787569 : slate, 10);
  b.cyl(0, 1.45, 0, 0.6, 0.67, 0.14, damaged ? 0x877d65 : gold, 12);
  b.cyl(0, 1.57, 0, 0.58, 1.14, 0.36, damaged ? 0x948979 : copper, 12);
  b.cyl(0, 1.92, 0, 1.17, 1.17, 0.1, damaged ? 0xb2a68f : rim, 12);
  if (!damaged) b.cyl(0, 2.01, 0, 1.04, 1.04, 0.03, sky, 12);
  else {
    // The last broken iron standpipe before the fish is cast and installed.
    b.cyl(0, 2, 0, 0.22, 0.18, 0.68, 0x49615c, 8);
    b.cyl(0, 2.64, 0, 0.24, 0.07, 0.16, bronze, 8);
    b.beam([0, 2.48, 0], [0.5, 2.51, -0.5], 0.104, 0x49615c, 6);
    b.beam([0.5, 2.51, -0.5], [0.5, 2.32, -0.5], 0.11, bronze, 6);
    b.beam([0, 2.62, 0], [-0.65, 2.92, 0.65], 0.067, bronze, 6);
  }
}

function waterArc(u, a, extra) {
  // Constant horizontal speed, parabolic fall. Each drop on the same stream
  // uses this curve so it stays inside the stone lip at all frame rates.
  const r = extra ? 2.14 - 1.05 * u : 0.98 + 0.63 * u;
  const y = extra ? 0.83 + 3.3 * u - 3.42 * u * u : 2.04 + 0.51 * u - 1.84 * u * u;
  return radial(r, a, y);
}

function fountainJets(parent, y, extra) {
  const jets = new Builder(), beads = new Builder(), n = extra ? 4 : 6;
  const at = (u, i) => waterArc(u, turn * (i + (extra ? 0.5 : 0)) / n, extra);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 10; k++) jets.beam(at(k / 10, i), at((k + 1) / 10, i), 0.044, k % 3 ? 0x6bced8 : 0xacedef, 5, 0.038);
    jets.sphere(...at(1, i), 0.17, 0xc6f5ef, 6, 0.06, 0.16);
  }
  beads.sphere(0, 0, 0, 0.068, 0xe1fff7, 5, 0.074, 0.068);
  const group = new THREE.Group(), arcs = jets.build({ castShadow: false });
  group.position.set(7, y, 7);
  group.add(arcs);
  const drops = new THREE.InstancedMesh(beads.geometry(), MAT.main, n * 3);
  drops.frustumCulled = false;
  group.add(drops);
  parent.add(group);
  const matrix = new THREE.Matrix4();
  return (t, active) => {
    group.visible = active;
    if (!active) return;
    for (let i = 0; i < n * 3; i++) {
      const u = (t * (extra ? 0.94 : 1.38) + i / 3 + Math.floor(i / 3) * 0.177) % 1;
      drops.setMatrixAt(i, matrix.makeTranslation(...at(u, Math.floor(i / 3))));
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}

// A little clinker-built fishing smack with a curved, panelled tanbark sail.
function modelBoat() {
  const b = new Builder();
  const sections = [[-1.56, 0.27, 0.2], [-1.09, 0.49, 0.05], [-0.16, 0.56, 0], [0.68, 0.49, 0.05], [1.35, 0.24, 0.18], [1.72, 0.02, 0.34]];
  for (const side of [-1, 1]) {
    for (let i = 1; i < sections.length; i++) {
      const [x, z, y] = sections[i - 1], [x1, z1, y1] = sections[i];
      const edge = (h, scale) => [[x, h + y, side * z * scale], [x1, h + y1, side * z1 * scale]];
      let prev = edge(-0.36, 0.36);
      for (const [h, scale, col] of [[-0.2, 0.74, bronze], [0.045, 1, enamel], [0.1, 1.02, cream], [0.2, 1.03, slate], [0.25, 1.06, gold]]) {
        const next = edge(h, scale);
        b.quad(prev[0], prev[1], next[1], next[0], col);
        prev = next;
      }
      b.quad([x, y + 0.19, 0], [x1, y1 + 0.19, 0], prev[1], prev[0], 0xbf8150);
    }
  }
  b.box(-1.54, -0.06, 0, 0.045, 0.48, 0.54, enamel);
  b.box(-0.85, 0.28, 0, 0.57, 0.39, 0.62, cream);
  b.box(-0.85, 0.65, 0, 0.7, 0.07, 0.72, copper);
  for (const x of [-1, -0.75]) b.box(x, 0.43, 0, 0.18, 0.16, 0.64, slate);
  b.cyl(0.22, 0.2, 0, 0.063, 0.042, 2.68, bronze, 7);
  b.beam([0.22, 2.65, 0], [1.96, 0.61, 0], 0.016, slate, 4);
  b.beam([0.97, 0.31, 0], [2.03, 0.62, 0], 0.043, bronze, 5);
  b.beam([-1.54, 0.82, 0], [0.24, 0.74, 0], 0.044, bronze, 6);
  b.beam([-1.03, 2.27, 0], [0.23, 2.55, 0], 0.038, bronze, 6);
  for (let k = 0; k < 7; k++) {
    const panel = (v, jib) => {
      const h = 0.17 * Math.sin(v * Math.PI);
      return jib ? [[0.32, 0.61 + 1.83 * v, h], [1.76 - 1.42 * v, 0.63 + 1.81 * v, h]] :
        [[-1.5 + 0.5 * v, 0.85 + 1.41 * v, h], [0.15, 0.8 + 1.71 * v, h]];
    };
    for (const jib of [true, false]) {
      const [a, c] = panel(k / 7, jib), [d, e] = panel((k + 1) / 7, jib);
      b.quad(a, c, e, d, jib ? cream : k === 4 ? 0xf9c360 : k % 2 ? 0xb83524 : red);
    }
  }
  b.sphere(0.22, 2.91, 0, 0.093, gold, 6);
  b.tri([0.19, 2.88, 0], [-0.6, 2.79, 0.09], [0.19, 2.65, 0], enamel);
  return b.build();
}

export function townSquare(town, harbour, H) {
  const { QY } = H;
  const sets = [];
  for (const [first, last] of [[0, 0], [1, 2], [3, 5]]) {
    const b = new Builder();
    b.push().move(7, QY, 7);
    if (first) compass(b, first === 3);
    basin(b, first === 3, !first);
    if (first === 1) {
      b.cyl(0, 2.04, 0, 0.27, 0.14, 0.35, bronze, 6);
      b.push().move(0, 2.99, 0).rotY(Math.PI / 4).rotZ(0.81);
      H.fishShape(b, 2.16, copper, 0.36, gold);
      b.pop();
    } else if (first === 3) {
      b.cyl(0, 1.98, 0, 0.58, 0.38, 0.7, slate, 10);
      b.cyl(0, 2.65, 0, 0.57, 0.58, 0.13, gold, 12);
    }
    b.pop();
    const mesh = b.build();
    town.add(mesh);
    sets.push({ first, last, mesh });
  }
  const boat = modelBoat();
  harbour.add(boat);
  const flow = fountainJets(harbour, QY, false), outer = fountainJets(harbour, QY, true);
  let phase;
  function setStage(n) {
    if (phase === n) return;
    phase = n;
    for (const { first, last, mesh } of sets) mesh.visible = n >= first && n <= last;
    boat.visible = n >= 3;
    update(0);
  }
  function update(t) {
    flow(t, phase >= 1);
    outer(t, phase >= 4);
    if (!boat.visible) return;
    boat.position.set(7, QY + 3.02 + 0.042 * Math.sin(t * 1.65), 7);
    boat.rotation.set(0.06 * Math.sin(t * 1.33), Math.PI / 4 + 0.23 * Math.sin(t * 0.48), 0.046 * Math.sin(t * 1.65), 'YXZ');
  }
  return { setStage, update };
}
