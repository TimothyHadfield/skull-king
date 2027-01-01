# Skull King: progress

## START HERE
2027-01-01 (branch `kit-e980`, data-version 38, app.js ?v=34): **online.js e980ca45, profile.js 2.5.2, fx.js 1.0.4** copied in unchanged. The kit now keeps the room when a reload has no internet, so at the start a game against the computers that is on goes first (`netResume()` used to clear it) and the room waits for a later start. `netTry`: the late answer of a create, join or way back that was cancelled changes nothing. The phone's Back while "Joining…" = Cancel (`Profile.backStep` in `netJoin`); Cancel while coming back after a reload gives the seat up once the room's first snapshot is here (`PLAY.net.back`: before that the kit's `leave()` says no goodbye).

2026-12-30 (data-version 37, app.js ?v=33): **online.js b68202f2** (`_online` 5aecb94) copied in unchanged. A seat change inside a refused save is kept (the computer has the seat within about 5 s of saves working again; it took about 2 minutes), and a save that gets no answer for 15-20 s is said to the host. The kit now also sends the failed-save words once as an "error": `NET.on('error')` skips it while `sayUnsaved()` is saying the same, or it shows twice and fades. `js/standin.js` ?v=2 (same file in Catan and Ticket to Ride): "X left" lines waiting behind another message are all said, except about a player who came back. Checks: `node tests/unsaved.ui.mjs`, `node tests/standin.test.js`.

2026-12-30 (data-version 36, app.js ?v=32): **somebody leaves an online game → "Ben left. A Hard computer is playing now."** (Tim's words; computer as strong as the player who left, Medium by default). `js/standin.js` is the same file in Catan, Ticket to Ride and Skull King (its header has the 4 steps; change it in all three). Level = the strongest computer they win their even share against over 10+ games without help. It travels as `lv` on a player's first move and lives in the host's `state.lv`; nothing else is sent, no kit or rules change. Leaving before a first move or an old page = Medium. Computers run on the host's page at once, so Expert plays, and is called, Hard. The message sits above an open sheet or waits for it to close. Test: `node tests/standin.test.js`.

2026-12-30 (data-version 35, app.js ?v=31, app.css ?v=22): **Find players** beside Join (the kit's `findPlayers()`; "Make a room and wait" presses New room). A **failed online save is said again** in the toast until a save gets through (`sayUnsaved()` in `js/app.js` reads `snap.problem`; being offline, a lost room and a friend's own trouble are left out). A Start that couldn't be saved goes back to the lobby and says why. Check: `node tests/unsaved.ui.mjs [shotDir]`.

2026-12-30 (data-version 33): **profile kit 2.4.3** copied in unchanged: Back on a challenge game's leave box means Keep playing (it left the site before), and a sheet that closes just as that box opens no longer takes it away. Check: `node tests/back-ui.mjs [shotDir]` (WebKit 393 px + laptop Chrome).

2026-12-30: **game-pwa 1.5.0** copied in unchanged (no more false "New version"); data-version 31, pwa.js ?v=31, rest as below.

2026-12-21 (later): **Expert v2.4** (branch `expert-phase6`): v2.3 with the last-tricks search starting at 5 cards in hand (was 4).
- **Gates:** all pass.
  - 26.4% vs 3 v2.3.
  - 49.4% vs 3 Hard (4p).
  - Hard vs 3 v2.4: 9.3%.
- **Speed:** WebKit worst play 185–246 ms.
- **Versions:** ai.js ?v=27, app.js ?v=29, skprofile ?v=19 (rating 1940), data-version 30.
- **Phase 6 so far:**
  - Rounds 5 and 6 gave no gain: more learned contexts, and a 19-feature policy, which is supported and off.
  - About 50 of 60 job-hours used.
  - The rollout policy is converged. What is left is search depth and budget: a 1.5× budget screened at 25.9%.
2026-12-21: **Expert v2.3** (branch `expert-phase6`): v2.2 plus learned rollout choices in contexts 4, 6 and 7, for a player who still needs tricks. They were fitted with `tools/exit-fit.js --regret`, which minimises the searched value lost, on league data that records every option's searched value.
- **Gates:** all pass.
  - 27.1% vs 3 v2.2.
  - 48.6% vs 3 Hard (4p), 37.8% at 6p.
  - Hard vs 3 v2.3: 12.1%.
- **Speed:** WebKit worst play 355–802 ms.
- **Versions:** ai.js ?v=26, app.js ?v=28, data-version 29.
- **Milestone:** `docs/strength/milestones/expert-v2.3.json`.
- **Phase 6:** about 31 of 60 job-hours used.
2026-12-20: **Expert v2.2** (branch `expert-phase6`): v2.1 plus a learned rollout choice when a player who needs no more tricks leads. This is phase 6, Expert Iteration on the table model.
- **Results:** every gate passes.
  - 26.4% vs 3 v2.1 over 8,000 games.
  - 48.4% vs 3 frozen Hard (4p).
  - Hard vs 3 v2.2: 13.6%.
  - WebKit worst play 968–1,286 ms under heavy laptop load (limit 1.5 s).
- **New code:**
  - `chooseLin`/`polFeatures`/`policyFeatures`/`polWeights` in `js/ai.js`. A policy array longer than 8 holds 8 contexts × 15 weights.
  - `cfg.value.pmf`: a config's own win table.
  - `tools/exit-data.js` (league games) and `tools/exit-fit.js` (softmax fit; `--bids`).
  - `.github/workflows/net.yml` (push `net-run/*` with `.github/net-run.json`).
- **Learned:** learning the policy in every context lost (22.4%). Only context 0 paid. Details: `docs/expert-computer-plan.md` "Phase 6".
- **Asset versions:** ai.js ?v=25, app.js ?v=27, skprofile ?v=18 (Expert rating 1930), data-version 28.
- **Milestone:** `docs/strength/milestones/expert-v2.2.json`.
2026-12-16 (later): **Expert v2.1** (branch `expert-phase2`, not merged yet) = v2.0 + last-tricks search (`endgame` in `js/ai.js`: with ≤ 4 cards in hand, its later moves searched over 200 shared worlds). All gates pass: 46.3% vs 3 frozen Hard (4p), 26.6% vs 3 v2.0, Hard vs 3 v2.1 14.3%; WebKit worst play up to 952 ms (limit 1.5 s). Phase 5 (learned bid model: `bidNetFeatures`/`bidNetEval`, `tools/bidnet-data.js`, `tools/bidnet-train.py`, `.github/workflows/bidnet.yml`) dropped: its bid loses 1.37 points a round vs a long study (bar 0.5); code stays, off (`cfg.bidNet` unset, no weights). All planned phases are done; results in `docs/expert-computer-plan.md`. Milestone `docs/strength/milestones/expert-v2.1.json`. Assets ai.js ?v=24, app.js ?v=26, skprofile ?v=17, data-version 27. Arena workflow now runs at most 6 jobs at once.
2026-12-16: **Expert v2.0**: v1.1 + win-chance scoring (each simulated round scored by the chance to win the game, from a round-score table fitted on Expert self-play, `WIN_PMF` in `js/ai.js`, `tools/win-fit.js`). All gates pass: 45.2% vs 3 frozen Hard (4p, 4,000 games), 29.0% vs 3 Expert v1.1, Hard vs 3 v2.0 14.5%. Phase 3 (learned inference, `infer.mode`) built but dropped (no gain in 2 tries); the code stays, off. Arena: `--hist` (round totals), milestone files load as whole configs (`docs/strength/milestones/expert-v1.1.json`, `expert-v2.0.json`); new test `tests/expert2.test.js`.
2026-12-15: Expert v1.0/v1.1 shipped (phases 0–1), see `docs/expert-computer-plan.md` and `docs/ai-strength.md` §4b.
2026-12-14: **game log + challenge games** (profile kit 2.0, copied unchanged). `logSync()` in `js/app.js` runs on every Play draw; names and per-game numbers are `LOG`/`details` in `js/skprofile.js`. A challenge game has no Undo, Hint, odds or study lines. Test: `node tests/challenge-ui.mjs <url> <outDir>`. Online recording not checked on live Firebase.
Read in this order: this file → `CLAUDE.md` → `docs/rules-check.md` (rules and sources) → `docs/ideas.md`. Last updated **2026-12-01** (stronger Hard computer: see `docs/ai-strength.md`; ai.js ?v=21, app.js ?v=22, data-version 23. Before that, 2026-11-27 fit pass: bigger trick on small phones, 12 px scores/bids, score table fits; assets ?v=20. Before that, 2026-10-28 wave 3: Videos in the rules sheet, Slow speed, "Tap twice to play", remembered computer table, "Change rules" on the setup, Bendt's drawn cards marked New, Medium/Easy now use Cannonball, ladder measured under every option; assets ?v=15. Before that, improve pass: opens on Play, Undo + trick review, My stats/Daily/rules/guided first game, install + offline, richer number-card art, capture spotlight; assets ?v=13. Before that, the visibility pass: bigger trick and tokens, ?v=9; earlier: first build + phase 2 + QA fixes + visual design pass + sounds/celebrations/animations + real-table Play screen + weird-scenario edge pass, assets ?v=8).

## Goal right now
A Skull King site for Tim's phone: a real-table scorekeeper and bid advisor (used most), plus the full game with exact rules against computers or friends online.

## Status
| Part | State |
|---|---|
| Scorekeeper (2–8 players, all schedules, bonuses, Rascal + Cannonball, Rascal bets, tie round) | Done |
| Bid advisor (trick-count chances, best bid by average points, Cannonball EV) + Card odds explorer | Done |
| Play vs computer (Easy / Medium / Hard), hint, study mode, odds on cards | Done |
| All variants: Kraken, White Whale, Loot, pirate powers, 2-player ghost, 8-player cap, 7 schedules | Done |
| Online rooms (code, seats = person or computer, reload resumes) | Done; two-browser game played to the end on the real Firebase project 2026-10-19 |
| Original SVG art for all 74 cards + icon | Done |
| QA round (2026-10-20): reload after round 1 froze vs-computer games (`PLAY.log` not restored); advisor hand/picker/chart overflow at 10/13/23 cards; impossible trick totals; New→Undo lost top buttons; 8-player side table clipped; stale sheet history on reload; duplicate online names; failed join cleared the code | Fixed; checked by scratch scripts `sk-qa-verify.mjs` + `sk-qa-net.mjs` (reload bug reproduced on the old live build first) |
| Visual design pass (2026-10-20): bigger hand/trick cards sized by count (hand = one row or two even rows, trick = one slot per player), centred bid pad, desktop Bid tab layout fixed, readable Game length dropdown, odds table corner specks gone, 40px steppers/bonus chips, true minus signs | Done; before/after screenshots in the manager's scratchpad `design/skull-king/` |
| Sound & effects (2026-10-20): shared `js/fx.js` 1.0.1 (copied unchanged from `_fx/`) + game-local `js/sfx.js` (state-diff → sounds/animations, 6 custom sounds); "Sound & effects" group in Settings; scorekeeper ticks/count-up/finish confetti | Done; see the event→sound map below |
| Real-table Play screen (2026-10-20): dark-wood table from the shared `_table` kit (`js/table.js` + `css/table.css`, byte copies). Opponents round the far side with a name plate, a fan of card backs and, in front of them, a bid token plus their won tricks as small face-down cards. Each trick card lies in front of whoever played it. The deck is on the table, your hand is fanned at the bottom, and a paper score pad on the table opens the round table on phone (the side panel shows it on laptop). Cards deal from the deck with a flip, opponents' cards turn up as they land, and the finished trick slides to the winner. fx.js re-copied at 1.0.3 | Done; research in the manager's scratchpad `table/skull-king/real.md`, before/after shots in `table/skull-king/` (10 states x 393, 1280, 320, 659-landscape: 40/40 with no overflow and no errors), 2 reviewer rounds |
| Edge pass (2026-10-20): 59 weird scenarios tested, 15 failed on the old code, all fixed (see "Edge pass" below) | Done |
| Improve pass (2026-10-27, vs BGA / competitor-analysis `card.md`): opens on Play (Score only while a scoresheet is in progress); Undo your last move vs computers (up to the round's results, never in the Daily); Review every trick of any round (results sheet + game over); shared kits copied unchanged: `_coach` (rules sheet, guided first game, seed 17), `_profile` 1.1.0 (My stats, achievements, Daily game; Hint/Undo games "with help" and unrated, leaving mid-game = a loss, tutorial and online not counted), `_pwa` 1.2.0 (home-screen install + offline); record line at game over (bids hit %, rounds, best round); Settings "Learn" group; richer number cards (suit-coloured card, big emblem, texture, paper corner tabs); a capture swells the winning card, a made 60+ round lights your chip | Done; live at 8a3cb7b + later commits; WebKit scripted check 27/27 (scratch `improve/skull-king/sk-check.mjs`), pwa-check 18/18 (2/18 on the old build) |
| Wave 3 (2026-10-28): every rule option already applies to computer games (Settings "Rules for new games" is shared by Score and Play); setup now has a "Change rules" button to Settings. Rules sheet "Videos" tab (5 YouTube links, each checked by oEmbed 200 + title). Settings: Computer speed Slow/Normal/Fast; "Tap twice to play a card" (off by default; first tap lifts, Play button or second tap plays). The computer table (seats + levels) is remembered. Bendt's 2 drawn cards show a gold "New" badge while you discard. AI: Medium picks Cannonball from a 16-deal study (Hard 40), Easy gambles 25% of the time (before: only Hard ever fired it) | Done; WebKit check 42/42 (scratch `sk-w3/check.mjs`, 25/42 on the old live build), 393/320/659-landscape/1280/1440 no overflow, 0 errors |
| Fit pass 2026-11-27 (Tim: "make sure the user can actually see the full screen and everything"): SE upright 6-8 players trick 37 → 54-56 px (corner 7 → 12+ px); sideways hand 46 → 52 px; opponents' scores 10.5 → 12 px, bids ≥12 px; "This game" table no hidden column | Done; `tests/fit-ui.mjs` 1900/1900 (181 failed on the old code), commit ae8d88c |
| Stronger Hard (2026-12-01, Tim: "making the computers a lot better… start with very very good"): fast typed-array round simulator (checked trick by trick vs the engine), sampled deals weighted by what each player still needs, options raced to a fixed work budget (160k card plays a move, 260k a bid); bid = the advisor's own study with many more deals. Easy/Medium unchanged | Done; vs the frozen old Hard: 2 players win 61.5% ± 10.9 (78 games); 4 players win share 59% ± 21 vs 3 old Hard (22 games); paired vs 3 Medium +48 ± 33 points a game, bids hit 72-73% (old 68.5%). Strength table in the app updated. Details `docs/ai-strength.md` |
| Tests: engine 39, ai 14 (2 new 2026-12-01: fast simulator = engine on 160 random rounds; no level's decision changes when hidden hands are swapped, seen failing under a deliberate peek), online 5, fx 10, profile 9, learn 4 (all pass); the 3 new ai tests and learn tests were seen failing first; engine/ai/online each seen failing under a deliberate bug (50 mutations); fx test failed before sfx.js existed and caught 11/11 mutations; the spotlight test and profile tests were each seen failing first | Done |

## Edge pass (2026-10-20): weird scenarios
59 scenarios (rare rules, odd people, odd taps, odd devices, odd screens) in the manager's scratchpad `edge/skull-king/scenarios.md`, with scripts `rules.cjs`, `ui.mjs`, `da.mjs`, `extra.mjs`, `tap.mjs` and shots. 41 passed on the old code, 3 were only covered indirectly, 15 failed and are fixed (each seen failing first):
| Failure on the old code | Fix |
|---|---|
| 10-card hand: 27–33 px tap strips (phone/SE/landscape); Bendt's discards couldn't be picked from 11 cards | Hand goes to two rows when one row would be under 42 px per card; landscape stays one row (45–48 px); turning the phone re-lays it out |
| Hint froze the screen 4–9 s with no feedback; double-tap computed twice; tapped while computers were still bidding, it showed nothing (each computer bid wiped it) | "Thinking…" at once, computed once; a bid hint survives the computers' bids |
| Junk saved data (unknown schedule, broken play state or scoresheet) crashed screens | Validated on load and dropped |
| Blank / null bid read as 0; emoji names cut in half | Engine refuses it; names cut by whole characters |
| Harry −1 at bid 0 enabled but did nothing | Disabled |
| Scorekeeper at 320 px: names shrank to "…", Total and Bids/Tricks cut off | Name on its own line, everything fits |
| Scorekeeper 2 players: ghost's trick blocked "Next" | Fewer tricks allowed with 2 players |
| Cannonball: computers' secret picks showed early; "Cannonball or Grapeshot?" with no buttons after you picked | Hidden until all are in; "Waiting for the others…" |
| Ghost's trick showed "+30 bonus" | Not shown for the ghost |
| Leave from Settings left the "Leave game" row | Settings re-renders |
| Online: round ended behind "Leave this game?" and its results were lost | Results wait and show when the sheet closes |
| Online: a refused/unanswered move locked all taps | Taps free again after 6 s or on error |

## Event → sound map (js/sfx.js; same for you, computers and online players)
| Event | Sound | Animation |
|---|---|---|
| Deal (new round) | `shuffle`, then `cardDeal` × cards (max 6) | hand cards deal in one after another |
| A bid / Cannonball choice locked in | `place` (soft knock) | none |
| All bids shown | `yoho` (custom: three fists on the table + rising "yo-ho-ho") | bid numbers pop in time with the fists |
| Cannonball revealed (anyone chose it) | `hit` | none |
| Card played: number / escape / Tigress-as-escape | `cardFlip` | card flies from your hand or the player's chip to its trick slot |
| Pirate / Tigress-as-pirate | `cutlass` (custom) | same |
| Skull King | `skullKing` (custom deep thud) | same |
| Mermaid | `mermaid` (custom harp run) | same |
| Kraken / White Whale | `kraken` / `whale` (custom) | same |
| Loot | `coins` | same |
| Trick taken (plain) | `cardSlide` | winner's chip pops; "+N" gold float if bonus points |
| Skull King takes pirates / pirate takes mermaid | `capture` | same |
| Mermaid takes the Skull King | `capture` + **big** celebration (stars) when it's you | same |
| Kraken trick sinks / Whale discards | `sink` / `splash` | trick shakes |
| Bendt draws 2 | `cardDeal` × 2 | none |
| Power used: Rosie / Harry / Juanita / Bendt discard / Rascal bet | `place` / `place` / `cardFlip` / `cardSlide` / `chips` (bet 10–20) | none |
| Your turn (play, power, Cannonball choice) | `turn` (only when it becomes yours) | your chip pulses |
| Illegal tap on a card | `error` | the card shakes |
| Round over | your bid made `ding`, missed `miss` | chip scores count up; ± points float on each chip |
| Game over | celebrate `win` (confetti in winners' colours) or `lose` | — |
| Scorekeeper | steppers `tick`, bonus + `coin`, Rascal bet `chips`, Bids in `yoho`, round scored `coins` | totals count up; finished sheet gets the win confetti |
Every other button: the shared quiet `tap`. Computer turns use the same sounds at the same volume.

## Measured strength (4 players, whole 10-round standard games, `tools/strength.js`)
| Seat 0 | vs 3× | Games | Seat-0 win share (fair 25%) | Avg gap | Bid hit (seat 0 / others) |
|---|---|---|---|---|---|
| Hard | Medium | 200 | **76%** | +247 | 68% / 57% |
| Hard | Easy | 200 | **86%** | +302 | 66% / 45% |
| Medium | Easy | 1000 | **46%** | +103 | 55% / 42% |
| Medium | Hard | 200 | **9%** | −131 | 61% / 60% |
| Easy | Medium | 1000 | **10%** | −112 | 41% / 55% |
Re-measured 2026-10-27 on the improve-pass code: Medium vs 3 Easy 46.3% (400 games), Hard vs 3 Medium 75% (60 games). Ladder holds; no AI change. Profile ratings from these: Easy 1200, Medium 1360, Hard 1750 (`js/skprofile.js`).
**Every option (2026-10-28, `node tools/variant-ladder.js <games> <A> <B> [variant|all] [players]`)**, Medium vs 3 Easy, 300 games each (fair 25%): base 50%, Kraken 41%, Whale 40%, Loot 44%, all three 40%, pirate powers 46%, Rascal 46%, Even Keeled 42%, Skip to the Brawl 37%, Broadside 56%, Whirlpool 39%, everything on 42%; Cannonball 46% → **61%** (400 games) after Medium learned it; after the change Easy vs 3 Medium (Cannonball) 5.5%/400, Hard vs 3 Medium (Cannonball) 67.5%/40, everything on Medium vs Easy 57%/400, 2-player Cannonball 69%/300. 2 players (fair 50%): base 65%, extras 68%, powers 67%, Cannonball 65%. Hard vs 3 Medium, 24 games each: extras 79%, powers 71%, Rascal 67%, Cannonball 88%, Skip to the Brawl 58%, everything 92%. Ladder holds under every option.
**2026-12-01 new Hard** (`node tests/arena.js --a new:hard --b base:hard --players 4 --games 20 [--first N] [--out rows.jsonl]`; `--merge` adds runs, `--paired new.jsonl old.jsonl` compares the same deals; `base:` = frozen old computers in `tests/baseline-ai.js`, never edit it): Hard vs 3 Medium 78%/109, Hard vs 3 Easy 92%/50, Medium vs 3 Hard 8.8%/34 (these three are what the in-app "How strong?" table shows). Old Hard is slow in Node (~20 s a game with 3 of them): keep runs to ~20 games a process, at most 2 processes.
BID_SCALE 1.15 chosen by tuning (medium mirror avg score: 0.7 → −21, 0.85 → 10, 1.15 → 83, 1.3 → 92).

## Authorized next steps
- (2026-10-19) Nothing pending from Tim. The manager adds the Hub card.

## Standing instructions (Tim's words)
- "also skull king" (the game list: a bidding-odds trick-taking game).
- "build regular play online with a computer or other online players for all the games and their common varients that match exactly the play of the in-person game… Brainstorm what additions you can do… Implement your good ideas… Really work on the webdesign… art… make sure that everything works properlly… Make sure to get everything right like rules and artwork and specific numbers of cards…"
- "add opptional sounds you can add to the games that reflect what's happening in the game accurately as well as win celebrations, and other fun annimations to go along with everything. Just make sure everything is customizable in the settings so the user can play as preffered." (2026-10-20)
- "could you also make sure that each of the games also have a look to them so that the game (either board or card layout) looks almost identical to how the board or card layout looks like in real life, so it's easy to understand if you've already played it before, and also so it feels more like you're actually playing in real life rather than you're playing it online. Even things like how youre cards or other things are laid out infront of you, make it look like they are actual cards laid out similar to how it looks like in real life. Make the decks look like actual decks. Make the board have the same design as it does in real life with the same layouts. It should look kind of like you're looking through a camera that is connected to a user's glasses that is playing in real life (not actually, but the layout and style of everything should be similar)." (2026-10-20)
- "I've noticed the games often have good user interfaces but could be improved especially when a scenario happens that the game might've not really thought about or whatnot. Could you focus on making each game perfect especially in scenarios that the game doesn't expect or are a little weird." (2026-10-20)
- "for a lot of the games the cards or board layout is too small to easily see what's going on. Some games just need small design imporvements like filling the screen with the board view and fitting the cards and other things in the empty space, some have severe errors like TTR. Fix this so the view of what's happening and where everything is is very clear. Consider parts of the board that are dense in what's happening and if the user can reasonably see it." (visibility pass, done 2026-10-27)
- From the common brief: real-table companion first; odds at the point of decision; computers with measured strength; study mode; dark phone-first look on the Hub tokens; $0; no copyrighted art or rule text.

## Traps
- **Expert v2.0's win table (`WIN_PMF` in ai.js) is code, not config (2026-12-16):** refitting it changes how the `expert-v2.0.json` milestone plays. Fit only with `tools/win-fit.js` and re-run the gates. Rascal scoring has no table, so Expert scores those rounds by points (v1 behaviour).
- **Arena run branches (2026-12-16):** commit your work on the feature branch BEFORE `git checkout -b arena-run/...`; switching back otherwise leaves the uncommitted files on the run branch only. Poll Actions at most every few minutes: tight `gh run view` loops hit GitHub's secondary rate limit for the whole account (blocked ~20 min on 12-15).
- **FX.shake replaces an element's `transform` (2026-12-01):** the hand fan places cards by transform, so tapping an unplayable card threw it to the left edge for 0.4 s. `SFX.illegal` now shakes the face inside. My stats kit 1.1.1 copied.
- 2026-12-01: the trick log said "You wins"; `logTrick` in js/app.js now says "You win".
- **Kits re-copied 2026-10-28 (wave 3 sweep):** game-coach 1.2.0 (the first-visit offer uses `place:'auto'` + `avoid` the Deal button) and game-pwa 1.4.0; assets ?v=17 (app.css ?v=18), data-version 18. Settings `.set` grid needs `minmax(0,1fr)` and `.set-row select` `overflow:hidden`, or the panel scrolls sideways at 320 px. Copies stay byte-identical to `../_coach` / `../_pwa`.
- **online.js cache stamp:** every import of `js/online.js` uses `?v=f6b7aa0c`, the `_online` content stamp (c9fdee1, 2026-12-30: 2-digit room codes, a failed write comes as `snap.problem`). After a re-copy: put the new stamp from `node ../_online/tools/stamp.mjs` there, bump the importing file's `?v=` (and pwa.js `data-version`), then `node ../_online/tools/stamp.mjs --check .` must say OK.
- `?auto=1` runs: phone-view's `wait:` step seemed to stall the page's timers; use `waitms:` steps instead.
- Never use PowerShell Get-Content/Set-Content on project files (mojibake on the UTF-8 card symbols). Edit tool only.
- `import()` inside a classic script resolves against the script URL in some engines: app.js builds the URL from `document.baseURI`.
- Online: rounds advance by themselves (skgame.js `settle`), so the round sheet is shown from history growth, not a `roundEnd` phase.
- WebKit logs "access control checks" page errors for Firestore channels when a page reloads mid-game; harmless (the reload resumes fine).
- Saved state is validated on load in app.js (schedule, scoring, speed, scoresheet, play state via `playStateOk`). A new saved field needs a check there too. Valid schedule keys: standard, evenKeeled, skipBrawl, swift, broadside, whirlpool, bedtime.
- Hand CSS uses `.hand .cardf` (not `.hand > .cardf`): a two-row hand nests cards in `.hrow` divs.
- Headless WebKit on a busy laptop runs 1–2 frames a second: Playwright `page.click` on a moving or disabled button hangs to the timeout. Click with `page.evaluate(() => el.click())`, and wait 3 s after a viewport change (resize re-render is debounced).
- WebKit logs "ResizeObserver loop completed with undelivered notifications" when the phone turns; it comes from the shared `js/table.js` (old code too) and is harmless.
- online.js (shared, not ours to edit) gives a mid-game seat back to anyone who joins with the same name while that player is away. The app now refuses a duplicate name in the lobby, but binding mid-game rejoin to the uid needs an online.js change (flagged to the manager).
- Port 8231 on this laptop may be another agent's server; use your own port.
- `js/fx.js` is shared: never edit it here; re-copy from `Board and Card Games/_fx/fx.js` (it changed 1.0.0 → 1.0.1 mid-build). Game sounds go in `js/sfx.js` via `FX.define`.
- Headless WebKit on Windows has no Web Audio: `FX.play` returns false there. Check sounds with a spy on `FX.play` (pattern: manager scratchpad `design/skull-king-fx/sk-fx.mjs`) or with `--engine chrome`, which really plays.
- `js/table.js`, `css/table.css` are shared `_table` kit copies: never edit them here; re-copy. Game-side table styles live in app.css under "play: the table from your seat".
- Re-rendered fanned cards slide in from x=0 unless `.table` has `tbl-instant` while mounting (`mountTable` adds it and removes it after 2 frames). Headless WebKit stalls transitions and shows that bug clearly.
- The global `.empty` class (padding 18px) once squashed the empty bid token into an oval; the token uses `nobid` now. Don't reuse generic class names on the table.
- sfx.js finds seats by `.seatbox[data-seat]` and bid numbers by `.bidtok`: keep those selectors if the table markup changes.
- Other agents' Python servers sit on "random" ports and serve other games: use a node server on port 0 (scratch `table/skull-king/serve.cjs`).
- `.trick` is `pointer-events: none`: it lies over the whole felt and once blocked taps on the score pad. Keep it that way.
- Trick cards are placed in px by `fitTrick` in app.js (after every render and on resize), not by CSS. It tries the biggest size that keeps every card under its seat, clear of the deck, pad and message. Changing the deck, pad or msg position changes the fit.
- Measuring scripts for the visibility pass (states, shots, check, taps) are in the manager scratchpad `vis/skull-king/`.
- Your moves vs computers go through `myMove(a)` in app.js (takes the Undo snapshot, then applies). A new move type must go through it too or Undo skips it. Undo marks the game `helped` (unrated).
- `PLAY.tricks` is the per-trick list kept for Review and the profile summary (pushed in `logTrick`); Undo trims it. It's saved with the play state.
- Profile data lives in localStorage `profile:skull-king` (shared kit). `js/profile.js`, `css/profile.css`, `js/coach.js`, `css/coach.css`, `js/pwa.js`, `sw.js`, `tools/pwa-check.mjs`, `tools/make-icons.mjs` are kit copies: never edit here, re-copy. Game parts are `js/skprofile.js` and `js/skcoach.js`.
- Each release bumps every `?v=` in index.html AND `data-version` on the pwa.js tag (the service worker cache key).
- `recordGame()` runs once per game (`PLAY.recorded`); leaving mid-game records a loss before the new game starts.
- The computer table is saved as top-level `setup` in `skullking:v1` and checked by `setupOk` on load. `PLAY.sel` is also used by "Tap twice"; clear it before a move (online snapshots don't go through `applyAction`'s reset).
- `node tests/fit-ui.mjs [--port 881x] [--shots dir] [--dump] [--only regex] [--root <other checkout>]` checks the crowded table at 5 sizes (Playwright from `~/.claude/tools`, ~5 min). Run it after any Play layout change.
- Sounds are driven by `PLAY.fxArmed/fxPrev` (set in `applyAction`, `startGame`, `onNetSnap`; consumed in `afterChange`). A new state path must arm it too or it will be silent.

## Decisions
- Medium bids from simulated expected tricks × 1.15; Hard (2026-12-01) = determinized Monte Carlo on the fast simulator with deal inference and option racing, rollouts by Medium's counting. Since 2026-12-15 each searching level has its own frozen config object (`AI.CONFIG.hard`, `AI.CONFIG.expert` in ai.js); the old `SK_POLICY`/`SK_INFER`/`SK_HARD` env overrides are gone, and the only Node override is `SK_EXPERT` (JSON changes to Expert alone). Profile ratings (Easy 1200 / Medium 1360 / Hard 1750 in skprofile.js) left as they were.
- Cannonball implemented from the 2021 Rascal add-on text (see rules-check.md).
- Online round results aren't paused; each player sees the results sheet when the round ends.
- 2026-11-25 Catan-lessons pass (912e49c): the game's last trick stays 4.5 s (fast 2.3, slow 6; `?auto=1` keeps 0.7) with the winners' plates glowing gold (`.seatbox.champ`) before the final results sheet; measured 5.7 s phone / 4.5 s laptop in WebKit, no page scroll at 393×659 or 1280×720. Already fine: random first dealer, pace, own stats shown.
- 6+ players: the side "This game" table shows 3-letter names (full name on hover) so all columns fit.
- Score Tricks phase: Next is disabled until tricks add up to the hand size (fewer allowed with Kraken/Whale in play, or with 2 players since the ghost's tricks aren't entered).
- Edge pass choices made without Tim (2026-10-20): 10-card hand in two rows on phone (front row's odds badge moves to the card's bottom); scorekeeper rows at ≤360 px wrap to two lines (name above) and the Bids/Tricks switch narrows; Hint button says "Thinking…" while it works.
- Play layout (2026-10-20, replaces the row layout): one fanned hand (76 px cards on phone, 100 px on laptop); trick cards are anchored in front of each seat (`trickAnchor` in app.js). Phone on its side moves the actions to the right edge. Laptop seats curve down toward the sides.
- Table look choices made without Tim: dark wood; bids as wooden tokens with a black dot for Cannonball; won tricks as mini face-down cards; card names under trick cards dropped except Tigress's "as Pirate/Escape"; deck at the bottom-left; score pad as a tap target at the bottom-right on phone.
- Visibility pass (2026-10-27), choices made without Tim:
  - On an upright phone the deck and score pad sit in the top corners.
  - Trick cards grow up to 104 px on phone and 132 px on laptop.
  - Bid tokens are 22–24 px.
  - Won piles show at most 4 backs plus a white count.
  - Sideways phone: the seats span only the felt, and the buttons take the full right column.
  - The 8-player scoresheet stacks bid/won in each cell and cuts names to 5 letters.
  - The "many" side table starts at 5+ opponents.
  - Assets are ?v=9.
- Study "every hand" reveal is local-only (online it would leak hands).
- The 2025 expansion pack isn't implemented (rules unsettled).
- Sound & effects is a Settings group after "Help while playing"; the "Fast" there is animation speed, separate from Computer speed.
- Improve pass (2026-10-27), choices made without Tim: open on Play (tab order unchanged); a My stats / Daily game / Rules row under the computer setup; achievement names (First mate, Captain, Perfect voyage, Lie low, Siren song, Big haul, Full crew, Hat trick, Daily sailor); Daily = standard 10 rounds vs 3 Medium; record line in the game-over sheet; Undo allowed until the round's results; Settings "Learn" group replaces the inline rules; online games aren't recorded in My stats; number-card colours and textures; spotlight threshold 60 points.
- Wave 3 choices made without Tim: videos picked (publisher, Brimley Games 4-min, Rules Girl/Dice Tower 6-min, GameRules Studio, Taylor's Trick-Taking Table review); setting name "Tap twice to play a card"; Slow = 1.2 s per computer card (2.4 s after a trick); "Change rules" button text; "New" badge wording; Easy fires Cannonball 25% of the time.
- Fit pass (2026-11-27), choices made without Tim: on a short upright phone the back hand row shows a 36 px strip (was 46), the actions row is 38 px, and 6-8 players' held backs are 11 px; `fitTrick` takes the row shape when stacking would give cards under 54 px (`READABLE_TW`), and your slot sits 0.29 of a card below the others (was 0.32); sideways hand cards 52 px with 8 px lift room (`--hlift`; the lift itself stays 16 px); laptop side panel 340 px with 6+ players; score table cells 4 px side padding (1 px for 6+ players at ≤360 px).
- The big celebration fires only when YOU take the Skull King with a mermaid; others' captures get the `capture` sound only.

## NOT verified
- New Hard (2026-12-01): speed on a real iPhone (laptop CPU worst 438 ms a move at 8 players, ×3 for a phone is ~1.3 s; 7 Hard computers bid one after another in one go, as before, so a full 8-seat Hard table can pause ~2-3 s at the deal on a phone); 4-player head-to-head vs old Hard only 22 games; strength under the rule options (Kraken, powers, Rascal, Cannonball) not re-measured; the in-app Hard rows use 34-109 games, not 200.
- On Tim's real iPhone (only WebKit headless at 393 px).
- How the sounds actually sound (synthesised; heard by no one yet). Real audio playback checked only in headless Chrome (`FX.play` returned true for every event).
- Sounds in a real 2-phone online room (checked through `?netlocal=1` only).
- Online with 3+ real people at once and host hand-over when the host closes the tab (online.js handles it; not exercised here).
- 10-card hand on a laptop shorter than 800 px (checked at 1280x800 only).
- Online lobby screen after the design pass (needs a real room; `?netlocal=1` jumps straight into a game).
- Table animations (deal flip, turn-up, trick sliding to the winner) seen only as code and single frames; headless WebKit stalls transitions, so nobody has watched them play smoothly.
- Two-row hand on a real thumb (measured ≥45 px tap strips in WebKit only).
- Online netBusy 6 s release: no test could make the host refuse a move (reasoned fix).
- Wave 3: no video found that teaches only the Kraken/Whale/Loot cards (none checked covers them for sure); "Tap twice" online seen only by code (same myMove path); Hard vs Medium per option measured with 24 games only.
- Left as is (edge pass): online, the round's last trick isn't shown before the next deal (rounds advance at once by design); an online player named "You" or a computer's name reads ambiguously; a scorekeeper tie-break round stays after an earlier round is edited out of the tie (finish it with zeros).
- Real Skull King card size (poker size) is reasoned, not confirmed.
- Visibility pass, still small (measured 2026-10-27): at 320 px with 6–8 players the trick cards are 37 px with a 10.6 px index; the round-10 trick at 393 is 69 px; overlapping trick cards hide each other's bottom index (the top-left one shows); names are cut ("Ed…") in tight seats.
- Improve pass: install to home screen and offline play checked by pwa-check in headless browsers only, not on a real iPhone; the guided first game walked in WebKit to the Scoring step, not to the end; the spotlight seen firing (count) but not watched smoothly; landscape 659x393 not re-checked after this pass; review names are cut to 6 letters ("Edwar").
- The bid "✓" renders as "√" in headless WebKit on Windows (font fallback); expected fine on iPhone.
- Fit pass: checked in headless WebKit/Chromium only; the 36 px back-row strip on an SE and the sideways hand not tried by a real thumb; the 8-player names on a 320 px phone still show only ~5 letters ("Bart…"); the Hint button is 34 px tall (unchanged).
- Reload-with-sheet-open fix checked only via `history.state` after reload, not by pressing Back on a phone.

## Rejected / parked
- ~~Bid-accuracy heatmap~~: needs stored history; hit rate covers it.
- ~~Pass-the-phone~~: hidden hands; online rooms instead.
- ~~2025 expansion cards~~: rules unsettled.
