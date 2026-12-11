// Rod fishing: cast -> wait -> bite -> hook -> reel minigame -> land.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { buildFish, fishLength, animateFish } from '../models/fishmodel.js';
import { G, rollSpecies, rollWeight, addCatch, fishLevel, sizeClass, activeRig, streakMult } from './state.js';
import { UPGRADE_BY_ID } from '../data/upgrades.js';
import { HARBOUR_R } from '../data/zones.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, rand, hashStr, TAU } from '../util.js';

const BEHAVIOR = { slim: 'darter', eel: 'erratic', serpent: 'erratic', flat: 'sinker', ray: 'sinker', puffer: 'floater', jelly: 'floater', horse: 'floater', shark: 'tank', bill: 'darter', deep: 'calm', angler: 'sinker', squid: 'erratic', octo: 'tank', levi: 'tank', kraken: 'tank' };
export function behaviorOf(sp) {
  return BEHAVIOR[sp.shape] ?? ['calm', 'darter', 'sinker', 'floater', 'erratic'][hashStr(sp.id) % 5];
}

// How far past the rod a fish may be (fishLevel - rod power). Up to EASY it fights fair; up to REACH it
// is hard work (the strain creeps up even while you hold it); beyond REACH the rod cannot land it at all.
export const ROD_EASY = 0.8, ROD_REACH = 1.8;
// The cheapest rod that can land this species.
export const rodNeeded = (sp) => UPGRADE_BY_ID.rod.tiers.find((t) => t.power >= fishLevel(sp) - ROD_REACH) ?? null;

