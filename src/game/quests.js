// The quest log: runs the story in data/story.js. One quest at a time, each a
// short list of steps; the people in town start and finish them.

import { G, saveGame } from './state.js';
import { QUESTS, QUEST_BY_ID, NPCS, PICKUPS, SHOPS, STORY_END } from '../data/story.js';
import { harbourFish } from '../data/fish.js';
import { PLACES, BUOY_SPOTS } from '../world/landmarks.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { fmtMoney } from '../util.js';

export class Quests {
  constructor(game) {
    this.g = game;
    this.busy = false;
    this.rev = 0;         // bumped whenever the log changes, so the HUD and the town can refresh
    bus.on('catch', (c) => this._onCatch(c));
    bus.on('crewCatch', () => { const st = this.step; if (st?.type === 'catch' && st.crew) this._onCatch({ ok: true }); });
    bus.on('sold', (items) => this._onSold(items));
  }

  get q() { const s = G.s.quest; return s ? QUEST_BY_ID[s.id] ?? null : null; }
  get step() { const q = this.q; return q ? q.steps[G.s.quest.step] ?? null : null; }
  // the quest waiting to be picked up (the story is a straight line for now)
  get next() { return G.s.quest ? null : QUESTS.find((q) => !G.s.done[q.id]) ?? null; }
  get finished() { return !G.s.quest && !this.next; }

  // Is this shop open for business?
  isOpen(id) { return !!G.s.open[id]; }

  // What hangs over a person's head: '!' has a quest for you, '?' is waiting for you.
  marker(npc) {
    const st = this.step;
    if (st && st.npc === npc && (st.type === 'talk' || st.type === 'deliver' || st.type === 'pay')) return { ch: '?', ready: st.type === 'deliver' ? this.have(st) >= st.n : st.type === 'pay' ? G.s.money >= st.money : true };
    const nx = this.next;
    if (nx && nx.giver === npc) return { ch: '!', ready: true };
    return null;
  }

  // How many of the fish in the hold a delivery step will take (some want fish from out past the harbour).
  have(st) {
    if (st.kinds) return new Set(G.s.hold.map((h) => h.id)).size;   // one of each species counts
    return st.sea ? G.s.hold.filter((h) => !harbourFish(h.id)).length : G.s.hold.length; }

  // Where the story wants you next (a person), or null.
  target() {
    const st = this.step;
    if (st?.npc) return st.npc;
    return this.next?.giver ?? null;
  }

  // Places the current step sends you to that are not people: things to pick up, lamps to light.
  points() {
    const st = this.step, s = G.s, out = [];
    if (!st) return out;
    if (st.type === 'fetch') { for (const id of st.items) { const p = this.g.town.pickups[id]; if (p && !s.quest.got[id]) out.push(p); } }
    else if (st.type === 'lamps') this.g.harbor.lamps.forEach(({ x, z, quest }, i) => { if (quest && !s.lamps[i]) out.push({ x, z }); });
    return out;
  }

  // The lines for the tracker in the corner: { title, text, n, of }
  objective() {
    const s = G.s, q = this.q, st = this.step;
    if (!q) {
      const nx = this.next;
      if (!nx) return { title: 'Saltwhistle', text: STORY_END };
      const who = NPCS[nx.giver];
      return { title: 'Saltwhistle', text: `Speak with ${who.short}${who.where ? ' ' + who.where : ''}` };
    }
    const o = { title: q.title, text: st.text };
    if (st.type === 'catch') { o.n = s.quest.n; o.of = st.n; }
    else if (st.type === 'deliver') { o.n = Math.min(this.have(st), st.n); o.of = st.n; }
    else if (st.type === 'fetch') {
      const left = st.items.filter((id) => !s.quest.got[id]);
      o.n = st.items.length - left.length; o.of = st.items.length;
      // down to the last one or two: say where they are
      if (left.length && left.length <= 2) o.text = 'Still missing: ' + left.map((id) => PICKUPS[id].hint).join(', and ');
    }
    else if (st.type === 'kinds') { o.n = Object.keys(s.quest.got).length; o.of = st.n; }
    else if (st.type === 'salvage') { o.n = s.quest.n; o.of = st.n; }
    else if (st.type === 'buoys') { o.n = BUOY_SPOTS.filter((_, k) => s.buoys[k]).length; o.of = BUOY_SPOTS.length; }
    else if (st.type === 'observe') { o.n = st.places.filter((p) => s.quest.got[p]).length; o.of = st.places.length; }
    else if (st.type === 'pay') { o.n = Math.min(s.money, st.money); o.of = st.money; }
    else if (st.type === 'lamps') { const all = this.g.harbor.lamps.filter((l) => l.quest); o.n = all.filter((l) => s.lamps[this.g.harbor.lamps.indexOf(l)]).length; o.of = all.length; }
    return o;
  }

