// The phone's Back (profile kit 2.4.2): closes My stats, the rules and the leave box, never the site. Headless iPhone WebKit + laptop Chrome.
//   node tests/back-ui.mjs [shotDir]     SITE_ROOT=<other checkout> tests that one
import { mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../tools/back-check.mjs';
const dir = resolve(process.env.SITE_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..')), shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const state = (p) => p.evaluate(() => { if (!window.App) return { left: location.pathname }; const g = window.App && App.play.state; return { seed: g ? g.seed0 || g.seed : null, round: g && g.round, on: !!g && g.phase !== 'over', tab: (document.querySelector('.tabs button.on') || { dataset: {} }).dataset.tab, box: !document.querySelector('#sheetBack').hidden || !!document.querySelector('.pf-ask'), stats: !!document.querySelector('.pf-panel') }; });
const ready = async (p) => { await p.waitForFunction(() => window.App); await p.waitForTimeout(500); const no = p.getByText('No thanks', { exact: true }); if (await no.isVisible().catch(() => false)) await no.click(); };
await check({
  dir, shots, ready, ms: 400000,
  layers: { 'My stats': { open: (p) => p.click('#v-play [data-act="pl-stats"]'), shown: '.pf-panel', close: '.pf-x' } },
  more: async (p, ok, name, { back, see }) => {
    for (const chal of [false, true]) {
      const kind = chal ? 'challenge game' : 'game', leave = () => p.locator('[data-act="pl-quit"]').first().click();
      if (chal) await p.evaluate(() => Profile.setChallenge(true));
      await p.click('[data-act="pl-start"]'); await p.waitForSelector('#v-play [data-act="pl-bid"]', { timeout: 15000 }); await p.waitForTimeout(300);
      await p.locator('#v-play [data-act="pl-bid"]').first().click(); await p.waitForFunction(() => document.querySelector('#v-play .hand .can') || document.querySelector('[data-act="pl-next"]'), null, { timeout: 20000 }); await p.waitForTimeout(500);
      const at = await state(p), same = (s) => s.on && s.seed === at.seed && s.round === at.round && s.tab === 'play' && !s.box && !s.stats;
      ok(`${kind}: a bid made`, at.on && !at.box, at);
      if (chal) { // the score pad's own history.back() arrives after the kit's box opened (kit 2.4.3)
        await p.evaluate(() => document.querySelector('[data-act="pl-pad"]').click()); await p.waitForTimeout(400);
        await p.evaluate(() => { document.querySelector('#sheet [data-act="close-sheet"]').click(); document.querySelector('#topActions [data-act="pl-quit"]').click(); });
        await p.waitForTimeout(1500); ok('score pad closed and Leave at once: the leave box stays', await p.locator('.pf-ask').isVisible());
        await p.click('.pf-dlg [data-a="0"]', { timeout: 2000 }).catch(() => {}); await p.waitForTimeout(700);
      }
      await leave(); await p.waitForTimeout(400); let s = await state(p); ok(`${kind}: the leave box opens`, s.box, s);
      if (shots) await p.screenshot({ path: `${shots}/leave-${chal ? 'challenge-' : ''}${name}.png` });
      await back(); s = await state(p); ok(`${kind}: Back on the leave box: the game goes on`, (await see('body')).in && same(s), s);
      if (!(await see('body')).in) return;
      if (shots) await p.screenshot({ path: `${shots}/after-back-${chal ? 'challenge-' : ''}${name}.png` });
      await leave(); await p.waitForTimeout(300); await p.click('.pf-dlg [data-a="0"], #sheet [data-act="close-sheet"]:visible'); await p.waitForTimeout(700); s = await state(p); ok(`${kind}: Keep playing keeps it`, same(s), s);
      await leave(); await p.waitForTimeout(300); await p.click('.pf-dlg [data-a="1"], #sheet [data-act="pl-again"]:visible'); await p.waitForTimeout(700); s = await state(p); ok(`${kind}: yes leaves it`, !s.on && s.tab === 'play', s);
    }
  },
});
