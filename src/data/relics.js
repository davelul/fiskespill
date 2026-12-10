// Relics: small keepsakes found along the story. Each does one modest thing (never more than about 10%).
// You carry as many as you have slots for: one to begin with, more later in the story.
import { G } from '../game/state.js';

export const RELICS = {
  bobber: { name: 'Lucky Bobber', icon: 'lure', desc: 'A painted cork float on a brass swivel, from a sea chest on Bottle Isle.', perk: 'Fish bite 8% sooner', bite: 1.08 },
  pearl: { name: 'Pearl Lure', icon: 'lure', desc: 'Cut from a pearl shell by a diver on the reef, who says it never brought her any luck.', perk: 'Rare fish come up a little more often', luck: 0.06 },
  whistle: { name: 'Tobias\'s Whistle', icon: 'wind', desc: 'A tin whistle Tobias played to the fish for sixty years. The boat seems to like the tune.', perk: 'Your boat runs 5% faster', speed: 1.05 },
  aurora: { name: 'Aurora Scale', icon: 'star', desc: 'A scale shed by an Aurora Char on Dr. Frost\'s bench. The northern lights still move in it.', perk: 'Fish bite 10% sooner at night', night: 1.1 },
  abyssal: { name: 'Abyssal Pearl', icon: 'star', desc: 'A black pearl Dr. Wren found inside the great skull in the Maw. It is warm, and nobody knows why.', perk: 'Rare fish come up more often', luck: 0.08 },
  stormglass: { name: 'Stormglass', icon: 'storm', desc: 'A sealed glass of cloudy crystals from Amos, who swears it knows the weather before the sky does.', perk: 'Rough seas hurt the hull 10% less', waveDmg: 0.9 },
};
// The second slot opens with The Pearl Diver's Debt (quest 21).
export const relicSlots = (s = G.s) => 1 + (s.done?.q21 ? 1 : 0) + (s.done?.q31 ? 1 : 0);   // the third with The Trophy Wall
// The relics you have with you.
export const carried = (s) => s.relics.slice(0, relicSlots(s)).map((id) => RELICS[id]).filter(Boolean);
