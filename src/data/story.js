// The story of Saltwhistle: who lives here and what they ask of you.
//
// Quests are plain data. A quest is offered by its `giver` (the `offer` lines),
// then walks through its `steps` in order:
//   talk     speak with `npc`                               (lines)
//   catch    land `n` fish, `where`: 'shore' | 'boat'
//   deliver  bring `n` fish to `npc`; they are taken from your basket
//            (lines when you have them, `short` when you do not)
//   fetch    pick up everything in `items` (ids from PICKUPS)
//   reach    get `dist` metres from the harbour in your boat
//   kinds    sell `n` different species at the market
//   pay      bring `money` coins to `npc` (lines when you have it, `short` when you do not)
//   lamps    light the quay lamps along the basin (harbor.lamps with quest: true)
//   spot     do the thing at `place` (world/landmarks.js PLACES) with E; `npc` is who you meet there
//   buoys    lay the marker buoys round the Teeth
//   observe  find `animal` at each of `places`, or each of `animals` anywhere (sail close; follow the moving ones)
//   survey   sail over each of `points` (SURVEY_SPOTS)
//   cargo    bring `n` loads of `item` (CARGO in state.js) to `npc`; you can hand them over a few at a time
//   netn     land `n` fish with the net (each one counts, however small)
//   tow      pass a line to the boat aground at `place`, and tow her to `to`
//   lifeboats  find each of `boats` (PLACES) adrift and tow it in to the nearest harbour (world/rescue.js)
//   wrecks   stop over each of `wrecks` (PLACES) and winch up what is there; `cards` says what comes up
//   cores    hold the boat still over each of `cores` (PLACES) while the drill goes down; `cards` says what comes up
//   lights   stop at each of the lane marks (landmarks.js LANE_SPOTS) and light a lamp buoy there
//   howl     at the Maw, choose: fight the Maw Beneath (haul it in three times) or ring the Marigold's bell;
//            sets flags.slain or flags.sleeps
// A `pay` step may `give` cargo; a `deliver` step may want `minRarity` and put them on the `trophy` wall;
// an `observe` step with `animal` and `n` wants that many separate sightings of it.
// A `catch` step may name the `fish` it wants (a harpoon fish is hunted with the harpoon), and may find `got` in
// every `every`th fish (a toast counts them).
// A `survey` step may say what you `found` at each mark, and `spawn` a creature when the last is done.
// A `cargo` step may set a `flag` once the whole load is in (the frost steel plate on your bow). A `lifeboats`
// boat may be a named boat with her own `ship`, `col` and `skipper` (PLACES.ptarmigan).
// An `observe` step may say `for` whom the sightings are (Dr. Wren if it does not).
// A `wrecks` step may give its own `label`, `got` and `icon` (bone samples, quest 47). A `talk` step may pick its
// lines by flag with `linesBy` ({ flag: lines }; `lines` if none is set).
// Lines are [who, text]; 'you' is the player. A step's `card` is a fade-to-black
// card shown before its lines; `hour` moves the clock while the card is up.

export const NPCS = {
  brine: {
    name: 'Mayor Henrietta Brine', short: 'Mayor Brine', where: 'at the harbour office', at: [36.4, 8.2], face: 0.9,
    outfit: { trade: 'brine', coat: 0x7a2f3a, pants: 0x2a2a2e, skin: 0xf0c8a0, hat: 'captain', hatCol: 0x22323f, hair: 0x9a9a9a, boots: 0x2a2a2e },
    chat: [
      ['Three weeks of empty nets. I have started counting turnips in my sleep.', 'Mind the gaps in the pier. We lost the carpenter\'s apprentice to one. He is fine. He is just very wet.'],
      ['Lights on the quay, fish on the slab. I may even open the good ledger.', 'Whatever the Howl stirred up out there, it has not gone anywhere. Keep your eyes open past the headland.'],
    ],
  },
  tobias: {
    name: 'Old Tobias Saltbeard', short: 'Old Tobias', where: 'at the end of the long pier', at: [36.2, 65.3], face: 0.15, pose: 'fish', rod: true,
    outfit: { trade: 'tobias', coat: 0x4a6a5a, pants: 0x6e5a40, skin: 0xe6b58c, hat: 'bucket', hatCol: 0xd9c79a, boots: 0x4a3a2a, beard: 0xf0f0ea },
    chat: [
      ['Patience. The sea has plenty. It just is not in a giving mood.', 'Sixty years on this pier. The fish and I have an understanding. Lately they have stopped returning my letters.'],
      ['Golden light at sunset brings up strange fish. I am not saying more than that.', 'She still floats, then? Good. A boat likes to be used.'],
    ],
  },
  meg: {
    name: 'Meg Carver', short: 'Meg', where: 'at the shipyard', at: [46.4, 9.3], face: 1.5708, pose: 'haul',
    outfit: { trade: 'meg', coat: 0xd9822b, pants: 0x34506b, skin: 0xe6b58c, hat: 'bandana', hatCol: 0xc0392b, hair: 0x7a3a1e, boots: 0x2a2a2e },
    chat: [
      ['No timber, no nails, no customers. I have sanded this same rib four times.', 'She would be a fine boat, this one. If I had the wood. And the coin. And the wood.'],
      ['Bring your boat round if she takes a knock. I patch anything that floats, and some things that do not.', 'That hull on the slip is not for sale. Yet.'],
    ],
  },
  molly: {
    name: 'Molly Fairweather', short: 'Molly', where: 'at the Rusty Anchor', at: [12.0, 22.6], face: 1.5708,
    outfit: { trade: 'molly', coat: 0xf5f5f0, pants: 0x7a3a3a, skin: 0xf0c8a0, hat: 'none', hair: 0xb5532a, boots: 0x4a3a2a },
    chat: [
      ['One pot, forty mouths. I am a cook, not a magician. Though lately it is hard to tell.', 'If you see a fish, any fish, you send it my way.'],
      ['Soup is on. There is a bed upstairs whenever you want the hour to change.', 'Sailors are drifting back in. Give it time and you can hire a hand or two here.'],
    ],
  },
  nell: {
    name: 'Nell Gullsworth', short: 'Nell', where: 'at the fish market', at: [18.5, 9.4], face: 0.67,
    outfit: { trade: 'nell', coat: 0x2f7fb8, pants: 0x3a3f4a, skin: 0xd9a070, hat: 'none', hair: 0xd9d2c0, boots: 0x2a2a2e },
    chat: [
      ['Empty slab. Empty scales. I have named the flies.', 'Used to be you could not hear yourself think for the shouting on this quay.'],
      ['Cash on the scale, same as ever. Rare ones pay best, and so does anything on the board at the office.', 'Prices move with the day. A thing I am short of pays extra.'],
    ],
  },
  otis: {
    name: 'Otis Tidewell', short: 'Otis', where: 'at the Tackle Shop', at: [9.4, 42.0], face: 1.1,
    outfit: { trade: 'otis', coat: 0x5a8f4a, pants: 0x4a3a2a, skin: 0xc98f62, hat: 'cap', hatCol: 0x34506b, boots: 0x2a2a2e, beard: 0x5a4030 },
    chat: [
      ['No fish, no fishers. No fishers, no shop. It is not complicated.', 'I have hooks older than the mayor in there. Nobody to sell them to.'],
      ['If it swims, I sell something to catch it. Step inside.', 'A stronger line holds a heavier fish. A better rod tires it sooner. The rest is you.'],
    ],
  },
  amos: {
    name: 'Amos Reed', short: 'Amos', where: 'at the lighthouse', at: [-13.6, 62.2], face: 1.2,
    outfit: { trade: 'amos', coat: 0x22323f, pants: 0x3a3f4a, skin: 0xe6b58c, hat: 'beanie', hatCol: 0x34506b, boots: 0x2a2a2e, beard: 0xd8d8d8 },
    chat: [
      ['I keep the big light burning. It is the only one left.', 'The night of the Howl I heard something answer the wind. Low. From under the water. I have told nobody else.'],
      ['Lamps are lit. Boats can find us again.', 'Further out the water changes colour. So do the things in it. Go careful.'],
    ],
  },
  pip: {
    name: 'Pip', short: 'Pip', where: 'on the green behind the church', at: [-2.5, -20], face: 2.4, scale: 0.72, kite: true,
    outfit: { trade: 'pip', coat: 0xe8782e, pants: 0x3a3f4a, skin: 0xe6b58c, hat: 'beanie', hatCol: 0xc0392b, boots: 0x2a2a2e },
    chat: [
      ['The kite only goes up when the wind is from the sea. I have written that down.', 'Do you think fish can see the kite? I think they can.'],
      ['I found a crab with one big claw and one small claw. I called him Lopsided Steve.', 'When I grow up I am going to have a boat AND a kite. At the same time.'],
    ],
  },
  // ---- out at Coral Quay (they have no place in town until a quest brings them there) ----
  marlow: {
    name: 'Marlow Quince', short: 'Marlow', where: 'at Coral Quay', port: 'coral', face: 0,
    outfit: { coat: 0xf2e6c8, pants: 0x3f6485, skin: 0xc98f62, hat: 'bucket', hatCol: 0xe8d070, boots: 0x7a5236, beard: 0x3a2a20 },
    chat: [
      ['Lemons, timber, stone. Fish, now, thanks to you. Coral Quay is practically a city.', 'I sell by the load. A load is whatever fits in your hold and does not sink you.'],
      ['Your town is buying stone and selling fish. Mine is buying fish and selling stone. We should have met years ago.', 'Take a lemon. Take two. They do not keep, and neither do I.'],
    ],
  },
  wren: {
    name: 'Dr. Edith Wren', short: 'Dr. Wren', where: 'at Coral Quay', port: 'coral', moves: 'q19', townWhere: 'on the long pier', at: [39.6, 33.2], face: 3.6,
    outfit: { trade: 'wren', coat: 0x6f8f5a, pants: 0xd9c79a, skin: 0xf0c8a0, hat: 'bucket', hatCol: 0x7a6a40, hair: 0xd8d8d8, boots: 0x4a3a2a },
    chat: [
      ['Everything out here is a little further from home than it ought to be. Fish, birds, turtles. Me.', 'If you see something you cannot name, write it down. Then bring it to me and I will pretend I can name it.'],
      ['The turtles are back in the Gardens. A small thing. I wrote it down twice.', 'I have a desk, a lamp and a view of the sea. Science has been done with less.'],
    ],
  },
  dory: {
    name: 'Dory Pike', short: 'Dory', where: 'at Coral Quay', port: 'coral', appears: 'q20', face: 0,
    outfit: { coat: 0xd9402e, pants: 0x34506b, skin: 0xe6b58c, hat: 'beanie', hatCol: 0xf2c230, hair: 0x2a2a2e, boots: 0x2a2a2e },
    chat: [
      ['She is patched and she floats. So do I. A good week.', 'Something big went under my keel that night. Not a reef. Reefs do not move.'],
      ['I keep the radio on. If anyone else gets stuck out there, you will hear it.', 'Lemons for scurvy, Marlow says. I have never once had scurvy. I am starting to suspect it is the lemons.'],
    ],
  },
  // ---- up in the ice, at Frostfang Station (chapter 6) ----
  silas: {
    name: 'Dr. Silas Frost', short: 'Dr. Frost', where: 'at Frostfang Station', port: 'frost', face: 0,
    outfit: { coat: 0x9a2f2a, pants: 0x3a3f4a, skin: 0xf0c8a0, hat: 'beanie', hatCol: 0xd9d2c0, boots: 0x2a2a2e, beard: 0xe8e8e2 },
    chat: [
      ['Minus nineteen this morning. Minus twenty by lunch. I have it all written down, if you would like to hear it. Nobody ever does.', 'The ice talks at night. Creaks, groans, the odd bang. After thirty years I answer it.'],
      ['Ice by the load, fish by the barrel, and the weather for free. The weather is always bad.', 'Agnes says I talk to the barometer. I do. It is the only thing up here that agrees with me.'],
    ],
  },
  // ---- the lightship anchored over the Midnight Trench (chapter 7) ----
  keeper: {
    name: 'The Keeper', short: 'The Keeper', where: 'aboard the Last Lantern', port: 'lantern', face: 0,
    outfit: { coat: 0x2a3a4a, pants: 0x2a2a2e, skin: 0xd9b48c, hat: 'souwester', hatCol: 0xe8b830, boots: 0x1f1f22, beard: 0xb8b8b0 },
    chat: [
      ['The lantern does not flicker. I do not let it.', 'Things come up from the trench to look at the light. They look, and then they go back down. Most of them.'],
      ['Tea is in the pot. Patches are in the locker. Mind the third step down, it bites.', 'I have kept this light longer than anyone has asked me to. Nobody has asked me to stop, either.'],
    ],
  },
  // ---- out on Ironholm, at the edge of the open blue (chapter 4) ----
  hattie: {
    name: 'Hattie Flint', short: 'Hattie', where: 'on Ironholm', port: 'iron', face: 0,
    outfit: { coat: 0x4a3a32, pants: 0x2a2a2e, skin: 0xd9a070, hat: 'bandana', hatCol: 0x2a2a2e, hair: 0xb8b0a8, boots: 0x1f1f22 },
    chat: [
      ['A year of hammering iron for nobody. I got very good at it. Nobody noticed.', 'The rock is black, the sea is blue, and the food is limpets. Come for the view.'],
      ['Iron by the load, oil by the barrel, and opinions for free.', 'Boats coming and going again. I had forgotten how much I like shouting at sailors.'],
    ],
  },
  kenji: {
    name: 'Chef Bertie Kipper', short: 'Chef Bertie', where: 'on the upper terrace', at: [5.52, -7.2], face: 0.25, minStage: 1,
    outfit: { trade: 'kenji', coat: 0xf7f5ef, pants: 0x1e242c, skin: 0xf0cba4, hat: 'bandana', hatCol: 0xc83a48, hair: 0x1e1e24, boots: 0x24262c },
    chat: [
      ['Look at this view over the basin. Cold northern fish, warm cedar, neon on the rain — Saltwhistle is begging for a sushi bar.', 'Give me a counter and fresh catch from your hold, and we will have sailors lining up down the stairs.'],
      ['Best sashimi on the whole coast! Keep the kitchen stocked with rare catches and watch the register sing.', 'Do not forget your daily bento before you sail — a sharp angler never fishes hungry.'],
    ],
  },
};

