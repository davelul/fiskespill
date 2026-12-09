# Sound effects

One MP3 per one-shot in `src/audio/audio.js`; the file name is the sound's name there.

The clips were generated with Higgsfield's sound-effect model (Mirelo SFX) from text
prompts, then cut to the useful part, faded, peak-normalised and encoded as mono MP3.
Their playback gains (the `REC` table in `audio.js`) were set by rendering each clip
and the synthesised voice it replaces offline and matching their loudness.

The game loads them after the first click and uses the synthesised voice for any that
is missing or still loading. "Sound set" in the pause menu switches between the two.

`assets/amb/` holds the looping beds made the same way: calm water, open-sea swell,
rough water, rain, a soft and a strong wind, the three engines, night insects
and the deep. Each is a seamless loop (its tail cross-faded into its head)
with a little of the loop repeated at both ends of the file; `BEDS` in `audio.js`
gives the loop length. The engine cross-fades the three sea loops by wave height and the two wind loops by
wind strength, and runs the engine loop faster as the throttle opens.

`assets/music/` holds one instrumental track per region, generated with Higgsfield's
music model. A track is fetched when its region first comes up, plays through, leaves
the sea to itself for a while and comes round again; `TRACKS` in `audio.js` gives the
playback gains.
