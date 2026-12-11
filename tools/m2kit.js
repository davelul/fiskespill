// Opens the game in headless Chromium with a new save and the milestone 2 helpers installed (T.after, T.meet,
// T.sea, T.home). Usage: const { page, close } = await require('./m2kit.js')(); see HANDOFF.md.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg' };
module.exports = async function open(w = 1280, h = 760, q = '') {   // q: a query string, e.g. '?dev=1'
  const server = http.createServer((req, res) => { const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0])); fs.readFile(f, (e, d) => { if (e) return res.writeHead(404).end(); res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }).end(d); }); });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message, e.stack?.split('\n')[1]));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html${q}`);
  await page.waitForFunction(() => window.game && document.querySelector('#title .btn'), null, { timeout: 90000 });
  await page.evaluate(() => [...document.querySelectorAll('#title .btn')].find((b) => b.textContent.startsWith('New Game')).click());
  await page.waitForFunction(() => window.game.dialogue.open, null, { timeout: 90000 });
  await require(path.join(ROOT, 'tools/testkit.js'))(page);
  await page.evaluate(async () => { game.dialogue.skip(); await T.talk(); T.manual(); });
  // helpers for milestone 2
  await page.evaluate(() => {
    T.after = (qid) => { // mark every quest before qid done, as a fresh player would have it
      for (const q of STORY.QUESTS) { if (q.id === qid) break; G.s.done[q.id] = 1; for (const k of q.reward?.open ?? []) G.s.open[k] = true; if (q.reward?.stage != null) G.s.stage = q.reward.stage; if (q.reward?.boat) G.s.boat = true; if (q.reward?.ship) G.s.ship = q.reward.ship; if (q.reward?.hull != null) G.s.hull = q.reward.hull; }
      G.s.quest = null; G.s.rod = true; game.quests.rev++; game.onBoatChanged(); game.town.refresh();
    };
    T.meet = async (id) => { const n = game.town.npcs[id]; return T.e(n.x + 0.8, n.z + 0.8); };
    T.sea = (x, z) => { game.setSail(); game.ship.place(x, z, 0); T.tick(5); };
    T.home = () => { game._dock(true); game._ashore(); T.tick(5); };
  });
  return { page, browser, server, close: async () => { await browser.close(); server.close(); } };
};
