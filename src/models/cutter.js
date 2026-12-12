// Saltwind's wheelhouse, rubbing strakes and steadying sail. +Z is the bow.
import { Builder, SURF } from '../render/builder.js';

const ink = 0x173846, oak = 0x92512b, honey = 0xd58a43, brass = 0xf6ba54;
const flax = 0xffe8ba, orange = 0xef572a;

export function cutterHouse(b, y, c) {
  b.push().move(0, y, 0);
  // Narrow foot and forward-raked windscreen leave a side deck on either beam.
  b.with(SURF.PLANK_H, () => {
    b.box(0, 0, 0.75, 1.48, 1.04, 1.5, c.cabin);
    b.box(0, 0, 0.75, 1.52, 0.24, 1.54, c.hull);
  });
  b.box(0, 0.24, 0.75, 1.51, 0.055, 1.53, brass);
  b.box(0, 0.96, 0.75, 1.58, 0.09, 1.59, oak);
  b.box(0, 1.05, 0.75, 1.5, 0.78, 1.5, ink, { topD: 1.12, shiftZ: 0.09 });
  for (const side of [-1, 1]) {
    const x = side * 0.76;
    for (const z of [0.04, 1.46]) b.box(x, 0.2, z, 0.07, 0.8, 0.09, oak);
    // Side panes and the two lights flanking the sliding door.
    b.layer('window');
    for (const z of [0.39, 1.10]) b.box(x, 1.12, z, 0.032, 0.63, 0.62, 0xffffff);
    b.box(side * 0.55, 1.12, -0.02, 0.28, 0.62, 0.04, 0xffffff);
    b.layer('main');
    b.box(x, 1.05, 0.745, 0.06, 0.76, 0.055, c.cabin);
    b.box(x, 1.05, 1.47, 0.06, 0.76, 0.08, c.cabin, { shiftZ: 0.18 });
    for (const z of [0.01, 1.29]) b.box(x, 1.81, z, 0.1, 0.2, 0.1, oak);
  }
  for (const x of [-0.465, 0, 0.465]) {
    b.layer('window').box(x, 1.11, 1.525, 0.4, 0.64, 0.034, 0xffffff, { shiftZ: 0.148 }).layer('main');
    b.beam([x - 0.12, 1.66, 1.69], [x + 0.08, 1.2, 1.58], 0.018, ink, 4);
  }
  b.with(SURF.PLANK_V, () => b.box(0, 0.1, -0.04, 0.74, 1.72, 0.12, oak));
  b.push().move(0, 1.42, -0.1).rotX(-Math.PI / 2);
  b.cyl(0, 0, 0, 0.25, 0.23, 0.055, brass, 10);
  b.layer('window').cyl(0, 0.056, 0, 0.175, 0.175, 0.01, 0xffffff, 10).layer('main');
  b.pop();
  b.box(0.27, 0.78, -0.13, 0.055, 0.19, 0.07, brass);

  // Cambered red roof with a cream fascia, raised seams and grab rails.
  b.box(0, 1.81, 0.81, 1.86, 0.09, 2.02, c.cabin);
  b.prism([[-0.98, 1.9], [0.98, 1.9], [0.98, 1.99], [0.55, 2.07],
    [-0.55, 2.07], [-0.98, 1.99]], 0.81, 2.16, c.roof);
  for (const side of [-1, 1]) {
    const x = side * 0.81;
    b.box(side * 0.53, 2.065, 0.81, 0.04, 0.025, 2.16, 0x9f3826);
    for (const z of [0.14, 1.43]) b.box(x, 2, z, 0.05, 0.15, 0.06, ink);
    b.beam([x, 2.15, 0.07], [x, 2.15, 1.5], 0.035, honey, 5);
  }
  b.pop();
  return { x: 0, y: y + 2.07, z: 0.81, w: 1.56, l: 1.9 };
}

