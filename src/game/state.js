// Persistent game state, derived boat stats and all the economy rules.

import { FISH, FISH_BY_ID, harbourFish } from '../data/fish.js';
import { SHIPS, SHIP_BY_ID } from '../data/ships.js';
import { UPGRADES, UPGRADE_BY_ID, tierOf, HULL_TRACKS, isHullTrack, hullBounds, BAIT_RIGS, RIG_BY_ID } from '../data/upgrades.js';
import { CREW_BY_ID, CREW_ROLES, MAX_CREW_LEVEL, trainCost, crewName } from '../data/crew.js';
import { ZONES, RARITY } from '../data/zones.js';
import { carried } from '../data/relics.js';
import { clamp, lerp, weightedPick, makeRng } from '../util.js';

const SAVE_KEY = 'saltwhistle.save.v3';   // v3: the new 20 km world (phase D); older saves are not carried over
const SAVE_V = 3;
export const DAY_LENGTH = 15 * 60; // real seconds per in-game day

export function newState() {
  return {
    v: SAVE_V,
    money: 0,
    ship: 'dinghy',
    up: Object.fromEntries(UPGRADES.map((u) => [u.id, 0])),
    boatUp: {},      // per-ship hull fittings: shipId -> { armor, keel, engine, hold, lights, sonar }
    boatSpent: {},   // per-ship hull investment refunded partially on trade-in
    rig: 'standard', // active rod rig ('standard' | 'deep' | 'glow')
    streak: 0,       // consecutive clean rod catches
    crew: [], // { role, name, lvl }
    hold: [], // { id, kg, val, units }
    hp: 1, // fraction of max hull
    journal: {}, // id -> { n, maxKg, minKg, firstDay, earned }
    seen: {}, // id -> true (got away)
    zones: { 1: true },
    day: 1,
    time: 7.5, // hour of day
    contracts: [],
    contractSeed: 1,
    stats: { caught: 0, sold: 0, earned: 0, trips: 0, sunk: 0, snapped: 0, monsters: 0, distance: 0, playTime: 0, bestCatch: null },
    flags: {}, // tutorial hints seen etc.
    settings: { master: 0.8, sfx: 0.9, music: 0.5, ambience: 0.8, scale: 0, shake: 1, sounds: 1 },   // sounds: 1 recorded, 0 synth
    pos: null, // last position at sea {x,z,h}; null => in harbour
    // --- the story ---
    boat: false,     // no boat of your own until Tobias's dinghy is patched
    rod: false,      // nothing to fish with until Tobias lends you his pole
    open: {},        // shop id -> true once its keeper is back in business
    stage: 0,        // how far Saltwhistle has recovered
    lane: {},        // lamp buoys lit on the lane to the Maw (index in world/landmarks.js LANE_SPOTS -> true)
    buoys: {},       // marker buoys laid out at sea (index in world/landmarks.js BUOY_SPOTS -> true)
    animals: {},     // animal journal: id -> { n, day }
    relics: [],      // relics found, in the order found; the first `relicSlots` are carried
    hull: 0.08,      // how much of the hull on Meg's slip is planked (0..1); after a launch, the next hull's ribs
    cargo: {},       // goods in the hold besides fish: id (CARGO) -> how many
    trade: {},       // what a port has bought and sold today: { day, port: { fish, timber, stone } }
    quest: null,     // the running quest: { id, step, n, got: {} }
    done: {},        // quest id -> day it was finished
    lamps: {},       // quay lamps lit by hand
    tpos: null,      // where you stood ashore {x,z}
    boatPos: null,   // where your boat was moored ashore {x,z,h}
    chart: '',       // the world map: which 100 m squares of sea you have seen (ui/worldmap.js)
    trophies: [],    // rare fish mounted on the wall of the Rusty Anchor (quest 31), by species id
    rescue: null,    // a boat calling for a tow (world/rescue.js): { x, z, h, zone, seed, until, to }
    tmaps: [],       // treasure maps you carry (world/isles.js): { i: island, a, r: where on it, sea, from }
    isle: { searched: {}, met: {}, bought: {} },   // the islands: ruins searched, folk met, what the traders sold today
    sushi: { tier: 0, mission: 0, vault: 0, stock: 0, quality: 1, chefs: {}, earned: 0, mealDay: 0, delivered: 0 },
  };
}

// G.own: while you crew for a host in co-op, the story is theirs (net/coop.js puts their STORY_KEYS into G.s);
// your own story waits here, and it is what gets saved.
export const G = { s: newState(), dirty: false, own: null };
// The parts of a save that are the story and the town, as opposed to your boat, purse and gear.
export const STORY_KEYS = ['done', 'quest', 'flags', 'stage', 'open', 'buoys', 'lamps', 'lane', 'hull', 'trophies'];

