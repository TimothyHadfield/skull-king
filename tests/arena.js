// Arena: plays whole games between any two computer versions with the real engine
// and prints how the first one did, with 95% intervals.
//
//   node tests/arena.js --a new:hard --b base:hard --players 4 --games 40 [--seed 1]
//                       [--variant base] [--out rows.jsonl] [--quiet]
//   node tests/arena.js --merge rows1.jsonl rows2.jsonl ...        (add runs together)
//   node tests/arena.js --paired new.jsonl old.jsonl               (same seeds: score difference)
//
// A brain is "<source>:<level>": source `new` = js/ai.js, `base` = tests/baseline-ai.js
// (the frozen copy of the computers as they were on 2026-12-01); level easy|medium|hard.
// One seat plays --a, every other seat plays --b. The --a seat moves round the table
// (game g sits in seat g mod players) and so does the first dealer, so no seat or
// lead position is favoured. Game g uses engine seed (seed + g): the same seed always
// deals the same cards, whoever is playing. Every seat has its own random stream.
// Fair check: --a base:hard --b base:hard must come out at 1/players.
// Variants (--variant): the rule options in tools/variant-ladder.js.
'use strict';
const fs = require('fs');
const path = require('path');
const SK = require('../js/engine.js');
const { VARIANTS } = require('../tools/variant-ladder.js');

const SOURCES = {
  new: () => require('../js/ai.js'),
  base: () => require('./baseline-ai.js'),
};
function brain(spec) {
  const [src, level] = spec.split(':');
  if (!SOURCES[src] || ['easy', 'medium', 'hard'].indexOf(level) < 0) throw new Error('bad brain ' + spec + ' (use new:hard, base:medium, ...)');
  return { spec, ai: SOURCES[src](), level };
}