export function cutterRails(b, st) {
  for (const side of [-1, 1]) {
    const edge = (p, out, dy) => [side * (p.hb + out), p.sheer + dy, p.z + p.rake];
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], d = st[i];
      b.beam(edge(a, -0.05, 0.02), edge(d, -0.05, 0.02), 0.087, honey, 6);
      b.beam(edge(a, 0.03, -0.15), edge(d, 0.03, -0.15), 0.038, ink, 4);
      if (i < 10 && i % 2 === 0) b.box(...edge(d, -0.17, -0.5), 0.075, 0.5, 0.1, oak);
    }
    // Canvas fenders hung in pairs, with the eyes tied around the rail.
    for (const i of [3, 8]) {
      const a = st[i];
      b.beam(edge(a, -0.08, 0.1), edge(a, 0.18, -0.12), 0.027, flax, 4);
      b.push().move(...edge(a, 0.18, -0.12));
      b.cyl(0, -0.14, 0, 0.15, 0.045, 0.16, ink, 7);
      b.cyl(0, -0.56, 0, 0.14, 0.15, 0.42, flax, 7);
      b.cyl(0, -0.64, 0, 0.09, 0.14, 0.08, ink, 7);
      b.cyl(0, -0.31, 0, 0.156, 0.156, 0.1, orange, 7);
      b.pop();
    }
    // Buoys lashed outside the transom, clear of the net drum and outboards.
    const x = side * (st[0].hb - 0.32), y = st[0].sheer, z = st[0].z;
    b.beam([x, y + 0.05, z + 0.08], [x, y - 0.15, z - 0.18], 0.03, flax);
    b.cyl(x, y - 0.28, z - 0.18, 0.145, 0.056, 0.19, ink, 6);
    b.sphere(x, y - 0.4, z - 0.18, 0.21, orange, 7, 0.24);
  }
}

// A short fleet of corks and folded green mesh on the hauling side.
export function cutterNet(b, st) {
  const a = st[5];
  b.push().move(-a.hb, a.sheer, a.z + a.rake);
  b.with(SURF.CLOTH, () => {
    for (let i = 0; i < 5; i++) {
      const z = (i - 2) * 0.21, drop = 0.12 + 0.06 * Math.cos(i * 3);
      b.sphere(-0.06, -drop, z, 0.13, 0x488d78, 5, drop + 0.13, 0.18);
      b.sphere(-0.095, 0.055, z, 0.095, i % 2 ? flax : orange, 5);
    }
  });
  for (const z of [-0.32, 0.32]) b.beam([0.12, 0.1, z], [-0.22, 0.04, z], 0.024, flax, 4);
  b.pop();
}

// A small gaff sail above the working deck. Both spars swing about the mast.
// Only the cloth flexes, with zero displacement on the luff, head and foot.
export function cutterRig(group, mast, roofY) {
  const b = new Builder();
  const point = (u, v) => [0, v * (1.42 + 0.29 * u) + 0.14 * u, -u * (2.62 - 0.75 * v)];
  for (const v of [0, 1]) {
    b.beam(point(0, v), point(1.05, v), 0.053, oak, 6, 0.038);
    for (const u of [0.03, 0.96]) b.beam(point(u, v), point(u + 0.04, v), 0.057, brass, 6);
  }
  b.beam([0, mast.y - roofY - 0.72, 0], point(0.66, 1), 0.019, ink, 4);
  // Sew the fish into the same grid as the cloth so it bends with the sail.
  const fish = [
    '    ##      ',
    '  ######  ##',
    ' ##o########',
    ' ########## ',
    '  ######  ##',
    '    ##      ',
  ];
  const rows = [0, 0.06, 0.22, 0.26, 0.37, 0.45, 0.53, 0.61, 0.69, 0.77, 0.85, 1];
  const cloth = (u, v) => {
    const p = point(u, v);
    p[0] = u * (1.24 - u) * Math.sin(Math.PI * v);
    return p;
  };
  b.surf(SURF.CLOTH);
  for (let i = 0; i < 18; i++) {
    const u = i / 18, w = (i + 1) / 18;
    for (let j = 1; j < rows.length; j++) {
      const v = rows[j - 1], h = rows[j];
      const stitch = fish[10 - j]?.[i - 3];
      let col = Math.floor(i / 3) % 2 ? 0xffedc6 : 0xfff9e2;
      if (j === 2) col = 0xe35331;
      if (j === 3 || stitch === 'o') col = brass;
      if (stitch === '#') col = 0x155061;
      b.quad(cloth(u, v), cloth(w, v), cloth(w, h), cloth(u, h), col);
    }
  }
  // Bake the full belly once. Flatten the base shape and blend either side
  // of it on the GPU, without rewriting the mesh on every boat every frame.
  const rig = b.mesh(), geo = rig.geometry;
  const { position, normal } = geo.attributes;
  geo.morphAttributes.position = [position.clone()];
  geo.morphAttributes.normal = [normal.clone()];
  for (let i = 0; i < position.count; i++) {
    if (geo.attributes.surf.getZ(i) === SURF.CLOTH) position.setX(i, 0);
  }
  geo.computeVertexNormals();
  rig.updateMorphTargets();
  rig.name = 'saltwind-gaff';
  rig.position.set(mast.x, roofY + 0.68, mast.z);
  group.add(rig);
  return (t, wind, strength) => {
    const pressure = Math.sin(wind) * (0.35 + strength * 0.65);
    rig.rotation.y = -pressure * 0.34; // keep the boom clear of the diesel stack
    rig.morphTargetInfluences[0] = pressure + 0.09 * Math.sin(t * 3.4);
  };
}
