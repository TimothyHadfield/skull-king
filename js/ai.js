/* Skull King computer players, bid advisor and hints.
 *
 * Three levels:
 *   easy   - rough bid (off by one a lot), plays by feel (about a third of its
 *            cards are random)
 *   medium - counts the unseen cards: for each card it works out the chance that
 *            nobody still to play holds something that beats it, then plays to
 *            hit its bid (cheapest likely winner when it needs tricks, sheds its
 *            most dangerous safe card when it doesn't)
 *   hard   - Monte Carlo: deals the unseen cards many ways (respecting suits a
 *            player has shown they are out of), plays each option out to the end
 *            of the round with medium players, and keeps the best average score.
 *   expert - the same search with its own config (CONFIG.expert): tuned rollout
 *            players and inference, a model of how the others bid, and a bigger
 *            fixed work budget per player count (docs/expert-computer-plan.md).
 * The bid advisor, Hint and Study use Hard's config (CONFIG.hard). Configs are
 * never shared: tuning Expert can't move Hard or the advisor
 * (tests/hard-frozen.test.js plays Hard move for move against a frozen copy).
 */
(function (root) {
  'use strict';
  const SK = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.SK;
  const { CARDS, resolveTrick, legalFrom, roundScore } = SK;

  // ------------------------------------------------------------ counting
  function newCounts() { return { U: 0, sk: 0, mer: 0, pir: 0, kra: 0, wha: 0, esc: 0, num: new Int16Array(60) }; }
  function addCard(cn, id, d) {
    if (id < 0) return;
    const c = CARDS[id];
    cn.U += d;
    switch (c.k) {
      case 'num': cn.num[c.s * 15 + c.r] += d; break;
      case 'sk': cn.sk += d; break;
      case 'mer': cn.mer += d; break;
      case 'pir': case 'tig': cn.pir += d; break;
      case 'kra': cn.kra += d; break;
      case 'wha': cn.wha += d; break;
      default: cn.esc += d;
    }
  }
  function copyCounts(a) {
    return { U: a.U, sk: a.sk, mer: a.mer, pir: a.pir, kra: a.kra, wha: a.wha, esc: a.esc, num: a.num.slice() };
  }
  function countsOf(ids) { const cn = newCounts(); for (const id of ids) addCard(cn, id, 1); return cn; }
  function suitAbove(cn, s, r) { let t = 0; for (let x = r + 1; x <= 14; x++) t += cn.num[s * 15 + x]; return t; }
  function anyAbove(cn, r) { let t = 0; for (let s = 0; s < 4; s++) t += suitAbove(cn, s, r); return t; }

  // Chance that none of the H cards held by the players still to act is one of
  // the B beaters, when those H cards are a random part of the U unseen cards
  // (hypergeometric).
  function noneOf(U, B, H) {
    let p = 1;
    for (let i = 0; i < H; i++) {
      const den = U - i;
      if (den <= 0) break;
      p *= Math.max(0, U - B - i) / den;
      if (p <= 0) return 0;
    }
    return p;
  }

  // Chance that seat `me` ends up winning `plays` (which already includes its own
  // card) given H unseen cards in the hands of the players still to act.
  function pWin(plays, me, cn, H) {
    const res = resolveTrick(plays);
    if (res.winner !== me) return 0;
    if (H <= 0) return 1;
    const wc = CARDS[plays[res.wi].id];
    const spoil = cn.kra + cn.wha;
    let B;
    switch (res.how) {
      case 'whale': B = anyAbove(cn, wc.r) + cn.kra; break;
      case 'mermaid-king': B = spoil; break;
      case 'mermaid': B = cn.pir + spoil; break;
      case 'king': B = cn.mer + spoil; break;
      case 'pirate': B = cn.sk + spoil; break;
      case 'trump': B = suitAbove(cn, 0, wc.r) + cn.pir + cn.sk + cn.mer + spoil; break;
      case 'suit': {
        let blacks = 0; for (let x = 1; x <= 14; x++) blacks += cn.num[x];
        B = suitAbove(cn, wc.s, wc.r) + 0.5 * blacks + cn.pir + cn.sk + cn.mer + spoil;
        break;
      }
      default: B = cn.U - cn.esc; // only escapes so far: almost anything beats it
    }
    return noneOf(cn.U, B, H);
  }

  // How much a card is worth keeping for later tricks (rough "power").
  function power(id, as) {
    const c = CARDS[id];
    switch (c.k) {
      case 'num': return c.s === 0 ? 0.5 + c.r / 28 : (c.r / 14) * 0.6;
      case 'sk': return 0.95;
      case 'pir': return 0.9;
      case 'tig': return as === 'esc' ? 0.05 : 0.9;
      case 'mer': return 0.8;
      case 'wha': return 0.3;
      default: return 0.02; // escape, loot, kraken
    }
  }

  function optionsFor(legal) {
    const out = [];
    for (const id of legal) {
      if (CARDS[id].k === 'tig') { out.push({ id, as: 'pir' }); out.push({ id, as: 'esc' }); }
      else out.push({ id });
    }
    return out;
  }

  // --------------------------------------------------------------- sim
  // A small mutable round used for rollouts (much faster than engine.apply).
  // Pirate abilities are not modelled inside rollouts.
  function simFromState(st, hands) {
    const rem = countsOf(SK.deckIds(st.opts));
    for (const id of st.played) addCard(rem, id, -1);
    return {
      n: st.n, cards: st.cards, scoring: st.scoring, ghost: st.ghost == null ? -1 : st.ghost,
      roundLeader: st.roundLeader || 0,
      hands: hands.map(h => h.slice()), bids: st.bids.slice(), cannon: st.cannon.slice(),
      won: st.won.slice(), bonus: st.bonus.slice(), bets: (st.bets || []).slice(),
      alliances: st.alliances.map(a => a.slice()),
      trick: st.trick.map(t => Object.assign({}, t)), order: st.order.slice(),
      turn: st.turn, tricksDone: st.tricksDone, rem,
    };
  }

  function simPlay(sim, p, id, as) {
    const h = sim.hands[p];
    h.splice(h.indexOf(id), 1);
    const pl = { p, id };
    if (CARDS[id].k === 'tig') pl.as = as === 'esc' ? 'esc' : 'pir';
    sim.trick.push(pl);
    addCard(sim.rem, id, -1);
    if (sim.trick.length < sim.n) { sim.turn = sim.order[sim.trick.length]; return; }
    const res = resolveTrick(sim.trick);
    const w = res.winner;
    if (w != null) {
      sim.won[w]++;
      if (w !== sim.ghost) {
        sim.bonus[w] += res.bonus;
        for (const t of sim.trick) if (CARDS[t.id].k === 'loot' && t.p !== w) sim.alliances.push([t.p, w]);
      }
    }
    sim.trick = [];
    sim.tricksDone++;
    sim.order = SK.trickOrder(sim, res.next);
    sim.turn = sim.order[0];
  }

  function simScore(sim, p, bidOverride, cannonOverride) {
    const bids = sim.bids;
    const bid = bidOverride == null ? bids[p] : bidOverride;
    let ally = 0;
    for (const [a, b] of sim.alliances) {
      if ((a === p || b === p) && bids[a] === sim.won[a] && bids[b] === sim.won[b]) ally += 20;
    }
    const cannon = cannonOverride == null ? sim.cannon[p] : cannonOverride;
    let pts = roundScore(bid, sim.won[p], sim.bonus[p] + ally, sim.cards, sim.scoring, cannon);
    if (sim.bets && sim.bets[p]) pts += bid === sim.won[p] ? sim.bets[p] : -sim.bets[p];
    return pts;
  }

  function cardsAfter(sim) { // cards held by the players still to act after the current one
    let H = 0;
    for (let k = sim.trick.length + 1; k < sim.n; k++) H += sim.hands[sim.order[k]].length;
    return H;
  }

  // ------------------------------------------------------- medium policy
  function mediumChoice(sim, p, legal) {
    const hand = sim.hands[p];
    legal = legal || legalFrom(hand, sim.trick);
    const opts = optionsFor(legal);
    if (opts.length === 1) return opts[0];
    const cn = copyCounts(sim.rem);
    for (const id of hand) addCard(cn, id, -1);
    const H = cardsAfter(sim);
    const need = sim.bids[p] - sim.won[p];
    const left = sim.cards - sim.tricksDone;
    let best = null, bestScore = -Infinity;
    for (const o of opts) {
      const plays = sim.trick.concat([o.as ? { p, id: o.id, as: o.as } : { p, id: o.id }]);
      o.pw = pWin(plays, p, cn, H);
      o.pow = power(o.id, o.as);
    }
    if (need > 0) {
      const must = need >= left;
      let maxPw = 0; for (const o of opts) if (o.pw > maxPw) maxPw = o.pw;
      if (must || maxPw >= 0.35) {
        for (const o of opts) {
          const s = o.pw - (must ? 0.02 : 0.3) * o.pow;
          if (s > bestScore) { bestScore = s; best = o; }
        }
      } else {
        // Can't win this one: throw away the weakest card (keep escapes a little).
        for (const o of opts) {
          const k = CARDS[o.id].k;
          const cost = (k === 'esc' || k === 'loot' || (k === 'tig' && o.as === 'esc')) ? 0.25 : o.pow;
          const s = -cost - o.pw * 0.5;
          if (s > bestScore) { bestScore = s; best = o; }
        }
      }
    } else {
      // Want to lose: lowest chance of winning; among those, shed the most dangerous card.
      let minPw = 1; for (const o of opts) if (o.pw < minPw) minPw = o.pw;
      for (const o of opts) {
        if (o.pw > minPw + 0.03) continue;
        const s = o.pow - o.pw;
        if (s > bestScore) { bestScore = s; best = o; }
      }
    }
    return best;
  }

  function easyChoice(sim, p, rand) {
    const legal = legalFrom(sim.hands[p], sim.trick);
    if (rand() < 0.35) {
      const id = legal[Math.floor(rand() * legal.length)];
      return CARDS[id].k === 'tig' ? { id, as: rand() < 0.5 ? 'pir' : 'esc' } : { id };
    }
    return mediumChoice(sim, p, legal);
  }

  function ghostChoice(sim, p) { return { id: sim.hands[p][0], as: 'esc' }; }

  // ------------------------------------------------------------- bidding
  // Expected tricks from a hand: each card's chance of winning if led into
  // everyone else.
  function expectedTricksCounts(hand, others, cards, deckCounts) {
    const cn = copyCounts(deckCounts);
    for (const id of hand) addCard(cn, id, -1);
    const H = others * cards;
    let E = 0;
    for (const id of hand) {
      const k = CARDS[id].k;
      if (k === 'kra' || k === 'loot' || k === 'esc') continue;
      const pl = k === 'tig' ? { p: 0, id, as: 'pir' } : { p: 0, id };
      E += pWin([pl], 0, cn, H);
    }
    return E;
  }
  // Tuned with tools/strength.js (medium vs medium, see progress.md).
  const BID_SCALE = 1.15;
  function mediumBid(hand, others, cards, deckCounts) {
    const E = expectedTricksCounts(hand, others, cards, deckCounts);
    return Math.max(0, Math.min(cards, Math.round(E * BID_SCALE)));
  }

  // --------------------------------------------------------- determinize
  // Deal the cards `me` can't see to the other hands, honouring suits they have
  // shown they are out of. Returns full hands (me keeps its real hand).
  function determinize(st, me, rand) {
    const seen = new Set(st.played);
    for (const id of st.hands[me]) seen.add(id);
    const unknown = SK.deckIds(st.opts).filter(id => !seen.has(id));
    const sizes = st.hands.map((h, p) => (p === me ? 0 : (h ? h.length : st.handCounts[p])));
    for (let attempt = 0; attempt < 12; attempt++) {
      SK.shuffle(unknown, rand);
      const hands = st.hands.map((h, p) => (p === me ? h.slice() : []));
      for (const id of unknown) {
        const c = CARDS[id];
        let pick = -1, seenN = 0;
        for (let p = 0; p < st.n; p++) {
          if (p === me || hands[p].length >= sizes[p]) continue;
          if (c.k === 'num' && st.voids[p][c.s]) continue;
          seenN++;
          if (rand() * seenN < 1) pick = p; // reservoir pick
        }
        if (pick >= 0) hands[pick].push(id);
      }
      let ok = true;
      for (let p = 0; p < st.n; p++) if (p !== me && hands[p].length < sizes[p]) { ok = false; break; }
      if (ok) return hands;
    }
    SK.shuffle(unknown, rand); // fallback: ignore what we know about voids
    let k = 0;
    return st.hands.map((h, p) => (p === me ? h.slice() : unknown.slice(k, (k += sizes[p]))));
  }

  function rollout(sim, rand, levels) {
    while (sim.tricksDone < sim.cards) {
      const p = sim.turn;
      const o = p === sim.ghost ? ghostChoice(sim, p)
        : (levels && levels[p] === 'easy') ? easyChoice(sim, p, rand) : mediumChoice(sim, p);
      simPlay(sim, p, o.id, o.as);
    }
    return sim;
  }

  // The bid study as Medium knows it (slow simulator, Medium's own play). Medium
  // still uses it to choose Cannonball; everything else uses bidStudy below.
  function bidStudyClassic(spec, acc) {
    const rand = spec.rand || Math.random;
    const humans = spec.players;
    const ghost = humans === 2 && spec.ghost !== false ? 2 : -1;
    const n = ghost >= 0 ? 3 : humans;
    const opts = Object.assign({}, spec.opts || {});
    if (humans === 2) opts.loot = false;
    const deck = SK.deckIds(opts);
    const cards = spec.hand.length;
    const deckCounts = countsOf(deck);
    if (!acc) {
      acc = { samples: 0, bids: [] };
      for (let b = 0; b <= cards; b++) acc.bids.push({ bid: b, hit: 0, pts: 0, ptsCannon: 0, dist: new Array(cards + 1).fill(0) });
    }
    const handSet = new Set(spec.hand);
    const rest = deck.filter(id => !handSet.has(id));
    const me = 0;
    const before = Math.max(0, Math.min(humans - 1, spec.before || 0));
    const leader = ghost >= 0 ? (before ? 1 : 0) : (humans - before) % humans;
    for (let s = 0; s < spec.samples; s++) {
      SK.shuffle(rest, rand);
      const hands = [spec.hand.slice()];
      for (let p = 1; p < n; p++) hands.push(rest.slice((p - 1) * cards, p * cards));
      const bids = hands.map((h, p) => (p === me || p === ghost ? 0 : mediumBid(h, humans - 1, cards, deckCounts)));
      const fake = {
        n, cards, scoring: spec.scoring || 'sk', opts, played: [], ghost, roundLeader: leader,
        bids, cannon: new Array(n).fill(false), won: new Array(n).fill(0), bonus: new Array(n).fill(0),
        alliances: [], trick: [], order: SK.trickOrder({ n, ghost, roundLeader: leader }, leader), tricksDone: 0,
      };
      fake.turn = fake.order[0];
      for (const row of acc.bids) {
        fake.bids[me] = row.bid;
        const sim = simFromState(fake, hands);
        rollout(sim, rand);
        const w = sim.won[me];
        row.dist[w]++;
        if (w === row.bid) row.hit++;
        row.pts += simScore(sim, me);
        if (fake.scoring === 'rascal') row.ptsCannon += simScore(sim, me, null, true);
      }
      acc.samples++;
    }
    let best = null;
    for (const row of acc.bids) {
      row.chance = row.hit / acc.samples;
      row.avg = row.pts / acc.samples;
      row.avgCannon = row.ptsCannon / acc.samples;
      if (!best || row.avg > best.avg) best = row;
    }
    acc.best = best.bid;
    return acc;
  }

  function beforeCount(st, seat) {
    const order = SK.trickOrder(st, st.roundLeader);
    let k = 0;
    for (const p of order) { if (p === seat) break; if (p !== st.ghost) k++; }
    return k;
  }

  // ============================================================ fast core
  // Everything below this line down to "players" is the Hard computer's engine
  // (also used for the bid advisor, hints and study). It is a second, much
  // faster round simulator (typed arrays, bit masks, no allocation per card)
  // with the same rules as engine.js: tests/ai.test.js plays random rounds
  // through both and compares every trick.
  const NC = CARDS.length, HS = 16, MAXP = 9;
  const KN = 0, KE = 1, KP = 2, KT = 3, KK = 4, KM = 5, KR = 6, KW = 7, KL = 8;
  const KCODE = { num: KN, esc: KE, pir: KP, tig: KT, sk: KK, mer: KM, kra: KR, wha: KW, loot: KL };
  // special-card groups for counting: 0 Skull King, 1 mermaid, 2 pirate/Tigress, 3 Kraken, 4 Whale, 5 escape/loot
  const KCAT = [255, 5, 2, 2, 0, 1, 3, 4, 5];
  const CK = new Uint8Array(NC), CSU = new Int8Array(NC), CRK = new Uint8Array(NC), CCAT = new Uint8Array(NC), CBIT = new Uint16Array(NC);
  for (let id = 0; id < NC; id++) {
    const c = CARDS[id];
    CK[id] = KCODE[c.k]; CSU[id] = c.s; CRK[id] = c.r; CCAT[id] = KCAT[CK[id]];
    CBIT[id] = c.k === 'num' ? 1 << (c.r - 1) : 0;
  }
  const POP = new Uint8Array(1 << 14);
  for (let i = 1; i < POP.length; i++) POP[i] = POP[i >> 1] + (i & 1);
  // log(x!) at half steps (index 2x), for the no-beater chance with half cards
  const LG = new Float64Array(2 * 90);
  (function () {
    const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    function lgamma(x) { // log Gamma(x), x > 0 (Lanczos)
      let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
      let ser = 1.000000000190015;
      for (let j = 0; j < 6; j++) ser += g[j] / ++y;
      return -tmp + Math.log(2.5066282746310005 * ser / x);
    }
    for (let i = 0; i < LG.length; i++) LG[i] = lgamma(i / 2 + 1);
  })();
  // Same quantity as noneOf(U, B, H), for B and H in half steps.
  function noneOfF(U, B, H) {
    if (H <= 0) return 1;
    if (H > U) H = U;
    const t = U - B - H;
    if (t < 0) return 0;
    return Math.exp(LG[Math.round(2 * (U - B))] - LG[Math.round(2 * t)] - LG[2 * U] + LG[Math.round(2 * (U - H))]);
  }

  function Sim() {
    this.n = 0; this.cards = 0; this.ghost = -1; this.roundLeader = 0; this.rascal = false;
    this.hand = new Uint8Array(MAXP * HS); this.hl = new Uint8Array(MAXP);
    this.pm = new Uint16Array(MAXP * 4); this.ps = new Uint8Array(MAXP * 6); // what each hand holds
    this.rm = new Uint16Array(4); this.rs = new Int16Array(6); this.U = 0;    // every card not played yet
    this.bids = new Int8Array(MAXP); this.won = new Uint8Array(MAXP); this.bonus = new Int16Array(MAXP);
    this.bets = new Int16Array(MAXP); this.cannon = new Uint8Array(MAXP);
    this.al = new Uint8Array(32); this.alN = 0;
    this.tp = new Uint8Array(MAXP); this.tid = new Uint8Array(MAXP); this.tas = new Uint8Array(MAXP); this.tl = 0;
    this.order = new Uint8Array(MAXP); this.turn = 0; this.tricksDone = 0;
    // the trick so far, summed up: who holds each kind of winner
    this.sKing = -1; this.sMer = -1; this.sPir = -1; this.sMers = 0; this.sPirs = 0;
    this.sLegal = -2; this.sRes = -1; this.sBestB = -1; this.sBestL = -1; this.sBestAny = -1;
    this.sKr = -1; this.sWh = -1; this.sB14 = 0;
  }
  function simCopy(d, s) {
    d.n = s.n; d.cards = s.cards; d.ghost = s.ghost; d.roundLeader = s.roundLeader; d.rascal = s.rascal;
    d.hand.set(s.hand); d.hl.set(s.hl); d.pm.set(s.pm); d.ps.set(s.ps); d.rm.set(s.rm); d.rs.set(s.rs); d.U = s.U;
    d.bids.set(s.bids); d.won.set(s.won); d.bonus.set(s.bonus); d.bets.set(s.bets); d.cannon.set(s.cannon);
    d.al.set(s.al); d.alN = s.alN;
    d.tp.set(s.tp); d.tid.set(s.tid); d.tas.set(s.tas); d.tl = s.tl;
    d.order.set(s.order); d.turn = s.turn; d.tricksDone = s.tricksDone;
    d.sKing = s.sKing; d.sMer = s.sMer; d.sPir = s.sPir; d.sMers = s.sMers; d.sPirs = s.sPirs;
    d.sLegal = s.sLegal; d.sRes = s.sRes; d.sBestB = s.sBestB; d.sBestL = s.sBestL; d.sBestAny = s.sBestAny;
    d.sKr = s.sKr; d.sWh = s.sWh; d.sB14 = s.sB14;
  }
  function sumReset(S) {
    S.tl = 0; S.sKing = -1; S.sMer = -1; S.sPir = -1; S.sMers = 0; S.sPirs = 0;
    S.sLegal = -2; S.sRes = -1; S.sBestB = -1; S.sBestL = -1; S.sBestAny = -1; S.sKr = -1; S.sWh = -1; S.sB14 = 0;
  }
  // Card `id` (Tigress: as 1 pirate, 2 escape) lands as play number i of the trick.
  function sumAdd(S, i, id, as) {
    let k = CK[id];
    if (k === KT) k = as === 2 ? KE : KP;
    switch (k) {
      case KN: {
        const s = CSU[id], r = CRK[id];
        if (S.sLegal === -2) S.sLegal = s;
        if (S.sRes < 0) S.sRes = s;
        if (s === 0) { if (S.sBestB < 0 || r > CRK[S.tid[S.sBestB]]) S.sBestB = i; }
        else if (s === S.sRes) { if (S.sBestL < 0 || r > CRK[S.tid[S.sBestL]]) S.sBestL = i; }
        if (S.sBestAny < 0 || r > CRK[S.tid[S.sBestAny]]) S.sBestAny = i;
        if (r === 14) S.sB14 += s === 0 ? 20 : 10;
        return;
      }
      case KE: case KL: return;
      case KP: S.sPirs++; if (S.sPir < 0) S.sPir = i; break;
      case KK: S.sKing = i; break;
      case KM: S.sMers++; if (S.sMer < 0) S.sMer = i; break;
      case KR: S.sKr = i; break;
      default: S.sWh = i;
    }
    if (S.sLegal === -2) S.sLegal = -1; // a character or sea monster first: no suit to follow
  }
  // Result of the trick so far (len plays): R_w winner seat or -1, R_wi its play,
  // R_how, R_bonus, R_next (who leads next).
  const HOW_E = 0, HOW_S = 1, HOW_T = 2, HOW_M = 3, HOW_P = 4, HOW_K = 5, HOW_MK = 6, HOW_WH = 7, HOW_KR = 8;
  let R_w = -1, R_wi = -1, R_how = 0, R_bonus = 0, R_next = 0;
  function normalWin(S, removed) { // index of the winning play, ignoring Kraken/Whale
    if (S.sKing >= 0 && S.sMer >= 0) { R_how = HOW_MK; R_bonus = 40; return S.sMer; }
    if (S.sKing >= 0) { R_how = HOW_K; R_bonus = 30 * S.sPirs; return S.sKing; }
    if (S.sPir >= 0) { R_how = HOW_P; R_bonus = 20 * S.sMers; return S.sPir; }
    R_bonus = 0;
    if (S.sMer >= 0) { R_how = HOW_M; return S.sMer; }
    if (S.sBestB >= 0) { R_how = HOW_T; return S.sBestB; }
    if (S.sBestL >= 0) { R_how = HOW_S; return S.sBestL; }
    R_how = HOW_E; return removed === 0 ? 1 : 0;
  }
  function resolveF(S, len) {
    const kr = S.sKr, wh = S.sWh;
    if (kr < 0 && wh < 0) {
      R_wi = normalWin(S, -1); R_w = S.tp[R_wi]; R_next = R_w; R_bonus += S.sB14; return;
    }
    if (kr > wh) { // Kraken in force: nobody takes it
      R_next = len === 1 ? S.tp[kr] : S.tp[normalWin(S, kr)];
      R_w = -1; R_wi = -1; R_how = HOW_KR; R_bonus = 0; return;
    }
    if (S.sBestAny >= 0) { R_wi = S.sBestAny; R_w = S.tp[R_wi]; R_next = R_w; R_how = HOW_WH; R_bonus = S.sB14; return; }
    R_next = len === 1 ? S.tp[wh] : S.tp[normalWin(S, wh)];
    R_w = -1; R_wi = -1; R_how = HOW_WH; R_bonus = 0;
  }
  function setOrder(S, leader) {
    if (S.ghost < 0) { for (let i = 0; i < S.n; i++) S.order[i] = (leader + i) % S.n; }
    else if (leader === S.ghost) { S.order[0] = S.ghost; S.order[1] = S.roundLeader; S.order[2] = 1 - S.roundLeader; }
    else { S.order[0] = leader; S.order[1] = S.ghost; S.order[2] = 1 - leader; }
    S.turn = S.order[0];
  }
  // Seat p plays card id. Finishes the trick when it is the last card.
  function simAdd(S, p, id, as) {
    const base = p * HS;
    let L = S.hl[p] - 1;
    if (p !== S.ghost) { // the ghost's pile is played from the end
      let i = L; while (i > 0 && S.hand[base + i] !== id) i--;
      S.hand[base + i] = S.hand[base + L];
    }
    S.hl[p] = L;
    if (CK[id] === KN) { S.pm[p * 4 + CSU[id]] &= ~CBIT[id]; S.rm[CSU[id]] &= ~CBIT[id]; }
    else { S.ps[p * 6 + CCAT[id]]--; S.rs[CCAT[id]]--; }
    S.U--;
    const i = S.tl;
    S.tp[i] = p; S.tid[i] = id; S.tas[i] = as; S.tl = i + 1;
    sumAdd(S, i, id, as);
    if (S.tl < S.n) { S.turn = S.order[S.tl]; return; }
    resolveF(S, S.tl);
    const w = R_w;
    if (w >= 0) {
      S.won[w]++;
      if (w !== S.ghost) {
        S.bonus[w] += R_bonus;
        for (let j = 0; j < S.n; j++) {
          if (CK[S.tid[j]] === KL && S.tp[j] !== w && S.alN < 16) { S.al[2 * S.alN] = S.tp[j]; S.al[2 * S.alN + 1] = w; S.alN++; }
        }
      }
    }
    sumReset(S);
    S.tricksDone++;
    setOrder(S, R_next);
  }
  function simScoreF(S, p, cannonOverride) {
    const bid = S.bids[p];
    let ally = 0;
    for (let j = 0; j < S.alN; j++) {
      const a = S.al[2 * j], b = S.al[2 * j + 1];
      if ((a === p || b === p) && S.bids[a] === S.won[a] && S.bids[b] === S.won[b]) ally += 20;
    }
    const cannon = cannonOverride == null ? !!S.cannon[p] : cannonOverride;
    let pts = roundScore(bid, S.won[p], S.bonus[p] + ally, S.cards, S.rascal ? 'rascal' : 'sk', cannon);
    if (S.bets[p]) pts += bid === S.won[p] ? S.bets[p] : -S.bets[p];
    return pts;
  }
  // Fill a Sim from a state (or a seat's view) plus full hands for every seat.
  function simLoad(S, st, hands) {
    const o = st.opts || {};
    S.n = st.n; S.cards = st.cards; S.ghost = st.ghost == null ? -1 : st.ghost;
    S.roundLeader = st.roundLeader || 0; S.rascal = st.scoring === 'rascal';
    S.rm[0] = S.rm[1] = S.rm[2] = S.rm[3] = 0x3FFF;
    S.rs[0] = 1; S.rs[1] = 2; S.rs[2] = 6; S.rs[3] = o.kraken ? 1 : 0; S.rs[4] = o.whale ? 1 : 0; S.rs[5] = 5 + (o.loot ? 2 : 0);
    S.U = 70 + S.rs[3] + S.rs[4] + (o.loot ? 2 : 0);
    for (const id of st.played) {
      if (CK[id] === KN) S.rm[CSU[id]] &= ~CBIT[id]; else S.rs[CCAT[id]]--;
      S.U--;
    }
    S.pm.fill(0); S.ps.fill(0);
    for (let p = 0; p < S.n; p++) {
      const h = hands[p];
      S.hl[p] = h.length;
      for (let i = 0; i < h.length; i++) {
        const id = h[i];
        S.hand[p * HS + i] = id;
        if (CK[id] === KN) S.pm[p * 4 + CSU[id]] |= CBIT[id]; else S.ps[p * 6 + CCAT[id]]++;
      }
      S.bids[p] = st.bids[p] == null ? 0 : st.bids[p];
      S.won[p] = st.won[p]; S.bonus[p] = st.bonus[p];
      S.bets[p] = st.bets ? st.bets[p] || 0 : 0;
      S.cannon[p] = st.cannon && st.cannon[p] ? 1 : 0;
    }
    S.alN = 0;
    for (const a of st.alliances) { if (S.alN < 16) { S.al[2 * S.alN] = a[0]; S.al[2 * S.alN + 1] = a[1]; S.alN++; } }
    sumReset(S);
    for (const t of st.trick) {
      const i = S.tl, as = t.as === 'esc' ? 2 : t.as === 'pir' ? 1 : 0;
      S.tp[i] = t.p; S.tid[i] = t.id; S.tas[i] = as; S.tl = i + 1;
      sumAdd(S, i, t.id, as);
    }
    for (let i = 0; i < S.n; i++) S.order[i] = st.order[i];
    S.turn = st.turn; S.tricksDone = st.tricksDone;
  }

  // ------------------------------------------------- the rollout player
  // How every seat plays inside the simulations: Medium's card counting with
  // knobs (a policy array; Hard's are Medium's own values, never tuned; Expert's
  // are tuned on the fast simulator) and two extra ideas: a player who already
  // has its tricks will duck, so its cards threaten less; and the ghost only
  // ever turns over one card. Policy array P:
  //  0 win now if the best chance is at least this   1 how much a strong card is saved (needs tricks)
  //  2 the same when every trick left is needed      3 cost of throwing an escape when it can't win
  //  4 weight of "might win by accident" when dumping 5 how close to the safest card counts as safe
  //  6 threat of cards held by players who want no more tricks (1 = same as anyone)
  //  7 ghost pile counted whole (1) or as its one next card (0)
  const PARAMS = [0.35, 0.3, 0.02, 0.25, 0.5, 0.03, 1, 1]; // Hard's (frozen: see CONFIG below)
  const O_ID = new Uint8Array(40), O_AS = new Uint8Array(40), O_PW = new Float64Array(40), O_POW = new Float64Array(40);
  let CH_id = 0, CH_as = 0;
  function powerF(id, as) {
    switch (CK[id]) {
      case KN: return CSU[id] === 0 ? 0.5 + CRK[id] / 28 : (CRK[id] / 14) * 0.6;
      case KK: return 0.95;
      case KP: return 0.9;
      case KT: return as === 2 ? 0.05 : 0.9;
      case KM: return 0.8;
      case KW: return 0.3;
      default: return 0.02;
    }
  }
  function choose(S, p, P) {
    const base = p * HS, L = S.hl[p], ls = S.sLegal;
    const follow = ls >= 0 && S.pm[p * 4 + ls] !== 0;
    let no = 0;
    for (let i = 0; i < L; i++) {
      const id = S.hand[base + i], k = CK[id];
      if (follow && k === KN && CSU[id] !== ls) continue;
      if (k === KT) { O_ID[no] = id; O_AS[no++] = 1; O_ID[no] = id; O_AS[no++] = 2; }
      else { O_ID[no] = id; O_AS[no++] = 0; }
    }
    if (no === 1) { CH_id = O_ID[0]; CH_as = O_AS[0]; return; }
    // what this seat can't see: every unplayed card that isn't its own
    const m0 = S.rm[0] & ~S.pm[p * 4], m1 = S.rm[1] & ~S.pm[p * 4 + 1], m2 = S.rm[2] & ~S.pm[p * 4 + 2], m3 = S.rm[3] & ~S.pm[p * 4 + 3];
    const q6 = p * 6;
    const sk = S.rs[0] - S.ps[q6], mer = S.rs[1] - S.ps[q6 + 1], pir = S.rs[2] - S.ps[q6 + 2];
    const spoil = S.rs[3] - S.ps[q6 + 3] + S.rs[4] - S.ps[q6 + 4], kra = S.rs[3] - S.ps[q6 + 3], esc = S.rs[5] - S.ps[q6 + 5];
    const U = S.U - L;
    const chars = pir + sk + mer + spoil;
    let H = 0;
    for (let k = S.tl + 1; k < S.n; k++) {
      const q = S.order[k];
      if (q === S.ghost) H += P[7] ? S.hl[q] : Math.min(1, S.hl[q]);
      else H += S.bids[q] - S.won[q] > 0 ? S.hl[q] : S.hl[q] * P[6];
    }
    H = Math.round(2 * H) / 2;
    const i = S.tl;
    // the trick summary is put back after each trial card
    const a0 = S.sKing, a1 = S.sMer, a2 = S.sPir, a3 = S.sMers, a4 = S.sPirs, a5 = S.sLegal, a6 = S.sRes, a7 = S.sBestB, a8 = S.sBestL, a9 = S.sBestAny, a10 = S.sKr, a11 = S.sWh, a12 = S.sB14;
    S.tp[i] = p;
    let maxPw = 0, minPw = 1;
    for (let o = 0; o < no; o++) {
      const id = O_ID[o], as = O_AS[o];
      S.tid[i] = id; S.tas[i] = as;
      sumAdd(S, i, id, as);
      resolveF(S, i + 1);
      let pw = 0;
      if (R_w === p) {
        if (H <= 0) pw = 1;
        else {
          const r = CRK[id];
          let B;
          switch (R_how) {
            case HOW_WH: B = POP[m0 >> r] + POP[m1 >> r] + POP[m2 >> r] + POP[m3 >> r] + kra; break;
            case HOW_MK: B = spoil; break;
            case HOW_M: B = pir + spoil; break;
            case HOW_K: B = mer + spoil; break;
            case HOW_P: B = sk + spoil; break;
            case HOW_T: B = POP[m0 >> r] + chars; break;
            case HOW_S: { const s = CSU[id]; B = POP[(s === 1 ? m1 : s === 2 ? m2 : m3) >> r] + 0.5 * POP[m0] + chars; break; }
            default: B = U - esc;
          }
          pw = noneOfF(U, B, H);
        }
      }
      S.sKing = a0; S.sMer = a1; S.sPir = a2; S.sMers = a3; S.sPirs = a4; S.sLegal = a5; S.sRes = a6; S.sBestB = a7; S.sBestL = a8; S.sBestAny = a9; S.sKr = a10; S.sWh = a11; S.sB14 = a12;
      O_PW[o] = pw; O_POW[o] = powerF(id, as);
      if (pw > maxPw) maxPw = pw;
      if (pw < minPw) minPw = pw;
    }
    const need = S.bids[p] - S.won[p], left = S.cards - S.tricksDone;
    let best = 0, bestScore = -Infinity;
    if (P.length > 8) { best = chooseLin(S, P, no, need, left, maxPw, minPw, H); CH_id = O_ID[best]; CH_as = O_AS[best]; return; }
    best = handPick(P, no, need, left, maxPw, minPw);
    CH_id = O_ID[best]; CH_as = O_AS[best];
  }
  // The hand-set rollout choice (Hard's, Expert v1-v2.1) among the O_* options.
  function handPick(P, no, need, left, maxPw, minPw) {
    let best = 0, bestScore = -Infinity;
    if (need > 0) {
      const must = need >= left;
      if (must || maxPw >= P[0]) {
        const w = must ? P[2] : P[1];
        for (let o = 0; o < no; o++) { const s = O_PW[o] - w * O_POW[o]; if (s > bestScore) { bestScore = s; best = o; } }
      } else {
        for (let o = 0; o < no; o++) {
          const k = CK[O_ID[o]];
          const cost = (k === KE || k === KL || (k === KT && O_AS[o] === 2)) ? P[3] : O_POW[o];
          const s = -cost - O_PW[o] * P[4];
          if (s > bestScore) { bestScore = s; best = o; }
        }
      }
    } else {
      for (let o = 0; o < no; o++) {
        if (O_PW[o] > minPw + P[5]) continue;
        const s = O_POW[o] - O_PW[o];
        if (s > bestScore) { bestScore = s; best = o; }
      }
    }
    return best;
  }
  // ---- learned rollout policy (phase 6, Expert Iteration). A policy array longer than 8 holds, after the 8
  // hand-set knobs, NFP linear weights for each of 8 contexts (no tricks needed / every trick left needed /
  // can win now / can't, each when leading or following); the option with the highest score is played.
  // Features of an option are the numbers the hand-set choice already uses (tools/exit-fit.js fits them).
  // Features 0-14 are v2.2-v2.3's (15 weights a context, policy length 128); a policy of length 8 + 8 x 19 also
  // weighs 15-18 (round 6): threat still to play after this seat, need fraction, cards left, chance x threat.
  const NFP = 19, POL_F = new Float64Array(40 * NFP);
  function polStride(P) { return P.length === 8 + 8 * 19 ? 19 : 15; }
  function polFeatures(S, P, no, need, left, maxPw, minPw, out, H) {
    const hp = handPick(P, no, need, left, maxPw, minPw);
    const nf = need > 0 ? Math.min(1, need / Math.max(1, left)) : 0, spread = maxPw - minPw, h = H / 10;
    for (let o = 0; o < no; o++) {
      const id = O_ID[o], as = O_AS[o], k = CK[id], pw = O_PW[o], pp = O_POW[o], b = o * NFP;
      out[b] = pw; out[b + 1] = pp; out[b + 2] = pw * pp;
      out[b + 3] = (k === KE || k === KL || (k === KT && as === 2)) ? 1 : 0;
      out[b + 4] = (k === KP || (k === KT && as === 1)) ? 1 : 0;
      out[b + 5] = k === KK ? 1 : 0; out[b + 6] = k === KM ? 1 : 0;
      out[b + 7] = (k === KN && CSU[id] === 0) ? 1 : 0; out[b + 8] = k === KR ? 1 : 0; out[b + 9] = k === KW ? 1 : 0;
      out[b + 10] = k === KN ? CRK[id] / 14 : 0;
      out[b + 11] = pw * nf; out[b + 12] = pp * nf;
      out[b + 13] = spread > 0.01 ? (pw - minPw) / spread : 0;
      out[b + 14] = o === hp ? 1 : 0;
      out[b + 15] = h; out[b + 16] = nf; out[b + 17] = left / 10; out[b + 18] = pw * h;
    }
    return (need <= 0 ? 0 : need >= left ? 1 : maxPw >= P[0] ? 2 : 3) * 2 + (S.tl === 0 ? 0 : 1);
  }
  // The 8 x NFP weights from the learned contexts given ({ctx: [NFP weights]}); every other context plays
  // the hand-set choice (weight 1 on feature 14).
  function polWeights(by, stride) {
    const w = [], n = stride || 15;
    for (let c = 0; c < 8; c++) for (let j = 0; j < n; j++) w.push(by[c] ? (by[c][j] || 0) : j === 14 ? 1 : 0);
    return w;
  }
  let POL_REC = null;
  function chooseLin(S, P, no, need, left, maxPw, minPw, H) {
    const ws = polStride(P);
    const c = polFeatures(S, P, no, need, left, maxPw, minPw, POL_F, H), w = 8 + c * ws;
    if (POL_REC) { POL_REC.ctx = c; POL_REC.opts = []; for (let o = 0; o < no; o++) POL_REC.opts.push({ id: O_ID[o], as: O_AS[o], f: Array.from(POL_F.subarray(o * NFP, o * NFP + NFP)) }); }
    let best = 0, bs = -Infinity;
    for (let o = 0; o < no; o++) {
      let s = 0; const b = o * NFP;
      for (let j = 0; j < ws; j++) s += P[w + j] * POL_F[b + j];
      if (s > bs) { bs = s; best = o; }
    }
    return best;
  }
  // Training data (tools/exit-fit.js): seat p's options in Sim S under the hand-set knobs of P, with
  // each option's features and the context; null when there is only one option.
  function policyFeatures(S, p, P) {
    const Q = Array.from(P).slice(0, 8).concat(new Array(8 * NFP).fill(0));
    POL_REC = { ctx: -1, opts: null };
    try { choose(S, p, Q); } finally { const r = POL_REC; POL_REC = null; policyFeatures.last = r; }
    return policyFeatures.last.opts ? policyFeatures.last : null;
  }
  function rollOutF(S, P) {
    while (S.tricksDone < S.cards) {
      const p = S.turn;
      if (S.hl[p] === 0) return; // a hand ran dry (odd state): stop instead of looping
      if (p === S.ghost) simAdd(S, p, S.hand[p * HS + S.hl[p] - 1], 2);
      else { choose(S, p, P); simAdd(S, p, CH_id, CH_as); }
    }
  }

  // Tricks a hand expects to take if each card were led into everyone else
  // (the same estimate Medium bids from), for seat q of a Sim.
  function expLead(S, q) {
    const base = q * HS, L = S.hl[q], q6 = q * 6;
    const m0 = S.rm[0] & ~S.pm[q * 4];
    const sk = S.rs[0] - S.ps[q6], mer = S.rs[1] - S.ps[q6 + 1], pir = S.rs[2] - S.ps[q6 + 2];
    const spoil = S.rs[3] - S.ps[q6 + 3] + S.rs[4] - S.ps[q6 + 4];
    const chars = pir + sk + mer + spoil, U = S.U - L;
    let H = 0;
    for (let r = 0; r < S.n; r++) if (r !== q) H += S.hl[r];
    let E = 0;
    for (let i = 0; i < L; i++) {
      const id = S.hand[base + i], r = CRK[id];
      switch (CK[id]) {
        case KN: {
          const s = CSU[id];
          E += noneOfF(U, s === 0 ? POP[m0 >> r] + chars : POP[(S.rm[s] & ~S.pm[q * 4 + s]) >> r] + 0.5 * POP[m0] + chars, H);
          break;
        }
        case KK: E += noneOfF(U, mer + spoil, H); break;
        case KP: case KT: E += noneOfF(U, sk + spoil, H); break;
        case KM: E += noneOfF(U, pir + spoil, H); break;
        default: break;
      }
    }
    return E;
  }

  // ------------------------------------------------------------ worlds
  // Hands the other players probably hold. Start from a random deal that
  // respects the suits they are out of, then keep the deals that fit what each
  // player still has to do: someone who needs 3 more tricks more likely holds
  // strong cards, someone who needs none more likely holds weak ones. Uses only
  // what the seat can see (bids, tricks won, hand sizes, cards played).
  // INFER: Hard's inference settings (scale/shift turn expected tricks into the
  // trick count a hand "fits"; Hard: ×1.15, as Medium bids).
  const INFER = { on: true, sigma: 0.9, floor: 0.06, tries: 3, scale: BID_SCALE, shift: 0 };
  // With inf.lin (Expert: its opponent bid model), a hand "fits" the tricks a player
  // still needs when a fresh round of that many cards with this hand would be bid
  // that way; otherwise (Hard) expected tricks x scale + shift.
  const IX = new Float64Array(16);
  function linFit(S, q, lin) {
    const L = S.hl[q], b = L <= 3 ? 'a' : L <= 6 ? 'b' : 'c';
    const w = lin[(S.ghost >= 0 ? 2 : S.n) + ':' + b] || lin['*:' + b];
    IX.fill(0); IX[0] = 1; IX[1] = L;
    for (let i = 0; i < L; i++) IX[FEAT_OF[S.hand[q * HS + i]]]++;
    let s = 0; for (let i = 0; i < 16; i++) s += w[i] * IX[i];
    return s;
  }
  // inf.mode (Expert v3, phase 3; absent = the "needs tricks" weight below): which evidence weighs a world.
  //   'bid'  each other player's bid given its WHOLE hand this round (the cards it holds in the world plus
  //          the ones it has played), by the opponent bid model: floorB + (1 - floorB) exp(-d^2 / 2 sigmaB^2)
  //   'play' each card the others played this round, replayed with the rollout policy from their hand in
  //          the world: a card the policy would not have chosen costs a factor `miss`
  //   'need' the v1 weight (remaining hand vs tricks still needed); modes combine: 'bid+play', 'bid+need', ...
  // This is policy-based inference (Rebstock et al. 2019, Skat) with our bid model and rollout policy.
  function worldWeight(S, me, inf, obs) {
    let w = 1;
    const mode = obs ? inf.mode : null;
    if (!mode || mode.indexOf('need') >= 0) {
      const left = S.cards - S.tricksDone;
      for (let q = 0; q < S.n; q++) {
        if (q === me || q === S.ghost) continue;
        const need = S.bids[q] - S.won[q];
        if (need < 0 || need > left) continue; // already off its bid: the hand says nothing
        const d = (inf.lin ? linFit(S, q, inf.lin) : expLead(S, q) * inf.scale + inf.shift) - need;
        w *= inf.floor + (1 - inf.floor) * Math.exp(-d * d / (2 * inf.sigma * inf.sigma));
      }
    }
    if (!mode) return w;
    if (mode.indexOf('bid') >= 0) {
      for (let q = 0; q < S.n; q++) {
        if (q === me || q === S.ghost) continue;
        const d = origBidFit(S, q, obs, inf.lin) - S.bids[q];
        w *= inf.floorB + (1 - inf.floorB) * Math.exp(-d * d / (2 * inf.sigmaB * inf.sigmaB));
      }
    }
    if (mode.indexOf('play') >= 0) w *= playLik(S, me, obs, inf);
    return w;
  }
  // Who played which card this round, rebuilt from the view: the cards in play order, the round's first
  // leader and the trick rules (the Tigress's use in an older trick is found from who led next and the
  // tricks won). Null when it can't be rebuilt for sure (pirate abilities change leaders and hands).
  function replayRound(st) {
    if (st.abilities || st.phase !== 'play') return null;
    const n = st.n, ghost = st.ghost == null ? -1 : st.ghost, done = st.tricksDone, cur = st.trick;
    if (st.played.length !== done * n + cur.length) return null;
    const curLead = cur.length ? cur[0].p : st.order[0];
    const lastT = st.lastTrick && st.lastTrick.plays ? st.lastTrick.plays : null;
    const base = { n, ghost, roundLeader: st.roundLeader };
    for (const asT of ['pir', 'esc']) {
      let leader = st.roundLeader, tig = false;
      const won = new Array(n).fill(0), plays = [];
      for (let t = 0; t < done; t++) {
        const order = SK.trickOrder(base, leader), trick = [];
        for (let i = 0; i < n; i++) {
          const id = st.played[t * n + i], p = order[i], pl = { p, id };
          if (CARDS[id].k === 'tig') {
            if (p === ghost) pl.as = 'esc';
            else if (t === done - 1 && lastT) { const x = lastT.find(y => y.id === id); pl.as = x && x.as === 'esc' ? 'esc' : 'pir'; }
            else { pl.as = asT; tig = true; }
          }
          trick.push(pl);
        }
        const res = resolveTrick(trick);
        if (res.winner != null) won[res.winner]++;
        leader = res.next;
        for (const pl of trick) plays.push(pl);
      }
      let ok = leader === curLead;
      for (let p = 0; p < n && ok; p++) if (won[p] !== st.won[p]) ok = false;
      if (ok) { for (const t of cur) plays.push({ p: t.p, id: t.id, as: t.as }); return plays; }
      if (!tig) return null;
    }
    return null;
  }
  // What the inference needs once per decision: the replayed plays, each seat's played cards, the round's start.
  function inferObs(st) {
    const plays = replayRound(st);
    if (!plays) return null;
    const by = []; for (let p = 0; p < st.n; p++) by.push([]);
    for (const pl of plays) by[pl.p].push(pl.id);
    const order = SK.trickOrder({ n: st.n, ghost: st.ghost, roundLeader: st.roundLeader }, st.roundLeader);
    const start = { n: st.n, cards: st.cards, scoring: st.scoring, ghost: st.ghost, roundLeader: st.roundLeader, opts: st.opts, played: [],
      bids: st.bids.map(b => (b == null ? 0 : b)), won: new Array(st.n).fill(0), bonus: new Array(st.n).fill(0), bets: new Array(st.n).fill(0),
      cannon: st.cannon, alliances: [], trick: [], order, turn: order[0], tricksDone: 0 };
    return { plays, by, start };
  }
  // The opponent bid model's bid for seat q's whole hand this round (world hand + played cards), not rounded.
  function origBidFit(S, q, obs, lin) {
    const c = S.cards, b = cardsBucket(c);
    const w = lin[(S.ghost >= 0 ? 2 : S.n) + ':' + b] || lin['*:' + b];
    IX.fill(0); IX[0] = 1; IX[1] = c;
    for (let i = 0; i < S.hl[q]; i++) IX[FEAT_OF[S.hand[q * HS + i]]]++;
    const by = obs.by[q]; for (let i = 0; i < by.length; i++) IX[FEAT_OF[by[i]]]++;
    let s = 0; for (let i = 0; i < 16; i++) s += w[i] * IX[i];
    return s < 0 ? 0 : s > c ? c : s;
  }
  // Likelihood of the others' plays this round in the world loaded in S: replay the round from its start.
  const SIM_R = new Sim(), RH = [];
  for (let p = 0; p < MAXP; p++) RH.push([]);
  function playLik(S, me, obs, inf) {
    for (let p = 0; p < S.n; p++) {
      const h = RH[p], by = obs.by[p];
      h.length = 0;
      for (let i = 0; i < S.hl[p]; i++) h.push(S.hand[p * HS + i]);
      if (p === S.ghost) { for (let j = by.length - 1; j >= 0; j--) h.push(by[j]); } // the ghost plays from the end of its pile
      else for (let j = 0; j < by.length; j++) h.push(by[j]);
    }
    simLoad(SIM_R, obs.start, RH);
    const P = obs.P;
    let L = 1;
    for (const pl of obs.plays) {
      const p = pl.p, as = pl.as === 'esc' ? 2 : pl.as === 'pir' ? 1 : 0;
      if (p !== me && p !== S.ghost) {
        choose(SIM_R, p, P);
        if (playGroup(CH_id) !== playGroup(pl.id) || (CK[pl.id] === KT && CH_as !== as)) L *= inf.miss;
      }
      simAdd(SIM_R, p, pl.id, as);
    }
    return L;
  }
  // Weight of one full deal `hands` for seat me (tools/infer-eval.js; positions re-used, so obs is cached).
  const OBS = new WeakMap(), SIM_I = new Sim();
  function inferWeight(st, me, hands, inf, policy) {
    let obs = OBS.get(st);
    if (obs === undefined) { obs = inferObs(st); if (obs) obs.P = policy || PARAMS; OBS.set(st, obs); }
    simLoad(SIM_I, st, hands);
    return worldWeight(SIM_I, me, inf, inf.mode ? obs : null);
  }
  // Returns a function that loads the next sampled world into Sim T.
  function worldSampler(st, me, rand, T, inf, policy) {
    let cur = null, curW = 0;
    const infer = inf.on && st.phase !== 'bid';
    const obs = infer && inf.mode ? inferObs(st) : null;
    if (obs) obs.P = policy || PARAMS;
    return function next() {
      if (!infer) { simLoad(T, st, determinize(st, me, rand)); return; }
      for (let k = cur ? 0 : -4; k < inf.tries; k++) { // a few extra tries before the first world
        const h = determinize(st, me, rand);
        simLoad(T, st, h);
        const w = worldWeight(T, me, inf, obs);
        if (!cur || w >= curW || rand() * curW < w) { cur = h; curW = w; }
      }
      simLoad(T, st, cur);
    };
  }

  // ------------------------------------------------------------ search
  // Tries every option in many sampled worlds, the same worlds for each option,
  // and stops spending time on options that are clearly behind.
  // vals[o][s] = result of option o in world s. Returns how many worlds ran.
  // A page safety net only: when DEADLINE (ms, performance.now) is set, the race
  // stops at the next check after it and keeps the best so far. Never set in tests
  // or the arena, so their results don't depend on machine speed.
  let DEADLINE = 0;
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  function race(nOpt, maxWorlds, maxRuns, minWorlds, runOne, alive, vals, cnt) {
    let s = 0, runs = 0, nAlive = nOpt;
    for (let o = 0; o < nOpt; o++) { alive[o] = 1; cnt[o] = 0; }
    while (s < maxWorlds && (runs < maxRuns || s < minWorlds) && nAlive > 1) {
      for (let o = 0; o < nOpt; o++) if (alive[o]) { vals[o][s] = runOne(o, s); cnt[o]++; runs++; }
      s++;
      if (DEADLINE && (s & 7) === 0 && nowMs() > DEADLINE) break;
      if (s >= 16 && (s & 7) === 0) {
        let best = -1, bm = -Infinity;
        for (let o = 0; o < nOpt; o++) {
          if (!alive[o]) continue;
          let m = 0; for (let i = 0; i < s; i++) m += vals[o][i];
          if (m > bm) { bm = m; best = o; }
        }
        for (let o = 0; o < nOpt; o++) {
          if (!alive[o] || o === best) continue;
          let d = 0, d2 = 0;
          for (let i = 0; i < s; i++) { const x = vals[best][i] - vals[o][i]; d += x; d2 += x * x; }
          const mean = d / s, v = Math.max(0, d2 / s - mean * mean);
          if (mean > 2.4 * Math.sqrt(v / s) + 0.01) { alive[o] = 0; nAlive--; }
        }
      }
    }
    return s;
  }

  // Work per decision, in simulated card plays (set so the slowest decision takes
  // about a quarter of a second on a laptop; see docs/ai-strength.md).
  const HARD = { plays: 160000, maxWorlds: 1200, minWorlds: 24, bidPlays: 260000, bidMaxWorlds: 1500, cannonDeals: 300 };
  const SIM_T = new Sim(), SIM_W = new Sim();

  // ------------------------------------------------------------ configs
  // One object per searching level. Hard's (also the advisor's, Hint's and
  // Study's) is frozen; Expert's is its own. A config:
  //   policy  rollout knobs (see PARAMS)      infer  inference settings (see INFER)
  //   work    budget at multiplier 1          mult   budget multiplier by player count (people at the table)
  //   oppBid  how the others bid in the bid study: null = like Medium (expected tricks x 1.15),
  //           else { "<players>": [a, b] } -> round(a * expected tricks + b) ("*" = any other count)
  //   tag     build tag written in arena rows and the game log
  // Expert's model of how a hand is bid (and read in play): ridge weights on
  // handFeatures() per "<players>:<hand size 1-3 a | 4-6 b | 7-10 c>", fitted to
  // 13,000 bids Expert v1.0 made on random hands (tools/fit-oppbid.js --bidder expert,
  // seeds 3,000,000+). v1.0's model (fitted to frozen Hard's bids) is kept in
  // docs/strength/milestones/expert-v1.0.json; it lost the 6-player real-table gate.
  const OPP_LIN_V2 = {
    '*:a': [0.0711, 0.305, 0.6888, 0.6479, 0.5836, -0.3532, 0, 0, -0.0624, 0.123, 0.376, -0.3623, -0.3405, -0.3239, -0.3469, -0.3251],
    '*:b': [0.0856, 0.3338, 0.9271, 0.585, 0.5761, -0.464, 0, 0, -0.0462, 0.0542, 0.3649, -0.4168, -0.3759, -0.3329, -0.2425, -0.2953],
    '*:c': [-0.5934, 0.4658, 1.1362, 0.6894, 0.5447, -0.5828, 0, 0, -0.088, 0.0804, 0.3366, -0.4769, -0.38, -0.3265, -0.2345, -0.2328],
    '2:a': [0.0569, 0.4754, 0.7898, 0.5428, 0.4191, -0.5542, 0, 0, 0.2841, 0.5194, 0.544, -0.5103, -0.4989, -0.4324, -0.3349, -0.293],
    '2:b': [-0.254, 0.5986, 0.785, 0.7057, 0.4614, -0.7658, 0, 0, 0.2934, 0.3826, 0.5973, -0.5655, -0.4035, -0.3517, -0.2993, -0.2409],
    '2:c': [-0.3146, 0.6108, 0.802, 0.6962, 0.6195, -0.9344, 0, 0, 0.1377, 0.3911, 0.6012, -0.5729, -0.3991, -0.314, -0.2772, -0.1393],
    '3:a': [0.0958, 0.4125, 0.5948, 0.5379, 0.4128, -0.4819, 0, 0, 0.2151, 0.5106, 0.5868, -0.4817, -0.4485, -0.3531, -0.4399, -0.2404],
    '3:b': [-0.1714, 0.5431, 0.781, 0.704, 0.526, -0.6944, 0, 0, 0.0814, 0.3255, 0.6109, -0.5819, -0.4614, -0.3308, -0.2144, -0.2027],
    '3:c': [0.1163, 0.5075, 0.9873, 0.679, 0.4849, -0.6926, 0, 0, 0, 0.2185, 0.5324, -0.5355, -0.4177, -0.259, -0.168, -0.3217],
    '4:a': [0.1121, 0.3258, 0.6223, 0.6811, 0.5782, -0.3735, 0, 0, -0.1074, 0.3908, 0.5906, -0.3994, -0.3835, -0.4481, -0.3834, -0.442],
    '4:b': [0.0952, 0.3813, 0.8629, 0.6013, 0.6378, -0.5133, 0, 0, -0.033, 0.1746, 0.5391, -0.5084, -0.3874, -0.3816, -0.3036, -0.3071],
    '4:c': [0.2686, 0.4148, 1.1143, 0.683, 0.5912, -0.6549, 0, 0, -0.1186, 0.14, 0.56, -0.5704, -0.4413, -0.3751, -0.2817, -0.2315],
    '5:a': [0.0565, 0.2909, 0.6632, 0.734, 0.6007, -0.319, 0, 0, -0.2478, 0.0393, 0.4663, -0.3324, -0.3234, -0.3574, -0.3063, -0.3263],
    '5:b': [0.1196, 0.3017, 0.9681, 0.588, 0.6658, -0.4105, 0, 0, -0.1246, 0.0751, 0.3764, -0.4215, -0.4, -0.3674, -0.3299, -0.3179],
    '5:c': [0.4144, 0.3361, 1.355, 0.7184, 0.7031, -0.5124, 0, 0, -0.1645, -0.0859, 0.2257, -0.5315, -0.4505, -0.434, -0.3139, -0.1734],
    '6:a': [0.0363, 0.2536, 0.6692, 0.5911, 0.6646, -0.2647, 0, 0, -0.2491, -0.1318, 0.3212, -0.2983, -0.2769, -0.2614, -0.3103, -0.1999],
    '6:b': [0.1652, 0.2475, 0.9471, 0.5816, 0.638, -0.3357, 0, 0, -0.1933, 0.001, 0.2065, -0.3745, -0.3354, -0.3659, -0.3292, -0.1928],
    '6:c': [0.3384, 0.2666, 1.4199, 0.7878, 0.5575, -0.3704, 0, 0, -0.2048, -0.2105, 0.0749, -0.3903, -0.4301, -0.4022, -0.3251, -0.24],
    '7:a': [0.0715, 0.2102, 0.7368, 0.7373, 0.6448, -0.2567, 0, 0, -0.2545, -0.179, 0.0546, -0.2475, -0.2485, -0.243, -0.241, -0.293],
    '7:b': [-0.0139, 0.2277, 1.1048, 0.3701, 0.5155, -0.3703, 0, 0, -0.1392, -0.0405, 0.1423, -0.289, -0.2981, -0.2283, -0.2209, -0.3187],
    '7:c': [0.0656, 0.236, 1.346, 0.72, 0.4557, -0.373, 0, 0, -0.2284, -0.2027, -0.0375, -0.3072, -0.3078, -0.2855, -0.2279, -0.3156],
    '8:a': [0.083, 0.1835, 0.7304, 0.6113, 0.6276, -0.2261, 0, 0, -0.2303, -0.1889, 0.0483, -0.2239, -0.2443, -0.2094, -0.2532, -0.258],
    '8:b': [0.1782, 0.1663, 1.0491, 0.4973, 0.3828, -0.2304, 0, 0, -0.1432, -0.17, 0.0344, -0.2492, -0.2582, -0.2646, -0.234, -0.2477],
    '8:c': [-0.2682, 0.2536, 1.2614, 0.6142, 0.4084, -0.2376, 0, 0, -0.257, -0.1382, -0.1505, -0.2964, -0.2396, -0.2542, -0.3224, -0.1344],
  };
  const CONFIG = {
    hard: Object.freeze({ tag: 'hard@2026-12', policy: Object.freeze(PARAMS), infer: Object.freeze(INFER), work: Object.freeze(HARD), mult: null, oppBid: null }),
    // Expert v1.1 = screening config s9 (tools/configs/s9-b1-oppbid-expert.json), 1x Hard's work.
    // policy: rollout knobs fitted to frozen Hard's plays (tools/policy-fit.js).
    // v2.0 (phase 2) = v1.1 + win-chance scoring: a simulated round is worth 100 x the chance to win the
    // game + 0.1 x its round points (tools/configs/p2-win-mix.json; docs/strength/milestones/expert-v2.0.json).
    // v2.1 (phase 4) = v2.0 + last-tricks search with 4 or fewer cards in hand, 200 shared worlds
    // (tools/configs/p4-endgame.json).
    // v2.2 (phase 6, Expert Iteration round 2) = v2.1 + a learned rollout choice when a player who needs no more
    // tricks leads (context 0 of chooseLin; fitted by tools/exit-fit.js to 306k plays v2.1's search chose in
    // league games); every other context keeps the hand-set choice (tools/configs/p6-r2b-ctx0.json).
    // v2.3 (phase 6 round 4) = v2.2 + learned rollout choices when a player who needs tricks can't win the current
    // one (leading or following) or can win it while leading (contexts 4, 6, 7), fitted to minimise the searched
    // value lost (tools/exit-fit.js --regret) on 3,000 v2.2 league games (tools/configs/p6-r4a-regret467.json).
    // v2.4 (phase 6 round 7) = v2.3 with the last-tricks search starting at 5 cards in hand instead of 4
    // (tools/configs/p6-r7b-endgame5.json).
    expert: {
      tag: 'expert@v2.4', policy: [0.925, 0.2, 0.27, 0.275, 0.5, 0.0094, 0, 1].concat(polWeights({
        0: [1.2213, -0.0679, -3.3456, -0.238, -0.5459, 0.7437, 0.3246, 1.4603, 0, 0, -0.3613, 0, 0, -0.3503, -0.2412],
        4: [1.268, 0.9509, 2.024, -4.575, -1.0758, 0.9956, 0.8368, 0.138, 0, 0, 0.8366, 0.6037, 1.2125, 1.2927, 4.9978],
        6: [-1.9505, -0.6911, -3.1919, -3.2611, 0.1656, -0.55, -2.1371, -3.9004, 0, 0, 4.0453, -1.4121, -2.3594, -1.4524, -0.7916],
        7: [-1.0157, -3.8875, -1.3948, -3.5566, -2.3656, -0.8572, -3.0836, -2.5629, 0, 0, 3.1491, -0.431, -5.5442, -0.274, 1.6651],
      })),
      infer: Object.assign({}, INFER, { sigma: 0.9, floor: 0.02, tries: 5, lin: OPP_LIN_V2 }),
      work: Object.assign({}, HARD), mult: { '*': 1 }, oppBid: { lin: OPP_LIN_V2 }, value: { mix: 0.1 }, endgame: { cards: 5, worlds: 200 },
    },
  };
  // Node only (tuning and arena runs): SK_EXPERT='{"policy":[...],"mult":{"*":4},...}' changes Expert alone.
  if (typeof process !== 'undefined' && process.env && process.env.SK_EXPERT) {
    try { CONFIG.expert = makeConfig(JSON.parse(process.env.SK_EXPERT)); } catch (e) { /* tuning only */ }
  }
  // A full config from Expert's defaults plus the given changes (arena seats, tuning).
  function makeConfig(ch, from) {
    const b = from || CONFIG.expert;
    ch = ch || {};
    const c = {
      tag: ch.tag || b.tag, policy: b.policy.slice(), infer: Object.assign({}, b.infer, ch.infer || {}),
      work: Object.assign({}, b.work, ch.work || {}), mult: ch.mult || b.mult, oppBid: ch.oppBid !== undefined ? ch.oppBid : b.oppBid,
      value: ch.value !== undefined ? ch.value : (b.value || null), endgame: ch.endgame !== undefined ? ch.endgame : (b.endgame || null),
      bidNet: ch.bidNet !== undefined ? ch.bidNet : (b.bidNet || null),
    };
    if (ch.policy) ch.policy.forEach((x, i) => { if (x != null) c.policy[i] = x; });
    return c;
  }
  function multOf(cfg, players) {
    const m = cfg.mult;
    if (!m) return 1;
    return m[players] != null ? m[players] : m['*'] != null ? m['*'] : 1;
  }
  // Short stable fingerprint of a config (arena rows, milestones).
  function configHash(cfg) {
    const canon = x => (Array.isArray(x) ? '[' + x.map(canon).join(',') + ']'
      : x && typeof x === 'object' ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}' : JSON.stringify(x));
    const parts = [Array.from(cfg.policy), cfg.infer, cfg.work, cfg.mult, cfg.oppBid];
    if (cfg.value || cfg.endgame) parts.push(cfg.value || null); // v2+: win-chance scoring (v1 hashes unchanged)
    if (cfg.endgame) parts.push(cfg.endgame);                     // v2.1+: last-tricks search
    if (cfg.bidNet) parts.push(['bidNet', cfg.bidNet]);           // phase 5: the learned bid model prunes the bid race
    const s = canon(parts);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  // ------------------------------------------------------------ win chance
  // From Expert v2 (docs/expert-computer-plan.md, phase 2) a simulated round is scored by the seat's
  // chance of winning the GAME, not its round points: after the round each seat's total is known, and
  // each seat's later rounds are drawn independently from how Expert scored a round of that size at that
  // table size (WIN_PMF, fitted on Expert self-play by tools/win-fit.js). Every seat is treated alike.
  // WIN_PMF["<people>"][cards - 1] = [lo, p0, p1, ...]: chance of a round score of 10 * (lo + i).
  // Fitted 2026-12-15 on 12,350 Expert v1.1 self-play games (2p 2,000, 3p 150, 4p 8,000, 5p 100, 6p 2,000, 7p/8p 50;
  // seeds 600,001+): node tools/win-fit.js <rows> --all --pmf out.json
  let WIN_PMF = {"2":[[-1,0.2215,0,0.51475,0.2045,0.03475,0.02,0.0035,0.00075,0,0.00025],[-2,0.11525,0.1585,0,0,0.60775,0.03375,0.0525,0.017,0.01025,0.00325,0.0015,0,0.00025],[-3,0.098,0.02625,0.23175,0,0,0.16975,0.2775,0.12025,0.03725,0.02425,0.00825,0.00375,0.00275,0.00025],[-4,0.068,0.0055,0.04675,0.28575,0,0,0.11,0.02025,0.3165,0.04375,0.055,0.02325,0.0145,0.008,0.00225,0.0005],[-5,0.06025,0.00025,0.00875,0.064,0.295,0,0,0.04625,0.0125,0.13825,0.19,0.095,0.036,0.02825,0.016,0.00525,0.0025,0.001,0.0005,0.00025],[-6,0.0555,0,0.00075,0.009,0.06725,0.3075,0,0,0.02075,0.00475,0.10225,0.04825,0.222,0.045,0.053,0.034,0.01525,0.00975,0.0035,0.00125,0.00025],[-7,0.0375,0,0,0.0015,0.01025,0.08225,0.3115,0,0,0.009,0.0025,0.07925,0.03275,0.0955,0.14675,0.06925,0.05125,0.03125,0.01975,0.00975,0.00525,0.00325,0.00125,0,0,0,0.00025],[-8,0.03925,0,0,0.00025,0.001,0.01,0.08775,0.31725,0,0,0.002,0.001,0.04625,0.02425,0.09175,0.04925,0.16075,0.04625,0.05125,0.0325,0.01975,0.011,0.00325,0.00275,0.00175,0.00025,0.0005],[-9,0.038,0,0,0,0.0005,0.001,0.01125,0.092,0.31025,0,0,0.00025,0,0.028,0.01075,0.0705,0.043,0.07625,0.1235,0.0665,0.04575,0.03425,0.0245,0.014,0.0045,0.0025,0.00175,0.00075,0.00025],[-10,0.03255,0,0,0,0.00049,0.00073,0.00171,0.01395,0.09912,0.30739,0,0,0,0,0.01199,0.00759,0.06021,0.03696,0.0744,0.04846,0.12237,0.0465,0.04626,0.03353,0.02643,0.01346,0.00783,0.00587,0.00171,0.00024,0.00024]],"3":[[-1,0.18444,0,0.56667,0.21333,0.02,0.01333,0,0.00222],[-2,0.14222,0.14222,0,0,0.60444,0.03778,0.04667,0.01111,0.00667,0.00222,0.00667],[-3,0.14444,0.02667,0.14889,0,0,0.19333,0.32889,0.09556,0.04,0.01333,0.00444,0.00444],[-4,0.09111,0.00889,0.06222,0.23556,0,0,0.09111,0.02,0.37778,0.03778,0.05111,0.00889,0.01111,0.00444],[-5,0.07778,0.00444,0.00667,0.04667,0.23778,0,0,0.07778,0.01111,0.15778,0.23333,0.07111,0.04222,0.02,0.00222,0.00667,0.00222,0,0.00222],[-6,0.05111,0,0.00444,0.00889,0.07111,0.29778,0,0,0.03111,0.00444,0.14222,0.03556,0.23556,0.05333,0.02667,0.02,0.01111,0.00444,0.00222],[-7,0.03778,0,0,0.00889,0.01556,0.07556,0.27556,0,0,0.02222,0.01333,0.13333,0.03333,0.10889,0.14889,0.06222,0.03111,0.01111,0.01778,0,0,0.00222,0,0.00222],[-8,0.06667,0,0,0.00222,0.00222,0.00667,0.08222,0.32667,0,0,0.00222,0,0.07778,0.03111,0.08889,0.05111,0.17333,0.04,0.02444,0.01333,0.00889,0.00222],[-9,0.04222,0,0,0.00222,0.00222,0.00222,0.01333,0.08,0.32,0,0,0,0,0.08,0.02444,0.08444,0.04444,0.07333,0.13111,0.03556,0.03111,0.02444,0.00444,0.00444],[-10,0.03441,0,0,0,0,0.00215,0.01505,0.02796,0.11183,0.33118,0,0,0,0,0.03871,0.01935,0.07957,0.03871,0.06237,0.03441,0.12688,0.02796,0.02796,0.0086,0.0043,0.0043,0,0.00215,0.00215]],"4":[[-1,0.15931,0,0.65763,0.13397,0.02228,0.01959,0.00525,0.00141,0.00016,0.00038,0.00003],[-2,0.10472,0.12587,0,0,0.67272,0.03466,0.03756,0.01231,0.00744,0.00284,0.00134,0.00028,0.00022,0.00003],[-3,0.12197,0.01862,0.15059,0,0,0.13878,0.43925,0.07231,0.02809,0.01766,0.00784,0.00316,0.00125,0.00034,0.00006,0.00006],[-4,0.12297,0.0025,0.02831,0.17778,0,0,0.1,0.02312,0.44625,0.04088,0.03081,0.01503,0.00688,0.00322,0.00147,0.00047,0.00016,0.00009,0.00006],[-5,0.117,0.00019,0.0045,0.03494,0.20603,0,0,0.05766,0.01688,0.11238,0.35122,0.04437,0.02488,0.01631,0.00825,0.00309,0.00134,0.00075,0.00009,0.00009,0,0.00003],[-6,0.11544,0.00003,0.00122,0.00537,0.04263,0.23216,0,0,0.026,0.00788,0.10775,0.05031,0.32256,0.03559,0.02384,0.01528,0.00734,0.00331,0.00187,0.00091,0.00028,0.00022],[-7,0.10644,0,0.00056,0.00225,0.00884,0.04916,0.23928,0,0,0.0165,0.0055,0.09481,0.04616,0.06691,0.28541,0.03334,0.01984,0.01238,0.00628,0.00387,0.00134,0.00072,0.00028,0.00009,0.00003],[-8,0.10031,0,0.00003,0.00063,0.00269,0.01216,0.05634,0.2475,0,0,0.00791,0.003,0.08147,0.041,0.07075,0.047,0.25875,0.02822,0.01909,0.01078,0.00613,0.00294,0.00197,0.00069,0.00044,0.00013,0.00006,0.00003],[-9,0.10134,0,0,0.00006,0.00059,0.00431,0.01444,0.06234,0.24941,0,0,0.00287,0.00084,0.06144,0.03341,0.06956,0.04512,0.05028,0.24103,0.024,0.01744,0.01028,0.00553,0.003,0.00162,0.00053,0.00031,0.00009,0.00013],[-10,0.10372,0,0,0,0.00042,0.00114,0.00521,0.0155,0.06552,0.25235,0,0,0.0006,0.00033,0.04169,0.02438,0.06309,0.04434,0.05159,0.03886,0.23041,0.02318,0.01574,0.01008,0.00563,0.00316,0.00178,0.00078,0.00015,0.00024,0.00006,0.00003,0.00003]],"5":[[-1,0.116,0,0.732,0.11,0.022,0.012,0.004,0.002,0,0.002],[-2,0.088,0.104,0,0,0.71,0.042,0.032,0.016,0,0.006,0.002],[-3,0.112,0.016,0.09,0,0,0.136,0.554,0.052,0.022,0.004,0.012,0,0.002],[-4,0.126,0.002,0.034,0.114,0,0,0.088,0.026,0.512,0.032,0.034,0.014,0.01,0.008],[-5,0.166,0,0,0.03,0.156,0,0,0.046,0.024,0.068,0.42,0.044,0.022,0.012,0.004,0.004,0.004],[-6,0.164,0,0.002,0.004,0.026,0.144,0,0,0.016,0.01,0.068,0.052,0.436,0.022,0.022,0.008,0.014,0.006,0.002,0.004],[-7,0.146,0,0.002,0,0.002,0.03,0.192,0,0,0.014,0.002,0.06,0.046,0.042,0.378,0.032,0.01,0.018,0.008,0.01,0.004,0.004],[-8,0.146,0,0,0,0.002,0.008,0.032,0.184,0,0,0,0,0.05,0.016,0.054,0.056,0.384,0.028,0.01,0.02,0.008,0,0,0,0,0.002],[-9,0.146,0,0,0,0,0,0.01,0.044,0.168,0,0,0,0.002,0.034,0.018,0.048,0.04,0.042,0.372,0.022,0.02,0.018,0.012,0.002,0.002],[-10,0.175,0,0,0,0,0,0.00577,0.00385,0.05385,0.17308,0,0,0,0,0.01731,0.00962,0.03269,0.02885,0.03654,0.03462,0.36346,0.01731,0.00769,0.00962,0.01154,0.01154,0,0.00577,0,0,0.00192]],"6":[[-1,0.10933,0,0.77483,0.06783,0.0185,0.01817,0.0065,0.00317,0.00058,0.00083,0.00017,0.00008],[-2,0.08125,0.08167,0,0,0.747,0.03192,0.033,0.0135,0.00733,0.00225,0.00117,0.00033,0.00025,0.00033],[-3,0.10567,0.00558,0.10125,0,0,0.11067,0.57958,0.04467,0.02517,0.01375,0.00708,0.00267,0.002,0.001,0.00067,0.00025],[-4,0.13992,0.00083,0.0125,0.10717,0,0,0.06783,0.0215,0.56383,0.02983,0.02383,0.01425,0.0085,0.00517,0.00225,0.00142,0.00058,0.00008,0.00033,0.00008,0,0,0.00008],[-5,0.16858,0.00008,0.00167,0.0185,0.10442,0,0,0.03333,0.0125,0.04275,0.531,0.03183,0.02142,0.01367,0.008,0.0055,0.00267,0.00192,0.00142,0.00058,0.00008,0,0,0.00008],[-6,0.16867,0,0.00017,0.00258,0.01942,0.11692,0,0,0.014,0.00542,0.04833,0.03792,0.50408,0.0295,0.02117,0.01242,0.00808,0.00558,0.00217,0.00158,0.00092,0.00058,0.00017,0.00017,0,0,0.00008,0.00008],[-7,0.18192,0,0.00033,0.001,0.00367,0.01975,0.12325,0,0,0.00542,0.0025,0.03817,0.03042,0.0365,0.478,0.02567,0.01683,0.01375,0.00817,0.00567,0.00425,0.00233,0.00092,0.00067,0.0005,0.00017,0.00008,0,0.00008],[-8,0.17483,0,0,0.00025,0.00067,0.0045,0.02567,0.13083,0,0,0.00167,0.0005,0.03108,0.02692,0.03633,0.03225,0.45358,0.02417,0.01792,0.01408,0.00933,0.00625,0.00375,0.00208,0.00158,0.00083,0.00033,0.00042,0,0.00008,0.00008],[-9,0.16817,0,0,0.00008,0.00025,0.00117,0.00458,0.02742,0.14333,0,0,0.00058,0.00083,0.01917,0.01675,0.03025,0.03242,0.03133,0.44292,0.0215,0.01742,0.01225,0.00992,0.00717,0.00467,0.00333,0.0015,0.00075,0.00125,0.00067,0.00025,0.00008],[-10,0.17556,0,0,0,0,0.00016,0.00087,0.00469,0.03074,0.14029,0,0,0.0004,0.00024,0.00834,0.00882,0.02113,0.02494,0.03186,0.029,0.43605,0.02288,0.01732,0.01358,0.01065,0.00755,0.00493,0.00326,0.00222,0.00159,0.00119,0.00095,0.0004,0.00016,0.00008,0.00008,0,0.00008]],"7":[[-1,0.08286,0,0.82,0.03429,0.02571,0.01714,0.01143,0.00571,0.00286],[-2,0.06,0.07429,0,0,0.77429,0.03143,0.03429,0.01714,0.00286,0.00286,0.00286],[-3,0.09143,0.00857,0.08,0,0,0.1,0.63714,0.03143,0.02286,0.02,0.00571,0.00286],[-4,0.10857,0.00286,0.01143,0.08571,0,0,0.05143,0.01143,0.62857,0.03143,0.01429,0.01429,0.01143,0.01143,0.00571,0.00857,0.00286],[-5,0.12857,0,0.00286,0.00857,0.08,0,0,0.02571,0.02286,0.03714,0.59429,0.03143,0.02571,0.01429,0.01714,0.00571,0,0.00286,0,0.00286],[-6,0.15143,0,0,0.00571,0.03429,0.12286,0,0,0.00857,0.00286,0.01714,0.01429,0.56857,0.02,0.01429,0.00857,0.01143,0.00286,0.00286,0.00571,0.00286,0.00286,0,0,0,0.00286],[-7,0.13429,0,0,0,0,0.00857,0.11714,0,0,0.00286,0,0.02857,0.03143,0.04286,0.54571,0.03143,0.01429,0.02286,0.00857,0.00571,0.00286,0,0,0,0.00286],[-8,0.14,0,0,0,0,0.00286,0.01429,0.12286,0,0,0,0,0.02571,0.01143,0.03714,0.03429,0.52286,0.01143,0.02,0.02286,0.00857,0.00857,0.00571,0,0.00857,0.00286],[-9,0.17429,0,0,0,0,0,0,0.03143,0.12286,0,0,0.00286,0,0.00286,0.00286,0.01714,0.02286,0.02,0.50286,0.02286,0.01714,0.01143,0.01714,0.01143,0.00286,0,0.00571,0.00286,0,0.00571,0.00286],[-10,0.1044,0,0,0,0,0,0,0.00549,0.02747,0.11264,0,0,0,0,0.00275,0.00824,0.02473,0.01648,0.01374,0.03571,0.53846,0.02747,0.02747,0.01923,0.01923,0.00275,0.00549,0.00549,0.00275]],"8":[[-1,0.09,0,0.8275,0.0225,0.0225,0.015,0.01,0.005,0.0075],[-2,0.06,0.0675,0,0,0.7825,0.03,0.035,0.02,0.0025,0.0025],[-3,0.095,0,0.06,0,0,0.07,0.71,0.0275,0.0125,0.015,0.0075,0,0,0,0.0025],[-4,0.0975,0.0025,0.0075,0.07,0,0,0.0525,0.01,0.67,0.035,0.0175,0.005,0.01,0.005,0.0025,0.0025,0.0025,0.01],[-5,0.12,0,0.005,0.0075,0.0775,0,0,0.025,0.0075,0.0125,0.6375,0.0325,0.0225,0.0125,0.0075,0.0125,0.0075,0.0075,0.0025,0.0025],[-6,0.1475,0,0,0,0.025,0.1175,0,0,0.005,0.0025,0.02,0.0225,0.59,0.02,0.005,0.015,0.0075,0.005,0.0075,0.005,0.0025,0,0,0,0,0.0025],[-7,0.115,0,0,0,0.0025,0.005,0.12,0,0,0,0,0.02,0.02,0.035,0.59,0.0175,0.0075,0.015,0.02,0.01,0.0075,0.0025,0.01,0,0.0025],[-8,0.13245,0,0,0,0,0.00083,0.01325,0.0952,0,0,0.00166,0.00248,0.00745,0.0149,0.02235,0.02401,0.57533,0.02152,0.02235,0.01656,0.00828,0.01821,0.00828,0.00662,0.00331,0.00166,0.00166,0.00166]]};
  const FUT = new Map();
  // tab: a config's own round-score table (phase 6: cfg.value.pmf), else the shipped WIN_PMF.
  const PMF_ID = new WeakMap();
  let PMF_N = 0;
  function pmfOf(humans, c, tab) {
    const T = tab || WIN_PMF;
    let best = null, bd = 99;
    for (const k in T) { const d = Math.abs(+k - humans); if (d < bd && T[k][c - 1]) { bd = d; best = k; } }
    return best ? T[best][c - 1] : [0, 1];
  }
  // Distribution of the sum of later rounds (in 10-point bins) plus G[i] = P(sum < lo + i) + P(sum = lo + i) / 2.
  function futureOf(humans, sizes, tab) {
    let id = '';
    if (tab) { id = PMF_ID.get(tab); if (!id) { id = 't' + (++PMF_N) + '|'; PMF_ID.set(tab, id); } }
    const key = id + humans + ':' + sizes.join(',');
    let f = FUT.get(key);
    if (f) return f;
    let lo = 0, p = new Float64Array([1]);
    for (const c of sizes) {
      const q = pmfOf(humans, c, tab), ql = q[0], qn = q.length - 1;
      const r = new Float64Array(p.length + qn - 1);
      for (let i = 0; i < p.length; i++) { if (p[i] === 0) continue; for (let j = 0; j < qn; j++) r[i + j] += p[i] * q[j + 1]; }
      lo += ql; p = r;
      let a = 0, b = p.length; // trim tails under 1e-7
      while (a < b - 1 && p[a] < 1e-7) a++;
      while (b > a + 1 && p[b - 1] < 1e-7) b--;
      if (a > 0 || b < p.length) { p = p.slice(a, b); lo += a; }
    }
    let s = 0; for (let i = 0; i < p.length; i++) s += p[i];
    const G = new Float64Array(p.length);
    let below = 0;
    for (let i = 0; i < p.length; i++) { p[i] /= s; G[i] = below + p[i] / 2; below += p[i]; }
    f = { lo, p, G, len: p.length };
    if (FUT.size > 200) FUT.clear();
    FUT.set(key, f);
    return f;
  }
  // Rounds still to come after the current one (a tie-break round counts as the last).
  function futureSizes(st) {
    const planned = SK.SCHEDULES[st.schedule] ? SK.SCHEDULES[st.schedule].sizes.length : 10;
    const out = [];
    for (let r = st.round + 1; r <= planned; r++) out.push(SK.cardsFor(st, r));
    return out;
  }
  // What a seat needs to score a round by win chance (null: score by round points, as v1).
  function winCtx(st, me, cfg) {
    if (!cfg || !cfg.value || st.scoring === 'rascal' || !st.scores) return null;
    return { me, n: st.n, ghost: st.ghost == null ? -1 : st.ghost, base: st.scores.slice(), fut: futureOf(st.humans, futureSizes(st), cfg.value.pmf || null),
      mix: cfg.value.mix || 0, T: new Float64Array(st.n), gap: new Int32Array(st.n) };
  }
  // Chance that seat ctx.me wins the game when the totals after this round are ctx.T.
  function winChance(ctx) {
    const T = ctx.T, me = ctx.me, f = ctx.fut, gap = ctx.gap, len = f.len, lo = f.lo, p = f.p, G = f.G;
    let k = 0;
    for (let q = 0; q < ctx.n; q++) if (q !== me && q !== ctx.ghost) gap[k++] = Math.round((T[me] - T[q]) / 10);
    let sum = 0;
    for (let i = 0; i < len; i++) {
      let prod = p[i];
      if (prod < 1e-12) continue;
      for (let j = 0; j < k && prod > 0; j++) {
        const idx = i + gap[j];
        if (idx < 0) prod = 0; else if (idx < len) prod *= G[idx];
      }
      sum += prod;
    }
    return sum;
  }
  // A finished simulated round's value for ctx.me: 100 x win chance (+ mix x its round points, which also
  // breaks ties when the game is already decided). map[s] = real seat of sim seat s (null: the same);
  // meSim = ctx.me's sim seat; cannon: score that seat as if it fired Cannonball.
  function winValue(S, ctx, map, meSim, cannon) {
    const T = ctx.T;
    let mine = 0;
    for (let s = 0; s < S.n; s++) {
      if (s === S.ghost) continue;
      const real = map ? map[s] : s;
      const pts = simScoreF(S, s, s === meSim && cannon ? true : null);
      if (s === meSim) mine = pts;
      T[real] = ctx.base[real] + pts;
    }
    return 100 * winChance(ctx) + ctx.mix * mine;
  }
  function setWinPmf(x) { WIN_PMF = x || {}; FUT.clear(); }

  // Groups cards that play the same in a simulation (any escape, either mermaid,
  // any pirate), so each is tried once.
  function playGroup(id) {
    switch (CK[id]) { case KE: return 100; case KP: return 101; case KM: return 102; case KL: return 103; default: return id; }
  }

  /* Average round score of each option for seat `me` (Hard, hints, study).
   * `effort` is the number of sampled worlds the old code would have used (40 =
   * Hard's normal thinking); the real number of worlds adapts to how many
   * options are still in the running. Returns [{id, as, ev, n}] best first. */
  function evaluatePlays(st, me, effort, rand, cfg) {
    rand = rand || Math.random;
    cfg = cfg || CONFIG.hard;
    const W = cfg.work, mult = multOf(cfg, st.humans);
    const legal = legalFrom(st.hands[me], st.trick);
    const opts = optionsFor(legal);
    for (const o of opts) { o.ev = 0; o.n = 0; }
    if (opts.length < 2) return opts;
    const uniq = [], seen = {};
    for (const o of opts) {
      const key = playGroup(o.id) + ':' + (o.as || '');
      if (seen[key] == null) { seen[key] = uniq.length; uniq.push(o); }
      o.g = seen[key];
    }
    if (uniq.length > 1 && cfg.endgame && st.hands[me].length <= cfg.endgame.cards) {
      endgame(st, me, rand, cfg, uniq, Math.max(16, Math.round(cfg.endgame.worlds * mult)));
    } else if (uniq.length > 1) {
      let per = -1; // card plays in one rollout
      for (let p = 0; p < st.n; p++) per += st.hands[p] ? st.hands[p].length : st.handCounts[p];
      const scale = Math.max(0.25, Math.min(1.5, (effort || 40) / 40));
      const maxRuns = Math.floor(W.plays * mult * scale / Math.max(1, per));
      const maxWorlds = Math.round(W.maxWorlds * mult);
      const vals = uniq.map(() => new Float32Array(maxWorlds)), alive = new Uint8Array(uniq.length), cnt = new Int32Array(uniq.length);
      const nextWorld = worldSampler(st, me, rand, SIM_T, cfg.infer, cfg.policy);
      const P = cfg.policy, ctx = winCtx(st, me, cfg);
      let loaded = -1;
      race(uniq.length, maxWorlds, maxRuns, W.minWorlds, (o, s) => {
        if (loaded !== s) { nextWorld(); loaded = s; }
        simCopy(SIM_W, SIM_T);
        simAdd(SIM_W, me, uniq[o].id, uniq[o].as === 'esc' ? 2 : uniq[o].as === 'pir' ? 1 : 0);
        rollOutF(SIM_W, P);
        return ctx ? winValue(SIM_W, ctx, null, me, false) : simScoreF(SIM_W, me);
      }, alive, vals, cnt);
      // an option dropped early keeps the average of the worlds it did play
      uniq.forEach((u, o) => { let sum = 0; for (let i = 0; i < cnt[o]; i++) sum += vals[o][i]; u.ev = sum / cnt[o]; u.n = cnt[o]; });
    }
    for (const o of opts) { o.ev = uniq[o.g].ev; o.n = uniq[o.g].n; }
    for (const o of opts) delete o.g;
    opts.sort((a, b) => b.ev - a.ev);
    return opts;
  }

  // ------------------------------------------------------------ last tricks (Expert v4, phase 4)
  // With few cards left, plain sampling lets the rollout policy make this seat's LATER moves too. Here they
  // are searched instead, alpha-mu style (Cazenave & Ventos 2019): over a fixed set of sampled worlds, at each
  // of this seat's later turns one move is chosen for all worlds that look the same from the seat (same cards
  // seen since the root), the move with the best total over those worlds. The others play the rollout policy.
  const EG_POOL = [], EG_ROOT = [];
  function egSims(depth, k) { const a = EG_POOL[depth] || (EG_POOL[depth] = []); while (a.length < k) a.push(new Sim()); return a; }
  const EG_OID = [], EG_OAS = [];
  // This seat's options in Sim S (escapes, pirates, mermaids each tried once).
  function egOptions(S, me, outId, outAs) {
    const base = me * HS, L = S.hl[me], ls = S.sLegal;
    const follow = ls >= 0 && S.pm[me * 4 + ls] !== 0;
    const seen = {};
    let k = 0;
    for (let i = 0; i < L; i++) {
      const id = S.hand[base + i];
      if (follow && CK[id] === KN && CSU[id] !== ls) continue;
      const g = playGroup(id);
      if (CK[id] === KT) { if (!seen['t1']) { seen['t1'] = 1; outId[k] = id; outAs[k++] = 1; } if (!seen['t2']) { seen['t2'] = 1; outId[k] = id; outAs[k++] = 2; } continue; }
      if (seen[g]) continue;
      seen[g] = 1; outId[k] = id; outAs[k++] = 0;
    }
    return k;
  }
  // The others play (rollout policy) until it is seat me's turn or the round ends; returns what me saw.
  function egAdvance(S, me, P) {
    let key = '';
    while (S.tricksDone < S.cards && S.turn !== me) {
      const p = S.turn;
      if (S.hl[p] === 0) return key + '!';
      let id, as;
      if (p === S.ghost) { id = S.hand[p * HS + S.hl[p] - 1]; as = 2; } else { choose(S, p, P); id = CH_id; as = CH_as; }
      key += playGroup(id) + (as === 2 ? 'e' : '') + ',';
      simAdd(S, p, id, as);
    }
    return key;
  }
  function egValue(S, me, ctx) { return ctx ? winValue(S, ctx, null, me, false) : simScoreF(S, me); }
  // states[0..cnt-1]: worlds at seat me's turn, all looking the same to me. Returns the best total value;
  // at the root (totals given) also each option's total.
  function egNode(states, cnt, me, P, ctx, depth, totals) {
    const oid = EG_OID[depth] || (EG_OID[depth] = new Uint8Array(40)), oas = EG_OAS[depth] || (EG_OAS[depth] = new Uint8Array(40));
    const no = totals ? totals.n : egOptions(states[0], me, oid, oas);
    if (totals) for (let o = 0; o < no; o++) { oid[o] = totals.id[o]; oas[o] = totals.as[o]; }
    const kids = egSims(depth, cnt), keys = new Array(cnt);
    let best = -Infinity;
    for (let o = 0; o < no; o++) {
      for (let i = 0; i < cnt; i++) { simCopy(kids[i], states[i]); simAdd(kids[i], me, oid[o], oas[o]); keys[i] = egAdvance(kids[i], me, P); }
      let total = 0;
      if (kids[0].tricksDone >= kids[0].cards || kids[0].hl[me] === 0) {
        for (let i = 0; i < cnt; i++) total += egValue(kids[i], me, ctx);
      } else {
        const groups = new Map();
        for (let i = 0; i < cnt; i++) { const g = groups.get(keys[i]); if (g) g.push(kids[i]); else groups.set(keys[i], [kids[i]]); }
        for (const g of groups.values()) {
          if (g[0].tricksDone >= g[0].cards) { for (const S of g) total += egValue(S, me, ctx); continue; }
          total += egNode(g, g.length, me, P, ctx, depth + 1, null);
        }
      }
      if (totals) totals.v[o] = total;
      if (total > best) best = total;
    }
    return best;
  }
  // Root: uniq options (as in evaluatePlays) over W worlds; sets u.ev / u.n.
  function endgame(st, me, rand, cfg, uniq, W) {
    const nextWorld = worldSampler(st, me, rand, SIM_T, cfg.infer, cfg.policy);
    while (EG_ROOT.length < W) EG_ROOT.push(new Sim());
    const roots = EG_ROOT;
    for (let s = 0; s < W; s++) { nextWorld(); simCopy(roots[s], SIM_T); }
    const totals = { n: uniq.length, id: new Uint8Array(uniq.length), as: new Uint8Array(uniq.length), v: new Float64Array(uniq.length) };
    uniq.forEach((u, o) => { totals.id[o] = u.id; totals.as[o] = u.as === 'esc' ? 2 : u.as === 'pir' ? 1 : 0; });
    egNode(roots, W, me, cfg.policy, winCtx(st, me, cfg), 0, totals);
    uniq.forEach((u, o) => { u.ev = totals.v[o] / W; u.n = W; });
  }

  // ------------------------------------------------------------ bidding
  // A table for studying a bid: you are seat 0 with spec.hand, the rest of the
  // deck is dealt at random to the others, who bid the way Medium does.
  function bidTable(spec) {
    const humans = spec.players;
    const ghost = humans === 2 && spec.ghost !== false ? 2 : -1;
    const n = ghost >= 0 ? 3 : humans;
    const opts = Object.assign({}, spec.opts || {});
    if (humans === 2) opts.loot = false;
    const deck = SK.deckIds(opts);
    const cards = spec.hand.length;
    const handSet = new Set(spec.hand);
    const before = Math.max(0, Math.min(humans - 1, spec.before || 0));
    const leader = ghost >= 0 ? (before ? 1 : 0) : (humans - before) % humans;
    const fake = {
      n, cards, scoring: spec.scoring || 'sk', opts, played: [], ghost, roundLeader: leader,
      bids: new Array(n).fill(0), cannon: new Array(n).fill(false), won: new Array(n).fill(0), bonus: new Array(n).fill(0),
      alliances: [], trick: [], order: SK.trickOrder({ n, ghost, roundLeader: leader }, leader), tricksDone: 0,
    };
    fake.turn = fake.order[0];
    return { humans, ghost, n, cards, deckCounts: countsOf(deck), rest: deck.filter(id => !handSet.has(id)), hand: spec.hand.slice(), fake };
  }
  // Hand features for the opponent bid model: 1, cards, then counts of Skull King, mermaids,
  // pirates (+Tigress), escapes (+Loot), Kraken, Whale, black 1-7 / 8-11 / 12-14,
  // coloured 1-7 / 8-10 / 11-12 / 13 / 14.
  const NF = 16;
  const FEAT_OF = new Int8Array(NC);
  for (let id = 0; id < NC; id++) {
    const c = CARDS[id];
    FEAT_OF[id] = c.k === 'sk' ? 2 : c.k === 'mer' ? 3 : (c.k === 'pir' || c.k === 'tig') ? 4 : (c.k === 'esc' || c.k === 'loot') ? 5 : c.k === 'kra' ? 6 : c.k === 'wha' ? 7
      : c.s === 0 ? (c.r <= 7 ? 8 : c.r <= 11 ? 9 : 10) : (c.r <= 7 ? 11 : c.r <= 10 ? 12 : c.r <= 12 ? 13 : c.r === 13 ? 14 : 15);
  }
  function handFeatures(h, cards, x) {
    x = x || new Float64Array(NF);
    x.fill(0); x[0] = 1; x[1] = cards;
    for (let i = 0; i < h.length; i++) x[FEAT_OF[h[i]]]++;
    return x;
  }
  const cardsBucket = c => (c <= 3 ? 'a' : c <= 6 ? 'b' : 'c');
  const FX = new Float64Array(NF);
  // How another seat bids in the study (cfg.oppBid). null = like Medium (expected
  // tricks x 1.15); { lin: { "<players>:<a|b|c>": [16 weights] } } = a linear model of
  // the hand's card counts, fitted to how frozen Hard bids (tools/fit-oppbid.js).
  function oppBidOf(model, h, t) {
    if (!model) return mediumBid(h, t.humans - 1, t.cards, t.deckCounts);
    const w = model.lin[t.humans + ':' + cardsBucket(t.cards)] || model.lin['*:' + cardsBucket(t.cards)];
    handFeatures(h, t.cards, FX);
    let s = 0; for (let i = 0; i < NF; i++) s += w[i] * FX[i];
    return Math.max(0, Math.min(t.cards, Math.round(s)));
  }
  // Deal one random world for that table into Sim T.
  function bidDeal(t, rand, T, model) {
    SK.shuffle(t.rest, rand);
    const hands = [t.hand];
    for (let p = 1; p < t.n; p++) {
      const h = t.rest.slice((p - 1) * t.cards, p * t.cards);
      hands.push(h);
      t.fake.bids[p] = p === t.ghost ? 0 : oppBidOf(model, h, t);
    }
    simLoad(T, t.fake, hands);
  }

  /* Monte Carlo bid study for a hand (the bid advisor, hints, study).
   * spec: {hand, players (2-8, people at the table), before (how many play before
   *        you on the first trick), opts, scoring, ghost (2 players), samples, rand}
   * Returns per bid: hit chance, average points, trick distribution; plus best.
   * Run it in chunks by passing `acc` back in. */
  function bidStudy(spec, acc) {
    const rand = spec.rand || Math.random;
    const cfg = spec.cfg || CONFIG.hard, P = cfg.policy;
    const t = bidTable(spec);
    if (!acc) {
      acc = { samples: 0, bids: [] };
      for (let b = 0; b <= t.cards; b++) acc.bids.push({ bid: b, hit: 0, pts: 0, ptsCannon: 0, dist: new Array(t.cards + 1).fill(0) });
    }
    const rascal = t.fake.scoring === 'rascal';
    const ctx = spec.ctx || null, map = ctx ? seatMap(ctx.me, spec.players, t.n) : null; // Expert v2: win chance
    for (let s = 0; s < spec.samples; s++) {
      bidDeal(t, rand, SIM_T, cfg.oppBid);
      for (const row of acc.bids) {
        simCopy(SIM_W, SIM_T);
        SIM_W.bids[0] = row.bid;
        rollOutF(SIM_W, P);
        const w = SIM_W.won[0];
        row.dist[w]++;
        if (w === row.bid) row.hit++;
        row.pts += ctx ? winValue(SIM_W, ctx, map, 0, false) : simScoreF(SIM_W, 0);
        if (rascal) row.ptsCannon += ctx ? winValue(SIM_W, ctx, map, 0, true) : simScoreF(SIM_W, 0, true);
      }
      acc.samples++;
    }
    let best = null;
    for (const row of acc.bids) {
      row.chance = row.hit / acc.samples;
      row.avg = row.pts / acc.samples;
      row.avgCannon = row.ptsCannon / acc.samples;
      if (!best || row.avg > best.avg) best = row;
    }
    acc.best = best.bid;
    return acc;
  }

  // ------------------------------------------------------------ learned bid model (phase 5)
  // A small net that predicts, for every bid, the average round points and the trick distribution Expert's
  // bid study would find (tools/bidnet-data.js labels, tools/bidnet-train.py). Inputs: the hand's card
  // counts, table size, seat order, rule options, hand size.
  // derived: 11 more "opinion" inputs (docs/expert-computer-plan.md, Derived inputs): Medium's expected
  // tricks / 10 and each card's chance to win if led into everyone else, highest first (10 slots).
  const BN_F = 38, BN_FD = 49;
  function bidNetFeatures(hand, players, before, opts, x, derived) {
    x = x || new Float64Array(derived ? BN_FD : BN_F);
    x.fill(0);
    const c = hand.length;
    for (let i = 0; i < c; i++) x[FEAT_OF[hand[i]]]++;
    x[0] = 1; x[1] = c / 10;
    x[16 + Math.max(0, Math.min(6, players - 2))] = 1;
    x[23] = players > 1 ? before / (players - 1) : 0; x[24] = before === 0 ? 1 : 0;
    opts = opts || {};
    x[25] = opts.kraken ? 1 : 0; x[26] = opts.whale ? 1 : 0; x[27] = opts.loot ? 1 : 0;
    x[28 + Math.max(0, Math.min(9, c - 1))] = 1;
    if (derived) {
      const cn = countsOf(SK.deckIds(opts));
      for (const id of hand) addCard(cn, id, -1);
      const H = (players - 1 + (players === 2 ? 1 : 0)) * c, pw = [];
      for (const id of hand) {
        const k = CARDS[id].k;
        pw.push(k === 'kra' || k === 'loot' || k === 'esc' ? 0 : pWin([k === 'tig' ? { p: 0, id, as: 'pir' } : { p: 0, id }], 0, cn, H));
      }
      pw.sort((a, b) => b - a);
      let E = 0; for (let i = 0; i < pw.length; i++) { E += pw[i]; if (i < 10) x[39 + i] = pw[i]; }
      x[38] = E / 10;
    }
    return x;
  }
  let BID_NET = null;
  const BN_X = new Float64Array(BN_F), BN_XD = new Float64Array(BN_FD);
  // The raw outputs: 11 points per bid (/100), then 11 x 11 trick logits (bid, tricks).
  function bidNetForward(net, x) {
    let a = x;
    for (let l = 0; l < net.layers.length; l++) {
      const L = net.layers[l], nin = a.length, nout = L.b.length, z = new Float64Array(nout);
      for (let o = 0; o < nout; o++) {
        let s = L.b[o];
        const row = o * nin;
        for (let i = 0; i < nin; i++) s += L.W[row + i] * a[i];
        z[o] = l < net.layers.length - 1 && s < 0 ? 0 : s;
      }
      a = z;
    }
    return a;
  }
  // Predicted average points of each bid 0..cards (and, with dist, each bid's trick distribution).
  function bidNetEval(net, hand, players, before, opts, dist) {
    const der = net.f > BN_F;
    const a = bidNetForward(net, bidNetFeatures(hand, players, before, opts, der ? BN_XD : BN_X, der));
    const c = hand.length, v = [];
    for (let b = 0; b <= c; b++) v.push(a[b] * 100);
    if (!dist) return { v };
    const d = [];
    for (let b = 0; b <= c; b++) {
      let m = -Infinity; for (let w = 0; w <= c; w++) m = Math.max(m, a[11 + 11 * b + w]);
      let s = 0; const row = [];
      for (let w = 0; w <= c; w++) { const e = Math.exp(a[11 + 11 * b + w] - m); row.push(e); s += e; }
      d.push(row.map(e => e / s));
    }
    return { v, d };
  }
  // Weights come as int16 base64 with one scale per tensor (tools/bidnet-train.py).
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function unpack16(s, scale) {
    const bytes = [];
    let acc = 0, bits = 0;
    for (let i = 0; i < s.length; i++) {
      const v = B64.indexOf(s[i]);
      if (v < 0) continue; // '=' padding
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); }
    }
    const out = new Float64Array(bytes.length >> 1);
    for (let i = 0; i < out.length; i++) {
      let x = bytes[2 * i] | (bytes[2 * i + 1] << 8);
      if (x >= 32768) x -= 65536;
      out[i] = x * scale;
    }
    return out;
  }
  function bidNetLoad(q) {
    return { f: q.f || BN_F, layers: q.layers.map(L => typeof L.W === 'string'
      ? { W: unpack16(L.W, L.Ws), b: unpack16(L.b, L.bs) } : { W: Float64Array.from(L.W), b: Float64Array.from(L.b) }) };
  }
  function setBidNet(x) { BID_NET = x ? bidNetLoad(x) : null; }

  // The study table puts you in seat 0 and the others in play order after you: real seat of study seat s.
  function seatMap(me, humans, n) {
    const m = new Int8Array(n);
    for (let s = 0; s < n; s++) m[s] = s < humans ? (me + s) % humans : s;
    return m;
  }

  // Hard's bid: the same study as the advisor, but run as a race, so the bids
  // that are clearly worse stop early and the close ones get many more deals.
  function searchBid(spec, rand, cfg) {
    cfg = cfg || CONFIG.hard;
    const W = cfg.work, mult = multOf(cfg, spec.players), P = cfg.policy;
    const t = bidTable(spec);
    if (t.cards === 0) return 0;
    // Phase 5: the learned bid model picks which bids are worth racing (those within cfg.bidNet.keep points
    // of its best); without it every bid 0..cards is raced.
    let cand = null;
    if (cfg.bidNet && BID_NET) {
      const v = bidNetEval(BID_NET, spec.hand, spec.players, spec.before, spec.opts).v;
      const top = Math.max(...v);
      cand = [];
      for (let b = 0; b <= t.cards; b++) if (v[b] >= top - cfg.bidNet.keep) cand.push(b);
      if (cand.length === 1) return cand[0];
    }
    const nB = cand ? cand.length : t.cards + 1;
    const maxWorlds = Math.round(W.bidMaxWorlds * mult);
    const maxRuns = Math.floor(W.bidPlays * mult / (t.n * t.cards));
    const vals = [], alive = new Uint8Array(nB), cnt = new Int32Array(nB);
    for (let b = 0; b < nB; b++) vals.push(new Float32Array(maxWorlds));
    const ctx = spec.ctx || null, map = ctx ? seatMap(ctx.me, spec.players, t.n) : null;
    let loaded = -1;
    race(nB, maxWorlds, maxRuns, W.minWorlds, (o, s) => {
      if (loaded !== s) { bidDeal(t, rand, SIM_T, cfg.oppBid); loaded = s; }
      simCopy(SIM_W, SIM_T);
      SIM_W.bids[0] = cand ? cand[o] : o;
      rollOutF(SIM_W, P);
      return ctx ? winValue(SIM_W, ctx, map, 0, false) : simScoreF(SIM_W, 0);
    }, alive, vals, cnt);
    let best = 0, bm = -Infinity;
    for (let b = 0; b < nB; b++) {
      if (!alive[b]) continue;
      let m = 0; for (let i = 0; i < cnt[b]; i++) m += vals[b][i];
      m /= cnt[b];
      if (m > bm) { bm = m; best = b; }
    }
    return cand ? cand[best] : best;
  }

  // ------------------------------------------------------------ players
  // All take a view (what that seat may see) and return an action body.
  // The config a searching level uses (null for Easy/Medium). Expert reads only
  // its seat's view and never players[].kind / name / level: it treats every
  // other seat alike, person or computer.
  function cfgOf(level, cfg) {
    if (level === 'hard') return CONFIG.hard;
    if (level === 'expert') return cfg || CONFIG.expert;
    return null;
  }
  function decideBid(st, seat, level, rand, cfg) {
    rand = rand || Math.random;
    const hand = st.hands[seat];
    const others = st.humans - 1 + (st.ghost >= 0 ? 1 : 0);
    const c = cfgOf(level, cfg);
    if (c) {
      return { bid: searchBid({ hand, players: st.humans, before: beforeCount(st, seat), opts: st.opts,
        scoring: st.scoring, ghost: st.ghost >= 0, ctx: winCtx(st, seat, c) }, rand, c) };
    }
    let b = mediumBid(hand, others, st.cards, countsOf(SK.deckIds(st.opts)));
    if (level === 'easy') {
      const r = rand();
      if (r < 0.25) b -= 1; else if (r > 0.75) b += 1;
      b = Math.max(0, Math.min(st.cards, b));
    }
    return { bid: b };
  }

  function decideCannon(st, seat, level, rand, cfg) {
    rand = rand || Math.random;
    if (level === 'easy') return { on: rand() < 0.25 }; // by feel: a gamble now and then
    // Medium looks at a small sample of deals, Hard and Expert at a much bigger one.
    const c = cfgOf(level, cfg);
    const spec = { hand: st.hands[seat], players: st.humans, before: beforeCount(st, seat), opts: st.opts,
      scoring: 'rascal', ghost: st.ghost >= 0, samples: c ? Math.round(c.work.cannonDeals * multOf(c, st.humans)) : 16, rand, cfg: c,
      ctx: winCtx(st, seat, c) };
    const acc = c ? bidStudy(spec) : bidStudyClassic(spec);
    const row = acc.bids[st.bids[seat]];
    return { on: row.avgCannon > row.avg };
  }

  function seatSim(st, seat) {
    return simFromState(st, st.hands.map((h, p) => (p === seat ? h : new Array(h ? h.length : st.handCounts[p]).fill(-1))));
  }

  function decidePlay(st, seat, level, rand, cfg) {
    rand = rand || Math.random;
    const c = cfgOf(level, cfg);
    if (c) {
      const opts = evaluatePlays(st, seat, 40, rand, c);
      decidePlay.last = opts; // every option's searched value (tools/exit-data.js, phase 6)
      return { id: opts[0].id, as: opts[0].as };
    }
    const sim = seatSim(st, seat);
    return level === 'easy' ? easyChoice(sim, seat, rand) : mediumChoice(sim, seat);
  }

  // Chance each legal card wins the current trick if played now (medium's
  // estimate from the unseen cards). Tigress counted as a pirate.
  function cardOdds(st, seat) {
    const sim = seatSim(st, seat);
    const cn = copyCounts(sim.rem);
    for (const id of st.hands[seat]) addCard(cn, id, -1);
    const H = cardsAfter(sim);
    const out = {};
    for (const id of legalFrom(st.hands[seat], st.trick)) {
      const pl = CARDS[id].k === 'tig' ? { p: seat, id, as: 'pir' } : { p: seat, id };
      out[id] = pWin(st.trick.concat([pl]), seat, cn, H);
    }
    return out;
  }

  // "Can it be beaten?" table: chance that nobody else holds a card that can
  // legally beat `id` when you lead it, by random deal (Monte Carlo).
  function unbeatenChance(id, players, cards, opts, samples, rand) {
    rand = rand || Math.random;
    const deck = SK.deckIds(opts).filter(x => x !== id);
    const lead = CARDS[id].k === 'tig' ? { p: 0, id, as: 'pir' } : { p: 0, id };
    let safe = 0;
    for (let s = 0; s < samples; s++) {
      SK.shuffle(deck, rand);
      let beaten = false;
      for (let p = 1; p < players && !beaten; p++) {
        const hand = deck.slice((p - 1) * cards, p * cards);
        for (const x of legalFrom(hand, [lead])) {
          const pl = CARDS[x].k === 'tig' ? { p, id: x, as: 'pir' } : { p, id: x };
          const r = resolveTrick([lead, pl]);
          if (r.winner === p || r.destroyed) { beaten = true; break; }
        }
      }
      if (!beaten) safe++;
    }
    return safe / samples;
  }

  // Pirate abilities for computer seats (simple rules of thumb).
  function decideAbility(st, seat) {
    const a = st.pending.ability;
    const need = st.bids[seat] - st.won[seat];
    const hand = st.hands[seat];
    if (a === 'rosie') {
      if (need > 0) return { lead: seat };
      let p = (seat + 1) % st.n; if (p === st.ghost) p = (p + 1) % st.n;
      return { lead: p };
    }
    if (a === 'bendt') {
      const k = st.pending.drawn ? st.pending.drawn.length : 2;
      const sorted = hand.slice().sort((x, y) => (need > 0 ? power(x) - power(y) : power(y) - power(x)));
      // when trying to lose, keep escapes; when trying to win, drop the weakest
      const keepEsc = sorted.filter(id => !(need <= 0 && power(id) < 0.05));
      return { discard: (keepEsc.length >= k ? keepEsc : sorted).slice(0, k) };
    }
    if (a === 'rascal') {
      const left = hand.length;
      if (need === 0 && hand.every(id => power(id) < 0.45)) return { bet: 20 };
      if (need === 0 || (need > 0 && need <= left && left <= 1)) return { bet: 10 };
      return { bet: 0 };
    }
    if (a === 'harry') {
      const left = st.cards - st.tricksDone;
      const sim = seatSim(st, seat);
      const cn = copyCounts(sim.rem); for (const id of hand) addCard(cn, id, -1);
      let E = 0;
      for (const id of hand) {
        const k = CARDS[id].k;
        if (k === 'kra' || k === 'loot' || k === 'esc') continue;
        E += pWin([{ p: seat, id, as: k === 'tig' ? 'pir' : undefined }], seat, cn, cardsAfterLead(st, seat));
      }
      const target = st.won[seat] + (left ? Math.round(E) : 0);
      const d = Math.max(-1, Math.min(1, target - st.bids[seat]));
      return { delta: d };
    }
    return {}; // juanita
  }
  function cardsAfterLead(st, seat) {
    let H = 0;
    for (let p = 0; p < st.n; p++) if (p !== seat) H += st.hands[p] ? st.hands[p].length : st.handCounts[p];
    return H;
  }

  // One entry point for a computer seat: returns the action to apply, or null.
  // cfg: Expert's config (default CONFIG.expert); deadlineMs: the page's safety
  // net (performance.now() time to stop searching), never used in tests.
  function act(view, seat, level, rand, cfg, deadlineMs) {
    DEADLINE = deadlineMs || 0;
    try {
      if (view.phase === 'bid' && view.bids[seat] == null) return Object.assign({ type: 'bid', seat }, decideBid(view, seat, level, rand, cfg));
      if (view.phase === 'cannon' && !view.cannonIn[seat]) return Object.assign({ type: 'cannon', seat }, decideCannon(view, seat, level, rand, cfg));
      if (view.phase === 'play' && view.turn === seat) {
        const d = decidePlay(view, seat, level, rand, cfg);
        return { type: 'play', seat, card: d.id, as: d.as };
      }
      if (view.phase === 'ability' && view.pending && view.pending.seat === seat) return Object.assign({ type: 'ability', seat }, decideAbility(view, seat));
      return null;
    } finally { DEADLINE = 0; }
  }
  // Build tag of a level's seat (arena rows, game log).
  function tagOf(level, cfg) {
    const c = cfgOf(level, cfg);
    if (!c) return level + '@2026-12';
    if (level === 'hard') return c.tag;
    const m = c.mult || {};
    return c.tag + '/b' + (m['*'] != null ? m['*'] : 1) + '/s0/neutral';
  }

  const AI = {
    newCounts, addCard, countsOf, copyCounts, noneOf, pWin, power, optionsFor,
    simFromState, simPlay, simScore, rollout, mediumChoice, easyChoice,
    expectedTricksCounts, mediumBid, determinize, evaluatePlays, bidStudy, bidStudyClassic, searchBid, beforeCount,
    Sim, simLoad, simAdd, simCopy, simScoreF, rollOutF, choose, resolveF, noneOfF, expLead, PARAMS, HARD, INFER,
    CONFIG, makeConfig, configHash, multOf, tagOf, cfgOf, oppBidOf, worldWeight, worldSampler, handFeatures, cardsBucket, NF,
    futureOf, futureSizes, winCtx, winChance, setWinPmf, winPmf: () => WIN_PMF, seatMap, replayRound, inferObs, inferWeight, bidNetFeatures, bidNetEval, bidNetForward, bidNetLoad, setBidNet, policyFeatures, NFP,
    lastResult: () => ({ w: R_w, wi: R_wi, how: R_how, bonus: R_bonus, next: R_next }), lastChoice: () => ({ id: CH_id, as: CH_as }),
    decideBid, decideCannon, decidePlay, decideAbility, act, cardOdds, unbeatenChance,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.SKAI = AI;
})(typeof self !== 'undefined' ? self : this);
