// Rod fishing: cast -> wait -> bite -> hook -> reel minigame -> land.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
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
import { clamp, lerp, rand, hashStr, TAU, angDiff } from '../util.js';

const BEHAVIOR = { slim: 'darter', eel: 'erratic', serpent: 'erratic', flat: 'sinker', ray: 'sinker', puffer: 'floater', jelly: 'floater', horse: 'floater', shark: 'tank', bill: 'darter', deep: 'calm', angler: 'sinker', squid: 'erratic', octo: 'tank', levi: 'tank', kraken: 'tank' };
export function behaviorOf(sp) {
  return BEHAVIOR[sp.shape] ?? ['calm', 'darter', 'sinker', 'floater', 'erratic'][hashStr(sp.id) % 5];
}

// How far past the rod a fish may be (fishLevel - rod power). Up to EASY it fights fair; up to REACH it
// is hard work (the strain creeps up even while you hold it); beyond REACH the rod cannot land it at all.
// REACH 2.05 (phase E, Petter 11 Dec): every fish in a sea can be landed with the best rod that sea's own boat can get;
// its mythic (gap 2.0) is a hard fight, never impossible.
export const ROD_EASY = 0.8, ROD_REACH = 2.05;
// The cheapest rod that can land this species.
export const rodNeeded = (sp) => UPGRADE_BY_ID.rod.tiers.find((t) => t.power >= fishLevel(sp) - ROD_REACH) ?? null;

