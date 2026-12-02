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

## 4. Measured results
(see below)

## 5. Next step toward perfect
(see below)
