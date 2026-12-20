// Expert v2+ parts (docs/expert-computer-plan.md phases 2-3): the win-chance model, the study table's seat map,
// and the replay of who played what this round (used by the inference). Run: node tests/expert2.test.js
'use strict';
const assert = require('assert');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const { mulberry } = require('./arena.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.log('FAIL', name, '\n  ', e.message); }
}
function ctxOf(n, ghost, fut, T, me) {
  const c = { me, n, ghost, fut, T: new Float64Array(n), gap: new Int32Array(n) };
  T.forEach((x, i) => { c.T[i] = x; });
  return c;
}

test('last round: win chance is exact (ahead 1, behind 0, tied with one other 1/2)', () => {
  const fut = AI.futureOf(4, []);
  assert.strictEqual(AI.winChance(ctxOf(4, -1, fut, [100, 90, 80, 70], 0)), 1);
  assert.strictEqual(AI.winChance(ctxOf(4, -1, fut, [100, 110, 80, 70], 0)), 0);
  assert.strictEqual(AI.winChance(ctxOf(4, -1, fut, [100, 100, 80, 70], 0)), 0.5);
  // two players + ghost: the ghost's total never counts
  assert.strictEqual(AI.winChance(ctxOf(3, 2, AI.futureOf(2, []), [50, 40, 999], 0)), 1);
});

test('shipped table: equal totals give about a fair share; more points never lower the chance', () => {
  for (const n of [2, 4, 6]) {
    const N = n === 2 ? 3 : n, ghost = n === 2 ? 2 : -1;
    const fut = AI.futureOf(n, [6, 7, 8, 9, 10]);
    assert.ok(fut.len > 10, 'no table for ' + n + ' players (len ' + fut.len + ')');
    const T = new Array(N).fill(200);
    const p = AI.winChance(ctxOf(N, ghost, fut, T, 0));
    assert.ok(Math.abs(p - 1 / n) < 0.02, n + 'p even ' + p);
    let prev = -1;
    for (let d = -300; d <= 300; d += 10) {
      T[0] = 200 + d;
      const q = AI.winChance(ctxOf(N, ghost, fut, T, 0));
      assert.ok(q >= prev - 1e-12, 'not monotone at ' + d);
      prev = q;
    }
  }
});

test('study table seat map: you are study seat 0, the others follow in play order', () => {
  assert.deepStrictEqual(Array.from(AI.seatMap(2, 4, 4)), [2, 3, 0, 1]);
  assert.deepStrictEqual(Array.from(AI.seatMap(1, 2, 3)), [1, 0, 2]); // 2 players + ghost (seat 2)
  // the study's first leader is the real round leader: seat 0 plays `before` cards after the leader
  for (let me = 0; me < 5; me++) for (let lead = 0; lead < 5; lead++) {
    const before = (me - lead + 5) % 5, studyLead = (5 - before) % 5;
    assert.strictEqual(AI.seatMap(me, 5, 5)[studyLead], lead);
  }
});

test('replayRound rebuilds every play of the round (seat, card, Tigress use) from the view', () => {
  let checked = 0;
  for (const [n, opts] of [[4, {}], [2, {}], [5, { kraken: true, whale: true, loot: true }], [3, { kraken: true }], [6, {}]]) {
    let st = SK.newGame({ players: Array.from({ length: n }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'medium' })), seed: 4242 + n, opts });
    const rand = mulberry(99 + n);
    let log = [], round = 0;
    while (st.phase !== 'over') {
      if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
      if (st.round !== round) { round = st.round; log = []; }
      const p = SK.whoActs(st)[0];
      if (st.phase === 'play') {
        const v = SK.view(st, p);
        const r = AI.replayRound(v);
        assert.ok(r, 'not rebuilt: ' + n + 'p round ' + st.round + ' trick ' + st.tricksDone);
        assert.deepStrictEqual(r.map(x => [x.p, x.id]), log.map(x => [x.p, x.id]));
        // the Tigress's use is known for the last trick and the current one (older tricks: only if it changed the result)
        const recent = (st.tricksDone - 1) * st.n;
        assert.deepStrictEqual(r.slice(Math.max(0, recent)).map(x => x.as || null), log.slice(Math.max(0, recent)).map(x => x.as || null));
        checked++;
      }
      const a = AI.act(SK.view(st, p), p, 'medium', rand);
      const before = st.played.length;
      st = SK.apply(st, a);
      // record what really happened (the ghost moves inside apply)
      for (let i = before; i < st.played.length; i++) {
        const id = st.played[i];
        const t = (st.trick.length ? st.trick : st.lastTrick.plays).find(x => x.id === id) || (st.lastTrick && st.lastTrick.plays.find(x => x.id === id));
        log.push({ p: t.p, id, as: SK.CARDS[id].k === 'tig' ? t.as : undefined });
      }
    }
  }
  assert.ok(checked > 300, 'checked ' + checked);
});

