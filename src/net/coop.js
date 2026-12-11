// Co-op: sail the same sea with up to three friends.
//
// What is shared: where everyone is (boats, the people on deck, rods and
// bobbers, harpoon prey and monsters), the time of day, the weather, the wind
// and the phase of the waves, rogue breakers, catches and chat.
// What stays your own: your boat, hold, money, journal and progression.
//
// One player hosts and owns the clock and the weather; everyone simulates
// their own boat and simply tells the others where it is ("ghosts").
//
// The story belongs to the host: a crew sees the host's quests, town and ports while aboard, and cannot move
// them on; each finished quest pays the crew its full coin too. Your own story is kept aside (G.own) and saved,
// and comes back when you leave.
//
// Sharing a boat: come alongside a friend who is lying still and E climbs aboard. Your own boat is left
// behind (hidden), you walk their deck and fish off it with your own gear, into your own hold, while they
// steer. E takes you back to your own boat, alongside wherever you are by then.

import * as THREE from 'three';
import { makeTransport, makeCode, cleanCode } from './transport.js';
import { buildBoat, waveFlag, strokeOars } from '../models/boat.js';
import { buildRod } from '../models/boatparts.js';
import { buildCharacter, OUTFITS } from '../models/character.js';
import { buildFish, buildFishShadow, animateFish } from '../models/fishmodel.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { FISH_BY_ID } from '../data/fish.js';
import { QUEST_BY_ID } from '../data/story.js';
import { RARITY } from '../data/zones.js';
import { disposeObject } from '../render/builder.js';
import { MAT } from '../render/materials.js';
import { HullFloat } from '../world/ship.js';
import { G, STORY_KEYS, saveGame, newState } from '../game/state.js';
import { bus } from '../game/bus.js';
import { audio } from '../audio/audio.js';
import { h, rarClass } from '../ui/hud.js';
import { ico } from '../ui/icons.js';
import { clamp, lerp, damp, angDiff, rand, fmtMoney } from '../util.js';

