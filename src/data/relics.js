// Relics: small keepsakes found along the story. Each does one modest thing (never more than about 10%).
// You carry as many as you have slots for: one to begin with, more later in the story.
import { G } from '../game/state.js';

export const RELICS = {
  bobber: { name: 'Lucky Bobber', icon: 'lure', desc: 'A painted cork float on a brass swivel, from a sea chest on Bottle Isle.', perk: 'Fish bite 8% sooner', bite: 1.08 },
  pearl: { name: 'Pearl Lure', icon: 'lure', desc: 'Cut from a pearl shell by a diver on the reef, who says it never brought her any luck.', perk: 'Rare fish come up a little more often', luck: 0.06 },
  whistle: { name: 'Tobias\'s Whistle', icon: 'wind', desc: 'A tin whistle Tobias played to the fish for sixty years. The boat seems to like the tune.', perk: 'Your boat runs 5% faster', speed: 1.05 },
  aurora: { name: 'Aurora Scale', icon: 'star', desc: 'A scale shed by an Aurora Char on Dr. Frost\'s bench. The northern lights still move in it.', perk: 'Fish bite 10% sooner at night', night: 1.1 },
  abyssal: { name: 'Abyssal Pearl', icon: 'star', desc: 'A black pearl Dr. Wren found inside the great skull in the Maw. It is warm, and nobody knows why.', perk: 'Rare fish come up more often', luck: 0.08 },
  // phase G: keepsakes the island traders sell, and ones that only turn up in buried chests
  gullfeather: { name: 'Gull-Feather Fly', icon: 'lure', desc: 'A fly tied from a herring gull\'s feather by Wick the pedlar, who will not say how he got the feather.', perk: 'Fish bite 6% sooner', bite: 1.06, sold: 'wick' },
  corkring: { name: 'Cork Life Ring', icon: 'buoy', desc: 'A little cork ring off a ship that never came home. Wick swears it is lucky. For you, at least.', perk: 'Rough seas hurt the hull 7% less', waveDmg: 0.93, sold: 'wick' },
  sharktooth: { name: 'Shark-Tooth Charm', icon: 'hook', desc: 'A grey shark\'s tooth on a cord, from Orla\'s tray of curios on Squall Key.', perk: 'Rare fish come up a little more often', luck: 0.06, sold: 'orla' },
  nightjar: { name: 'Nightjar Lantern', icon: 'bulb', desc: 'A tin lantern with a green glass eye. Orla says the fish at night come to look at it.', perk: 'Fish bite 8% sooner at night', night: 1.08, sold: 'orla' },
  tradewind: { name: 'Tradewind Pennant', icon: 'wind', desc: 'A faded silk pennant from a clipper that crossed every sea there is.', perk: 'Your boat runs 4% faster', speed: 1.04, sold: 'orla' },
  doubloon: { name: 'Old Doubloon', icon: 'coin', desc: 'A thick gold coin from a buried chest, worn smooth by somebody\'s thumb.', perk: 'Rare fish come up a little more often', luck: 0.05, chest: true },
  mermaidcomb: { name: 'Mermaid\'s Comb', icon: 'star', desc: 'A comb of pale shell from a chest far out. Too small for any hand you know.', perk: 'Fish bite 7% sooner', bite: 1.07, chest: true },
  bosunbell: { name: 'Bosun\'s Bell', icon: 'bell', desc: 'A ship\'s bell no bigger than a teacup, dug out of a sandbank. It rings before a big wave.', perk: 'Rough seas hurt the hull 8% less', waveDmg: 0.92, chest: true },
  stormglass: { name: 'Stormglass', icon: 'storm', desc: 'A sealed glass of cloudy crystals from Amos, who swears it knows the weather before the sky does.', perk: 'Rough seas hurt the hull 10% less', waveDmg: 0.9 },
};
// The second slot opens with The Pearl Diver's Debt (quest 21).
export const relicSlots = (s = G.s) => 1 + (s.done?.q21 ? 1 : 0) + (s.done?.q31 ? 1 : 0);   // the third with The Trophy Wall
// The relics you have with you.
export const carried = (s) => s.relics.slice(0, relicSlots(s)).map((id) => RELICS[id]).filter(Boolean);
