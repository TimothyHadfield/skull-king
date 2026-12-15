// Odds maths and computer players: checked against brute force / exact answers.
'use strict';
const assert = require('assert');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const { playGame, mulberry } = require('../tools/strength.js');

// Expert at a quarter of its budget keeps the test quick (same code paths).
const XCFG = AI.makeConfig({ mult: { '*': 0.25 } });
const LEVELS = ['easy', 'medium', 'hard', 'expert'];

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.log('FAIL', name, '\n  ', e.message); }
}

function choose(n, k) { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; }

test('noneOf matches the hypergeometric formula C(U-B,H)/C(U,H)', () => {
  for (const [U, B, H] of [[69, 2, 1], [60, 7, 9], [30, 5, 12], [20, 20, 1], [10, 0, 10], [12, 3, 9]]) {
    const exact = choose(U - B, H) / choose(U, H);
    assert.ok(Math.abs(AI.noneOf(U, B, H) - exact) < 1e-12, `${U},${B},${H}`);
  }
});
test('noneOf matches brute-force enumeration on a small deck', () => {
  // 8 unseen cards, 3 beaters, opponents hold 3: count subsets with no beater
  let good = 0, all = 0;
  for (let m = 0; m < 256; m++) {
    let bits = 0, x = m; while (x) { bits += x & 1; x >>= 1; }
    if (bits !== 3) continue;
    all++;
    if ((m & 0b111) === 0) good++;
  }
  assert.ok(Math.abs(AI.noneOf(8, 3, 3) - good / all) < 1e-12);
});

// Exact: 2 players (no ghost), 1 card each, I lead the Skull King. I lose only
// if the other player holds one of the 2 mermaids among the 69 unseen cards.
test('advisor: Skull King alone hits a bid of 1 in 67/69 deals', () => {
  const acc = AI.bidStudy({ hand: [67], players: 2, before: 0, opts: {}, ghost: false, samples: 6000, rand: mulberry(11) });
  const exact = 67 / 69;
  assert.ok(Math.abs(acc.bids[1].chance - exact) < 0.012, acc.bids[1].chance + ' vs ' + exact);
  assert.strictEqual(acc.best, 1);
  // average points for bid 1 = 20*P(hit) - 10*P(miss) (no bonus possible except 14s... Skull King capturing a pirate +30)
});
// Exact: I lead a mermaid; I lose only to a pirate (5) or the Tigress, which the
// other player (bidding 1 with it) plays as a pirate: 63/69.
test('advisor: Mermaid alone hits a bid of 1 in 63/69 deals', () => {
  const acc = AI.bidStudy({ hand: [68], players: 2, before: 0, opts: {}, ghost: false, samples: 6000, rand: mulberry(12) });
  assert.ok(Math.abs(acc.bids[1].chance - 63 / 69) < 0.015, String(acc.bids[1].chance));
});
test('advisor: an Escape alone should bid 0', () => {
  const acc = AI.bidStudy({ hand: [56], players: 4, before: 2, opts: {}, samples: 800, rand: mulberry(3) });
  assert.strictEqual(acc.best, 0);
  assert.ok(acc.bids[0].chance > 0.95);
});
test('advisor: strong hand bids high, weak hand bids low (5 cards, 4 players)', () => {
  const strong = AI.bidStudy({ hand: [67, 61, 62, 13, 68], players: 4, before: 0, opts: {}, samples: 400, rand: mulberry(5) });
  const weak = AI.bidStudy({ hand: [14, 15, 29, 43, 56], players: 4, before: 0, opts: {}, samples: 400, rand: mulberry(5) });
  assert.ok(strong.best >= 3, 'strong ' + strong.best);
  assert.ok(weak.best <= 1, 'weak ' + weak.best);
});
test('trick distributions add up to the sample count', () => {
  const acc = AI.bidStudy({ hand: [1, 20, 40, 61], players: 3, before: 1, opts: {}, samples: 100, rand: mulberry(8) });
  for (const row of acc.bids) assert.strictEqual(row.dist.reduce((a, b) => a + b, 0), 100);
});

test('every level only makes legal moves (with advanced cards, abilities, 2-8 players)', () => {
  for (const [levels, extra] of [
    [['easy', 'medium', 'hard'], { opts: { kraken: true, whale: true, loot: true }, abilities: true, schedule: 'swift' }],
    [['hard', 'easy'], { schedule: 'evenKeeled' }],
    [['medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium'], { scoring: 'rascal', cannonball: true }],
  ]) {
    const r = playGame(levels, 7, extra.opts || {}, extra.scoring || 'sk', extra);
    assert.strictEqual(r.state.phase, 'over');
  }
});
test('hard evaluates every option and ranks them', () => {
  let st = SK.newGame({ players: [{}, {}, {}, {}], seed: 21, schedule: 'swift' });
  for (let p = 0; p < 4; p++) st = SK.apply(st, { type: 'bid', seat: p, bid: 1 });
  const seat = st.turn;
  const opts = AI.evaluatePlays(SK.view(st, seat), seat, 20, mulberry(2));
  assert.ok(opts.length >= 1);
  for (let i = 1; i < opts.length; i++) assert.ok(opts[i - 1].ev >= opts[i].ev);
});