const PROTO = 1;
export const MAX_CREW = 4;
const SEND_HZ = 12, MON_HZ = 6, ENV_HZ = 1;
const DELAY = 0.16;                     // seconds ghosts are rendered in the past
const GHOST_COLORS = [0xe8502e, 0x4fb8e8, 0x6fd06a, 0xc98be8];
// Where docked friends lie at anchor, off the harbour pier.
const ROADS = [{ x: 58, z: 46, h: 0.5 }, { x: 67, z: 37, h: 0.2 }, { x: 71, z: 51, h: 0.8 }];
const MON_SHADOW = new THREE.MeshBasicMaterial({ color: 0x041722, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
const MON_SHADOW_HOSTILE = new THREE.MeshBasicMaterial({ color: 0x2a0612, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide });

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const css = (hex) => '#' + hex.toString(16).padStart(6, '0');

// ---------------------------------------------------------------------------
// A friend's boat as it appears on your sea
// ---------------------------------------------------------------------------
class Ghost {
  constructor(game, layer, color) {
    this.g = game; this.color = color;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    game.scene.add(this.group);
    this.char = buildCharacter({ ...OUTFITS.player, coat: color, hatCol: color });
    this.group.add(this.char.group);
    this.crew = [];
    this.snaps = [];
    this.x = 0; this.z = 0; this.y = 0; this.heading = 0; this.pitch = 0; this.roll = 0; this.speed = 0;
    this.st = null; this.wakeT = 0; this.smokeT = 0; this.oarPh = 0; this.sink = 0; this.placed = false;
    this.hull = { x: 0, z: 0, heading: 0, L: 4, B: 1.5, speed: 0, on: 0 };
    game.sea.hulls.push(this.hull);
    // bobber + line
    this.bobber = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff5040, toneMapped: false }));
    this.bobber.visible = false;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(10 * 3), 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xf4f4f4, toneMapped: false }));
    this.line.frustumCulled = false; this.line.visible = false;
    game.scene.add(this.bobber, this.line);
    // name tag
    this.tag = h('div', { class: 'nametag' }, h('span', { class: 'nm' }), h('span', { class: 'say hidden' }));
    this.tag.firstChild.style.color = css(color);
    layer.append(this.tag);
    this.sayT = 0;
  }

  setName(name) { this.name = name; this.tag.firstChild.textContent = name; }

  setInfo(info) {
    const ship = SHIP_BY_ID[info.ship] ?? SHIP_BY_ID.dinghy;
    if (this.model) disposeObject(this.model.group);
    this.model = buildBoat(ship, info.up || {});
    this.group.add(this.model.group);
    this.L = ship.L; this.B = ship.B;
    this.hull.L = ship.L * 0.96; this.hull.B = ship.B * 0.92;
    (this.float ??= new HullFloat()).size(ship.L, ship.B); this.placed = false;   // her own buoyancy, as on her own screen
    if (this.rod) disposeObject(this.rod);
    this.rod = buildRod(info.up?.rod ?? 0, info.up?.line ?? 0);
    this.rod.visible = false;
    this.rod.rotation.x = Math.PI / 2 - 0.5;
    this.char.hand.add(this.rod);
    for (const c of this.crew) disposeObject(c.group);
    const lay = this.model.lay;
    this.crew = (info.crew || []).slice(0, lay.crew.length).map((role, i) => {
      const ch = buildCharacter(OUTFITS[role] ?? OUTFITS.deckhand);
      const spot = lay.crew[i];
      ch.group.position.set(spot.x, this.model.deck.y, spot.z);
      ch.group.rotation.y = spot.face;
      this.group.add(ch.group);
      return ch;
    });
  }

  push(s, now) {
    s._t = now;
    this.snaps.push(s);
    if (this.snaps.length > 12) this.snaps.shift();
    this.st = s;
  }

  say(text) {
    const el = this.tag.lastChild;
    el.textContent = text; el.classList.remove('hidden');
    this.sayT = 6;
  }

  update(dt, now, slot) {
    const g = this.g, sea = g.sea, st = this.st;
    if (!st || !this.model || st.nb) { this.group.visible = false; this.tag.classList.add('hidden'); this.hull.on = 0; return; }   // (nb: a friend who has no boat yet is somewhere in town)
    // --- where the boat is, a moment ago, between two reports ---
    const rt = now - DELAY, sn = this.snaps;
    let a = sn[0], b = sn[0];
    for (let i = sn.length - 1; i >= 0; i--) if (sn[i]._t <= rt) { a = sn[i]; b = sn[i + 1] ?? sn[i]; break; }
    const k = b === a ? 0 : clamp((rt - a._t) / Math.max(0.001, b._t - a._t), 0, 1.25);
    let x = lerp(a.x, b.x, k), z = lerp(a.z, b.z, k), hd = a.h + angDiff(a.h, b.h) * k, sp = lerp(a.v, b.v, Math.min(1, k));
    const docked = st.md === 1;
    if (docked) { const rd = ROADS[slot % ROADS.length]; x = rd.x; z = rd.z; hd = rd.h; sp = 0; }
    if (!this.placed || Math.hypot(x - this.x, z - this.z) > 60) { this.x = x; this.z = z; this.heading = hd; this.float.place(sea, x, z, hd); this.placed = true; }
    else { this.x = damp(this.x, x, 14, dt); this.z = damp(this.z, z, 14, dt); this.heading += angDiff(this.heading, hd) * Math.min(1, dt * 12); }
    this.speed = sp;
    const cam = g.gfx.target, far = Math.hypot(this.x - cam.x, this.z - cam.z) > g.gfx.viewH * 2.2 + 60;
    this.group.visible = !far;
    this.hull.x = this.x; this.hull.z = this.z; this.hull.heading = this.heading; this.hull.speed = sp; this.hull.on = far || this.sink > 0.6 ? 0 : 1;
    if (far) { this.tag.classList.add('hidden'); this.bobber.visible = false; this.line.visible = false; return; }

    // --- ride the same sea: the same hull model as her own boat (HullFloat), on the same waves ---
    const fx_ = Math.sin(this.heading), fz_ = Math.cos(this.heading), px_ = fz_, pz_ = -fx_;
    this.sink = damp(this.sink, st.sk ? 1 : 0, st.sk ? 0.7 : 4, dt);
    const F = this.float;
    F.step(sea, dt, this.x, this.z, this.heading, -clamp(sp * 0.004, -0.03, 0.05));
    this.y = F.y + 0.03 - this.sink * (this.model.deck.y + 1.2);
    this.pitch = F.pitch - this.sink * 0.25;
    this.roll = F.roll + this.sink * 0.55;
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.set(this.pitch, this.heading, this.roll);
    this.group.updateMatrixWorld(true);

    // --- people ---
    const deck = this.model.deck, ch = this.char;
    ch.group.position.set(lerp(a.px, b.px, Math.min(1, k)), deck.y, lerp(a.pz, b.pz, Math.min(1, k)));
    ch.group.rotation.y = st.pf;
    ch.stroke = this.oarPh; ch.strokeAmp = this.oarOn ?? 0;
    ch.animate(dt, st.po || 'idle', 1 + Math.abs(sp) * 0.06);
    for (const c of this.crew) c.animate(dt, 'idle');
    this.rod.visible = !!st.fs;

    // --- fittings that move ---
    const parts = this.model.parts, asp = Math.abs(sp);
    if (parts.oars) {
      const pull = asp > 0.3 ? 1 : 0;
      this.oarOn = damp(this.oarOn ?? 0, pull, 6, dt);
      if (pull) this.oarPh += dt * (2.5 + asp * 0.45) * (sp < 0 ? -1 : 1);
      strokeOars(parts.oars, this.oarPh, this.oarOn, 0);
    }
    if (parts.radar) parts.radar.rotation.y += dt * 2.4;
    const w = g.weather;
    if (parts.flag) waveFlag(parts.flag, g.time, angDiff(this.heading, w.windDir), clamp(w.wind + asp * 0.03, 0.1, 1));

    // --- wake + smoke ---
    this.wakeT -= dt * (asp + 0.3);
    if (this.wakeT <= 0 && asp > 0.6 && !docked) {
      this.wakeT = 0.45;
      const kk = clamp(asp / 10, 0.25, 1.6), ww = this.B * 0.3;
      const sx = this.x - fx_ * this.L * 0.48, sz = this.z - fz_ * this.L * 0.48;
      for (const sg of [1, -1]) g.fx.foamAt(sx + px_ * ww * sg + rand(-0.2, 0.2), sz + pz_ * ww * sg + rand(-0.2, 0.2), (0.6 + kk) * (0.6 + this.B * 0.12), 1.6 + kk * 1.4, px_ * sg * 0.9 - fx_ * 0.3, pz_ * sg * 0.9 - fz_ * 0.3);
    }
    this.smokeT -= dt * (0.4 + clamp(asp / 6, 0, 1) * 2.5);
    if (this.smokeT <= 0 && parts.smoke?.length && !docked) {
      this.smokeT = 0.32;
      for (const e of parts.smoke) { this.group.localToWorld(_v.set(e.x, e.y, e.z)); g.fx.smokeAt(_v.x, _v.y, _v.z, e.kind, -fx_ * sp * 0.2 + Math.sin(w.windDir) * w.wind * 2, -fz_ * sp * 0.2 + Math.cos(w.windDir) * w.wind * 2); }
    }

    // --- line in the water ---
    const fishing = st.fs === 'waiting' || st.fs === 'bite' || st.fs === 'reel';
    this.bobber.visible = this.line.visible = fishing;
    if (fishing) {
      const by = sea.height(st.bx, st.bz) + (st.fs === 'bite' ? -0.12 + Math.sin(now * 22) * 0.08 : 0.05);
      this.bobber.position.set(st.bx, by, st.bz);
      this.rod.updateWorldMatrix(true, false);
      _a.copy(this.rod.userData.tip).applyMatrix4(this.rod.matrixWorld);
      const pos = this.line.geometry.attributes.position, n = pos.count;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), sag = Math.sin(t * Math.PI) * (st.fs === 'reel' ? 0.05 : 0.5);
        pos.setXYZ(i, lerp(_a.x, st.bx, t), lerp(_a.y, by, t) - sag, lerp(_a.z, st.bz, t));
      }
      pos.needsUpdate = true;
    }

    // --- name tag ---
    this.group.localToWorld(_b.set(0, deck.y + 3.2 + this.L * 0.05, 0));
    const p = g.gfx.worldToScreen(_b), us = g.hud.uiScale || 1;
    const on = p.x > -40 && p.y > -20 && p.x < innerWidth + 40 && p.y < innerHeight + 20;
    this.tag.classList.toggle('hidden', !on);
    if (on) { this.tag.style.left = p.x / us + 'px'; this.tag.style.top = p.y / us + 'px'; }
    if (this.sayT > 0) { this.sayT -= dt; if (this.sayT <= 0) this.tag.lastChild.classList.add('hidden'); }
  }

  // Deck lights, for the shared lantern pool.
  lights(out) {
    if (!this.model || !this.group.visible) return;
    for (const l of this.model.parts.lights) { this.group.localToWorld(_v.set(l.x, l.y, l.z)); out.push({ x: _v.x, y: _v.y, z: _v.z, color: l.color, range: l.range }); }
  }

  dispose() {
    const hulls = this.g.sea.hulls, i = hulls.indexOf(this.hull);
    if (i >= 0) hulls.splice(i, 1);
    disposeObject(this.group);
    this.bobber.geometry.dispose(); this.bobber.material?.dispose?.();
    this.line.geometry.dispose(); this.line.material?.dispose?.();
    this.g.scene.remove(this.bobber, this.line);
    this.tag.remove();
  }
}

