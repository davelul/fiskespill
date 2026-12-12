// Conversations: a box at the bottom of the screen with a small portrait, the
// speaker's name and their words typed out a letter at a time.

import { FOLK } from '../data/isles.js';
import { h, root } from './hud.js';
import { NPCS } from '../data/story.js';
import { OUTFITS } from '../models/character.js';
import { audio } from '../audio/audio.js';
import { portraitThumb } from './thumbs.js';

export class Dialogue {
  constructor(game) {
    this.g = game;
    this.portrait = h('img', { alt: '' });
    this.nameEl = h('div', { class: 'who' });
    this.textEl = h('div', { class: 'say' });
    this.optsEl = h('div', { class: 'opts' });
    this.el = h('div', { id: 'dialogue', class: 'frame click hidden', onclick: () => this.advance() },
      this.portrait, h('div', { class: 'col' }, this.nameEl, this.textEl, this.optsEl), h('div', { class: 'cont' }, h('kbd', {}, 'SPACE'), ' continue'));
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
    this.portrait.src = portraitThumb(who, npc.outfit);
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
