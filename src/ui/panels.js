// Menus: the harbour (market, shipyard, tackle shop, tavern, harbourmaster),
// the fishing journal, cargo list, title screen, pause/settings and the
// fade-to-black story cards.

import {
  G, boatStats, holdUsed, basketUsed, BASKET_CAP, holdValue, salePrice, sellItems, demandMult, upgradeOffer, buyUpgrade, shipOffer, buyShip, tradeIn,
  repairCost, repair, hireOffer, hireOrTrain, dismissCrew, refreshContracts, deliverContract, journalProgress, zoneReward, mythicStatus,
  saveGame, hasSave, wipeSave, exportSave, importSave, FISH, FISH_BY_ID, SHIPS, SHIP_BY_ID, UPGRADES, CREW_ROLES,
  CARGO, addCargo, holdFree, tradeToday,
  SUSHI_TIERS, SUSHI_CHEFS, sushiState, sushiChefCost, sushiChefCount, sushiDailyRate, collectSushi, buySushiTier, hireSushiChef, stockSushiFish, eatSushiBento,
  aboard, atMarket,
} from '../game/state.js';
import { NPCS } from '../data/story.js';

// What Hattie pays for a load on Ironholm once the salt run is done (quest 27): more than Marlow asks for it.
const HATTIE_BUYS = { timber: 22, stone: 31 };
import { UPGRADE_BY_ID, HULL_TRACKS } from '../data/upgrades.js';
import { MAX_CREW_LEVEL } from '../data/crew.js';
import { RARITY, ZONES, ZONE_COUNT } from '../data/zones.js';
import { ANIMALS } from '../data/animals.js';
import { RELICS, relicSlots } from '../data/relics.js';
import { loadFishThumb, loadShipThumb } from './thumbs.js';
import { h, root, rarClass } from './hud.js';
import { icon, ico } from './icons.js';
import { audio } from '../audio/audio.js';
import { bus } from '../game/bus.js';
import { fmtMoney, fmtWeight, clamp } from '../util.js';

const METHOD_IC = { rod: 'rod', net: 'net', harpoon: 'harpoon' };
const WHEN_IC = { day: 'sun', night: 'moon', dawn: 'dawn', dusk: 'dusk' };
const WEATHER_IC = { clear: 'sun', rain: 'rain', storm: 'storm', fog: 'fog', snow: 'snow', cloudy: 'cloud' };
// "rod · dawn only · rain only", each with its icon, for the DOM helper
const condBits = (f, only = ' only') => [[METHOD_IC[f.method], f.method], f.when ? [WHEN_IC[f.when], f.when + only] : null, f.weather ? [WEATHER_IC[f.weather], f.weather + only] : null, f.hostile ? ['warn', 'attacks boats'] : null]
  .filter(Boolean).map(([ic, t], i) => [i ? ' · ' : '', icon(ic), ' ' + t]);
const pct = (v) => Math.round(v * 100) + '%';
const KEYS = [['W A S D', 'walk / row / steer'], ['SHIFT', 'sprint ashore'], ['E', 'talk, open doors, board, tie up'], ['SPACE', 'hold to reel · ease off on strong runs'], ['Q', 'cycle rod rig'], ['C', 'toss chum slick'], ['F', 'leave / take the helm'], ['2', 'harpoon'], ['N', 'net'], ['P', 'pots (Puffin Skiff and up)'], ['L', 'longline (Longliner and up)'], ['G', 'purse seine (Seiner and up)'], ['B', 'diving bell (Abyss Explorer)'],
  ['J', 'journal'], ['M', 'chart of the sea'], ['TAB', 'fish hold'], ['A / D', 'hold against the fish’s direction'], ['SPACE', 'tap on splashdown or when the rings meet to net your catch'], ['ENTER', 'chat with your crew'], ['ESC', 'menu'], ['WHEEL', 'zoom']];
const keyGrid = () => h('div', { class: 'keygrid' }, KEYS.map(([k, t]) => h('span', {}, h('kbd', {}, k), t)));

