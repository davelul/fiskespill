// Dev-only helpers for tools/viewer.html
import * as THREE from 'three';
import { G } from '../src/game/state.js';
import { WEATHER_TYPES, WEATHER_INFO } from '../src/world/weather.js';
import { atBearing } from '../src/util.js';
import { SHIP_BY_ID, SHIPS } from '../src/data/ships.js';
import { UPGRADES } from '../src/data/upgrades.js';
import { buildBoat } from '../src/models/boat.js';
import { FISH, FISH_BY_ID } from '../src/data/fish.js';
import { buildFish, buildFishShadow, fishLength, animateFish } from '../src/models/fishmodel.js';

export function boat(id, up = {}) {
  if (up === 'max') { up = {}; for (const u of UPGRADES) up[u.id] = u.tiers.length - 1; }
  if (typeof up === 'number') { const n = up; up = {}; for (const u of UPGRADES) up[u.id] = Math.min(n, u.tiers.length - 1); }
  return buildBoat(SHIP_BY_ID[id], up);
}

// --- fish model review -------------------------------------------------------
// The camera sits toward +X/+Z looking down at 38 deg, so on screen "right" is
// (+X, -Z) and "away" is (-X, -Z). Sheets are laid out in screen space.
const SIN = Math.sin((38 * Math.PI) / 180), COS = Math.cos((38 * Math.PI) / 180), Q = Math.SQRT1_2;
function place(obj, sx, sy, h) {
  const d = (sy - h * COS) / SIN; // distance along the "away" ground axis
  obj.position.set(Q * sx - Q * d, h, -Q * sx - Q * d);
}

// Every species of a zone (0 = all) in a grid, in data order: left to right, top to bottom.
// opts: { shape, ids, cols, size, dx, dy, h, yaw, anim, shadow, real }
//   ?m=../tools/dev.js&f=fishSheet&a=[3]&view=6.5&float=0&amp=0
export function fishSheet(zone = 1, opts = {}) {
  let list = FISH.filter((f) => !zone || f.zone === zone);
  if (opts.shape) list = list.filter((f) => f.shape === opts.shape);
  if (opts.ids) list = opts.ids.map((id) => FISH_BY_ID[id]);
  const cols = opts.cols ?? Math.max(1, Math.ceil(Math.sqrt(list.length * 1.9)));
  const rows = Math.ceil(list.length / cols);
  const size = opts.size ?? 1.2, dx = opts.dx ?? 1.5, dy = opts.dy ?? 1.25, h = opts.shadow ? 0.03 : opts.h ?? 1.5;
  const yaw = opts.yaw ?? 2.0;
  const group = new THREE.Group(), items = [];
  list.forEach((sp, i) => {
    const m = opts.shadow ? buildFishShadow(sp) : buildFish(sp);
    m.scale.setScalar(opts.real ? fishLength(sp, sp.kg[1]) : size);
    m.rotation.y = yaw;
    place(m, ((i % cols) - (cols - 1) / 2) * dx, ((rows - 1) / 2 - Math.floor(i / cols)) * dy, h);
    group.add(m);
    items.push(m);
  });
  console.log('fishSheet:', list.map((f, i) => i + ' ' + f.id).join(', '));
  const res = { group, list: list.map((f) => f.id), view: Math.max(rows * dy, (cols * dx * 9) / 16) + 0.3 };
  res.update = (dt, t) => { if (opts.anim) for (const m of items) animateFish(m, t, 1); if (opts.spin) for (const m of items) m.rotation.y = yaw + t * opts.spin; };
  return res;
}

// One species, large. opts: { size, yaw, h, anim, shadow }
export function fishOne(id, opts = {}) {
  return fishSheet(0, { ids: [id], size: opts.size ?? 4, ...opts });
}