// ---------------------------------------------------------------------------
export class Coop {
  constructor(game) {
    this.g = game;
    this.t = null;            // transport
    this.active = false; this.isHost = false; this.code = ''; this.myId = 0;
    this.players = new Map(); // id -> { id, name, ghost, slot, last }
    this.mons = new Map();    // "owner:id" -> ghost monster
    this.sendT = 0; this.monT = 0; this.envT = 0; this.infoKey = '';
    this.near = 0;            // friends within hailing distance
    this.aboard = null;       // id of the friend whose boat you are standing on
    this.boardable = null;    // a friend lying still close enough to climb aboard
    this.lastHostTime = null;
    this.layer = h('div', { id: 'crew', class: 'hidden' });
    this.tags = h('div', { id: 'nametags' });
    this.chatBox = null;
    this.onChange = null;     // UI hook: crew list changed
    bus.on('catch', (c) => this._onCatch(c));
    bus.on('crewCatch', (c) => this._onCatch(c));
    bus.on('monster', (c) => { if (this.active) this._event({ k: 'mon', sp: c.sp.id }); });
    bus.on('questDone', (q) => { if (this.active && this.isHost) this._event({ k: 'quest', id: q.id, money: q.reward?.money ?? 0 }); });
    this.storyKey = ''; this.storyT = 0;
  }

  mount(root) { root.append(this.tags, this.layer); }

  get name() { return (G.s.settings.name || '').trim() || 'Skipper'; }
  get count() { return this.players.size + 1; }

  // ------------------------------------------------------------------ session
  async host(kind = 'peer') {
    this.leave();
    const t = makeTransport(kind);
    let code = '';
    for (let tries = 0; ; tries++) {
      code = makeCode();
      try { await t.host(code); break; } catch (e) { if (e.message !== 'TAKEN' || tries > 4) throw e; }
    }
    this._begin(t, code, true);
    return code;
  }

