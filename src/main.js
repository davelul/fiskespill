// Saltwhistle — main loop. Wires the sea, the boat, weather, fishing systems,
// the harbour and the UI together.

import * as THREE from 'three';
import { Gfx } from './render/renderer.js';
import { Sea } from './render/water.js';
import { WORLD_U, NLAMP } from './render/materials.js';
import { Fx } from './render/fx.js';
import { Surf } from './world/surf.js';
import { Weather } from './world/weather.js';
import { World } from './world/world.js';
import { PlayerShip } from './world/ship.js';
import { Life } from './world/life.js';
import { Landmarks } from './world/landmarks.js';
import { Observe } from './game/observe.js';
import { Ports } from './world/ports.js';
import { Ironholm } from './world/ironholm.js';
import { FrostfangStation } from './world/frostfang.js';
import { Lightship } from './world/lightship.js';
import { PackIce } from './world/ice.js';
import { Rescue } from './world/rescue.js';
import { WorldMap } from './ui/worldmap.js';
import { Town } from './world/town.js';
import { Quests } from './game/quests.js';
import { Dialogue } from './ui/dialogue.js';
import { buildHarbor } from './models/harbor.js';
import { Fishing } from './game/fishing.js';
import { Hunt } from './game/hunt.js';
import { Nets } from './game/nets.js';
import { Pots } from './game/pots.js';
import { Longline } from './game/longline.js';
import { Seine } from './game/seine.js';
import { Bell } from './game/bell.js';
import { Hud } from './ui/hud.js';
import { Panels } from './ui/panels.js';
import { audio } from './audio/audio.js';
import { bus } from './game/bus.js';
import { Coop } from './net/coop.js';
import { root } from './ui/hud.js';
import { warmThumbs } from './ui/thumbs.js';
import { ico } from './ui/icons.js';
import { StrangeEdge } from './world/edge.js';
import { Isles } from './world/isles.js';
import { Landing } from './game/landing.js';
import { G, hasChart, hasCompass, loadGame, saveGame, wipeSave, DAY_LENGTH, loseCatch, repair, refreshContracts, holdUsed, cycleRig, activeRig, unlockedRigs, tickSushi } from './game/state.js';
import { ZONES, zoneBlend, zonePalette, zoneAir } from './data/zones.js';
import { clamp, lerp, damp, smoothstep, rand, angDiff, fmtMoney } from './util.js';

const _v = new THREE.Vector3(), _view = { x: 0, y: 0, z: 0, vh: 23 }, _fxAt = { x: 0, z: 0 }, _fxEnv = { glow: 0, lamps: null, camera: null };