// One-line summary of what a tier of an upgrade track does.
function tierStats(id, t) {
  switch (id) {
    case 'rod': return `Power ${t.power} · Cast ${t.cast}m · Made for ${ZONES[clamp(Math.floor(t.power), 1, ZONE_COUNT)].name}`;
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

// Crisp before -> after stat pills for upgrades so every purchase feels tangible.
function tierDeltas(id, cur, next) {
  if (!next) return [];
  switch (id) {
    case 'rod': return [`Power ${cur.power} → ${next.power}`, `Cast +${next.cast - cur.cast}m`];
    case 'line': return [`Max ${cur.kg} → ${next.kg} kg`];
    case 'lure': return [`Luck +${pct(next.luck - cur.luck)}`, `Bites ×${cur.bite} → ×${next.bite}`];
    case 'harpoon': return cur.power ? [`Power ${cur.power} → ${next.power}`, `Range +${next.range - cur.range}m`] : [`Power ${next.power}`, `Range ${next.range}m`];
    case 'net': return cur.cap ? [`Cap ${cur.cap} → ${next.cap}`, `Rate ×${cur.rate} → ×${next.rate}`] : [`Cap ${next.cap} fish`];
    case 'armor': return [`Hull ×${cur.hp ?? 1} → ×${next.hp}`, `Guard ${pct(cur.guard ?? 0)} → ${pct(next.guard)}`];
    case 'keel': return [`Waves ×${cur.wave ?? 1} → ×${next.wave}`];
    case 'engine': return [`Speed ×${cur.speed} → ×${next.speed}`];
    case 'hold': return [`Hold ×${cur.cap} → ×${next.cap}`];
    case 'lights': return [`Glow ${cur.glow ?? 0} → ${next.glow}m`, `Night ×${cur.night ?? 1} → ×${next.night}`];
    case 'sonar': return [`Range ${cur.range ?? 0} → ${next.range}m`];
  }
  return [];
}

export class Panels {
  constructor(game) {
    this.g = game;
    this.layer = h('div', { id: 'panels' });
    root().append(this.layer);
    this.fadeEl = h('div', { id: 'fade', class: 'hidden' });
    root().append(this.fadeEl);
    this.tab = 'market';
    this.yardTab = 'fittings';
    this.harbor = null; this.journal = null; this.pause = null; this.titleEl = null; this.cargo = null;
    this.jzone = 1;
  }

  get open() { return !!(this.harbor || this.journal || this.pause || this.titleEl || this.cargo || this.fading || this.mapEl); }
  get modal() { return !!(this.journal || this.pause || this.titleEl || this.cargo || this.fading || this.mapEl); }

  // Esc handling. Returns true if something was closed.
  back() {
    if (this.fading || this.titleEl) return true;
    if (this.pause) { this.closePause(); return true; }
    if (this.mapEl) { this.g.worldmap.close(); return true; }
    if (this.journal) { this.closeJournal(); return true; }
    if (this.cargo) { this.closeCargo(); return true; }
    if (this.harbor) { this.closeHarbor(); audio.play('close'); return true; }
    return false;
  }

  _btn(label, onclick, cls = '', off = false) {
    return h('button', { class: `btn click ${cls} ${off ? 'off' : ''}`, onclick: (e) => { e.stopPropagation(); if (off) { audio.play('error'); return; } onclick(e); }, onmouseenter: () => audio.play('hover', { volume: 0.4 }) }, label);
  }

  // ===========================================================================
  // Title
  // ===========================================================================
  // The start menu: the painting of the harbour at night, the name over the sky,
  // and the menu on the dark water to the right.
  showTitle() {
    const g = this.g, save = hasSave(), s = G.s;
    const sub = h('div', { class: 'sub frame hidden' });
    const openSub = (name, build) => {
      if (this._sub === name) { closeSub(); return; }
      this._sub = name; sub.innerHTML = ''; sub.classList.remove('hidden');
      sub.append(h('div', { class: 'head' }, h('h2', {}, name), this._btn(icon('close'), closeSub, 'small')), ...build());
      audio.play('open');
    };
    const closeSub = () => { if (!this._sub) return; this._sub = null; sub.classList.add('hidden'); audio.play('close'); };
    const item = (ic, label, note, fn, cls = '') => {
      const b = this._btn([icon(ic), h('span', { class: 'lab' }, h('b', {}, label), note ? h('small', {}, note) : null)], fn, cls);
      b.addEventListener('mouseenter', () => focus(items.indexOf(b)));
      return b;
    };
    const begin = (isNew) => {
      removeEventListener('keydown', onKey, true);
      if (isNew) { this.hideTitle(); g.start(true); return; }
      this._loadingCard();
      g.boot(() => this.hideTitle(true), (text) => { if (this._loadEl) this._loadEl.querySelector('.ls').textContent = text; });
    };
    const items = [];
    if (save) {
      const ship = SHIP_BY_ID[s.ship]?.name;
      items.push(item('anchor', 'Continue', `Day ${s.day} · ${fmtMoney(s.money)}${s.boat && ship ? ' · ' + ship : ''}`, () => begin(false), 'gold'));
    }
    const fresh = item('star', 'New Game', save ? 'Start over from the quay' : 'Step ashore in Saltwhistle', () => {
      if (save && !this._confirmNew) { this._confirmNew = true; fresh.classList.add('red'); fresh.querySelector('b').textContent = 'Erase the old save?'; fresh.querySelector('small').textContent = 'Press again to start over'; audio.play('error', { volume: 0.4 }); return; }
      begin(true);
    }, save ? '' : 'gold');
    items.push(fresh);
    items.push(item('gear', 'Settings', 'Sound and picture', () => openSub('Settings', () => this._settingsRows())));
    items.push(item('book', 'Controls', 'Keys and mouse', () => openSub('Controls', () => [keyGrid()])));
    // arrow keys and Enter work as well as the mouse
    let at = 0;
    const focus = (i) => { at = (i + items.length) % items.length; items.forEach((b, n) => b.classList.toggle('at', n === at)); };
    const onKey = (e) => {
      if (!this.titleEl) { removeEventListener('keydown', onKey, true); return; }
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') { focus(at + 1); audio.play('hover', { volume: 0.5 }); }
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') { focus(at - 1); audio.play('hover', { volume: 0.5 }); }
      else if (e.code === 'Enter' || e.code === 'Space') items[at].click();
      else if (e.code === 'Escape') closeSub();
      else return;
      e.preventDefault(); e.stopPropagation();          // the game must not see the key that started it
    };
    addEventListener('keydown', onKey, true);
    this._sub = null;
    this.titleEl = h('div', { id: 'title', class: 'click' },
      h('div', { class: 'art' }, h('i', { class: 'lamp' }), h('i', { class: 'lantern' })),
      h('div', { class: 'veil' }),
      h('div', { class: 'brand' }, h('h1', {}, 'Saltwhistle'), h('div', { class: 'tagline' }, 'A deep sea fishing adventure')),
      sub,
      h('div', { class: 'menu' }, items),
      // which build is running, and how finely it is drawn: handy when a
      // browser keeps showing an old copy
      h('div', { class: 'build' }, `build ${document.querySelector('meta[name=build]')?.content || 'dev'} · ${g.gfx.w}×${g.gfx.h}`));
    this.layer.append(this.titleEl);
    focus(0);
  }
  hideTitle(silent = false) {
    const el = this.titleEl;
    if (!el) return;
    this.titleEl = null; this._confirmNew = false; this._sub = null; this._loadEl = null;
    el.classList.add('out');                      // let it fade while the game comes up behind it
    setTimeout(() => el.remove(), 600);
    if (!silent) audio.play('click');
  }
  // Continue: the menu gives way to a loading bar on the painting, which stays up until the sea runs smoothly.
  _loadingCard() {
    const el = this.titleEl;
    if (!el) return;
    audio.play('click');
    el.classList.add('loading');
    this._loadEl = h('div', { class: 'loadbox' },
      h('div', { class: 'lt' }, 'Loading...'),
      h('div', { class: 'bar' }, h('i')),
      h('div', { class: 'ls' }, 'Opening the log book'));
    el.append(this._loadEl);
  }

  // ===========================================================================
  // Fade cards (sinking, sleeping)
  // ===========================================================================
  fade(html, hold, mid, done) {
    const seq = (this._fadeSeq = (this._fadeSeq ?? 0) + 1);
    if (this._fadeTimers) { for (const id of this._fadeTimers) clearTimeout(id); }
    this._fadeTimers = [];
    this.fading = true;
    this.fadeEl.innerHTML = '';
    this.fadeEl.append(h('div', { class: 'msg', html }));
    this.fadeEl.classList.remove('hidden');
    requestAnimationFrame(() => { if (this._fadeSeq === seq) this.fadeEl.classList.add('on'); });
    const after = (ms, fn) => { const id = setTimeout(() => { if (this._fadeSeq === seq) fn(); }, ms); this._fadeTimers.push(id); };
    after(700, () => {
      mid?.();
      after(hold * 1000, () => {
        this.fadeEl.classList.remove('on');
        after(650, () => { this.fadeEl.classList.add('hidden'); this.fading = false; done?.(); });
      });
    });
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
    root().classList.add('docked');
    this.renderHarbor();
    audio.play('open');
  }
  closeHarbor() {
    this.harbor?.remove(); this.harbor = null; root().classList.remove('docked');
    const cb = this.onHarborClose; this.onHarborClose = null; cb?.();   // a port counter: closing it casts off
  }

  _affordable(ids) { return ids.some((id) => { const o = upgradeOffer(id); return !o.maxed && !o.needShip && o.afford; }); }

  renderHarbor(keepScroll = false) {
    if (!this.harbor) return;
    const s = G.s, el = this.harbor, g = this.g;
    const scroll = keepScroll ? el.querySelector('.body')?.scrollTop ?? 0 : 0;
    el.innerHTML = '';
    // one counter at a time: you walked up to this door
    const SHOP = { market: ['fish', 'Fish Market'], shipyard: ['anchor', 'Carver\'s Shipyard'], tackle: ['hook', 'Tidewell\'s Tackle Shop'], tavern: ['mug', 'The Rusty Anchor'], office: ['scroll', 'Harbour Office'], sushi: ['pot', 'Saltwhistle Sushi'], coral: ['lemon', 'Coral Quay'], iron: ['ingot', 'Ironholm'], frost: ['ice', 'Frostfang Station'], lantern: ['bulb', 'The Last Lantern'], wick: ['map', 'Wick\'s Stall'], orla: ['map', 'Orla\'s Curios'] }[this.tab];
    el.classList.toggle('counter', this.tab === 'market' || this.tab === 'tackle');
    el.dataset.shop = this.tab;
    const port = ['coral', 'iron', 'frost', 'lantern'].includes(this.tab) && g.mode === 'sea';
    el.append(h('div', { class: 'head' }, h('h2', {}, icon(SHOP[0]), ' ', SHOP[1]), h('span', { class: 'purse' }, icon('coin'), fmtMoney(s.money))));
    const body = h('div', { class: 'body' });
    el.append(body);
    this['_' + this.tab](body);
    const st = boatStats();
    el.append(h('div', { class: 'foot' },
      this._btn([icon('book'), 'Journal'], () => this.openJournal()),
      h('span', { class: 'info' }, `Day ${s.day} · ${s.boat ? `Hold ${Math.ceil(holdUsed())}/${st.holdCap} · ` : ''}Basket ${Math.ceil(basketUsed())}/${BASKET_CAP}${s.boat ? ` · Hull ${pct(s.hp)}` : ''}`),
      h('span', { class: 'sp' }),
      port ? this._btn([icon('sail'), 'Cast off'], () => this.closeHarbor(), 'gold') : this._btn([icon('walk'), 'Leave'], () => { this.closeHarbor(); audio.play('close'); }, 'gold')));
    body.scrollTop = scroll;
  }
  _refresh() { this.g.hud.lastMoney = -1; this.renderHarbor(true); saveGame(); }

  // ---- Fish market ---------------------------------------------------------------
  _groups(items = G.s.hold) {
    const groups = new Map();
    for (const it of items) { const gr = groups.get(it.id) ?? { sp: FISH_BY_ID[it.id], items: [], kg: 0, val: 0 }; gr.items.push(it); gr.kg += it.kg; gr.val += salePrice(it); groups.set(it.id, gr); }
    return [...groups.values()].sort((a, b) => b.sp.rarity - a.sp.rarity || b.val - a.val);
  }
  _sell(items) {
    bus.emit('sold', items);
    const n = items.length, total = sellItems(items);
    audio.play('sell');
    for (let i = 0; i < Math.min(6, 1 + Math.floor(Math.log10(total + 1) * 1.5)); i++) audio.play('coin', { delay: 0.08 + i * 0.07, pitch: 1 + i * 0.05 });
    this.g.hud.toast(`Sold ${n} fish for <span class="money">${fmtMoney(total)}</span>`);
    this._refresh();
  }
  _market(body) {
    const s = G.s, slab = atMarket(), groups = this._groups(slab);
    // phase J: Nell only buys what has reached her slab
    const aboardN = s.hold.filter(aboard).length, quayN = s.hold.filter((h) => typeof h.ld === 'number').length;
    if (aboardN || quayN) body.append(h('div', { class: 'note' }, icon('warn'), ' ', [aboardN ? `${aboardN} fish still in your hold` : '', quayN ? `${quayN} fish waiting on the quay` : ''].filter(Boolean).join(' and '), '. Unload them and bring them up to the slab.'));
    const wanted = new Set(s.open.office ? s.contracts.map((c) => c.id) : []);   // no standing orders until the office reopens
    const hot = Object.keys(s.journal).filter((id) => demandMult(id) > 1);
    if (hot.length) body.append(h('div', { class: 'note' }, 'In demand today: ', hot.map((id, i) => [i ? ', ' : '', h('b', { class: rarClass(FISH_BY_ID[id].rarity) }, FISH_BY_ID[id].name), ` ×${demandMult(id)}`])));
    if (!groups.length) {
      body.append(h('div', { class: 'note empty' }, 'Nothing on the slab.', h('br'), 'Nell looks at you expectantly.'));
      return;
    }
    // Default to keeping every species on the order board. The opt-in lasts one transaction.
    const free = slab.filter(it => !wanted.has(it.id));
    const reserved = slab.length - free.length;
    const include = h('input', { type: 'checkbox' });
    const count = h('b'), value = h('span', { class: 'money' });
    const selected = () => include.checked ? slab : free;
    const sell = this._btn('Sell catch', () => this._sell(selected().slice()), 'gold');
    const quote = () => {
      const items = selected();
      count.textContent = items.length + ' fish';
      value.textContent = fmtMoney(items.reduce((a, it) => a + salePrice(it), 0));
      sell.disabled = !items.length;
    };
    include.addEventListener('change', quote);
    quote();
    body.append(h('div', { class: 'quote' },
      h('div', {}, h('div', { class: 'lv' }, 'Ready to sell'), count),
      value, sell),
      ...(reserved ? [h('label', { class: 'reserve' }, include, `Include ${reserved} fish set aside for orders`)] : []));
    body.append(h('div', { class: 'sec' }, 'On the slab'));
    groups.sort((a, b) => Number(wanted.has(a.sp.id)) - Number(wanted.has(b.sp.id)));
    for (const gr of groups) {
      const dm = demandMult(gr.sp.id);
      const sellGroup = this._btn('Sell', () => this._sell(gr.items), 'small');
      if (wanted.has(gr.sp.id)) {
        sellGroup.disabled = true;
        include.addEventListener('change', () => { sellGroup.disabled = !include.checked; });
      }
      body.append(h('div', { class: 'fishrow' },
        loadFishThumb(h('img', { class: 'px' }), gr.sp.id),
        h('span', { class: 'n' }, h('b', { class: rarClass(gr.sp.rarity) }, `${gr.items.length > 1 ? gr.items.length + '× ' : ''}${gr.sp.name}`), dm > 1 ? h('span', { class: 'hot' }, `Hot ×${dm}`) : null, wanted.has(gr.sp.id) ? h('span', { class: 'hot order' }, icon('scroll'), 'Order') : null),
        h('span', { class: 'w' }, fmtWeight(gr.kg)),
        h('span', { class: 'v money' }, fmtMoney(gr.val)),
        sellGroup));
    }
  }

  // ---- Saltwhistle Sushi: player-owned restaurant (passive income, chefs, bento, 3D upgrades) ----
  _sushi(body) {
    const s = G.s, su = sushiState(s);
    const tierInfo = SUSHI_TIERS[clamp(su.tier, 0, SUSHI_TIERS.length - 1)];
    const nextTier = SUSHI_TIERS[su.tier + 1] ?? null;
    const chefCount = sushiChefCount(s);

    // Side Mission Tracker ("Taste of Saltwhistle")
    const missionSteps = [
      'Step 1/4: Purchase the Waterfront Terrace Lot ($2,500) to open your Nori Counter.',
      `Step 2/4: Stock 5 fresh fish into the kitchen (${Math.min(5, su.delivered ?? 0)}/5 stocked).`,
      'Step 3/4: Hire your first Sushi Chef below (speak with Chef Bertie outside for a $450 bonus!).',
      `Step 4/4: Upgrade to the Omakase Hall (Tier 2) & staff 2 chefs (${chefCount}/2 chefs).`,
      'Complete! Speak with Chef Bertie outside if you have not claimed your $5,000 bonus.',
    ];
    const doneAll = su.mission >= 4 && !!s.flags.sushiBonus3;
    const mPct = doneAll ? 100 : clamp((su.mission / 4) * 100, 0, 100);
    body.append(h('div', { class: 'sec' }, doneAll ? 'SALTWHISTLE FLAGSHIP BUSINESS' : 'SIDE MISSION · TASTE OF SALTWHISTLE'));
    body.append(h('div', { class: 'item' },
      h('div', { class: 'ico' }, icon('star')),
      h('div', { class: 'mid' },
        h('div', { class: 'lv' }, doneAll ? 'MISSION COMPLETE' : `TASTE OF SALTWHISTLE · ${Math.min(4, su.mission)}/4`),
        h('div', { class: 't' }, tierInfo.name),
        h('div', { class: 'd' }, doneAll ? `Lifetime register earnings: ${fmtMoney(su.earned ?? 0)}. Keep upgrading to the Grand Sushi Pavilion & hiring Master Alastair!` : missionSteps[clamp(su.mission, 0, 4)]),
        h('div', { class: 'bar', style: { marginTop: '6px', maxWidth: '280px' } },
          h('i', { style: { width: mPct + '%', background: doneAll ? 'var(--good)' : '#f28eb6' } }),
          h('span', {}, doneAll ? '5-Star Reputation' : `Progress ${Math.round(mPct)}%`)))));

    // Unowned state (Tier 0): purchase waterfront lot deed
    if (su.tier < 1) {
      const t1 = SUSHI_TIERS[1];
      const afford = s.money >= t1.price;
      body.append(h('div', { class: 'sec' }, 'WATERFRONT PROPERTY DEED'));
      body.append(h('div', { class: 'note' }, 'Own your very own sushi restaurant on the upper terrace overlooking Saltwhistle Plaza! It earns passive coins every hour while you sail or sleep, lets you hire & train up to 4 chefs, turns rare catches into huge profit multipliers, and serves a free daily Bento Box buff.'));
      body.append(h('div', { class: 'item' },
        h('div', { class: 'ico' }, icon('home')),
        h('div', { class: 'mid' },
          h('div', { class: 'lv' }, 'TIER 1 · FOR SALE'),
          h('div', { class: 't' }, `Buy Lot & Build ${t1.name}`),
          h('div', { class: 'd' }, t1.desc),
          h('div', { class: 'next' }, icon('up'), ` Base ${fmtMoney(t1.baseDay)}/day`, h('span', { class: 'delta' }, `Register cap ${fmtMoney(t1.cap)}`), h('span', { class: 'delta' }, `Daily Bento +${pct(t1.luck)} Luck`))),
        h('div', { class: 'right' },
          this._btn(`Buy · ${fmtMoney(t1.price)}`, () => {
            if (buySushiTier()) {
              audio.play('buy'); audio.play('quest', { delay: 0.2 });
              this.g.town.refresh(); this.g.quests.rev++;
              this.g.hud.showBanner('GRAND OPENING', 'Saltwhistle Sushi', 'Your Nori Counter is open! Stock fresh fish & hire chefs.', 4);
              this._refresh();
            }
          }, 'gold', !afford))));
      return;
    }

    // Owned state (Tier 1–3)
    const rate = sushiDailyRate(s);
    const vault = Math.floor(su.vault ?? 0);
    const fillPct = tierInfo.cap > 0 ? clamp((su.vault / tierInfo.cap) * 100, 0, 100) : 0;
    const stockServ = Math.round(su.stock ?? 0);
    const stars = '★'.repeat(Math.round(clamp(su.quality ?? 1, 1, 5))) + '☆'.repeat(5 - Math.round(clamp(su.quality ?? 1, 1, 5)));
    const hasBento = su.mealDay === s.day;

    body.append(h('div', { class: 'sec' }, 'CASH REGISTER & DAILY BENTO'));
    // Cash Register Card
    body.append(h('div', { class: 'item' },
      h('div', { class: 'ico' }, icon('coin')),
      h('div', { class: 'mid' },
        h('div', { class: 'lv' }, `PASSIVE INCOME · ${fmtMoney(rate)} / DAY`),
        h('div', { class: 't' }, `Register: `, h('span', { class: 'money' }, fmtMoney(vault)), ` / ${fmtMoney(tierInfo.cap)}`),
        h('div', { class: 'd' }, stockServ > 0
          ? `Kitchen stocked (${stockServ} servings · Menu ${stars}) — earning bonus omakase profits!`
          : `Kitchen out of fresh fish — running on base rice & nori menu. Stock fish below to boost daily income up to ×3.8!`),
        h('div', { class: 'bar', style: { marginTop: '6px', maxWidth: '280px' } },
          h('i', { style: { width: fillPct + '%', background: fillPct >= 95 ? '#f2c94c' : 'var(--good)' } }),
          h('span', {}, fillPct >= 99 ? 'REGISTER FULL' : `${Math.round(fillPct)}% full`))),
      h('div', { class: 'right' },
        this._btn(vault > 0 ? `Collect · ${fmtMoney(vault)}` : 'Register Empty', () => {
          const got = collectSushi();
          if (got > 0) {
            audio.play('sell');
            for (let i = 0; i < Math.min(5, 1 + Math.floor(Math.log10(got + 1))); i++) audio.play('coin', { delay: 0.08 + i * 0.07, pitch: 1 + i * 0.06 });
            this.g.hud.toast(`${ico('coin')} Collected <span class="money">${fmtMoney(got)}</span> from Saltwhistle Sushi!`, 4);
            this._refresh();
          }
        }, 'gold', vault <= 0))));

    // Daily Chef's Bento Box Card
    body.append(h('div', { class: 'item' },
      h('div', { class: 'ico' }, icon('pot')),
      h('div', { class: 'mid' },
        h('div', { class: 'lv' }, `DAILY OWNER'S PERK · FREE`),
        h('div', { class: 't' }, `Chef's Special Bento (${tierInfo.name})`),
        h('div', { class: 'd' }, `Fresh nigiri packed for the sea: `, h('b', {}, `+${pct(tierInfo.luck)} Rare Fish Luck`), ` & `, h('b', {}, `+${pct(tierInfo.bite - 1)} Bite Speed`), ` for the rest of Day ${s.day}.`)),
      h('div', { class: 'right' },
        hasBento
          ? h('div', { class: 'lv ok' }, 'ACTIVE TODAY')
          : this._btn('Claim Bento', () => {
            if (eatSushiBento()) {
              audio.play('levelup', { volume: 0.65 });
              this.g.hud.toast(`${ico('pot')} Chef's Bento eaten! <b>+${pct(tierInfo.luck)} Rare Luck</b> & <b>+${pct(tierInfo.bite - 1)} Bite Speed</b> today.`, 5);
              this._refresh();
            }
          }, 'gold'))));

    // Building Expansion Card
    if (nextTier) {
      const afford = s.money >= nextTier.price;
      body.append(h('div', { class: 'sec' }, 'RESTAURANT EXPANSION'));
      body.append(h('div', { class: 'item' },
        h('div', { class: 'ico' }, icon('home')),
        h('div', { class: 'mid' },
          h('div', { class: 'lv' }, `TIER ${su.tier} → TIER ${nextTier.tier}`),
          h('div', { class: 't' }, `Expand to ${nextTier.name}`),
          h('div', { class: 'd' }, nextTier.desc),
          h('div', { class: 'next' }, icon('up'), ` Multiplier ×${tierInfo.mult} → ×${nextTier.mult}`,
            h('span', { class: 'delta' }, `Base ${fmtMoney(tierInfo.baseDay)} → ${fmtMoney(nextTier.baseDay)}/day`),
            h('span', { class: 'delta' }, `Cap ${fmtMoney(nextTier.cap)}`),
            h('span', { class: 'delta' }, `Bento +${pct(nextTier.luck)} Luck`))),
        h('div', { class: 'right' },
          this._btn(`Build · ${fmtMoney(nextTier.price)}`, () => {
            if (buySushiTier()) {
              audio.play('buy'); audio.play('levelup', { delay: 0.25 });
              this.g.town.refresh(); this.g.quests.rev++;
              this.g.hud.showBanner('RESTAURANT EXPANDED', nextTier.name, 'Step outside to see your new building lighting up the terrace!', 4.5);
              this._refresh();
            }
          }, 'gold', !afford))));
    }

    // Sushi Chefs (Hire & Train Lv 1-5)
    body.append(h('div', { class: 'sec' }, `KITCHEN STAFF · ${chefCount}/${SUSHI_CHEFS.length} CHEFS`));
    for (const ch of SUSHI_CHEFS) {
      const lvl = su.chefs[ch.id] ?? 0;
      const locked = su.tier < ch.minTier;
      const maxed = lvl >= 5;
      const cost = sushiChefCost(ch, lvl);
      const afford = s.money >= cost;
      const pips = h('span', { class: 'pips' }, Array.from({ length: 5 }, (_, i) => h('i', { class: i < lvl ? 'on' : '' })));
      const mid = h('div', { class: 'mid' },
        h('div', { class: 'lv' }, ch.role.toUpperCase(), lvl > 0 ? pips : null),
        h('div', { class: 't' }, lvl > 0 ? `${ch.name} (Lv ${lvl})` : `Hire ${ch.name}`),
        h('div', { class: 'd' }, ch.desc),
        h('div', { class: 'next' }, lvl > 0
          ? `Contributing +${fmtMoney(ch.perDay * lvl)}/day base · +${pct(ch.qualBonus * lvl)} fish margin`
          : `Adds +${fmtMoney(ch.perDay)}/day base · +${pct(ch.qualBonus)} fish margin`));
      const right = h('div', { class: 'right' });
      if (maxed) right.append(h('div', { class: 'lv ok' }, 'MASTER CHEF'));
      else if (locked) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(cost)), h('div', { class: 'req' }, `Needs ${SUSHI_TIERS[ch.minTier].name}`));
      else right.append(this._btn(`${lvl > 0 ? 'Train' : 'Hire'} · ${fmtMoney(cost)}`, () => {
        if (hireSushiChef(ch.id)) {
          audio.play('buy'); audio.play(lvl > 0 ? 'levelup' : 'quest', { delay: 0.2 });
          this.g.quests.rev++;
          this.g.hud.toast(`${ico('crew')} ${lvl > 0 ? `${ch.name} trained to Lv ${lvl + 1}!` : `<b>${ch.name}</b> joined Saltwhistle Sushi!`}`, 4);
          this._refresh();
        }
      }, 'gold', !afford));
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('crew')), mid, right));
    }

    // Fresh Fish Kitchen Supply (phase J: fish that have come ashore)
    const slab = atMarket(), groups = this._groups(slab);
    body.append(h('div', { class: 'sec' }, `FRESH FISH SUPPLY · ${stockServ}/80 SERVINGS (${stars})`));
    body.append(h('div', { class: 'note' }, 'Bring fresh fish up from the quay to keep the sushi bar stocked. Uncommon, Rare, Epic & Mythic catches raise your star rating and multiply passive income!'));
    if (!groups.length) {
      body.append(h('div', { class: 'note empty' }, 'No fish in your hold right now. Catch fresh fish at sea or off the pier to stock the kitchen.'));
    } else {
      const doStock = (items) => {
        const res = stockSushiFish(items);
        if (res.count > 0) {
          audio.play('equip'); audio.play('coin', { delay: 0.12, volume: 0.45 });
          this.g.quests.rev++;
          this.g.hud.toast(`${ico('fish')} Stocked <b>${res.count} fish</b> (+${res.servings} sushi servings)!`, 3.5);
          this._refresh();
        }
      };
      body.append(h('div', { class: 'actions' },
        this._btn(`Stock all fish (${slab.length})`, () => doStock(slab.slice()), 'gold')));
      for (const gr of groups) {
        const starVal = clamp(1 + gr.sp.rarity, 1, 5);
        body.append(h('div', { class: 'fishrow' },
          loadFishThumb(h('img', { class: 'px' }), gr.sp.id),
          h('span', { class: 'n' }, h('b', { class: rarClass(gr.sp.rarity) }, `${gr.items.length > 1 ? gr.items.length + '× ' : ''}${gr.sp.name}`), h('span', { class: 'hot' }, `${'★'.repeat(starVal)} Menu`)),
          h('span', { class: 'w' }, fmtWeight(gr.kg)),
          h('span', { class: 'v' }, `+${Math.round(gr.items.length * (1.6 + gr.sp.rarity * 0.85))} srv`),
          this._btn('Stock', () => doStock(gr.items), 'small')));
      }
    }
  }

  // ---- Coral Quay: Marlow's counter, out on the reef ------------------------------------------
  _coral(body) {
    const s = G.s, g = this.g, trader = !!s.done.q16, day = tradeToday('coral');
    // the people on the quay
    body.append(h('div', { class: 'sec' }, 'ON THE QUAY'));
    for (const id of g.ports.present()) {
      const d = NPCS[id], mk = g.quests.marker(id);
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('chat')),
        h('div', { class: 'mid' }, h('div', { class: 't' }, d.name), h('div', { class: 'd' }, mk ? (mk.ch === '!' ? 'Has something to ask you.' : 'Waiting to hear from you.') : 'Passing the time of day.')),
        h('div', { class: 'right' }, this._btn(mk ? `${mk.ch}  Talk` : 'Talk', () => g.ports.talk(id), mk ? 'gold' : ''))));
    }
    // fish for the island
    const FISH_A_DAY = 12, left = Math.max(0, FISH_A_DAY - day.fish);
    body.append(h('div', { class: 'sec' }, 'MARLOW BUYS FISH'));
    if (!trader) body.append(h('div', { class: 'note' }, 'Marlow does not want your money. He wants fish. Talk to him.'));
    else {
      const groups = this._groups();
      body.append(h('div', { class: 'note' }, `Same price as Nell pays at home, but the island only eats so much: ${left ? `he takes ${left} more today` : 'he has had all he can use today. Come back tomorrow'}.`));
      const sell = (items) => {
        items = items.slice(0, left);
        if (!items.length) { audio.play('error'); return; }
        day.fish += items.length; this._sell(items);
      };
      if (groups.length && left) body.append(h('div', { class: 'actions' }, this._btn(`Sell ${Math.min(left, s.hold.length)} fish, best first`, () => sell(s.hold.slice().sort((a, b) => salePrice(b) - salePrice(a))), 'gold')));
      for (const gr of groups) body.append(h('div', { class: 'fishrow' },
        loadFishThumb(h('img', { class: 'px' }), gr.sp.id),
        h('span', { class: 'n' }, h('b', { class: rarClass(gr.sp.rarity) }, `${gr.items.length > 1 ? gr.items.length + '× ' : ''}${gr.sp.name}`)),
        h('span', { class: 'w' }, fmtWeight(gr.kg)), h('span', { class: 'v money' }, fmtMoney(gr.val)),
        this._btn('Sell', () => sell(gr.items), 'small', !left)));
    }
    // timber and stone, by the load
    body.append(h('div', { class: 'sec' }, 'TIMBER AND STONE'));
    if (!trader) { body.append(h('div', { class: 'note' }, 'Stacked on the quay, and not for sale. Yet.')); return; }
    this._cargoRows(body, 'coral', 'Marlow', 24);
    if (s.flags.ironRoute) this._priceBoard(body);
  }

  // Cargo a port sells by the load: buy a load, fill the hold, sell one back at half price.
  _cargoRows(body, port, who, perDay) {
    const s = G.s, g = this.g, day = tradeToday(port), free = Math.floor(holdFree());
    body.append(h('div', { class: 'note' }, `Each load takes one place in your hold (${Math.max(0, free)} free). ${who} buys it back at half price.`));
    for (const [id, c] of Object.entries(CARGO)) {
      if (c.port !== port || (c.after && !s.flags[c.after])) continue;
      const have = s.cargo[id] ?? 0, stock = Math.max(0, perDay - (day[id] ?? 0)), most = Math.min(stock, free, Math.floor(s.money / c.price));
      const buy = (n) => { if (n <= 0) { audio.play('error'); return; } s.money -= n * c.price; day[id] = (day[id] ?? 0) + n; addCargo(id, n); audio.play('buy'); audio.play('crunch', { delay: 0.15, volume: 0.35 }); g.hud.toast(`${ico(c.icon)} ${n} ${c.one} into the hold`, 2.5); this._refresh(); };
      const sellBack = () => { if (!have) return; const v = Math.round(c.price / 2); s.money += v; addCargo(id, -1); audio.play('sell'); this._refresh(); };
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon(c.icon)),
        h('div', { class: 'mid' }, h('div', { class: 't' }, `${c.name} · ${fmtMoney(c.price)} a load`), h('div', { class: 'd' }, `In your hold: ${have} · ${who} has ${stock} more today`)),
        h('div', { class: 'right' },
          this._btn('Buy 1', () => buy(Math.min(1, most)), 'small', most < 1),
          this._btn(most > 1 ? `Buy ${most} · ${fmtMoney(most * c.price)}` : 'Fill the hold', () => buy(most), 'gold', most < 1),
          have ? this._btn('Sell 1 back', sellBack, 'small') : null)));
    }
  }

  // Hattie's chalk board (after the salt run): what each port sells and buys, so a trader can plan a run.
  _priceBoard(body) {
    body.append(h('div', { class: 'sec' }, 'THE PRICE BOARD'));
    const row = (a, b, c2, d) => h('div', { class: 'item board' }, h('div', { class: 'mid' }, h('div', { class: 't' }, a)), h('div', { class: 'right', style: { gap: '18px' } }, h('span', { style: { minWidth: '92px' } }, b), h('span', { style: { minWidth: '92px' } }, c2), h('span', { style: { minWidth: '92px' } }, d)));
    body.append(row('', h('small', {}, 'Coral Quay sells'), h('small', {}, 'Ironholm sells'), h('small', {}, 'Ironholm buys')));
    for (const id of ['timber', 'stone', 'iron', 'oil']) {
      const c = CARGO[id];
      body.append(row([icon(c.icon), ' ', c.name], c.port === 'coral' ? fmtMoney(c.price) : '—', c.port === 'iron' ? fmtMoney(c.price) : '—', HATTIE_BUYS[id] ? fmtMoney(HATTIE_BUYS[id]) : '—'));
    }
    body.append(h('div', { class: 'note' }, 'Fish fetch Nell\'s prices at every port. Each port only eats so much a day.'));
  }

  // ---- the small ports up north (world/outpost.js) -------------------------------------------------
  // Who is standing about on the quay, with a Talk button each.
  _portPeople(body, op, idle, where = 'ON THE QUAY') {
    body.append(h('div', { class: 'sec' }, where));
    for (const id of op.present()) {
      const d = NPCS[id], mk = this.g.quests.marker(id);
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('chat')),
        h('div', { class: 'mid' }, h('div', { class: 't' }, d.name), h('div', { class: 'd' }, mk ? (mk.ch === '!' ? 'Has something to ask you.' : 'Waiting to hear from you.') : idle)),
        h('div', { class: 'right' }, this._btn(mk ? `${mk.ch}  Talk` : 'Talk', () => op.talk(id), mk ? 'gold' : ''))));
    }
  }
  // Fish bought at Nell's prices, so many a day.
  _portFish(body, port, title, note, perDay) {
    const s = G.s, day = tradeToday(port), left = Math.max(0, perDay - day.fish), groups = this._groups();
    body.append(h('div', { class: 'sec' }, title));
    body.append(h('div', { class: 'note' }, note(left)));
    const sell = (items) => { items = items.slice(0, left); if (!items.length) { audio.play('error'); return; } day.fish += items.length; this._sell(items); };
    if (groups.length && left) body.append(h('div', { class: 'actions' }, this._btn(`Sell ${Math.min(left, s.hold.length)} fish, best first`, () => sell(s.hold.slice().sort((a, b) => salePrice(b) - salePrice(a))), 'gold')));
    for (const gr of groups) body.append(h('div', { class: 'fishrow' },
      loadFishThumb(h('img', { class: 'px' }), gr.sp.id),
      h('span', { class: 'n' }, h('b', { class: rarClass(gr.sp.rarity) }, `${gr.items.length > 1 ? gr.items.length + '× ' : ''}${gr.sp.name}`)),
      h('span', { class: 'w' }, fmtWeight(gr.kg)), h('span', { class: 'v money' }, fmtMoney(gr.val)),
      this._btn('Sell', () => sell(gr.items), 'small', !left)));
  }

  // ---- Frostfang Station: Dr. Frost's counter in the ice (chapter 6) ------------------------------
  _frost(body) {
    const g = this.g;
    this._portPeople(body, g.frost, 'Writing down the temperature. Again.');
    this._portFish(body, 'frost', 'DR. FROST BUYS FISH', (left) => `Nell's prices, and he says thank you: ${left ? `he takes ${left} more today` : 'his larder is full for today. Come back tomorrow'}.`, 10);
    body.append(h('div', { class: 'sec' }, 'ICE BY THE BLOCK'));
    body.append(h('div', { class: 'note' }, 'Ice keeps in the Frostfang Sea. Anywhere warmer it melts in the hold, faster the further south you go. A colder hold slows it down.'));
    this._cargoRows(body, 'frost', 'Dr. Frost', 60);
  }

  // ---- The Last Lantern: the Keeper's table on the lightship's deck (chapter 7) ----------------------
  _lantern(body) {
    const s = G.s, g = this.g, st = boatStats();
    this._portPeople(body, g.lantern, 'Polishing the lantern glass. It does not need it.', 'ON DECK');
    if (s.flags.lanternHaven && s.boat) {
      const cost = repairCost();
      body.append(h('div', { class: 'sec' }, 'HULL PATCHES'));
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('mallet')),
        h('div', { class: 'mid' }, h('div', { class: 't' }, `Hull ${Math.ceil(s.hp * st.hpMax)} / ${st.hpMax}`), h('div', { class: 'd' }, s.hp >= 0.999 ? 'Not a dent. The Keeper looks almost disappointed.' : 'The Keeper has a locker of patches and nothing else to do.')),
        h('div', { class: 'right' }, s.hp >= 0.999 ? h('div', { class: 'lv' }, 'NO REPAIRS NEEDED') : this._btn(`Repair · ${fmtMoney(Math.min(cost, s.money))}`, () => { repair(); audio.play('repair'); this._refresh(); }, 'gold'))));
    }
    this._portFish(body, 'lantern', 'THE KEEPER BUYS FISH', (left) => `Nell's prices, from a tin under the lamp: ${left ? `she takes ${left} more today` : 'her larder is full for today. Come back tomorrow'}.`, 8);
  }

  // ---- the island traders (world/isles.js): maps to buried chests, and keepsakes ------------------------
  _wick(body) { this._trader(body, 'wick', '"Everything on this table is genuine, or near enough."'); }
  _orla(body) { this._trader(body, 'orla', '"The far seas give up strange things. I only sell the ones that behave."'); }
  _trader(body, who, line) {
    const s = G.s, isl = this.g.isles, st = isl.stock(who);
    body.append(h('div', { class: 'note' }, line));
    body.append(h('div', { class: 'sec' }, 'TREASURE MAPS'));
    const held = isl.mapSpots();
    body.append(h('div', { class: 'note' }, st.soldOut ? 'One map a day, and today\'s is sold. Come back tomorrow.' : st.full ? 'You already carry all the maps you can follow. Dig one up first.' : `One map a day. Each leads to a chest on an island in that sea. You carry ${held.length} of ${3}.`));
    if (!st.maps.length) body.append(h('div', { class: 'note empty' }, 'Nothing for the seas you have sailed. Go further out and come back.'));
    for (const m of st.maps) body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('map')),
      h('div', { class: 'mid' }, h('div', { class: 't' }, `A map to ${ZONES[m.sea].name}`), h('div', { class: 'd' }, 'An X on an island, and a chest under it.')),
      h('div', { class: 'right' }, this._btn(`Buy · ${fmtMoney(m.price)}`, () => { if (isl.buyMap(who, m.sea)) this._refresh(); }, 'gold', st.soldOut || st.full || s.money < m.price))));
    body.append(h('div', { class: 'sec' }, 'KEEPSAKES'));
    for (const r of st.relics) {
      const R = RELICS[r.id];
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon(R.icon)),
        h('div', { class: 'mid' }, h('div', { class: 't' }, R.name), h('div', { class: 'd' }, `${R.perk}. ${R.desc}`)),
        h('div', { class: 'right' }, r.have ? h('div', { class: 'lv ok' }, 'YOURS') : this._btn(`Buy · ${fmtMoney(r.price)}`, () => { if (isl.buyRelic(who, r.id)) this._refresh(); }, 'gold', s.money < r.price))));
    }
  }

  // ---- Ironholm: Hattie's counter at the edge of the open blue ------------------------------------
  _iron(body) {
    const s = G.s, g = this.g, day = tradeToday('iron');
    body.append(h('div', { class: 'sec' }, 'ON THE QUAY'));
    for (const id of g.iron.present()) {
      const d = NPCS[id], mk = g.quests.marker(id);
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('chat')),
        h('div', { class: 'mid' }, h('div', { class: 't' }, d.name), h('div', { class: 'd' }, mk ? (mk.ch === '!' ? 'Has something to ask you.' : 'Waiting to hear from you.') : 'Hammering something that does not need hammering.')),
        h('div', { class: 'right' }, this._btn(mk ? `${mk.ch}  Talk` : 'Talk', () => g.iron.talk(id), mk ? 'gold' : ''))));
    }
    // fish
    const FISH_A_DAY = 10, left = Math.max(0, FISH_A_DAY - day.fish), groups = this._groups();
    body.append(h('div', { class: 'sec' }, 'HATTIE BUYS FISH'));
    body.append(h('div', { class: 'note' }, `Nell's prices, paid in coin: ${left ? `she takes ${left} more today` : 'she has had all she can eat today. Come back tomorrow'}.`));
    const sell = (items) => { items = items.slice(0, left); if (!items.length) { audio.play('error'); return; } day.fish += items.length; this._sell(items); };
    if (groups.length && left) body.append(h('div', { class: 'actions' }, this._btn(`Sell ${Math.min(left, s.hold.length)} fish, best first`, () => sell(s.hold.slice().sort((a, b) => salePrice(b) - salePrice(a))), 'gold')));
    for (const gr of groups) body.append(h('div', { class: 'fishrow' },
      loadFishThumb(h('img', { class: 'px' }), gr.sp.id),
      h('span', { class: 'n' }, h('b', { class: rarClass(gr.sp.rarity) }, `${gr.items.length > 1 ? gr.items.length + '× ' : ''}${gr.sp.name}`)),
      h('span', { class: 'w' }, fmtWeight(gr.kg)), h('span', { class: 'v money' }, fmtMoney(gr.val)),
      this._btn('Sell', () => sell(gr.items), 'small', !left)));
    // iron and oil
    body.append(h('div', { class: 'sec' }, 'IRON AND OIL'));
    this._cargoRows(body, 'iron', 'Hattie', 20);
    // the trade route: timber and stone from the reef
    body.append(h('div', { class: 'sec' }, 'HATTIE BUYS TIMBER AND STONE'));
    if (!s.flags.ironRoute) { body.append(h('div', { class: 'note' }, '"Bring me something worth the trip and we will talk." Molly may know what she means.')); return; }
    for (const id of ['timber', 'stone']) {
      const c = CARGO[id], have = s.cargo[id] ?? 0, took = day.sold[id] ?? 0, room = Math.max(0, 12 - took), n = Math.min(have, room), price = HATTIE_BUYS[id];
      const sellTo = () => { if (n <= 0) { audio.play('error'); return; } addCargo(id, -n); day.sold[id] = took + n; s.money += n * price; s.stats.earned += n * price; audio.play('sell'); for (let i = 0; i < 3; i++) audio.play('coin', { delay: 0.08 + i * 0.07 }); g.hud.toast(`${ico(c.icon)} Sold ${n} ${c.one} for <span class="money">${fmtMoney(n * price)}</span>`, 3); this._refresh(); };
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon(c.icon)),
        h('div', { class: 'mid' }, h('div', { class: 't' }, `${c.name} · ${fmtMoney(price)} a load`), h('div', { class: 'd' }, `In your hold: ${have} · she takes ${room} more today`)),
        h('div', { class: 'right' }, this._btn(n ? `Sell ${n} · ${fmtMoney(n * price)}` : 'Sell', sellTo, 'gold', n < 1))));
    }
    this._priceBoard(body);
  }

  // ---- Upgrade rows ----------------------------------------------------------------
  _upgradeRow(id) {
    const o = upgradeOffer(id), tr = o.track, lvl = G.s.up[id];
    const pips = o.perBoat
      ? (o.stepsTotal > 0 ? h('span', { class: 'pips' }, Array.from({ length: o.stepsTotal }, (_, i) => h('i', { class: i < o.stepsDone ? 'on' : '' }))) : null)
      : h('span', { class: 'pips' }, tr.tiers.slice(1).map((_, i) => h('i', { class: i < lvl ? 'on' : '' })));
    const hullTag = o.perBoat ? h('span', { class: 'hull-tag' }, o.stepsTotal ? `${o.stepsDone}/${o.stepsTotal} THIS HULL` : 'STOCK ONLY') : null;
    const shopping = this.tab === 'tackle' && !o.maxed;
    const mid = h('div', { class: 'mid' },
      h('div', { class: 'lv' }, tr.name.toUpperCase(), pips, hullTag),
      h('div', { class: 't' }, shopping ? o.next.name : o.cur.name),
      h('div', { class: 'd' }, shopping ? 'Equipped · ' + o.cur.name : tierStats(id, o.cur)));
    const right = h('div', { class: 'right' });
    if (o.maxed) right.append(h('div', { class: 'lv ok' }, 'FULLY UPGRADED'));
    else if (o.hullMaxed) {
      right.append(h('div', { class: 'lv ok' }, 'HULL MAXED'));
      if (o.needShip) right.append(h('div', { class: 'req' }, `Next tier on ${o.needShip.name}`));
    } else {
      const deltas = tierDeltas(id, o.cur, o.next);
      if (shopping) {
        mid.append(h('div', { class: 'gains' }, deltas.join('  ·  ')));
        if (id === 'lure') mid.append(h('div', { class: 'd' }, o.next.desc));
      } else mid.append(
        h('div', { class: 'next' }, icon('up'), ` ${o.next.name}`, deltas.map((d) => h('span', { class: 'delta' }, d))),
        h('div', { class: 'd' }, o.next.desc));
      if (o.needShip) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.next.price)), h('div', { class: 'req' }, `Needs ${o.needShip.name}`));
      else if (id === 'lights' && !G.s.done.q12 && !this.g.quests.finished) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.next.price)), h('div', { class: 'req' }, 'Amos has the know-how'));
      else if (id === 'harpoon' && !G.s.done.q24 && !this.g.quests.finished) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.next.price)), h('div', { class: 'req' }, 'Otis keeps the harpoons under the counter. For now.'));
      else if (id === 'net' && !G.s.done.q18 && !this.g.quests.finished) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.next.price)), h('div', { class: 'req' }, 'The net loft is shut. Otis is working on it.'));
      else {
        if (o.half) right.append(h('div', { class: 'req', style: { textAlign: 'right' } }, 'Half price, as promised'));
        right.append(this._btn((shopping ? 'Buy · ' : '') + fmtMoney(o.price), () => {
          if (buyUpgrade(id)) {
            audio.play('buy'); audio.play('equip', { delay: 0.25 });
            this.g.onBoatChanged();
            // Showcase spark pulse on the moored boat so fitting new gear feels celebratory
            const sh = this.g.ship;
            if (sh && this.g.fx) this.g.fx.spark(sh.x, sh.y + 1.6, sh.z, 0xffcf5c, 10, 2.8);
            this.g.hud.toast(`Fitted: <b>${o.next.name}</b>`);
            this._refresh();
          }
        }, 'gold', !o.afford));
        if (shopping) right.append(this._balance(o.price));
      }
    }
    return h('div', { class: 'item', title: tr.blurb }, h('div', { class: 'ico' }, icon(tr.icon)), mid, right);
  }

  _balance(price) {
    const after = G.s.money - price;
    return h('div', { class: after >= 0 ? 'd' : 'req' }, fmtMoney(Math.abs(after)) + (after >= 0 ? ' left' : ' short'));
  }

  _tackle(body) {
    body.append(h('div', { class: 'sec' }, 'Gear for all boats'));
    const tracks = ['rod', 'line', 'lure'];
    const available = tracks.filter(id => this._affordable([id]));
    for (const id of available) body.append(this._upgradeRow(id));
    const price = 150, has = G.s.flags.spade;
    const spade = h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('spade')),
      h('div', { class: 'mid' }, h('div', { class: 't' }, 'Spade'), h('div', { class: 'd' }, 'Dig up treasure at the X on your map.')),
      h('div', { class: 'right' }, has ? h('div', { class: 'lv ok' }, 'OWNED') : [
        this._btn(`Buy · ${fmtMoney(price)}`, () => {
          if (G.s.money < price || G.s.flags.spade) return;
          G.s.money -= price; G.s.flags.spade = true; audio.play('buy'); this._refresh();
        }, 'gold', G.s.money < price), this._balance(price)]));
    const canDig = !has && G.s.money >= price;
    if (canDig) body.append(spade);
    for (const id of tracks) if (!available.includes(id)) body.append(this._upgradeRow(id));
    if (!canDig) body.append(spade);
    // Nets and harpoons are supplied by the boat.
    const gear = [G.s.up.net > 0 && UPGRADE_BY_ID.net.tiers[G.s.up.net].name, G.s.up.harpoon > 0 && UPGRADE_BY_ID.harpoon.tiers[G.s.up.harpoon].name].filter(Boolean);
    body.append(h('div', { class: 'note', style: { opacity: 0.8, margin: '8px 4px' } }, `Nets and harpoons come with your boat, sized to her class.${gear.length ? ` Aboard now: ${gear.join(' and ')}.` : ''}`));
  }

  _shipyard(body) {
    const s = G.s, st = boatStats(), cur = st.ship;
    const nextShip = SHIPS.find((sh) => sh.tier === cur.tier + 1) ?? null;
    const nextOffer = nextShip ? shipOffer(nextShip) : null;
    const canBuyShip = !!(nextOffer && nextOffer.afford && !this.g.quests.shipGate(nextShip));
    const canFit = this._affordable(HULL_TRACKS.filter((id) => id !== 'armor'));

    body.append(h('div', { class: 'subtabs' },
      h('div', { class: 'tab click' + (this.yardTab === 'fittings' ? ' on' : ''), onclick: () => { this.yardTab = 'fittings'; audio.play('click'); this.renderHarbor(); } },
        icon('wrench'), `Hull Fittings (${cur.name})`, canFit ? h('span', { class: 'dot' }) : null),
      h('div', { class: 'tab click' + (this.yardTab === 'ships' ? ' on' : ''), onclick: () => { this.yardTab = 'ships'; audio.play('click'); this.renderHarbor(); } },
        icon('sail'), `Vessels (${cur.tier}/${SHIPS.length})`, canBuyShip ? h('span', { class: 'dot' }) : null)));

    if (this.yardTab === 'fittings') {
      const cost = repairCost();
      body.append(h('div', { class: 'sec' }, 'DRY DOCK'));
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('mallet')),
        h('div', { class: 'mid' }, h('div', { class: 't' }, `Hull ${Math.ceil(s.hp * st.hpMax)} / ${st.hpMax}`), h('div', { class: 'd' }, s.hp >= 0.999 ? 'Shipshape. Not a scratch on her.' : 'Patch the planks before you head out again.')),
        h('div', { class: 'right' }, s.hp >= 0.999 ? h('div', { class: 'lv ok' }, 'SHIPSHAPE') : this._btn(`Repair · ${fmtMoney(Math.min(cost, s.money))}`, () => { repair(); audio.play('repair'); this._refresh(); }, 'gold'))));
      body.append(h('div', { class: 'sec' }, `FITTINGS FOR ${cur.name.toUpperCase()}`));
      body.append(h('div', { class: 'note' }, 'Hull fittings are built specifically for this vessel — each new ship arrives fitted with stock gear for its class, and 35% of your hull upgrades come back in trade-in value.'));
      for (const id of HULL_TRACKS) if (id !== 'armor') body.append(this._upgradeRow(id));
      return;
    }

    // Ships tab: Featured Next Vessel + Fleet Ladder
    body.append(h('div', { class: 'note' }, `Your fishing gear moves over to every new hull. Trade-in for the ${cur.name} (incl. hull fittings): `, h('span', { class: 'money' }, fmtMoney(tradeIn(cur))), '.'));

    const renderShipCard = (ship, featured = false) => {
      const o = shipOffer(ship);
      const locked = ship.tier > cur.tier + 2;
      const gate = this.g.quests.shipGate(ship);
      const diff = (a, b, unit = '') => {
        const d = a - b;
        if (d <= 0) return null;
        return h('span', { class: 'sdiff' }, `+${Number.isInteger(d) ? d : d.toFixed(1)}${unit}`);
      };
      return h('div', { class: 'shipcard' + (o.owned ? ' cur' : '') + (featured ? ' featured' : '') + (locked ? ' locked' : '') },
        loadShipThumb(h('img', { class: 'px' }), ship.id, o.owned ? s.up : {}),
        h('div', { class: 'mid' },
          h('div', { class: 'lv' }, featured ? `NEXT VESSEL · CLASS ${ship.tier}` : `CLASS ${ship.tier}${o.owned ? ' · YOUR SHIP' : ''}`),
          h('div', { class: 't' }, locked ? '???' : ship.name),
          h('div', { class: 'd' }, locked ? 'The shipwright only shows this one to seasoned captains.' : ship.desc + (ship.id === 'bane' && s.flags.baneShare && !o.owned ? ' The town pays two fifths of her.' : '')),
          locked ? null : h('div', { class: 'specs' },
            h('span', {}, 'Hull ', h('b', {}, ship.hp), featured ? diff(ship.hp, cur.hp) : null),
            h('span', {}, 'Waves ', h('b', {}, ship.wave.toFixed(2) + 'm'), featured ? diff(+(ship.wave - cur.wave).toFixed(2), 0, 'm') : null),
            h('span', {}, 'Speed ', h('b', {}, ship.speed.toFixed(1)), featured ? diff(+(ship.speed - cur.speed).toFixed(1), 0) : null),
            h('span', {}, 'Hold ', h('b', {}, ship.hold), featured ? diff(ship.hold, cur.hold) : null),
            h('span', {}, 'Crew ', h('b', {}, ship.crew), featured ? diff(ship.crew, cur.crew) : null),
            h('span', {}, 'Length ', h('b', {}, ship.L + 'm')))),
        h('div', { class: 'right' },
          o.owned ? h('div', { class: 'lv ok' }, 'OWNED')
            : o.lower ? h('div', { style: { color: 'var(--dim)', fontSize: '13px' } }, 'Outgrown')
              : gate ? h('div', { class: 'req', style: { maxWidth: '155px', textAlign: 'right' } }, gate)
                : o.needPrev ? h('div', { class: 'req', style: { maxWidth: '155px', textAlign: 'right' } }, `Requires ${o.needPrev.name}`)
                  : this._btn(fmtMoney(o.cost), () => {
                    if (buyShip(ship.id)) { audio.play('buy'); audio.play('levelup', { delay: 0.3 }); audio.play('horn', { delay: 0.9, volume: 0.6 }); this.g.onBoatChanged(true); this.g.hud.showBanner('NEW SHIP', ship.name, ship.desc, 4); this.yardTab = 'fittings'; this._refresh(); }
                  }, 'gold', !o.afford)));
    };

    if (nextShip) {
      body.append(h('div', { class: 'sec' }, 'NEXT MILESTONE'));
      body.append(renderShipCard(nextShip, true));
    }
    body.append(h('div', { class: 'sec' }, 'FLEET PROGRESSION'));
    for (const ship of SHIPS) {
      if (ship === nextShip) continue;
      body.append(renderShipCard(ship, false));
    }
  }

  // ---- Tavern -------------------------------------------------------------------------
  _tavern(body) {
    const s = G.s, slots = SHIP_BY_ID[s.ship].crew;
    body.append(h('div', { class: 'sec' }, `CREW ${s.crew.length}/${slots}`));
    if (!slots) body.append(h('div', { class: 'note' }, 'There is barely room for you in that dinghy. Buy a bigger boat and the sailors here will talk business.'));
    const hiring = this.g.quests.finished || !!s.done.q10;   // Molly finds you your first hand before anyone else will sign on
    if (slots && !hiring) body.append(h('div', { class: 'note' }, 'The sailors at the bar are not hiring themselves out to strangers yet. Molly is working on them.'));
    for (const r of hiring ? CREW_ROLES : []) {
      const o = hireOffer(r.id), have = o.have;
      const mid = h('div', { class: 'mid' },
        h('div', { class: 'lv' }, r.name.toUpperCase(), have ? h('span', { class: 'pips' }, Array.from({ length: MAX_CREW_LEVEL }, (_, i) => h('i', { class: i < have.lvl ? 'on' : '' }))) : null),
        h('div', { class: 't' }, have ? have.name : `Hire a ${r.name}`),
        h('div', { class: 'd' }, r.desc),
        h('div', { class: 'next' }, have ? r.perk(have.lvl) : r.perk(1)),
        have && !o.maxed ? h('div', { class: 'next' }, icon('up'), ' ' + r.perk(have.lvl + 1)) : null);
      const right = h('div', { class: 'right' });
      if (o.maxed) right.append(h('div', { class: 'lv' }, 'MASTER'));
      else if (o.locked) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.cost)), h('div', { class: 'req' }, `Needs ${SHIPS[r.ship - 1].name}`));
      else if (!have && o.full) right.append(h('div', { class: 'money', style: { opacity: 0.6 } }, fmtMoney(o.cost)), h('div', { class: 'req' }, 'No free bunk'));
      else right.append(this._btn(`${have ? 'Train' : 'Hire'} · ${fmtMoney(o.cost)}`, () => {
        if (hireOrTrain(r.id)) { audio.play('buy'); audio.play(have ? 'levelup' : 'quest', { delay: 0.2 }); this.g.onBoatChanged(); const m = G.s.crew.find((c) => c.role === r.id); this.g.hud.toast(have ? `${m.name} is now a level ${m.lvl} ${r.name}` : `<b>${m.name}</b> joined your crew as ${r.name}!`); this._refresh(); }
      }, 'gold', !o.afford));
      if (have) right.append(h('div', {}, this._btn('Dismiss', (e) => {
        if (e.target.dataset.sure) { dismissCrew(r.id); this.g.onBoatChanged(); this._refresh(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sure?'; }
      }, 'small red')));
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon(r.icon)), mid, right));
    }
    // the trophy wall (quest 31): every rare fish you mounted, with the best you ever landed of her
    const tw = s.trophies ?? [];
    if (tw.length) {
      body.append(h('div', { class: 'sec' }, `THE TROPHY WALL ${tw.length}`));
      for (const id of tw) {
        const sp = FISH_BY_ID[id], j = s.journal[id];
        if (!sp) continue;
        body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, loadFishThumb(h('img', { class: 'px' }), id)),
          h('div', { class: 'mid' }, h('div', { class: 't ' + rarClass(sp.rarity) }, sp.name), h('div', { class: 'd' }, `Mounted over the bar. Your best: ${j ? fmtWeight(j.maxKg) : 'unknown'}.`))));
      }
    }
    body.append(h('div', { class: 'sec' }, 'A BED AND A PINT'));
    const hour = s.time;
    body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('bed')),
      h('div', { class: 'mid' }, h('div', { class: 't' }, 'Rest upstairs'), h('div', { class: 'd' }, 'Some fish only bite at dawn, at dusk or in the dead of night. Sleep until the hour suits you. A new day brings new hotspots and market prices.')),
      h('div', { class: 'right' },
        this._btn('Until dawn 05:30', () => this.g.rest(5.5), 'small', Math.abs(hour - 5.5) < 0.5),
        this._btn('Until noon 12:00', () => this.g.rest(12), 'small', Math.abs(hour - 12) < 0.5),
        this._btn('Until dusk 18:30', () => this.g.rest(18.5), 'small', Math.abs(hour - 18.5) < 0.5),
        this._btn('Until night 22:00', () => this.g.rest(22), 'small', Math.abs(hour - 22) < 0.5))));
    // rumours
    const maxZone = Math.max(...Object.keys(s.zones).map(Number));
    const price = Math.round(ZONES[maxZone].value * 2.5 / 5) * 5;
    const rumour = h('div', { class: 'd', style: { color: '#bfe0ff', marginTop: '4px' } }, this._rumour ?? '');
    body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon('mug')),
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
      const sp = FISH_BY_ID[c.id], inHold = s.hold.filter((it) => it.id === c.id && (it.bk || it.ld != null)).length;
      body.append(h('div', { class: 'item' },
        loadFishThumb(h('img', { class: 'px' }), sp.id),
        h('div', { class: 'mid' },
          h('div', { class: 't' }, `${c.need}× `, h('span', { class: rarClass(sp.rarity) }, sp.name)),
          h('div', { class: 'd' }, `${ZONES[sp.zone].name} · `, condBits({ ...sp, hostile: false }, '')),
          h('div', { class: 'bar', style: { marginTop: '5px', maxWidth: '230px' } }, h('i', { style: { width: (c.have / c.need) * 100 + '%', background: 'var(--good)' } }), h('span', {}, `${c.have}/${c.need}${inHold ? ` (+${inHold} ashore)` : ''}`))),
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
      body.append(h('div', { class: 'item' }, h('div', { class: 'ico' }, icon(known ? 'map' : 'question')),
        h('div', { class: 'mid' }, h('div', { class: 't' }, known ? ZONES[z].name : 'Uncharted waters'), h('div', { class: 'd' }, known ? ZONES[z].tag : 'Sail further out to chart this sea.'),
          known ? h('div', { class: 'bar', style: { marginTop: '5px', maxWidth: '270px' } }, h('i', { style: { width: (p.have / p.total) * 100 + '%', background: done ? 'var(--gold)' : '#4fb4ff' } }), h('span', {}, `${p.have}/${p.total} species`)) : null),
        h('div', { class: 'right' }, h('div', { class: 'money', style: { opacity: known ? 1 : 0.4 } }, fmtMoney(zoneReward(z))),
          claimed ? h('div', { class: 'lv' }, 'CLAIMED') : known ? this._btn('Claim', () => { s.flags['zr' + z] = true; s.money += zoneReward(z); s.stats.earned += zoneReward(z); audio.play('levelup'); this.g.hud.showBanner('SURVEY COMPLETE', ZONES[z].name, `Bounty: ${fmtMoney(zoneReward(z))}`, 4); this._refresh(); }, 'small gold', !done) : null)));
    }
    const all = journalProgress(0), stt = s.stats, best = stt.bestCatch && FISH_BY_ID[stt.bestCatch.id];
    body.append(h('div', { class: 'sec' }, "CAPTAIN'S LOG"));
    const row = (a, b) => h('div', { class: 'fishrow log' }, h('span', { class: 'n' }, a), h('b', {}, b));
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
    if (typeof this.jzone !== 'string' && !G.s.zones[this.jzone]) this.jzone = maxZone;
    this.shadeJ = h('div', { id: 'shade', class: 'click', onclick: () => this.closeJournal() });
    this.journal = h('div', { id: 'journal', class: 'frame click' });
    this.layer.append(this.shadeJ, this.journal);
    root().classList.add('modal-open');
    this._renderJournal();
    audio.play('open');
  }
  closeJournal() { this.journal?.remove(); this.shadeJ?.remove(); this.journal = null; if (!this.pause) root().classList.remove('modal-open'); audio.play('close'); }
  _renderJournal() {
    const el = this.journal, s = G.s, all = journalProgress(0);
    el.innerHTML = '';
    el.append(h('div', { class: 'head' },
      h('h2', {}, 'Fishing Journal'), h('span', { class: 'count' }, `${all.have} / ${all.total} species`), this._btn(icon('close'), () => this.closeJournal(), 'small')));
    el.append(h('div', { class: 'tabs wrap' }, Array.from({ length: ZONE_COUNT }, (_, i) => {
      const z = i + 1, known = s.zones[z], p = journalProgress(z);
      return h('div', { class: 'tab click' + (this.jzone === z ? ' on' : ''), style: { opacity: known ? 1 : 0.45 }, onclick: () => { if (!known) { audio.play('error'); return; } this.jzone = z; audio.play('click'); this._renderJournal(); } }, known ? [ZONES[z].name, h('small', {}, `${p.have}/${p.total}`)] : '???');
    }), this._extraTabs()));
    if (typeof this.jzone === 'string') { this._renderPages(el); return; }
    const body = h('div', { class: 'body' }), grid = h('div', { class: 'jgrid' });
    const zp = journalProgress(this.jzone), ms = mythicStatus(this.jzone);
    const msp = ms.sp;
    const mythicClue = msp ? (ms.caught
      ? [h('span', { class: 'tag new' }, 'MYTHIC LANDED'), ' ', h('b', { class: 'r5' }, msp.name)]
      : ms.unlocked
        ? [h('span', { class: 'tag mythic-on' }, 'MYTHIC SIGHTINGS ACTIVE'), ' ', h('b', { class: 'r5' }, s.seen[msp.id] ? msp.name : 'Zone Mythic'), ' · ', condBits(msp)]
        : [h('span', { class: 'tag' }, 'MYTHIC LOCKED'), ` Discover ${Math.max(0, ms.need - ms.have)} more species here (${ms.have}/${ms.need}) to awaken active Mythic sightings`]) : null;
    body.append(h('div', { class: 'jbanner' },
      h('div', { class: 'jb-top' },
        h('b', {}, ZONES[this.jzone].name),
        h('div', { class: 'bar', style: { maxWidth: '220px' } }, h('i', { style: { width: `${(zp.have / Math.max(1, zp.total)) * 100}%`, background: zp.have >= zp.total ? 'var(--gold)' : '#4fb4ff' } }), h('span', {}, `${zp.have} / ${zp.total} species`))),
      mythicClue ? h('div', { class: 'jb-myth' }, mythicClue) : null));
    const detail = h('div', { id: 'jdetail' }, h('span', { style: { color: 'var(--dim)' } }, ZONES[this.jzone].tag + ' Hover a fish for details.'));
    const hints = G.s.crew.some((c) => c.role === 'scientist') || ms.unlocked;
    const list = FISH.filter((f) => f.zone === this.jzone).sort((a, b) => a.rarity - b.rarity || (a.method > b.method ? -1 : a.method < b.method ? 1 : 0));
    for (const f of list) {
      const j = s.journal[f.id], seen = s.seen[f.id];
      const picky = !!(f.when || f.weather);
      const cell = h('div', { class: 'jcell click' + (j ? '' : seen ? ' seen' : ' unk'), style: j ? { boxShadow: `inset 0 -3px 0 ${RARITY[f.rarity].color}` } : {} },
        h('span', { class: 'meth' }, icon(METHOD_IC[f.method])),
        j || seen || (hints && f.rarity >= 3) ? h('span', { class: 'cond' }, f.when ? icon(WHEN_IC[f.when]) : null, f.weather ? icon(WEATHER_IC[f.weather]) : null) : null,
        loadFishThumb(h('img', { class: 'px' }), f.id),
        h('div', { class: 'nm ' + rarClass(f.rarity) }, j || seen ? f.name : '???'),
        h('div', { class: 'sub' }, j ? `×${j.n} · best ${fmtWeight(j.maxKg)}` : RARITY[f.rarity].name));
      cell.addEventListener('mouseenter', () => {
        detail.innerHTML = '';
        if (j) detail.append(h('div', {}, h('b', { class: rarClass(f.rarity) }, f.name), ` · ${RARITY[f.rarity].name} · `, condBits(f), ` · ${fmtWeight(f.kg[0])}–${fmtWeight(f.kg[1])}`),
          h('div', { style: { color: 'var(--dim)' } }, f.desc), h('div', {}, `Caught ${j.n} · record ${fmtWeight(j.maxKg)} · first on day ${j.firstDay} · earned `, h('span', { class: 'money' }, fmtMoney(j.earned ?? 0))));
        else if (seen) detail.append(h('div', {}, h('b', { class: rarClass(f.rarity) }, f.name), ` · ${RARITY[f.rarity].name} · `, condBits(f)), h('div', { style: { color: 'var(--dim)' } }, 'You have heard of this one, or seen it get away. Not yet landed.'));
        else detail.append(h('div', {}, h('b', { class: rarClass(f.rarity) }, '???'), ` · ${RARITY[f.rarity].name} · `, hints && picky ? ['your naturalist suspects: ', condBits(f)] : [icon(METHOD_IC[f.method]), ' ' + f.method]), h('div', { style: { color: 'var(--dim)' } }, 'Not yet discovered.'));
      });
      grid.append(cell);
    }
    body.append(grid);
    el.append(body, detail);
  }

  // The animal journal and the relics, as two more tabs after the fishing zones.
  _extraTabs() {
    const s = G.s, out = [], tab = (id, label, sub) => h('div', { class: 'tab click' + (this.jzone === id ? ' on' : ''), onclick: () => { this.jzone = id; audio.play('click'); this._renderJournal(); } }, [label, h('small', {}, sub)]);
    if (this.g.quests.sketching || Object.keys(s.animals).length) out.push(tab('animals', 'Animals', `${Object.keys(s.animals).length}/${ANIMALS.length}`));
    if (s.relics.length) out.push(tab('relics', 'Relics', `${Math.min(s.relics.length, relicSlots())}/${relicSlots()} carried`));
    return out;
  }
  _renderPages(el) {
    const s = G.s, body = h('div', { class: 'body' }), grid = h('div', { class: 'jgrid' });
    const detail = h('div', { id: 'jdetail' });
    const cell = (ic, name, sub, on, hover) => { const c = h('div', { class: 'jcell click' + (on ? '' : ' unk') }, h('div', { style: { opacity: on ? 1 : 0.35, padding: '8px 0 2px' } }, (() => { const e = icon(ic); e.style.width = e.style.height = '34px'; return e; })()), h('div', { class: 'nm' }, name), h('div', { class: 'sub' }, sub)); c.addEventListener('mouseenter', () => { detail.innerHTML = ''; detail.append(...hover()); }); return c; };
    if (this.jzone === 'animals') {
      detail.append(h('span', { style: { color: 'var(--dim)' } }, 'Sail close to an animal at sea and it goes in here. Keep up with the ones on the move. Hover a page for details.'));
      for (const a of ANIMALS) {
        const e = s.animals[a.id];
        grid.append(cell('book', e ? a.name : '???', e ? `seen ×${e.n}` : a.where, !!e, () => e
          ? [h('div', {}, h('b', {}, a.name), ` · first seen on day ${e.day}`), h('div', { style: { color: 'var(--dim)' } }, a.note), h('div', {}, a.where)]
          : [h('div', {}, h('b', {}, '???')), h('div', { style: { color: 'var(--dim)' } }, 'An empty page. Pip has written a hint at the top: ' + a.where + '.')]));
      }
    } else {
      detail.append(h('span', { style: { color: 'var(--dim)' } }, `You carry ${relicSlots()} relic${relicSlots() > 1 ? 's' : ''}. More slots open up as the story goes on.`));
      s.relics.forEach((id, i) => {
        const r = RELICS[id]; if (!r) return;
        const c = cell(r.icon, r.name, i < relicSlots() ? r.perk : 'In your sea chest · click to carry', true, () => [h('div', {}, h('b', {}, r.name), ' · ', r.perk), h('div', { style: { color: 'var(--dim)' } }, r.desc)]);
        // one in the sea chest swaps places with the last one carried
        if (i >= relicSlots()) c.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const k = relicSlots() - 1; [s.relics[k], s.relics[i]] = [s.relics[i], s.relics[k]];
          G.dirty = true; saveGame(); this.g.onBoatChanged(); audio.play('equip'); this._renderJournal();
        });
        grid.append(c);
      });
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
    this.cargo = h('div', { id: 'cargo', class: 'frame click', style: { width: '480px' }, onclick: () => this.closeCargo() },
      h('h3', {}, `${G.s.boat ? `Hold · ${Math.ceil(holdUsed())} / ${st.holdCap}` : ''}${G.s.boat && basketUsed() ? '  ·  ' : ''}${!G.s.boat || basketUsed() ? `Basket · ${Math.ceil(basketUsed())} / ${BASKET_CAP}` : ''}`),
      Object.keys(G.s.cargo).length ? h('div', { class: 'list' }, Object.entries(G.s.cargo).map(([id, n]) => h('div', { class: 'li' }, icon(CARGO[id].icon), h('span', {}, `${n}× ${CARGO[id].name}`), h('span', { style: { color: 'var(--dim)' } }, 'cargo'), h('span', {})))) : null,
      groups.length ? h('div', { class: 'list', style: { maxHeight: 'calc(var(--sh, 100vh) * 0.56)' } }, groups.map((gr) => h('div', { class: 'li' }, loadFishThumb(h('img', { class: 'px' }), gr.sp.id), h('span', { class: rarClass(gr.sp.rarity) }, `${gr.items.length}× ${gr.sp.name}`), h('span', { style: { color: 'var(--dim)' } }, fmtWeight(gr.kg)), h('span', { class: 'money' }, fmtMoney(gr.val))))) : h('div', { class: 'note' }, 'Empty. Not even a sardine.'),
      h('div', { class: 'total' }, h('span', {}, 'Worth at market'), h('b', { class: 'money' }, fmtMoney(groups.reduce((a, gr) => a + gr.val, 0)))),
      h('div', { class: 'cont', style: { textAlign: 'center' } }, 'TAB / click to close'));
    this.layer.append(this.cargo);
    audio.play('open');
  }
  closeCargo() { this.cargo?.remove(); this.cargo = null; }

  // ===========================================================================
  // Pause / settings
  // ===========================================================================
  // Volume, sound set, pixel size and screen shake: the same rows in the pause menu and on the start menu.
  _settingsRows() {
    const g = this.g, set = G.s.settings;
    const slider = (label, key) => h('div', { class: 'rowx' }, h('label', {}, label), h('input', { type: 'range', min: 0, max: 100, value: Math.round(set[key] * 100), class: 'click', oninput: (e) => { set[key] = e.target.value / 100; g.applySettings(); }, onchange: () => saveGame() }));
    const scaleBtns = h('div', { class: 'seg' });
    const drawScale = () => { scaleBtns.innerHTML = ''; for (const v of [0, 1.5, 2, 3, 4]) scaleBtns.append(this._btn(v ? v + '×' : 'Max', () => { set.scale = v; g.applySettings(); saveGame(); drawScale(); }, 'small' + ((set.scale > 0 ? set.scale : 0) === v ? ' gold' : ''))); };
    drawScale();
    const soundBtns = h('div', { class: 'seg' });
    const drawSounds = () => { soundBtns.innerHTML = ''; for (const [v, label] of [[1, 'Recorded'], [0, 'Synth']]) soundBtns.append(this._btn(label, () => { set.sounds = v; g.applySettings(); saveGame(); drawSounds(); audio.play('coin'); }, 'small' + ((set.sounds === 0 ? 0 : 1) === v ? ' gold' : ''))); };
    drawSounds();
    const shakeBtn = this._btn(set.shake ? 'On' : 'Off', () => { set.shake = set.shake ? 0 : 1; shakeBtn.textContent = set.shake ? 'On' : 'Off'; saveGame(); }, 'small');
    return [
      slider('Master volume', 'master'), slider('Sound effects', 'sfx'), slider('Music', 'music'), slider('Ambience', 'ambience'),
      h('div', { class: 'rowx' }, h('label', {}, 'Sound set'), soundBtns),
      h('div', { class: 'rowx' }, h('label', {}, 'Pixel size'), scaleBtns),
      h('div', { class: 'rowx' }, h('label', {}, 'Screen shake'), shakeBtn),
    ];
  }
  togglePause() { if (this.pause) this.closePause(); else this.openPause(); }
  openPause() {
    if (this.pause) return;
    const g = this.g;
    const ta = h('textarea', { class: 'click', placeholder: 'Paste a save code here and press Import…', spellcheck: 'false' });
    const msg = h('div', { class: 'msg' });
    this.shadeP = h('div', { id: 'shade', class: 'click', onclick: () => this.closePause() });
    this.pause = h('div', { id: 'pause', class: 'frame click' },
      h('h2', {}, g.coop.active ? 'Menu' : 'Paused'),
      this._settingsRows(),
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
      keyGrid(),
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } }, this._btn('Resume', () => this.closePause(), 'gold')));
    this.layer.append(this.shadeP, this.pause);
    root().classList.add('modal-open');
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

  closePause() { this.pause?.remove(); this.shadeP?.remove(); this.pause = null; if (!this.journal) root().classList.remove('modal-open'); saveGame(); audio.play('close'); }
}
