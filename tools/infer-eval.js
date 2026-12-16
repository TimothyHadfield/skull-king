// Phase 3 of docs/expert-computer-plan.md: how well a world-weighting (inference) points at the real hidden
// hands. Positions come from whole Expert games (each a full state + the seat to move); for each position the
// score is log(weight of the TRUE hidden hands / mean weight of K random deals of the unseen cards that respect
// the suits each player has shown out of), averaged: the information the weighting adds, in nats. Higher is
// better; 0 = no better than ignoring what the others did.
//   node tools/infer-eval.js gather <games> <seed> <out.jsonl> [players...]    (tuning seeds 1,000,000+)
//   node tools/infer-eval.js score <positions.jsonl>...                          (every built-in variant)
'use strict';
const fs = require('fs');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const { mulberry } = require('../tests/arena.js');

const DROP = ['history', 'players', 'undealt'];
function gather(games, seed, out, ns) {
  ns = ns && ns.length ? ns : [4, 2, 6, 3, 5];
  const cfg = AI.CONFIG.expert, H = process.env.SK_GATHER_HARD ? require('../tests/hard-2026-12.js') : null; // SK_GATHER_HARD=1: frozen Hard tables
  for (let g = 0; g < games; g++) {
    const n = ns[g % ns.length];
    let st = SK.newGame({ players: Array.from({ length: n }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'expert' })), seed: seed + g, firstDealer: g % n });
    const rands = Array.from({ length: n }, (x, p) => mulberry((seed + g) * 13 + p));
    const pick = mulberry(seed + g + 77);
    const lines = [];
    while (st.phase !== 'over') {
      if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
      const p = SK.whoActs(st)[0];
      const a = H ? H.act(SK.view(st, p), p, 'hard', rands[p]) : AI.act(SK.view(st, p), p, 'expert', rands[p], cfg);
      if (a.type === 'play' && st.tricksDone > 0 && pick() < 0.35) {
        const s = {}; for (const k of Object.keys(st)) if (DROP.indexOf(k) < 0) s[k] = st[k];
        lines.push(JSON.stringify({ s, p }));
      }
      st = SK.apply(st, a);
    }
    if (lines.length) fs.appendFileSync(out, lines.join('\n') + '\n');
    process.stderr.write('.');
  }
}

function load(files) {
  const rows = [];
  for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) rows.push(JSON.parse(l));
  return rows;
}

// Mean log-ratio for one weighting w(state, me, hands) -> weight.
function score(rows, weigh, K, seed) {
  const r = mulberry(seed);
  let tot = 0, n = 0;
  for (const row of rows) {
    const s = row.s, me = row.p;
    const wt = weigh(s, me, s.hands);
    let sum = 0;
    for (let k = 0; k < K; k++) sum += weigh(s, me, AI.determinize(s, me, r));
    if (sum > 0 && wt > 0) { tot += Math.log(wt / (sum / K)); n++; }
  }
  return { score: +(tot / n).toFixed(4), positions: n };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'gather') gather(+argv[1], +argv[2], argv[3], argv.slice(4).map(Number));
  else if (argv[0] === 'score') {
    const rows = load(argv.slice(1));
    const T = new AI.Sim();
    const viaSim = inf => (s, me, hands) => { AI.simLoad(T, s, hands); return AI.worldWeight(T, me, inf); };
    const out = {};
    out.none = score(rows, () => 1, 16, 5);
    out.hard = score(rows, viaSim(AI.CONFIG.hard.infer), 16, 5);
    out.expertV1 = score(rows, viaSim(AI.CONFIG.expert.infer), 16, 5);
    const ex = AI.CONFIG.expert, base = Object.assign({}, ex.infer, { lin: ex.infer.lin || ex.oppBid.lin });
    const W = inf => (s, me, hands) => AI.inferWeight(s, me, hands, inf, ex.policy);
    const rebuilt = rows.filter(r => AI.replayRound(r.s)).length;
    out.rebuilt = rebuilt + ' of ' + rows.length;
    const grid = [];
    for (const sigmaB of [0.6, 0.9, 1.3]) for (const floorB of [0.02, 0.1]) grid.push(['bid', { sigmaB, floorB }]);
    for (const miss of [0.05, 0.15, 0.3, 0.5]) grid.push(['play', { miss }]);
    for (const miss of [0.15, 0.3]) for (const sigmaB of [0.9, 1.3]) grid.push(['bid+play', { sigmaB, floorB: 0.05, miss }]);
    for (const miss of [0.15, 0.3]) grid.push(['bid+play+need', { sigmaB: 1.3, floorB: 0.05, miss }]);
    grid.push(['bid+need', { sigmaB: 1.3, floorB: 0.05 }]);
    for (const [mode, x] of grid) out[mode + ' ' + JSON.stringify(x)] = score(rows, W(Object.assign({}, base, x, { mode })), 16, 5);
    console.log(JSON.stringify(out, null, 1));
  }
}
module.exports = { gather, load, score };
