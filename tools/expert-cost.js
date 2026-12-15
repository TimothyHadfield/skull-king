// Cost curve of Expert's search (docs/expert-computer-plan.md, phase 0): times Expert's decisions at budget
// multipliers 1x / 2x / 4x on fixed positions taken from frozen-Hard games, per player count.
//   node tools/expert-cost.js [mults=1,2,4] [players=2,4,6,8] [games=1] [--config file.json]
// Prints, per player count and multiplier: play ms (median / 95% / worst), bid ms (worst) and the worst
// wait at a deal if every other seat (n-1 Experts) bids one after another.
'use strict';
const fs = require('fs');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const H = require('../tests/hard-2026-12.js');
const { mulberry } = require('../tests/arena.js');

function positions(n, games) {
  const plays = [], deals = [];
  for (let g = 0; g < games; g++) {
    let st = SK.newGame({ players: Array.from({ length: n }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'hard' })), seed: 9000 + 17 * n + g });
    const rands = Array.from({ length: n }, (x, p) => mulberry(g * 101 + p));
    let lastRound = -1;
    while (st.phase !== 'over') {
      if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
      if (st.phase === 'bid' && st.round !== lastRound) {
        lastRound = st.round;
        deals.push(SK.whoActs(st).filter(p => p !== 0).map(p => ({ v: SK.view(st, p), p })));
      }
      const p = SK.whoActs(st)[0];
      const v = SK.view(st, p);
      if (st.phase === 'play' && p === 0) plays.push(v);
      st = SK.apply(st, H.act(v, p, 'hard', rands[p]));
    }
  }
  return { plays, deals };
}

const q = (a, f) => a[Math.min(a.length - 1, Math.floor(f * a.length))];
function main() {
  const argv = process.argv.slice(2);
  const ci = argv.indexOf('--config');
  const base = ci >= 0 ? JSON.parse(fs.readFileSync(argv[ci + 1], 'utf8')) : {};
  const pos = argv.filter((x, i) => !(ci >= 0 && (i === ci || i === ci + 1)));
  const mults = (pos[0] || '1,2,4').split(',').map(Number), ns = (pos[1] || '2,4,6,8').split(',').map(Number), games = +(pos[2] || 1);
  const out = [];
  for (const n of ns) {
    const { plays, deals } = positions(n, games);
    for (const m of mults) {
      const cfg = AI.makeConfig(Object.assign({}, base, { mult: { '*': m } }));
      const r = mulberry(7);
      const tp = [];
      for (const v of plays) { const t0 = process.hrtime.bigint(); AI.act(v, 0, 'expert', r, cfg); tp.push(Number(process.hrtime.bigint() - t0) / 1e6); }
      let worstBid = 0, worstWait = 0;
      for (const d of deals) {
        let sum = 0;
        for (const { v, p } of d) { const t0 = process.hrtime.bigint(); AI.act(v, p, 'expert', r, cfg); const dt = Number(process.hrtime.bigint() - t0) / 1e6; sum += dt; if (dt > worstBid) worstBid = dt; }
        if (sum > worstWait) worstWait = sum;
      }
      tp.sort((a, b) => a - b);
      const row = { players: n, mult: m, plays: tp.length, playMedianMs: +q(tp, 0.5).toFixed(1), playP95Ms: +q(tp, 0.95).toFixed(1), playMaxMs: +tp[tp.length - 1].toFixed(1), bidMaxMs: +worstBid.toFixed(1), dealWaitMaxMs: +worstWait.toFixed(1), deals: deals.length };
      out.push(row);
      console.log(JSON.stringify(row));
    }
  }
  return out;
}
if (require.main === module) main();
