// The player's boat: model, buoyancy + wave physics, collisions, wake,
// and the little people walking around on deck.

import * as THREE from 'three';
import { buildBoat, waveFlag, strokeOars } from '../models/boat.js';
import { buildRod } from '../models/boatparts.js';
import { CatchPile } from '../models/catchpile.js';
import { buildFish, fishLength, animateFish } from '../models/fishmodel.js';
import { buildCharacter, OUTFITS } from '../models/character.js';
import { G, boatStats, crewLevel, holdUsed } from '../game/state.js';
import { SHIP_BY_ID } from '../data/ships.js';
const SHIP_TIER = Object.fromEntries(Object.values(SHIP_BY_ID).map((s) => [s.id, s.tier]));
import { WORLD_EDGE } from '../data/zones.js';
import { disposeObject } from '../render/builder.js';
import { WATER } from '../render/water.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, damp, angDiff, rand, TAU, smoothstep } from '../util.js';

const _v = new THREE.Vector3(), _s = {}, _d = {};
const SCREEN_UP = new THREE.Vector2(-Math.SQRT1_2, -Math.SQRT1_2), SCREEN_RIGHT = new THREE.Vector2(Math.SQRT1_2, -Math.SQRT1_2);

export class PlayerShip {
  constructor(scene, sea, fx, world) {
    this.scene = scene; this.sea = sea; this.fx = fx; this.world = world;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    scene.add(this.group);
    this.x = 0; this.z = 0; this.heading = 0; this.y = 0;
    this.speed = 0; this.vx = 0; this.vz = 0; // forward speed + drift velocity
    this.throttle = 0; this.lever = 0; this._detentT = 0; this.rudder = 0;
    this.pitch = 0; this.roll = 0; this.vy = 0; this.vPitch = 0; this.vRoll = 0;
    this.rough = 0; // sea state / wave rating
    this.slamCd = 0; this.hitCd = 0; this.wakeT = 0; this.smokeT = 0; this.creakT = 3; this.stepT = 0;
    this.netOut = false;
    this.anchored = false;
    this.frozen = false; // cutscenes / docked
    this.onDamage = null; this.onSink = null;

    this.player = buildCharacter(OUTFITS.player);
    this.group.add(this.player.group);
    this.pl = { x: 0, z: 0, face: 0, mode: 'helm', target: null, pose: 'idle', onArrive: null };
    this.crew = [];
    this.handRod = null;
    this.rebuild();
  }

  // Rebuild the model after buying a ship / upgrade / crew.
  rebuild() {
    if (this.model) disposeObject(this.model.group);
    this.stats = boatStats();
    // aboard a friend's boat (net/coop.js), you stand on a copy of their deck; your gear and hold stay your own
    const ride = this.ride, def = ride ? SHIP_BY_ID[ride.ship] ?? this.stats.ship : this.stats.ship;
    this.model = buildBoat(def, ride ? ride.up ?? {} : G.s.up);
    this.group.add(this.model.group);
    this.catch = new CatchPile(this.model, G.s.up.hold ?? 0);   // the fish you can see on board
    this.catch.update(G.s.hold.filter((h) => !h.bk && h.ld == null), this.stats.holdCap);
    const lay = this.model.lay;
    this.L = def.L; this.B = def.B;
    this.mass = Math.pow(this.L / 4.4, 1.6);
    this._stations = [
      [this.L * 0.43, this.B * 0.34 + 0.08],
      [this.L * 0.22, this.B * 0.47 + 0.08],
      [0, this.B * 0.5 + 0.08],
      [-this.L * 0.22, this.B * 0.48 + 0.08],
      [-this.L * 0.43, this.B * 0.38 + 0.08],
    ];
    if (this.pl.mode === 'helm' || !this.model.deck.inside(this.pl.x, this.pl.z)) this.toHelm(true);
    // held rod
    if (this.handRod) disposeObject(this.handRod);
    this.handRod = buildRod(G.s.up.rod, G.s.up.line);
    this.handRod.visible = false;
    this.handRod.rotation.x = Math.PI / 2 - 0.5;
    this.player.hand.add(this.handRod);
    // crew
    for (const c of this.crew) disposeObject(c.ch.group);
    this.crew = (ride ? [] : G.s.crew).slice(0, lay.crew.length).map((m, i) => {
      const ch = buildCharacter(OUTFITS[m.role] ?? OUTFITS.deckhand);
      const spot = lay.crew[i];
      ch.group.position.set(spot.x, this.model.deck.y, spot.z);
      ch.group.rotation.y = spot.face;
      this.group.add(ch.group);
      const c = { ch, role: m.role, spot, pose: 'idle' };
      if (m.role === 'angler') { c.rod = buildRod(Math.max(0, G.s.up.rod - 1)); c.rod.rotation.x = Math.PI / 2 - 0.15; c.rod.visible = false; ch.hand.add(c.rod); c.pose = 'sit'; this._anglerLine(); }
      return c;
    });
    if (this.af?.fish) disposeObject(this.af.fish);
    this.af = null;
  }

