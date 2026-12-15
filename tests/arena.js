// Arena: plays whole games between any two computer versions with the real engine
// and prints how the first one did, with 95% intervals.
//
//   node tests/arena.js --a new:hard --b base:hard --players 4 --games 40 [--seed 1]
//                       [--variant base] [--out rows.jsonl] [--quiet] [--hist]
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
  hard1: () => require('./hard-2026-12.js'),
  x: () => require('./exploiters.js'),
};
const LEVELS_OK = { new: ['easy', 'medium', 'hard', 'expert'], base: ['easy', 'medium', 'hard'], hard1: ['easy', 'medium', 'hard'], x: ['zero', 'over', 'spoiler', 'baiter'] };
// "<source>:<level>[:<config>]". The config (Expert only) is a JSON file (a milestone in
// docs/strength/milestones/) or inline JSON of changes to Expert's defaults; SK_EXPERT sets the default.
function brain(spec) {
  const m = spec.match(/^([a-z0-9]+):([a-z]+)(?::(.+))?$/);
  if (!m || !SOURCES[m[1]] || LEVELS_OK[m[1]].indexOf(m[2]) < 0) throw new Error('bad brain ' + spec + ' (use new:hard, hard1:hard, new:expert, x:zero, ...)');
  const ai = SOURCES[m[1]](), level = m[2];
  let cfg = null, tag, hash = '';
  if (level === 'expert') {
    const ch = m[3] ? (m[3].trim()[0] === '{' ? JSON.parse(m[3]) : JSON.parse(fs.readFileSync(path.resolve(m[3]), 'utf8'))) : null;
    // a milestone file (docs/strength/milestones/*.json) holds a whole config, used as it is (v1: no win-chance
    // scoring, no endgame search); anything else is a set of changes to today's Expert
    cfg = ch && ch.config ? Object.assign({ value: null, endgame: null }, ch.config) : ch ? ai.makeConfig(ch) : ai.CONFIG.expert;
    tag = ai.tagOf('expert', cfg); hash = ai.configHash(cfg);
  } else if (m[1] === 'hard1') tag = level === 'hard' ? 'hard@2026-12' : level + '@2026-12';
  else if (m[1] === 'base') tag = level + '@2026-12-01-base';
  else if (m[1] === 'x') tag = level + '@hard1';
  else { tag = ai.tagOf(level); if (level === 'hard') hash = ai.configHash(ai.CONFIG.hard); }
  return { spec, ai, level, cfg, tag, hash };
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
  const roundBids = []; // per round: each seat's bid thinking time (ms)
  let rounds = 0, roundBid = null, lastRound = -1;
  while (st.phase !== 'over') {
    if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
    const p = SK.whoActs(st)[0];
    if (st.round !== lastRound) { lastRound = st.round; roundBid = new Array(n).fill(0); roundBids.push(roundBid); }
    const t0 = process.hrtime.bigint();
    const a = brains[p].cfg ? brains[p].ai.act(SK.view(st, p), p, brains[p].level, rands[p], brains[p].cfg) : brains[p].ai.act(SK.view(st, p), p, brains[p].level, rands[p]);
    const dt = Number(process.hrtime.bigint() - t0) / 1e6;
    ms[p] += dt; moves[p]++; if (dt > maxMs[p]) maxMs[p] = dt;
    if (a.type === 'bid' && roundBid) roundBid[p] += dt;
    const before = st.history.length;
    st = SK.apply(st, a);
    if (st.history.length > before) {
      rounds++;
      st.history[st.history.length - 1].results.forEach((r, i) => { if (r) { if (r.made) hits[i]++; if (r.bid === 0) zeroBids[i]++; } });
    }
  }
  return { scores: st.scores.slice(0, n), hits, rounds, ms, maxMs, moves, zeroBids, roundBids, hist: st.history.map(h => [h.cards].concat(h.totals.slice(0, n))) };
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
    // longest wait at a deal for the --b seats' bids, as if asked one after another (the page today)
    const waitB = Math.max(0, ...r.roundBids.map(rb => rb.reduce((s, x, p) => s + (p === seatA ? 0 : x), 0)));
    const row = {
      a: o.a, b: o.b, tagA: A.tag, tagB: B.tag, cfgA: A.hash, cfgB: B.hash,
      players: n, variant: o.variant || 'base', seed, seatA, firstDealer,
      win: r.scores[seatA] === best ? 1 / tied : 0, score: r.scores[seatA], others: oMean,
      hit: r.hits[seatA] / r.rounds, othersHit: oHit, rounds: r.rounds,
      ms: Math.round(r.ms[seatA]), maxMs: Math.round(r.maxMs[seatA]), moves: r.moves[seatA], othersMs: Math.round(oMs),
      maxMsOthers: Math.round(Math.max(...r.maxMs.filter((x, p) => p !== seatA))), dealWaitOthers: Math.round(waitB),
      dealWaitA: Math.round(Math.max(0, ...r.roundBids.map(rb => rb[seatA]))),
    };
    if (o.hist) row.hist = r.hist; // --hist: [cards, total of seat 0, seat 1, ...] after every round (win-chance model data)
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
  const bySeat = []; for (let s = 0; s < n; s++) { const x = rows.filter(r => r.seatA === s); bySeat.push(x.length ? +(x.reduce((a, r) => a + r.win, 0) / x.length).toFixed(4) : null); }
  const seeds = rows.map(r => r.seed);
  const max = xs => xs.reduce((a, b) => (b > a ? b : a), 0);
  const fair = 1 / n, lo = win.mean - win.ci, hi = win.mean + win.ci;
  return {
    a: r0.a, b: r0.b, tagA: r0.tagA, tagB: r0.tagB, cfgA: r0.cfgA, cfgB: r0.cfgB, players: n, variant: r0.variant, games: rows.length,
    seedFrom: Math.min(...seeds), seedTo: Math.max(...seeds),
    winShare: +win.mean.toFixed(4), winShareCi: +win.ci.toFixed(4), lo: +lo.toFixed(4), hi: +hi.toFixed(4), fairShare: +fair.toFixed(4),
    verdict: lo > fair ? 'A above fair share' : hi < fair ? 'A below fair share' : 'interval covers fair share',
    bySeatA: bySeat,
    scoreA: Math.round(score.mean), scoreOthers: Math.round(oth.mean), gap: +gap.mean.toFixed(1), gapCi: +gap.ci.toFixed(1),
    bidHitA: +hit.mean.toFixed(4), bidHitACi: +hit.ci.toFixed(4), bidHitOthers: +oHit.mean.toFixed(4),
    msPerMoveA: +(rows.reduce((a, r) => a + r.ms, 0) / moves).toFixed(1), maxMsA: max(rows.map(r => r.maxMs)),
    maxMsOthers: max(rows.map(r => r.maxMsOthers || 0)), dealWaitOthersMax: max(rows.map(r => r.dealWaitOthers || 0)), dealWaitAMax: max(rows.map(r => r.dealWaitA || 0)),
    secondsPerGameCpu: +((rows.reduce((a, r) => a + r.ms + r.othersMs * (n - 1), 0) / rows.length) / 1000).toFixed(2),
    text: `${r0.a} in one seat vs ${n - 1}x ${r0.b}, ${n} players, ${r0.variant}, ${rows.length} games: ` +
      `win share ${pct(win)} [${(100 * lo).toFixed(1)}–${(100 * hi).toFixed(1)}] (fair ${(100 / n).toFixed(1)}%), score ${Math.round(score.mean)} vs ${Math.round(oth.mean)}, ` +
      `gap ${num(gap)}, bids hit ${pct(hit)} vs ${(100 * oHit.mean).toFixed(1)}%`,
  };
}

