// Conversations: a box at the bottom of the screen with a small portrait, the
// speaker's name and their words typed out a letter at a time.

import { FOLK } from '../data/isles.js';
import { h, root } from './hud.js';
import { NPCS } from '../data/story.js';
import { OUTFITS } from '../models/character.js';
import { audio } from '../audio/audio.js';
import { cssHex, shade } from '../util.js';

const PW = 92;

// A blocky head and shoulders, drawn from the same outfit the 3D figure wears.
function portrait(c, o) {
  const col = (v) => cssHex(v);
  c.clearRect(0, 0, PW, PW);
  const bg = c.createLinearGradient(0, 0, 0, PW); bg.addColorStop(0, '#3b6a94'); bg.addColorStop(1, '#1d3552');
  c.fillStyle = bg; c.fillRect(0, 0, PW, PW);
  const R = (x, y, w, hh, v) => { c.fillStyle = col(v); c.fillRect(x, y, w, hh); };
  // shoulders
  R(14, 66, 64, 30, o.coat); R(14, 66, 64, 5, shade(o.coat, 0.82)); R(43, 70, 6, 26, shade(o.coat, 0.75));
  // head
  R(27, 28, 38, 40, o.skin); R(27, 62, 38, 6, shade(o.skin, 0.88));
  R(34, 42, 6, 7, 0x2a2a2e); R(52, 42, 6, 7, 0x2a2a2e);
  R(41, 54, 10, 3, shade(o.skin, 0.72));
  if (o.beard) { R(25, 52, 42, 20, o.beard); R(38, 55, 16, 4, shade(o.beard, 0.8)); }
  if (o.hair) { R(25, 22, 42, 12, o.hair); R(25, 30, 5, 18, o.hair); R(62, 30, 5, 18, o.hair); }
  const hc = o.hatCol;
  switch (o.hat) {
    case 'souwester': R(18, 26, 56, 7, hc); R(27, 12, 38, 16, hc); R(22, 30, 48, 3, shade(hc, 0.85)); break;
    case 'beanie': R(25, 14, 42, 18, hc); R(41, 8, 10, 8, 0xf5f5f0); R(25, 28, 42, 4, shade(hc, 0.82)); break;
    case 'bucket': R(18, 27, 56, 5, hc); R(27, 12, 38, 16, hc); R(27, 24, 38, 3, shade(hc, 0.82)); break;
    case 'bandana': R(25, 18, 42, 12, hc); R(64, 26, 8, 12, hc); break;
    case 'cap': R(25, 16, 42, 13, hc); R(22, 28, 36, 4, shade(hc, 0.8)); break;
    case 'captain': R(23, 18, 46, 11, hc); R(20, 10, 52, 9, hc); R(27, 28, 38, 4, 0x22323f); R(41, 19, 10, 8, 0xe8c15a); break;
    case 'chef': R(25, 18, 42, 12, hc); R(21, 2, 50, 18, hc); break;
  }
}

export class Dialogue {
  constructor(game) {
    this.g = game;
    this.cv = h('canvas', { width: PW, height: PW });
    this.ctx = this.cv.getContext('2d');
    this.nameEl = h('div', { class: 'who' });
    this.textEl = h('div', { class: 'say' });
    this.optsEl = h('div', { class: 'opts' });
    this.el = h('div', { id: 'dialogue', class: 'frame click hidden', onclick: () => this.advance() },
      this.cv, h('div', { class: 'col' }, this.nameEl, this.textEl, this.optsEl), h('div', { class: 'cont' }, h('kbd', {}, 'SPACE'), ' continue'));
    root().append(this.el);
    this.lines = null; this.i = 0; this.shown = 0; this.full = ''; this.tick = 0; this.who = null;
  }

  get open() { return !!this.lines; }

  // Play a list of [who, text] lines; resolves when the last one is dismissed.
  say(lines) {
    if (!lines?.length) return Promise.resolve();
    return new Promise((res) => {
      this.lines = lines; this.i = 0; this.done = res;
      this.el.classList.remove('hidden');
      root().classList.add('talking');
      this.g.hud.setPrompt('');
      this._show();
      audio.play('open', { volume: 0.5 });
    });
  }

  _show() {
    const [who, text] = this.lines[this.i];
    const npc = who === 'you' ? { name: 'You', outfit: OUTFITS.player } : NPCS[who] ?? FOLK[who];
    this.who = who;
    this.el.classList.toggle('you', who === 'you');
    portrait(this.ctx, npc.outfit);
    this.nameEl.textContent = npc.name;
    this.full = text; this.shown = 0; this.textEl.textContent = '';
    this.g.town?.speaking(who === 'you' ? null : who);
  }

  // One line with a choice under it; resolves with the index of the option picked (keys 1, 2, ... or a click).
  choose(who, text, options) {
    return new Promise((res) => {
      this.say([[who, text]]);
      this.opts = options; this.picked = res;
      this.el.classList.add('choosing');
      this.optsEl.replaceChildren(...options.map((o, i) => h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); this.pick(i); } }, h('kbd', {}, String(i + 1)), ' ', o)));
      this.optsEl.classList.add('hidden');
    });
  }
  pick(i) {
    if (!this.opts || i < 0 || i >= this.opts.length || this.shown < this.full.length) return;
    const res = this.picked;
    this.opts = null; this.picked = null; this.el.classList.remove('choosing'); this.optsEl.replaceChildren();
    audio.play('click', { volume: 0.6 });
    this._close();
    res(i);
  }

  // Space / E / click: finish the line, or move on to the next.
  advance() {
    if (!this.lines) return;
    if (this.shown < this.full.length) { this.shown = this.full.length; this.textEl.textContent = this.full; if (this.opts) this.optsEl.classList.remove('hidden'); return; }
    if (this.opts) return;                    // a choice waits for an answer
    this.i++;
    if (this.i < this.lines.length) { audio.play('click', { volume: 0.5 }); this._show(); return; }
    this._close();
  }
  // Esc: drop the rest of this conversation.
  skip() { if (this.lines && !this.opts) this._close(); }
  _close() {
    const done = this.done;
    this.lines = null; this.done = null; this.who = null;
    this.el.classList.add('hidden');
    root().classList.remove('talking');
    this.g.town?.speaking(null);
    audio.play('close', { volume: 0.5 });
    done?.();
  }

  update(dt) {
    if (this.opts && this.shown >= this.full.length) this.optsEl.classList.remove('hidden');
    if (!this.lines || this.shown >= this.full.length) return;
    const before = Math.floor(this.shown);
    this.shown = Math.min(this.full.length, this.shown + dt * 48);
    const now = Math.floor(this.shown);
    if (now !== before) {
      this.textEl.textContent = this.full.slice(0, now);
      this.tick += now - before;
      if (this.tick >= 4) { this.tick = 0; audio.play('hover', { volume: 0.16, pitch: this.who === 'you' ? 1.25 : 0.8 + (this.who.charCodeAt(0) % 5) * 0.07 }); }
    }
  }
}
