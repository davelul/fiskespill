// Relics: small keepsakes found along the story. Each does one modest thing (never more than about 10%).
// You carry as many as you have slots for: one to begin with, more later in the story.
export const RELICS = {
  bobber: { name: 'Lucky Bobber', icon: 'lure', desc: 'A painted cork float on a brass swivel, from a sea chest on Bottle Isle.', perk: 'Fish bite 8% sooner', bite: 1.08 },
};
export const relicSlots = () => 1;
// The relics you have with you.
export const carried = (s) => s.relics.slice(0, relicSlots()).map((id) => RELICS[id]).filter(Boolean);
