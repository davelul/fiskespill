// Run against a local static server with node tools/towncheck.js [url].
// Uses an isolated browser context. No existing saves are read or written.
const { chromium } = require('playwright');

async function check() {
  const g = game, t = g.town, s = G.s;
  const expect = (ok, why) => { if (!ok) throw Error(why); };
  const find = selector => document.querySelector('#harbor ' + selector);
  T.manual();
  g.panels.hideTitle(true);
  g.hud.show(true);
  Object.assign(s, { money: 970, ship: 'cutter', boat: true, rod: true, stage: 2, day: 16 });
  Object.assign(s.up, { rod: 3, line: 3, lure: 2 });
  g.onBoatChanged(true);
  g._dock(true);
  g._ashore();
  const report = [];
  for (const [shop, person] of [['market', 'nell'], ['tackle', 'otis'], ['office', 'brine'], ['shipyard', 'meg'], ['tavern', 'molly']]) {
    const p = g.harbor.places[shop], n = t.npcs[person];
    s.open[shop] = false;
    t.refresh();
    T.tp(p.x + 0.3, p.z + 0.4);
    expect(t.near?.shop === shop && t.near.label === 'Read notice', 'Missing notice at ' + shop);
    T.press('KeyE');
    expect(!g.panels.harbor && g.hud.hintT > 0, 'Closed counter ' + shop);
    s.open[shop] = true;
    t.refresh();
    T.tp(n.x + 1.2, n.z + 0.4);
    expect(t.near?.person === n && g.hud.prompt.textContent.includes(n.d.short), 'Talk to ' + person);
    const trade = t.spots.find(a => a.shop === shop), talk = t.spots.find(a => a.person === n);
    let sampled = 0;
    for (let i = -21; i <= 21; i++) for (let j = -21; j <= 21; j++) {
      const x = p.x + i / 10, z = p.z + j / 10;
      if (Math.hypot(x - p.x, z - p.z) >= trade.r || !t.canStand(x, z, t.gy(x, z))) continue;
      expect(Math.hypot(x - n.x, z - n.z) >= talk.r, 'Overlapping spots at ' + shop);
      sampled++;
    }
    expect(sampled > 100, 'Too little walking space at ' + shop);
    report.push(shop + ' · ' + sampled + ' positions without overlap');
  }
  // Visit the rebuilt town and then a fresh village without reloading. Both
  // the attached signs and the walk grid must move back with the buildings.
  const heights = Object.fromEntries(Object.entries(t.boards).map(([id, board]) => [id, board.front.anchor.y]));
  for (const stage of [3, 4, 5, 0, 1, 2]) {
    s.stage = stage;
    g.quests.rev++;
    T.tick(3);
    for (const [id, board] of Object.entries(t.boards)) {
      const p = g.harbor.places[id];
      T.tp(p.x + 0.45, p.z + 0.45);
      expect(t.near?.shop === id && t.near.label === STORY.SHOPS[id].action, 'Counter ' + id + ' at stage ' + stage);
      expect((board.front.anchor.y > heights[id]) === (stage >= 3), 'Sign height ' + id + ' at stage ' + stage);
      if (stage === 3) {
        T.press('KeyE');
        expect(g.panels.harbor && g.panels.tab === id, 'Opened wrong shop at ' + id);
        g.panels.closeHarbor();
      }
    }
    for (const z of [-3.6, -1, 1, 2.66]) {
      expect(t.canStand(4, z, t.gy(4, z)) && t.canStand(z, 4, t.gy(z, 4)), 'Blocked staircase at stage ' + stage);
    }
    expect(!t.canStand(7, 7, t.gy(7, 7)), 'Walkable fountain at stage ' + stage);
  }
  report.push('All five shop signs, counters and both stairways at stages 0–5');
  T.give(12, 4);
  s.hold.forEach(h => { h.ld = 'm'; });
  delete s.hold.at(-1).ld;
  const keep = s.hold[0].id;
  s.contracts = [{ id: keep, need: 5, have: 0, reward: 100 }];
  T.tp(22.5, 11.1);
  T.press('KeyE');
  expect(g.panels.tab === 'market' && find('.reserve input') && !find('.reserve input').checked, 'Default order protection');
  const free = ST.atMarket().filter(it => !s.contracts.some(c => c.id === it.id));
  const payout = free.reduce((a, it) => a + ST.salePrice(it), 0);
  find('.quote button').click();
  expect(s.money === 970 + payout && s.hold.length === 12 - free.length, 'Incorrect sale');
  expect(find('.quote button').disabled && find('.fishrow button').disabled, 'Order-only state');
  const toggle = find('.reserve input');
  toggle.focus();
  toggle.click();
  toggle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, code: 'Escape' }));
  T.tick(2);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' }));
  expect(!g.panels.harbor, 'Escape from focused order checkbox');
  T.press('KeyE');
  expect(find('.quote button').disabled, 'Reset opt-in on exit');
  find('.reserve input').click();
  find('.quote button').click();
  expect(s.hold.length === 1 && ST.aboard(s.hold[0]), 'Only sell landed catch');
  g.panels.closeHarbor();
  s.money = 970;
  T.tp(8.2, 45.5);
  T.press('KeyE');
  expect(g.panels.tab === 'tackle' && find('.item .t').textContent === 'Feather Jig', 'Wrong upgrade');
  expect(find('.item .right').textContent.includes('$30 left'), 'Incorrect balance preview');
  find('.item button').click();
  expect(s.money === 30 && s.up.lure === 3, 'Incorrect purchase');
  find('.item .off').click();
  expect(s.money === 30, 'Charged for unavailable gear');
  g.panels.closeHarbor();
  T.tick(3);
  expect(g.hud.prompt.classList.contains('local'), 'Missing counter prompt after exit');
  // Check both sides of the terrace as the counter extends towards the street.
  const { portraitThumb } = await import('/src/ui/thumbs.js');
  for (const [id, n] of Object.entries(t.npcs)) {
    expect(n.d.outfit.trade, 'Missing town outfit for ' + id);
    const img = new Image();
    img.src = portraitThumb(id, n.d.outfit);
    await img.decode();
    expect(img.naturalWidth > 0, 'Missing portrait for ' + id);
  }
  for (const tier of [1, 2, 3, 0]) {
    s.sushi.tier = tier;
    g.quests.rev++;
    T.tick(3);
    const chef = t.npcs.kenji, door = g.harbor.places.sushi;
    T.tp(chef.x + 0.4, chef.z + 1);
    expect(t.near?.person === chef, 'Cannot talk to Bertie at tier ' + tier);
    T.tp(door.x, door.z + 0.6);
    expect(t.near?.label.includes(tier ? 'Saltwhistle Sushi' : 'Waterfront Lot'), 'Restaurant entrance at tier ' + tier);
  }
  report.push(Object.keys(t.npcs).length + ' town portraits and all four restaurant states');
  // Hand in an offshore catch, then sell three species and speak to Nell again.
  const { harbourFish } = await import('/src/data/fish.js');
  Object.assign(s, { stage: 0, open: {}, done: { q1: 1, q2: 1, q3: 1, q4: 1 },
    hold: [], quest: { id: 'q5', step: 1, n: 0, got: {} } });
  const species = ST.FISH.find(sp => sp.zone === 1 && !harbourFish(sp.id) && sp.method === 'rod');
  for (let i = 0; i < 6; i++) ST.addCatch(species, species.kg[0]);
  s.hold.forEach(it => { it.ld = 'm'; });
  g.quests.rev++;
  T.tick(3);
  expect(t.npcs.nell.mark === t.npcs.nell.marks['?'], 'Delivery marker');
  await T.e(19.9, 9.7);
  expect(s.open.market && !s.open.tackle && s.quest?.id === 'q6', 'Market unlock');
  expect(!t.boards.market.m.visible && t.boards.tackle.m.visible, 'Boards after delivery');
  T.give(3, 3);
  s.hold.forEach(it => { it.ld = 'm'; });
  T.tp(22.5, 11.1);
  T.press('KeyE');
  find('.quote button').click();
  g.panels.closeHarbor();
  expect(s.quest.step === 1, 'Stock the Stalls');
  await T.e(19.9, 9.7);
  expect(s.open.tackle && !t.boards.tackle.m.visible, 'Tackle unlock');
  await g.dialogue.portrait.decode();
  report.push('Nell · delivery, market, three species and tackle unlock');
  return report;
}

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await b.newPage();
    await p.goto(process.argv[2] || 'http://127.0.0.1:3000/');
    await p.waitForFunction(() => window.game?.panels.titleEl);
    await require('./testkit.js')(p);
    console.log(await p.evaluate(check), 'Town and counter checks passed.');
  } finally { await b.close(); }
})();
