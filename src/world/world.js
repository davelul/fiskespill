// The open sea: procedurally scattered props in chunks, collision circles,
// fishing hotspots that move every day, and ambient fish shadows.

import * as THREE from 'three';
import { PROPS, jumperMesh } from '../models/props.js';
import { buildFishShadow, fishLength } from '../models/fishmodel.js';
import { zoneInfo, ZONES, WORLD_EDGE, RARITY } from '../data/zones.js';
import { G, speciesIn, hourMatches, weatherMatches, mythicStatus } from '../game/state.js';
import { bus } from '../game/bus.js';
import { makeRng, hash2, rand, pick, weightedPick, TAU, angDiff, clamp, lerp } from '../util.js';
import { disposeObject } from '../render/builder.js';
import { markCoast } from '../render/water.js';

const CHUNK = 120;
const RANGE = 2; // chunks each side

// Shared underwater silhouette materials by rarity so rare+ fish can be spotted from the boat!
const RAR_SHADOW = {
  2: new THREE.MeshBasicMaterial({ color: 0x0b3a5c, transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide }),
  3: new THREE.MeshBasicMaterial({ color: 0x3b1866, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }),
  4: new THREE.MeshBasicMaterial({ color: 0x7d4c08, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide }),
  5: new THREE.MeshBasicMaterial({ color: 0x780c2c, transparent: true, opacity: 0.74, depthWrite: false, side: THREE.DoubleSide }),
};

export class World {
  constructor(scene, sea, fx, harbor) {
    this.scene = scene; this.sea = sea; this.fx = fx; this.harbor = harbor;
    this.chunks = new Map();
    this.depleted = new Map(); // hotspot key -> catches left
    this.colliders = [];
    this.boxes = [];
    this.isles = [];
    this.lights = [];
    this.hotspots = [];
    this.floaters = [];
    this.shadows = [];
    this.fixed = [];     // props that are always in the same place (world/landmarks.js)
    this.extra = null;   // colliders owned by someone else (passing boats), re-read every frame
    this.pack = null;    // the pack ice slabs near the boat (world/ice.js)
    this.chumSpot = null;   // temporary player-tossed chum feeding frenzy
    this.mythicSpot = null; // active Mythic phenomenon in the sea { sp, x, z, r, life, t, shadow }
    this.mythicCheckT = 14;
    this.sonar = 0;       // the ship's sonar range, set by the game each frame (what it lets you see)
    this.clock = 0;
    this.jumpers = Array.from({ length: 5 }, () => { const m = jumperMesh(); m.visible = false; scene.add(m); return { mesh: m, t: 1, life: 1 }; });
    this.day = 0;
    this.tick = 0;
    this.info = zoneInfo(0, 0);
  }