  async join(codeRaw, kind = 'peer') {
    this.leave();
    const code = cleanCode(codeRaw);
    if (code.length < 5) throw new Error('Crew codes are five letters.');
    const t = makeTransport(kind);
    await t.join(code);
    this._begin(t, code, false);
    // wait for the host to let us aboard
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => { this.leave(); reject(new Error('The host did not answer.')); }, 8000);
      this._welcome = (err) => { clearTimeout(to); this._welcome = null; if (err) { this.leave(); reject(new Error(err)); } else resolve(); };
      t.send('host', { t: 'hi', v: PROTO, name: this.name, info: this._info() });
    });
    return code;
  }

  _begin(t, code, isHost) {
    this.t = t; this.code = code; this.isHost = isHost; this.active = true; this.myId = 0;
    this.infoKey = JSON.stringify(this._info());
    this.lastHostTime = null;
    t.onData = (id, m) => { try { this._data(id, m); } catch (e) { console.warn('coop message', e); } };
    t.onLeave = (id) => this._peerLeft(id);
    t.onDown = (why) => { this.leave(); this.g.hud.toast(`${ico('crew')} ${esc(why)} You are sailing solo again.`, 6); };
    this._ids = new Map(); // host: transport id -> player id
    this._nextId = 1;
    this.onChange?.();
  }

  leave() {
    if (!this.active) return;
    if (this.aboard != null) this.leaveBoat(null);
    try { this.t?.close(); } catch { /* */ }
    this._unfollow();
    this.t = null; this.active = false; this.isHost = false; this.code = ''; this.storyKey = '';
    for (const p of this.players.values()) p.ghost.dispose();
    this.players.clear();
    for (const m of this.mons.values()) this._dropMon(m);
    this.mons.clear();
    this.g.weather.remote = null; this.g.weather.remoteSquall = this.g.weather.remoteBolts = false;
    this.g.extraLights = null;
    this.near = 0;
    this.closeChat();
    this._renderCrew();
    this.onChange?.();
  }

  _info() {
    const s = G.s;
    return { ship: s.ship, up: { ...s.up }, crew: s.crew.map((c) => c.role) };
  }

  _addPlayer(id, name, info) {
    if (this.players.has(id)) return this.players.get(id);
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0; while (used.has(slot)) slot++;
    const ghost = new Ghost(this.g, this.tags, GHOST_COLORS[slot % GHOST_COLORS.length]);
    ghost.setName(name); ghost.setInfo(info);
    const p = { id, name, ghost, slot, last: performance.now() };
    this.players.set(id, p);
    this.storyKey = '';                       // a new crew member needs the story
    this.g.hud.toast(`${ico('crew')} <b style="color:${css(ghost.color)}">${esc(name)}</b> joined the crew`, 5);
    this.onChange?.();
    return p;
  }

  _removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.ghost.dispose();
    this.players.delete(id);
    for (const [key, m] of this.mons) if (m.owner === id) { this._dropMon(m); this.mons.delete(key); }
    this.g.hud.toast(`${ico('crew')} <b>${esc(p.name)}</b> left the crew`, 4);
    this.onChange?.();
  }

  _peerLeft(tid) { // host only
    const id = this._ids.get(tid);
    if (id == null) return;
    this._ids.delete(tid);
    this._removePlayer(id);
    this.t.send(null, { t: 'out', id });
  }

  // ----------------------------------------------------------------- messages
  _send(m) { // from me to everybody
    if (!this.active) return;
    if (this.isHost) { m.i = 0; this.t.send(null, m); } else this.t.send('host', m);
  }
  _event(e) { this._send({ t: 'e', ...e }); }

  _data(tid, m) {
    if (!m || typeof m !== 'object') return;
    const g = this.g;
    if (this.isHost) {
      if (m.t === 'hi') {
        if (m.v !== PROTO) return this.t.send(tid, { t: 'no', why: 'Your game versions differ. Both of you should reload the page.' });
        if (this.count >= MAX_CREW) return this.t.send(tid, { t: 'no', why: 'That crew is full.' });
        if (this._ids.has(tid)) return;
        const id = this._nextId++;
        this._ids.set(tid, id);
        const name = String(m.name || 'Skipper').slice(0, 16);
        const others = [{ id: 0, name: this.name, info: this._info() }, ...[...this.players.values()].map((p) => ({ id: p.id, name: p.name, info: p.info }))];
        this.t.send(tid, { t: 'yo', id, players: others, env: this._env() });
        for (const [otid] of this._ids) if (otid !== tid) this.t.send(otid, { t: 'in', p: { id, name, info: m.info } });
        this._addPlayer(id, name, m.info || {}).info = m.info;
        return;
      }
      const id = this._ids.get(tid);
      if (id == null) return;
      if (m.t === 'rest') { this._hostRest(m.hour, this.players.get(id)?.name); return; }
      m.i = id;
      // relay to everybody else, then handle it ourselves
      for (const [otid] of this._ids) if (otid !== tid) this.t.send(otid, m);
    } else {
      if (m.t === 'yo') {
        this.myId = m.id;
        for (const p of m.players) this._addPlayer(p.id, p.name, p.info || {}).info = p.info;
        this._applyEnv(m.env, true);
        this._welcome?.();
        return;
      }
      if (m.t === 'no') { this._welcome?.(m.why || 'The host turned you away.'); return; }
      if (m.t === 'in') { this._addPlayer(m.p.id, String(m.p.name).slice(0, 16), m.p.info || {}).info = m.p.info; return; }
      if (m.t === 'out') { this._removePlayer(m.id); return; }
      if (m.t === 'env') { this._applyEnv(m); return; }
      if (m.t === 'story') { this._follow(m.st); return; }
    }
    const p = this.players.get(m.i);
    if (!p) return;
    p.last = performance.now();
    switch (m.t) {
      case 's': p.ghost.push(m, performance.now() / 1000); break;
      case 'me': p.info = m.info; p.ghost.setInfo(m.info || {}); break;
      case 'm': this._monsters(p, m.l || []); break;
      case 'chat': { const s = String(m.s || '').slice(0, 80); p.ghost.say(s); g.hud.toast(`<b style="color:${css(p.ghost.color)}">${esc(p.name)}:</b> ${esc(s)}`, 6); break; }
      case 'e': this._onEvent(p, m); break;
    }
  }

  _onEvent(p, e) {
    const g = this.g, col = css(p.ghost.color), nm = `<b style="color:${col}">${esc(p.name)}</b>`;
    if (e.k === 'catch') {
      const sp = FISH_BY_ID[e.sp];
      if (!sp) return;
      const d = Math.hypot(p.ghost.x - g.ship.x, p.ghost.z - g.ship.z);
      if (sp.rarity >= 2 || e.isNew) g.hud.toast(`${nm} landed a <b class="${rarClass(sp.rarity)}">${esc(sp.name)}</b>${e.kg ? ` · ${e.kg} kg` : ''}`, 5);
      if (d < 90 && p.ghost.group.visible) { p.ghost.group.localToWorld(_v.set(0, 3, 0)); const s = g.gfx.worldToScreen(_v); g.hud.floater(sp.name, s.x, s.y, RARITY[sp.rarity]?.color ?? '#fff'); }
    } else if (e.k === 'sunk') g.hud.toast(`${ico('warn')} ${nm} was wrecked and towed home`, 6);
    else if (e.k === 'mon') { const sp = FISH_BY_ID[e.sp]; if (sp) g.hud.toast(`${ico('warn')} Something is hunting ${nm}: <b class="${rarClass(sp.rarity)}">${esc(sp.name)}</b>`, 5); }
    else if (e.k === 'quest' && p.id === 0 && !this.isHost) { // the host finished a quest: the crew is paid in full too
      const q = QUEST_BY_ID[e.id], share = Math.round(+e.money || 0);
      if (!q) return;
      if (share > 0) { G.s.money += share; G.s.stats.earned += share; G.dirty = true; saveGame(); }
      audio.play('levelup');
      g.hud.toast(`${ico('check')} ${nm} finished <b>${esc(q.title)}</b>${share > 0 ? `<br>Your pay: <span class="money">${fmtMoney(share)}</span>` : ''}`, 6);
      if (q.banner) g.hud.showBanner(q.banner[0], q.banner[1], q.banner[2], 6);
    }
    else if (e.k === 'bolt') { if (p.id === 0 && !this.isHost) g.weather.strike(clamp(+e.n || 0, 0, 1), +e.a || 0); }   // the host's lightning
    else if (e.k === 'pk') { // a rogue breaker someone else spotted
      if (Math.hypot(e.x - g.ship.x, e.z - g.ship.z) < 500) g.sea.spawnPacket(e.x, e.z, e.d, e.a, e.w, e.hl, e.sp, e.life);
    } else if (e.k === 'rest') g.hud.toast(`${ico('moon')} ${e.by ? (e.by === this.name ? '<b>You</b>' : `<b>${esc(e.by)}</b>`) : nm} slept at the tavern — it is now ${String(Math.floor(e.hour)).padStart(2, '0')}:${e.hour % 1 ? '30' : '00'}`, 5);
  }

  _onCatch(c) {
    if (!this.active || !c?.sp) return;
    this._event({ k: 'catch', sp: c.sp.id, kg: c.kg ? Math.round(c.kg * 10) / 10 : 0, isNew: !!c.isNew });
  }

  // Tell the crew about a rogue wave this client just spawned.
  bolt(near, a) { if (this.active && this.isHost) this._event({ k: 'bolt', n: r2(near), a: r2(a) }); }
  packet(x, z, d, a, w, hl, sp, life) { if (this.active) this._event({ k: 'pk', x: r2(x), z: r2(z), d: r3(d), a: r2(a), w, hl, sp, life }); }
  sunk() { if (this.active) this._event({ k: 'sunk' }); }

  // ------------------------------------------------------------- the story
  _story() { const o = {}; for (const k of STORY_KEYS) o[k] = G.s[k]; return o; }
  // Crew: take on the host's story, keeping your own aside the first time.
  _follow(st) {
    if (!st || typeof st !== 'object') return;
    const g = this.g, first = !G.own, base = newState();
    if (first) { G.own = {}; for (const k of STORY_KEYS) G.own[k] = G.s[k]; }
    for (const k of STORY_KEYS) G.s[k] = st[k] != null ? JSON.parse(JSON.stringify(st[k])) : base[k];
    g.quests.boss = null; g.quests.rev++;
    g.town.refresh(); g.landmarks.refresh();
    if (first) g.hud.toast(`${ico('crew')} You sail in your host's story now: their quests, their town. Your own picks up again when you leave the crew.`, 7);
  }
  _unfollow() {
    if (!G.own) return;
    const g = this.g;
    for (const k of STORY_KEYS) G.s[k] = G.own[k];
    G.own = null;
    g.quests.boss = null; g.quests.rev++;
    g.town.refresh(); g.landmarks.refresh();
    saveGame();
  }

  // ------------------------------------------------------------- clock + sky
  _env() {
    const g = this.g, w = g.weather;
    return { t: 'env', day: G.s.day, time: r3(G.s.time), w: w.forced ?? w.type, wd: r3(w.windDir), wt: r3(w.windTarget), sq: w.sq.phase, sea: r2(g.sea.time), wp: g.sea.waves.map((v) => r3(v.phase)) };
  }

  _applyEnv(e, first = false) {
    if (!e) return;
    const g = this.g, s = G.s, w = g.weather;
    // time of day follows the host; days are counted by each player's own log
    const prev = this.lastHostTime;
    if (prev != null && prev - e.time > 0.5) g._newDay();
    this.lastHostTime = e.time;
    const diff = e.time - s.time;
    s.time = first || Math.abs(diff) > 0.05 ? e.time : s.time + diff * 0.3;
    w.remote = e.w;
    w.windTarget = e.wt;
    // squalls and lightning come from the host too, so the whole crew is soaked, and sees the flash, together
    w.remoteSquall = w.remoteBolts = true;
    if (e.sq != null) w.sq.phase = e.sq ? 1 : 0;
    if (first || Math.abs(angDiff(w.windDir, e.wd)) > 0.3) w.windDir = e.wd; else w.windDir += angDiff(w.windDir, e.wd) * 0.3;
    const sd = e.sea - g.sea.time;
    g.sea.time = first || Math.abs(sd) > 0.6 ? e.sea : g.sea.time + sd * 0.25;
    if (Array.isArray(e.wp)) {
      const ws = g.sea.waves;
      for (let i = 0; i < ws.length && i < e.wp.length; i++) {
        const d = angDiff(ws[i].phase, e.wp[i]);
        ws[i].phase = first || Math.abs(d) > 0.6 ? e.wp[i] : ws[i].phase + d * 0.25;
      }
    }
  }

  // Sleeping moves the clock for everyone, so it goes through the host.
  rest(hour) {
    if (!this.active) return false;
    if (this.isHost) this._hostRest(hour, null); else this.t.send('host', { t: 'rest', hour });
    return true;
  }
  _hostRest(hour, who) {
    const g = this.g, s = G.s;
    hour = clamp(+hour || 0, 0, 23.5);
    if (hour <= s.time) g._newDay();
    s.time = hour;
    g.weather.set(g.weather.pick(g.world.info.zone), true);
    this.t.send(null, this._env());
    this.t.send(null, { t: 'e', i: 0, k: 'rest', hour, by: who });
    if (who) g.hud.toast(`${ico('moon')} <b>${esc(who)}</b> slept at the tavern — it is now ${String(Math.floor(hour)).padStart(2, '0')}:${hour % 1 ? '30' : '00'}`, 5);
  }

  // ----------------------------------------------------------------- monsters
  _monsters(p, list) {
    const seen = new Set();
    for (const m of list) {
      const key = p.id + ':' + m.n;
      seen.add(key);
      let gm = this.mons.get(key);
      if (!gm) {
        const sp = FISH_BY_ID[m.sp];
        if (!sp) continue;
        const model = buildFish(sp); model.scale.setScalar(m.len);
        const shadow = buildFishShadow(sp); shadow.scale.setScalar(m.len * 1.2); shadow.renderOrder = 1;
        shadow.traverse((o) => { if (o.material) o.material = sp.hostile ? MON_SHADOW_HOSTILE : MON_SHADOW; });
        this.g.scene.add(model, shadow);
        gm = { owner: p.id, sp, len: m.len, model, shadow, x: m.x, z: m.z, h: m.h, depth: m.d, h2: model.userData.height ?? 0.3, t: 0 };
        this.mons.set(key, gm);
      }
      gm.tx = m.x; gm.tz = m.z; gm.th = m.h; gm.td = m.d; gm.v = m.v; gm.seen = performance.now();
    }
    for (const [key, gm] of this.mons) if (gm.owner === p.id && !seen.has(key)) { this._dropMon(gm); this.mons.delete(key); }
  }
  _dropMon(gm) { disposeObject(gm.model); gm.shadow.removeFromParent(); }

  // --------------------------------------------------------------------- tick
  update(dt) {
    if (!this.active) return;
    const g = this.g, ship = g.ship, now = performance.now() / 1000;

    // --- tell the others where I am ---
    this.sendT -= dt;
    if (this.sendT <= 0 && g.mode !== 'title') {
      this.sendT = 1 / SEND_HZ;
      const f = g.fishing, pl = ship.pl, bob = f.bobber.position;
      const fs = f.active ? f.state : '';
      this._send({
        t: 's', x: r2(ship.x), z: r2(ship.z), h: r3(ship.heading), v: r2(ship.speed), md: g.mode !== 'sea' ? 1 : 0,
        px: r2(pl.x), pz: r2(pl.z), pf: r3(pl.face), po: pl.curPose || 'idle',
        fs, bx: r2(bob.x), bz: r2(bob.z), sk: g.sinking ? 1 : 0, nb: G.s.boat ? 0 : 1, ab: this.aboard ?? -1,
      });
      const key = JSON.stringify(this._info());
      if (key !== this.infoKey) { this.infoKey = key; this._send({ t: 'me', info: this._info() }); }
    }
    // --- the host tells the crew where the story is, whenever it moves ---
    this.storyT -= dt;
    if (this.isHost && this.players.size && this.storyT <= 0) {
      this.storyT = 0.5;
      const st = this._story(), key = JSON.stringify(st);
      if (key !== this.storyKey) { this.storyKey = key; this.t.send(null, { t: 'story', st }); }
    }
    this.monT -= dt;
    if (this.monT <= 0) {
      this.monT = 1 / MON_HZ;
      const cs = g.hunt.creatures;
      if (cs.length || this._hadMons) {
        this._send({ t: 'm', l: cs.map((c) => ({ n: (c.nid ??= ++Coop.seq), sp: c.sp.id, len: r2(c.len), x: r2(c.x), z: r2(c.z), h: r3(c.h), d: r2(c.depth), v: r2(c.speed) })) });
        this._hadMons = cs.length > 0;
      }
    }
    if (this.isHost) {
      this.envT -= dt;
      if (this.envT <= 0) { this.envT = 1 / ENV_HZ; this.t.send(null, this._env()); }
    }

    // --- ghosts ---
    let near = 0;
    const lights = this._lights ??= [];
    lights.length = 0;
    const stale = performance.now() - 12000;
    for (const p of this.players.values()) {
      p.ghost.update(dt, now, p.slot);
      p.ghost.lights(lights);
      if (p.ghost.st && Math.hypot(p.ghost.x - ship.x, p.ghost.z - ship.z) < 120) near++;
      if (this.isHost && p.last < stale) { // went silent: closed laptop, lost wifi
        for (const [tid, id] of this._ids) if (id === p.id) { this.t.drop?.(tid); this._peerLeft(tid); }
      }
    }
    this.near = near;
    g.extraLights = lights;
    this._sharing(dt);

    for (const gm of this.mons.values()) {
      gm.t += dt;
      gm.x = damp(gm.x, gm.tx, 8, dt); gm.z = damp(gm.z, gm.tz, 8, dt);
      gm.h += angDiff(gm.h, gm.th) * Math.min(1, dt * 8);
      gm.depth = damp(gm.depth, gm.td, 4, dt);
      const sy = g.sea.height(gm.x, gm.z), bodyH = gm.h2 * gm.len;
      gm.model.position.set(gm.x, sy - bodyH * (0.02 + gm.depth * 1.6) - gm.depth * 0.6, gm.z);
      gm.model.rotation.y = gm.h;
      gm.model.visible = gm.depth < 0.92;
      animateFish(gm.model, gm.t * (1 + (gm.v || 3) * 0.25), clamp((gm.v || 3) / 6, 0.3, 1.5));
      gm.shadow.position.set(gm.x, sy + 0.04, gm.z);
      gm.shadow.rotation.y = gm.h;
    }

    this.crewT = (this.crewT ?? 0) - dt;
    if (this.crewT <= 0) { this.crewT = 0.5; this._renderCrew(); }
  }

  // ---------------------------------------------------------- one boat, two crews
  // Friends standing on a boat: their ghost hull is not drawn, and their person stands on that deck.
  _sharing() {
    const g = this.g, ship = g.ship;
    for (const p of this.players.values()) {
      const gh = p.ghost, on = gh.st?.ab ?? -1;
      if (!gh.model) continue;
      const host = on < 0 ? null : on === this.myId ? ship.group : this.players.get(on)?.ghost.group;
      gh.model.group.visible = !host;
      if (!host) continue;
      gh.hull.on = 0;
      gh.group.position.copy(host.position); gh.group.quaternion.copy(host.quaternion); gh.group.updateMatrixWorld(true);
    }
    // aboard someone: go where their boat goes, and step back to your own if they leave the sea
    if (this.aboard != null) {
      const p = this.players.get(this.aboard), st = p?.ghost.st;
      if (!p) { this.leaveBoat('Your friend left the crew. You are back on your own boat.'); return; }
      if (g.mode !== 'sea') { this.leaveBoat(null); return; }
      if (st.md === 1 || st.sk || st.nb || (st.ab ?? -1) >= 0) { this.leaveBoat(st.sk ? 'Their boat was wrecked. You scrambled back to your own.' : 'They went ashore. You are back on your own boat.'); return; }
      if (ship.model) ship.model.group.visible = false;
      ship.x = p.ghost.x; ship.z = p.ghost.z; ship.heading = p.ghost.heading; ship.speed = 0; ship.vx = ship.vz = 0;
      ship.group.position.copy(p.ghost.group.position);
      ship.group.quaternion.copy(p.ghost.group.quaternion);
      ship.group.updateMatrixWorld(true);
      this.boardable = null;
      return;
    }
    if (ship.model) ship.model.group.visible = true;
    // somebody to climb aboard?
    this.boardable = null;
    if (g.mode !== 'sea' || g.sinking || ship.auto || Math.abs(ship.speed) > 1.5) return;
    let best = 1e9;
    for (const p of this.players.values()) {
      const gh = p.ghost, st = gh.st;
      if (!st || !gh.model || st.md === 1 || st.nb || st.sk || (st.ab ?? -1) >= 0 || Math.abs(gh.speed) > 1.5) continue;
      const d = Math.hypot(gh.x - ship.x, gh.z - ship.z) - (gh.L + ship.L) * 0.5;
      if (d < 7 && d < best) { best = d; this.boardable = p; }
    }
  }
  board(p = this.boardable) {
    const g = this.g, ship = g.ship;
    if (!p || this.aboard != null) return;
    g.fishing.stop(true); g.hunt.unequip(); g.hunt.clear();
    if (g.nets.state === 'hauling') g.nets._finish(1); else if (g.nets.state === 'out') g.nets.haul(true);
    this.aboard = p.id; this.boardable = null;
    this._ownPos = { x: ship.x, z: ship.z, h: ship.heading };
    ship.ride = { ship: p.info?.ship ?? 'dinghy', up: p.info?.up ?? {} };
    ship.rebuild();
    if (ship.model) ship.model.group.visible = false;
    ship.x = p.ghost.x; ship.z = p.ghost.z; ship.heading = p.ghost.heading;
    ship.group.position.copy(p.ghost.group.position);
    ship.group.quaternion.copy(p.ghost.group.quaternion);
    ship.group.updateMatrixWorld(true);
    ship.frozen = true; ship.anchored = true;
    const d = ship.deck; ship.pl.x = 0; ship.pl.z = (d.zMin + d.zMax) * 0.5 - 0.4; ship.pl.mode = 'walk'; ship.pl.target = null;
    if (!d.inside(ship.pl.x, ship.pl.z)) ship.pl.z = (d.zMin + d.zMax) * 0.5;
    audio.play('step');
    g.hud.toast(`${ico('crew')} You climbed aboard <b style="color:${css(p.ghost.color)}">${esc(p.name)}</b>'s boat. Fish off her as you like; your catch is your own. <kbd>E</kbd> takes you back to your boat.`, 7);
    this.infoKey = '';
  }
  leaveBoat(why) {
    const g = this.g, ship = g.ship, p = this.players.get(this.aboard);
    if (this.aboard == null) return;
    g.fishing.stop(true); g.hunt.unequip();
    this.aboard = null;
    ship.ride = null;
    ship.rebuild();
    // your own boat comes up alongside
    const h = ship.heading, side = (p?.ghost.B ?? 2) * 0.5 + ship.B * 0.5 + 2.2;
    let x = ship.x + Math.cos(h) * side, z = ship.z - Math.sin(h) * side;
    if (g.world.collide(x, z, ship.L * 0.5)) { x = ship.x - Math.cos(h) * side; z = ship.z + Math.sin(h) * side; }
    if (g.mode === 'sea') { ship.place(x, z, h); ship.frozen = false; ship.anchored = false; ship.toHelm(true); }
    if (why) g.hud.toast(`${ico('crew')} ${esc(why)}`, 5);
  }

  // ------------------------------------------------------------------- UI bits
  _renderCrew() {
    const el = this.layer;
    if (!this.active) { el.innerHTML = ''; el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const ship = this.g.ship;
    const rows = [`<div class="hd">CREW <b>${this.code}</b></div>`];
    for (const p of this.players.values()) {
      const gh = p.ghost;
      let where = '…';
      if (gh.st) {
        const dx = gh.x - ship.x, dz = gh.z - ship.z, d = Math.hypot(dx, dz);
        // arrow in screen space (the map is rotated 45 degrees)
        const ang = Math.atan2((dx + dz) * 0.7071, (dx - dz) * 0.7071);
        where = gh.st.md === 1 ? 'in port' : this.aboard === p.id ? 'you are aboard' : (gh.st.ab ?? -1) === this.myId ? 'aboard with you' : d < 25 ? 'alongside' : `<span class="arr" style="transform:rotate(${Math.round(ang * 57.3)}deg)">${ico('arrow')}</span> ${d < 1000 ? Math.round(d / 5) * 5 + ' m' : (d / 1000).toFixed(1) + ' km'}`;
      }
      rows.push(`<div class="row"><b style="color:${css(gh.color)}">${esc(p.name)}</b><span>${where}</span></div>`);
    }
    if (!this.players.size) rows.push('<div class="row dim">Waiting for friends…</div>');
    else rows.push('<div class="row dim"><kbd>ENTER</kbd> chat</div>');
    el.innerHTML = rows.join('');
  }

  // Chat: Enter opens a one-line box, Enter sends, Esc cancels.
  get chatting() { return !!this.chatBox; }
  openChat() {
    if (!this.active || this.chatBox) return;
    const inp = h('input', { type: 'text', maxlength: 80, placeholder: 'Say something to the crew…', class: 'click', spellcheck: 'false' });
    this.chatBox = h('div', { id: 'chatbox', class: 'frame click' }, inp);
    this.layer.parentNode.append(this.chatBox);
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const s = inp.value.trim(); if (s) { this._send({ t: 'chat', s }); this.g.hud.toast(`<b>You:</b> ${esc(s)}`, 5); } this.closeChat(); }
      else if (e.key === 'Escape') this.closeChat();
    });
    inp.addEventListener('keyup', (e) => e.stopPropagation());
    inp.addEventListener('blur', () => this.closeChat());
    setTimeout(() => inp.focus(), 0);
  }
  closeChat() { const b = this.chatBox; this.chatBox = null; b?.remove(); }
}
Coop.seq = 0;