// Headless check: builds every species + shadow and collects triangle counts and problems.
// Read the result with the viewer's `obj.stats` (e.g. shot.js eval "obj.stats").
export function fishAll() {
  const per = {}, problems = [];
  let total = 0;
  const finite = (g) => { const a = g.attributes.position.array; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return a.length > 0; };
  for (const sp of FISH) {
    let tris = 0;
    try {
      const g = buildFish(sp);
      const box = new THREE.Box3().setFromObject(g), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      g.traverse((o) => {
        if (!o.isMesh) return;
        tris += o.geometry.attributes.position.count / 3;
        if (!finite(o.geometry)) problems.push(sp.id + ': non-finite geometry');
        const n = o.geometry.attributes.normal.array;
        for (let i = 0; i < n.length; i++) if (!Number.isFinite(n[i])) { problems.push(sp.id + ': NaN normal'); break; }
      });
      const tail = g.children.find((o) => o.name === 'tail');
      if (!tail || !tail.isGroup) problems.push(sp.id + ': no tail group child');
      if (Math.abs(Math.max(s.x, s.z) - 1) > 1e-3) problems.push(sp.id + ': not normalised ' + s.x.toFixed(3) + ' x ' + s.z.toFixed(3));
      if (c.length() > 1e-3) problems.push(sp.id + ': not centred');
      const ud = g.userData;
      if (!(ud.length === 1 && Number.isFinite(ud.height) && Number.isFinite(ud.width) && ud.mouth?.isVector3 && Number.isFinite(ud.mouth.lengthSq()))) problems.push(sp.id + ': bad userData');
      animateFish(g, 1.23, 1);
      const sh = buildFishShadow(sp);
      if (!sh.isMesh || !finite(sh.geometry)) problems.push(sp.id + ': bad shadow');
      const sb = new THREE.Box3().setFromObject(sh).getSize(new THREE.Vector3());
      if (Math.abs(Math.max(sb.x, sb.z) - 1) > 0.02 || sb.y > 1e-3) problems.push(sp.id + ': shadow size ' + sb.x.toFixed(2) + ',' + sb.y.toFixed(3) + ',' + sb.z.toFixed(2));
      for (const kg of sp.kg) if (!(fishLength(sp, kg) > 0)) problems.push(sp.id + ': bad length');
      const again = buildFish(sp); // determinism
      let t2 = 0; again.traverse((o) => { if (o.isMesh) t2 += o.geometry.attributes.position.count / 3; });
      if (t2 !== tris) problems.push(sp.id + ': not deterministic');
    } catch (e) { problems.push(sp.id + ': THROW ' + e.message); }
    const p = (per[sp.shape] ??= { n: 0, min: 1e9, max: 0, sum: 0, minLen: 1e9, maxLen: 0 });
    p.n++; p.min = Math.min(p.min, tris); p.max = Math.max(p.max, tris); p.sum += tris; total += tris;
    p.minLen = Math.min(p.minLen, fishLength(sp, sp.kg[0])); p.maxLen = Math.max(p.maxLen, fishLength(sp, sp.kg[1]));
  }
  for (const k in per) { const p = per[k]; p.avg = Math.round(p.sum / p.n); delete p.sum; p.minLen = +p.minLen.toFixed(2); p.maxLen = +p.maxLen.toFixed(2); }
  const L = (shape, kg) => +fishLength({ shape }, kg).toFixed(2);
  const targets = { perch03: L('fish', 0.3), cod5: L('fish', 5), tuna200: L('fish', 200), shark900: L('shark', 900) };
  return { group: new THREE.Group(), stats: { species: FISH.length, total, per, targets, problems } };
}

// --- in-game dev controls (phase I) ---------------------------------------------
// Open the game with ?dev=1 and press ` (the key left of 1) for a small panel: jump between kinds of weather,
// either at once or with the real front coming through, push the sea state up or down, hold the time of day,
// turn the wind, call a squall, a lightning strike or a rogue breaker, sail anywhere, swap boats, switch off
// hull damage, and read what the sea and the boat are doing. window.dev offers the same from the console.

const PLACES_DEV = [
  ['Harbour mouth', 135, 260], ['Sunny Cove', 200, 700], ['Gull Shallows', 45, 1700], ['Coral Gardens', 135, 3500],
  ['Kelp Deeps', 300, 5600], ['Open Blue', 60, 8500], ['Storm Reach', 90, 14000], ['Frostfang', 0, 14000],
  ['Midnight Trench', 270, 14000], ['Abyssal Maw', 180, 16500],
];

