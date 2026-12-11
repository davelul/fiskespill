// Phase G: islands across the wide sea, the folk on the special ones, and buried treasure.
// The layout comes from one fixed seed, so every game has the same islands in the same places, spread thin so the
// sea stays open. Islands are only built when you come near and dropped again when you leave. They join the
// landmarks' prop list, so the world collides with them and draws surf round them, and town.landingNear lets you
// step ashore on any that you can land on (town.js asks footSpots() for what there is to do on one).
// Treasure maps (G.s.tmaps) come from fish bellies, the traders and the ruins; each points at a spot on a
// landable island, shown on the chart (M) and as a red X on the ground. Dig there with a spade from the Tackle Shop.

import * as THREE from 'three';
import { buildIsle, skerry, buildSpecial, xMark, openChest, LIT_GLASS, DARK_GLASS } from '../models/isle.js';
import { buildCharacter } from '../models/character.js';
import { QY } from '../models/harbor.js';
import { disposeObject } from '../render/builder.js';
import { PLACES, SURVEY_SPOTS, LANE_SPOTS } from './landmarks.js';
import { glyph } from './town.js';
import { SPECIAL_ISLES, FOLK, TRADERS, TREASURE, mapPrice, MAX_MAPS } from '../data/isles.js';
import { RELICS } from '../data/relics.js';
import { FISH } from '../data/fish.js';
import { ZONES, zoneInfo, WORLD_EDGE, HARBOUR_R } from '../data/zones.js';
import { G, saveGame, addCargo } from '../game/state.js';
import { bus } from '../game/bus.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { fmtMoney } from '../util.js';
import { makeRng, TAU, angDiff } from '../util.js';

const GRID = 1500;                                                   // one try for an island per square this size
const LAND_P = { 2: 0.45, 3: 0.4, 4: 0.3, 5: 0.22, 6: 0.3, 7: 0.3, 8: 0.25, 9: 0.25 };
const ROCK_P = 0.28;
const NEAR = 520, FAR = 760, NEAR_SPECIAL = 1400, FAR_SPECIAL = 1700;
const GOLD = 0xffcf5c;
const ray = new THREE.Raycaster(), _down = new THREE.Vector3(0, -1, 0), _o = new THREE.Vector3();

// Every island in the world: specials first, then the scatter. { i, x, z, R, zone, kind, sp, name }
function layout() {
  const out = [], rnd = makeRng(20261211);
  const avoid = [...Object.values(PLACES).map((p) => [p.x, p.z, 450]), ...Object.values(SURVEY_SPOTS).map((p) => [p.x, p.z, 260]), ...LANE_SPOTS.map(([x, z]) => [x, z, 260])];
  const clear = (x, z, gap) => avoid.every(([ax, az, r]) => Math.hypot(ax - x, az - z) > r + gap) && out.every((d) => Math.hypot(d.x - x, d.z - z) > d.R + gap + 260);
  for (const sp of SPECIAL_ISLES) out.push({ i: out.length, x: sp.x, z: sp.z, R: 19, zone: zoneInfo(sp.x, sp.z).zone.id, kind: sp.kind, sp, name: sp.name });
  const n = Math.ceil(WORLD_EDGE / GRID);
  for (let gz = -n; gz < n; gz++) for (let gx = -n; gx < n; gx++) {
    const roll = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd()];
    const x = (gx + 0.15 + roll[0] * 0.7) * GRID, z = (gz + 0.15 + roll[1] * 0.7) * GRID, d = Math.hypot(x, z);
    if (d > 1300 && d < WORLD_EDGE - 400) {
      const zone = zoneInfo(x, z).zone.id, R = 11 + roll[3] * 9;
      if (roll[2] < (LAND_P[zone] ?? 0) && clear(x, z, R + 40)) out.push({ i: out.length, x, z, R, zone, kind: 'isle', name: null });
    }
    const x2 = (gx + 0.1 + roll[4] * 0.8) * GRID, z2 = (gz + 0.1 + roll[5] * 0.8) * GRID, d2 = Math.hypot(x2, z2);
    if (d2 > 1100 && d2 < WORLD_EDGE - 300 && roll[6] < ROCK_P && clear(x2, z2, 30)) out.push({ i: out.length, x: x2, z: z2, R: 6, zone: zoneInfo(x2, z2).zone.id, kind: 'skerry', name: null });
  }
  return out;
}

const WHEN = { day: 'by day', night: 'at night', dawn: 'at dawn', dusk: 'at dusk' };
const SKY = { clear: 'under a clear sky', rain: 'in the rain', storm: 'in a storm', fog: 'in fog', snow: 'when it snows' };

