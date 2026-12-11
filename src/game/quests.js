// The quest log: runs the story in data/story.js. One quest at a time, each a
// short list of steps; the people in town start and finish them.

import { G, saveGame, CARGO, addCargo, fitEngine, fitBoatGear, sushiState, sushiChefCount, landed } from './state.js';
import { QUESTS, QUEST_BY_ID, NPCS, PICKUPS, SHOPS, STORY_END, PORTS, npcAt, npcWhere } from '../data/story.js';
import { harbourFish, FISH_BY_ID } from '../data/fish.js';
import { PLACES, BUOY_SPOTS, SURVEY_SPOTS, LANE_SPOTS } from '../world/landmarks.js';
import { ANIMAL_BY_ID } from '../data/animals.js';
import { bus } from './bus.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';
import { fmtMoney, compassName } from '../util.js';

export class Quests {
  constructor(game) {
    this.g = game;
    this.busy = false;
    this.rev = 0;         // bumped whenever the log changes, so the HUD and the town can refresh
    bus.on('catch', (c) => this._onCatch(c));
    bus.on('crewCatch', () => { const st = this.step; if (st?.type === 'catch' && st.crew) this._onCatch({ ok: true }); });
    bus.on('sold', (items) => this._onSold(items));
    bus.on('netHaul', (r) => this._onNet(r));
  }

  get q() { const s = G.s.quest; return s ? QUEST_BY_ID[s.id] ?? null : null; }
  get step() { const q = this.q; return q ? q.steps[G.s.quest.step] ?? null : null; }
  // the quest waiting to be picked up (the story is a straight line for now)
  get next() { return G.s.quest ? null : QUESTS.find((q) => !G.s.done[q.id]) ?? null; }
  get finished() { return !G.s.quest && !this.next; }
  // Crewing for a host in co-op: the story on screen is theirs, and only they can move it on (net/coop.js).
  get follower() { return !!G.own; }

  // Is this shop open for business?
  isOpen(id) { return !!G.s.open[id]; }

  // What hangs over a person's head: '!' has a quest for you, '?' is waiting for you.
  marker(npc) {
    if (npc === 'kenji') {
      const su = sushiState();
      if (su.mission === 0) return { ch: '!', ready: true };
      if (su.mission === 1) return { ch: '?', ready: (su.delivered ?? 0) >= 5 };
      if (su.mission === 2) return { ch: '?', ready: !G.s.flags.sushiBonus1 || sushiChefCount() >= 1 };
      if (su.mission === 3) return { ch: '?', ready: !G.s.flags.sushiBonus2 || (su.tier >= 2 && sushiChefCount() >= 2) };
      if (su.mission >= 4 && !G.s.flags.sushiBonus3) return { ch: '?', ready: true };
      return null;
    }
    const st = this.step;
    if (st && st.npc === npc && (st.type === 'talk' || st.type === 'deliver' || st.type === 'pay' || st.type === 'cargo')) return { ch: '?', ready: st.type === 'deliver' ? this.have(st) >= st.n : st.type === 'pay' ? G.s.money >= st.money : st.type === 'cargo' ? (G.s.cargo[st.item] ?? 0) > 0 : true };
    const nx = this.next;
    if (nx && nx.giver === npc) return { ch: '!', ready: true };
    return null;
  }

