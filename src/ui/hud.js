// In-game HUD: stats, clock, minimap, toolbar, hints, catch cards and the
// minigame overlays. Pure DOM + small 2D canvases on top of the WebGL view.

import { G, boatStats, holdUsed, holdValue, sizeClass, salePrice } from '../game/state.js';
import { RARITY, ZONES, zoneInfo } from '../data/zones.js';
import { WEATHER_INFO } from '../world/weather.js';
import { fishThumb } from './thumbs.js';
import { bus } from '../game/bus.js';
import { audio } from '../audio/audio.js';
import { fmtMoney, fmtWeight, clamp, lerp, cssHex } from '../util.js';

export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(e.style, v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
export const root = () => document.getElementById('ui');
export const rarClass = (r) => 'r' + r;
export const hourText = (t) => { const hh = Math.floor(t), mm = Math.floor((t - hh) * 6) * 10; return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };

export class Hud {
  constructor(game) {
    this.g = game;
    const ui = root();
    this.el = h('div', { id: 'hud' });
    ui.append(this.el);
    this.money = h('span', { id: 'money' }, '$0');
    this.holdBar = h('div', { class: 'bar' }, h('i'), h('span'));
    this.hullBar = h('div', { class: 'bar' }, h('i'), h('span'));
    this.seaState = h('div', { id: 'sea-state', class: 'frame' });
    this.el.append(h('div', { id: 'hud-tl' },
      h('div', { class: 'stat frame' }, h('span', { class: 'ico' }, '💰'), this.money),
      h('div', { class: 'stat frame' }, h('span', { class: 'ico' }, '📦'), this.holdBar),
      h('div', { class: 'stat frame' }, h('span', { class: 'ico' }, '⚓'), this.hullBar),
      this.seaState));
    this.clock = h('span'); this.wx = h('span'); this.windArrow = h('span', { id: 'wind-arrow' }, '➤'); this.dayEl = h('span');
    this.mapCanvas = h('canvas', { width: 84, height: 84 });
    this.zoneName = h('div', { id: 'zone-name', class: 'frame' });
    this.el.append(h('div', { id: 'hud-tr' },
      h('div', { id: 'clock', class: 'frame' }, this.dayEl, this.clock, this.wx, h('span', {}, '💨', this.windArrow)),
      h('div', { id: 'minimap', class: 'frame' }, this.mapCanvas), this.zoneName));
    this.tools = {};
    const tool = (id, key, label) => (this.tools[id] = h('div', { class: 'tool frame' }, h('kbd', {}, key), label, h('div', { class: 'fillbar hidden' }, h('i'))));
    this.el.append(h('div', { id: 'toolbar' }, tool('rod', 'SPACE', 'Rod'), tool('harpoon', '2', 'Harpoon'), tool('net', 'N', 'Net'), tool('walk', 'F', 'Walk'), tool('journal', 'J', 'Journal'), tool('hold', 'TAB', 'Hold')));
    this.prompt = h('div', { id: 'prompt', class: 'frame hidden' });
    this.hint = h('div', { id: 'hint' });
    this.banner = h('div', { id: 'banner' });
    this.toasts = h('div', { id: 'toasts' });
    this.bite = h('div', { id: 'bite', class: 'hidden' }, '!');
    this.warn = h('div', { id: 'warn', class: 'hidden' });
    this.floaters = h('div', { id: 'floaters' });
    this.el.append(this.prompt, this.hint, this.banner, this.toasts, this.floaters, this.bite, this.warn);

    // reel minigame
    this.mgCanvas = h('canvas', { width: 60, height: 150, style: { width: '120px', height: '300px' } });
    this.mgName = h('div'); this.mgQte = h('div', { class: 'qte' }); this.mgInfo = h('div', { style: { color: 'var(--dim)' } });
    this.mg = h('div', { id: 'mg', class: 'frame hidden' }, this.mgCanvas, h('div', { class: 'side' }, this.mgName, this.mgQte, this.mgInfo));
    // horizontal minigames (harpoon fight, net haul, cast power)
    this.mghCanvas = h('canvas', { width: 210, height: 26, style: { width: '420px', height: '52px' } });
    this.mghT = h('div', { class: 't' }); this.mghS = h('div', { style: { fontSize: '14px', color: 'var(--dim)' } });
    this.mgh = h('div', { id: 'mg-h', class: 'frame hidden' }, this.mghT, this.mghCanvas, this.mghS);
    this.el.append(this.mg, this.mgh);
    this.cardQueue = []; this.card = null; this.cardT = 0;
    this.hintT = 0; this.bannerT = 0; this.lastMoney = -1; this.mapT = 0; this.slow = 0;

    bus.on('hint', (msg) => this.showHint(msg));
    bus.on('catch', (c) => this.queueCard(c));
    bus.on('crewCatch', (c) => this.toast(`${c.who} landed a <b class="${rarClass(c.sp.rarity)}">${c.sp.name}</b>${c.isNew ? ' <span class="tag new">NEW</span>' : ''}`));
    bus.on('netHaul', (r) => this.showHaul(r));
    bus.on('bite', () => { this.biteT = 1.2; });
    bus.on('fishState', (s) => { if (s !== 'bite') this.biteT = 0; });
  }

  show(v) { this.el.classList.toggle('hidden', !v); }

  showHint(msg, time = 3.2) { this.hint.innerHTML = msg; this.hint.classList.add('show'); this.hintT = time; }
  showBanner(small, big, sub, time = 3.5) {
    this.banner.innerHTML = '';
    this.banner.append(h('div', { class: 'small' }, small), h('div', { class: 'big' }, big), h('div', { class: 'sub' }, sub ?? ''));
    this.banner.classList.add('show'); this.bannerT = time;
  }
  toast(html, time = 4.5) {
    const t = h('div', { class: 'toast frame', html });
    this.toasts.append(t);
    while (this.toasts.children.length > 5) this.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 500); }, time * 1000);
  }
  floater(text, x, y, color = '#fff') {
    const z = this.uiScale ?? 1;
    const f = h('div', { class: 'floater', style: { left: x / z + 'px', top: y / z + 'px', color } }, text);
    this.floaters.append(f);
    setTimeout(() => f.remove(), 1400);
  }
  floatAtShip(text, color) {
    const p = this.g.gfx.worldToScreen(this.g.ship.playerWorld(undefined, 2.5));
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
    if (sp.hostile) tags.push(h('span', { class: 'tag bad' }, 'MONSTER'));
    if (!c.ok) tags.push(h('span', { class: 'tag bad' }, 'HOLD FULL — RELEASED'));
    if (c.dropped?.length) tags.push(h('span', { class: 'tag' }, `threw back ${c.dropped.length} cheaper fish`));
    this.card = h('div', { id: 'card', class: `frame click rar${sp.rarity}`, style: { '--rc': r.color }, onclick: () => this.closeCard() },
      h('div', { class: `rar ${rarClass(sp.rarity)}` }, r.name),
      h('div', { class: 'pic' }, sp.rarity >= 2 ? h('div', { class: 'rays' }) : null, h('img', { class: 'px', src: fishThumb(sp.id, true) })),
      h('div', { class: `name ${rarClass(sp.rarity)}` }, sp.name),
      h('div', { class: 'tags' }, tags),
      h('div', { class: 'row' }, h('span', {}, '⚖ ' + fmtWeight(kg)), h('span', { class: 'money' }, fmtMoney(salePrice(item)))),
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
      this.toast(`🕸️ Crew hauled the net: <b>${r.caught.length}</b> fish, <span class="money">${fmtMoney(val)}</span>${best >= 2 ? ` · best: <b class="${rarClass(best)}">${RARITY[best].name}</b>` : ''}${news ? ` <span class="tag new">${news} NEW</span>` : ''}`);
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
      h('div', { class: 'row', style: { display: 'flex', justifyContent: 'space-between' } }, h('span', {}, 'Total'), h('b', { class: 'money' }, fmtMoney(total))),
      h('div', { class: 'cont', style: { fontSize: '13px', color: 'var(--dim)', textAlign: 'center', marginTop: '6px' } }, 'SPACE / click to continue'));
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
      const used = holdUsed(), cap = st.holdCap;
      this.holdBar.firstChild.style.width = clamp((used / cap) * 100, 0, 100) + '%';
      this.holdBar.firstChild.style.background = used >= cap - 0.5 ? 'var(--bad)' : used > cap * 0.8 ? 'var(--warn)' : '#4fb4ff';
      this.holdBar.lastChild.textContent = `${Math.ceil(used)}/${cap} · ${fmtMoney(holdValue())}`;
      this.hullBar.firstChild.style.width = s.hp * 100 + '%';
      this.hullBar.firstChild.style.background = s.hp < 0.3 ? 'var(--bad)' : s.hp < 0.6 ? 'var(--warn)' : 'var(--good)';
      this.hullBar.lastChild.textContent = `${Math.ceil(s.hp * st.hpMax)}/${st.hpMax}`;
      const r = ship.rough;
      const [label, col] = r < 0.45 ? ['Calm', 'var(--good)'] : r < 0.75 ? ['Choppy', '#bfe36a'] : r < 1 ? ['Rough', 'var(--warn)'] : r < 1.3 ? ['Dangerous!', 'var(--bad)'] : ['DEADLY!', '#ff2a2a'];
      this.seaState.innerHTML = `🌊 Sea: <b style="color:${col}">${label}</b> <span style="color:var(--dim)">${g.sea.amp.toFixed(1)}m / hull ${st.wave.toFixed(1)}m</span>`;
      this.clock.textContent = hourText(s.time);
      this.dayEl.textContent = 'Day ' + s.day;
      const wi = WEATHER_INFO[g.weather.type];
      const nightSky = g.weather.night > 0.6;
      this.wx.textContent = (nightSky && g.weather.type === 'clear' ? '🌙' : nightSky && g.weather.type === 'cloudy' ? '☁️' : wi.icon) + ' ' + (nightSky && g.weather.type === 'cloudy' ? 'Cloudy' : wi.name);
      // screen-space wind arrow: world angle -> isometric screen angle
      const wx = Math.sin(g.weather.windDir), wz = Math.cos(g.weather.windDir);
      const sx = (wx - wz) * 0.7071, sy = (wx + wz) * 0.7071 * 0.62;
      this.windArrow.style.transform = `rotate(${Math.atan2(sy, sx)}rad)`;
      const zi = g.world.info;
      this.zoneName.textContent = Math.hypot(ship.x, ship.z) < 120 ? 'Saltwhistle Harbour' : zi.zone.name;
      this.warn.classList.toggle('hidden', !(r > 1 || s.hp < 0.25 || ship.atEdge));
      this.warn.textContent = ship.atEdge ? 'THE EDGE OF THE CHARTS' : s.hp < 0.25 ? '⚠ HULL CRITICAL — RETURN TO HARBOUR' : '⚠ WAVES TOO BIG FOR THIS HULL';
      // toolbar
      const T = this.tools;
      T.rod.classList.toggle('on', g.fishing.active);
      T.harpoon.classList.toggle('on', g.hunt.active); T.harpoon.classList.toggle('na', !st.harpoon);
      T.net.classList.toggle('on', g.nets.out); T.net.classList.toggle('na', !st.net);
      T.walk.classList.toggle('on', ship.pl.mode !== 'helm');
      T.walk.lastChild.previousSibling.textContent = ship.pl.mode === 'helm' ? 'Walk' : 'Helm';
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

    this._minigames();
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.12; this._minimap(); }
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
    if (m) {
      const c = this.mgCanvas.getContext('2d'), W = 60, H = 150;
      c.clearRect(0, 0, W, H);
      // track
      c.fillStyle = '#0a1a2e'; c.fillRect(8, 4, 26, H - 8);
      const grad = c.createLinearGradient(0, 4, 0, H); grad.addColorStop(0, '#2a78a8'); grad.addColorStop(1, '#0f3458');
      c.fillStyle = grad; c.fillRect(10, 6, 22, H - 12);
      const y = (v) => 6 + (1 - v) * (H - 12);
      // catch zone
      const zh = m.zone * (H - 12);
      c.fillStyle = m.inZone ? 'rgba(120,255,140,0.75)' : 'rgba(230,240,255,0.45)';
      c.fillRect(10, y(m.p) - zh / 2, 22, zh);
      c.fillStyle = m.inZone ? '#dfffe0' : '#ffffff'; c.fillRect(10, Math.round(y(m.p) - zh / 2), 22, 2); c.fillRect(10, Math.round(y(m.p) + zh / 2) - 2, 22, 2);
      // fish marker
      const fy = Math.round(y(m.f));
      c.fillStyle = m.frenzy > 0 ? '#ff5d5d' : cssHex(m.sp.colA);
      c.fillRect(14, fy - 4, 12, 8); c.fillRect(26, fy - 2, 3, 4); c.fillRect(10, fy - 5, 4, 3); c.fillRect(10, fy + 2, 4, 3);
      c.fillStyle = '#fff'; c.fillRect(23, fy - 3, 2, 2);
      // progress
      c.fillStyle = '#0a1a2e'; c.fillRect(38, 4, 8, H - 8);
      c.fillStyle = m.progress > 0.75 ? '#6fe36a' : m.progress > 0.3 ? '#ffc94a' : '#ff5d5d';
      const ph = clamp(m.progress, 0, 1) * (H - 12); c.fillRect(40, H - 6 - ph, 4, ph);
      // line stress
      c.fillStyle = '#0a1a2e'; c.fillRect(49, 4, 8, H - 8);
      c.fillStyle = m.stress > 0.75 ? (Math.floor(performance.now() / 80) % 2 ? '#fff' : '#ff3030') : m.stress > 0.45 ? '#ffb52e' : '#7de8ff';
      const sh = clamp(m.stress, 0, 1) * (H - 12); c.fillRect(51, H - 6 - sh, 4, sh);
      if (m.flash) { c.fillStyle = m.flash > 0 ? `rgba(120,255,140,${m.flash * 0.4})` : `rgba(255,80,80,${-m.flash * 0.4})`; c.fillRect(0, 0, W, H); }
      const r = RARITY[m.sp.rarity];
      this.mgName.innerHTML = m.known ? `<b class="${rarClass(m.sp.rarity)}">${m.sp.name}</b><br><span style="color:var(--dim)">${r.name}</span>` : `<b class="${rarClass(m.sp.rarity)}">???</b><br><span style="color:var(--dim)">Something ${['small', 'lively', 'strong', 'powerful', 'enormous', 'impossible'][m.sp.rarity]}…</span>`;
      this.mgQte.innerHTML = m.qte ? `<kbd>${m.qte.key}</kbd><div class="bar" style="height:8px;min-width:0;margin-top:6px"><i style="width:${(m.qte.t / m.qte.max) * 100}%;background:var(--warn)"></i></div>` : '';
      this.mgInfo.innerHTML = `Hold <kbd>SPACE</kbd> to lift<br><span style="color:#6fe36a">▮</span> catch &nbsp;<span style="color:#7de8ff">▮</span> line stress${m.ratio > 1 ? '<br><b style="color:var(--bad)">Too heavy for your line!</b>' : ''}`;
    }
    // horizontal overlay: harpoon fight / net haul / charge meters
    const f = g.hunt.fight, n = g.nets.mg;
    const charge = g.fishing.state === 'aim' ? g.fishing.power : g.hunt.state === 'charge' ? g.hunt.power : -1;
    const showH = !!f || !!n || charge >= 0;
    this.mgh.classList.toggle('hidden', !showH);
    if (!showH) return;
    const c = this.mghCanvas.getContext('2d'), W = 210, H = 26;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#0a1a2e'; c.fillRect(0, 0, W, H);
    if (f) {
      // tension (top) and distance (bottom)
      const tcol = f.tension > 0.8 ? '#ff3030' : f.tension > 0.55 ? '#ffb52e' : '#6fe36a';
      c.fillStyle = tcol; c.fillRect(2, 2, (W - 4) * clamp(f.tension, 0, 1), 10);
      c.fillStyle = '#fff'; c.fillRect(2 + (W - 4) * 0.8, 1, 1, 12);
      const k = clamp(1 - (f.dist - 3) / (f.maxDist - 3), 0, 1);
      c.fillStyle = '#17405f'; c.fillRect(2, 15, W - 4, 9);
      c.fillStyle = '#4fb4ff'; c.fillRect(2, 15, (W - 4) * k, 9);
      c.fillStyle = f.thrash ? '#ff5d5d' : cssHex(f.c.sp.colA); c.fillRect(Math.round(2 + (W - 4) * k) - 3, 14, 6, 11);
      this.mghT.innerHTML = f.thrash ? '<span style="color:var(--bad)">IT\'S THRASHING — EASE OFF!</span>' : '<span style="color:var(--good)">IT\'S TIRING — HOLD SPACE TO REEL!</span>';
      this.mghS.innerHTML = `${f.known ? `<b class="${rarClass(f.c.sp.rarity)}">${f.c.sp.name}</b>` : `<b class="${rarClass(f.c.sp.rarity)}">Unknown ${f.c.hostile ? 'monster' : 'creature'}</b>`} · rope tension (top) · distance (bottom)`;
    } else if (n) {
      c.fillStyle = '#2f8f4a'; c.fillRect(2 + (W - 4) * (n.zoneC - n.zoneW / 2), 2, (W - 4) * n.zoneW, H - 4);
      c.fillStyle = '#fff'; c.fillRect(Math.round(2 + (W - 4) * n.pos) - 1, 0, 3, H);
      if (n.flash) { c.fillStyle = n.flash > 0 ? `rgba(120,255,140,${n.flash * 0.5})` : `rgba(255,80,80,${-n.flash * 0.5})`; c.fillRect(0, 0, W, H); }
      this.mghT.textContent = `WINCH THE NET — press SPACE in the green (${n.round + 1}/3)`;
      this.mghS.textContent = n.results.map((r) => (r ? '✔' : '✘')).join(' ');
    } else {
      c.fillStyle = charge > 0.9 ? '#6fe36a' : '#ffc94a'; c.fillRect(2, 2, (W - 4) * charge, H - 4);
      this.mghT.textContent = g.hunt.state === 'charge' ? 'HARPOON POWER — release to fire' : 'CAST POWER — release to cast';
      this.mghS.textContent = '';
    }
  }

  // ---- minimap ------------------------------------------------------------------------
  _minimap() {
    const g = this.g, ship = g.ship, c = this.mapCanvas.getContext('2d'), S = 84, st = ship.stats;
    const range = clamp(110 + st.sonar * 0.6, 110, 340); // world metres from centre to edge
    const k = S / 2 / range;
    // isometric-aligned: rotate world by 45deg so the map matches the screen
    const P = (wx, wz) => { const dx = wx - ship.x, dz = wz - ship.z; return [S / 2 + (dx - dz) * 0.7071 * k, S / 2 + (dx + dz) * 0.7071 * k]; };
    const zi = g.world.info;
    c.fillStyle = '#' + zi.zone.pal.mid.getHexString(); c.fillRect(0, 0, S, S);
    // zone borders
    c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 1;
    const [ox, oy] = P(0, 0);
    for (let i = 2; i <= 9; i++) { const rr = ZONES[i].r0 * k; if (Math.abs(Math.hypot(ox - S / 2, oy - S / 2) - rr) < S) { c.beginPath(); c.arc(ox, oy, rr, 0, 7); c.stroke(); } }
    // land + rocks
    for (const col of g.world.colliders) { const [x, y] = P(col.x, col.z); if (x < -9 || y < -9 || x > S + 9 || y > S + 9) continue; c.fillStyle = col.ice ? '#eaf6fb' : col.r > 5 ? '#d9c98a' : '#6a7078'; const r = Math.max(1, col.r * k); c.fillRect(Math.round(x - r), Math.round(y - r), Math.ceil(r * 2), Math.ceil(r * 2)); }
    // hotspots & creatures within sonar range
    const blink = Math.floor(performance.now() / 300) % 2;
    if (st.sonar > 0) {
      for (const hs of g.world.hotspots) { if (Math.hypot(hs.x - ship.x, hs.z - ship.z) > st.sonar) continue; const [x, y] = P(hs.x, hs.z); c.fillStyle = hs.gold ? '#ffd76a' : '#7dffea'; c.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3); if (blink) { c.fillStyle = '#fff'; c.fillRect(Math.round(x), Math.round(y), 1, 1); } }
      for (const cr of g.hunt.creatures) { if (Math.hypot(cr.x - ship.x, cr.z - ship.z) > st.sonar) continue; const [x, y] = P(cr.x, cr.z); c.fillStyle = cr.hostile ? (blink ? '#ff3030' : '#8f1f1f') : '#ffb52e'; c.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4); }
    }
    if (st.sonar >= 250) for (const pk of g.sea.packets) { const [x, y] = P(pk.x, pk.z); const px = -pk.dz, pz = pk.dx; const [x2, y2] = P(pk.x + px * pk.halfLen, pk.z + pz * pk.halfLen), [x3, y3] = P(pk.x - px * pk.halfLen, pk.z - pz * pk.halfLen); c.strokeStyle = '#fff'; c.beginPath(); c.moveTo(x2, y2); c.lineTo(x3, y3); c.stroke(); }
    // harbour pointer
    const hd = Math.hypot(ship.x, ship.z);
    if (hd > range * 0.9) { const a = Math.atan2(oy - S / 2, ox - S / 2); c.fillStyle = '#ffc94a'; const ex = S / 2 + Math.cos(a) * (S / 2 - 5), ey = S / 2 + Math.sin(a) * (S / 2 - 5); c.fillRect(Math.round(ex) - 2, Math.round(ey) - 2, 5, 5); c.fillStyle = '#0d1626'; c.fillRect(Math.round(ex) - 1, Math.round(ey) - 1, 3, 3); c.fillStyle = '#ffc94a'; c.fillRect(Math.round(ex), Math.round(ey), 1, 1); }
    else { c.fillStyle = '#ffc94a'; c.fillRect(Math.round(ox) - 2, Math.round(oy) - 2, 5, 5); }
    // friends: a dot on the map, or an arrow on the rim when they are far off
    if (g.coop?.active) for (const pl of g.coop.players.values()) {
      const gh = pl.ghost; if (!gh.st) continue;
      let [x, y] = P(gh.x, gh.z);
      const ddx = x - S / 2, ddy = y - S / 2, dd = Math.hypot(ddx, ddy);
      if (dd > S / 2 - 4) { x = S / 2 + (ddx / dd) * (S / 2 - 4); y = S / 2 + (ddy / dd) * (S / 2 - 4); }
      c.fillStyle = '#0a1a2e'; c.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
      c.fillStyle = '#' + gh.color.toString(16).padStart(6, '0'); c.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4);
    }
    // boat
    const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
    const dx = (fx - fz) * 0.7071, dy = (fx + fz) * 0.7071;
    c.fillStyle = '#fff'; c.fillRect(S / 2 - 1, S / 2 - 1, 3, 3);
    c.fillStyle = '#ff5d5d'; c.fillRect(Math.round(S / 2 + dx * 3), Math.round(S / 2 + dy * 3), 2, 2);
    if (hd > 150) { c.fillStyle = 'rgba(13,22,38,0.7)'; c.fillRect(0, S - 9, S, 9); c.fillStyle = '#ffc94a'; c.font = '8px Silk, monospace'; c.fillText(`⌂ ${Math.round(hd)}m`, 2, S - 2); }
  }
}