export class Isles {
  constructor(game) {
    this.g = game;
    this.props = game.landmarks.props;
    this.defs = layout();
    this.bySp = Object.fromEntries(this.defs.filter((d) => d.sp).map((d) => [d.sp.id, d]));
    game.world.reserved = this.defs;          // the world's scatter keeps out of their way
    this.built = new Map();                   // def index -> { d, prop, glass, marks: [], extra: [] }
    this.folk = {};                           // id -> { ch, x, y, z, face, pose, mark }
    this.t = 0;
    bus.on('catch', (c) => this._belly(c));
  }

  get s() {
    const s = G.s;
    s.tmaps ??= [];
    s.isle ??= {};
    s.isle.searched ??= {}; s.isle.met ??= {}; s.isle.bought ??= {};
    return s;
  }

  // ---- streaming -------------------------------------------------------------------------------------
  update(dt, time) {
    const g = this.g, at = g.at;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.5;
      for (const d of this.defs) {
        const dist = Math.hypot(d.x - at.x, d.z - at.z), sp = !!d.sp;
        if (!this.built.has(d.i) && dist < (sp ? NEAR_SPECIAL : NEAR)) this._build(d);
        else if (this.built.has(d.i) && dist > (sp ? FAR_SPECIAL : FAR) && g.town?.site !== this.built.get(d.i).prop) this._drop(d.i);
      }
    }
    // the folk stand about, and turn to you when you talk
    for (const id in this.folk) {
      const f = this.folk[id];
      if (!f.ch.group.parent) continue;
      const talking = g.mode === 'town' && g.dialogue.open && g.town.talkTo === id;
      const want = talking ? Math.atan2(g.town.pl.x - f.x, g.town.pl.z - f.z) : f.face;
      f.ch.group.rotation.y += angDiff(f.ch.group.rotation.y, want) * Math.min(1, dt * 6);
      f.ch.animate(dt, f.pose);
      if (f.mark) { f.mark.visible = !this.s.isle.met[id] && !g.dialogue.open; f.mark.position.y = f.y + 2.35 + Math.sin(time * 2.6) * 0.1; }
    }
  }

  _build(d) {
    const g = this.g, rnd = makeRng(5000 + d.i * 7919);
    let def;
    if (d.kind === 'skerry') def = skerry(rnd, d.zone);
    else if (d.kind === 'isle') def = buildIsle(rnd, d.zone, d.R);
    else def = buildSpecial(d.sp, rnd, d.zone);
    const rot = d.sp ? 0 : rnd() * TAU;
    def.group.position.set(d.x, 0, d.z); def.group.rotation.y = rot;
    g.scene.add(def.group);
    def.group.updateMatrixWorld(true);
    const prop = { group: def.group, r: def.r, isle: def.isle, isleR: def.isleR, fauna: def.fauna, anim: def.anim, x: d.x, z: d.z, ph: (d.i * 0.37) % 10, place: 'isle' + d.i, name: d.name, isleDef: d };
    this.props.push(prop);
    const rec = { d, prop, glass: def.glass ?? null, spots: def.spots ?? {}, lampY: def.lampY, marks: [], extra: [] };
    this.built.set(d.i, rec);
    for (const l of def.lamps ?? []) { const lp = { group: new THREE.Group(), x: d.x + l.x, z: d.z + l.z, r: 0, isle: null, ph: 0, light: { y: l.y, color: 0xffc27a, range: 9 } }; this.props.push(lp); rec.extra.push(lp); }
    // the people who live there
    for (const [id, [x, z, face, pose]] of Object.entries(rec.spots.people ?? {})) {
      let f = this.folk[id];
      if (!f) {
        f = this.folk[id] = { ch: buildCharacter(FOLK[id].outfit, 1), pose, face, x: d.x + x, z: d.z + z, y: QY };
        f.mark = glyph('!', GOLD); f.mark.position.set(f.x, f.y + 2.35, f.z);
      }
      f.ch.group.position.set(f.x, f.y, f.z); f.ch.group.rotation.y = face;
      g.scene.add(f.ch.group, f.mark);
    }
    if (d.kind === 'lighthouse') this._light(rec);
    this._marks(rec);
  }

  _drop(i) {
    const rec = this.built.get(i);
    if (!rec) return;
    this.built.delete(i);
    for (const p of [rec.prop, ...rec.extra]) { const k = this.props.indexOf(p); if (k >= 0) this.props.splice(k, 1); }
    for (const m of [...rec.marks, ...(rec.chests ?? [])]) { m.removeFromParent(); disposeObject(m); }
    for (const id of Object.keys(rec.spots.people ?? {})) { const f = this.folk[id]; if (f) { f.ch.group.removeFromParent(); f.mark.removeFromParent(); } }
    disposeObject(rec.prop.group);
  }

  // How high the ground is at (x, z) on a built island.
  _groundY(rec, x, z) {
    _o.set(x, 30, z);
    ray.set(_o, _down);
    const hit = ray.intersectObject(rec.prop.group, true).find((h) => h.object.isMesh && h.object.name !== 'glow');
    return hit ? hit.point.y : QY;
  }

  // ---- treasure maps --------------------------------------------------------------------------------
  // Where each map you hold says to dig, in the world.
  mapSpots() {
    return this.s.tmaps.map((m) => { const d = this.defs[m.i]; return d ? { m, d, x: d.x + Math.cos(m.a) * m.r, z: d.z + Math.sin(m.a) * m.r, sea: m.sea } : null; }).filter(Boolean);
  }
  // A new map to a chest in `sea` (or the nearest sea in toward home that has an island). Returns it, or null.
  newMap(sea, from) {
    const s = this.s;
    if (s.tmaps.length >= MAX_MAPS) return null;
    const taken = new Set(s.tmaps.map((m) => m.i));
    for (let z = sea; z >= 2; z--) {
      const pool = this.defs.filter((d) => d.kind === 'isle' && d.zone === z && !taken.has(d.i));
      if (!pool.length) continue;
      const d = pool[Math.floor(Math.random() * pool.length)];
      const m = { i: d.i, a: Math.random() * TAU, r: Math.random() * d.R * 0.24, sea: z, from };
      s.tmaps.push(m);
      const rec = this.built.get(d.i); if (rec) this._marks(rec);
      saveGame();
      return m;
    }
    return null;
  }
  // Put the red X down on an island for every map that leads there.
  _marks(rec) {
    for (const m of rec.marks) { m.removeFromParent(); disposeObject(m); }
    rec.marks = [];
    for (const sp of this.mapSpots()) {
      if (sp.d !== rec.d) continue;
      const mk = xMark(); mk.position.set(sp.x, this._groundY(rec, sp.x, sp.z) + 0.02, sp.z);
      this.g.scene.add(mk); rec.marks.push(mk);
    }
  }
  // Something in a fish's belly. Rarer fish, better odds; never in the harbour.
  _belly(c) {
    const g = this.g, s = this.s;
    if (!c.ok || !c.sp || c.sp.rarity < 1 || s.tmaps.length >= MAX_MAPS || Math.hypot(g.at.x, g.at.z) < HARBOUR_R * 2) return;
    if (Math.random() > 0.01 + c.sp.rarity * 0.006) return;
    const m = this.newMap(Math.max(2, c.sp.zone), 'fish');
    if (!m) return;
    audio.play('coin', { delay: 0.6 });
    g._later(2.2, () => g.hud.showBanner('IN ITS BELLY', 'An old treasure map', `It leads somewhere in ${ZONES[m.sea].name}. Look for the X on your chart (M).`, 5));
  }
  // Dig where the X is.
  _dig(sp, rec) {
    const g = this.g, s = this.s, town = g.town;
    if (!s.flags.spade) { g.hud.showHint(`${ico('spade')} You need a spade. Tidewell sells one at the Tackle Shop.`, 5); audio.play('error'); return; }
    const pl = town.pl, y = this._groundY(rec, sp.x, sp.z);
    pl.mode = 'busy'; pl.poseOverride = 'haul'; pl.face = Math.atan2(sp.x - pl.x, sp.z - pl.z);
    let n = 0;
    const dig = () => {
      g.fx.spark(sp.x, y + 0.2, sp.z, 0x8a6a46, 6, 2.2); audio.play('crunch', { volume: 0.35 });
      if (++n < 4) { g._later(0.45, dig); return; }
      pl.mode = 'walk'; pl.poseOverride = null;
      s.tmaps.splice(s.tmaps.indexOf(sp.m), 1);
      const coin = Math.round(TREASURE[sp.sea] * (0.8 + Math.random() * 0.5));
      s.money += coin; s.stats.earned += coin; s.isle.dug = (s.isle.dug ?? 0) + 1;
      const left = Object.keys(RELICS).filter((id) => RELICS[id].chest && !s.relics.includes(id));
      const relic = sp.sea >= 3 && left.length && Math.random() < 0.3 ? left[Math.floor(Math.random() * left.length)] : null;
      if (relic) s.relics.push(relic);
      const ch = openChest(); ch.position.set(sp.x, y, sp.z); g.scene.add(ch); (rec.chests ??= []).push(ch);
      this._marks(rec);
      g.fx.spark(sp.x, y + 0.8, sp.z, 0xffd76a, 14, 3);
      for (let i = 0; i < 5; i++) audio.play('coin', { delay: 0.1 + i * 0.08, pitch: 1 + i * 0.05 });
      g.hud.showBanner('TREASURE', fmtMoney(coin), relic ? `And at the bottom of the chest: ${RELICS[relic].name}.` : `Buried in ${ZONES[sp.sea].name}.`, 4.5);
      g.hud.lastMoney = -1;
      saveGame();
    };
    dig();
  }

  // ---- the folk -----------------------------------------------------------------------------------------
  person(id) { const f = this.folk[id]; return f && f.ch.group.parent ? f : null; }

  async talk(id) {
    const g = this.g, s = this.s, met = !!s.isle.met[id];
    g.town.talkTo = id;
    s.isle.met[id] = true;
    if (id === 'ambrose') {
      if (!met) {
        await g.dialogue.say([
          ['ambrose', 'Hm. A visitor. The gulls said someone was coming. The gulls say a lot of things.'],
          ['ambrose', 'I have lived on this knoll since before your harbour had a lighthouse. I watch the water, and the water tells me what is down there.'],
          ['ambrose', 'Here. I took this out of a cod years ago and never had the knees for digging. Somebody should.'],
        ]);
        const m = this.newMap(3, 'ambrose');
        if (m) g.hud.showBanner('A TREASURE MAP', 'Old Ambrose\'s map', `It leads somewhere in ${ZONES[m.sea].name}. The X is on your chart (M).`, 4.5);
        if (!s.flags.spade) await g.dialogue.say([['ambrose', 'You will want a spade. Tidewell sells them, when he remembers where he put them.']]);
        s.isle.tipDay = s.day; s.isle.tip = null;
        saveGame();
        return;
      }
      if (s.isle.tipDay !== s.day) { s.isle.tipDay = s.day; s.isle.tip = this._tip(); saveGame(); }
      await g.dialogue.say(s.isle.tip ? [['ambrose', 'Sit a minute. The water told me something last night.'], ['ambrose', s.isle.tip]] : [['ambrose', 'The water has been quiet today. Come back tomorrow, and bring me news of the harbour.']]);
      return;
    }
    const tr = TRADERS[id];
    if (!met) {
      await g.dialogue.say(id === 'wick' ? [
        ['wick', 'A customer! All the way out here! Mind the crates, they are the furniture.'],
        ['wick', 'Maps to buried chests, and little things that bring a fisher luck. I find them, I sell them, and I do not ask where they came from.'],
      ] : [
        ['orla', 'You came through that weather in that? I like you already.'],
        ['orla', 'I trade in maps to the far seas and the odd things those seas give up. The stall is open while the flag is up.'],
      ]);
    }
    g.fishing.stop(true);
    g.panels.onHarborClose = null;
    g.panels.openHarbor(tr.tab);
    saveGame();
  }

  // A legendary or mythic fish you have not caught yet, in a sea you have sailed, and when it comes up.
  _tip() {
    const s = this.s, pool = FISH.filter((f) => f.rarity >= 4 && f.method === 'rod' && s.zones[f.zone] && !s.journal[f.id]);
    if (!pool.length) return null;
    const f = pool[Math.floor(Math.random() * pool.length)];
    const when = [f.when && WHEN[f.when], f.weather && SKY[f.weather]].filter(Boolean);
    return `There is a ${f.name} in ${ZONES[f.zone].name}. ${when.length ? `It only comes up ${when.join(' and ')}.` : 'It comes up at any hour, but not often.'}`;
  }

  // What a trader has today. { maps: [{ sea, price }], soldOut, relics: [{ id, price, have }] }
  stock(who) {
    const s = this.s, tr = TRADERS[who];
    return {
      maps: tr.seas.filter((z) => s.zones[z]).map((sea) => ({ sea, price: mapPrice(sea) })),
      soldOut: s.isle.bought[who] === s.day,
      full: s.tmaps.length >= MAX_MAPS,
      relics: Object.keys(RELICS).filter((id) => RELICS[id].sold === who).map((id) => ({ id, price: who === 'wick' ? 2500 : 25000, have: s.relics.includes(id) })),
    };
  }
  buyMap(who, sea) {
    const s = this.s, st = this.stock(who), price = mapPrice(sea);
    if (st.soldOut || st.full || s.money < price) { audio.play('error'); return false; }
    const m = this.newMap(sea, who);
    if (!m) { audio.play('error'); return false; }
    s.money -= price; s.isle.bought[who] = s.day;
    audio.play('buy');
    this.g.hud.toast(`${ico('map')} A map to a chest in <b>${ZONES[m.sea].name}</b>. The X is on your chart.`, 4);
    return true;
  }
  buyRelic(who, id) {
    const s = this.s, r = this.stock(who).relics.find((o) => o.id === id);
    if (!r || r.have || s.money < r.price) { audio.play('error'); return false; }
    s.money -= r.price; s.relics.push(id);
    audio.play('buy');
    this.g.hud.toast(`${ico(RELICS[id].icon)} <b>${RELICS[id].name}</b>: ${RELICS[id].perk}. Carry it from the Relics page of your journal.`, 5);
    return true;
  }

  // ---- the old light ----------------------------------------------------------------------------------
  _light(rec) {
    const lit = !!this.s.flags.brackLit;
    if (rec.glass) rec.glass.material = lit ? LIT_GLASS : DARK_GLASS;
    rec.prop.light = lit ? { y: rec.lampY, color: 0xffd98a, range: 40 } : null;
  }
  _relight(rec) {
    const g = this.g, s = this.s;
    if ((s.cargo.oil ?? 0) < 1) { g.hud.showHint(`${ico('barrel')} The lamp is dry. It needs a barrel of lamp oil, and Hattie sells oil on Ironholm.`, 5.5); audio.play('error'); return; }
    addCargo('oil', -1);
    s.flags.brackLit = true;
    this._light(rec);
    g.fx.spark(rec.d.x, rec.lampY, rec.d.z - 4, 0xffe2a0, 16, 3);
    audio.play('coin');
    g.hud.showBanner('BRACKWATER LIGHT', 'Burning again', 'You can see it for miles, and sail straight to it from your chart.', 4.5);
    saveGame();
  }

  // ---- on foot: what there is to do on the island you stand on (town.js) ------------------------------------
  footSpots(site) {
    const d = site?.isleDef, rec = d && this.built.get(d.i);
    if (!rec) return [];
    const s = this.s, out = [], at = (lx, lz) => ({ x: d.x + lx, z: d.z + lz });
    for (const sp of this.mapSpots()) if (sp.d === d) out.push({ x: sp.x, z: sp.z, r: 2, pri: -1.5, label: s.flags.spade ? 'Dig where the X is' : 'Dig here (you need a spade)', act: () => this._dig(sp, rec) });
    for (const id of Object.keys(rec.spots.people ?? {})) {
      const f = this.folk[id];
      if (f) out.push({ x: f.x, z: f.z, r: 2.6, pri: -0.3, label: `Talk to ${FOLK[id].short}`, act: () => this.talk(id) });
    }
    if (rec.spots.stall) { const p = at(...rec.spots.stall), who = d.sp.who; out.push({ ...p, r: 2.6, pri: 0.2, label: `Browse ${FOLK[who].short}'s wares`, act: () => this.talk(who) }); }
    (rec.spots.search ?? []).forEach(([lx, lz], k) => {
      const key = `${d.sp.id}:${k}`;
      if (s.isle.searched[key]) return;
      out.push({ ...at(lx, lz), r: 2.2, pri: -0.5, label: 'Search the ruins', act: () => this._search(rec, key, k) });
    });
    if (rec.spots.door && !s.flags.brackLit) out.push({ ...at(...rec.spots.door), r: 2.4, pri: -0.5, label: (s.cargo.oil ?? 0) > 0 ? 'Relight the lamp (1 barrel of oil)' : 'Climb to the lamp', act: () => this._relight(rec) });
    return out;
  }
  _search(rec, key, k) {
    const g = this.g, s = this.s, sea = rec.d.zone;
    if (k !== 1 && s.tmaps.length >= MAX_MAPS) { g.hud.showHint('There is something here, but you already carry all the maps you can follow.', 4); return; }
    s.isle.searched[key] = true;
    audio.play('crunch', { volume: 0.4 });
    if (k === 1) {
      const coin = Math.round(TREASURE[sea] * 0.15);
      s.money += coin; s.stats.earned += coin; g.hud.lastMoney = -1;
      audio.play('coin');
      g.hud.toast(`${ico('coin')} Under a fallen stone: a purse of old coins, <span class="money">${fmtMoney(coin)}</span>.`, 4);
    } else {
      const m = this.newMap(sea, 'ruins');
      if (m) g.hud.showBanner('A TREASURE MAP', 'Rolled up in a crack in the wall', `It leads somewhere in ${ZONES[m.sea].name}. The X is on your chart (M).`, 4.5);
    }
    saveGame();
  }
}