  _gen(cx, cz, day) {
    const ox = cx * CHUNK, oz = cz * CHUNK;
    const ch = { cx, cz, props: [], hotspots: [], day };
    const centre = zoneInfo(ox + CHUNK / 2, oz + CHUNK / 2);
    const zone = centre.zone;
    const rnd = makeRng(Math.floor(hash2(cx, cz, 77) * 4294967295));
    const farEnough = (x, z) => Math.hypot(x, z) > 150 && Math.hypot(x, z) < WORLD_EDGE;
    for (const [type, prob] of Object.entries(zone.props)) {
      const tries = prob > 0.5 ? 2 : 1;
      for (let t = 0; t < tries; t++) {
        if (rnd() > prob * (tries === 2 ? 0.6 : 0.7)) continue;
        const x = ox + 12 + rnd() * (CHUNK - 24), z = oz + 12 + rnd() * (CHUNK - 24);
        if (!farEnough(x, z) || this.fixed.some((p) => Math.hypot(p.x - x, p.z - z) < (p.keep ?? p.r) + 22) || this.reserved?.some((d) => Math.abs(d.x - x) < d.R + 40 && Math.hypot(d.x - x, d.z - z) < d.R + 40)) continue;
        const def = PROPS[type](rnd, zone);
        if (ch.props.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + def.r + 6)) { disposeObject(def.group); continue; }
        def.group.position.set(x, 0, z);
        def.group.rotation.y = rnd() * TAU;
        this.scene.add(def.group);
        ch.props.push({ ...def, type, x, z, ph: rnd() * 10 });
      }
    }
    this._genHotspots(ch, day);
    return ch;
  }

  _genHotspots(ch, day) {
    ch.hotspots.length = 0;
    ch.day = day;
    const rnd = makeRng(Math.floor(hash2(ch.cx * 31 + day, ch.cz * 17 - day, 501) * 4294967295));
    const n = rnd() < 0.55 ? 1 : rnd() < 0.2 ? 2 : 0;
    for (let i = 0; i < n; i++) {
      const x = ch.cx * CHUNK + 15 + rnd() * (CHUNK - 30), z = ch.cz * CHUNK + 15 + rnd() * (CHUNK - 30);
      if (Math.hypot(x, z) < 95) continue;
      if (ch.props.some((p) => p.r > 0 && Math.hypot(p.x - x, p.z - z) < p.r + 7)) continue;
      const key = `${ch.cx},${ch.cz},${day},${i}`;
      const gold = rnd() < 0.09;
      const left = this.depleted.has(key) ? this.depleted.get(key) : 3 + Math.floor(rnd() * 4);
      if (left <= 0) continue;
      ch.hotspots.push({ key, x, z, gold, left, r: 6.5, t: rnd() * 3, zone: zoneInfo(x, z).zone.id });
    }
  }

  useHotspot(h) {
    if (h === this.chumSpot) {
      h.left--;
      if (h.left <= 0) this.chumSpot = null;
      return;
    }
    h.left--;
    this.depleted.set(h.key, h.left);
    if (h.left <= 0) {
      for (const ch of this.chunks.values()) ch.hotspots = ch.hotspots.filter((o) => o !== h);
      this.hotspots = this.hotspots.filter((o) => o !== h);
    }
  }

  hotspotAt(x, z) {
    if (this.chumSpot && Math.hypot(this.chumSpot.x - x, this.chumSpot.z - z) < this.chumSpot.r) return this.chumSpot;
    for (const h of this.hotspots) if (Math.hypot(h.x - x, h.z - z) < h.r) return h;
    return null;
  }

  spawnChumSpot(x, z, hour = 12, weather = 'clear') {
    const zone = zoneInfo(x, z).zone.id;
    this.chumSpot = { key: 'chum', x, z, gold: true, chum: true, left: 5, life: 55, r: 8.5, t: 0, zone };
    // Immediately attract 2 rare/epic shadows into the chum slick
    const pool = speciesIn(zone, 'rod').filter((f) => f.rarity >= 2 && f.rarity <= 4 && hourMatches(f.when, hour) && weatherMatches(f.weather, weather));
    for (let k = 0; k < 2 && pool.length; k++) {
      const sp = weightedPick(pool, (f) => RARITY[f.rarity].weight * (f.rarity >= 3 ? 2.8 : 1.5));
      if (!sp) break;
      const a = rand(TAU), d = rand(3, 8);
      this._spawnShadow(sp, x + Math.cos(a) * d, z + Math.sin(a) * d);
    }
    // Chum also nudges Mythic check right away
    this.mythicCheckT = Math.min(this.mythicCheckT, 2.5);
    return this.chumSpot;
  }

  mythicSpotAt(x, z) {
    const m = this.mythicSpot;
    if (m && Math.hypot(m.x - x, m.z - z) < m.r) return m;
    return null;
  }

  useMythicSpot() {
    const m = this.mythicSpot;
    if (!m) return;
    if (m.shadow) m.shadow.removeFromParent();
    this.mythicSpot = null;
    this.mythicCheckT = 75;
  }

  inKelp(x, z, r = 0) {
    if (!this.drags) return false;
    for (const p of this.drags) if (Math.hypot(x - p.x, z - p.z) < p.drag + r) return true;
    return false;
  }

  update(dt, bx, bz, day, hour, weather = 'clear') {
    this.info = zoneInfo(bx, bz, this.info);
    const ccx = Math.floor(bx / CHUNK), ccz = Math.floor(bz / CHUNK);
    // Staggered chunk streaming: generate the immediate 3x3 on cold boot, then at most 1 missing chunk
    // (nearest first) and 1 stale disposal per frame so crossing 120m borders never freezes the main thread.
    const cold = this.chunks.size === 0;
    let built = 0;
    let bestKey = null, bestCx = 0, bestCz = 0, bestD2 = Infinity;
    for (let dx = -RANGE; dx <= RANGE; dx++) for (let dz = -RANGE; dz <= RANGE; dz++) {
      const cx = ccx + dx, cz = ccz + dz;
      const key = cx + ',' + cz;
      if (this.chunks.has(key)) continue;
      if (cold && Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
        this.chunks.set(key, this._gen(cx, cz, day));
        built++;
      } else {
        const d2 = ((cx + 0.5) * CHUNK - bx) ** 2 + ((cz + 0.5) * CHUNK - bz) ** 2;
        if (d2 < bestD2) { bestD2 = d2; bestKey = key; bestCx = cx; bestCz = cz; }
      }
    }
    if (!cold && bestKey) {
      this.chunks.set(bestKey, this._gen(bestCx, bestCz, day));
      built++;
    }
    let dropped = 0;
    for (const [key, ch] of this.chunks) {
      if (Math.abs(ch.cx - ccx) > RANGE + 1 || Math.abs(ch.cz - ccz) > RANGE + 1) {
        if (dropped < 1) {
          for (const p of ch.props) disposeObject(p.group);
          this.chunks.delete(key);
          dropped++;
        }
      } else if (ch.day !== day) this._genHotspots(ch, day);
    }
    if (built > 0 || dropped > 0) this.tick = 0;
    // gather active lists (cheap; a few dozen props)
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.5;
      const col = this.colliders, boxes = this.boxes, isl = [], lights = [], hs = [], fl = [], dr = [];
      col.length = 0; boxes.length = 0;
      for (const c of this.harbor.colliders) col.push(c);
      for (const i of this.harbor.isles) isl.push({ x: i.x, z: i.z, r: i.r, beach: i.beach ?? 1, d: Math.hypot(i.x - bx, i.z - bz) - i.r });
      const scanProps = (props) => {
        for (const p of props) {
          // the sea's coast map sees what stands solid in the water (rocks, isles, wrecks, reefs, floes), not kelp or weed
          if (p.group && !p.group.userData.coast) { p.group.userData.coast = true; if (p.r > 0 || p.box || p.isle != null) { markCoast(p.group, !!p.float); this.sea.coastDirty = true; } }
          if (p.r > 0) col.push(p);
          if (p.box) boxes.push(p.box);
          if (p.drag > 0) dr.push(p);
          if (p.isle != null) isl.push({ x: p.x, z: p.z, r: p.isleR ?? p.r * 1.15, beach: p.isle, d: Math.hypot(p.x - bx, p.z - bz) - p.r });
          if (p.light) lights.push({ x: p.x, y: p.light.y, z: p.z, color: p.light.color, range: p.light.range });
          if (p.float || p.bubbles || p.anim) fl.push(p);
        }
      };
      scanProps(this.fixed);
      for (const ch of this.chunks.values()) {
        scanProps(ch.props);
        for (const h of ch.hotspots) hs.push(h);
      }
      isl.sort((a, b) => a.d - b.d);
      this.isles = isl.slice(0, 8);
      this.sea.setIsles(this.isles);
      this.lights = lights;
      this.hotspots = hs;
      this.floaters = fl;
      this.drags = dr;
    }
    // bobbing props, and the creatures that sit on some of them
    this.clock += dt;
    for (const p of this.floaters) {
      if (Math.hypot(p.x - bx, p.z - bz) > 130) continue;
      if (p.anim) p.anim(this.clock + p.ph);
      if (p.float) {
        const s = this.sea.sample(p.x, p.z, _smp);
        p.group.position.y = s.h * p.float;
        p.group.rotation.x = s.sz * 0.6; p.group.rotation.z = -s.sx * 0.6;
      }
      if (p.bubbles && Math.random() < dt * 5) this.fx.spark(p.x + rand(-1.5, 1.5), 0.2, p.z + rand(-1.5, 1.5), p.bubbles, 1, 1.4);
    }
    // hotspots: bubbles, rings and jumping fish
    for (const h of this.hotspots) {
      const d = Math.hypot(h.x - bx, h.z - bz);
      if (d > 90) continue;
      h.t -= dt;
      if (h.t <= 0) {
        h.t = rand(0.25, 0.7);
        const a = rand(TAU), r = rand(h.r * 0.75);
        const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r;
        this.fx.ringAt(x, z, rand(0.6, 1.4), 0.9);
        if (Math.random() < 0.5) this.fx.foamAt(x, z, rand(0.3, 0.6), 1.2);
        if (h.gold) this.fx.spark(x, this.sea.height(x, z) + 0.2, z, 0xffd76a, 2, 1.6);
        if (Math.random() < 0.16) this._jump(x, z);
      }
    }
    for (const j of this.jumpers) {
      if (!j.mesh.visible) continue;
      j.t += dt / j.life;
      if (j.t >= 1) { j.mesh.visible = false; this.fx.splash(j.x1, 0.1, j.z1, 5, 1.6); continue; }
      const k = j.t;
      j.mesh.position.set(lerp(j.x0, j.x1, k), this.sea.height(j.x0, j.z0) + Math.sin(k * Math.PI) * j.h - 0.1, lerp(j.z0, j.z1, k));
      j.mesh.rotation.set((k - 0.5) * 2.4, j.yaw, 0, 'YXZ');
    }
    // chum slick: dense golden/reddish feeding frenzy ripples
    if (this.chumSpot) {
      const ch = this.chumSpot;
      ch.life -= dt;
      if (ch.life <= 0 || Math.hypot(ch.x - bx, ch.z - bz) > 130) {
        this.chumSpot = null;
      } else {
        ch.t -= dt;
        if (ch.t <= 0) {
          ch.t = rand(0.18, 0.42);
          const a = rand(TAU), r = rand(ch.r * 0.72);
          const x = ch.x + Math.cos(a) * r, z = ch.z + Math.sin(a) * r;
          this.fx.ringAt(x, z, rand(0.7, 1.6), 0.95);
          this.fx.spark(x, this.sea.height(x, z) + 0.18, z, 0xffcf5c, 2, 1.5);
          if (Math.random() < 0.28) this._jump(x, z);
        }
      }
    }
    this._shadows(dt, bx, bz, hour, weather);
    this._mythicUpdate(dt, bx, bz, hour, weather);
  }

  _jump(x, z) {
    const j = this.jumpers.find((o) => !o.mesh.visible);
    if (!j) return;
    const a = rand(TAU), d = rand(1.2, 2.4);
    Object.assign(j, { x0: x, z0: z, x1: x + Math.sin(a) * d, z1: z + Math.cos(a) * d, yaw: a, h: rand(0.8, 1.6), t: 0, life: rand(0.55, 0.8) });
    j.mesh.visible = true;
    this.fx.splash(x, 0.1, z, 4, 1.4);
  }

  _spawnShadow(sp, x, z) {
    const mesh = buildFishShadow(sp);
    // coloured silhouettes only through a Sonar Dome (180 m) or better; without it a rare fish looks like any other
    if (RAR_SHADOW[sp.rarity] && this.sonar >= 180) mesh.material = RAR_SHADOW[sp.rarity];
    const sizeBoost = sp.rarity >= 4 ? 1.85 : sp.rarity === 3 ? 1.68 : 1.5;
    const len = clamp(fishLength(sp, lerp(sp.kg[0], sp.kg[1], sp.rarity >= 3 ? 0.65 : 0.4)) * sizeBoost, 0.55, 6.2);
    mesh.scale.setScalar(len);
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    const s = { sp, mesh, len, x, z, h: rand(TAU), turn: 0, sp0: rand(0.8, 2.2), t: rand(3), cueT: rand(0.4, 1.2), target: null, fade: 0 };
    this.shadows.push(s);
    return s;
  }

  // --- ambient & rare fish silhouettes under the surface ----------------------
  _shadows(dt, bx, bz, hour, weather) {
    const zone = this.info.zone;
    const inHarbour = Math.hypot(bx, bz) < 70;
    const want = inHarbour ? 3 : 9;
    // Spawn at most 1 new shadow per frame so entering a new zone streams species silhouettes smoothly
    if (this.shadows.length < want) {
      const hasLegend = this.shadows.some((s) => s.sp.rarity >= 4);
      const maxRar = inHarbour ? 2 : hasLegend ? 3 : 4;
      const pool = speciesIn(zone.id, 'rod').filter((f) => f.rarity <= maxRar && hourMatches(f.when, hour) && weatherMatches(f.weather, weather));
      if (pool.length) {
        const lureBoost = (G.s.up?.lure ?? 0) * 0.12 + (this.chumSpot ? 0.5 : 0);
        const sp = weightedPick(pool, (f) => {
          // Make Rare/Epic/Legendary visibly discoverable while sailing without flooding the sea
          const base = [60, 32, 16, 6.5, 1.8][f.rarity] ?? 1;
          return base * (1 + lureBoost * f.rarity * 0.35);
        });
        if (sp) {
          const a = rand(TAU), d = rand(18, 42);
          this._spawnShadow(sp, bx + Math.cos(a) * d, bz + Math.sin(a) * d);
        }
      }
    }
    for (let i = this.shadows.length - 1; i >= 0; i--) {
      const s = this.shadows[i];
      const d = Math.hypot(s.x - bx, s.z - bz);
      // Shadow geometries are cached and shared per species in fishmodel.js — only detach from scene, never dispose!
      if (d > 64 || s.dead) { s.mesh.removeFromParent(); this.shadows.splice(i, 1); continue; }
      s.t -= dt;
      let speed = s.sp0;
      if (s.target) {
        const wantA = Math.atan2(s.target.x - s.x, s.target.z - s.z);
        s.h += clamp(angDiff(s.h, wantA), -3.2 * dt, 3.2 * dt);
        const td = Math.hypot(s.target.x - s.x, s.target.z - s.z);
        speed = td > 1.2 ? 3.5 : 0.2;
      } else {
        if (s.t <= 0) { s.t = rand(1.5, 4); s.turn = rand(-0.8, 0.8); }
        if (d < 7) s.turn = angDiff(s.h, Math.atan2(s.x - bx, s.z - bz)) > 0 ? 1.5 : -1.5; // shy of the hull
        s.h += s.turn * dt;
      }
      s.x += Math.sin(s.h) * speed * dt; s.z += Math.cos(s.h) * speed * dt;
      s.fade = Math.min(1, s.fade + dt);
      const sy = this.sea.height(s.x, s.z);
      s.mesh.position.set(s.x, sy + 0.05, s.z);
      s.mesh.rotation.y = s.h + Math.sin(this.clock * 6 + i) * 0.12;
      s.mesh.scale.setScalar(s.len * s.fade);

      // Recognizable surface tells for Rare / Epic / Legendary fish as you sail around
      // without good sonar only a faint ring gives the big ones away, and nothing gives away a rare one
      if (s.sp.rarity >= 3 && d < 54 && this.sonar < 180) {
        s.cueT -= dt;
        if (s.cueT <= 0) { s.cueT = rand(1.6, 2.6); this.fx.ringAt(s.x, s.z, s.sp.rarity >= 4 ? 1.4 : 1.0, 0.6); }
      } else if (s.sp.rarity >= 2 && d < 54) {
        s.cueT -= dt;
        if (s.cueT <= 0) {
          if (s.sp.rarity === 2) {
            s.cueT = rand(1.1, 1.8);
            this.fx.ringAt(s.x, s.z, 0.9, 0.8);
            this.fx.spark(s.x, sy + 0.16, s.z, 0x62c5ff, 1, 1.1);
          } else if (s.sp.rarity === 3) {
            s.cueT = rand(0.75, 1.25);
            this.fx.ringAt(s.x, s.z, 1.25, 0.9);
            this.fx.spark(s.x, sy + 0.2, s.z, 0xc98bff, 2, 1.4);
          } else {
            s.cueT = rand(0.45, 0.85);
            this.fx.ringAt(s.x, s.z, 1.75, 1.0);
            this.fx.spark(s.x, sy + 0.25, s.z, 0xffcf5c, 3, 1.8);
            if (Math.random() < 0.2) this._jump(s.x, s.z);
          }
        }
      }
    }
  }

  // --- Active Mythic Sightings (phenomenon in water + sonar signature) --------
  _mythicUpdate(dt, bx, bz, hour, weather) {
    if (this.mythicSpot) {
      const m = this.mythicSpot;
      m.life -= dt;
      m.ang = (m.ang ?? 0) + dt * 0.55;
      const d = Math.hypot(m.x - bx, m.z - bz);
      if (m.life <= 0 || d > 280) {
        if (m.shadow) m.shadow.removeFromParent();
        this.mythicSpot = null;
        return;
      }
      if (m.shadow) {
        const ox = m.x + Math.cos(m.ang) * 3.4, oz = m.z + Math.sin(m.ang) * 3.4;
        const sy = this.sea.height(ox, oz);
        m.shadow.position.set(ox, sy + 0.06, oz);
        m.shadow.rotation.y = -m.ang + Math.PI / 2;
      }
      if (d < 130) {
        m.t -= dt;
        if (m.t <= 0) {
          m.t = rand(0.2, 0.42);
          const a = rand(TAU), r = rand(m.r * 0.78);
          const x = m.x + Math.cos(a) * r, z = m.z + Math.sin(a) * r;
          const sy = this.sea.height(x, z);
          this.fx.ringAt(x, z, rand(1.1, 2.2), 1.0);
          this.fx.spark(x, sy + 0.28, z, Math.random() < 0.5 ? 0xff4f7b : 0xffcf5c, 2, 2.1);
          if (Math.random() < 0.2) this._jump(x, z);
        }
      }
      return;
    }
    if (Math.hypot(bx, bz) < 130) return;
    this.mythicCheckT -= dt;
    if (this.mythicCheckT > 0) return;
    this.mythicCheckT = 14;
    const zone = this.info.zone;
    const ms = mythicStatus(zone.id);
    const can = ms.all.filter((f) => hourMatches(f.when, hour) && weatherMatches(f.weather, weather));
    if (!can.length) return;
    const sp = can[Math.floor(Math.random() * can.length)];
    // Unlocked at 40% zone discovery (or boosted by Chum slick)
    const chance = ms.unlocked ? (this.chumSpot ? 0.72 : 0.34) : (this.chumSpot ? 0.14 : 0);
    if (chance <= 0 || Math.random() > chance) return;

    if (sp.method === 'harpoon') {
      // Let Hunt surface this Mythic beast nearby!
      if (G.s.up.harpoon > 0) {
        G.s.seen[sp.id] = true;
        bus.emit('mythicRise', sp);
        this.mythicCheckT = 95;
      }
      return;
    }
    // Rod Mythic: spawn a luminous vortex phenomenon in open water nearby
    for (let tries = 0; tries < 10; tries++) {
      const a = rand(TAU), dist = this.chumSpot ? rand(26, 62) : rand(42, 105);
      const x = bx + Math.cos(a) * dist, z = bz + Math.sin(a) * dist;
      if (Math.hypot(x, z) < 120 || !this.openWater(x, z, 10)) continue;
      const shadow = buildFishShadow(sp);
      shadow.material = RAR_SHADOW[5];
      const len = clamp(fishLength(sp, lerp(sp.kg[0], sp.kg[1], 0.7)) * 1.9, 1.4, 6.8);
      shadow.scale.setScalar(len);
      shadow.renderOrder = 1;
      this.scene.add(shadow);
      this.mythicSpot = { sp, x, z, r: 9.5, life: 135, t: 0, ang: rand(TAU), shadow };
      G.s.seen[sp.id] = true;
      bus.emit('mythicSighting', this.mythicSpot);
      return;
    }
  }
  nearestShadow(x, z, maxD = 30) {
    let best = null, bd = maxD;
    for (const s of this.shadows) { if (s.target) continue; const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  scatterShadows(x, z, r) {
    for (const s of this.shadows) if (!s.target && Math.hypot(s.x - x, s.z - z) < r) { s.h = Math.atan2(s.x - x, s.z - z); s.sp0 = 4; s.t = 2; s.turn = 0; }
  }

  // Circle vs world (circles + exact AABB pier/quay/stage boxes). Returns the deepest penetration or null.
  collide(x, z, r) {
    let best = null;
    for (let li = 0; li < 3; li++) {
      const list = li === 0 ? this.colliders : li === 1 ? this.extra : this.pack;
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const dx = x - c.x, dz = z - c.z, rr = c.r + r;
        if (Math.abs(dx) >= rr || Math.abs(dz) >= rr) continue;
        const d = Math.hypot(dx, dz), pen = rr - d;
        if (pen > 0 && (!best || pen > best.pen)) best = { pen, nx: dx / (d || 1), nz: dz / (d || 1), c };
      }
    }
    const testBox = (b) => {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) >= b.hx + r || Math.abs(dz) >= b.hz + r) return;
      const cx = clamp(dx, -b.hx, b.hx), cz = clamp(dz, -b.hz, b.hz);
      const rx = dx - cx, rz = dz - cz;
      const d = Math.hypot(rx, rz);
      let pen, nx, nz;
      if (d > 1e-6) {
        pen = r - d;
        if (pen <= 0) return;
        nx = rx / d; nz = rz / d;
      } else {
        // Center is inside box: push out along the shallowest face
        const ox = b.hx - Math.abs(dx), oz = b.hz - Math.abs(dz);
        if (ox < oz) { pen = ox + r; nx = dx >= 0 ? 1 : -1; nz = 0; }
        else { pen = oz + r; nx = 0; nz = dz >= 0 ? 1 : -1; }
      }
      if (!best || pen > best.pen) best = { pen, nx, nz, c: b };
    };
    const h = this.harbor;
    if (h && Math.abs(x) < 90 && Math.abs(z) < 90) {
      if (h.quays) for (let i = 0; i < h.quays.length; i++) testBox(h.quays[i]);
      if (h.row?.on) {
        _rowBox.x = (h.row.x0 + h.row.x1) * 0.5; _rowBox.z = (h.row.z0 + h.row.z1) * 0.5;
        _rowBox.hx = (h.row.x1 - h.row.x0) * 0.5; _rowBox.hz = (h.row.z1 - h.row.z0) * 0.5;
        testBox(_rowBox);
      }
      const st = h.stage;
      if (st && st.w >= 1.3) {
        _stBox1.x = st.x + st.w * 0.5 - 0.15; _stBox1.z = st.z; _stBox1.hx = st.w * 0.5 + 0.15; _stBox1.hz = 4.5;
        _stBox2.x = st.x + 0.5; _stBox2.z = st.z - 6.1; _stBox2.hx = 0.65; _stBox2.hz = 2.1;
        testBox(_stBox1);
        testBox(_stBox2);
      }
    }
    if (this.boxes) for (let i = 0; i < this.boxes.length; i++) testBox(this.boxes[i]);
    return best;
  }

  // Open water here? (no rock, wreck or island underneath; passing boats don't count)
  openWater(x, z, r = 1.5) {
    for (const c of this.colliders) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false;
    for (const i of this.isles) if (Math.hypot(x - i.x, z - i.z) < i.r + r + 4) return false;
    return true;
  }

  clear() {
    for (const ch of this.chunks.values()) for (const p of ch.props) disposeObject(p.group);
    this.chunks.clear();
    for (const s of this.shadows) s.mesh.removeFromParent();
    this.shadows.length = 0;
    if (this.mythicSpot?.shadow) this.mythicSpot.shadow.removeFromParent();
    this.mythicSpot = null;
    this.chumSpot = null;
    this.tick = 0;
  }
}
const _smp = {};
const _rowBox = { x: 0, z: 0, hx: 0, hz: 0 };
const _stBox1 = { x: 0, z: 0, hx: 0, hz: 0, soft: true };
const _stBox2 = { x: 0, z: 0, hx: 0, hz: 0, soft: true };
export { ZONES };
