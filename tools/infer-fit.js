// Tunes Expert's inference (docs/expert-computer-plan.md, phase 1): how sampled deals are weighted by what
// each other player still needs. Score = mean log(weight of the TRUE hidden hands / mean weight of random
// alternative deals) over positions from frozen-Hard games: higher means the weighting points more at the
// real hands. Alternatives are random deals of the unseen cards with the right hand sizes (suits shown out
// are not stored with the positions, so they are ignored here, the same for every setting).
//   node tools/infer-fit.js <oppbid-model.json> <positions.jsonl>...
'use strict';
const fs = require('fs');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const { mulberry } = require('../tests/arena.js');

function load(files) {
  const rows = [];
  for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) rows.push(JSON.parse(l));
  return rows;
}

function score(rows, inf, K, seed) {
  const r = mulberry(seed), T = new AI.Sim();
  let tot = 0, n = 0;
  for (const row of rows) {
    const s = row.s, me = row.p;
    AI.simLoad(T, s, s.hands);
    const wt = AI.worldWeight(T, me, inf);
    const seen = new Set(s.played); for (const id of s.hands[me]) seen.add(id);
    const unknown = SK.deckIds(s.opts).filter(id => !seen.has(id));
    let sum = 0;
    for (let k = 0; k < K; k++) {
      SK.shuffle(unknown, r);
      let i = 0;
      const hands = s.hands.map((h, q) => (q === me ? h : unknown.slice(i, (i += h.length))));
      AI.simLoad(T, s, hands);
      sum += AI.worldWeight(T, me, inf);
    }
    if (sum > 0 && wt > 0) { tot += Math.log(wt / (sum / K)); n++; }
  }
  return tot / n;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const model = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
  const all = load(argv.slice(1));
  // only positions where some other player's need says something (mid-round)
  const rows = all.filter((x, i) => i % 3 === 0);
  const base = Object.assign({}, AI.CONFIG.hard.infer);
  const out = [];
  out.push({ mode: 'hard', sigma: base.sigma, floor: base.floor, score: +score(rows, base, 24, 5).toFixed(4) });
  for (const sigma of [0.5, 0.7, 0.9, 1.2, 1.6]) {
    for (const floor of [0.02, 0.06, 0.15, 0.3]) {
      out.push({ mode: 'lin', sigma, floor, score: +score(rows, Object.assign({}, base, { sigma, floor, lin: model.lin }), 24, 5).toFixed(4) });
      out.push({ mode: 'E', sigma, floor, score: +score(rows, Object.assign({}, base, { sigma, floor }), 24, 5).toFixed(4) });
    }
  }
  out.sort((a, b) => b.score - a.score);
  console.log(JSON.stringify({ positions: rows.length, best: out.slice(0, 8), hard: out.find(x => x.mode === 'hard') }, null, 1));
}
module.exports = { score };