function mulberry(seed) {
  return function () {
    let t = (seed = (seed + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One whole game. brains[p] plays seat p. Returns scores, bid hits and seat-0... timing per seat.
function playGame(brains, seed, firstDealer, variant) {
  const v = VARIANTS[variant || 'base'];
  if (!v) throw new Error('unknown variant ' + variant);
  const n = brains.length;
  const rands = brains.map((b, p) => mulberry((seed * 7919 + 13 + p * 104729) | 0));
  let st = SK.newGame(Object.assign({
    players: brains.map((b, i) => ({ name: 'P' + i, kind: 'cpu', level: b.level })),
    seed, opts: v.opts || {}, scoring: v.scoring || 'sk', firstDealer,
  }, v.extra || {}));
  const hits = new Array(n).fill(0), ms = new Array(n).fill(0), maxMs = new Array(n).fill(0), moves = new Array(n).fill(0);
  const zeroBids = new Array(n).fill(0);
  let rounds = 0;
  while (st.phase !== 'over') {
    if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
    const p = SK.whoActs(st)[0];
    const t0 = process.hrtime.bigint();
    const a = brains[p].ai.act(SK.view(st, p), p, brains[p].level, rands[p]);
    const dt = Number(process.hrtime.bigint() - t0) / 1e6;
    ms[p] += dt; moves[p]++; if (dt > maxMs[p]) maxMs[p] = dt;
    const before = st.history.length;
    st = SK.apply(st, a);
    if (st.history.length > before) {
      rounds++;
      st.history[st.history.length - 1].results.forEach((r, i) => { if (r) { if (r.made) hits[i]++; if (r.bid === 0) zeroBids[i]++; } });
    }
  }
  return { scores: st.scores.slice(0, n), hits, rounds, ms, maxMs, moves, zeroBids };
}

// Game g of a run: who sits where.
function seating(g, n) { return { seatA: g % n, firstDealer: Math.floor(g / n) % n }; }

function runGames(o) {
  const A = brain(o.a), B = brain(o.b), n = o.players;
  const rows = [];
  for (let g = o.first || 0; g < (o.first || 0) + o.games; g++) {
    const { seatA, firstDealer } = seating(g, n);
    const brains = []; for (let p = 0; p < n; p++) brains.push(p === seatA ? A : B);
    const seed = o.seed + g;
    const r = playGame(brains, seed, firstDealer, o.variant);
    const best = Math.max(...r.scores);
    const tied = r.scores.filter(s => s === best).length;
    const others = r.scores.filter((s, p) => p !== seatA);
    const oMean = others.reduce((x, y) => x + y, 0) / others.length;
    const oHit = r.hits.filter((s, p) => p !== seatA && p < n).reduce((x, y) => x + y, 0) / (others.length * r.rounds);
    const oMs = r.ms.filter((s, p) => p !== seatA && p < n).reduce((x, y) => x + y, 0) / others.length;
    const row = {
      a: o.a, b: o.b, players: n, variant: o.variant || 'base', seed, seatA, firstDealer,
      win: r.scores[seatA] === best ? 1 / tied : 0, score: r.scores[seatA], others: oMean,
      hit: r.hits[seatA] / r.rounds, othersHit: oHit, rounds: r.rounds,
      ms: Math.round(r.ms[seatA]), maxMs: Math.round(r.maxMs[seatA]), moves: r.moves[seatA], othersMs: Math.round(oMs),
    };
    rows.push(row);
    if (o.out) fs.appendFileSync(o.out, JSON.stringify(row) + '\n');
    if (!o.quiet && (rows.length % 10 === 0)) process.stderr.write('  ' + rows.length + '/' + o.games + ' games\n');
  }
  return rows;
}

// mean and 95% interval half-width (normal approximation across games)
function stat(xs) {
  const n = xs.length;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const v = n > 1 ? xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1) : 0;
  return { mean: m, ci: 1.96 * Math.sqrt(v / n), n };
}
const pct = (s, d) => (100 * s.mean).toFixed(d == null ? 1 : d) + '% ± ' + (100 * s.ci).toFixed(d == null ? 1 : d);
const num = s => s.mean.toFixed(1) + ' ± ' + s.ci.toFixed(1);

function summary(rows) {
  const r0 = rows[0], n = r0.players;
  const win = stat(rows.map(r => r.win)), gap = stat(rows.map(r => r.score - r.others));
  const score = stat(rows.map(r => r.score)), oth = stat(rows.map(r => r.others));
  const hit = stat(rows.map(r => r.hit)), oHit = stat(rows.map(r => r.othersHit));
  const moves = rows.reduce((a, r) => a + r.moves, 0);
  return {
    a: r0.a, b: r0.b, players: n, variant: r0.variant, games: rows.length,
    winShare: +win.mean.toFixed(4), winShareCi: +win.ci.toFixed(4), fairShare: +(1 / n).toFixed(4),
    scoreA: Math.round(score.mean), scoreOthers: Math.round(oth.mean), gap: +gap.mean.toFixed(1), gapCi: +gap.ci.toFixed(1),
    bidHitA: +hit.mean.toFixed(4), bidHitACi: +hit.ci.toFixed(4), bidHitOthers: +oHit.mean.toFixed(4),
    msPerMoveA: +(rows.reduce((a, r) => a + r.ms, 0) / moves).toFixed(1), maxMsA: Math.max(...rows.map(r => r.maxMs)),
    text: `${r0.a} in one seat vs ${n - 1}x ${r0.b}, ${n} players, ${r0.variant}, ${rows.length} games: ` +
      `win share ${pct(win)} (fair ${(100 / n).toFixed(1)}%), score ${Math.round(score.mean)} vs ${Math.round(oth.mean)}, ` +
      `gap ${num(gap)}, bids hit ${pct(hit)} vs ${(100 * oHit.mean).toFixed(1)}%`,
  };
}

function readRows(files) {
  const rows = [];
  for (const f of files) for (const line of fs.readFileSync(f, 'utf8').split('\n')) if (line.trim()) rows.push(JSON.parse(line));
  return rows;
}

// Same seeds and seats played by two different --a brains: the score difference per game.
function paired(fileNew, fileOld) {
  const key = r => [r.players, r.variant, r.b, r.seed, r.seatA, r.firstDealer].join('|');
  const old = new Map(readRows([fileOld]).map(r => [key(r), r]));
  const d = [], dw = [], dh = [];
  let a = null, b = null;
  for (const r of readRows([fileNew])) {
    const o = old.get(key(r));
    if (!o) continue;
    a = r.a; b = o.a;
    d.push(r.score - o.score); dw.push(r.win - o.win); dh.push(r.hit - o.hit);
  }
  if (!d.length) throw new Error('no games in common');
  const s = stat(d), w = stat(dw), h = stat(dh);
  return { a, b, games: d.length, scoreDiff: +s.mean.toFixed(1), scoreDiffCi: +s.ci.toFixed(1),
    winShareDiff: +w.mean.toFixed(4), winShareDiffCi: +w.ci.toFixed(4), bidHitDiff: +h.mean.toFixed(4), bidHitDiffCi: +h.ci.toFixed(4),
    text: `${a} minus ${b} on the same ${d.length} deals and seats: score ${num(s)}, win share ${pct(w)}, bids hit ${pct(h)}` };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const o = { a: 'new:hard', b: 'base:hard', players: 4, games: 40, seed: 1, variant: 'base', first: 0 };
  let mode = 'run', files = [];
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--merge' || k === '--paired') { mode = k.slice(2); files = argv.slice(i + 1); break; }
    if (k === '--quiet') { o.quiet = true; continue; }
    const key = k.replace(/^--/, '');
    const val = argv[++i];
    o[key] = ['players', 'games', 'seed', 'first'].indexOf(key) >= 0 ? +val : val;
  }
  if (mode === 'merge') {
    const rows = readRows(files);
    const groups = new Map();
    for (const r of rows) { const k = [r.a, r.b, r.players, r.variant].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    for (const g of groups.values()) { const s = summary(g); console.log(s.text); console.log(JSON.stringify(s)); }
  } else if (mode === 'paired') {
    const s = paired(files[0], files[1]);
    console.log(s.text); console.log(JSON.stringify(s));
  } else {
    if (o.out) fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
    const t0 = Date.now();
    const s = summary(runGames(o));
    s.seconds = Math.round((Date.now() - t0) / 1000);
    console.log(s.text); console.log(JSON.stringify(s));
  }
}
module.exports = { playGame, runGames, summary, paired, stat, brain, mulberry, seating };
