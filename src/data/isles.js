// Phase G: the special islands, the people who live on them, and what buried treasure is worth in each sea.

import { atBearing } from '../util.js';

// The few islands with something on them, by compass bearing and distance from Saltwhistle.
export const SPECIAL_ISLES = [
  { id: 'knoll', kind: 'hermit', name: 'Ambrose\'s Knoll', ...atBearing(250, 3900) },
  { id: 'pedlar', kind: 'trader', who: 'wick', name: 'Pedlar\'s Rest', ...atBearing(55, 5900) },
  { id: 'chapel', kind: 'ruins', name: 'the Drowned Chapel', ...atBearing(205, 8300) },
  { id: 'brack', kind: 'lighthouse', name: 'Brackwater Light', ...atBearing(150, 9300) },
  { id: 'squall', kind: 'trader', who: 'orla', name: 'Squall Key', ...atBearing(105, 12800) },
  { id: 'cinder', kind: 'ruins', name: 'the Cinder Steps', ...atBearing(290, 15500) },
];

// Island folk. Not part of the story, so they live here and not in story.js NPCS; ui/dialogue.js looks in both.
export const FOLK = {
  ambrose: {
    name: 'Old Ambrose', short: 'Ambrose',
    outfit: { coat: 0x6a5a3a, pants: 0x4a4a3a, skin: 0xe6b58c, hat: 'bucket', hatCol: 0x8a7a5a, boots: 0x3a2a1a, beard: 0xe8e8e0 },
  },
  wick: {
    name: 'Wick the Pedlar', short: 'Wick',
    outfit: { coat: 0x2f6f4a, pants: 0x5a4a3a, skin: 0xf0c8a0, hat: 'captain', hatCol: 0x3a2a1a, hair: 0x7a3a1e, boots: 0x2a2a2e },
  },
  orla: {
    name: 'Orla Fenn', short: 'Orla',
    outfit: { coat: 0x6a2a5a, pants: 0x2a2a2e, skin: 0xc98a5a, hat: 'bandana', hatCol: 0xe8c15a, hair: 0x1e1e24, boots: 0x1f1f22 },
  },
};

// The traders: which seas their maps lead to, and what keepsakes they keep under the counter (data/relics.js `sold`).
export const TRADERS = {
  wick: { isle: 'pedlar', seas: [2, 3, 4, 5], tab: 'wick', title: 'Wick\'s Stall' },
  orla: { isle: 'squall', seas: [6, 7, 8, 9], tab: 'orla', title: 'Orla\'s Curios' },
};

// What a buried chest holds, by sea (gold coin; a little more or less each time).
export const TREASURE = [0, 300, 700, 1800, 4500, 11000, 26000, 48000, 80000, 140000];
// What a trader asks for a map to a chest in that sea.
export const mapPrice = (sea) => Math.round(TREASURE[sea] * 0.3 / 10) * 10;
export const MAX_MAPS = 3;