  get deck() { return this.model.deck; }
  get lay() { return this.model.lay; }
  get fwd() { return _fw.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get hasEngine() { return (this.stats?.engineType ?? 0) > 0; }
  // keeps way on without anyone at the helm: an engine, or the sail from the Cutter up
  get holdsWay() { return this.hasEngine || (SHIP_TIER[G.s.ship] ?? 1) >= 3; }

  place(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading; this.speed = 0; this.vx = this.vz = 0; this.throttle = 0; this.lever = 0; this._detentT = 0; this.rudder = 0;
    this.y = this.sea.height(x, z);
    this._apply();
  }

  toHelm(instant = false) {
    const h = this.lay.helm;
    if (instant) { this.pl.x = h.x; this.pl.z = h.z; this.pl.face = h.face; this.pl.mode = 'helm'; this.pl.target = null; }
    else this.walkTo(h.x, h.z, () => { this.pl.mode = 'helm'; this.pl.face = h.face; });
  }
  // Let the boat bring herself in along a planned way (see game/autodock.js), then call onDone.
  startAuto(plan, cruise, onDone) {
    this.auto = { plan, cruise, onDone, s: 0, v: Math.max(0, Math.abs(this.speed)), i: 0, done: false };
    this.vx = this.vz = 0; this.anchored = false; this.frozen = false;
  }
  _autoStep(dt) {
    const a = this.auto, { pts, len } = a.plan, total = len[len.length - 1];
    const rem = total - a.s;
    // ease up to cruising speed, then come in gently and stop alongside
    const want = Math.min(a.cruise, Math.sqrt(2 * 0.9 * Math.max(0, rem)) + 0.12);
    a.v = want > a.v ? Math.min(want, a.v + 1.6 * dt) : want;
    a.s = Math.min(total, a.s + a.v * dt);
    while (a.i < len.length - 2 && len[a.i + 1] < a.s) a.i++;
    const k = clamp((a.s - len[a.i]) / ((len[a.i + 1] - len[a.i]) || 1), 0, 1);
    const p = pts[a.i], q = pts[a.i + 1];
    this.x = p[0] + (q[0] - p[0]) * k; this.z = p[1] + (q[1] - p[1]) * k;
    // face along the way a little ahead; at the berth, square up with the quay
    let j = a.i; while (j < len.length - 1 && len[j] < a.s + 1.2) j++;
    const tx = pts[j][0] - this.x, tz = pts[j][1] - this.z;
    const want_h = rem < 0.6 || Math.hypot(tx, tz) < 0.05 ? a.plan.heading : Math.atan2(tx, tz);
    const turn = angDiff(this.heading, want_h), rate = clamp(turn * 3, -1.8, 1.8) * dt;
    this.heading += Math.abs(rate) > Math.abs(turn) ? turn : rate;
    this.speed = a.v;
    this.throttle = damp(this.throttle, rem > 0.3 ? 1 : 0, 3, dt);
    this.rudder = damp(this.rudder, clamp(turn * 1.5, -1, 1), 4, dt);
    if (rem <= 0.01 && !a.done) { a.done = true; this.speed = 0; this.auto = null; a.onDone?.(); }
  }
  walkTo(x, z, onArrive) { this.pl.mode = 'auto'; this.pl.target = { x, z }; this.pl.onArrive = onArrive; this.pl.autoT = 0; }

  // Boat-local point -> world
  toWorld(x, y, z, out = new THREE.Vector3()) {
    return this.group.localToWorld(out.set(x, y, z));
  }
  playerWorld(out = new THREE.Vector3(), up = 1.2) { return this.toWorld(this.pl.x, this.deck.y + up, this.pl.z, out); }
  rodTipWorld(out = new THREE.Vector3()) {
    this.handRod.updateWorldMatrix(true, false);
    return out.copy(this.handRod.userData.tip).applyMatrix4(this.handRod.matrixWorld);
  }

  damage(amount, kind = 'hit') {
    if (this.frozen || this.auto || amount <= 0) return;
    const s = G.s;
    s.hp = Math.max(0, s.hp - amount / this.stats.hpMax);
    this.onDamage?.(amount, kind);
    if (s.hp <= 0) this.onSink?.(kind);
  }

  update(dt, input, weather, t) {
    const st = this.stats, sea = this.sea;
    const ctrl = !this.frozen && !this.auto && this.pl.mode === 'helm' && !input.locked;
    // from the Saltwind Cutter up the boat carries a sail: without an engine it is set and trimmed like a throttle
    const engine = this.hasEngine || (SHIP_TIER[G.s.ship] ?? 1) >= 3;
    // --- controls ---
    let thr = 0;
    if (engine) {
      if (this.frozen) { this.lever = 0; this._detentT = 0; }
      else if (ctrl) {
        const up = !!input.up, dn = !!input.down;
        const rate = 0.85;
        if (up && !dn) {
          if (this.lever < 0) {
            const next = this.lever + rate * dt;
            if (next >= 0) { this.lever = 0; this._detentT = 0.28; audio.play('click', { volume: 0.22, pitch: 0.9 }); }
            else this.lever = next;
          } else if (this._detentT > 0) {
            this._detentT = Math.max(0, this._detentT - dt);
          } else {
            const prev = this.lever;
            this.lever = Math.min(1, this.lever + rate * dt);
            if (prev < 1 && this.lever >= 1) audio.play('click', { volume: 0.2, pitch: 1.2 });
          }
        } else if (dn && !up) {
          if (this.lever > 0) {
            const next = this.lever - rate * dt;
            if (next <= 0) { this.lever = 0; this._detentT = 0.28; audio.play('click', { volume: 0.22, pitch: 0.9 }); }
            else this.lever = next;
          } else if (this._detentT > 0) {
            this._detentT = Math.max(0, this._detentT - dt);
          } else {
            const prev = this.lever;
            this.lever = Math.max(-0.45, this.lever - rate * dt);
            if (prev > -0.45 && this.lever <= -0.45) audio.play('click', { volume: 0.2, pitch: 0.72 });
          }
        } else {
          this._detentT = 0;
          if (Math.abs(this.lever) < 0.03) this.lever = 0;
        }
      } else {
        this._detentT = 0;
      }
      thr = this.frozen ? 0 : this.lever;
    } else {
      this.lever = 0;
      thr = ctrl ? (input.up ? 1 : 0) - (input.down ? 0.45 : 0) : 0;
    }
    const rud = ctrl ? (input.left ? 1 : 0) - (input.right ? 1 : 0) : 0;
    if (this.auto) this._autoStep(dt);
    else {
    this.throttle = damp(this.throttle, thr, engine ? 2.8 : 2.2, dt);
    this.rudder = damp(this.rudder, rud, 4, dt);
    // Open water is faster (Petter, phase D): out past the harbour seas the boats run half as fast again, so the
    // edge of the world is a voyage of minutes, not a quarter of an hour.
    const pace = 1 + 0.5 * smoothstep(300, 2800, Math.hypot(this.x, this.z));
    let maxSpeed = pace * st.speed * (this.netOut ? 0.62 : 1) * (this.towing ? 0.6 : 1) * (1 - clamp((this.rough - 0.9) * 0.5, 0, 0.45)) * (0.55 + 0.45 * Math.min(1, G.s.hp * 2.5));
    if (this.kelpDrag) maxSpeed *= 0.8;
    if (this.slowTrawl) maxSpeed = Math.min(maxSpeed, 2.2);
    // the sail (Cutter and up): a following or beam wind adds speed, a head wind takes it away when there is no engine
    if ((SHIP_TIER[G.s.ship] ?? 1) >= 3 && weather) {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading), wx = Math.sin(weather.windDir), wz = Math.cos(weather.windDir);
      const fair = clamp((fx * wx + fz * wz) * 0.5 + 0.6, 0, 1), w = clamp(weather.wind, 0, 1);
      this.sailFill = fair * w;
      maxSpeed *= this.hasEngine ? 1 + 0.18 * fair * w : 0.85 + 0.35 * fair * (0.4 + 0.6 * w);
    }
    const target = this.anchored ? 0 : this.throttle * maxSpeed;
    this.speed += (target - this.speed) * Math.min(1, dt * (Math.abs(target) > Math.abs(this.speed) ? st.accel * 0.32 * pace : 0.9));
    const steer = clamp(Math.abs(this.speed) / (maxSpeed * 0.3 + 0.01), 0.22, 1) * (this.speed < -0.2 ? -1 : 1);
    this.heading += this.rudder * st.turn * steer * dt * (rud !== 0 && (thr !== 0 || Math.abs(this.speed) > 0.5) ? 1 : 0.5);
    }

    // --- waves ---
    const fx_ = Math.sin(this.heading), fz_ = Math.cos(this.heading);
    const px_ = fz_, pz_ = -fx_; // port side direction (+X local)
    const hl = this.L * 0.38, hb = this.B * 0.42;
    // the water is read where the hull is drawn (it is carried a little way by each wave, see below)
    const wx = this.x + (this.swayX || 0), wz = this.z + (this.swayZ || 0);
    const hBow = sea.height(wx + fx_ * hl, wz + fz_ * hl), hStern = sea.height(wx - fx_ * hl, wz - fz_ * hl);
    const c = sea.sample(wx, wz, _s);
    // the sides are read at three stations along the hull: a hull bridges ripples shorter than itself
    let hPort = 0, hStbd = 0, hTop = Math.max(hBow, hStern, c.h);
    for (const q of [-0.24, 0, 0.24]) {
      const qx = wx + fx_ * this.L * q, qz = wz + fz_ * this.L * q;
      const hp = sea.height(qx + px_ * hb, qz + pz_ * hb), hs = sea.height(qx - px_ * hb, qz - pz_ * hb), hm = q === 0 ? c.h : sea.height(qx, qz);
      hPort += hp / 3; hStbd += hs / 3; hTop = Math.max(hTop, hp, hs, hm);
    }
    // a hull floats on the water it displaces and tracks passing crests in phase without spring overshoot
    const mean = (hBow + hStern + hPort + hStbd + c.h * 2) / 6;
    const tgtY = lerp(mean, hTop, WATER.rideHigh);
    const track = clamp(16 / (0.55 + this.mass * 0.14), 5.5, 18);
    this.y = damp(this.y, tgtY, track, dt);
    const tgtPitch = -Math.atan2(hBow - hStern, hl * 2) - clamp(this.speed / (st.speed + 1), -1, 1) * 0.045;
    const tgtRoll = Math.atan2(hPort - hStbd, hb * 2) + this.rudder * clamp(this.speed / 8, -1, 1) * 0.09;
    this.vRoll = damp(this.vRoll, 0, 5.5, dt);
    this.pitch = damp(this.pitch, tgtPitch, track, dt);
    this.roll = damp(this.roll, tgtRoll + this.vRoll * 0.25, track * 1.15, dt);
    // each passing wave carries the hull a little way with it and back again: it floats, it is not on a pole
    const dr_ = sea.drift(this.x, this.z, _d), carry = WATER.sway * clamp(1.3 / (0.7 + this.mass * 0.3), 0.3, 1.2);
    this.swayX = damp(this.swayX || 0, dr_.x * carry, track * 0.85, dt); this.swayZ = damp(this.swayZ || 0, dr_.z * carry, track * 0.85, dt);

    // waves shove the hull around; wind nudges it (suppressed while moored/frozen ashore)
    const push = 9.81 * 0.22 / (0.5 + this.mass * 0.5);
    const wd = weather.wind * 0.35 / (0.6 + this.mass * 0.3);
    if (!this.frozen) {
      this.vx += (-c.sx * push + Math.sin(weather.windDir) * wd) * dt;
      this.vz += (-c.sz * push + Math.cos(weather.windDir) * wd) * dt;
    } else {
      this.vx = 0; this.vz = 0;
    }
    const dr = Math.exp(-dt * (this.anchored ? 3 : 1.1));
    this.vx *= dr; this.vz *= dr;

    // sea state vs what this hull can take
    const pk = sea.packetAt(this.x, this.z);
    const local = sea.amp + (pk ? pk.strength * 0.8 : 0);
    this.rough = damp(this.rough, local / st.wave, 1.5, dt);
    this.slamCd -= dt; this.hitCd -= dt;
    if (!this.frozen) {
      const free = st.ship.free;
      const bowUnder = hBow - (this.y + Math.sin(-this.pitch) * hl + free * 0.75);
      const sideUnder = Math.max(hPort - (this.y + Math.sin(this.roll) * hb + free * 0.8), hStbd - (this.y - Math.sin(this.roll) * hb + free * 0.8));
      if (this.slamCd <= 0 && (bowUnder > 0 || sideUnder > 0.05)) {
        const side = sideUnder > bowUnder;
        this.slamCd = 1.1;
        const power = clamp(2.5 + this.rough * 3 + Math.abs(this.speed) * 0.25, 2, 9);
        const wp = side ? _v.set(this.x + (hPort > hStbd ? px_ : -px_) * hb, 0, this.z + (hPort > hStbd ? pz_ : -pz_) * hb) : _v.set(this.x + fx_ * hl, 0, this.z + fz_ * hl);
        this.fx.sprayDir(wp.x, (side ? Math.max(hPort, hStbd) : hBow) + 0.2, wp.z, side ? (hPort > hStbd ? -px_ : px_) : -fx_ * 0.3, side ? (hPort > hStbd ? -pz_ : pz_) : -fz_ * 0.3, Math.round(10 + power * 4), power * 0.8, 0.9);
        for (let i = 0; i < 5; i++) this.fx.foamAt(wp.x + rand(-1, 1), wp.z + rand(-1, 1), rand(0.6, 1.4) * (1 + this.rough * 0.3), 2);
        audio.play(this.rough > 0.8 ? 'thud' : 'spray', { volume: clamp(0.3 + this.rough * 0.5, 0.3, 1), pitch: rand(0.85, 1.1) });
        if (this.rough > 1) {
          const dmg = st.hpMax * (side ? 0.045 : 0.022) * Math.pow(this.rough - 0.85, 1.2) * st.waveDmgMult;
          this.damage(dmg, 'wave');
          this.shake = 0.5 + this.rough * 0.25;
          if (side) { this.vRoll += (hPort > hStbd ? 1 : -1) * 1.2; }
        }
      }
      // rogue wave crest passing through
      if (pk && !pk.packet.hit && pk.strength > pk.packet.amp * 0.8 && pk.packet.amp > 0.4) {
        pk.packet.hit = true;
        const align = Math.abs(fx_ * pk.packet.dx + fz_ * pk.packet.dz); // 1 = bow/stern on, 0 = broadside
        const ratio = (sea.amp + pk.packet.amp) / st.wave;
        this.vx += pk.packet.dx * pk.packet.amp * 3.5 / (0.5 + this.mass * 0.3); this.vz += pk.packet.dz * pk.packet.amp * 3.5 / (0.5 + this.mass * 0.3);
        this.fx.splash(this.x, this.y + 0.5, this.z, 40, 5 + pk.packet.amp * 2);
        audio.play('thud', { volume: 1, pitch: 0.7 });
        this.shake = 1.2;
        if (ratio > 0.9) this.damage(st.hpMax * (0.06 + 0.16 * (1 - align)) * Math.pow(ratio, 1.5) * st.waveDmgMult, 'rogue');
        this.speed *= 0.5;
      }
      // grinding damage in seas far beyond the hull's rating
      if (this.rough > 1.25) this.damage(st.hpMax * 0.006 * (this.rough - 1.25) * dt * 6 * st.waveDmgMult, 'strain');
      if (st.repair > 0 && G.s.hp < 1 && this.rough < 1) G.s.hp = Math.min(1, G.s.hp + st.repair * dt);
    }

    // --- integrate + collide (5 tapered hull stations, 2 passes, plus sway guard against piers) ---
    const stations = this._stations;
    let nx = this.x + (fx_ * this.speed + this.vx) * dt, nz = this.z + (fz_ * this.speed + this.vz) * dt;
    if (this.auto) { nx = this.x; nz = this.z; this.vx = this.vz = 0; }
    else if (!this.frozen) {
      this.kelpDrag = this.world.inKelp(nx, nz, this.B * 0.5);
      for (let pass = 0; pass < 2; pass++) {
        for (const [off, sr] of stations) {
          const hit = this.world.collide(nx + fx_ * off, nz + fz_ * off, sr);
          if (!hit) continue;
          if (hit.c.pack && this.world.iceBreak?.(hit.c, this)) continue;   // the bow broke the slab and goes on through
          nx += hit.nx * hit.pen; nz += hit.nz * hit.pen;
          if (pass === 0) {
            const vn = -(fx_ * this.speed + this.vx) * hit.nx - (fz_ * this.speed + this.vz) * hit.nz;
            if (vn > 1.5 && this.hitCd <= 0 && !hit.c.pack) {
              this.hitCd = 0.8;
              const soft = hit.c.soft ? 0.3 : 1;
              this.damage(vn * vn * 0.45 * soft * this.mass * (1 - st.guard) * (hit.c.ice && st.ship.id === 'icebreaker' ? 0.15 : 1), 'rock');
              audio.play('crunch', { volume: clamp(vn / 8, 0.3, 1) });
              this.fx.splash(nx + fx_ * off - hit.nx * sr, 0.3, nz + fz_ * off - hit.nz * sr, 12, 3);
              this.shake = clamp(vn / 6, 0.3, 1.1);
            }
            if (vn > 0) {
              // Remove all velocity pushing into the pier/obstacle so gentle drift can never climb onto a dock
              const fwdIn = -(fx_ * hit.nx + fz_ * hit.nz) * this.speed;
              if (fwdIn > 0) this.speed *= 0.55;
              this.vx += hit.nx * vn * 1.06;
              this.vz += hit.nz * vn * 1.06;
            }
            // Only glance-off rotate when moving purposefully — never let idle wave drift swing the bow onto a pier
            if (Math.abs(this.speed) > 0.65) {
              const cross = fx_ * hit.nz - fz_ * hit.nx;
              this.heading += clamp(cross, -1, 1) * dt * 1.0 * Math.sign(off || 1);
            }
          }
        }
      }
      const d = Math.hypot(nx, nz);
      if (d > WORLD_EDGE) { nx *= WORLD_EDGE / d; nz *= WORLD_EDGE / d; this.atEdge = true; } else this.atEdge = false;
      G.s.stats.distance += Math.hypot(nx - this.x, nz - this.z);
    }
    this.x = nx; this.z = nz;
    // Prevent wave orbital sway from visually sliding the moored/drifting hull onto a pier, jetty, or landing stage
    for (const [off, sr] of stations) {
      const hit = this.world.collide(this.x + (this.swayX || 0) + fx_ * off, this.z + (this.swayZ || 0) + fz_ * off, sr);
      if (hit) { this.swayX = (this.swayX || 0) + hit.nx * hit.pen; this.swayZ = (this.swayZ || 0) + hit.nz * hit.pen; }
    }
    this._apply();

    // --- wake, smoke, oars ---
    const sp = Math.abs(this.speed);
    this.wakeT -= dt * (sp + 0.3);
    if (this.wakeT <= 0 && sp > 0.6) {
      this.wakeT = 0.52;
      const k = clamp(sp / 10, 0.25, 1.5), w = this.B * 0.24;
      const sx = this.x - fx_ * this.L * 0.5, sz = this.z - fz_ * this.L * 0.5;
      for (const sg of [1, -1]) this.fx.foamAt(sx + px_ * w * sg + rand(-0.45, 0.45), sz + pz_ * w * sg + rand(-0.45, 0.45), (0.45 + k * 0.65) * (0.55 + this.B * 0.09), 2.0 + k * 1.4, px_ * sg * (0.6 + rand(0, 0.5)) - fx_ * 0.25, pz_ * sg * (0.6 + rand(0, 0.5)) - fz_ * 0.25);
      if (sp > 2) {
        const bx = this.x + fx_ * this.L * 0.36, bz = this.z + fz_ * this.L * 0.36;
        for (const sg of [1, -1]) this.fx.foamAt(bx + px_ * w * sg + rand(-0.2, 0.2), bz + pz_ * w * sg + rand(-0.2, 0.2), 0.38 + k * 0.36, 1.0, px_ * sg * (1.4 + k), pz_ * sg * (1.4 + k));
        if (sp > 6 && Math.random() < 0.5) this.fx.sprayDir(bx, hBow + 0.2, bz, px_ * (Math.random() < 0.5 ? 1 : -1), pz_ * (Math.random() < 0.5 ? 1 : -1), 2, 2.5);
      }
    }
    const parts = this.model.parts;
    const bh = this._boatHold ??= [];
    bh.length = 0;
    for (let i = 0; i < G.s.hold.length; i++) if (!G.s.hold[i].bk && G.s.hold[i].ld == null) bh.push(G.s.hold[i]);
    this.catch.update(bh, this.stats.holdCap);
    this.smokeT -= dt * (0.4 + Math.abs(this.throttle) * 2.5);
    if (this.smokeT <= 0 && parts.smoke.length && !this.frozen) {
      this.smokeT = 0.32;
      for (const e of parts.smoke) { this.toWorld(e.x, e.y, e.z, _v); this.fx.smokeAt(_v.x, _v.y, _v.z, e.kind, -fx_ * this.speed * 0.2 + Math.sin(weather.windDir) * weather.wind * 2, -fz_ * this.speed * 0.2 + Math.cos(weather.windDir) * weather.wind * 2); }
    }
    if (parts.oars) {
      const pull = Math.abs(this.throttle) > 0.05 || sp > 0.3 ? 1 : Math.abs(this.rudder) > 0.1 ? 0.7 : 0;
      this.oarOn = damp(this.oarOn ?? 0, pull, 6, dt);
      if (pull) this.oarPh = (this.oarPh ?? 0) + dt * (2.5 + sp * 0.45) * (this.throttle < -0.05 ? -1 : 1);
      strokeOars(parts.oars, this.oarPh ?? 0, this.oarOn, this.rudder);
      // a small splash as the blades take the water
      const cyc = Math.floor(((this.oarPh ?? 0) - 0.25) / (Math.PI * 2));
      if (pull && cyc !== this._oarCyc) {
        for (const o of parts.oars) { const sg = o.userData.side; this.toWorld(o.position.x + sg * 1.6, 0, o.position.z + 1.1 * (this.throttle < -0.05 ? -1 : 1), _v); this.fx.splash(_v.x, this.sea.height(_v.x, _v.z) + 0.05, _v.z, 3, 1.2); this.fx.ringAt(_v.x, _v.z, 0.6, 0.8); }
        audio.play('splash', { volume: 0.22, pitch: rand(1.2, 1.4) });
      }
      this._oarCyc = cyc;
    }
    if (parts.radar) parts.radar.rotation.y += dt * 2.4;
    if (parts.flag) waveFlag(parts.flag, t, angDiff(this.heading, weather.windDir), clamp(weather.wind + sp * 0.03, 0.1, 1));
    if (parts.searchlight) {
      const sl = clamp((weather.night - 0.18) / 0.4, 0, 1) * (1 + weather.p.fog * 0.55) + weather.p.fog * 0.28;
      parts.searchlight.visible = sl > 0.02 && !this.frozen;
      if (parts.searchlight.visible) parts.searchlight.material.uniforms.uOp.value = Math.min(0.42, sl * 0.31);
    }
    this.creakT -= dt * (0.3 + this.rough);
    if (this.creakT <= 0 && !this.frozen) { this.creakT = rand(4, 9); if (this.rough > 0.45) audio.play('creak', { volume: clamp(this.rough * 0.5, 0.15, 0.6), pitch: rand(0.8, 1.2) }); }

    this._people(dt, input, sp, t);
  }

