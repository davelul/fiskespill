// Big game and sea monsters, and the harpoon used to hunt them.
// Creatures roam near the boat; hostile ones circle and ram the hull.

import * as THREE from 'three';
import { Builder, disposeObject } from '../render/builder.js';
import { buildFish, buildFishShadow, fishLength, animateFish } from '../models/fishmodel.js';
import { FISH_BY_ID } from '../data/fish.js';
import { G, rollSpecies, rollWeight, addCatch, fishLevel, speciesIn, crewLevel } from './state.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { clamp, lerp, rand, angDiff, TAU, damp } from '../util.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3();

// Big game reads darker than the ambient fish shadows; things that bite get a red cast.
const PREY_SHADOW = new THREE.MeshBasicMaterial({ color: 0x041722, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
const HOSTILE_SHADOW = new THREE.MeshBasicMaterial({ color: 0x2a0612, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide });

export class Hunt {
  constructor(game) {
    this.g = game;
    this.creatures = [];
    this.spawnT = 30;
    this.state = 'off'; // off | ready | charge | flying | fight
    this.power = 0; this.reload = 0; this.t = 0;
    this.fight = null;
    this.crewT = 4;
    const bb = new Builder();
    bb.push().rotX(Math.PI / 2); bb.cyl(0, -0.8, 0, 0.05, 0.05, 1.6, 0xd0d6da, 4); bb.cyl(0, 0.8, 0, 0.14, 0, 0.4, 0xb0b8c0, 4); bb.pop();
    this.bolt = bb.mesh(); this.bolt.visible = false;
    game.scene.add(this.bolt);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    this.rope = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xd9c79a, toneMapped: false }));
    this.rope.frustumCulled = false; this.rope.visible = false;
    game.scene.add(this.rope);
  }

  get active() { return this.state !== 'off'; }

  equip() {
    const ship = this.g.ship;
    if (!ship.stats.harpoon) { bus.emit('hint', 'You need a harpoon. The tackle shop sells them.'); return false; }
    if (this.state !== 'off') return true;
    this.state = 'ready';
    const bow = ship.lay.bow;
    ship.walkTo(bow.x, Math.max(ship.deck.zMin, Math.min(ship.deck.zMax - 0.2, bow.z - 0.9)), () => { ship.pl.mode = 'busy'; ship.pl.poseOverride = 'steer'; ship.pl.face = 0; });
    audio.play('equip');
    bus.emit('huntState', this.state);
    return true;
  }
  unequip() {
    if (this.state === 'fight' || this.state === 'flying') return;
    this.state = 'off';
    const pl = this.g.ship.pl;
    pl.poseOverride = null; if (pl.mode === 'busy') pl.mode = 'walk';
    const gun = this.g.ship.model.parts.harpoon; if (gun) gun.rotation.y = 0;
    bus.emit('huntState', this.state);
  }

  // ------------------------------------------------------------------ spawning
  _spawn(spForce) {
    const g = this.g, ship = g.ship, zone = g.world.info.zone;
    // Until Nell finds the torn nets (quest 23), the sharks that ram boats keep to the open blue, as she says
    // they always did. Chapter 3 sends you out to the reef long before anyone hands you a harpoon.
    // Once Old Rimetusk is dealt with and the ice lantern burns (quest 41), half as many beasts come for you in the ice.
    const tame = (!G.s.done.q23 && zone.id < 5) || (zone.id === 7 && !!G.s.flags.tusk && Math.random() < 0.5);
    const sp = spForce ?? rollSpecies({ zone: zone.id, method: 'harpoon', hour: G.s.time, weather: g.weather.type, luck: ship.stats.luck * 0.6, tame });
    if (!sp) return null;
    const kg = rollWeight(sp);
    const len = clamp(fishLength(sp, kg), 1.6, 34);
    const model = buildFish(sp); model.scale.setScalar(len);
    const shadow = buildFishShadow(sp); shadow.scale.setScalar(len * 1.2); shadow.renderOrder = 1;
    shadow.traverse((o) => { if (o.material) o.material = sp.hostile ? HOSTILE_SHADOW : PREY_SHADOW; });
    g.scene.add(model, shadow);
    const a = rand(TAU), d = rand(48, 62);
    const c = {
      sp, kg, len, model, shadow, lvl: fishLevel(sp), hostile: sp.hostile,
      x: ship.x + Math.cos(a) * d, z: ship.z + Math.sin(a) * d, h: a + Math.PI / 2, speed: 3,
      depth: 1, wantDepth: 0, state: sp.hostile ? 'stalk' : 'roam', t: 0, life: sp.hostile ? 999 : rand(60, 100),
      attackT: rand(5, 9), attacks: 0, maxAttacks: 3 + Math.floor(Math.random() * 3), hits: 0, orbit: Math.random() < 0.5 ? 1 : -1,
      radius: rand(15, 22) + len * 0.4, surfT: rand(3, 6), foamT: 0, h2: model.userData.height ?? 0.3,
    };
    this.creatures.push(c);
    if (sp.hostile) { bus.emit('monster', c); audio.play('roar', { volume: 0.7, pitch: clamp(1.4 - len * 0.03, 0.5, 1.3) }); }
    else if (sp.rarity >= 2) bus.emit('hint', 'Something big is moving out there…');
    return c;
  }
  _remove(c) {
    disposeObject(c.model);
    // Shadow geometry is cached and shared per species in fishmodel.js — only detach, never dispose
    c.shadow.removeFromParent();
    this.creatures.splice(this.creatures.indexOf(c), 1);
  }
  clear() { for (const c of this.creatures.slice()) this._remove(c); this.fight = null; this.rope.visible = false; this.bolt.visible = false; if (this.state === 'fight' || this.state === 'flying') this.state = 'ready'; }

  // -------------------------------------------------------------------- update
  update(dt, input) {
    const g = this.g, ship = g.ship, sea = g.sea, zone = g.world.info.zone;
    this.t += dt;
    const distHome = Math.hypot(ship.x, ship.z);
    // spawning
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      const cap = zone.danger >= 4 ? 2 : 1;
      // the creature a quest sends you to hunt turns up sooner, in its own waters
      const want = g.quests?.wantedFish, wsp = want ? FISH_BY_ID[want] : null;
      const hunted = wsp && wsp.method === 'harpoon' && wsp.zone === zone.id && ship.stats.harpoon && !this.creatures.some((c) => c.sp.id === want);
      this.spawnT = hunted ? rand(15, 25) : rand(35, 70) * (zone.danger >= 5 ? 0.8 : 1);
      // laying the Keeper's lamp buoys draws things up (quest 46); once the lane is lit, fewer rise in the deep
      if (g.quests?.step?.type === 'lights' && zone.id >= 8) this.spawnT = rand(14, 24);
      else if (G.s.flags.lane && zone.id >= 8) this.spawnT *= 1.8;
      if (!ship.frozen && distHome > 230 && this.creatures.length < cap && speciesIn(zone.id, 'harpoon').length) this._spawn(hunted && Math.random() < 0.75 ? wsp : undefined);
    }
    for (let i = this.creatures.length - 1; i >= 0; i--) this._creature(this.creatures[i], dt);

    // crew harpooner drives off attackers
    const hl = crewLevel('harpooner');
    if (hl > 0) {
      this.crewT -= dt;
      const tgt = this.creatures.find((c) => c.hostile && (c.state === 'windup' || c.state === 'charge') && Math.hypot(c.x - ship.x, c.z - ship.z) < 30);
      if (tgt && this.crewT <= 0) {
        this.crewT = 10 - hl * 1.2;
        tgt.state = 'retreat'; tgt.t = 0; tgt.hits++;
        g.fx.splash(tgt.x, 0.4, tgt.z, 16, 4); g.fx.spark(tgt.x, 1, tgt.z, 0xfff2b0, 8, 4);
        audio.play('harpoon', { volume: 0.7 }); audio.play('hit', { delay: 0.15 });
        bus.emit('hint', 'Your harpooner drove it back!');
      }
    }
    this._harpoon(dt, input);
  }

  _creature(c, dt) {
    const g = this.g, ship = g.ship, sea = g.sea;
    c.t += dt; c.life -= dt;
    const dx = ship.x - c.x, dz = ship.z - c.z, d = Math.hypot(dx, dz);
    const toShip = Math.atan2(dx, dz);
    let turn = 1.2, speed = c.speed;
    const inFight = this.fight && this.fight.c === c;
    if (inFight) return this._fightMove(c, dt, d, toShip);
    if (d > 130 || (c.life <= 0 && c.state === 'roam') || Math.hypot(c.x, c.z) < 190) { c.state = 'leave'; }
    switch (c.state) {
      case 'roam': {
        // lazy circles, surfacing now and then
        c.h += clamp(angDiff(c.h, toShip + c.orbit * (Math.PI / 2 - clamp((d - c.radius - 10) / 25, -0.7, 0.7))), -turn * dt, turn * dt);
        speed = 2.6 + c.lvl * 0.15;
        c.surfT -= dt;
        if (c.surfT <= 0) { c.wantDepth = c.wantDepth > 0.5 ? 0 : 1; c.surfT = c.wantDepth ? rand(2.5, 4.5) : rand(6, 10); }
        // spooked by a fast boat
        if (d < 12 && Math.abs(ship.speed) > 5) { c.wantDepth = 1; c.surfT = 4; }
        break;
      }
      case 'stalk': {
        c.h += clamp(angDiff(c.h, toShip + c.orbit * (Math.PI / 2 - clamp((d - c.radius) / 14, -0.8, 0.8))), -1.6 * dt, 1.6 * dt);
        speed = 4.5 + c.lvl * 0.35 + Math.abs(ship.speed) * 0.6;
        c.wantDepth = 0.15;
        c.attackT -= dt;
        if (c.attackT <= 0 && d < c.radius + 14) { c.state = 'windup'; c.t = 0; audio.play('warning'); bus.emit('monsterCharge', c); }
        if ((c.attacks >= c.maxAttacks || c.hits >= 3) && !c.boss) c.state = 'leave';
        break;
      }
      case 'windup': {
        c.h += clamp(angDiff(c.h, toShip), -4 * dt, 4 * dt);
        speed = 0.6; c.wantDepth = 0;
        if (Math.random() < dt * 12) g.fx.splash(c.x + rand(-1, 1) * c.len * 0.2, 0.2, c.z + rand(-1, 1) * c.len * 0.2, 3, 2.5);
        if (c.t > 1.3) { c.state = 'charge'; c.t = 0; audio.play('roar', { volume: 0.9, pitch: clamp(1.5 - c.len * 0.03, 0.5, 1.4) }); }
        break;
      }
      case 'charge': {
        c.h += clamp(angDiff(c.h, toShip), -1.1 * dt, 1.1 * dt);
        speed = 15 + c.lvl * 0.9; c.wantDepth = 0;
        if (d < ship.B * 0.5 + c.len * 0.25 + 0.8) {
          // ram!
          const st = ship.stats;
          // the Maw Beneath takes a fifth of any hull at a blow, so a good ship lives through a few
          const dmg = c.boss ? st.hpMax * 0.2 * (1 - st.guard * 0.5) : 11 * Math.pow(2.05, c.sp.zone - 3) * (1 + c.sp.rarity * 0.28) * (1 - st.guard);
          ship.damage(dmg, 'monster');
          ship.vx += Math.sin(c.h) * 5 / (0.5 + ship.mass * 0.2); ship.vz += Math.cos(c.h) * 5 / (0.5 + ship.mass * 0.2);
          ship.vRoll += rand(-1, 1) * 2.5; ship.shake = 1.4;
          g.fx.splash((c.x + ship.x) / 2, 0.5, (c.z + ship.z) / 2, 40, 6);
          audio.play('crunch', { volume: 1 }); audio.play('bigsplash');
          c.attacks++; c.state = 'retreat'; c.t = 0;
        } else if (c.t > 4.5) { c.state = 'retreat'; c.t = 0; }
        break;
      }
      case 'retreat': {
        c.h += clamp(angDiff(c.h, toShip + Math.PI), -2.5 * dt, 2.5 * dt);
        speed = 9; c.wantDepth = 1;
        if (c.t > 2.8) { c.state = (c.attacks >= c.maxAttacks || c.hits >= 3) && !c.boss ? 'leave' : 'stalk'; c.attackT = rand(5, 9) - Math.min(3, c.sp.rarity * 0.5); c.orbit *= Math.random() < 0.4 ? -1 : 1; }
        break;
      }
      case 'leave': {
        c.h += clamp(angDiff(c.h, toShip + Math.PI), -1.5 * dt, 1.5 * dt);
        speed = 8; c.wantDepth = 1;
        if (d > 80 || c.t > 12) { this._remove(c); return; }
        break;
      }
    }
    c.speed = damp(c.speed, speed, 2.5, dt);
    c.x += Math.sin(c.h) * c.speed * dt; c.z += Math.cos(c.h) * c.speed * dt;
    // keep out of rocks
    const hit = g.world.collide(c.x, c.z, c.len * 0.2);
    if (hit) { c.x += hit.nx * hit.pen; c.z += hit.nz * hit.pen; }
    this._place(c, dt);
  }

  _place(c, dt) {
    const g = this.g, sea = g.sea;
    c.depth = damp(c.depth, c.wantDepth, 1.6, dt);
    const sy = sea.height(c.x, c.z);
    const bodyH = c.h2 * c.len;
    c.model.position.set(c.x, sy - bodyH * (0.02 + c.depth * 1.6) - c.depth * 0.6, c.z);
    c.model.rotation.y = c.h;
    c.model.visible = c.depth < 0.92;
    animateFish(c.model, this.t * (1 + c.speed * 0.25), clamp(c.speed / 6, 0.3, 1.5));
    c.shadow.position.set(c.x, sy + 0.04, c.z);
    c.shadow.rotation.y = c.h;
    c.shadow.visible = true;
    c.foamT -= dt * c.speed;
    if (c.depth < 0.5 && c.foamT <= 0) {
      c.foamT = 1.4;
      g.fx.foamAt(c.x - Math.sin(c.h) * c.len * 0.3 + rand(-0.4, 0.4), c.z - Math.cos(c.h) * c.len * 0.3 + rand(-0.4, 0.4), clamp(c.len * 0.18, 0.5, 2.6), 1.8);
    }
  }

  // ------------------------------------------------------------------- harpoon
  _harpoon(dt, input) {
    const g = this.g, ship = g.ship, sea = g.sea, hp = ship.stats.harpoon;
    const gun = ship.model.parts.harpoon;
    if (this.state === 'off' || !hp || !gun) return;
    this.reload = Math.max(0, this.reload - dt);
    const muzzle = gun.localToWorld(_a.copy(gun.userData.muzzle));
    const aimDir = _t.copy(input.aim).sub(muzzle); aimDir.y = 0;
    const aimDist = aimDir.length(); aimDir.normalize();
    if (this.state === 'ready' || this.state === 'charge') {
      const yaw = Math.atan2(aimDir.x, aimDir.z) - ship.heading;
      gun.rotation.y = yaw;
      if (ship.pl.mode === 'busy') ship.pl.face = yaw;
    }
    switch (this.state) {
      case 'ready':
        if (input.actionDown && ship.pl.mode === 'busy') {
          if (this.reload > 0) { audio.play('error', { volume: 0.5 }); break; }
          this.state = 'charge'; this.power = 0.25;
        }
        break;
      case 'charge':
        this.power = Math.min(1, this.power + dt * 1.1);
        if (!input.action) {
          const d = Math.min(aimDist, hp.range * this.power);
          this.shot = { x0: muzzle.x, y0: muzzle.y, z0: muzzle.z, x1: muzzle.x + aimDir.x * d, z1: muzzle.z + aimDir.z * d, t: 0, dur: 0.12 + d / 55 };
          this.state = 'flying';
          this.bolt.visible = true; this.rope.visible = true;
          this.reload = hp.reload;
          audio.play('harpoon');
          ship.shake = 0.3;
          g.fx.smokeAt(muzzle.x, muzzle.y, muzzle.z, 'puff');
        }
        break;
      case 'flying': {
        const s = this.shot;
        s.t += dt;
        const k = Math.min(1, s.t / s.dur);
        const y1 = sea.height(s.x1, s.z1);
        this.bolt.position.set(lerp(s.x0, s.x1, k), lerp(s.y0, y1, k) + Math.sin(k * Math.PI) * 0.8, lerp(s.z0, s.z1, k));
        this.bolt.rotation.set(0, Math.atan2(s.x1 - s.x0, s.z1 - s.z0), 0);
        this._rope(muzzle, this.bolt.position, 0.3);
        if (k >= 1) {
          let hit = null;
          for (const c of this.creatures) {
            if (c.depth > 0.6) continue;
            // distance from the creature's body axis
            const fx_ = Math.sin(c.h), fz_ = Math.cos(c.h);
            const rx = s.x1 - c.x, rz = s.z1 - c.z;
            const along = clamp(rx * fx_ + rz * fz_, -c.len * 0.45, c.len * 0.45);
            const off = Math.hypot(rx - fx_ * along, rz - fz_ * along);
            if (off < Math.max(1.3, c.len * 0.16) + 0.6) { hit = c; break; }
          }
          if (hit) this._startFight(hit);
          else {
            g.fx.splash(s.x1, y1 + 0.2, s.z1, 10, 3); audio.play('splash');
            this.bolt.visible = false; this.rope.visible = false; this.state = 'ready';
            g.world.scatterShadows(s.x1, s.z1, 12);
          }
        }
        break;
      }
      case 'fight': this._fight(dt, input, muzzle); break;
    }
  }

  _startFight(c) {
    const g = this.g, ship = g.ship, hp = ship.stats.harpoon;
    // Leviathan's Bane was built for one fight
    const gap = c.lvl - hp.power - ((c.boss || c.sp.hostile) && G.s.ship === 'bane' ? 1.5 : 0);
    c.hits++;
    c.state = 'hooked';
    const d = Math.hypot(c.x - ship.x, c.z - ship.z);
    this.fight = { c, dist: d, start: d, tension: 0.15, thrash: false, phaseT: rand(1.2, 2), gap, time: 0, tick: 0, known: !!G.s.journal[c.sp.id], maxDist: hp.range * 1.45 + 6 };
    this.state = 'fight';
    this.bolt.visible = false;
    g.fx.splash(c.x, 0.5, c.z, 24, 5); g.fx.spark(c.x, 1, c.z, 0xff5a5a, 6, 3);
    audio.play('hit'); if (c.hostile) audio.play('roar', { volume: 0.8, delay: 0.2 });
    ship.pl.poseOverride = 'reel';
    bus.emit('huntState', this.state);
    if (gap > 2.5) bus.emit('hint', 'It is dragging the boat! You need a stronger harpoon for this.');
  }

  _fightMove(c, dt, d, toShip) {
    const f = this.fight, g = this.g, ship = g.ship;
    // The creature strains directly away from the boat, veering side to side.
    const away = toShip + Math.PI + Math.sin(f.time * (f.thrash ? 3.2 : 1.1)) * (f.thrash ? 0.9 : 0.4);
    c.h += clamp(angDiff(c.h, away), -3 * dt, 3 * dt);
    const ax = (c.x - ship.x) / (d || 1), az = (c.z - ship.z) / (d || 1);
    const tx = -az, tz = ax;
    const sw = Math.sin(f.time * (f.thrash ? 2.6 : 0.9)) * (f.thrash ? 5 : 2);
    c.x = ship.x + ax * f.dist + tx * sw * dt; c.z = ship.z + az * f.dist + tz * sw * dt;
    c.speed = f.thrash ? 8 : 3; c.wantDepth = f.thrash ? 0.1 : 0.25;
    this._place(c, dt);
    if (f.thrash && Math.random() < dt * 9) g.fx.splash(c.x + rand(-1, 1) * c.len * 0.25, 0.3, c.z + rand(-1, 1) * c.len * 0.25, 4, 3 + c.len * 0.1);
  }

  _fight(dt, input, muzzle) {
    const g = this.g, ship = g.ship, f = this.fight, c = f.c;
    f.time += dt;
    f.phaseT -= dt;
    const hard = clamp(f.gap, -3, 5);
    if (f.phaseT <= 0) {
      f.thrash = !f.thrash;
      f.phaseT = f.thrash ? rand(1.3, 2.4) + hard * 0.18 : rand(1.6, 2.6) - hard * 0.15;
      f.phaseT = Math.max(0.7, f.phaseT);
      if (f.thrash) { audio.play('bigsplash', { volume: 0.7 }); if (c.hostile && f.dist < 14) { ship.damage(c.boss ? ship.stats.hpMax * 0.04 : 4 * Math.pow(2.05, c.sp.zone - 3) * (1 - ship.stats.guard), 'monster'); ship.shake = 0.7; } }
    }
    const pull = f.thrash ? 6.5 + hard * 0.8 : 2.2 + hard * 0.4;
    if (input.action) {
      const reel = f.thrash ? 1.4 : 6.2 - hard * 0.5;
      f.dist -= Math.max(0.4, reel) * dt;
      f.tension += (f.thrash ? 0.95 + hard * 0.12 : 0.16 + Math.max(0, hard) * 0.05) * dt;
      f.tick -= dt; if (f.tick <= 0) { f.tick = f.thrash ? 0.07 : 0.11; audio.play('winch', { volume: 0.4, pitch: 0.8 + f.tension * 0.6 }); }
    } else {
      f.dist += Math.max(0.5, pull) * dt;
      f.tension -= 0.55 * dt;
    }
    f.tension = Math.max(0, f.tension);
    if (f.tension > 0.78 && Math.random() < dt * 4) audio.play('strain', { volume: 0.5 });
    // the boat gets towed toward the creature
    const ax = (c.x - ship.x) / (f.dist || 1), az = (c.z - ship.z) / (f.dist || 1);
    const tow = (f.thrash ? 2.2 : 0.6) * clamp(c.len / ship.L, 0.2, 2.5) * (1 + Math.max(0, hard) * 0.3);
    ship.vx += ax * tow * dt; ship.vz += az * tow * dt;
    this._rope(muzzle, _b.set(c.x, c.model.position.y + c.h2 * c.len * 0.6, c.z), f.tension > 0.6 ? 0 : 0.6);
    this.rope.material.color.setHex(f.tension > 0.8 ? 0xff5a5a : 0xd9c79a);

    const end = (msg, sound) => {
      this.fight = null; this.rope.visible = false; this.state = 'ready';
      ship.pl.poseOverride = 'steer';
      if (msg) bus.emit('hint', msg);
      if (sound) audio.play(sound);
      bus.emit('huntState', this.state);
    };
    if (f.tension >= 1) {
      G.s.seen[c.sp.id] = true;
      c.state = c.hostile ? 'retreat' : 'leave'; c.t = 0; c.attackT = 3;
      end('The rope snapped!', 'snap');
      return;
    }
    if (f.dist > f.maxDist) {
      G.s.seen[c.sp.id] = true;
      c.state = c.hostile ? 'stalk' : 'leave'; c.t = 0;
      end('It ran out all your rope and tore free.', 'escape');
      return;
    }
    if (f.dist <= ship.B * 0.5 + c.len * 0.2 + 1.5 && c.boss) {
      // the Maw Beneath is not hauled aboard: each time it comes in it takes a wound and dives, until the last
      c.boss--; G.s.seen[c.sp.id] = true;
      g.fx.splash(c.x, 0.5, c.z, 60, 8); audio.play('bigsplash'); audio.play('roar', { volume: 1, pitch: 0.45 });
      end(null, null);
      if (c.boss > 0) { c.state = 'retreat'; c.t = 0; c.attackT = 6; c.hits = 0; }
      else this._remove(c);
      g.quests.bossHit(c);
      return;
    }
    if (f.dist <= ship.B * 0.5 + c.len * 0.2 + 1.5) {
      const res = addCatch(c.sp, c.kg);
      g.fx.splash(c.x, 0.5, c.z, 50, 7);
      audio.play('bigsplash');
      bus.emit('catch', { sp: c.sp, kg: c.kg, ...res, method: 'harpoon' });
      this._remove(c);
      end(null, null);
      ship.pl.poseOverride = 'cheer';
      g._later(1.4, () => { if (ship.pl.poseOverride === 'cheer') ship.pl.poseOverride = this.state === 'off' ? null : 'steer'; });
    }
  }

  _rope(a, b, sag) {
    this.rope.visible = true;
    const pos = this.rope.geometry.attributes.position;
    for (let i = 0; i < 12; i++) {
      const k = i / 11;
      pos.setXYZ(i, lerp(a.x, b.x, k), Math.max(lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * sag * 3, -0.2), lerp(a.z, b.z, k));
    }
    pos.needsUpdate = true;
  }
}