// Cannonball (Rascal add-on): exact pays 15/card instead of 10, but off-by-one pays 0 instead of half.
// Every level used to pick Grapeshot except Hard, so Medium never took the obvious Cannonball.
function cannonState(seed, myCard, bid) {
  let st = SK.newGame({ players: [0, 1, 2, 3].map(i => ({ name: 'P' + i, kind: 'cpu', level: 'medium' })), seed, scoring: 'rascal', cannonball: true });
  if (myCard != null) { // give seat 0 this card (swap it out of whoever had it)
    const owner = st.hands.findIndex(h => h.indexOf(myCard) >= 0);
    if (owner > 0) { st.hands[owner] = st.hands[owner].map(x => (x === myCard ? st.hands[0][0] : x)); }
    else if (owner < 0) { const u = st.undealt.indexOf(myCard); st.undealt[u] = st.hands[0][0]; }
    st.hands[0] = [myCard];
  }
  for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: p === 0 ? bid : 1 });
  assert.strictEqual(st.phase, 'cannon');
  return st;
}
test('medium fires the Cannonball with a near-certain Skull King bid of 1', () => {
  const st = cannonState(5, 67, 1);
  assert.strictEqual(AI.decideCannon(SK.view(st, 0), 0, 'medium', mulberry(3)).on, true);
});
test('medium keeps Grapeshot with a hopeless bid (Skull King, bid 0)', () => {
  const st = cannonState(5, 67, 0);
  assert.strictEqual(AI.decideCannon(SK.view(st, 0), 0, 'medium', mulberry(3)).on, false);
});
test('easy sometimes fires, sometimes not (not predictable)', () => {
  const st = cannonState(9, null, 1);
  const r = mulberry(4); let on = 0;
  for (let i = 0; i < 200; i++) if (AI.decideCannon(SK.view(st, 0), 0, 'easy', r).on) on++;
  assert.ok(on > 10 && on < 120, 'easy cannon ' + on + '/200');
});

// Hard's fast round simulator must follow exactly the same rules as the engine:
// random legal rounds (all sea monsters and Loot, 3-6 players) through both.
test('fast simulator matches the engine trick by trick (won, bonus, next leader, round score)', () => {
  const r = mulberry(31);
  let tricks = 0;
  for (let g = 0; g < 160; g++) {
    const n = 3 + (g % 4);
    const opts = g % 2 ? { kraken: true, whale: true, loot: true } : {};
    let st = SK.newGame({ players: Array.from({ length: n }, () => ({})), seed: 1000 + g, opts, schedule: 'standard', scoring: g % 3 ? 'sk' : 'rascal' });
    for (let k = 0; k < 2 + (g % 7); k++) { // jump to a later round now and then
      for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: 0 });
      while (st.phase === 'play') { const p = st.turn; const id = SK.legalFrom(st.hands[p], st.trick)[0]; st = SK.apply(st, { type: 'play', seat: p, card: id, as: 'esc' }); }
      if (st.phase !== 'roundEnd') break;
      st = SK.apply(st, { type: 'next' });
    }
    if (st.phase !== 'bid') continue;
    for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: Math.floor(r() * (st.cards + 1)) });
    const S = new AI.Sim();
    AI.simLoad(S, st, st.hands);
    while (st.phase === 'play') {
      const p = st.turn;
      const legal = SK.legalFrom(st.hands[p], st.trick);
      const id = legal[Math.floor(r() * legal.length)];
      const as = r() < 0.5 ? 'pir' : 'esc';
      st = SK.apply(st, { type: 'play', seat: p, card: id, as });
      AI.simAdd(S, p, id, SK.CARDS[id].k === 'tig' ? (as === 'esc' ? 2 : 1) : 0);
      if (st.trick.length === 0) {
        tricks++;
        for (let q = 0; q < n; q++) {
          assert.strictEqual(S.won[q], st.won[q], `game ${g} trick ${st.tricksDone} won[${q}]`);
          assert.strictEqual(S.bonus[q], st.bonus[q], `game ${g} trick ${st.tricksDone} bonus[${q}]`);
        }
        if (st.phase === 'play') assert.strictEqual(S.turn, st.turn, `game ${g} next leader`);
      }
    }
    const res = st.history[st.history.length - 1].results;
    for (let q = 0; q < n; q++) assert.strictEqual(AI.simScoreF(S, q), res[q].pts, `game ${g} score[${q}]`);
  }
  assert.ok(tricks > 400, 'tricks compared ' + tricks);
});

