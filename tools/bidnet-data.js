// Phase 5 of docs/expert-computer-plan.md: training data for the learned bid model. Random hands (2-8 people,
// every hand size, random seat order and Kraken/Whale/Loot), each labelled by Expert's own bid study
// (AI.bidStudy with CONFIG.expert: the others bid by the opponent bid model, everyone plays the rollout policy):
// for every bid, how many tricks it took (distribution) and the average round points. One JSON line per hand:
//   { x: features with the derived inputs (AI.bidNetFeatures, 49), c: cards, h: hand ids, d: [[counts of 0..c tricks] per bid], v: [avg points per bid] }
//   node tools/bidnet-data.js <hands> <seed> <out.jsonl> [--samples 200] [--procs 4]     (seeds 2,000,000+)
'use strict';
const fs = require('fs');
const path = require('path');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const { mulberry } = require('../tests/arena.js');

function hands(N, seed, out, samples) {
  const r = mulberry(seed);
  const lines = [];
  for (let i = 0; i < N; i++) {
    const n = 2 + Math.floor(r() * 7);
    const opts = { kraken: r() < 0.25, whale: r() < 0.25, loot: n > 2 && r() < 0.25 };
    const deck = SK.deckIds(opts);
    const maxC = Math.min(10, Math.floor(deck.length / (n === 2 ? 3 : n)));
    const c = 1 + Math.floor(r() * maxC);
    SK.shuffle(deck, r);
    const hand = deck.slice(0, c), before = Math.floor(r() * n);
    const acc = AI.bidStudy({ hand, players: n, before, opts, scoring: 'sk', ghost: true, samples, rand: r, cfg: AI.CONFIG.expert });
    lines.push(JSON.stringify({ x: Array.from(AI.bidNetFeatures(hand, n, before, opts, null, true)).map(v => +v.toFixed(4)), c, h: hand,
      d: acc.bids.map(b => b.dist), v: acc.bids.map(b => +b.avg.toFixed(2)) }));
    if (lines.length >= 500) { fs.appendFileSync(out, lines.join('\n') + '\n'); lines.length = 0; }
  }
  if (lines.length) fs.appendFileSync(out, lines.join('\n') + '\n');
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const N = +argv[0], seed = +argv[1], out = argv[2];
  const si = argv.indexOf('--samples'), samples = si >= 0 ? +argv[si + 1] : 200;
  const pi = argv.indexOf('--procs'), procs = pi >= 0 ? +argv[pi + 1] : 1;
  if (procs <= 1) hands(N, seed, out, samples);
  else {
    const { spawn } = require('child_process');
    const per = Math.ceil(N / procs);
    for (let k = 0; k < procs; k++) {
      spawn(process.execPath, [__filename, String(per), String(seed + k * 1000003), out.replace(/\.jsonl$/, '') + '-' + k + '.jsonl', '--samples', String(samples)], { stdio: 'inherit' });
    }
  }
}
module.exports = { hands };
