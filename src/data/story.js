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
//   salvage  haul `n` drifting `item`s ('log', 'bottle') aboard at sea (world/salvage.js)
//   pay      bring `money` coins to `npc` (lines when you have it, `short` when you do not)
//   lamps    light the quay lamps along the basin (harbor.lamps with quest: true)
// Lines are [who, text]; 'you' is the player. A step's `card` is a fade-to-black
// card shown before its lines; `hour` moves the clock while the card is up.

export const NPCS = {
  brine: {
    name: 'Mayor Henrietta Brine', short: 'Mayor Brine', where: 'at the harbour office', at: [36.4, 8.2], face: 0.9,
    outfit: { coat: 0x7a2f3a, pants: 0x2a2a2e, skin: 0xf0c8a0, hat: 'captain', hatCol: 0x22323f, hair: 0x9a9a9a, boots: 0x2a2a2e },
    chat: [
      ['Three weeks of empty nets. I have started counting turnips in my sleep.', 'Mind the gaps in the pier. We lost the carpenter\'s apprentice to one. He is fine. He is just very wet.'],
      ['Lights on the quay, fish on the slab. I may even open the good ledger.', 'Whatever the Howl stirred up out there, it has not gone anywhere. Keep your eyes open past the headland.'],
    ],
  },
  tobias: {
    name: 'Old Tobias Saltbeard', short: 'Old Tobias', where: 'at the end of the long pier', at: [36.2, 65.3], face: 0.15, pose: 'fish', rod: true,
    outfit: { coat: 0x4a6a5a, pants: 0x6e5a40, skin: 0xe6b58c, hat: 'bucket', hatCol: 0xd9c79a, boots: 0x4a3a2a, beard: 0xf0f0ea },
    chat: [
      ['Patience. The sea has plenty. It just is not in a giving mood.', 'Sixty years on this pier. The fish and I have an understanding. Lately they have stopped returning my letters.'],
      ['Golden light at sunset brings up strange fish. I am not saying more than that.', 'She still floats, then? Good. A boat likes to be used.'],
    ],
  },
  meg: {
    name: 'Meg Carver', short: 'Meg', where: 'at the shipyard', at: [46.4, 9.3], face: 1.5708, pose: 'haul',
    outfit: { coat: 0xd9822b, pants: 0x34506b, skin: 0xe6b58c, hat: 'bandana', hatCol: 0xc0392b, hair: 0x7a3a1e, boots: 0x2a2a2e },
    chat: [
      ['No timber, no nails, no customers. I have sanded this same rib four times.', 'She would be a fine boat, this one. If I had the wood. And the coin. And the wood.'],
      ['Bring your boat round if she takes a knock. I patch anything that floats, and some things that do not.', 'That hull on the slip is not for sale. Yet.'],
    ],
  },
  molly: {
    name: 'Molly Fairweather', short: 'Molly', where: 'at the Rusty Anchor', at: [12.0, 22.6], face: 1.5708,
    outfit: { coat: 0xf5f5f0, pants: 0x7a3a3a, skin: 0xf0c8a0, hat: 'none', hair: 0xb5532a, boots: 0x4a3a2a },
    chat: [
      ['One pot, forty mouths. I am a cook, not a magician. Though lately it is hard to tell.', 'If you see a fish, any fish, you send it my way.'],
      ['Soup is on. There is a bed upstairs whenever you want the hour to change.', 'Sailors are drifting back in. Give it time and you can hire a hand or two here.'],
    ],
  },
  nell: {
    name: 'Nell Gullsworth', short: 'Nell', where: 'at the fish market', at: [20.6, 11.4], face: 0.3,
    outfit: { coat: 0x2f7fb8, pants: 0x3a3f4a, skin: 0xd9a070, hat: 'none', hair: 0xd9d2c0, boots: 0x2a2a2e },
    chat: [
      ['Empty slab. Empty scales. I have named the flies.', 'Used to be you could not hear yourself think for the shouting on this quay.'],
      ['Cash on the scale, same as ever. Rare ones pay best, and so does anything on the board at the office.', 'Prices move with the day. A thing I am short of pays extra.'],
    ],
  },
  otis: {
    name: 'Otis Tidewell', short: 'Otis', where: 'at the Tackle Shop', at: [12.0, 43.4], face: 1.5708,
    outfit: { coat: 0x5a8f4a, pants: 0x4a3a2a, skin: 0xc98f62, hat: 'cap', hatCol: 0x34506b, boots: 0x2a2a2e, beard: 0x5a4030 },
    chat: [
      ['No fish, no fishers. No fishers, no shop. It is not complicated.', 'I have hooks older than the mayor in there. Nobody to sell them to.'],
      ['If it swims, I sell something to catch it. Step inside.', 'A stronger line holds a heavier fish. A better rod tires it sooner. The rest is you.'],
    ],
  },
  amos: {
    name: 'Amos Reed', short: 'Amos', where: 'at the lighthouse', at: [-13.6, 62.2], face: 1.2,
    outfit: { coat: 0x22323f, pants: 0x3a3f4a, skin: 0xe6b58c, hat: 'beanie', hatCol: 0x34506b, boots: 0x2a2a2e, beard: 0xd8d8d8 },
    chat: [
      ['I keep the big light burning. It is the only one left.', 'The night of the Howl I heard something answer the wind. Low. From under the water. I have told nobody else.'],
      ['Lamps are lit. Boats can find us again.', 'Further out the water changes colour. So do the things in it. Go careful.'],
    ],
  },
  pip: {
    name: 'Pip', short: 'Pip', where: 'on the green behind the church', at: [-2.5, -20], face: 2.4, scale: 0.72, kite: true,
    outfit: { coat: 0xe8782e, pants: 0x3a3f4a, skin: 0xe6b58c, hat: 'beanie', hatCol: 0xc0392b, boots: 0x2a2a2e },
    chat: [
      ['The kite only goes up when the wind is from the sea. I have written that down.', 'Do you think fish can see the kite? I think they can.'],
      ['I found a crab with one big claw and one small claw. I called him Lopsided Steve.', 'When I grow up I am going to have a boat AND a kite. At the same time.'],
    ],
  },
};

