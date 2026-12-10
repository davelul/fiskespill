// Calls for a tow (after quest 20, Stuck Fast). Now and then, while you are out at sea, Dory comes on the radio:
// a boat has lost her engine somewhere near you. Sail over, press E to pass a line, and tow her in to the
// nearest harbour you know (Saltwhistle, Coral Quay or Ironholm) for a fee that grows with the zone she was in.
// At most one call a day; a call you leave alone is over by the same hour next day (her skipper got the engine
// going). The call is kept in the save (G.s.rescue), but a tow in progress is not: after a reload she waits
// where the line parted.
// The same tow carries the lifeboats of Mayday in the Reach (quest 32, step type 'lifeboats'): while that step
// runs there are no calls, and the boat to find is the first of the step's `boats` not yet brought in.

import * as THREE from 'three';
import { buildBoat } from '../models/boat.js';
import { buildCharacter } from '../models/character.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { ZONES, zoneInfo } from '../data/zones.js';
import { PLACES } from './landmarks.js';
import { PORTS } from '../data/story.js';
import { G, saveGame } from '../game/state.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { fmtMoney, makeRng, clamp, damp, angDiff, lerp, rand, TAU } from '../util.js';

const ROPE = 7.5;
const HULLS = [
  { hull: 0x8f3a2e, bottom: 0x2a2a2e, stripe: 0xf4efe2, deck: 0xc49a66, cabin: 0xf4efe2, roof: 0x34506b, trim: 0x22323f },
  { hull: 0x2f5f8f, bottom: 0x7a2b24, stripe: 0xf2c230, deck: 0xc49a66, cabin: 0xf4efe2, roof: 0xc0392b, trim: 0x22323f },
  { hull: 0xe8e0cc, bottom: 0x3a5a3a, stripe: 0x3a5a3a, deck: 0xb08a5a, cabin: 0xd9c79a, roof: 0x3a5a3a, trim: 0x2a2a2e },
  { hull: 0x4a6a4a, bottom: 0x2a2a2e, stripe: 0xe8a030, deck: 0xc49a66, cabin: 0xf4efe2, roof: 0x7a3a2a, trim: 0x22323f },
];
const SKIPPERS = [
  { name: 'Bram', outfit: { coat: 0xe8a030, pants: 0x34506b, skin: 0xe6b58c, hat: 'beanie', hatCol: 0x2a2a2e, boots: 0x2a2a2e, beard: 0x5a4030 } },
  { name: 'Winnie', outfit: { coat: 0x4a8fb8, pants: 0x3a3f4a, skin: 0xc98f62, hat: 'bucket', hatCol: 0xf2c230, hair: 0x2a2a2e, boots: 0x2a2a2e } },
  { name: 'Ezra', outfit: { coat: 0xd9402e, pants: 0x2a2a2e, skin: 0xf0c8a0, hat: 'cap', hatCol: 0x22323f, boots: 0x4a3a2a } },
  { name: 'Gwen', outfit: { coat: 0x5a8f4a, pants: 0x6e5a40, skin: 0xd9a070, hat: 'none', hair: 0xb5532a, boots: 0x4a3a2a } },
];
const LIFEBOAT = { hull: 0xe8702a, bottom: 0xe8702a, stripe: 0xf4efe2, deck: 0xd9d2c0, cabin: 0xe8702a, roof: 0xf4efe2, trim: 0x2a2a2e };
const fee = (zone) => Math.round(60 + ZONES[zone].value * 5);
const clock = (s) => s.day * 24 + s.time;

