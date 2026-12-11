// Phase I sea report: hull damage from the sea (green water + breaking crests, %/min of the hull, hits), roll and
// pitch, seconds awash, for every boat in its own sea and the next, in rain and storm (and clear in the next).
// Usage: node tools/seareport.js [ships|all] [seconds]   e.g. node tools/seareport.js cutter,trawler 60
const open = require('./m2kit.js');
const ROWS = (process.argv[2] || 'all'), SECS = +(process.argv[3] || 60);
(async () => {
  const { page, close } = await open(800, 480, '?dev=1');
  await page.waitForFunction(() => window.dev, null, { timeout: 30000 });
  const r = await page.evaluate(async ([ROWS, SECS]) => {
    T.after('q50');
    const SEA = { 1: [135, 500], 2: [45, 1700], 3: [135, 3500], 4: [300, 5600], 5: [60, 8500], 6: [90, 14000], 7: [0, 14000], 8: [270, 14000], 9: [180, 16500] };
    const SHIPS = ['dinghy', 'skiff', 'cutter', 'trawler', 'longliner', 'seiner', 'icebreaker', 'explorer', 'bane'];
    const HOME = { dinghy: 1, skiff: 2, cutter: 3, trawler: 4, longliner: 5, seiner: 6, icebreaker: 7, explorer: 8, bane: 9 };
    const out = [];
    let g = 0, b = 0, ng = 0, nb = 0;
    const ship = game.ship;
    ship._hit = function (d, k, src) { this._lastDmg = d; if (d < 0.05) return; if (src === 'green') { g += d; ng++; } else { b += d; nb++; } };
    ship.damage = () => {};
    for (const id of SHIPS) {
      if (ROWS !== 'all' && !ROWS.split(',').includes(id)) continue;
      const z0 = HOME[id];
      for (const z of [z0, z0 + 1].filter((v) => v <= 9)) for (const w of (z === z0 ? ['rain', 'storm'] : ['clear', 'rain', 'storm'])) {
        dev.boat(id); dev.go(...SEA[z]); dev.weather(w, true);
        const zw = game.world.info.zone.weather[['clear', 'cloudy', 'fog', 'rain', 'storm', 'snow'].indexOf(w)];
        if (!zw) continue;
        const res = {};
        for (const mode of ['run', 'still']) {
          dev.go(...SEA[z]);
          ship.place(ship.x, ship.z, ship.heading); for (let i = 0; i < 60; i++) game.tick(1 / 30, false); ship.lever = mode === 'run' ? 0.6 : 0; ship.throttle = ship.lever; g = b = ng = nb = 0;
          let mr = 0, mp = 0, dw = 0;
          for (let i = 0; i < 30 * SECS; i++) { G.s.hp = 1; G.s.time = 12; game.tick(1 / 30, false); mr = Math.max(mr, Math.abs(ship.roll)); mp = Math.max(mp, Math.abs(ship.pitch)); dw += ship.deckWater > 0.3 ? 1 / 30 : 0; }
          const k = 100 * 60 / SECS / ship.stats.hpMax;
          res[mode] = `${(g * k).toFixed(0)}+${(b * k).toFixed(0)}% (${ng}/${nb}) r${(mr * 57.3).toFixed(0)} p${(mp * 57.3).toFixed(0)} aw${dw.toFixed(0)}`;
        }
        out.push([id, 'z' + z, w, game.sea.amp.toFixed(2), (game.sea.amp / ship.stats.wave).toFixed(2), res.run, res.still].join('\t'));
      }
    }
    return out;
  }, [ROWS, SECS]);
  console.log('ship\tsea\twthr\tamp\tratio\trun green+break %/min (hits) roll pitch awash\tstill');
  console.log(r.join('\n'));
  await close();
})();