// Things lying about town that a quest sends you to pick up.
export const PICKUPS = {
  plank1: { kind: 'plank', name: 'storm-tossed plank', at: [12.0, 51.8], hint: 'a plank by the net racks on the west quay' },
  plank2: { kind: 'plank', name: 'loose plank', at: [8.6, 3.2], hint: 'a plank by the fountain' },
  plank3: { kind: 'plank', name: 'driftwood plank', at: [30.6, 10.2], hint: 'a plank on the quay by the harbour office' },
  tar: { kind: 'tar', name: 'bucket of tar', at: [40.2, 21.0], hint: 'the tar a little way out along the long pier' },
};


export const SHOPS = {
  market: { name: 'the fish market', closed: 'The slab is bare and the scales are covered. Nell has nothing to sell.' },
  shipyard: { name: 'the shipyard', closed: 'Meg is not taking work. There is no timber, and nobody has a boat to mend.' },
  tackle: { name: 'the Tackle Shop', closed: 'Boarded up. A note on the door reads: "No fish, no fishers, no shop. — O.T."' },
  tavern: { name: 'the Rusty Anchor', closed: 'The door is on the latch. Through the window you can see one pot and a very long queue.' },
  office: { name: 'the harbour office', closed: 'Locked. The notice board outside has nothing on it but an old tide table.' },
};

