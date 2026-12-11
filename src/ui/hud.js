// In-game HUD: stats, clock, minimap, toolbar, hints, catch cards and the
// minigame overlays. Pure DOM + small 2D canvases on top of the WebGL view.

import { G, hasChart, hasCompass, boatStats, holdUsed, holdValue, basketUsed, BASKET_CAP, sizeClass, salePrice, activeRig, unlockedRigs, streakMult, FISH_BY_ID } from '../game/state.js';
import { RARITY, ZONES, zoneInfo } from '../data/zones.js';
import { WEATHER_INFO } from '../world/weather.js';
import { fishThumb, loadFishThumb } from './thumbs.js';
import { icon, ico, iconPath } from './icons.js';
import { bus } from '../game/bus.js';
import { PORTS } from '../data/story.js';
import { audio } from '../audio/audio.js';
import { fmtMoney, fmtWeight, clamp, lerp, cssHex } from '../util.js';

export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') { for (const [p, val] of Object.entries(v)) if (p.startsWith('--')) e.style.setProperty(p, val); else e.style[p] = val; }
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
export const root = () => document.getElementById('ui');
export const rarClass = (r) => 'r' + r;
export const hourText = (t) => { const hh = Math.floor(t), mm = Math.floor((t - hh) * 6) * 10; return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };

// A canvas that is drawn in CSS pixels but backed by enough real pixels to stay
// sharp when the UI is zoomed on a big or dense screen.
function hiCanvas(w, hgt, q = 3) {
  const cv = h('canvas', { width: w * q, height: hgt * q, style: { width: w + 'px', height: hgt + 'px' } });
  const c = cv.getContext('2d');
  c.setTransform(q, 0, 0, q, 0, 0);
  return [cv, c];
}
const rr = (c, x, y, w, hgt, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, hgt, Math.max(0, Math.min(r, w / 2, hgt / 2))); else c.rect(x, y, w, hgt); };
const disc = (c, x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fillStyle = fill; c.fill(); };
const WX_ICON = { clear: 'sun', cloudy: 'cloudsun', fog: 'fog', rain: 'rain', storm: 'storm', snow: 'snow' };
const MAP = 170;
// shop badges on the minimap: the colour of the shop's sign and an icon for what it sells
const SHOP_BADGES = {
  market: { icon: 'fish', col: '#2f7fb8' },
  shipyard: { icon: 'mallet', col: '#2f7f86' },
  tackle: { icon: 'rod', col: '#2f6f4a' },
  tavern: { icon: 'mug', col: '#9a3a32' },
  office: { icon: 'scroll', col: '#34506b' },
};

export class Hud {
  constructor(game) {
    this.g = game;
    const ui = root();
    this.el = h('div', { id: 'hud' });
    // the Saltwhistle light, seen from far off: a warm glow on the edge of the screen in its direction
    this.lhEl = h('div', { id: 'lh-glow', class: 'hidden' }, h('i'), h('span', {}, 'Saltwhistle Light'));
    this.el.append(this.lhEl);
    ui.append(this.el);
    this.money = h('span', { id: 'money' }, '$0');
    this.streakEl = h('span', { id: 'streak', class: 'hidden' });
    this.holdBar = h('div', { class: 'bar' }, h('i'), h('span'));
    this.hullBar = h('div', { class: 'bar' }, h('i'), h('span'));
    this.seaBar = h('div', { class: 'bar' }, h('i'), h('span'));
    this.seaState = h('div', { class: 'stat', title: 'Wave height against what your hull can take' }, icon('wave'), this.seaBar);
    this.questT = h('div', { class: 't' }); this.questX = h('div', { class: 'x' });
    this.quest = h('div', { id: 'quest', class: 'frame' }, this.questT, this.questX);
    this.bounties = h('div', { id: 'bounties', class: 'frame hidden' });
    this.el.append(h('div', { id: 'hud-left' }, h('div', { id: 'hud-tl', class: 'frame' },
      h('div', { class: 'stat cash', title: 'Money' }, icon('coin'), this.money, this.streakEl),
      h('div', { class: 'stat', title: 'Fish hold' }, icon('crate'), this.holdBar),
      h('div', { class: 'stat', title: 'Hull' }, icon('anchor'), this.hullBar),
      this.seaState), this.quest, this.bounties));
    this.clock = h('span', { class: 'time' }); this.wx = h('span', { class: 'wx' }); this.windArrow = h('span', { id: 'wind-arrow' }, icon('arrow')); this.dayEl = h('span', { class: 'day' });
    [this.mapCanvas, this.mapCtx] = hiCanvas(MAP, MAP, 3);
    this.zoneName = h('div', { id: 'zone-name', class: 'frame' });
    this.el.append(h('div', { id: 'hud-tr' },
      h('div', { id: 'clock', class: 'frame' }, this.dayEl, this.clock, this.wx, h('span', { class: 'wind', title: 'Wind' }, icon('wind'), this.windArrow)),
      this.mapEl = h('div', { id: 'minimap', class: 'frame' }, this.mapCanvas), this.zoneName));
    this.tools = {};
    const tool = (id, key, ic, label) => (this.tools[id] = h('div', { class: 'tool frame' }, h('kbd', {}, key), icon(ic), h('span', { class: 'lbl' }, label), h('div', { class: 'fillbar hidden' }, h('i'))));
    this.el.append(h('div', { id: 'toolbar' },
      tool('rod', 'SPACE', 'rod', 'Rod'),
      tool('rig', 'Q', 'lure', 'Standard'),
      tool('chum', 'C', 'pot', 'Chum'),
      tool('harpoon', '2', 'harpoon', 'Harpoon'),
      tool('net', 'N', 'net', 'Net'),
      tool('walk', 'F', 'walk', 'Walk'),
      tool('journal', 'J', 'book', 'Journal'),
      tool('chart', 'M', 'map', 'Chart'),
      tool('hold', 'TAB', 'crate', 'Hold')));
    this.prompt = h('div', { id: 'prompt', class: 'frame hidden' });
    this.hint = h('div', { id: 'hint' });
    this.banner = h('div', { id: 'banner' });
    this.toasts = h('div', { id: 'toasts' });
    this.bite = h('div', { id: 'bite', class: 'hidden' }, '!');
    this.warn = h('div', { id: 'warn', class: 'hidden' });
    this.floaters = h('div', { id: 'floaters' });
    this.qpop = h('div', { id: 'qpop' });
    this.el.append(this.prompt, this.hint, this.banner, this.toasts, this.floaters, this.bite, this.warn, this.qpop);

    // marine engine throttle lever gauge (shown at sea on motorized boats)
    [this.thrCanvas, this.thrCtx] = hiCanvas(112, 152, 3);
    this.thrEl = h('div', { id: 'throttle', class: 'frame hidden' }, this.thrCanvas);
    this.crewPops = h('div', { id: 'crew-pops' });
    this.el.append(this.thrEl, this.crewPops);

    // reel minigame
    [this.mgCanvas, this.mgCtx] = hiCanvas(126, 314, 3);
    this.mgName = h('div'); this.mgQte = h('div', { class: 'qte' }); this.mgInfo = h('div', { style: { color: 'var(--dim)' } });
    this.mg = h('div', { id: 'mg', class: 'frame hidden' }, this.mgCanvas, h('div', { class: 'side' }, this.mgName, this.mgQte, this.mgInfo));
    // horizontal minigames (harpoon fight, net haul, cast power)
    [this.mghCanvas, this.mghCtx] = hiCanvas(420, 52, 3);
    this.mghT = h('div', { class: 't' }); this.mghS = h('div', { style: { fontSize: '14px', color: 'var(--dim)', minHeight: '18px' } });
    this.mgh = h('div', { id: 'mg-h', class: 'frame hidden' }, this.mghT, this.mghCanvas, this.mghS);
    this.el.append(this.mg, this.mgh);
    this.cardQueue = []; this.card = null; this.cardT = 0;
    this.hintT = 0; this.bannerT = 0; this.lastMoney = -1; this.mapT = 0; this.slow = 0;

    bus.on('hint', (msg) => this.showHint(msg));
    bus.on('catch', (c) => this.queueCard(c));
    bus.on('crewCatch', (c) => this.showCrewCatch(c));
    bus.on('netHaul', (r) => this.showHaul(r));
    bus.on('netIn', (f) => this.showCrewCatch({ sp: f.sp, kg: f.kg, label: `Into the net · ${f.n} / ${f.cap}` }, 2.8));
    bus.on('bite', () => { this.biteT = 1.2; });
    bus.on('fishState', (s) => { if (s !== 'bite') this.biteT = 0; });
  }

