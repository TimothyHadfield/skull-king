// Tunes Expert's rollout players on the fast simulator (docs/expert-computer-plan.md, phase 1).
// The rollout players are Expert's model of the table, so they are fitted to play the way the table
// really plays: the share of positions where the rollout policy picks the same card as frozen Hard
// (tests/hard-2026-12.js) did. Positions come from whole frozen-Hard games (tuning seeds 1,000,000+).
//   node tools/policy-fit.js gather <games> <seed> <out.jsonl>     (players 2-6 in turn)
//   node tools/policy-fit.js fit <rows.jsonl>...  [--iters 400] [--holdout 0.25]
//   node tools/policy-fit.js score '<policy json>' <rows.jsonl>...
'use strict';
const fs = require('fs');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const H = require('../tests/hard-2026-12.js');
const { mulberry } = require('../tests/arena.js');

const KEEP = ['n', 'cards', 'scoring', 'ghost', 'roundLeader', 'opts', 'played', 'hands', 'bids', 'won', 'bonus', 'bets', 'cannon', 'alliances', 'trick', 'order', 'turn', 'tricksDone'];
const group = (id, as) => { const k = SK.CARDS[id].k; return (k === 'esc' ? 'e' : k === 'pir' ? 'p' : k === 'mer' ? 'm' : k === 'loot' ? 'l' : String(id)) + (as === 'esc' ? 'E' : ''); };

function gather(games, seed, out) {
  for (let g = 0; g < games; g++) {
    const n = 2 + (g % 5);
    let st = SK.newGame({ players: Array.from({ length: n }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'hard' })), seed: seed + g, firstDealer: g % n });
    const rands = Array.from({ length: n }, (x, p) => mulberry((seed + g) * 13 + p));
    const lines = [];
    while (st.phase !== 'over') {
      if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
      const p = SK.whoActs(st)[0];
      const a = H.act(SK.view(st, p), p, 'hard', rands[p]);
      if (a.type === 'play') {
        const legal = SK.legalFrom(st.hands[p], st.trick);
        const gs = new Set(); for (const id of legal) { gs.add(group(id)); if (SK.CARDS[id].k === 'tig') gs.add(group(id, 'esc')); }
        if (gs.size > 1) {
          const s = {}; for (const k of KEEP) s[k] = st[k];
          lines.push(JSON.stringify({ s, p, g: group(a.card, SK.CARDS[a.card].k === 'tig' ? a.as : undefined) }));
        }
      }
      st = SK.apply(st, a);
    }
    fs.appendFileSync(out, lines.join('\n') + '\n');
  }
}

function load(files) {
  const rows = [];
  for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) rows.push(JSON.parse(l));
  const S = new AI.Sim();
  // pre-load each position into its own Sim once (positions are re-scored many times)
  return rows.map(r => { const T = new AI.Sim(); AI.simLoad(T, r.s, r.s.hands); return { T, p: r.p, g: r.g, n: r.s.n }; });
}

function agree(rows, P) {
  let k = 0;
  for (const r of rows) {
    AI.choose(r.T, r.p, P);
    const c = AI.lastChoice();
    const tig = SK.CARDS[c.id].k === 'tig';
    if (group(c.id, tig && c.as === 2 ? 'esc' : undefined) === r.g) k++;
  }
  return k / rows.length;
}

// Coordinate search with shrinking steps (the objective is a step function, so no gradients).
const STEP0 = [0.1, 0.1, 0.05, 0.1, 0.2, 0.03, 0.2, 0.5];
const LO = [0, 0, 0, 0, 0, 0, 0, 0], HI = [1, 1.5, 0.5, 1, 2, 0.3, 1.5, 1];
function fitPolicy(train, P0, iters) {
  let P = P0.slice(), best = agree(train, P), step = STEP0.slice();
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let i = 0; i < P.length; i++) {
      for (const dir of [1, -1]) {
        const Q = P.slice(); Q[i] = Math.max(LO[i], Math.min(HI[i], +(Q[i] + dir * step[i]).toFixed(4)));
        if (Q[i] === P[i]) continue;
        const s = agree(train, Q);
        if (s > best) { best = s; P = Q; moved = true; break; }
      }
    }
    if (!moved) { step = step.map(x => x / 2); if (step[0] < 0.005) break; }
  }
  return { P, best };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'gather') gather(+argv[1], +argv[2], argv[3]);
  else if (argv[0] === 'score') {
    const rows = load(argv.slice(2));
    console.log(JSON.stringify({ policy: JSON.parse(argv[1]), agree: agree(rows, JSON.parse(argv[1])), positions: rows.length }));
  } else if (argv[0] === 'fit') {
    const files = argv.slice(1).filter(x => !x.startsWith('--') && !/^\d/.test(x));
    const ii = argv.indexOf('--iters'), iters = ii >= 0 ? +argv[ii + 1] : 400;
    const rows = load(files);
    const r = mulberry(1000003);
    const hold = [], train = [];
    for (const x of rows) (r() < 0.25 ? hold : train).push(x);
    const P0 = Array.from(AI.CONFIG.hard.policy);
    const t0 = Date.now();
    const f = fitPolicy(train, P0, iters);
    const byN = {};
    for (let n = 2; n <= 6; n++) { const h = hold.filter(x => x.n === n || (n === 3 && x.n === 3)); if (h.length) byN[n] = { hard: +agree(h, P0).toFixed(4), fitted: +agree(h, f.P).toFixed(4), positions: h.length }; }
    console.log(JSON.stringify({ policy: f.P, trainAgree: +f.best.toFixed(4), trainAgreeHard: +agree(train, P0).toFixed(4), holdoutAgree: +agree(hold, f.P).toFixed(4), holdoutAgreeHard: +agree(hold, P0).toFixed(4), byPlayers: byN, train: train.length, holdout: hold.length, seconds: Math.round((Date.now() - t0) / 1000) }, null, 1));
  }
}
module.exports = { gather, load, agree, fitPolicy };
