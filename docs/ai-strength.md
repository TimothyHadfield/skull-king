# Skull King computers: strength

Asked by Tim 2026-12-01: "could you also deploy a bunch of agents to work on making the computers a lot better at the board and card games? I eventually want to make them all basically perfect, but let's just start with very very good for now".

## 1. What "perfect" means here, and is it reachable on a phone
Skull King is a 2-8 player game with hidden hands, a random deal and bidding. "Perfect" would be an equilibrium strategy of a many-player imperfect-information game: nobody has computed one for any game of this kind (Oh Hell, Spades, Skat, Doppelkopf all use search plus learned or hand-made models instead), and it is far out of reach in a browser. Two parts can be made near-exact:
- **One-card rounds and the last trick** are exact already (only one legal plan).
- **The bid** is a pure expectation problem: the best bid is the one with the highest average round score given the hand and how the others play. The closer the simulated table plays to the real one, and the more deals it samples, the closer the bid gets to perfect.
So the practical target is "very very good": sample many plausible deals, play them out with a good model of everyone, and choose by average score.

## 2. Method chosen, and why
Perfect-information Monte Carlo (PIMC) with inference, the method behind the strongest programs in Skat, Doppelkopf and Oh Hell (sources below), made fast enough for a phone:
- **A second, fast round simulator** (typed arrays, bit masks, no allocation per card) with the same rules as `js/engine.js`. `tests/ai.test.js` plays 160 random rounds through both (3-6 players, Kraken/Whale/Loot, both scorings) and checks every trick: winner counts, bonuses, next leader and round score.
- **Many more sampled deals.** The old Hard tried every option in 40 deals using the slow simulator. The new one works to a fixed budget of simulated card plays (160,000 per play decision, 260,000 per bid) and races the options: clearly worse options stop early, close ones get hundreds of deals.
- **Inference from what the seat has seen** (no peeking): each sampled deal respects suits a player has shown out of, and deals are re-weighted by how well each other player's hand fits what they still need (someone who needs 3 more tricks likely holds strong cards; someone at their bid likely holds weak ones). This is the "policy-based inference" / "history filtering" idea from the Skat and Oh Hell papers, in a cheap form.
- **Rollout players** use Medium's card counting (each one sees only its own hand and the played cards). Two knobs for later tuning exist in `PARAMS` (threat from players already at their bid; the ghost's pile counted as one card) but are left at Medium's values: not measured yet.
- **Bid**: the same study as the bid advisor the player sees (`bidStudy`, now on the fast simulator), run as a race with far more deals. So Hard's bid is the advisor's own best bid, measured more precisely. Cannonball: 300-deal study.
- Easy and Medium are unchanged (Medium's Cannonball still uses its old 16-deal study). The bid advisor, hints and study mode now run on the fast simulator (same rules, much faster per deal; sample counts unchanged).
- Fair play: every computer only gets `SK.view(state, seat)`. A test swaps two other players' hidden hands and checks no level's decision changes (it fails when a deliberate peek is put in).

## 3. Sources
- Solinas, Rebstock, Sturtevant, Buro, "History Filtering in Imperfect Information Games" (Oh Hell deal sampling): https://arxiv.org/abs/2311.14651
- Rebstock et al., "Policy Based Inference in Trick-Taking Card Games" (Skat; PIMC and IS-MCTS with inference): https://arxiv.org/abs/1905.10911
- Solinas, "Improving Determinized Search with Supervised Learning in Trick-Taking Card Games" (thesis, U. Alberta): https://era.library.ualberta.ca/items/8c8e38dd-3ee5-4f4f-be23-d69375d4a13f
- Snelleman, Oh Hell (Boerenbridge) agents, rule-based vs Monte Carlo vs MCTS, bidding treated separately (Leiden thesis): https://theses.liacs.nl/pdf/2019-2020-SnellemanT.pdf
- Sievers and Helmert, "A Doppelkopf Player Based on UCT": https://ai.dmi.unibas.ch/papers/sievers-helmert-ki2015.pdf
- Josh Holder, human-level Judgement (Oh Hell) AI: https://josh-holder.github.io/projects/featured/judgement
- No published Skull King program or strength numbers were found (searched 2026-12-01).

## 4. Measured results (2026-12-01, `node tests/arena.js`, standard 10-round games, seats and first dealer rotated, ± = 95% interval)
| Test | Games | Result |
|---|---|---|
| Arena fairness: old Medium vs 3 old Medium | 200 | win share 26.0% ± 6.1 (fair 25%), gap +9 ± 24 |
| **New Hard vs 1 old Hard, 2 players (+ ghost)** | 78 | **win 61.5% ± 10.9**, score 245 vs 197 |
| **New Hard vs 3 old Hard, 4 players** | 22 | **win share 59% ± 21** (fair 25%), gap +104 ± 69, bids hit 69% vs 57% |
| Same deals and seats vs 3 Medium: new Hard minus old Hard (paired) | 47 | **+48 ± 33 points a game**, bids hit +6.0 ± 3.7 points |
| New Hard vs 3 Medium | 109 | win share 78% ± 8 (old Hard 82% ± 10 on 60: both near the ceiling), score 354 vs 74 |
| New Hard vs 3 Easy | 50 | win share 92% ± 8 (old: 86%/200) |
| Medium vs 3 new Hard | 34 | win share 8.8% ± 9.7 (old: 9%/200) |
Bid accuracy (bids hit): new Hard 72-73% vs 3 Medium, old Hard 68.5%, Medium 57%.

Decision time, CPU time on this laptop (best of 2, rounds 7-10, Windows timer steps of 16 ms): play median 16-62 ms, worst 234 / 313 / 391 / 438 ms at 2 / 4 / 6 / 8 players; bid median 16-32 ms, worst 109-391 ms (old Hard's bids were slower: worst 188-578 ms). The page calls it synchronously as before.

## 4b. Expert work (2026-12-15, `docs/expert-computer-plan.md`)
Gate runs on GitHub Actions (`.github/workflows/arena.yml`), merged reports in `docs/strength/`. Frozen Hard = `tests/hard-2026-12.js` (`hard1`, tag `hard@2026-12`). ± = 95% interval; gate seeds start at 1, tuning seeds at 500,000.

| Run | Games | Result |
|---|---|---|
| Phase 0: hard1 vs 3 hard1, 4p | 2,000 | 24.6% (22.7–26.4), fair 25% |
| Phase 0: hard1 vs hard1, 2p | 1,000 | 48.6% (45.5–51.7), fair 50% |
| Phase 0: hard1 vs 5 hard1, 6p | 1,000 | 15.5% (13.3–17.7), fair 16.7% |
| Phase 0 exploiters vs 3 hard1, 4p: zero / over / spoiler / baiter | 1,000 each | 5.3% / 2.6% / 6.6% / 19.4% |
| Phase 1 tuning screen (seeds 500,000+): candidate vs 3 hard1, 4p, 2× budget: + bid model / + inference / + fitted policy | 1,000 each | 34.0% / 33.7% / 41.2% (38.1–44.3) |
| Phase 1 tuning screen: Expert v1.0 config at 1× budget | 1,000 | 41.3% (38.2–44.4), gap +69.6 a game |
| v1.0 gates: 4p / 2p / 6p vs hard1 | 4,000 / 2,000 / 2,000 | 40.4% / 60.6% / 33.5%, but hard1 vs 5 Experts 16.6% (14.9–18.2): **failed** |
| **Expert v1.1 gates** (seeds 10,001+): Expert vs 3 hard1, 4p | 4,000 | **41.6% (40.1–43.2)** |
| Expert v1.1 vs hard1, 2p / vs 5 hard1, 6p | 2,000 each | 61.5% (59.3–63.6) / 32.5% (30.4–34.5) |
| hard1 vs 3 Expert v1.1 (4p) / vs 5 (6p) | 2,000 / 1,000 | 15.8% (14.2–17.4) / 11.2% (9.2–13.2) |
| Exploiters vs 3 Expert v1.1: zero / over / spoiler / baiter | 1,000 each | 3.0% / 0.9% / 4.3% / 14.9% |
| **Expert v2.0 gates** (win-chance scoring; seeds 20,001+): v2.0 vs 3 v1.1, 4p | 4,000 | **29.0% (27.6–30.4)** (fair 25%) |
| Expert v2.0 vs 3 hard1, 4p / vs hard1, 2p / vs 5 hard1, 6p | 4,000 / 2,000 / 2,000 | **45.2% (43.7–46.8)** / 67.9% (65.9–69.9) / 35.4% (33.3–37.5) |
| hard1 vs 3 Expert v2.0 (4p) / vs 5 (6p) | 2,000 / 1,000 | 14.5% (13.0–16.1) / 11.6% (9.6–13.6) |
| Exploiters vs 3 Expert v2.0: zero / over / spoiler / baiter | 1,000 each | 1.7% / 1.5% / 3.7% / 10.7% |
| Phase 3 screens (learned inference vs 3 v1.1, seeds 510,001+): try 1 / try 2 (12 proposals) / bid+need | 2,000 / 2,000 / 1,000 | 23.5% / 25.6% / 25.0%: no gain, dropped |
| **Expert v2.1 gates** (v2.0 + last-tricks search; seeds 30,001+): v2.1 vs 3 v2.0, 4p | 4,000 | **26.6% (25.3–28.0)** (fair 25%) |
| Expert v2.1 vs 3 hard1, 4p / vs hard1, 2p / vs 5 hard1, 6p | 4,000 / 2,000 / 2,000 | **46.3% (44.7–47.8)** / 68.0% (66.0–70.0) / 35.6% (33.5–37.7) |
| hard1 vs 3 Expert v2.1 (4p) / vs 5 (6p) | 2,000 / 1,000 | 14.3% (12.8–15.9) / 12.7% (10.6–14.8) |
| Exploiters vs 3 Expert v2.1: zero / over / spoiler / baiter | 1,000 each | 1.1% / 2.4% / 3.6% / 10.0% |
| **Expert v2.2 gates** (v2.1 + learned rollout choice when leading with no tricks needed; seeds 40,001+ / 50,001+): v2.2 vs 3 v2.1, 4p | 8,000 | **26.4% (25.4–27.3)** (fair 25%) |
| Expert v2.2 vs 3 hard1, 4p / vs hard1, 2p / vs 5 hard1, 6p | 4,000 / 2,000 / 2,000 | **48.4% (46.8–49.9)** / 69.9% (67.9–71.9) / 34.4% (32.3–36.4) |
| hard1 vs 3 Expert v2.2 (4p) / vs 5 (6p) | 2,000 / 1,000 | 13.6% (12.0–15.1) / 8.2% (6.5–9.9) |
| Exploiters vs 3 Expert v2.2: zero / over / spoiler / baiter | 1,000 each | 2.0% / 1.7% / 2.9% / 10.8% |
| **Expert v2.3 gates** (v2.2 + regret-fitted rollout choices; seeds 60,001+ / 70,001+): v2.3 vs 3 v2.2, 4p | 4,000 | **27.1% (25.7–28.5)** (fair 25%) |
| Expert v2.3 vs 3 hard1, 4p / vs hard1, 2p / vs 5 hard1, 6p | 4,000 / 2,000 / 2,000 | **48.6% (47.0–50.1)** / 68.6% (66.6–70.6) / 37.8% (35.6–39.9) |
| hard1 vs 3 Expert v2.3 (4p) / vs 5 (6p) | 2,000 / 1,000 | 12.1% (10.7–13.5) / 8.5% (6.8–10.2) |
| Exploiters vs 3 Expert v2.3: zero / over / spoiler / baiter | 1,000 each | 0.8% / 0.8% / 4.0% / 9.3% |
| **Expert v2.4 gates** (v2.3 + last-tricks search from 5 cards; seeds 90,001+ / 100,001+): v2.4 vs 3 v2.3, 4p | 4,000 | **26.4% (25.1–27.8)** (fair 25%) |
| Expert v2.4 vs 3 hard1, 4p / vs hard1, 2p / vs 5 hard1, 6p | 4,000 / 2,000 / 2,000 | **49.4% (47.9–51.0)** / 71.2% (69.2–73.1) / 38.0% (35.9–40.1) |
| hard1 vs 3 Expert v2.4 (4p) / vs 5 (6p) | 2,000 / 1,000 | 9.3% (8.0–10.5) / 9.6% (7.8–11.4) |
| Exploiters vs 3 Expert v2.4: zero / over / spoiler / baiter | 1,000 each | 1.0% / 2.0% / 2.2% / 8.8% |
| Phase 5 (learned bid model): the net's bid vs a 2,000-deal study, 2,000 fresh hands | | loses 1.37 points a round (needed < 0.5): dropped |

Win-chance scoring (v2.0): every simulated round is scored by 100 × the chance to win the game (each seat's later rounds drawn from Expert self-play histograms of round scores by table size and hand size; exact in the last round) + 0.1 × round points. Calibration on 9,188 held-out self-play games: within 0.9 points per tenth. Details: `docs/expert-computer-plan.md` "Phase 2 results".

## 5. Next step toward perfect
1. Tune the rollout players by self-play (the `PARAMS` knobs, `SK_POLICY` env in Node) with paired runs of 300+ games each: the rollouts are Medium, and the search is only as good as its model of the table.
2. Model opponents' bids better in the bid study (they currently bid like Medium) and learn the inference weights (`INFER`) from arena games instead of hand-set values.
3. Move Hard into a Web Worker so it can think 2-3 s on a phone without freezing; then raise the work budget (more deals per decision) for 8-player tables.
4. Longer term: information-set MCTS for the last 3-4 tricks, or a small learned value net for the rollouts (as in Skat programs).
