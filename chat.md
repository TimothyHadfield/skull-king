# Skull King: chat log

## 2026-12-01: stronger computers (builder agent, games-AI wave)
- **Asked** (Tim): "could you also deploy a bunch of agents to work on making the computers a lot better at the board and card games? I eventually want to make them all basically perfect, but let's just start with very very good for now". Manager: bid accuracy and average score vs old computers; Hard's bidding at least as good as the advice shown.
- **Decided**: perfect (an equilibrium) is out of reach; PIMC with inference, the Skat/Oh Hell method, on a fast simulator. Hard's bid is the bid advisor's own study, raced with many more deals. Easy/Medium and level names unchanged.
- **Built** (picked up a half-finished earlier builder's worktree and kept its ai.js): `js/ai.js` new Hard; `tests/arena.js` + frozen `tests/baseline-ai.js`; 2 new tests (simulator = engine; no peeking); `docs/ai-strength.md`; in-app strength table rows for Hard re-measured; assets bumped.
- **Verified**: arena fair (old Medium mirror 26.0% ± 6.1/200); new vs old Hard 2p 61.5% ± 10.9/78, 4p 59% ± 21/22, paired +48 ± 33 points a game; tests engine 39, ai 14, online 5, fx 10, profile 9, learn 4; WebKit 393 px `?auto=1` vs 3 Hard to round 7 (120 moves) and 1440 px vs 7 Hard to round 4, no console errors, no overflow.
- **Open**: see NOT verified (phone speed with many Hard seats; more games).

## 2026-11-27: fit pass (builder agent)
- **Asked** (Tim, all games): "making sure the user can actually see the full screen and everything"; spacing/sizing only, no restyle.
- **Found** (new `tests/fit-ui.mjs`, crowded 8/6-player round-10 states + bid picker + early 4p at 393x659/320x568/659x393 WebKit, 1280x800/1440x900 Chromium; 181 failures on the old code): SE-upright trick cards 37 px (corner index 7 px); sideways hand two-digit corners 10.7 px; 6-8-player opponents' scores 10.5 px; bid numbers 11 px on short screens; "This game" table hid its last column (laptop 8p, 4p, phone pad sheet).
- **Built**: short-portrait trims (back hand row strip 46→36 px, actions 44→38, smaller opponent backs, message gap) + `fitTrick` takes the row shape when stacking leaves cards under 54 px; sideways `--hw` 52 with less lift room (lift still 16 px); `.num`/bid fonts ≥12; table cell padding; laptop side panel 340 px with 6+ players. Assets ?v=20, data-version 20. Commit ae8d88c.
- **Verified**: fit-ui 1900/1900, all 6 suites green, pwa-check 18/18. After shots in the manager scratchpad `sk-fit/after/`.

## 2026-10-28: wave 3 kit sweep (builder b3)
- Kits game-coach 1.2.0 (offer `place:'auto'`, avoid Deal) + game-pwa 1.4.0, assets ?v=17. Verified: all 6 suites green, pwa-check 18/18, offer clear of tab bar and Deal at 393x659/320x568/659x393 (WebKit, fresh storage), select already themed. Commit 053925d, live.
- Then settings at 320: the panel was 301 px in a 288 px scroller (right edge clipped, sideways scroll). Fix: `.set` grid `minmax(0,1fr)` + `.set-row select { overflow:hidden }` (WebKit let the long option text widen the row). After: nothing in Settings wider than its box at 320; laptop still 2 columns. app.css ?v=18, data-version 18. Commit cf44999, live. Seen, not fixed: the "Volume" label is squeezed under its slider at 320 (fx panel).

## 2026-10-28: wave 3 "just make the games better" (builder agent)
- **Asked** (Tim via the classic-group manager): "Go ahead and go through each project adding features or changing things that you think should be changed…" Brief: variant parity vs computers, YouTube learn links, practical settings, iPhone layout, small leftovers.
- **Found**: every rule option already reached computer games (Settings is shared), but only Hard ever chose Cannonball; ladder had never been measured per option.
- **Built**: Medium/Easy Cannonball choice; `tools/variant-ladder.js`; rules sheet Videos tab; Slow speed; "Tap twice to play a card"; remembered computer table; "Change rules" on the setup; Bendt's drawn cards marked New. Assets ?v=15, pwa data-version 16.
- **Verified**: tests engine 39, ai 12, online 5, fx 10, profile 9, learn 4 (new ones failed first); WebKit check 42/42 at 393/320/659x393/1280/1440 (25/42 on the old live build); oEmbed 200 + title for all 5 videos; ladder numbers in progress.md.
- **Open**: see NOT verified.

## 2026-10-27: improve pass vs BGA (builder agent)
- **Asked** (manager's per-game brief + `competitor-analysis/card.md`): open on Play, not another tab; Hard > Medium > Easy measured; Undo vs computer and an end-of-game review; shared kits `_coach`, `_profile` 1.1.0, `_pwa` 1.2.0, fx.js re-copied; richer original suit-card art; bigger key-moment animations; no empty bands. Don't touch `js/online.js` or online flows.
- **Built** (3 commits): opens on Play; Undo + Review; My stats, achievements, Daily, rules sheet, guided first game; install + offline; record line (bids hit %, best round) at game over; suit-coloured number cards with a big emblem; capture spotlight and big-round chip flash. Only online-adjacent edit: `onNetSnap` resets the new PLAY fields for a new online game.
- **Verified**: unit tests engine 39, ai 9, online 5, fx 10, profile 9; new tests seen failing first; WebKit scripted check 27/27, 0 page errors (scratch `improve/skull-king/sk-check.mjs`); pwa-check 18/18 (2/18 on the old build); strength re-measured (Medium vs Easy 46.3%/400, Hard vs Medium 75%/60, fair 25%); screenshots at 393 and 1440 in the manager scratchpad `improve/skull-king/`.
- **Reviewer** (one read-only agent) found 4 med/low bugs, all fixed and each seen failing first in WebKit (scratch `rv-fix-check.mjs`): Undo kept the Study penalty of the undone move; Study's cached sums reused after Undo; "Replay tutorial" in Settings threw away a game in progress (now: "Finish or leave this game first"); a Daily finished after midnight was filed under the next day.
- **Open**: Tim's calls listed under Decisions; NOT verified list updated.

## 2026-10-27: visibility pass (builder agent)
- **Asked** (Tim, via the manager): "the cards or board layout is too small to easily see what's going on ... Consider parts of the board that are dense". The dense spots were the round-10 hand, an 8-player trick, and the 8-player bids/won/score tables.
- **Built:**
  - `fitTrick` in app.js places each trick card under its player at the biggest size that clears the deck, pad and message.
  - The deck and pad sit in the top corners on an upright phone.
  - Bid tokens are 22–24 px.
  - Won piles show 4 backs plus a count.
  - The score pad can be tapped again (the trick layer had been covering it).
  - Sideways phone: the seats now span only the felt, and the plate sits under the buttons.
  - 8-player scoresheet and side table fit without scrolling sideways.
  - Assets are ?v=9.
- **Verified:**
  - 13 states × 5 sizes in WebKit. check.mjs found 52 failures on the old build and 5 after (space limits, listed in NOT verified).
  - Trick cards at 393 with 8 players: 45–55 px before, 72–75 px after. On laptop: 72–87 px before, 99–146 px after.
  - Real taps in WebKit and Chrome at 4 sizes: the score pad opens and hand cards play.
  - Tests pass: 39/9/5/9.
  - One reviewer round. I fixed the 8-player landscape trick layout, the pile count and the 320 tables. The overlap of bottom indexes, cut names and the empty laptop log were left as they are.
  - Scripts and shots are in the manager scratchpad `vis/skull-king/`.

## 2026-10-20: weird-scenario edge pass (builder agent)
- Asked (Tim, via manager): "making each game perfect especially in scenarios that the game doesn't expect or are a little weird"; known issue: 27–35 px tap strips on a 10-card hand.
- Built: two-row hand when one row is under 42 px per card (re-lays out on rotate); hint non-blocking with "Thinking…"; saved-data validation; engine refuses blank bids and cuts names by whole characters; Harry buttons disabled when they'd do nothing; 320 px scorekeeper fits; 2-player scorekeeper allows ghost tricks; Cannonball picks hidden until all in + waiting message; no ghost bonus text; Settings re-renders after Leave; online results wait behind an open sheet; online taps unlock after 6 s. Assets ?v=8.
- Verified: 59 scenarios (manager scratchpad `edge/skull-king/`); 15 failed on the old code (seen failing first), all pass now; tests 39/9/5/9; tap strips measured in WebKit: phone ≥50 px, SE ≥50, landscape 45–48; screenshots at 320/393/landscape/1280.
- Open: see NOT verified (real thumb, online refused-move path, items left as is).

## 2026-10-20: real-table look (builder agent)
- Asked (Tim, via manager): make each game look like the real table "like you're looking through a camera ... connected to a user's glasses".
- Built: Play screen rebuilt from your seat on the shared `_table` kit. It has a wood table, opponents' fans of backs, bid tokens, won tricks face down, the trick in front of each player, the deck, your fanned hand and a score pad. Cards deal from the deck with a 3-D flip, opponents' cards turn up and the trick slides to the winner. Landscape keeps the actions on the right. sfx.js selectors were updated for the new seats. fx.js was re-copied at 1.0.3. Assets ?v=6. No rule changes.
- Verified: tests 37/9/5/9 pass. Scratch `table/skull-king/shots.mjs` covers 10 states (setup, bid 1, bid 10, mid trick, late trick, 8 players, 2-player ghost, game over, results, online `?netlocal=1`) at 393x659 WebKit, 1280x800, 320 and 659x393: 40/40 with no overflow and no console errors. Two read-only reviewer rounds; fixed what they found (8 names clipped at 320, the oval bid token, opponents' hands hidden in landscape, the trick ring spacing).
- Open: animations not watched in motion; tap width on a 10-card fan.

## 2026-10-20: sounds, celebrations, animations (builder agent)
- Asked (Tim, via manager): "add opptional sounds … win celebrations, and other fun annimations … customizable in the settings".
- Built: `js/fx.js` (shared 1.0.1, unchanged copy) + `js/sfx.js` (state diff → sounds + animations, custom yoho/cutlass/skullKing/mermaid/kraken/whale sounds); hooks in app.js (arm on applyAction/startGame/onNetSnap, illegal-tap shake, scorekeeper ticks/count-up/confetti); "Sound & effects" Settings group; CSS so its rows match the page; `.fx-still` turns off card deal/drop when Animations is off. Assets ?v=5. No rules changes; online.js untouched.
- Verified: `tests/fx.test.js` (9) failed before sfx.js existed, 11/11 mutations caught; engine/ai/online still pass. Headless WebKit 393x659 + 1280x800 (`sk-fx.mjs`, `score.mjs`, `net.mjs` in manager scratchpad `design/skull-king-fx/`): real taps, 0 errors, 0 overflow, confetti on a won game, storage blocked OK, online path (`?netlocal=1`) sounds in order; headless Chrome played every sound for real.
- Open: nobody has heard the sounds; real 2-phone room not tried.

## 2026-10-20: visual design pass (builder agent)
- Asked (manager, Tim's words): "review them again for design improvements especially visually."
- Built: play cards sized by count (hand one row or two even rows, up to 64/88 px; trick one slot per player), dimmed unplayable cards desaturated, hover/press lift, winning trick card lifts with gold name, turn chip glow, centred bid pad, felt message bigger; desktop Bid tab grid fixed (was pushed to the bottom) with the chart in a panel; odds table separated cells; dark custom select; settings groups no longer stretch; steppers/bonus chips/back button 40 px; picker 36 px; header centred; green ✓ for bids in; true minus on totals. Assets ?v=4. No rules/behaviour changes.
- Verified: tests 37/9/5 pass; scratch `design/sk-shots.mjs` 16 states x phone (393x659 WebKit) + 1280x800: 32/32 no overflow, no console errors; `?auto=1` full game to round 10 "over" with 0 errors; real tap flow (Deal, bid, play a card) works.
- Open: online lobby not re-screenshotted.

## 2026-10-20: QA fixes (builder agent)
- Asked (coordinator): fix 9 QA findings.
- Built: play log/round hands/sheet marker saved and restored (reload froze vs-computer games after round 1); advisor hand row is a wrapping grid with Clear beside it, picker numbers/specials split, `.adv` column capped and bid chart scrolls when wide; score Tricks blocks impossible totals; New→Undo re-renders the top bar; New keeps default names as placeholders; 6+ player side table uses short names; reload steps off a stale sheet history entry; failed join keeps the code; duplicate names refused in the lobby. Assets ?v=3.
- Verified: tests 37/9/5 pass; `scratchpad/sk-qa-verify.mjs` (reload bug reproduced on old live build, then 2 rounds played after reload with 0 errors locally; advisor 10/13/23 cards no overflow; 8p desktop table fits 274 px); `sk-qa-net.mjs` (bad code kept, duplicate "host " turned away, "Guest" seated).
- Open: mid-game rejoin by name is in shared online.js (flagged).

## 2026-10-19: first build + phase 2 (builder agent)
- **Asked:** Skull King site modelled on Cribbage: scorekeeper + bid advisor, full game vs computers with special cards and variants, then exact-rules online play, ideas, art, QA.
- **Built:** engine (all rules + variants), computers (easy/medium/hard), scorekeeper, advisor, card odds explorer, play tab with hint/study/odds, original SVG art (sub-agent), online rooms via shared `online.js` + `js/skgame.js` adapter, docs/rules-check.md (research sub-agent), docs/ideas.md.
- **Verified:** 51 node tests pass, and each one failed under a deliberate bug (50 mutations). Full games played to the end headless at 393 px (`?auto=1`, all extras), plus an online-path game through createLocal (`?netlocal=1`). Two WebKit browsers played one real online room to the end with identical scores, and the guest reloaded mid-game and came back. Every tab screenshotted at phone and laptop width, with no overflow and no exceptions.
- **Open:** a real-iPhone check, and 3+ people online.
