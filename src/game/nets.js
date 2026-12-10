// Trawl nets (passive income in small fish) and the things crew do on their own.

import * as THREE from 'three';
import { Builder } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { G, rollSpecies, rollWeight, addCatch, crewLevel, holdUsed } from './state.js';
import { HARBOUR_R } from '../data/zones.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, rand, damp } from '../util.js';

const FLOATS = 11;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Nets {
  constructor(game) {
    this.g = game;
    this.state = 'stowed'; // stowed | out | hauling
    this.fill = 0; // fish count in the net (fractional while the next one swims in)
    this.inNet = []; // the fish already in the bag, rolled one by one as they swim in, kept if you haul early
    this.mg = null;
    this.trail = { x: 0, z: 0 };
    this.group = new THREE.Group();
    this.group.visible = false;
    game.scene.add(this.group);
    const fb = new Builder(); fb.sphere(0, 0, 0, 0.22, 0xf28a2e, 5);
    this.floats = Array.from({ length: FLOATS }, () => { const m = fb.mesh(undefined, false); this.group.add(m); return m; });
    const mk = (n) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const l = new THREE.Line(g, MAT.rope); l.frustumCulled = false; this.group.add(l); return l; };
    this.ropeL = mk(2); this.ropeR = mk(2); this.head = mk(FLOATS);
    // the bag of the net: a dark patch under the surface
    const bag = new THREE.Mesh(new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2), MAT.shadow);
    bag.renderOrder = 1; this.group.add(bag); this.bag = bag;
    this.anglerT = 30;
    this.splashT = 0;
  }

  get out() { return this.state !== 'stowed'; }

  toggle() {
    const ship = this.g.ship, net = ship.stats.net;
    if (!net) { bus.emit('hint', 'You have no net. The tackle shop sells them.'); return; }
    if (this.state === 'stowed') {
      this.state = 'out'; this.fill = 0; this.inNet = [];
      ship.netOut = true;
      this.trail.x = ship.x - Math.sin(ship.heading) * (ship.L / 2 + 5); this.trail.z = ship.z - Math.cos(ship.heading) * (ship.L / 2 + 5);
      this.group.visible = true;
      audio.play('net');
      bus.emit('hint', 'Net out. Keep moving slowly to fill it. You can fish with the rod meanwhile. N hauls it, and you keep whatever is in it.');
    } else if (this.state === 'out') this.haul(false);
    bus.emit('netState', this.state);
  }

  haul(auto) {
    if (this.state !== 'out') return;
    if (!this.inNet.length) { this._stow(); bus.emit('hint', 'The net came up empty.'); return; }
    if (auto) { this._finish(1); return; }
    this.state = 'hauling';
    this.mg = { pos: 0, dir: 1, speed: 1.15, zoneC: rand(0.3, 0.7), zoneW: 0.2, round: 0, results: [], flash: 0 };
    this.g.ship.pl.poseOverride = 'haul';
    if (this.g.ship.pl.mode === 'walk') this.g.ship.pl.mode = 'busy';
    audio.play('winch');
    bus.emit('netState', this.state);
  }

  _stow() {
    this.state = 'stowed'; this.g.ship.netOut = false; this.group.visible = false; this.mg = null;
    const pl = this.g.ship.pl;
    if (pl.poseOverride === 'haul') { pl.poseOverride = null; if (pl.mode === 'busy') pl.mode = 'walk'; }
    bus.emit('netState', this.state);
  }

  _finish(bonus, redeploy = false) {
    const g = this.g, ship = g.ship, net = ship.stats.net;
    // what swam in is kept; a good haul shakes a few more out of the shoal, a clumsy one lets a few slip
    const fish = this.inNet.slice();
    const extra = Math.round(fish.length * (bonus - 1));
    if (extra < 0) fish.splice(fish.length + extra, -extra);
    for (let i = 0; i < extra; i++) { const f = this._roll(); if (f) fish.push(f); }
    if (!fish.length && this.inNet.length) fish.push(this.inNet[0]);
    const caught = [];
    let full = false;
    for (const { sp, kg } of fish) {
      const res = addCatch(sp, kg);
      if (!res.ok) { full = true; break; }
      caught.push({ sp, kg, ...res });
    }
    const sx = ship.x - Math.sin(ship.heading) * (ship.L / 2 + 1), sz = ship.z - Math.cos(ship.heading) * (ship.L / 2 + 1);
    g.fx.splash(sx, 0.3, sz, 20, 3.5);
    audio.play('net');
    bus.emit('netHaul', { caught, full, bonus, auto: redeploy });
    this.fill = 0; this.inNet = [];
    if (redeploy && !full) { this.state = 'out'; this.mg = null; bus.emit('netState', this.state); }
    else this._stow();
  }

  _roll() {
    const g = this.g, ship = g.ship, net = ship.stats.net;
    const sp = rollSpecies({ zone: g.world.info.zone.id, method: 'net', hour: G.s.time, weather: g.weather.type, luck: net.luck + ship.stats.luck * 0.5 });
    return sp ? { sp, kg: rollWeight(sp) } : null;
  }
  // The net filled past another whole fish: roll it now and show it going in.
  _swimIn() {
    while (this.inNet.length < Math.floor(this.fill + 1e-6)) {
      const f = this._roll(); if (!f) { this.fill = this.inNet.length; return; }
      this.inNet.push(f);
      bus.emit('netIn', { ...f, n: this.inNet.length, cap: this.g.ship.stats.net.cap });
    }
  }

  update(dt, input) {
    const g = this.g, ship = g.ship, sea = g.sea, net = ship.stats.net;
    this._crew(dt);
    if (this.state === 'stowed' || !net) return;
    // trail point follows the stern with lag so the net swings wide in turns
    const fx_ = Math.sin(ship.heading), fz_ = Math.cos(ship.heading);
    const back = ship.L / 2 + 4 + net.tier * 0.9;
    const wantX = ship.x - fx_ * back, wantZ = ship.z - fz_ * back;
    this.trail.x = damp(this.trail.x, wantX, 1.6, dt); this.trail.z = damp(this.trail.z, wantZ, 1.6, dt);
    const width = Math.min(ship.B * 0.5 + 1 + net.tier * 0.5, 7);
    const px = fz_, pz = -fx_;
    const sL = ship.toWorld(ship.B * 0.3, ship.stats.ship.free, -ship.L / 2 + 0.2, _a), sR = ship.toWorld(-ship.B * 0.3, ship.stats.ship.free, -ship.L / 2 + 0.2, _b);
    const hp = this.head.geometry.attributes.position;
    const full = this.fill / net.cap;
    for (let i = 0; i < FLOATS; i++) {
      const k = i / (FLOATS - 1), a = (k - 0.5) * Math.PI;
      const x = this.trail.x + px * Math.sin(a) * width - fx_ * Math.cos(a) * (2.5 + net.tier * 0.4);
      const z = this.trail.z + pz * Math.sin(a) * width - fz_ * Math.cos(a) * (2.5 + net.tier * 0.4);
      const y = sea.height(x, z) + 0.08 - full * 0.12;
      this.floats[i].position.set(x, y, z);
      hp.setXYZ(i, x, y + 0.05, z);
    }
    hp.needsUpdate = true;
    const set = (line, a, b) => { const p = line.geometry.attributes.position; p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true; };
    set(this.ropeL, sL, this.floats[FLOATS - 1].position); set(this.ropeR, sR, this.floats[0].position);
    const bx = this.trail.x - fx_ * 1.2, bz = this.trail.z - fz_ * 1.2;
    this.bag.position.set(bx, sea.height(bx, bz) + 0.04, bz);
    this.bag.scale.setScalar(width * (0.45 + full * 0.5));

    if (this.state === 'out') {
      const sp = Math.abs(ship.speed);
      const eff = clamp((sp - 0.5) / 1.3, 0, 1);   // full rate from 1.8 m/s, slow enough to fish with the rod at the same time
      const T = 70 / (1 + (net.rate - 1) * 0.3);   // seconds to fill at trawling speed (was 125: far too slow)
      if (this.fill < net.cap) {
        this.fill = Math.min(net.cap, this.fill + (net.cap / T) * eff * dt);
        // dragging the net through a hotspot scoops it up
        const h = g.world.hotspotAt(this.trail.x, this.trail.z);
        if (h && eff > 0) { this.fill = Math.min(net.cap, this.fill + Math.max(2, net.cap * 0.4)); g.world.useHotspot(h); g.world.useHotspot(h); g.fx.splash(h.x, 0.2, h.z, 20, 3); audio.play('splash'); bus.emit('hint', 'The net swept through a shoal!'); }
        this._swimIn();
        if (this.fill >= net.cap) { audio.play('bell', { volume: 0.5 }); if (!net.auto) bus.emit('hint', 'The net is full! Press N to haul it in.'); }
      }
      this.splashT -= dt * (0.5 + full * 3) * (eff > 0 ? 1 : 0);
      if (this.splashT <= 0) { this.splashT = 1; g.fx.foamAt(bx + rand(-1, 1) * width * 0.5, bz + rand(-1, 1) * width * 0.5, rand(0.4, 0.9), 1.4); if (full > 0.5 && Math.random() < 0.4) g.fx.splash(bx + rand(-1, 1), 0.1, bz + rand(-1, 1), 3, 1.5); }
      if (net.auto && this.fill >= net.cap) {
        if (holdUsed() + 2 > ship.stats.holdCap) { if (!this._warned) { this._warned = true; bus.emit('hint', 'Hold is full — the crew stowed the net.'); } this._finish(1, false); }
        else { this._warned = false; this._finish(1, true); }
      }
    } else if (this.state === 'hauling') {
      const m = this.mg;
      m.flash = m.flash > 0 ? Math.max(0, m.flash - dt * 3) : Math.min(0, m.flash + dt * 3);
      m.pos += m.dir * m.speed * dt;
      if (m.pos > 1) { m.pos = 1; m.dir = -1; } if (m.pos < 0) { m.pos = 0; m.dir = 1; }
      if (input.actionDown) {
        const ok = Math.abs(m.pos - m.zoneC) < m.zoneW / 2;
        m.results.push(ok); m.flash = ok ? 1 : -1;
        audio.play(ok ? 'qte_ok' : 'qte_fail'); audio.play('winch');
        m.round++; m.speed += 0.35; m.zoneC = rand(0.2, 0.8); m.zoneW = Math.max(0.12, m.zoneW - 0.03);
        if (m.round >= 3) {
          const bonus = 1 + m.results.reduce((a, r) => a + (r ? 0.12 : -0.12), 0);
          this._finish(bonus);
        }
      }
    }
  }

  // --- crew doing their jobs -------------------------------------------------
  _crew(dt) {
    const g = this.g, ship = g.ship;
    const al = crewLevel('angler');
    if (al > 0 && !ship.frozen && ship.anglerFishing && holdUsed() < ship.stats.holdCap - 0.4) {
      this.anglerT -= dt * (1 + crewLevel('cook') * 0.06);
      if (this.anglerT <= 0) {
        this.anglerT = (50 - al * 6) * rand(0.8, 1.2);
        const harbour = Math.hypot(ship.x, ship.z) < HARBOUR_R;
        const sp = rollSpecies({ zone: g.world.info.zone.id, method: 'rod', hour: G.s.time, weather: g.weather.type, luck: ship.stats.luck * 0.5, maxRarity: [0, 1, 1, 2, 2, 3][al], harbour });
        if (sp) {
          const kg = Math.min(rollWeight(sp), ship.stats.lineKg * 1.5);
          if (kg >= sp.kg[0]) {
            const res = addCatch(sp, kg);
            const who = G.s.crew.find((c) => c.role === 'angler');
            if (res.ok) { bus.emit('crewCatch', { sp, kg, ...res, who: who?.name ?? 'Your angler' }); audio.play('catch0', { volume: 0.5 }); }
            const c = ship.crew.find((m) => m.role === 'angler');
            if (c) ship.anglerBite?.(sp, kg);
          }
        }
      }
    }
    for (const c of ship.crew) if (c.role === 'deckhand') c.pose = this.state === 'out' && this.fill > 0 ? 'haul' : 'idle';
  }
}
