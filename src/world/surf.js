// Where the sea meets something solid it breaks on it. On stone (a quay wall, a mole, the rock armour of a pier, a
// skerry) each crest that comes in climbs the face as a sheet of water and drains back: that is drawn by the stone
// itself (render/materials.js, the surge on a wall). Here is what comes off the top of it: when a good crest tops out
// against the wall, the lip of the sheet breaks into a fringe of drops that fall straight back, and a little froth is
// left at the foot. A small crest only climbs; a big sea throws more. (Timber does none of this: a jetty stands on
// piles and lets the sea through. Beaches do not spray either: the water runs up the sand, see the swash in
// render/materials.js and the surf in render/water.js.)
//
// The walls are read from what the world already knows is solid (its colliders, boxes and the harbour's quays): along
// each, every couple of metres, a place where a crest can break, kept only if open water lies in front of it. Each
// place watches the sea's own height at the wall (Sea.rest, the very height the stone draws its surge from): the
// moment it stops rising a crest has topped out there. So the drops keep time with the water you see climb, and
// their number is the wave's.

import { rand, clamp, smoothstep, TAU } from '../util.js';

const STEP = 2.3;      // metres between the places along a wall
const REACH = 62;      // how far from the view the walls are read (m)
const MAXS = 320;      // most places kept at once
const key = (x, z) => (Math.round(x * 2) + 60000) * 131071 + Math.round(z * 2) + 60000;

export class Surf {
  constructor(world, sea, fx) {
    this.world = world; this.sea = sea; this.fx = fx;
    this.sites = [];           // { x, z, nx, nz, h0, up, cool, gen, k }
    this.byKey = new Map();
    this.spare = [];
    this.bx = 1e9; this.bz = 1e9; this.age = 0; this.turn = 0; this.gen = 0;
  }

  // Open water here: nothing solid, no harbour ground, no island.
  _water(x, z) {
    const w = this.world, h = w.harbor;
    if (w.collide(x, z, 0.3)) return false;
    if (h?.groundY && Math.abs(x) < 95 && Math.abs(z) < 95 && h.groundY(x, z) > 0.02) return false;
    for (const i of w.isles) if (Math.hypot(x - i.x, z - i.z) < i.r) return false;
    return true;
  }
  _try(x, z, nx, nz) {
    const k = key(x, z);
    let s = this.byKey.get(k);
    if (s) { s.gen = this.gen; return; }
    if (this.sites.length >= MAXS || !this._water(x + nx * 1.1, z + nz * 1.1)) return;
    s = this.spare.pop() ?? {};
    s.x = x; s.z = z; s.nx = nx; s.nz = nz; s.h0 = NaN; s.up = false; s.cool = rand(0, 1.5); s.gen = this.gen; s.k = k;
    this.sites.push(s); this.byKey.set(k, s);
  }
  _box(b, cx, cz) {
    if (b.noSurf) return;                       // timber on piles, a hull: the sea does not break on it
    if (Math.abs(b.x - cx) > REACH + b.hx || Math.abs(b.z - cz) > REACH + b.hz) return;
    const nxs = Math.max(1, Math.round((b.hx * 2) / STEP)), nzs = Math.max(1, Math.round((b.hz * 2) / STEP));
    for (let i = 0; i < nxs; i++) {
      const x = b.x - b.hx + ((i + 0.5) / nxs) * b.hx * 2;
      this._try(x, b.z - b.hz, 0, -1); this._try(x, b.z + b.hz, 0, 1);
    }
    for (let i = 0; i < nzs; i++) {
      const z = b.z - b.hz + ((i + 0.5) / nzs) * b.hz * 2;
      this._try(b.x - b.hx, z, -1, 0); this._try(b.x + b.hx, z, 1, 0);
    }
  }
  // Read the walls near the view. Places already known keep what they were watching.
  _read(cx, cz) {
    const w = this.world;
    this.gen++; this.bx = cx; this.bz = cz; this.age = 0;
    for (const c of w.colliders) {
      if (!(c.r >= 1) || c.float || c.noSurf || c.drag > 0 || (c.isle != null && c.isle >= 0.5)) continue;
      if (Math.abs(c.x - cx) > REACH + c.r || Math.abs(c.z - cz) > REACH + c.r) continue;
      const m = Math.max(5, Math.round((TAU * c.r) / STEP)), a0 = Math.abs(c.x * 0.37 + c.z * 0.61) % 1;
      for (let i = 0; i < m; i++) {
        const a = ((i + a0) / m) * TAU, nx = Math.cos(a), nz = Math.sin(a);
        this._try(c.x + nx * (c.r - 0.3), c.z + nz * (c.r - 0.3), nx, nz);
      }
    }
    for (const b of w.boxes) this._box(b, cx, cz);
    const h = w.harbor;
    if (h?.quays && Math.abs(cx) < 95 + REACH && Math.abs(cz) < 95 + REACH) for (const q of h.quays) this._box(q, cx, cz);
    // forget the places that are no longer near (or no longer stand)
    const it = this.sites;
    let n = 0;
    for (let i = 0; i < it.length; i++) {
      const s = it[i];
      if (s.gen === this.gen) it[n++] = s; else { this.byKey.delete(s.k); this.spare.push(s); }
    }
    it.length = n;
  }

  update(dt, cx, cz, weather) {
    this.age += dt;
    if (this.age > 4 || Math.abs(cx - this.bx) > 18 || Math.abs(cz - this.bz) > 18) this._read(cx, cz);
    const sea = this.sea, it = this.sites, t = this.turn = (this.turn + 1) % 4;
    const night = weather?.night ?? 0, col = night > 0.6 ? 0x8ea4c4 : night > 0.25 ? 0xc4d4e6 : 0xeef7ff;
    const R = sea.runUp, hr = Math.max(sea.uniforms.uHrms.value, 0.02), big = clamp(R / 0.9, 0.6, 1.6);
    for (let i = t; i < it.length; i += 4) {
      const s = it[i];
      s.cool -= dt * 4;
      if (Math.abs(s.x - cx) > 46 || Math.abs(s.z - cz) > 42) { s.h0 = NaN; s.up = false; continue; }
      const h = sea.rest(s.x, s.z);
      if (s.h0 !== s.h0) { s.h0 = h; continue; }                    // its first look
      const dh = h - s.h0;
      s.h0 = h;
      if (dh > 0) s.up = true;
      else if (s.up) {
        // the crest has topped out against the wall, and the sheet on it stands at its highest (the same measure the
        // stone draws it by: the surge on a wall in render/materials.js)
        s.up = false;
        const u = smoothstep(-0.5, 2.0, h / hr), k = u * (0.35 + 0.65 * u);
        if (k > 0.5 && s.cool <= 0) { this.fx.wallSpray(s.x, h + R * k, s.z, s.nx, s.nz, (k - 0.5) * 2 * big, STEP, col); s.cool = rand(0.8, 1.6); }
      }
    }
  }
}
