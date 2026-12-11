// The animal journal: sail close to an animal and it goes in the book. Animals on the move (dolphins, the
// big shadow) have to be followed for a few seconds first. No sketching and no lying still (Petter, Dec 2026).

import { G, saveGame } from './state.js';
import { ANIMAL_BY_ID } from '../data/animals.js';
import { audio } from '../audio/audio.js';
import { ico } from '../ui/icons.js';

const FOLLOW = 3;   // seconds you have to keep up with an animal on the move

export class Observe {
  constructor(game) {
    this.g = game;
    this.target = null;   // { animal, x, z, key, place }
    this.k = 0;           // 0..1 how long you have kept up with a moving animal
    this.seen = new WeakSet(); // things already noted this time out (a sandbar's seals count once)
  }

  // Everything nearby that can go in the journal: [{ animal, x, z, reach, still, key, place }]
  _candidates(ship) {
    const out = [], g = this.g, L = g.life, w = g.world;
    const near = (x, z, r) => Math.hypot(x - ship.x, z - ship.z) < r + 30;
    for (const list of [w.fixed, ...[...w.chunks.values()].map((c) => c.props)]) for (const p of list) if (p.fauna && near(p.x, p.z, p.r)) out.push({ animal: p.fauna, x: p.x, z: p.z, reach: (p.isleR ?? p.r) + 12, still: true, key: p, place: p.place });
    if (L.whale.on) out.push({ animal: 'whale', x: L.whale.x, z: L.whale.z, reach: 30, still: true, key: L.whale });
    if (L.pod.on) out.push({ animal: 'dolphin', x: L.pod.list[0].x, z: L.pod.list[0].z, reach: 16, still: false, key: L.pod });
    if (L.turtle.on) out.push({ animal: 'turtle', x: L.turtle.x, z: L.turtle.z, reach: 14, still: true, key: L.turtle });
    if (L.seal.on) out.push({ animal: L.seal.kind === 'otter' ? 'otter' : L.seal.kind === 'pale' ? 'harpseal' : 'seal', x: L.seal.x, z: L.seal.z, reach: 14, still: true, key: L.seal });
    if (L.levi.on) out.push({ animal: 'shadow', x: L.levi.x, z: L.levi.z, reach: 34, still: false, key: L.levi.key ?? L.levi });   // a new key each time it passes
    return out;
  }

  update(dt) {
    const g = this.g, ship = g.ship;
    const can = g.mode === 'sea' && !g.sinking;
    if (!can) { this.target = null; this.k = 0; if (g.mode !== 'sea') this.seen = new WeakSet(); return; }
    let best = null, bd = 1e9;
    const st = g.quests.step;
    const wantedPlaces = st?.type === 'observe' && st.places ? st.places.filter((p) => !G.s.quest.got[p]) : [];
    const wantedAnimals = st?.type === 'observe' && st.animals ? st.animals.filter((a) => !G.s.quest.got[a]) : st?.type === 'observe' && st.animal && st.n ? [st.animal] : [];
    for (const c of this._candidates(ship)) {
      const priority = (c.place && wantedPlaces.includes(c.place)) || wantedAnimals.includes(c.animal);
      if (this.seen.has(c.key) && !(priority && !st.n)) continue;   // a place or animal the story still wants counts again (not a repeat sighting)
      const d = Math.hypot(c.x - ship.x, c.z - ship.z), score = d - (priority ? 1000 : 0); // what the story wants comes first
      if (d < c.reach && score < bd) { bd = score; best = c; }
    }
    if (!best || best.key !== this.target?.key) { this.k = 0; }
    this.target = best;
    if (!best) return;
    if (best.still) { this._done(best); return; }
    this.k += dt / FOLLOW;
    if (this.k >= 1) this._done(best);
  }

  _done(c) {
    const s = G.s, a = ANIMAL_BY_ID[c.animal], first = !s.animals[c.animal];
    this.seen.add(c.key); this.target = null; this.k = 0;
    const e = s.animals[c.animal] ??= { n: 0, day: s.day };
    e.n++; G.dirty = true;
    audio.play(first ? 'newspecies' : 'equip', { volume: first ? 0.8 : 0.5 });
    this.g.hud.toast(first ? `${ico('book')} New page in the animal journal: <b>${a.name}</b>` : `${ico('book')} Another ${a.name.toLowerCase()} in the journal (${e.n})`, 4);
    this.g.quests.observed(c.animal, c.place);
    saveGame();
  }

  get prompt() {
    if (!this.target || this.target.still) return null;
    // a bar that fills while you keep up with it (in 2% steps, so the prompt is not rebuilt every frame)
    const a = ANIMAL_BY_ID[this.target.animal], pct = Math.min(100, Math.round(this.k * 50) * 2);
    return `${ico('book')} Keep up with the ${a.name.toLowerCase().replace(/^the /, '')}… <span class="sketchbar"><i style="width:${pct}%"></i></span>`;
  }
}
