// Phase J: the catch comes ashore. At Saltwhistle your fish do not sell from the boat. You unload them onto the
// quay: the small boats in blue fish boxes you carry up to Nell by hand, the big ones (those with a fish hatch)
// in steel containers that the crane swings ashore and a cart wheels up to the market. Nell, the sushi bar and
// the townsfolk who want fish for a quest only take fish that have come ashore (state.js aboard / atMarket).
// The ports out at sea still buy straight from the hold: their counter is on the jetty.
//
// Every landed fish carries h.ld: a box id while it sits on the quay, 'c' while you carry its box, 'm' once it
// is on Nell's slab. The boxes on the quay are saved in G.s.boxes [{ id, x, z, big }].

import * as THREE from 'three';
import { Builder, SURF, disposeObject } from '../render/builder.js';
import { CatchPile } from '../models/catchpile.js';
import { G, saveGame, aboard } from './state.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { clamp, lerp } from '../util.js';

const PER_BOX = 8, PER_TANK = 40;      // fish in a fish box, and in a container
const CART_SPEED = 3.2;

function fishBox() {
  const b = new Builder();
  b.with(SURF.PLATE, () => {
    b.box(0, 0, 0, 0.92, 0.05, 0.62, 0x2f6fa8);
    for (const s of [-1, 1]) { b.box(s * 0.44, 0, 0, 0.04, 0.34, 0.62, 0x3a7fb8); b.box(0, 0, s * 0.29, 0.92, 0.34, 0.04, 0x3a7fb8); }
    for (const s of [-1, 1]) b.box(s * 0.44, 0.2, 0, 0.06, 0.06, 0.22, 0x1f4a78);   // the hand holes
  }, 0.6);
  return b.build();
}
function tank() {
  const b = new Builder();
  b.with(SURF.PLATE, () => {
    b.box(0, 0.35, 0, 2.2, 0.08, 1.5, 0x8a3a2a);
    for (const s of [-1, 1]) { b.box(s * 1.08, 0.35, 0, 0.06, 1.0, 1.5, 0xa84a32); b.box(0, 0.35, s * 0.73, 2.2, 1.0, 0.06, 0xa84a32); }
    for (const x of [-0.7, 0, 0.7]) for (const s of [-1, 1]) b.box(x, 0.35, s * 0.76, 0.08, 1.0, 0.04, 0x7a2e22);
    for (const [x, z] of [[-1.05, -0.7], [1.05, -0.7], [-1.05, 0.7], [1.05, 0.7]]) b.box(x, 1.3, z, 0.12, 0.12, 0.12, 0x3b3f45);
  }, 0.7);
  // the cart it rides on
  b.box(0, 0.2, 0, 2.3, 0.15, 1.3, 0x5a4a3a);
  for (const x of [-0.8, 0.8]) for (const s of [-1, 1]) b.cyl(x, 0.2, s * 0.68, 0.2, 0.2, 0.1, 0x2a2a2e, 8);
  return b.build();
}

export class Landing {
  constructor(game) {
    this.g = game;
    this.boxes = new Map();      // id -> { id, x, z, big, group, pile, y }
    this.carry = null;           // the box in your hands
    this.busy = false;
    this.lift = null;            // a container on its way ashore: { box, from, to, t }
    this.carts = [];             // containers rolling up to the market
    this._sig = null;
  }

  get list() { return (G.s.boxes ??= []); }
  _items(id) { return G.s.hold.filter((h) => h.ld === id); }
  _fresh() { return G.s.hold.some(aboard); }
  get big() { return !!this.g.ship.model.lay?.hatch; }

  // Build the boxes the save has on the quay (Continue, a new game).
  sync() {
    for (const b of this.boxes.values()) this._unmake(b);
    this.boxes.clear(); this.carry = null; this.carts = []; this.lift = null;
    for (const h of G.s.hold) if (h.ld === 'c') h.ld = this.list[0]?.id ?? 'm';   // a box you were carrying waits on the quay
    for (const rec of this.list) this._make(rec);
    for (const h of G.s.hold) if (typeof h.ld === 'number' && !this.boxes.has(h.ld)) h.ld = 'm';
  }
  _make(rec) {
    const g = this.g, group = rec.big ? tank() : fishBox();
    const y = g.town.gy(rec.x, rec.z);
    group.position.set(rec.x, y, rec.z); group.rotation.y = rec.rot ?? 0;
    g.scene.add(group);
    const top = rec.big ? 1.2 : 0.24, w = rec.big ? 2 : 0.8, l = rec.big ? 1.3 : 0.5;
    const pile = new CatchPile({ group, lay: { holdPos: { x: 0, y: top, z: 0 }, hatch: { x: 0, z: 0, y: top - 0.2, w, l } }, parts: {} }, 3);
    const b = { ...rec, group, pile, y };
    this._fill(b);
    this.boxes.set(rec.id, b);
    return b;
  }
  _unmake(b) { b.pile.dispose(); disposeObject(b.group); }
  _fill(b) { const it = G.s.hold.filter((h) => h.ld === b.id || (h.ld === 'c' && this.carry === b)); b.pile.update(it, Math.max(1, it.reduce((a, h) => a + h.units, 0))); }