  show(v) { this.el.classList.toggle('hidden', !v); }

  showHint(msg, time = 3.2) { this.hint.innerHTML = msg; this.hint.classList.add('show'); this.hintT = time; }
  showBanner(small, big, sub, time = 3.5) {
    this.banner.innerHTML = '';
    this.banner.append(h('div', { class: 'small' }, small), h('div', { class: 'big' }, big), h('div', { class: 'sub' }, sub ?? ''));
    this.banner.classList.add('show'); this.bannerT = time;
    this.qpop.classList.remove('show');
  }
  toast(html, time = 4.5) {
    const t = h('div', { class: 'toast frame', html });
    this.toasts.append(t);
    while (this.toasts.children.length > 5) this.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 500); }, time * 1000);
  }
  showCrewCatch(c, time = 5.2) {
    const r = RARITY[c.sp.rarity] ?? RARITY[0];
    const badge = c.isNew ? h('span', { class: 'tag new' }, 'NEW') : c.record ? h('span', { class: 'tag rec' }, 'RECORD') : null;
    const val = c.item ? salePrice(c.item) : 0;
    const img = h('img', { class: 'px', alt: c.sp.name });
    loadFishThumb(img, c.sp.id, false);
    const pop = h('div', { class: 'crew-pop frame', style: { '--rc': r.color } },
      h('div', { class: 'thumb' }, img),
      h('div', { class: 'meta' },
        h('div', { class: 'who' }, c.label ?? `${c.who} caught`, badge),
        h('div', { class: `sp ${rarClass(c.sp.rarity)}` }, c.sp.name),
        h('div', { class: 'stats' }, h('span', {}, fmtWeight(c.kg)), val > 0 ? h('span', { class: 'val' }, fmtMoney(val)) : null)));
    this.crewPops.append(pop);
    while (this.crewPops.children.length > 3) this.crewPops.firstChild.remove();
    setTimeout(() => { pop.classList.add('out'); setTimeout(() => pop.remove(), 480); }, time * 1000);
  }
  floater(text, x, y, color = '#fff') {
    const z = this.uiScale ?? 1;
    const f = h('div', { class: 'floater', style: { left: x / z + 'px', top: y / z + 'px', color } }, text);
    this.floaters.append(f);
    setTimeout(() => f.remove(), 1400);
  }
  // A line that slides in under the banner when the quest log changes.
  questPop(small, big) {
    this.qpop.innerHTML = '';
    if (small) this.qpop.append(h('div', { class: 'small' }, small));
    this.qpop.append(h('div', { class: small ? 'big' : 'step' }, big));
    this.qpop.classList.remove('show'); void this.qpop.offsetWidth; this.qpop.classList.add('show');
    this.quest.classList.remove('bump'); void this.quest.offsetWidth; this.quest.classList.add('bump');
  }
  floatAtShip(text, color) {
    const p = this.g.gfx.worldToScreen(this.g.rig.playerWorld(undefined, 2.5));
    this.floater(text, p.x + (Math.random() - 0.5) * 40, p.y, color);
  }

  // ---- catch cards -----------------------------------------------------------
  queueCard(c) { this.cardQueue.push(c); }
  get cardOpen() { return !!this.card || this.cardQueue.length > 0; }
  _openCard(c) {
    const { sp, kg, item } = c, r = RARITY[sp.rarity], sc = sizeClass(sp, kg);
    const tags = [];
    if (c.isNew) tags.push(h('span', { class: 'tag new' }, 'NEW SPECIES'));
    else if (c.record) tags.push(h('span', { class: 'tag rec' }, 'NEW RECORD'));
    if (sc === 2) tags.push(h('span', { class: 'tag big' }, 'TROPHY SIZE')); else if (sc === 1) tags.push(h('span', { class: 'tag big' }, 'LARGE'));
    if (c.perfect) tags.push(h('span', { class: 'tag perf' }, 'PERFECT CAST'));
    if ((c.streak ?? 0) >= 2) tags.push(h('span', { class: 'tag streak' }, `STREAK ×${Math.min(6, c.streak)} +${Math.round((streakMult(c.streak) - 1) * 100)}%`));
    if (sp.hostile) tags.push(h('span', { class: 'tag bad' }, 'MONSTER'));
    if (!c.ok) tags.push(h('span', { class: 'tag bad' }, 'HOLD FULL — RELEASED'));
    if (c.dropped?.length) tags.push(h('span', { class: 'tag' }, `threw back ${c.dropped.length} cheaper fish`));
    this.card = h('div', { id: 'card', class: `frame click rar${sp.rarity}`, style: { '--rc': r.color }, onclick: () => this.closeCard() },
      h('div', { class: `rar ${rarClass(sp.rarity)}` }, r.name),
      h('div', { class: 'pic' }, sp.rarity >= 2 ? h('div', { class: 'rays' }) : null, h('img', { class: 'px', src: fishThumb(sp.id, true) })),
      h('div', { class: `name ${rarClass(sp.rarity)}` }, sp.name),
      h('div', { class: 'tags' }, tags),
      h('div', { class: 'row' }, h('span', {}, icon('weight'), ' ' + fmtWeight(kg)), h('span', { class: 'money' }, icon('coin'), ' ' + fmtMoney(salePrice(item)))),
      h('div', { class: 'desc' }, sp.desc),
      h('div', { class: 'cont' }, 'SPACE / click to continue'));
    this.el.append(this.card);
    this.cardT = 0;
    this.cardAuto = sp.rarity === 0 && !c.isNew ? 2.2 : sp.rarity <= 1 && !c.isNew ? 3.5 : 0;
    audio.play('catch' + sp.rarity);
    if (c.isNew) audio.play('newspecies', { delay: [0.25, 0.4, 0.6, 0.9, 1.6, 2.4][sp.rarity] });
    else if (c.record) audio.play('record', { delay: 0.4 });
    if (sp.rarity >= 3) { this.g.gfx.post.uniforms.uFlash.value = 0.5; this.g.flashHold = 0.5; }
  }
  closeCard() {
    if (!this.card || this.cardT < 0.35) return false;
    this.card.remove(); this.card = null;
    audio.play('click');
    return true;
  }
  showHaul(r) {
    if (r.auto) {
      const val = r.caught.reduce((a, c) => a + c.item.val, 0);
      const best = r.caught.reduce((a, c) => Math.max(a, c.sp.rarity), 0);
      const news = r.caught.filter((c) => c.isNew).length;
      this.toast(`${ico('net')} Crew hauled the net: <b>${r.caught.length}</b> fish, <span class="money">${fmtMoney(val)}</span>${best >= 2 ? ` · best: <b class="${rarClass(best)}">${RARITY[best].name}</b>` : ''}${news ? ` <span class="tag new">${news} NEW</span>` : ''}`);
      return;
    }
    this.haul?.remove();
    const groups = new Map();
    for (const c of r.caught) { const g = groups.get(c.sp.id) ?? { sp: c.sp, n: 0, val: 0, isNew: false }; g.n++; g.val += c.item.val; g.isNew ||= c.isNew; groups.set(c.sp.id, g); }
    const list = [...groups.values()].sort((a, b) => b.sp.rarity - a.sp.rarity || b.val - a.val);
    const total = r.caught.reduce((a, c) => a + c.item.val, 0);
    const best = list[0]?.sp.rarity ?? 0;
    this.haul = h('div', { id: 'haul', class: 'frame click', onclick: () => { this.haul.remove(); this.haul = null; } },
      h('h3', {}, `Net hauled — ${r.caught.length} fish`),
      h('div', { class: 'note' }, r.bonus > 1.05 ? `Clean haul! +${Math.round((r.bonus - 1) * 100)}% catch` : r.bonus < 0.95 ? `Sloppy winching… ${Math.round((r.bonus - 1) * 100)}% catch` : 'A steady haul.', r.full ? ' The hold is full!' : ''),
      h('div', { class: 'list' }, list.map((g) => h('div', { class: 'li' }, h('img', { class: 'px', src: fishThumb(g.sp.id) }), h('span', { class: rarClass(g.sp.rarity) }, `${g.n}× ${g.sp.name}`), g.isNew ? h('span', { class: 'tag new' }, 'NEW') : null, h('span', { class: 'money' }, fmtMoney(g.val))))),
      h('div', { class: 'total' }, h('span', {}, 'Total'), h('b', { class: 'money' }, fmtMoney(total))),
      h('div', { class: 'cont', style: { textAlign: 'center' } }, 'SPACE / click to continue'));
    this.el.append(this.haul);
    this.haulT = 0;
    audio.play('catch' + Math.min(best, 3));
  }
  // returns true if the action press was consumed by a popup
  consumeAction() {
    if (this.card) return this.closeCard() || true;
    if (this.haul && this.haulT > 0.3) { this.haul.remove(); this.haul = null; audio.play('click'); return true; }
    return !!this.haul;
  }

  // ---- per frame ---------------------------------------------------------------
  update(dt) {
    const g = this.g, s = G.s, ship = g.ship, st = ship.stats;
    if (this.card) { this.cardT += dt; if (this.cardAuto && this.cardT > this.cardAuto) { this.card.remove(); this.card = null; } }
    else if (this.cardQueue.length) this._openCard(this.cardQueue.shift());
    if (this.haul) { this.haulT += dt; if (this.haulT > 9) { this.haul.remove(); this.haul = null; } }
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.hint.classList.remove('show'); }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner.classList.remove('show'); }

    if (s.money !== this.lastMoney) {
      if (this.lastMoney >= 0 && s.money > this.lastMoney) { this.money.classList.remove('bump'); void this.money.offsetWidth; this.money.classList.add('bump'); }
      this.lastMoney = s.money; this.money.textContent = fmtMoney(s.money);
    }
    this.slow -= dt;
    if (this.slow <= 0) {
      this.slow = 0.2;
      const bk = g.ashore, used = bk ? basketUsed() : holdUsed(), cap = bk ? BASKET_CAP : st.holdCap;
      this.holdBar.firstChild.style.width = clamp((used / cap) * 100, 0, 100) + '%';
      this.holdBar.firstChild.style.background = used >= cap - 0.5 ? 'var(--bad)' : used > cap * 0.8 ? 'var(--warn)' : '#4fb4ff';
      this.holdBar.lastChild.textContent = `${bk ? 'Basket ' : ''}${Math.ceil(used)}/${cap} · ${fmtMoney(bk ? G.s.hold.reduce((a, h) => a + (h.bk ? h.val : 0), 0) : holdValue())}`;
      if (this._bk !== bk) { this._bk = bk; this.holdBar.parentElement.title = bk ? 'Your basket (the boat\'s hold stays aboard)' : 'Fish hold'; }
      this.hullBar.firstChild.style.width = s.hp * 100 + '%';
      this.hullBar.firstChild.style.background = s.hp < 0.3 ? 'var(--bad)' : s.hp < 0.6 ? 'var(--warn)' : 'var(--good)';
      this.hullBar.lastChild.textContent = `${Math.ceil(s.hp * st.hpMax)}/${st.hpMax}`;
      const r = ship.rough;
      const [label, col] = r < 0.45 ? ['Calm', '#3fb6a8'] : r < 0.75 ? ['Choppy', '#8fbf4a'] : r < 1 ? ['Rough', 'var(--warn)'] : r < 1.3 ? ['Dangerous!', 'var(--bad)'] : ['DEADLY!', '#ff2a2a'];
      this.seaBar.firstChild.style.width = clamp(r / 1.3, 0.05, 1) * 100 + '%';
      this.seaBar.firstChild.style.background = col;
      this.seaBar.lastChild.textContent = `${label} · ${Math.max(0.1, g.sea.amp).toFixed(1)} / ${st.wave.toFixed(1)} m`;
      // the quest in the corner
      const ob = g.quests.objective(), ashore = g.mode === 'town';
      const qk = ob.title + '|' + ob.text + '|' + (ob.of ? ob.n + '/' + ob.of : '') + '|' + (ob.where ?? '');
      if (qk !== this._qk) {
        this._qk = qk;
        this.questT.textContent = ob.title;
        this.questX.innerHTML = '';
        this.questX.append(ob.text, ob.of ? h('b', { class: ob.n >= ob.of ? 'ok' : '' }, ` ${ob.n}/${ob.of}`) : '', ob.where ? h('div', { class: 'where' }, icon('compass'), ob.where) : '');
      }
      // streak badge
      const stk = s.streak ?? 0;
      const stkKey = stk >= 2 ? `×${Math.min(6, stk)}` : '';
      if (stkKey !== this._stkKey) {
        this._stkKey = stkKey;
        this.streakEl.classList.toggle('hidden', !stkKey);
        if (stkKey) this.streakEl.textContent = `STREAK ${stkKey}`;
      }
      // parallel fishing bounties (visible once Harbour Office is open)
      const showB = !!(s.open?.office && s.contracts?.length);
      this.bounties.classList.toggle('hidden', !showB);
      if (showB) {
        const bk2 = s.contracts.map((c) => `${c.id}:${c.have}/${c.need}:${s.hold.filter((it) => it.id === c.id).length}`).join('|');
        if (bk2 !== this._bkey) {
          this._bkey = bk2;
          this.bounties.innerHTML = '';
          this.bounties.append(h('div', { class: 't' }, icon('scroll'), ' BOUNTIES'));
          for (const c of s.contracts) {
            const sp = FISH_BY_ID[c.id]; if (!sp) continue;
            const inH = s.hold.filter((it) => it.id === c.id).length;
            const done = c.have + inH >= c.need;
            this.bounties.append(h('div', { class: 'brow' + (done ? ' ready' : '') },
              h('span', { class: 'bn ' + rarClass(sp.rarity) }, sp.name),
              h('span', { class: 'bc' }, `${Math.min(c.need, c.have + inH)}/${c.need}`),
              h('span', { class: 'bm' }, fmtMoney(c.reward))));
          }
        }
      }
      if (ashore !== this._ashore) {
        this._ashore = ashore;
        this.seaState.classList.toggle('hidden', ashore);
        this.hullBar.parentNode.classList.toggle('hidden', ashore || !s.boat);
        for (const id of ['harpoon', 'net', 'walk', 'chum']) this.tools[id].classList.toggle('hidden', ashore);
      }
      this.clock.textContent = hourText(s.time);
      this.dayEl.textContent = 'Day ' + s.day;
      const wi = WEATHER_INFO[g.weather.type];
      const nightSky = g.weather.night > 0.6;
      const wxIc = nightSky && g.weather.type === 'clear' ? 'moon' : nightSky && g.weather.type === 'cloudy' ? 'cloud' : WX_ICON[g.weather.type] ?? 'cloud';
      const wxName = nightSky && g.weather.type === 'cloudy' ? 'Cloudy' : wi.name;
      if (this._wx !== wxIc + wxName) { this._wx = wxIc + wxName; this.wx.innerHTML = ico(wxIc) + wxName; }
      // screen-space wind arrow: world angle -> isometric screen angle
      const wx = Math.sin(g.weather.windDir), wz = Math.cos(g.weather.windDir);
      const sx = (wx - wz) * 0.7071, sy = (wx + wz) * 0.7071 * 0.62;
      this.windArrow.style.transform = `rotate(${Math.atan2(sy, sx)}rad)`;
      const zi = g.world.info;
      this.zoneName.textContent = Math.hypot(g.at.x, g.at.z) < 120 ? 'Saltwhistle Harbour' : zi.zone.name;
      this.warn.classList.toggle('hidden', ashore || !(r > 1 || s.hp < 0.25 || ship.atEdge));
      const wt = ship.atEdge ? 'THE EDGE OF THE CHARTS' : s.hp < 0.25 ? 'HULL CRITICAL — RETURN TO HARBOUR' : 'WAVES TOO BIG FOR THIS HULL';
      if (this._warn !== wt) { this._warn = wt; this.warn.innerHTML = ico('warn') + ' ' + wt; }
      // toolbar
      const T = this.tools;
      T.rod.classList.toggle('on', g.fishing.active);
      T.harpoon.classList.toggle('on', g.hunt.active); T.harpoon.classList.toggle('na', !st.harpoon);
      T.net.classList.toggle('on', g.nets.out); T.net.classList.toggle('na', !st.net);
      T.walk.classList.toggle('on', ship.pl.mode !== 'helm');
      T.chart.classList.toggle('hidden', !hasChart());   // no chart to open before Amos hands it over (quest 12)
      T.rod.classList.toggle('na', !s.rod);
      // active rig pill (shown once 2+ rigs are unlocked)
      const rig = activeRig(), rigsOn = unlockedRigs().length > 1 && s.rod;
      T.rig.classList.toggle('hidden', !rigsOn);
      if (rigsOn) {
        T.rig.classList.toggle('on', rig.id !== 'standard');
        if (this._rigLbl !== rig.short) { this._rigLbl = rig.short; T.rig.querySelector('.lbl').textContent = rig.short; T.rig.querySelector('.ic').style.color = rig.col; }
      }
      // chum toss pill (shown at sea once Feather Jig / lure tier 3 unlocked)
      const chumOn = !ashore && (s.up?.lure ?? 0) >= 3;
      T.chum.classList.toggle('hidden', !chumOn);
      if (chumOn) {
        const cd = Math.ceil(g.chumCd ?? 0);
        T.chum.classList.toggle('na', cd > 0);
        T.chum.classList.toggle('on', !!g.world.chumSpot);
        const clbl = cd > 0 ? `${cd}s` : 'Chum';
        if (this._chumLbl !== clbl) { this._chumLbl = clbl; T.chum.querySelector('.lbl').textContent = clbl; }
      }
      const wl = ship.pl.mode === 'helm' ? 'Walk' : 'Helm';
      if (this._walk !== wl) { this._walk = wl; T.walk.querySelector('.lbl').textContent = wl; T.walk.querySelector('.ic').replaceWith(icon(wl === 'Walk' ? 'walk' : 'helm')); }
      const fb = T.net.querySelector('.fillbar');
      fb.classList.toggle('hidden', !g.nets.out);
      if (g.nets.out && st.net) fb.firstChild.style.width = (g.nets.fill / st.net.cap) * 100 + '%';
    }
    // bite marker
    if (this.biteT > 0 && g.fishing.state === 'bite') {
      const p = g.gfx.worldToScreen(g.fishing.bobber.position);
      const z = this.uiScale ?? 1;
      this.bite.style.left = p.x / z + 'px'; this.bite.style.top = p.y / z + 'px';
      this.bite.classList.remove('hidden');
    } else this.bite.classList.add('hidden');

    this._throttle();
    this._minigames();
    this._lighthouse();
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.066; this._minimap(); }
  }

  // The lighthouse is how you find home before you have a compass, and it stays useful after. When it is off the
  // screen, a glow sits on the edge of the screen where it would be, fading out by about 1.6 km (brighter at night).
  _lighthouse() {
    const g = this.g, lh = g.harbor.places?.lighthouse, el = this.lhEl;
    const d = lh ? Math.hypot(lh.x - g.ship.x, lh.z - g.ship.z) : 0;
    const show = !!lh && g.mode === 'sea' && !g.sinking && d < 1600 && !g.panels.open;
    if (!show) { if (!el.classList.contains('hidden')) el.classList.add('hidden'); return; }
    const v = (this._lhV ??= new (g.gfx.target.constructor)()).set(lh.x, 14, lh.z);
    const z = this.uiScale ?? 1, p = g.gfx.worldToScreen(v, this._lhP ??= { x: 0, y: 0 });
    p.x /= z; p.y /= z;
    const W = innerWidth / z, H = innerHeight / z, m = 76;
    if (p.x > 0 && p.x < W && p.y > 0 && p.y < H) { el.classList.add('hidden'); return; }   // in view: you can see it
    const cx = W / 2, cy = H / 2, dx = p.x - cx, dy = p.y - cy;
    const t = Math.min((W / 2 - m) / Math.max(1e-3, Math.abs(dx)), (H / 2 - m) / Math.max(1e-3, Math.abs(dy)));
    el.classList.remove('hidden');
    el.style.transform = `translate(${cx + dx * t}px, ${cy + dy * t}px)`;
    el.style.opacity = (clamp(1 - (d - 250) / 1350, 0.15, 1) * (0.6 + 0.4 * (g.weather.night ?? 0))).toFixed(2);
  }

  _throttle() {
    const g = this.g, ship = g.ship;
    const show = g.mode === 'sea' && ship.hasEngine && g.coop.aboard == null && !g.sinking;
    this.thrEl.classList.toggle('hidden', !show);
    if (!show) return;

    const lev = clamp(ship.lever ?? 0, -0.45, 1);
    const thr = clamp(ship.throttle ?? 0, -0.45, 1);
    const kts = Math.abs(ship.speed) * 1.94384;
    const cruise = ship.pl.mode !== 'helm' && Math.abs(lev) >= 0.02;

    // Redraw only when values visibly change
    const key = `${Math.round(lev * 100)}|${Math.round(thr * 100)}|${Math.round(kts * 10)}|${cruise ? 1 : 0}`;
    if (key === this._thrKey) return;
    this._thrKey = key;

    const c = this.thrCtx, W = 112, H = 152;
    c.clearRect(0, 0, W, H);

    // Header: THROTTLE or CRUISE pill when walking on deck with engine engaged
    c.font = '800 10px system-ui, -apple-system, sans-serif';
    c.textAlign = 'center';
    if (cruise) {
      rr(c, 16, 2, W - 32, 15, 7);
      c.fillStyle = 'rgba(255, 207, 92, 0.2)';
      c.fill();
      c.strokeStyle = 'rgba(255, 207, 92, 0.72)';
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = '#ffcf5c';
      c.fillText('CRUISING', W / 2, 12.5);
    } else {
      c.fillStyle = 'rgba(182, 205, 232, 0.78)';
      c.fillText('THROTTLE', W / 2, 12);
    }

    // Track geometry: forward [0..1] takes upper 66%, reverse [0..-0.45] takes lower 34%
    const tx = 31, topY = 24, botY = 114, zeroY = 85;
    const yOf = (v) => v >= 0 ? lerp(zeroY, topY, v) : lerp(zeroY, botY, -v / 0.45);
    const levY = yOf(lev), thrY = yOf(thr);

    // Recessed metal binnacle housing around track
    rr(c, tx - 9, topY - 4, 18, botY - topY + 8, 9);
    const housing = c.createLinearGradient(tx - 9, 0, tx + 9, 0);
    housing.addColorStop(0, '#0a1424');
    housing.addColorStop(0.5, '#13233b');
    housing.addColorStop(1, '#08111f');
    c.fillStyle = housing;
    c.fill();
    c.strokeStyle = 'rgba(165, 198, 235, 0.25)';
    c.lineWidth = 1;
    c.stroke();

    // Inner vertical slot
    rr(c, tx - 3.5, topY, 7, botY - topY, 3.5);
    c.fillStyle = '#060c16';
    c.fill();

    // Active power bar from neutral (zeroY) to current engine output (thrY)
    if (Math.abs(thrY - zeroY) > 0.8) {
      const y0 = Math.min(zeroY, thrY), hBar = Math.abs(thrY - zeroY);
      rr(c, tx - 2.5, y0, 5, hBar, 2.5);
      if (thr >= 0) {
        const fg = c.createLinearGradient(0, zeroY, 0, topY);
        fg.addColorStop(0, '#3ab6c8');
        fg.addColorStop(0.65, '#68d391');
        fg.addColorStop(1, '#ffcf5c');
        c.fillStyle = fg;
      } else {
        c.fillStyle = '#e85a50';
      }
      c.fill();
    }

    // Nautical detent ticks and gear labels
    const notches = [
      { v: 1.0, lbl: 'FULL', col: '#ffcf5c' },
      { v: 0.5, lbl: 'HALF', col: '#86e6ff' },
      { v: 0.25, lbl: 'SLOW', col: '#86e6ff' },
      { v: 0.0, lbl: 'STOP', col: '#e8eef8', major: true },
      { v: -0.45, lbl: 'REV', col: '#ff7b72' },
    ];
    let activeIdx = 3, bestD = 9;
    notches.forEach((n, i) => { const d = Math.abs(lev - n.v); if (d < bestD) { bestD = d; activeIdx = i; } });

    c.textAlign = 'left';
    notches.forEach((n, i) => {
      const ny = yOf(n.v), on = i === activeIdx;
      c.strokeStyle = on ? n.col : n.major ? 'rgba(220, 234, 248, 0.55)' : 'rgba(155, 185, 220, 0.32)';
      c.lineWidth = n.major || on ? 1.8 : 1;
      c.beginPath();
      c.moveTo(tx + 11, ny);
      c.lineTo(tx + (n.major ? 21 : 17), ny);
      c.stroke();
      c.font = (on ? '800' : '700') + ' 10px system-ui, -apple-system, sans-serif';
      c.fillStyle = on ? n.col : 'rgba(176, 198, 224, 0.62)';
      c.fillText(n.lbl, tx + 24, ny + 3.5);
    });

    // Lever shaft & 3D marine T-handle knob at levY
    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.55)';
    c.shadowBlur = 5;
    c.shadowOffsetY = 2;
    // Brass arm collar in slot
    rr(c, tx - 5, levY - 3, 10, 6, 3);
    c.fillStyle = '#c89e4b';
    c.fill();
    // Horizontal marine T-grip handle
    rr(c, tx - 21, levY - 5.5, 34, 11, 5.5);
    const grip = c.createLinearGradient(0, levY - 5.5, 0, levY + 5.5);
    if (lev < -0.02) {
      grip.addColorStop(0, '#ff8e84');
      grip.addColorStop(0.5, '#d6453d');
      grip.addColorStop(1, '#7d1e1a');
    } else if (lev > 0.88) {
      grip.addColorStop(0, '#ffe394');
      grip.addColorStop(0.5, '#e2a93b');
      grip.addColorStop(1, '#8c5d16');
    } else {
      grip.addColorStop(0, '#f2f6fb');
      grip.addColorStop(0.45, '#b6c7dc');
      grip.addColorStop(1, '#586d88');
    }
    c.fillStyle = grip;
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    c.lineWidth = 1;
    c.stroke();
    c.restore();

    // Brass end cap on handle
    disc(c, tx - 16, levY, 2.5, '#f6d478');
    disc(c, tx + 8, levY, 2.2, '#24354c');

    // Bottom readout: knots + W/S key hint
    c.strokeStyle = 'rgba(155, 190, 230, 0.16)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(8, 124); c.lineTo(W - 8, 124); c.stroke();

    c.textAlign = 'left';
    c.font = '800 13px system-ui, -apple-system, sans-serif';
    c.fillStyle = lev < -0.02 ? '#ff8b82' : lev > 0.02 ? '#f3f7fc' : 'rgba(195, 212, 232, 0.72)';
    c.fillText(`${kts.toFixed(1)} kt`, 10, 143);

    c.textAlign = 'right';
    c.font = '700 10px system-ui, -apple-system, sans-serif';
    c.fillStyle = 'rgba(170, 195, 224, 0.65)';
    c.fillText(cruise ? 'F helm' : 'W / S', W - 10, 142);
  }

  setPrompt(html) {
    if (html === this._prompt) return;
    this._prompt = html;
    this.prompt.classList.toggle('hidden', !html);
    if (html) this.prompt.innerHTML = html;
  }

  // ---- minigame drawing ----------------------------------------------------------
  _minigames() {
    const g = this.g, m = g.fishing.mg;
    this.mg.classList.toggle('hidden', !m);
    this.mg.classList.toggle('danger', !!(m && m.stress > 0.72));
    const well = 'rgba(8,15,28,0.78)', rim = 'rgba(170,205,245,0.45)';
    if (m) {
      const c = this.mgCtx, W = 126, H = 314, top = 6, bot = H - 20, span = bot - top, tx = 4, tw = 62;
      c.clearRect(0, 0, W, H);
      const y = (v) => top + (1 - v) * span;
      // the water column
      const water = c.createLinearGradient(0, top, 0, bot); water.addColorStop(0, '#3d98c8'); water.addColorStop(1, '#0d2c4c');
      rr(c, tx, top, tw, span, 12); c.fillStyle = water; c.fill();
      c.save(); c.clip();
      c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 1;
      for (let i = 1; i < 8; i++) { const yy = top + (span * i) / 8; c.beginPath(); c.moveTo(tx, yy); c.lineTo(tx + (i % 2 ? 7 : 13), yy); c.stroke(); }
      // catch zone
      const zh = m.zone * span, zy = y(m.p) - zh / 2;
      rr(c, tx + 4, zy, tw - 8, zh, 9);
      c.fillStyle = m.inZone ? 'rgba(120,255,150,0.45)' : 'rgba(235,245,255,0.2)'; c.fill();
      c.lineWidth = 2.5; c.strokeStyle = m.inZone ? '#baffc6' : 'rgba(255,255,255,0.9)'; c.stroke();
      fishGlyph(c, tx + tw / 2, y(m.f), 40, m.frenzy > 0 ? '#ff5d5d' : cssHex(m.sp.colA));
      if (m.flash) { c.fillStyle = m.flash > 0 ? `rgba(120,255,140,${m.flash * 0.4})` : `rgba(255,80,80,${-m.flash * 0.4})`; c.fillRect(tx, top, tw, span); }
      c.restore();
      rr(c, tx, top, tw, span, 12); c.lineWidth = 1.5; c.strokeStyle = rim; c.stroke();
      // catch progress and line stress
      const gauge = (x, v, col, lbl) => {
        rr(c, x, top, 18, span, 8); c.fillStyle = well; c.fill();
        c.save(); c.clip();
        const gh = clamp(v, 0, 1) * span;
        c.fillStyle = col; c.fillRect(x, bot - gh, 18, gh);
        c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(x + 3, bot - gh, 3, gh);
        c.restore();
        rr(c, x, top, 18, span, 8); c.lineWidth = 1; c.strokeStyle = rim; c.stroke();
        c.font = '800 8.5px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top';
        c.fillStyle = 'rgba(182, 205, 232, 0.8)'; c.fillText(lbl, x + 9, bot + 5);
      };
      const progCol = m.progress > 0.75 ? '#6fdc7a' : m.progress > 0.3 ? '#ffcf5c' : '#ff6464';
      gauge(76, m.progress, progCol, 'REEL');
      gauge(102, m.stress, m.stress > 0.75 ? (Math.floor(performance.now() / 80) % 2 ? '#fff' : '#ff3030') : m.stress > 0.45 ? '#ffb84a' : '#7de8ff', 'LINE');
      c.font = '800 8.5px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = 'rgba(182, 205, 232, 0.75)'; c.fillText('HOLD SPACE', tx + tw / 2, bot + 5);
      const r = RARITY[m.sp.rarity];
      const nameHtml = m.known ? `<b class="${rarClass(m.sp.rarity)}">${m.sp.name}</b><br><span style="color:var(--dim)">${r.name}</span>` : `<b class="${rarClass(m.sp.rarity)}">???</b><br><span style="color:var(--dim)">Something ${['small', 'lively', 'strong', 'powerful', 'enormous', 'impossible'][m.sp.rarity]}…</span>`;
      if (this._mgName !== nameHtml) { this._mgName = nameHtml; this.mgName.innerHTML = nameHtml; }
      const qtePct = m.qte ? Math.round((m.qte.t / m.qte.max) * 100) : -1;
      const qteKey = m.qte ? m.qte.key : '';
      if (qteKey !== this._mgQteKey) {
        this._mgQteKey = qteKey;
        this.mgQte.innerHTML = m.qte ? `<kbd>${m.qte.key}</kbd><div class="bar" style="height:8px;min-width:0;margin-top:8px"><i style="width:${qtePct}%;background:var(--warn)"></i></div>` : '';
      } else if (m.qte) {
        const bar = this.mgQte.querySelector('i');
        if (bar) bar.style.width = qtePct + '%';
      }
      const infoHtml = `Hold <kbd>SPACE</kbd> to lift<br><i class="legend" style="background:${progCol}"></i>catch &nbsp; <i class="legend" style="background:#7de8ff"></i>strain (full = lost)${m.ratio > 1 ? '<br><b style="color:var(--bad);font-size:14px">Too heavy for your line!</b>' : m.tooStrong ? '<br><b style="color:var(--bad);font-size:14px">Too strong for your rod!</b>' : m.running ? '<br><b style="color:var(--warn);font-size:14px">It is running! Get back on it.</b>' : ''}`;
      if (this._mgInfo !== infoHtml) { this._mgInfo = infoHtml; this.mgInfo.innerHTML = infoHtml; }
    }
    // horizontal overlay: harpoon fight / net haul / charge meters
    const f = g.hunt.fight, n = g.nets.mg;
    const charge = g.fishing.state === 'aim' ? g.fishing.power : g.hunt.state === 'charge' ? g.hunt.power : -1;
    const showH = !!f || !!n || charge >= 0;
    this.mgh.classList.toggle('hidden', !showH);
    if (!showH) return;
    const c = this.mghCtx, W = 420, H = 52;
    c.clearRect(0, 0, W, H);
    // a rounded track, filled from the left to v (0..1)
    const bar = (y, hh, v, col) => {
      rr(c, 0.5, y, W - 1, hh, hh / 2); c.fillStyle = well; c.fill();
      c.save(); c.clip();
      const w = (W - 1) * clamp(v, 0, 1);
      c.fillStyle = col; c.fillRect(0, y, w, hh);
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(0, y + 3, w, Math.max(2, hh * 0.18));
      c.restore();
    };
    const edge = (y, hh) => { rr(c, 0.5, y, W - 1, hh, hh / 2); c.lineWidth = 1; c.strokeStyle = rim; c.stroke(); };
    if (f) {
      // rope tension on top, distance to the boat below
      bar(2, 20, f.tension, f.tension > 0.8 ? '#ff3b3b' : f.tension > 0.55 ? '#ffb84a' : '#6fdc7a');
      c.fillStyle = '#fff'; c.fillRect(W * 0.8 - 1, 2, 2, 20);
      edge(2, 20);
      const k = clamp(1 - (f.dist - 3) / (f.maxDist - 3), 0, 1);
      bar(30, 20, k, '#4fb4ff'); edge(30, 20);
      fishGlyph(c, clamp(W * k, 18, W - 18), 40, 34, f.thrash ? '#ff5d5d' : cssHex(f.c.sp.colA));
      const tHtml = f.thrash ? '<span style="color:var(--bad)">IT\'S THRASHING — EASE OFF!</span>' : '<span style="color:var(--good)">IT\'S TIRING — HOLD SPACE TO REEL!</span>';
      const sHtml = `${f.known ? `<b class="${rarClass(f.c.sp.rarity)}">${f.c.sp.name}</b>` : `<b class="${rarClass(f.c.sp.rarity)}">Unknown ${f.c.hostile ? 'monster' : 'creature'}</b>`} · rope tension (top) · distance (bottom)`;
      if (this._mghT !== tHtml) { this._mghT = tHtml; this.mghT.innerHTML = tHtml; }
      if (this._mghS !== sHtml) { this._mghS = sHtml; this.mghS.innerHTML = sHtml; }
    } else if (n) {
      bar(6, 40, 0, '#000');
      c.save(); rr(c, 0.5, 6, W - 1, 40, 20); c.clip();
      rr(c, W * (n.zoneC - n.zoneW / 2), 6, W * n.zoneW, 40, 8); c.fillStyle = '#3aa858'; c.fill();
      c.fillStyle = 'rgba(255,255,255,0.2)'; c.fillRect(W * (n.zoneC - n.zoneW / 2), 10, W * n.zoneW, 6);
      if (n.flash) { c.fillStyle = n.flash > 0 ? `rgba(120,255,140,${n.flash * 0.5})` : `rgba(255,80,80,${-n.flash * 0.5})`; c.fillRect(0, 0, W, H); }
      c.restore();
      edge(6, 40);
      rr(c, clamp(W * n.pos, 4, W - 4) - 3, 1, 6, 50, 3); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(6,13,24,0.8)'; c.stroke();
      const tTxt = `WINCH THE NET — press SPACE in the green (${n.round + 1}/3)`;
      const sHtml = n.results.map((r) => ico(r ? 'check' : 'close', r ? 'ok' : 'no')).join(' ');
      if (this._mghT !== tTxt) { this._mghT = tTxt; this.mghT.textContent = tTxt; }
      if (this._mghS !== sHtml) { this._mghS = sHtml; this.mghS.innerHTML = sHtml; }
    } else {
      bar(12, 28, charge, charge > 0.9 ? '#6fdc7a' : '#ffcf5c'); edge(12, 28);
      const tTxt = g.hunt.state === 'charge' ? 'HARPOON POWER — release to fire' : 'CAST POWER — release to cast';
      if (this._mghT !== tTxt) { this._mghT = tTxt; this.mghT.textContent = tTxt; }
      if (this._mghS !== '') { this._mghS = ''; this.mghS.textContent = ''; }
    }
  }

  // Sonar contacts on the map, by how good the sonar is (11 Dec 2026): any sonar shows schools (hotspots) and
  // monsters, a Sonar Dome (180 m) and up shows epic and legendary fish, a Radar Mast (260 m) and up mythic sightings.
  _sonarDots(c, P, ship, st, pulse, blink, C) {
    const g = this.g;
    if (st.sonar > 0) {
      for (const hs of g.world.hotspots) {
        if (Math.hypot(hs.x - ship.x, hs.z - ship.z) > st.sonar) continue;
        const [x, y] = P(hs.x, hs.z), col = hs.gold ? '#ffd76a' : '#7dffea';
        c.strokeStyle = col; c.globalAlpha = 1 - pulse; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 3 + pulse * 6, 0, 6.2832); c.stroke(); c.globalAlpha = 1;
        disc(c, x, y, 3, col);
      }
      // Epic (violet) & Legendary (pulsing gold) fish silhouettes visible on sonar!
      if (st.sonar >= 180) for (const sh of g.world.shadows) {
        if (sh.sp.rarity < 3) continue;
        if (Math.hypot(sh.x - ship.x, sh.z - ship.z) > st.sonar) continue;
        const [x, y] = P(sh.x, sh.z);
        const col = sh.sp.rarity >= 4 ? '#ffb52e' : '#c98bff';
        if (sh.sp.rarity >= 4) {
          c.strokeStyle = col; c.globalAlpha = 1 - pulse; c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, 3.5 + pulse * 6, 0, 6.2832); c.stroke(); c.globalAlpha = 1;
        }
        disc(c, x, y, 3.6, 'rgba(6,13,24,0.85)');
        disc(c, x, y, 2.5, col);
      }
      for (const cr of g.hunt.creatures) {
        if (Math.hypot(cr.x - ship.x, cr.z - ship.z) > st.sonar) continue;
        const [x, y] = P(cr.x, cr.z);
        disc(c, x, y, 5, 'rgba(6,13,24,0.8)'); disc(c, x, y, 3.8, cr.hostile ? (blink ? '#ff4040' : '#a52323') : '#ffb84a');
      }
    }
    // Active Mythic Sighting: glowing crimson/gold vortex on the minimap (visible within sonar or 130m)
    if (g.world.mythicSpot && !ashore && st.sonar >= 260) {
      const ms = g.world.mythicSpot;
      const md = Math.hypot(ms.x - ship.x, ms.z - ship.z);
      if (md <= st.sonar * 1.35) {
        let [x, y] = P(ms.x, ms.z);
        const ddx = x - C, ddy = y - C, dd = Math.hypot(ddx, ddy);
        if (dd > C - 10) { x = C + (ddx / dd) * (C - 10); y = C + (ddy / dd) * (C - 10); }
        c.strokeStyle = '#ff4f7b'; c.globalAlpha = 1 - pulse; c.lineWidth = 2.2; c.beginPath(); c.arc(x, y, 4.5 + pulse * 9, 0, 6.2832); c.stroke(); c.globalAlpha = 1;
        disc(c, x, y, 5.2, 'rgba(6,13,24,0.9)');
        disc(c, x, y, 3.8, blink ? '#ff4f7b' : '#ffcf5c');
      }
    }
  }
  _pointer(c, x, y, ang, size, fill) {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.beginPath(); c.moveTo(size, 0); c.lineTo(-size * 0.75, -size * 0.72); c.lineTo(-size * 0.35, 0); c.lineTo(-size * 0.75, size * 0.72); c.closePath();
    c.fillStyle = fill; c.fill(); c.lineWidth = 1.5; c.lineJoin = 'round'; c.strokeStyle = 'rgba(6,13,24,0.9)'; c.stroke();
    c.restore();
  }
  // The pocket compass: the four quarters turned like the screen (north is +z), and a gold needle for home.
  _rose(c, S, C, at) {
    const scr = (dx, dz) => [(dx - dz) * 0.7071, (dx + dz) * 0.7071];
    const R = C - 12;
    c.strokeStyle = 'rgba(255,226,166,0.55)'; c.lineWidth = 1.5; c.beginPath(); c.arc(C, C, R, 0, 6.2832); c.stroke();
    c.font = '900 13px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [lab, dx, dz] of [['N', 0, 1], ['E', 1, 0], ['S', 0, -1], ['W', -1, 0]]) {
      const [x, y] = scr(dx, dz);
      c.strokeStyle = 'rgba(255,226,166,0.5)'; c.beginPath(); c.moveTo(C + x * (R - 8), C + y * (R - 8)); c.lineTo(C + x * R, C + y * R); c.stroke();
      c.fillStyle = lab === 'N' ? '#ff8a6a' : '#ffe2a6'; c.fillText(lab, C + x * (R + 1), C + y * (R + 1) + (lab === 'N' ? 0 : 0));
    }
    const hd = Math.hypot(at.x, at.z);
    if (hd > 25) {
      const [x, y] = scr(-at.x / hd, -at.z / hd), a = Math.atan2(y, x);
      c.save(); c.translate(C, C); c.rotate(a);
      c.beginPath(); c.moveTo(R - 14, 0); c.lineTo(10, -6); c.lineTo(10, 6); c.closePath();
      c.fillStyle = '#ffcf5c'; c.fill(); c.strokeStyle = 'rgba(6,13,24,0.9)'; c.lineWidth = 1.2; c.stroke();
      c.restore();
      c.font = '800 10px Nunito, sans-serif'; c.fillStyle = '#ffcf5c'; c.fillText('HOME', C + Math.cos(a) * (R - 28), C + Math.sin(a) * (R - 28) - 9);
    }
    c.textAlign = 'start';
  }

  // ---- minimap ------------------------------------------------------------------------
  _minimap() {
    const g = this.g, ship = g.at, ashore = g.mode === 'town', c = this.mapCtx, S = MAP, C = S / 2, st = g.ship.stats;
    const range = ashore ? 46 : clamp(110 + st.sonar * 0.6, 110, 340); // world metres from centre to edge
    const k = C / range;
    // isometric-aligned: rotate world by 45deg so the map matches the screen
    const P = (wx, wz) => { const dx = wx - ship.x, dz = wz - ship.z; return [C + (dx - dz) * 0.7071 * k, C + (dx + dz) * 0.7071 * k]; };
    const now = performance.now(), blink = Math.floor(now / 300) % 2, pulse = (now % 1400) / 1400;
    const zi = g.world.info;
    c.clearRect(0, 0, S, S);
    // Before Amos's chart (quest 12) there is no map at sea: only the compass (from quest 7) and the sonar, if any.
    if (!ashore && !hasChart()) {
      const compass = hasCompass(), sonar = st.sonar > 0;
      this.mapEl.classList.toggle('hidden', !compass && !sonar);
      if (!compass && !sonar) return;
      c.fillStyle = sonar ? '#06231f' : '#0d1b2c'; c.fillRect(0, 0, S, S);
      if (sonar) {
        c.strokeStyle = 'rgba(125,255,234,0.16)'; c.lineWidth = 1;
        for (const f of [0.33, 0.66, 1]) { c.beginPath(); c.arc(C, C, Math.min(st.sonar * k, C - 4) * f, 0, 6.2832); c.stroke(); }
        this._sonarDots(c, P, ship, st, pulse, blink, C);
      }
      if (compass) this._rose(c, S, C, ship);
      const hdg0 = g.ship.heading ?? 0, fx0 = Math.sin(hdg0), fz0 = Math.cos(hdg0);
      this._pointer(c, C, C, Math.atan2((fx0 + fz0) * 0.7071, (fx0 - fz0) * 0.7071), 7.5, '#ffffff');
      return;
    }
    this.mapEl.classList.remove('hidden');
    c.fillStyle = '#' + zi.zone.pal.mid.getHexString(); c.fillRect(0, 0, S, S);
    const vg = c.createRadialGradient(C, C, S * 0.2, C, C, S * 0.75); vg.addColorStop(0, 'rgba(255,255,255,0.08)'); vg.addColorStop(1, 'rgba(4,10,22,0.42)');
    c.fillStyle = vg; c.fillRect(0, 0, S, S);
    // zone borders
    const [ox, oy] = P(0, 0);
    c.strokeStyle = 'rgba(255,255,255,0.32)'; c.lineWidth = 1; c.setLineDash([5, 4]);
    for (let i = 2; i <= 9; i++) { const rad = ZONES[i].r0 * k; if (Math.abs(Math.hypot(ox - C, oy - C) - rad) < S) { c.beginPath(); c.arc(ox, oy, rad, 0, 6.2832); c.stroke(); } }
    c.setLineDash([]);
    // how far the sonar reaches
    if (st.sonar > 0 && st.sonar < range * 1.3) { c.strokeStyle = 'rgba(125,255,234,0.28)'; c.beginPath(); c.arc(C, C, st.sonar * k, 0, 6.2832); c.stroke(); }
    // land and rocks: a darker shoreline first, then the ground on top
    const near = [];
    for (const col of g.world.colliders) { const [x, y] = P(col.x, col.z), r = Math.max(1.6, col.r * k); if (x < -r - 2 || y < -r - 2 || x > S + r + 2 || y > S + r + 2) continue; near.push([x, y, r, col.ice ? 2 : col.r > 5 ? 1 : 0]); }
    for (const [x, y, r, t] of near) disc(c, x, y, r + 1.3, ['#3c424b', '#8d7b45', '#9fc3d6'][t]);
    for (const [x, y, r, t] of near) disc(c, x, y, r, ['#7d848e', '#e3d394', '#f1f9fd'][t]);
    // hotspots, chum, rare+ shadows, mythic sightings & creatures within sonar range
    if (g.world.chumSpot) {
      const ch = g.world.chumSpot;
      const [x, y] = P(ch.x, ch.z);
      c.strokeStyle = '#ffcf5c'; c.globalAlpha = 1 - pulse; c.lineWidth = 1.8; c.beginPath(); c.arc(x, y, 3.5 + pulse * 7, 0, 6.2832); c.stroke(); c.globalAlpha = 1;
      disc(c, x, y, 3.2, '#ffcf5c');
    }
    this._sonarDots(c, P, ship, st, pulse, blink, C);
    if (st.sonar >= 250) {
      c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1.5; c.lineCap = 'round';
      for (const pk of g.sea.packets) { const px = -pk.dz, pz = pk.dx; const [x2, y2] = P(pk.x + px * pk.halfLen, pk.z + pz * pk.halfLen), [x3, y3] = P(pk.x - px * pk.halfLen, pk.z - pz * pk.halfLen); c.beginPath(); c.moveTo(x2, y2); c.lineTo(x3, y3); c.stroke(); }
    }
    // the harbour: a gold marker, or a pointer on the rim when it is off the map
    const hd = Math.hypot(ship.x, ship.z);
    const pointer = (x, y, ang, size, fill) => {
      c.save(); c.translate(x, y); c.rotate(ang);
      c.beginPath(); c.moveTo(size, 0); c.lineTo(-size * 0.75, -size * 0.72); c.lineTo(-size * 0.35, 0); c.lineTo(-size * 0.75, size * 0.72); c.closePath();
      c.fillStyle = fill; c.fill(); c.lineWidth = 1.5; c.lineJoin = 'round'; c.strokeStyle = 'rgba(6,13,24,0.9)'; c.stroke();
      c.restore();
    };
    // Quest places are not drawn on the map (owner's rule, 11 Dec 2026): they show in the world, and the quest says where.
    // A boat calling for a tow is, since the radio gives her position.
    if (!ashore && g.rescue) { const calls = []; g.rescue.spots(calls); for (const p of calls) { const [x, y] = P(p.x, p.z); if (Math.hypot(x - C, y - C) > C - 6) continue; disc(c, x, y, 5 + pulse * 3, `rgba(255,207,92,${0.35 * (1 - pulse)})`); disc(c, x, y, 5, 'rgba(6,13,24,0.85)'); disc(c, x, y, 3.6, '#ffcf5c'); } }
    // ports you have found: a badge with a lemon on it
    if (!ashore) for (const { place, flag, col, icon: ic } of Object.values(PORTS)) {
      const port = g.portBy?.[place];
      if (!port || !G.s.flags[flag]) continue;
      const pt = port.at, [x, y] = P(pt.x, pt.z), r = 6;
      if (x > 6 && y > 6 && x < S - 6 && y < S - 6) {
        disc(c, x, y, r + 1.4, 'rgba(6,13,24,0.85)'); disc(c, x, y, r, col);
        c.save(); c.translate(x - r * 0.72, y - r * 0.72); c.scale(r * 1.44 / 24, r * 1.44 / 24);
        c.strokeStyle = '#fff8e6'; c.lineWidth = 2.6; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(iconPath(ic));
        c.restore();
      }
    }
    // the shops in town: a coloured badge with the shop's icon, greyed while it is still closed
    if (range < 200) for (const id in SHOP_BADGES) {
      const pl = g.harbor.places[id]; if (!pl) continue;
      const [x, y] = P(pl.x, pl.z); if (x < 6 || y < 6 || x > S - 6 || y > S - 6) continue;
      const bd = SHOP_BADGES[id], open = !!G.s.open[id], r = ashore ? 5.5 : 4.5;
      disc(c, x, y, r + 1.4, 'rgba(6,13,24,0.85)'); disc(c, x, y, r, open ? bd.col : '#7a8088');
      c.save(); c.translate(x - r * 0.72, y - r * 0.72); c.scale(r * 1.44 / 24, r * 1.44 / 24);
      c.strokeStyle = open ? '#fff8e6' : '#d4d8dc'; c.lineWidth = 2.6; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(iconPath(bd.icon));
      c.restore();
    }
    if (ashore) {
      // on foot: your boat (the people and things the story wants are marked in the world, not here)
      if (g.ship.group.visible) { const [bx, by] = P(g.ship.x, g.ship.z); disc(c, bx, by, 4.5, 'rgba(6,13,24,0.85)'); disc(c, bx, by, 3.2, '#ffffff'); }
    } else if (hd > range * 0.9) { const a = Math.atan2(oy - C, ox - C); pointer(C + Math.cos(a) * (C - 11), C + Math.sin(a) * (C - 11), a, 7, '#ffcf5c'); }
    else { disc(c, ox, oy, 6, 'rgba(6,13,24,0.85)'); disc(c, ox, oy, 4.6, '#ffcf5c'); disc(c, ox, oy, 1.7, '#3a2a06'); }
    // friends: a dot on the map, or pinned to the rim when they are far off
    if (g.coop?.active) for (const pl of g.coop.players.values()) {
      const gh = pl.ghost; if (!gh.st) continue;
      let [x, y] = P(gh.x, gh.z);
      const ddx = x - C, ddy = y - C, dd = Math.hypot(ddx, ddy);
      if (dd > C - 8) { x = C + (ddx / dd) * (C - 8); y = C + (ddy / dd) * (C - 8); }
      disc(c, x, y, 5.5, 'rgba(6,13,24,0.9)'); disc(c, x, y, 4.2, '#' + gh.color.toString(16).padStart(6, '0'));
    }
    // your boat, pointing the way she is heading
    const hdg = ashore ? ship.face : ship.heading, fx = Math.sin(hdg), fz = Math.cos(hdg);
    pointer(C, C, Math.atan2((fx + fz) * 0.7071, (fx - fz) * 0.7071), 7.5, '#ffffff');
    if (hd > 150) {
      const txt = `Harbour ${hd < 1000 ? Math.round(hd / 5) * 5 + ' m' : (hd / 1000).toFixed(1) + ' km'}`;
      c.font = '800 11px Nunito, sans-serif'; c.textBaseline = 'middle';
      const tw = c.measureText(txt).width + 14;
      rr(c, 5, S - 23, tw, 18, 9); c.fillStyle = 'rgba(8,15,28,0.78)'; c.fill();
      c.fillStyle = '#ffcf5c'; c.fillText(txt, 12, S - 13.5);
    }
  }
}

// A little fish for the meters: nose to the right, tail to the left.
function fishGlyph(c, x, y, len, col) {
  const L = len / 2, t = len * 0.27;
  c.save(); c.translate(x, y);
  c.beginPath();
  c.moveTo(L, 0);
  c.quadraticCurveTo(L * 0.25, -t * 1.3, -L * 0.55, -t * 0.25);
  c.lineTo(-L, -t * 0.95); c.lineTo(-L * 0.8, 0); c.lineTo(-L, t * 0.95); c.lineTo(-L * 0.55, t * 0.25);
  c.quadraticCurveTo(L * 0.25, t * 1.3, L, 0);
  c.closePath();
  c.fillStyle = col; c.fill(); c.lineWidth = 1.5; c.lineJoin = 'round'; c.strokeStyle = 'rgba(6,13,24,0.8)'; c.stroke();
  disc(c, L * 0.5, -t * 0.2, 2.2, '#fff'); disc(c, L * 0.56, -t * 0.2, 1.1, '#0a1322');
  c.restore();
}