export const CHAPTERS = { 1: 'Empty Nets', 2: 'A Boat Worth the Name' };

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
        ],
      },
    ],
    reward: { money: 60, open: ['office'], stage: 1 },
    banner: ['CHAPTER ONE COMPLETE', 'Empty Nets', 'Saltwhistle is a town again.'],
  },

  // ---- Chapter 2: A Boat Worth the Name ---------------------------------------------------------------
  {
    id: 'q8', ch: 2, title: 'Ribs on the Slip', giver: 'meg',
    offer: [
      ['meg', 'You lit the quay. Good. Now I can see how little I have got.'],
      ['meg', 'That hull on my slip has been ribs and wishes since the Howl. The storm took every stick of seasoned timber in town.'],
      ['meg', 'But it did not take it far. Half the old timber yard is floating about out past the pier head. Big logs, sound as a bell once they dry.'],
      ['meg', 'Bring your boat up slow alongside one and press E to haul it in. Six will do for the planking.'],
    ],
    steps: [
      { type: 'salvage', item: 'log', n: 6, got: 'Log for Meg', text: 'Haul 6 drifting logs out of the sea past the harbour' },
      {
        type: 'talk', npc: 'meg', text: 'Bring the logs to Meg at the shipyard',
        lines: [
          ['meg', 'Look at the grain on that. Oak, from the old yard. I would know it anywhere.'],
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
      ['meg', 'Four more logs for the topsides and the thwarts. And then the bit nobody likes: fittings.'],
      ['meg', 'Bronze for the rudder, a proper tiller, rope, paint. Three hundred coins, and not a copper of it goes in my pocket.'],
      ['meg', 'Do that, and she is yours. A Puffin Skiff, built right here in Saltwhistle. First new boat off this slip in a year.'],
    ],
    steps: [
      { type: 'salvage', item: 'log', n: 4, got: 'Log for Meg', text: 'Haul 4 more drifting logs out of the sea' },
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
      ['pip', 'There must be more parts. Bottles float, so they are in the sea. You are in the sea a lot. Will you find them? Please? Three, I think. Maybe three.'],
    ],
    steps: [
      { type: 'salvage', item: 'bottle', n: 3, got: 'Bottle with a letter', text: 'Fish 3 bottles with letters out of the sea (they drift further out)' },
      {
        type: 'talk', npc: 'pip', text: 'Bring the bottles to Pip on the green',
        lines: [
          ['pip', 'Part two! Part three! And this one is part four, which nobody even knew about!'],
          ['pip', 'Put them together and it is an island with a big X. That is Bottle Isle, out past the harbour where the water goes light. Everyone knows X means treasure.'],
          ['pip', 'I am not allowed in boats past the pier. You go. I will stay here and be in charge.'],
        ],
      },
      {
        type: 'spot', place: 'bottleIsle', label: 'Run ashore and dig where the X is', flag: 'chest', text: 'Sail to Bottle Isle and dig where the map says',
        then: { card: 'You run the skiff up on the sand, pace out twelve steps from the leaning palm, and dig. The spade hits wood.' },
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
        ],
      },
    ],
    reward: { money: 120 }, got: 'Ship lights at the shipyard',
  },
  {
    id: 'q13', ch: 2, side: true, title: 'The Seal Count', giver: 'pip',
    offer: [
      ['pip', 'I am doing a project. It is about seals. I need to count them, but I am not allowed in boats past the pier.'],
      ['pip', 'There are two sandbars where they lie in the sun: North Bar, straight out from the lighthouse, and Gannet Bar, far out east.'],
      ['pip', 'Here, have my sketchbook. Stop the boat near the seals and draw them, then I can count them from the drawings. Draw anything else you see too!'],
    ],
    steps: [
      { type: 'observe', animal: 'seal', places: ['northBar', 'gannetBar'], text: 'Lie still near the seals on North Bar and Gannet Bar and sketch them' },
      {
        type: 'talk', npc: 'pip', text: 'Show Pip your seal sketches',
        lines: [
          ['pip', 'One, two, three... that one is the same seal, it has the funny whiskers. So that is... lots. Lots of seals.'],
          ['pip', 'My project is finished. You can keep the sketchbook. It can be your animal journal. There are empty pages for whales and things.'],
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
];

export const QUEST_BY_ID = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
// When the written story runs out, everything is open and the sea is yours.
export const STORY_END = 'The harbour is back on its feet. Fish, sell, and see how far out you dare to go.';
