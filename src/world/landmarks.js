// Fixed places at sea that the story sends you to: Pip's island with the chest, two sandbars where the
// seals haul out, and the Teeth, a cluster of rocks off the west side where Amos wants marker buoys.
// They are props like the random ones the world scatters (rocks, islets, sandbars), only always in the
// same spot, so the world gathers them into its collision and island lists the same way.
// Also: the things you do there with E (dig up a chest, lay a buoy), with a gold marker over each.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { PROPS } from '../models/props.js';
import { settle, baskingSeal } from '../models/critters.js';
import { ZONES } from '../data/zones.js';
import { G } from '../game/state.js';
import { makeRng, TAU } from '../util.js';

export const PLACES = {
  bottleIsle: { x: 236, z: 128, name: 'Bottle Isle', kind: 'islet' },
  northBar: { x: -48, z: 300, name: 'North Bar', kind: 'sandbar' },
  gannetBar: { x: 296, z: -76, name: 'Gannet Bar', kind: 'sandbar' },
  teeth: { x: -206, z: 152, name: 'the Teeth', kind: 'rocks' },
  // chapter 3, out in Coral Gardens (built by world/ports.js)
  coralQuay: { x: 520, z: 390, name: 'Coral Quay', kind: 'port' },
  reef: { x: 372, z: 566, name: 'Pike Reef', kind: 'reef' },
};
// where Mayor Brine wants soundings taken (quest 15)
export const SURVEY_SPOTS = {
  reefNorth: { x: 478, z: 262, name: 'the north edge of the reef' },
  reefEast: { x: 640, z: 268, name: 'the eastern shoals' },
  reefSouth: { x: 470, z: 520, name: 'the southern bommies' },
};
// where Amos wants his four buoys: round the Teeth, one on each side
export const BUOY_SPOTS = [[-206, 130], [-184, 152], [-206, 174], [-228, 152]];

const GOLD = 0xffcf5c;
const MARK_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
function marker() {
  const b = new Builder();
  b.cyl(0, 0, 0, 0.03, 0.55, 0.7, 0xc9a24a, 4); b.cyl(0, 0.7, 0, 0.55, 0.03, 0.7, GOLD, 4);
  const m = b.mesh(MARK_MAT, false); m.renderOrder = 10; m.visible = false; m.scale.setScalar(1.8);
  m.layers.set(2);
  return m;
}
function digMarkMesh() {
  const b = new Builder();
  // Subtle sandy mound + two crossed weathered planks / crimson painted X on the ground
  b.sphere(0, -0.02, 0, 0.78, 0xd8be82, 7, 0.16, 0.78, { rings: 2 });
  b.push().rotY(Math.PI / 4);
  b.box(0, 0.06, 0, 1.25, 0.08, 0.22, 0xc43b2e);
  b.box(0, 0.06, 0, 0.22, 0.08, 1.25, 0xc43b2e);
  b.pop();
  const m = b.mesh();
  m.userData.noWalkBlock = true;
  return m;
}
function chestMesh() {
  const b = new Builder();
  b.box(0, 0, 0, 0.9, 0.5, 0.6, 0x7a4a26); b.box(0, 0.5, 0, 0.94, 0.16, 0.64, 0x8c5a2e);
  for (const x of [-0.3, 0.3]) b.box(x, 0, 0, 0.08, 0.68, 0.66, 0x3b3f45);
  b.box(0, 0.36, 0.31, 0.14, 0.16, 0.04, 0xe8c15a);
  const m = b.mesh();
  m.userData.noWalkBlock = true;
  return m;
}

