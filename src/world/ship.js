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
const SIDE_Q = [-0.24, 0, 0.24];   // stations down each side where the water is read, as fractions of the length

// Phase I: a hull riding the sea. Shared by the player's boat, a friend's boat in co-op and boats under tow.
// The water is read at the bow, the stern and three stations down each side, with Sea.height, the very function
// the sea's mesh is drawn with, so the hull and the water it sits in can never disagree. The hull answers like a
// mass on springs: heave, pitch and roll each have their own period and damping, set by the boat's size, and are
// pushed by the water and by how fast the water is moving. A swell longer than the hull lifts her whole and she
// rides it; chop shorter than her cancels out under her; near her own period she rolls and pitches past the
// water, which is when the bow digs in and seas come over the rail. She cannot capsize: roll and pitch are held
// inside limits that grow tighter the bigger the hull.
export class HullFloat {
  constructor() {
    this.y = 0; this.vy = 0; this.pitch = 0; this.vp = 0; this.roll = 0; this.vr = 0;
    this.tY = 0; this.tP = 0; this.tR = 0; this._ty = null;
    // what was read from the sea last step (world heights, m): bow, stern, port and starboard (average and per
    // station), the middle, the highest of them, and the slope of the water under her (world x, z)
    this.h = { bow: 0, stern: 0, port: 0, stbd: 0, mid: 0, top: 0, sx: 0, sz: 0, portQ: [0, 0, 0], stbdQ: [0, 0, 0] };
    this.size(4.4, 1.9);
  }
  size(L, B) {
    this.L = L; this.B = B; this.hl = L * 0.38; this.hb = B * 0.42;
    const k = clamp((L - 4.4) / 31.6, 0, 1);            // 0 the dinghy .. 1 the Leviathan's Bane
    this.wH = TAU / lerp(1.1, 3.0, k);                   // natural frequencies (rad/s): a small boat bobs quickly,
    this.wP = TAU / lerp(1.05, 3.3, k);                  // a big ship heaves and pitches slowly
    this.wR = TAU / lerp(1.55, 4.8, k);
    this.zH = lerp(0.5, 0.66, k); this.zP = lerp(0.42, 0.62, k); this.zR = lerp(0.15, 0.3, k);   // damping ratios: roll is the liveliest
    this.maxRoll = lerp(0.62, 0.3, k); this.maxPitch = lerp(0.45, 0.22, k);
    return this;
  }
  // Read the water under the hull and work out where it would sit if it simply followed it.
  sample(sea, x, z, heading, addP = 0, addR = 0) {
    const h = this.h, fx = Math.sin(heading), fz = Math.cos(heading), px = fz, pz = -fx, hl = this.hl, hb = this.hb;
    h.bow = sea.height(x + fx * hl, z + fz * hl); h.stern = sea.height(x - fx * hl, z - fz * hl);
    h.mid = sea.height(x, z);
    let port = 0, stbd = 0, top = Math.max(h.bow, h.stern, h.mid);
    for (let i = 0; i < 3; i++) {
      const q = SIDE_Q[i] * this.L, qx = x + fx * q, qz = z + fz * q;
      const hp = h.portQ[i] = sea.height(qx + px * hb, qz + pz * hb), hs = h.stbdQ[i] = sea.height(qx - px * hb, qz - pz * hb);
      port += hp / 3; stbd += hs / 3; top = Math.max(top, hp, hs);
    }
    h.port = port; h.stbd = stbd; h.top = top;
    const sf = (h.bow - h.stern) / (2 * hl), sp = (port - stbd) / (2 * hb);
    h.sx = fx * sf + px * sp; h.sz = fz * sf + pz * sp;
    const mean = (h.bow + h.stern + port + stbd + h.mid * 2) / 6;
    this.tY = lerp(mean, top, WATER.rideHigh);
    this.tP = -Math.atan2(h.bow - h.stern, hl * 2) + addP;
    this.tR = Math.atan2(port - stbd, hb * 2) + addR;
  }
  // Put her straight onto the water with no way on (a new place, a load).
  place(sea, x, z, heading) {
    this.sample(sea, x, z, heading);
    this.y = this.tY; this.pitch = this.tP; this.roll = this.tR; this.vy = this.vp = this.vr = 0; this._ty = null;
  }
  step(sea, dt, x, z, heading, addP = 0, addR = 0) {
    if (dt <= 0) return;
    this.sample(sea, x, z, heading, addP, addR);
    // how fast the water itself is rising, tilting and rolling: the hull is damped against the water, not the sky
    // In a light chop the hull should follow a crest before it passes
    // the stern. Keep the original storm response and size-dependent limits.
    const follow = 1 + 0.36 * (1 - clamp((sea.amp - 0.24) / 0.7, 0, 1));
    const wh = this.wH * follow, wp = this.wP * follow, wr = this.wR * follow;
    let dY = 0, dP = 0, dR = 0;
    if (this._ty != null) { dY = clamp((this.tY - this._ty) / dt, -8, 8); dP = clamp((this.tP - this._tp) / dt, -3, 3); dR = clamp((this.tR - this._tr) / dt, -3, 3); }
    this._ty = this.tY; this._tp = this.tP; this._tr = this.tR;
    const n = Math.min(8, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vy += (wh * wh * (this.tY - this.y) + 2 * this.zH * wh * (dY - this.vy)) * h;
      this.vp += (wp * wp * (this.tP - this.pitch) + 2 * this.zP * wp * (dP - this.vp)) * h;
      this.vr += (wr * wr * (this.tR - this.roll) + 2 * this.zR * wr * (dR - this.vr)) * h;
      this.y += this.vy * h; this.pitch += this.vp * h; this.roll += this.vr * h;
    }
    // inside her limits she moves freely; past them she is pushed back and loses the way she had
    if (Math.abs(this.roll) > this.maxRoll) { this.roll = Math.sign(this.roll) * this.maxRoll; this.vr *= -0.2; }
    if (Math.abs(this.pitch) > this.maxPitch) { this.pitch = Math.sign(this.pitch) * this.maxPitch; this.vp *= -0.2; }
    // never far above or under the water whatever happens (a dropped frame, a teleport)
    if (Math.abs(this.y - this.tY) > 3 + this.L * 0.1) { this.y = this.tY; this.vy = 0; }
  }
}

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
    this.float = new HullFloat();
    this.deckWater = 0;   // green water on deck (0 dry .. 1 awash): rises with each sea shipped, drains away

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
    this.float.size(this.L, this.B); this.float._L = this.L;
    this.waterMesh = deckWater(this.model.deck);
    this.model.group.add(this.waterMesh);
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
    this.float.place(this.sea, x, z, heading);
    this.y = this.float.y; this.pitch = this.float.pitch; this.roll = this.float.roll; this.deckWater = 0; this._bowRel = null; this._gw = this._gb = null;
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

    // --- waves (phase I): she rides the sea through HullFloat, with weight, and takes seas over the rail ---
    const fx_ = Math.sin(this.heading), fz_ = Math.cos(this.heading);
    const px_ = fz_, pz_ = -fx_; // port side direction (+X local)
    const F = this.float, hl = F.hl, hb = F.hb;
    // each passing wave carries the hull a little way with it and back again: it floats, it is not on a pole
    const track = clamp(16 / (0.55 + this.mass * 0.14), 5.5, 18);
    const dr_ = sea.drift(this.x, this.z, _d), carry = WATER.sway * clamp(1.3 / (0.7 + this.mass * 0.3), 0.3, 1.2);
    this.swayX = damp(this.swayX || 0, dr_.x * carry, track * 0.85, dt); this.swayZ = damp(this.swayZ || 0, dr_.z * carry, track * 0.85, dt);

    // Sample at the displaced position used to draw this frame.
    const wx = this.x + (this.swayX || 0), wz = this.z + (this.swayZ || 0);
    const addP = -clamp(this.speed / (st.speed + 1), -1, 1) * 0.045;            // the bow lifts a little under way
    const addR = this.rudder * clamp(this.speed / 8, -1, 1) * 0.09;              // and she heels into a turn
    if (this.frozen || this.auto) { F.zR = Math.max(F.zR, 0.5); F.zH = Math.max(F.zH, 0.6); } else if (F._L !== this.L) { F.size(this.L, this.B); F._L = this.L; }
    F.step(sea, dt, wx, wz, this.heading, addP, addR);
    if (this.frozen || this.auto) F.size(this.L, this.B);
    this.y = F.y; this.pitch = F.pitch; this.roll = F.roll; this.vy = F.vy;
    const W = F.h, hBow = W.bow, hStern = W.stern, hPort = W.port, hStbd = W.stbd;
    const c = _s; c.h = W.mid; c.sx = W.sx; c.sz = W.sz;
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
    this.slamCd -= dt; this.hitCd -= dt; this.seaCd = (this.seaCd ?? 0) - dt;
    this.deckWater = Math.max(0, (this.deckWater ?? 0) - dt * (0.3 + 0.35 * (this.deckWater ?? 0)));
    if (!this.frozen && !this.auto) {
      this._seas(dt, st, W, fx_, fz_, px_, pz_);
      // rogue wave crest passing through: it shoves her bodily and kills her way; what it breaks over her deck is
      // counted by _seas like any other sea
      if (pk && !pk.packet.hit && pk.strength > pk.packet.amp * 0.8 && pk.packet.amp > 0.4) {
        pk.packet.hit = true;
        const shove = pk.packet.amp * 3.5 / (0.5 + this.mass * 0.3);
        this.vx += pk.packet.dx * shove; this.vz += pk.packet.dz * shove;
        F.vy += pk.packet.amp * 0.8;
        F.vr += (pk.packet.dx * px_ + pk.packet.dz * pz_) * pk.packet.amp * 0.5 / (0.6 + this.mass * 0.25);
        this.fx.splash(this.x, this.y + 0.5, this.z, 40, 5 + pk.packet.amp * 2);
        audio.play('thud', { volume: 1, pitch: 0.7 });
        this.shake = 1.2;
        this.speed *= 0.5;
      }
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
    const dw = this.waterMesh?.material.uniforms;
    if (dw) {
      dw.uAmt.value = clamp(this.deckWater, 0, 1); dw.uTime.value = t; dw.uTilt.value.set(this.roll, this.pitch);
      dw.uCol.value.copy(sea.uniforms.uMid.value).multiplyScalar((0.3 + 0.7 * (1 - weather.night)) * weather.p.dim);
      this.waterMesh.visible = this.deckWater > 0.01;
    }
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
    // She creaks as she works: at the end of each big roll or pitch, when the hull stops and starts back (the
    // spring in the buoyancy turns her), louder the further she went. A heavy ship groans low, a small boat higher.
    {
      const F = this.float, vr = F.vr, vp = F.vp, lr = this._creakVr ?? 0, lp = this._creakVp ?? 0;
      this._creakVr = vr; this._creakVp = vp;
      this.creakT -= dt;
      const swing = Math.max(Math.abs(this.roll) / F.maxRoll, Math.abs(this.pitch) / F.maxPitch * 0.8);
      if (this.creakT <= 0 && !this.frozen && ((lr > 0) !== (vr > 0) || (lp > 0) !== (vp > 0)) && swing > 0.28) {
        this.creakT = rand(0.9, 2.2);
        audio.play('creak', { volume: clamp(0.12 + swing * 0.5, 0.12, 0.6), pitch: rand(0.85, 1.1) * clamp(1.25 - this.L * 0.012, 0.75, 1.2) });
      }
      // what the sound of the sea follows: how hard she is working, 0..1
      this.working = clamp(Math.abs(F.vy) * 0.18 + Math.abs(vr) * 0.6 + Math.abs(vp) * 0.8 + swing * 0.2 + (this.deckWater ?? 0) * 0.3, 0, 1);
    }

    this._people(dt, input, sp, t);
  }

  // Seas over the rail (phase I). Each time a crest stands higher than the bow or a side rail, that is one sea
  // shipped, and it does its harm as it rises: by how high it came over the rail for this hull. A ship built for
  // these waters seldom ships one; a small boat out beyond hers is swept again and again. Green water runs over
  // the deck and pours off. The bow slamming down into a trough throws spray and shakes her, but does no harm.
  _seas(dt, st, W, fx, fz, px, pz) {
    const F = this.float, free = st.ship.free, sp = Math.sin(F.pitch), sr = Math.sin(F.roll);
    const gw = this._gw ??= [{ on: false, peak: 0, acc: 0, t: 0 }, { on: false, peak: 0, acc: 0, t: 0 }, { on: false, peak: 0, acc: 0, t: 0 }];
    // how far the water stands above the rail: at the bow, and at the worst of three stations down each side
    let overP = -9, overS = -9;
    for (let i = 0; i < 3; i++) {
      const base = this.y - sp * SIDE_Q[i] * this.L + free * 0.8;
      overP = Math.max(overP, W.portQ[i] - (base + sr * F.hb));
      overS = Math.max(overS, W.stbdQ[i] - (base - sr * F.hb));
    }
    const over = _over; over[0] = W.bow - (this.y - sp * F.hl + free * (0.8 + st.ship.bowRise * 0.3)); over[1] = overP; over[2] = overS;
    this._relMax = Math.max(over[0] + free * (0.8 + st.ship.bowRise * 0.3), Math.max(overP, overS) + free * 0.8);   // (tests) the water against the hull, rail aside
    for (let k = 0; k < 3; k++) {
      const g = gw[k], e = over[k];
      if (e > 0.03) {
        if (!g.on) { g.on = true; g.peak = 0; g.acc = 0; g.t = 0; this._shipSea(k, fx, fz, px, pz, W); }
        g.t += dt;
        if (e > g.peak) {
          const rel = (e - g.peak) / free; g.peak = e;
          this.deckWater = Math.min(1.25, this.deckWater + rel * (k ? 1.6 : 1.2));
          // only a hull out beyond her rating takes harm from it; within it she sheds the water and carries on
          g.acc += st.hpMax * 0.035 * rel * (k ? 1.4 : 1) * clamp((this.rough - 0.78) / 0.5, 0, 1.6) * st.waveDmgMult;
          if (k) F.vr += (k === 1 ? -1 : 1) * rel * 1.4 / (0.6 + this.mass * 0.2);   // the weight of water on one side heels her
          else F.vp += rel * 0.8 / (0.6 + this.mass * 0.2);                           // or presses the bow down
        }
        // the harm lands as the crest tops out (or after a moment for a long one)
        if (g.acc > 0 && (e < g.peak - 0.03 || g.t > 0.45)) { this._hit(Math.min(g.acc, st.hpMax * 0.5), k, 'green'); g.acc = 0; g.t = 0; }
      } else if (g.on && e < -0.08) {
        g.on = false;
        if (g.acc > 0) { this._hit(Math.min(g.acc, st.hpMax * 0.5), k, 'green'); g.acc = 0; }
        this.lastWave = { where: k ? (k === 1 ? 'port' : 'starboard') : 'bow', over: g.peak, dmg: this._lastDmg ?? 0 };
      }
    }
    // Breaking crests: the whitecaps the player sees are crests too steep to stand, and one breaking against her
    // bow, a side or her stern throws its top over her. Read just outside the hull with Sea.breaking (the shading's
    // own crest test), counted once per crest, and weighed against what this hull is rated for (rough).
    const wa = this.sea.waves[2].angle, tx = Math.sin(wa), tz = Math.cos(wa);   // which way the seas are running
    const gb = this._gb ??= [0, 1, 2, 3].map(() => ({ on: false, peak: 0 }));
    const bk = _brk, out = 0.5 + this.B * 0.08;
    bk[0] = this.sea.breaking(this.x + fx * (F.hl + out), this.z + fz * (F.hl + out)) * clamp(0.3 - (tx * fx + tz * fz) * 0.9, 0.15, 1);
    bk[3] = this.sea.breaking(this.x - fx * (F.hl + out), this.z - fz * (F.hl + out)) * clamp(0.3 + (tx * fx + tz * fz) * 0.9, 0.15, 1);
    bk[1] = 0; bk[2] = 0;
    for (let i = 0; i < 3; i++) {
      const q = SIDE_Q[i] * this.L, qx = this.x + fx * q, qz = this.z + fz * q, d = F.hb + out;
      bk[1] = Math.max(bk[1], this.sea.breaking(qx + px * d, qz + pz * d));
      bk[2] = Math.max(bk[2], this.sea.breaking(qx - px * d, qz - pz * d));
    }
    bk[1] *= clamp(0.3 - (tx * px + tz * pz) * 0.9, 0.15, 1); bk[2] *= clamp(0.3 + (tx * px + tz * pz) * 0.9, 0.15, 1);
    for (let k = 0; k < 4; k++) {
      const g = gb[k], b = bk[k];
      if (!g.on && b > 0.25) { g.on = true; g.peak = b; }
      else if (g.on) {
        g.peak = Math.max(g.peak, b);
        if (b < g.peak - 0.12 || b < 0.12) {
          g.on = false;
          const E = g.peak * this.rough, over = this.rough - 0.8;
          this._breakOn(k, E, fx, fz, px, pz, W);
          // Harm only beyond her rating (rough above 0.8), growing fast past it: a little at 1, real at 1.3, deadly
          // by 1.6. One sea at a time (seaCd), so a long hull is not hurt more for meeting more crests at once.
          if (over > 0 && g.peak > 0.3 && this.seaCd <= 0) {
            this.seaCd = 1.2;
            const harm = Math.min(0.5, 0.065 * over ** 2.2 * (g.peak / 0.7) * BRK_SIDE[k]);
            this.deckWater = Math.min(1.25, this.deckWater + clamp(over * 2, 0, 1) * g.peak * 0.9);
            this._hit(st.hpMax * harm * st.waveDmgMult, k, 'break');
            if (k === 1 || k === 2) F.vr += (k === 1 ? -1 : 1) * clamp(over, 0, 1) * g.peak * 0.9 / (0.6 + this.mass * 0.2);
            this.lastWave = { where: ['bow', 'port', 'starboard', 'stern'][k] + ' (breaker)', over: E, dmg: this._lastDmg ?? 0 };
          }
        }
      }
    }
    // the bow slamming: the hull's forefoot coming down fast onto (or into) the water
    const rel = this.y - sp * F.hl - W.bow;
    const vRel = this._bowRel == null ? 0 : (rel - this._bowRel) / dt;
    this._bowRel = rel;
    if (vRel < -1.6 && rel < 0.25 && this.slamCd <= 0) {
      this.slamCd = 0.45;
      const power = clamp(-vRel * 0.8 + Math.abs(this.speed) * 0.12, 1.2, 8) * clamp(0.7 + this.B * 0.06, 0.7, 1.3);
      const bx = this.x + fx * F.hl * 0.9, bz = this.z + fz * F.hl * 0.9;
      for (const sg of _SIDES) this.fx.sprayDir(bx + px * sg * F.hb * 0.55, W.bow + 0.1, bz + pz * sg * F.hb * 0.55, px * sg * 0.95 + fx * 0.15, pz * sg * 0.95 + fz * 0.15, Math.round(5 + power * 3), power * 0.65, 0.55);
      for (let i = 0; i < 3; i++) this.fx.foamAt(bx + rand(-1, 1) * F.hb, bz + rand(-1, 1) * F.hb, rand(0.6, 1.2) * (0.6 + power * 0.12), 2);
      audio.play(power > 3.5 ? 'thud' : 'spray', { volume: clamp(0.15 + power * 0.09, 0.15, 0.85), pitch: rand(0.85, 1.1) * (power > 3.5 ? 0.9 : 1) });
      if (power > 3) this.shake = Math.max(this.shake ?? 0, clamp((power - 3) * 0.12, 0, 0.6));
    }
    // green water pours off over the rails and out of the freeing ports
    if (this.deckWater > 0.12) {
      this._spillT = (this._spillT ?? 0) - dt;
      if (this._spillT <= 0) {
        this._spillT = 0.05;
        const sg = (F.roll > 0 ? -1 : 1) * (Math.random() < 0.75 ? 1 : -1), q = rand(-0.4, 0.4) * this.L, dy = this.y + this.deck.y;
        const half = this.deck.halfWidth(clamp(q, this.deck.zMin, this.deck.zMax));
        const x = this.x + fx * q + px * sg * half, z = this.z + fz * q + pz * sg * half;
        this.fx.sprayDir(x, dy, z, px * sg, pz * sg, Math.ceil(this.deckWater * 3), 1.1, 0.35);
      }
    }
  }
  // One sea coming aboard, at the bow (k 0) or over the port (1) or starboard (2) rail: the spray, the foam, the sound.
  _shipSea(k, fx, fz, px, pz, W) {
    const F = this.float, big = clamp(this.sea.amp / Math.max(0.3, this.stats.ship.free), 0.4, 3);
    const n = Math.round(10 + big * 8), pow = 1.6 + big * 1.2;
    if (k === 0) {
      const bx = this.x + fx * F.hl, bz = this.z + fz * F.hl;
      this.fx.sprayDir(bx, W.bow + 0.3, bz, -fx * 0.8, -fz * 0.8, n, pow, 0.8);
      for (let i = 0; i < 4; i++) this.fx.foamAt(bx + rand(-1, 1) * F.hb, bz + rand(-1, 1) * F.hb, rand(0.8, 1.6) * (0.7 + big * 0.2), 2.2);
    } else {
      const sg = k === 1 ? 1 : -1, q = rand(-0.25, 0.25) * this.L;
      const x = this.x + fx * q + px * sg * F.hb, z = this.z + fz * q + pz * sg * F.hb;
      this.fx.sprayDir(x, (k === 1 ? W.port : W.stbd) + 0.3, z, -px * sg, -pz * sg, n, pow, 0.9);
      for (let i = 0; i < 4; i++) this.fx.foamAt(x + fx * rand(-1.5, 1.5), z + fz * rand(-1.5, 1.5), rand(0.8, 1.5) * (0.7 + big * 0.2), 2.2);
    }
    audio.play('bigsplash', { volume: clamp(0.3 + big * 0.25, 0.3, 1), pitch: rand(0.8, 1.0) });
    if (big > 1) audio.play('thud', { volume: clamp(big * 0.3, 0.2, 0.9), pitch: rand(0.75, 0.9) });
  }
  // A breaking crest against her: white water bursting up at that side, more the harder it was.
  _breakOn(k, E, fx, fz, px, pz, W) {
    if (E < 0.25) return;
    const F = this.float, n = Math.round(4 + E * 14), pow = 1.2 + E * 2.2;
    let x = this.x, z = this.z, dx = 0, dz = 0, y = W.mid;
    if (k === 0) { x += fx * F.hl; z += fz * F.hl; dx = -fx; dz = -fz; y = W.bow; }
    else if (k === 3) { x -= fx * F.hl; z -= fz * F.hl; dx = fx; dz = fz; y = W.stern; }
    else { const sg = k === 1 ? 1 : -1, q = rand(-0.25, 0.25) * this.L; x += fx * q + px * sg * F.hb; z += fz * q + pz * sg * F.hb; dx = -px * sg; dz = -pz * sg; y = k === 1 ? W.port : W.stbd; }
    this.fx.sprayDir(x, y + 0.2, z, dx * 0.7, dz * 0.7, n, pow, 0.9);
    for (let i = 0; i < 3; i++) this.fx.foamAt(x + rand(-1.2, 1.2), z + rand(-1.2, 1.2), rand(0.7, 1.3) * (0.6 + E * 0.4), 2.2);
    audio.play(E > 0.7 ? 'bigsplash' : 'spray', { volume: clamp(0.2 + E * 0.4, 0.2, 1), pitch: rand(0.85, 1.05) });
  }
  _hit(dmg, k, src) {
    this._lastDmg = dmg;
    if (dmg < 0.05) return;
    this.damage(dmg, 'wave');
    this.shake = Math.max(this.shake ?? 0, clamp(0.3 + dmg / this.stats.hpMax * 6, 0.3, 1.2));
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
const _over = [0, 0, 0], _brk = [0, 0, 0, 0], _SIDES = [1, -1];
const BRK_SIDE = [1, 1.25, 1.25, 0.8];   // a breaker on the bow, port, starboard, stern: a beam sea is the worst of it

// Green water on deck: a sheet over the deck's own outline that fills as seas come aboard, runs to the low side
// as she rolls and pitches, and drains away. Lives in the boat model, so it heels with her.
function deckWater(deck) {
  const N = 14, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const v = i / N, z = lerp(deck.zMin, deck.zMax, v), hw = Math.max(0.05, deck.halfWidth(z) - 0.1);
    pos.push(-hw, deck.y + 0.05, z, hw, deck.y + 0.05, z); uv.push(-1, v, 1, v);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    uniforms: { uAmt: { value: 0 }, uTime: { value: 0 }, uTilt: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color(0x2a8aa8) } },
    vertexShader: `varying vec2 vUv; varying vec2 vP;
      void main() { vUv = uv; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uAmt; uniform float uTime; uniform vec2 uTilt; uniform vec3 uCol;
      varying vec2 vUv; varying vec2 vP;
      float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        // deepest on the low side: roll > 0 lifts port (+x), pitch > 0 puts the bow down
        float low = -vUv.x * sin(uTilt.x) * 3.0 + (vUv.y - 0.5) * sin(uTilt.y) * 4.0;
        vec2 flow = vec2(-sin(uTilt.x), sin(uTilt.y)) * 1.6;
        float nn = n(vP * 2.1 - flow * uTime + vec2(uTime * 0.7, -uTime * 0.5)) * 0.6 + n(vP * 5.3 - flow * uTime * 1.7 + 3.1) * 0.4;
        float d = uAmt * 1.35 - 0.4 + low * 0.55 + (nn - 0.5) * 0.45;
        float a = smoothstep(0.0, 0.3, d);
        if (a < 0.02) discard;
        float foam = smoothstep(0.52, 0.8, nn) * (0.45 + 0.55 * (1.0 - smoothstep(0.0, 0.5, d))) + 0.1;
        gl_FragColor = vec4(mix(uCol, vec3(0.9, 0.96, 1.0) * max(length(uCol) * 1.4, 0.35), clamp(foam, 0.0, 1.0)), a * 0.8);
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 3; mesh.visible = false; mesh.name = 'deckWater';
  return mesh;
}
