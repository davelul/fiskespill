// Menus: the harbour (market, shipyard, tackle shop, tavern, harbourmaster),
// the fishing journal, cargo list, title screen, pause/settings and the
// fade-to-black story cards.

import {
  G, boatStats, holdUsed, holdValue, salePrice, sellItems, demandMult, upgradeOffer, buyUpgrade, shipOffer, buyShip, tradeIn,
  repairCost, repair, hireOffer, hireOrTrain, dismissCrew, refreshContracts, deliverContract, journalProgress, zoneReward,
  saveGame, hasSave, wipeSave, exportSave, importSave, FISH, FISH_BY_ID, SHIPS, SHIP_BY_ID, UPGRADES, CREW_ROLES,
} from '../game/state.js';
import { UPGRADE_BY_ID } from '../data/upgrades.js';
import { MAX_CREW_LEVEL } from '../data/crew.js';
import { RARITY, ZONES, ZONE_COUNT } from '../data/zones.js';
import { fishThumb, shipThumb } from './thumbs.js';
import { h, root, rarClass } from './hud.js';
import { audio } from '../audio/audio.js';
import { fmtMoney, fmtWeight } from '../util.js';

const METHOD_ICON = { rod: '🎣', net: '🕸️', harpoon: '🔱' };
const WHEN_ICON = { day: '☀️', night: '🌙', dawn: '🌅', dusk: '🌇' };
const WEATHER_ICON = { clear: '🌤️', rain: '🌧️', storm: '⛈️', fog: '🌫️', snow: '❄️', cloudy: '☁️' };
const pct = (v) => Math.round(v * 100) + '%';

// One-line summary of what a tier of an upgrade track does.
function tierStats(id, t) {
  switch (id) {
    case 'rod': return `Power ${t.power} · Cast ${t.cast}m`;
    case 'line': return `Holds fish up to ${t.kg} kg`;
    case 'lure': return `Rare luck +${pct(t.luck)} · Bites ×${t.bite}`;
    case 'harpoon': return t.power ? `Power ${t.power} · Range ${t.range}m · Reload ${t.reload}s` : 'Not fitted';
    case 'net': return t.cap ? `Holds ${t.cap} fish · Fill ×${t.rate}` : 'Not fitted';
    case 'armor': return t.hp ? `Hull ×${t.hp} · Blocks ${pct(t.guard)} of impacts` : 'No plating';
    case 'keel': return t.wave ? `Wave rating ×${t.wave}` : 'Nothing fitted';
    case 'engine': return `Speed ×${t.speed}`;
    case 'hold': return `Capacity ×${t.cap}`;
    case 'lights': return t.glow ? `Lights ${t.glow}m · Night bites ×${t.night}` : 'Dark';
    case 'sonar': return t.range ? `Range ${t.range}m` : 'Not fitted';
  }
  return '';
}

export class Panels {
  constructor(game) {
    this.g = game;
    this.layer = h('div', { id: 'panels' });
    root().append(this.layer);
    this.fadeEl = h('div', { id: 'fade', class: 'hidden' });
    root().append(this.fadeEl);
    this.tab = 'market';
    this.harbor = null; this.journal = null; this.pause = null; this.titleEl = null; this.cargo = null;
    this.jzone = 1;
  }

  get open() { return !!(this.harbor || this.journal || this.pause || this.titleEl || this.cargo || this.fading); }
  get modal() { return !!(this.journal || this.pause || this.titleEl || this.cargo || this.fading); }

  // Esc handling. Returns true if something was closed.
  back() {
    if (this.fading || this.titleEl) return true;
    if (this.pause) { this.closePause(); return true; }
    if (this.journal) { this.closeJournal(); return true; }
    if (this.cargo) { this.closeCargo(); return true; }
    return false;
  }

  _btn(label, onclick, cls = '', off = false) {
    return h('button', { class: `btn click ${cls} ${off ? 'off' : ''}`, onclick: (e) => { e.stopPropagation(); if (off) { audio.play('error'); return; } onclick(e); }, onmouseenter: () => audio.play('hover', { volume: 0.4 }) }, label);
  }

  // ===========================================================================
  // Title
  // ===========================================================================
  showTitle() {
    const g = this.g, save = hasSave();
    const menu = h('div', { class: 'menu' });
    if (save) menu.append(this._btn('Continue', () => { this.hideTitle(); g.start(false); }, 'gold'));
    menu.append(this._btn(save ? 'New Game' : 'Set Sail', () => {
      if (save && !this._confirmNew) { this._confirmNew = true; menu.lastChild.previousSibling.textContent = 'Erase the old save? Click again'; return; }
      this.hideTitle(); g.start(true);
    }, save ? '' : 'gold'));
    menu.append(h('div', { class: 'keys', html: '<kbd>W A S D</kbd> steer &nbsp; <kbd>SPACE</kbd> fish &nbsp; <kbd>F</kbd> walk the deck &nbsp; <kbd>E</kbd> dock<br><kbd>2</kbd> harpoon &nbsp; <kbd>N</kbd> net &nbsp; <kbd>J</kbd> journal &nbsp; <kbd>TAB</kbd> hold &nbsp; <kbd>ESC</kbd> menu &nbsp; mouse wheel zoom' }));
    this.titleEl = h('div', { id: 'title', class: 'click' },
      h('h1', {}, 'SALTWHISTLE'),
      h('div', { class: 'tagline' }, 'A deep sea fishing adventure'),
      menu,
      // which build is running, and how finely it is drawn: handy when a
      // browser keeps showing an old copy
      h('div', { class: 'build' }, `build ${document.querySelector('meta[name=build]')?.content || 'dev'} · ${g.gfx.w}×${g.gfx.h}`));
    this.layer.append(this.titleEl);
  }
  hideTitle() { this.titleEl?.remove(); this.titleEl = null; this._confirmNew = false; audio.play('click'); }

