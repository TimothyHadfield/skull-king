// Can you see everything on the Play table? (fit pass 2026-11-27)
//   node tests/fit-ui.mjs [--shots dir] [--port 8811]
// Crowded games built with the real engine and loaded as a saved game:
//   8 players with long names, round 10 (8 cards each, the 8-player cap), 7 cards on the table, your turn;
//   6 players, round 10, a 10-card hand, 5 cards on the table, your turn;
//   8 players and 6 players bidding in round 10 (the bid picker);
//   4 players early (round 2) as the normal case.
// Sizes: iPhone 393x659 and SE 320x568 and sideways 659x393 (WebKit), laptop 1280x800 and 1440x900 (Chromium).
// Checks: every hand card and trick card shows its corner index (number or special letter) uncovered and
// big enough to read; opponents' names readable and not cut to a stub; scores, bids and won counts >= 12 px;
// bid buttons >= 36 px; nothing needed is off screen; no sideways scroll; no console errors.
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pw = createRequire(join(homedir(), '.claude/tools/') + 'x.js')('playwright');
const SK = require('../js/engine.js');

const args = process.argv.slice(2);
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const only = args.includes('--only') ? new RegExp(args[args.indexOf('--only') + 1]) : null; // e.g. --only "6p-hand @ 320"
const port = args.includes('--port') ? +args[args.indexOf('--port') + 1] : 0;
let failed = 0, passed = 0;
const check = (ok, msg) => { if (!ok) { console.log('FAIL ' + msg); failed++; } else passed++; };

// ---------------------------------------------------------------- states
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NAMES = ['You', 'Bartholomew Roberts', 'Calico Jack Rackham', 'Anne Bonny of Cork', 'Edward Teach Junior', 'Mary Read the Bold', 'Henry Morgan III', "Grace O'Malley Jr"];
// Play random legal games to round `round`; stop when it is seat 0's turn after `onTable` cards,
// `trickNo` tricks into the round (or at the bid if phase === 'bid').
function build(n, round, phase, trickNo, onTable) {
  for (let seed = 1; seed < 4000; seed++) {
    const rnd = mulberry(seed);
    let st = SK.newGame({ players: NAMES.slice(0, n).map((name, i) => ({ name, kind: i ? 'cpu' : 'human', level: 'medium' })), seed, firstDealer: seed % n, schedule: 'standard' });
    let guard = 0;
    while (st.round < round && guard++ < 5000) st = step(st, rnd);
    if (st.round !== round) continue;
    if (phase === 'bid') return st;
    while (st.phase === 'bid') st = step(st, rnd);
    while (st.phase === 'play' && st.tricksDone < trickNo) st = step(st, rnd);
    if (st.phase !== 'play' || st.tricksDone !== trickNo) continue;
    while (st.phase === 'play' && st.turn !== 0) st = step(st, rnd);
    if (st.phase === 'play' && st.turn === 0 && st.trick.length === onTable) return st;
  }
  throw new Error('no state found');
}
function step(st, rnd) {
  if (st.phase === 'bid') { const p = st.bids.findIndex(b => b == null); return SK.apply(st, { type: 'bid', seat: p, bid: Math.floor(rnd() * Math.min(3, st.cards + 1)) }); }
  if (st.phase === 'roundEnd') return SK.apply(st, { type: 'next' });
  const legal = SK.legalPlays(st, st.turn);
  const id = legal[Math.floor(rnd() * legal.length)];
  return SK.apply(st, { type: 'play', seat: st.turn, card: id, as: SK.CARDS[id].k === 'tig' ? 'pir' : undefined });
}
const STATES = {
  '8p-play': build(8, 10, 'play', 3, 7),   // 8 players, 5 cards left, 7 on the table, won piles growing
  '8p-hand': build(8, 10, 'play', 0, 7),   // 8 players, full 8-card hand, 7 on the table
  '6p-hand': build(6, 10, 'play', 0, 5),   // 6 players, a 10-card hand, 5 on the table
  '8p-bid': build(8, 10, 'bid'),
  '6p-bid': build(6, 10, 'bid'),
  '4p-early': build(4, 2, 'play', 0, 3),
};
const saved = st => JSON.stringify({ settings: { speed: 'fast' }, tab: 'play',
  play: { state: st, seats: st.players.map((p, i) => (i ? { kind: 'cpu', level: 'medium' } : { kind: 'you' })), log: [], tricks: [], shown: st.history.length } });