export function loadGame() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data || data.v !== SAVE_V) return false;
    const base = newState();
    G.s = {
      ...base, ...data,
      up: { ...base.up, ...data.up },
      boatUp: { ...(data.boatUp ?? {}) },
      boatSpent: { ...(data.boatSpent ?? {}) },
      stats: { ...base.stats, ...data.stats },
      settings: { ...base.settings, ...data.settings },
      open: { ...data.open }, done: { ...data.done }, lamps: { ...data.lamps }, cargo: { ...data.cargo },
      sushi: { ...base.sushi, ...(data.sushi ?? {}), chefs: { ...(data.sushi?.chefs ?? {}) } },
    };
    G.s.hold = G.s.hold.filter((h) => FISH_BY_ID[h.id]);
    if (!SHIP_BY_ID[G.s.ship]) G.s.ship = 'dinghy';
    if (!RIG_BY_ID[G.s.rig]) G.s.rig = 'standard';
    // Migrate older saves seamlessly into per-boat hull fittings without losing any fitted tiers
    if (!G.s.boatUp[G.s.ship]) {
      const tier = SHIP_BY_ID[G.s.ship].tier;
      const cur = {};
      for (const id of HULL_TRACKS) {
        const { base: b } = hullBounds(id, tier, G.s);
        cur[id] = Math.max(b, G.s.up[id] ?? 0);
      }
      G.s.boatUp[G.s.ship] = cur;
    }
    fitEngine();
    fitBoatGear();
    return true;
  } catch (e) {
    console.warn('load failed', e);
    return false;
  }
}
export function saveGame() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(G.own ? { ...G.s, ...G.own } : G.s)); } catch (e) { /* storage full or blocked */ }
}
export function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
export function wipeSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* */ } G.s = newState(); }
export function exportSave() {
  const bytes = new TextEncoder().encode(JSON.stringify(G.own ? { ...G.s, ...G.own } : G.s));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
export function importSave(str) {
  const bin = atob(str.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (data.v !== SAVE_V) throw new Error('Unknown save version');
  localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  return loadGame();
}

// ---------------------------------------------------------------------------
// Derived stats
// ---------------------------------------------------------------------------
export const crewLevel = (role) => { const c = G.s.crew.find((m) => m.role === role); return c ? c.lvl : 0; };
const crewBoost = () => 1 + crewLevel('cook') * 0.06;

export function boatStats(s = G.s) {
  const ship = SHIP_BY_ID[s.ship];
  const t = (id) => tierOf(id, s.up[id]);
  const cb = crewBoost();
  const rod = t('rod'), line = t('line'), lure = t('lure'), harp = t('harpoon'), net = t('net');
  return {
    ship,
    hpMax: Math.round(ship.hp * (t('armor').hp ?? 1)),
    guard: t('armor').guard ?? 0,
    wave: ship.wave * (t('keel').wave ?? 1),
    waveDmgMult: (1 - crewLevel('navigator') * 0.07 * cb) * carried(s).reduce((m, r) => m * (r.waveDmg ?? 1), 1),
    speed: ship.speed * t('engine').speed * (1 + crewLevel('engineer') * 0.04 * cb) * carried(s).reduce((m, r) => m * (r.speed ?? 1), 1),
    accel: ship.accel * (0.8 + t('engine').speed * 0.3),
    turn: ship.turn,
    engineType: t('engine').type,
    repair: crewLevel('engineer') * 0.0025 * cb,
    holdCap: Math.round(ship.hold * t('hold').cap),
    rodPower: rod.power, rodTier: s.up.rod ?? 0, cast: rod.cast, hookWindow: rod.window,
    lineKg: line.kg, lineTier: s.up.line ?? 0,
    luck: lure.luck + crewLevel('scientist') * 0.06 * cb + carried(s).reduce((a, r) => a + (r.luck ?? 0), 0) + sushiBentoBonus(s).luck,
    bite: lure.bite * (1 + crewLevel('cook') * 0.04) * carried(s).reduce((m, r) => m * (r.bite ?? 1), 1) * sushiBentoBonus(s).bite,
    // Leviathan's Bane (phase E): her bow cannon fires any harpoon harder, further and faster
    harpoon: s.up.harpoon > 0 ? { power: (harp.power + (s.ship === 'bane' ? 1 : 0)) * (1 + crewLevel('harpooner') * 0.08 * cb), range: harp.range * (s.ship === 'bane' ? 1.35 : 1), reload: harp.reload * (s.ship === 'bane' ? 0.7 : 1), tier: s.up.harpoon, cannon: s.ship === 'bane' } : null,
    net: s.up.net > 0 ? { cap: net.cap, rate: net.rate * (1 + crewLevel('deckhand') * 0.15 * cb), luck: net.luck, tier: s.up.net, auto: crewLevel('deckhand') > 0 } : null,
    lightRange: t('lights').glow, nightBonus: t('lights').night * carried(s).reduce((m, r) => m * (r.night ?? 1), 1),
    sonar: t('sonar').range * (1 + crewLevel('navigator') * 0.1 * cb),
    sellMult: (1 + crewLevel('merchant') * 0.04 * cb) * (s.flags?.coldstore ? 1.05 : 1),
    crewSlots: ship.crew,
  };
}

// ---------------------------------------------------------------------------
// Fish economics
// ---------------------------------------------------------------------------
const METHOD_VALUE = { rod: 1.25, net: 0.42, harpoon: 1.85 };

export function fishValue(sp, kg) {
  const q = clamp((kg - sp.kg[0]) / (sp.kg[1] - sp.kg[0]), 0, 1);
  const v = ZONES[sp.zone].value * RARITY[sp.rarity].mult * METHOD_VALUE[sp.method] * (0.75 + 0.75 * q) * (harbourFish(sp.id) && sp.rarity < 4 ? 0.5 : 1);
  return Math.max(1, Math.round(v));
}
export function fishUnits(sp, kg) {
  if (sp.method === 'net') return 0.5;
  if (sp.method === 'harpoon') return [6, 8, 10, 14, 18, 24][sp.rarity];
  return kg < 4 ? 1 : kg < 30 ? 2 : kg < 150 ? 3 : 4;
}
// Size class of a specimen: 0 normal, 1 large, 2 trophy
export function sizeClass(sp, kg) {
  const q = (kg - sp.kg[0]) / (sp.kg[1] - sp.kg[0]);
  return q > 0.93 ? 2 : q > 0.72 ? 1 : 0;
}
export function rollWeight(sp, rnd = Math.random, weightBoost = 0) {
  // skewed toward small, with a thin tail of trophies; deep rig / perfect cast shifts toward bigger specimens
  const exp = Math.max(1.1, 1.9 - weightBoost * 1.1);
  const r = clamp(Math.pow(rnd(), exp) + weightBoost * 0.14, 0, 1);
  return lerp(sp.kg[0], sp.kg[1], r);
}
// How hard a fish fights, on the same scale as rod power / harpoon power.
export const fishLevel = (sp) => sp.zone + sp.rarity * 0.6;

export function hourMatches(when, hour) {
  if (!when) return true;
  if (when === 'day') return hour >= 7 && hour < 19;
  if (when === 'night') return hour >= 20 || hour < 5;
  if (when === 'dawn') return hour >= 4.5 && hour < 8.5;
  if (when === 'dusk') return hour >= 17.5 && hour < 21;
  return true;
}
export function weatherMatches(need, weather) {
  if (!need) return true;
  if (need === 'clear') return weather === 'clear' || weather === 'cloudy';
  if (need === 'rain') return weather === 'rain' || weather === 'storm';
  return need === weather;
}

const byZoneMethod = {};
for (const f of FISH) (byZoneMethod[f.zone + f.method] ??= []).push(f);
export const speciesIn = (zone, method) => byZoneMethod[zone + method] ?? [];

// Pick a species for a bite. opts: { zone, method, hour, weather, luck, maxRarity }
export function rollSpecies(o, rnd = Math.random) {
  let zone = o.zone;
  // Now and then something from the neighbouring inner zone wanders out.
  if (zone > 1 && rnd() < 0.12) zone -= 1;
  let pool = speciesIn(zone, o.method).filter((f) => hourMatches(f.when, o.hour) && weatherMatches(f.weather, o.weather) && f.rarity <= (o.maxRarity ?? 5) && !(o.tame && f.hostile));
  // with a rod in home waters: the harbour has only its own small fish left, and they are not found outside
  if (o.harbour != null && zone === 1 && o.method === 'rod') pool = pool.filter((f) => harbourFish(f.id) === o.harbour);
  if (!pool.length) return null;
  const luck = o.luck ?? 0;
  return weightedPick(pool, (f) => {
    let w = RARITY[f.rarity].weight * (1 + luck * f.rarity * 0.9);
    if (f.when || f.weather) w *= 2.2; // conditions are a reward for being there at the right time
    if (!G.s.journal[f.id] && f.rarity <= 1) w *= 1.25; // gentle nudge toward completing the common ones
    if (f.id === o.want) w *= 6;                       // the one a quest sends you for turns up in its own time and place
    return w;
  }, rnd);
}

// ---------------------------------------------------------------------------
// Hold
// ---------------------------------------------------------------------------
// Goods you carry by the load: each one takes a unit of hold, like a fish.
export const CARGO = {
  timber: { name: 'Timber', one: 'timber', icon: 'log', price: 14, port: 'coral' },
  stone: { name: 'Stone', one: 'stone', icon: 'stone', price: 20, port: 'coral' },
  // chapter 4: Hattie's smelter on Ironholm sells iron and lamp oil; Molly's salt fish is not for sale anywhere
  iron: { name: 'Iron', one: 'iron', icon: 'ingot', price: 42, port: 'iron' },
  oil: { name: 'Lamp oil', one: 'barrel of oil', icon: 'barrel', price: 30, port: 'iron' },
  saltfish: { name: 'Salt fish', one: 'barrel of salt fish', icon: 'barrel', price: 0 },
  // chapter 5: the steam winch Hattie builds for Meg's longliner (quest 30)
  winch: { name: 'Steam winch', one: 'steam winch', icon: 'gear', price: 0 },
  // chapter 6: Dr. Frost cuts ice by the block (it melts in warm water, see world/ice.js); Hattie forges frost
  // steel once she has made the first plate (quest 39); Pip's letter for the doctor
  ice: { name: 'Ice', one: 'block of ice', icon: 'ice', price: 40, port: 'frost', melts: true },
  froststeel: { name: 'Frost steel', one: 'plate of frost steel', icon: 'ingot', price: 320, port: 'iron', after: 'iceplate' },
  letter: { name: 'Pip\'s letter', one: 'letter', icon: 'letter', price: 0 },
  // chapter 7: Hattie's pressure glass for the Abyss Explorer (quest 44); the Marigold's bell, taken out to the Maw (quest 49)
  glass: { name: 'Pressure glass', one: 'pane of pressure glass', icon: 'glass', price: 0 },
  bell: { name: 'The Marigold\'s bell', one: 'bell', icon: 'bell', price: 0 },
};
export const cargoUsed = (s = G.s) => Object.values(s.cargo ?? {}).reduce((a, n) => a + n, 0);
// Fish caught from the shore go in the basket you carry (h.bk). It is small and has nothing to do
// with the boat's hold, which stays aboard when you step ashore.
export const BASKET_CAP = 6;
export const basketUsed = () => G.s.hold.reduce((a, h) => a + (h.bk ? h.units : 0), 0);
export const holdUsed = () => G.s.hold.reduce((a, h) => a + (h.bk || h.ld != null ? 0 : h.units), 0) + cargoUsed();
// Phase J: fish leave the boat at Saltwhistle by being unloaded onto the quay (game/landing.js). h.ld is where a
// landed fish is: a box id on the quay, 'c' in the box you carry, 'm' on Nell's slab. Nell (and the sushi bar)
// only take fish that have reached them, or that you caught ashore in the basket.
export const aboard = (h) => !h.bk && h.ld == null;
export const atMarket = () => G.s.hold.filter((h) => h.bk || h.ld === 'm' || h.ld === 'c');
export const landed = (h) => !!h.bk || h.ld != null;
export const holdFree = () => boatStats().holdCap - holdUsed();
// What a port has done with you today (it resets with the day): trade('coral').timber
export function tradeToday(port) {
  const s = G.s;
  if (s.trade?.day !== s.day) s.trade = { day: s.day };
  return (s.trade[port] ??= { fish: 0, timber: 0, stone: 0, iron: 0, oil: 0, sold: {} });
}
export function addCargo(id, n) {
  const s = G.s;
  s.cargo[id] = Math.max(0, (s.cargo[id] ?? 0) + n);
  if (!s.cargo[id]) delete s.cargo[id];
  G.dirty = true;
}
export const holdValue = () => G.s.hold.reduce((a, h) => a + (h.bk ? 0 : h.val), 0);

// Returns { ok, record, isNew, item, dropped }
export function addCatch(sp, kg, o = {}) {
  const s = G.s, bk = !!o.basket;
  const item = { id: sp.id, kg, val: Math.max(1, Math.round(fishValue(sp, kg) * (o.valMult ?? 1))), units: fishUnits(sp, kg) };
  if (o.grade) item.grade = o.grade;
  if (bk) item.bk = true;
  const cap = bk ? BASKET_CAP : boatStats().holdCap;
  const j = s.journal[sp.id];
  const isNew = !j;
  const record = !j || kg > j.maxKg;
  if (!j) s.journal[sp.id] = { n: 1, maxKg: kg, minKg: kg, firstDay: s.day, earned: 0 };
  else { j.n++; j.maxKg = Math.max(j.maxKg, kg); j.minKg = Math.min(j.minKg, kg); }
  delete s.seen[sp.id];
  s.stats.caught++;
  if (!s.stats.bestCatch || item.val > s.stats.bestCatch.val) s.stats.bestCatch = { id: sp.id, kg, val: item.val };
  let dropped = null;
  let used = bk ? basketUsed() : holdUsed();
  if (used + item.units > cap) {
    // Make room by throwing back the least valuable fish, if that is worth it.
    const sorted = s.hold.filter((h) => !!h.bk === bk).sort((a, b) => a.val / a.units - b.val / b.units);
    const out = [];
    let freed = 0, lost = 0;
    for (const h of sorted) {
      if (used - freed + item.units <= cap) break;
      if (h.val / h.units >= item.val / item.units) break;
      out.push(h); freed += h.units; lost += h.val;
    }
    if (used - freed + item.units <= cap && lost < item.val) {
      s.hold = s.hold.filter((h) => !out.includes(h));
      dropped = out;
    } else {
      G.dirty = true;
      return { ok: false, record, isNew, item, dropped: null };
    }
  }
  s.hold.push(item);
  G.dirty = true;
  return { ok: true, record, isNew, item, dropped };
}

// Daily demand: three distinct species pay extra, locked in for the whole day.
function dailyDemand(day) {
  const s = G.s;
  if (day === s.day && s.demand?.day === day && s.demand.ids?.length === 3) return s.demand.ids;
  const pool = Object.keys(s.journal);
  if (pool.length < 3) return null;
  const rnd = makeRng(day * 7919 + 13);
  const picked = [];
  for (let i = 0; i < 3; i++) {
    const idx = Math.floor(rnd() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  if (day === s.day) s.demand = { day, ids: picked };
  return picked;
}
export function demandMult(id, day = G.s.day) {
  const picked = dailyDemand(day);
  if (!picked) return 1;
  const idx = picked.indexOf(id);
  return idx >= 0 ? 1.5 + idx * 0.25 : 1;
}
export function salePrice(item) { return Math.round(item.val * boatStats().sellMult * demandMult(item.id)); }

export function sellItems(items) {
  const s = G.s;
  let total = 0;
  for (const it of items) {
    const p = salePrice(it);
    total += p;
    const j = s.journal[it.id];
    if (j) j.earned = (j.earned ?? 0) + p;
  }
  s.hold = s.hold.filter((h) => !items.includes(h));
  s.money += total;
  s.stats.sold += items.length;
  s.stats.earned += total;
  G.dirty = true;
  return total;
}

// Losing part of the catch when the boat is wrecked (the shore basket stays ashore).
export function loseCatch(frac) {
  const s = G.s;
  const aboard = s.hold.filter((h) => !h.bk && h.ld == null);
  for (let i = aboard.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [aboard[i], aboard[j]] = [aboard[j], aboard[i]];
  }
  const n = Math.ceil(aboard.length * frac);
  const lost = aboard.slice(0, n);
  s.hold = s.hold.filter((h) => !lost.includes(h));
  G.dirty = true;
  return lost;
}

// ---------------------------------------------------------------------------
// Active rod rig (cycled with Q) & Angler's Streak
// ---------------------------------------------------------------------------
export function unlockedRigs(s = G.s) {
  const lure = s.up?.lure ?? 0;
  return BAIT_RIGS.filter((r) => lure >= r.lureReq);
}
export function activeRig(s = G.s) {
  const list = unlockedRigs(s);
  return list.find((r) => r.id === s.rig) ?? list[0];
}
export function cycleRig(s = G.s) {
  const list = unlockedRigs(s);
  if (list.length <= 1) return list[0];
  const i = list.findIndex((r) => r.id === s.rig);
  const next = list[(i + 1) % list.length];
  s.rig = next.id;
  G.dirty = true;
  return next;
}
export const streakMult = (streak = G.s.streak) => 1 + Math.min(5, Math.max(0, (streak ?? 0) - 1)) * 0.06;

// ---------------------------------------------------------------------------
// Shop (Hybrid: Captain Gear global, Hull Fittings per-boat)
// ---------------------------------------------------------------------------
export function syncShipUp(s = G.s) {
  const ship = SHIP_BY_ID[s.ship] ?? SHIP_BY_ID.dinghy;
  const tier = ship.tier;
  s.boatUp ??= {};
  const bu = (s.boatUp[ship.id] ??= {});
  for (const id of HULL_TRACKS) {
    const { base, max } = hullBounds(id, tier, s);
    let v = bu[id];
    if (v == null) v = base;
    v = id === 'armor' ? builtInArmor(tier, s) : clamp(Math.max(base, v), base, max);   // plating is built in (phase F)
    bu[id] = v;
    s.up[id] = v;
  }
}

export function upgradeOffer(id) {
  const s = G.s, track = UPGRADE_BY_ID[id];
  const ship = SHIP_BY_ID[s.ship], shipTier = ship.tier;
  if (isHullTrack(id)) {
    syncShipUp(s);
    const { base, max } = hullBounds(id, shipTier, s);
    const lvl = s.boatUp[ship.id][id];
    const stepsTotal = Math.max(0, max - base);
    const stepsDone = Math.max(0, lvl - base);
    const cur = track.tiers[lvl];
    if (lvl >= track.tiers.length - 1) {
      return { maxed: true, perBoat: true, base, max, stepsDone, stepsTotal, track, cur };
    }
    const next = track.tiers[lvl + 1];
    if (lvl >= max) {
      const nextShip = SHIPS.find((sh) => sh.tier > shipTier && hullBounds(id, sh.tier, s).max > max) ?? null;
      return { maxed: false, hullMaxed: true, perBoat: true, base, max, stepsDone, stepsTotal, track, cur, next, price: next.price, needShip: nextShip, afford: false };
    }
    // Scale per-boat fitting cost smoothly from the ship's own class so tuning each boat feels crisp and rewarding
    const price = next.price;
    return { maxed: false, hullMaxed: false, perBoat: true, base, max, stepsDone, stepsTotal, track, cur, next, price, half: false, needShip: null, afford: s.money >= price };
  }
  const lvl = s.up[id];
  if (lvl >= track.tiers.length - 1) return { maxed: true, perBoat: false, track, cur: track.tiers[lvl] };
  const next = track.tiers[lvl + 1];
  const price = id === 'net' && s.flags.netHalf ? Math.round(next.price / 2) : next.price;   // Otis keeps his word (quest 18)
  return { perBoat: false, track, cur: track.tiers[lvl], next, price, half: price < next.price, needShip: next.ship > shipTier ? SHIPS[next.ship - 1] : null, afford: s.money >= price };
}

export function buyUpgrade(id) {
  const o = upgradeOffer(id);
  if (o.maxed || o.hullMaxed || o.needShip || !o.afford) return false;
  G.s.money -= o.price;
  if (o.half) delete G.s.flags.netHalf;
  if (isHullTrack(id)) {
    syncShipUp(G.s);
    G.s.boatUp[G.s.ship][id]++;
    G.s.up[id] = G.s.boatUp[G.s.ship][id];
    G.s.boatSpent ??= {};
    G.s.boatSpent[G.s.ship] = (G.s.boatSpent[G.s.ship] ?? 0) + o.price;
  } else {
    G.s.up[id]++;
  }
  G.dirty = true;
  return true;
}

export const tradeIn = (ship, s = G.s) => Math.round(ship.price * 0.3 + (s.boatSpent?.[ship.id] ?? 0) * 0.35);
// The town pays two fifths of Leviathan's Bane once it has brought Meg the materials (quest 48).
export const shipPrice = (ship) => ship.id === 'bane' && G.s.flags.baneShare ? Math.round(ship.price * 0.6) : ship.price;
export function shipOffer(ship) {
  const cur = SHIP_BY_ID[G.s.ship];
  const cost = Math.max(0, shipPrice(ship) - tradeIn(cur));
  const needPrev = ship.tier > cur.tier + 1 ? SHIPS[ship.tier - 2] : null;
  return { ship, cost, owned: cur.id === ship.id, lower: ship.tier < cur.tier, next: ship.tier === cur.tier + 1, needPrev, afford: !needPrev && G.s.money >= cost };
}
export function buyShip(id) {
  const o = shipOffer(SHIP_BY_ID[id]);
  if (o.owned || o.lower || o.needPrev || !o.afford) return false;
  G.s.money -= o.cost;
  G.s.ship = id;
  G.s.hp = 1;
  fitEngine();
  fitBoatGear();
  G.dirty = true;
  return true;
}
// Phase E (plan): nets and harpoons come with the boat instead of being sold. Once Otis has his loft back
// (quest 18) every boat carries the best net her class can take; once he hands out harpoons (quest 24) the
// same for the harpoon on her bow. A lent harpoon better than the boat's own stays until the boat outgrows it.
// Built-in plating: the best her class can carry, but never the scaly Leviathan plating, which hid the
// Explorer's white and the Bane's black under green.
export const builtInArmor = (tier, s = G.s) => Math.min(7, hullBounds('armor', tier, s).max);
export function fitBoatGear(s = G.s) {
  const tier = SHIP_BY_ID[s.ship]?.tier ?? 1;
  const best = (id) => UPGRADE_BY_ID[id].tiers.reduce((b, t, i) => (i > 0 && (t.ship ?? 1) <= tier ? i : b), 0);
  if (s.done?.q18) s.up.net = best('net');
  if (s.done?.q24) s.up.harpoon = Math.max(best('harpoon'), s.up.harpoon ?? 0);
  // Phase F (plan, 11 Dec): hull plating is no longer an upgrade. Each boat is built with the plating her class
  // can carry, and it shows on her: the ice, shark and monster boats wear it as part of the hull.
  const armor = builtInArmor(tier, s);
  s.up.armor = armor;
  if (s.boatUp?.[s.ship]) s.boatUp[s.ship].armor = armor;
}
// Sync per-boat hull fittings (including dinghy oars vs skiff+ built-in engine).
export function fitEngine(s = G.s) {
  const tier = SHIP_BY_ID[s.ship]?.tier ?? 1, tiers = UPGRADE_BY_ID.engine.tiers;
  if (tier <= 1 && s.up.engine > 0 && !s.boatUp?.[s.ship]) {
    for (let i = 1; i <= s.up.engine; i++) s.money += tiers[i].price;
    s.up.engine = 0;
  }
  syncShipUp(s);
}
export function repairCost() {
  const st = boatStats();
  const missing = (1 - G.s.hp) * st.hpMax;
  return Math.ceil(missing * 0.22 * Math.pow(1.92, st.ship.tier - 1));
}
export function repair(maxFrac = 1) {
  const c = repairCost();
  const pay = Math.min(c, Math.floor(G.s.money * maxFrac));
  G.s.money -= pay; // the yard always patches you up, even if you are broke
  G.s.hp = 1;
  G.dirty = true;
  return pay;
}

// Crew
export function hireOffer(role) {
  const r = CREW_BY_ID[role], s = G.s;
  const have = s.crew.find((c) => c.role === role);
  const shipTier = SHIP_BY_ID[s.ship].tier;
  if (have) {
    if (have.lvl >= MAX_CREW_LEVEL) return { role: r, have, maxed: true };
    const cost = trainCost(role, have.lvl + 1);
    return { role: r, have, cost, afford: s.money >= cost };
  }
  return { role: r, cost: r.base, locked: shipTier < r.ship, full: s.crew.length >= SHIP_BY_ID[s.ship].crew, afford: s.money >= r.base };
}
export function hireOrTrain(role) {
  const o = hireOffer(role);
  if (o.maxed || o.locked || !o.afford) return false;
  if (o.have) { G.s.money -= o.cost; o.have.lvl++; }
  else { if (o.full) return false; G.s.money -= o.cost; G.s.crew.push({ role, name: crewName(), lvl: 1 }); }
  G.dirty = true;
  return true;
}
export function dismissCrew(role) { G.s.crew = G.s.crew.filter((c) => c.role !== role); G.dirty = true; }

// ---------------------------------------------------------------------------
// Harbourmaster's contracts (parallel fishing bounties)
// ---------------------------------------------------------------------------
export function refreshContracts(force = false) {
  const s = G.s;
  const maxZone = Math.max(...Object.keys(s.zones).map(Number));
  while (s.contracts.length < 3 || force) {
    force = false;
    if (s.contracts.length >= 3) s.contracts.shift();
    const rnd = makeRng(s.contractSeed++ * 977 + 5);
    const zone = Math.max(1, maxZone - (rnd() < 0.35 ? 1 : 0));
    // Slot 3 can feature an Epic (r3) bounty once you reach zone 2+ for exciting high-payoff hunts
    const allowR3 = s.contracts.length === 2 && maxZone >= 2 && rnd() < 0.45;
    const maxRar = allowR3 ? 3 : 2;
    const pool = FISH.filter((f) => f.zone === zone && f.rarity <= maxRar && (!allowR3 || f.rarity >= 2) && (f.method !== 'harpoon' || s.up.harpoon > 0) && (f.method !== 'net' || s.up.net > 0) && !s.contracts.some((c) => c.id === f.id));
    if (!pool.length) break;
    const sp = pool[Math.floor(rnd() * pool.length)];
    const n = sp.method === 'net' ? 6 + Math.floor(rnd() * 8) : sp.method === 'harpoon' ? 1 : [5, 3, 2, 1][sp.rarity] + (sp.rarity < 2 ? Math.floor(rnd() * 2) : 0);
    const avg = fishValue(sp, lerp(sp.kg[0], sp.kg[1], 0.35));
    s.contracts.push({ id: sp.id, need: Math.max(1, n), have: 0, reward: Math.round((avg * Math.max(1, n) * 2.8 + ZONES[zone].value * 10) / 5) * 5 });
  }
}
// Deliver matching fish from the hold. Returns { delivered, done, reward }
export function deliverContract(i) {
  const s = G.s, c = s.contracts[i];
  if (!c) return null;
  const items = s.hold.filter((h) => h.id === c.id && (h.bk || h.ld != null)).slice(0, c.need - c.have);   // fish that have come ashore
  if (!items.length) return { delivered: 0 };
  s.hold = s.hold.filter((h) => !items.includes(h));
  c.have += items.length;
  let done = false, reward = 0;
  if (c.have >= c.need) {
    done = true; reward = c.reward;
    s.money += reward; s.stats.earned += reward;
    s.contracts.splice(i, 1);
    refreshContracts();
  }
  G.dirty = true;
  return { delivered: items.length, done, reward };
}

// Journal completion & Mythic unlock readiness per zone
export function journalProgress(zone) {
  const list = FISH.filter((f) => !zone || f.zone === zone);
  return { have: list.filter((f) => G.s.journal[f.id]).length, total: list.length };
}
export function zoneReward(zone) { return Math.round(ZONES[zone].value * 400 / 50) * 50; }
// How you find your way at sea (11 Dec 2026): the lighthouse first, the pocket compass from Mayor Brine (quest 7),
// Amos's harbour chart (quest 12, the minimap and the M chart), and sonar for what is under the water.
export const hasCompass = (s = G.s) => !!(s.flags?.compass || s.done?.q7);
export const hasChart = (s = G.s) => !!(s.flags?.chart || s.done?.q12);

export function mythicStatus(zone, s = G.s) {
  // the outer seas can hold more than one (phase D): sp is the first you have not landed yet
  const list = FISH.filter((f) => f.zone === zone), all = list.filter((f) => f.rarity === 5);
  const sp = all.find((f) => !s.journal[f.id]) ?? all[0] ?? null;
  const have = list.filter((f) => s.journal[f.id]).length;
  const need = Math.ceil(list.length * 0.4); // 40% of a zone's species unlocks active Mythic sightings there
  const caught = all.length > 0 && all.every((f) => s.journal[f.id]);
  const unlocked = caught || have >= need || all.some((f) => s.seen[f.id] || s.journal[f.id]);
  return { sp, all, have, need, total: list.length, caught, unlocked };
}

// ---------------------------------------------------------------------------
// Player-owned business: Saltwhistle Sushi (passive income + chefs + bento)
// ---------------------------------------------------------------------------
export const SUSHI_TIERS = [
  { tier: 0, name: 'Vacant Waterfront Lot', price: 0, baseDay: 0, mult: 1, cap: 0, luck: 0, bite: 1, desc: 'Prime upper-terrace plot overlooking the harbour.' },
  { tier: 1, name: 'Nori Counter', price: 2500, baseDay: 180, mult: 1.0, cap: 6000, luck: 0.12, bite: 1.06, desc: 'Cozy cedar sushi bar with chochin lanterns & outdoor counter.' },
  { tier: 2, name: 'Omakase Hall', price: 12000, baseDay: 680, mult: 1.45, cap: 30000, luck: 0.22, bite: 1.12, desc: 'Two-story lantern hall with cherry garden & VIP omakase seating.' },
  { tier: 3, name: 'Grand Sushi Pavilion', price: 45000, baseDay: 2200, mult: 2.15, cap: 140000, luck: 0.35, bite: 1.2, desc: 'Three-story coastal flagship pagoda crowned with sakura neon.' },
];

export const SUSHI_CHEFS = [
  { id: 'mina', name: 'Daisy', role: 'Apprentice Chef', minTier: 1, baseCost: 1500, perDay: 180, qualBonus: 0.04, desc: 'Keeps the rice seasoned and the nigiri rolling all day.' },
  { id: 'taro', name: 'Hugh', role: 'Sashimi Master', minTier: 1, baseCost: 4800, perDay: 460, qualBonus: 0.08, desc: 'Razor-clean cuts that double the margin on coastal fillets.' },
  { id: 'sora', name: 'Clara', role: 'Omakase Sommelier', minTier: 2, baseCost: 14000, perDay: 1150, qualBonus: 0.16, desc: 'Pairs rare catches with sake — boosts stocked fish profits.' },
  { id: 'hideo', name: 'Master Alastair', role: 'Five-Star Head Chef', minTier: 3, baseCost: 42000, perDay: 3200, qualBonus: 0.24, desc: 'Draws food critics from across the archipelago.' },
];

export function sushiState(s = G.s) {
  if (!s.sushi) s.sushi = { tier: 0, mission: 0, vault: 0, stock: 0, quality: 1, chefs: {}, earned: 0, mealDay: 0, delivered: 0 };
  if (!s.sushi.chefs) s.sushi.chefs = {};
  return s.sushi;
}
export function sushiChefCost(chef, lvl) { return Math.round(chef.baseCost * Math.pow(1.75, lvl) / 50) * 50; }
export function sushiChefCount(s = G.s) { const su = sushiState(s); return Object.values(su.chefs).filter((l) => l > 0).length; }
export function sushiBentoBonus(s = G.s) {
  const su = sushiState(s);
  if (su.tier < 1 || su.mealDay !== s.day) return { luck: 0, bite: 1 };
  const t = SUSHI_TIERS[clamp(su.tier, 0, SUSHI_TIERS.length - 1)];
  return { luck: t.luck, bite: t.bite };
}
export function sushiDailyRate(s = G.s) {
  const su = sushiState(s);
  if (su.tier < 1) return 0;
  const t = SUSHI_TIERS[clamp(su.tier, 0, SUSHI_TIERS.length - 1)];
  let base = t.baseDay, qBoost = 0;
  for (const ch of SUSHI_CHEFS) {
    const lvl = su.chefs[ch.id] ?? 0;
    if (lvl > 0) { base += ch.perDay * lvl; qBoost += ch.qualBonus * lvl; }
  }
  const hasStock = su.stock > 0.01;
  const qual = clamp(su.quality ?? 1, 1, 5);
  const stockMult = hasStock ? (1.65 + (qual - 1) * 0.48 + qBoost) : 1.0;
  return Math.round(base * t.mult * stockMult);
}
export function tickSushi(s = G.s, hours = 0) {
  const su = sushiState(s);
  if (su.tier < 1 || hours <= 0) return 0;
  const t = SUSHI_TIERS[clamp(su.tier, 0, SUSHI_TIERS.length - 1)];
  const rate = sushiDailyRate(s);
  const earned = rate * (hours / 24);
  const prev = su.vault;
  su.vault = Math.min(t.cap, su.vault + earned);
  if (su.stock > 0) su.stock = Math.max(0, su.stock - hours * (0.45 + su.tier * 0.2));
  return su.vault - prev;
}
export function collectSushi(s = G.s) {
  const su = sushiState(s);
  const amt = Math.floor(su.vault);
  if (amt <= 0) return 0;
  su.vault -= amt;
  su.earned = (su.earned ?? 0) + amt;
  s.money += amt;
  s.stats.earned += amt;
  G.dirty = true;
  return amt;
}
export function buySushiTier(s = G.s) {
  const su = sushiState(s);
  const next = SUSHI_TIERS[su.tier + 1];
  if (!next || s.money < next.price) return false;
  s.money -= next.price;
  su.tier = next.tier;
  if (su.tier === 1 && su.mission < 1) su.mission = 1;
  if (su.tier >= 2 && sushiChefCount(s) >= 2 && su.mission < 4) su.mission = 4;
  G.dirty = true;
  return true;
}
export function hireSushiChef(id, s = G.s) {
  const su = sushiState(s);
  const ch = SUSHI_CHEFS.find((c) => c.id === id);
  if (!ch || su.tier < ch.minTier) return false;
  const lvl = su.chefs[id] ?? 0;
  if (lvl >= 5) return false;
  const cost = sushiChefCost(ch, lvl);
  if (s.money < cost) return false;
  s.money -= cost;
  su.chefs[id] = lvl + 1;
  if (su.mission === 2 && sushiChefCount(s) >= 1) su.mission = 3;
  if (su.mission === 3 && su.tier >= 2 && sushiChefCount(s) >= 2) su.mission = 4;
  G.dirty = true;
  return true;
}
export function stockSushiFish(items, s = G.s) {
  const su = sushiState(s);
  if (su.tier < 1 || !items.length) return { count: 0, servings: 0 };
  const set = new Set(items);
  let servings = 0, qSum = 0;
  for (const it of items) {
    const sp = FISH_BY_ID[it.id];
    const r = sp ? sp.rarity : 0;
    const sv = 1.6 + r * 0.85;
    const gradeBonus = it.grade === 'S' ? 0.55 : it.grade === 'A' ? 0.25 : 0;
    servings += sv;
    qSum += sv * clamp(1 + r + gradeBonus, 1, 5);
  }
  s.hold = s.hold.filter((h) => !set.has(h));
  const oldS = su.stock ?? 0, newS = Math.min(80, oldS + servings);
  su.quality = oldS + servings > 0 ? clamp((oldS * (su.quality ?? 1) + qSum) / (oldS + servings), 1, 5) : 1;
  su.stock = newS;
  su.delivered = (su.delivered ?? 0) + items.length;
  if (su.mission === 1 && su.delivered >= 5) su.mission = 2;
  G.dirty = true;
  return { count: items.length, servings: Math.round(servings) };
}
export function eatSushiBento(s = G.s) {
  const su = sushiState(s);
  if (su.tier < 1 || su.mealDay === s.day) return false;
  su.mealDay = s.day;
  G.dirty = true;
  return true;
}

export { FISH, FISH_BY_ID, SHIPS, SHIP_BY_ID, UPGRADES, CREW_ROLES, BAIT_RIGS, RIG_BY_ID };