test('inference evidence from the replay: the true deal is not ruled out (weight > 0) in real positions', () => {
  const inf = Object.assign({}, AI.CONFIG.expert.infer, { mode: 'bid+play', sigmaB: 1, floorB: 0.05, miss: 0.2, lin: AI.CONFIG.expert.oppBid.lin });
  let st = SK.newGame({ players: Array.from({ length: 4 }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'medium' })), seed: 77 });
  const rand = mulberry(5);
  let k = 0;
  while (st.phase !== 'over' && k < 200) {
    if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
    const p = SK.whoActs(st)[0];
    if (st.phase === 'play' && st.tricksDone > 0) {
      const w = AI.inferWeight(SK.view(st, p), p, st.hands, inf, AI.CONFIG.expert.policy);
      assert.ok(w > 0 && Number.isFinite(w), 'weight ' + w);
      k++;
    }
    st = SK.apply(st, AI.act(SK.view(st, p), p, 'medium', rand));
  }
  assert.ok(k > 50);
});

test('bid net: features layout and int16 weights decode (phase 5)', () => {
  const x = AI.bidNetFeatures([0, 1, 2], 4, 1, { kraken: true });
  assert.strictEqual(x.length, 38);
  assert.strictEqual(x[0], 1); assert.strictEqual(x[18], 1); assert.strictEqual(x[25], 1); assert.strictEqual(x[30], 1);
  // int16 little-endian [1, -2, 32767] = bytes 01 00 FE FF FF 7F = base64 "AQD+//9/"
  const net = AI.bidNetLoad({ layers: [{ W: 'AQD+//9/', Ws: 0.5, b: 'AQD+//9/', bs: 1 }] });
  assert.deepStrictEqual(Array.from(net.layers[0].W), [0.5, -1, 16383.5]);
});

test('learned rollout policy (phase 6): "play the hand-set choice" weights play exactly as the hand-set knobs', () => {
  const P0 = Array.from(AI.CONFIG.expert.policy).slice(0, 8);
  const W = new Array(8 * AI.NFP).fill(0);
  for (let c = 0; c < 8; c++) W[c * AI.NFP + 14] = 1;
  const PL = P0.concat(W);
  const r = mulberry(4242);
  let checked = 0, multi = 0;
  for (let g = 0; g < 60; g++) {
    const n = 2 + (g % 5);
    let st = SK.newGame({ players: Array.from({ length: n }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'medium' })), seed: 900 + g });
    while (st.phase !== 'over' && st.round <= 6) {
      if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
      const p = SK.whoActs(st)[0];
      if (st.phase === 'play') {
        const S = new AI.Sim(); AI.simLoad(S, st, st.hands);
        AI.choose(S, p, P0); const a = AI.lastChoice();
        AI.choose(S, p, PL); const b = AI.lastChoice();
        assert.deepStrictEqual(b, a, 'game ' + g + ' round ' + st.round);
        const f = AI.policyFeatures(S, p, P0);
        if (f) { multi++; assert.ok(f.ctx >= 0 && f.ctx < 8); assert.strictEqual(f.opts[0].f.length, AI.NFP); assert.strictEqual(f.opts.filter(o => o.f[14] === 1).length, 1); }
        checked++;
      }
      st = SK.apply(st, AI.act(SK.view(st, p), p, 'medium', r));
    }
  }
  assert.ok(checked > 500 && multi > 200, checked + ' / ' + multi);
});

console.log(`expert2: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