export class Landmarks {
  constructor(game) {
    this.g = game;
    this.props = [];          // prop records the world folds into its lists (x, z, r, isle, group, ...)
    this.buoys = [];          // laid buoys, by spot index
    this.near = null;         // the spot close enough for E
    const zone2 = ZONES[1];
    const put = (def, x, z, extra = {}) => {
      def.group.position.set(x, 0, z);
      game.scene.add(def.group);
      const p = { ...def, x, z, ph: (x * 0.37 + z * 0.11) % 10, ...extra };
      this.props.push(p);
      return p;
    };
    for (const [id, pl] of Object.entries(PLACES)) {
      const rnd = makeRng(1000 + Math.round(pl.x * 7 + pl.z * 13));
      if (pl.kind === 'islet') {
        const def = PROPS.islet(rnd, zone2);
        def.group.rotation.y = 0.6;
        pl.prop = put(def, pl.x, pl.z, { place: id });
        def.group.updateMatrixWorld(true);
        const wp0 = new THREE.Vector3(1.5, 6.0, 2.2).applyMatrix4(def.group.matrixWorld);
        const hits = new THREE.Raycaster(wp0, new THREE.Vector3(0, -1, 0)).intersectObject(def.group, true);
        const groundY = hits.length ? hits[0].point.y : 1.72;
        this.digMark = digMarkMesh(); this.digMark.position.set(1.5, groundY + 0.02, 2.2);
        this.chest = chestMesh(); this.chest.position.set(1.5, groundY, 2.2); this.chest.rotation.y = 0.4;
        def.group.add(this.digMark, this.chest);
        def.group.updateMatrixWorld(true);
        const wp = new THREE.Vector3();
        this.digMark.getWorldPosition(wp);
        this.chestPos = { x: wp.x, y: wp.y, z: wp.z };
        pl.r = def.isleR ?? def.r;
      } else if (pl.kind === 'sandbar') {
        const def = PROPS.sandbar(rnd, zone2);
        if (def.fauna !== 'seal') { // the story needs seals here: haul a few out on it
          const list = [0, 1, 2].map((i) => { const sl = baskingSeal(rnd); sl.group.position.set((i - 1) * 1.6, 0.3, (i % 2) * 1.2 - 0.6); sl.group.rotation.y = rnd() * TAU; return sl; });
          settle(def, list); def.fauna = 'seal';
        }
        pl.prop = put(def, pl.x, pl.z, { place: id });
        pl.r = def.isleR ?? def.r;
      } else if (pl.kind === 'rocks') {
        for (const [dx, dz] of [[0, 0], [5, -3], [-4, 4], [2, 6]]) { const def = PROPS.rock(rnd, zone2); def.group.rotation.y = rnd() * TAU; put(def, pl.x + dx, pl.z + dz, { place: id }); }
        pl.r = 10;
      }
    }
    // gold markers for the things to do out here (moved onto whichever spots the story wants)
    this.marks = Array.from({ length: 4 }, () => { const m = marker(); game.scene.add(m); return m; });
    this.refresh();
  }

  // Lay the buoys the story has already placed (from the save).
  refresh() {
    const laid = G.s.buoys ?? {};
    BUOY_SPOTS.forEach(([x, z], i) => {
      if (!laid[i] && this.buoys[i]) { // a new game: take it up again
        const b = this.buoys[i]; disposeObject(b.group); this.props.splice(this.props.indexOf(b), 1); this.buoys[i] = null; return;
      }
      if (!laid[i] || this.buoys[i]) return;
      const rnd = makeRng(77 + i), def = PROPS.buoy(rnd);
      this.buoys[i] = { ...def, x, z, ph: i * 1.7, r: def.r };
      def.group.position.set(x, 0, z); this.g.scene.add(def.group);
      this.props.push(this.buoys[i]);
    });
    const dug = !!G.s.done?.q11 || !!G.s.flags?.chest;
    if (this.digMark) this.digMark.visible = !dug;
    if (this.chest) this.chest.visible = dug;
  }

  // The places the current quest step sends you at sea: [{ x, z, r, label, act }]
  spots() { return this.g.quests?.seaSpots?.() ?? []; }

  update(dt, t) {
    const g = this.g, ship = g.ship, sea = g.mode === 'sea' && !g.sinking;
    const onIsle = g.mode === 'town' && !!g.town?.site;
    const list = (sea || onIsle) ? this.spots() : [];
    this.marks.forEach((m, i) => {
      const sp = list[i];
      m.visible = !!sp;
      if (sp) {
        const y0 = sp.onFoot ? (sp.y ?? 1.6) + 2.2 : 4.5;
        m.position.set(sp.x, y0 + Math.sin(t * 2.4 + i) * 0.25, sp.z);
        m.scale.setScalar(sp.onFoot ? 1.15 : 1.8);
        m.rotation.y = t * 1.3;
      }
    });
    this.near = null;
    // some marks only need you to pass over them
    if (sea && ship.pl.mode !== 'auto') for (const sp of list) if (sp.auto && Math.hypot(sp.x - ship.x, sp.z - ship.z) < sp.r) { sp.act(); break; }
    if (!sea || Math.abs(ship.speed) > 2.4 || ship.pl.mode === 'auto') return;
    let best = 1e9;
    for (const sp of list) { if (sp.auto || sp.onFoot) continue; const d = Math.hypot(sp.x - ship.x, sp.z - ship.z); if (d < sp.r && d < best) { best = d; this.near = sp; } }
  }
}
