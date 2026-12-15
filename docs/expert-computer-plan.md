# Plan: a near-unbeatable Skull King computer (2026-12-15)

## Tim's words
- 2026-12-14: "I don't necessarily mean perfect, I mean virtually as good as you can reasonably get them, and being nearly impossible to have a winning record against in the long run, no matter the human."
- 2026-12-15: "that's awesome. Let's start with Catan and then do Ticket to Ride ans Skull king. Make a even more in-depth plan for each of them. Maybe look much more into if anyone has done any work with them and if we can use any of it. Really start to thing about how we can build the AI and what we should do with each step."
- Earlier (another chat): "using other github code is a useful process for going very far without much more."

**Status:** NOTHING IS BUILT. Game #4 of `manager-data/board-games-ai-plan.md`; its shared rule applies (ship only on a clear measured win, ≤ 1–2 s a move on a phone in a Web Worker, exploiter hole check, new top level "Expert", Easy/Medium/Hard untouched).

## Answer
Keep today's method (sampled deals + inference + playouts), because it is what the best trick-taking programs use, and make it stronger where it is weakest: tune the playout players and hand-guessing by thousands of games on free GitHub Actions, judge every bid and play by **chance of winning the game** instead of round points, search the last tricks exactly, and only then add a small learned bid model for speed and the advisor. No usable Skull King AI exists to copy.

## What others have done (and what we take)
Searched 2026-12-15: GitHub "skull king ai/bot/mcts/simulator", "skullking reinforcement", "wizard card game ai", "wizard reinforcement learning", "oh hell ai", "skat ai", "doppelkopf ai", "trick taking reinforcement learning"; web: Wizard RL papers, Oh Hell AI, Spades bidding, alpha-mu, official Skull King app.