  // Somewhere on the quay near (x, z) with room for a box, clear of the others.
  _spot(x, z, big) {
    const t = this.g.town, gap = big ? 2.6 : 1.05;
    for (let r = 1.2; r < 9; r += 0.5) for (let a = 0; a < 6.283; a += 0.35) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!t.free(px, pz) || (big && (!t.free(px + 1.2, pz) || !t.free(px - 1.2, pz) || !t.free(px, pz + 0.8) || !t.free(px, pz - 0.8)))) continue;
      if ([...this.boxes.values()].some((b) => Math.hypot(b.x - px, b.z - pz) < gap)) continue;
      if (Math.hypot(this.g.ship.x - px, this.g.ship.z - pz) < 3) continue;
      return { x: px, z: pz };
    }
    return null;
  }

  // ---- unloading -------------------------------------------------------------------------------------
  unload() {
    const g = this.g, t = g.town, pl = t.pl, big = this.big, per = big ? PER_TANK : PER_BOX;
    if (this.busy) return;
    const fish = G.s.hold.filter(aboard);
    if (!fish.length) return;
    this.busy = true;
    pl.mode = 'busy'; pl.poseOverride = 'haul';
    pl.face = Math.atan2(g.ship.x - pl.x, g.ship.z - pl.z);
    let n = 0;
    const one = () => {
      const left = G.s.hold.filter(aboard);
      const at = this._spot(pl.x, pl.z, big);
      if (!left.length || !at) { this._done(n, !!left.length); return; }
      const id = (G.s.boxSeq = (G.s.boxSeq ?? 0) + 1);
      const rec = { id, x: +at.x.toFixed(2), z: +at.z.toFixed(2), big, rot: big ? Math.atan2(at.x - g.ship.x, at.z - g.ship.z) : Math.random() * 0.6 - 0.3 };
      for (const h of left.slice(0, per)) h.ld = id;
      this.list.push(rec);
      const b = this._make(rec);
      n++;
      if (big) {
        // the crane swings it ashore out of the hatch
        const hp = g.ship.model.lay.hatch, from = new THREE.Vector3(hp.x, hp.y, hp.z);
        g.ship.model.group.localToWorld(from);
        this.lift = { b, from, to: new THREE.Vector3(b.x, b.y, b.z), t: 0, next: one };
        audio.play('crunch', { volume: 0.3 });
      } else {
        audio.play('crunch', { volume: 0.25, delay: 0.1 });
        g.fx.splash?.(b.x, b.y + 0.2, b.z, 3, 0.8);
        g._later(0.55, one);
      }
    };
    one();
  }
  _done(n, room) {
    const g = this.g, pl = g.town.pl;
    this.busy = false; pl.mode = 'walk'; pl.poseOverride = null;
    G.dirty = true;
    if (n) {
      const big = this.big;
      g.hud.toast(`${ico('fish')} ${n} ${big ? (n > 1 ? 'containers' : 'container') : (n > 1 ? 'fish boxes' : 'fish box')} on the quay`, 3.5);
      if (!G.s.flags.tUnload) { G.s.flags.tUnload = true; g._later(1.2, () => g.hud.showHint(big ? 'Send the containers up to the fish market with <b>E</b>. Nell only buys what reaches her slab.' : 'Pick up a fish box with <b>E</b> and carry it up to the fish market. Nell only buys what reaches her slab.', 7)); }
    }
    if (room) g.hud.showHint('No more room on the quay here. Take some boxes up to the market first.', 4.5);
    saveGame();
  }

  // ---- carrying and the cart -----------------------------------------------------------------------------
  pickUp(b) {
    if (this.carry || this.busy) return;
    const me = this.g.town.me;
    this.carry = b;
    for (const h of this._items(b.id)) h.ld = 'c';
    b.group.removeFromParent();
    b.group.position.set(0, 0.86, 0.42); b.group.rotation.set(0, 0, 0); b.group.scale.setScalar(0.85);
    me.group.add(b.group);
    audio.play('crunch', { volume: 0.25 });
  }
  sendUp(b) {
    if (this.carts.includes(b)) return;
    const m = this.g.harbor.places.market;
    this.carts.push(b);
    b.cart = { x0: b.x, z0: b.z, d: Math.hypot(m.x - b.x, m.z - b.z), t: 0 };
    b.group.rotation.y = Math.atan2(m.x - b.x, m.z - b.z) + Math.PI / 2;
    audio.play('crunch', { volume: 0.3 });
  }
  // Fish reach Nell: the box in your hands (opening the market, or the sushi bar, or a quest giver), or a cart.
  deliverCarried() {
    const b = this.carry;
    if (!b) return 0;
    let n = 0;
    for (const h of G.s.hold) if (h.ld === 'c') { h.ld = 'm'; n++; }
    this._gone(b);
    this.carry = null;
    return n;
  }
  _gone(b) {
    this._unmake(b);
    this.boxes.delete(b.id);
    G.s.boxes = this.list.filter((r) => r.id !== b.id);
    G.dirty = true;
  }

  // ---- what you can do on the quay (town.js) ---------------------------------------------------------------
  spots() {
    const g = this.g, t = g.town, out = [];
    if (g.mode !== 'town' || t.site || !G.s.boat) return out;
    if (this._fresh() && !this.busy) {
      const n = G.s.hold.filter(aboard).length;
      out.push({ hull: true, r: 4.8, pri: -0.2, label: `Unload the catch (${n} fish)`, act: () => this.unload() });
    }
    if (!this.carry && !this.busy) for (const b of this.boxes.values()) {
      if (this.carts.includes(b)) continue;
      const n = this._items(b.id).length;
      out.push({ x: b.x, z: b.z, r: b.big ? 2.6 : 1.7, pri: -0.4, label: b.big ? `Send the container up to the market (${n} fish)` : `Pick up the fish box (${n} fish)`, act: () => (b.big ? this.sendUp(b) : this.pickUp(b)) });
    }
    return out;
  }

  update(dt) {
    const g = this.g;
    // the crane lift: up out of the hatch, across, and down onto the quay
    const L = this.lift;
    if (L) {
      L.t = Math.min(1, L.t + dt / 1.6);
      const k = L.t, x = lerp(L.from.x, L.to.x, k), z = lerp(L.from.z, L.to.z, k), y = lerp(L.from.y, L.to.y, k) + Math.sin(k * Math.PI) * 4;
      L.b.group.position.set(x, y, z);
      if (L.t >= 1) { this.lift = null; audio.play('crunch', { volume: 0.4 }); g._later(0.25, L.next); }
    }
    // the carts rolling up to the market
    for (const b of this.carts.slice()) {
      const m = g.harbor.places.market, c = b.cart;
      c.t = Math.min(1, c.t + (dt * CART_SPEED) / Math.max(1, c.d));
      const x = lerp(c.x0, m.x, c.t), z = lerp(c.z0, m.z, c.t);
      b.group.position.set(x, g.town.gy(x, z), z);
      if (c.t >= 1) {
        for (const h of this._items(b.id)) h.ld = 'm';
        this.carts.splice(this.carts.indexOf(b), 1);
        this._gone(b);
        audio.play('coin', { volume: 0.4 });
        g.hud.toast(`${ico('fish')} A container is on Nell's slab`, 2.5);
      }
    }
    // put the box down again if you go aboard with it
    if (this.carry && (g.mode !== 'town' || g.town.site)) {
      const b = this.carry; this.carry = null;
      b.group.removeFromParent(); b.group.scale.setScalar(1);
      b.group.position.set(b.x, b.y, b.z); b.group.rotation.y = b.rot ?? 0; g.scene.add(b.group);
      for (const h of G.s.hold) if (h.ld === 'c') h.ld = b.id;
    }
    // a box's heap follows what is in it
    const sig = G.s.hold.length + ':' + this.boxes.size;
    if (sig !== this._sig) {
      this._sig = sig;
      for (const b of [...this.boxes.values()]) {
        if (this.carts.includes(b) || this.lift?.b === b) continue;
        const left = this.carry === b ? G.s.hold.some((h) => h.ld === 'c') : this._items(b.id).length > 0;
        if (!left) { if (this.carry === b) this.carry = null; this._gone(b); continue; }   // handed over to someone, or sold
        this._fill(b);
      }
    }
  }
}
