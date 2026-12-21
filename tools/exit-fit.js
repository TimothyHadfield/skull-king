// Phase 6 (docs/expert-computer-plan.md): fits the learned rollout policy to the plays Expert's search chose in
// league games (tools/exit-data.js). Softmax regression per context (ai.js chooseLin: 8 contexts x NFP weights),
// loss = -log P(the searched option), Adam, a quarter of the games' positions held out (every 4th line).
// Starts from "play the hand-set choice" (feature 14 weight 1), so the fit can only move away when it helps.
//   node tools/exit-fit.js <data.jsonl|dir>... --base <cfg.json> [--out cfg.json] [--tag expert@v2.2] [--epochs 30]
// Prints held-out agreement with the search: learned vs hand-set, overall and by players.
'use strict';
const fs = require('fs');
const path = require('path');
const AI = require('../js/ai.js');

const NFP = AI.NFP, NCTX = 8;
// --regret: instead of imitating the searched card, minimise the expected loss of searched value (win-chance
// points) under the softmax, so near-ties cost nothing and big mistakes cost a lot. Needs rows with v.
let REGRET = false;
function files(list) {
  const out = [];
  for (const f of list) { if (fs.statSync(f).isDirectory()) { for (const x of fs.readdirSync(f)) if (x.endsWith('.jsonl')) out.push(path.join(f, x)); } else out.push(f); }
  return out;
}
function load(list) {
  const rows = [];
  let k = 0;
  for (const f of files(list)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!l.startsWith('{"t":"p"')) continue;
    const r = JSON.parse(l); r.hold = (k++ % 4) === 3;
    r.F = Float64Array.from([].concat(...r.f)); r.k = r.f.length; delete r.f;
    if (r.v) { const mx = Math.max(...r.v); r.reg = r.v.map(x => mx - x); }
    rows.push(r);
  }
  return rows;
}
function scores(W, r, out) {
  const w = r.ctx * NFP;
  for (let o = 0; o < r.k; o++) { let s = 0; for (let j = 0; j < NFP; j++) s += W[w + j] * r.F[o * NFP + j]; out[o] = s; }
}
function agree(W, rows) {
  const s = new Float64Array(64); let a = 0, h = 0, ra = 0, rh = 0, nr = 0;
  for (const r of rows) {
    scores(W, r, s);
    let b = 0; for (let o = 1; o < r.k; o++) if (s[o] > s[b]) b = o;
    if (r.y.indexOf(b) >= 0) a++;
    let hp = 0; for (let o = 0; o < r.k; o++) if (r.F[o * NFP + 14] === 1) hp = o;
    if (r.y.indexOf(hp) >= 0) h++;
    if (r.reg) { ra += r.reg[b]; rh += r.reg[hp]; nr++; }
  }
  const out = { learned: +(a / rows.length).toFixed(4), handSet: +(h / rows.length).toFixed(4), positions: rows.length };
  if (nr) { out.regretLearned = +(ra / nr).toFixed(3); out.regretHandSet = +(rh / nr).toFixed(3); }
  return out;
}
function fit(train, epochs, lr, l2) {
  const D = NCTX * NFP, W = new Float64Array(D), m = new Float64Array(D), v = new Float64Array(D), g = new Float64Array(D);
  for (let c = 0; c < NCTX; c++) W[c * NFP + 14] = 1;
  const s = new Float64Array(64), p = new Float64Array(64);
  let t = 0;
  const B = 512;
  const order = train.map((x, i) => i);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(((i * 2654435761 + e * 40503) >>> 0) % (i + 1)); const x = order[i]; order[i] = order[j]; order[j] = x; }
    let loss = 0;
    for (let b0 = 0; b0 < order.length; b0 += B) {
      g.fill(0);
      const b1 = Math.min(order.length, b0 + B);
      for (let ii = b0; ii < b1; ii++) {
        const r = train[order[ii]];
        scores(W, r, s);
        let mx = -Infinity; for (let o = 0; o < r.k; o++) if (s[o] > mx) mx = s[o];
        let Z = 0, Zy = 0;
        for (let o = 0; o < r.k; o++) { p[o] = Math.exp(s[o] - mx); Z += p[o]; if (r.y.indexOf(o) >= 0) Zy += p[o]; }
        let L = 0;
        if (REGRET) { for (let o = 0; o < r.k; o++) L += (p[o] / Z) * r.reg[o]; loss += L; } else loss -= Math.log(Zy / Z);
        const w = r.ctx * NFP;
        for (let o = 0; o < r.k; o++) {
          // cross-entropy: d(-log Zy/Z)/ds_o; regret: d(sum p_o reg_o)/ds_o = p_o (reg_o - L)
          const q = REGRET ? (p[o] / Z) * (r.reg[o] - L) : p[o] / Z - (r.y.indexOf(o) >= 0 ? p[o] / Zy : 0);
          if (q === 0) continue;
          for (let j = 0; j < NFP; j++) g[w + j] += q * r.F[o * NFP + j];
        }
      }
      t++;
      const n = b1 - b0;
      for (let d = 0; d < D; d++) {
        const gd = g[d] / n + l2 * W[d];
        m[d] = 0.9 * m[d] + 0.1 * gd; v[d] = 0.999 * v[d] + 0.001 * gd * gd;
        W[d] -= lr * (m[d] / (1 - Math.pow(0.9, t))) / (Math.sqrt(v[d] / (1 - Math.pow(0.999, t))) + 1e-8);
      }
    }
    if (e % 5 === 4 || e === epochs - 1) process.stderr.write('  epoch ' + (e + 1) + ' loss ' + (loss / order.length).toFixed(4) + '\n');
  }
  return W;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const pos = argv.filter((x, i) => !x.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
  if (opt('--bids')) { // the latest Expert's real bids, as rows for tools/fit-oppbid.js --fit
    const SK = require('../js/engine.js'), dc = AI.countsOf(SK.deckIds({}));
    const out = [];
    for (const f of files(pos)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!l.startsWith('{"t":"b"')) continue;
      const r = JSON.parse(l);
      out.push(JSON.stringify({ n: r.n, c: r.c, hand: r.hand, bid: r.bid, med: AI.mediumBid(r.hand, r.n - 1, r.c, dc) }));
    }
    fs.writeFileSync(opt('--bids'), out.join('\n') + '\n');
    console.log(out.length + ' bids');
    return;
  }
  REGRET = argv.indexOf('--regret') >= 0;
  let rows = load(pos);
  if (REGRET) rows = rows.filter(r => r.reg);
  const train = rows.filter(r => !r.hold), hold = rows.filter(r => r.hold);
  const W = fit(train, +(opt('--epochs') || 30), +(opt('--lr') || 0.01), +(opt('--l2') || 1e-4));
  const byN = {};
  for (let n = 2; n <= 8; n++) { const h = hold.filter(r => r.n === n); if (h.length) byN[n] = agree(W, h); }
  const byCtx = {};
  for (let c = 0; c < NCTX; c++) { const h = hold.filter(r => r.ctx === c); if (h.length) byCtx[c] = agree(W, h); }
  console.log(JSON.stringify({ train: agree(W, train), holdout: agree(W, hold), byPlayers: byN, byContext: byCtx }, null, 1));
  const baseF = opt('--base');
  if (opt('--out')) {
    const base = JSON.parse(fs.readFileSync(path.resolve(baseF), 'utf8'));
    const P0 = (base.config ? base.config.policy : base.policy || AI.CONFIG.expert.policy).slice(0, 8);
    const out = { tag: opt('--tag') || 'expert@exit', policy: P0.concat(Array.from(W, x => +x.toFixed(4))) };
    fs.writeFileSync(opt('--out'), JSON.stringify(out) + '\n');
  }
}
module.exports = { load, fit, agree };
