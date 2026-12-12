# Saltwhistle town pilot · 12 December 2026

Continuity note for the next session. Read HANDOFF.md. The owner approved starting the illustrated town plan, wants a checkpoint before any usage limit and wants work to continue when available. Answer in Norwegian. Keep game text English. Local work branch based on 8da489b. No push or merge until reviewed. Leave fishing, sea and saves alone. No paid assets.

First slice is the fish market and tackle shop. Separate Talk / Trade, make people readable from normal camera, provide visible open/closed cues, simplify both menus, protect contract species in bulk sale, preview two character silhouettes before rolling out. Keep quest symbols and existing inputs. Then consider the rest of the quay with the owner. Baseline screenshots in /tmp/quay (inspection script inspect.cjs via /tmp/angling/base.cjs, local server on 3000). Original plan in /workspace/shared/downloads/Byplan/Saltwhistle.html. Walking check via node tools/walkcheck.js. Targeted browser checks only.

Checkpoint 1 · clean baseline. Nell and counter overlap in 602 of 1335 sampled positions. Red-shirt extra stands at counter, Otis behind lamp. Next implement physical separation and interaction cues.

Checkpoint 2 · separated counter spots, staged shutters and enamel signs (shopfront.js), 3D focus prompts (hud.js), protected market sales and purchase previews (panels.js). Photos of the new world cues checked at /tmp/quay/new. First stock walkcheck launch lacked the Playwright browser and local Chromium timed out on intro. Recheck using system Chromium with manual fixed ticks via /tmp/quay/browser.cjs. Next targeted sales, purchases, walk and character tests.

Checkpoint 3 · node -r /tmp/quay/browser.cjs tools/walkcheck.js passed across stages 0–5 with fixed intro ticks. CHROMIUM=/usr/bin/chromium node tools/towncheck.js passed on 3000 (1371 market and 754 tackle walkable positions without overlap, closed/open, protected orders, sale and purchase accounting). Next produce the character A/B review, rerun checks and capture final photos. No external actions.
