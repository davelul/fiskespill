// Dev-only: can every person, door, quest item and lamp in town really be walked to?
//
//   node tools/walkcheck.js          (needs Playwright; serves the repo itself)
//
// It floods the town from the arrival point with the walker's own rule (town.canStand),
// so it knows the true walking distance to everything you can press E on, and it fails
// when something cannot be reached or only by a long way round. Run it after moving
// props, people or pickups: a playthrough that teleports will not notice a blocked path.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
  });
});

// Runs in the page, once for each stage of the town.
function check(stage) {
  const g = window.game, t = g.town, s = window.G.s;
  s.rod = true; s.boat = true; s.stage = stage; s.lamps = {};
  s.quest = { id: 'q4', step: 0, n: 0, got: {} };
  g.quests.rev++; g.onBoatChanged(true);
  for (let i = 0; i < 5; i++) g.tick(1 / 30, false);

  const H = 0.2, X0 = -62, N = 700, at = (i, j) => j * N + i;
  const seen = new Uint8Array(N * N), ys = new Float32Array(N * N), dist = new Float32Array(N * N);
  const start = t.snap(window.ARRIVE.x, window.ARRIVE.z);
  const si = Math.round((start.x - X0) / H), sj = Math.round((start.z - X0) / H), q = [si, sj];
  seen[at(si, sj)] = 1; ys[at(si, sj)] = t.gy(start.x, start.z);
  for (let h = 0; h < q.length;) {
    const i = q[h++], j = q[h++], y0 = ys[at(i, j)];
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= N || b >= N || seen[at(a, b)]) continue;
      const x = X0 + a * H, z = X0 + b * H;
      if (!t.canStand(x, z, y0)) continue;
      seen[at(a, b)] = 1; dist[at(a, b)] = dist[at(i, j)] + H; ys[at(a, b)] = t.gy(x, z); q.push(a, b);
    }
  }
  // shortest walk to any point from which the spot can be used (a little inside its radius)
  const walkTo = (x, z, r) => {
    let best = Infinity;
    const R = Math.ceil(r / H) + 1, ci = Math.round((x - X0) / H), cj = Math.round((z - X0) / H);
    for (let a = ci - R; a <= ci + R; a++) for (let b = cj - R; b <= cj + R; b++) {
      if (a < 0 || b < 0 || a >= N || b >= N || !seen[at(a, b)]) continue;
      if (Math.hypot(X0 + a * H - x, X0 + b * H - z) <= r - 0.35) best = Math.min(best, dist[at(a, b)]);
    }
    return best;
  };
  const spots = t._spots().map((p) => ({ name: p.label, x: p.x, z: p.z, r: p.r }));
  for (const id in t.pickups) spots.push({ name: 'item ' + id, x: t.pickups[id].x, z: t.pickups[id].z, r: 1.9 });
  g.harbor.lamps.forEach(({ x, z }, i) => spots.push({ name: 'lamp ' + i, x, z, r: 2.8 }));
  return spots.map((p) => {
    const walk = walkTo(p.x, p.z, p.r), straight = Math.hypot(p.x - start.x, p.z - start.z);
    const verdict = walk === Infinity ? 'FAIL' : walk > straight * 2.5 + 25 ? 'LONG' : 'ok';   // (up a hill and round by the steps is fine; round the whole shipyard is not)
    return { ...p, walk: walk === Infinity ? null : walk, straight, verdict };
  });
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForFunction(() => window.game && document.querySelector('#title .btn'), null, { timeout: 90000 });
  await page.evaluate(() => { localStorage.clear(); }); await page.reload();
  await page.waitForFunction(() => window.game && document.querySelector('#title .btn'), null, { timeout: 90000 });
  await page.evaluate(() => [...document.querySelectorAll('#title .btn')].find((b) => b.textContent.startsWith('New Game')).click());
  await page.waitForFunction(() => window.game.dialogue.open, null, { timeout: 90000 });
  await page.evaluate(async () => {
    window.G = (await import('/src/game/state.js')).G; window.STORY = await import('/src/data/story.js');
    window.ARRIVE = (await import('/src/world/town.js')).ARRIVE;
    const g = window.game; g.frame = () => {}; g.dialogue.skip();
    for (let i = 0; i < 400 && (g.dialogue.open || g.quests.busy); i++) { await new Promise((r) => setTimeout(r, 0)); if (g.dialogue.open) g.pressed.push('Space'); g.tick(1 / 30, false); }
  });
  let bad = 0; const seenLine = new Set();
  for (const stage of [0, 1, 2, 3, 4, 5]) {
    for (const p of await page.evaluate(check, stage)) {
      if (p.verdict !== 'ok') bad++;
      const line = `${p.verdict.padEnd(4)} ${p.name.padEnd(38)} ${p.x.toFixed(1).padStart(6)},${p.z.toFixed(1).padStart(5)}  straight ${p.straight.toFixed(0).padStart(3)} m  walk ${p.walk == null ? '  -' : p.walk.toFixed(0).padStart(3)} m`;
      if (p.verdict !== 'ok') console.log(`stage ${stage}: ${line}`); else if (!seenLine.has(line)) { seenLine.add(line); console.log(line); }
    }
  }
  console.log(bad ? `\n${bad} spot(s) cannot be walked to, or only by a long way round.` : '\nEverything in town can be walked to.');
  await browser.close(); server.close(); process.exit(bad ? 1 : 0);
})();