  // ===========================================================================
  // Fade cards (sinking, sleeping)
  // ===========================================================================
  fade(html, hold, mid, done) {
    this.fading = true;
    this.fadeEl.innerHTML = '';
    this.fadeEl.append(h('div', { class: 'msg', html }));
    this.fadeEl.classList.remove('hidden');
    requestAnimationFrame(() => this.fadeEl.classList.add('on'));
    setTimeout(() => {
      mid?.();
      setTimeout(() => {
        this.fadeEl.classList.remove('on');
        setTimeout(() => { this.fadeEl.classList.add('hidden'); this.fading = false; done?.(); }, 650);
      }, hold * 1000);
    }, 700);
  }

  // ===========================================================================
  // Harbour
  // ===========================================================================
  openHarbor(tab) {
    if (this.harbor) return;
    if (tab) this.tab = tab;
    refreshContracts();
    this.harbor = h('div', { id: 'harbor', class: 'frame click' });
    this.layer.append(this.harbor);
    this.renderHarbor();
    audio.play('open');
  }
  closeHarbor() { this.harbor?.remove(); this.harbor = null; }

  _affordable(ids) { return ids.some((id) => { const o = upgradeOffer(id); return !o.maxed && !o.needShip && o.afford; }); }

  renderHarbor(keepScroll = false) {
    if (!this.harbor) return;
    const s = G.s, el = this.harbor, g = this.g;
    const scroll = keepScroll ? el.querySelector('.body')?.scrollTop ?? 0 : 0;
    el.innerHTML = '';
    const TABS = [
      ['market', '🐟 Fish Market', s.hold.length > 0],
      ['shipyard', '⚓ Shipyard', s.hp < 0.999 || this._affordable(['armor', 'keel', 'engine', 'hold', 'lights', 'sonar']) || SHIPS.some((sh) => { const o = shipOffer(sh); return !o.owned && !o.lower && o.afford; })],
      ['tackle', '🎣 Tackle Shop', this._affordable(['rod', 'line', 'lure', 'harpoon', 'net'])],
      ['tavern', '🍺 Rusty Anchor', CREW_ROLES.some((r) => { const o = hireOffer(r.id); return !o.maxed && !o.locked && !o.full && o.afford; })],
      ['office', '📜 Harbourmaster', s.contracts.some((c) => s.hold.some((it) => it.id === c.id)) || this._claimable().length > 0],
    ];
    el.append(h('div', { class: 'head' }, h('h2', {}, 'Saltwhistle Harbour'), h('span', { class: 'money', style: { fontSize: '22px' } }, fmtMoney(s.money))));
    el.append(h('div', { class: 'tabs' }, TABS.map(([id, label, dot]) => h('div', { class: 'tab click' + (this.tab === id ? ' on' : ''), onclick: () => { this.tab = id; audio.play('click'); this.renderHarbor(); } }, label, dot && this.tab !== id ? h('i', { class: 'dot' }) : null))));
    const body = h('div', { class: 'body' });
    el.append(body);
    this['_' + this.tab](body);
    const st = boatStats();
    el.append(h('div', { class: 'foot' },
      this._btn('📖 Journal', () => this.openJournal()),
      h('span', { style: { color: 'var(--dim)', fontSize: '14px' } }, `Day ${s.day} · Hold ${Math.ceil(holdUsed())}/${st.holdCap} · Hull ${pct(s.hp)}`),
      h('span', { class: 'sp' }),
      this._btn('Set sail ⛵', () => g.setSail(), 'gold')));
    body.scrollTop = scroll;
  }
  _refresh() { this.g.hud.lastMoney = -1; this.renderHarbor(true); saveGame(); }

