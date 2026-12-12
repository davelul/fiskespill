// What every small port out at sea has in common (Frostfang Station, the Last Lantern): the people who stand on
// it with their '!' and '?' marks, the counter you trade at, and the prop the world gathers into its collision
// and island lists. Built like Ironholm (world/ironholm.js): step ashore from the jetty (town.landingNear), walk up
// to someone and press E, or to the counter (ui/panels.js opens the port's own tab).
// A subclass builds its island in build() and returns { group, lamps, jetty: { x, z0, z1, hw }, R, spots, stall }.

import * as THREE from 'three';
import { buildCharacter } from '../models/character.js';
import { QY } from '../models/harbor.js';
import { NPCS, npcAt, PORTS } from '../data/story.js';
import { PLACES } from './landmarks.js';
import { glyph } from './town.js';
import { G, saveGame } from '../game/state.js';
import { angDiff } from '../util.js';

const GOLD = 0xffcf5c;

export class Outpost {
  // port: the id in story.js PORTS ('frost'); tab: the panel tab of its counter; hint: said the first time you trade
  constructor(game, port, tab, hint) {
    this.g = game;
    this.port = port; this.tab = tab; this.hint = hint;
    this.place = PORTS[port].place;
    this.flag = PORTS[port].flag;
    this.props = game.landmarks.props;
    const p = PLACES[this.place];
    this.at = p;
    const isl = this.build();
    isl.group.position.set(p.x, 0, p.z);
    if (isl.rot) isl.group.rotation.y = isl.rot;
    game.scene.add(isl.group);
    this.group = isl.group;
    this.lamps = isl.lamps ?? [];
    const R = isl.R;
    this.props.push({ group: isl.group, x: p.x, z: p.z, r: isl.solidR ?? R * 0.84, isle: isl.isle ?? 1, isleR: R, ph: 0, place: this.place, port });
    const J = isl.jetty;
    if (J) {
      for (let z = J.z0 + 2; z <= J.z1; z += 3) this.props.push({ group: new THREE.Group(), x: p.x + J.x, z: p.z + z, r: 1.6, isle: null, ph: 0, noSurf: true });
      this.props.push({ group: new THREE.Group(), x: p.x + J.x, z: p.z + (J.z0 + J.z1) / 2, r: 0, box: { x: p.x + J.x, z: p.z + (J.z0 + J.z1) / 2, hx: J.hw, hz: (J.z1 - J.z0) / 2, noSurf: true }, isle: null, ph: 0 });
    }
    for (const b of isl.boxes ?? []) this.props.push({ group: new THREE.Group(), x: p.x + b.x, z: p.z + b.z, r: 0, box: { x: p.x + b.x, z: p.z + b.z, hx: b.hx, hz: b.hz, noSurf: !!b.noSurf }, isle: null, ph: 0 });
    p.r = R;
    for (const l of this.lamps) this.props.push({ group: new THREE.Group(), x: l.x + p.x, z: l.z + p.z, r: 0, isle: null, ph: 0, light: { y: l.y, color: l.color ?? 0xffc27a, range: l.range ?? 9 } });
    for (const l of isl.glows ?? []) this.props.push({ group: new THREE.Group(), x: l.x + p.x, z: l.z + p.z, r: 0, isle: null, ph: 0, light: { y: l.y, color: l.color, range: l.range } });
    this.stall = { x: p.x + isl.stall.x, z: p.z + isl.stall.z, label: isl.stall.label };

    this.people = {};
    for (const [id, [x, z, face, pose]] of Object.entries(isl.spots)) {
      const ch = buildCharacter(NPCS[id].outfit, NPCS[id].scale ?? 1);
      const y = isl.y ?? QY;
      ch.group.position.set(p.x + x, y, p.z + z); ch.group.rotation.y = face;
      game.scene.add(ch.group);
      const marks = { '!': glyph('!', GOLD), '?': glyph('?', GOLD), '?w': glyph('?', 0x9fb2c4) };
      for (const m of Object.values(marks)) { m.visible = false; m.position.set(p.x + x, y + 2.35, p.z + z); game.scene.add(m); }
      this.people[id] = { id, ch, pose, marks, x: p.x + x, z: p.z + z, y };
    }
    this.refresh();
  }

  build() { throw new Error('Outpost.build'); }

  get open() { return !!G.s.flags[this.flag]; }
  present() { return Object.keys(this.people).filter((id) => npcAt(id, G.s) === this.port); }

  refresh() {
    const s = G.s, q = this.g.quests;
    for (const id in this.people) {
      const pp = this.people[id], here = npcAt(id, s) === this.port;
      pp.ch.group.visible = here;
      const mk = here ? q?.marker(id) : null, key = mk ? (mk.ch === '?' && !mk.ready ? '?w' : mk.ch) : null;
      for (const k in pp.marks) pp.marks[k].visible = k === key;
      pp.mark = key ? pp.marks[key] : null;
    }
    this._rev = q?.rev;
  }

  openTrade() {
    const g = this.g, p = g.panels, key = 't_' + this.port;
    g.fishing.stop(true);
    if (!G.s.flags[key]) { G.s.flags[key] = true; if (this.hint) g.hud.showHint(this.hint, 8); }
    p.onHarborClose = null;
    p.openHarbor(this.tab);
    saveGame();
  }
  async talk(id) {
    const g = this.g, p = g.panels;
    p.onHarborClose = null; p.closeHarbor();
    await g.quests.talk(id);
  }

  // Close enough to see (things that move only run then).
  get nearby() { const g = this.g; return Math.hypot(g.at.x - this.at.x, g.at.z - this.at.z) < 260; }

  update(dt, t) {
    const g = this.g;
    if (g.quests.rev !== this._rev) this.refresh();
    if (!this.nearby) return;
    this.animate?.(dt, t);
    for (const id in this.people) {
      const pp = this.people[id];
      if (!pp.ch.group.visible) continue;
      const talking = g.mode === 'town' && g.town.site?.place === this.place && g.town.talkTo === id;
      if (talking) pp.ch.group.rotation.y += angDiff(pp.ch.group.rotation.y, Math.atan2(g.town.pl.x - pp.x, g.town.pl.z - pp.z)) * Math.min(1, dt * 6);
      pp.ch.animate(dt, pp.pose);
      if (pp.mark) {
        pp.mark.visible = !g.dialogue.open;
        pp.mark.position.y = pp.y + 2.35 + Math.sin(t * 2.6 + pp.x) * 0.1;
        pp.mark.scale.setScalar(1 + Math.sin(t * 5.2) * 0.05);
      }
    }
  }
}
