// Hard, Medium, Easy, the bid advisor, Hint and Study must not move when Expert is added or tuned:
// js/ai.js is played move for move against the frozen copy tests/hard-2026-12.js (js/ai.js as it
// was at f434f54), with the same random streams, and every decision must be identical.
//   node tests/hard-frozen.test.js
'use strict';
const assert = require('assert');
const SK = require('../js/engine.js');
const NEW = require('../js/ai.js');
const OLD = require('./hard-2026-12.js');

function mulberry(seed) {
  return function () {
    let t = (seed = (seed + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.log('FAIL', name, '\n  ', e.message); }
}

// One game, every seat at `levels[p]`; each decision is asked of both copies with twin random streams.
function twinGame(levels, seed, cfg) {
  const n = levels.length;
  let st = SK.newGame(Object.assign({ players: levels.map((l, i) => ({ name: 'P' + i, kind: 'cpu', level: l })), seed }, cfg));
  const rn = levels.map((l, p) => mulberry(seed * 31 + p)), ro = levels.map((l, p) => mulberry(seed * 31 + p));
  let moves = 0;
  while (st.phase !== 'over') {
    if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
    const p = SK.whoActs(st)[0];
    const v = SK.view(st, p);
    const a = NEW.act(v, p, levels[p], rn[p]);
    const b = OLD.act(JSON.parse(JSON.stringify(v)), p, levels[p], ro[p]);
    assert.deepStrictEqual(a, b, `seed ${seed} ${st.phase} round ${st.round} seat ${p} ${levels[p]}`);
    moves++;
    st = SK.apply(st, a);
  }
  return moves;
}

test('Hard plays move for move like the frozen copy (4 players, standard rules)', () => {
  assert.ok(twinGame(['hard', 'hard', 'hard', 'hard'], 11, { schedule: 'swift' }) > 80);
});
test('Hard 2 players + ghost, Kraken/Whale, pirate powers', () => {
  assert.ok(twinGame(['hard', 'hard'], 12, { schedule: 'swift', opts: { kraken: true, whale: true }, abilities: true }) > 20);
});
test('Hard + Medium + Easy, 6 players, Loot, Rascal scoring + Cannonball', () => {
  assert.ok(twinGame(['hard', 'medium', 'easy', 'hard', 'medium', 'easy'], 13, { schedule: 'evenKeeled', opts: { loot: true }, scoring: 'rascal', cannonball: true }) > 100);
});

test('bid advisor (bidStudy) gives the same numbers', () => {
  for (const [hand, players, before, opts, scoring] of [[[67, 61, 13, 20, 40], 4, 1, {}, 'sk'], [[1, 2, 3, 56, 68, 62, 30], 3, 0, { kraken: true, loot: true }, 'rascal'], [[67], 2, 0, {}, 'sk']]) {
    const a = NEW.bidStudy({ hand, players, before, opts, scoring, samples: 300, rand: mulberry(5) });
    const b = OLD.bidStudy({ hand, players, before, opts, scoring, samples: 300, rand: mulberry(5) });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  }
});

test('Hint / Study (evaluatePlays at effort 60 and 80) give the same ranking and values', () => {
  let st = SK.newGame({ players: [{}, {}, {}, {}], seed: 41, schedule: 'swift' });
  for (const p of SK.whoActs(st)) st = SK.apply(st, { type: 'bid', seat: p, bid: 1 + (p % 2) });
  let checked = 0;
  while (st.phase === 'play' && checked < 12) {
    const p = st.turn;
    for (const effort of [60, 80]) {
      const a = NEW.evaluatePlays(SK.view(st, p), p, effort, mulberry(checked + effort));
      const b = OLD.evaluatePlays(SK.view(st, p), p, effort, mulberry(checked + effort));
      assert.deepStrictEqual(a, b, 'trick ' + st.tricksDone);
    }
    checked++;
    st = SK.apply(st, { type: 'play', seat: p, card: SK.legalFrom(st.hands[p], st.trick)[0], as: 'pir' });
  }
  assert.ok(checked >= 10);
});

console.log(`hard-frozen: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
