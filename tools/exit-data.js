// Phase 6 (docs/expert-computer-plan.md): league games for Expert Iteration. Every seat is the latest Expert
// (60%), an older Expert milestone (15%) or frozen Hard (25%), at least one latest Expert a game; tables of
// 2-6 people (4p most). Writes one JSON line per Expert decision:
//   {t:'p', n, ctx, f:[[features of each option]], y:[indices of the option(s) the search played]}
//   {t:'b', n, c, hand, bid}                              (a bid by the latest Expert)
//   {t:'h', n, hist}                                       (round totals of the game, for the win table)
// Features and context come from ai.js policyFeatures, under the hand-set knobs of the latest policy.
//   node tools/exit-data.js <games> <seed> <out.jsonl> [--procs k] [--latest cfg.json] [--older cfg.json]
'use strict';
const fs = require('fs');
const path = require('path');
const SK = require('../js/engine.js');
const AI = require('../js/ai.js');
const H = require('../tests/hard-2026-12.js');
const { mulberry } = require('../tests/arena.js');

function loadCfg(f) {
  if (!f) return null;
  const ch = JSON.parse(fs.readFileSync(path.resolve(f), 'utf8'));
  return ch.config ? Object.assign({ value: null, endgame: null }, ch.config) : AI.makeConfig(ch);
}
const group = (id, as) => { const k = SK.CARDS[id].k; return (k === 'esc' ? 'e' : k === 'pir' ? 'p' : k === 'mer' ? 'm' : k === 'loot' ? 'l' : String(id)) + (k === 'tig' ? (as === 2 || as === 'esc' ? 'E' : 'P') : ''); };
const SIZES = [2, 2, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 3, 2];

function game(g, seed, latest, older, lines) {
  const r = mulberry(seed * 31 + 7);
  const n = SIZES[Math.floor(r() * SIZES.length)];
  const kinds = [];
  for (let p = 0; p < n; p++) { const x = r(); kinds.push(x < 0.6 ? 'L' : x < 0.75 ? 'O' : 'H'); }
  if (kinds.indexOf('L') < 0) kinds[Math.floor(r() * n)] = 'L';
  const rands = kinds.map((k, p) => mulberry((seed * 7919 + 13 + p * 104729) | 0));
  let st = SK.newGame({ players: kinds.map((k, i) => ({ name: 'P' + i, kind: 'cpu', level: k === 'H' ? 'hard' : 'expert' })), seed, firstDealer: Math.floor(r() * n) });
  const P = latest.policy, T = new AI.Sim();
  while (st.phase !== 'over') {
    if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
    const p = SK.whoActs(st)[0], k = kinds[p];
    const v = SK.view(st, p);
    const a = k === 'H' ? H.act(v, p, 'hard', rands[p]) : AI.act(v, p, 'expert', rands[p], k === 'L' ? latest : older);
    if (k === 'L' && a.type === 'bid') lines.push(JSON.stringify({ t: 'b', n, c: st.cards, hand: st.hands[p].slice(), bid: a.bid }));
    if (k === 'L' && a.type === 'play') {
      AI.simLoad(T, st, st.hands);
      const rec = AI.policyFeatures(T, p, P);
      if (rec) {
        const want = group(a.card, a.as);
        const y = [];
        rec.opts.forEach((o, i) => { if (group(o.id, o.as) === want) y.push(i); });
        // v: each option's searched value (100 x win chance + 0.1 x points), when the search ran
        const ev = {}, last = AI.decidePlay.last;
        if (last) for (const o of last) { const g = group(o.id, o.as); if (ev[g] == null) ev[g] = o.ev; }
        const v = rec.opts.map(o => { const x = ev[group(o.id, o.as)]; return x == null ? null : +x.toFixed(3); });
        AI.decidePlay.last = null;
        if (y.length && y.length < rec.opts.length) lines.push(JSON.stringify({ t: 'p', n, ctx: rec.ctx, f: rec.opts.map(o => o.f.map(x => +x.toFixed(4))), y, v: v.every(x => x != null) ? v : undefined }));
      }
    }
    st = SK.apply(st, a);
  }
  lines.push(JSON.stringify({ t: 'h', n, hist: st.history.map(h => [h.cards].concat(h.totals.slice(0, n))) }));
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const games = +argv[0], seed = +argv[1], out = argv[2], procs = +(opt('--procs') || 1), first = +(opt('--first') || 0);
  const latestF = opt('--latest'), olderF = opt('--older') || 'docs/strength/milestones/expert-v2.0.json';
  if (procs > 1) {
    const { spawn } = require('child_process');
    const per = Math.ceil(games / procs), parts = [];
    for (let i = 0; i < procs; i++) {
      const g0 = i * per, gn = Math.min(per, games - g0);
      if (gn <= 0) break;
      const args = [__filename, String(gn), String(seed + g0), out + '.p' + i, '--older', olderF].concat(latestF ? ['--latest', latestF] : []);
      parts.push(new Promise((res, rej) => spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', c => (c === 0 ? res(out + '.p' + i) : rej(new Error('child ' + c))))));
    }
    Promise.all(parts).then(fs_ => { for (const f of fs_) { fs.appendFileSync(out, fs.readFileSync(f)); fs.unlinkSync(f); } }, e => { console.error(e.message); process.exit(1); });
  } else {
    const latest = loadCfg(latestF) || AI.CONFIG.expert, older = loadCfg(olderF);
    const t0 = Date.now();
    for (let g = first; g < games; g++) {
      const lines = [];
      game(g, seed + g, latest, older, lines);
      fs.appendFileSync(out, lines.join('\n') + '\n');
      if ((g + 1) % 10 === 0) process.stderr.write('  ' + (g + 1) + '/' + games + ' games, ' + Math.round((Date.now() - t0) / 1000) + ' s\n');
    }
  }
}
module.exports = { game };