  // ---- Fish market ---------------------------------------------------------------
  _groups() {
    const groups = new Map();
    for (const it of G.s.hold) { const gr = groups.get(it.id) ?? { sp: FISH_BY_ID[it.id], items: [], kg: 0, val: 0 }; gr.items.push(it); gr.kg += it.kg; gr.val += salePrice(it); groups.set(it.id, gr); }
    return [...groups.values()].sort((a, b) => b.sp.rarity - a.sp.rarity || b.val - a.val);
  }
  _sell(items) {
    const n = items.length, total = sellItems(items);
    audio.play('sell');
    for (let i = 0; i < Math.min(6, 1 + Math.floor(Math.log10(total + 1) * 1.5)); i++) audio.play('coin', { delay: 0.08 + i * 0.07, pitch: 1 + i * 0.05 });
    this.g.hud.toast(`Sold ${n} fish for <span class="money">${fmtMoney(total)}</span>`);
    this._refresh();
  }
  _market(body) {
    const s = G.s, groups = this._groups();
    const wanted = new Set(s.contracts.map((c) => c.id));
    const hot = Object.keys(s.journal).filter((id) => demandMult(id) > 1);
    if (hot.length) body.append(h('div', { class: 'note' }, 'In demand today: ', hot.map((id, i) => [i ? ', ' : '', h('b', { class: rarClass(FISH_BY_ID[id].rarity) }, FISH_BY_ID[id].name), ` ×${demandMult(id)}`])));
    if (!groups.length) {
      body.append(h('div', { class: 'note', style: { textAlign: 'center', marginTop: '60px', fontSize: '18px' } }, 'Your hold is empty.', h('br'), 'The fishmongers look at you expectantly.'));
      return;
    }
    const total = groups.reduce((a, gr) => a + gr.val, 0);
    const keep = groups.filter((gr) => wanted.has(gr.sp.id));
    body.append(h('div', { style: { display: 'flex', gap: '10px', marginBottom: '10px', alignItems: 'center' } },
      this._btn(`Sell everything · ${fmtMoney(total)}`, () => this._sell(G.s.hold.slice()), 'gold'),
      keep.length ? this._btn(`Sell all but contract fish · ${fmtMoney(total - keep.reduce((a, gr) => a + gr.val, 0))}`, () => this._sell(G.s.hold.filter((it) => !wanted.has(it.id)))) : null));
    for (const gr of groups) {
      const dm = demandMult(gr.sp.id);
      body.append(h('div', { class: 'fishrow' },
        h('img', { class: 'px', src: fishThumb(gr.sp.id) }),
        h('span', { class: 'n' }, h('b', { class: rarClass(gr.sp.rarity) }, `${gr.items.length > 1 ? gr.items.length + '× ' : ''}${gr.sp.name}`), dm > 1 ? h('span', { class: 'hot' }, ` HOT ×${dm}`) : null, wanted.has(gr.sp.id) ? h('span', { class: 'hot', style: { color: '#7dffea' } }, ' 📜 CONTRACT') : null),
        h('span', { class: 'w' }, fmtWeight(gr.kg)),
        h('span', { class: 'v money' }, fmtMoney(gr.val)),
        this._btn('Sell', () => this._sell(gr.items), 'small')));
    }
  }

