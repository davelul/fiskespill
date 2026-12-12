// Shop fittings face the quay. The enamel signs use the same pictograms as the counters.
import * as THREE from 'three';
import { Builder, SURF } from '../render/builder.js';
import { iconPath } from '../ui/icons.js';

function enamel(market, open) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const c = canvas.getContext('2d');
  c.scale(8, 8);
  c.fillStyle = open ? (market ? '#08537a' : '#116049') : '#633735';
  c.fillRect(0, 0, 24, 24);
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = open ? '#fff5cd' : '#ffdfb0';
  c.lineWidth = 2.1;
  if (open) {
    if (!market) c.translate(2.3, 0);
    c.stroke(iconPath(market ? 'fish' : 'hook'));
  } else {
    c.stroke(new Path2D('M8 10V8a4 4 0 0 1 8 0v2M5 10h14v10H5zM12 14v2'));
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

export function shopfront(id, p, ground) {
  const market = id === 'market';
  const group = new THREE.Group();
  group.rotation.y = market ? 0 : Math.PI / 2;
  group.position.set(p.x, ground, p.z);
  // Slatted shutters in the existing stalls, behind the closed sign and walk barrier.
  const b = new Builder();
  const z = market ? -2.29 : -0.88;
  for (const x of market ? [-4.34, 0, 4.34] : [0]) {
    const width = market ? 4.18 : 6.9;
    b.with(SURF.PLANK_H, () => {
      for (let i = 0; i < 8; i++) b.box(x, 0.08 + i * 0.285, z, width, 0.28, 0.09, i % 2 ? 0x78624e : 0x8d7358);
    });
    for (const side of [-1, 1]) {
      b.box(x + side * width * 0.4, 0.08, z + 0.07, 0.14, 2.27, 0.07, 0x483e34);
      b.beam([x, 0.25, z + 0.1], [x + side * width * 0.38, 2.17, z + 0.1], 0.105, 0x604c3c, 4);
    }
  }
  const shutters = b.build();
  group.add(shutters);
  const rail = new Builder(), edge = market ? -1.68 : 0.79;
  rail.box(0, 2.42, edge, 0.11, 0.9, 0.11, 0x48382a);
  rail.box(0, 2.41, edge - 0.2, 0.16, 0.14, 0.54, 0xc99651);
  group.add(rail.build());
  // Pitch towards the fixed elevated camera so the sign reads even at street scale.
  const sign = new THREE.Group();
  sign.position.set(0, 3.14, edge + 0.12);
  sign.rotation.set(-0.47, market ? Math.PI / 4 : -Math.PI / 4, 0, 'YXZ');
  const rim = new Builder();
  rim.rotX(Math.PI / 2);
  rim.cyl(0, -0.14, 0, 0.77, 0.78, 0.18, 0x352b26, 12);
  rim.cyl(0, 0.04, 0, 0.75, 0.71, 0.07, 0xffc451, 12);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.63, 12), enamel(market, true));
  const lit = face.material, locked = enamel(market, false);
  face.position.z = 0.12;
  sign.add(rim.build(), face);
  group.add(sign);
  return { group, anchor: group.localToWorld(sign.position.clone()).add(new THREE.Vector3(0, 1.04, 0)), setOpen(open) {
    shutters.visible = !open;
    face.material = open ? lit : locked;
  } };
}
