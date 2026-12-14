// Challenge games + game log, headless: node tests/challenge-ui.mjs <url> [shotDir]
import { check } from '../../_profile/tools/challenge-check.mjs';
// one tap of my own, whatever the game is asking for (true when the game is over)
const tap = (p) => p.evaluate(() => { const s = App.play.state, q = (x) => document.querySelector(x); if (!s || s.phase === 'over') return true; const b = q('[data-act="pl-next"]') || q('#v-play [data-act="pl-bid"][data-b="1"]') || q('#v-play [data-act="pl-bid"]') || q('#v-play [data-act="pl-tig"]') || q('#v-play .hand .can[data-id]') || q('#v-play .hand .can [data-id]') || q('#v-play .hand .can') || q('#v-play [data-act="pl-ab"]') || q('#v-play [data-act="pl-cannon"]'); if (b) b.click(); return false; });
await check({
  game: 'skull-king', url: process.argv[2], out: process.argv[3],
  init: () => { try { if (!localStorage.getItem('skullking:v1')) localStorage.setItem('skullking:v1', JSON.stringify({ settings: { speed: 'fast', schedule: 'quick' }, setup: [{ kind: 'you' }, { kind: 'cpu', level: 'easy' }, { kind: 'cpu', level: 'easy' }], tab: 'play' })); } catch (e) {} },
  ready: async (p) => { await p.waitForTimeout(800); const no = p.getByText('No thanks', { exact: true }); if (await no.isVisible().catch(() => false)) await no.click(); },
  setup: (p) => p.click('[data-act="pl-level"][data-i="1"][data-l="easy"]'),
  start: (p) => p.click('[data-act="pl-start"]'),
  off: (p) => p.evaluate(() => !document.querySelector('#v-play [data-act="pl-hint"], #v-play [data-act="pl-undo"], #v-play .badge')),
  move: async (p) => { await p.waitForFunction(() => document.querySelector('#v-play [data-act="pl-bid"], #v-play .hand .can'), null, { timeout: 15000 }); await tap(p); await p.waitForTimeout(700); }, resume: () => {},
  leave: (p) => p.locator('[data-act="pl-quit"]').first().click(),
  lost: () => { const s = JSON.parse(localStorage['skullking:v1']); s.play = null; localStorage['skullking:v1'] = JSON.stringify(s); },
  finish: async (p) => { for (let i = 0; i < 2500; i++) { if (await tap(p)) return; await p.waitForTimeout(90); } },
  finishMs: 5000, need: ['n', 'f', 'k', 'l', 'v', 'o', 'sc', 'os'], x: ['hit', 'ppr', 'best', 'worst'],
});