  // ---- Upgrade rows ----------------------------------------------------------------
  _upgradeRow(id) {
    const o = upgradeOffer(id), tr = o.track, lvl = G.s.up[id];
    const pips = h('span', { class: 'pips' }, tr.tiers.slice(1).map((_, i) => h('i', { class: i < lvl ? 'on' : '' })));
    const mid = h('div', { class: 'mid' },
      h('div', { class: 'lv' }, tr.name.toUpperCase(), pips),
      h('div', { class: 't' }, o.cur.name),
      h('div', { class: 'd' }, tierStats(id, o.cur)));
    const right = h('div', { class: 'right' });
    if (o.maxed) right.append(h('div', { class: 'lv' }, 'FULLY UPGRADED'));
    else {
      mid.append(h('div', { class: 'next' }, `▲ ${o.next.name} — ${tierStats(id, o.next)}`), h('div', { class: 'd' }, o.next.desc));
      if (o.needShip) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.next.price)), h('div', { class: 'req' }, `Needs ${o.needShip.name}`));
      else right.append(this._btn(fmtMoney(o.next.price), () => {
        if (buyUpgrade(id)) { audio.play('buy'); audio.play('equip', { delay: 0.25 }); this.g.onBoatChanged(); this.g.hud.toast(`Fitted: <b>${o.next.name}</b>`); this._refresh(); }
      }, 'gold', !o.afford));
    }
    return h('div', { class: 'item', title: tr.blurb }, h('div', { class: 'ico' }, tr.icon), mid, right);
  }

  _tackle(body) {
    body.append(h('div', { class: 'note' }, '"If it swims, we sell something to catch it." Every piece of gear shows up on your boat.'));
    for (const id of ['rod', 'line', 'lure', 'net', 'harpoon']) body.append(this._upgradeRow(id));
  }

  _shipyard(body) {
    const s = G.s, st = boatStats(), cur = st.ship;
    // repair
    const cost = repairCost();
    body.append(h('div', { class: 'sec' }, 'DRY DOCK'));
    body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, '🔨'),
      h('div', { class: 'mid' }, h('div', { class: 't' }, `Hull ${Math.ceil(s.hp * st.hpMax)} / ${st.hpMax}`), h('div', { class: 'd' }, s.hp >= 0.999 ? 'Shipshape. Not a scratch on her.' : 'Patch the planks before you head out again.')),
      h('div', { class: 'right' }, s.hp >= 0.999 ? h('div', { class: 'lv' }, 'NO REPAIRS NEEDED') : this._btn(`Repair · ${fmtMoney(Math.min(cost, s.money))}`, () => { repair(); audio.play('repair'); this._refresh(); }, 'gold'))));
    body.append(h('div', { class: 'sec' }, 'FITTINGS'));
    for (const id of ['armor', 'keel', 'engine', 'hold', 'lights', 'sonar']) body.append(this._upgradeRow(id));
    body.append(h('div', { class: 'sec' }, 'SHIPS'));
    body.append(h('div', { class: 'note' }, `All your fittings move over to the new hull. Trade-in for the ${cur.name}: `, h('span', { class: 'money' }, fmtMoney(tradeIn(cur))), '.'));
    for (const ship of SHIPS) {
      const o = shipOffer(ship);
      const locked = ship.tier > cur.tier + 2;
      const card = h('div', { class: 'shipcard' + (o.owned ? ' cur' : '') + (locked ? ' locked' : '') },
        h('img', { class: 'px', src: shipThumb(ship.id, o.owned ? s.up : {}) }),
        h('div', { class: 'mid', style: { flex: 1 } },
          h('div', { class: 'lv', style: { fontFamily: 'Silk', fontSize: '11px', color: 'var(--gold)' } }, `CLASS ${ship.tier}${o.owned ? ' · YOUR SHIP' : ''}`),
          h('div', { class: 't', style: { fontSize: '19px' } }, locked ? '???' : ship.name),
          h('div', { class: 'd', style: { color: 'var(--dim)', fontSize: '14px' } }, locked ? 'The shipwright only shows this one to serious captains.' : ship.desc),
          locked ? null : h('div', { class: 'specs' },
            h('span', {}, 'Hull ', h('b', {}, ship.hp)), h('span', {}, 'Waves ', h('b', {}, ship.wave.toFixed(2) + 'm')), h('span', {}, 'Speed ', h('b', {}, ship.speed.toFixed(1))),
            h('span', {}, 'Hold ', h('b', {}, ship.hold)), h('span', {}, 'Crew ', h('b', {}, ship.crew)), h('span', {}, 'Length ', h('b', {}, ship.L + 'm')))),
        h('div', { class: 'right', style: { textAlign: 'right', minWidth: '130px' } },
          o.owned ? h('div', { class: 'lv', style: { fontFamily: 'Silk', fontSize: '11px', color: 'var(--gold)' } }, 'OWNED') : o.lower ? h('div', { style: { color: 'var(--dim)', fontSize: '13px' } }, 'Outgrown') :
            this._btn(fmtMoney(o.cost), () => {
              if (buyShip(ship.id)) { audio.play('buy'); audio.play('levelup', { delay: 0.3 }); audio.play('horn', { delay: 0.9, volume: 0.6 }); this.g.onBoatChanged(true); this.g.hud.showBanner('NEW SHIP', ship.name, ship.desc, 4); this._refresh(); }
            }, 'gold', !o.afford)));
      body.append(card);
    }
  }

  // ---- Tavern -------------------------------------------------------------------------
  _tavern(body) {
    const s = G.s, slots = SHIP_BY_ID[s.ship].crew;
    body.append(h('div', { class: 'sec' }, `CREW ${s.crew.length}/${slots}`));
    if (!slots) body.append(h('div', { class: 'note' }, 'There is barely room for you in that dinghy. Buy a bigger boat and the sailors here will talk business.'));
    for (const r of CREW_ROLES) {
      const o = hireOffer(r.id), have = o.have;
      const mid = h('div', { class: 'mid' },
        h('div', { class: 'lv' }, r.name.toUpperCase(), have ? h('span', { class: 'pips' }, Array.from({ length: MAX_CREW_LEVEL }, (_, i) => h('i', { class: i < have.lvl ? 'on' : '' }))) : null),
        h('div', { class: 't' }, have ? have.name : `Hire a ${r.name}`),
        h('div', { class: 'd' }, r.desc),
        h('div', { class: 'next' }, have ? r.perk(have.lvl) + (o.maxed ? '' : `  ▲ ${r.perk(have.lvl + 1)}`) : r.perk(1)));
      const right = h('div', { class: 'right' });
      if (o.maxed) right.append(h('div', { class: 'lv' }, 'MASTER'));
      else if (o.locked) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.cost)), h('div', { class: 'req' }, `Needs ${SHIPS[r.ship - 1].name}`));
      else if (!have && o.full) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.cost)), h('div', { class: 'req' }, 'No free bunk'));
      else right.append(this._btn(`${have ? 'Train' : 'Hire'} · ${fmtMoney(o.cost)}`, () => {
        if (hireOrTrain(r.id)) { audio.play('buy'); audio.play(have ? 'levelup' : 'quest', { delay: 0.2 }); this.g.onBoatChanged(); const m = G.s.crew.find((c) => c.role === r.id); this.g.hud.toast(have ? `${m.name} is now a level ${m.lvl} ${r.name}` : `<b>${m.name}</b> joined your crew as ${r.name}!`); this._refresh(); }
      }, 'gold', !o.afford));
      if (have) right.append(h('div', { style: { marginTop: '4px' } }, this._btn('Dismiss', (e) => {
        if (e.target.dataset.sure) { dismissCrew(r.id); this.g.onBoatChanged(); this._refresh(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sure?'; }
      }, 'small red')));
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, r.icon), mid, right));
    }
    body.append(h('div', { class: 'sec' }, 'A BED AND A PINT'));
    const hour = s.time;
    body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, '🛏️'),
      h('div', { class: 'mid' }, h('div', { class: 't' }, 'Rest upstairs'), h('div', { class: 'd' }, 'Some fish only bite at dawn, at dusk or in the dead of night. Sleep until the hour suits you. A new day brings new hotspots and market prices.')),
      h('div', { class: 'right', style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        this._btn('Until dawn 05:30', () => this.g.rest(5.5), 'small', Math.abs(hour - 5.5) < 0.5),
        this._btn('Until noon 12:00', () => this.g.rest(12), 'small', Math.abs(hour - 12) < 0.5),
        this._btn('Until dusk 18:30', () => this.g.rest(18.5), 'small', Math.abs(hour - 18.5) < 0.5),
        this._btn('Until night 22:00', () => this.g.rest(22), 'small', Math.abs(hour - 22) < 0.5))));
    // rumours
    const maxZone = Math.max(...Object.keys(s.zones).map(Number));
    const price = Math.round(ZONES[maxZone].value * 2.5 / 5) * 5;
    const rumour = h('div', { class: 'd', style: { color: '#bfe0ff', marginTop: '4px' } }, this._rumour ?? '');
    body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, '🍻'),
      h('div', { class: 'mid' }, h('div', { class: 't' }, 'Buy a round'), h('div', { class: 'd' }, 'Old sailors talk when their mugs are full. Sometimes they even tell the truth.'), rumour),
      h('div', { class: 'right' }, this._btn(fmtMoney(price), () => {
        s.money -= price; audio.play('buy'); this._rumour = this._makeRumour(maxZone); this._refresh();
      }, 'gold', s.money < price))));
  }
  _makeRumour(maxZone) {
    const unk = FISH.filter((f) => f.zone <= maxZone && !G.s.journal[f.id]);
    if (!unk.length) return '"You have caught everything I ever heard of, captain. Sail further out."';
    // favour the awkward ones: conditional and rare
    unk.sort((a, b) => (b.when || b.weather ? 1 : 0) + b.rarity * 0.3 - ((a.when || a.weather ? 1 : 0) + a.rarity * 0.3) + (Math.random() - 0.5) * 2.5);
    const f = unk[0];
    const how = { rod: 'on a rod', net: 'in the nets', harpoon: 'with a harpoon' }[f.method];
    const cond = [f.when ? { day: 'in broad daylight', night: 'in the dead of night', dawn: 'at first light', dusk: 'as the sun goes down' }[f.when] : null,
      f.weather ? { clear: 'when the sky is clear', rain: 'when it rains', storm: 'in a proper storm', fog: 'when the fog rolls in', snow: 'when it snows' }[f.weather] : null].filter(Boolean).join(', ');
    G.s.seen[f.id] = true;
    return `"The ${f.name}… ${RARITY[f.rarity].name.toLowerCase()}, that one. Out in ${ZONES[f.zone].name}, taken ${how}${cond ? ' — but only ' + cond : ''}."`;
  }

  // ---- Harbourmaster ----------------------------------------------------------------------
  _claimable() {
    const out = [];
    for (let z = 1; z <= ZONE_COUNT; z++) { if (!G.s.zones[z] || G.s.flags['zr' + z]) continue; const p = journalProgress(z); if (p.have >= p.total) out.push(z); }
    return out;
  }
  _office(body) {
    const s = G.s;
    body.append(h('div', { class: 'sec' }, 'STANDING ORDERS'));
    body.append(h('div', { class: 'note' }, 'The harbourmaster pays well above market for fish the town has asked for. Deliveries come straight out of your hold.'));
    s.contracts.forEach((c, i) => {
      const sp = FISH_BY_ID[c.id], inHold = s.hold.filter((it) => it.id === c.id).length;
      body.append(h('div', { class: 'item' },
        h('img', { class: 'px', src: fishThumb(sp.id), style: { width: '80px', height: '54px' } }),
        h('div', { class: 'mid' },
          h('div', { class: 't' }, `${c.need}× `, h('span', { class: rarClass(sp.rarity) }, G.s.journal[sp.id] || G.s.seen[sp.id] ? sp.name : sp.name)),
          h('div', { class: 'd' }, `${ZONES[sp.zone].name} · ${METHOD_ICON[sp.method]} ${sp.method}${sp.when ? ' · ' + WHEN_ICON[sp.when] + ' ' + sp.when : ''}${sp.weather ? ' · ' + WEATHER_ICON[sp.weather] + ' ' + sp.weather : ''}`),
          h('div', { class: 'bar', style: { marginTop: '4px', maxWidth: '220px' } }, h('i', { style: { width: (c.have / c.need) * 100 + '%', background: 'var(--good)' } }), h('span', {}, `${c.have}/${c.need}${inHold ? ` (+${inHold} in hold)` : ''}`))),
        h('div', { class: 'right' }, h('div', { class: 'money' }, fmtMoney(c.reward)),
          this._btn('Deliver', () => {
            const r = deliverContract(i);
            if (r?.done) { audio.play('quest'); audio.play('coin', { delay: 0.3 }); this.g.hud.showBanner('ORDER COMPLETE', sp.name, `Reward: ${fmtMoney(r.reward)}`, 3); } else audio.play('click');
            this._refresh();
          }, 'small gold', !inHold))));
    });
    const canSwap = s.flags.swapDay !== s.day;
    body.append(h('div', { style: { textAlign: 'right', marginBottom: '6px' } }, this._btn(canSwap ? 'Ask for a different order (once a day)' : 'New orders tomorrow', () => { s.flags.swapDay = s.day; refreshContracts(true); audio.play('click'); this._refresh(); }, 'small', !canSwap)));

    body.append(h('div', { class: 'sec' }, 'SURVEY BOUNTIES'));
    body.append(h('div', { class: 'note' }, 'The Royal Ichthyological Society pays a bounty for a complete record of each stretch of sea.'));
    for (let z = 1; z <= ZONE_COUNT; z++) {
      const known = s.zones[z], p = journalProgress(z), done = p.have >= p.total, claimed = s.flags['zr' + z];
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, known ? '🗺️' : '❔'),
        h('div', { class: 'mid' }, h('div', { class: 't' }, known ? ZONES[z].name : 'Uncharted waters'), h('div', { class: 'd' }, known ? ZONES[z].tag : 'Sail further out to chart this sea.'),
          known ? h('div', { class: 'bar', style: { marginTop: '4px', maxWidth: '260px' } }, h('i', { style: { width: (p.have / p.total) * 100 + '%', background: done ? 'var(--gold)' : '#4fb4ff' } }), h('span', {}, `${p.have}/${p.total} species`)) : null),
        h('div', { class: 'right' }, h('div', { class: 'money', style: { opacity: known ? 1 : 0.4 } }, fmtMoney(zoneReward(z))),
          claimed ? h('div', { class: 'lv' }, 'CLAIMED') : known ? this._btn('Claim', () => { s.flags['zr' + z] = true; s.money += zoneReward(z); s.stats.earned += zoneReward(z); audio.play('levelup'); this.g.hud.showBanner('SURVEY COMPLETE', ZONES[z].name, `Bounty: ${fmtMoney(zoneReward(z))}`, 4); this._refresh(); }, 'small gold', !done) : null)));
    }
    const all = journalProgress(0), stt = s.stats, best = stt.bestCatch && FISH_BY_ID[stt.bestCatch.id];
    body.append(h('div', { class: 'sec' }, "CAPTAIN'S LOG"));
    const row = (a, b) => h('div', { class: 'fishrow' }, h('span', { class: 'n' }, a), h('b', {}, b));
    body.append(row('Species recorded', `${all.have} / ${all.total}`), row('Fish caught', stt.caught.toLocaleString()), row('Fish sold', stt.sold.toLocaleString()),
      row('Total earnings', fmtMoney(stt.earned)), row('Best catch', best ? `${best.name} (${fmtWeight(stt.bestCatch.kg)}, ${fmtMoney(stt.bestCatch.val)})` : '—'),
      row('Distance sailed', (stt.distance / 1000).toFixed(1) + ' km'), row('Trips', stt.trips), row('Lines snapped', stt.snapped), row('Monsters landed', stt.monsters), row('Times towed home', stt.sunk),
      row('Time at sea', `${Math.floor(stt.playTime / 3600)}h ${Math.floor((stt.playTime % 3600) / 60)}m`));
  }

  // ===========================================================================
  // Journal
  // ===========================================================================
  openJournal() {
    if (this.journal) return;
    const maxZone = Math.max(...Object.keys(G.s.zones).map(Number));
    if (!G.s.zones[this.jzone]) this.jzone = maxZone;
    this.shadeJ = h('div', { id: 'shade', class: 'click', onclick: () => this.closeJournal() });
    this.journal = h('div', { id: 'journal', class: 'frame click' });
    this.layer.append(this.shadeJ, this.journal);
    this._renderJournal();
    audio.play('open');
  }
  closeJournal() { this.journal?.remove(); this.shadeJ?.remove(); this.journal = null; audio.play('close'); }
  _renderJournal() {
    const el = this.journal, s = G.s, all = journalProgress(0);
    el.innerHTML = '';
    el.append(h('div', { class: 'head', style: { display: 'flex', alignItems: 'center', padding: '10px 14px', gap: '12px', background: 'var(--panel2)' } },
      h('h2', { style: { flex: 1, fontSize: '22px' } }, '📖 Fishing Journal'), h('span', { style: { color: 'var(--gold)' } }, `${all.have} / ${all.total} species`), this._btn('✕', () => this.closeJournal(), 'small')));
    el.append(h('div', { class: 'tabs' }, Array.from({ length: ZONE_COUNT }, (_, i) => {
      const z = i + 1, known = s.zones[z], p = journalProgress(z);
      return h('div', { class: 'tab click' + (this.jzone === z ? ' on' : ''), style: { fontSize: '14px', opacity: known ? 1 : 0.45 }, onclick: () => { if (!known) { audio.play('error'); return; } this.jzone = z; audio.play('click'); this._renderJournal(); } }, known ? `${ZONES[z].name} ${p.have}/${p.total}` : '???');
    })));
    const body = h('div', { class: 'body' }), grid = h('div', { class: 'jgrid' });
    const detail = h('div', { id: 'jdetail' }, h('span', { style: { color: 'var(--dim)' } }, ZONES[this.jzone].tag + ' Hover a fish for details.'));
    const hints = G.s.crew.some((c) => c.role === 'scientist');
    const list = FISH.filter((f) => f.zone === this.jzone).sort((a, b) => a.rarity - b.rarity || (a.method > b.method ? -1 : a.method < b.method ? 1 : 0));
    for (const f of list) {
      const j = s.journal[f.id], seen = s.seen[f.id];
      const cond = (f.when ? WHEN_ICON[f.when] : '') + (f.weather ? WEATHER_ICON[f.weather] : '');
      const cell = h('div', { class: 'jcell click' + (j ? '' : seen ? ' seen' : ' unk'), style: j ? { boxShadow: `inset 0 -3px 0 ${RARITY[f.rarity].color}` } : {} },
        h('span', { class: 'meth' }, METHOD_ICON[f.method]),
        j || seen || hints ? h('span', { class: 'cond' }, cond) : null,
        h('img', { class: 'px', src: fishThumb(f.id), loading: 'lazy' }),
        h('div', { class: 'nm ' + rarClass(f.rarity) }, j || seen ? f.name : '???'),
        h('div', { class: 'sub' }, j ? `×${j.n} · best ${fmtWeight(j.maxKg)}` : RARITY[f.rarity].name));
      cell.addEventListener('mouseenter', () => {
        detail.innerHTML = '';
        const conds = [`${METHOD_ICON[f.method]} ${{ rod: 'Rod', net: 'Net', harpoon: 'Harpoon' }[f.method]}`, f.when ? `${WHEN_ICON[f.when]} ${f.when} only` : null, f.weather ? `${WEATHER_ICON[f.weather]} ${f.weather} only` : null, f.hostile ? '⚠ attacks boats' : null].filter(Boolean).join(' · ');
        if (j) detail.append(h('div', {}, h('b', { class: rarClass(f.rarity) }, f.name), ` · ${RARITY[f.rarity].name} · ${conds} · ${fmtWeight(f.kg[0])}–${fmtWeight(f.kg[1])}`),
          h('div', { style: { color: 'var(--dim)' } }, f.desc), h('div', {}, `Caught ${j.n} · record ${fmtWeight(j.maxKg)} · first on day ${j.firstDay} · earned `, h('span', { class: 'money' }, fmtMoney(j.earned ?? 0))));
        else if (seen) detail.append(h('div', {}, h('b', { class: rarClass(f.rarity) }, f.name), ` · ${RARITY[f.rarity].name} · ${conds}`), h('div', { style: { color: 'var(--dim)' } }, 'You have heard of this one, or seen it get away. Not yet landed.'));
        else detail.append(h('div', {}, h('b', { class: rarClass(f.rarity) }, '???'), ` · ${RARITY[f.rarity].name} · ${METHOD_ICON[f.method]} ${f.method}${hints && cond ? ' · your naturalist suspects: ' + conds : ''}`), h('div', { style: { color: 'var(--dim)' } }, 'Not yet discovered.'));
      });
      grid.append(cell);
    }
    body.append(grid);
    el.append(body, detail);
  }

  // ===========================================================================
  // Cargo (TAB at sea)
  // ===========================================================================
  toggleCargo() { if (this.cargo) this.closeCargo(); else this.openCargo(); }
  openCargo() {
    if (this.cargo || this.harbor) return;
    const st = boatStats(), groups = this._groups();
    this.cargo = h('div', { id: 'haul', class: 'frame click', style: { width: '460px' }, onclick: () => this.closeCargo() },
      h('h3', {}, `Fish hold — ${Math.ceil(holdUsed())} / ${st.holdCap}`),
      groups.length ? h('div', { class: 'list', style: { maxHeight: '50vh' } }, groups.map((gr) => h('div', { class: 'li' }, h('img', { class: 'px', src: fishThumb(gr.sp.id) }), h('span', { class: rarClass(gr.sp.rarity) }, `${gr.items.length}× ${gr.sp.name}`), h('span', { style: { color: 'var(--dim)' } }, fmtWeight(gr.kg)), h('span', { class: 'money' }, fmtMoney(gr.val))))) : h('div', { class: 'note' }, 'Empty. Not even a sardine.'),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', marginTop: '6px' } }, h('span', {}, 'Worth at market'), h('b', { class: 'money' }, fmtMoney(groups.reduce((a, gr) => a + gr.val, 0)))),
      h('div', { style: { fontSize: '13px', color: 'var(--dim)', textAlign: 'center', marginTop: '6px' } }, 'TAB / click to close'));
    this.layer.append(this.cargo);
    audio.play('open');
  }
  closeCargo() { this.cargo?.remove(); this.cargo = null; }

  // ===========================================================================
  // Pause / settings
  // ===========================================================================
  togglePause() { if (this.pause) this.closePause(); else this.openPause(); }
  openPause() {
    if (this.pause) return;
    const s = G.s, g = this.g, set = s.settings;
    const slider = (label, key) => h('div', { class: 'rowx' }, h('label', {}, label), h('input', { type: 'range', min: 0, max: 100, value: Math.round(set[key] * 100), class: 'click', oninput: (e) => { set[key] = e.target.value / 100; g.applySettings(); } }));
    const scaleBtns = h('div', { style: { display: 'flex', gap: '4px', flex: 1 } });
    const drawScale = () => { scaleBtns.innerHTML = ''; for (const v of [0, 1.5, 2, 3, 4]) scaleBtns.append(this._btn(v ? v + '×' : 'Max', () => { set.scale = v; g.applySettings(); drawScale(); }, 'small' + ((set.scale > 0 ? set.scale : 0) === v ? ' gold' : ''))); };
    drawScale();
    const shakeBtn = this._btn(set.shake ? 'On' : 'Off', () => { set.shake = set.shake ? 0 : 1; shakeBtn.textContent = set.shake ? 'On' : 'Off'; }, 'small');
    const ta = h('textarea', { class: 'click', placeholder: 'Paste a save code here and press Import…', spellcheck: 'false' });
    const msg = h('div', { style: { fontSize: '13px', color: 'var(--dim)', minHeight: '18px' } });
    this.shadeP = h('div', { id: 'shade', class: 'click' });
    this.pause = h('div', { id: 'pause', class: 'frame click' },
      h('h2', { style: { marginBottom: '10px' } }, g.coop.active ? 'Menu' : 'Paused'),
      slider('Master volume', 'master'), slider('Sound effects', 'sfx'), slider('Music', 'music'), slider('Ambience', 'ambience'),
      h('div', { class: 'rowx' }, h('label', {}, 'Pixel size'), scaleBtns),
      h('div', { class: 'rowx' }, h('label', {}, 'Screen shake'), shakeBtn),
      h('div', { class: 'sec' }, 'SAIL WITH FRIENDS'),
      this._coopBox(),
      h('div', { class: 'sec' }, 'SAVE GAME'),
      ta,
      h('div', { style: { display: 'flex', gap: '6px', margin: '6px 0' } },
        this._btn('Export', () => { saveGame(); ta.value = exportSave(); ta.select(); try { navigator.clipboard?.writeText(ta.value); } catch (e) { /* */ } msg.textContent = 'Save code copied. Keep it somewhere safe.'; }, 'small'),
        this._btn('Import', () => { try { if (importSave(ta.value)) { msg.textContent = 'Loaded!'; setTimeout(() => location.reload(), 300); } else msg.textContent = 'That code did not work.'; } catch (e) { msg.textContent = 'That code did not work.'; } }, 'small'),
        h('span', { style: { flex: 1 } }),
        this._btn('Erase save', (e) => { if (e.target.dataset.sure) { wipeSave(); location.reload(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Really erase everything?'; } }, 'small red')),
      msg,
      h('div', { style: { fontSize: '13px', color: 'var(--dim)', lineHeight: 1.7, margin: '6px 0 10px' }, html: '<kbd>WASD</kbd> steer / walk · <kbd>SPACE</kbd> cast, hook, reel · <kbd>F</kbd> leave / take the helm · <kbd>E</kbd> dock<br><kbd>2</kbd> harpoon · <kbd>N</kbd> net · <kbd>J</kbd> journal · <kbd>TAB</kbd> hold · <kbd>A</kbd>/<kbd>D</kbd> when a fish jerks sideways' }),
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } }, this._btn('Resume', () => this.closePause(), 'gold')));
    this.layer.append(this.shadeP, this.pause);
    audio.play('open');
  }
  // Co-op controls inside the pause menu: host a crew, or join one with a code.
  _coopBox() {
    const g = this.g, coop = g.coop, set = G.s.settings;
    const box = h('div', { id: 'coopbox' });
    const draw = (note = '', busy = false) => {
      box.innerHTML = '';
      const name = h('input', { type: 'text', maxlength: 16, value: set.name || '', placeholder: 'Skipper', class: 'click', spellcheck: 'false', oninput: (e) => { set.name = e.target.value.trim().slice(0, 16); } });
      if (coop.active) {
        const link = location.origin + location.pathname + '?join=' + coop.code;
        const names = ['You', ...[...coop.players.values()].map((p) => p.name)].join(', ');
        box.append(
          h('div', { class: 'rowx' }, h('label', {}, 'Crew code'), h('b', { class: 'code' }, coop.code),
            this._btn('Copy invite link', (e) => { try { navigator.clipboard?.writeText(link); e.target.textContent = 'Copied!'; } catch (err) { e.target.textContent = link; } }, 'small')),
          h('div', { class: 'rowx' }, h('label', {}, coop.isHost ? 'Aboard (you host)' : 'Aboard'), h('span', { style: { flex: 1 } }, names),
            this._btn('Leave crew', () => { coop.leave(); draw(); }, 'small red')));
      } else {
        const code = h('input', { type: 'text', maxlength: 5, placeholder: 'CODE', class: 'click code', spellcheck: 'false', value: g.joinCode || '', oninput: (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); } });
        const go = (fn) => { draw('Connecting…', true); fn().then(() => draw()).catch((e) => draw(e.message)); };
        box.append(
          h('div', { class: 'rowx' }, h('label', {}, 'Your name'), name),
          h('div', { class: 'rowx' },
            this._btn('Host a crew', () => go(() => g.hostCrew()), 'small gold', busy),
            h('span', { style: { flex: 1, textAlign: 'center', color: 'var(--dim)' } }, 'or'),
            code, this._btn('Join', () => go(() => g.joinCrew(code.value)), 'small', busy)));
      }
      box.append(h('div', { class: 'note' }, note || (coop.active
        ? 'Friends see your boat, your catches and the same weather. Everyone keeps their own hold and money.'
        : 'Up to 4 boats on the same sea. One of you hosts and shares the five-letter code.')));
    };
    coop.onChange = () => { if (box.isConnected) draw(); };
    draw();
    return box;
  }

  closePause() { this.pause?.remove(); this.shadeP?.remove(); this.pause = null; saveGame(); audio.play('close'); }
}