const LINE_PTS = 14;
const _red = new THREE.Color(0xff3a2a), _lc = new THREE.Color();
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
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 14).rotateX(-Math.PI / 2), MAT.foam);
    this.marker.visible = false; this.marker.renderOrder = 3;
    game.scene.add(this.marker);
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
    if (!force && (this.state === 'reel' || this.state === 'landing')) return;
    if (this.landed) { disposeObject(this.landed.model); this.landed = null; }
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

  _reelIn(msg, sound) {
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
        if (Math.abs(ship.speed) > (this.g.nets?.out ? 4.5 : 3)) { this.stop(); bus.emit('hint', 'Too fast to fish.'); break; }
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
          if (g.ashore ? g.town.isLand(tx, tz) : g.world.collide(tx, tz, 0.4)) { this._reelIn(g.ashore ? 'Cast into the water.' : 'You can\'t cast onto that.', 'error'); break; }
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
          this.nibbles = Math.random() < 0.55 ? (Math.random() < 0.3 ? 2 : 1) : 0;
          this.nibT = this.wait * rand(0.35, 0.6);
          bus.emit('fishState', this.state);
        }
        break;
      }
      case 'waiting': {
        this._floatBob(dt);
        const from = ship.playerWorld(_a, 0);
        if (Math.hypot(this.bob.x - from.x, this.bob.z - from.z) > st.cast * 1.7 + 4) { this._reelIn('The line pulled tight — reeling in.', 'reel'); break; }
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
            const extraLuck = rig.luck * (lowLight ? rig.nightMult : 1) + (this.perfectCast ? 0.25 : 0) + (this.spot ? (this.spot.gold ? 1.4 : 0.5) : 0);
            sp = rollSpecies({ zone: g.world.info.zone.id, method: 'rod', harbour: G.s.done.q50 ? null : this.harbour, hour: G.s.time, weather: g.weather.type, luck: st.luck + extraLuck, want: g.quests?.wantedFish });
          }
          if (!sp) { this.wait = this.t + 4; break; }
          const wBoost = rig.weightBoost + (this.perfectCast ? 0.18 : 0) + Math.min(0.15, (G.s.streak ?? 0) * 0.03);
          this.hook = { sp, kg: rollWeight(sp, Math.random, wBoost), perfect: this.perfectCast, fromMythic: !!(this.mythicSpot && sp === this.mythicSpot.sp) };
          this.state = 'bite'; this.t = 0;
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
          disposeObject(f.model); this.landed = null;
          this.bobber.visible = false; this.line.visible = false;
          G.s.streak = (G.s.streak ?? 0) + 1;
          const valMult = streakMult(G.s.streak);
          const res = addCatch(this.hook.sp, this.hook.kg, { basket: this.g.ashore, valMult });
          if (this.spot) g.world.useHotspot(this.spot);
          if (this.hook.fromMythic) g.world.useMythicSpot();
          bus.emit('catch', { sp: this.hook.sp, kg: this.hook.kg, ...res, method: 'rod', perfect: this.hook.perfect, streak: G.s.streak });
          if (this.harbour && G.s.boat && !G.s.flags.tHarbourFish) { G.s.flags.tHarbourFish = true; bus.emit('hint', 'Harbour fish run small and fetch half price. The real fish are out past the pier head.'); }
          pl.poseOverride = 'cheer';
          this.state = 'cheer'; this.t = 0;
        }
        break;
      }
      case 'cheer':
        if (this.t > 1.1) { pl.poseOverride = null; pl.mode = 'walk'; this.state = 'ready'; this.hook = null; bus.emit('fishState', this.state); }
        break;
    }
    this._drawLine();
  }

  _floatBob(dt) {
    const sea = this.g.sea, b = this.bob;
    b.dip = Math.max(0, b.dip - dt * 0.7);
    b.y = sea.height(b.x, b.z) - b.dip;
  }

  _startReel() {
    const g = this.g, st = g.rig.stats, { sp, kg } = this.hook;
    const lvl = fishLevel(sp), gap = lvl - st.rodPower;
    const sc = sizeClass(sp, kg);
    const ratio = kg / st.lineKg;
    const tooStrong = gap > ROD_REACH;
    this.mg = {
      sp, kg, behavior: behaviorOf(sp), lvl, gap, ratio, tooStrong, need: tooStrong ? rodNeeded(sp) : null,
      zone: clamp(0.27 - gap * 0.034, 0.1, 0.38) * (sc === 2 ? 0.9 : 1),
      p: 0.3, pv: 0, f: 0.4, fv: 0, ft: 0.5, fTimer: 0,
      speed: 0.42 + lvl * 0.065 + Math.max(0, gap) * 0.09,
      progress: 0.32, stress: 0, inZone: false, running: false,
      gain: 0.24 / (1 + lvl * 0.05 + sc * 0.15), loss: 0.15 + Math.max(0, gap) * 0.03,
      qte: null, qteTimer: rand(3, 5), qteOn: sp.rarity >= 2 || gap > 1.5,
      frenzy: 0, frenzied: false, time: 0, tick: 0, flash: 0, known: !!G.s.journal[sp.id],
    };
    this.state = 'reel'; this.t = 0;
    g.rig.pl.poseOverride = 'reel';
    audio.play('hook');
    bus.emit('fishState', this.state);
    if (ratio > 2.5) bus.emit('hint', 'This one is far too heavy for your line!');
    else if (tooStrong) bus.emit('hint', `This one is too strong for your ${UPGRADE_BY_ID.rod.tiers[G.s.up.rod].name}.${this.mg.need ? ` It needs a ${this.mg.need.name} from the Tackle Shop.` : ''}`);
  }

  _reel(dt, input) {
    const g = this.g, m = this.mg, sea = g.sea;
    m.time += dt;
    // --- fish AI ---
    m.fTimer -= dt;
    const fr = m.frenzy > 0 ? 1.4 : 1;
    if (m.fTimer <= 0) {
      switch (m.behavior) {
        case 'calm': m.ft = clamp(m.f + rand(-0.3, 0.3), 0.05, 0.95); m.fTimer = rand(0.9, 1.8); break;
        case 'darter': m.ft = rand(0.05, 0.95); m.fTimer = rand(0.8, 1.7); m.dash = 2.2; break;
        case 'sinker': m.ft = Math.random() < 0.7 ? rand(0.03, 0.4) : rand(0.5, 0.95); m.fTimer = rand(0.7, 1.6); break;
        case 'floater': m.ft = Math.random() < 0.7 ? rand(0.6, 0.97) : rand(0.05, 0.5); m.fTimer = rand(0.7, 1.6); break;
        case 'erratic': m.ft = rand(0.03, 0.97); m.fTimer = rand(0.3, 0.8); break;
        case 'tank': m.ft = clamp(m.f + rand(-0.45, 0.45), 0.05, 0.95); m.fTimer = rand(1.1, 2.0); break;
      }
      m.fTimer /= fr;
    }
    const sp = m.speed * fr * (m.dash ? m.dash : 1);
    if (m.dash) m.dash = Math.max(1, m.dash - dt * 3);
    m.fv += ((m.ft - m.f) * 9 * sp - m.fv * 5) * dt;
    m.f = clamp(m.f + m.fv * dt, 0, 1);
    // --- player's catch zone ---
    m.pv += (input.action ? 3.6 : -3.0) * dt;
    m.pv *= Math.exp(-dt * 2.2);
    m.p += m.pv * dt;
    const half = m.zone / 2;
    if (m.p < half) { m.p = half; m.pv = Math.abs(m.pv) * 0.25; }
    if (m.p > 1 - half) { m.p = 1 - half; m.pv = -Math.abs(m.pv) * 0.25; }
    m.inZone = Math.abs(m.f - m.p) <= half;
    // --- progress + strain ---
    // Strain is the only way to lose a fish: when it reaches the top, the fish is gone (the line snaps
    // if it was too heavy for it, otherwise the hook tears free). Progress only says how close it is to the boat.
    const heavy = Math.max(0, m.ratio - 1);
    // a fish beyond your rod pulls harder than you can hold, even in the zone
    const pull = Math.max(0, m.gap - ROD_EASY) * 0.12 + (m.tooStrong ? 0.24 + (m.gap - ROD_REACH) * 0.08 : 0);
    if (m.inZone) {
      m.progress += m.gain * dt;
      m.stress += (pull - 0.22) * dt;
      m.tick -= dt; if (m.tick <= 0) { m.tick = 0.09; audio.play('reel', { volume: 0.35, pitch: 0.9 + m.progress * 0.6 }); }
    } else {
      m.progress -= m.loss * dt;
      // out of the zone the fish takes line; once it has run all the way out (progress at 0) it pulls on the hook itself
      m.stress += ((0.24 + Math.max(0, m.gap) * 0.05) * (0.8 + 0.4 * clamp(m.ratio, 0, 2)) * (m.running ? 1.8 : 1) + pull) * dt;
    }
    m.running = m.progress <= 0;
    m.progress = clamp(m.progress, 0, m.tooStrong ? 0.9 : 1); // a rod that is too weak never gets it to the boat
    m.stress += heavy * 0.09 * dt + (m.ratio > 2.5 ? 0.35 * dt : 0);
    m.stress = Math.max(0, m.stress);
    if (m.stress > 0.7 && Math.random() < dt * (2 + m.stress * 3)) audio.play('strain', { volume: 0.3 + m.stress * 0.3 });
    // --- QTE jerks ---
    m.flash = m.flash > 0 ? Math.max(0, m.flash - dt * 3) : Math.min(0, m.flash + dt * 3);
    if (m.qteOn) {
      if (m.qte) {
        m.qte.t -= dt;
        const key = input.qteLeft ? 'A' : input.qteRight ? 'D' : null;
        if (key) {
          if (key === m.qte.key) {
            m.progress += 0.10; m.stress = Math.max(0, m.stress - 0.16); m.flash = 1; audio.play('qte_ok');
            g.fx.splash(this.bob.x, sea.height(this.bob.x, this.bob.z) + 0.15, this.bob.z, 8, 2.2);
          } else { m.progress -= 0.11; m.stress += 0.16; m.flash = -1; audio.play('qte_fail'); }
          m.qte = null; m.qteTimer = rand(3, 5.2) / (1 + m.sp.rarity * 0.12);
        } else if (m.qte.t <= 0) { m.progress -= 0.13; m.stress += 0.18; m.flash = -1; m.qte = null; m.qteTimer = rand(3, 5.2) / (1 + m.sp.rarity * 0.12); audio.play('qte_fail'); }
      } else {
        m.qteTimer -= dt;
        if (m.qteTimer <= 0) { m.qte = { key: Math.random() < 0.5 ? 'A' : 'D', t: Math.max(0.62, 1.02 - m.sp.rarity * 0.06), max: Math.max(0.62, 1.02 - m.sp.rarity * 0.06) }; g.fx.splash(this.bob.x, sea.height(this.bob.x, this.bob.z), this.bob.z, 6, 2.4); audio.play('splash', { volume: 0.5 }); }
      }
    }
    if (m.sp.rarity >= 4 && !m.frenzied && m.progress > 0.6) { m.frenzied = true; m.frenzy = 4.5; bus.emit('hint', `The ${m.known ? m.sp.name : 'fish'} is thrashing!`); audio.play('bigsplash'); }
    m.frenzy = Math.max(0, m.frenzy - dt);

    // world feedback: bobber darts around, splashes
    const from = g.rig.playerWorld(_a, 0);
    const dx = this.bob.x - from.x, dz = this.bob.z - from.z, d = Math.hypot(dx, dz) || 1;
    const want = lerp(Math.max(3, d), 2.5, m.progress * dt * 0.6);
    const side = Math.sin(m.time * (2 + m.speed * 2)) * (1.2 + m.speed);
    this.bob.x += ((-dz / d) * side + (dx / d) * (want - d) * 2) * dt;
    this.bob.z += ((dx / d) * side + (dz / d) * (want - d) * 2) * dt;
    this.bob.y = sea.height(this.bob.x, this.bob.z) - 0.25;
    if (Math.random() < dt * (2 + m.speed * 3)) g.fx.splash(this.bob.x, this.bob.y + 0.3, this.bob.z, 3, 1.4 + m.lvl * 0.15);

    // --- outcomes ---
    if (m.stress >= 1) {
      G.s.seen[m.sp.id] = true;
      G.s.streak = 0;
      const it = m.known ? 'The ' + m.sp.name : 'It';
      if (m.ratio > 1.2) {
        this._reelIn(m.ratio > 1.5 ? `SNAP! Whatever that was, it needs stronger line (${Math.round(m.kg)} kg+).` : 'The line snapped!', 'snap');
        bus.emit('lineSnap', m);
      } else if (m.tooStrong) {
        this._reelIn(`${it} was too strong for your rod and tore free.${m.need ? ` A ${m.need.name} could hold it.` : ''}`, 'escape');
      } else this._reelIn(`${it} tore free of the hook…`, 'escape');
      return;
    }
    if (m.progress >= 1) {
      const model = buildFish(m.sp);
      const len = clamp(fishLength(m.sp, m.kg), 0.35, 3.2);
      model.scale.setScalar(len);
      g.scene.add(model);
      this.landed = { model, x0: this.bob.x, y0: sea.height(this.bob.x, this.bob.z), z0: this.bob.z };
      g.fx.splash(this.bob.x, this.landed.y0 + 0.2, this.bob.z, 14 + m.lvl * 2, 3 + m.lvl * 0.3);
      audio.play(m.kg > 20 ? 'bigsplash' : 'splash');
      this.state = 'landing'; this.t = 0; this.mg = null;
      if (this.shadow) { this.shadow.dead = true; this.shadow = null; }
      bus.emit('fishState', this.state);
    }
  }

  _drawLine() {
    if (!this.line.visible) return;
    const tip = this.g.rig.rodTipWorld(_a);
    const b = this.bob;
    this.bobber.position.set(b.x, b.y, b.z);
    this.bobber.visible = this.state !== 'landing';
    // the line glows red as the strain nears breaking point
    const strain = this.state === 'reel' && this.mg ? clamp((this.mg.stress - 0.45) / 0.5, 0, 1) : 0;
    if (strain > 0 || this._lineHot) {
      _lc.setHex(UPGRADE_BY_ID.line.tiers[G.s.up.line].col).lerp(_red, strain);
      this.lineMat.color.copy(_lc); this._lineHot = strain > 0;
    }
    const pos = this.line.geometry.attributes.position;
    const taut = this.state === 'reel' || this.state === 'bite' || this.state === 'landing';
    const sag = taut ? 0.15 * (1 - strain) : Math.min(2.5, Math.hypot(b.x - tip.x, b.z - tip.z) * 0.12);
    for (let i = 0; i < LINE_PTS; i++) {
      const k = i / (LINE_PTS - 1);
      pos.setXYZ(i, lerp(tip.x, b.x, k), lerp(tip.y, b.y + 0.3, k) - Math.sin(k * Math.PI) * sag, lerp(tip.z, b.z, k));
    }
    pos.needsUpdate = true;
  }
}