class Game {
  constructor() {
    const canvas = document.getElementById('game');
    this.gfx = new Gfx(canvas);
    this.scene = this.gfx.scene;
    this.sea = new Sea();
    this.scene.add(this.sea.mesh);
    this.fx = new Fx(this.scene, this.sea);
    this.weather = new Weather();
    this.harbor = buildHarbor();
    this.scene.add(this.harbor.group, this.harbor.beacon);
    // the water laps the quays, parts around moored hulls and stays calm in the basin
    this.sea.quays = this.harbor.quays || [];
    for (const h of this.harbor.hulls || []) this.sea.hulls.push(h);
    this.sea.uniforms.uCalm.value.set(13, 13, 80, 80);
    this.world = new World(this.scene, this.sea, this.fx, this.harbor);
    this.surf = new Surf(this.world, this.sea, this.fx);   // crests breaking on quays, moles and rocks
    loadGame(); // so the title screen shows your own boat at the quay
    this.ship = new PlayerShip(this.scene, this.sea, this.fx, this.world);
    this.life = new Life(this);
    this.landmarks = new Landmarks(this);
    this.world.fixed = this.landmarks.props;
    this.observe = new Observe(this);
    this.ports = new Ports(this);
    this.iron = new Ironholm(this);
    this.frost = new FrostfangStation(this);
    this.lantern = new Lightship(this);
    this.outposts = [this.frost, this.lantern];                                     // the small ports up north (world/outpost.js)
    this.portBy = { coralQuay: this.ports, ironholm: this.iron };   // the ports at sea, by their place on the map
    for (const o of this.outposts) this.portBy[o.place] = o;
    this.isles = new Isles(this);                // phase G: islands, island folk and buried treasure
    this.ice = new PackIce(this);
    this.edge = new StrangeEdge(this);
    this.rescue = new Rescue(this);
    this.world.extra = this.life.colliders;      // passing boats are solid too
    this.fishing = new Fishing(this);
    this.hunt = new Hunt(this);
    this.nets = new Nets(this);
    this.pots = new Pots(this);
    this.longline = new Longline(this);
    this.seine = new Seine(this);
    this.bell = new Bell(this);
    this.hud = new Hud(this);
    this.panels = new Panels(this);
    this.dialogue = new Dialogue(this);
    this.worldmap = new WorldMap(this);
    this.quests = new Quests(this);
    this.town = new Town(this);
    this.landing = new Landing(this);            // phase J: unloading the catch onto the quay
    this.ship.group.visible = !!G.s.boat;
    this.coop = new Coop(this);
    this.coop.mount(root());
    const q = new URLSearchParams(location.search);
    this.netKind = q.get('net') === 'local' ? 'local' : 'peer';
    this.joinCode = q.get('join') || '';

    this.mode = 'title';
    this.time = 0; this.last = performance.now();
    this.zoom = 1; this.hurt = 0; this.flashHold = 0;
    this.rogueT = 40; this.saveT = 20; this.zoneId = 1; this.hintCd = 0;
    this.sinking = false;

    this._cands = [];
    this._candPool = [];

    // the HTML UI is authored for ~800 px of height; scale it with the screen
    // (--sw / --sh give the stylesheet the screen size in the UI's own, zoomed units)
    const fitUi = () => {
      const z = clamp(innerHeight / 800, 0.7, 2.4), ui = document.getElementById('ui');
      ui.style.zoom = z; this.hud.uiScale = z;
      ui.style.setProperty('--sw', innerWidth / z + 'px'); ui.style.setProperty('--sh', innerHeight / z + 'px');
    };
    fitUi(); addEventListener('resize', fitUi);
    this._input();
    this._events();
    this.applySettings();

    const savedPos = G.s.pos; // docking for the title backdrop must not forget where we were
    this._dock(true);
    G.s.pos = savedPos;
    this.hud.show(false);
    this.weather.set('clear', true);
    this.sea.amp = 0.12;
    this.panels.showTitle();
    this.gfx.viewHTarget = 58;
    this._camera(0, true);
    requestAnimationFrame((t) => this.frame(t));
    // Pre-warm the offscreen thumbnail WebGL context while on the title screen so first catch never stalls
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => warmThumbs(), { timeout: 2500 });
    else setTimeout(() => warmThumbs(), 1200);
  }

  // What you fish from: your boat at sea, your own two feet in town.
  get rig() { return this.mode === 'town' ? this.town.rig : this.ship; }
  // Where you are on the chart.
  get at() { return this.mode === 'town' ? this.town.pl : this.ship; }
  get ashore() { return this.mode === 'town'; }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  _input() {
    const inp = this.input = { up: false, down: false, left: false, right: false, sprint: false, action: false, actionDown: false, aim: new THREE.Vector3(), locked: false };
    this.keys = new Set(); this.mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
    this.pressed = []; this.swallow = false;
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') {
        if (e.code === 'Escape') e.target.blur();
        // Native checkbox toggling still uses Space. Keep the shop shortcuts after a click.
        if (e.target.type !== 'checkbox' || !['Escape', 'KeyJ'].includes(e.code)) return;
      }
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.push(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });
    const canvas = this.gfx.canvas;
    canvas.addEventListener('mousedown', (e) => { if (e.button === 0) { this.mouse.down = true; this.pressed.push('Mouse'); } });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.down = false; });
    addEventListener('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.panels.open) return; this.zoom = clamp(this.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.6, 1.9); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { audio.suspend(); if (this.mode !== 'title') { this._storePos(); saveGame(); } } else { audio.resume(); this.last = performance.now(); } });
    addEventListener('beforeunload', () => { if (this.mode !== 'title') { this._storePos(); saveGame(); } });
  }

  _pollInput() {
    const k = this.keys, inp = this.input, p = this.pressed;
    inp.up = k.has('KeyW') || k.has('ArrowUp'); inp.down = k.has('KeyS') || k.has('ArrowDown');
    inp.left = k.has('KeyA') || k.has('ArrowLeft'); inp.right = k.has('KeyD') || k.has('ArrowRight');
    inp.sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    const held = k.has('Space') || this.mouse.down;
    if (!held) this.swallow = false;
    inp.action = held && !this.swallow;
    inp.actionDown = (p.includes('Space') || p.includes('Mouse')) && !this.swallow;
    this.gfx.screenToWater(this.mouse.x, this.mouse.y, inp.aim);
  }
  _eat() { this.swallow = true; this.input.action = false; this.input.actionDown = false; }

  // ---------------------------------------------------------------------------
  // Events from the gameplay systems
  // ---------------------------------------------------------------------------
  _events() {
    const s = () => G.s;
    this.ship.onDamage = (amount, kind) => {
      this.hurt = Math.min(0.75, this.hurt + (kind === 'strain' ? 0.012 : 0.2 + amount / this.ship.stats.hpMax * 2.5));
      if (amount >= 1) this.hud.floatAtShip('-' + Math.round(amount), '#ff5d5d');
      if (kind !== 'strain' && s().settings.shake) this.gfx.addShake(0.35);
      if (s().hp < 0.3 && !this._critWarned) { this._critWarned = true; audio.play('warning'); this.hud.showHint(ico('warn') + ' The hull is failing! Get back to harbour — <b>E</b> at the dock to repair.', 6); }
    };
    this.ship.onSink = (kind) => this._sink(kind);
    this.weather.onBolt = (near, a = rand(Math.PI * 2)) => {
      this.coop.bolt?.(near, a);
      // far strikes only light the clouds; near ones come down on the water, and the thunder follows by distance
      const d = lerp(170, 26, near);
      if (near > 0.22) this.fx.bolt(this.ship.x + Math.cos(a) * d, this.ship.z + Math.sin(a) * d, 70, near);
      audio.play('thunder', { delay: (1 - near) * 3.4, volume: 0.3 + near * 0.7, pitch: rand(0.85, 1.1) * (near < 0.3 ? 0.8 : 1) });
      if (near > 0.8 && s().settings.shake) this.gfx.addShake(0.3);
    };
    bus.on('catch', (c) => {
      const st = s();
      if (c.method === 'harpoon' && c.sp.hostile) st.stats.monsters++;
      if (!st.flags.firstCatch && c.ok && st.open.market && this.mode === 'sea') { st.flags.firstCatch = true; this._later(4.5, () => this.hud.showHint('Fish go in the hold. Row back to the pier, press <b>E</b> to tie up, unload them onto the quay and carry them up to the fish market.', 7)); }
      if (!c.ok) this._later(1.5, () => this.hud.showHint(this.ashore ? 'Your basket is full.' : 'The hold is full! Time to head home and sell.', 5));
      this.saveT = Math.min(this.saveT, 2);
    });
    bus.on('lineSnap', () => { s().stats.snapped++; this.hud.floatAtShip('SNAP!', '#ff5d5d'); if (s().settings.shake) this.gfx.addShake(0.3); });
    bus.on('monster', (c) => {
      const known = s().journal[c.sp.id] || s().seen[c.sp.id];
      this.hud.showBanner('DANGER', known ? c.sp.name : 'Something is hunting you', this.ship.stats.harpoon ? 'Fight it off with the harpoon — or run.' : 'You have no harpoon. Run!', 4);
    });
    bus.on('monsterCharge', () => { if (s().settings.shake) this.gfx.addShake(0.15); });
    bus.on('netHaul', (r) => { if (r.full) this._later(1, () => this.hud.showHint('The hold is full! Time to head home and sell.', 5)); });
    bus.on('mythicSighting', (m) => {
      audio.play('unlock', { volume: 0.7 });
      this.hud.showBanner('MYTHIC SIGHTING', m.sp.name, 'A shimmering vortex has appeared nearby — check your sonar!', 5);
      this.hud.toast(`${ico('star')} <b class="r5">${m.sp.name}</b> sighted nearby! Cast into the crimson vortex.`, 7);
    });
    bus.on('mythicRise', (sp) => {
      if (this.mode !== 'sea' || this.hunt.creatures.some((c) => c.sp.id === sp.id)) return;
      const c = this.hunt._spawn(sp);
      if (c) this.hud.toast(`${ico('harpoon')} <b class="r5">${sp.name}</b> has risen into these waters!`, 7);
    });
    this.chumCd = 0;
  }
  _later(sec, fn) { (this._timers ??= []).push({ t: sec, fn }); }

  // ---------------------------------------------------------------------------
  // Mode changes
  // ---------------------------------------------------------------------------
  // Continue from the title: start behind the painting, compile the shaders and let the first heavy frames
  // (chunks, reflections, shadows) pass, then lift the painting. `say` updates the line under the bar.
  async boot(done, say) {
    const paint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await paint();
    this.start(false);
    say('Filling the sea');
    await paint();
    const { renderer, scene, camera } = this.gfx;
    try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (e) { /* compile on first draw instead */ }
    say('Lighting the lamps');
    // wait for a few smooth frames in a row (at most 20 s, in case the machine is simply slow)
    const t0 = performance.now();
    let last = performance.now(), smooth = 0;
    while (smooth < 4 && performance.now() - t0 < 20000) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      smooth = now - last < 90 ? smooth + 1 : 0;
      last = now;
    }
    this.last = performance.now();
    done();
  }

  start(isNew) {
    audio.init(); audio.resume(); this.applySettings();
    if (isNew) { const set = G.s.settings; wipeSave(); G.s.settings = set; this.onBoatChanged(true); }
    const s = G.s;
    if (this.quests.finished) for (const id of ['market', 'shipyard', 'tackle', 'tavern', 'office']) s.open[id] = true;
    refreshContracts();
    this.hud.show(true);
    this.hud.lastMoney = -1;
    this.town.refresh();
    this.landing.sync();
    if (s.pos && s.boat && !isNew) {
      this.ship.place(s.pos.x, s.pos.z, s.pos.h);
      this._toSea(true);
      this.seaSnap = 1.5;   // the weather and the sea are as they are out there from the first frame, never growing in
    } else {
      if (!isNew && s.boat && s.boatPos) {
        this.ship.place(s.boatPos.x, s.boatPos.z, s.boatPos.h);
      }
      this._ashore(isNew ? null : s.tpos);
      if (isNew) {
        // the story opens on a black card, then the mayor meets you on the quay
        this.panels.fade('<h2 style="color:#cfe6ff">Saltwhistle</h2>Three weeks ago a storm came down on the harbour. The old hands call it the Howl.<br>It took the fleet. Then the fish stopped coming.<br><br>You step off the mail boat with one bag and no plan.', 4.6, null,
          () => this._later(0.5, () => { this.hud.showHint('<b>W A S D</b> to walk · hold <b>SHIFT</b> to sprint · <b>E</b> to talk and interact.', 9); this.town.talkTo = 'brine'; this.quests.talk('brine'); }));
      }
    }
    saveGame();
    if (this.joinCode) { const code = this.joinCode; this.joinCode = ''; this._later(0.6, () => this.joinCrew(code)); }
  }

  // Co-op entry points (also used by the pause menu).
  async hostCrew() {
    const code = await this.coop.host(this.netKind);
    this.hud.toast(`${ico('crew')} Crew code <b>${code}</b> — share it with your friends`, 8);
    return code;
  }
  async joinCrew(code) {
    try { await this.coop.join(code, this.netKind); this.hud.toast(ico('crew') + ' You joined the crew. Press <kbd>ENTER</kbd> to chat.', 6); return true; }
    catch (e) { this.hud.toast(`${ico('warn')} ${e.message}`, 7); throw e; }
  }

  // Step off the boat right where it is moored (no scripted autopilot path), onto Saltwhistle or any walkable island.
  _stepAshore(landing) {
    const ship = this.ship;
    if (!landing || this.sinking) return;
    this.fishing.stop(true); this.hunt.unequip(); this.hunt.clear();
    if (this.nets.state === 'hauling') this.nets._finish(1); else if (this.nets.state === 'out') this.nets.haul(true);
    ship.toHelm(true);
    ship.speed = 0; ship.vx = 0; ship.vz = 0; ship.throttle = 0; ship.lever = 0; ship.rudder = 0;
    ship.frozen = true; ship.anchored = true;
    this.hud.hintT = Math.min(this.hud.hintT, 0.01);
    if (!landing.site) {
      G.s.stats.trips++;
      this._critWarned = false;
      G.s.pos = null;
      G.s.boatPos = { x: ship.x, z: ship.z, h: ship.heading };
      audio.play('dock'); audio.play('bell', { delay: 0.5, volume: 0.45 });
    } else {
      audio.play('step', { volume: 0.5 });
    }
    this._ashore({ x: landing.x, z: landing.z, face: landing.face }, landing.site);
    if (!landing.site && G.s.hold.length && G.s.open.market && !G.s.flags.tBasket) { G.s.flags.tBasket = true; this.hud.showHint('Unload your catch onto the quay with <b>E</b> by the boat, then carry it up to Nell at the fish market.', 8); }
    saveGame();
  }

  // Place the boat at the default Saltwhistle berth (title screen, new game, wreck recovery, or buying a new ship).
  _dock(silent = false) {
    const d = this.harbor.dock, ship = this.ship;
    this.fishing.stop(true); this.hunt.unequip(); this.hunt.clear();
    if (this.nets.state === 'hauling') this.nets._finish(1); else if (this.nets.state === 'out') this.nets.haul(true);
    ship.toHelm(true);
    ship.place(d.x, d.z, d.heading);
    this.harbor.setDockBeam?.(ship.B);
    this.hud.hintT = Math.min(this.hud.hintT, 0.01);
    ship.frozen = true; ship.anchored = true;
    G.s.pos = null; G.s.boatPos = null;
    if (silent) return;
    G.s.stats.trips++;
    this._critWarned = false;
    audio.play('dock'); audio.play('bell', { delay: 0.5, volume: 0.5 });
    this._ashore();
    if (G.s.hold.length && G.s.open.market && !G.s.flags.tBasket) { G.s.flags.tBasket = true; this.hud.showHint('Unload your catch onto the quay with <b>E</b> by the boat, then carry it up to Nell at the fish market.', 8); }
    saveGame();
  }

  // On foot ashore, at `at` ({x, z, face}) on Saltwhistle (`site = null`) or an outer island (`site = prop`).
  _ashore(at = null, site = null) {
    this.mode = 'town';
    this.ship.frozen = true; this.ship.anchored = true; this.ship.lever = 0; this.ship.throttle = 0;
    this.ship.player.group.visible = false;
    this.ship.group.visible = !!G.s.boat;
    this.town.enter(at?.x, at?.z, at?.face, site);
    this._camera(0, true);
  }

  // A shop door: the old harbour panel, one counter at a time.
  openShop(id) {
    this.fishing.stop(true);
    if (id === 'market' || id === 'sushi') { const n = this.landing.deliverCarried(); if (n) this.hud.toast(`${ico('fish')} ${n} fish onto the slab`, 2.5); }
    this.panels.openHarbor(id);
  }

  setSail() {
    if (!G.s.boat) return;
    this.panels.closeHarbor(); this.fishing.stop(true);
    audio.play('horn', { volume: 0.5 });
    this.town.leave();
    this._toSea(false);
  }

  _toSea(first) {
    this.mode = 'sea';
    this.town.leave();
    this.ship.group.visible = true; this.ship.player.group.visible = true;
    this.ship.frozen = false; this.ship.anchored = false;
    this.zoneId = this.world.info.zone.id;
    if (!first && this.ship.hasEngine && !G.s.flags.tEngine) {
      G.s.flags.tEngine = true; G.s.flags.tRow = true;
      this.hud.showHint('<b>W</b> / <b>S</b> sets the throttle lever, <b>A</b> / <b>D</b> steers. Press <b>F</b> to walk the deck while cruising.', 9);
    } else if (!first && !G.s.flags.tRow) {
      G.s.flags.tRow = true;
      this.hud.showHint('<b>W</b> / <b>S</b> to row, <b>A</b> / <b>D</b> to steer. <b>SPACE</b> gets the rod out when you lie still.', 9);
    }
    else if (!first && !G.s.flags.tSail && G.s.stats.trips > 1) { G.s.flags.tSail = true; this.hud.showHint('Fish further out are worth more — but mind the sea state in the top-left corner.', 7); }
    if (G.s.hp < 0.35) this.hud.showHint(ico('warn') + ' Your hull is badly damaged. The shipyard can patch it up.', 6);
  }

  _storePos() {
    if (this.mode === 'town' && this.town.site) {
      // Save boat position when ashore on an outer island so reload resumes safely beside the island
      G.s.pos = { x: this.ship.x, z: this.ship.z, h: this.ship.heading };
      G.s.tpos = null;
      return;
    }
    G.s.pos = this.mode === 'sea' && !this.sinking ? { x: this.ship.x, z: this.ship.z, h: this.ship.heading } : null;
    G.s.tpos = this.mode === 'town' ? { x: +this.town.pl.x.toFixed(1), z: +this.town.pl.z.toFixed(1) } : null;
    G.s.boatPos = this.mode === 'town' && G.s.boat ? { x: this.ship.x, z: this.ship.z, h: this.ship.heading } : null;
  }

  _sink(kind) {
    if (this.sinking) return;
    this.sinking = true;
    const s = G.s, ship = this.ship;
    ship.frozen = true; ship.lever = 0; ship.throttle = 0;
    this.fishing.stop(true, true);
    this.hunt.clear(); this.hunt.unequip();
    audio.play('sink'); audio.play('crunch');
    this.coop.sunk();
    this.fx.splash(ship.x, 0.5, ship.z, 60, 7);
    if (s.settings.shake) this.gfx.addShake(1.5);
    const why = { wave: 'The sea came over the side.', rogue: 'A rogue wave rolled you over.', strain: 'The hull could not take the pounding.', rock: 'You ran her onto the rocks.', bite: 'Something tore the hull open.', ram: 'Something tore the hull open.', monster: 'Something dragged you under.' }[kind] ?? 'The hull gave out.';
    let lost = [], paid = 0;
    this.panels.fade(`<h2>Wrecked!</h2>${why}`, 4.2, () => {
      if (this.nets.out) this.nets._stow();
      lost = loseCatch(0.5);
      paid = repair(0.35); // the tug crew never takes more than a third of your purse
      s.stats.sunk++;
      if (!this.coop.active) { s.time = (s.time + 3) % 24; if (s.time < 3) s.day++; }
      this._dock(true);
      this._ashore();
      if (!this.coop.active) this.weather.set('cloudy', true);
      const lostVal = lost.reduce((a, it) => a + it.val, 0);
      this.panels.fadeEl.firstChild.innerHTML = `<h2>Wrecked!</h2>${why}<br><br>The harbour tug hauled you home.<br>${lost.length ? `<b>${lost.length}</b> fish went over the side (${fmtMoney(lostVal)}).<br>` : ''}Repairs cost you <span class="money">${fmtMoney(paid)}</span>.<br><span style="color:var(--dim);font-size:16px">Stronger plating, stabilisers and a bigger ship let you go further.</span>`;
      saveGame();
    }, () => {
      this.sinking = false; this._critWarned = false;
      this.hud.lastMoney = -1;
      this.hud.showHint('Meg at the shipyard has patched the worst of it.', 6);
    });
  }

  // Sail straight to a harbour you have found (phase D, from the M chart): the clock runs on for the voyage,
  // and the boat comes in at the harbour mouth. Not with ice in the hold (it is meant to be raced home), a tow,
  // a fish on, or something hunting you.
  voyageBlock() {
    const s = G.s, ship = this.ship;
    if (!G.s.boat) return 'You have no boat yet.';
    if (this.mode !== 'sea' && this.mode !== 'town') return 'Not now.';
    if (this.mode === 'town' && this.town.site) return 'Get back aboard first.';
    if (this.sinking || this.coop.active) return 'Not now.';
    if (ship.towing || this.rescue?.towing) return 'Not with a boat on the tow line.';
    if ((s.cargo?.ice ?? 0) > 0) return 'Ice will not keep on a long voyage. Race it home yourself.';
    if (this.fishing.busy) return 'Land your fish first.';
    if (this.quests.boss || this.hunt.creatures?.some((c) => c.hostile && Math.hypot(c.x - ship.x, c.z - ship.z) < 120)) return 'Something is hunting you. Not now.';
    return null;
  }
  voyage(to) {
    const why = this.voyageBlock();
    if (why) { this.hud.showHint(why, 3.5); audio.play('error'); return false; }
    const s = G.s, ship = this.ship, from = this.mode === 'town' ? { x: 0, z: 0 } : { x: ship.x, z: ship.z };
    const d = Math.hypot(to.x - from.x, to.z - from.z);
    if (d < 250) { this.hud.showHint(`You are already at ${to.name}.`, 3); return false; }
    const speed = Math.max(3, ship.stats.speed) * 1.35;                       // open water, a fair cruising speed
    const hours = (d / speed) * 24 / DAY_LENGTH;
    const hh = Math.floor(hours), mm = Math.round((hours - hh) * 60);
    this.worldmap.close();
    this.panels.fade(`<h2 style="color:#cfe6ff">Under way</h2>${to.name}, ${(d / 1000).toFixed(1)} km.`, 1.6, () => {
      this.fishing.stop(true); this.hunt.unequip(); this.hunt.clear();
      if (this.nets.state === 'out' || this.nets.state === 'hauling') this.nets.haul(true);
      tickSushi(s, hours);
      s.time += hours;
      while (s.time >= 24) { s.time -= 24; this._newDay(); }
      if (to.home) { this._dock(true); this._ashore(); }
      else {
        if (this.mode === 'town') { this.town.leave(); this._toSea(false); }
        const a = Math.atan2(from.x - to.x, from.z - to.z), r = (to.r ?? 18) + 46;  // come in on the side you sailed from
        ship.toHelm(true);
        ship.place(to.x + Math.sin(a) * r, to.z + Math.cos(a) * r, a + Math.PI);
        ship.speed = 0; ship.lever = 0; ship.throttle = 0;
      }
      this.world.update(0, ship.x, ship.z, s.day, s.time, this.weather.type);
      this.weather.set(this.weather.pick(this.world.info.zone), true);
      this._camera(0, true);
      this.hud.toast(`${ico('anchor')} Arrived at <b>${to.name}</b> · ${hh ? hh + ' h ' : ''}${mm} min at sea`, 4);
      saveGame();
    });
    return true;
  }

  // Sleep at the tavern until `hour`.
  rest(hour) {
    const s = G.s;
    this.panels.fade('<h2 style="color:#cfe6ff">Zzz…</h2>The Rusty Anchor creaks you to sleep.', 1.3, () => {
      if (!this.coop.rest(hour)) { // with a crew, sleeping moves the clock for everyone, through the host
        const slept = hour > s.time ? hour - s.time : 24 - s.time + hour;
        tickSushi(s, slept);
        if (hour <= s.time) this._newDay();
        s.time = hour;
        this.weather.set(this.weather.pick(ZONES[1]), true);
      }
      saveGame();
    }, () => this.panels.renderHarbor());
  }
  _newDay() {
    G.s.day++;
    if (this.mode === 'sea') this.hud.toast(`${ico('dawn')} Day ${G.s.day} — new hotspots, new prices at the market`);
    const su = G.s.sushi;
    if (su && su.tier >= 1 && Math.floor(su.vault ?? 0) >= 50) {
      this.hud.toast(`${ico('pot')} Saltwhistle Sushi register: <span class="money">${fmtMoney(Math.floor(su.vault))}</span> ready to collect!`, 5);
    }
  }

  onBoatChanged(newShip = false) {
    this.ship.rebuild();
    this.ship.group.visible = !!G.s.boat || this.mode === 'sea';
    this.ship.player.group.visible = this.mode !== 'town';
    this.town?.refresh();
    // Only move the boat to the default shipyard berth when spawning/buying a brand-new hull
    if (this.mode !== 'sea' && (newShip || !G.s.boatPos)) { const d = this.harbor.dock; this.ship.place(d.x, d.z, d.heading); this.harbor.setDockBeam?.(this.ship.B); }
    G.s.hp = clamp(G.s.hp, 0, 1);
  }

  applySettings() {
    const set = G.s.settings;
    audio.setVolumes(set);
    audio.setSoundSet(set.sounds === 0 ? 'synth' : 'recorded');
    const sc = set.scale > 0 ? set.scale : 0; // 0 (and the old -1): sharpest
    if ((this.gfx.forceScale || 0) !== sc) { this.gfx.forceScale = sc; this.gfx.resize(); }
  }

  // ---------------------------------------------------------------------------
  // Key presses (edge-triggered actions)
  // ---------------------------------------------------------------------------
  _keys() {
    const p = this.pressed, panels = this.panels, ship = this.ship, hud = this.hud;
    for (const code of p) {
      if (this.dialogue.open) {     // a conversation takes every key
        if (code === 'Escape') this.dialogue.skip();
        else if (code === 'Space' || code === 'KeyE' || code === 'Enter' || code === 'Mouse') this.dialogue.advance();
        else if (/^Digit[1-4]$/.test(code)) this.dialogue.pick(+code.slice(5) - 1);
        this._eat();
        continue;
      }
      if (code === 'Escape') {
        if (panels.back()) continue;
        if (this.fishing.state === 'waiting') { this.fishing._reelIn(null, 'reel'); continue; }
        if (this.fishing.active && !this.fishing.busy) { this.fishing.stop(); continue; }
        if (this.hunt.state === 'ready' || this.hunt.state === 'charge') { this.hunt.unequip(); continue; }
        panels.togglePause();
        continue;
      }
      if (panels.titleEl || panels.fading) continue;
      if (code === 'Enter' && this.coop.active && !panels.open) { this.coop.openChat(); continue; }
      if (code === 'KeyP') { panels.togglePause(); continue; }
      if (panels.pause) continue;
      if (code === 'KeyJ') { if (panels.journal) panels.closeJournal(); else panels.openJournal(); continue; }
      if (code === 'KeyM') { if (this.mode !== 'title' && (!panels.open || panels.mapEl)) { if (!hasChart() && !panels.mapEl) this.hud.showHint(hasCompass() ? 'You have no chart yet. The compass points home, and the lighthouse shows from far off.' : 'You have no chart yet. Keep the lighthouse in sight.', 4); else this.worldmap.toggle(); } continue; }
      if (code === 'Tab') { if (this.mode !== 'title') panels.toggleCargo(); continue; }
      if (panels.open || this.sinking) continue;
      if (this.mode === 'town') {
        const busy = ['reel', 'landing', 'gaff', 'show'].includes(this.fishing.state);
        if (code === 'KeyE' && !this.quests.busy) this.town.interact();
        else if ((code === 'Digit1' || code === 'KeyR' || code === 'KeyF') && !busy) { if (this.fishing.active) this.fishing.stop(); else this._shoreRod(); }
        continue;
      }
      if (this.mode !== 'sea' || this.ship.auto || this.docking) continue;
      const fightBusy = ['reel', 'landing', 'gaff', 'show'].includes(this.fishing.state) || this.hunt.state === 'fight' || this.hunt.state === 'flying' || !!this.nets.mg;
      switch (code) {
        case 'KeyF':
          if (fightBusy || ship.pl.mode === 'auto') break;
          if (this.coop.aboard != null) { if (this.fishing.active) this.fishing.stop(true); else hud.showHint('This is your friend\'s boat, and they have the helm. <b>E</b> takes you back to your own.', 4); break; }
          if (ship.pl.mode === 'helm') {
            ship.pl.mode = 'walk'; audio.play('step');
            if (ship.holdsWay && Math.abs(ship.lever) >= 0.02 && !G.s.flags.tCruiseWalk) {
              G.s.flags.tCruiseWalk = true;
              hud.showHint('Throttle stays set while you walk on deck. <b>WASD</b> to walk · <b>F</b> back to the helm.', 6);
            } else if (!G.s.flags.tWalk) {
              G.s.flags.tWalk = true;
              hud.showHint('You are on deck. Walk with <b>WASD</b>; <b>F</b> takes the helm again.', 6);
            }
          }
          else { this.fishing.stop(true); this.hunt.unequip(); ship.toHelm(); }
          break;
        case 'Digit1': case 'KeyR':
          if (fightBusy) break;
          if (this.fishing.active) this.fishing.stop(); else { this.hunt.unequip(); this.fishing.begin(); }
          break;
        case 'Digit2': case 'KeyH':
          if (fightBusy) break;
          if (this.hunt.active) this.hunt.unequip(); else { this.fishing.stop(true); this.hunt.equip(); }
          break;
        case 'Digit3': case 'KeyN':
          if (this.nets.mg) break;
          if (this.coop.aboard != null) { hud.showHint('Your net is on your own boat.', 3); break; }
          this.nets.toggle();
          break;
        case 'KeyB':
          if (fightBusy || this.coop.aboard != null) break;
          this.bell.act();
          break;
        case 'KeyG':
          if (fightBusy || this.coop.aboard != null) break;
          this.seine.act();
          break;
        case 'KeyL':
          if (fightBusy || this.coop.aboard != null) break;
          this.longline.act();
          break;
        case 'Digit4': case 'KeyP':
          if (fightBusy || this.coop.aboard != null) break;
          this.pots.act();
          break;
        case 'KeyQ': {
          if (!G.s.rod) break;
          const rigs = unlockedRigs();
          if (rigs.length <= 1) { hud.showHint('Upgrade Bait & Lures at the Tackle Shop to unlock Deep Sinker & Glow rigs.', 4.5); break; }
          const next = cycleRig();
          audio.play('equip', { volume: 0.55 });
          hud.showHint(`${ico('lure')} Rig: <b>${next.name}</b> — ${next.desc}`, 3.5);
          break;
        }
        case 'KeyC': {
          if (fightBusy) break;
          this.tossChum();
          break;
        }
        case 'KeyE': {
          if (this.coop.aboard != null) { if (!fightBusy) this.coop.leaveBoat(null); break; }
          if (this.coop.boardable && !fightBusy) { this.coop.board(); break; }
          if (this.landmarks.near && !fightBusy && !this.quests.busy) { this.landmarks.near.act(); break; }
          if (this.ports.near && !fightBusy && !this.quests.busy) { this.ports.tieUp(); break; }
          const land = this.town.landingNear(ship);
          if (land && !fightBusy) { this._stepAshore(land); }
          break;
        }
      }
    }
  }

  tossChum() {
    if (this.mode !== 'sea' || this.sinking) return;
    if ((G.s.up?.lure ?? 0) < 3) { this.hud.showHint('Upgrade Bait & Lures to Feather Jig (tier 3) to unlock Chum Toss.', 4.5); return; }
    if (this.chumCd > 0) { this.hud.showHint(`Chum ready in ${Math.ceil(this.chumCd)}s.`, 2.2); audio.play('error', { volume: 0.35 }); return; }
    const ship = this.ship;
    const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
    const tx = ship.x + fx * (ship.L * 0.5 + 5), tz = ship.z + fz * (ship.L * 0.5 + 5);
    this.world.spawnChumSpot(tx, tz, G.s.time, this.weather.type);
    this.chumCd = 45;
    this.fx.splash(tx, this.sea.height(tx, tz) + 0.15, tz, 14, 2.8);
    this.fx.spark(tx, this.sea.height(tx, tz) + 0.25, tz, 0xffcf5c, 8, 2.2);
    audio.play('splash', { volume: 0.7 });
    this.hud.toast(`${ico('lure')} Tossed chum! Rare fish and predators are drawn to the slick.`, 4.5);
  }

  // Get the rod out on the quay (if you have one yet).
  _shoreRod() {
    if (!G.s.rod) { this.hud.showHint('You have nothing to fish with.', 3); return; }
    this.fishing.begin();
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dtReal = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    // Skip 3D simulation & rendering while the opaque title painting covers the viewport.
    if (this.mode === 'title' && this.panels.titleEl && !this.panels.titleEl.classList.contains('out')) {
      audio.update(dtReal);
      this.pressed.length = 0;
      return;
    }
    this.tick(dtReal, true);
  }
  // Dev/testing helper: run the simulation forward without drawing.
  fast(seconds) { for (let i = 0, n = Math.round(seconds / 0.04); i < n; i++) this.tick(0.04, false); }

  tick(dtReal, draw) {
    const panels = this.panels;
    this._pollInput();
    this._keys();
    const coop = this.coop;
    const paused = !coop.active && (!!panels.pause || !!panels.journal || !!panels.cargo || !!panels.mapEl); // a shared sea never stops
    const dt = paused ? 0 : dtReal;
    this.time += dt;
    if (this.chumCd > 0) this.chumCd = Math.max(0, this.chumCd - dt);
    if (this._timers) for (let i = this._timers.length - 1; i >= 0; i--) { const tm = this._timers[i]; tm.t -= dt; if (tm.t <= 0) { this._timers.splice(i, 1); tm.fn(); } }

    const s = G.s, ship = this.ship, input = this.input, sea = this.sea, weather = this.weather, world = this.world;
    const sailing = this.mode === 'sea' && !this.sinking, ashore = this.mode === 'town';
    input.locked = !(sailing || ashore) || panels.open || this.hud.cardOpen || this.dialogue.open;
    if (input.actionDown && (sailing || ashore) && !paused && !this.dialogue.open && this.hud.consumeAction()) this._eat();
    if (input.locked) { input.action = false; input.actionDown = false; }

    // ---- time of day ----
    // (in co-op the clock runs even in port; a guest's days are counted from the host's clock)
    if (dt > 0 && (sailing || ashore || coop.active)) {
      const dtH = (dt * 24) / DAY_LENGTH;
      s.time += dtH;
      tickSushi(s, dtH);
      if (s.time >= 24) { s.time -= 24; if (!coop.active || coop.isHost) this._newDay(); }
      if (sailing) s.stats.playTime += dt;
    }

    // ---- world, weather, sea state ----
    const at = this.at;
    world.sonar = ship.stats.sonar ?? 0;
    world.update(dt, at.x, at.z, s.day, s.time, weather.type);
    const info = world.info, zone = info.zone;
    weather.update(dt, zone, s.time);
    if (this.seaSnap > 0) { this.seaSnap -= dt; weather.snap(); }
    const distHome = Math.hypot(at.x, at.z);
    const shelter = lerp(0.3, 1, smoothstep(70, 230, distHome));
    const ampT = this.mode === 'title' ? 0.14 : zoneBlend(info, 'wave') * weather.p.wave * shelter * (this.dev?.seaMul ?? 1);
    sea.amp = this.seaSnap > 0 ? ampT : damp(sea.amp, ampT, 0.45, dt);
    sea.chop = lerp(0.75, 1, smoothstep(40, 200, distHome));     // the harbour is sheltered, never still
    // Near the island the swell always runs in toward land, whatever the wind: inside the harbour basin it stays
    // locked to the SE harbour mouth so walking around town never spins the water texture; far out it follows the wind.
    const harborDir = -Math.PI * 0.75;
    const radial = Math.atan2(-at.x, -at.z);
    const toLand = harborDir + angDiff(harborDir, radial) * smoothstep(105, 220, distHome);
    const landK = 1 - smoothstep(180, 450, distHome);
    const swellGoal = weather.windTarget + angDiff(weather.windTarget, toLand) * landK;
    sea.setWind(weather.windDir, swellGoal);
    sea.setPalette(zonePalette(info), 1 - Math.exp(-dt * 1.5));
    sea.update(dt);

    if (sailing && dt > 0) {
      this._zoneChange(zone);
      // rogue breakers in heavy seas
      this.rogueT -= dt * clamp(sea.amp / 0.8, 0, 2.2);
      if (this.rogueT <= 0 && sea.amp > 0.5 && distHome > 300) {
        this.rogueT = rand(22, 55);
        const dir = weather.windDir + rand(-0.5, 0.5), dist = rand(85, 120), side = rand(-25, 25);
        const big = sea.amp * rand(0.55, 1.05) * (weather.type === 'storm' ? 1.25 : 1);
        const pkx = ship.x - Math.sin(dir) * dist + Math.cos(dir) * side, pkz = ship.z - Math.cos(dir) * dist - Math.sin(dir) * side, pkl = Math.round(rand(40, 75));
        if (sea.spawnPacket(pkx, pkz, dir, big, 6 + big * 2, pkl, 8 + big * 2, 34)) {
          coop.packet(pkx, pkz, dir, big, 6 + big * 2, pkl, 8 + big * 2, 34);
          if (ship.stats.sonar >= 250) { audio.play('warning', { volume: 0.5 }); this.hud.showHint(ico('radar') + ' Radar: a big breaker is coming in!', 3); }
        }
      }
    }

    // ---- ship + activities ----
    if (dt > 0) {
      ship.anchored = this.mode !== 'sea' || (ship.pl.mode !== 'helm' && !ship.netOut && !(ship.holdsWay && Math.abs(ship.lever) >= 0.02));
      ship.slowTrawl = ship.netOut && this.fishing.active;   // rod out while trawling: the boat holds a slow trawl
      ship.update(dt, input, weather, this.time);
      if (sailing) {
        const none = this._noAct ??= { ...input };
        Object.assign(none, input, { action: false, actionDown: false });
        const owner = this.nets.mg ? 'nets' : this.hunt.active ? 'hunt' : 'fish';
        if (owner === 'fish' && input.actionDown && !this.fishing.active && ship.pl.mode !== 'auto') { this.fishing.begin(); this._eat(); }
        this.fishing.update(dt, owner === 'fish' ? input : none);
        this.hunt.update(dt, owner === 'hunt' ? input : none);
        this.nets.update(dt, owner === 'nets' ? input : none);
        this.pots.update(dt);
        this.longline.update(dt);
        this.seine.update(dt);
        this.bell.update(dt);
        if (ship.shake) { if (s.settings.shake) this.gfx.addShake(ship.shake); ship.shake = 0; }
      } else if (ashore) {
        if (input.actionDown && !this.fishing.active) { this._shoreRod(); this._eat(); }
        this.fishing.update(dt, input);
      }
      this.town.update(dt, input, this.time);
      this.landing.update(dt);
      this.quests.update(dt);
      this.harbor.update(dt, this.time, { sea, hour: s.time, night: weather.night, windDir: weather.windDir, wind: weather.wind, fog: weather.p.fog, ashore: this.ashore && !this.town.site, dist: distHome, at });
      this.life.update(dt, this.time);
      this.landmarks.update(dt, this.time);
      this.isles.update(dt, this.time);
      this.ports.update(dt, this.time);
      this.iron.update(dt, this.time);
      for (const o of this.outposts) o.update(dt, this.time);
      this.ice.update(dt, this.time);
      this.edge.update(dt);
      this.rescue.update(dt);
      this.worldmap.update(dt);
      this.observe.update(dt);
    }
    this.dialogue.update(dtReal);
    coop.update(dtReal);
    this.dev?.tick(dtReal);
    _fxAt.x = this.gfx.target.x; _fxAt.z = this.gfx.target.z;
    _fxEnv.glow = zoneBlend(info, 'glow'); _fxEnv.lamps = this._cands;
    _fxEnv.camera = this.gfx.camera;
    this.surf.update(dt, _fxAt.x, _fxAt.z, weather);
    this.fx.update(dt, _fxAt, weather, _fxEnv);

    // ---- camera, lighting, render ----
    this._camera(dtReal);
    const ph = this._hull ??= { on: 1 };
    ph.x = ship.x + (ship.swayX || 0); ph.z = ship.z + (ship.swayZ || 0); ph.heading = ship.heading; ph.L = ship.L * 0.96; ph.B = ship.B * 0.92; ph.speed = ship.speed;
    ph.on = this.mode === 'title' || !G.s.boat || coop.aboard != null ? 0 : 1;
    if (sea.hulls[0] !== ph && !sea.hulls.includes(ph)) sea.hulls.push(ph);
    sea.follow(this.gfx.target.x, this.gfx.target.z);
    sea.uniforms.uPix.value = this.gfx.texel;
    sea.uniforms.uViewDir.value.copy(this.gfx.viewDir);
    // Keep the float and the hooked fish clear of the brightest sun glints.
    const line = sea.uniforms.uLineEnd.value;
    if (this.fishing.focused) {
      line.x = this.fishing.bob.x;
      line.y = this.fishing.bob.z;
    }
    line.z = damp(line.z, this.fishing.focused ? 0.96 : 0, 9, dt);
    weather.apply(this.gfx, sea, zoneBlend(info, 'glow'), zoneBlend(info, 'ice'), zoneAir(info));
    sea.setEye(this.gfx.target.x, this.gfx.target.z, this.gfx.viewH);
    const u = this.gfx.post.uniforms;
    this.flashHold = Math.max(0, this.flashHold - dtReal * 1.6);
    u.uFlash.value = Math.max(u.uFlash.value, this.flashHold);
    this.hurt = Math.max(0, this.hurt - dtReal * 1.4);
    u.uHurt.value = Math.max(this.hurt, s.hp < 0.25 && sailing ? 0.25 + Math.sin(this.time * 5) * 0.1 : 0);
    if (draw) {
      this._lights();
      this.gfx.updateCamera();
      sea.updateWake(this.gfx.renderer);
      sea.updateCoast(this.gfx.renderer, this.scene);
      if (sea.uniforms.uStyle.value >= 5.5) this.gfx.renderReflection(sea, this.time);
      this.gfx.render(this.time);
    }

    // ---- HUD, audio, saving ----
    if (this.mode !== 'title') { this.hud.update(dtReal); this._prompts(); }
    const engType = ship.stats.engineType;
    audio.setAmbience({
      sea: clamp(0.25 + sea.amp * 0.5, 0, 1), wind: clamp(weather.wind * 0.9, 0, 1), rain: clamp(weather.rainNow, 0, 1),
      work: sailing ? ship.working ?? 0 : 0, gust: weather.gust01,
      engine: sailing && engType > 0 ? clamp(Math.abs(ship.throttle) * 0.8 + 0.15, 0, 1) : 0, engineType: engType,
      harbor: 1 - smoothstep(45, 170, distHome), deep: zone.id >= 8 ? 1 : zone.id === 7 ? 0.4 : 0, night: weather.night,
    });
    audio.setMood(this.mode === 'title' || distHome < 140 ? 'harbor' : weather.p.bolt > 0.5 && zone.id < 7 ? 'storm' : zone.mood);
    audio.update(dtReal);
    if (sailing || ashore) {
      this.saveT -= dtReal;
      if (this.saveT <= 0) { this.saveT = 20; this._storePos(); saveGame(); }
    }
    this.pressed.length = 0;
  }

  _zoneChange(zone) {
    const s = G.s;
    if (zone.id === this.zoneId) return;
    const out = zone.id > this.zoneId;
    this.zoneId = zone.id;
    // phase D: the banner says straight away if this boat is not built for these waters
    const rough = zone.wave * 0.9 > this.ship.stats.wave, warn = rough ? `Too rough for the ${this.ship.stats.ship.name}. Turn back.` : '';
    if (!s.zones[zone.id]) {
      s.zones[zone.id] = true;
      this.hud.showBanner('NEW WATERS DISCOVERED', zone.name, warn || zone.tag, 5.5);
      audio.play('unlock');
      refreshContracts();
    } else this.hud.showBanner(out ? 'ENTERING' : 'BACK IN', zone.name, warn, rough ? 4 : 2.4);
    if (rough) { audio.play('warning', { volume: 0.5 }); this._later(4, () => this.hud.showHint(`${ico('warn')} The swell out here is more than your ${this.ship.stats.ship.name} is built for. The waves will break over her.`, 6)); }
    if (out && zone.danger >= 2 && !this.ship.stats.harpoon && !s.flags.tMonster) { s.flags.tMonster = true; this._later(7, () => this.hud.showHint('They say things with teeth live out here. A harpoon would be wise.', 6)); }
  }

  _camera(dt, snap = false) {
    const gfx = this.gfx, ship = this.ship;
    if (this.camLock) { gfx.viewHTarget = this.camLock.vh; gfx.follow(this.camLock.x, 0, this.camLock.z, dt, true); return; }
    const aspect = innerWidth / innerHeight;
    if (this.mode === 'title') {
      const t = performance.now() / 1000;
      gfx.viewHTarget = 60;
      gfx.follow(18 + Math.sin(t * 0.07) * 14, 0, 18 + Math.cos(t * 0.09) * 14, dt, snap);
      return;
    }
    // Frame the person and the line together, including shore fishing. Ease via
    // gfx.follow and frame the water under a leap rather than chasing its height.
    const f = this.fishing;
    if (f.focused && !this.panels.open && !this.dialogue.open && !this.sinking) {
      const a = this.rig.playerWorld(_v, 0);
      const dx = f.bob.x - a.x, dz = f.bob.z - a.z;
      const spanX = Math.abs(dx - dz) * Math.SQRT1_2;
      const spanY = Math.abs(dx + dz) * Math.SQRT1_2 * Math.sin(gfx.pitch);
      const waiting = f.state === 'waiting' || f.state === 'bite';
      const close = f.state === 'show' || f.state === 'landing';
      const view = waiting ? 16 : close ? 9.5 : 12.5;
      gfx.viewHTarget = Math.max(view * clamp(this.zoom, 0.82, 1.65),
        (spanX + 7) / aspect, spanY + 7 + Math.abs(a.y));
      gfx.follow(a.x + dx * 0.5, a.y * 0.5 + (close ? 1.45 : 0.8), a.z + dz * 0.5, dt, snap);
      return;
    }
    const base = 21 + ship.L * 1.15;
    if (this.mode === 'town') {
      const v = this.town.view(_view);
      gfx.viewHTarget = v.vh * (this.dialogue.open ? 1 : this.zoom);
      // with a shop counter open, slide the view so you stand left of the panel
      const off = this.panels.harbor ? gfx.viewH * aspect * 0.2 : 0;
      gfx.follow(v.x + off * 0.7071, v.y, v.z - off * 0.7071, dt, snap);
      return;
    }
    let vh = base * this.zoom;
    if (this.hunt.active) vh *= 1.25;
    gfx.viewHTarget = vh;
    const lead = clamp(ship.speed * 0.55, -3, 9);
    let tx = ship.x + Math.sin(ship.heading) * lead, tz = ship.z + Math.cos(ship.heading) * lead;
    if (this.hunt.fight) { tx = lerp(tx, this.hunt.fight.c.x, 0.4); tz = lerp(tz, this.hunt.fight.c.z, 0.4); }
    gfx.follow(tx, 0, tz, dt, snap);
  }

  // Hand the nearest lamps to the shared lantern-light uniforms (used by every
  // lit surface and by the sea for glow pools and reflections).
  _lights() {
    const ship = this.ship, night = clamp(this.weather.night * 1.15 + (1 - this.weather.p.dim) * 0.5, 0, 1);
    const c = this._cands, pool = this._candPool;
    c.length = 0;
    let pi = 0;
    const pushCand = (x, y, z, color, range, power, steady, d) => {
      let o = pool[pi];
      if (!o) o = pool[pi] = { x: 0, y: 0, z: 0, color: 0, range: 0, power: 1, steady: false, d: 0, k: 0 };
      pi++;
      o.x = x; o.y = y; o.z = z; o.color = color; o.range = range; o.power = power; o.steady = steady; o.d = d; o.k = d - range * 1.5;
      c.push(o);
    };
    const tx = this.gfx.target.x, tz = this.gfx.target.z;
    const reach = this.gfx.viewH * 1.5 + 12;
    if (night > 0.05) {
      for (const l of ship.model.parts.lights) { ship.toWorld(l.x, l.y, l.z, _v); pushCand(_v.x, _v.y, _v.z, l.color, l.range, l.power, l.steady, 0); }
      for (let li = 0; li < 4; li++) {
        const list = li === 0 ? this.harbor.lights : li === 1 ? this.world.lights : li === 2 ? this.extraLights : this.life.lights;
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const l = list[i];
          if (l.power !== undefined && l.power <= 0.001) continue;
          const d = Math.hypot(l.x - tx, l.z - tz);
          if (d < reach + l.range) pushCand(l.x, l.y, l.z, l.color, l.range, l.power, l.steady, d);
        }
      }
      c.sort((a, b) => a.k - b.k);
    }
    const lp = WORLD_U.uLampPos.value, lc = WORLD_U.uLampCol.value;
    // lamps at the edge of the list fade out so they never pop
    const far = c.length > NLAMP ? c[NLAMP].k : Infinity;
    const fogBoost = 1.35 + this.weather.p.fog * 0.25;
    const t = this.time;
    let n = 0;
    for (let i = 0; i < NLAMP; i++) {
      const l = c[i];
      if (!l) { lp[i].w = 0; continue; }
      const fade = far === Infinity ? 1 : clamp((far - l.k) / 6, 0, 1);
      const ph = l.x * 1.7 + l.z * 2.3;
      const flick = l.steady ? 1 : 0.93 + 0.07 * Math.sin(t * (3.6 + (Math.abs(ph) % 2.4)) + ph * 9);
      lp[i].set(l.x, l.y + 0.3, l.z, l.range * fogBoost);
      lc[i].setHex(l.color).multiplyScalar(night * fade * (l.power ?? 1) * flick * 1.15);
      n = i + 1;
    }
    WORLD_U.uLampN.value = n;
  }

  // Context prompt at the bottom of the screen.
  _prompts() {
    const ship = this.ship, hud = this.hud, f = this.fishing, hn = this.hunt;
    hud.townCues();
    if (this.panels.open || this.sinking || this.dialogue.open) { hud.setPrompt(''); return; }
    if (f.active && !this.nets.mg) {
      let tip = '';
      if (f.state === 'ready') {
        tip = G.s.stats.caught < 2 ? 'Aim with the mouse · Hold <kbd>SPACE</kbd> and release to cast'
          : this.ashore && this.town.near ? `<kbd>E</kbd> ${this.town.near.label}`
          : `Hold <kbd>SPACE</kbd> to cast · ${this.ashore ? '<kbd>R</kbd> Stow' : '<kbd>F</kbd> Helm'}`;
      } else if (f.state === 'waiting' && G.s.stats.caught < 2) tip = 'Watch the float · <kbd>SPACE</kbd> when it sinks';
      else if (f.state === 'reel' && G.s.stats.caught < 3) tip = 'Hold <kbd>SPACE</kbd> to reel · Ease off on strong runs';
      hud.setPrompt(tip);
      return;
    }
    if (this.mode === 'town') {
      hud.setPrompt(this.town.near ? `<kbd>E</kbd> ${this.town.near.label}` : '', this.town.near);
      return;
    }
    if (this.mode !== 'sea') { hud.setPrompt(''); return; }
    const landing = this.town.landingNear(ship);
    let p = '';
    if (this.nets.mg) p = '';
    else if (hn.state === 'ready') p = hn.reload > 0 ? 'Reloading…' : 'Aim with the mouse · hold <kbd>SPACE</kbd> to charge · <kbd>F</kbd> back to the helm';
    else if (hn.state === 'fight') p = 'Hold <kbd>SPACE</kbd> to haul it in — ease off when the rope strains';
    else if (this.coop.aboard != null && ship.pl.mode === 'walk') p = '<kbd>WASD</kbd> walk · <kbd>SPACE</kbd> fish · <kbd>E</kbd> back to your own boat';
    else if (this.coop.boardable) p = `<kbd>E</kbd> Climb aboard ${this.coop.boardable.name.replace(/[<>&]/g, '')}'s boat`;
    else if (this.landmarks.near) p = `<kbd>E</kbd> ${this.landmarks.near.label}`;
    else if (this.bell.active) p = this.bell.prompt();
    else if (this.seine.active) p = this.seine.prompt();
    else if (this.longline.prompt()) p = this.longline.prompt();
    else if (this.pots.near) p = this.pots.prompt();
    else if (this.ports.near) p = '<kbd>E</kbd> Tie up at Coral Quay';
    else if (landing) p = `<kbd>E</kbd> ${landing.label}`;
    else if (this.quests.drillPrompt) p = this.quests.drillPrompt;
    else if (this.observe.target) p = this.observe.prompt;
    else if (ship.pl.mode === 'walk') p = ship.holdsWay && Math.abs(ship.lever) >= 0.02 ? '<kbd>WASD</kbd> walk · <kbd>F</kbd> take the helm (cruising)' : '<kbd>WASD</kbd> walk · <kbd>SPACE</kbd> fish · <kbd>F</kbd> take the helm';
    else if (ship.pl.mode === 'helm' && Math.abs(ship.speed) < 1.2 && G.s.stats.caught < 3 && Math.hypot(ship.x, ship.z) > 95) p = '<kbd>SPACE</kbd> get your rod out';
    if (holdUsed() >= ship.stats.holdCap - 0.4 && !p && !landing) p = ico('crate') + ' Hold full — sail home to sell';
    hud.setPrompt(p);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.game = new Game();
    // ?dev=1: weather, sea and boat controls for testing (tools/dev.js, never loaded otherwise)
    if (new URLSearchParams(location.search).has('dev')) import('../tools/dev.js').then((m) => m.attachGameDev(window.game)).catch((e) => console.error(e));
  }
  catch (e) {
    console.error(e);
    document.getElementById('ui').innerHTML = `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:40px;font-size:20px">Saltwhistle could not start.<br>${String(e.message ?? e)}<br><br>It needs a browser with WebGL 2.</div>`;
  }
});