// How each kind of fighter spends its time (weights), and which shapes leap.
const MOODS = {
  calm: { rest: 50, run: 25, side: 25, jump: 8 },
  darter: { rest: 30, run: 45, side: 12, jump: 15 },   // tunas, mackerel, billfish: long runs
  sinker: { rest: 40, dig: 45, side: 15 },             // flatfish, rays, anglers hug the bottom
  floater: { rest: 60, side: 25, run: 15 },
  erratic: { rest: 25, side: 55, run: 20 },            // eels and squid twist from side to side
  tank: { rest: 35, run: 35, side: 30 },               // sharks shake their heads
};
const JUMPERS = new Set(['fish', 'slim', 'bill', 'deep', 'shark']);
const MOOD_COL = { rest: '#9fe870', run: '#ff9a5a', side: '#ffcf5c', jump: '#7ad9ff', dig: '#d9a6ff' };
const RARITY_COL = [0xd8dde2, 0x7be07b, 0x5ab4ff, 0xc77dff, 0xffb84a, 0xff5a8a];
const TOLD = {}; // how often each mood has been explained (full words the first few times)
// A fight where you keep control pays more: S-Rank +35%, A-Rank +20%.
export const CLEAN_BONUS = 1.2;
export const SRANK_BONUS = 1.35;
const BASE_ROD_X = Math.PI / 2 - 0.5;
const FIGHT_SHADOW = new THREE.MeshBasicMaterial({ color: 0x04121c, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
const GAFF_ZONE_MAT = new THREE.MeshBasicMaterial({ color: 0xffcf5c, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const GAFF_STRIKE_MAT = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
// Which way a step of +angle round the angler moves the fish on screen (+1 right, -1 left). Screen x grows
// with (x - z) under the isometric camera, so the tangent (cos a, -sin a) moves it by cos a + sin a.
const screenSide = (a) => (Math.cos(a) + Math.sin(a) >= 0 ? 1 : -1);

const LINE_PTS = 14;
const _red = new THREE.Color(0xff3a2a), _gold = new THREE.Color(0xffdc70), _lc = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3();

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
    this.msgT = 0;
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
    // Sleek glowing golden target band on the water during the Double-Ring Gaff finisher
    this.gaffRing = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.94, 40).rotateX(-Math.PI / 2), GAFF_ZONE_MAT);
    this.gaffRing.visible = false; this.gaffRing.renderOrder = 3;
    game.scene.add(this.gaffRing);
    this._rodFlex = 0;
    this._rodLean = 0;
  }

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
    if (hr) hr.rotation.set(BASE_ROD_X, 0, 0);
  }

  _cleanup() {
    this.troll = false; this.trollSide = null; this.iceHole = null;
    if (this.holeMesh) this.holeMesh.visible = false;
    if (this.landed) { disposeObject(this.landed.model); this.landed = null; }
    if (this.gaff) { disposeObject(this.gaff.model); this.gaff = null; }
    if (this.show) { disposeObject(this.show.model); this.show = null; this.g.hud.clearCatchLabel(); }
    if (this.mg?.jump) { disposeObject(this.mg.jump.model); this.mg.jump = null; }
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
          pl.poseOverride = 'fish';
          audio.play('cast');
        }
        break;
      }
      case 'flying': {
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
            const p = g.gfx.worldToScreen(this.bobber.position);
            g.hud.floater(this.mythicSpot ? 'MYTHIC CAST!' : 'PERFECT CAST!', p.x, p.y - 26, this.mythicSpot ? '#ff6f96' : '#ffcf5c');
          }

          const mult = st.bite * rigBite * (this.mythicSpot ? 2.6 : this.spot ? 2.4 : 1) * (this.perfectCast ? 1.38 : 1) * night * (g.weather.p.rain > 0.3 ? 1.15 : 1) / (this.harbour ? 1.35 : 1);
          this.wait = rand(4.5, 10.5) / mult;
          if (this.iceHole) this.wait *= 1.3;
          this.nibbles = Math.random() < 0.55 ? (Math.random() < 0.3 ? 2 : 1) : 0;
          this.nibT = this.wait * rand(0.35, 0.6);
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
          if (this.bob.dip > 0.05) bus.emit('hint', 'Too early! It was only a nibble.');
          this._reelIn(null, 'reel');
          break;
        }
        if (this.nibbles > 0 && this.t > this.nibT) {
          this.nibbles--; this.nibT = this.t + rand(0.8, 1.6);
          this.bob.dip = 0.16; audio.play('nibble');
          g.fx.ringAt(this.bob.x, this.bob.z, 0.8, 0.7, 0.16);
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
          if (!sp) { this.wait = this.t + 4; break; }
          const wBoost = rig.weightBoost + (this.iceHole ? 0.22 : 0) + (this.perfectCast ? 0.18 : 0) + Math.min(0.15, (G.s.streak ?? 0) * 0.03);
          this.hook = { sp, kg: rollWeight(sp, Math.random, wBoost), perfect: this.perfectCast, fromMythic: !!(this.mythicSpot && sp === this.mythicSpot.sp) };
          this.state = 'bite'; this.t = 0;
          if (this.troll) { ship.lever = 0; ship.throttle = 0; }
          this.window = Math.max(0.45, st.hookWindow * (1 - sp.rarity * 0.05) + (this.perfectCast ? 0.12 : 0));
          this.bob.dip = 0.6;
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
        f.model.rotation.x = -1.2 + k * 2; f.model.rotation.y += dt * 6;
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
  //   Tier 2 (Epic+, Trophy, >= 15 kg): full repertoire, Frenzy surge, and Double-Ring Gaff finisher.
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

    // 3-tier difficulty progression so early catches feel relaxed and big game feels tactical & rewarding
    let fightTier = 1;
    if (this.harbour || (sp.zone === 1 && sp.rarity === 0 && kg < 5)) fightTier = 0;
    else if (sp.rarity >= 3 || kg >= 15 || (sc === 2 && kg >= 5) || (sp.zone >= 5 && sp.rarity >= 2)) fightTier = 2;

    const from = g.rig.playerWorld(_a, 0);
    const dx = this.bob.x - from.x, dz = this.bob.z - from.z;
    // Quick hook-set in the top 45% of the bite window triggers a PERFECT STRIKE!
    const quick = clamp(1 - this.t / Math.max(0.2, this.window), 0, 1);
    const perfectHook = quick >= 0.55;
    const sweetLo = clamp(0.54 - rodTier * 0.009, 0.42, 0.54);
    const sweetHi = clamp(0.80 + rodTier * 0.007, 0.80, 0.88);
    const baseGain = fightTier === 0
      ? 0.22 / (1 + lvl * 0.04)
      : 0.115 / (1 + lvl * 0.055 + sc * 0.18);

    this.mg = {
      sp, kg, behavior: behaviorOf(sp), lvl, gap, ratio, tooStrong, hardWall,
      need: tooStrong ? rodNeeded(sp) : null, sc, fightTier,
      rodTier, lineTier, rigId: rig.id, glowActive,
      sweetLo, sweetHi, inSweet: false, inRed: false,
      speed: 0.42 + lvl * 0.062 + Math.max(0, gap) * 0.08,
      progress: 0.08 + (perfectHook ? 0.14 : quick * 0.06),
      tension: perfectHook ? 0.48 : 0.24, maxTension: 0,
      overload: 0, maxOverload: 0,
      stress: 0, maxStress: 0, // synced mirror for compatibility
      stamina: perfectHook ? 0.82 : 1.0, exhausted: false,
      reeling: false, dragBraking: false,
      gain: baseGain,
      mood: perfectHook ? 'stun' : 'rest',
      moodT: 0, moodDur: perfectHook ? 1.4 : (fightTier === 0 ? 1.8 : 1.15),
      next: null, tellT: 0, dir: 1,
      counterWin: 0.50 + rodTier * 0.022 + (glowActive ? 0.10 : 0),
      countered: false, counters: 0,
      pumps: 0, digPumps: 0, lastPump: -10,
      splashWin: 0, splashCountered: false,
      perfectHook, sweetTime: 0, skillPts: perfectHook ? 1.4 : 0,
      gaffClean: false,
      rodPump: 0, rodKick: 0, sparkT: 0,
      r0: Math.max(4, Math.hypot(dx, dz)), r: Math.max(4, Math.hypot(dx, dz)),
      ang0: Math.atan2(dx, dz), ang: Math.atan2(dx, dz),
      heading: 0, jump: null, bowed: true, frenzy: 0, frenzied: false,
      time: 0, tick: 0, known: !!G.s.journal[sp.id],
    };
    this.state = 'reel'; this.t = 0;
    g.rig.pl.poseOverride = 'reel';
    audio.play('hook');
    if (perfectHook) {
      audio.play('qte_ok', { volume: 0.52, pitch: 1.2 });
      this._shake(0.14);
      g.fx.spark(this.bob.x, this.bob.y + 0.35, this.bob.z, 0xffcf5c, 9, 2.5);
      this._say('PERFECT STRIKE!', '#ffcf5c');
    } else if (quick > 0.35) {
      this._say('Hooked!', '#ffcf5c');
    }
    this._fightShadow(sp, kg);
    bus.emit('fishState', this.state);
    if (ratio > 3.2) bus.emit('hint', 'This one is far too heavy for your line!');
    else if (hardWall) bus.emit('hint', `Far too strong for your ${UPGRADE_BY_ID.rod.tiers[rodTier].name}.${this.mg.need ? ` Upgrade to ${this.mg.need.name} at the Tackle Shop.` : ''}`);
    else if (tooStrong) bus.emit('hint', `Tough fight for your ${UPGRADE_BY_ID.rod.tiers[rodTier].name} — wear it out with counters & Golden Sweet Spot!`);
  }

  // The hooked fish as a dark shape under the float, so you can see where it swims.
  _fightShadow(sp, kg) {
    this._dropFightShadow();
    const m = buildFishShadow(sp);
    m.material = FIGHT_SHADOW;
    m.scale.setScalar(clamp(fishLength(sp, kg), 0.4, 5));
    m.renderOrder = 1;
    this.g.scene.add(m);
    this.fightShadow = m;
  }
  _dropFightShadow() { if (this.fightShadow) { this.fightShadow.removeFromParent(); this.fightShadow = null; } }

  // A short word cleanly above the fight arc (where you are looking, never overlapping the gauge).
  _say(text, col) {
    const p = this.g.gfx.worldToScreen(_b.set(this.bob.x, this.bob.y + 1.2, this.bob.z));
    const lift = this.state === 'reel' || this.state === 'gaff' ? 76 : 22;
    this.g.hud.floater(text, p.x, p.y - lift, col);
  }

  _pickMood(m) {
    // Exhausted fish can no longer launch attacks!
    if (m.exhausted || m.stamina <= 0.01) return 'rest';
    // Tier 0 starter / harbour fish: simple & relaxing (only rest + gentle run)
    if (m.fightTier === 0) return m.mood === 'run' ? 'rest' : (Math.random() < 0.25 ? 'run' : 'rest');

    const w = MOODS[m.behavior] ?? MOODS.calm;
    const canJump = JUMPERS.has(m.sp.shape) && (m.fightTier >= 2 || m.lvl >= 1.4);
    const opts = Object.entries(w)
      .filter(([k]) => k !== 'jump' || canJump)
      .filter(([k]) => k !== m.mood || k === 'rest');
    let tot = 0; for (const [, v] of opts) tot += v;
    let r = Math.random() * tot, pick = 'rest';
    for (const [k, v] of opts) { r -= v; if (r <= 0) { pick = k; break; } }
    return pick;
  }

  _setMood(m, mood) {
    if (mood !== 'jump' && m.jump) this._endJump(m, false);
    const short = m.behavior === 'erratic';
    const tired = m.stamina < 0.35;
    const atkMult = tired ? 0.68 : 1.0;
    const restMult = tired ? 1.35 : 1.0;
    m.mood = mood; m.moodT = 0;
    m.countered = false;
    m.digPumps = 0;
    if (mood === 'rest') m.moodDur = rand(1.4, 2.5) * restMult;
    else if (mood === 'run') m.moodDur = (m.fightTier === 0 ? rand(0.75, 1.15) : rand(1.0, m.behavior === 'darter' ? 2.6 : 1.9)) * atkMult;
    else if (mood === 'side') m.moodDur = (short ? rand(0.75, 1.1) : rand(1.0, 1.75)) * atkMult;
    else if (mood === 'dig') m.moodDur = rand(1.7, 2.6) * atkMult;
    else if (mood === 'jump') m.moodDur = 1.08;
    else m.moodDur = 1.2;

    if (mood === 'side') m.dir = Math.random() < 0.5 ? -1 : 1;
    if (mood === 'jump') this._startJump(m);
  }

  _startJump(m) {
    const model = buildFish(m.sp);
    model.scale.setScalar(clamp(fishLength(m.sp, m.kg), 0.35, 3.2));
    this.g.scene.add(model);
    m.jump = { model, h: clamp(1.2 + fishLength(m.sp, m.kg) * 0.6, 1.2, 3.2) };
    m.bowed = true;
    m.splashCountered = false;
    this.g.fx.splash(this.bob.x, this.bob.y + 0.3, this.bob.z, 14, 2.8);
    audio.play('splash');
  }

  _endJump(m, splashCounter = false) {
    if (!m.jump) return;
    disposeObject(m.jump.model); m.jump = null;
    this.g.fx.splash(this.bob.x, this.bob.y + 0.3, this.bob.z, splashCounter ? 22 : 16, splashCounter ? 3.6 : 3);
    audio.play(splashCounter || m.kg > 20 ? 'bigsplash' : 'splash');
    if (splashCounter) {
      m.splashCountered = true;
      m.splashWin = 0;
      m.counters++;
      m.skillPts += 1.4;
      m.progress += 0.11;
      m.stamina = Math.max(0, m.stamina - 0.22);
      m.tension = clamp(m.tension, 0.36, 0.66);
      m.rodPump = 0.55;
      this._shake(0.13);
      audio.play('qte_ok', { volume: 0.6, pitch: 1.25 });
      this.g.fx.spark(this.bob.x, this.bob.y + 0.4, this.bob.z, 0xffcf5c, 10, 2.6);
      this._say('SPLASH COUNTER!', '#ffcf5c');
    } else if (m.bowed) {
      // Open brief post-splashdown window so slightly late taps still land the Splash Counter!
      m.splashWin = 0.24;
      m.progress += 0.045;
      m.tension = Math.max(0.15, m.tension - 0.12);
      this._say('Clean bow!', '#9fe870');
    }
  }

  _updateRodFlex(dt, m, lean) {
    const hr = this.g.rig?.handRod;
    if (!hr) return;
    if (!m) { this._resetRodPose(); return; }
    m.rodPump = Math.max(0, m.rodPump - dt * 2.4);
    m.rodKick *= Math.exp(-dt * 7);
    const shudder = m.inRed ? Math.sin(m.time * 48) * (0.02 + m.overload * 0.05) : 0;
    const targetFlex = m.tension * 0.52 - m.rodPump * 0.46 + shudder;
    const targetLean = lean * 0.38 + m.rodKick;
    this._rodFlex = lerp(this._rodFlex, targetFlex, Math.min(1, dt * 14));
    this._rodLean = lerp(this._rodLean, targetLean, Math.min(1, dt * 12));
    hr.rotation.x = BASE_ROD_X + this._rodFlex;
    hr.rotation.z = this._rodLean;
  }

  _reel(dt, input) {
    const g = this.g, m = this.mg, sea = g.sea;
    m.time += dt; m.moodT += dt;
    const reel = !!input.action;
    const tap = !!input.actionDown;
    m.reeling = reel;
    m.dragBraking = false;

    // Post-splashdown grace window for Splash Counter
    if (m.splashWin > 0) {
      m.splashWin = Math.max(0, m.splashWin - dt);
      if (tap && !m.splashCountered && m.bowed) {
        m.splashCountered = true;
        m.splashWin = 0;
        m.counters++;
        m.skillPts += 1.4;
        m.progress += 0.095;
        m.stamina = Math.max(0, m.stamina - 0.22);
        m.tension = clamp(m.tension, 0.36, 0.66);
        m.rodPump = 0.55;
        this._shake(0.13);
        audio.play('qte_ok', { volume: 0.6, pitch: 1.25 });
        g.fx.spark(this.bob.x, this.bob.y + 0.4, this.bob.z, 0xffcf5c, 10, 2.6);
        this._say('SPLASH COUNTER!', '#ffcf5c');
      }
    }

    // --- Mood transitions with readable water swirl tells ---
    if (m.mood === 'stun') {
      if (m.moodT >= m.moodDur) this._setMood(m, 'rest');
    } else if (m.next) {
      m.tellT -= dt;
      if (m.tellT <= 0) { this._setMood(m, m.next); m.next = null; }
    } else if (m.moodT >= m.moodDur && m.mood !== 'jump') {
      const nx = this._pickMood(m);
      if (nx === 'rest') this._setMood(m, 'rest');
      else {
        m.next = nx;
        m.tellT = (m.fightTier === 0 ? 0.58 : 0.52) + (m.glowActive ? 0.12 : 0);
        g.fx.ringAt(this.bob.x, this.bob.z, 1.35, 0.95, 0.34);
      }
    }

    // Jump progression + live Splash Counter window right before splashdown
    if (m.mood === 'jump') {
      const jk = clamp(m.moodT / m.moodDur, 0, 1);
      if (jk >= 0.74 && tap && m.bowed && !m.splashCountered) {
        this._endJump(m, true);
        this._setMood(m, 'rest');
      } else if (m.moodT >= m.moodDur) {
        this._endJump(m, false);
        this._setMood(m, 'rest');
      }
    }

    // Tier 2 Frenzy surge at 65% progress (unless already exhausted or mid-leap!)
    if (m.fightTier >= 2 && (m.sp.rarity >= 3 || (m.sc === 2 && m.kg >= 5)) && !m.frenzied && !m.exhausted && !m.jump && m.progress > 0.65) {
      m.frenzied = true; m.frenzy = 3.8; m.next = null;
      this._setMood(m, 'run');
      bus.emit('hint', `The ${m.known ? m.sp.name : 'fish'} makes a desperate surge!`);
      audio.play('bigsplash');
      this._shake(0.11);
    }
    m.frenzy = Math.max(0, m.frenzy - dt);
    const fr = m.frenzy > 0 ? 1.35 : 1;

    // --- Physical Tension, Golden Sweet Spot, Active Counters & Stamina ---
    const heavy = Math.max(0, m.ratio - 1);
    const glowCalm = m.glowActive ? 0.82 : 1.0;
    const rodCtrl = 1 - Math.min(0.28, m.rodTier * 0.025);
    const coolRate = 0.54 + m.lineTier * 0.038;
    const staminaScale = m.exhausted ? 0.25 : (m.stamina < 0.35 ? 0.72 : 1.0);
    // Under-geared pull scales smoothly; exhausting stamina cuts it dramatically so skill can overcome moderate gear gaps!
    const pull = (Math.max(0, m.gap - ROD_EASY) * 0.11 + (m.hardWall ? 0.28 + (m.gap - ROD_REACH - 1.5) * 0.09 : 0)) * staminaScale;
    const lean = (input.left ? -1 : 0) + (input.right ? 1 : 0); // A = -1, D = +1

    m.inSweet = m.tension >= m.sweetLo && m.tension <= m.sweetHi;
    m.inRed = m.tension > m.sweetHi;
    if (m.inSweet && reel) m.sweetTime += dt;

    const sweetBoost = m.inSweet ? 1.75 : 1.0;
    let dp = 0, dtens = 0, dstam = 0;

    switch (m.next ? 'tell' : m.mood) {
      case 'stun': {
        if (reel) {
          dp = m.gain * 1.85;
          dtens = (0.66 - m.tension) * 2.6; // rides smoothly inside Sweet Spot!
          dstam = -0.14;
        } else {
          dp = 0;
          dtens = -coolRate * 0.5;
        }
        break;
      }
      case 'rest': {
        if (reel) {
          dp = m.gain * 1.12 * sweetBoost * (m.exhausted ? 1.35 : 1);
          // Tier 0 starter fish naturally cruise right into the Golden Sweet Spot when holding SPACE;
          // Tier 1/2 fish climb into red if held blindly, rewarding tactile feathering!
          const restCap = m.fightTier === 0 ? 0.72 : (m.exhausted ? 0.74 : 0.96 + pull * 0.22);
          if (m.tension < restCap) dtens = (0.36 + pull * 0.72) * rodCtrl * glowCalm;
          else dtens = -0.12;
          dstam = -(m.inSweet ? 0.14 : 0.055) * (1 + m.rodTier * 0.04);
        } else {
          dp = m.exhausted ? 0 : -0.008;
          dtens = -coolRate;
        }
        break;
      }
      case 'tell': {
        if (reel) {
          dp = m.gain * 0.85 * sweetBoost;
          dtens = (0.28 + pull * 0.65) * rodCtrl * glowCalm;
          dstam = -0.06;
        } else {
          dtens = -coolRate * 0.85;
        }
        break;
      }
      case 'run': {
        const k = (m.fightTier === 0 ? 0.42 : 0.58 + m.speed * 0.44) * fr * staminaScale;
        if (reel) {
          if (m.tension <= m.sweetHi + 0.025) {
            // Active Drag Feathering: braking inside/below Sweet Spot cuts line loss by 60% and drains stamina!
            m.dragBraking = true;
            dp = -0.032 * k;
            dtens = (0.34 + heavy * 0.12 + pull * 0.7) * fr * rodCtrl * glowCalm;
            dstam = -0.16 * (1 + m.lineTier * 0.06);
          } else {
            // Over-pulling a run in the red zone spikes tension hard
            dp = -0.02;
            dtens = (0.58 + heavy * 0.20 + pull * 0.9) * fr * glowCalm;
            dstam = -0.04;
          }
        } else {
          dp = -0.09 * k;
          dtens = -coolRate * 0.85 + pull * 0.25;
          dstam = -0.05; // sprinting still tires the fish slightly
        }
        if (m.progress <= 0.01) dtens += 0.35; // out of line
        break;
      }
      case 'side': {
        const ok = lean === -m.dir; // lean the rod opposite the fish's pull
        // Instant Active Counter when reacting within counterWin!
        if (ok && !m.countered && m.moodT <= m.counterWin) {
          m.countered = true;
          m.counters++;
          m.skillPts += 1.25;
          m.progress += 0.08;
          m.stamina = Math.max(0, m.stamina - 0.16);
          m.tension = Math.max(0.24, m.tension - 0.15);
          m.rodKick = -m.dir * 0.55;
          this._shake(0.09);
          audio.play('qte_ok', { volume: 0.55, pitch: 1.15 });
          g.fx.splash(this.bob.x, this.bob.y + 0.25, this.bob.z, 10, 2.2);
          g.fx.spark(this.bob.x, this.bob.y + 0.35, this.bob.z, 0xffcf5c, 7, 2.0);
          this._say('COUNTER!', '#ffcf5c');
        }
        if (ok) {
          dp = reel ? m.gain * (m.inSweet ? 1.35 : 0.85) : 0;
          dtens = reel ? (0.18 + pull * 0.55) * rodCtrl * glowCalm : -coolRate * 0.55;
          dstam = reel ? -0.11 : -0.04;
        } else {
          dp = -0.032;
          dtens = (0.44 * fr + pull * 0.75) * glowCalm;
        }
        break;
      }
      case 'jump': {
        const jk = clamp(m.moodT / m.moodDur, 0, 1);
        if (reel && jk < 0.74) {
          m.bowed = false;
          dtens = 1.15 * glowCalm;
        } else {
          dtens = -coolRate * 1.1;
        }
        break;
      }
      case 'dig': {
        // TRUE Rhythmic Rod Pumping!
        if (tap) {
          const dtTap = m.time - m.lastPump;
          const rhythmic = m.digPumps === 0 || (dtTap >= 0.18 && dtTap <= 0.95);
          m.lastPump = m.time;
          if (rhythmic) {
            const pMult = (m.rigId === 'deep' ? 1.4 : 1.0) * (1 + m.rodTier * 0.04);
            m.pumps++;
            m.digPumps++;
            m.progress += 0.055 * pMult;
            m.stamina = Math.max(0, m.stamina - 0.12 * pMult);
            m.tension = clamp(m.tension + 0.09, 0, 0.90);
            m.rodPump = 0.48;
            this._shake(0.06);
            audio.play('reel', { volume: 0.5, pitch: 1.18 + m.digPumps * 0.12 });
            g.fx.splash(this.bob.x, this.bob.y + 0.25, this.bob.z, 7, 1.8);
            if (m.digPumps >= 3) {
              m.counters++;
              m.skillPts += 1.0;
              audio.play('qte_ok', { volume: 0.55, pitch: 1.2 });
              g.fx.spark(this.bob.x, this.bob.y + 0.35, this.bob.z, 0xd9a6ff, 8, 2.2);
              this._say('BROKEN FREE!', '#d9a6ff');
              this._setMood(m, 'rest');
            } else {
              this._say(m.rigId === 'deep' ? 'DEEP PUMP!' : 'PUMP!', '#d9a6ff');
            }
          }
        } else if (reel) {
          // Holding continuously during a dig barely moves it and loads heavy tension
          dp = m.gain * 0.22;
          dtens = (0.34 + pull * 0.75) * glowCalm;
        } else {
          dp = -0.008;
          dtens = -coolRate * 0.75;
        }
        break;
      }
    }

    // Apply progress, tension, stamina, and fair overload grace
    m.progress = clamp(m.progress + dp * dt, 0, m.hardWall ? 0.92 : 1);
    m.tension = clamp(m.tension + (dtens + heavy * 0.07) * dt, 0.04, 1.0);
    m.maxTension = Math.max(m.maxTension, m.tension);

    // Exhaustion transition
    const prevStam = m.stamina;
    m.stamina = clamp(m.stamina + dstam * dt, 0, 1);
    if (prevStam > 0 && m.stamina <= 0 && !m.exhausted) {
      m.exhausted = true;
      m.next = null;
      m.frenzy = 0;
      if (m.mood !== 'jump' && m.mood !== 'rest') this._setMood(m, 'rest');
      audio.play('qte_ok', { volume: 0.55, pitch: 0.95 });
      this._say('EXHAUSTED!', '#9fe870');
    }

    // Overload builds ONLY in deep red (>= 0.90), giving fair ~0.5s+ audio/visual warning before snapping
    if (m.tension >= 0.90) {
      m.overload += dt * (1.25 + (m.tension - 0.90) * 6.5 + (m.ratio > 2.5 ? 0.65 : 0));
    } else if (m.tension < 0.86) {
      m.overload = Math.max(0, m.overload - dt * 1.4);
    }
    m.overload = clamp(m.overload, 0, 1);
    m.maxOverload = Math.max(m.maxOverload, m.overload);
    m.stress = clamp(m.tension * 0.72 + m.overload * 0.28, 0, 1);
    m.maxStress = Math.max(m.maxStress, m.stress);

    // Golden Sweet Spot sparkles & audio feedback
    if (m.inSweet && reel) {
      m.sparkT -= dt;
      if (m.sparkT <= 0) {
        m.sparkT = 0.24;
        g.fx.spark(this.bob.x, this.bob.y + 0.3, this.bob.z, 0xffcf5c, 2, 1.3);
      }
    }
    if (reel) {
      m.tick -= dt;
      if (m.tick <= 0) {
        m.tick = m.inSweet ? 0.075 : 0.095;
        audio.play('reel', { volume: m.inSweet ? 0.42 : 0.32, pitch: (m.inSweet ? 1.15 : 0.9) + m.progress * 0.55 });
      }
    }
    if (m.tension > 0.82 && Math.random() < dt * (2.5 + m.overload * 5)) {
      audio.play('strain', { volume: 0.35 + m.overload * 0.4 });
    }
    g.rig.pl.poseOverride = m.mood === 'jump' && !reel ? 'proud' : reel ? 'reel' : 'fish';
    this._updateRodFlex(dt, m, lean);

    // --- the fish in the water: closer as you win, off to the side when it pulls, away when it runs ---
    const from = g.rig.playerWorld(_a, 0);
    const want = lerp(m.r0, 2.4, m.progress);
    m.r += (want - m.r) * Math.min(1, dt * 2.5);
    if (m.mood === 'side' && !m.next) m.ang += m.dir * screenSide(m.ang) * dt * (0.35 + m.speed * 0.2) * (lean === -m.dir ? 0.3 : 1);
    m.ang += (m.ang0 - m.ang) * dt * 0.15;
    m.ang = clamp(m.ang, m.ang0 - 1.1, m.ang0 + 1.1);
    const px = this.bob.x, pz = this.bob.z;
    const wob = m.mood === 'rest' || m.mood === 'stun' ? 0.14 : m.mood === 'dig' ? 0.1 : 0.45;
    this.bob.x = from.x + Math.sin(m.ang) * m.r + Math.sin(m.time * 3.1) * wob * 0.3;
    this.bob.z = from.z + Math.cos(m.ang) * m.r + Math.cos(m.time * 2.7) * wob * 0.3;
    const deep = m.mood === 'dig' ? 0.65 : m.mood === 'run' ? 0.35 : 0.22;
    this.bob.y = sea.height(this.bob.x, this.bob.z) - deep;
    const vx = this.bob.x - px, vz = this.bob.z - pz;
    if (Math.hypot(vx, vz) > dt * 0.3) m.heading += angDiff(m.heading, Math.atan2(vx, vz)) * Math.min(1, dt * 6);
    if (m.mood === 'run' && Math.random() < dt * 9) g.fx.splash(this.bob.x, this.bob.y + 0.25, this.bob.z, 3, 1.2 + m.lvl * 0.12);
    if (m.mood === 'side' && Math.random() < dt * 6) g.fx.splash(this.bob.x, this.bob.y + 0.25, this.bob.z, 4, 1.5);
    if (m.mood === 'rest' && Math.random() < dt * 0.8) g.fx.ringAt(this.bob.x, this.bob.z, 0.6, 0.6, 0.12);
    if (this.fightShadow) {
      this.fightShadow.visible = m.mood !== 'jump';
      this.fightShadow.position.set(this.bob.x, sea.height(this.bob.x, this.bob.z) - 0.05, this.bob.z);
      this.fightShadow.rotation.y = m.heading;
    }
    if (m.jump) {
      const k = clamp(m.moodT / m.moodDur, 0, 1), f = m.jump.model;
      f.position.set(this.bob.x, sea.height(this.bob.x, this.bob.z) + Math.sin(k * Math.PI) * m.jump.h, this.bob.z);
      f.rotation.set(-Math.cos(k * Math.PI) * 0.9, m.heading, Math.sin(m.time * 8) * 0.25);
      animateFish(f, m.time * 4, 1.6);
    }

    // --- outcomes ---
    if (m.overload >= 1) {
      this._endJump(m);
      this._dropFightShadow();
      G.s.seen[m.sp.id] = true;
      G.s.streak = 0;
      const it = m.known ? 'The ' + m.sp.name : 'It';
      if (m.ratio > 1.2) {
        this._reelIn(m.ratio > 1.5 ? `SNAP! Whatever that was, it needs stronger line (${Math.round(m.kg)} kg+).` : 'The line snapped!', 'snap');
        bus.emit('lineSnap', m);
      } else if (m.hardWall || m.tooStrong) {
        this._reelIn(`${it} was too strong for your rod and tore free.${m.need ? ` A ${m.need.name} will give you the edge.` : ''}`, 'escape');
      } else {
        this._reelIn(`${it} tore free of the hook…`, 'escape');
      }
      return;
    }
    if (m.progress >= 1 && !m.jump) {
      // Double-Ring Gaff finisher ONLY for genuine big game / trophies (>= 5 kg) / Epic+
      if (m.kg >= 15 || m.sp.rarity >= 3 || (m.sc === 2 && m.kg >= 5)) this._startGaff();
      else this._land();
    }
  }

  _startGaff() {
    const m = this.mg, g = this.g;
    const model = buildFish(m.sp);
    model.scale.setScalar(clamp(fishLength(m.sp, m.kg), 0.35, 3.2));
    g.scene.add(model);
    const dur = clamp(1.38 - m.lvl * 0.035 + m.rodTier * 0.02, 0.92, 1.4);
    this.gaff = { model, t: 0, dur, k: 0 };
    this._dropFightShadow();
    this.marker.material = GAFF_STRIKE_MAT;
    this.marker.visible = true;
    this.gaffRing.visible = true;
    this.state = 'gaff'; this.t = 0;
    g.rig.pl.poseOverride = 'strike';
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
    const sc = lerp(2.80, 0.78, clamp(k, 0, 1)) * baseScale;
    this.marker.position.set(this.bob.x, y + 0.14, this.bob.z);
    this.marker.scale.setScalar(sc);

    const perfect = k >= 0.66 && k <= 0.86;
    const good = k >= 0.56 && k <= 0.94;
    // Highlight the golden ring bright green/gold while the strike ring overlaps the target band!
    GAFF_ZONE_MAT.color.setHex(perfect ? 0x9fe870 : good ? 0xffe074 : 0xffcf5c);
    GAFF_ZONE_MAT.opacity = perfect ? 0.95 : 0.76;

    if (input.actionDown || k >= 1.06) {
      this.marker.visible = false;
      this.marker.material = MAT.foam;
      this.gaffRing.visible = false;
      disposeObject(G_.model); this.gaff = null;
      if (input.actionDown && good) {
        if (perfect) {
          m.gaffClean = true;
          m.skillPts += 1.5;
          this._shake(0.11);
          g.fx.spark(this.bob.x, y + 0.45, this.bob.z, 0xffcf5c, 12, 2.8);
          audio.play('qte_ok', { volume: 0.62, pitch: 1.3 });
          this._say('CLEAN GAFF!', '#ffcf5c');
        } else {
          audio.play('qte_ok', { volume: 0.5, pitch: 1.05 });
          this._say('Got it!', '#9fe870');
        }
        this._land();
        return;
      }
      // Soft setback on miss — quick second chance!
      this._say(input.actionDown ? (k < 0.56 ? 'Too soon!' : 'Too late!') : 'Slipped the gaff!', '#ff9a5a');
      m.progress = 0.84;
      m.tension = Math.min(0.82, m.tension + 0.14);
      m.overload = 0;
      this._fightShadow(m.sp, m.kg);
      this.state = 'reel'; this.t = 0;
      this._setMood(m, 'run');
      bus.emit('fishState', this.state);
    }
  }

  _land() {
    const g = this.g, m = this.mg, sea = g.sea;
    const model = buildFish(m.sp);
    const len = clamp(fishLength(m.sp, m.kg), 0.35, 3.2);
    model.scale.setScalar(len);
    g.scene.add(model);
    this.landed = { model, len, x0: this.bob.x, y0: sea.height(this.bob.x, this.bob.z), z0: this.bob.z };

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
      disposeObject(S.model); this.show = null;
      g.hud.clearCatchLabel();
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
    this.bobber.visible = this.state !== 'landing';
    const m = this.state === 'reel' ? this.mg : null;
    const redK = m ? clamp((m.tension - m.sweetHi) / Math.max(0.08, 1 - m.sweetHi), 0, 1) : 0;
    const sweetK = m && m.inSweet && m.reeling ? 0.65 : 0;
    if (redK > 0 || sweetK > 0 || this._lineHot) {
      _lc.setHex(UPGRADE_BY_ID.line.tiers[G.s.up.line].col);
      if (redK > 0) _lc.lerp(_red, clamp(redK * 0.9 + (m?.overload ?? 0) * 0.4, 0, 1));
      else if (sweetK > 0) _lc.lerp(_gold, sweetK);
      this.lineMat.color.copy(_lc);
      this._lineHot = redK > 0 || sweetK > 0;
    }
    const pos = this.line.geometry.attributes.position;
    const taut = this.state === 'reel' || this.state === 'bite' || this.state === 'landing';
    const tension = m ? m.tension : 0;
    const sag = taut ? 0.18 * (1 - clamp(tension, 0, 1)) : Math.min(2.5, Math.hypot(b.x - tip.x, b.z - tip.z) * 0.12);
    const vibAmp = m && redK > 0.1 ? (0.015 + (m.overload ?? 0) * 0.04) : 0;
    const vibT = (m?.time ?? 0) * 58;
    for (let i = 0; i < LINE_PTS; i++) {
      const k = i / (LINE_PTS - 1);
      const arch = Math.sin(k * Math.PI);
      const vib = vibAmp > 0 ? Math.sin(vibT + i * 1.9) * vibAmp * arch : 0;
      pos.setXYZ(i, lerp(tip.x, b.x, k) + vib, lerp(tip.y, b.y + 0.3, k) - arch * sag, lerp(tip.z, b.z, k) - vib);
    }
    pos.needsUpdate = true;
  }
}