  _apply() {
    this.group.position.set(this.x + (this.swayX || 0), this.y, this.z + (this.swayZ || 0));
    this.group.rotation.set(this.pitch, this.heading, this.roll);
    this.group.updateMatrixWorld(true);
  }

  _people(dt, input, sp, t) {
    const pl = this.pl, deck = this.deck, ch = this.player;
    let pose = pl.pose, moving = false;
    if (pl.mode === 'walk' && !input.locked) {
      const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0), iy = (input.up ? 1 : 0) - (input.down ? 1 : 0);
      if (ix || iy) {
        const wx = SCREEN_RIGHT.x * ix + SCREEN_UP.x * iy, wz = SCREEN_RIGHT.y * ix + SCREEN_UP.y * iy;
        const n = Math.hypot(wx, wz), c = Math.cos(-this.heading), s = Math.sin(-this.heading);
        // world -> boat local
        const lx = (wx * c + wz * s) / n, lz = (-wx * s + wz * c) / n;
        const v = (input.sprint ? 5.0 : 3.2) * dt;
        if (deck.inside(pl.x + lx * v, pl.z)) pl.x += lx * v;
        if (deck.inside(pl.x, pl.z + lz * v)) pl.z += lz * v;
        pl.face = Math.atan2(lx, lz);
        moving = true;
      }
      pose = moving ? (input.sprint ? 'run' : 'walk') : 'idle';
    } else if (pl.mode === 'auto' && pl.target) {
      const dx = pl.target.x - pl.x, dz = pl.target.z - pl.z, d = Math.hypot(dx, dz);
      pl.autoT += dt;
      if (d < 0.12 || pl.autoT > 2.5) { pl.x = pl.target.x; pl.z = pl.target.z; pl.target = null; pl.mode = 'walk'; const cb = pl.onArrive; pl.onArrive = null; cb?.(); }
      else { const v = Math.min(d, 4.2 * dt); pl.x += (dx / d) * v; pl.z += (dz / d) * v; pl.face = Math.atan2(dx, dz); moving = true; }
      pose = 'walk';
    } else if (pl.mode === 'helm') {
      pose = this.model.parts.oars ? 'row' : this.lay.seated ? 'sit' : 'steer';
      ch.stroke = this.oarPh ?? 0; ch.strokeAmp = this.oarOn ?? 0;
    }
    if (pl.mode === 'busy' || pl.mode === 'helm' && pl.poseOverride) pose = pl.poseOverride ?? pl.pose;
    if (moving) { this.stepT -= dt; if (this.stepT <= 0) { this.stepT = pose === 'run' ? 0.2 : 0.28; audio.play('step', { volume: 0.25 }); } }
    ch.group.position.set(pl.x, deck.y, pl.z);
    ch.group.rotation.y = pl.face;
    pl.curPose = pose;
    ch.animate(dt, pose, pose === 'run' ? 1.15 : 1 + sp * 0.06);
    this._anglerFish(dt, t);
    for (const c of this.crew) c.ch.animate(dt, c.pose);
  }

  // The crew's angler fishes over the rail on his own: cast, wait, nibble, strike, reel in, and
  // either swing a fish aboard and cheer or recast. A line runs from his rod tip to a float.
  _anglerLine() {
    if (this.aLine) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    this.aLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xf4f4f4, toneMapped: false }));
    this.aLine.frustumCulled = false;
    this.aFloat = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff5040, toneMapped: false }));
    this.scene.add(this.aLine, this.aFloat);
  }
  // True when (x, z) is open water clear of piers, quays, landing floats, islands, rocks, and other hulls.
  _waterClear(x, z, pad = 0.65) {
    if (this.world.collide(x, z, pad)) return false;
    const h = this.world.harbor;
    if (h) {
      if (h.quays) {
        for (const q of h.quays) {
          if (Math.abs(x - q.x) < q.hx + pad && Math.abs(z - q.z) < q.hz + pad) return false;
        }
      }
      if (h.groundY && Math.abs(x) < 75 && Math.abs(z) < 75) {
        if (h.groundY(x, z) > 0.05 || h.groundY(x + pad, z) > 0.05 || h.groundY(x - pad, z) > 0.05 || h.groundY(x, z + pad) > 0.05 || h.groundY(x, z - pad) > 0.05) return false;
      }
    }
    for (const i of this.world.isles) {
      if (Math.hypot(x - i.x, z - i.z) < i.r + pad + 0.4) return false;
    }
    return true;
  }
  _castSideClear(side, spotZ, pad = 0.65) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const toW = (lx, lz) => [this.x + fz * lx + fx * lz, this.z - fx * lx + fz * lz];
    const hb = this.B * 0.5;
    for (const d of [hb + 0.6, hb + 1.4, hb + 2.25, hb + 3.05]) {
      for (const dz of [spotZ, spotZ + side * 0.85]) {
        const [px, pz] = toW(side * d, dz);
        if (!this._waterClear(px, pz, pad)) return false;
      }
    }
    return true;
  }
  _canUseAnglerSpot(lx, lz, angler) {
    if (!this.deck.inside(lx, lz, 0.02)) return false;
    for (const f of [0.25, 0.5, 0.75]) {
      if (!this.deck.inside(lerp(angler.spot.x, lx, f), lz, 0.12)) return false;
    }
    const helm = this.lay?.helm;
    if (helm && Math.hypot(lx - helm.x, lz - helm.z) < 0.75) return false;
    for (const m of this.crew) {
      if (m !== angler && Math.hypot(lx - m.spot.x, lz - m.spot.z) < 0.75) return false;
    }
    return true;
  }
  // nets.js has rolled a catch for the angler: he gets a bite at the next chance and lands this fish
  anglerBite(sp, kg) { (this.af ??= { st: 'cast', t: 0, seated: false, waitStand: 0, side: 0 }).catch = { sp, kg }; }
  _anglerFish(dt, t) {
    if (!this.aLine) return;
    const c = this.crew.find((m) => m.role === 'angler');
    const prefSide = c ? (c.spot.x < 0 ? -1 : 1) : -1;
    const a = this.af ??= { st: 'cast', t: 0, seated: false, waitStand: 0, side: prefSide };
    if (!a.side) a.side = prefSide;
    const sp = Math.abs(this.speed);
    const active = !!c && this.group.visible && !this.frozen;
    const tooFast = sp > 1.35 || (Math.abs(this.throttle) > 0.28 && sp > 0.85);
    const holdFull = holdUsed() >= this.stats.holdCap - 0.4;

    // Pick a rail that faces open water — never cast into a pier, quay, island, rock, or moored boat.
    // Re-evaluate every ~0.16s (or immediately when the boat moves/turns) to avoid redundant collision checks each frame.
    let blocked = a._blocked ?? false;
    if (active && !holdFull) {
      a._chkT = (a._chkT ?? 0) - dt;
      const moved = a._chkX == null || Math.abs(this.x - a._chkX) + Math.abs(this.z - a._chkZ) > 0.3 || Math.abs(angDiff(this.heading, a._chkH ?? this.heading)) > 0.08;
      if (a._chkT <= 0 || moved) {
        a._chkT = 0.16; a._chkX = this.x; a._chkZ = this.z; a._chkH = this.heading;
        blocked = false;
        if (a.seated && this._castSideClear(prefSide, c.spot.z, 0.8)) a.side = prefSide;
        if (!this._castSideClear(a.side, c.spot.z, 0.6)) {
          const alt = -a.side;
          const altX = alt === prefSide ? c.spot.x : -c.spot.x;
          if (this._castSideClear(alt, c.spot.z, 0.85) && (alt === prefSide || this._canUseAnglerSpot(altX, c.spot.z, c))) {
            a.side = alt;
            if (a.fish) { disposeObject(a.fish); a.fish = null; }
            a.st = 'cast'; a.t = 0; a.catch = null;
          } else {
            blocked = true;
          }
        }
        a._blocked = blocked;
      }
    } else {
      blocked = false; a._blocked = false; a._chkT = 0;
    }

    if (!active || tooFast || blocked || holdFull) {
      a.seated = true;
      a.waitStand = tooFast ? 4.5 : Math.max(a.waitStand, blocked || holdFull ? 1.2 : 1.5);
    } else if (a.seated) {
      // Wait for steady calm/slow water before standing back up, so brief throttle changes never cause fidgeting
      if (sp <= 1.05 && Math.abs(this.throttle) < 0.22) a.waitStand = Math.max(0, a.waitStand - dt);
      else a.waitStand = Math.min(4.5, a.waitStand + dt * 0.5);
      if (a.waitStand <= 0) a.seated = false;
    }

    // Smoothly walk across the bow/deck if the angler switched to the open-water rail
    let crossing = false;
    if (c) {
      const wantX = a.side === prefSide ? c.spot.x : -c.spot.x;
      const dx = wantX - c.ch.group.position.x;
      if (Math.abs(dx) > 0.06 && active && !a.seated) {
        const step = Math.sign(dx) * Math.min(Math.abs(dx), dt * 2.2);
        const nx = c.ch.group.position.x + step;
        if (this.deck.inside(nx, c.spot.z, 0.02)) c.ch.group.position.x = nx;
        else c.ch.group.position.x = wantX;
        crossing = Math.abs(wantX - c.ch.group.position.x) > 0.06;
      }
    }

    const railFace = a.side < 0 ? -Math.PI / 2 : Math.PI / 2;
    const on = active && !a.seated && !crossing;
    if (c) {
      const wantFace = crossing
        ? ((a.side === prefSide ? c.spot.x : -c.spot.x) > c.ch.group.position.x ? Math.PI / 2 : -Math.PI / 2)
        : on ? railFace : (c.ch.group.position.x < 0 ? Math.PI * 0.2 : -Math.PI * 0.2);
      c.ch.group.rotation.y += angDiff(c.ch.group.rotation.y, wantFace) * Math.min(1, dt * 7);
    }
    const facingRail = !c || Math.abs(angDiff(c.ch.group.rotation.y, railFace)) < 0.35;
    const casting = on && facingRail;

    this.anglerFishing = casting;
    this.aLine.visible = this.aFloat.visible = casting;
    if (c && c.rod) c.rod.visible = casting;
    if (!casting) {
      if (a.fish) { disposeObject(a.fish); a.fish = null; }
      if (a.st !== 'cast' || a.t > 0) { a.st = 'cast'; a.t = 0; a.catch = null; }
      if (c) c.pose = crossing ? 'walk' : on ? 'idle' : 'sit';
      return;
    }
    a.t += dt;
    c.ch.group.updateWorldMatrix(true, true);
    const tip = _v.copy(c.rod.userData.tip).applyMatrix4(c.rod.matrixWorld);
    const side = a.side, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const toW = (lx, lz) => [this.x + fz * lx + fx * lz, this.z - fx * lx + fz * lz];
    const [wx, wz] = toW(side * (this.B * 0.5 + 2.6) + Math.sin(t * 0.4) * 0.3, c.spot.z + side * 0.8 + Math.cos(t * 0.33) * 0.4);
    const wy = this.sea.height(wx, wz) + 0.04;
    const [rx, rz] = toW(side * (this.B * 0.5 + 0.4), c.spot.z + side * 0.3);
    let px = wx, py = wy, pz = wz, pose = 'fish', sag = 0.35;
    const go = (st) => { a.st = st; a.t = 0; };
    switch (a.st) {
      case 'cast': {                       // swing the rod back over the shoulder, then flick the float out in an arc
        const k = clamp((a.t - 0.5) / 0.7, 0, 1);
        pose = a.t < 0.5 ? 'castback' : 'flick';
        px = lerp(tip.x, wx, k); pz = lerp(tip.z, wz, k);
        py = a.t < 0.5 ? tip.y - 0.35 : lerp(tip.y, wy, k) + Math.sin(k * Math.PI) * 1.4;
        sag = 0.04;
        if (a.t > 1.25) { go('wait'); a.dur = rand(7, 15); audio.play('splash', { volume: 0.15 }); }
        break;
      }
      case 'wait':                         // watching the float; now and then a little jig of the rod
        pose = Math.sin(t * 0.9) > 0.93 ? 'jig' : 'fish';
        py = wy + Math.sin(t * 2.1) * 0.02;
        if (a.catch && a.t > 1.5) go('nibble');
        else if (a.t > a.dur) Math.random() < 0.45 ? go('nibble') : go('reel');
        break;
      case 'nibble': {                     // the float twitches; he leans in and waits for it to go under
        pose = 'alert';
        const tw = Math.sin(a.t * 17) > 0.55 ? 0.12 : 0;
        py = wy - tw - (a.t > 1.2 ? 0.25 : 0);
        if (a.t > 1.5) { go('strike'); a.hooked = !!a.catch; }
        break;
      }
      case 'strike':                       // snaps the rod up
        pose = 'strike'; py = wy - (a.hooked ? 0.3 : 0); sag = 0.02;
        if (a.t > 0.35) go('reel');
        break;
      case 'reel': {                       // winds in: the float (or the fighting fish) comes to the rail
        const dur = a.hooked ? 2.2 : 1.3, k = Math.min(1, a.t / dur);
        pose = 'reel';
        px = lerp(wx, rx, k); pz = lerp(wz, rz, k);
        py = this.sea.height(px, pz) + 0.04 - (a.hooked ? 0.2 + Math.sin(t * 20) * 0.06 : 0);
        if (a.hooked) { px += Math.sin(t * 7) * 0.25 * (1 - k); sag = 0.01; } else sag = 0.15;
        if (a.t > dur) {
          if (a.hooked && a.catch) {
            const f = a.fish = buildFish(a.catch.sp);
            f.scale.setScalar(clamp(fishLength(a.catch.sp, a.catch.kg), 0.7, 1.2));
            f.rotation.order = 'YXZ'; f.rotation.x = -Math.PI / 2;
            this.scene.add(f);
            audio.play('splash', { volume: 0.3 });
            go('land');
          } else { a.catch = null; go('empty'); }
        }
        break;
      }
      case 'land': {                       // lifts it clear of the water and holds it up on the line to show it off
        const f = a.fish, k = Math.min(1, a.t / 0.6);
        pose = a.t < 0.7 ? 'strike' : 'proud';
        px = lerp(rx, tip.x, k); pz = lerp(rz, tip.z, k);
        py = lerp(this.sea.height(rx, rz), tip.y - 0.35, k);
        sag = 0;
        if (f) { f.position.set(px, py - 0.5 * f.scale.x, pz); f.rotation.y = t * 1.3; f.rotation.z = Math.sin(t * 9) * 0.3; animateFish(f, t * 3, 1.6); }
        if (a.t > 2.4) { if (f) disposeObject(f); a.fish = null; a.catch = null; a.hooked = false; go('empty'); }
        break;
      }
      case 'empty':                        // float dangling from the tip for a moment, then cast again
        pose = 'idle'; px = tip.x; pz = tip.z; py = tip.y - 0.45; sag = 0;
        if (a.t > 0.8) go('cast');
        break;
    }
    c.pose = pose;
    this.aFloat.position.set(px, py, pz);
    this.aFloat.visible = !a.fish;
    const pos = this.aLine.geometry.attributes.position;
    for (let i = 0; i < 12; i++) { const k = i / 11, s2 = Math.sin(k * Math.PI) * sag; pos.setXYZ(i, tip.x + (px - tip.x) * k, tip.y + (py - tip.y) * k - s2, tip.z + (pz - tip.z) * k); }
    pos.needsUpdate = true;
  }

  // Which station is the player standing next to?
  nearStation() {
    const pl = this.pl, lay = this.lay;
    const d = (p) => Math.hypot(p.x - pl.x, p.z - pl.z);
    if (pl.mode !== 'walk') return null;
    if (d(lay.helm) < 1.0) return 'helm';
    return null;
  }

  dispose() { disposeObject(this.group); }
}
const _fw = new THREE.Vector3();
