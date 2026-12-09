// Crew you can hire at The Rusty Anchor. Each can be trained to level 5.

export const CREW_ROLES = [
  { id: 'deckhand', name: 'Deckhand', icon: 'buoy', ship: 2, base: 600, desc: 'Hauls and resets the nets on their own. Nets fill faster.', perk: (l) => `Auto-hauls nets · +${l * 15}% net speed` },
  { id: 'angler', name: 'Angler', icon: 'rod', ship: 2, base: 900, desc: 'Fishes off the rail whenever the boat is slow. Brings in catch by themselves.', perk: (l) => `A catch every ~${50 - l * 6}s · up to ${['Common', 'Uncommon', 'Uncommon', 'Rare', 'Rare', 'Epic'][l]}` },
  { id: 'cook', name: 'Ship\'s Cook', icon: 'pot', ship: 3, base: 3000, desc: 'A fed crew is a fast crew. Fish also seem to like the smell.', perk: (l) => `+${l * 6}% to all crew effects · +${l * 4}% bite speed` },
  { id: 'engineer', name: 'Engineer', icon: 'wrench', ship: 3, base: 4500, desc: 'Squeezes extra knots out of the engine and patches the hull at sea.', perk: (l) => `+${l * 4}% speed · repairs ${(l * 0.25).toFixed(2)}% hull/s` },
  { id: 'merchant', name: 'Fishmonger', icon: 'scale', ship: 4, base: 12000, desc: 'Knows every buyer on the quay and exactly what they will pay.', perk: (l) => `+${l * 4}% sale prices` },
  { id: 'harpooner', name: 'Harpooner', icon: 'harpoon', ship: 4, base: 16000, desc: 'Drives off anything that attacks the boat and steadies your aim.', perk: (l) => `Defends the hull · +${l * 8}% harpoon power` },
  { id: 'navigator', name: 'Navigator', icon: 'compass', ship: 5, base: 55000, desc: 'Reads the swell. Takes waves on the bow so the hull suffers less.', perk: (l) => `-${l * 7}% wave damage · +${l * 10}% sonar range` },
  { id: 'scientist', name: 'Naturalist', icon: 'flask', ship: 6, base: 210000, desc: 'Studies everything you land. Rare creatures turn up more often.', perk: (l) => `+${l * 6}% rare fish luck · reveals journal hints` },
];
export const CREW_BY_ID = Object.fromEntries(CREW_ROLES.map((c) => [c.id, c]));
export const MAX_CREW_LEVEL = 5;
export const trainCost = (role, level) => Math.round((CREW_BY_ID[role].base * Math.pow(2.8, level - 1)) / 10) * 10; // cost to reach `level`

const FIRST = ['Astrid', 'Bjørn', 'Mabel', 'Olaf', 'Pearl', 'Finn', 'Greta', 'Hank', 'Ingrid', 'Jonah', 'Kari', 'Leif', 'Marlow', 'Nell', 'Odd', 'Pip', 'Runa', 'Sven', 'Tilda', 'Ulf', 'Wren', 'Ysolde', 'Cormac', 'Dot', 'Edda', 'Barnaby', 'Sigrid', 'Torvald', 'Maren', 'Old Tom'];
const LAST = ['Saltbeard', 'Fairweather', 'Netmender', 'Cod', 'Brine', 'Driftwood', 'Halvorsen', 'Barnacle', 'Gullsworth', 'Tidewell', 'Anchorson', 'Mackerel', 'Stormborn', 'Kelpie', 'Hook', 'Reef', 'Lindqvist', 'Squall', 'Seaworthy', 'Pike'];
export const crewName = (rnd = Math.random) => FIRST[Math.floor(rnd() * FIRST.length)] + ' ' + LAST[Math.floor(rnd() * LAST.length)];