  // ---- talking -----------------------------------------------------------------
  async talk(id) {
    if (this.busy) return;
    this.busy = true;
    const D = this.g.dialogue;
    try {
      const st = this.step;
      if (st && st.npc === id && (st.type === 'talk' || st.type === 'deliver' || st.type === 'pay')) {
        if (st.type === 'deliver') {
          if (this.have(st) < st.n) { await D.say(st.small && G.s.hold.some((h) => harbourFish(h.id)) ? st.small : st.short); return; }
          this._take(st.n, st.sea, !!st.kinds);
        }
        if (st.type === 'pay') {
          if (G.s.money < st.money) { await D.say(st.short); return; }
          G.s.money -= st.money; G.dirty = true; audio.play('buy');
        }
        await D.say(st.lines);
        if (st.then) await this._card(st.then);
        if (st.lines2) await D.say(st.lines2);
        await this._advance(id);
        return;
      }
      const nx = this.next;
      if (nx && nx.giver === id) { await this._offer(nx); return; }
      await D.say([[id, this._chat(id)]]);
    } finally { this.busy = false; this.rev++; }
  }

  _chat(id) {
    const sets = NPCS[id].chat, set = sets[Math.min(G.s.stage, sets.length - 1)];
    const k = (this._chatN ??= {});
    k[id] = ((k[id] ?? -1) + 1) % set.length;
    return set[k[id]];
  }

  async _offer(q) {
    await this.g.dialogue.say(q.offer);
    G.s.quest = { id: q.id, step: 0, n: 0, got: {} };
    if (q.start?.crew) this._joinCrew(q.start.crew);
    audio.play('quest');
    this.g.hud.questPop('NEW QUEST', q.title);
    this.rev++; G.dirty = true; saveGame();
  }

  // Someone signs on for nothing but a share of the catch.
  _joinCrew(c) {
    const s = G.s;
    if (s.crew.some((m) => m.role === c.role) || s.crew.length >= (this.g.ship.stats.crewSlots ?? 1)) return;
    s.crew.push({ role: c.role, name: c.name, lvl: 1 }); G.dirty = true;
    audio.play('quest', { delay: 0.2 });
    this.g.onBoatChanged();
    this.g.hud.toast(`${ico('crew')} <b>${c.name}</b> joined your crew`, 5);
  }

  // Hand over the n cheapest fish.
  _take(n, sea = false, kinds = false) {
    const s = G.s;
    let out = s.hold.filter((h) => !sea || !harbourFish(h.id)).sort((a, b) => a.val - b.val);
    if (kinds) { const seen = new Set(); out = out.filter((h) => !seen.has(h.id) && seen.add(h.id)); }
    out = out.slice(0, n);
    s.hold = s.hold.filter((h) => !out.includes(h));
    G.dirty = true;
  }

  _card(c) {
    const g = this.g, s = G.s;
    return new Promise((res) => g.panels.fade(c.card, 1.7, () => {
      if (g.coop.active) return;                      // a shared clock is not ours to move
      if (c.hours) { s.time += c.hours; if (s.time >= 24) { s.time -= 24; s.day++; } }
      if (c.hour != null && s.time > 5 && s.time < c.hour) s.time = c.hour;
    }, res));
  }

