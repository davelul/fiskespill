// The animal journal: what you can sketch at sea by lying still near it (dolphins you sketch on the move,
// they will not stay for anything slower). Order is the order of the pages.
export const ANIMALS = [
  { id: 'seal', name: 'Grey Seal', where: 'Sandbars in Gull Shallows', note: 'Hauls out on the sand at low water and complains about it.' },
  { id: 'cormorant', name: 'Cormorant', where: 'Rocks, all the way out', note: 'Stands with its wings hung out to dry, like washing nobody took in.' },
  { id: 'flamingo', name: 'Flamingo', where: 'Warm islets', note: 'Nobody in Saltwhistle can explain why they are here. Nobody minds.' },
  { id: 'dolphin', name: 'Bottlenose Dolphin', where: 'Riding the bow wave, out past the shallows', note: 'Only comes to play if you are going somewhere.' },
  { id: 'turtle', name: 'Green Turtle', where: 'Warm water', note: 'Surfaces, looks at you as if you owe it money, and sinks again.' },
  { id: 'otter', name: 'Sea Otter', where: 'The Kelp Deeps', note: 'Floats on its back holding a stone it is very proud of.' },
  { id: 'whale', name: 'Humpback Whale', where: 'Deep green and open blue water', note: 'You hear the blow before you see anything.' },
  { id: 'penguin', name: 'Penguin', where: 'Ice floes in the Frostfang Sea', note: 'Formal dress, no manners.' },
  { id: 'polarbear', name: 'Polar Bear', where: 'Ice floes in the Frostfang Sea', note: 'Sketch from the boat. Stay in the boat.' },
  { id: 'harpseal', name: 'Harp Seal', where: 'Ice floes in the Frostfang Sea', note: 'Born white as a pillow, and knows exactly how sweet it looks.' },
  { id: 'shadow', name: 'The Shadow', where: 'Far out, underneath', note: 'Too long to be a whale. It did not come up.' },
];
export const ANIMAL_BY_ID = Object.fromEntries(ANIMALS.map((a) => [a.id, a]));
