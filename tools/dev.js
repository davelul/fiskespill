// Dev-only helpers for tools/viewer.html
import * as THREE from 'three';
import { SHIP_BY_ID, SHIPS } from '../src/data/ships.js';
import { UPGRADES } from '../src/data/upgrades.js';
import { buildBoat } from '../src/models/boat.js';
import { FISH, FISH_BY_ID } from '../src/data/fish.js';
import { buildFish, buildFishShadow, fishLength, animateFish } from '../src/models/fishmodel.js';

export function boat(id, up = {}) {
  if (up === 'max') { up = {}; for (const u of UPGRADES) up[u.id] = u.tiers.length - 1; }
  if (typeof up === 'number') { const n = up; up = {}; for (const u of UPGRADES) up[u.id] = Math.min(n, u.tiers.length - 1); }
  return buildBoat(SHIP_BY_ID[id], up);
}

// --- fish model review -------------------------------------------------------
// The camera sits toward +X/+Z looking down at 38 deg, so on screen "right" is
// (+X, -Z) and "away" is (-X, -Z). Sheets are laid out in screen space.
const SIN = Math.sin((38 * Math.PI) / 180), COS = Math.cos((38 * Math.PI) / 180), Q = Math.SQRT1_2;
function place(obj, sx, sy, h) {
  const d = (sy - h * COS) / SIN; // distance along the "away" ground axis
  obj.position.set(Q * sx - Q * d, h, -Q * sx - Q * d);
}

// Every species of a zone (0 = all) in a grid, in data order: left to right, top to bottom.
// opts: { shape, ids, cols, size, dx, dy, h, yaw, anim, shadow, real }
//   ?m=../tools/dev.js&f=fishSheet&a=[3]&view=6.5&float=0&amp=0
export function fishSheet(zone = 1, opts = {}) {
  let list = FISH.filter((f) => !zone || f.zone === zone);
  if (opts.shape) list = list.filter((f) => f.shape === opts.shape);
  if (opts.ids) list = opts.ids.map((id) => FISH_BY_ID[id]);
  const cols = opts.cols ?? Math.max(1, Math.ceil(Math.sqrt(list.length * 1.9)));
  const rows = Math.ceil(list.length / cols);
  const size = opts.size ?? 1.2, dx = opts.dx ?? 1.5, dy = opts.dy ?? 1.25, h = opts.shadow ? 0.03 : opts.h ?? 1.5;
  const yaw = opts.yaw ?? 2.0;
  const group = new THREE.Group(), items = [];
  list.forEach((sp, i) => {
    const m = opts.shadow ? buildFishShadow(sp) : buildFish(sp);
    m.scale.setScalar(opts.real ? fishLength(sp, sp.kg[1]) : size);
    m.rotation.y = yaw;
    place(m, ((i % cols) - (cols - 1) / 2) * dx, ((rows - 1) / 2 - Math.floor(i / cols)) * dy, h);
    group.add(m);
    items.push(m);
  });
  console.log('fishSheet:', list.map((f, i) => i + ' ' + f.id).join(', '));
  const res = { group, list: list.map((f) => f.id), view: Math.max(rows * dy, (cols * dx * 9) / 16) + 0.3 };
  res.update = (dt, t) => { if (opts.anim) for (const m of items) animateFish(m, t, 1); if (opts.spin) for (const m of items) m.rotation.y = yaw + t * opts.spin; };
  return res;
}

// One species, large. opts: { size, yaw, h, anim, shadow }
export function fishOne(id, opts = {}) {
  return fishSheet(0, { ids: [id], size: opts.size ?? 4, ...opts });
}

// Headless check: builds every species + shadow and collects triangle counts and problems.
// Read the result with the viewer's `obj.stats` (e.g. shot.js eval "obj.stats").
export function fishAll() {
  const per = {}, problems = [];
  let total = 0;
  const finite = (g) => { const a = g.attributes.position.array; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return a.length > 0; };
  for (const sp of FISH) {
    let tris = 0;
    try {
      const g = buildFish(sp);
      const box = new THREE.Box3().setFromObject(g), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      g.traverse((o) => {
        if (!o.isMesh) return;
        tris += o.geometry.attributes.position.count / 3;
        if (!finite(o.geometry)) problems.push(sp.id + ': non-finite geometry');
        const n = o.geometry.attributes.normal.array;
        for (let i = 0; i < n.length; i++) if (!Number.isFinite(n[i])) { problems.push(sp.id + ': NaN normal'); break; }
      });
      const tail = g.children.find((o) => o.name === 'tail');
      if (!tail || !tail.isGroup) problems.push(sp.id + ': no tail group child');
      if (Math.abs(Math.max(s.x, s.z) - 1) > 1e-3) problems.push(sp.id + ': not normalised ' + s.x.toFixed(3) + ' x ' + s.z.toFixed(3));
      if (c.length() > 1e-3) problems.push(sp.id + ': not centred');
      const ud = g.userData;
      if (!(ud.length === 1 && Number.isFinite(ud.height) && Number.isFinite(ud.width) && ud.mouth?.isVector3 && Number.isFinite(ud.mouth.lengthSq()))) problems.push(sp.id + ': bad userData');
      animateFish(g, 1.23, 1);
      const sh = buildFishShadow(sp);
      if (!sh.isMesh || !finite(sh.geometry)) problems.push(sp.id + ': bad shadow');
      const sb = new THREE.Box3().setFromObject(sh).getSize(new THREE.Vector3());
      if (Math.abs(Math.max(sb.x, sb.z) - 1) > 0.02 || sb.y > 1e-3) problems.push(sp.id + ': shadow size ' + sb.x.toFixed(2) + ',' + sb.y.toFixed(3) + ',' + sb.z.toFixed(2));
      for (const kg of sp.kg) if (!(fishLength(sp, kg) > 0)) problems.push(sp.id + ': bad length');
      const again = buildFish(sp); // determinism
      let t2 = 0; again.traverse((o) => { if (o.isMesh) t2 += o.geometry.attributes.position.count / 3; });
      if (t2 !== tris) problems.push(sp.id + ': not deterministic');
    } catch (e) { problems.push(sp.id + ': THROW ' + e.message); }
    const p = (per[sp.shape] ??= { n: 0, min: 1e9, max: 0, sum: 0, minLen: 1e9, maxLen: 0 });
    p.n++; p.min = Math.min(p.min, tris); p.max = Math.max(p.max, tris); p.sum += tris; total += tris;
    p.minLen = Math.min(p.minLen, fishLength(sp, sp.kg[0])); p.maxLen = Math.max(p.maxLen, fishLength(sp, sp.kg[1]));
  }
  for (const k in per) { const p = per[k]; p.avg = Math.round(p.sum / p.n); delete p.sum; p.minLen = +p.minLen.toFixed(2); p.maxLen = +p.maxLen.toFixed(2); }
  const L = (shape, kg) => +fishLength({ shape }, kg).toFixed(2);
  const targets = { perch03: L('fish', 0.3), cod5: L('fish', 5), tuna200: L('fish', 200), shark900: L('shark', 900) };
  return { group: new THREE.Group(), stats: { species: FISH.length, total, per, targets, problems } };
}
