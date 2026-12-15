/* skprofile.js: Skull King's part of the player profile (shared kit js/profile.js, never edit that one here):
 * the computer levels' ratings, the achievements, the Daily game and turning a game into a result.
 *
 * What counts as one game: a whole game vs computers (or online). Leaving before the end counts as a loss.
 * A game where you used Hint or Undo counts as "with help" and isn't rated. The guided first game isn't counted.
 * Plain script: window.SKProfile in the browser, module.exports in node (tests/profile.test.js). */
(function (root) {
  'use strict';
  // Elo of each level from whole 4-player games, one level against three of another (tools/strength.js,
  // progress.md). A seat-0 win share s against a fair share of 1/4 is read as a head-to-head score
  // p = s / (s + (1 - s) / 3); difference = 400·log10(p / (1 − p)), rounded to 10. Easy anchored at 1200.
  //   Medium 46% vs 3 Easy -> p 0.72 -> +160.   Hard 76% vs 3 Medium -> p 0.90 -> +390.
  //   Expert vs 3 frozen Hard (docs/expert-computer-plan.md gate run) -> EXPERT_DIFF.
  const LEVELS = [{ id: 'easy', name: 'Easy', rating: 1200 }, { id: 'medium', name: 'Medium', rating: 1360 }, { id: 'hard', name: 'Hard', rating: 1750 }, { id: 'expert', name: 'Expert', rating: 1880 }];
  const RANK = { easy: 0, medium: 1, hard: 2, expert: 3 };

  const won = c => !!(c.last && c.last.won);
  const ex = c => (c.last && c.last.extra) || {};
  const ACH = [
    { id: 'first', title: 'First win', desc: 'Win a game of Skull King', test: c => c.stats.wins >= 1 },
    { id: 'medium', title: 'First mate', desc: 'Win against Medium', test: c => won(c) && RANK[c.last.level] >= 1 },
    // Expert tables count too (the plainest choice; an Expert achievement of its own is Tim's call).
    { id: 'hard', title: 'Captain', desc: 'Win against Hard', test: c => won(c) && RANK[c.last.level] >= 2 },
    { id: 'perfect', title: 'Perfect voyage', desc: 'Hit every bid in a whole game', test: c => !ex(c).quit && ex(c).rounds >= 5 && ex(c).hits === ex(c).rounds },
    { id: 'zero', title: 'Lie low', desc: 'Bid 0 and make it with 8 or more cards', test: c => ex(c).bigZero >= 1 },
    { id: 'siren', title: 'Siren song', desc: 'Take the Skull King with a Mermaid', test: c => ex(c).siren >= 1 },
    { id: 'haul', title: 'Big haul', desc: 'Score 100 or more in one round', test: c => ex(c).best >= 100 },
    { id: 'crew', title: 'Full crew', desc: 'Win a game with 6 or more players', test: c => won(c) && ex(c).players >= 6 },
    { id: 'streak', title: 'Hat trick', desc: 'Win 3 in a row', test: c => c.stats.bestStreak >= 3 },
    { id: 'daily', title: 'Daily sailor', desc: '3-day Daily streak', test: c => c.daily.streak >= 3 },
  ];

  // Today's Daily game: the same deals for everyone that day. Standard rules and length, you + 3 Medium.
  const DAILY = { level: 'medium', computers: 3 };

  // Names for the Stats tab (the game log, kit 2.0)
  const LOG = { scoreName: 'Points', othersName: 'Best opponent', roundsName: 'Rounds', note: 'No undo, hints or odds. Quitting is a loss.',
    x: { hit: { name: 'Bids made', pct: true }, zb: { name: 'Zero bids made', pct: true }, ppr: { name: 'Points per round', dp: 1 }, best: { name: 'Best round' }, worst: { name: 'Worst round' }, over: { name: 'Rounds over your bid', pct: true }, bon: { name: 'Bonus points' } } };
  const variant = st => (st.schedule && st.schedule !== 'standard' && root.SK && root.SK.SCHEDULES[st.schedule] ? root.SK.SCHEDULES[st.schedule].name + ', ' : '') + (st.scoring === 'rascal' ? 'Rascal scoring' : 'Standard') + (st.opts && (st.opts.kraken || st.opts.whale || st.opts.loot) || st.abilities ? ', extra cards' : '');
  // 1 = you led the first trick of the game
  const seatOf = (st, me) => { const n = st.humans, lead = (((st.dealer - (st.round - 1) + 1) % n) + n) % n; return (me - lead + n) % n + 1; };
  function details(st, me) {
    const hs = (st.history || []).map(h => h.results[me]).filter(Boolean), n = hs.length, zero = hs.filter(r => r.bid === 0), pts = hs.map(r => r.pts);
    return { score: st.scores[me], others: st.scores.filter((_, p) => p !== me && p !== st.ghost), rounds: n || null, players: st.humans, seat: seatOf(st, me), variant: variant(st),
      x: { hit: n ? hs.filter(r => r.made).length / n : null, zb: zero.length ? zero.filter(r => r.made).length / zero.length : null, ppr: n ? st.scores[me] / n : null, best: n ? Math.max(...pts) : null, worst: n ? Math.min(...pts) : null,
        over: n ? hs.filter(r => r.won > r.bid).length / n : null, bon: n ? hs.reduce((a, r) => a + (r.bonus || 0), 0) : null } };
  }

  function init(onDaily) {
    if (!root.Profile) return false;
    root.Profile.init({
      game: 'skull-king', levels: LEVELS, achievements: ACH, draws: true,
      modes: { computer: { name: 'vs computer' }, help: { name: 'With help' }, online: { name: 'Online' } }, log: LOG,
      daily: { title: 'Daily game', onPlay: () => onDaily && onDaily() },
    });
    return true;
  }

  /** The level a game vs computers is rated at: the strongest computer at the table. */
  function tableLevel(levels) {
    let best = null;
    (levels || []).forEach(l => { if (RANK[l] != null && (best == null || RANK[l] > RANK[best])) best = l; });
    return best;
  }

  /** What one game adds up to for me: bids hit, best round, rare moments. tricks = [{ r, w, how }]. */
  function summary(st, me, tricks) {
    let hits = 0, best = null, bigZero = 0;
    (st.history || []).forEach(h => {
      const r = h.results[me];
      if (!r) return;
      if (r.made) hits++;
      if (best == null || r.pts > best) best = r.pts;
      if (r.made && r.bid === 0 && h.cards >= 8) bigZero++;
    });
    const siren = (tricks || []).filter(t => t.w === me && t.how === 'mermaid-king').length;
    return { rounds: (st.history || []).length, hits, best: best == null ? 0 : best, bigZero, siren };
  }

  /** A finished (or abandoned) game -> Profile.recordResult input.
   *  g: { st, me, levels: [computer levels], helped, daily, online, tricks } */
  function result(g) {
    const st = g.st, me = g.me;
    const over = st.phase === 'over';
    let w = false, draw = false;
    if (over) {
      const win = root.SK ? root.SK.winners(st) : g.winners;
      if (win.indexOf(me) >= 0) { if (win.length > 1) draw = true; else w = true; }
    }
    const mode = g.online ? 'online' : g.helped ? 'help' : 'computer';
    const level = mode === 'computer' ? tableLevel(g.levels) : null;
    const extra = Object.assign(summary(st, me, g.tricks), { players: st.humans, score: st.scores[me] });
    if (!over) extra.quit = true;
    return { mode, level, won: w, draw, score: st.scores[me], daily: !!g.daily && mode !== 'online', extra };
  }

  const api = { LEVELS, ACH, DAILY, RANK, LOG, variant, seatOf, details, init, tableLevel, summary, result };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SKProfile = api;
})(typeof window !== 'undefined' ? window : globalThis);