  // How many of the fish in the hold a delivery step will take (some want fish from out past the harbour).
  have(st) {
    const hold = this._avail();
    if (st.minRarity) return new Set(hold.filter((h) => FISH_BY_ID[h.id]?.rarity >= st.minRarity).map((h) => h.id)).size;
    if (st.kinds) return new Set(hold.map((h) => h.id)).size;   // one of each species counts
    return st.sea ? hold.filter((h) => !harbourFish(h.id)).length : hold.length; }
  // The fish you can hand over: in Saltwhistle only those that have come ashore (phase J, game/landing.js);
  // at the ports out at sea, straight from the hold.
  _avail() { const g = this.g; return g.mode === 'town' && !g.town?.site ? G.s.hold.filter(landed) : G.s.hold; }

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
      const who = NPCS[nx.giver], where = npcWhere(nx.giver, s);
      return { title: 'Saltwhistle', text: `Speak with ${who.short}${where ? ' ' + where : ''}` };
    }
    const o = { title: q.title, text: st.text };
    if ((st.type === 'tow' && s.quest.got.towed) || (st.type === 'lifeboats' && this.g.rescue?.towing)) o.text = st.textTowed;
    if (st.type === 'howl' && this.boss) { o.text = st.textFight; o.n = 3 - this.boss.boss; o.of = 3; }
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
    else if (st.type === 'observe' && !st.n) { const all = st.places ?? st.animals; o.n = all.filter((p) => s.quest.got[p]).length; o.of = all.length; }
    else if (st.type === 'lifeboats') { o.n = st.boats.filter((b) => s.quest.got[b]).length; o.of = st.boats.length; }
    else if (st.type === 'wrecks') { o.n = st.wrecks.filter((b) => s.quest.got[b]).length; o.of = st.wrecks.length; }
    else if (st.type === 'observe' && st.n) { o.n = s.quest.n; o.of = st.n; }
    else if (st.type === 'survey') { o.n = st.points.filter((p) => s.quest.got[p]).length; o.of = st.points.length; }
    else if (st.type === 'cores') { o.n = st.cores.filter((p) => s.quest.got[p]).length; o.of = st.cores.length; }
    else if (st.type === 'lights') { o.n = LANE_SPOTS.filter((_, k) => s.lane?.[k]).length; o.of = LANE_SPOTS.length; }
    else if (st.type === 'cargo') { o.n = s.quest.n; o.of = st.n; }
    else if (st.type === 'netn') { o.n = Math.floor(s.quest.n); o.of = st.n; }
    else if (st.type === 'pay') { o.n = Math.min(s.money, st.money); o.of = st.money; }
    else if (st.type === 'lamps') { const all = this.g.harbor.lamps.filter((l) => l.quest); o.n = all.filter((l) => s.lamps[this.g.harbor.lamps.indexOf(l)]).length; o.of = all.length; }
    o.where = this._where(st, s);
    return o;
  }
  // Where the next place at sea is, in words from Saltwhistle ("About 300 m north-west of Saltwhistle"). Quest places
  // are not marked on the map (11 Dec 2026), so the tracker says where to look; the gold marker shows once you are there.
  _where(st, s) {
    if (this.follower) return '';
    const list = this._seaSpots(st, s, []);
    if (!list.length) return '';
    const at = this.g.at ?? { x: 0, z: 0 };
    let best = null, bd = 1e9;
    for (const p of list) { const d = Math.hypot(p.x - at.x, p.z - at.z); if (d < bd) { bd = d; best = p; } }
    const d = Math.hypot(best.x, best.z);
    if (d < 120) return '';
    const dir = compassName(best.x, best.z);
    const dist = d < 1000 ? `${Math.round(d / 50) * 50} m` : `${(d / 1000).toFixed(1)} km`;
    return `About ${dist} ${dir} of Saltwhistle`;
  }

  // ---- talking -----------------------------------------------------------------
  async talk(id) {
    if (this.busy) return;
    this.busy = true;
    const D = this.g.dialogue;
    try {
      if (this.follower) { await D.say([[id, this._chat(id)]]); this.g.hud.showHint('This is your host\'s story. Do it together, and they will hand it in.', 4); return; }
      const st = this.step;
      if (st && st.npc === id && st.type === 'cargo') { await this._cargo(st, id); return; }
      if (st && st.npc === id && (st.type === 'talk' || st.type === 'deliver' || st.type === 'pay')) {
        if (st.type === 'deliver') {
          if (this.have(st) < st.n) { await D.say(st.small && G.s.hold.some((h) => harbourFish(h.id)) ? st.small : st.short); return; }
          const took = this._take(st.n, st.sea, !!st.kinds, st.minRarity ?? 0);
          if (st.trophy) { const tw = (G.s.trophies ??= []); for (const h of took) if (!tw.includes(h.id)) tw.push(h.id); }
        }
        if (st.type === 'pay') {
          if (G.s.money < st.money) { await D.say(st.short); return; }
          G.s.money -= st.money; G.dirty = true; audio.play('buy');
          for (const [id, n] of Object.entries(st.give ?? {})) { addCargo(id, n); this.g.hud.toast(`${ico(CARGO[id].icon)} ${n > 1 ? n + ' ' : ''}${CARGO[id].name} stowed in your hold`, 5); }
        }
        // some lines depend on how an earlier step went (quest 49: did you fight it, or ring the bell?)
        const by = st.linesBy && Object.keys(st.linesBy).find((f) => G.s.flags[f]);
        await D.say(by ? st.linesBy[by] : st.lines);
        if (st.then) await this._card(st.then);
        if (st.lines2) await D.say(st.lines2);
        await this._advance(id);
        return;
      }
      if (id === 'kenji') { await this._talkKenji(); return; }
      const nx = this.next;
      if (nx && nx.giver === id) { await this._offer(nx); return; }
      await D.say([[id, this._chat(id)]]);
    } finally { this.busy = false; this.rev++; }
  }

  // Independent side mission: "Taste of Saltwhistle" — buy your own Sushi Bar, stock fish, hire chefs & expand!
  async _talkKenji() {
    const D = this.g.dialogue, s = G.s, su = sushiState(s);
    if (su.tier === 0) {
      await D.say([
        ['kenji', 'Ah! The captain who brought the fish back to Saltwhistle. Bertie Kipper — sushi chef, formerly of three harbours and zero regrets.'],
        ['kenji', 'Look at this terrace lot beside me. Overlooking the plaza, smelling of salt spray. Buy the deed for $2,500 and we open Saltwhistle Sushi together!'],
        ['kenji', 'You keep all the profits in the register — passive coin every hour you are out at sea, plus a fresh daily bento box for your crew. Inspect the FOR SALE sign right next to me when you are ready!'],
      ]);
      this.g.openShop('sushi');
      return;
    }
    if (su.mission === 1) {
      await D.say([
        ['kenji', 'Our cedar counter smells like heaven — now we just need fish! Stock at least 5 fresh fish into the kitchen inside Saltwhistle Sushi.'],
        ['kenji', 'The rarer the fish you stock, the higher our star rating and daily passive income climb.'],
      ]);
      this.g.openShop('sushi');
      return;
    }
    if (su.mission === 2) {
      if (!s.flags.sushiBonus1) {
        s.flags.sushiBonus1 = true; s.money += 450; s.stats.earned += 450; saveGame(); audio.play('quest');
        this.g.hud.toast(`Side Mission Milestone: <b>Kitchen Stocked!</b> +<span class="money">$450</span>`, 4.5);
      }
      await D.say([
        ['kenji', 'Five-star freshness! Sailors are already queueing on the stairs — I cannot slice fast enough alone!'],
        ['kenji', 'Step inside and hire your first Sushi Chef. Daisy is eager to start, and every chef you hire multiplies your daily passive income.'],
      ]);
      this.g.openShop('sushi');
      return;
    }
    if (su.mission === 3) {
      if (!s.flags.sushiBonus2) {
        s.flags.sushiBonus2 = true; s.money += 1200; s.stats.earned += 1200; saveGame(); audio.play('quest');
        this.g.hud.toast(`Side Mission Milestone: <b>First Chef Hired!</b> +<span class="money">$1,200</span>`, 4.5);
      }
      await D.say([
        ['kenji', 'Now this is a real kitchen! One last dream: expand our counter into the two-story Omakase Hall and staff at least 2 chefs.'],
        ['kenji', 'Once the cherry tree blooms on this terrace, Saltwhistle Sushi will be famous from Coral Quay to Frostfang!'],
      ]);
      this.g.openShop('sushi');
      return;
    }
    if (!s.flags.sushiBonus3) {
      s.flags.sushiBonus3 = true; s.money += 5000; s.stats.earned += 5000; saveGame(); audio.play('quest');
      this.g.hud.toast(`Side Mission Complete: <b>Taste of Saltwhistle!</b> +<span class="money">$5,000</span>`, 5.5);
      await D.say([
        ['kenji', 'Look at her glowing over the harbour! From an empty terrace lot to the finest sushi house on the northern coast!'],
        ['kenji', 'Keep upgrading to the Grand Sushi Pavilion and hiring Master Alastair — and remember to collect your register and grab your free daily bento!'],
      ]);
      this.g.openShop('sushi');
      return;
    }
    await D.say([['kenji', this._chat('kenji')]]);
    this.g.openShop('sushi');
  }

  // Hand over what cargo you have; the step is done when the whole amount has arrived.
  async _cargo(st, id) {
    const s = G.s, D = this.g.dialogue, have = s.cargo[st.item] ?? 0;
    if (!have) { await D.say(st.short); return; }
    const k = Math.min(have, st.n - s.quest.n);
    addCargo(st.item, -k); s.quest.n += k; this.rev++;
    audio.play('equip'); audio.play('crunch', { delay: 0.2, volume: 0.4 });
    this.g.hud.toast(`${ico(CARGO[st.item].icon)} Handed over ${k} ${CARGO[st.item].one}: <b>${s.quest.n} of ${st.n}</b>`, 3.5);
    if (s.quest.n < st.n) { await D.say(st.part ?? st.short); saveGame(); return; }
    if (st.flag) s.flags[st.flag] = true;
    await D.say(st.lines);
    if (st.then) await this._card(st.then);
    if (st.lines2) await D.say(st.lines2);
    await this._advance(id);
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
    if (q.start?.net && !G.s.up.net) { G.s.up.net = q.start.net; this.g.onBoatChanged(); this.g.hud.toast(`${ico('net')} Otis lent you his old <b>hand trawl</b>. <kbd>N</kbd> lets it out at sea`, 6); }
    if (q.start?.harpoon && G.s.up.harpoon < q.start.harpoon) { G.s.up.harpoon = q.start.harpoon; this.g.onBoatChanged(); this.g.hud.toast(`${ico('harpoon')} Otis lent you his <b>crossbow harpoon</b>. <kbd>H</kbd> takes it up at sea`, 6); }
    for (const [id, n] of Object.entries(q.start?.cargo ?? {})) { addCargo(id, n); this.g.hud.toast(`${ico(CARGO[id].icon)} ${n === 1 ? CARGO[id].name : n + ' ' + CARGO[id].name.toLowerCase()} stowed in your hold`, 5); }
    audio.play('quest');
    this.g.hud.questPop('NEW QUEST', q.title);
    this.rev++; G.dirty = true; saveGame();
  }

  // Someone signs on for nothing but a share of the catch.
  _joinCrew(c) {
    const s = G.s;
    if (s.crew.some((m) => m.role === c.role)) return;
    s.crew.push({ role: c.role, name: c.name, lvl: 1 }); G.dirty = true;
    audio.play('quest', { delay: 0.2 });
    this.g.onBoatChanged();
    this.g.hud.toast(`${ico('crew')} <b>${c.name}</b> joined your crew`, 5);
  }

  // Hand over the n cheapest fish.
  _take(n, sea = false, kinds = false, minRarity = 0) {
    const s = G.s;
    let out = this._avail().filter((h) => (!sea || !harbourFish(h.id)) && (FISH_BY_ID[h.id]?.rarity ?? 0) >= minRarity).sort((a, b) => a.val - b.val);
    if (kinds) { const seen = new Set(); out = out.filter((h) => !seen.has(h.id) && seen.add(h.id)); }
    out = out.slice(0, n);
    s.hold = s.hold.filter((h) => !out.includes(h));
    G.dirty = true;
    return out;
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
    if (this._advancing || this.follower) return;
    const s = G.s, q = this.q;
    if (!q) return;
    this._advancing = true;
    try {
      s.quest.step++; s.quest.n = 0; s.quest.got = {};
      this.rev++; G.dirty = true;
      if (s.quest.step < q.steps.length) { audio.play('qte_ok', { volume: 0.6 }); this.g.hud.questPop('', q.steps[s.quest.step].text); saveGame(); return; }
      await this._complete(q, npc);
    } finally { this._advancing = false; }
  }

  async _complete(q, npc) {
    const s = G.s, g = this.g, r = q.reward ?? {};
    bus.emit('questDone', q);                                  // a crew in co-op gets a share
    s.done[q.id] = s.day; s.quest = null;
    const got = [];
    if (r.money) { s.money += r.money; s.stats.earned += r.money; got.push(`<span class="money">${fmtMoney(r.money)}</span>`); }
    if (r.rod) s.rod = true;
    if (r.boat) s.boat = true;
    if (r.ship) { s.ship = r.ship; s.hp = 1; s.boat = true; fitEngine(s); fitBoatGear(s); }
    if (r.hull != null) s.hull = r.hull;
    if (r.relic && !s.relics.includes(r.relic)) s.relics.push(r.relic);
    if (r.crew) this._joinCrew(r.crew);
    for (const [id, n] of Object.entries(r.cargo ?? {})) addCargo(id, n);
    if (r.flag) s.flags[r.flag] = true;
    if (q.id === 'q18' || q.id === 'q24') { fitBoatGear(s); g.onBoatChanged(); }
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
    if (this.follower || !st || st.type !== 'catch' || !c.ok) return;
    const where = this.g.mode === 'town' ? 'shore' : 'boat';
    if (st.where && st.where !== where) return;
    if (st.fish && c.sp?.id !== st.fish) return;
    G.s.quest.n++; this.rev++;
    // a step may find something in every `every`th fish (Pip's bottles, swallowed whole)
    if (st.every && G.s.quest.n % st.every === 0) this.g.hud.toast(`${ico(st.icon ?? 'star')} ${st.got}: <b>${G.s.quest.n / st.every} of ${Math.floor(st.n / st.every)}</b>`, 4);
    if (G.s.quest.n >= st.n) this._advance();
  }
  _onNet({ caught }) {
    const st = this.step;
    if (st?.type !== 'netn' || this.follower) return;
    G.s.quest.n = Math.floor(G.s.quest.n) + caught.length; this.rev++; G.dirty = true;   // floor: old saves counted kilos here
    if (G.s.quest.n >= st.n) this._advance();
  }
  // The fish the story wants on the hook, if any (the rod gives it a better chance when the hour is right).
  get wantedFish() { const st = this.step; return st?.type === 'catch' && st.fish ? st.fish : null; }
  _onSold(items) {
    const st = this.step;
    if (!st || st.type !== 'kinds' || this.follower) return;
    for (const it of items) G.s.quest.got[it.id] = true;
    this.rev++;
    if (Object.keys(G.s.quest.got).length >= st.n) this._advance();
  }
  pickup(id) {
    const st = this.step;
    if (!st || st.type !== 'fetch' || !st.items.includes(id) || G.s.quest.got[id] || this.follower) return false;
    G.s.quest.got[id] = true; this.rev++; G.dirty = true;
    audio.play('equip');
    if (st.items.every((k) => G.s.quest.got[k])) this._advance();
    return true;
  }
  wants(id) { const st = this.step; return !!st && !this.follower && st.type === 'fetch' && st.items.includes(id) && !G.s.quest.got[id]; }
  // Why Meg will not sell this ship yet (the story builds them on her slip), or null.
  shipGate(ship) {
    if (this.follower) return this._gate(ship, G.own.done, QUESTS.every((q) => G.own.done[q.id]));   // your boat, your own story
    return this._gate(ship, G.s.done, this.finished);
  }
  _gate(ship, done, finished) {
    if (finished || ship.tier <= 1) return null;
    if (ship.tier === 2) return done.q9 ? null : 'Being built on the slip. Meg needs timber.';
    if (ship.tier === 3) return done.q17 ? null : 'Meg needs twelve lengths of timber to lay her keel.';
    if (ship.tier === 4) return done.q26 ? null : 'Steel frames need iron, and nobody has any.';
    if (ship.tier === 5) return done.q30 ? null : 'A longliner needs a steam winch. Hattie on Ironholm could build one.';
    if (ship.tier === 6) return done.q36 ? null : 'Too big for the slip. She needs a dry dock.';
    if (ship.tier === 7) return done.q39 ? null : 'An icebreaker needs drawings, and nobody here has ever seen one.';
    if (ship.tier === 8) return done.q44 ? null : 'Nobody has glass that will take the pressure down there.';
    if (ship.tier === 9) return done.q48 ? null : 'A ship like that takes a whole town to build.';
    return 'Meg will lay her down once the town has grown.';
  }

  // ---- places at sea ----------------------------------------------------------------
  // What the current step wants done at a fixed place out there: [{ x, z, r, label, act }]
  seaSpots() {
    const st = this.step, s = G.s, out = [];
    this.g.rescue?.spots(out);           // a boat calling for a tow
    if (!st) return out;
    if (this.follower) return this._seaSpots(st, s, out).map((p) => ({ x: p.x, y: p.y, z: p.z, onFoot: p.onFoot, place: p.place, r: 0, label: '', act: () => {} }));   // marks to follow, nothing to do
    return this._seaSpots(st, s, out);
  }
  _seaSpots(st, s, out) {
    if (st.type === 'spot') {
      const p = PLACES[st.place];
      if (st.place === 'bottleIsle' && this.g.landmarks?.chestPos) {
        const cp = this.g.landmarks.chestPos;
        out.push({ x: cp.x, y: cp.y, z: cp.z, r: 2.6, onFoot: true, place: 'bottleIsle', label: st.label, act: () => this._spot(st) });
      } else {
        out.push({ x: p.x, z: p.z, r: (p.r ?? 10) + (p.kind === 'port' ? 26 : 14), place: st.place, label: st.label, act: () => this._spot(st) });
      }
    }
    else if (st.type === 'buoys') BUOY_SPOTS.forEach(([x, z], i) => { if (!s.buoys[i]) out.push({ x, z, r: 7, label: 'Lay a marker buoy here', act: () => this._buoy(i) }); });
    else if (st.type === 'observe' && st.places) { for (const id of st.places) if (!s.quest.got[id]) { const p = PLACES[id]; out.push({ x: p.x, z: p.z, r: 0, label: '', act: () => {} }); } }
    else if (st.type === 'wrecks') { for (const id of st.wrecks) if (!s.quest.got[id]) { const p = PLACES[id]; out.push({ x: p.x, z: p.z, r: (p.r ?? 6) + 12, label: st.label ?? 'Winch up what is down there', act: () => this._wreck(st, id) }); } }
    else if (st.type === 'lights') LANE_SPOTS.forEach(([x, z], i) => { if (!s.lane?.[i]) out.push({ x, z, r: 9, label: 'Drop a lamp buoy here and light it', act: () => this._lane(i) }); });
    else if (st.type === 'howl' && !this.boss) { const p = PLACES.maw; out.push({ x: p.x, z: p.z, r: 62, label: 'Face what wakes in the Maw', act: () => this._howl(st) }); }
    else if (st.type === 'cores') { for (const id of st.cores) if (!s.quest.got[id]) { const p = PLACES[id]; out.push({ x: p.x, z: p.z, r: 0, label: '', act: () => {} }); } }
    else if (st.type === 'survey') { for (const id of st.points) if (!s.quest.got[id]) { const p = SURVEY_SPOTS[id]; out.push({ x: p.x, z: p.z, r: 16, auto: true, label: '', act: () => this._survey(st, id) }); } }
    else if (st.type === 'tow') {
      const p = PLACES[s.quest.got.towed ? st.to : st.place];
      if (s.quest.got.towed) out.push({ x: p.x, z: p.z, r: (p.r ?? 12) + 30, auto: true, label: '', act: () => this.g.ports.towArrived() });
      else { const b = this.g.ports?.stranded; out.push({ x: b?.x ?? p.x, z: b?.z ?? p.z, r: 15, label: 'Pass her a tow line', act: () => this.g.ports.towStart() }); }
    }
    // someone out at a port is waiting for you: point the way there
    const who = this.target(), port = who ? npcAt(who, s) : null;
    if (port && port !== 'town' && PORTS[port] && !(st.type === 'spot' && st.place === PORTS[port].place)) { const p = PLACES[PORTS[port].place]; out.push({ x: p.x, z: p.z, r: 0, label: '', act: () => {} }); }
    return out;
  }
  _survey(st, id) {
    const s = G.s;
    if (s.quest.got[id]) return;
    s.quest.got[id] = true; this.rev++; G.dirty = true;
    audio.play('splash', { volume: 0.4 }); audio.play('equip', { delay: 0.3 });
    const n = st.points.filter((p) => s.quest.got[p]).length;
    this.g.hud.toast(`${ico('map')} ${st.found ? `${st.found}: ${SURVEY_SPOTS[id].name}` : `Sounding taken at ${SURVEY_SPOTS[id].name}`} · <b>${n} of ${st.points.length}</b>`, 3.5);
    if (n >= st.points.length) {
      // something comes out of the kelp to see who is poking at its larder
      if (st.spawn && FISH_BY_ID[st.spawn] && this.g.mode === 'sea') { const c = this.g.hunt._spawn(FISH_BY_ID[st.spawn]); if (c) { c.life = 70; this.g.hud.showBanner('', 'Something is circling the boat', 'Get clear of it, and tell Nell.', 4); } }
      this._advance();
    }
  }
  async _spot(st) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (st.then) await this._card(st.then);
      if (st.lines) await this.g.dialogue.say(st.lines);
      if (st.flag) G.s.flags[st.flag] = true;
      this.g.landmarks.refresh(); this.g.ports?.refresh(); this.g.iron?.refresh(); for (const o of this.g.outposts ?? []) o.refresh();
      await this._advance(st.npc ?? null);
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
  // A lamp buoy of the lane to the Maw (quest 46). Lights draw things up out of the dark while you work.
  _lane(i) {
    const s = G.s, g = this.g;
    if ((s.lane ??= {})[i]) return;
    s.lane[i] = true; G.dirty = true; this.rev++;
    audio.play('splash', { volume: 0.6 }); audio.play('equip', { delay: 0.25 }); audio.play('unlock', { delay: 0.5, volume: 0.3 });
    g.landmarks.refresh();
    const n = LANE_SPOTS.filter((_, k) => s.lane[k]).length;
    g.hud.toast(`${ico('bulb')} Lamp buoy lit: <b>${n} of ${LANE_SPOTS.length}</b>`, 3);
    if (n >= LANE_SPOTS.length) { this._advance(); return; }
    if (g.mode === 'sea' && n % 2 === 1 && g.hunt.creatures.length < 2) g.hunt._spawn();   // something rises to look
    saveGame();
  }
  // The Howl (quest 49): at the Maw the thing wakes, and you choose. Fight it, or ring the Marigold's bell.
  async _howl(st) {
    if (this.busy || this.boss) return;
    const g = this.g, D = g.dialogue;
    this.busy = true;
    try {
      audio.play('roar', { volume: 0.9, pitch: 0.5 }); g.ship.shake = 1.2;
      await this._card({ card: 'The sea goes still. Then it boils. A hump of black rises out of the Maw, and keeps on rising, and an eye as big as your boat opens and looks at you.' });
      const pick = await D.choose('you', 'The Marigold\'s bell is in the hold. The harpoon is on the bow.', ['Fight it', 'Ring the Marigold\'s bell']);
      if (pick === 1) {
        audio.play('bell', { volume: 0.8 }); audio.play('bell', { delay: 1.6, volume: 0.7 }); audio.play('bell', { delay: 3.2, volume: 0.6 });
        await this._card({ card: 'You hang the bell from the boom and ring it, slow and even, the way it rang for boats coming home. The eye watches. The note goes down into the dark. Slowly the hump sinks, and the water closes over it like a door.' });
        G.s.flags.sleeps = true;
        await this._advance();
        return;
      }
      this._wake();
    } finally { this.busy = false; this.rev++; }
  }
  _wake() {
    const g = this.g, c = g.hunt._spawn(FISH_BY_ID.the_maw_beneath);
    if (!c) return;
    c.boss = 3; c.lvl = 11.5; c.life = 1e9;
    this.boss = c; this.rev++;
    g.hud.showBanner('THE MAW BENEATH', 'It is awake', g.hunt.active ? 'Haul it in three times.' : 'H takes up the harpoon. Haul it in three times.', 5);
  }
  // A blow landed on the Maw Beneath (game/hunt.js): three and it is done.
  bossHit(c) {
    const g = this.g;
    this.rev++;
    if (c.boss > 0) { g.hud.toast(`${ico('harpoon')} The Maw Beneath tears free and dives, bleeding. <b>${3 - c.boss} of 3</b>`, 4); return; }
    this.boss = null;
    G.s.flags.slain = true; G.dirty = true;
    g.hud.showBanner('', 'The Maw Beneath is dead', 'It sinks back into the dark, and the sea goes flat.', 5);
    this._advance();
  }

  // A wreck winched up (quest 35): what comes up, then the next.
  async _wreck(st, id) {
    if (this.busy || G.s.quest.got[id]) return;
    this.busy = true;
    try {
      audio.play('creak', { volume: 0.7 }); audio.play('splash', { delay: 0.6, volume: 0.6 });
      await this._card({ card: st.cards[id] });
      G.s.quest.got[id] = true; this.rev++; G.dirty = true;
      const n = st.wrecks.filter((w) => G.s.quest.got[w]).length;
      this.g.hud.toast(`${ico(st.icon ?? 'anchor')} ${st.got ?? 'Winched up'} ${PLACES[id].name}: <b>${n} of ${st.wrecks.length}</b>`, 4);
      if (n >= st.wrecks.length) await this._advance();
      else saveGame();
    } finally { this.busy = false; }
  }
  // An animal noted in the journal. `place` is the landmark it was seen at, if any.
  observed(animal, place) {
    const st = this.step;
    if (this.follower) return;
    if (st?.type === 'observe' && st.animal && st.n && !st.places) {   // separate sightings of one animal
      if (animal !== st.animal) return;
      G.s.quest.n++; this.rev++; G.dirty = true;
      this.g.hud.toast(`${ico('book')} ${ANIMAL_BY_ID[animal].name} for ${st.for ?? 'Dr. Wren'}: <b>${G.s.quest.n} of ${st.n}</b>`, 3.5);
      if (G.s.quest.n >= st.n) this._advance();
      return;
    }
    if (st?.type === 'observe' && st.animals) {
      if (!st.animals.includes(animal) || G.s.quest.got[animal]) return;
      G.s.quest.got[animal] = true; this.rev++; G.dirty = true;
      const n = st.animals.filter((a) => G.s.quest.got[a]).length;
      this.g.hud.toast(`${ico('book')} ${ANIMAL_BY_ID[animal].name} for ${st.for ?? 'Dr. Wren'}: <b>${n} of ${st.animals.length}</b>`, 3.5);
      if (n >= st.animals.length) this._advance();
      return;
    }
    if (st?.type !== 'observe' || st.animal !== animal || !place || !st.places.includes(place) || G.s.quest.got[place]) return;
    G.s.quest.got[place] = true; this.rev++; G.dirty = true;
    const n = st.places.filter((p) => G.s.quest.got[p]).length;
    this.g.hud.toast(`${ico('book')} Seals counted at ${PLACES[place].name}: <b>${n} of ${st.places.length}</b>`, 3.5);
    if (n >= st.places.length) this._advance();
  }
  // The animal journal is always open now (no more sketchbook from Pip).
  get sketching() { return true; }

  // ---- salvage at sea ------------------------------------------------------------
  // What the current step wants hauled out of the sea: { log: 3 } means three more logs.
  salvageWants() {
    const st = this.step;
    return st?.type === 'salvage' ? { [st.item]: st.n - G.s.quest.n } : {};
  }
  // A thing came aboard. True if the story took it.
  salvaged(kind) {
    const st = this.step;
    if (this.follower) return false;
    if (st?.type !== 'salvage' || st.item !== kind) return false;
    G.s.quest.n++; this.rev++; G.dirty = true;
    this.g.hud.toast(`${ico('crate')} ${st.got ?? 'Hauled aboard'}: <b>${G.s.quest.n} of ${st.n}</b>`, 3);
    if (G.s.quest.n >= st.n) this._advance();
    return true;
  }

  get lighting() { return this.step?.type === 'lamps' && !this.follower; }
  lamp(i) {
    if (!this.lighting || G.s.lamps[i] || !this.g.harbor.lamps[i]?.quest) return false;
    G.s.lamps[i] = true; this.rev++; G.dirty = true;
    audio.play('equip'); audio.play('unlock', { volume: 0.35, delay: 0.1 });
    if (this.g.harbor.lamps.every((l, k) => !l.quest || G.s.lamps[k])) this._advance();
    return true;
  }

  update(dt = 0) {
    const st = this.step, g = this.g;
    if (this.follower) { this.drill = null; this.boss = null; return; }
    // the Maw Beneath slipped away (you ran, or sank): it waits for you at the Maw
    if (this.boss && (st?.type !== 'howl' || !g.hunt.creatures.includes(this.boss))) {
      this.boss = null; this.rev++;
      if (st?.type === 'howl') g.hud.toast(`${ico('harpoon')} The Maw Beneath has gone back down. It is waiting at the Maw.`, 5);
    }
    if (st?.type === 'reach' && g.mode === 'sea' && Math.hypot(g.ship.x, g.ship.z) > st.dist) this._advance();
    this._drill(st, dt);
  }

  // ---- ice cores (quest 43): hold the boat still over a mark while the drill goes down ------------
  _drill(st, dt) {
    const g = this.g, s = G.s, ship = g.ship;
    if (st?.type !== 'cores' || g.mode !== 'sea' || g.sinking || this.busy) { this.drill = null; return; }
    let at = null;
    for (const id of st.cores) { const p = PLACES[id]; if (!s.quest.got[id] && Math.hypot(p.x - ship.x, p.z - ship.z) < 13) at = id; }
    if (!at) { this.drill = null; return; }
    if (this.drill?.id !== at) this.drill = { id: at, k: 0, t: 0 };
    const d = this.drill, still = Math.abs(ship.speed) < 0.7;
    d.still = still;
    if (!still) { d.k = Math.max(0, d.k - dt * 0.25); return; }
    d.k += dt / 8; d.t -= dt;
    if (d.t <= 0) {
      d.t = 0.6;
      const sx = ship.x + Math.cos(ship.heading) * ship.B * 0.6, sz = ship.z - Math.sin(ship.heading) * ship.B * 0.6;
      g.fx.splash(sx, 0.2, sz, 5, 1.4, 0xeaf6ff, 0.12); audio.play('winch', { volume: 0.35, pitch: 0.7 + d.k * 0.4 });
    }
    if (d.k >= 1) { this.drill = null; this._core(st, at); }
  }
  get drillPrompt() {
    const d = this.drill;
    if (!d) return null;
    if (!d.still && d.k <= 0) return `${ico('flask')} Hold the boat still over the mark to drill an ice core`;
    const pct = Math.min(100, Math.round(d.k * 50) * 2);
    return `${ico('flask')} ${d.still ? 'Drilling an ice core…' : 'Hold still! The drill is down…'} <span class="sketchbar"><i style="width:${pct}%"></i></span>`;
  }
  async _core(st, id) {
    if (this.busy || G.s.quest.got[id]) return;
    this.busy = true;
    try {
      audio.play('creak', { volume: 0.6 }); audio.play('equip', { delay: 0.4 });
      await this._card({ card: st.cards[id] });
      G.s.quest.got[id] = true; this.rev++; G.dirty = true;
      const n = st.cores.filter((c) => G.s.quest.got[c]).length;
      this.g.hud.toast(`${ico('flask')} Ice core taken at ${PLACES[id].name}: <b>${n} of ${st.cores.length}</b>`, 4);
      if (n >= st.cores.length) await this._advance();
      else saveGame();
    } finally { this.busy = false; }
  }
}