// ---------------------------------------------------------------- server
const root = args.includes('--root') ? args[args.indexOf('--root') + 1] : join(here, '..'); // --root <old checkout> to run against other code
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = join(root, p);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(d); });
});
await new Promise(res => server.listen(port, '127.0.0.1', res));
const url = `http://127.0.0.1:${server.address().port}/`;

const SIZES = [
  ['393x659', 'webkit', { width: 393, height: 659 }, true],
  ['320x568', 'webkit', { width: 320, height: 568 }, true],
  ['659x393', 'webkit', { width: 659, height: 393 }, true],
  ['1280x800', 'chromium', { width: 1280, height: 800 }, false],
  ['1440x900', 'chromium', { width: 1440, height: 900 }, false],
];

// ---------------------------------------------------------------- measure (in the page)
const MEASURE = () => {
  const W = innerWidth, H = innerHeight;
  const qa = s => [...document.querySelectorAll(s)];
  const R = el => el.getBoundingClientRect();
  const fs = el => parseFloat(getComputedStyle(el).fontSize);
  // The top-left corner index of a card face: its centre must hit the same card, and its glyph height in px.
  // trick cards are pointer-events:none (they lie over the score pad): let the hit test see them
  const pe = document.createElement('style'); pe.textContent = '#v-play .trick, #v-play .trick * { pointer-events: auto !important; }'; document.head.appendChild(pe);
  function corner(card) {
    const svg = card.querySelector('svg');
    const t = svg && [...svg.querySelectorAll('text')].find(x => !x.closest('g[transform]') && +x.getAttribute('font-size') >= 20);
    if (!t) return { ok: false, px: 0, why: 'no index' };
    const b = R(t);
    const pts = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.75], [0.75, 0.75]];
    let seen = 0;
    for (const [fx, fy] of pts) {
      const x = b.left + b.width * fx, y = b.top + b.height * fy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && card.contains(hit)) seen++;
    }
    // the index's rendered font size: its SVG font size scaled to the card's width
    const k = R(svg).width / 100; // rotation is small; good enough
    const px = +t.getAttribute('font-size') * Math.min(k, R(svg).height / 140);
    return { ok: seen >= 4, seen, px: Math.round(px * 10) / 10, label: t.textContent };
  }
  const hand = qa('#v-play .mine .hand .cardf').map(c => corner(c));
  const trick = qa('#v-play .trick .tcard .cardf').map(c => corner(c));
  const seats = qa('#v-play .opps .seatbox').map(s => {
    const nm = s.querySelector('.tbl-plate .nm'), num = s.querySelector('.tbl-plate .num');
    const bid = s.querySelector('.bidtok'), won = s.querySelector('.won .wn');
    const r = R(s);
    // letters of the name that are fully shown (an ellipsis takes the place of about one more)
    const nmVisibleChars = nm ? (() => {
      const full = nm.textContent, over = nm.scrollWidth > nm.clientWidth + 1, box = R(nm), tn = nm.firstChild;
      let shown = full.length;
      if (over && tn) {
        const rg = document.createRange(); shown = 0;
        for (let i = 0; i < full.length; i++) { rg.setStart(tn, i); rg.setEnd(tn, i + 1); if (rg.getBoundingClientRect().right <= box.right + 0.5) shown = i + 1; else break; }
        if (getComputedStyle(nm).textOverflow === 'ellipsis') shown = Math.max(0, shown - 1);
      }
      return { full, over, w: nm.clientWidth, shown };
    })() : null;
    return {
      on: r.left >= -1 && r.right <= W + 1 && r.top >= -1 && r.bottom <= H + 1,
      nameFs: nm ? fs(nm) : 0, name: nmVisibleChars,
      numFs: num ? fs(num) : 0, bidFs: bid ? fs(bid) : 0, wonFs: won ? fs(won) : 0,
      bidOn: bid ? (() => { const b = R(bid); return b.width > 0 && b.bottom <= H && b.top >= 0; })() : false,
    };
  });
  const bidBtns = qa('#v-play .bidpad button').map(b => { const r = R(b); return { w: r.width, h: r.height, on: r.top >= 0 && r.bottom <= H && r.left >= 0 && r.right <= W, fs: fs(b) }; });
  const handOn = qa('#v-play .mine .hand .cardf').every(c => { const r = R(c); return r.top >= -1 && r.bottom <= H + 30 && r.left >= -1 && r.right <= W + 1; });
  const mePlate = document.querySelector('#v-play .mine .tbl-plate .num');
  const meBid = document.querySelector('#v-play .mine .bidtok');
  const meWon = document.querySelector('#v-play .mine .won .wn');
  const msg = document.querySelector('#v-play .msg');
  return {
    W, H, sx: document.documentElement.scrollWidth > W + 1, sy: document.scrollingElement.scrollHeight > H + 1,
    hand, trick, seats, bidBtns, handOn,
    me: { numFs: mePlate ? fs(mePlate) : 0, bidFs: meBid ? fs(meBid) : 0, wonFs: meWon ? fs(meWon) : 0 },
    msgOn: msg ? R(msg).bottom <= H && R(msg).top >= 0 : false,
    handW: (() => { const c = document.querySelector('#v-play .mine .hand .cardf'); return c ? Math.round(R(c).width) : 0; })(),
    dbg: (() => { const md = document.querySelector('#v-play .mid'), t = document.querySelector('#v-play .trick'), ms = document.querySelector('#v-play .msg'), hd = document.querySelector('#v-play .mine'), ac = document.querySelector('#v-play .actions-wrap'), op = document.querySelector('#v-play .opps');
      const h = e => e ? Math.round(R(e).height) : 0; const s0 = document.querySelector('#v-play .opps .seatbox'); const part = sel => { const e = s0 && s0.querySelector(sel); return e ? Math.round(R(e).top - R(s0).top) + '+' + h(e) : '-'; };
      const mi = sel => { const e = hd && hd.querySelector(sel); return e ? Math.round(R(e).top - R(hd).top) + '+' + h(e) : '-'; };
      return `seat[plate ${part('.tbl-plate')} held ${part('.held')} lay ${part('.lay')}] mine[lay ${mi('.lay')} hand ${mi('.hand')}] mid ${md ? Math.round(R(md).width) + 'x' + h(md) : '-'} fit ${t && t.dataset.fit} msg ${h(ms)} opps ${h(op)} actions ${h(ac)} mine ${h(hd)}`; })(),
    trickW: (() => { const c = document.querySelector('#v-play .trick .tcard .cardf'); return c ? Math.round(R(c).width) : 0; })(),
  };
};