// The ports out at sea: the place on the map, the flag that says you have found it, and the quest that finds it.
export const PORTS = {
  coral: { place: 'coralQuay', flag: 'coralQuay', quest: 'q15', name: 'Coral Quay', icon: 'lemon', col: '#e0b02a' },
  iron: { place: 'ironholm', flag: 'ironholm', quest: 'q26', name: 'Ironholm', icon: 'ingot', col: '#8a96a6' },
  frost: { place: 'frostfang', flag: 'frostfang', quest: 'q37', name: 'Frostfang Station', icon: 'ice', col: '#5fa8c8' },
  lantern: { place: 'lightship', flag: 'lightship', quest: 'q45', name: 'The Last Lantern', icon: 'bulb', col: '#c9962a' },
};

// Where someone is right now: 'town', a port id ('coral'), or null (not anywhere you can find them yet).
export function npcAt(id, s) {
  const d = NPCS[id];
  if (d.minStage && (s.stage ?? 0) < d.minStage) return null;
  if (!d.port) return 'town';
  if (d.moves && s.done[d.moves]) return 'town';
  if (d.appears && !s.done[d.appears] && !(s.quest?.id === d.appears && s.quest.step > 0)) return null;
  const pt = PORTS[d.port];
  if (!s.flags[pt.flag] && !(s.quest?.id === pt.quest)) return null;
  return d.port;
}
// 'at Coral Quay', 'on the long pier', ...
export function npcWhere(id, s) { const d = NPCS[id]; return d.port && npcAt(id, s) === 'town' ? d.townWhere ?? '' : d.where ?? ''; }

// Things lying about town that a quest sends you to pick up.
export const PICKUPS = {
  plank1: { kind: 'plank', name: 'storm-tossed plank', at: [12.0, 51.8], hint: 'a plank by the net racks on the west quay' },
  plank2: { kind: 'plank', name: 'loose plank', at: [8.6, 3.2], hint: 'a plank by the fountain' },
  plank3: { kind: 'plank', name: 'driftwood plank', at: [30.6, 10.2], hint: 'a plank on the quay by the harbour office' },
  tar: { kind: 'tar', name: 'bucket of tar', at: [40.2, 21.0], hint: 'the tar a little way out along the long pier' },
};


export const SHOPS = {
  market: { action: 'Sell catch', name: 'the fish market', closed: 'The scales are covered. Speak to Nell by the west stall about reopening the market.' },
  shipyard: { action: 'Shipyard', name: 'the shipyard', closed: 'Meg is not taking work. There is no timber, and nobody has a boat to mend.' },
  tackle: { action: 'Buy gear', name: 'the Tackle Shop', closed: '“Once Nell has stocked the market, I’ll open up. — O.T.”' },
  tavern: { action: 'Rusty Anchor', name: 'the Rusty Anchor', closed: 'The door is on the latch. Through the window you can see one pot and a very long queue.' },
  office: { action: 'Harbour office', name: 'the harbour office', closed: 'Locked. The notice board outside has nothing on it but an old tide table.' },
};

export const CHAPTERS = { 1: 'Empty Nets', 2: 'A Boat Worth the Name', 3: 'Across the Reef', 4: 'Deep Green', 5: 'Blue Water', 6: 'Cold Truths', 7: 'The Maw' };