  async _advance(npc = null) {
    const s = G.s, q = this.q;
    if (!q) return;
    s.quest.step++; s.quest.n = 0; s.quest.got = {};
    this.rev++; G.dirty = true;
    if (s.quest.step < q.steps.length) { audio.play('qte_ok', { volume: 0.6 }); this.g.hud.questPop('', q.steps[s.quest.step].text); saveGame(); return; }
    await this._complete(q, npc);
  }

  async _complete(q, npc) {
    const s = G.s, g = this.g, r = q.reward ?? {};
    s.done[q.id] = s.day; s.quest = null;
    const got = [];
    if (r.money) { s.money += r.money; s.stats.earned += r.money; got.push(`<span class="money">${fmtMoney(r.money)}</span>`); }
    if (r.rod) s.rod = true;
    if (r.boat) s.boat = true;
    if (r.ship) { s.ship = r.ship; s.hp = 1; s.boat = true; }
    if (r.hull != null) s.hull = r.hull;
    if (r.relic && !s.relics.includes(r.relic)) s.relics.push(r.relic);
    if (q.got) got.push(`<b>${q.got}</b>`);
    for (const id of r.open ?? []) s.open[id] = true;
    if (r.stage != null) s.stage = Math.max(s.stage, r.stage);
    if (!this.next) for (const id of Object.keys(SHOPS)) s.open[id] = true;   // the written story is over: nothing stays shut
    audio.play('levelup');
    g.hud.toast(`${ico('check')} Quest complete: <b>${q.title}</b>${got.length ? '<br>' + got.join(' · ') : ''}`, 6);
    for (const id of r.open ?? []) g.hud.toast(`${ico('star')} ${SHOPS[id].name[0].toUpperCase() + SHOPS[id].name.slice(1)} is open for business`, 6);
    if (r.boat || r.ship) g.onBoatChanged(true); else if (r.relic) g.onBoatChanged();
    g.town.refresh();
    this.rev++; G.dirty = true; saveGame();
    if (q.after) await g.dialogue.say(q.after);
    if (q.banner) { g.hud.showBanner(q.banner[0], q.banner[1], q.banner[2], 6); audio.play('unlock'); }
    else if (r.boat) g.hud.showBanner('YOUR FIRST BOAT', q.got, 'She is tied up at the end of the long pier.', 5);
    const nx = this.next;
    if (nx && npc && nx.giver === npc) await this._offer(nx);
  }

  // ---- things that happen in the world ---------------------------------------
  _onCatch(c) {
    const st = this.step;
    if (!st || st.type !== 'catch' || !c.ok) return;
    const where = this.g.mode === 'town' ? 'shore' : 'boat';
    if (st.where && st.where !== where) return;
    G.s.quest.n++; this.rev++;
    if (G.s.quest.n >= st.n) this._advance();
  }
  _onSold(items) {
    const st = this.step;
    if (!st || st.type !== 'kinds') return;
    for (const it of items) G.s.quest.got[it.id] = true;
    this.rev++;
    if (Object.keys(G.s.quest.got).length >= st.n) this._advance();
  }
  pickup(id) {
    const st = this.step;
    if (!st || st.type !== 'fetch' || !st.items.includes(id) || G.s.quest.got[id]) return false;
    G.s.quest.got[id] = true; this.rev++; G.dirty = true;
    audio.play('equip');
    if (st.items.every((k) => G.s.quest.got[k])) this._advance();
    return true;
  }
  wants(id) { const st = this.step; return !!st && st.type === 'fetch' && st.items.includes(id) && !G.s.quest.got[id]; }
  // Why Meg will not sell this ship yet (the story builds them on her slip), or null.
  shipGate(ship) {
    if (this.finished || ship.tier <= 1) return null;
    if (ship.tier === 2) return G.s.done.q9 ? null : 'Being built on the slip. Meg needs timber.';
    return 'Meg will lay her down once the town has grown.';
  }