// Fair play: the computer may not use cards it can't see. Swapping two other
// players' hands (same sizes) must not change any level's decision.
test('no level peeks: swapping hidden hands never changes a bid or a play', () => {
  let checked = 0;
  for (let g = 0; g < 12; g++) {
    let st = SK.newGame({ players: [{}, {}, {}, {}], seed: 500 + g, schedule: 'swift' });
    for (let k = 0; k < g % 4; k++) {
      for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: 0 });
      while (st.phase === 'play') { const p = st.turn; st = SK.apply(st, { type: 'play', seat: p, card: SK.legalFrom(st.hands[p], st.trick)[0], as: 'esc' }); }
      st = SK.apply(st, { type: 'next' });
    }
    const same = (s, level) => {
      const p = SK.whoActs(s)[0];
      const o = [0, 1, 2, 3].filter(q => q !== p && s.hands[q].length === s.hands[(p + 1) % 4].length).slice(0, 2);
      if (o.length < 2) return;
      const t = JSON.parse(JSON.stringify(s)); // same view for seat p, different hidden cards
      t.hands[o[0]] = s.hands[o[1]].slice(); t.hands[o[1]] = s.hands[o[0]].slice(); t.undealt.reverse();
      const a = AI.act(SK.view(s, p), p, level, mulberry(77), XCFG), b = AI.act(SK.view(t, p), p, level, mulberry(77), XCFG);
      assert.deepStrictEqual(b, a, `game ${g} ${s.phase} ${level}`);
      checked++;
    };
    for (const level of LEVELS) same(st, level);
    for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: 1 });
    for (let k = 0; k < 2 && st.phase === 'play'; k++) {
      for (const level of LEVELS) same(st, level);
      const p = st.turn; st = SK.apply(st, { type: 'play', seat: p, card: SK.legalFrom(st.hands[p], st.trick)[0], as: 'pir' });
    }
  }
  assert.ok(checked > 80, 'decisions checked ' + checked);
});

// Experts never gang up on the human: no level may care which seats are people. Relabelling
// the seats (kind, name, level moved round the table) must not change any decision.
test('no level reads who is a person: relabelled seats never change a bid or a play', () => {
  let checked = 0;
  for (let g = 0; g < 8; g++) {
    let st = SK.newGame({ players: [{ name: 'You', kind: 'human' }, { name: 'Ann', kind: 'cpu', level: 'expert' }, { name: 'Bo', kind: 'cpu', level: 'hard' }, { name: 'Cy', kind: 'cpu', level: 'expert' }], seed: 700 + g, schedule: 'swift' });
    const same = s => {
      const p = SK.whoActs(s)[0];
      const v = SK.view(s, p), w = JSON.parse(JSON.stringify(v));
      const k = 1 + (g % 3);
      w.players = v.players.map((x, i) => Object.assign({}, v.players[(i + k) % v.players.length]));
      for (const level of LEVELS) {
        const a = AI.act(v, p, level, mulberry(91), XCFG), b = AI.act(w, p, level, mulberry(91), XCFG);
        assert.deepStrictEqual(b, a, `game ${g} ${s.phase} ${level}`);
        checked++;
      }
    };
    same(st);
    for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: (p + g) % 3 });
    for (let k = 0; k < 3 && st.phase === 'play'; k++) {
      same(st);
      const p = st.turn; st = SK.apply(st, { type: 'play', seat: p, card: SK.legalFrom(st.hands[p], st.trick)[0], as: 'pir' });
    }
  }
  assert.ok(checked > 100, 'decisions checked ' + checked);
});

test('Expert has its own config: Hard, the advisor and Hint keep Hard\'s, frozen', () => {
  assert.ok(Object.isFrozen(AI.CONFIG.hard) && Object.isFrozen(AI.CONFIG.hard.policy) && Object.isFrozen(AI.CONFIG.hard.work));
  assert.notStrictEqual(AI.CONFIG.expert.policy, AI.CONFIG.hard.policy);
  assert.notStrictEqual(AI.CONFIG.expert.infer, AI.CONFIG.hard.infer);
  const c = AI.makeConfig({ policy: [0.5], mult: { '*': 3 } });
  assert.strictEqual(c.policy[0], 0.5); assert.strictEqual(AI.CONFIG.expert.policy[0] === 0.5, false);
  assert.notStrictEqual(AI.configHash(c), AI.configHash(AI.CONFIG.expert));
});

console.log(`ai: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
