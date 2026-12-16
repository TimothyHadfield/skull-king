// Fits Expert's win-chance model (docs/expert-computer-plan.md, phase 2) and checks its calibration.
// Input: arena rows written with --hist (Expert self-play on Actions, seeds 600,001+): every round's totals.
// Model: each seat's later rounds are independent draws from how Expert scored a round of that size at that
// table size (a histogram in 10-point bins per people x cards); the chance to win is then exact under that
// assumption (js/ai.js winChance). Games whose seed is 0 mod 4 fit the histograms; the rest are held out.
//   node tools/win-fit.js <rows.jsonl | dir> ... [--pmf out.json] [--all]
// --all fits on every game (the shipped table; the held-out report is then only a sanity check).
'use strict';
const fs = require('fs');
const path = require('path');
const AI = require('../js/ai.js');

function readRows(list) {
  const rows = [];
  for (const f of list) {
    const files = fs.statSync(f).isDirectory() ? fs.readdirSync(f).filter(x => x.endsWith('.jsonl')).map(x => path.join(f, x)) : [f];
    for (const g of files) for (const l of fs.readFileSync(g, 'utf8').split('\n')) if (l.trim()) { const r = JSON.parse(l); if (r.hist) rows.push(r); }
  }
  return rows;
}

// Histogram of round scores per "<people>" and cards: [lo, p0, p1, ...] in 10-point bins.
function fitPmf(games) {
  const cnt = {};
  for (const g of games) {
    const n = g.players, h = g.hist;
    for (let r = 0; r < h.length; r++) {
      const c = h[r][0];
      for (let s = 0; s < n; s++) {
        const d = h[r][1 + s] - (r ? h[r - 1][1 + s] : 0);
        const b = Math.round(d / 10);
        const k = n + ':' + c;
        (cnt[k] = cnt[k] || new Map()).set(b, ((cnt[k].get(b)) || 0) + 1);
      }
    }
  }
  const pmf = {};
  for (const k of Object.keys(cnt)) {
    const [n, c] = k.split(':').map(Number);
    const m = cnt[k];
    let tot = 0, lo = Infinity, hi = -Infinity;
    for (const [b, x] of m) { tot += x; if (b < lo) lo = b; if (b > hi) hi = b; }
    const row = [lo];
    for (let b = lo; b <= hi; b++) row.push(+((m.get(b) || 0) / tot).toFixed(5));
    (pmf[n] = pmf[n] || [])[c - 1] = row;
  }
  return pmf;
}

// Predicted vs actual for every held-out game, after every planned round but the last, every seat.
function calibrate(games) {
  const B = 10, buckets = [];
  for (let i = 0; i < B; i++) buckets.push({ n: 0, pred: 0, act: 0 });
  let brier = 0, ll = 0, cnt = 0, brierEven = 0;
  const byRound = {};
  for (const g of games) {
    const n = g.players, h = g.hist, planned = Math.min(10, h.length);
    const fin = h[h.length - 1].slice(1);
    const best = Math.max(...fin), nb = fin.filter(x => x === best).length;
    const nSeats = n === 2 ? 3 : n, ghost = n === 2 ? 2 : -1;
    for (let k = 1; k < planned; k++) {
      const sizes = []; for (let r = k; r < planned; r++) sizes.push(h[r][0]);
      const fut = AI.futureOf(n, sizes);
      for (let me = 0; me < n; me++) {
        const ctx = { me, n: nSeats, ghost, fut, T: new Float64Array(nSeats), gap: new Int32Array(nSeats) };
        for (let s = 0; s < n; s++) ctx.T[s] = h[k - 1][1 + s];
        const p = AI.winChance(ctx), a = fin[me] === best ? 1 / nb : 0;
        const b = buckets[Math.min(B - 1, Math.floor(p * B))];
        b.n++; b.pred += p; b.act += a;
        brier += (p - a) * (p - a); brierEven += (1 / n - a) * (1 / n - a);
        ll -= a * Math.log(Math.max(1e-6, p)) + (1 - a) * Math.log(Math.max(1e-6, 1 - p)); cnt++;
        const R = byRound[k] = byRound[k] || { n: 0, brier: 0 }; R.n++; R.brier += (p - a) * (p - a);
      }
    }
  }
  let maxDev = 0;
  const table = buckets.map((b, i) => {
    const pr = b.n ? b.pred / b.n : 0, ac = b.n ? b.act / b.n : 0;
    if (b.n >= 200) maxDev = Math.max(maxDev, Math.abs(pr - ac));
    return { tenth: i, n: b.n, predicted: +(100 * pr).toFixed(1), actual: +(100 * ac).toFixed(1) };
  });
  return { predictions: cnt, games: games.length, brier: +(brier / cnt).toFixed(4), brierEvenGuess: +(brierEven / cnt).toFixed(4), logLoss: +(ll / cnt).toFixed(4),
    maxDevPoints: +(100 * maxDev).toFixed(1), table, brierByRound: Object.fromEntries(Object.entries(byRound).map(([k, v]) => [k, +(v.brier / v.n).toFixed(4)])) };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const pi = argv.indexOf('--pmf'), all = argv.indexOf('--all') >= 0;
  const files = argv.filter((x, i) => !x.startsWith('--') && argv[i - 1] !== '--pmf');
  const games = readRows(files);
  const fitSet = all ? games : games.filter(g => g.seed % 4 === 0), hold = games.filter(g => g.seed % 4 !== 0);
  const pmf = fitPmf(fitSet);
  AI.setWinPmf(pmf);
  const byN = {};
  for (const g of hold) (byN[g.players] = byN[g.players] || []).push(g);
  const rep = { fitGames: fitSet.length, heldOut: calibrate(hold), byPlayers: {} };
  for (const n of Object.keys(byN)) { const c = calibrate(byN[n]); rep.byPlayers[n] = { games: c.games, brier: c.brier, brierEvenGuess: c.brierEvenGuess, maxDevPoints: c.maxDevPoints }; }
  console.log(JSON.stringify(rep, null, 1));
  if (pi >= 0) fs.writeFileSync(argv[pi + 1], JSON.stringify(pmf) + '\n');
}
module.exports = { fitPmf, calibrate, readRows };
