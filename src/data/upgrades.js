// Upgrade tracks. Tier 0 is what you start with (or "none"). Every tier above 0
// has a price, a minimum ship tier it can be fitted to, stats, and its own
// model on the boat (see models/boat.js).

const ECON = [0, 48, 300, 1350, 5600, 22000, 84000, 310000, 1100000, 3900000];

function nice(n) {
  if (n < 100) return Math.round(n / 5) * 5;
  const mag = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / mag) * mag;
}

function track(id, name, icon, blurb, mult, tiers) {
  return {
    id, name, icon, blurb,
    tiers: tiers.map((t, i) => {
      const econ = t.econ ?? t.ship ?? i;
      return { tier: i, ship: t.ship ?? 1, price: i === 0 ? 0 : nice(ECON[econ] * mult * (t.pm ?? 1)), ...t };
    }),
  };
}

export const UPGRADES = [
  track('rod', 'Fishing Rod', 'rod', 'How tough a fish you can land, control when reeling and casting range. Bigger rods need a bigger boat to brace against.', 1.2, [
    { name: 'Bamboo Pole', desc: 'A stick with ambitions.', power: 1, cast: 9, window: 0.75, col: 0xc9a35a },
    { name: 'Willow Rod', desc: 'Whippy and forgiving.', power: 2, cast: 11, window: 0.8, col: 0x8c6a3c },
    { name: 'Fiberglass Rod', desc: 'Bends without complaining.', ship: 2, power: 3, cast: 13, window: 0.85, col: 0xe9e3cf },
    { name: 'Graphite Rod', desc: 'Light, fast and sensitive.', ship: 3, power: 4, cast: 15, window: 0.9, col: 0x3a3f4a },
    { name: 'Carbon Pro', desc: 'Tournament-grade backbone.', ship: 4, power: 5, cast: 17, window: 0.95, col: 0xc0392b },
    { name: 'Bluewater Rod', desc: 'Built for fish that pull back hard.', ship: 5, power: 6, cast: 19, window: 1.0, col: 0x2471a3 },
    { name: 'Stormcaller Rod', desc: 'Hums when lightning is near.', ship: 6, power: 7, cast: 21, window: 1.05, col: 0xf1c40f },
    { name: 'Glacier Rod', desc: 'Cold-forged. Never ices up.', ship: 7, power: 8, cast: 23, window: 1.1, col: 0x9fe3f5 },
    { name: 'Abyssal Rod', desc: 'Reaches where light gives up.', ship: 8, power: 9, cast: 25, window: 1.15, col: 0x7d3cff },
    { name: "Tidemother's Whisper", desc: 'The sea itself seems to help.', ship: 8, power: 10.5, cast: 28, window: 1.25, col: 0xffd76a, econ: 9, pm: 3 },
  ]),
  track('line', 'Line & Reel', 'spool', 'Line strength. Heavier fish stress weak line until it snaps.', 0.8, [
    { name: 'Cotton Twine', desc: 'Mostly knots.', kg: 3, col: 0xe8e2cf },
    { name: 'Mono Line', desc: 'Clear and dependable.', ship: 1, kg: 36, col: 0xdff3ff },
    { name: 'Braided Line', desc: 'Thin, strong, zero stretch.', ship: 2, kg: 45, col: 0x9fd36a },
    { name: 'Fluorocarbon', desc: 'Invisible to wary fish.', ship: 3, kg: 165, col: 0xbfe6ff },
    { name: 'Steel Leader', desc: 'Teeth-proof.', ship: 4, kg: 230, col: 0xb0b8c0 },
    { name: 'Kevlar Braid', desc: 'Could tow a car.', ship: 5, kg: 1400, col: 0xf2c14e },
    { name: 'Titanium Wire', desc: 'Sings in the wind.', ship: 6, kg: 1600, col: 0xd0e0ea },
    { name: 'Frostsilk', desc: 'Spun from something under the ice.', ship: 7, kg: 2200, col: 0xaef6ff },
    { name: 'Starlight Thread', desc: 'Does not seem to have an end.', ship: 8, kg: 6000, col: 0xff9df5 },
  ]),
  track('lure', 'Bait & Lures', 'lure', 'Faster bites, better odds of rare fish, and unlocks active rigs & chum.', 0.7, [
    { name: 'Bread Ball', desc: 'Fish are not picky. Yet.', luck: 0, bite: 1, col: 0xe8d9a8 },
    { name: 'Wriggly Worm', desc: 'A classic for a reason.', ship: 1, luck: 0.1, bite: 1.1, col: 0xd9777a },
    { name: 'Silver Spinner', desc: 'Flash and flutter. Unlocks Deep Sinker rig.', ship: 2, luck: 0.2, bite: 1.2, col: 0xdfe6ea },
    { name: 'Feather Jig', desc: 'Dances on the drop. Unlocks Chum Toss.', ship: 3, luck: 0.32, bite: 1.3, col: 0xff7a3d },
    { name: 'Glow Squid Lure', desc: 'Lights up the dinner table. Unlocks Glow Rig.', ship: 4, luck: 0.45, bite: 1.4, col: 0x7dffb0 },
    { name: 'Thunder Fly', desc: 'Crackles. Fish find it irresistible.', ship: 5, luck: 0.6, bite: 1.5, col: 0xffe14d },
    { name: 'Ice Jig', desc: 'Sparkles like a falling star.', ship: 6, luck: 0.75, bite: 1.6, col: 0xa8f0ff },
    { name: 'Abyss Lantern', desc: 'Something down there wants it.', ship: 7, luck: 0.92, bite: 1.7, col: 0xb56bff },
    { name: "Siren's Pearl", desc: 'Legends rise for this.', ship: 8, luck: 1.15, bite: 1.85, col: 0xfff0fa },
  ]),
  track('harpoon', 'Harpoon', 'harpoon', 'Hunt big game and fight off monsters. Aim with the mouse.', 1.3, [
    { name: 'No Harpoon', desc: '' },
    { name: 'Hand Harpoon', desc: 'A spear, a rope and optimism.', ship: 2, power: 2.5, range: 15, reload: 2.6 },
    { name: 'Crossbow Harpoon', desc: 'Swivel-mounted and surprisingly accurate.', ship: 3, power: 3.6, range: 19, reload: 2.3 },
    { name: 'Deck Harpoon Gun', desc: 'Proper whaler-style iron.', ship: 4, power: 4.8, range: 24, reload: 2.1 },
    { name: 'Pneumatic Cannon', desc: 'Compressed air, flat trajectory.', ship: 5, power: 6, range: 28, reload: 1.9 },
    { name: 'Twin Launcher', desc: 'Two barrels, barbed heads.', ship: 6, power: 7.2, range: 32, reload: 1.5 },
    { name: 'Tesla Lance', desc: 'Delivers a stunning argument.', ship: 7, power: 8.4, range: 36, reload: 1.4 },
    { name: 'Leviathan Piercer', desc: 'Forged for one purpose.', ship: 8, power: 10, range: 42, reload: 1.2 },
  ]),
  track('net', 'Nets', 'net', 'Trawl behind the boat for a steady stream of small fish.', 1.5, [
    { name: 'No Net', desc: '' },
    { name: 'Hand Trawl', desc: 'A small net on two sticks.', ship: 1, cap: 5, rate: 1, luck: 0 },
    { name: 'Shrimp Trawl', desc: 'Fine mesh for the little ones.', ship: 2, cap: 8, rate: 1.25, luck: 0.05 },
    { name: 'Otter Trawl', desc: 'Doors spread it wide.', ship: 3, cap: 12, rate: 1.55, luck: 0.1 },
    { name: 'Twin-Boom Trawl', desc: 'One net each side.', ship: 4, cap: 16, rate: 1.9, luck: 0.16 },
    { name: 'Purse Seine', desc: 'Circles whole shoals.', ship: 5, cap: 21, rate: 2.3, luck: 0.22 },
    { name: 'Deep Trawl', desc: 'Kilometres of cable.', ship: 6, cap: 27, rate: 2.8, luck: 0.3 },
    { name: 'Abyssal Dredge', desc: 'Scrapes the floor of the world.', ship: 8, cap: 34, rate: 3.4, luck: 0.4 },
  ]),
  track('armor', 'Hull Plating', 'shield', 'More hull strength, less damage from rocks, teeth and tentacles.', 1.1, [
    { name: 'Bare Hull', desc: '' },
    { name: 'Tarred Planks', desc: 'Sticky, smelly, watertight-ish.', ship: 1, hp: 1.2, guard: 0.06 },
    { name: 'Copper Sheathing', desc: 'Keeps worms and small teeth out.', ship: 2, hp: 1.4, guard: 0.13 },
    { name: 'Iron Banding', desc: 'Straps of forged iron.', ship: 3, hp: 1.6, guard: 0.2 },
    { name: 'Steel Plates', desc: 'Riveted protection.', ship: 4, hp: 1.85, guard: 0.28 },
    { name: 'Reinforced Bow', desc: 'Double plate and a ram stem.', ship: 5, hp: 2.15, guard: 0.36 },
    { name: 'Titanium Shell', desc: 'Light, bright, bite-proof.', ship: 6, hp: 2.5, guard: 0.45 },
    { name: 'Abyssal Alloy', desc: 'Dark metal with glowing seams.', ship: 7, hp: 3.0, guard: 0.55 },
    { name: 'Leviathan Scale', desc: 'Wear the monster to beat the monster.', ship: 8, hp: 3.6, guard: 0.66 },
  ]),
  track('keel', 'Stabilisers', 'keel', 'Raises the wave height your boat can take without damage.', 1.0, [
    { name: 'None', desc: '' },
    { name: 'Ballast Stones', desc: 'Heavy rocks, low down.', ship: 1, wave: 1.12 },
    { name: 'Bilge Keels', desc: 'Fins along the hull to stop the roll.', ship: 2, wave: 1.24 },
    { name: 'Outrigger Floats', desc: 'Training wheels for the sea.', ship: 3, wave: 1.36 },
    { name: 'Fin Stabilisers', desc: 'Wings that fight the swell.', ship: 5, wave: 1.5 },
    { name: 'Gyro Stabiliser', desc: 'A spinning heart of steel.', ship: 6, wave: 1.66 },
    { name: 'Stormrider Foils', desc: 'Slices through anything.', ship: 8, wave: 1.85 },
  ]),
  track('engine', 'Propulsion', 'gear', 'Top speed and acceleration.', 1.4, [
    { name: 'Oars', desc: 'Powered by breakfast.', speed: 1, type: 0 },
    { name: 'Putter Outboard', desc: 'Two strokes, one cylinder, zero shame. Comes fitted to the Puffin Skiff.', ship: 2, econ: 1, speed: 1.1, type: 1 },
    { name: 'Twin Outboards', desc: 'Twice the putter.', ship: 2, speed: 1.18, type: 1 },
    { name: 'Inboard Diesel', desc: 'Slow-revving and unstoppable.', ship: 3, speed: 1.25, type: 2 },
    { name: 'Turbo Diesel', desc: 'Whistles while it works.', ship: 4, speed: 1.31, type: 2 },
    { name: 'Twin Turbo Diesels', desc: 'Two stacks, one mission.', ship: 5, speed: 1.37, type: 2 },
    { name: 'Gas Turbine', desc: 'A jet engine, but nautical.', ship: 6, speed: 1.43, type: 3 },
    { name: 'Hydrojet Drive', desc: 'No propeller. Just fury.', ship: 7, speed: 1.5, type: 3 },
    { name: 'Tidal Core', desc: 'Runs on the sea itself.', ship: 8, speed: 1.58, type: 3 },
  ]),
  track('hold', 'Fish Hold', 'crate', 'How much catch you can carry home.', 1.0, [
    { name: 'Bucket', desc: 'It is a bucket.', cap: 1 },
    { name: 'Wicker Baskets', desc: 'Breathable. Smellable.', ship: 1, cap: 1.2 },
    { name: 'Fish Crates', desc: 'Stackable.', ship: 2, cap: 1.4 },
    { name: 'Ice Chest', desc: 'Keeps the catch crisp.', ship: 3, cap: 1.6 },
    { name: 'Refrigerated Hold', desc: 'Humming cold below deck.', ship: 4, cap: 1.8 },
    { name: 'Blast Freezer', desc: 'Frozen solid in minutes.', ship: 6, cap: 2.0 },
    { name: 'Cryo Vault', desc: 'Stores monsters. Probably safely.', ship: 8, cap: 2.25 },
  ]),
  track('lights', 'Lights', 'bulb', 'See further at night and in fog; night fish bite more often.', 0.6, [
    { name: 'No Lights', desc: '', glow: 0, night: 1 },
    { name: 'Oil Lantern', desc: 'A warm little glow.', ship: 1, glow: 9, night: 1.15 },
    { name: 'Deck Lamps', desc: 'A string of bulbs along the cabin.', ship: 2, glow: 14, night: 1.3 },
    { name: 'Spotlight', desc: 'Points at interesting things.', ship: 3, glow: 20, night: 1.45 },
    { name: 'Floodlight Array', desc: 'Turns night into a car park.', ship: 5, glow: 28, night: 1.6 },
    { name: 'Arc Beacon', desc: 'Fish come to see what the fuss is.', ship: 7, glow: 38, night: 1.8 },
  ]),
  track('sonar', 'Sonar & Radar', 'radar', 'Reveals fishing hotspots and lurking monsters on the minimap.', 0.9, [
    { name: 'None', desc: '', range: 0 },
    { name: 'Lead Line', desc: 'A weight on a string. It works.', ship: 1, range: 70 },
    { name: 'Fishfinder', desc: 'Beeps when there are fish. Or weeds.', ship: 2, range: 120 },
    { name: 'Sonar Dome', desc: 'Paints the water below.', ship: 3, range: 180 },
    { name: 'Radar Mast', desc: 'Sees weather and wave fronts coming.', ship: 5, range: 260 },
    { name: 'Deep-Scan Array', desc: 'Nothing hides from this.', ship: 7, range: 380 },
  ]),
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
export const tierOf = (id, level) => UPGRADE_BY_ID[id].tiers[Math.min(level, UPGRADE_BY_ID[id].tiers.length - 1)];

// Hybrid upgrade model:
// - Captain Gear follows you from boat to boat (gated by ship class).
// - Hull Fittings belong to each boat: every new ship arrives fitted with stock gear for its class
//   plus 1-2 bespoke upgrade stages to tune out that specific hull.
export const GEAR_TRACKS = ['rod', 'line', 'lure', 'harpoon', 'net'];
export const HULL_TRACKS = ['armor', 'keel', 'engine', 'hold', 'lights', 'sonar'];
export const isHullTrack = (id) => HULL_TRACKS.includes(id);

// [baseStockTier, maxHullTier] indexed by ship.tier (1..9)
const HULL_RANGE = {
  armor:  [null, [0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 8], [7, 8]],
  keel:   [null, [0, 1], [0, 2], [1, 3], [1, 3], [2, 4], [3, 5], [3, 5], [4, 6], [5, 6]],
  engine: [null, [0, 0], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [6, 8], [7, 8]],
  hold:   [null, [0, 1], [1, 2], [2, 3], [3, 4], [3, 4], [4, 5], [4, 5], [5, 6], [5, 6]],
  lights: [null, [0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 4], [3, 5], [4, 5], [4, 5]],
  sonar:  [null, [0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 4], [3, 5], [4, 5], [4, 5]],
};

export function hullBounds(id, shipTier, s) {
  const tr = UPGRADE_BY_ID[id];
  const top = tr.tiers.length - 1;
  const pair = HULL_RANGE[id]?.[Math.max(1, Math.min(9, shipTier))] ?? [0, top];
  let base = Math.min(top, pair[0]);
  const max = Math.min(top, pair[1]);
  // Before Amos restores the harbour lamps (q12), early boats start unlit
  if (id === 'lights' && shipTier <= 2 && s && !s.done?.q12) base = 0;
  return { base, max };
}

// Active rod rigs cycled with Q (or toolbar click), unlocked via Bait & Lures tiers
export const BAIT_RIGS = [
  { id: 'standard', name: 'All-Rounder', short: 'Standard', lureReq: 0, bite: 1.0, luck: 0.0, weightBoost: 0, nightMult: 1.0, col: '#9fd0ff', desc: 'Balanced rig for any fish.' },
  { id: 'deep', name: 'Deep Sinker', short: 'Deep', lureReq: 2, bite: 0.84, luck: 0.22, weightBoost: 0.22, nightMult: 1.0, col: '#ffb84a', desc: 'Heavier drops: bigger specimens and higher rare odds.' },
  { id: 'glow', name: 'Glow Rig', short: 'Glow', lureReq: 4, bite: 1.05, luck: 0.34, weightBoost: 0.08, nightMult: 1.55, col: '#7dffb0', desc: 'Shines at night, dawn, dusk, and in deep zones.' },
];
export const RIG_BY_ID = Object.fromEntries(BAIT_RIGS.map((r) => [r.id, r]));

