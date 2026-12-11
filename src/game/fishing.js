// Rod fishing: cast -> wait -> bite -> hook -> reel minigame -> land.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { buildFish, buildFishShadow, fishLength, animateFish } from '../models/fishmodel.js';
import { G, rollSpecies, rollWeight, addCatch, fishLevel, sizeClass, activeRig, streakMult } from './state.js';
import { UPGRADE_BY_ID } from '../data/upgrades.js';
import { HARBOUR_R } from '../data/zones.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, rand, hashStr, TAU, angDiff } from '../util.js';

const BEHAVIOR = { slim: 'darter', eel: 'erratic', serpent: 'erratic', flat: 'sinker', ray: 'sinker', puffer: 'floater', jelly: 'floater', horse: 'floater', shark: 'tank', bill: 'darter', deep: 'calm', angler: 'sinker', squid: 'erratic', octo: 'tank', levi: 'tank', kraken: 'tank' };
export function behaviorOf(sp) {
  return BEHAVIOR[sp.shape] ?? ['calm', 'darter', 'sinker', 'floater', 'erratic'][hashStr(sp.id) % 5];
}

// How far past the rod a fish may be (fishLevel - rod power). Up to EASY it fights fair; up to REACH it
// is hard work (the strain creeps up even while you hold it); beyond REACH the rod cannot land it at all.
export const ROD_EASY = 0.8, ROD_REACH = 1.8;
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
// A fight where the line never came near breaking pays this much more.
export const CLEAN_BONUS = 1.2;
const FIGHT_SHADOW = new THREE.MeshBasicMaterial({ color: 0x04121c, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
// Which way a step of +angle round the angler moves the fish on screen (+1 right, -1 left). Screen x grows
// with (x - z) under the isometric camera, so the tangent (cos a, -sin a) moves it by cos a + sin a.
const screenSide = (a) => (Math.cos(a) + Math.sin(a) >= 0 ? 1 : -1);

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

  _cleanup() {
    if (this.landed) { disposeObject(this.landed.model); this.landed = null; }
    if (this.gaff) { disposeObject(this.gaff.model); this.gaff = null; }
    if (this.show) { disposeObject(this.show.model); this.show = null; this.g.hud.clearCatchLabel(); }
    if (this.mg?.jump) { disposeObject(this.mg.jump.model); this.mg.jump = null; }
    this._dropFightShadow();
    this.marker.visible = false;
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
          this.bobber.visible = false; this.line.visible = false;
          G.s.streak = (G.s.streak ?? 0) + 1;
          const valMult = streakMult(G.s.streak) * (this.hook.clean ? CLEAN_BONUS : 1);
          const res = addCatch(this.hook.sp, this.hook.kg, { basket: this.g.ashore, valMult });
          if (this.spot) g.world.useHotspot(this.spot);
          if (this.hook.fromMythic) g.world.useMythicSpot();
          bus.emit('catch', { sp: this.hook.sp, kg: this.hook.kg, ...res, method: 'rod', perfect: this.hook.perfect, clean: this.hook.clean, streak: G.s.streak, shown: true });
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

  _floatBob(dt) {
    const sea = this.g.sea, b = this.bob;
    b.dip = Math.max(0, b.dip - dt * 0.7);
    b.y = sea.height(b.x, b.z) - b.dip;
  }

  // ---- the fight ------------------------------------------------------------------
  // Phase C (11 Dec 2026): the fight happens in the world, not in a window. The fish has moods you can read
  // off the water: it rests (reel!), runs (let it take line), pulls to one side (lean the rod the other way
  // with A / D), jumps (let go until it is back in) or digs in for the bottom (short pulls). How close it is
  // shows as how close the float is; the strain shows on the line, which reddens, and in the creak of the rod.
  // Strain is still the only way to lose it (fishing-balance rule).
  _startReel() {
    const g = this.g, st = g.rig.stats, { sp, kg } = this.hook;
    const lvl = fishLevel(sp), gap = lvl - st.rodPower;
    const sc = sizeClass(sp, kg);
    const ratio = kg / st.lineKg;
    const tooStrong = gap > ROD_REACH;
    const from = g.rig.playerWorld(_a, 0);
    const dx = this.bob.x - from.x, dz = this.bob.z - from.z;
    // a quick strike sets the hook well: the fish starts a little closer and calmer
    const quick = clamp(1 - this.t / Math.max(0.2, this.window), 0, 1);
    this.mg = {
      sp, kg, behavior: behaviorOf(sp), lvl, gap, ratio, tooStrong, need: tooStrong ? rodNeeded(sp) : null, sc,
      speed: 0.42 + lvl * 0.065 + Math.max(0, gap) * 0.09,
      progress: 0.08 + quick * 0.1, stress: 0, maxStress: 0, reeling: false,
      gain: 0.1 / (1 + lvl * 0.06 + sc * 0.2),
      mood: 'rest', moodT: 0, moodDur: 0.8, next: null, tellT: 0, dir: 1,
      r0: Math.max(4, Math.hypot(dx, dz)), r: Math.max(4, Math.hypot(dx, dz)), ang0: Math.atan2(dx, dz), ang: Math.atan2(dx, dz),
      heading: 0, jump: null, bowed: true, frenzy: 0, frenzied: false, time: 0, tick: 0, known: !!G.s.journal[sp.id],
    };
    this.state = 'reel'; this.t = 0;
    g.rig.pl.poseOverride = 'reel';
    audio.play('hook');
    if (quick > 0.6) this._say('Hooked!', '#ffcf5c');
    this._fightShadow(sp, kg);
    bus.emit('fishState', this.state);
    if (ratio > 2.5) bus.emit('hint', 'This one is far too heavy for your line!');
    else if (tooStrong) bus.emit('hint', `This one is too strong for your ${UPGRADE_BY_ID.rod.tiers[G.s.up.rod].name}.${this.mg.need ? ` It needs a ${this.mg.need.name} from the Tackle Shop.` : ''}`);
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

  // A short word over the fish (in the world, where you are looking).
  _say(text, col) {
    const p = this.g.gfx.worldToScreen(_b.set(this.bob.x, this.bob.y + 1.2, this.bob.z));
    this.g.hud.floater(text, p.x, p.y - 20, col);
  }

  _pickMood(m) {
    const w = MOODS[m.behavior] ?? MOODS.calm;
    const canJump = JUMPERS.has(m.sp.shape) && m.lvl >= 1;
    const opts = Object.entries(w).filter(([k]) => k !== 'jump' || canJump).filter(([k]) => k !== m.mood || k === 'rest');
    let tot = 0; for (const [, v] of opts) tot += v;
    let r = Math.random() * tot, pick = 'rest';
    for (const [k, v] of opts) { r -= v; if (r <= 0) { pick = k; break; } }
    return pick;
  }
  _setMood(m, mood) {
    const short = m.behavior === 'erratic';
    m.mood = mood; m.moodT = 0;
    m.moodDur = mood === 'rest' ? rand(1.3, 2.6) : mood === 'run' ? rand(1.0, m.behavior === 'darter' ? 2.8 : 2.0) : mood === 'side' ? (short ? rand(0.5, 0.9) : rand(0.8, 1.6)) : mood === 'dig' ? rand(1.4, 2.4) : 1.0;
    if (mood === 'side') m.dir = Math.random() < 0.5 ? -1 : 1;
    if (mood === 'jump') this._startJump(m);
    const n = (TOLD[mood] = (TOLD[mood] ?? 0) + 1), full = n <= 3;
    const word = {
      rest: full ? 'Resting: reel!' : 'Reel!',
      run: full ? 'Runs: let it go!' : 'Runs!',
      side: m.dir < 0 ? (full ? 'Pulls left: hold D!' : 'Left: D!') : (full ? 'Pulls right: hold A!' : 'Right: A!'),
      jump: full ? 'Jumps: let go!' : 'Jump!',
      dig: full ? 'Digs in: short pulls!' : 'Digs in!',
    }[mood];
    this._say(word, MOOD_COL[mood]);
  }
  _startJump(m) {
    const model = buildFish(m.sp);
    model.scale.setScalar(clamp(fishLength(m.sp, m.kg), 0.35, 3.2));
    this.g.scene.add(model);
    m.jump = { model, h: clamp(1.2 + fishLength(m.sp, m.kg) * 0.6, 1.2, 3.2) };
    m.bowed = true;
    this.g.fx.splash(this.bob.x, this.bob.y + 0.3, this.bob.z, 14, 2.8);
    audio.play('splash');
  }
  _endJump(m) {
    if (!m.jump) return;
    disposeObject(m.jump.model); m.jump = null;
    this.g.fx.splash(this.bob.x, this.bob.y + 0.3, this.bob.z, 16, 3);
    audio.play(m.kg > 20 ? 'bigsplash' : 'splash');
    if (m.bowed) { m.progress += 0.06; m.stress = Math.max(0, m.stress - 0.1); this._say('Nicely done!', '#9fe870'); }
  }

  _reel(dt, input) {
    const g = this.g, m = this.mg, sea = g.sea;
    m.time += dt; m.moodT += dt;
    const reel = !!input.action;
    m.reeling = reel;
    // --- moods: a short tell (a swirl on the water) before anything sudden ---
    if (m.next) {
      m.tellT -= dt;
      if (m.tellT <= 0) { this._setMood(m, m.next); m.next = null; }
    } else if (m.moodT >= m.moodDur && m.mood !== 'jump') {
      const nx = this._pickMood(m);
      if (nx === 'rest') this._setMood(m, 'rest');
      else { m.next = nx; m.tellT = 0.45; g.fx.ringAt(this.bob.x, this.bob.z, 1.2, 0.9, 0.3); }
    }
    if (m.mood === 'jump' && m.moodT >= m.moodDur) { this._endJump(m); this._setMood(m, 'rest'); }
    if (m.sp.rarity >= 4 && !m.frenzied && m.progress > 0.6) { m.frenzied = true; m.frenzy = 4.5; m.next = null; this._setMood(m, 'run'); bus.emit('hint', `The ${m.known ? m.sp.name : 'fish'} is thrashing!`); audio.play('bigsplash'); }
    m.frenzy = Math.max(0, m.frenzy - dt);
    const fr = m.frenzy > 0 ? 1.5 : 1;

    // --- what your hands do against what the fish does ---
    const heavy = Math.max(0, m.ratio - 1);
    const pull = Math.max(0, m.gap - ROD_EASY) * 0.12 + (m.tooStrong ? 0.24 + (m.gap - ROD_REACH) * 0.08 : 0); // a fish beyond your rod pulls harder than you can hold
    const lean = (input.left ? -1 : 0) + (input.right ? 1 : 0);     // A = -1, D = +1
    let dp = 0, ds = 0;
    switch (m.next ? 'tell' : m.mood) {
      case 'rest': dp = reel ? m.gain * 1.5 : -0.01; ds = reel ? pull - 0.12 : -0.2; break;
      case 'tell': dp = reel ? m.gain * 0.8 : 0; ds = reel ? pull : -0.12; break;
      case 'run': {
        const k = (0.6 + m.speed * 0.5) * fr;
        if (reel) { dp = -0.02; ds = (0.55 + Math.max(0, m.gap) * 0.06) * (0.8 + 0.4 * clamp(m.ratio, 0, 2)) * fr + pull; }
        else { dp = -0.1 * k; ds = -0.18 + pull * 0.5; }
        if (m.progress <= 0) ds += 0.4; // it has taken all the line there is
        break;
      }
      case 'side': {
        const ok = lean === -m.dir;   // lean the rod against the pull
        dp = ok && reel ? m.gain * 0.7 : ok ? 0 : -0.03;
        ds = ok ? (reel ? pull - 0.05 : -0.12) : 0.42 * fr + pull;
        break;
      }
      case 'jump': if (reel) { m.bowed = false; ds = 1.3; } else ds = -0.25; break;
      case 'dig': dp = reel ? m.gain * 0.45 : -0.01; ds = reel ? 0.22 + pull : -0.16; break;
    }
    m.progress += dp * dt;
    m.stress += (ds + heavy * 0.09 + (m.ratio > 2.5 ? 0.35 : 0)) * dt;
    m.progress = clamp(m.progress, 0, m.tooStrong ? 0.9 : 1); // a rod that is too weak never gets it to the boat
    m.stress = Math.max(0, m.stress);
    m.maxStress = Math.max(m.maxStress, m.stress);
    if (reel) { m.tick -= dt; if (m.tick <= 0) { m.tick = 0.09; audio.play('reel', { volume: 0.35, pitch: 0.9 + m.progress * 0.6 }); } }
    if (m.stress > 0.6 && Math.random() < dt * (2 + m.stress * 3)) audio.play('strain', { volume: 0.3 + m.stress * 0.3 });
    g.rig.pl.poseOverride = m.mood === 'jump' && !reel ? 'proud' : reel ? 'reel' : 'fish';

    // --- the fish in the water: closer as you win, off to the side when it pulls, away when it runs ---
    const from = g.rig.playerWorld(_a, 0);
    const want = lerp(m.r0, 2.4, m.progress);
    m.r += (want - m.r) * Math.min(1, dt * 2.5);
    if (m.mood === 'side' && !m.next) m.ang += m.dir * screenSide(m.ang) * dt * (0.35 + m.speed * 0.2) * (lean === -m.dir ? 0.3 : 1);
    m.ang += (m.ang0 - m.ang) * dt * 0.15;
    m.ang = clamp(m.ang, m.ang0 - 1.1, m.ang0 + 1.1);
    const px = this.bob.x, pz = this.bob.z;
    const wob = m.mood === 'rest' ? 0.15 : m.mood === 'dig' ? 0.1 : 0.45;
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
    if (m.stress >= 1) {
      this._endJump(m);
      this._dropFightShadow();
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
    if (m.progress >= 1 && !m.jump) {
      // big fish come up beside the boat and have to be gaffed (or netted) at the right moment
      if (m.sc >= 1 || m.kg >= 6 || m.sp.rarity >= 3) this._startGaff();
      else this._land();
    }
  }

  _startGaff() {
    const m = this.mg, g = this.g;
    const model = buildFish(m.sp);
    model.scale.setScalar(clamp(fishLength(m.sp, m.kg), 0.35, 3.2));
    g.scene.add(model);
    this.gaff = { model, t: 0, dur: clamp(1.25 - m.lvl * 0.04, 0.8, 1.25) };
    this._dropFightShadow();
    this.marker.visible = true;
    this.state = 'gaff'; this.t = 0;
    g.rig.pl.poseOverride = 'strike';
    this._say((TOLD.gaff = (TOLD.gaff ?? 0) + 1) <= 3 ? 'Gaff it when the ring closes! (SPACE)' : 'Gaff! (SPACE)', '#ffcf5c');
    audio.play('splash');
  }
  _gaff(dt, input) {
    const G_ = this.gaff, m = this.mg, g = this.g, sea = g.sea;
    G_.t += dt;
    const k = G_.t / G_.dur, y = sea.height(this.bob.x, this.bob.z);
    G_.model.position.set(this.bob.x, y + 0.15, this.bob.z);
    G_.model.rotation.set(0, m.heading + Math.sin(G_.t * 9) * 0.3, Math.PI / 2 * 0.85);
    animateFish(G_.model, G_.t * 5, 1.4);
    // the ring closes in on the fish; strike while it is on the fish
    const sc = lerp(3.2, 0.2, clamp(k, 0, 1)) * clamp(fishLength(m.sp, m.kg), 0.6, 3);
    this.marker.position.set(this.bob.x, y + 0.12, this.bob.z);
    this.marker.scale.setScalar(sc);
    const good = k > 0.62 && k < 0.92;
    if (input.actionDown || k >= 1.05) {
      this.marker.visible = false;
      disposeObject(G_.model); this.gaff = null;
      if (input.actionDown && good) { this._say('Got it!', '#9fe870'); this._land(); return; }
      // missed: it shakes off the gaff and runs
      this._say(input.actionDown ? (k <= 0.62 ? 'Too soon!' : 'Too late!') : 'It got away from the gaff!', '#ff9a5a');
      m.progress = 0.7; m.stress = Math.min(0.95, m.stress + 0.22); m.maxStress = Math.max(m.maxStress, m.stress);
      this._fightShadow(m.sp, m.kg);
      this.state = 'reel'; this.t = 0;
      this._setMood(m, 'run');
    }
  }

  _land() {
    const g = this.g, m = this.mg, sea = g.sea;
    const model = buildFish(m.sp);
    const len = clamp(fishLength(m.sp, m.kg), 0.35, 3.2);
    model.scale.setScalar(len);
    g.scene.add(model);
    this.landed = { model, len, x0: this.bob.x, y0: sea.height(this.bob.x, this.bob.z), z0: this.bob.z };
    this.hook.clean = m.maxStress < 0.5; // never near breaking: a perfect catch, worth more
    g.fx.splash(this.bob.x, this.landed.y0 + 0.2, this.bob.z, 14 + m.lvl * 2, 3 + m.lvl * 0.3);
    audio.play(m.kg > 20 ? 'bigsplash' : 'splash');
    this._dropFightShadow();
    this.state = 'landing'; this.t = 0; this.mg = null;
    if (this.shadow) { this.shadow.dead = true; this.shadow = null; }
    bus.emit('fishState', this.state);
  }

  // The catch moment: held up over your head, its name and numbers floating over it in the world.
  // The full show the first time you land a species and for anything rare, a short one otherwise; a click skips.
  _startShow(res) {
    const g = this.g, sp = this.hook.sp, kg = this.hook.kg;
    const full = res.isNew || sp.rarity >= 2;
    this.show = { model: this.landed.model, len: this.landed.len, dur: full ? 2.8 : 1.1, full };
    this.landed = null;
    this.show.hold = clamp(this.show.len, 1.1, 1.8); // shown a little larger than life when small, so you can see what you caught
    this.show.model.scale.setScalar(this.show.hold);
    g.hud.catchLabel({ sp, kg, item: res.item, isNew: res.isNew, record: res.record, ok: res.ok, perfect: this.hook.perfect, clean: this.hook.clean, streak: G.s.streak, full });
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
