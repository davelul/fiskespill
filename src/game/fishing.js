// Rod fishing: cast -> wait -> bite -> hook -> reel minigame -> land.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { bendRod, buildLandingNet } from '../models/boatparts.js';
import { MAT } from '../render/materials.js';
import { buildFish, buildFishShadow, fishLength, animateFish } from '../models/fishmodel.js';
import { G, rollSpecies, rollWeight, addCatch, fishLevel, sizeClass, activeRig, streakMult } from './state.js';
import { UPGRADE_BY_ID } from '../data/upgrades.js';
import { HARBOUR_R } from '../data/zones.js';
import { SHIP_BY_ID } from '../data/ships.js';
// Trolling (phase E, the Saltwind Cutter's way of fishing): from the Cutter up you can cast and keep sailing.
// The lure then trails astern, fast fish come for it, and the boat throws off its throttle when one strikes.
export const TROLL_TIER = 3, TROLL_MAX = 7.5, ICE_TIER = 7, ICE_TOP = 0.3;
export const canTroll = () => (SHIP_BY_ID[G.s.ship]?.tier ?? 1) >= TROLL_TIER;
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, rand, hashStr, angDiff, damp } from '../util.js';

// Trolling still attracts fast species. Hooked fish fight according to rarity.
const BEHAVIOR = { slim: 'darter', eel: 'erratic', serpent: 'erratic', flat: 'sinker', ray: 'sinker', puffer: 'floater', jelly: 'floater', horse: 'floater', shark: 'tank', bill: 'darter', deep: 'calm', angler: 'sinker', squid: 'erratic', octo: 'tank', levi: 'tank', kraken: 'tank' };
export function behaviorOf(sp) {
  return BEHAVIOR[sp.shape] ?? ['calm', 'darter', 'sinker', 'floater', 'erratic'][hashStr(sp.id) % 5];
}

// How far past the rod a fish may be (fishLevel - rod power). Up to EASY it fights fair; up to REACH it
// is hard work. Far beyond REACH the rod cannot land it at all.
// REACH 2.05 (phase E, Petter 11 Dec): every fish in a sea can be landed with the best rod that sea's own boat can get;
// its mythic (gap 2.0) is a hard fight, never impossible.
export const ROD_EASY = 0.8, ROD_REACH = 2.05;
// The cheapest rod that can land this species.
export const rodNeeded = (sp) => UPGRADE_BY_ID.rod.tiers.find((t) => t.power >= fishLevel(sp) - ROD_REACH) ?? null;

