// Writes tools/speed-positions.json for speed.html: real positions from whole frozen-Hard games (seat 0's plays
// at 4 and 8 players, and every 8-player deal's bids by the 7 other seats), so every device times the same
// Expert decisions that the arena's speed numbers come from.
//   node tools/make-speed-positions.js
'use strict';
const fs = require('fs');
const path = require('path');
const SK = require('../js/engine.js');
const H = require('../tests/hard-2026-12.js');
const { mulberry } = require('../tests/arena.js');

function game(n, seed) {
  const plays = [], deals = [];
  let st = SK.newGame({ players: Array.from({ length: n }, (x, i) => ({ name: 'P' + i, kind: 'cpu', level: 'hard' })), seed });
  const rands = Array.from({ length: n }, (x, p) => mulberry(seed * 7 + p));
  let last = -1;
  while (st.phase !== 'over') {
    if (st.phase === 'roundEnd') { st = SK.apply(st, { type: 'next' }); continue; }
    if (st.phase === 'bid' && st.round !== last) { last = st.round; deals.push(SK.whoActs(st).filter(p => p !== 0).map(p => ({ p, v: SK.view(st, p) }))); }
    const p = SK.whoActs(st)[0], v = SK.view(st, p);
    if (st.phase === 'play' && p === 0 && SK.legalFrom(st.hands[0], st.trick).length > 1) plays.push(v);
    st = SK.apply(st, H.act(v, p, 'hard', rands[p]));
  }
  return { plays, deals };
}
const g4 = game(4, 9085), g8 = game(8, 9153);
const out = { note: 'positions from frozen-Hard games, seeds 9085 (4p) and 9153 (8p)', plays: g4.plays.concat(g8.plays), deals: g8.deals };
fs.writeFileSync(path.join(__dirname, 'speed-positions.json'), JSON.stringify(out));
console.log(out.plays.length + ' plays, ' + out.deals.length + ' deals, ' + Math.round(fs.statSync(path.join(__dirname, 'speed-positions.json')).size / 1024) + ' KB');