// ---------------------------------------------------------------- run
const browsers = {};
const MIN_INDEX = 12;       // px font size of a card's corner number/letter
for (const [label, engine, vp, phone] of SIZES) {
  browsers[engine] = browsers[engine] || await pw[engine].launch();
  for (const [name, st] of Object.entries(STATES)) {
    if (only && !`${name} @ ${label}`.match(only)) continue;
    const ctx = await browsers[engine].newContext({ viewport: vp, deviceScaleFactor: 1, ...(phone ? { isMobile: engine !== 'webkit' ? true : undefined, hasTouch: true } : {}) });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => { if (!/ResizeObserver loop/.test(e.message)) errs.push(e.message); });
    page.on('console', m => { if (m.type() === 'error' && !/ResizeObserver loop|favicon/.test(m.text())) errs.push(m.text()); });
    await page.addInitScript(s => { try { if (!sessionStorage.getItem('fit-seeded')) { localStorage.clear(); localStorage.setItem('skullking:v1', s); localStorage.setItem('coach-offer:skull-king', 'true'); sessionStorage.setItem('fit-seeded', '1'); } } catch (e) { /* */ } }, saved(st));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(name.endsWith('bid') ? 1200 : 1500);
    const m = await page.evaluate(MEASURE);
    if (shots) await page.screenshot({ path: join(shots, `${name}-${label}.png`) });
    const tag = `${name} @ ${label}`;
    if (args.includes('--dump')) console.log(tag, JSON.stringify({ dbg: m.dbg, handW: m.handW, trickW: m.trickW, hand: m.hand.map(h => `${h.label}:${h.seen}/${h.px}`).join(' '), trick: m.trick.map(h => `${h.label}:${h.seen}/${h.px}`).join(' '), seats: m.seats.map(s => `${s.nameFs}/${s.name && (s.name.over ? 'CUT' + s.name.w + ':' + s.name.shown : 'ok')} n${s.numFs} b${s.bidFs} w${s.wonFs}${s.on ? '' : ' OFF'}`).join(' | '), me: m.me, bid: m.bidBtns.map(b => `${Math.round(b.w)}x${Math.round(b.h)}${b.on ? '' : 'OFF'}`).join(' '), sx: m.sx, sy: m.sy }));
    check(!m.sx, `${tag}: no sideways scroll`);
    check(!m.sy, `${tag}: no page scroll`);
    check(errs.length === 0, `${tag}: no console errors (${errs.slice(0, 2).join(' | ')})`);
    check(m.handOn, `${tag}: whole hand on screen`);
    m.hand.forEach((h, i) => {
      check(h.ok, `${tag}: hand card ${i + 1} (${h.label}) index uncovered (${h.seen}/5 points)`);
      check(h.px >= MIN_INDEX, `${tag}: hand card ${i + 1} index ${h.px}px >= ${MIN_INDEX}`);
    });
    m.trick.forEach((h, i) => {
      check(h.ok, `${tag}: trick card ${i + 1} (${h.label}) index uncovered (${h.seen}/5 points)`);
      check(h.px >= MIN_INDEX, `${tag}: trick card ${i + 1} index ${h.px}px >= ${MIN_INDEX}`);
    });
    m.seats.forEach((s, i) => {
      check(s.on, `${tag}: seat ${i + 1} on screen`);
      check(s.nameFs >= 10, `${tag}: seat ${i + 1} name ${s.nameFs}px >= 10`);
      check(!s.name || s.name.shown >= Math.min(5, s.name.full.length), `${tag}: seat ${i + 1} name shows 5+ letters (${s.name && s.name.shown} of "${s.name && s.name.full}")`);
      check(s.numFs >= 12, `${tag}: seat ${i + 1} score ${s.numFs}px >= 12`);
      if (!name.endsWith('bid')) { check(s.bidFs >= 12, `${tag}: seat ${i + 1} bid ${s.bidFs}px >= 12`); check(s.wonFs >= 12, `${tag}: seat ${i + 1} won count ${s.wonFs}px >= 12`); }
    });
    check(m.me.numFs >= 12, `${tag}: your score ${m.me.numFs}px >= 12`);
    if (!name.endsWith('bid')) check(m.me.wonFs >= 12 && m.me.bidFs >= 12, `${tag}: your bid ${m.me.bidFs}px / won ${m.me.wonFs}px >= 12`);
    if (name.endsWith('bid')) {
      check(m.bidBtns.length === st.cards + 1, `${tag}: all ${st.cards + 1} bid buttons (${m.bidBtns.length})`);
      m.bidBtns.forEach((b, i) => check(b.on && b.w >= 36 && b.h >= 36, `${tag}: bid ${i} button ${Math.round(b.w)}x${Math.round(b.h)} on screen, >= 36`));
    }
    check(m.msgOn, `${tag}: table message on screen`);
    // every player's column of the game's score table shows without scrolling sideways
    // (laptop: the side panel; phone: the score pad sheet)
    if (!name.endsWith('bid')) {
      if (phone) await page.evaluate(() => { const p = document.querySelector('#v-play .pad'); if (p) p.click(); });
      await page.waitForTimeout(phone ? 700 : 0);
      const rt = await page.evaluate(ph => {
        const w = document.querySelector(ph ? '#sheet .rt-wrap' : '#v-play .pl-side .rt-wrap');
        if (!w) return null;
        const cells = [...w.querySelectorAll('tfoot td')].map(td => parseFloat(getComputedStyle(td).fontSize));
        return { over: w.scrollWidth - w.clientWidth, cols: w.querySelectorAll('thead th').length, fs: Math.min(...cells) };
      }, phone);
      check(rt && rt.over <= 1, `${tag}: score table fits its panel (${rt && rt.over}px hidden sideways)`);
      check(rt && rt.fs >= 12, `${tag}: score table totals ${rt && rt.fs}px >= 12`);
      if (shots && phone) await page.screenshot({ path: join(shots, `${name}-${label}-pad.png`) });
    }
    await ctx.close();
  }
}
for (const b of Object.values(browsers)) await b.close();
server.close();
console.log(`fit-ui: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
