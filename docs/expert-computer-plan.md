# Plan: a near-unbeatable Skull King computer (2026-12-15)

## Tim's words
- 2026-12-14: "I don't necessarily mean perfect, I mean virtually as good as you can reasonably get them, and being nearly impossible to have a winning record against in the long run, no matter the human."
- 2026-12-15: "that's awesome. Let's start with Catan and then do Ticket to Ride ans Skull king. Make a even more in-depth plan for each of them. Maybe look much more into if anyone has done any work with them and if we can use any of it. Really start to thing about how we can build the AI and what we should do with each step."
- 2026-12-15: "don't stop working. you made a plan and you know what our goals are so just keep working until you can't anymore. If you can, go ahead and start doing the same process (plan, research, build, train, etc.) with the other games we planned aswell (ticket to ride, skull king)"
- Earlier (another chat): "using other github code is a useful process for going very far without much more."

**Status (2026-12-16):** phases 0–1 shipped (v1.1); **phase 2 passed every gate → Expert v2.0** (win-chance scoring); phase 3 (learned inference) dropped after 2 tries; **phase 4 passed every gate → Expert v2.1** (last tricks searched); phase 5 (learned bid model) dropped (misses its 0.5-point bar). All planned phases done. Earlier: phases 0–1 authorized (Tim's 12-15 message above, relayed by the lead). Game #4 of `manager-data/board-games-ai-plan.md`. Decisions already made for all games: new top level **"Expert"** (Easy/Medium/Hard, the bid advisor, Hint and Study untouched); credits for borrowed ideas only in a repo `NOTICE`; Experts never gang up on the human; GitHub Actions for compute (public repo, free), no Kaggle; win-only reward; ship only on gates; knobs (budget, slip, style) + a few saved milestones; build tag per computer seat in the game log; Expert plays as Hard in online rooms in v1.
Reviewed 2026-12-15 by plan-reviewer ("build after fixes"); every blocker, should-fix and nit is folded in below.

## Answer
Keep today's method (sampled deals + inference + playouts), because it is what the best trick-taking programs use, and make it stronger where it is weakest: give Expert its **own config** (so tuning never moves Hard or the advisor), tune its playout players on the fast simulator, model opponents' bids from how Hard really bids, give it a bigger **fixed work budget** in a Web Worker, then judge bids and plays by **chance of winning the game**, then learned inference, a better endgame search and a learned bid model. No usable Skull King AI exists to copy.

## What others have done (and what we take)
Searched 2026-12-15: GitHub "skull king ai/bot/mcts/simulator", "skullking reinforcement", "wizard card game ai", "wizard reinforcement learning", "oh hell ai", "skat ai", "doppelkopf ai", "trick taking reinforcement learning"; web: Wizard RL papers, Oh Hell AI, Spades bidding, alpha-mu, official Skull King app.

| Work | Method | Measured result | License | What we take |
|---|---|---|---|---|
| tintamaria95/skull_king_mcts (2023) | IS-MCTS, Python notebook; skips Mermaid/King bonuses | none published | **none** | Nothing (rules incomplete) |
| Blaque2pi/SkullKingAI (2024) | tabular Q-learning, Python | none; table not shipped | **none** | Nothing |
| eliot-christon/skull-king-bots (2025) | Random, Proba, Genetic, TrickCompletion bots, Python | none | Apache-2.0 | Bot ideas as exploiter/sparring styles (rewritten in JS, credit in NOTICE) |
| AntonioAlgaida/SkullKingAI (2026) | LLM agents + rule notes | none vs search bots | MIT | Nothing (needs an LLM) |
| DjuloFyro Skull-King-Simulator; official Grandpa Beck's app | strong-card vs random bidder (1,000 8p games); no official digital game with computers found | strong-card bidder wins | none | Nothing |
| Wizard DQN, arXiv 2205.13834 | two linked POMDPs (bid, play), DQN; LSTM and tree search tried | bids hit 66–87% in self-play; beats random + rules; LSTM/tree did not help | paper CC BY | Bid-net inputs/outputs shape; warning that learning alone is weak |
| campbellsoup37/OhHell (Java) | 2 nets estimating "chance this card wins a trick" | "mid 300s" scores after a few thousand games (vs humans ~200, anecdotal) | **none** | Idea: per-card trick-win net as a bid feature. No code |
| josh-holder JudgmentBot (Oh Hell) | bid net + trick-eval net + action net, imitation then A3C | beat its heuristic; "not superhuman, likely exploitable" | **none** | Bid-net inputs (others' bids, zero bids). No code |
| Snelleman, Leiden thesis (Oh Hell) | rules vs Monte Carlo vs MCTS, bidding separate | MC/MCTS beat rules | thesis | Bidding as its own study (we do this) |
| Rebstock et al. 2019 (Skat, arXiv 1905.10911) | policy-based inference inside determinized search (Kermit) | "vastly improves inference", raises Kermit's strength (numbers in PDF, not read) | paper | Weight sampled deals by how likely each player's real plays were under a policy model (phase 3) |
| Solinas et al. 2023 (Oh Hell, arXiv 2311.14651) | MCMC sampling of consistent histories | 400 samples ≈ exact on value estimates; no win rates | paper | Sampler for late-round deals (phase 3) |
| Cazenave & Ventos αμ (bridge, arXiv 1911.07960) | search that fixes PIMC's strategy fusion / non-locality | beats PIMC at bridge card play | paper | αμ over sampled worlds for the last 3–4 tricks (phase 4) |
| SkatZero (MIT) / DouZero (Apache-2.0) | Deep Monte Carlo self-play, 6-layer MLP + LSTM | SkatZero beat Kermit over 10,000 games (27.1 vs 25.1 SF pts) | MIT / Apache | Proof a pure net can win, but needs millions of GPU games; parked |
| Bidding in Spades (arXiv 1912.11323); lorserker/ben (bridge, GPL-3.0) | MC bid study; nets + solver | beat rule bidders; strong bridge robot | paper; GPL | Nothing new; no GPL code |

Bottom line (documented): nobody has published a strong Skull King computer. The strongest trick-taking programs (Kermit, Oh Hell/Spades bidders) are **search with inference**, which is what Hard already is; learned nets help as speed-ups and priors.

## Evidence (graded)
| Fact | Grade |
|---|---|
| Full engine headless, 4 players, Medium bots: **10.8 games/s**; 2p 30.8/s; 8p 4.8/s | measured 2026-12-15, throwaway script, 1 process, laptop |
| All-Hard games: **9.7 s/game at 4p** (5 games), **3.0 s/game at 2p** (7 games); 6p: see Phase 0 results | measured, same script |
| ai.js fast round simulator: **1.4M (2p+ghost) – 2.6M (6p) simulated card plays/s, 43k–59k full 10-card rounds/s** | measured via `bidStudy`, 3,000 deals × 11 bids |
| Hard 12-01: 61.5% ± 10.9 vs old Hard (78 games 2p); 59% ± 21 vs 3 old Hard (22 games 4p); worst move 234–438 ms laptop; PARAMS never tuned (the "tuned by self-play" comment in ai.js was stale; fixed in phase 0) | measured 12-01, `docs/ai-strength.md` |
| `PARAMS` / `INFER` / `HARD` were module-wide objects shared by Hard's play and bid search, the bid advisor, Hint and Study, and Node env overrides changed every seat | documented (code, ai.js before phase 0) |
| All computer bids at the deal run one after another in one synchronous loop (app.js `schedule`): 7 Hard bids at 8p ≈ 7 × up to 391 ms on the laptop, ~3× that on a phone (reasoned) | documented (code) + measured per-bid times |
| Bids are simultaneous (engine `whoActs` returns every unbid seat), so bids reveal nothing at bid time; they are known during play | documented (code) |
| Hard's playouts are not "all-seeing": each playout player sees only its own hand, so PIMC's strategy-fusion flaw is small here; the weak parts are the playout players (Medium) and the hand-set inference weights | reasoned from code |
| Hard picks the bid with the best **average round points**, not best chance to win the game; opponents in its bid study bid like Medium (`mediumBid`), not like the real table | documented (code, `searchBid`, `bidDeal`) |
| A full 4-player deal has ≈ 3.6 × 10^11 hidden layouts in round 10, so "enumerate every deal" is impossible on a phone | reasoned (multinomial count) |
| GitHub Actions: public repo free, 20 concurrent jobs, 6 h a job, 4 vCPU Linux runners; repo `TimothyHadfield/skull-king` is **PUBLIC**; a Node process uses one core, so a job runs 4 processes | visibility measured (`gh repo view`); runner size from GitHub docs + Catan's phase 0 (4 procs/job measured there) |

## Lessons from the failed Bank AI (applied)
1. **Rewarded points, not wins** → from phase 2 every decision is scored by game-win chance. Phase 1 still scores round points (as Hard) and must win on games anyway.
2. **Trained vs a few fixed bots** → arena opponents are a mix: frozen Hard, tuned self and exploiter styles. (The review's other half of this lesson, "no shared mutable objects", is fixed by per-level configs; see below.)
3. **Too few games** → game counts fixed in advance per gate (below), on Actions.
4. **Learning where search fits better** → search stays the core; learning only tunes it or replaces slow parts.

## What exists today
Easy / Medium / Hard; `tests/arena.js` (frozen 12-01 pre-pass computers as `base`; `--out`, `--merge`, `--paired` exist and are reused, not rebuilt), `tools/strength.js`, `tools/variant-ladder.js` (13 rule variants). Rules: Kraken, White Whale, Loot, pirate powers (Rosie, Bendt, Rascal bets 0/10/20, Harry ±1, Juanita), Rascal scoring + Cannonball, 2-player ghost, 2–8 players, 7 schedules. The bid advisor runs the same `bidStudy`. Hard runs on the main thread (no Worker). Levels are hard-coded in three places on the page (app.js `setupOk` line 64, the level buttons line 1137, the strength table ~647) and in `js/skprofile.js` (`LEVELS`, `RANK`, the Captain achievement).

## How Expert decides
- **Own config, never shared.** `AI.CONFIG.hard` holds Hard's values exactly as on 12-15 (rollout policy, inference, work budget); the advisor, Hint and Study read `AI.CONFIG.hard` too (unchanged behaviour). `AI.CONFIG.expert` is a separate object; tuning and the Node env override `SK_EXPERT` (JSON) touch only it. Search functions take the config as an argument, so two seats with different configs can share one process. Every arena row carries the seat's **build tag and config hash**. Proof that Hard did not move: a move-for-move test against a frozen copy (`tests/hard-2026-12.js`).
- **Seat view only.** Expert gets `SK.view(state, seat)` and nothing else. It **never reads `players[].kind`, `name` or `level`** (the view still carries them, engine.js 504); a test swaps those labels between seats and checks no Expert decision changes. Expert joins the no-peek test (hidden hands swapped → same decision).
- **Never gangs up.** Expert scores only its own result (round points in phase 1, its own win chance from phase 2). It never targets a seat by kind; any "spoil the leader" effect comes from its own win chance and applies to every seat alike, human or computer. The real-table gate (below) measures what a lone non-Expert seat suffers.
- **Play:** Hard's race over sampled worlds (same worlds for each option, clearly worse options stop early), with Expert's tuned rollout policy, tuned inference (σ, floor) and Expert's work budget.
- **Bid:** the same race over bids, but opponents in each sampled deal bid by a **defined opponent bid model**: `bid = clamp(round(w · x))`, x = the hand's card counts (Skull King, mermaids, pirates, escapes, Kraken, Whale, black 1–7/8–11/12–14, coloured 1–7/8–10/11–12/13/14, hand size, 1), one ridge-regression weight row per (player count, hand size 1–3/4–6/7–10), fitted to 30,000 bids frozen Hard really made on random hands (`tools/fit-oppbid.js`, seeds ≥ 1,000,000; held-out quarter: mean error 0.30–0.50 of a trick vs Medium's model 0.60–1.81). A first try, `round(a · expected tricks + b)`, fitted worse than Medium's model (expected tricks are near 0 for most 4p+ hands) and was dropped. Replaces `mediumBid` only inside Expert's study; the advisor keeps Medium's model.
- **Inference:** the same model reads a hand in play: a player who still needs k tricks with L cards left most likely holds a hand that model would bid k on in an L-card round (σ 0.9, floor 0.02, 5 tries a world; chosen by `tools/infer-fit.js`, which scores how much more weight the true hidden hands get than random ones).
- **Cannonball:** Expert's bid study at its own budget. **Pirate abilities:** Hard's rules in v1 (sampled-study abilities move to phase 2 with win-chance scoring); spot-checked under the powers variant.
- **Fixed work budget per player count** (see Budget below), the same in tests, on Actions and on the page; the page's time cap is only a safety net.

## Budget and speed (fixed work, not time)
- Unit: **simulated card plays per decision** (Hard: 160,000 a play, 260,000 a bid). Expert's budget = `m(n) ×` Hard's, one multiplier per player count n, chosen as the **smallest that passes the gates**. Same budget everywhere, so arena numbers are what Tim faces.
- Phase 0 measures the 1× / 2× / 4× cost curve (ms per decision, per player count) before any budget is chosen.
- **Web Worker** on the page: the page asks the worker; a reply is used only if `PLAY.gen` and the state are unchanged (drops late replies after Undo / Leave / New). At the deal every computer bid is asked for **at once, in the background, while you choose your own bid** (bids are simultaneous), and applied when ready. Fallback to Hard on worker error or timeout. Safety-net cap: 4 s a decision (best option so far).
- **Speed gates (phase 1):** worst single play ≤ 1.5 s and **worst wait at the deal** (deal shown → every computer bid in, 7 Expert bids at 8p) ≤ 3.0 s, measured in headless WebKit at 393 px on the laptop (stand-in), plus a `speed.html` page Tim can open on his iPhone for the real number (not a blocking gate: it needs his tap).

## Knobs, styles, milestones (built in from phase 1)
What reaches the menu is Tim's call; nothing on the site changes from this.
- **Knobs:** `budget` (multiplier), `slip` (chance of the 2nd-best option, scaled by how little it loses; 0 at max difficulty), `style`. Max difficulty = full budget, slip 0, neutral.
- **Styles (later):** *bold bidder*, *cautious bidder*, *spoiler* (likes breaking others' bids, every seat alike), *Pirate hoarder*; as nudges to the rollout policy / bid model, never a change to the win-only reward. Styles join the exploiter tests.
- **Milestones:** `tests/hard-2026-12.js` (frozen Hard) + one config file per shipped Expert version in `docs/strength/milestones/` (configs are tiny JSON). `tests/arena.js` can load any of them.

## Tracking
1. **Build tag per computer seat**, e.g. `expert@v1.0/b2/s0/neutral` (version / budget multiplier / slip / style), `hard@2026-12`; in every arena row and, on the page, in the game log through the `_profile` kit's optional per-game build field if the kit has one (kit files are never edited here; if it has none, the tag goes in this game's `details` and the kit change is flagged to the lead).
2. **Computer scoreboard:** each gate run writes `docs/strength/<date>-<what>.json` (table, tags, config hashes, games, wins per seat, 95% interval, seeds, commit) + a line in `docs/ai-strength.md`.
3. **Tim vs computer:** his game log by level/build vs fair share (shows on the site only as Tim decides).

## Derived inputs (hand-made features, for the learned models of phases 3 and 5)
Decision (2026-12-15, after Tim asked whether feeding odds helps): every learned model gets **raw state plus derived numbers the site already computes**, from the site's own functions so inputs match what's played. Exact facts go in as they are; heuristic scores go in as "opinion" inputs the model can overrule. Costs per evaluation on the laptop (measured 2026-12-15; phone ≈ ×3, reasoned).

| Input | Kind | Source in code | Cost |
|---|---|---|---|
| Raw: own hand, cards played by whom, trick so far, bids, tricks won, seat/leader, player count, round size, rule options, scores | exact | view | ~0 |
| Suits each player is void in (failed to follow) | exact | `voids` in the view | ~0 |
| Specials still out (Skull King, Mermaids, Pirates/Tigress, Kraken, Whale, Escapes/Loot) and high cards per suit | exact | `countsOf` / `copyCounts` | < 1 µs |
| Bids vs tricks so far, tricks still needed per player, score gaps to each player and rounds left | exact | state | ~0 |
| Per-card chance to win a trick given unseen cards (card counting) | opinion | `cardOdds` / `pWin` | **11 µs** whole hand |
| Expected tricks from the hand; Medium's bid | opinion | `expectedTricksCounts`, `mediumBid` | **6 µs**, 3.5 µs |
| Bid advisor's trick odds per bid (200-deal study) | opinion | `bidStudy` | **55 ms**: once per bid decision only; 20 deals for training labels |

**Ablation (phases 3 and 5):** same compute and training games, with vs without derived inputs; compare arena strength (paired, 4,000 games) and held-out error vs games seen. Keep the better one; drop any input that costs phone time without a measured gain.

## Gates (every phase; counts fixed before the run, no retry-until-pass)
- **Seeds:** tuning and fitting use seeds ≥ 1,000,000 (fast simulator) and arena seeds 500,000+; **gate runs use arena seeds starting at 1**, never used for tuning.
- **Strength:** 1 Expert vs n−1 hard1, 95% interval **lower bound > fair share**: 4p 4,000 games (one extra wave to 8,000 only if the first wave's point estimate is above fair share, then stop); 2p 2,000 games (wave to 4,000); 6p 2,000 (wave to 4,000).
- **Real table:** one hard1 vs n−1 Experts, **upper bound < fair share**: 2p is the mirror of the 2p strength run; 4p 2,000 games (wave to 4,000); 6p 1,000 (wave to 2,000).
- **Exploiters:** each exploiter vs 3 Experts at 4p, 1,000 games, **upper bound < 25%**; baselines (each vs 3 hard1) measured in phase 0.
- **Fair play:** no-peek test incl. Expert; label-swap test; Hard move-for-move = frozen copy.
- **Speed:** as in Budget above.
- **If a gate fails:** research how others did that step (sources recorded here), try at most 2 principled changes, re-run with fresh gate seeds; if it still fails, report honestly and ship nothing.

## Phases (each ships on its own, or ships nothing)
**0. Bench.** Per-level configs (above) with the Hard move-for-move test; freeze Hard as `tests/hard-2026-12.js` (`hard1`); arena: `hard1` source, `expert` level, exploiter levels, per-seat build tag + config hash, `--procs` (local ≤ 2, Actions 4 a job), JSON summary per job, merge of job files (reusing `--out`/`--merge`/`--paired`); `.github/workflows/arena.yml` (workflow_dispatch + `arena-run/<name>` branch trigger, ≤ 10 jobs, 4 processes a job, merged report). Exploiters: **zero** (always bids 0, plays like Hard to duck), **over** (Hard's bid + 1), **spoiler** (Hard, but once it has its bid it feeds tricks to the score leader if the leader is at its bid, or takes tricks from a leader who still needs them), **baiter** (Hard, but leads a Pirate/Tigress in the first 3 tricks when it can). *Measured:* hard1 vs 3 hard1 fair split (4p 2,000 games; 2p and 6p 1,000 each), 6p game time, exploiter baselines (1,000 each vs 3 hard1), runner speed, the 1×/2×/4× cost curve. *Done when:* hard1's split covers fair share and the numbers are recorded in "Phase 0 results".

**1. Expert v1 (tuned search + Worker).** Expert config: tuned rollout policy (8 knobs) and inference (σ, floor), the fitted opponent bid model, budget m(n). **Tuning:** rollout knobs by SPSA on the fast simulator first (objective: round points of the candidate seat vs default-policy seats with Hard-like bids, ≥ 200,000 rounds per evaluation, seeds ≥ 1,000,000), then one arena confirm on fresh seeds (1,000 paired games: continue to the gate only if the paired gain is not negative; otherwise keep Hard's policy). Budget: smallest m from {1, 2, 4} whose 4p arena (1,000 games, tuning seeds) is at least the 4× result within noise. *Done when:* every gate in "Gates" passes. Then the site work below ships.

**2. Win-chance scoring.** A small table/logistic model: chance to win the game from (my score − best other, − mean others, rounds left and their sizes, player count), fitted on ~200,000 simulated **Expert self-play** games (not Medium-style), with calibration checked on held-out Expert games. Bids, Cannonball, Rascal bets, the other pirate abilities and plays maximise average win chance over the sampled deals. *Done when:* predicted vs actual within 3 points per tenth on 10,000 held-out games, and all phase-1 gates pass again vs phase-1 Expert as well as vs hard1 (paired gain clear of 0 over 4,000 games).

**3. Learned inference.** Replace the hand-set "needs tricks → strong hand" weight with a model of P(each card group in each hand | their bid, tricks still needed, cards played, cards not followed), fitted on millions of simulated Expert rounds (Rebstock-style); late-round deals by history filtering (Solinas). *Done when:* true hidden hands get higher likelihood than today's weighting on held-out rounds, and the arena gain vs phase 2 is clear; derived-inputs ablation recorded.

**4. Last tricks by αμ over sampled worlds.** With ≤ 3–4 cards each, run αμ-style search (one move chosen jointly across worlds) over a fixed number of sampled worlds consistent with the inference (exact enumeration is impossible: ≈ 3.6 × 10^11 deals). *Done when:* arena gain vs phase 3 clear, speed gates still pass.

**5. Learned bid model.** A ~20k-weight net (hand features, seat position, player count, rule options, score situation) predicting the trick distribution for each bid, trained on ~1M hands labelled by the phase-2 study (~200 deals each). Used to start the bid race and, if Tim says yes, to make the advisor instant. *Done when:* the net's bid loses < 0.5 points a round vs the long study on 20,000 held-out hands, ≤ 200 KB, and Expert with it is not weaker (paired, 4,000 games); derived-inputs ablation run and the better version kept.

## Site work to ship Expert (phase 1, only after the gates pass)
- Level buttons and `setupOk` (app.js 64, 1137) accept `expert`; the "How strong?" table gets Expert rows from the gate runs.
- `js/skprofile.js`: `LEVELS` gets Expert (rating from the measured win share vs Hard, same formula as the others), `RANK.expert = 3`; without it an all-Expert table rates as null and breaks the challenge log. **Captain** ("Win against Hard") counts a win at a Hard **or** Expert table (plainest option that keeps it working; whether Expert gets its own achievement is Tim's call).
- Online: an `expert` seat in an online room plays as Hard (`skgame.js` 60 maps it; today an unknown level silently plays Medium through ai.js 967).
- Worker path in `schedule()`: async bids for all computer seats at the deal, async plays, `PLAY.gen` + state check on every reply, Hard fallback.
- `sw.js` / pwa `data-extra` lists the worker file so it works offline (kit copy: only the game's `data-extra` attribute in index.html changes, not the kit files).
- Build tag in the game log; milestone config file; `speed.html`; `?v=` bumps.

## Phase 0 results (measured 2026-12-15; Actions run 49528880235 at 8d3684a, merged in `docs/strength/2026-12-15-phase0-bench.json`)
- **Hard move for move = frozen copy:** `tests/hard-frozen.test.js` (3 whole games incl. 2p ghost, powers, Kraken/Whale, Loot, Rascal + Cannonball, 6p mixed levels; bid advisor; Hint/Study) passes on the refactored ai.js and failed (3 of 5) when one rollout knob moved 1 → 0.97.
- **Fair split, frozen Hard vs frozen Hard** (gate seeds 1+): 4p **24.6%** (22.7–26.4, 2,000 games), 2p **48.6%** (45.5–51.7, 1,000), 6p **15.5%** (13.3–17.7, 1,000; fair 16.7). Every interval covers fair share. Bids hit 58% (4p/2p), 65% (6p).
- **Game time (Actions, CPU seconds a game, all Hard):** 2p 2.8, 4p 7.2, 6p 13.3. Runner ≈ 1.35× this laptop per process (4p: 7.2 vs 9.7 s); 4 processes a job; jobs sometimes wait 5–10 min for a runner (other projects share the account's 20).
- **Exploiter baselines vs 3 frozen Hard (4p, 1,000 games each):** zero-bidder 5.3% (3.9–6.7), over-bidder 2.6% (1.6–3.6), spoiler 6.6% (5.1–8.1), baiter 19.4% (16.9–21.9). None beats Hard; the baiter is the only one close.
- **Cost curve of Expert's search (Node, this laptop, 1 game of positions per size; ms):**

| players | budget | play median | play 95% | play worst | bid worst | deal wait (n−1 bids in a row) |
|---|---|---|---|---|---|---|
| 2 | 1× / 2× / 4× | 26 / 15 / 11 | 93 / 175 / 374 | 100 / 218 / 409 | 66 / 7 / 157 | 66 / 7 / 157 |
| 4 | 1× / 2× / 4× | 23 / 20 / 31 | 99 / 245 / 456 | 107 / 298 / 516 | 128 / 193 / 364 | 275 / 401 / 466 |
| 6 | 1× / 2× / 4× | 29 / 20 / 25 | 125 / 267 / 449 | 162 / 288 / 560 | 155 / 272 / 516 | 489 / 439 / 545 |
| 8 | 1× / 2× / 4× | 67 / 96 / 296 | 137 / 275 / 764 | 143 / 355 / 1114 | 150 / 276 / 826 | 380 / 603 / 1227 |

  Time grows less than the budget (the race drops clearly worse options early). WebKit at 393 px in the Worker (2-worker pool, `speed.html`, Hard's settings at 2×): worst play 1,233 ms, worst 8-player deal wait 494 ms.
- **Finding that drives phase 1:** Hard's bid study assumes the others bid like Medium (expected tricks × 1.15), but frozen Hard actually bids ~3× higher at 4+ players (4p mean 1.56 vs Medium's model 0.52 on the same hands; 30,000 hands). Its inference uses the same scale and is barely informative: log-likelihood ratio of the true hidden hands 0.08 vs 1.20 for a model fitted to Hard's real bids (`tools/infer-fit.js`, 8,328 positions).

## Phase 1 tuning results (tuning seeds 500,000+, 4p, 1 candidate vs 3 hard1, 1,000 games each)
- **How it was tuned (differs from the SPSA plan above):** the opponent bid model is a ridge fit of frozen Hard's real bids on 16 hand features per player count and hand size (`tools/fit-oppbid.js`, 13,000 hands; held-out error 0.30–0.50 tricks vs 0.60–1.81 for Medium's model); inference reuses it (σ 0.9, floor 0.02, 5 tries; `tools/infer-fit.js`); the rollout policy was fitted by imitating frozen Hard's plays plus a coordinate search (`tools/policy-fit.js`). SPSA on round points was not run: the arena screen below already showed the models, not the policy or budget, carry the gain.
- **Screen 1 (Actions run 49532070452, at 2× budget unless noted):** hard1 25.6% · budget only 23.9% · + bid model 34.0% · + inference 33.7% · **+ fitted policy 41.2% (38.1–44.3)** · same at 4× 39.7%.
- **Screen 2 (run 49536552892, 1× budget):** all models **41.3% (38.2–44.4)**, gap +69.6 points a game, bids hit 68.1% vs 57.7%; bid model + inference without the fitted policy 35.3% (32.3–38.3).
- **Budget chosen: 1× Hard's work at every player count** (smallest that matches 2× and 4×). Config `expert@v1.0` = `tools/configs/s6-b1-all.json` (same hash, fbd3561e). Speed at 1× on 81 real 4p/8p positions (`tools/speed-positions.json`): WebKit 393 px Worker play median 52 ms, 95% 139, worst 177; worst 8-player deal wait 184 ms (Node: worst play 216, deal wait in a row 157).

## Phase 1 gate results, Expert v1.0 (gate seeds from 1; Actions runs 49542715021, 49542741025, 49549447260 at 43bb5fc; `docs/strength/2026-12-15-p1-gates-*.json`)

| Gate | Games | Result | Needed | Verdict |
|---|---|---|---|---|
| Strength 4p: Expert vs 3 hard1 | 4,000 | **40.4% (38.9–41.9)**, gap +72.9 | lower > 25% | pass |
| Strength 2p: Expert vs hard1 | 2,000 | **60.6% (58.5–62.7)** | lower > 50% | pass |
| Strength 6p: Expert vs 5 hard1 | 2,000 | **33.5% (31.4–35.6)** | lower > 16.7% | pass |
| Real table 2p (mirror of 2p) | 2,000 | hard1 39.4% (37.3–41.5) | upper < 50% | pass |
| Real table 4p: hard1 vs 3 Experts | 2,000 | 17.3% (15.7–19.0) | upper < 25% | pass |
| Real table 6p: hard1 vs 5 Experts | 1,000 + wave 1,000 | **16.6% (14.9–18.2)** | upper < 16.7% | **FAIL** |
| Exploiters vs 3 Experts, 4p: zero / over / spoiler / baiter | 1,000 each | 3.0% / 1.3% / 6.2% / 12.0% (baiter upper 14.0) | upper < 25% | pass |
| Speed (WebKit 393 px Worker, 81 real 4p/8p positions) | | worst play 200 ms, worst 8p deal wait 98 ms | ≤ 1.5 s / ≤ 3.0 s | pass |

**Why 6p real table fails (measured):** Expert's opponent model expects Hard's high bids, so it bids low itself (same hands, 7–10 cards: 6p Expert 0.93 vs Hard 2.10; `bidcmp`, 240 hands per player count). At a table of 5 Experts that model is wrong about everyone, and Expert's edge disappears: a lone Hard is at fair share. Expert's strength so far is mostly exploiting Hard's bidding, which says little about humans, who don't bid like Hard.
**Change 1 (principled, per "If a gate fails"):** fit the opponent bid model on Expert's own bids as well as Hard's (`tools/fit-oppbid.js --bidder expert`, 13,000 hands, seeds 3,000,000+), so Experts read each other. Screened on tuning seeds before any new gate run (runs 49554436236, 49564951354; `docs/strength/2026-12-15-p1-screen3.json`, `-screen4.json`; 1,000 games each):

| Screen | Hard+Expert mix model (s8) | Expert-only model (s9) |
|---|---|---|
| Real table 6p: hard1 vs 5 | 14.8% (12.6–17.0) | **10.3% (8.4–12.2)** |
| Real table 4p: hard1 vs 3 | | 15.0% (12.8–17.2) |
| Strength 4p / 2p / 6p vs hard1 | 4p 40.4% | **41.2% / 60.0% / 33.8%** |

s9 is as strong against Hard and much stronger at its own table, so it became **Expert v1.1** (`expert@v1.1`, hash 4f5da4b0, `docs/strength/milestones/expert-v1.1.json`). All gates re-run on fresh gate seeds 10,001+ (none used before).

**Expert v1.1 gates: ALL PASS** (Actions runs 49639211056, 49639278136 at 747f3cb; `docs/strength/2026-12-15-p1-v11-gates-a.json`, `-b.json`):

| Gate | Games | Result | Needed |
|---|---|---|---|
| Strength 4p: Expert vs 3 hard1 | 4,000 | **41.6% (40.1–43.2)**, gap +79.2, bids hit 68.9% vs 57.7% | lower > 25% |
| Strength 2p | 2,000 | **61.5% (59.3–63.6)** | lower > 50% |
| Strength 6p | 2,000 | **32.5% (30.4–34.5)** | lower > 16.7% |
| Real table 2p (mirror) | 2,000 | hard1 38.5% (36.4–40.7) | upper < 50% |
| Real table 4p: hard1 vs 3 Experts | 2,000 | **15.8% (14.2–17.4)** | upper < 25% |
| Real table 6p: hard1 vs 5 Experts | 1,000 | **11.2% (9.2–13.2)** | upper < 16.7% |
| Exploiters vs 3 Experts, 4p: zero / over / spoiler / baiter | 1,000 each | 3.0% / 0.9% / 4.3% / 14.9% (worst upper 17.1) | upper < 25% |
| Speed (WebKit 393 px, Worker pool 2, 81 real 4p/8p positions) | | worst play 490 ms, median 73, worst 8p deal wait 270 ms | ≤ 1.5 s / ≤ 3.0 s |
| Fair play | | no-peek incl. Expert, label-swap, Hard = frozen copy move for move: pass | |

Profile rating: 1750 + 400·log10(0.416/0.584 × 3) = **1880**.

## Phases 2–4: research checkpoint and build (2026-12-15, branch `expert-phase2`)
- **Phase 2 (win chance), what others did:** Catan's phase 2 (this project family) found a pure win-chance score no better than points and a 50/50 blend better, because its value net was noisy. Here the win model is near exact late in the game (the last round is exact), so the screen tries both pure win chance (points only break ties, weight 0.002) and a blend (0.1 × points). **Model (deviation from "table/logistic" above):** each seat's later rounds are independent draws from how Expert v1.1 scored a round of that size at that table size (10-point histograms per people × cards, from Expert self-play with `tests/arena.js --hist`); the win chance is then exact under that assumption (`winChance` in ai.js, one pass over the summed histogram). Fitted and checked by `tools/win-fit.js`. Rascal scoring keeps round points (no histograms for it yet), so Cannonball is unchanged in practice; pirate abilities keep Hard's rules.
- **Phase 3 (learned inference), Rebstock et al. 2019:** weigh each sampled deal by how likely the others' observed actions are under a model of them. Built as `infer.mode` in ai.js: the bid each player made given its WHOLE hand this round (world hand + cards it played, via the fitted bid model), and each card it played this round replayed with the rollout policy (`replayRound` rebuilds who played what from the view), on top of v1's "needs tricks" weight. Measured offline (`tools/infer-eval.js`; information about the true hidden hands, nats, 16 alternative deals each, higher = better): on 3,059 held-out positions from Expert self-play **v1 0.63 → bid+play+need 1.44**; on 1,609 positions from frozen-Hard tables **0.51 → 1.01** (the "done when" likelihood check passes). Settings chosen on 700 other positions: sigmaB 0.8, floorB 0.005, miss 0.45.
- **Phase 4 (last tricks), Cazenave & Ventos αμ:** with ≤ 4 cards in hand, this seat's later moves are searched over a fixed set of sampled worlds, one move per group of worlds that look the same to the seat (αμ's "same move in every world of an information set"); the others play the rollout policy (`endgame` in ai.js). Changes the chosen card in ~10% of such positions (81 positions checked).

## Phase 2 results: Expert v2.0 (win-chance scoring) PASSES every gate (2026-12-15/16)
- **Win model** (`docs/strength/2026-12-15-p2-win-model.json`): 12,350 Expert v1.1 self-play games (Actions run 49651548602: 4p 8,000, 2p 2,000, 6p 2,000; laptop: 3p 150, 5p 100, 7p/8p 50 each; seeds 600,001+). Held-out calibration (9,188 games not used for the histograms, 330,426 predictions after rounds 1–9): predicted vs actual **within 0.9 points in every tenth** (needed ≤ 3; 10,000 games were planned, 9,188 held out); Brier 0.153 vs 0.181 for an even guess. By table size the worst tenth is off 0.9 (2p), 1.4 (4p), 3.8 (6p, 1,500 games). Shipped table fitted on all 12,350 games (`WIN_PMF` in ai.js, 9 KB).
- **Screen** (seeds 510,001+, `docs/strength/2026-12-15-p2-screen1.json`), candidate vs 3 Expert v1.1, 4p: pure win chance 29.4% (27.5–31.4, 2,000 games; score lower than v1.1, gap −22) · **win chance + 0.1 × points 29.8% (27.0–32.6, 1,000; same score as v1.1)**. The blend wins as often and keeps the points, so it became v2.0 (`expert@v2.0`, hash fa1e5c87, `docs/strength/milestones/expert-v2.0.json`).
- **Gates** (fresh gate seeds 20,001+, commit a8aa681; `docs/strength/2026-12-15-p2-gates-*.json`):

| Gate | Games | Result | Needed | Verdict |
|---|---|---|---|---|
| Head-to-head: v2.0 vs 3 v1.1, 4p | 4,000 | **29.0% (27.6–30.4)** | lower > 25% | pass |
| Strength 4p: v2.0 vs 3 hard1 | 4,000 | **45.2% (43.7–46.8)**, gap +76.4, bids hit 67.6% vs 56.6% (v1.1: 41.6%) | lower > 25% | pass |
| Strength 2p | 2,000 | **67.9% (65.9–69.9)** (v1.1: 61.5%) | lower > 50% | pass |
| Strength 6p | 2,000 | **35.4% (33.3–37.5)** (v1.1: 32.5%) | lower > 16.7% | pass |
| Real table 2p (mirror of 2p) | 2,000 | hard1 32.1% (30.1–34.1) | upper < 50% | pass |
| Real table 4p: hard1 vs 3 v2.0 | 2,000 | **14.5% (13.0–16.1)** | upper < 25% | pass |
| Real table 6p: hard1 vs 5 v2.0 | 1,000 | **11.6% (9.6–13.6)** | upper < 16.7% | pass |
| Exploiters vs 3 v2.0: zero / over / spoiler / baiter | 1,000 each | 1.7% / 1.5% / 3.7% / 10.7% (worst upper 12.6) | upper < 25% | pass |
| Speed (WebKit 393 px, Worker pool 2, 81 real 4p/8p positions) | | worst play 237 ms, median 60, worst 8p deal wait 153 ms | ≤ 1.5 s / ≤ 3.0 s | pass |
| Fair play | | no-peek incl. Expert, label swap, Hard = frozen copy: pass | | pass |

Profile rating: 1750 + 400·log10(0.452/0.548 × 3) = **1910**. Not done in v2.0: Rascal scoring (Cannonball) and pirate abilities still score by round points / Hard's rules (no histograms for Rascal scoring).

## Phase 3 results: learned inference DROPPED (2 tries, no gain in play)
The weighting points much harder at the true hands (held-out 0.63 → 1.44 nats, see the checkpoint above), but the games did not improve. Candidate vs 3 Expert v1.1, 4p, tuning seeds 510,001+ (`docs/strength/2026-12-15-p34-screen1.json`, `-p3-screen2.json`):

| Try | Games | Win share | Gap |
|---|---|---|---|
| 1: bid + play + need, 5 proposals a world | 2,000 | 23.5% (21.7–25.4) | −7.8 ± 7.1 |
| 2a: same, 12 proposals a world (the sharper weights left only 47 distinct worlds in 100 draws vs 80 for v1; 12 proposals: 61) | 2,000 | 25.6% (23.7–27.5) | +3.5 ± 7.1 |
| 2b: bid + need only, 8 proposals | 1,000 | 25.0% (22.3–27.7) | −6.8 ± 10.5 |

No try is clear of v1.1, so phase 3 ships nothing (the code stays, off: `infer.mode` unset). Likely reason (reasoned, not measured): with 1× budget the search is limited by the number of distinct worlds and by the rollout players, not by how well worlds are weighted. Derived-inputs ablation: not run (no learned net was trained in this phase).

## Phase 4 results: Expert v2.1 (last tricks searched) PASSES every gate (2026-12-16)
- **Screen** (candidate vs 3 Expert v2.0, 4p, tuning seeds 520,001+, `docs/strength/2026-12-16-p4-screen1.json`): with ≤ 4 cards, 200 worlds **27.3% (25.3–29.3)**, 2,000 games, gap +9.0 · with ≤ 3 cards, 300 worlds 23.9% (21.3–26.5), 1,000 games. The first became v2.1 (`expert@v2.1`, hash 3b1d1dad, `docs/strength/milestones/expert-v2.1.json`). An earlier screen on the v1.1 base gave 26.4% ± 2.7 (1,000 games).
- **Gates** (fresh gate seeds 30,001+; runs 49709850180 at 7434032 and 49715893066 at 88b7015, same config hash; `docs/strength/2026-12-16-p4-gates-*.json`):

| Gate | Games | Result | Needed | Verdict |
|---|---|---|---|---|
| Head-to-head: v2.1 vs 3 v2.0, 4p | 4,000 | **26.6% (25.3–28.0)**, gap +5.0 | lower > 25% | pass |
| Strength 4p: v2.1 vs 3 hard1 | 4,000 | **46.3% (44.7–47.8)**, gap +78.2, bids hit 67.3% vs 56.3% | lower > 25% | pass |
| Strength 2p | 2,000 | **68.0% (66.0–70.0)** | lower > 50% | pass |
| Strength 6p | 2,000 | **35.6% (33.5–37.7)** | lower > 16.7% | pass |
| Real table 2p (mirror of 2p) | 2,000 | hard1 32.0% (30.0–34.0) | upper < 50% | pass |
| Real table 4p: hard1 vs 3 v2.1 | 2,000 | **14.3% (12.8–15.9)** | upper < 25% | pass |
| Real table 6p: hard1 vs 5 v2.1 | 1,000 | **12.7% (10.6–14.8)** | upper < 16.7% | pass |
| Exploiters vs 3 v2.1: zero / over / spoiler / baiter | 1,000 each | 1.1% / 2.4% / 3.6% / 10.0% (worst upper 11.9) | upper < 25% | pass |
| Speed (WebKit 393 px, Worker pool 2, 81 real 4p/8p positions; 3 runs on the laptop) | | worst play 161–952 ms (median 23–150), worst 8p deal wait 138–348 ms | ≤ 1.5 s / ≤ 3.0 s | pass |
| Fair play | | test suite (no-peek incl. Expert, label swap, Hard = frozen copy) | | pass |

The gain over v2.0 is small (+1.6 points of win share head-to-head) but clear of fair share. The last-tricks search makes the slowest plays slower (worst 952 ms in one WebKit run vs 237 for v2.0; Node arena worst 469 ms at 6p). Profile rating: 1750 + 400·log10(0.463/0.537 × 3) = **1915**.

## Phase 5 results: learned bid model DROPPED (misses the 0.5-point bar; 2 tries + ablation)
Labels: Expert's own bid study (200 deals a hand, every bid; `tools/bidnet-data.js`) on random hands, 2–8 players, every hand size, random seat order and Kraken/Whale/Loot. Actions run 49704830941 (10 jobs, 560,000 hands, seeds 2,000,000+; held-out 20,000 at 4,000,000+; ~2.5 job-hours). Net: `bidNetFeatures` (38 inputs) → 2 hidden ReLU layers → 11 average points per bid + 11×11 trick distributions; trained on the laptop (`tools/bidnet-train.py`, PyTorch CPU, 30 epochs), int16 weights. Check against a **long study (2,000 deals) on 2,000 fresh hands** (seeds 5,100,001+ / 5,200,001+), average points a round the chosen bid loses vs the long study's best:

| Model | Size | Net's bid loses | Net = long study's bid | (200-deal study loses) |
|---|---|---|---|---|
| Try 1: hidden 96 (26k weights) | 69 KB | **1.37** | 87% | 0.18 |
| Try 2: hidden 192 (70k weights) | 187 KB | **1.34** | 88% | 0.18 |
| Ablation, 40,000 laptop hands (seeds 8,000,000+), held-out vs 200-deal labels: with derived inputs (Medium's expected tricks + each card's lead-win chance, 49 inputs) vs raw 38 | 72 / 69 KB | 1.64 vs 1.59 | 83% vs 83% | |

Needed < 0.5 points: no version is close, a bigger net does not help, and the derived inputs add nothing (raw kept in the code). More data helped only slowly (40k → 540k hands: 1.6 → 1.36). So phase 5 ships nothing: the code stays, off (`cfg.bidNet` unset, no weights embedded), and the planned 900,000-hand second labelling run was not spent. The bid study itself stays Expert's bid (deal wait 150–350 ms, well inside the 3 s gate), so the net would only have bought speed, not strength (reasoned).

## Phase 6: Expert Iteration on the table model (planned 2026-12-20, branch `expert-phase6`)
**Lead's brief:** apply the Catan recipe (league games, a learner trained on what the search chose, the search using the learner) under the phone speed limit.

**Research (what Catan and others did):**
- Catan phase 3 trained a value net on 0.7 × winner + 0.3 × the search's value. It gained +1.2 to +2.3 points of win share a round over 4 to 10 rounds.
- Anthony et al. 2017 (Expert Iteration) and AlphaZero train the apprentice on the search's move choice. The apprentice then guides the search.
- In Skull King every phase so far that won did so by **modelling the table better**:
  - phase 1: the opponent bid model plus a rollout policy fitted to Hard;
  - v1.1: the bid model refitted to Expert's own bids.
- The two misses were phase 3 (better world weights) and phase 5 (a bid net that would only have saved time).
- Expert's rollout players are still the 8-knob policy fitted to **frozen Hard's** plays. Expert v2.1 plays very differently (46% vs 3 Hard), so at an Expert table, and against strong humans, its rollouts model the others as Hard.

**Levers weighed:**

| Lever | Phone cost | Expected gain | Verdict |
|---|---|---|---|
| Value net from a mid-round state, replacing rollouts | net forward ≈ rollout cost; the round end is already scored exactly by `winChance` | small: the rollout already reaches the exact round end | not first |
| **Learned rollout policy by ExIt**: a linear softmax policy over ~13 per-card features, split by context (need/must/can-win/no-need × lead/follow), trained on Expert's searched plays from league games | same as today's `choose` (features are the numbers it already computes) | the lever that paid twice before | **first** |
| Refit the opponent bid model and win table on the newest Expert (from the same league games) | none | small, cheap | each round, screened separately |

**Loop, round i:**
1. **League games on Actions** (`net-run/*` → `.github/workflows/net.yml` → `tools/exit-data.js`). Each seat plays the latest Expert with chance 0.75 and frozen Hard otherwise, at least one Expert a game. Tables: 2p 15%, 3p 15%, 4p 40%, 5p 15%, 6p 15%.
2. **What is recorded:**
   - at every Expert play with 2 or more distinct options: the position and the searched choice;
   - every Expert bid: the hand and the bid.
3. **Fit:** `tools/exit-fit.js`, softmax regression, 25% held out. Report the held-out agreement with the search for the fitted policy and for today's.
4. **Screen:** the candidate vs 3 previous best, 4p, 2,000 games on tuning seeds 540,001+. A candidate goes to the gates only if its point estimate is above 25%.

**Gates (as phase 4's; fresh gate seeds 40,001+, counts fixed beforehand):**

| Gate | Games | Needed |
|---|---|---|
| Head-to-head: vs 3 previous version, 4p | 4,000 | lower > 25% |
| Strength vs 3 hard1, 4p / 2p / 6p | 4,000 / 2,000 / 2,000 | lower above fair share |
| Real table: hard1 vs 3 / 5 new, 4p / 6p; 2p is the mirror | 2,000 / 1,000 | upper < fair share |
| Exploiters zero / over / spoiler / baiter vs 3 new | 1,000 each | upper < 25% |
| Speed | WebKit 393 px, Worker pool 2, 81 real positions | worst play ≤ 1.5 s; 8p deal wait ≤ 3 s |
| Full test line | | passes |

**Stop rule:** phase 6 ends after **3 rounds in a row with no shipped gain**, or **60 job-hours** of Actions in total, whichever comes first.

## Phase 6 results (2026-12-20)

**League data, round 1** (Actions run 50598432105):
- 3,000 games, seeds 7,000,000+, 6 jobs, about 13 min each.
- Recorded 306,580 searched plays with 2 or more options, and 73,422 bids.
- How often each rollout choice matches the search's play, on held-out positions:

| Context | Hand-set choice | Learned linear policy |
|---|---|---|
| All | 49.3% | 52.6% |
| Leading with no tricks needed (context 0) | 29% | 51% |

- Refitting the opponent bid model on the real v2.1 bids changed its mean error by under 0.04 tricks, so it was not screened.

**Screens** (candidate vs 3 Expert v2.1, 4p, tuning seeds 540,001+, 2,000 games each):

| Round | Candidate | Win share | Gap |
|---|---|---|---|
| 1 | learned policy in all 8 contexts | **22.4% (20.6–24.2)** | −13.6 |
| 2a | learned only in contexts 0, 2, 3 (the three where agreement rose clearly) | 25.0% (23.1–26.9) | +4.4 |
| 2b | learned only in context 0 (leading, no tricks needed) | **26.9% (24.9–28.8)** | +9.0 |

The learned policy is a better imitator but a worse rollout player in most contexts. This matches the known Monte Carlo finding that a stronger or closer rollout policy is not always a better one (simulation balancing). Only the context where the hand-set rule was furthest from the search paid off.

**Gates for 2b = Expert v2.2** (`expert@v2.2`, hash 15883a76, `docs/strength/milestones/expert-v2.2.json`):

| Gate | Games | Result | Needed | Verdict |
|---|---|---|---|---|
| Head-to-head: v2.2 vs 3 v2.1, 4p (seeds 40,001+; runs 50603721263, 50606238451) | 4,000 + wave 4,000 | first wave 25.8% (24.4–27.2), point estimate above 25% so a second wave was run; **8,000 games: 26.4% (25.4–27.3)**, gap +8.7 | lower > 25% | pass |
| Strength 4p: vs 3 hard1 (seeds 50,001+; run 50608682251) | 4,000 | **48.4% (46.8–49.9)**, gap +88.1, bids hit 68.0% vs 56.0% (v2.1: 46.3%) | lower > 25% | pass |
| Strength 6p | 2,000 | **34.4% (32.3–36.4)** (v2.1: 35.6%) | lower > 16.7% | pass |
| Strength 2p | 2,000 | **69.9% (67.9–71.9)** (v2.1: 68.0%) | lower > 50% | pass |
| Real table 2p (mirror of 2p) | 2,000 | hard1 30.1% (28.1–32.1) | upper < 50% | pass |
| Real table 4p: hard1 vs 3 v2.2 (run 50614880568) | 2,000 | **13.6% (12.0–15.1)** (v2.1: 14.3%) | upper < 25% | pass |
| Real table 6p: hard1 vs 5 v2.2 | 1,000 | **8.2% (6.5–9.9)** (v2.1: 12.7%) | upper < 16.7% | pass |
| Exploiters vs 3 v2.2: zero / over / spoiler / baiter | 1,000 each | 2.0% / 1.7% / 2.9% / 10.8% (worst upper 12.7) | upper < 25% | pass |
| Speed (WebKit 393 px, Worker pool 2, 81 real positions; laptop at 100% load from other agents) | | 3 runs: worst play **968 / 1,286 / 1,142 ms**, worst 8p deal wait 540–807 ms. v2.1 under the same load: 802–890 / 297–450 | ≤ 1.5 s / ≤ 3.0 s | pass (closer to the limit) |
| Full test line + `tests/expert2.test.js` + `tests/hard-frozen.test.js` | | all pass; new test: identity weights play exactly as the hand-set knobs (seen failing under a mutation) | | pass |

**All gates pass: shipped as Skull King Expert v2.2.** Profile rating: 1750 + 400·log10(0.484/0.516 × 3) = **1930**. Reports: `docs/strength/2026-12-20-p6-*.json`.

**Compute so far:** about 15 job-hours of the 60 allowed. Rounds without a gain so far: 1 (round 1).

**Round 3 (v2.2 as latest; league run 50721020333, 3,000 games, seeds 7,100,000+):**
- **Context 0 is converged.** A refit there matches the search 54.0% of the time, against 53.8% for v2.2's own rule, so it was not screened.
- **Win table from 6,000 league games: no change.** Held-out Brier is 0.1508 for both the refit and the shipped table, so it was not screened.

Screens vs 3 v2.2 (4p, 2,000 games, seeds 550,001+; run 50724656541; `docs/strength/2026-12-21-p6-screen3.json`):

| Candidate | Win share | Gap |
|---|---|---|
| 3a: also learned when following with every trick needed | 23.8% (21.9–25.7) | −4.4 |
| 3b: also learned when following with none needed | 22.7% (20.9–24.5) | −14.5 |

**No gain.** Rounds in a row without a gain: 1.

**Round 4 (planned): a value-aware target instead of imitation.**
- The league data now records every option's searched value (100 × win chance + 0.1 × points).
- `tools/exit-fit.js --regret` minimises the expected searched value lost under the softmax, so near-ties cost nothing and big mistakes cost a lot. This is the Monte Carlo "simulation balancing" idea, and it is close to Catan's search-value target.

**Round 4 (league run 50756317901, 3,000 games, seeds 7,200,000+, values recorded):**
- **Held-out lost value per decision** (win-chance points, as the search judged it):

| Policy | Lost value |
|---|---|
| hand-set choice | 1.76 |
| v2.2 | 1.73 |
| regret fit | 1.57 |

- **The regret fit gained most in three contexts:**
  - can't win the trick while leading (6): 3.08 → 2.90;
  - can't win it while following (7): 1.98 → 1.90;
  - can win it while leading (4): 3.07 → 2.88.

**Screens** (vs 3 v2.2, 4p, 2,000 games, seeds 560,001+; `docs/strength/2026-12-21-p6-screen4.json`):

| Candidate | Win share | Gap |
|---|---|---|
| **4a**: v2.2 + regret weights in contexts 4, 6, 7 | **27.8% (25.8–29.7)** | +14.0 |
| 4b: regret weights in every context | 26.1% (24.1–28.0) | +1.0 |

**Gates for 4a = Expert v2.3** (`expert@v2.3`, hash efe3885c, `docs/strength/milestones/expert-v2.3.json`):

| Gate | Games | Result | Needed | Verdict |
|---|---|---|---|---|
| Head-to-head: v2.3 vs 3 v2.2, 4p (seeds 60,001+; run 50764821455) | 4,000 | **27.1% (25.7–28.5)**, gap +9.1 | lower > 25% | pass |
| Strength 4p / 6p / 2p vs hard1 (seeds 70,001+; run 50773414937) | 4,000 / 2,000 / 2,000 | **48.6% (47.0–50.1)** / **37.8% (35.6–39.9)** / **68.6% (66.6–70.6)** | above fair share | pass |
| Real table 2p (mirror of 2p) | 2,000 | hard1 31.4% | upper < 50% | pass |
| Real table 4p / 6p: hard1 vs 3 / 5 v2.3 (run 50784501907) | 2,000 / 1,000 | **12.1% (10.7–13.5)** / **8.5% (6.8–10.2)** | upper < fair share | pass |
| Exploiters vs 3 v2.3: zero / over / spoiler / baiter | 1,000 each | 0.8% / 0.8% / 4.0% / 9.3% (worst upper 11.1) | upper < 25% | pass |
| Speed (WebKit 393 px, Worker pool 2, 81 positions, 3 runs) | | worst play 355 / 674 / 802 ms, worst 8p deal wait 383–494 ms | ≤ 1.5 s / ≤ 3.0 s | pass |
| Full test line + expert2 + hard-frozen | | all pass | | pass |

**All gates pass: shipped as Skull King Expert v2.3.** Profile rating: 1750 + 400·log10(0.486/0.514 × 3) ≈ 1931, rounded to **1930** (unchanged). Reports: `docs/strength/2026-12-21-p6-*.json`.

**Compute:** about 31 job-hours of 60. Rounds in a row without a gain: 0 (round 4 shipped).

**Round 5** (v2.3 as latest; league run 50797423427, 3,000 games, seeds 7,300,000+):
- **Contexts 4, 6, 7 are converged.** A refit does not lower the lost value: 2.58 / 2.74 / 1.80 for v2.3, 2.62 / 2.77 / 1.80 refitted.
- **Where the refit did lower it:**

| Context | v2.3 | Refit |
|---|---|---|
| 2 | 1.50 | 0.56 |
| 3 | 0.85 | 0.48 |
| 1 | 0.55 | 0.49 |
| 5 | 3.15 | 3.06 |

- **Screens** (vs 3 v2.3, 4p, 2,000 games, seeds 570,001+; `docs/strength/2026-12-21-p6-screen5.json`):

| Candidate | Win share | Gap |
|---|---|---|
| 5a: + contexts 2, 3 (every trick needed) | 26.6% (24.6–28.5) | +1.2 |
| 5b: + contexts 1, 5 | 23.5% (21.7–25.4) | −7.7 |

- **Head-to-head gate for 5a** (seeds 80,001+, run 50805991097): **24.6% (23.3–26.0)** over 4,000 games. The point estimate is below fair share, so there was no second wave.
- **No gain.** Rounds in a row without a gain: 1. Compute is about 37 job-hours.

**Round 6 (running): a richer apprentice.**
- Four more features per option: threat still to play after this seat, need fraction, cards left, and win chance × threat.
- Policies of length 8 + 8 × 19 use them. v2.3's 15-weight layout plays move for move as before (17,660 positions checked).
- It is fitted with `--regret` on new league data, and screened against 3 v2.3.

**Round 6 result** (league run 50811387338, 3,000 games, seeds 7,400,000+):
- The 19-feature fit lowers the lost value no more than the 15-feature fit of round 5: contexts 2 / 3 / 5 at 0.50 / 0.55 / 3.00, against 0.56 / 0.48 / 3.06.
- It is no better than v2.3 in contexts 4, 6, 7: 2.75 / 2.69 / 1.77, against 2.75 / 2.66 / 1.77.
- Round 5's equal offline gain failed its gate, so this was **not screened**. **No gain.** Rounds in a row without a gain: 2.

**Round 7: spend the speed room v2.3 left.** Screens vs 3 v2.3, 4p, 2,000 games, seeds 580,001+ (`docs/strength/2026-12-21-p6-screen7.json`):

| Candidate | Win share | Node worst move |
|---|---|---|
| 7a: 1.5× work budget | 25.9% (23.9–27.8) | 552 ms |
| **7b: last-tricks search from 5 cards in hand** (was 4) | **27.2% (25.2–29.1)** | 490 ms |

**Gates for 7b = Expert v2.4** (`expert@v2.4`, hash 4077bb55, `docs/strength/milestones/expert-v2.4.json`):

| Gate | Games | Result | Needed | Verdict |
|---|---|---|---|---|
| Head-to-head: v2.4 vs 3 v2.3, 4p (seeds 90,001+; run 50821492479) | 4,000 | **26.4% (25.1–27.8)**, gap +6.1 | lower > 25% | pass |
| Strength 4p / 6p / 2p vs hard1 (seeds 100,001+; run 50827027543) | 4,000 / 2,000 / 2,000 | **49.4% (47.9–51.0)** / **38.0% (35.9–40.1)** / **71.2% (69.2–73.1)** | above fair share | pass |
| Real table 2p (mirror of 2p) | 2,000 | hard1 28.8% | upper < 50% | pass |
| Real table 4p / 6p: hard1 vs 3 / 5 v2.4 (run 50836813933) | 2,000 / 1,000 | **9.3% (8.0–10.5)** / **9.6% (7.8–11.4)** | upper < fair share | pass |
| Exploiters vs 3 v2.4: zero / over / spoiler / baiter | 1,000 each | 1.0% / 2.0% / 2.2% / 8.8% (worst upper 10.6) | upper < 25% | pass |
| Speed (WebKit 393 px, Worker pool 2, 81 positions, 3 runs; lighter laptop load than the v2.2 and v2.3 runs) | | worst play 185 / 246 / 194 ms, worst 8p deal wait 181–257 ms | ≤ 1.5 s / ≤ 3.0 s | pass |
| Full test line + expert2 + hard-frozen | | all pass | | pass |

**All gates pass: shipped as Skull King Expert v2.4.** Profile rating: 1750 + 400·log10(0.494/0.506 × 3) ≈ 1937, rounded to **1940**. Rounds in a row without a gain: 0. Compute: about 50 job-hours of 60.

**Phase 6 ends here (budget rule).**
- A shipped round costs about 12 job-hours: screen ≈ 2.3, head-to-head ≈ 1.9, the rest of the gates ≈ 7. Only about 10 of the 60 are left, so no further round can be gated within the limit.
- **Shipped:** v2.2 (learned lead rollouts), v2.3 (rollout weights fitted to lost value), v2.4 (last-tricks search from 5 cards).
- **Net change, as measured against 3 frozen Hard at 4p:** 46.3% → 49.4%. Hard alone at a table of 3 Experts: 14.3% → 9.3%.
- **Open leads if a phase 7 is authorised:**
  - 1.5× budget (screened 25.9% vs v2.3);
  - last-tricks search from 6 cards (speed unmeasured);
  - learned bids, through the same regret target on the bid study's values.
- The 19-feature policy code stays, off.

## Compute (from phase 0's measured speeds; see Phase 0 results)
- Expert at 2–4× Hard's budget: 1 Expert + 3 hard1 ≈ 1.3–2× an all-Hard game; the real table (3 Experts + 1 hard1) ≈ 2–3.5×. Actions runners measured in phase 0.
- Phase 1 gates in total (4p 4,000–8,000, 2p 2,000–4,000, 6p 2,000–4,000, real tables 4p/6p, 4 exploiter tables) ≈ a few hundred CPU-hours at most → several runs of ≤ 10 jobs × 4 processes, spread out.
- Tuning on the fast simulator: minutes per SPSA run on 1–2 laptop processes.

## Expected strength (reasoned)
Phase 1: a few points over Hard (4p ~26–29%, 2p ~52–56%). All phases together maybe **55–60% vs today's Hard at 2p and ~30–33% win share at 4p** (fair 25%). Hard already wins 78% vs 3 Medium. Against humans: likely a long-run losing record for almost everyone at 4p+, but only Tim's game log proves it.

## How this could be wrong
- **Luck caps it.** Skull King has heavy deal luck; 4,000 games resolve about ±1.3 points at 4p, so a real +1 point gain can fail the gate.
- **Self-play blind spots.** Tuning against itself can make it predictable to people who spoil bids or bait; the exploiter set is there for that, but humans invent new tricks.
- **Phone speed is estimated** from laptop WebKit (×3 guess); `speed.html` on the iPhone is the real check.
- **Rule variants**: tuning on base rules may not carry over to Kraken/Whale/Loot/powers/Rascal; spot-check each with 1,000 games.

## Deliberately NOT planned
Copying unlicensed code (skull_king_mcts, SkullKingAI, OhHell, JudgmentBot). GPL code (ben). LLM players. A DouZero-scale net. Paid compute or GPUs. Replacing Hard. A real Expert in online rooms in v1. Any advisor UI change without Tim.

## Questions for Tim (recommended answers, already acted on)
a. Name of the new top level? · **"Expert"** (yours to change).
b. Should the bid advisor use the new model once it wins (same screen, better numbers)? · recommended **yes**, no layout change; not done until you say so.
c. Credit line? · **repo only** (a NOTICE listing the papers and the Apache-2.0 bot ideas), nothing on the site.
d. Measuring and tuning on free GitHub Actions? · **yes**.
e. Captain achievement: counts wins vs Expert tables too (plainest); a separate Expert achievement is your call.
