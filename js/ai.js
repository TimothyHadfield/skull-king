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
    CH_id = O_ID[best]; CH_as = O_AS[best];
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
  function worldWeight(S, me, inf) {
    let w = 1;
    const left = S.cards - S.tricksDone;
    for (let q = 0; q < S.n; q++) {
      if (q === me || q === S.ghost) continue;
      const need = S.bids[q] - S.won[q];
      if (need < 0 || need > left) continue; // already off its bid: the hand says nothing
      const d = (inf.lin ? linFit(S, q, inf.lin) : expLead(S, q) * inf.scale + inf.shift) - need;
      w *= inf.floor + (1 - inf.floor) * Math.exp(-d * d / (2 * inf.sigma * inf.sigma));
    }
    return w;
  }
  // Returns a function that loads the next sampled world into Sim T.
  function worldSampler(st, me, rand, T, inf) {
    let cur = null, curW = 0;
    const infer = inf.on && st.phase !== 'bid';
    return function next() {
      if (!infer) { simLoad(T, st, determinize(st, me, rand)); return; }
      for (let k = cur ? 0 : -4; k < inf.tries; k++) { // a few extra tries before the first world
        const h = determinize(st, me, rand);
        simLoad(T, st, h);
        const w = worldWeight(T, me, inf);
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
    expert: {
      tag: 'expert@v1.1', policy: [0.925, 0.2, 0.27, 0.275, 0.5, 0.0094, 0, 1],
      infer: Object.assign({}, INFER, { sigma: 0.9, floor: 0.02, tries: 5, lin: OPP_LIN_V2 }),
      work: Object.assign({}, HARD), mult: { '*': 1 }, oppBid: { lin: OPP_LIN_V2 },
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
    const s = canon([Array.from(cfg.policy), cfg.infer, cfg.work, cfg.mult, cfg.oppBid]);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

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
    if (uniq.length > 1) {
      let per = -1; // card plays in one rollout
      for (let p = 0; p < st.n; p++) per += st.hands[p] ? st.hands[p].length : st.handCounts[p];
      const scale = Math.max(0.25, Math.min(1.5, (effort || 40) / 40));
      const maxRuns = Math.floor(W.plays * mult * scale / Math.max(1, per));
      const maxWorlds = Math.round(W.maxWorlds * mult);
      const vals = uniq.map(() => new Float32Array(maxWorlds)), alive = new Uint8Array(uniq.length), cnt = new Int32Array(uniq.length);
      const nextWorld = worldSampler(st, me, rand, SIM_T, cfg.infer);
      const P = cfg.policy;
      let loaded = -1;
      race(uniq.length, maxWorlds, maxRuns, W.minWorlds, (o, s) => {
        if (loaded !== s) { nextWorld(); loaded = s; }
        simCopy(SIM_W, SIM_T);
        simAdd(SIM_W, me, uniq[o].id, uniq[o].as === 'esc' ? 2 : uniq[o].as === 'pir' ? 1 : 0);
        rollOutF(SIM_W, P);
        return simScoreF(SIM_W, me);
      }, alive, vals, cnt);
      // an option dropped early keeps the average of the worlds it did play
      uniq.forEach((u, o) => { let sum = 0; for (let i = 0; i < cnt[o]; i++) sum += vals[o][i]; u.ev = sum / cnt[o]; u.n = cnt[o]; });
    }
    for (const o of opts) { o.ev = uniq[o.g].ev; o.n = uniq[o.g].n; }
    for (const o of opts) delete o.g;
    opts.sort((a, b) => b.ev - a.ev);
    return opts;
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
    for (let s = 0; s < spec.samples; s++) {
      bidDeal(t, rand, SIM_T, cfg.oppBid);
      for (const row of acc.bids) {
        simCopy(SIM_W, SIM_T);
        SIM_W.bids[0] = row.bid;
        rollOutF(SIM_W, P);
        const w = SIM_W.won[0];
        row.dist[w]++;
        if (w === row.bid) row.hit++;
        row.pts += simScoreF(SIM_W, 0);
        if (rascal) row.ptsCannon += simScoreF(SIM_W, 0, true);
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

  // Hard's bid: the same study as the advisor, but run as a race, so the bids
  // that are clearly worse stop early and the close ones get many more deals.
  function searchBid(spec, rand, cfg) {
    cfg = cfg || CONFIG.hard;
    const W = cfg.work, mult = multOf(cfg, spec.players), P = cfg.policy;
    const t = bidTable(spec);
    const nB = t.cards + 1;
    if (t.cards === 0) return 0;
    const maxWorlds = Math.round(W.bidMaxWorlds * mult);
    const maxRuns = Math.floor(W.bidPlays * mult / (t.n * t.cards));
    const vals = [], alive = new Uint8Array(nB), cnt = new Int32Array(nB);
    for (let b = 0; b < nB; b++) vals.push(new Float32Array(maxWorlds));
    let loaded = -1;
    race(nB, maxWorlds, maxRuns, W.minWorlds, (b, s) => {
      if (loaded !== s) { bidDeal(t, rand, SIM_T, cfg.oppBid); loaded = s; }
      simCopy(SIM_W, SIM_T);
      SIM_W.bids[0] = b;
      rollOutF(SIM_W, P);
      return simScoreF(SIM_W, 0);
    }, alive, vals, cnt);
    let best = 0, bm = -Infinity;
    for (let b = 0; b < nB; b++) {
      if (!alive[b]) continue;
      let m = 0; for (let i = 0; i < cnt[b]; i++) m += vals[b][i];
      m /= cnt[b];
      if (m > bm) { bm = m; best = b; }
    }
    return best;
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
        scoring: st.scoring, ghost: st.ghost >= 0 }, rand, c) };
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
      scoring: 'rascal', ghost: st.ghost >= 0, samples: c ? Math.round(c.work.cannonDeals * multOf(c, st.humans)) : 16, rand, cfg: c };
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
    lastResult: () => ({ w: R_w, wi: R_wi, how: R_how, bonus: R_bonus, next: R_next }), lastChoice: () => ({ id: CH_id, as: CH_as }),
    decideBid, decideCannon, decidePlay, decideAbility, act, cardOdds, unbeatenChance,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.SKAI = AI;
})(typeof self !== 'undefined' ? self : this);