| Work | Method | Measured result | License | What we take |
|---|---|---|---|---|
| tintamaria95/skull_king_mcts (2023) | IS-MCTS, Python notebook; skips Mermaid/King bonuses | none published | **none** | Nothing (rules incomplete) |
| Blaque2pi/SkullKingAI (2024) | tabular Q-learning, Python | none; table not shipped | **none** | Nothing |
| eliot-christon/skull-king-bots (2025) | Random, Proba, Genetic, TrickCompletion bots, Python | none | Apache-2.0 | Bot ideas as exploiter/sparring styles (rewritten in JS, credit kept) |
| AntonioAlgaida/SkullKingAI (2026) | LLM agents + rule notes | none vs search bots | MIT | Nothing (needs an LLM) |
| DjuloFyro Skull-King-Simulator; official Grandpa Beck's app | strong-card vs random bidder (1,000 8p games); no official digital game with computers found | strong-card bidder wins | none | Nothing |
| Wizard DQN, arXiv 2205.13834 | two linked POMDPs (bid, play), DQN; LSTM and tree search tried | bids hit 66–87% in self-play; beats random + rules; LSTM/tree did not help | paper CC BY | Bid-net inputs/outputs shape; warning that learning alone is weak |
| campbellsoup37/OhHell (Java) | 2 nets estimating "chance this card wins a trick" | "mid 300s" scores after a few thousand games (vs humans ~200, anecdotal) | **none** | Idea: per-card trick-win net as a bid feature. No code |
| josh-holder JudgmentBot (Oh Hell) | bid net + trick-eval net + action net, imitation then A3C | beat its heuristic; "not superhuman, likely exploitable" | **none** | Bid-net inputs (others' bids, zero bids). No code |
| Snelleman, Leiden thesis (Oh Hell) | rules vs Monte Carlo vs MCTS, bidding separate | MC/MCTS beat rules | thesis | Bidding as its own study (we do this) |
| Rebstock et al. 2019 (Skat, arXiv 1905.10911) | policy-based inference inside determinized search (Kermit) | "vastly improves inference", raises Kermit's strength (numbers in PDF, not read) | paper | Weight sampled deals by how likely each player's real plays were under a policy model (phase 4) |
| Solinas et al. 2023 (Oh Hell, arXiv 2311.14651) | MCMC sampling of consistent histories | 400 samples ≈ exact on value estimates; no win rates | paper | Sampler for late-round deals (phase 4) |
| Cazenave & Ventos αμ (bridge, arXiv 1911.07960) | search that fixes PIMC's strategy fusion / non-locality | beats PIMC at bridge card play | paper | Exact info-set search for the last 3–4 tricks (phase 5) |
| SkatZero (MIT) / DouZero (Apache-2.0) | Deep Monte Carlo self-play, 6-layer MLP + LSTM | SkatZero beat Kermit over 10,000 games (27.1 vs 25.1 SF pts) | MIT / Apache | Proof a pure net can win, but needs millions of GPU games; parked |
| Bidding in Spades (arXiv 1912.11323); lorserker/ben (bridge, GPL-3.0) | MC bid study; nets + solver | beat rule bidders; strong bridge robot | paper; GPL | Nothing new; no GPL code |

Bottom line (documented): nobody has published a strong Skull King computer. The strongest trick-taking programs (Kermit, Oh Hell/Spades bidders) are **search with inference**, which is what Hard already is; learned nets help as speed-ups and priors.

## Evidence (graded)
| Fact | Grade |
|---|---|
| Full engine headless, 4 players, Medium bots: **10.8 games/s** (162 games/15 s); Easy the same (engine cost dominates); 2p 30.8/s; 8p 4.8/s | measured 2026-12-15, throwaway `scratchpad/skspeed.js`, 1 process, laptop |
| All-Hard games: **9.7 s/game at 4p** (5 games), **3.0 s/game at 2p** (7 games) | measured, same script |
| ai.js fast round simulator: **1.4M (2p+ghost) – 2.6M (6p) simulated card plays/s, 43k–59k full 10-card rounds/s** | measured, throwaway `skrollout.js` via `bidStudy`, 3,000 deals × 11 bids |
| Hard 12-01: 61.5% ± 10.9 vs old Hard (78 games 2p); 59% ± 21 vs 3 old Hard (22 games 4p); worst move 234–438 ms laptop; PARAMS never tuned | measured 12-01, `docs/ai-strength.md` |
| Bids are simultaneous (engine `whoActs` returns every unbid seat), so bids reveal nothing at bid time; they are known during play | documented (code) |
| Hard's playouts are not "all-seeing": each playout player sees only its own hand, so PIMC's strategy-fusion flaw is small here; the weak parts are the playout players (Medium) and the hand-set inference weights | reasoned from code |
| Hard picks the bid with the best **average round points**, not best chance to win the game | documented (code, `searchBid`) |
| GitHub Actions: public repo free, 20 concurrent jobs, 6 h a job, 4 vCPU Linux runners; repo `TimothyHadfield/skull-king` is **PUBLIC** | repo visibility measured (`gh repo view`); runner size documented by GitHub, not re-checked today |

## Lessons from the failed Bank AI (applied)
1. **Rewarded points, not wins** → every decision here is scored by game-win chance (phase 2). Score totals: a leader with 4 rounds left should take a safe bid; someone 120 behind needs a risky 10-card bid.
2. **Trained vs a few fixed bots** → arena opponents are a mix: frozen Hard, Medium, tuned self, and exploiter styles.
3. **Too few games** → ≥ 4,000 games per ship decision (2p and 4p), ≥ 2,000 at 6p, on Actions.
4. **Learning where search fits better** → search stays the core; learning only tunes it or replaces slow parts.

## What exists today
Easy / Medium / Hard; `tests/arena.js` (frozen 12-01 pre-pass computers as `base`), `tools/strength.js`, `tools/variant-ladder.js` (13 rule variants); PARAMS / INFER / HARD knobs settable from env in Node. Rules: Kraken, White Whale, Loot, pirate powers (Rosie, Bendt, Rascal bets 0/10/20, Harry ±1, Juanita), Rascal scoring + Cannonball, 2-player ghost, 2–8 players, 7 schedules. The bid advisor runs the same `bidStudy`. Hard is called on the main thread (no Worker).

## Derived inputs (hand-made features)
Decision (2026-12-15, after Tim asked whether feeding odds helps): every learned model here (the bid model above all, also the inference model) gets **raw state plus derived numbers the site already computes**, from the site's own functions so inputs match what's played. Exact facts go in as they are; heuristic scores go in as "opinion" inputs the model can overrule. Costs are per evaluation on the laptop (measured 2026-12-15, throwaway `skfeat.js`; phone ≈ ×3, reasoned).

| Input | Kind | Source in code | Cost |
|---|---|---|---|
| Raw: own hand, cards played by whom, trick so far, bids, tricks won, seat/leader, player count, round size, rule options, scores | exact | view | ~0 |
| Suits each player is void in (failed to follow) | exact | inference code in `worldSampler` | ~0 |
| Specials still out (Skull King, Mermaids, Pirates/Tigress, Kraken, Whale, Escapes/Loot) and high cards per suit | exact | `countsOf` / `copyCounts` | < 1 µs |
| Bids vs tricks so far, tricks still needed per player, score gaps to each player and rounds left | exact | state | ~0 |
| Per-card chance to win a trick given unseen cards (card counting) | opinion | `cardOdds` / `pWin` | **11 µs** whole hand |
| Expected tricks from the hand; Medium's bid | opinion | `expectedTricksCounts`, `mediumBid` | **6 µs**, 3.5 µs |
| Bid advisor's trick odds per bid (200-deal study) | opinion | `bidStudy` | **55 ms**: fine once per bid decision, too slow inside search or for 1M training labels' inputs (use 20 deals there) |

**Ablation (in phases 4 and 6):** same compute and same training games, model with vs without derived inputs; compare arena strength (paired, 4,000 games) and training speed (held-out error vs games seen). Keep the version that measures better; drop any input that costs phone time without a measured gain.

## Options
| | Option | Cost | How it fails |
|---|---|---|---|
| **A** | **Stronger search: tune playouts + inference, win-chance scoring, exact endgame, learned bid model last** | 4–6 sessions; Actions minutes (free) | Gains may be a few points each; luck caps the total |
| B | Pure learned player (SkatZero/DouZero-style self-play net) | Python + torch engine port; millions of games; GPU-scale compute | Port drift; DouZero-scale training is not free-CPU-sized; Wizard DQN only beat rule bots |
| C | Only raise Hard's budget in a Worker | 1 session | Searching harder with Medium playouts hits the same blind spots |

## Recommendation (ranked)
1. **A**, phases below, each shipped only on a measured win.
2. C alone, folded into phase 1 (the Worker is needed anyway).
3. B parked: revisit only if A stalls and a free GPU is ever approved.

## Phases (each ships on its own, or ships nothing)
**0. Bench.** Freeze today's Hard as `hard1` in `tests/`; arena gets a parallel runner (≤ 3 processes locally) and a GitHub Actions workflow (20-job matrix, rows merged as `.jsonl` artifacts). Exploiter bots: always-0 bidder, overbidder, **spoiler** (once made, dumps tricks on the leader to break their bid), **baiter** (leads Pirates early to pull out the Skull King/Tigress), copycat of the computer's own bid style. *Done when:* `hard1` vs 3 `hard1` lands within its interval of fair share at 2/4/6 players over 2,000 games each, and a 4,000-game run finishes on Actions in < 30 min.

**1. Tuned Expert v1 + Worker.** Tune PARAMS (8 knobs) + INFER (σ, floor) by SPSA/CMA with paired seeds on Actions; opponents in the bid study bid like the tuned playout player, not Medium; abilities (Harry, Rascal bet, Bendt, Rosie) chosen by the same sampled study instead of fixed rules. Expert runs in a Web Worker with a ~1 s budget. *Done when:* ≥ 4,000 games each at 2p and 4p (≥ 2,000 at 6p) vs frozen `hard1`, 95% interval clear of 50% / fair share; WebKit at 393 px ≤ 1.5 s worst move at 8p (measured); no exploiter wins above fair share over 1,000 games.

**2. Win-chance scoring.** A small table/logistic model: chance to win the game from (my score − best other, − mean others, rounds left and their sizes, player count), fitted on ~200,000 simulated games and checked for calibration. Bids, Cannonball, Rascal bets and plays maximise average win chance over the sampled deals. *Done when:* predicted vs actual win within 3 points per tenth on 10,000 held-out games, and paired arena vs phase 1 clear of 0 over 4,000 games.

**4. Learned inference.** Replace the hand-set "needs tricks → strong hand" weight with a model of P(each card group in each hand | their bid, tricks still needed, cards played, cards not followed), fitted on millions of simulated Expert rounds (Rebstock-style). *Done when:* true hidden hands get higher likelihood than today's weighting on held-out rounds, and arena gain vs phase 2 is clear; derived-inputs ablation run and recorded.

**5. Exact last tricks.** With ≤ 3–4 cards each, enumerate all deals consistent with the inference and run αμ-style search (one move chosen jointly across worlds). *Done when:* arena gain vs phase 4 clear, worst move still ≤ 1.5 s on WebKit.

**6. Learned bid model.** A ~20k-weight net (hand features, seat position, player count, rule options, score situation) predicting the trick distribution for each bid, trained on ~1M hands labelled by the phase-1/2 study (~200 deals each). Used to start the bid race and, if Tim says yes, to make the advisor instant. *Done when:* the net's bid loses < 0.5 points a round vs the long study on 20,000 held-out hands, ≤ 200 KB, and Expert with it is not weaker (paired, 4,000 games); derived-inputs ablation run and the better version kept.

## Compute (reasoned from the measured speeds)
- One ship test (4,000 games at 4p, ~10 s each with Expert seats) ≈ 11 CPU-hours: **~10 min on Actions** (20 jobs × 4 cores), ~3.5 h on the laptop at 3 processes.
- Tuning (phase 1): ~60 evaluations × 1,000 paired games ≈ 160 CPU-h → **~2–3 h on Actions**, spread over 2–3 workflow runs.
- Win-chance fit: 200k fast-simulator games ≈ minutes. Bid-net labels: 1M hands × ~0.03 s ≈ 8 CPU-h → **< 15 min on Actions**; training a 20k-weight net in plain JS on CPU: < 1 h.

## Expected strength (reasoned)
Each phase +2–5 points of win rate; all together maybe **55–60% vs today's Hard at 2p and ~30–33% win share at 4p** (fair 25%). Hard already wins 78% vs 3 Medium. Against humans: likely a long-run losing record for almost everyone at 4p+, but only Tim's challenge log proves it.

## How this could be wrong
- **Luck caps it.** Skull King has heavy deal luck; even perfect play may only show a few points per phase, and 4,000 games may still not separate them.
- **Self-play blind spots.** Tuning against itself can make it predictable to people who spoil bids or bait; the exploiter set is there for that, but humans invent new tricks.
- **Phone speed is estimated** from laptop Node (×3 guess); measure in WebKit.
- **Runner size and Actions limits** are from GitHub's docs, not re-checked today.
- **Rule variants**: tuning on base rules may not carry over to Kraken/Whale/Loot/powers/Rascal; spot-check each with 1,000 games.

## Deliberately NOT planned
Copying unlicensed code (skull_king_mcts, SkullKingAI, OhHell, JudgmentBot). GPL code (ben). LLM players. A DouZero-scale net. Paid compute or GPUs. Replacing Hard. Expert in online rooms at first. Any advisor UI change without Tim.

## Questions for Tim (recommended answers)
a. Name of the new top level? · recommended: **"Expert"** (yours to change).
b. Should the bid advisor use the new model once it wins (same screen, better numbers)? · recommended: **yes**, no layout change.
c. Credit line? · recommended: **yes, repo only** (a NOTICE listing the papers and the Apache-2.0 bot ideas), nothing on the site.
d. Run the measuring and tuning on free GitHub Actions (public repo, $0)? · recommended: **yes**.
e. Go on phases 0–1? · waiting for your "go".