export const QUESTS = [
  {
    id: 'q1', ch: 1, title: 'Welcome to Saltwhistle', giver: 'brine',
    offer: [
      ['brine', 'You must be the newcomer the mail boat dropped off. Henrietta Brine. Mayor, harbourmaster, and lately chief worrier of Saltwhistle.'],
      ['brine', 'I will not dress it up. Three weeks back a storm came through. The old hands call it the Howl. It took every boat we had that was worth the name.'],
      ['brine', 'And since that night the nets come up empty. The fish have gone quiet. The larder is down to turnips and hope.'],
      ['you', 'I came here to fish.'],
      ['brine', 'Then you are the best news I have had all month. Find Old Tobias at the end of the long pier. You cannot miss him, he has not moved since Tuesday. He will lend you a rod.'],
    ],
    steps: [
      {
        type: 'talk', npc: 'tobias', text: 'Find Old Tobias at the end of the long pier',
        lines: [
          ['tobias', 'Hm? Another one come to stare at an empty sea?'],
          ['you', 'The mayor sent me. She said you would lend me a rod.'],
          ['tobias', 'Did she now. Henrietta lends out my things faster than I can whittle them.'],
          ['tobias', 'Here. Bamboo, and older than you are. She has caught more supper than any net in this harbour. Do not lose her.'],
        ],
      },
    ],
    reward: { rod: true }, got: 'Tobias\'s Bamboo Pole',
  },
  {
    id: 'q2', ch: 1, title: 'Supper First', giver: 'tobias',
    offer: [
      ['tobias', 'There are still small fish under this pier, if you are patient. Stand near the edge and press SPACE to get the rod out.'],
      ['tobias', 'Aim at the water, hold SPACE to wind up, and let go to cast. When the float goes under, hook it. Catch three and we will call you a fisher.'],
    ],
    steps: [
      { type: 'catch', n: 3, where: 'shore', text: 'Catch 3 fish from the pier' },
      {
        type: 'talk', npc: 'tobias', text: 'Show Old Tobias your catch',
        lines: [
          ['tobias', 'Three! Well, I will be salted. That is more than the whole town landed yesterday.'],
          ['tobias', 'Do not eat them yet.'],
        ],
      },
    ],
    reward: {},
  },
  {
    id: 'q3', ch: 1, title: 'The Soup Kitchen', giver: 'tobias',
    offer: [
      ['tobias', 'Molly Fairweather at the Rusty Anchor is feeding half the harbour out of one pot. Take her what you catch. Five would make a proper soup.'],
      ['tobias', 'The tavern is on the west quay, under the sign with the anchor. Fish from anywhere along the water on your way.'],
    ],
    steps: [
      {
        type: 'deliver', npc: 'molly', n: 5, text: 'Bring 5 fish to Molly at the Rusty Anchor',
        short: [['molly', 'Bless you, but that will not stretch. Five, love. Five makes soup.']],
        lines: [
          ['molly', 'Fish! Real fish, with the heads on and everything. Come here, let me look at them.'],
          ['molly', 'Molly Fairweather. I keep the Rusty Anchor. Or I did, before there was nothing to put on the plates.'],
          ['molly', 'These go straight in the pot. Tonight the whole quay eats, and they will know who to thank.'],
          ['molly', 'Here. It is not much, but nobody works for free in my house. And my door is open to you, day or night. There is a bed upstairs if you ever need the hour to change.'],
        ],
      },
    ],
    reward: { money: 12, open: ['tavern'] },
    after: [['molly', 'Oh, and Tobias was asking after you. Something about a boat. He would not tell me more, the old clam.']],
  },
  {
    id: 'q4', ch: 1, title: 'A Leaky Inheritance', giver: 'tobias',
    offer: [
      ['tobias', 'You fish like someone who should not be stuck on a pier.'],
      ['tobias', 'I have an old dinghy hauled out by Meg Carver\'s slip. The Howl stove in two of her planks, and I have not the knees to mend her.'],
      ['tobias', 'Scare up three good planks and a bucket of tar. There is timber lying about all over town since the storm. Take it to Meg at the shipyard and she will do the rest.'],
    ],
    steps: [
      { type: 'fetch', items: ['plank1', 'plank2', 'plank3', 'tar'], text: 'Find 3 planks and a bucket of tar around town' },
      {
        type: 'talk', npc: 'meg', text: 'Take the planks and tar to Meg at the shipyard',
        lines: [
          ['meg', 'Planks. Tar. And you carried them yourself? You are hired. I mean, hello. Meg Carver. I build boats, when there is anything to build them with.'],
          ['meg', 'For Tobias\'s old dinghy? Give me an hour and a mallet.'],
        ],
        then: { card: 'Meg works until the hammering stops.', hours: 1 },
        lines2: [
          ['meg', 'There. She will leak a little, they all do, but she will float. I have tied her up at the end of the long pier.'],
          ['meg', 'She is yours now. Tobias said so, and he does not say much.'],
        ],
      },
    ],
    reward: { boat: true, open: ['shipyard'] }, got: 'Driftwood Dinghy',
  },
  {
    id: 'q5', ch: 1, title: 'First Light on the Water', giver: 'meg',
    offer: [
      ['meg', 'See that hull on my slip? That one is a proper boat. Bring this town back to life and I might just finish her for you.'],
      ['meg', 'Until then: the fish are bigger where the water is deeper. Row out past the pier head. W pulls, A and D steer.'],
      ['meg', 'Nell Gullsworth at the fish market has not had a thing to sell in weeks. Bring her six and watch her face.'],
    ],
    steps: [
      { type: 'reach', dist: 110, text: 'Board your dinghy at the end of the pier and row out of the harbour' },
      {
        type: 'deliver', npc: 'nell', n: 6, sea: true, text: 'Bring Nell 6 fish caught out past the harbour',
        short: [['nell', 'Is that all? I cannot open a market on that. Six proper fish. Then we talk.']],
        small: [['nell', 'Gobies and smelt? Folk can catch those off the quay with a bent pin. Nobody pays for them.'], ['nell', 'Bring me six proper fish from out past the pier head. The deep water has them.']],
        lines: [
          ['nell', 'Are those... are those for sale? Do not move. Do not let anyone else see them.'],
          ['nell', 'Nell Gullsworth. I have been polishing an empty slab for three weeks.'],
          ['nell', 'I will take all six, and every fish you land from now on. Fair prices, cash on the scale. Just walk up to the market.'],
        ],
      },
    ],
    reward: { money: 45, open: ['market'] },
  },
  {
    id: 'q6', ch: 1, title: 'Stock the Stalls', giver: 'nell',
    offer: [
      ['nell', 'One kind of fish is a meal. Three kinds is a market.'],
      ['nell', 'Sell me three different species and I can put the awning out properly. Different spots and different hours bring up different fish.'],
    ],
    steps: [
      { type: 'kinds', n: 3, text: 'Sell 3 different species at the fish market' },
      {
        type: 'talk', npc: 'nell', text: 'Speak with Nell',
        lines: [
          ['nell', 'Look at that slab! People are queueing. Queueing!'],
          ['nell', 'Otis Tidewell saw the crowd and took the boards off his tackle shop. Tell him I sent you. He owes me a discount he will never give.'],
        ],
      },
    ],
    reward: { money: 30, open: ['tackle'] },
    after: [['nell', 'And Amos Reed was down from the lighthouse asking for you. Would not say why. He never does.']],
  },
  {
    id: 'q7', ch: 1, title: 'Lamps Before Dark', giver: 'amos',
    offer: [
      ['amos', 'You are the one who has been catching. Good. I need fish, and not for eating.'],
      ['amos', 'The quay lamps have been dark since the Howl. No oil. Boats that might come home cannot find the harbour mouth, and folk will not walk the quay at night.'],
      ['amos', 'I can boil lamp oil out of fish. It is not pretty work. Bring me four from open water, the fatter the better. Harbour tiddlers are all skin.'],
    ],
    steps: [
      {
        type: 'deliver', npc: 'amos', n: 4, sea: true, text: 'Bring Amos 4 fish from open water',
        short: [['amos', 'Four. I cannot light a quay on less.']],
        small: [['amos', 'There is no oil in a goby. Four fat fish from open water, not harbour tiddlers.']],
        lines: [['amos', 'These will do. Stand back. Further than that.']],
        then: { card: 'Amos boils, strains and mutters. Evening comes down over the harbour.', hour: 19.8 },
        lines2: [
          ['amos', 'Lamp oil. Smells like a cat\'s dream.'],
          ['amos', 'Take the can and light the lamps along the quay, all round the basin. Ten of them. The rest of the town can follow once the quay is bright.'],
          ['amos', 'Miss one and somebody walks off the quay edge in the dark. It has happened.'],
        ],
      },
      { type: 'lamps', text: 'Light the lamps along the quay' },
      {
        type: 'talk', npc: 'brine', text: 'Speak with Mayor Brine at the harbour office',
        lines: [
          ['brine', 'Do you see that? Lights on the quay. I had forgotten what the harbour looked like with its face on.'],
          ['brine', 'There is soup at the Anchor, fish on the slab and a lamp to walk home by. You did that in a handful of days.'],
          ['brine', 'It is not over. The Howl took our boats, and whatever drove the fish away is still out there. But tonight Saltwhistle is a town again.'],
          ['brine', 'My office is open to you. The board inside lists what the town needs, and the town pays well for it.'],
          ['brine', 'And take this. My father\'s pocket compass. Out there you will lose sight of the light sooner than you think, and a captain should always know which way is home.'],
        ],
      },
    ],
    reward: { money: 60, open: ['office'], stage: 1, flag: 'compass' }, got: 'Pocket compass',
    banner: ['CHAPTER ONE COMPLETE', 'Empty Nets', 'Saltwhistle is a town again.'],
  },

  // ---- Chapter 2: A Boat Worth the Name ---------------------------------------------------------------
  {
    id: 'q8', ch: 2, title: 'Ribs on the Slip', giver: 'meg',
    offer: [
      ['meg', 'You lit the quay. Good. Now I can see how little I have got.'],
      ['meg', 'That hull on my slip has been ribs and wishes since the Howl. The storm took every stick of seasoned timber in town.'],
      ['meg', 'Except one load. The Merrow, Haskell\'s timber barge, was coming in with a full deck of oak the night the Howl hit. She never made the harbour.'],
      ['meg', 'Amos saw her lights go out just north of the lighthouse, and this morning there is a mast sticking up out of North Bar. If she grounded, her load is still lashed to her deck.'],
      ['meg', 'Row up slow alongside the bar and bring back what you can. That will do for the planking.'],
    ],
    steps: [
      { type: 'spot', place: 'northBar', label: 'Load the logs', flag: 'logsNorth', text: 'Load the Merrow\'s logs from the wreck on North Bar', then: { card: 'The Merrow lies on her side in the sand with her back broken. You cut her deck lashings and roll the oak aboard one log at a time. The boat sits low all the way home.' } },
      {
        type: 'talk', npc: 'meg', text: 'Bring the logs to Meg at the shipyard',
        lines: [
          ['meg', 'Look at the grain on that. Haskell\'s oak. Poor old Merrow. At least her last load builds a boat.'],
          ['meg', 'Leave them with me. I will have them sawn and steamed by the time you are back with your next catch.'],
        ],
        then: { card: 'The shipyard rings with sawing and hammering into the evening.', hours: 2 },
        lines2: [
          ['meg', 'Come and see. Strakes on both sides, right up to the turn of the bilge. She looks like a boat.'],
          ['meg', 'Shipyard is properly open again. If your dinghy takes a knock, I will patch her.'],
        ],
      },
    ],
    reward: { money: 40, hull: 0.75 },
  },
  {
    id: 'q9', ch: 2, title: 'Puffin\'s Wings', giver: 'meg',
    offer: [
      ['meg', 'More logs for the topsides and the thwarts. When the Merrow struck, half her deck load broke loose, and the tide took it north-east onto Gannet Bar. The gannets have been sitting on it ever since. And then the bit nobody likes: fittings.'],
      ['meg', 'Bronze for the rudder, a proper tiller, rope, paint. Three hundred coins, and not a copper of it goes in my pocket.'],
      ['meg', 'Do that, and she is yours. A Puffin Skiff, built right here in Saltwhistle. First new boat off this slip in a year.'],
    ],
    steps: [
      { type: 'spot', place: 'gannetBar', label: 'Load the logs', flag: 'logsGannet', text: 'Load the rest of the Merrow\'s logs on Gannet Bar, out to the north-east', then: { card: 'Gannets scold you from every side while you lash the last of the Merrow\'s oak across the thwarts.' } },
      {
        type: 'pay', npc: 'meg', money: 300, text: 'Bring Meg 300 coins for the fittings',
        short: [['meg', 'The timber is here. The bronze is not. Three hundred coins, and the chandler in the next bay will not take fish.']],
        lines: [
          ['meg', 'That is the last of it. Go and get some sleep. By morning she will be wet.'],
        ],
        then: { card: 'Half the town turns out on the quay. Meg knocks out the chocks, and the Puffin Skiff runs down the slip into the harbour.', hours: 3 },
        lines2: [
          ['meg', 'Did you hear that splash? That is the best sound in the world.'],
          ['meg', 'She is tied up at the end of the long pier. A real hull, a hold twice the size, and room for a hand to help you.'],
          ['meg', 'Molly says sailors are asking for work at the Anchor. Go and see her before someone else hires them.'],
        ],
      },
    ],
    reward: { ship: 'skiff', hull: 0 }, got: 'Puffin Skiff',
    banner: ['A NEW BOAT', 'Puffin Skiff', 'Launched from Meg\'s slip. She is tied up at the end of the long pier.'],
  },
  {
    id: 'q10', ch: 2, title: 'Hands Wanted', giver: 'molly',
    offer: [
      ['molly', 'A skiff! The whole bar watched her go down the slip. Half of them cried. The other half were already crying.'],
      ['molly', 'Now, that one in the corner is Ned Barnacle. Fished out of this harbour thirty years before the Howl took his boat.'],
      ['molly', 'He will not take wages from a stranger, he says. But he will work for a share of the catch. I told him you were no stranger.'],
      ['molly', 'Take him out. He fishes off the rail while you lie still. Land ten fish between you, and the rest of the bar will see you are worth signing on with.'],
    ],
    start: { crew: { role: 'angler', name: 'Ned Barnacle' } },
    steps: [
      { type: 'catch', where: 'boat', crew: true, n: 10, text: 'Land 10 fish from the Puffin Skiff, you and Ned together' },
      {
        type: 'talk', npc: 'molly', text: 'Tell Molly how Ned got on',
        lines: [
          ['molly', 'Ned was in before you, telling everyone about the one that got away. It was bigger every time.'],
          ['molly', 'He is staying on. And you have done it now: three more of them asked me about you. Sailors, a cook, a lad who swears he can mend an engine.'],
          ['molly', 'Come to the Anchor when you want a hand. I will vouch for you.'],
        ],
      },
    ],
    reward: { money: 80 },
    after: [['molly', 'Pip was in here earlier, looking for you. Something about bottles. That child has never once told me a whole story.']],
  },
  {
    id: 'q11', ch: 2, side: true, title: 'Pip\'s Bottles', giver: 'pip',
    offer: [
      ['pip', 'You have a REAL boat now. Everybody says so.'],
      ['pip', 'Look. I found this on the beach. A bottle with a letter in it. It says "PART ONE" and then a drawing of half an island.'],
      ['pip', 'There must be more parts. Grandad says fish swallow anything shiny, even bottles. You catch fish a lot. Will you find them? Please? Three, I think. Maybe three.'],
    ],
    steps: [
      { type: 'catch', where: 'boat', n: 15, every: 5, got: 'A bottle in a fish', icon: 'star', text: 'Catch 15 fish from the boat: Pip thinks some of them swallowed bottles' },
      {
        type: 'talk', npc: 'pip', text: 'Bring the bottles to Pip on the green',
        lines: [
          ['pip', 'Part two! Part three! And this one is part four, which nobody even knew about!'],
          ['pip', 'Put them together and it is an island with a big X. That is Bottle Isle, out past the harbour where the water goes light. Everyone knows X means treasure.'],
          ['pip', 'I am not allowed in boats past the pier. You go. I will stay here and be in charge.'],
        ],
      },
      {
        type: 'spot', place: 'bottleIsle', label: 'Dig where the X is', flag: 'chest', text: 'Sail to Bottle Isle, go ashore, and dig where the X is',
        then: { card: 'You pace out twelve steps from the leaning palm and dig where the X marks the sand. The spade hits wood.' },
        lines: [['you', 'A sea chest, sealed with tar. Inside, wrapped in oilcloth: a painted cork float on a brass swivel, and a note. "For whoever needs the luck more than I did."']],
      },
      {
        type: 'talk', npc: 'pip', text: 'Show Pip what was in the chest',
        lines: [
          ['pip', 'A REAL treasure. I knew it. I knew it the whole time.'],
          ['pip', 'It is a bobber. A lucky one, you can tell from the paint. You should keep it. Fish like lucky things.'],
          ['pip', 'I am keeping the letters. They are mine. I am going to read them every night.'],
        ],
      },
    ],
    reward: { money: 60, relic: 'bobber' }, got: 'Relic: Lucky Bobber',
  },
  {
    id: 'q12', ch: 2, title: 'Mind the Rocks', giver: 'amos',
    offer: [
      ['amos', 'Boats are coming back. Good. Boats are also going to find the Teeth in the dark. Not good.'],
      ['amos', 'The Teeth are a nest of rocks off the west side, past the shallows. The old marker buoys went in the Howl.'],
      ['amos', 'I have four new ones in the shed. Take them out and lay one on each side of the Teeth. Slow and close, and E to drop it over.'],
    ],
    steps: [
      { type: 'buoys', text: 'Lay 4 marker buoys round the Teeth, west of the harbour' },
      {
        type: 'talk', npc: 'amos', text: 'Tell Amos the buoys are out',
        lines: [
          ['amos', 'I saw them from the gallery last night. Four little lights round the Teeth, steady as you like.'],
          ['amos', 'You have a knack for lights. Here. How to rig a proper masthead lamp and a searchlight, written down by somebody who learned it the wet way.'],
          ['amos', 'Meg can fit them. Night fishing is a different sea, once you can see it.'],
          ['amos', 'One more thing. My old harbour chart. The Teeth are on it now, and the bars, and there is room for whatever you find out there. Press M to look at it.'],
        ],
      },
    ],
    reward: { money: 120, flag: 'chart' }, got: 'Ship lights at the shipyard · Harbour chart',
  },
  {
    id: 'q13', ch: 2, side: true, title: 'The Seal Count', giver: 'pip',
    offer: [
      ['pip', 'I am doing a project. It is about seals. I need to count them, but I am not allowed in boats past the pier.'],
      ['pip', 'There are two sandbars where they lie in the sun: North Bar, straight out from the lighthouse, and Gannet Bar, far out to the north-east.'],
      ['pip', 'Here, have my animal journal. Sail close to the seals and write down what you see, then I can count them. Write down anything else you meet too!'],
    ],
    steps: [
      { type: 'observe', animal: 'seal', places: ['northBar', 'gannetBar'], text: 'Find the seals on North Bar and Gannet Bar (sail close to each bar)' },
      {
        type: 'talk', npc: 'pip', text: 'Tell Pip about the seals',
        lines: [
          ['pip', 'One, two, three... that one is the same seal, it has the funny whiskers. So that is... lots. Lots of seals.'],
          ['pip', 'My project is finished. You can keep the journal. There are empty pages for whales and things.'],
        ],
      },
    ],
    reward: { money: 50 }, got: 'Animal journal',
  },
  {
    id: 'q14', ch: 2, title: 'Feast of Small Things', giver: 'molly',
    offer: [
      ['molly', 'I have been thinking. Saltwhistle has not had a proper feast since before the Howl.'],
      ['molly', 'Not a big one. Small things. A bit of everything the sea gives us, so everyone can see it is giving again.'],
      ['molly', 'Bring me eight different kinds of fish. One of each is plenty. I will do the rest.'],
    ],
    steps: [
      {
        type: 'deliver', npc: 'molly', kinds: 8, n: 8, text: 'Bring Molly 8 different species of fish',
        short: [['molly', 'Lovely, but it is the same old faces. Eight different kinds, love. Variety is the whole point.']],
        lines: [['molly', 'Look at that. Eight kinds, and not a turnip among them. Tables out on the quay, everyone!']],
        then: { card: 'Lanterns, long tables and the whole town on the quay. Somebody finds a fiddle. Meg dances with Tobias, who complains about it the entire time.', hour: 20 },
        lines2: [
          ['molly', 'Do you see them all? Half these faces I have not seen since the storm. They came back for this.'],
          ['brine', 'Saltwhistle is a working harbour again. I will not make a speech. Molly has threatened me.'],
          ['meg', 'And I have already laid the keel for the next one on the slip. Do not tell anyone. It is a surprise.'],
        ],
      },
    ],
    reward: { money: 150, stage: 2 },
    banner: ['CHAPTER TWO COMPLETE', 'A Boat Worth the Name', 'Saltwhistle is a working harbour again.'],
  },
  // ---- Chapter 3: Across the Reef ----------------------------------------------------------------
  {
    id: 'q15', ch: 3, title: 'Where the Shoals Went', giver: 'brine',
    offer: [
      ['brine', 'Saltwhistle eats again. But I keep a ledger, and the ledger says the shoals did not come back. They moved.'],
      ['brine', 'Tobias swears he saw birds working the water past Gull Shallows, out where the sea goes green over the reef. Coral Gardens, the charts call it.'],
      ['brine', 'Our charts of it are forty years old and mostly sea serpents in the margins. Take soundings at three places out there. I have marked them on your map. Just sail over each mark.'],
    ],
    steps: [
      { type: 'survey', points: ['reefNorth', 'reefEast', 'reefSouth'], text: 'Take soundings at 3 marks in Coral Gardens (sail over each)' },
      {
        type: 'spot', place: 'coralQuay', npc: 'marlow', label: 'Come in alongside the quay', flag: 'coralQuay', text: 'There is smoke on an island in the reef. Sail over and look',
        then: { card: 'A little stone quay, a row of painted houses and a smell of lemons. Somebody on the quay is waving a hat at you.' },
        lines: [
          ['marlow', 'A boat! A real one, with a person in it! Come in, come in. Mind the third pile, it wobbles.'],
          ['marlow', 'Marlow Quince. I keep the store here on Coral Quay, which is all of Coral Quay that is not lemon trees.'],
          ['you', 'The mayor of Saltwhistle sent me to chart the reef.'],
          ['marlow', 'Saltwhistle! We thought the Howl had finished you off. Nobody has come out from your side since.'],
        ],
      },
    ],
    reward: { money: 150 }, got: 'Coral Quay on your map',
  },
  {
    id: 'q16', ch: 3, title: 'Strangers with Lemons', giver: 'marlow',
    offer: [
      ['marlow', 'Here is my trouble. Lemons, I have. Fish, I have not. Since the Howl the reef fish keep deep, and the boats out here went to the bottom.'],
      ['marlow', 'Bring me ten fish, any kind, and I will make it worth your while. Better: I will make you a trader.'],
    ],
    steps: [
      {
        type: 'deliver', npc: 'marlow', n: 10, text: 'Bring 10 fish to Marlow at Coral Quay',
        short: [['marlow', 'That is a start, not a supper. Ten, friend. I have a great many cousins.']],
        lines: [
          ['marlow', 'Ten! Fish soup, fish pie, fish with lemon, lemon with fish. My cousins will weep.'],
          ['marlow', 'Now. You have a hold. A hold carries fish one way and timber the other. I have more timber than walls, and stone from the old fort that nobody wants.'],
          ['marlow', 'Six lengths of timber, on the house, to start you off. After that I sell by the load at a fair price. Ask anyone. There is nobody to ask, but ask.'],
        ],
      },
    ],
    reward: { money: 100, cargo: { timber: 6 } }, got: '6 timber, and trade at Coral Quay',
    after: [['marlow', 'Your shipwright will want more than six, if she is any good. I have more. I always have more.']],
  },
  {
    id: 'q17', ch: 3, title: 'Timber for Meg', giver: 'meg',
    offer: [
      ['meg', 'Word on the quay is you found a man on the reef with more timber than sense. Tell me it is true.'],
      ['meg', 'The Puffin was a patch-up job. The next one is a real boat: a cutter, with a wheelhouse and a mast. She needs twelve good lengths of timber before I can lay her keel.'],
      ['meg', 'Bring me twelve. It rides in your hold like anything else, so leave room for it.'],
    ],
    steps: [
      {
        type: 'cargo', npc: 'meg', item: 'timber', n: 12, text: 'Carry 12 timber home to Meg at the shipyard',
        short: [['meg', 'No timber, no cutter. Marlow sells it by the load out at Coral Quay.']],
        part: [['meg', 'Every stick helps. Stack it there. I still need more, mind. A cutter is a big girl.']],
        lines: [
          ['meg', 'Smell that. Pine pitch and salt. That is a keel, that is.'],
          ['meg', 'Give me a few days and she will be the Saltwind Cutter. Fast, dry, and kind in a chop. You pay for the rest of her, mind. Nails are not free and neither am I.'],
        ],
      },
    ],
    reward: { money: 150, hull: 1 }, got: 'The Saltwind Cutter can be built',
  },
  {
    id: 'q18', ch: 3, title: 'Net Gains', giver: 'otis',
    offer: [
      ['otis', 'Rods are for people with time. Nets are for people with a town to feed.'],
      ['otis', 'I had a loft full of nets before the Howl. What is left is one old hand trawl with more holes than net. I have patched it. Mostly.'],
      ['otis', 'Take it out and bring me back thirty fish from the net. Sprats count. Crabs count. If it holds, every boat Meg builds you will leave her slip with a proper net aboard.'],
    ],
    start: { net: 1 },
    steps: [
      { type: 'netn', n: 30, text: 'Land 30 fish with the net (N lets it out behind the boat)' },
      {
        type: 'talk', npc: 'otis', text: 'Tell Otis the net held',
        lines: [
          ['otis', 'Thirty fish and the net came back in one piece. Three pieces, but they were all attached.'],
          ['otis', 'Right. The loft is open again. Every boat you get from Meg carries a net to match her size, and I will rig it myself. I am a man of my word.'],
        ],
      },
    ],
    reward: { money: 120 }, got: 'Every boat now carries her own net',
  },
  {
    id: 'q19', ch: 3, title: 'The Flamingo Problem', giver: 'wren',
    offer: [
      ['wren', 'You there, with the boat. Do you keep a journal? Of course you do, I can see it in your pocket. Splendid.'],
      ['wren', 'Dr. Edith Wren, naturalist. I came out to study the reef, and the Howl left me stranded with a man who talks to lemons.'],
      ['wren', 'My problem is flamingos. They should not be here. Neither should half the things I have seen this year. Everything is moving outward, as if something pushed it.'],
      ['wren', 'Find me a flamingo, a green turtle and a dolphin, out here in the warm water. Then I can start to work out what is doing the pushing.'],
    ],
    steps: [
      { type: 'observe', animals: ['flamingo', 'turtle', 'dolphin'], text: 'Find a flamingo, a turtle and a dolphin (sail close; keep up with the dolphins)' },
      {
        type: 'talk', npc: 'wren', text: 'Tell Dr. Wren what you found, at Coral Quay',
        lines: [
          ['wren', 'Oh, this is good. You describe a turtle with real feeling.'],
          ['wren', 'The turtles are feeding three days further out than my notes say they should. And the dolphins only ride boats that are heading home. They are nervous.'],
          ['wren', 'I need a proper desk and a proper library, and Marlow wants his spare room back. I am moving to Saltwhistle. Your mayor will not mind. Mayors never mind a doctor.'],
        ],
      },
    ],
    reward: { money: 150 }, got: 'Dr. Wren moves to Saltwhistle',
    after: [['wren', 'I will take the mail boat. You have a reef to look after.']],
  },
  {
    id: 'q20', ch: 3, title: 'Stuck Fast', giver: 'marlow',
    offer: [
      ['marlow', 'Before you go. Did you see the red flare last night, south of here? I saw it. I was eating, so I did not get up, but I saw it.'],
      ['marlow', 'There is a boat aground on the reef down there. If she is still on it at the next big swell she will break her back.'],
      ['marlow', 'Get a line on her and tow her in here. Slow and steady. A tow line is not a suggestion.'],
    ],
    steps: [
      { type: 'tow', place: 'reef', to: 'coralQuay', text: 'Find the boat aground on the reef south of Coral Quay', textTowed: 'Tow her in to Coral Quay. Slow and steady' },
      {
        type: 'talk', npc: 'dory', text: 'See how her skipper is, at Coral Quay',
        lines: [
          ['dory', 'Thank you. Thank you. I have been sitting on that reef two days telling myself jokes, and I have heard them all.'],
          ['dory', 'Dory Pike. I run supplies out to the reef islands. Something big went under my keel in the dark, and next thing I knew I was on the coral.'],
          ['dory', 'I am keeping a radio on from now on. If anybody else gets stuck out there, you will hear about it first.'],
        ],
      },
    ],
    reward: { money: 200 }, got: 'Dory Pike, safe in harbour',
  },
  {
    id: 'q21', ch: 3, side: true, title: 'The Pearl Diver\'s Debt', giver: 'marlow',
    offer: [
      ['marlow', 'A favour. Not for me. For an old friend who dived for pearls on this reef until her lungs said no.'],
      ['marlow', 'She owes me money. I owe her a fish. It is complicated. The fish is a Giant Moray, off the reef at night. She swears they bring luck to whoever lands one.'],
      ['marlow', 'Catch one and bring me the news. At night, mind. In the day they keep to their caves.'],
    ],
    steps: [
      { type: 'catch', n: 1, fish: 'giant_moray', where: 'boat', text: 'Catch a Giant Moray in Coral Gardens, at night' },
      {
        type: 'talk', npc: 'marlow', text: 'Tell Marlow about the moray',
        lines: [
          ['marlow', 'A moray! And all your fingers still on. She will be pleased. She will say "hm", which is how she is pleased.'],
          ['marlow', 'She sent this for you. A lure she cut from a pearl shell. She says it never brought her any luck, but then she was never patient.'],
        ],
      },
    ],
    reward: { money: 100, relic: 'pearl' }, got: 'Relic: Pearl Lure, and room to carry two',
  },
  {
    id: 'q22', ch: 3, title: 'Warehouse Row', giver: 'brine',
    offer: [
      ['brine', 'Look at this quay. Boats waiting to unload, crates on every bollard, and Nell sitting on a barrel of salt because there is nowhere else to put it.'],
      ['brine', 'We need a warehouse, a crane and a proper loading quay. Meg can build them. What she cannot do is make stone out of good intentions.'],
      ['brine', 'Twenty loads of stone from Marlow\'s old fort, and four hundred coins toward the crane. The town will match it.'],
    ],
    steps: [
      {
        type: 'cargo', npc: 'brine', item: 'stone', n: 20, text: 'Bring 20 stone from Coral Quay to Mayor Brine',
        short: [['brine', 'Stone, my dear. Marlow has a whole fort of it out at Coral Quay.']],
        part: [['brine', 'Every stone counts, and I am counting them personally. Bring the rest.']],
        lines: [['brine', 'Twenty! Meg, get your mallet. And your other mallet.']],
      },
      {
        type: 'pay', npc: 'brine', money: 400, text: 'Bring Mayor Brine 400 coins toward the crane',
        short: [['brine', 'The crane will not buy itself, more is the pity. Four hundred.']],
        lines: [['brine', 'Four hundred, and the town matches it. Now we build.']],
        then: { card: 'Three weeks of hammering and hauling, and Meg shouting at a crane until it does as it is told.' },
        lines2: [
          ['meg', 'There. A warehouse with a roof that does not leak, and a crane that lifts half a ton and only creaks a little.'],
          ['brine', 'Saltwhistle is a trading town. Timber in, fish out, boats from the reef. I may weep. I will not. I have a reputation.'],
        ],
      },
    ],
    reward: { money: 0, stage: 3 },
    banner: ['CHAPTER THREE COMPLETE', 'Across the Reef', 'Saltwhistle is a trading town.'],
  },
  // ---- Chapter 4: Deep Green ---------------------------------------------------------------------
  {
    id: 'q23', ch: 4, title: 'Something Took the Nets', giver: 'nell',
    offer: [
      ['nell', 'Three boats came in from the Kelp Deeps this week with half a net each. Not snagged. Bitten.'],
      ['nell', 'The skippers say it was the kelp. Kelp does not have teeth. I want to know what does.'],
      ['nell', 'Their nets are still out there, what is left of them, floating on their corks. Find three and have a look at them for me. Carefully.'],
    ],
    steps: [
      { type: 'survey', points: ['netA', 'netB', 'netC'], found: 'Torn net looked over', spawn: 'salmon_shark', text: 'Find 3 torn nets in the Kelp Deeps (sail over each)' },
      {
        type: 'talk', npc: 'nell', text: 'Tell Nell what took the nets',
        lines: [
          ['you', 'Bite marks. Big ones, in a half-moon. And something followed me out of the kelp.'],
          ['nell', 'A shark. In the kelp. They used to keep to the open blue.'],
          ['nell', 'First the fish go, then the things that eat the fish come in after us. Go and see Otis. If anyone has a cure for teeth, it is him.'],
        ],
      },
    ],
    reward: { money: 400 }, got: 'Something is hunting in the kelp',
  },
  {
    id: 'q24', ch: 4, title: 'Teeth', giver: 'otis',
    offer: [
      ['otis', 'A salmon shark, by Nell\'s account. Warm-blooded, quick, and it has decided our nets are a buffet.'],
      ['otis', 'I have a crossbow harpoon I swore I would never sell again. I am not selling it. I am lending it. It is on your bow.'],
      ['otis', 'Go back to the kelp and land that shark. H takes up the harpoon, the mouse aims, SPACE fires. Then haul, and ease off when the rope sings.'],
    ],
    start: { harpoon: 2 },
    steps: [
      { type: 'catch', n: 1, fish: 'salmon_shark', where: 'boat', text: 'Harpoon a Salmon Shark in the Kelp Deeps (H takes up the harpoon)' },
      {
        type: 'talk', npc: 'otis', text: 'Tell Otis the shark is landed',
        lines: [
          ['otis', 'Four hundred kilos of bad temper, and you still have both arms. That is the part that impresses me.'],
          ['otis', 'Keep the crossbow. Consider it paid for in stories. And every boat Meg builds you from now on gets a harpoon on her bow to match her size.'],
        ],
      },
    ],
    reward: { money: 500 }, got: 'Every boat now carries her own harpoon',
  },
  {
    id: 'q25', ch: 4, side: true, title: 'The Otter\'s Larder', giver: 'wren',
    offer: [
      ['wren', 'Otters! In the Kelp Deeps, floating on their backs, holding a stone they are very proud of. I have that on good authority. Mine.'],
      ['wren', 'Where there are otters there are urchins, where there are urchins there is kelp, and where there is kelp there are fish. It is a larder. I want to know if it is still stocked.'],
      ['wren', 'Find me an otter and a humpback whale out there. Then find the three great kelp forests, and I will put them on your chart for good.'],
    ],
    steps: [
      { type: 'observe', animals: ['otter', 'whale'], text: 'Find a sea otter and a humpback whale in the Kelp Deeps (sail close to them)' },
      { type: 'survey', points: ['kelpWest', 'kelpNorth', 'kelpEast'], found: 'Kelp forest found', text: 'Find the 3 great kelp forests in the Kelp Deeps (sail over each)' },
      {
        type: 'talk', npc: 'wren', text: 'Tell Dr. Wren about the otter, the whale and the forests',
        lines: [
          ['wren', 'Otters, whales, three forests and every one of them full of fish. The larder is stocked. Somebody simply moved the furniture.'],
          ['wren', 'I have inked the forests on your chart. Fish there and you will not go home light.'],
        ],
      },
    ],
    reward: { money: 350, flag: 'kelpMap' }, got: 'The kelp forests are marked on your chart (M)',
  },
  {
    id: 'q26', ch: 4, title: 'Iron Ribs', giver: 'meg',
    offer: [
      ['meg', 'The cutter is a good boat. The next one is a working boat: a trawler, steel-framed, with a winch that could lift a cow.'],
      ['meg', 'Steel-framed needs iron. Before the Howl it came from Ironholm, a smelter on a black rock at the edge of the open blue. Nobody has heard a word from there since.'],
      ['meg', 'Go out past the kelp to where the water turns dark. Chart the edge for me, find Ironholm, and if Hattie Flint is still alive, bring me fifteen loads of iron.'],
    ],
    steps: [
      { type: 'survey', points: ['edgeNorth', 'edgeWest'], found: 'Edge of the Open Blue charted', text: 'Chart the edge of the Open Blue at 2 marks (sail over each)' },
      {
        type: 'spot', place: 'ironholm', npc: 'hattie', label: 'Come in alongside the jetty', flag: 'ironholm', text: 'There is a smoking chimney on a black rock. Find Ironholm',
        then: { card: 'A black rock with a chimney on it, and the chimney is smoking. Somewhere a hammer is ringing, steady as a clock.' },
        lines: [
          ['hattie', 'Well. A boat. I had money on nobody ever coming back. Lost it to myself.'],
          ['hattie', 'Hattie Flint. I smelt iron here, and for a year I have smelted it for nobody.'],
          ['you', 'Meg Carver at Saltwhistle needs iron for a trawler.'],
          ['hattie', 'Meg! Still building boats out of hope and string? Tell her the forge never went out. I sell by the load, like anyone honest.'],
        ],
      },
      {
        type: 'cargo', npc: 'meg', item: 'iron', n: 15, text: 'Carry 15 iron home to Meg at the shipyard',
        short: [['meg', 'No iron, no frames. Hattie sells it by the load out on Ironholm.']],
        part: [['meg', 'Good iron. Heavy as sin. Bring the rest when you have it.']],
        lines: [
          ['meg', 'Fifteen. I can feel the frames already.'],
          ['meg', 'She will be the Marigold Trawler. Wide in the beam, slow to anger, and a hold you could lose a cow in. Bring the money and she is yours.'],
        ],
      },
    ],
    reward: { money: 700, hull: 1 }, got: 'The Marigold Trawler can be built',
  },
  {
    id: 'q27', ch: 4, title: 'Salt Run', giver: 'molly',
    offer: [
      ['molly', 'Hattie Flint, alive! I thought the Howl had taken her. She has been living on limpets for a year, you say?'],
      ['molly', 'I salted twenty barrels of fish this autumn, back when we had too much for once. That woman needs them more than my cellar does.'],
      ['molly', 'I have had them rolled down and stowed in your hold. Take them out to Ironholm. She will pay in iron or in gossip, and I will take either.'],
    ],
    start: { cargo: { saltfish: 20 } },
    steps: [
      {
        type: 'cargo', npc: 'hattie', item: 'saltfish', n: 20, text: 'Carry 20 barrels of salt fish to Hattie on Ironholm',
        short: [['hattie', 'Salt fish? From Molly? Then where is it? Go back and fetch it.']],
        part: [['hattie', 'Keep them coming. I have a smelter to feed, and the smelter is me.']],
        lines: [
          ['hattie', 'Molly\'s salt fish. I could weep, and I never weep. It rusts the tools.'],
          ['hattie', 'Here is the bargain. You bring me timber and stone from that lemon fellow on the reef, and I pay better than he charges. I sell you iron and oil. Boats going back and forth, like the old days.'],
          ['hattie', 'I have chalked the prices up on a board, so nobody can say I cheated them. Nobody would. But they could.'],
        ],
      },
    ],
    reward: { money: 600, flag: 'ironRoute' }, got: 'A trade route: Hattie buys timber and stone, and keeps a price board',
  },
  {
    id: 'q28', ch: 4, side: true, title: 'The One That Sings', giver: 'tobias',
    offer: [
      ['tobias', 'When I was a boy there was a fish in the kelp that sang. At dusk, when the light goes copper. My father heard it. I heard it, once.'],
      ['tobias', 'Everybody laughed at me. Then they stopped laughing, because nobody could catch one to prove me wrong.'],
      ['tobias', 'Go out to the kelp at dusk and land me a Singing Ling. I am too old to sail out there, and too proud to die not knowing.'],
    ],
    steps: [
      { type: 'catch', n: 1, fish: 'singing_ling', where: 'boat', text: 'Catch a Singing Ling in the Kelp Deeps, at dusk' },
      {
        type: 'talk', npc: 'tobias', text: 'Tell Old Tobias about the Singing Ling',
        lines: [
          ['tobias', 'It hummed? On the hook? I knew it. Sixty years I knew it.'],
          ['tobias', 'Take my whistle. I played it to the fish every morning and they never once came. Maybe it works better on boats.'],
        ],
      },
    ],
    reward: { money: 300, relic: 'whistle' }, got: 'Relic: Tobias\'s Whistle',
  },
  {
    id: 'q29', ch: 4, title: 'Harbour Lights', giver: 'amos',
    offer: [
      ['amos', 'My light reaches the edge of the kelp and no further. Past that, a boat coming home from Ironholm is feeling its way in the dark.'],
      ['amos', 'There was an outer light once, on Marrow Rock, halfway out. The Howl threw the lantern into the sea. The tower still stands.'],
      ['amos', 'Twenty loads of stone to make good the top, five of iron for a new lantern, and four barrels of oil to light it. Bring them here, and we will put her back together.'],
    ],
    steps: [
      {
        type: 'cargo', npc: 'amos', item: 'stone', n: 20, text: 'Bring Amos 20 stone for the tower',
        short: [['amos', 'Stone first. Marlow has a whole fort of it out at Coral Quay.']],
        part: [['amos', 'Stack it by the steps. More, when you have it.']],
        lines: [['amos', 'That is the tower seen to. Now the lantern.']],
      },
      {
        type: 'cargo', npc: 'amos', item: 'iron', n: 5, text: 'Bring Amos 5 iron for the lantern',
        short: [['amos', 'Iron for the lantern. Hattie on Ironholm, if she still has a fire going.']],
        part: [['amos', 'Good. A little more.']],
        lines: [['amos', 'Hattie\'s iron. It rings when you knock it. That is how you know.']],
      },
      {
        type: 'cargo', npc: 'amos', item: 'oil', n: 4, text: 'Bring Amos 4 barrels of lamp oil',
        short: [['amos', 'Oil, four barrels. Hattie sells that too.']],
        part: [['amos', 'Every barrel is a night of light. Bring the rest.']],
        lines: [['amos', 'That is everything.']],
        then: { card: 'Two days of Meg shouting up the tower and Amos shouting down it. The new lantern goes up on a rope, very slowly.' },
        lines2: [['amos', 'She is all up there but the light. I would like you to strike it. My knees and ladders fell out years ago.']],
      },
      {
        type: 'spot', place: 'outerLight', label: 'Light the Outer Light', flag: 'outerLight', text: 'Sail out to Marrow Rock and light the Outer Light',
        then: { card: 'You climb the tower, trim the wick and strike a match. The lantern catches, and the lens throws it out across the kelp.' },
        lines: [['you', 'There. Now they can find their way home.']],
      },
    ],
    reward: { money: 800 },
    banner: ['CHAPTER FOUR COMPLETE', 'Deep Green', 'A light at the edge of the blue.'],
  },
  // ---- Chapter 5: Blue Water ---------------------------------------------------------------------
  {
    id: 'q30', ch: 5, title: 'The Long Line', giver: 'meg',
    offer: [
      ['meg', 'The trawler works. But the fish that pay are out in the open blue, and you do not catch those with a net. You catch them on a line a mile long.'],
      ['meg', 'A longliner needs a steam winch to haul that line, and a steam winch needs Hattie. Tell her it is for me. She will grumble, and then she will build it.'],
      ['meg', 'It is not cheap. Take two thousand with you.'],
    ],
    steps: [
      {
        type: 'pay', npc: 'hattie', money: 2000, give: { winch: 1 }, text: 'Have Hattie build a steam winch on Ironholm (2,000 coins)',
        short: [['hattie', 'A steam winch, for Meg? Two thousand, and not a penny of it in fish.']],
        lines: [
          ['hattie', 'Two thousand. Come back in a month. No, I lie. I built one last winter, out of boredom. Here.'],
          ['hattie', 'It takes up half your deck. Mind your toes, and do not let Meg paint it yellow.'],
        ],
      },
      {
        type: 'cargo', npc: 'meg', item: 'winch', n: 1, text: 'Carry the steam winch home to Meg',
        short: [['meg', 'No winch? Hattie on Ironholm, two thousand coins and a strong back.']],
        lines: [
          ['meg', 'Look at her. Brass, iron and bad temper. She will haul a mile of line, or a wreck off the bottom.'],
          ['meg', 'The Ironbelly Longliner is yours to buy. And I have rigged a little winch on your own boat too, while you were not looking. You can lift things off the seabed now.'],
        ],
      },
    ],
    reward: { money: 900, hull: 1, flag: 'winch' }, got: 'The Ironbelly Longliner can be built, and your boat has a winch',
  },
  {
    id: 'q31', ch: 5, side: true, title: 'The Trophy Wall', giver: 'molly',
    offer: [
      ['molly', 'Every proper tavern has a wall of fish that nobody can prove were caught. Mine has a hook, a nail and a bare patch.'],
      ['molly', 'Bring me five different rare fish, the ones people argue about, and I will mount them over the bar.'],
    ],
    steps: [
      {
        type: 'deliver', npc: 'molly', n: 5, kinds: true, minRarity: 2, trophy: true, text: 'Bring Molly 5 different rare fish (Rare or better) for the trophy wall',
        short: [['molly', 'Rare ones, love. Blue on the scale or better, and five different kinds.']],
        lines: [
          ['molly', 'Look at that. Five fish, five arguments. The wall is finished, and so is the bare patch.'],
          ['molly', 'You have earned a bigger sea chest, too. I had a spare one. Do not ask where from.'],
        ],
      },
    ],
    reward: { money: 500 }, got: 'Your fish on the wall of the Rusty Anchor, and room to carry a third relic',
  },
  {
    id: 'q32', ch: 5, title: 'Mayday in the Reach', giver: 'amos',
    offer: [
      ['amos', 'The radio has been crackling all night. A cargo ship went down in Storm Reach, out past Ironholm. Her crew got away in two lifeboats.'],
      ['amos', 'Storm Reach does not let go of anything easily. The boats are drifting somewhere out there in the rain.'],
      ['amos', 'Find them and tow them in to the nearest harbour, one at a time. Hurry, but do not drown doing it.'],
    ],
    steps: [
      { type: 'lifeboats', boats: ['lifeA', 'lifeB'], text: 'Find the 2 lifeboats adrift in Storm Reach and tow them in', textTowed: 'Tow the lifeboat in to the nearest harbour, slow and steady' },
      {
        type: 'talk', npc: 'amos', text: 'Tell Amos the lifeboat crews are safe',
        lines: [
          ['amos', 'Eleven sailors, wet through and every one of them alive. I heard it on the radio and I sat down on the floor.'],
          ['amos', 'One of them came in on the mail boat this morning to find you. Ruth Gale, navigator. She says she owes you her life and would rather pay it off at sea.'],
        ],
      },
    ],
    reward: { money: 1200, crew: { role: 'navigator', name: 'Ruth Gale' } }, got: 'Ruth Gale, navigator, joins your crew',
  },
  {
    id: 'q33', ch: 5, side: true, title: 'Thunderfish', giver: 'amos',
    offer: [
      ['amos', 'When I was young we had a saying: when the sky cracks, the sailfish bite. Nobody believed it. Everybody tried it.'],
      ['amos', 'The Boltnose Sailfish. It only rises in a thunderstorm, out in Storm Reach. Catch one and you will never fear the weather again. Or you will fear it properly, which is better.'],
    ],
    steps: [
      { type: 'catch', n: 1, fish: 'boltnose_sailfish', where: 'boat', text: 'Catch a Boltnose Sailfish in Storm Reach, in a thunderstorm' },
      {
        type: 'talk', npc: 'amos', text: 'Tell Amos about the Boltnose Sailfish',
        lines: [
          ['amos', 'A storm-fish. My father would have bought you a drink. I will give you this instead.'],
          ['amos', 'A storm glass. When the crystals cloud over, the sea is about to turn. Keep it by the wheel.'],
        ],
      },
    ],
    reward: { money: 700, relic: 'stormglass' }, got: 'Relic: Stormglass',
  },
  {
    id: 'q34', ch: 5, title: 'The Big Shadow', giver: 'wren',
    offer: [
      ['wren', 'Sailors coming in from the open blue all say the same thing. A shadow under the boat, longer than the boat, that never comes up.'],
      ['wren', 'I need two sightings of it, and you must keep up with it each time. Not one shadow seen twice: two times it passed.'],
      ['wren', 'Go out past the kelp into the open blue, in fair weather. When the water goes dark under you, keep alongside it.'],
    ],
    steps: [
      { type: 'observe', animal: 'shadow', n: 2, text: 'Follow the big shadow twice in the open blue (keep alongside it)' },
      {
        type: 'talk', npc: 'wren', text: 'Tell Dr. Wren about the shadow',
        lines: [
          ['wren', 'Two sightings. The same shape, the same length, a long way apart.'],
          ['wren', 'It is not a whale. It is not anything in my books. And each time, it was heading for land.'],
          ['wren', 'Whatever the Howl was, I no longer think it was weather.'],
        ],
      },
    ],
    reward: { money: 1000 }, got: 'Something is moving out there',
  },
  {
    id: 'q35', ch: 5, title: 'Wreck of the Marigold', giver: 'brine',
    offer: [
      ['brine', 'The Marigold was this town\'s ship. The biggest trawler on the coast. The night of the Howl she went out to bring the boats in, and never came back.'],
      ['brine', 'Meg\'s trawler carries her name. I would like the old one to come home too, in pieces if that is all there is.'],
      ['brine', 'There are wrecks out in the open blue. Use that winch of yours. Find her bell, and her captain\'s log.'],
    ],
    steps: [
      {
        type: 'wrecks', wrecks: ['wreckA', 'wreckB', 'wreckC'], text: 'Winch up the 3 wrecks in the Open Blue (stop over each, E)',
        cards: {
          wreckA: 'The winch groans and a cage of rotten ribs breaks the surface. Not the Marigold: a little herring drifter, and a crate of rusted tins.',
          wreckB: 'Chain, then weed, then a bronze bell with MARIGOLD cut round its lip. The winch nearly stalls on it.',
          wreckC: 'A wheelhouse, torn clean off its hull. In the chart drawer, wrapped in oilcloth, a logbook that is still dry inside.',
        },
      },
      {
        type: 'talk', npc: 'brine', text: 'Bring the bell and the logbook to Mayor Brine',
        lines: [
          ['brine', 'Her bell. I would know that note anywhere.'],
          ['brine', 'The last entry in the log. "Water boiling under us. No wind. Something answered the horn." Then nothing.'],
          ['brine', 'Something answered the horn. Amos told me the same, and I told him he had been at the lamp oil.'],
          ['brine', 'The bell goes back up on the harbour office, where it belongs. If anything answers it again, we will hear.'],
        ],
      },
    ],
    reward: { money: 1500, flag: 'bell' }, got: 'The Marigold\'s bell is home. The Howl was not only weather',
  },
  {
    id: 'q36', ch: 5, title: 'A Proper Port', giver: 'brine',
    offer: [
      ['brine', 'Boats from the reef, iron from Ironholm, sailors from the Reach sleeping three to a bed. We are not a fishing village any more. We are a port.'],
      ['brine', 'A proper port needs a dry dock, so Meg can build ships too big for the slip. Thirty stone, twenty iron, thirty timber and five thousand coins. The town will match it.'],
    ],
    steps: [
      {
        type: 'cargo', npc: 'brine', item: 'stone', n: 30, text: 'Bring Mayor Brine 30 stone for the dry dock',
        short: [['brine', 'Stone first. Marlow still has most of a fort.']],
        part: [['brine', 'Every stone counts. Bring the rest.']],
        lines: [['brine', 'That is the walls. Now iron for the gates.']],
      },
      {
        type: 'cargo', npc: 'brine', item: 'iron', n: 20, text: 'Bring Mayor Brine 20 iron for the dock gates',
        short: [['brine', 'Iron for the gates. Hattie on Ironholm.']],
        part: [['brine', 'Heavy stuff. More, please.']],
        lines: [['brine', 'Gates. Now timber for the blocks and the shed.']],
      },
      {
        type: 'cargo', npc: 'brine', item: 'timber', n: 30, text: 'Bring Mayor Brine 30 timber for the blocks and the shed',
        short: [['brine', 'Timber, from Coral Quay.']],
        part: [['brine', 'Stack it by the office. More.']],
        lines: [['brine', 'That is every stick we need.']],
      },
      {
        type: 'pay', npc: 'brine', money: 5000, text: 'Bring Mayor Brine 5,000 coins toward the dry dock',
        short: [['brine', 'Five thousand, and the town matches it. I have checked the ledger twice.']],
        lines: [['brine', 'Five thousand. Meg! Wake up. You have a dock to build.']],
        then: { card: 'A month of noise. Coffer dams, pumps, cranes, and Meg asleep on a pile of drawings.' },
        lines2: [
          ['meg', 'There. A dry dock. I can build anything now, up to and including the Tempest Seiner. She is already on the blocks.'],
          ['brine', 'Saltwhistle, a port. Somebody write that down.'],
        ],
      },
    ],
    reward: { money: 0, stage: 4 }, got: 'A dry dock, and the Tempest Seiner can be built',
    banner: ['CHAPTER FIVE COMPLETE', 'Blue Water', 'Saltwhistle is a proper port.'],
  },  // ---- Chapter 6: Cold Truths ---------------------------------------------------------------------
  {
    id: 'q37', ch: 6, title: 'North by Rumour', giver: 'molly',
    offer: [
      ['molly', 'A whaler came in last night half frozen and talked until closing. Ice in the water up past Storm Reach, he says, and a light on a rock in the middle of it.'],
      ['molly', 'Before the Howl a man up there cut ice and sent it south. Frostfang Station. The whaler swears the light is still burning.'],
      ['molly', 'If somebody is alive up there, they have had a lonelier year than any of us. Go and look. Take a coat.'],
    ],
    steps: [
      { type: 'survey', points: ['frostA', 'frostB', 'frostC'], found: 'Ice charted', text: 'Chart the Frostfang Sea at 3 marks, out past Storm Reach (sail over each)' },
      {
        type: 'spot', place: 'frostfang', npc: 'silas', label: 'Come in alongside the ice quay', flag: 'frostfang', text: 'There is a radio mast on a rock in the ice. Find Frostfang Station',
        then: { card: 'A rock in the ice with a radio mast on it, and huts roped down against the wind. A lantern burns in one window.' },
        lines: [
          ['silas', 'Not there, the ice moves. There. Yes. Good. Who are you, and what is the date?'],
          ['you', 'Saltwhistle sent me. We thought nobody was left up here.'],
          ['silas', 'Silas Frost. Doctor, if anyone is counting, which nobody has been. I measure the cold. It has been very cold. I have it all written down.'],
          ['silas', 'The supply boat stopped coming the week of the storm. I have been eating my own experiments. You would not happen to have any fish?'],
        ],
      },
    ],
    reward: { money: 6000 }, got: 'Frostfang Station on your map, and trade with Dr. Frost',
  },
  {
    id: 'q38', ch: 6, title: 'Ice for the Market', giver: 'nell',
    offer: [
      ['nell', 'You found the ice man! Do you know what I could do with ice? Keep fish two days instead of one. Sell to the inland towns. Sleep in.'],
      ['nell', 'Dr. Frost cuts it by the block. Bring me thirty and I will dig a cold store under the market.'],
      ['nell', 'Mind, ice does not keep in warm water. The further south you come, the faster it goes. A cold hold helps, if you have one.'],
    ],
    steps: [
      {
        type: 'cargo', npc: 'nell', item: 'ice', n: 30, text: 'Bring Nell 30 blocks of ice from Frostfang Station before they melt',
        short: [['nell', 'Ice, love. From the doctor up north. And come straight home with it, it does not wait.']],
        part: [['nell', 'Into the cellar with it, quick, before it gets ideas. More when you have it.']],
        lines: [
          ['nell', 'Thirty! The cellar is a cold store now. It smells of the North Pole and old herring.'],
          ['nell', 'Fish that keeps sells better. I will pay you a little more for everything you bring me, from now on.'],
        ],
      },
    ],
    reward: { money: 8000, flag: 'coldstore' }, got: 'A cold store under the market: fish sell for 5% more, for good',
  },
  {
    id: 'q39', ch: 6, title: 'Breaking Trail', giver: 'silas',
    offer: [
      ['silas', 'My supply boat, the Ptarmigan, went into the pack ice south of here the night of the storm. She is still there. So, I hope, is Agnes.'],
      ['silas', 'Agnes Thorn, her skipper. She has stores, a stove and a stubborn streak. I see smoke from her stack on clear days.'],
      ['silas', 'Your hull would break on that ice like an egg on a step. But Hattie Flint once forged me frost steel: iron that does not turn brittle in the cold. Bring me a plate of it, and I will fit it to your bow.'],
    ],
    steps: [
      {
        type: 'pay', npc: 'hattie', money: 9000, give: { froststeel: 1 }, text: 'Have Hattie forge a frost steel bow plate on Ironholm (9,000 coins)',
        short: [['hattie', 'Frost steel, for Silas? Nine thousand, and I want to hear that he is eating properly.']],
        lines: [
          ['hattie', 'Frost steel. Iron with a temper, quenched in sea water off the ice. I kept the recipe, and nobody to make it for.'],
          ['hattie', 'There. A bow plate, shaped to your stem. Take it to Silas, and tell him he owes me a letter.'],
        ],
      },
      {
        type: 'cargo', npc: 'silas', item: 'froststeel', n: 1, flag: 'iceplate', text: 'Bring the frost steel plate to Dr. Frost at Frostfang Station',
        short: [['silas', 'The plate, from Hattie. Without it you will not get ten metres into that ice.']],
        lines: [
          ['silas', 'Frost steel. It even sounds cold.'],
          ['silas', 'There: fitted to your stem and bolted through. Thin pack ice will break in front of you now. Keep moving, keep straight, and leave the thick old ice alone.'],
        ],
      },
      { type: 'lifeboats', boats: ['ptarmigan'], text: 'Break a trail through the pack ice to the Ptarmigan, and pass her a line (keep moving into the ice)', textTowed: 'Tow the Ptarmigan out along your trail to the nearest harbour' },
      {
        type: 'talk', npc: 'silas', text: 'Tell Dr. Frost the Ptarmigan is safe',
        lines: [
          ['silas', 'Agnes! Thinner, angrier, and alive. She has already complained about my coffee.'],
          ['silas', 'You broke a trail a ship could follow. That gives me an idea. Before the storm I drew up an icebreaker for the Saltwhistle yard, and nobody ever built it.'],
          ['silas', 'I am sending the drawings south to Meg Carver with Agnes. A rounded bow, steel to the waterline, a hull that shoulders the ice aside. She will want a great deal of money for it. Shipwrights always do.'],
        ],
      },
    ],
    reward: { money: 12000, hull: 1 }, got: 'The Frostbreaker can be built',
  },
  {
    id: 'q40', ch: 6, side: true, title: 'Penguin Post', giver: 'pip',
    offer: [
      ['pip', 'Is it true there are penguins up in the ice? Real ones? With the little coats?'],
      ['pip', 'I wrote to them. Well. I wrote to the doctor who lives with them, and asked him to read it to them.'],
      ['pip', 'Can you take my letter? And find me a penguin, a polar bear and one of the white seals, and tell me all about them. Mum says I cannot go myself until I am nine.'],
    ],
    start: { cargo: { letter: 1 } },
    steps: [
      {
        type: 'cargo', npc: 'silas', item: 'letter', n: 1, text: 'Take Pip\'s letter to Dr. Frost at Frostfang Station',
        short: [['silas', 'A letter, for me? Nobody has written to me in years. Where is it, then?']],
        lines: [
          ['silas', '"Dear Doctor, please tell the penguins I said hello, and ask them if they are cold. Yours, Pip, age eight and a half."'],
          ['silas', 'I will read it to them. They will not listen. They never do.'],
          ['silas', 'My assistant Juniper has been begging to go south and look at trees. She can write back for me. My handwriting frightens children.'],
        ],
      },
      { type: 'observe', animals: ['penguin', 'polarbear', 'harpseal'], for: 'Pip', text: 'Find a penguin, a polar bear and a harp seal on the ice floes (sail close to them)' },
      {
        type: 'talk', npc: 'pip', text: 'Tell Pip about the ice animals',
        lines: [
          ['pip', 'A penguin! And a bear! And a seal that is all white, like a pillow!'],
          ['pip', 'They are going on the wall by my bed. Mum will say no. I will do it anyway.'],
          ['pip', 'Oh, and a lady came in on the mail boat with a letter from the doctor. She says she is going to sail with you and look at fish. She has a lot of notebooks.'],
        ],
      },
    ],
    reward: { money: 4000, crew: { role: 'scientist', name: 'Juniper Vale' } }, got: 'Juniper Vale, naturalist, joins your crew',
  },
  {
    id: 'q41', ch: 6, title: 'Tusk and Lantern', giver: 'silas',
    offer: [
      ['silas', 'There is a lantern on the ice edge east of the station, so boats can find the way in. Three times this month something has smashed it.'],
      ['silas', 'I have seen it. A great pale thing with a tusk like a lance, longer than your boat. The whalers called it Old Rimetusk, and I called them liars.'],
      ['silas', 'It thinks the light is a rival. Deal with it, and we will light the lantern again. Take a harpoon. Take a bigger one than that.'],
    ],
    steps: [
      { type: 'catch', n: 1, fish: 'old_rimetusk', where: 'boat', text: 'Harpoon Old Rimetusk in the Frostfang Sea (H takes up the harpoon)' },
      {
        type: 'spot', place: 'iceLantern', label: 'Light the ice lantern', flag: 'iceLantern', text: 'Light the ice lantern on the ice edge east of the station',
        then: { card: 'You chip the frost off the glass, fill the reservoir and strike a light. The beam swings out across the ice, and nothing comes to smash it.' },
        lines: [['you', 'There. Let them find their way in.']],
      },
      {
        type: 'talk', npc: 'silas', text: 'Tell Dr. Frost the lantern is lit',
        lines: [
          ['silas', 'I watched from the window. The light came on, and it stayed on. I may have cheered. Do not tell Agnes.'],
          ['silas', 'The whalers will come back now, and things with tusks will think twice. Here: the bounty the whaling company posted twenty years ago. Nobody else ever claimed it.'],
        ],
      },
    ],
    reward: { money: 15000, flag: 'tusk' }, got: 'The Frostfang Sea is a little safer',
  },
  {
    id: 'q42', ch: 6, side: true, title: 'The Aurora Catch', giver: 'silas',
    offer: [
      ['silas', 'On clear nights, when the lights are in the sky, a char comes up under the ice edge with the same lights in its skin. The Aurora Char. I have seen one. I have never held one.'],
      ['silas', 'Catch me one, on a clear night in the Frostfang Sea. I would like to measure it before I die. Then you may eat it. I am not a monster.'],
    ],
    steps: [
      { type: 'catch', n: 1, fish: 'aurora_char', where: 'boat', text: 'Catch an Aurora Char in the Frostfang Sea, on a clear night' },
      {
        type: 'talk', npc: 'silas', text: 'Bring the Aurora Char to Dr. Frost',
        lines: [
          ['silas', 'Look at it. The lights go right down to the tail. Heavier than it looks, if this scale is honest, which it is not.'],
          ['silas', 'It shed a scale on my bench. Take it. Sailors used to sew them into their coats for luck in the dark. I am a scientist, so I will only say that they did.'],
        ],
      },
    ],
    reward: { money: 6000, relic: 'aurora' }, got: 'Relic: Aurora Scale',
  },
  {
    id: 'q43', ch: 6, title: 'What the Ice Remembers', giver: 'silas',
    offer: [
      ['silas', 'I have taken ice cores for thirty years. A drill, a long tube and a lot of swearing. The ice keeps every year in a layer, like the rings of a tree.'],
      ['silas', 'Something in my cores does not make sense, and I need three more to be sure. Two in open water among the bergs, and one from the old pack ice to the south-west, where nothing has thawed for centuries.'],
      ['silas', 'That last one is thick ice. Too thick for a plate on your bow. You will need a real icebreaker for it. Hold the boat still over each mark while the drill goes down.'],
    ],
    steps: [
      {
        type: 'cores', cores: ['coreA', 'coreB', 'coreC'], text: 'Take ice cores at 3 marks in the Frostfang Sea (hold the boat still over each)',
        cards: {
          coreA: 'The drill goes down through blue ice and comes up with a core as long as your arm. Near the bottom, a thin grey band.',
          coreB: 'Another core, another grey band, and below it another, the same distance down.',
          coreC: 'The old pack ice gives up a core older than the town. Grey band after grey band, evenly spaced, all the way down.',
        },
      },
      {
        type: 'talk', npc: 'silas', text: 'Bring the ice cores to Dr. Frost',
        lines: [
          ['silas', 'Ash and silt, stirred up off the sea floor and frozen into the ice. Every grey band is a year the sea boiled.'],
          ['silas', 'Count the layers between them. A hundred years. Every time. A hundred years, near enough to the month.'],
          ['silas', 'Something down there sleeps for a century, wakes, and stirs the whole sea. The Howl was not a storm. It was a yawn.'],
          ['silas', 'And by the cores, it goes back to sleep after. Or it would have, before we all started sailing about over its head. Go home and tell your mayor. She will not like it.'],
        ],
      },
    ],
    reward: { money: 20000 }, got: 'It wakes every hundred years',
    banner: ['CHAPTER SIX COMPLETE', 'Cold Truths', 'Something wakes every hundred years.'],
  },
  // ---- Chapter 7: The Maw -------------------------------------------------------------------------
  {
    id: 'q44', ch: 7, title: 'Deep Lines', giver: 'meg',
    offer: [
      ['meg', 'Silas says something sleeps under the Abyssal Maw. If anyone is going out there, they want a ship that can see down.'],
      ['meg', 'I have drawn one. The Abyss Explorer: a floating laboratory with windows in her belly and lamps under her keel.'],
      ['meg', 'Windows that hold down there need pressure glass, and only Hattie can pour it. The lamps want glow weed from the Midnight Trench. It lights without fire, and it does not go out in water.'],
    ],
    steps: [
      {
        type: 'pay', npc: 'hattie', money: 30000, give: { glass: 4 }, text: 'Have Hattie pour pressure glass on Ironholm (30,000 coins)',
        short: [['hattie', 'Pressure glass. Thirty thousand, because sand is cheap and my patience is not.']],
        lines: [
          ['hattie', 'Four panes, thick as your hand. Drop one on your foot and you will know about it for a week.'],
          ['hattie', 'Tell Meg if she cracks one, I am not pouring another. I will. But tell her I said that.'],
        ],
      },
      { type: 'survey', points: ['weedA', 'weedB', 'weedC'], found: 'Glow weed hauled aboard', text: 'Haul up glow weed from 3 beds in the Midnight Trench (sail over each)' },
      {
        type: 'cargo', npc: 'meg', item: 'glass', n: 4, text: 'Bring the pressure glass and the glow weed home to Meg',
        short: [['meg', 'The glass, from Hattie. Four panes, and do not let her talk you into three.']],
        part: [['meg', 'That is not four. Count again, slowly.']],
        lines: [
          ['meg', 'Glass you could stand a horse on, and weed that glows in the bucket. Look at that.'],
          ['meg', 'The Abyss Explorer goes on the blocks tonight. Bring money. A very great deal of money.'],
        ],
      },
    ],
    reward: { money: 25000, hull: 1 }, got: 'The Abyss Explorer can be built',
  },
  {
    id: 'q45', ch: 7, title: 'The Last Lantern', giver: 'amos',
    offer: [
      ['amos', 'The radio picked something up last night, out over the Midnight Trench. A lightship\'s call sign. Nobody has heard it in twenty years.'],
      ['amos', 'The Last Lantern. They moored her over the trench so boats could see where the world ends and turn round. The story goes that her keeper never came ashore.'],
      ['amos', 'If she is still out there, she will be hungry and out of oil. She is far out west, over the Midnight Trench. Take fish, and take oil from Hattie.'],
    ],
    steps: [
      {
        type: 'spot', place: 'lightship', npc: 'keeper', label: 'Come alongside the Last Lantern', flag: 'lightship', text: 'Find the lightship over the Midnight Trench, far out west',
        lines: [
          ['keeper', 'A boat. A real one, with a person in it. Throw me a line, and mind my paint.'],
          ['you', 'Are you the keeper?'],
          ['keeper', 'I am what is left of her. They stopped sending relief the year the fish went. I stayed. Somebody has to keep the light.'],
          ['keeper', 'Things come up out of the trench at night to look at it. As long as it burns, they look and go back down. The oil is nearly gone, and so is the food.'],
        ],
      },
      {
        type: 'deliver', npc: 'keeper', n: 15, sea: true, text: 'Bring the Keeper 15 sea fish',
        short: [['keeper', 'Fifteen fish, if you can spare them. I have been eating things I will not describe.']],
        lines: [['keeper', 'Fish that are not grey. I had forgotten fish could be any colour but grey.']],
      },
      {
        type: 'cargo', npc: 'keeper', item: 'oil', n: 10, flag: 'lanternHaven', text: 'Bring the Keeper 10 barrels of lamp oil from Ironholm',
        short: [['keeper', 'Oil. Hattie on Ironholm, if she is still alive. Ten barrels keeps the light a season.']],
        part: [['keeper', 'More. The lantern drinks it like a sailor.']],
        lines: [
          ['keeper', 'Ten barrels. The light will not go out this winter.'],
          ['keeper', 'Come alongside whenever you like. I have a locker of hull patches and nobody to use them on. I will fix your boat out here, and you can tell me the news.'],
        ],
      },
    ],
    reward: { money: 40000 }, got: 'A safe harbour over the Midnight Trench: the Keeper patches hulls',
  },
  {
    id: 'q46', ch: 7, title: 'Lights in the Dark', giver: 'keeper',
    offer: [
      ['keeper', 'From here to the Maw it is black water. Things rise to any light that moves. But a light that stays put, they learn to leave alone.'],
      ['keeper', 'I have five lamp buoys in the hold that nobody ever came for. Lay them in a line toward the Maw, south-east of here. Stop at each mark, drop the buoy and light it.'],
      ['keeper', 'Things will come up to look while you work. Do not stop to argue with them.'],
    ],
    steps: [
      { type: 'lights', text: 'Light 5 lamp buoys in a line toward the Maw (stop at each, E)' },
      {
        type: 'talk', npc: 'keeper', text: 'Tell the Keeper the lane is lit',
        lines: [
          ['keeper', 'I can see them from the mast. Five little lights, all the way to the edge. I have not seen anything so pretty in twenty years.'],
          ['keeper', 'Keep to the lane and the deep things will mostly leave you be. Mostly. I am a keeper, not a liar.'],
        ],
      },
    ],
    reward: { money: 50000, flag: 'lane' }, got: 'A lit lane to the Maw, and fewer things rising in the dark',
  },
  {
    id: 'q47', ch: 7, side: true, title: 'Bones', giver: 'wren',
    offer: [
      ['wren', 'Sailors talk about bones in the Abyssal Maw. Ribs like ship timbers. A skull you could row through. A spine that runs for a mile.'],
      ['wren', 'I want a sample from each. And there is a fish down there the old charts draw with a thousand lights: the Thousand-Lantern Angler. It rises in the Midnight Trench at night.'],
      ['wren', 'If the bones are what I think they are, something that size has died down there before. Which means something that size has lived.'],
    ],
    steps: [
      {
        type: 'wrecks', wrecks: ['boneA', 'boneB', 'boneC'], label: 'Take a bone sample', got: 'Bone sample from', icon: 'flask', text: 'Take samples from 3 heaps of bones in the Abyssal Maw (stop at each, E)',
        cards: {
          boneA: 'The saw squeals on bone as hard as stone. Each rib is longer than your boat, and they curve up out of the water like a burned-out church.',
          boneB: 'You take a sample from the skull. Inside one eye socket, wedged in the bone, something round and black catches your lamp.',
          boneC: 'The spine runs off into the dark, vertebra after vertebra. The last one has been cracked clean through, as if by teeth.',
        },
      },
      { type: 'catch', n: 1, fish: 'thousand_lantern_angler', where: 'boat', text: 'Catch a Thousand-Lantern Angler in the Midnight Trench, at night' },
      {
        type: 'talk', npc: 'wren', text: 'Bring the bone samples and the angler to Dr. Wren',
        lines: [
          ['wren', 'The same animal. All three. Or three of the same kind, which is worse.'],
          ['wren', 'The spine was bitten through. Whatever did that is bigger still, and I would rather not meet it.'],
          ['wren', 'This was in your sample bag, stuck to the skull: a black pearl, warm to the touch. Keep it. I do not want it on my desk at night.'],
        ],
      },
    ],
    reward: { money: 30000, relic: 'abyssal' }, got: 'Relic: Abyssal Pearl',
  },
  {
    id: 'q48', ch: 7, title: 'Leviathan\'s Bane', giver: 'meg',
    offer: [
      ['meg', 'Silas says it wakes every hundred years. Brine has checked the old harbour books, and the hundred years are up.'],
      ['meg', 'If something is coming for this town, it should meet the biggest ship I have ever built. Black iron, frost steel and a keel like a cathedral. Leviathan\'s Bane.'],
      ['meg', 'Nobody could pay for her alone, so the town will chip in. Bring me the materials from every port we have, and Brine pays two fifths of the price.'],
    ],
    steps: [
      {
        type: 'cargo', npc: 'meg', item: 'timber', n: 40, text: 'Bring Meg 40 timber for the Bane\'s decks',
        short: [['meg', 'Timber first, from Coral Quay. Forty loads.']],
        part: [['meg', 'Stack it by the dry dock. More.']],
        lines: [['meg', 'Decks. Now stone for ballast.']],
      },
      {
        type: 'cargo', npc: 'meg', item: 'stone', n: 30, text: 'Bring Meg 30 stone for ballast',
        short: [['meg', 'Stone for ballast. Marlow still has some of that fort.']],
        part: [['meg', 'Heavier. She needs to sit deep.']],
        lines: [['meg', 'Ballast. Now iron for the frames.']],
      },
      {
        type: 'cargo', npc: 'meg', item: 'iron', n: 40, text: 'Bring Meg 40 iron for the frames',
        short: [['meg', 'Iron, from Hattie. Forty loads, and tell her it is for something that matters.']],
        part: [['meg', 'More iron. She is a big girl.']],
        lines: [['meg', 'Frames. Last of all, frost steel for her bow.']],
      },
      {
        type: 'cargo', npc: 'meg', item: 'froststeel', n: 10, text: 'Bring Meg 10 plates of frost steel for the bow',
        short: [['meg', 'Frost steel, ten plates. Hattie forges it now that she knows how.']],
        part: [['meg', 'Ten plates. A bow is no good with holes in it.']],
        lines: [['meg', 'That is everything. Every port on the chart is in her now.']],
        then: { card: 'The whole town turns out. Nell brings soup, Otis brings rivets, Molly brings a barrel and a lot of opinions. For a month the dry dock rings day and night.' },
        lines2: [
          ['meg', 'There she is. I am not crying, it is the welding.'],
          ['brine', 'The town has voted, and for once nobody argued. We pay two fifths. The rest is yours to find.'],
        ],
      },
    ],
    reward: { money: 0, hull: 1, flag: 'baneShare' }, got: 'Leviathan\'s Bane can be built, and the town pays two fifths',
  },
  {
    id: 'q49', ch: 7, title: 'The Howl', giver: 'brine',
    offer: [
      ['brine', 'Amos heard it on the radio last night, under the static. A long low note, like a horn a mile wide.'],
      ['brine', 'It is waking. Silas is sure, and for once I believe a scientist.'],
      ['brine', 'I cannot tell you what to do out there. Half the town wants it dead. Silas says it only wants to sleep, and that we woke it.'],
      ['brine', 'Take the Marigold\'s bell down off the office and take it with you. Something answered her horn once. Perhaps it will listen to her bell.'],
    ],
    start: { cargo: { bell: 1 } },
    steps: [
      { type: 'howl', text: 'Sail to the Maw and face what wakes there', textFight: 'Harpoon the Maw Beneath (H) and haul it in three times' },
      {
        type: 'talk', npc: 'brine', text: 'Go home and tell Mayor Brine',
        linesBy: {
          slain: [
            ['brine', 'We heard it from the harbour. A roar, then nothing, then the sea went flat as a plate.'],
            ['brine', 'It is over, then. No more Howls. I keep waiting to feel glad about it, and mostly I feel tired. That is probably what glad feels like at my age.'],
            ['brine', 'The Marigold\'s bell goes back up on the office. She came home in the end, and so did you.'],
          ],
          sleeps: [
            ['brine', 'We heard the bell from the harbour, faint as anything. Then the sea went quiet, and stayed quiet.'],
            ['brine', 'Asleep, then. For another hundred years, if Silas has his sums right. Long enough for all of us.'],
            ['brine', 'I will write it in the harbour book: ring the bell, and let it sleep. Somebody will read it, next time.'],
          ],
        },
        lines: [['brine', 'You are back. Good. Tell me everything, slowly.']],
      },
    ],
    reward: { money: 100000, cargo: { bell: -1 } }, got: 'The Howl is over',
  },
  {
    id: 'q50', ch: 7, title: 'Full Nets', giver: 'molly',
    offer: [
      ['molly', 'There you are! Everybody is here. Boats came in from Coral Quay, from Ironholm, from up in the ice. The Keeper came ashore for the first time in twenty years.'],
      ['molly', 'And the fish are back. Nell had the harbour full of them this morning, right up to the steps.'],
      ['molly', 'Tobias wants you on the old pier. Go on. He has been practising a speech, and if he has to wait any longer he will start it again.'],
    ],
    steps: [
      {
        type: 'talk', npc: 'tobias', text: 'Find Tobias on the old pier',
        lines: [
          ['tobias', 'You came in on the mail boat with nothing, and I lent you a stick with a string on it.'],
          ['tobias', 'Look at it now. Lamps on the quay, ships on the slip, and fish under the pier where they belong.'],
          ['tobias', 'I had a whole speech. I have forgotten it. Come and eat.'],
        ],
        then: { card: 'Tables down the whole length of the quay. Nell grills, Molly pours, Otis tells the same story four times. Pip runs off with a fish bigger than Pip. Out past the breakwater the lights of every boat on the coast bob in the dark, and nobody goes home until morning.', hours: 6 },
        lines2: [
          ['brine', 'To Saltwhistle, and to full nets.'],
          ['meg', 'To full nets. And to whoever pays for my next ship.'],
        ],
      },
    ],
    reward: { money: 50000, stage: 5 }, got: 'Saltwhistle is a town of full nets again',
    banner: ['THE END', 'Full Nets', 'The fish are back in Saltwhistle. The sea is yours.'],
  },
];


export const QUEST_BY_ID = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
// When the written story runs out, everything is open and the sea is yours.
export const STORY_END = 'The fish are back and the sea is yours. Fish, sell, build, and see what else is out there.';
