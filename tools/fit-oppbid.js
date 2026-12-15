// Fits Expert's opponent bid model (docs/expert-computer-plan.md, "How Expert decides"): how frozen Hard
// (tests/hard-2026-12.js) really bids. Random hands of every size, Hard's own bid search, then a ridge
// linear model of the hand's card counts per (players, hand-size bucket), scored on a held-out quarter
// against Medium's model (expected tricks x 1.15). (A first try, round(a * expected tricks + b), fitted
// worse than Medium's: expected tricks are near 0 for most hands at 4+ players while Hard bids ~1.)
//   node tools/fit-oppbid.js <samples> [seed] [--out rows.jsonl]      (tuning seeds: 1,000,000+)
//   node tools/fit-oppbid.js --fit rows1.jsonl ... [--model out.json] (prints the held-out report)
'use strict';
const fs = require('fs');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const H = require('../tests/hard-2026-12.js');
const { mulberry } = require('../tests/arena.js');

let BIDDER = (spec, rand) => H.searchBid(spec, rand);
function sample(N, seed, out) {
  const rand = mulberry(seed);
  const deck = SK.deckIds({}), deckCounts = AI.countsOf(deck);
  for (let i = 0; i < N; i++) {
    const n = 2 + Math.floor(rand() * 7);
    const maxC = n === 8 ? 8 : 10;
    const c = 1 + Math.floor(rand() * maxC);
    const d = deck.slice(); SK.shuffle(d, rand);
    const hand = d.slice(0, c), before = Math.floor(rand() * n);
    const bid = BIDDER({ hand, players: n, before, opts: {}, scoring: 'sk', ghost: true }, rand);
    const E = AI.expectedTricksCounts(hand, n - 1, c, deckCounts);
    fs.appendFileSync(out, JSON.stringify({ n, c, before, hand, E: +E.toFixed(4), bid, med: AI.mediumBid(hand, n - 1, c, deckCounts) }) + '\n');
  }
}

// Ridge least squares: w = (X'X + lambda I)^-1 X'y, by Gaussian elimination.
function ridge(X, y, lambda) {
  const d = X[0].length, A = [], b = new Array(d).fill(0);
  for (let i = 0; i < d; i++) A.push(new Array(d).fill(0));
  for (let k = 0; k < X.length; k++) { const x = X[k]; for (let i = 0; i < d; i++) { b[i] += x[i] * y[k]; for (let j = 0; j < d; j++) A[i][j] += x[i] * x[j]; } }
  for (let i = 1; i < d; i++) A[i][i] += lambda; // the intercept is not shrunk
  for (let i = 0; i < d; i++) A[i][i] += 1e-9;
  for (let c = 0; c < d; c++) {
    let p = c; for (let r = c + 1; r < d; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < d; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let j = c; j < d; j++) A[r][j] -= f * A[c][j]; b[r] -= f * b[c]; }
  }
  return b.map((x, i) => x / A[i][i]);
}
// Linear model of the hand's card counts per (players, size bucket); scored on a held-out quarter.
function fitLin(rows) {
  const r = mulberry(77), hold = [], train = [];
  for (const x of rows) (r() < 0.25 ? hold : train).push(x);
  const keyOf = x => x.n + ':' + AI.cardsBucket(x.c);
  const feats = x => Array.from(AI.handFeatures(x.hand, x.c));
  const lin = {};
  const keys = new Set(train.map(keyOf));
  for (const b of ['a', 'b', 'c']) keys.add('*:' + b);
  for (const k of keys) {
    const rs = train.filter(x => (k[0] === '*' ? k.slice(2) === AI.cardsBucket(x.c) : keyOf(x) === k));
    if (rs.length < 40) continue;
    lin[k] = ridge(rs.map(feats), rs.map(x => x.bid), 1).map(v => +v.toFixed(4));
  }
  const model = { lin };
  const t = { humans: 0, cards: 0 };
  const pred = x => { t.humans = x.n; t.cards = x.c; return AI.oppBidOf(model, x.hand, t); };
  const report = {};
  for (let n = 2; n <= 8; n++) {
    const h = hold.filter(x => x.n === n);
    if (!h.length) continue;
    report[n] = { holdout: h.length, exact: +(h.filter(x => pred(x) === x.bid).length / h.length).toFixed(3), mediumExact: +(h.filter(x => x.med === x.bid).length / h.length).toFixed(3),
      meanAbsErr: +(h.reduce((s, x) => s + Math.abs(pred(x) - x.bid), 0) / h.length).toFixed(3), mediumMeanAbsErr: +(h.reduce((s, x) => s + Math.abs(x.med - x.bid), 0) / h.length).toFixed(3),
      meanBid: +(h.reduce((s, x) => s + x.bid, 0) / h.length).toFixed(2), meanPred: +(h.reduce((s, x) => s + pred(x), 0) / h.length).toFixed(2), meanMedium: +(h.reduce((s, x) => s + x.med, 0) / h.length).toFixed(2) };
  }
  return { model, report };
}

function fit(rows) {
  const model = {}, report = {};
  const groups = { '*': rows };
  for (let n = 2; n <= 8; n++) groups[n] = rows.filter(r => r.n === n);
  for (const [k, rs] of Object.entries(groups)) {
    if (rs.length < 50) continue;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const r of rs) { sx += r.E; sy += r.bid; sxx += r.E * r.E; sxy += r.E * r.bid; }
    const m = rs.length, a = (m * sxy - sx * sy) / (m * sxx - sx * sx), b = (sy - a * sx) / m;
    const pred = r => Math.max(0, Math.min(r.c, Math.round(a * r.E + b)));
    const exact = rs.filter(r => pred(r) === r.bid).length / m, medExact = rs.filter(r => r.med === r.bid).length / m;
    const mae = rs.reduce((s, r) => s + Math.abs(pred(r) - r.bid), 0) / m, medMae = rs.reduce((s, r) => s + Math.abs(r.med - r.bid), 0) / m;
    model[k] = [+a.toFixed(4), +b.toFixed(4)];
    report[k] = { samples: m, exact: +exact.toFixed(3), mediumExact: +medExact.toFixed(3), meanAbsErr: +mae.toFixed(3), mediumMeanAbsErr: +medMae.toFixed(3) };
  }
  return { model, report };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] === '--fit') {
    const rows = [];
    for (const f of argv.slice(1).filter((x, i, a) => !x.startsWith('--') && a[i - 1] !== '--model')) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) rows.push(JSON.parse(l));
    const lin = fitLin(rows.filter(x => x.hand));
    console.log(JSON.stringify(lin.report, null, 1));
    const oi = argv.indexOf('--model');
    if (oi >= 0) fs.writeFileSync(argv[oi + 1], JSON.stringify(lin.model) + '\n');
  } else {
    const oi = argv.indexOf('--out');
    const bi = argv.indexOf('--bidder');   // --bidder expert: sample Expert's own bids instead of frozen Hard's
    if (bi >= 0 && argv[bi + 1] === 'expert') BIDDER = (spec, rand) => AI.searchBid(spec, rand, AI.CONFIG.expert);
    sample(+argv[0] || 1000, +argv[1] || 1000000, oi >= 0 ? argv[oi + 1] : 'oppbid.jsonl');
  }
}
module.exports = { fit };
