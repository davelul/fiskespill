# Saltwhistle town pilot · 12 December 2026

Continuity note for the next session. Read HANDOFF.md. The owner approved starting the illustrated town plan, wants a checkpoint before any usage limit and wants work to continue when available. Answer in Norwegian. Keep game text English. Local work branch based on 8da489b. No push or merge until reviewed. Leave fishing, sea and saves alone. No paid assets.

First slice is the fish market and tackle shop. Separate Talk / Trade, make people readable from normal camera, provide visible open/closed cues, simplify both menus, protect contract species in bulk sale, preview two character silhouettes before rolling out. Keep quest symbols and existing inputs. Then consider the rest of the quay with the owner. Baseline screenshots in /tmp/quay (inspection script inspect.cjs via /tmp/angling/base.cjs, local server on 3000). Original plan in /workspace/shared/downloads/Byplan/Saltwhistle.html. Walking check via node tools/walkcheck.js. Targeted browser checks only.

Checkpoint 1 · clean baseline. Nell and counter overlap in 602 of 1335 sampled positions. Red-shirt extra stands at counter, Otis behind lamp. Next implement physical separation and interaction cues.

Checkpoint 2 · separated counter spots, staged shutters and enamel signs (shopfront.js), 3D focus prompts (hud.js), protected market sales and purchase previews (panels.js). Photos of the new world cues checked at /tmp/quay/new. First stock walkcheck launch lacked the Playwright browser and local Chromium timed out on intro. Recheck using system Chromium with manual fixed ticks via /tmp/quay/browser.cjs. Next targeted sales, purchases, walk and character tests.

Checkpoint 3 · node -r /tmp/quay/browser.cjs tools/walkcheck.js passed across stages 0–5 with fixed intro ticks. CHROMIUM=/usr/bin/chromium node tools/towncheck.js passed on 3000 (1371 market and 754 tackle walkable positions without overlap, closed/open, protected orders, sale and purchase accounting). Next produce the character A/B review, rerun checks and capture final photos. No external actions.

## Checkpoint 4 · ready for owner review

The first local commit is 168161d. The second adds the outfits, animated greeting, work props, portraits, 3D model viewer, focused order checkbox fix and quest tests. No push. The owner is choosing a direction before a wider rollout.

- Character A keeps angular corners. B cuts wider facets and shapes the face and clothes. The local game uses B for the player on land and at sea, Nell, Otis and Meg. The older block models remain for everyone else. This is a reversible small trial requested after the earlier decision in HANDOFF.md. Use the third argument to buildCharacter in src/models/character.js to compare classic, angular and faceted in tools/workwear.html.
- All dialogue portraits now use the actual outfit, cached by speaker in src/ui/thumbs.js. Town conversation cues, greetings and selection are in src/world/town.js and src/ui/hud.js. Only the market and tackle shop have the new signs, shutters and counter menus. No schema or economic changes.
- Tested with local server on 3000 and system Chromium. Run CHROMIUM=/usr/bin/chromium node tools/towncheck.js. Includes quests 5 (delivery step) and 6 through both shop unlocks, pressing Escape from the checkbox and rechecking that fish stay protected on reopening. Walk grid stages 0–5 passed again. The animation rig test caught one fish from the Cutter and one from the pier via tools/testkit.js. No full story or co-op playthrough.
- Review files in /workspace/shared/downloads/Byplan. Havna.html is a self-contained interactive viewer with one rotatable model group, motion controls and nine screenshot pairs. Kaia.jpg is the compact comparison and Figurene.mp4 shows model motion. Screenshots are staged game sessions. The HTML was tested via Playwright setContent in Chromium at 1280 and 390 pixels. Temporary generation helpers and photos are in /tmp/quay if still present. The durable viewer is tools/workwear.html, served from the game root.
- Next decision is which silhouettes to keep. Consider the other shops, townsfolk and the path from unloading to market only after feedback. Preserve one E action, quest priority, the English game language and Norwegian replies. No pending time trigger.

## City pass · after the character review

The owner likes the four characters and grants creative freedom to improve the town and its upgrade progression. Continue locally on work from b9fa97a. Take before/after views. Baseline staged renderer in /tmp/by/photo.cjs uses /tmp/angling/base.cjs at 127.0.0.1:3000, e.g. node /tmp/by/photo.cjs old. See /tmp/by/old. Main idea is a town square visibly rebuilt in six acts (0–5), waterfront landmarks, legible shops & atmosphere. Avoid changes to saves, sea or story logic. Run walkcheck for all six and towncheck again. No merge requested.

## City review · six stages

Owner approved the four character designs. Work on the city stays on the local work branch pending review. The new work is based on b9fa97a. Keep earlier workwear and fishing changes intact.

- The existing stage and unlocks still drive the town. No new save fields, quest gates, pricing changes or sea changes. The five original doors share the enamel signs and local prompts. Sushi retains its own lot and business progression. Only the original market and tackle pilot changes their menus.
- src/models/square.js builds the dry pump, fish compass, rocking fishing smack and water jets. src/models/streets.js handles frames on existing foundations, the quay edge, the terrace gardens, inn and lights. The harbour clock uses the game hour. The square and the solid details belong under town in world coordinates for the walk grid. Dynamic pieces belong under the harbour group.
- Test with CHROMIUM=/usr/bin/chromium node tools/towncheck.js against port 3000. Five traders and shop interactions checked, including 4050 sampled positions with no overlap with the corresponding conversation, stage changes in both directions, stairs, delivery, sale and purchase. The walk flood from the pier passed for all six stages via node -r /tmp/quay/browser.cjs tools/walkcheck.js (system Chromium and fixed ticks at intro). No full campaign or co-op run.
- Review in /workspace/shared/downloads/Byplan/Byen.html (24 staged pairs and the actual animated square model), Byen.jpg and Festkveld.jpg. Temporary capture helpers in /tmp/by if available. Playwright checks used desktop and mobile widths in Chromium. No push. Owner can review the city separately from the earlier character and counter pilot.

## Saltwhistle residents

The owner liked the city and requested the same model style for the remaining townspeople. Based on b8f7a4b, local work branch, pending review.

- The seven additional dialogue characters use their story outfits in town, portraits and the kite scene. Wren also uses hers at Coral Quay. All 47 harbour extras across the six stages and restaurant upgrades use the shared resident or child cuts. Other islands and ship crews remain outside this pass.
- Town clothing lives in src/models/townClothes.js. The original four keep their own workwear. One worker and one festival child moved clear of Meg and Molly. Bertie stands beside the counter. The diners sit on the same stool coordinates as the restaurant model.
- CHROMIUM=/usr/bin/chromium node tools/towncheck.js passed including ten portraits, Bertie and lot or restaurant access at tiers 0–3. Walk flood passed for stages 0–5 with the same browser helper as the city pass. No full campaign or co-op run.
- tools/workwear.html has five groups and individual poses. Review files in /workspace/shared/downloads/Byplan include Byfolk.jpg and Byfolk.html with nine staged screenshot pairs. Chromium verified group, model and motion selection, image decoding and desktop and phone widths. Temporary capture and packing scripts in /tmp/folk if still present.