export function attachGameDev(game) {
  const dev = game.dev = {
    seaMul: 1, hour: null, god: false, snap: false,
    weather(type, instant = dev.snap) {
      const w = game.weather;
      if (type === 'auto') { w.forced = null; return; }
      w.forced = type; w.type = type;
      if (instant) { w.set(type, true); w.forced = type; game.seaSnap = 0.2; }   // the sea state follows at once too (main.js seaSnap)
    },
    sea(mul) { dev.seaMul = mul; },
    time(h) { G.s.time = h; if (dev.hour != null) dev.hour = h; },
    freeze(on) { dev.hour = on ? G.s.time : null; },
    turnWind(rad = 1.3) { game.weather.windTarget = game.weather.windDir + rad; },
    squall() { game.weather.sq.phase = 1; game.weather.squallT = 22; },
    strike(near = 0.85) { game.weather.strike(near, Math.random() * Math.PI * 2); },
    rogue() {
      const s = game.ship, w = game.weather, dir = w.windDir, d = 80, amp = Math.max(0.8, game.sea.amp * 0.9);
      game.sea.spawnPacket(s.x - Math.sin(dir) * d, s.z - Math.cos(dir) * d, dir, amp, 6 + amp * 2, 60, 8 + amp * 2, 34);
    },
    go(brg, m) {
      if (game.mode !== 'sea') game.setSail();
      const p = atBearing(brg, m); game.ship.place(p.x, p.z, game.ship.heading);
      game.seaSnap = Math.max(game.seaSnap ?? 0, 0.2);   // the sea there as it is, not grown in from the last place's
    },
    boat(id) { G.s.ship = id; G.s.boat = true; game.onBoatChanged(); },
    info() {
      const w = game.weather, s = game.ship, sea = game.sea;
      return { weather: w.type + (w.forced ? ' (held)' : ''), wave: +w.p.wave.toFixed(2), wind: +w.wind.toFixed(2), rain: +w.p.rain.toFixed(2), cloud: +w.p.cloud.toFixed(2),
        fog: +w.p.fog.toFixed(2), squall: +w.squall.toFixed(2), gust: +w.gust01.toFixed(2), amp: +sea.amp.toFixed(2), big: +sea.big.toFixed(2),
        rough: +(s.rough ?? 0).toFixed(2), heave: +(s.vy ?? 0).toFixed(2), pitch: +((s.pitch ?? 0) * 57.3).toFixed(1), roll: +((s.roll ?? 0) * 57.3).toFixed(1),
        deckWater: +(s.deckWater ?? 0).toFixed(2), lastHit: s.lastWave ? `${s.lastWave.where} ${s.lastWave.over.toFixed(2)} m, -${s.lastWave.dmg.toFixed(1)}` : '-', hp: Math.round(G.s.hp * 100) + '%' };
    },
    tick(dt) {
      if (dev.hour != null) G.s.time = dev.hour;
      if (dev.god) G.s.hp = 1;
      dev._t = (dev._t ?? 0) - dt;
      if (dev._t <= 0 && panel.style.display !== 'none') { dev._t = 0.2; read.textContent = Object.entries(dev.info()).map(([k, v]) => k + ': ' + v).join('\n'); if (document.activeElement !== sel && sel.value !== G.s.ship) sel.value = G.s.ship; }
    },
  };
  window.dev = dev;

  const css = 'position:fixed;left:8px;top:120px;z-index:99999;width:250px;padding:8px;background:rgba(10,20,30,0.88);color:#e8f2f8;font:11px/1.35 monospace;border:1px solid #4a6a80;border-radius:6px;max-height:80vh;overflow:auto';
  const panel = document.createElement('div');
  panel.style.cssText = css; panel.style.display = 'none';
  const btn = (label, fn, title = '') => { const b = document.createElement('button'); b.textContent = label; b.title = title; b.style.cssText = 'margin:1px;padding:2px 5px;font:11px monospace;background:#22384a;color:#e8f2f8;border:1px solid #4a6a80;border-radius:3px;cursor:pointer'; b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
  const row = (title, ...kids) => { const d = document.createElement('div'); d.style.margin = '4px 0'; if (title) { const t = document.createElement('div'); t.textContent = title; t.style.color = '#9fc3d8'; d.append(t); } d.append(...kids); panel.append(d); return d; };
  const slider = (min, max, step, val, fn) => { const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val; r.style.width = '100%'; r.oninput = () => fn(+r.value); return r; };
  const check = (label, fn) => { const l = document.createElement('label'); const c = document.createElement('input'); c.type = 'checkbox'; c.onchange = () => fn(c.checked); l.append(c, ' ' + label); l.style.marginRight = '8px'; return l; };

  row('Weather (` hides this panel)', ...WEATHER_TYPES.map((t) => btn(WEATHER_INFO[t].name, () => dev.weather(t))), btn('Auto', () => dev.weather('auto')));
  row('', check('change at once (no front)', (v) => { dev.snap = v; }));
  const seaLab = document.createElement('span'); seaLab.textContent = ' x1.00';
  row('Sea state', slider(0.25, 3, 0.05, 1, (v) => { dev.sea(v); seaLab.textContent = ' x' + v.toFixed(2); }), seaLab);
  const hLab = document.createElement('span');
  row('Time of day', slider(0, 24, 0.1, G.s.time ?? 8, (v) => { dev.time(v); hLab.textContent = ' ' + v.toFixed(1) + 'h'; }), hLab, check('hold', (v) => dev.freeze(v)));
  row('Events', btn('Wind turn', () => dev.turnWind()), btn('Squall', () => dev.squall()), btn('Lightning', () => dev.strike()), btn('Rogue wave', () => dev.rogue()));
  row('Sail to', ...PLACES_DEV.map(([n, b, m]) => btn(n, () => dev.go(b, m))));
  const sel = document.createElement('select'); sel.style.cssText = 'font:11px monospace;background:#22384a;color:#e8f2f8';
  for (const s of SHIPS) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; sel.append(o); }
  sel.value = G.s.ship; sel.onchange = () => dev.boat(sel.value);
  row('Boat', sel, check('no hull damage', (v) => { dev.god = v; }));
  row('', check('hide HUD', (v) => { document.getElementById('hud').style.visibility = v ? 'hidden' : ''; }));
  const read = document.createElement('pre'); read.style.cssText = 'margin:6px 0 0;white-space:pre-wrap;color:#cfe6f2';
  panel.append(read);
  for (const ev of ['mousedown', 'mouseup', 'click', 'wheel', 'keydown']) panel.addEventListener(ev, (e) => e.stopPropagation());
  document.body.append(panel);
  addEventListener('keydown', (e) => { if (e.code === 'Backquote') panel.style.display = panel.style.display === 'none' ? '' : 'none'; });
  console.log('dev controls: press ` for the panel, or use window.dev');
  return dev;
}