// Common through Mythic. Move weights, time between attacks and burst speed
// are shared across species. Anatomy only limits which fish can jump.
const FIGHTS = [
  { rest: 45, side: 26, run: 16, dig:  8, jump:  5, recovery: 2.10, speed: 4.7, reserve: 0.92 },
  { rest: 32, side: 34, run: 18, dig: 10, jump:  6, recovery: 1.85, speed: 5.5, reserve: 1.05 },
  { rest: 20, side: 40, run: 23, dig:  9, jump:  8, recovery: 1.50, speed: 6.4, reserve: 1.38 },
  { rest: 13, side: 35, run: 29, dig: 11, jump: 12, recovery: 1.25, speed: 7.0, reserve: 1.90 },
  { rest:  7, side: 41, run: 30, dig:  9, jump: 13, recovery: 1.05, speed: 7.6, reserve: 3.30 },
  { rest:  3, side: 43, run: 32, dig:  8, jump: 14, recovery: 0.90, speed: 8.3, reserve: 10.70 },
];
const JUMPERS = new Set(['fish', 'slim', 'bill', 'deep', 'shark']);
const RARITY_COL = [0xd8dde2, 0x7be07b, 0x5ab4ff, 0xc77dff, 0xffb84a, 0xff5a8a];
// A fight where you keep control pays more: S-Rank +35%, A-Rank +20%.
export const CLEAN_BONUS = 1.2;
export const SRANK_BONUS = 1.35;
const BASE_ROD_X = Math.PI / 2 - 0.5;
const FIGHT_SHADOW = new THREE.MeshBasicMaterial({ color: 0x032333, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide });
const GAFF_ZONE_MAT = new THREE.MeshBasicMaterial({ color: 0xffcf5c, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const GAFF_STRIKE_MAT = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const LINE_PTS = 14;
const SLACK_LIMIT = 2.4; // seconds without control, excluding deliberate releases

// Ray from the angler to the outside of the hull, padded for the fish.
// Work in the boat's horizontal frame so bow, stern and both rails count.
function hullReach(rig, from, sx, sz, padding, normal) {
  if (!rig.group) return 0; // shore
  const dx = from.x - rig.group.position.x, dz = from.z - rig.group.position.z;
  const sin = Math.sin(rig.heading), cos = Math.cos(rig.heading);
  const across = sx * cos - sz * sin, along = sx * sin + sz * cos;
  const side = rig.B / 2 + padding - Math.sign(across) * (dx * cos - dz * sin);
  const end = rig.L / 2 + padding - Math.sign(along) * (dx * sin + dz * cos);
  const toSide = side / Math.abs(across), toEnd = end / Math.abs(along);
  if (normal) {
    if (toSide < toEnd) normal.set(cos, 0, -sin).multiplyScalar(Math.sign(across));
    else normal.set(sin, 0, cos).multiplyScalar(Math.sign(along));
  }
  return Math.min(toSide, toEnd);
}
const _red = new THREE.Color(0xff3a2a), _gold = new THREE.Color(0xffdc70), _lc = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _hullNormal = new THREE.Vector3();
const _hand = new THREE.Quaternion(), _leanAxis = new THREE.Vector3();

export class Fishing {
  constructor(game) {
    this.g = game;
    this.state = 'idle';
    this.t = 0;
    this.power = 0;
    this.aim = new THREE.Vector3();
    this.bob = { x: 0, y: 0, z: 0, dip: 0, vx: 0, vz: 0 };
    this.mg = null; // reel minigame state (read by the UI)
    this.hook = null; // { sp, kg }
    this.perfectCast = false;
    this.targetedShadow = false;
    this.mythicSpot = null;

    this.bobber = new THREE.Group();
    this.bobber.visible = false;
    game.scene.add(this.bobber);
    this._bobTier = -1;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINE_PTS * 3), 3));
    this.lineMat = new THREE.LineBasicMaterial({ color: 0xe8e2cf, toneMapped: false });
    this.line = new THREE.Line(lg, this.lineMat);
    this.line.frustumCulled = false; this.line.visible = false;
    game.scene.add(this.line);
    this.landed = null; // fish model flying into the boat
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 36).rotateX(-Math.PI / 2), MAT.foam);
    this.marker.visible = false; this.marker.renderOrder = 3;
    game.scene.add(this.marker);
    // Target band for the landing net.
    this.gaffRing = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.94, 40).rotateX(-Math.PI / 2), GAFF_ZONE_MAT);
    this.gaffRing.visible = false; this.gaffRing.renderOrder = 3;
    game.scene.add(this.gaffRing);
    this._rodFlex = 0;
    this._rodLean = 0;
  }

  get focused() { return ['waiting', 'bite', 'reel', 'gaff', 'landing', 'show'].includes(this.state); }
  get active() { return this.state !== 'idle'; }
  get busy() { return this.state !== 'idle' && this.state !== 'ready'; }

  _makeBobber() {
    this.lineMat.color.setHex(UPGRADE_BY_ID.line.tiers[G.s.up.line].col);
    const tier = G.s.up.lure;
    if (tier === this._bobTier) return;
    this._bobTier = tier;
    while (this.bobber.children.length) disposeObject(this.bobber.children[0]);
    const col = UPGRADE_BY_ID.lure.tiers[tier].col;
    const b = new Builder();
    b.sphere(0, 0.05, 0, 0.16, 0xf5f5f0, 6, 0.16, 0.16, { botColor: 0xd9402e });
    b.cyl(0, 0.2, 0, 0.03, 0.03, 0.22, 0x2a2a2e, 4);
    b.layer(tier >= 4 ? 'glow' : 'main').sphere(0, 0.46, 0, 0.07, col, 5).layer('main');
    this.bobber.add(b.build());
  }

  // Player pressed "fish" while not fishing.
  begin() {
    const ship = this.g.rig;
    if (this.state !== 'idle') return;
    if (Math.abs(ship.speed) > 2.2 && !this.g.nets?.out) { bus.emit('hint', 'Slow the boat down to fish.'); return; }
    this._makeBobber();
    this.state = 'ready';
    ship.handRod.visible = true;
    ship.model.parts.rodRest.visible = false;
    if (ship.pl.mode === 'helm') {
      const rp = ship.lay.rodPos;
      ship.walkTo(rp.x, rp.z, () => { ship.pl.face = rp.side > 0 ? Math.PI / 2 : -Math.PI / 2; });
    }
    audio.play('equip');
    bus.emit('fishState', this.state);
  }

  // Stop fishing entirely and stow the rod.
  stop(silent = false, force = false) {
    const ship = this.g.rig;
    if (!force && (this.state === 'reel' || this.state === 'landing' || this.state === 'gaff' || this.state === 'show')) return;
    this._cleanup();
    this.state = 'idle';
    this.bobber.visible = false; this.line.visible = false; this.marker.visible = false;
    ship.handRod.visible = false;
    ship.model.parts.rodRest.visible = true;
    ship.pl.poseOverride = null;
    if (ship.pl.mode === 'busy') ship.pl.mode = 'walk';
    if (this.shadow) { this.shadow.target = null; this.shadow = null; }
    this.mg = null; this.hook = null; this.perfectCast = false; this.targetedShadow = false; this.mythicSpot = null;
    if (!silent) audio.play('close');
    bus.emit('fishState', this.state);
  }

  _resetRodPose() {
    this._rodFlex = 0;
    this._rodLean = 0;
    const hr = this.g.rig?.handRod;
    if (hr) { hr.rotation.set(BASE_ROD_X, 0, 0); bendRod(hr, 0); }
  }

  _cleanup() {
    this.troll = false; this.trollSide = null; this.iceHole = null;
    if (this.holeMesh) this.holeMesh.visible = false;
    if (this.landed) { disposeObject(this.landed.model); this.landed = null; }
    this.gaff = null;
    if (this.net) this.net.group.visible = false;
    if (this.show) { disposeObject(this.show.model); this.show = null; this.g.hud.clearCatchLabel(); }
    if (this.swimmer) { disposeObject(this.swimmer); this.swimmer = null; }
    this._dropFightShadow();
    this.marker.visible = false;
    this.marker.material = MAT.foam;
    this.gaffRing.visible = false;
    this._resetRodPose();
  }

  _reelIn(msg, sound) {
    this._cleanup();
    if (this.shadow) { this.shadow.target = null; this.shadow.sp0 = 4; this.shadow = null; }
    this.bobber.visible = false; this.line.visible = false;
    this.state = 'ready';
    this.mg = null; this.hook = null; this.perfectCast = false; this.targetedShadow = false; this.mythicSpot = null;
    this.g.rig.pl.mode = 'walk'; this.g.rig.pl.poseOverride = null;
    if (msg) bus.emit('hint', msg);
    if (sound) audio.play(sound);
    bus.emit('fishState', this.state);
  }

  // Called every frame with the action button state.
  update(dt, input) {
    const g = this.g, ship = g.rig, sea = g.sea, st = ship.stats;
    this.t += dt;
    const pl = ship.pl;
    switch (this.state) {
      case 'idle': return;
      case 'ready': {
        // show where the cast would land
        const from = ship.playerWorld(_a, 0);
        _t.copy(input.aim).sub(from); _t.y = 0;
        const raw = _t.length(), d = clamp(raw, 3, st.cast);
        if (raw > 1e-4) _t.divideScalar(raw);
        else _t.set(Math.sin(ship.heading + pl.face), 0, Math.cos(ship.heading + pl.face));
        this.marker.visible = pl.mode !== 'auto';
        this.marker.position.set(from.x + _t.x * d, sea.height(from.x + _t.x * d, from.z + _t.z * d) + 0.1, from.z + _t.z * d);
        this.marker.scale.setScalar(0.8 + Math.sin(this.t * 5) * 0.08);
        if (pl.mode === 'auto') break;
        if (Math.abs(ship.speed) > (canTroll() && !g.ashore ? TROLL_MAX : this.g.nets?.out ? 4.5 : 3)) { this.stop(); bus.emit('hint', canTroll() ? 'Too fast even to troll. Ease off a little.' : 'Too fast to fish.'); break; }
        if (input.actionDown) {
          this.state = 'aim'; this.power = 0; this.t = 0;
          pl.mode = 'busy'; pl.poseOverride = 'cast';
          ship.player.castPower = 0;
        }
        break;
      }
      case 'aim': {
        const from = ship.playerWorld(_a, 0);
        _t.copy(input.aim).sub(from); _t.y = 0;
        const raw = _t.length(), want = clamp(raw, 3, st.cast);
        if (raw > 1e-4) _t.divideScalar(raw);
        else _t.set(Math.sin(ship.heading + pl.face), 0, Math.cos(ship.heading + pl.face));
        pl.face = Math.atan2(_t.x, _t.z) - ship.heading;
        this.power = Math.min(1, this.power + dt * 1.25);
        ship.player.castPower = this.power;
        const d = Math.min(want, lerp(3, st.cast, this.power));
        this.marker.position.set(from.x + _t.x * d, sea.height(from.x + _t.x * d, from.z + _t.z * d) + 0.1, from.z + _t.z * d);
        this.marker.scale.setScalar(0.7 + this.power * 0.5);
        if (!input.action) {
          // release -> cast
          const tx = from.x + _t.x * d, tz = from.z + _t.z * d;
          // from the quay the only question is whether it lands in the water
          // ice fishing (phase E, the Frostbreaker): cast onto a floe or pack ice and the auger cuts you a hole
          const hit = g.ashore ? null : g.world.collide(tx, tz, 0.4);
          this.iceHole = null;
          if (hit?.c?.ice && (SHIP_BY_ID[G.s.ship]?.tier ?? 1) >= ICE_TIER) this._cutHole(tx, tz);
          else if (g.ashore ? g.town.isLand(tx, tz) : hit) { this._reelIn(g.ashore ? 'Cast into the water.' : 'You can\'t cast onto that.', 'error'); break; }
          this.state = 'flying'; this.t = 0;
          ship.rodTipWorld(_b);
          this.fly = { x0: _b.x, y0: _b.y, z0: _b.z, x1: tx, z1: tz, dur: 0.35 + d * 0.035 };
          this.bobber.visible = true; this.line.visible = true; this.marker.visible = false;
          pl.poseOverride = 'flick';
          audio.play('cast');
        }
        break;
      }
      case 'flying': {
        if (this.t >= 0.17) pl.poseOverride = 'fish';
        const f = this.fly, k = Math.min(1, this.t / f.dur);
        this.bob.x = lerp(f.x0, f.x1, k); this.bob.z = lerp(f.z0, f.z1, k);
        this.bob.y = lerp(f.y0, sea.height(f.x1, f.z1), k) + Math.sin(k * Math.PI) * (2 + f.dur * 3);
        if (k >= 1) {
          this.state = 'waiting'; this.t = 0;
          g.fx.splash(this.bob.x, sea.height(this.bob.x, this.bob.z) + 0.1, this.bob.z, 6, 1.6);
          audio.play('plop');
          this.spot = g.world.hotspotAt(this.bob.x, this.bob.z);
          this.mythicSpot = g.world.mythicSpotAt(this.bob.x, this.bob.z);
          const rig = activeRig();
          const lowLight = g.weather.night > 0.45 || g.world.info.zone.id >= 7;
          const night = g.weather.night > 0.6 ? st.nightBonus : 1;
          const rigBite = rig.bite * (lowLight ? rig.nightMult : 1);
          // after Full Nets (quest 50) the fish are back in the harbour: the whole of the first zone bites there
          this.harbour = Math.hypot(this.bob.x, this.bob.z) < HARBOUR_R && !G.s.done.q50;

          // Pick the best visible shadow near the cast (prioritizing rarer shadows within 11m so you can target rare fish!)
          let picked = null, bestScore = -1;
          for (const s of g.world.shadows) {
            if (s.target) continue;
            const sd = Math.hypot(s.x - this.bob.x, s.z - this.bob.z);
            if (sd > 35) continue;
            const score = (sd <= 11 ? 100 + s.sp.rarity * 25 : 0) - sd;
            if (score > bestScore) { bestScore = score; picked = s; }
          }
          this.shadow = picked;
          const shDist = picked ? Math.hypot(picked.x - this.bob.x, picked.z - this.bob.z) : 999;
          this.targetedShadow = !this.harbour && !!picked && shDist <= 11;
          if (this.shadow) this.shadow.target = { x: this.bob.x, z: this.bob.z };

          // Perfect Cast: landed dead-center in a hotspot, inside a Mythic vortex, or right onto a visible fish shadow!
          const spotBullseye = this.spot && Math.hypot(this.spot.x - this.bob.x, this.spot.z - this.bob.z) < this.spot.r * 0.68;
          this.perfectCast = !!(this.mythicSpot || spotBullseye || (this.targetedShadow && shDist <= 5.2));
          if (this.perfectCast) {
            audio.play('qte_ok', { volume: 0.42, pitch: 1.25 });
            g.fx.spark(this.bob.x, sea.height(this.bob.x, this.bob.z) + 0.25, this.bob.z, this.mythicSpot ? 0xff4f7b : 0xffcf5c, 5, 2.0);
          }

          const mult = st.bite * rigBite * (this.mythicSpot ? 2.6 : this.spot ? 2.4 : 1) * (this.perfectCast ? 1.38 : 1) * night * (g.weather.p.rain > 0.3 ? 1.15 : 1) / (this.harbour ? 1.35 : 1);
          this.wait = rand(4.5, 10.5) / mult;
          if (this.iceHole) this.wait *= 1.3;
          this.nibbles = Math.random() < 0.55 ? (Math.random() < 0.3 ? 2 : 1) : 0;
          this.nibT = this.wait * rand(0.35, 0.6);
          this.approach = 0;
          bus.emit('fishState', this.state);
        }
        break;
      }
      case 'waiting': {
        this._floatBob(dt);
        const from = ship.playerWorld(_a, 0);
        // trolling: under way, the lure swings in astern and fish strike sooner the faster you go (up to a point)
        const spd = Math.abs(ship.speed);
        if (canTroll() && !g.ashore && spd > 1.4) {
          if (spd > TROLL_MAX + 0.5) { this._reelIn('Too fast even to troll. Reeling in.', 'reel'); break; }
          if (!this.troll) { this.troll = true; if (!G.s.flags.tTroll) { G.s.flags.tTroll = true; bus.emit('hint', 'Trolling! Keep sailing at a steady clip: fast fish chase a moving lure. The engine cuts when one strikes.'); } }
          const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading), back = ship.L / 2 + 16, side = (this.trollSide ??= Math.random() < 0.5 ? -1 : 1) * 3;
          const tx = ship.x - fx * back + fz * side, tz = ship.z - fz * back - fx * side, k = 1 - Math.exp(-dt * 1.6);
          this.bob.x += (tx - this.bob.x) * k; this.bob.z += (tz - this.bob.z) * k;
          this.t += dt * clamp(spd / 3, 0.4, 1.4);
          if (Math.random() < dt * 3) g.fx.ringAt(this.bob.x, this.bob.z, 0.5, 0.5, 0.08);
        } else if (Math.hypot(this.bob.x - from.x, this.bob.z - from.z) > st.cast * 1.7 + 4) { this._reelIn('The line pulled tight — reeling in.', 'reel'); break; }
        if (input.actionDown && this.t > 0.4) { // reel in early
          if (this.bob.dip > 0.025) bus.emit('hint', 'Too early! It was only a nibble.');
          this._reelIn(null, 'reel');
          break;
        }
        if (this.nibbles > 0 && this.t > this.nibT) {
          this.nibbles--; this.nibT = this.t + rand(0.8, 1.6);
          this.bob.dip = 0.09; audio.play('nibble');
          g.fx.ringAt(this.bob.x, this.bob.z, 0.8, 0.7, 0.16);
        }
        // Unlike a nibble, a real take starts with a short trail closing on the float.
        if (!this.iceHole && this.approach < 3 && this.wait - this.t < 0.6 - this.approach * 0.18) {
          const a = Math.atan2(this.bob.x - from.x, this.bob.z - from.z) + 0.6;
          const d = 1.45 - this.approach * 0.5;
          g.fx.ringAt(this.bob.x + Math.sin(a) * d, this.bob.z + Math.cos(a) * d, 0.5, 0.5, 0.14);
          this.approach++;
        }
        if (this.t >= this.wait) {
          const rig = activeRig();
          const lowLight = g.weather.night > 0.45 || g.world.info.zone.id >= 7;
          let sp = null;
          // 1) Cast inside a Mythic sighting -> hook that zone's Mythic!
          if (this.mythicSpot && this.mythicSpot.sp) {
            sp = this.mythicSpot.sp;
          } else if (this.targetedShadow && this.shadow && !this.shadow.dead && !this.harbour) {
            // 2) What you see is what you hook: casting onto a visible fish shadow hooks that exact fish!
            sp = this.shadow.sp;
          } else {
            const extraLuck = rig.luck * (lowLight ? rig.nightMult : 1) + (this.iceHole ? 0.7 : 0) + (this.perfectCast ? 0.25 : 0) + (this.spot ? (this.spot.gold ? 1.4 : 0.5) : 0);
            const roll = () => rollSpecies({ zone: g.world.info.zone.id, method: 'rod', harbour: G.s.done.q50 ? null : this.harbour, hour: G.s.time, weather: g.weather.type, luck: st.luck + extraLuck + (this.troll ? 0.15 : 0), want: g.quests?.wantedFish });
            sp = roll();
            // a trolled lure is chased by the runners: tunas, mackerel, billfish
            for (let i = 0; this.troll && sp && i < 3 && behaviorOf(sp) !== 'darter'; i++) sp = roll() ?? sp;
          }
          if (!sp) { this.wait = this.t + 4; this.approach = 0; break; }
          const wBoost = rig.weightBoost + (this.iceHole ? 0.22 : 0) + (this.perfectCast ? 0.18 : 0) + Math.min(0.15, (G.s.streak ?? 0) * 0.03);
          this.hook = { sp, kg: rollWeight(sp, Math.random, wBoost), perfect: this.perfectCast, fromMythic: !!(this.mythicSpot && sp === this.mythicSpot.sp) };
          this.state = 'bite'; this.t = 0;
          if (this.troll) { ship.lever = 0; ship.throttle = 0; }
          this.window = Math.max(0.45, st.hookWindow * (1 - sp.rarity * 0.05) + (this.perfectCast ? 0.12 : 0));
          this.bob.dip = 0.6;
          this._floatBob(0);
          g.fx.splash(this.bob.x, sea.height(this.bob.x, this.bob.z), this.bob.z, 8, 2.2);
          audio.play('bite');
          bus.emit('bite', this.bobber.position);
        }
        break;
      }
      case 'bite': {
        this._floatBob(dt);
        this.bob.dip = 0.55 + Math.sin(this.t * 40) * 0.08;
        if (input.actionDown) { this._startReel(); break; }
        if (this.t > this.window) {
          G.s.seen[this.hook.sp.id] = true;
          G.s.streak = 0;
          this._reelIn('Too slow — it stole your bait!', 'escape');
        }
        break;
      }
      case 'reel': this._reel(dt, input); break;
      case 'landing': {
        const k = Math.min(1, this.t / 0.75);
        const f = this.landed;
        const to = ship.playerWorld(_a, 1.0);
        f.model.position.set(lerp(f.x0, to.x, k), lerp(f.y0, to.y, k) + Math.sin(k * Math.PI) * 2.2, lerp(f.z0, to.z, k));
        if (f.netRadius) {
          // Lift the catch in the mesh before tipping it into the trophy pose.
          this._positionNet(f.model.position, f.netRadius, -0.07 + 0.27 * Math.sin(k * Math.PI) - 0.8 * k ** 4);
          f.model.rotation.z = 1.34 * (1 - k);
        } else {
          f.model.rotation.x = -1.2 + k * 2; f.model.rotation.y += dt * 6;
        }
        animateFish(f.model, this.t * 3, 1);
        this.bob.x = f.model.position.x; this.bob.y = f.model.position.y; this.bob.z = f.model.position.z;
        if (k >= 1) {
          this.bobber.visible = false; this.line.visible = false;
          G.s.streak = (G.s.streak ?? 0) + 1;
          const gradeMult = this.hook.gradeMult ?? (this.hook.clean ? CLEAN_BONUS : 1);
          const valMult = streakMult(G.s.streak) * gradeMult;
          const res = addCatch(this.hook.sp, this.hook.kg, { basket: this.g.ashore, valMult, grade: this.hook.grade });
          if (this.spot) g.world.useHotspot(this.spot);
          if (this.hook.fromMythic) g.world.useMythicSpot();
          bus.emit('catch', { sp: this.hook.sp, kg: this.hook.kg, ...res, method: 'rod', perfect: this.hook.perfect, clean: this.hook.clean, grade: this.hook.grade, streak: G.s.streak, shown: true });
          if (this.harbour && G.s.boat && !G.s.flags.tHarbourFish) { G.s.flags.tHarbourFish = true; bus.emit('hint', 'Harbour fish run small and fetch half price. The real fish are out past the pier head.'); }
          if (f.netRadius) this.net.group.visible = false;
          this._startShow(res);
        }
        break;
      }
      case 'gaff': this._gaff(dt, input); break;
      case 'show': this._show(dt, input); break;
    }
    this._drawLine();
  }

  _cutHole(x, z) {
    const g = this.g;
    this.iceHole = { x, z };
    if (!this.holeMesh) {
      this.holeMesh = new THREE.Mesh(new THREE.CircleGeometry(0.75, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b2a3e }));
      const rim = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xbfe6f5 }));
      rim.position.y = -0.005; this.holeMesh.add(rim); g.scene.add(this.holeMesh);
    }
    this.holeMesh.visible = true; this.holeMesh.position.set(x, ICE_TOP + 0.02, z);
    g.fx.splash(x, ICE_TOP, z, 8, 1.6, 0xeaf6ff, 0.2);
    if (!G.s.flags.tIceHole) { G.s.flags.tIceHole = true; bus.emit('hint', 'The auger bites through: an ice hole! Fish under the ice bite slowly but run big and rare.'); }
  }

  _floatBob(dt) {
    const sea = this.g.sea, b = this.bob;
    b.dip = Math.max(0, b.dip - dt * 0.7);
    if (this.iceHole) { b.x = this.iceHole.x; b.z = this.iceHole.z; b.y = ICE_TOP - 0.05 - b.dip * 0.4; return; }
    b.y = sea.height(b.x, b.z) - b.dip;
  }

  _shake(amt) {
    if (G.s.settings.shake) this.g.gfx.addShake(amt);
  }

  // ---- the fight ------------------------------------------------------------------
  // In-world skill fight with 3 difficulty tiers:
  //   Tier 0 (Harbour / Zone 1 starter fish): simple rest + mild run, teaches Golden Sweet Spot smoothly.
  //   Tier 1 (Mid-game fish): adds active A/D Counters, Jump Splash Counters, and Rhythmic Bottom Pumping.
  //   Tier 2 (Epic+, Trophy, >= 15 kg): full repertoire, Frenzy surge, and landing net.
  _startReel() {
    const g = this.g, st = g.rig.stats, { sp, kg } = this.hook;
    const lvl = fishLevel(sp), gap = lvl - st.rodPower;
    const sc = sizeClass(sp, kg);
    const ratio = kg / st.lineKg;
    const rodTier = st.rodTier ?? G.s.up.rod ?? 0;
    const lineTier = st.lineTier ?? G.s.up.line ?? 0;
    const rig = activeRig();
    const lowLight = g.weather.night > 0.45 || g.world.info.zone.id >= 7;
    const glowActive = rig.id === 'glow' && lowLight;
    const tooStrong = gap > ROD_REACH;
    const hardWall = gap > ROD_REACH + 1.5 || ratio > 3.2;

    // Keep the harbour tutorial simple, except for rare late-game visitors.
    let fightTier = 1;
    if ((this.harbour && sp.rarity < 3) || (sp.zone === 1 && sp.rarity === 0 && kg < 5)) fightTier = 0;
    else if (sp.rarity >= 3 || kg >= 15 || (sc === 2 && kg >= 5) || (sp.zone >= 5 && sp.rarity >= 2)) fightTier = 2;

    const from = g.rig.playerWorld(_a, 0);
    const dx = this.bob.x - from.x, dz = this.bob.z - from.z;
    // A quick hook-set gives a brief advantage before the fish recovers.
    const quick = clamp(1 - this.t / Math.max(0.2, this.window), 0, 1);
    const perfectHook = quick >= 0.55;
    const sweetLo = clamp(0.54 - rodTier * 0.009, 0.42, 0.54);
    const sweetHi = clamp(0.80 + rodTier * 0.007, 0.80, 0.88);
    const baseGain = fightTier === 0
      ? 0.22 / (1 + lvl * 0.04)
      : 0.115 / (1 + lvl * 0.055 + sc * 0.18);

    // The same catch can prefer long runs, sideways dashes or diving.
    // Keep the preference for the whole encounter, including retries at the net.
    const style = Math.random();
    const large = kg >= 15 || (sc === 2 && kg >= 5);
    // Starter catches must still tire quickly before the final approach.
    const reserve = fightTier === 0 ? rand(0.35, 0.46) : FIGHTS[sp.rarity].reserve
      * (1 + 0.09 * sc + (large ? 0.22 : 0)) * rand(0.9, 1.12);

    // Mythics alternate two challenges at natural breaks in the fight.
    // Trigger them by fatigue, so good play advances the encounter.
    const mythic = sp.rarity === 5 && fightTier === 2;
    const chaseFirst = mythic && Math.random() < 0.5;
    const challenges = mythic ? [0.73, 0.54, 0.35, 0.18].map((at, i) => ({
      at, chase: (i % 2 === 0) === chaseFirst, turns: i < 2 ? 3 : 4,
    })) : [];

    this.mg = {
      sp, kg, lvl, gap, ratio, tooStrong, hardWall,
      need: tooStrong ? rodNeeded(sp) : null, sc, fightTier,
      rodTier, lineTier, rigId: rig.id, glowActive,
      sweetLo, sweetHi, inSweet: false, inRed: false,
      reserve, netRequired: large || sp.rarity >= 3,
      favorite: style < 0.4 ? 'side' : style < 0.76 ? 'run' : 'dig',
      challenges, turns: 0, chase: false, takeUp: 0,
      lastAttack: null, runPace: 0, runGrace: 0,
      progress: 0.08 + (perfectHook ? 0.14 : quick * 0.06),
      tension: perfectHook ? 0.48 : 0.24, maxTension: 0,
      overload: 0, maxOverload: 0,
      stress: 0, maxStress: 0, // synced mirror for compatibility
      stamina: perfectHook ? 0.82 : 1.0, exhausted: false,
      reeling: false, slack: 0, retreat: false,
      gain: fightTier === 0 ? baseGain : baseGain / Math.sqrt(reserve),
      mood: perfectHook ? 'stun' : 'rest',
      moodT: 0, moodDur: perfectHook ? 1.4 : (fightTier === 0 ? 1.8 : 1.15),
      next: null, tellT: 0, dir: 1,
      bracing: false, sideWork: 0, counters: 0,
      pumps: 0, digPumps: 0, lastPump: -10,
      splashWin: 0, splashCountered: false,
      perfectHook, sweetTime: 0, skillPts: perfectHook ? 1.4 : 0,
      gaffClean: false,
      rodPump: 0, rodKick: 0, straining: false,
      r0: Math.max(4, Math.hypot(dx, dz)), r: Math.max(4, Math.hypot(dx, dz)),
      bearing: Math.atan2(dx, dz), lateral: 0, surge: 0, beat: 0, sprayT: 0, kick: 0,
      heading: Math.atan2(-dx, -dz), jump: null, bowed: true, frenzy: 0, frenzied: false,
      time: 0, tick: 0, known: !!G.s.journal[sp.id],
    };
    // One model stays on the line, from the hook-set through the trophy pose.
    this.swimmer = buildFish(sp);
    this.swimmer.scale.setScalar(clamp(fishLength(sp, kg) * 1.2, 0.92, 3.2));
    this.swimmer.rotation.order = 'YXZ';
    this.swimmer.position.copy(this.bobber.position);
    g.scene.add(this.swimmer);
    this.state = 'reel'; this.t = 0;
    g.rig.pl.poseOverride = 'reel';
    audio.play('hook');
    if (perfectHook) {
      audio.play('qte_ok', { volume: 0.52, pitch: 1.2 });
      this._shake(0.14);
      g.fx.spark(this.bob.x, this.bob.y + 0.35, this.bob.z, 0xffcf5c, 9, 2.5);
    }
    this._fightShadow(sp);
    this._swim(0, this.mg);
    bus.emit('fishState', this.state);
    if (ratio > 3.2) bus.emit('hint', 'This one is far too heavy for your line!');
    else if (hardWall) bus.emit('hint', `Far too strong for your ${UPGRADE_BY_ID.rod.tiers[rodTier].name}.${this.mg.need ? ` Upgrade to ${this.mg.need.name} at the Tackle Shop.` : ''}`);
    else if (tooStrong) bus.emit('hint', `Tough fight for your ${UPGRADE_BY_ID.rod.tiers[rodTier].name} — wear it out with counters & Golden Sweet Spot!`);
  }

  // The silhouette stays on the water even during leaps and dives.
  _fightShadow(sp) {
    this._dropFightShadow();
    const m = buildFishShadow(sp);
    m.material = FIGHT_SHADOW;
    m.scale.copy(this.swimmer.scale);
    m.renderOrder = 1;
    this.g.scene.add(m);
    this.fightShadow = m;
  }
  _dropFightShadow() { if (this.fightShadow) { this.fightShadow.removeFromParent(); this.fightShadow = null; } }

  _pickMood(m) {
    // Exhausted fish can no longer launch attacks!
    if (m.exhausted || m.stamina <= 0.01) return 'rest';
    // Tier 0 starter / harbour fish: simple & relaxing (only rest + gentle run)
    if (m.fightTier === 0) return m.mood === 'run' ? 'rest' : (Math.random() < 0.25 ? 'run' : 'rest');

    const w = FIGHTS[m.sp.rarity];
    const canJump = JUMPERS.has(m.sp.shape) && (m.fightTier >= 2 || m.lvl >= 1.4);
    const opts = [['rest', w.rest], ['side', w.side], ['run', w.run], ['dig', w.dig]];
    if (canJump) opts.push(['jump', w.jump]);
    // Give the angler a clean opening to reel after a run.
    if (m.mood === 'run') return 'rest';
    for (const option of opts) {
      const move = option[0];
      if (move === m.favorite) option[1] *= 2.2;
      if (move === m.lastAttack) option[1] *= 0.25;
    }
    let tot = 0; for (const [, v] of opts) tot += v;
    let r = Math.random() * tot, pick = 'rest';
    for (const [k, v] of opts) { r -= v; if (r <= 0) { pick = k; break; } }
    return pick;
  }

  _setMood(m, mood) {
    if (mood !== 'jump' && m.jump) this._endJump(m, false);
    const rank = m.sp.rarity;
    const tired = m.stamina < 0.35;
    const atkMult = tired ? 0.68 : 1.0;
    const restMult = tired ? 1.35 : 1.0;
    if (mood !== 'rest') m.lastAttack = mood;
    m.mood = mood; m.moodT = 0;
    m.bracing = false; m.sideWork = 0;
    m.digPumps = 0;
    if (mood === 'rest') m.moodDur = FIGHTS[rank].recovery * rand(0.8, 1.2) * restMult;
    else if (mood === 'run') {
      // Start swimming and paying out line on the cue. Give the angler
      // time to release the reel before full drag engages.
      m.runGrace = (m.fightTier === 0 ? 0.55 : 0.38) + (m.glowActive ? 0.12 : 0);
      m.moodDur = (1.45 + rank * 0.17 + rand(0, 0.24)) * (tired ? 0.9 : 1);
      // Take the current line as the new bearing, including any side drift.
      const from = this.g.rig.playerWorld(_a, 0);
      const dx = this.bob.x - from.x, dz = this.bob.z - from.z;
      m.bearing = Math.atan2(dx, dz);
      m.r = Math.hypot(dx, dz);
      m.lateral = m.surge = 0;
    } else if (mood === 'side') {
      // Longer pulls for strong fish. Even a late response can turn one.
      m.sideDuration = 1.03 + 0.45 * m.stamina + 0.18 * rank;
      m.sideDuration *= 1 - 0.022 * m.rodTier - (m.glowActive ? 0.08 : 0);
      if (m.turns) m.sideDuration = rand(0.78, 1.14);
      m.moodDur = m.sideDuration + (m.turns ? 0.82 : 1.25);
    } else if (mood === 'rush') {
      m.takeUp = 0;
      m.rushStart = m.r;
      m.moodDur = 1.85;
    } else if (mood === 'dig') m.moodDur = rand(1.7, 2.6) * atkMult;
    else if (mood === 'jump') m.moodDur = 1.08;
    else m.moodDur = 1.2;

    if (mood === 'jump') this._startJump(m);
    if (mood === 'run' || mood === 'side' || mood === 'rush') {
      m.sprayT = m.kick = m.tick = 0;
      audio.play('spray', { volume: 0.38 + rank * 0.05, pitch: 1.15 - rank * 0.05 });
    }
  }

  _startJump(m) {
    m.jump = { h: clamp(1.2 + fishLength(m.sp, m.kg) * 0.6, 1.2, 3.2) };
    m.bowed = true;
    m.splashCountered = false;
    this.g.fx.splash(this.bob.x, this.bob.y + 0.3, this.bob.z, 14, 2.8);
    audio.play('splash');
  }

  _endJump(m, splashCounter = false) {
    if (!m.jump) return;
    m.jump = null;
    this.g.fx.splash(this.bob.x, this.g.sea.height(this.bob.x, this.bob.z) + 0.12, this.bob.z, splashCounter ? 22 : 16, splashCounter ? 3.6 : 3);
    audio.play(splashCounter || m.kg > 20 ? 'bigsplash' : 'splash');
    if (splashCounter) this._splashCounter(m, 0.11);
    else if (m.bowed) {
      m.splashWin = 0.24;
      m.progress += 0.045;
      m.tension = Math.max(0.15, m.tension - 0.12);
    }
  }

  _splashCounter(m, gain) {
    m.splashCountered = true;
    m.splashWin = 0;
    m.counters++;
    m.skillPts += 1.4;
    m.progress += gain;
    m.stamina = Math.max(0, m.stamina - 0.22 / m.reserve);
    m.tension = clamp(m.tension, 0.36, 0.66);
    m.rodPump = 0.55;
    this._shake(0.13);
    audio.play('qte_ok', { volume: 0.6, pitch: 1.25 });
    this.g.fx.spark(this.bob.x, this.bob.y + 0.4, this.bob.z, 0xffcf5c, 10, 2.6);
  }

  _updateRodFlex(dt, m, lean) {
    const hr = this.g.rig?.handRod;
    if (!hr) return;
    if (!m) { this._resetRodPose(); return; }
    m.rodPump = Math.max(0, m.rodPump - dt * 2.4);
    m.rodKick *= Math.exp(-dt * 7);
    const shudder = m.inRed ? Math.sin(m.time * 48) * (0.02 + m.overload * 0.05) : 0;
    const tug = m.runPace * (0.075 + Math.sin(m.moodT * 21) * 0.025);
    const targetFlex = m.tension * 0.52 - m.rodPump * 0.46 + shudder + tug;
    const targetLean = lean * 0.38 + m.rodKick;
    this._rodFlex = lerp(this._rodFlex, targetFlex, Math.min(1, dt * 14));
    this._rodLean = lerp(this._rodLean, targetLean, Math.min(1, dt * 12));
    bendRod(hr, clamp(this._rodFlex * 1.9, 0, 1));
    hr.rotation.set(BASE_ROD_X + this._rodFlex * 0.24, 0, 0);
    // A always leans left on screen, even with the angler facing the camera.
    if (Math.abs(this._rodLean) > 0.001) {
      const yaw = this.g.gfx.yaw;
      hr.parent.getWorldQuaternion(_hand).invert();
      _leanAxis.set(-Math.sin(yaw), 0, -Math.cos(yaw)).applyQuaternion(_hand);
      hr.rotateOnWorldAxis(_leanAxis, this._rodLean);
    }
  }

  _escapeSlack(m) {
    G.s.seen[m.sp.id] = true;
    G.s.streak = 0;
    this.g.fx.splash(this.bob.x, this.bob.y, this.bob.z, 10, 2.4);
    this._reelIn('The line went slack and the fish shook the hook!', 'escape');
  }

  _reel(dt, input) {
    const g = this.g, m = this.mg;
    m.time += dt; m.moodT += dt;
    const reel = !!input.action;
    const tap = !!input.actionDown;
    m.reeling = reel;

    // Post-splashdown grace window for Splash Counter
    if (m.splashWin > 0) {
      m.splashWin = Math.max(0, m.splashWin - dt);
      if (tap && !m.splashCountered && m.bowed) this._splashCounter(m, 0.095);
    }

    // A forced run reverses into a rush. Recover the slack or lose ground.
    if (m.chase && m.mood === 'run' && m.moodT >= m.moodDur) {
      m.chase = false;
      this._setMood(m, 'rush');
    } else if (m.mood === 'rush' && m.moodT >= m.moodDur) {
      const caughtUp = m.takeUp >= m.moodDur * 0.62;
      m.progress += caughtUp ? 0.12 : -0.12;
      if (caughtUp) {
        m.counters++;
        m.skillPts++;
        m.rodPump = 0.4;
        audio.play('qte_ok', { volume: 0.6, pitch: 1.3 });
      }
      this._setMood(m, caughtUp ? 'rest' : 'run');
      if (caughtUp) m.moodDur += 1.2;
    }

    // Give a big fish its final run between moves. Never overwrite a tell
    // the player is already responding to, or interrupt a splash counter.
    const canSurge = m.fightTier >= 2 && m.netRequired && !m.frenzied && m.stamina > 0.12
      && m.progress > 0.65 && !m.turns && !m.chase && !m.challenges.length;
    const opening = m.mood === 'rest' && (m.lastAttack === 'run' || m.lastAttack === 'rush' || m.sp.rarity === 5);
    if (canSurge && !m.next && !m.jump && !m.splashWin && m.mood !== 'run' &&
        (m.moodT >= m.moodDur || (m.mood === 'rest' && !opening))) {
      m.frenzied = true; m.frenzy = 3.8;
      this._setMood(m, 'run');
      g.fx.ringAt(this.bob.x, this.bob.z, 1.6, 0.7, 0.4);
      audio.play('bigsplash');
      this._shake(0.11);
    } else if (m.mood === 'stun') {
      if (m.moodT >= m.moodDur) {
        this._setMood(m, m.fightTier === 0 && !this.harbour && Math.random() < 0.22 ? 'run' : 'rest');
      }
    } else if (m.next) {
      m.tellT -= dt;
      if (m.tellT <= 0) { this._setMood(m, m.next); m.next = null; }
    } else if (m.moodT >= m.moodDur && m.mood !== 'jump') {
      // Missing a turn ends the combo with a run. There's still time to
      // release Space, just like an ordinary attack.
      let nx;
      if (m.turns) {
        m.turns = 0;
        nx = 'run';
      } else if (m.challenges.length && m.stamina <= m.challenges[0].at && !m.exhausted && m.mood === 'rest') {
        const challenge = m.challenges.shift();
        m.chase = challenge.chase;
        m.turns = m.chase ? 0 : challenge.turns;
        nx = m.chase ? 'run' : 'side';
      } else nx = this._pickMood(m);
      if (nx === 'rest' || nx === 'run') this._setMood(m, nx);
      else {
        m.next = nx;
        if (nx === 'side') {
          // Near the gunwale, break outwards instead of crossing through the boat.
          const along = Math.sin(m.bearing - Math.PI / 4);
          m.dir = m.r < 7 && Math.abs(along) > 0.65 ? Math.sign(along) : Math.random() < 0.5 ? -1 : 1;
        }
        m.tellT = (m.fightTier === 0 ? 0.85 : 0.65) + (m.glowActive ? 0.12 : 0);
        g.fx.ringAt(this.bob.x, this.bob.z, 1.35, 0.95, 0.34);
      }
    }

    // Jump progression + live Splash Counter window right before splashdown
    if (m.mood === 'jump') {
      const jk = clamp(m.moodT / m.moodDur, 0, 1);
      // Buffer a timely press, but let the arc finish before the splash.
      if (jk >= 0.74 && tap && m.bowed) m.jump.timed = true;
      if (m.moodT >= m.moodDur) {
        this._endJump(m, !!m.jump.timed);
        this._setMood(m, 'rest');
      }
    }

    m.frenzy = Math.max(0, m.frenzy - dt);
    const fr = m.frenzy > 0 ? 1.35 : 1;

    // Load follows the fish's effort against the reel. A yielding fish stays
    // in the working range indefinitely. Only opposing force can overload it.
    const heavy = Math.max(0, m.ratio - 1);
    const mismatch = Math.max(0, m.gap - ROD_EASY);
    const resistance = (1 + heavy * 0.18 + mismatch * 0.15) * (m.glowActive ? 0.88 : 1)
      * (1 - m.rodTier * 0.018) * fr;
    const strength = 0.52 + 0.48 * m.stamina;
    const lean = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const move = m.next ?? m.mood;
    m.bracing = move === 'side' && lean === -m.dir;
    // Judge the input against the current move, before a successful turn
    // changes direction. Yielding to a run or jump costs no control.
    const yielding = move === 'run' || move === 'jump' || m.next === 'dig';
    const working = move === 'side' ? m.bracing : move !== 'dig' && reel;
    if (!yielding) m.slack = clamp(m.slack + dt * (working ? -2 : 1) / SLACK_LIMIT, 0, 1);
    m.runPace = 0;
    if (m.inSweet && reel) m.sweetTime += dt;
    const sweetBoost = m.inSweet ? 1.75 : 1.0;
    let dp = 0, dstam = 0, effort = 0;
    let load = reel ? 0.66 : 0.14;

    switch (m.next ? 'tell' : m.mood) {
      case 'stun': {
        if (reel) {
          dp = m.gain * 1.85;
          dstam = -0.14;
        }
        break;
      }
      case 'rest': {
        if (reel) {
          dp = (m.exhausted ? Math.max(0.12, m.gain * 1.35) : m.gain) * 1.12 * sweetBoost;
          load = 0.60 + 0.11 * m.stamina + Math.min(0.055, 0.035 * (heavy + mismatch));
          dstam = -(m.inSweet ? 0.12 : 0.055) * (1 + m.rodTier * 0.04);
        } else dp = m.exhausted ? 0 : -0.008;
        break;
      }
      case 'tell': {
        if (reel) {
          dp = m.gain * (m.next === 'side' ? 0.22 : 0.85) * sweetBoost;
          load = 0.71;
          dstam = -0.06;
        }
        break;
      }
      case 'run': {
        // The brake pays out line even when the player stops winding.
        // Holding the rod wears the fish down. Winding against it risks a snap.
        const wave = Math.sin(Math.PI * clamp(m.moodT / m.moodDur, 0, 1));
        m.runPace = (0.56 + 0.58 * wave) * (0.75 + 0.25 * m.stamina);
        load = reel ? (m.moodT < m.runGrace ? 0.79 : 1) : 0.60 + 0.16 * m.runPace;
        dp = -(0.046 + 0.006 * m.sp.rarity) * m.runPace;
        dstam = reel ? -0.018 : -(0.11 + m.lineTier * 0.004) * m.runPace;
        break;
      }
      case 'rush': {
        if (reel) m.takeUp += dt;
        load = reel ? 0.18 + 0.48 * Math.min(1, m.takeUp / 1.1) : 0.03;
        dstam = reel ? -0.18 : 0;
        break;
      }
      case 'side': {
        // The rod can tire the fish without reeling. Letting go gives the
        // fish room to accelerate again, but never restores lost stamina.
        if (m.bracing) {
          m.sideWork = Math.min(1, m.sideWork + dt / m.sideDuration);
          dstam = -(reel ? 0.24 : 0.19) / m.sideDuration;
          dp = reel ? m.gain * 0.55 * m.sideWork : 0;
          load = (reel ? 0.77 : 0.49) - 0.14 * m.sideWork;
          if (m.sideWork >= 1 || m.stamina + dstam * dt / m.reserve <= 0) {
            m.counters++;
            m.skillPts += 1.25;
            m.rodKick = -m.dir * 0.34;
            audio.play('qte_ok', { volume: 0.5, pitch: 1.15 });
            g.fx.splash(this.bob.x, this.bob.y + 0.2, this.bob.z, 7, 1.9);
            if (m.turns > 1) {
              m.turns--;
              m.dir *= -1;
              m.next = 'side';
              m.tellT = 0.38;
              m.bracing = false;
            } else {
              this._setMood(m, 'rest');
              if (m.turns) m.moodDur += 1.2;
              m.turns = 0;
            }
          }
        } else {
          m.sideWork = Math.max(0, m.sideWork - dt * 0.65);
          effort = (lean === m.dir ? 1.52 : 1.28) * strength * (1 - m.sideWork * 0.42);
          dp = reel ? -0.018 : -0.05;
        }
        break;
      }
      case 'jump': {
        const jk = clamp(m.moodT / m.moodDur, 0, 1);
        if (reel && jk > 0.33 && jk < 0.74) {
          m.bowed = false;
          effort = 1.5;
        } else load = 0.16;
        break;
      }
      case 'dig': {
        // Three evenly spaced pulls lift a bottom fish.
        if (tap) {
          const dtTap = m.time - m.lastPump;
          const rhythmic = m.digPumps === 0 || (dtTap >= 0.18 && dtTap <= 0.95);
          m.lastPump = m.time;
          if (rhythmic) {
            const pMult = (m.rigId === 'deep' ? 1.4 : 1.0) * (1 + m.rodTier * 0.04);
            m.pumps++;
            m.digPumps++;
            m.slack = Math.max(0, m.slack - 1 / SLACK_LIMIT);
            m.progress += 0.055 * pMult;
            m.stamina = Math.max(0, m.stamina - 0.12 * pMult / m.reserve);
            m.tension = Math.min(m.tension + 0.09, m.sweetHi);
            m.rodPump = 0.48;
            this._shake(0.06);
            audio.play('reel', { volume: 0.5, pitch: 1.18 + m.digPumps * 0.12 });
            g.fx.splash(this.bob.x, this.bob.y + 0.25, this.bob.z, 7, 1.8);
            if (m.digPumps >= 3) {
              m.counters++;
              m.skillPts += 1.0;
              audio.play('qte_ok', { volume: 0.55, pitch: 1.2 });
              g.fx.spark(this.bob.x, this.bob.y + 0.35, this.bob.z, 0xd9a6ff, 8, 2.2);
              this._setMood(m, 'rest');
            }
          }
        } else if (reel) {
          // Holding continuously during a dig barely moves it and loads heavy tension
          dp = m.gain * 0.22;
          effort = 1.32 * strength;
        } else {
          dp = -0.008;
        }
        break;
      }
    }

    if (m.slack >= 1) {
      this._escapeSlack(m);
      return;
    }

    // Apply progress, tension, stamina, and fair overload grace
    // A fresh fish can keep its distance. As it tires, more of the
    // line can be recovered, even on a very short cast.
    const reach = 1 - Math.max(0, m.stamina - 0.1) * Math.max(0, 1 - 1 / m.reserve);
    m.progress = clamp(m.progress + dp * dt, 0, Math.min(reach, m.hardWall ? 0.92 : 1));
    if (effort > 0) {
      load = reel ? Math.min(1, 0.55 + 0.46 * effort * resistance) : Math.min(0.49, 0.18 + effort * 0.2);
    }
    const opposing = reel && load >= 0.9;
    const response = load > m.tension ? 3.4 : 4.8 + m.lineTier * 0.22;
    m.tension = damp(m.tension, load, response, dt);
    m.maxTension = Math.max(m.maxTension, m.tension);

    // Exhaustion transition
    m.stamina = clamp(m.stamina + dstam * dt / m.reserve, 0, 1);
    if (m.stamina <= 0 && !m.exhausted) {
      m.exhausted = true;
      m.turns = 0;
      m.chase = false;
      m.next = null;
      m.frenzy = 0;
      if (m.mood !== 'jump' && m.mood !== 'rest') this._setMood(m, 'rest');
      audio.play('qte_ok', { volume: 0.55, pitch: 0.95 });
    }

    // Releasing the reel or steering into control stops damage immediately,
    // even while the visible rod is still springing back from peak tension.
    if (opposing && m.tension >= 0.90) {
      m.overload += dt * (1.05 + (m.tension - 0.90) * 4.5 + Math.min(heavy * 0.18, 0.35));
    } else {
      m.overload = Math.max(0, m.overload - dt * 1.6);
    }
    m.overload = clamp(m.overload, 0, 1);
    m.maxOverload = Math.max(m.maxOverload, m.overload);
    m.stress = clamp(m.tension * 0.72 + m.overload * 0.28, 0, 1);
    m.maxStress = Math.max(m.maxStress, m.stress);

    // One click as the line loads up, then let the reel and the rod carry the rhythm.
    m.inSweet = m.tension >= m.sweetLo && m.tension <= m.sweetHi;
    m.inRed = m.tension > m.sweetHi;
    const warning = (reel && move === 'run') || (opposing && m.inRed);
    if (warning && !m.straining) {
      audio.play('strain', { volume: 0.52 });
      m.straining = true;
    } else if (!warning) m.straining = false;
    if (m.runPace > 0) {
      // A rising ratchet follows line payout, distinct from winding the handle.
      m.tick -= dt;
      if (m.tick <= 0) {
        m.tick += 0.083 - 0.049 * m.runPace;
        audio.play('reel', { volume: 0.34 + 0.35 * m.runPace, pitch: 1.1 + m.runPace });
      }
    } else if (reel && move !== 'run') {
      m.tick -= dt;
      if (m.tick <= 0) {
        m.tick = m.inSweet ? 0.075 : 0.095;
        audio.play('reel', { volume: m.inSweet ? 0.42 : 0.32, pitch: (m.inSweet ? 1.15 : 0.9) + m.progress * 0.55 });
      }
    }
    g.rig.pl.poseOverride = move === 'run' && !reel ? 'brace'
      : m.mood === 'jump' && !reel ? 'proud' : reel ? 'reel' : 'fish';
    this._updateRodFlex(dt, m, lean);

    this._swim(dt, m);

    // --- outcomes ---
    // Overmatched gear caps progress below landing. Don't strand an exhausted fish there forever.
    if (m.overload >= 1 || (m.hardWall && m.progress >= 0.92)) {
      this._endJump(m);
      this._dropFightShadow();
      G.s.seen[m.sp.id] = true;
      G.s.streak = 0;
      const it = m.known ? 'The ' + m.sp.name : 'It';
      if (m.overload >= 1) {
        this._reelIn(m.ratio > 1.5 ? 'The line snapped! Try a stronger line.' : 'The line snapped! Let it run or pull against the turn.', 'snap');
        bus.emit('lineSnap', m);
      } else if (m.ratio > 3.2) {
        this._reelIn(`${it} was too heavy to land. Try a line rated for ${Math.ceil(m.kg)} kg.`, 'escape');
      } else {
        this._reelIn(`${it} was too strong for your rod and tore free.${m.need ? ` A ${m.need.name} will give you the edge.` : ''}`, 'escape');
      }
      return;
    }
    if (m.exhausted && m.progress >= 1 && reel && !m.jump && m.r <= m.landAt + 0.4 && Math.abs(m.lateral) < 0.55) {
      if (m.netRequired) this._startGaff();
      else this._land();
    }
  }

  // The fish telegraphs a move before the line loads. Lateral motion is in screen
  // space so an A/D counter stays consistent even when casting along the horizon.
  _swim(dt, m) {
    const g = this.g, b = this.bob, fish = this.swimmer, len = fish.scale.x;
    const from = g.rig.playerWorld(_a, 0), tired = m.exhausted ? 0.28 : 0.55 + 0.45 * m.stamina;
    const move = m.next ?? m.mood, winding = !!m.next;
    const run = move === 'run', side = move === 'side', dig = move === 'dig';
    const rush = move === 'rush';
    const burst = !winding && (run || side || rush);
    const sx = Math.sin(m.bearing), sz = Math.cos(m.bearing);
    const clearance = 4.5 + len * 0.5;
    const hullLimit = hullReach(g.rig, from, sx, sz, clearance, _hullNormal);
    const standOff = Math.max(6.5, hullLimit);
    m.landAt = Math.max(2.4, hullReach(g.rig, from, sx, sz, Math.max(1.1, len * 0.55)));
    // No approach to the rail until both the fight and line recovery are won.
    const ready = m.exhausted && m.progress >= 1 && !m.jump;
    const radius = ready ? m.landAt : lerp(Math.max(m.r0, standOff + 1.5), standOff, m.progress);
    const speed = FIGHTS[m.sp.rarity].speed;
    const surge = move === 'jump' ? (winding ? 0.55 : -0.75) : 0;
    m.surge = damp(m.surge, surge * tired, 4.5, dt);
    if (rush) {
      // A dart straight down the line, independent of the player's reel.
      const k = clamp(m.moodT / m.moodDur, 0, 1);
      const travel = clamp(m.rushStart - standOff, 0, 7);
      m.r = m.rushStart - travel * (1 - Math.cos(k * Math.PI)) / 2;
    } else if (run && !winding) {
      m.r += speed * 0.42 * m.runPace * dt;
    } else {
      // Line lost to a run must be wound back in. Limit the return speed so
      // a fish that changes direction doesn't slingshot towards the boat.
      const takeUp = m.reeling ? (ready ? 5.6 : 4.2) : 0;
      m.r += Math.max(-takeUp * dt, (radius - m.r) * (1 - Math.exp(-3.5 * dt)));
    }
    // After a missed scoop, let the fish swim back out instead of teleporting.
    if (m.retreat && (ready || m.r >= standOff)) m.retreat = false;
    const fighting = !ready && !m.retreat;
    if (fighting) m.r = Math.max(standOff, m.r);
    // Two beats to a dash, then an increasingly weak tail as the rod turns it.
    const beat = 0.86 + 0.25 * Math.sin(10 * m.moodT);
    const pace = side ? beat * (1 - 0.72 * m.sideWork ** 1.5) : run ? m.runPace : 1;
    if (side) {
      const along = Math.sin(m.bearing - Math.PI / 4) * m.dir;
      const room = along < -0.65 ? Math.max(0.6, m.r - 2.2) : 7.5;
      const edge = clamp(1 - m.lateral * m.dir / room, 0, 1);
      const stride = winding ? 1.8 : speed * pace;
      m.lateral += m.dir * stride * tired * Math.sqrt(edge) * dt;
    } else {
      const step = clamp(m.lateral * 2.6, -4.4, 4.4);
      m.lateral -= step * dt;
    }
    const swim = Math.sin(m.time * 2.9) * (dig ? 0.06 : side ? 0.12 : 0.36) * tired;
    const lateral = m.lateral * Math.SQRT1_2;
    const px = b.x, pz = b.z;
    b.x = from.x + sx * (m.r + m.surge) + sz * swim + lateral;
    b.z = from.z + sz * (m.r + m.surge) - sx * swim - lateral;
    if (fighting) {
      // Let a sideways dash slide along the rail. Only remove the part
      // that would cross the safe boundary, even on a very long hull.
      const inward = 6.5 - (b.x - from.x) * sx - (b.z - from.z) * sz;
      if (inward > 0) { b.x += sx * inward; b.z += sz * inward; }
      if (hullLimit > 0) {
        const nx = _hullNormal.x, nz = _hullNormal.z;
        const overlap = (from.x + sx * hullLimit - b.x) * nx + (from.z + sz * hullLimit - b.z) * nz;
        if (overlap > 0) { b.x += nx * overlap; b.z += nz * overlap; }
      }
    }
    const water = g.sea.height(b.x, b.z);
    const vx = b.x - px, vz = b.z - pz;
    let heading = m.heading;
    if (side) heading = m.dir * Math.PI / 2 + Math.PI / 4;
    else if (run) heading = m.bearing;
    else if (rush || move === 'jump') heading = m.bearing + Math.PI;
    else if (Math.hypot(vx, vz) > dt * 0.18) heading = Math.atan2(vx, vz);
    m.heading += angDiff(m.heading, heading) * (1 - Math.exp(-dt * 8));
    m.beat += dt * (burst ? 1.8 + 3.9 * pace : winding ? 2.6 : dig ? 0.6 : 1.5) * tired;
    const k = m.jump ? clamp(m.moodT / m.moodDur, 0, 1) : 0;
    const lift = m.jump ? Math.sin(k * Math.PI) * m.jump.h : 0;
    const depth = dig ? -0.38 : winding && move === 'jump' ? -0.13 : 0.045;
    m.depth = damp(m.depth ?? 0, depth, 6, dt);
    b.y = water + (m.jump ? lift : m.depth + Math.sin(m.beat * 5) * 0.035);
    fish.position.set(b.x, b.y, b.z);
    fish.rotation.set(m.jump ? -Math.cos(k * Math.PI) : dig ? 0.38 : 0,
      m.heading, m.exhausted ? 0.9 : Math.sin(m.beat * 4) * 0.19);
    animateFish(fish, m.beat, tired * (burst ? 1.45 : 1));
    const shadow = this.fightShadow;
    shadow.position.set(b.x, water + 0.055, b.z);
    shadow.rotation.y = m.heading;
    shadow.scale.setScalar(len * (dig ? 0.85 : 1.12));
    // Throw water alternately off each side of the tail. Broad bursts at
    // takeoff taper to smaller drops and a fading trail as the fish tires.
    m.sprayT -= dt;
    if (m.sprayT <= 0 && !m.jump) {
      const fx = Math.sin(m.heading), fz = Math.cos(m.heading);
      const x = b.x - fx * len * 0.42, z = b.z - fz * len * 0.42;
      if (burst) {
        const force = clamp(pace * tired * speed / 5, 0.22, 1.35);
        const kick = m.kick++;
        const fan = kick % 2 ? 0.65 : -0.65;
        const power = 2.25 + 1.65 * force;
        m.sprayT += 0.12 - 0.04 * force;
        g.fx.sprayDir(x, water + 0.09, z, -fx * 0.75 + fz * fan, -fz * 0.75 - fx * fan,
          Math.round(3 + 5 * force), power, 0.95);
        g.fx.foamAt(x, z, 0.47 + 0.46 * force, 0.8, -fx * 0.4, -fz * 0.4);
        if (kick % 3 === 0) g.fx.ringAt(x, z, 1 + 0.55 * force, 0.68, 0.23);
        if (kick === 0) g.fx.splash(x, water, z, 10, power, 0xeaf6ff, 0.105);
      } else {
        m.sprayT = dig || winding ? 0.22 : 0.48;
        if (dig) g.fx.foamAt(x, z, 0.38, 0.55);
        g.fx.ringAt(x, z, dig ? 0.55 : 0.78, 0.6, 0.065);
      }
    }
  }

  _positionNet(pos, radius, lift) {
    const { hoop, handle } = this.net;
    const grip = this.g.rig.player.foreL.localToWorld(_a.set(0, -0.26, 0.04));
    hoop.scale.setScalar(radius);
    hoop.position.copy(pos);
    hoop.position.y += lift;
    // Join the handle to the closest point on the rim.
    const seam = _b.subVectors(grip, hoop.position);
    seam.y = 0;
    seam.normalize().multiplyScalar(radius).add(hoop.position);
    handle.position.copy(grip);
    const shaft = seam.sub(grip);
    handle.scale.y = shaft.length();
    handle.quaternion.setFromUnitVectors(_up, shaft.normalize());
  }

  _startGaff() {
    const m = this.mg, g = this.g, model = this.swimmer;
    const dur = clamp(1.38 - m.lvl * 0.035 + m.rodTier * 0.02, 0.92, 1.4);
    if (!this.net) {
      this.net = buildLandingNet();
      g.scene.add(this.net.group);
    }
    this.net.group.visible = true;
    this.gaff = { model, t: 0, dur, k: 0 };
    this._dropFightShadow();
    this.marker.material = GAFF_STRIKE_MAT;
    this.marker.visible = true;
    this.gaffRing.visible = true;
    this.state = 'gaff'; this.t = 0;
    this._gaff(0, {});
    g.rig.pl.poseOverride = 'scoop';
    audio.play('splash');
    bus.emit('fishState', this.state);
  }

  _gaff(dt, input) {
    const G_ = this.gaff, m = this.mg, g = this.g, sea = g.sea;
    G_.t += dt;
    const k = G_.t / G_.dur;
    G_.k = k;
    const y = sea.height(this.bob.x, this.bob.z);
    G_.model.position.set(this.bob.x, y + 0.16, this.bob.z);
    G_.model.rotation.set(0, m.heading + Math.sin(G_.t * 9) * 0.3, Math.PI / 2 * 0.85);
    animateFish(G_.model, G_.t * 5, 1.4);

    // Fixed golden target band sits at baseScale (r = 0.76..0.94); white strike ring (r = 0.67) centers on it at k = 0.76!
    const baseScale = clamp(fishLength(m.sp, m.kg), 0.85, 2.6) * 1.12;
    this.gaffRing.position.set(this.bob.x, y + 0.11, this.bob.z);
    this.gaffRing.scale.setScalar(baseScale);
    const dip = clamp(k / 0.5, 0, 1);
    this._positionNet(G_.model.position, baseScale * 0.71, 0.42 * (1 - dip) - 0.07);
    const sc = lerp(2.80, 0.78, clamp(k, 0, 1)) * baseScale;
    this.marker.position.set(this.bob.x, y + 0.14, this.bob.z);
    this.marker.scale.setScalar(sc);

    const perfect = k >= 0.66 && k <= 0.86;
    const good = k >= 0.56 && k <= 0.94;
    G_.good = good;
    // Highlight the golden ring bright green/gold while the strike ring overlaps the target band!
    GAFF_ZONE_MAT.color.setHex(perfect ? 0x9fe870 : good ? 0xffe074 : 0xffcf5c);
    GAFF_ZONE_MAT.opacity = perfect ? 0.95 : 0.76;

    if (input.actionDown || k >= 1.06) {
      this.marker.visible = false;
      this.marker.material = MAT.foam;
      this.gaffRing.visible = false;
      this.gaff = null;
      if (input.actionDown && good) {
        if (perfect) {
          m.gaffClean = true;
          m.skillPts += 1.5;
          this._shake(0.11);
          g.fx.spark(this.bob.x, y + 0.45, this.bob.z, 0xffcf5c, 12, 2.8);
          audio.play('qte_ok', { volume: 0.62, pitch: 1.3 });
        } else {
          audio.play('qte_ok', { volume: 0.5, pitch: 1.05 });
        }
        this._land();
        return;
      }
      this.net.group.visible = false;
      if (!input.actionDown) {
        m.slack += G_.t / SLACK_LIMIT;
        if (m.slack >= 1) return this._escapeSlack(m);
      }
      // Soft setback on miss — quick second chance!
      m.retreat = true;
      audio.play('splash');
      g.fx.splash(this.bob.x, y, this.bob.z, 8, 1.8);
      m.progress = 0.84;
      m.tension = Math.min(0.82, m.tension + 0.14);
      m.overload = 0;
      this._fightShadow(m.sp);
      this.state = 'reel'; this.t = 0;
      m.next = null;
      this._setMood(m, m.exhausted ? 'rest' : 'run');
      bus.emit('fishState', this.state);
    }
  }

  _land() {
    const g = this.g, m = this.mg, sea = g.sea;
    const model = this.swimmer, len = model.scale.x;
    this.swimmer = null;
    const netRadius = this.net?.group.visible ? this.net.hoop.scale.x : 0;
    this.landed = { model, len, netRadius, x0: this.bob.x, y0: sea.height(this.bob.x, this.bob.z), z0: this.bob.z };

    // Compute Skill Catch Grade: S (+35%), A (+20%), B (1.0x)
    const sweetRatio = m.time > 0.4 ? m.sweetTime / m.time : 0;
    const cleanFight = m.maxTension < 0.90 && m.maxOverload < 0.25;
    let score = m.skillPts;
    if (sweetRatio >= 0.35) score += 1.5;
    else if (sweetRatio >= 0.18) score += 0.8;
    if (cleanFight) score += 1.2;
    let grade = 'B';
    if (score >= 3.4 || (m.fightTier === 0 && cleanFight && (m.perfectHook || sweetRatio >= 0.42))) grade = 'S';
    else if (score >= 1.8 || cleanFight) grade = 'A';

    this.hook.grade = grade;
    this.hook.clean = grade === 'S' || grade === 'A';
    this.hook.gradeMult = grade === 'S' ? SRANK_BONUS : grade === 'A' ? CLEAN_BONUS : 1.0;

    g.fx.splash(this.bob.x, this.landed.y0 + 0.2, this.bob.z, 14 + m.lvl * 2, 3 + m.lvl * 0.3);
    audio.play(m.kg > 20 ? 'bigsplash' : 'splash');
    this._dropFightShadow();
    this._resetRodPose();
    this.state = 'landing'; this.t = 0; this.mg = null;
    if (this.shadow) { this.shadow.dead = true; this.shadow = null; }
    bus.emit('fishState', this.state);
  }

  // The catch moment: held up over your head, its name and numbers floating over it in the world.
  // The full show the first time you land a species and for anything rare, a short one otherwise; a click skips.
  _startShow(res) {
    const g = this.g, sp = this.hook.sp, kg = this.hook.kg;
    const full = res.isNew || sp.rarity >= 2 || this.hook.grade === 'S';
    this.show = { model: this.landed.model, len: this.landed.len, dur: full ? 2.8 : 1.2, full };
    this.landed = null;
    this.show.hold = clamp(this.show.len, 1.1, 1.8); // shown a little larger than life when small, so you can see what you caught
    this.show.model.scale.setScalar(this.show.hold);
    g.hud.catchLabel({ sp, kg, item: res.item, isNew: res.isNew, record: res.record, ok: res.ok, perfect: this.hook.perfect, clean: this.hook.clean, grade: this.hook.grade, streak: G.s.streak, full });
    g.rig.pl.poseOverride = 'trophy';
    if (full) { audio.play(sp.rarity >= 3 ? 'levelup' : 'quest', { volume: 0.7 }); g.fx.spark(g.rig.playerWorld(_a, 2.6).x, _a.y, _a.z, RARITY_COL[sp.rarity] ?? 0xffcf5c, 10, 2.2); }
    this.state = 'show'; this.t = 0;
  }

  _show(dt, input) {
    const g = this.g, S = this.show;
    const top = g.rig.playerWorld(_a, 2.2 + S.hold * 0.1);   // in the raised hands
    S.model.position.copy(top);
    S.model.rotation.set(0, this.t * (S.full ? 1.6 : 2.4), Math.sin(this.t * 3) * 0.08);
    animateFish(S.model, this.t * 3, 0.8);
    const p = g.gfx.worldToScreen(_b.copy(top).add(_t.set(0, 0.25 + S.hold * 0.3, 0)));
    g.hud.placeCatchLabel(p.x, p.y - 12);
    if (this.t >= S.dur || (input.actionDown && this.t > 0.25)) {
      this._cleanup();
      const pl = g.rig.pl;
      pl.poseOverride = null; pl.mode = 'walk'; this.state = 'ready'; this.hook = null;
      bus.emit('fishState', this.state);
    }
  }

  _drawLine() {
    if (!this.line.visible) return;
    const tip = this.g.rig.rodTipWorld(_a);
    const b = this.bob;
    this.bobber.position.set(b.x, b.y, b.z);
    this.bobber.visible = !['reel', 'gaff', 'landing'].includes(this.state);
    const m = this.state === 'reel' ? this.mg : null;
    const redK = m ? clamp((m.tension - m.sweetHi) / Math.max(0.08, 1 - m.sweetHi), 0, 1) : 0;
    const sweetK = m && m.inSweet && m.reeling ? 1 : 0;
    if (redK > 0 || sweetK > 0 || this._lineHot) {
      _lc.setHex(UPGRADE_BY_ID.line.tiers[G.s.up.line].col);
      if (redK > 0) _lc.lerp(_red, clamp(0.68 + redK * 0.65 + (m?.overload ?? 0) * 0.4, 0, 1));
      else if (sweetK > 0) _lc.lerp(_gold, sweetK);
      this.lineMat.color.copy(_lc);
      this._lineHot = redK > 0 || sweetK > 0;
    }
    // Attach to the mouth, including the airborne part of a leap.
    const end = _b.set(b.x, b.y + 0.3, b.z);
    const fish = this.swimmer ?? this.landed?.model;
    if (fish) fish.localToWorld(end.copy(fish.userData.mouth));
    const pos = this.line.geometry.attributes.position;
    const taut = this.state === 'reel' || this.state === 'bite' || this.state === 'gaff' || this.state === 'landing';
    const tension = m ? m.tension : 0;
    const sag = taut ? (m ? 0.78 + 2.4 * m.slack : 0.16) * (1 - tension) ** 2 : Math.min(2.5, Math.hypot(b.x - tip.x, b.z - tip.z) * 0.12);
    const vibAmp = m && redK > 0.1 ? (0.015 + (m.overload ?? 0) * 0.04) : 0;
    const vibT = (m?.time ?? 0) * 58;
    for (let i = 0; i < LINE_PTS; i++) {
      const k = i / (LINE_PTS - 1);
      const arch = Math.sin(k * Math.PI);
      const vib = vibAmp > 0 ? Math.sin(vibT + i * 1.9) * vibAmp * arch : 0;
      pos.setXYZ(i, lerp(tip.x, end.x, k) + vib, lerp(tip.y, end.y, k) - arch * sag, lerp(tip.z, end.z, k) - vib);
    }
    pos.needsUpdate = true;
  }
}
