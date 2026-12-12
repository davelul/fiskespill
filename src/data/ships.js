// Ship hulls. Geometry parameters are consumed by models/boat.js, the rest by gameplay.
// Lengths in metres. `wave` = swell amplitude the bare hull shrugs off.

export const SHIPS = [
  {
    id: 'dinghy', name: 'Driftwood Dinghy', tier: 1, price: 0,
    desc: 'Leaky, creaky and yours. Stay in the cove.',
    L: 4.4, B: 1.9, draft: 0.35, free: 0.55, bowRise: 0.45, sternRise: 0.1, rake: 0.5, sternW: 0.72, bowPow: 2.0, bulwark: 0.38, planks: 3,
    hp: 40, wave: 0.42, speed: 5.4, accel: 2.4, turn: 1.5, hold: 8, crew: 0,
    col: { hull: 0x9a6b42, bottom: 0x5e3d26, stripe: 0xd9c08c, deck: 0xb58a5a, cabin: 0xe8dcc0, roof: 0xb5483a, trim: 0x6e4a2e },
  },
  {
    id: 'skiff', name: 'Puffin Skiff', tier: 2, price: 450,
    desc: 'A proper little workboat with a putter outboard built in. No more rowing.',
    L: 6.0, B: 2.3, draft: 0.4, free: 0.7, bowRise: 0.5, sternRise: 0.0, rake: 0.7, sternW: 0.86, bowPow: 2.1, bulwark: 0.42, planks: 0,
    hp: 75, wave: 0.64, speed: 7.2, accel: 3.0, turn: 1.45, hold: 16, crew: 1,
    col: { hull: 0xf2efe4, bottom: 0x2e4d6b, stripe: 0xe07b39, deck: 0xcdb896, cabin: 0xf2efe4, roof: 0xe07b39, trim: 0x33485c },
  },
  {
    id: 'cutter', name: 'Saltwind Cutter', tier: 3, price: 3800,
    desc: 'Wheelhouse, mast and a hull that laughs at chop.',
    L: 8.6, B: 3.4, draft: 0.6, free: 1.04, bowRise: 0.46, sternRise: 0.08, rake: 0.9, sternW: 0.82, bowPow: 3.15, bulwark: 0.59, planks: 3,
    hp: 130, wave: 0.92, speed: 7.8, accel: 3.0, turn: 1.25, hold: 26, crew: 2,
    col: { hull: 0x227f87, bottom: 0x963f2c, stripe: 0xf4e9c8, deck: 0xc49a66, cabin: 0xf4e9c8, roof: 0xc8553d, trim: 0x224a5e },
  },
  {
    id: 'trawler', name: 'Marigold Trawler', tier: 4, price: 16500,
    desc: 'A honest side-trawler. Built for long days and full nets.',
    L: 12, B: 4.0, draft: 0.8, free: 1.2, bowRise: 0.55, sternRise: 0.1, rake: 1.1, sternW: 0.82, bowPow: 2.3, bulwark: 0.6, planks: 2,
    hp: 220, wave: 1.32, speed: 9, accel: 2.8, turn: 1.05, hold: 38, crew: 3,
    col: { hull: 0xe3a62c, bottom: 0x7a2b24, stripe: 0x2c3e50, deck: 0xb98d5c, cabin: 0xf5f0e0, roof: 0x2c6e63, trim: 0x2c3e50 },
  },
  {
    id: 'longliner', name: 'Ironbelly Longliner', tier: 5, price: 64000,
    desc: 'Riveted steel. The open ocean finally takes you seriously.',
    L: 15.5, B: 4.8, draft: 1.0, free: 1.5, bowRise: 0.6, sternRise: 0.05, rake: 1.4, sternW: 0.84, bowPow: 2.4, bulwark: 0.7, planks: 0,
    hp: 380, wave: 1.85, speed: 10, accel: 2.6, turn: 0.92, hold: 52, crew: 4,
    col: { hull: 0x35526b, bottom: 0x8c2f28, stripe: 0xe8e4d8, deck: 0x7f8a8c, cabin: 0xe8e4d8, roof: 0xd9822b, trim: 0x22323f },
  },
  {
    id: 'seiner', name: 'Tempest Seiner', tier: 6, price: 240000,
    desc: 'Rides out gales that send lesser boats home in pieces.',
    L: 20, B: 5.9, draft: 1.25, free: 1.9, bowRise: 0.62, sternRise: 0.05, rake: 1.8, sternW: 0.85, bowPow: 2.5, bulwark: 0.8, planks: 0,
    hp: 620, wave: 2.6, speed: 11, accel: 2.4, turn: 0.82, hold: 68, crew: 5,
    col: { hull: 0x1f5f58, bottom: 0x2a2a30, stripe: 0xf2c14e, deck: 0x86898c, cabin: 0xf3f1ea, roof: 0x1f5f58, trim: 0x16302e },
  },
  {
    id: 'icebreaker', name: 'Frostbreaker', tier: 7, price: 820000,
    desc: 'Rounded steel bow for shouldering pack ice aside.',
    L: 25, B: 7.4, draft: 1.6, free: 2.3, bowRise: 0.45, sternRise: 0.05, rake: 2.6, sternW: 0.88, bowPow: 1.8, bulwark: 0.9, planks: 0,
    hp: 1000, wave: 3.1, speed: 11.8, accel: 2.2, turn: 0.72, hold: 88, crew: 6,
    col: { hull: 0xc23b2e, bottom: 0x1f2a33, stripe: 0xf5f5f0, deck: 0x8d9497, cabin: 0xf5f5f0, roof: 0xe9b93a, trim: 0x1f2a33 },
  },
  {
    id: 'explorer', name: 'Abyss Explorer', tier: 8, price: 2600000,
    desc: 'A floating laboratory for places sunlight never reached.',
    L: 30, B: 8.4, draft: 1.8, free: 2.5, bowRise: 0.55, sternRise: 0.03, rake: 2.6, sternW: 0.86, bowPow: 2.5, bulwark: 0.9, planks: 0,
    hp: 1550, wave: 3.8, speed: 12.8, accel: 2.2, turn: 0.66, hold: 112, crew: 7,
    col: { hull: 0xf0f3f5, bottom: 0x12303a, stripe: 0x19a7a0, deck: 0x9aa3a6, cabin: 0xf0f3f5, roof: 0x19a7a0, trim: 0x1c4a52 },
  },
  {
    id: 'bane', name: "Leviathan's Bane", tier: 9, price: 9000000,
    desc: 'Black iron, gold trim, and a grudge against the deep.',
    L: 36, B: 9.8, draft: 2.1, free: 2.9, bowRise: 0.6, sternRise: 0.06, rake: 3.4, sternW: 0.84, bowPow: 2.6, bulwark: 1.0, planks: 0,
    hp: 2400, wave: 4.8, speed: 15, accel: 2.1, turn: 0.6, hold: 140, crew: 8,
    col: { hull: 0x23232d, bottom: 0x5a1f2a, stripe: 0xd9a93a, deck: 0x6f6a66, cabin: 0x34343f, roof: 0xd9a93a, trim: 0xd9a93a },
  },
];

export const SHIP_BY_ID = Object.fromEntries(SHIPS.map((s) => [s.id, s]));