export class Rescue {
  constructor(game) {
    this.g = game;
    this.towing = false;
    this.checkT = 40;
    this.boat = null; this.seed = -1;
    const lm = new THREE.LineBasicMaterial({ color: 0xd9c79a });
    this.rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 9 }, () => new THREE.Vector3())), lm);
    this.rope.frustumCulled = false; this.rope.visible = false;
    game.scene.add(this.rope);
    this.tb = { x: 0, z: 0, h: 0, y: 0, v: 0, pitch: 0, roll: 0 };
    this.hull = { x: 0, z: 0, heading: 0, L: 0, B: 0, speed: 0, on: 1 };
    this.col = { group: new THREE.Group(), x: 0, z: 0, r: 0, isle: null, ph: 0, soft: true };
    game.landmarks.props.push(this.col);
    this.saved = null;     // a boat you brought in, still lying where you left her until you sail off
    this.qpos = {};        // where a lifeboat was left when its tow line parted (not saved)
  }

  // May the radio ring at all? Dory has a radio from Stuck Fast on.
  get on() { return !!G.s.done.q20; }

  // The harbours you could bring her in to, nearest first.
  _havens(x, z) {
    const s = G.s, out = [{ name: 'Saltwhistle', x: 0, z: 0, r: 90 }];
    for (const { place, flag } of Object.values(PORTS)) { const p = PLACES[place]; if (p && s.flags[flag]) out.push({ name: p.name, x: p.x, z: p.z, r: (p.r ?? 18) + 30 }); }
    return out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  // The boat that needs a tow right now: a lifeboat the story wants, or a radio call. Null if none.
  _cur() {
    const st = this.g.quests?.step;
    if (st?.type === 'lifeboats') {
      const k = st.boats.findIndex((b) => !G.s.quest.got[b]);
      if (k < 0) return null;
      const id = st.boats[k], p = this.qpos[id] ?? PLACES[id];
      return { quest: true, id, x: p.x, z: p.z, h: p.h ?? 0.8, seed: 900001 + k, zone: zoneInfo(p.x, p.z).zone.id };
    }
    return G.s.rescue;
  }
  get _questTow() { return this.g.quests?.step?.type === 'lifeboats'; }

  // The places the call wants you at, for the quest marks and the minimap (quests.seaSpots adds them).
  spots(out) {
    const r = this._cur();
    if (!r || this.g.mode !== 'sea') return;
    // the last lifeboat is still lying in harbour: point at where the next one drifts, she is built once you sail off
    if (this.saved) { if (r.quest) out.push({ x: r.x, z: r.z, r: 30, label: `${PLACES[r.id].boat ? 'The ' + PLACES[r.id].boat : 'A lifeboat'} adrift`, act: () => {} }); return; }
    if (this.towing) { const hv = this._havens(this.tb.x, this.tb.z)[0]; out.push({ x: hv.x, z: hv.z, r: hv.r, auto: true, label: '', act: () => this._arrive(hv) }); }
    else out.push({ x: this.tb.x, z: this.tb.z, r: 15, label: 'Pass her a tow line', act: () => this._start() });
  }

  // Dory comes on the radio.
  _call() {
    const g = this.g, s = G.s, ship = g.ship;
    for (let k = 0; k < 10; k++) {
      const a = rand(TAU), d = rand(170, 260), x = ship.x + Math.cos(a) * d, z = ship.z + Math.sin(a) * d;
      if (Math.hypot(x, z) < 160) continue;
      if (g.world.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 18)) continue;
      const zone = zoneInfo(x, z).zone.id, seed = Math.floor(Math.random() * 1e6);
      s.rescue = { x, z, h: rand(TAU), zone, seed, until: clock(s) + 24 };
      s.rescueDay = s.day; G.dirty = true;
      this._build();
      const who = SKIPPERS[seed % SKIPPERS.length].name, dir = compass(x - ship.x, z - ship.z);
      audio.play('quest'); audio.play('bell', { delay: 0.3, volume: 0.35 });
      g.hud.toast(`${ico('chat')} <b>Dory on the radio:</b> "${who}'s boat has lost her engine, about ${Math.round(d / 10) * 10} m ${dir} of you. Can anyone give her a tow?"`, 9);
      g.hud.toast(`${ico('rope')} Tow her in to the nearest harbour for <span class="money">${fmtMoney(fee(zone))}</span>`, 6);
      saveGame();
      return;
    }
  }

  _build() {
    const r = this._cur();
    if (!r || this.seed === r.seed) return;
    this._dispose();
    const pl = r.quest ? PLACES[r.id] : null;   // a boat the story names (the Ptarmigan) brings her own hull and skipper
    const def = { ...SHIP_BY_ID[pl?.ship ?? 'skiff'], col: r.quest ? pl.col ?? LIFEBOAT : HULLS[r.seed % HULLS.length] };
    this.cur = r;
    this.def = def;
    this.boat = buildBoat(def, { engine: 1, lights: 1 });
    this.boatG = new THREE.Group(); this.boatG.rotation.order = 'YXZ'; this.boatG.add(this.boat.group);
    const sk = pl?.skipper ?? SKIPPERS[r.seed % SKIPPERS.length];
    this.skipper = buildCharacter(sk.outfit);
    const helm = this.boat.lay.helm;
    this.skipper.group.position.set(helm.x, this.boat.deck.y, helm.z); this.skipper.group.rotation.y = helm.face;
    this.boatG.add(this.skipper.group);
    this.g.scene.add(this.boatG);
    this.hull.L = def.L * 0.96; this.hull.B = def.B * 0.92;
    const t = this.tb; t.x = r.x; t.z = r.z; t.h = r.h; t.v = 0;
    this.seed = r.seed;
  }
  _dispose() {
    if (!this.boatG) return;
    this.g.scene.remove(this.boatG);
    this.boatG.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    const hulls = this.g.sea.hulls; if (hulls.includes(this.hull)) hulls.splice(hulls.indexOf(this.hull), 1);
    this.boatG = null; this.boat = null; this.seed = -1; this.col.r = 0;
  }

  _start() {
    if (!this._cur() || this.towing) return;
    this.towing = true; this.g.ship.towing = true; this.saved = null;
    audio.play('equip'); audio.play('creak', { delay: 0.3, volume: 0.5 });
    const hv = this._havens(this.tb.x, this.tb.z)[0];
    this.g.hud.toast(`${ico('rope')} Tow line fast. Take her in to <b>${hv.name}</b>, slow and steady`, 5);
    this.g.quests.rev++;
  }
  _drop(why) {
    const r = this._cur();
    this.towing = false; this.g.ship.towing = false; this.rope.visible = false;
    if (r?.quest) this.qpos[r.id] = { x: this.tb.x, z: this.tb.z, h: this.tb.h };
    else if (r) { r.x = this.tb.x; r.z = this.tb.z; r.h = this.tb.h; G.dirty = true; }
    if (why) this.g.hud.toast(`${ico('warn')} ${why}`, 5);
    this.g.quests.rev++;
  }
  _arrive(hv) {
    const s = G.s, r = this._cur();
    if (!r || !this.towing) return;
    this.towing = false; this.g.ship.towing = false; this.rope.visible = false;
    if (r.quest) {   // a lifeboat from the Reach
      s.quest.got[r.id] = true; G.dirty = true; this.saved = true; this.seed = -2;
      audio.play('dock'); audio.play('bell', { delay: 0.4, volume: 0.4 });
      const st = this.g.quests.step, n = st.boats.filter((b) => s.quest.got[b]).length;
      const boat = PLACES[r.id].boat;
      this.g.hud.toast(boat ? `${ico('check')} The <b>${boat}</b> is safe at ${hv.name}` : `${ico('check')} Lifeboat brought in to ${hv.name}: <b>${n} of ${st.boats.length}</b>`, 5);
      this.g.quests.rev++;
      if (n >= st.boats.length) this.g.quests._advance(); else saveGame();
      return;
    }
    const pay = fee(r.zone);
    s.money += pay; s.stats.earned += pay; s.rescue = null; G.dirty = true;
    this.saved = true;
    audio.play('dock'); audio.play('coin', { delay: 0.3 }); audio.play('bell', { delay: 0.5, volume: 0.4 });
    this.g.hud.toast(`${ico('check')} Towed safe in to ${hv.name}. Her skipper pays you <span class="money">${fmtMoney(pay)}</span>`, 6);
    this.g.quests.rev++;
    saveGame();
  }

  update(dt) {
    const g = this.g, s = G.s, ship = g.ship, sea = g.sea;
    const atSea = g.mode === 'sea' && !g.sinking;
    // a call that nobody answered is over
    if (s.rescue && !this.towing && clock(s) > s.rescue.until) {
      s.rescue = null; G.dirty = true;
      if (atSea) g.hud.toast(`${ico('chat')} <b>Dory on the radio:</b> "Never mind that tow. She got her engine going again."`, 5);
    }
    const cur = this._cur();
    if (!cur && !this.saved && this.boatG) this._dispose();
    if (cur && !this.saved && (!this.boatG || this.seed !== cur.seed)) this._build();
    // now and then, the radio (not while the story has you hunting for lifeboats)
    if (atSea && this.on && !this._questTow && !s.rescue && !this.saved && s.rescueDay !== s.day && !ship.towing && !g.coop?.active && Math.hypot(ship.x, ship.z) > 150) {
      this.checkT -= dt;
      if (this.checkT <= 0) { this.checkT = rand(40, 70); if (Math.random() < 0.18) this._call(); }
    }
    if (!this.boatG) return;
    const tb = this.tb;
    if (this.towing) {
      if (!atSea) { this._drop(g.sinking ? 'The tow line parted. She is adrift where you left her.' : null); return; }
      const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
      const sx = ship.x - fx * ship.L * 0.5, sz = ship.z - fz * ship.L * 0.5;
      const reach = ROPE + this.def.L * 0.5;
      let dx = tb.x - sx, dz = tb.z - sz, d = Math.hypot(dx, dz) || 1;
      const ox = tb.x, oz = tb.z;
      if (d > reach) { tb.x = sx + (dx / d) * reach; tb.z = sz + (dz / d) * reach; d = reach; }
      tb.v = Math.hypot(tb.x - ox, tb.z - oz) / Math.max(dt, 1e-3);
      tb.h += angDiff(tb.h, Math.atan2(sx - tb.x, sz - tb.z)) * Math.min(1, dt * (0.6 + tb.v * 0.25));
      const bx = tb.x + Math.sin(tb.h) * this.def.L * 0.46, bz = tb.z + Math.cos(tb.h) * this.def.L * 0.46;
      const sag = clamp((reach - d) / 2, 0, 1) * 1.1 + 0.15;
      const pos = this.rope.geometry.attributes.position, y0 = ship.y + ship.deck.y + 0.35, y1 = tb.y + this.boat.deck.y + 0.4;
      for (let i = 0; i < 9; i++) { const k = i / 8; pos.setXYZ(i, lerp(sx, bx, k), lerp(y0, y1, k) - Math.sin(k * Math.PI) * sag, lerp(sz, bz, k)); }
      pos.needsUpdate = true; this.rope.visible = true;
    } else tb.v = 0;
    const distBoat = Math.hypot(tb.x - ship.x, tb.z - ship.z);
    if (this.saved && distBoat > 140) { this.saved = null; this._dispose(); return; }
    this.col.x = tb.x; this.col.z = tb.z; this.col.r = this.towing ? 0 : this.def.L * 0.34;
    this.boatG.visible = distBoat < 400;
    if (distBoat > 200) { const hulls = sea.hulls; if (hulls.includes(this.hull)) hulls.splice(hulls.indexOf(this.hull), 1); return; }
    const fx = Math.sin(tb.h), fz = Math.cos(tb.h), px = fz, pz = -fx, hl = this.def.L * 0.38, hb = this.def.B * 0.42;
    const hBow = sea.height(tb.x + fx * hl, tb.z + fz * hl), hStern = sea.height(tb.x - fx * hl, tb.z - fz * hl);
    const hPort = sea.height(tb.x + px * hb, tb.z + pz * hb), hStbd = sea.height(tb.x - px * hb, tb.z - pz * hb);
    tb.y = damp(tb.y, (hBow + hStern + hPort + hStbd) / 4 + 0.03, 6, dt);
    tb.pitch = damp(tb.pitch, -Math.atan2(hBow - hStern, hl * 2), 5, dt);
    tb.roll = damp(tb.roll, Math.atan2(hPort - hStbd, hb * 2), 5, dt);
    this.boatG.position.set(tb.x, tb.y, tb.z);
    this.boatG.rotation.set(tb.pitch, tb.h, tb.roll);
    this.skipper.animate(dt, this.towing ? 'steer' : 'cheer', 1);
    const h = this.hull; h.x = tb.x; h.z = tb.z; h.heading = tb.h; h.speed = this.towing ? tb.v : 0;
    const hulls = sea.hulls, on = distBoat < 110;
    if (on && !hulls.includes(h)) hulls.push(h); else if (!on && hulls.includes(h)) hulls.splice(hulls.indexOf(h), 1);
  }
}

// Which way that is on the chart, from the boat: 'north-east', ...
function compass(dx, dz) {
  // the camera looks toward -x/-z, so "up the screen" is -x-z; call that north
  const a = Math.atan2(dx - dz, -(dx + dz));   // 0 = north (screen up), clockwise
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return names[((Math.round(a / (TAU / 8)) % 8) + 8) % 8];
}