// --procs k: split the games over k Node processes (one core each), rows gathered in order.
function runParallel(o, argvBase) {
  const { spawn } = require('child_process');
  const os = require('os');
  const k = Math.max(1, Math.min(o.procs, o.games));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skarena-'));
  const per = Math.ceil(o.games / k), jobs = [];
  for (let i = 0; i < k; i++) {
    const first = (o.first || 0) + i * per, games = Math.min(per, (o.first || 0) + o.games - first);
    if (games <= 0) break;
    const out = path.join(tmp, 'p' + i + '.jsonl');
    const args = [__filename, ...argvBase, '--first', String(first), '--games', String(games), '--out', out, '--quiet'];
    jobs.push(new Promise((res, rej) => {
      const c = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] });
      c.on('exit', code => (code === 0 ? res(out) : rej(new Error('arena child exited ' + code))));
    }));
  }
  return Promise.all(jobs).then(files => { const rows = readRows(files); fs.rmSync(tmp, { recursive: true, force: true }); return rows; });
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

// The report written by --json (one per job on Actions, or for a merged run).
function report(groups, extra) {
  let commit = '';
  try { commit = require('child_process').execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { /* not a checkout */ }
  return Object.assign({ kind: 'skull-king-arena', version: 2, commit, date: new Date().toISOString(), host: require('os').cpus()[0].model, runs: groups.map(summary) }, extra || {});
}
function writeOut(o, groups, extra) {
  const rep = report(groups, extra);
  for (const s of rep.runs) { console.log(s.text); }
  if (o.json) { fs.mkdirSync(path.dirname(path.resolve(o.json)), { recursive: true }); fs.writeFileSync(o.json, JSON.stringify(rep, null, 1) + '\n'); }
  if (o.md) {
    const lines = ['| A (one seat) | B (others) | players | games | A win share | 95% interval | fair | verdict | worst A move ms | worst deal wait (B) ms |', '|---|---|---|---|---|---|---|---|---|---|'];
    for (const s of rep.runs) lines.push(`| ${s.tagA} | ${s.tagB} | ${s.players} | ${s.games} | ${(100 * s.winShare).toFixed(1)}% | ${(100 * s.lo).toFixed(1)}–${(100 * s.hi).toFixed(1)}% | ${(100 * s.fairShare).toFixed(1)}% | ${s.verdict} | ${s.maxMsA} | ${s.dealWaitOthersMax} |`);
    fs.appendFileSync(o.md, lines.join('\n') + '\n');
  }
  if (!o.json && !o.md) for (const s of rep.runs) console.log(JSON.stringify(s));
  return rep;
}
function groupRows(rows) {
  const groups = new Map();
  for (const r of rows) { const k = [r.a, r.b, r.players, r.variant].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  return [...groups.values()];
}
function rowFiles(list) { // files, or directories holding *.jsonl
  const out = [];
  for (const f of list) {
    if (fs.statSync(f).isDirectory()) { for (const x of fs.readdirSync(f)) if (x.endsWith('.jsonl')) out.push(path.join(f, x)); } else out.push(f);
  }
  return out;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const o = { a: 'new:hard', b: 'base:hard', players: 4, games: 40, seed: 1, variant: 'base', first: 0, procs: 1 };
  let mode = 'run', files = [];
  const base = [];
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--merge' || k === '--paired') { mode = k.slice(2); files = argv.slice(i + 1); break; }
    if (k === '--quiet') { o.quiet = true; continue; }
    if (k === '--hist') { o.hist = true; base.push(k); continue; }
    const key = k.replace(/^--/, '');
    const val = argv[++i];
    o[key] = ['players', 'games', 'seed', 'first', 'procs'].indexOf(key) >= 0 ? +val : val;
    if (['a', 'b', 'players', 'seed', 'variant'].indexOf(key) >= 0) base.push(k, val);
  }
  if (mode === 'merge') {
    writeOut(o, groupRows(readRows(rowFiles(files))));
  } else if (mode === 'paired') {
    const s = paired(files[0], files[1]);
    console.log(s.text); console.log(JSON.stringify(s));
  } else {
    if (o.out) fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
    const t0 = Date.now();
    const done = rows => {
      if (o.out && o.procs > 1) for (const r of rows) fs.appendFileSync(o.out, JSON.stringify(r) + '\n');
      writeOut(o, [rows], { wallSeconds: Math.round((Date.now() - t0) / 1000), procs: o.procs });
    };
    if (o.procs > 1) runParallel(o, base).then(done, e => { console.error(e.message); process.exit(1); });
    else done(runGames(o));
  }
}
module.exports = { playGame, runGames, summary, paired, stat, brain, mulberry, seating, readRows, groupRows };
