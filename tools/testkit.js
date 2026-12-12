// Dev-only test helpers for Playwright. Usage: const kit = require("./testkit.js"); await kit(page);
// after the game has started (see tools/walkcheck.js for how to open a page and start a new game).
// Installs window.T in the page: T.manual() stops the frame loop, T.tick(n, draw) steps it, T.tp(x, z) puts
// you somewhere in town, T.near() is what E would do, T.e(x, z) presses E there and runs the conversation,
// T.talk() runs a conversation to its end, T.q() is the quest tracker line, T.give(n, kinds) adds fish,
// T.fish(wx, wz) casts at a world point and lands the fish. Also window.G (state), ST (state module), STORY.
module.exports = async (page) => page.evaluate(async () => {
  const g = window.game;
  const st = await import('/src/game/state.js');
  const story = await import('/src/data/story.js');
  window.G = st.G; window.ST = st; window.STORY = story;
  const T = window.T = {};
  T.manual = () => { g.frame = () => {}; };
  T.tick = (n = 1, draw = false) => { for (let i = 0; i < n; i++) g.tick(1 / 30, draw && i === n - 1); };
  T.press = (code) => { g.pressed.push(code); T.tick(1); };
  T.tp = (x, z) => { const p = g.town.snap(x, z); const pl = g.town.pl; pl.x = p.x; pl.z = p.z; pl.y = g.town.gy(p.x, p.z); T.tick(2); };
  T.near = () => g.town.near?.label ?? null;
  // run a conversation to its end, returning the lines seen
  T.talk = async () => {
    const seen = [];
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 0));
      if (g.panels.fading) { await new Promise((r) => setTimeout(r, 300)); continue; }
      if (!g.dialogue.open) { if (!g.quests.busy) break; T.tick(1); continue; }
      const ln = g.dialogue.lines[g.dialogue.i];
      if (seen[seen.length - 1] !== ln) seen.push(ln);
      g.pressed.push('Space'); T.tick(2);
    }
    return seen.map((l) => l[0] + ': ' + l[1].slice(0, 46));
  };
  T.e = async (x, z) => { if (x != null) T.tp(x, z); const lab = T.near(); g.pressed.push('KeyE'); T.tick(1); const lines = await T.talk(); return { lab, lines }; };
  T.q = () => { const o = g.quests.objective(); return `[${G.s.quest ? G.s.quest.id + '.' + G.s.quest.step : '-'}] ${o.title}: ${o.text}${o.of ? ' ' + o.n + '/' + o.of : ''}`; };
  T.give = (n, kinds = 1) => { const ids = ['rock_goby', 'sand_smelt', 'young_pollack', 'corkwing_wrasse']; const all = st.FISH.filter((f) => f.zone === 1 && f.method === 'rod'); for (let i = 0; i < n; i++) { const sp = all[i % kinds]; st.addCatch(sp, sp.kg[0]); } };
  // fish for real: aim at a world point, cast, hook, win the reel game
  T.fish = (wx, wz) => {
    const f = g.fishing, log = [];
    const p = g.gfx.worldToScreen(new (g.gfx.target.constructor)(wx, 0, wz)); g.mouse.x = p.x; g.mouse.y = p.y;
    const until = (fn, max = 3000) => { for (let i = 0; i < max; i++) { if (fn()) return true; T.tick(1); } return false; };
    if (!f.active) { g.pressed.push('Space'); g.keys.add('Space'); T.tick(1); g.keys.delete('Space'); T.tick(3); }
    log.push(f.state);
    if (f.state !== 'ready' || !until(() => g.rig.pl.mode !== 'auto', 180)) return log;
    g.pressed.push('Space'); g.keys.add('Space'); T.tick(24); g.keys.delete('Space'); T.tick(2);
    log.push(f.state);
    if (!until(() => f.state === 'bite' || f.state === 'ready', 1200)) return log.concat('no bite');
    if (f.state !== 'bite') return log.concat('landed nowhere');
    g.pressed.push('Space'); g.keys.add('Space'); T.tick(1); g.keys.delete('Space');
    log.push(f.state);
    // React through the same held / pressed keys as the player. A fight can
    // move back to reel after a missed landing, so handle both in one loop.
    for (let i = 0; i < 4000 && (f.state === 'reel' || f.state === 'gaff'); i++) {
      const m = f.mg, held = g.keys.has('Space');
      g.keys.delete('KeyA'); g.keys.delete('KeyD');
      let reel = true;
      if (f.state === 'gaff') reel = f.gaff.k >= 0.7;
      else if (m.jump) reel = m.moodT >= 0.81 * m.moodDur;
      else if (m.splashWin > 0) reel = true;
      else if (m.next === 'jump' || m.next === 'dig') reel = false;
      else if (m.mood === 'dig') reel = !held && m.time - m.lastPump > 0.32;
      else if ((m.next ?? m.mood) === 'side') g.keys.add(m.dir === 1 ? 'KeyA' : 'KeyD');
      else if (m.mood === 'run') reel = held && !m.straining;
      if (reel && !held) g.pressed.push('Space');
      if (reel) g.keys.add('Space'); else g.keys.delete('Space');
      T.tick(1);
    }
    g.keys.delete('Space'); g.keys.delete('KeyA'); g.keys.delete('KeyD');
    until(() => f.state === 'ready' || f.state === 'idle', 200);
    // dismiss the catch card
    for (let i = 0; i < 90 && g.hud.cardOpen; i++) { if (i % 15 === 14) { g.pressed.push('Space'); g.keys.add('Space'); T.tick(1); g.keys.delete('Space'); } T.tick(1); }
    log.push(f.state, 'hold=' + G.s.hold.length);
    return log;
  };
});