  // ---- places at sea ----------------------------------------------------------------
  // What the current step wants done at a fixed place out there: [{ x, z, r, label, act }]
  seaSpots() {
    const st = this.step, s = G.s, out = [];
    if (!st) return out;
    if (st.type === 'spot') { const p = PLACES[st.place]; out.push({ x: p.x, z: p.z, r: (p.r ?? 10) + 14, label: st.label, act: () => this._spot(st) }); }
    else if (st.type === 'buoys') BUOY_SPOTS.forEach(([x, z], i) => { if (!s.buoys[i]) out.push({ x, z, r: 7, label: 'Lay a marker buoy here', act: () => this._buoy(i) }); });
    else if (st.type === 'observe') for (const id of st.places) if (!s.quest.got[id]) { const p = PLACES[id]; out.push({ x: p.x, z: p.z, r: 0, label: '', act: () => {} }); }
    return out;
  }
  async _spot(st) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (st.then) await this._card(st.then);
      if (st.lines) await this.g.dialogue.say(st.lines);
      if (st.flag) G.s.flags[st.flag] = true;
      this.g.landmarks.refresh();
      await this._advance();
    } finally { this.busy = false; this.rev++; }
  }
  _buoy(i) {
    const s = G.s;
    if (s.buoys[i]) return;
    s.buoys[i] = true; G.dirty = true; this.rev++;
    audio.play('splash', { volume: 0.6 }); audio.play('equip', { delay: 0.25 });
    this.g.landmarks.refresh();
    const n = BUOY_SPOTS.filter((_, k) => s.buoys[k]).length;
    this.g.hud.toast(`${ico('buoy')} Buoy laid: <b>${n} of ${BUOY_SPOTS.length}</b>`, 3);
    if (n >= BUOY_SPOTS.length) this._advance();
  }
  // An animal sketched into the journal. `place` is the landmark it was seen at, if any.
  observed(animal, place) {
    const st = this.step;
    if (st?.type !== 'observe' || st.animal !== animal || !place || !st.places.includes(place) || G.s.quest.got[place]) return;
    G.s.quest.got[place] = true; this.rev++; G.dirty = true;
    const n = st.places.filter((p) => G.s.quest.got[p]).length;
    this.g.hud.toast(`${ico('book')} Seals counted at ${PLACES[place].name}: <b>${n} of ${st.places.length}</b>`, 3.5);
    if (n >= st.places.length) this._advance();
  }
  // May the player sketch animals? (Pip hands over the sketchbook with The Seal Count.)
  get sketching() { return !!G.s.done.q13 || G.s.quest?.id === 'q13' || this.finished; }

  // ---- salvage at sea ------------------------------------------------------------
  // What the current step wants hauled out of the sea: { log: 3 } means three more logs.
  salvageWants() {
    const st = this.step;
    return st?.type === 'salvage' ? { [st.item]: st.n - G.s.quest.n } : {};
  }
  // A thing came aboard. True if the story took it.
  salvaged(kind) {
    const st = this.step;
    if (st?.type !== 'salvage' || st.item !== kind) return false;
    G.s.quest.n++; this.rev++; G.dirty = true;
    this.g.hud.toast(`${ico('crate')} ${st.got ?? 'Hauled aboard'}: <b>${G.s.quest.n} of ${st.n}</b>`, 3);
    if (G.s.quest.n >= st.n) this._advance();
    return true;
  }

  get lighting() { return this.step?.type === 'lamps'; }
  lamp(i) {
    if (!this.lighting || G.s.lamps[i] || !this.g.harbor.lamps[i]?.quest) return false;
    G.s.lamps[i] = true; this.rev++; G.dirty = true;
    audio.play('equip'); audio.play('unlock', { volume: 0.35, delay: 0.1 });
    if (this.g.harbor.lamps.every((l, k) => !l.quest || G.s.lamps[k])) this._advance();
    return true;
  }

  update() {
    const st = this.step, g = this.g;
    if (st?.type === 'reach' && g.mode === 'sea' && Math.hypot(g.ship.x, g.ship.z) > st.dist) this._advance();
  }
}
